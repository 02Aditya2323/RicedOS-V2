/*
 * ricedos-agent: native front of the RicedOS guest agent. Runs as root inside the
 * v86 Linux guest and owns virtio-console port 1 (/dev/hvc1).
 *
 * It does the latency-critical work itself (system setup with direct syscalls,
 * real PTY sessions, the HELLO handshake), so the first terminal is ready as soon
 * as the kernel is. JSON requests (processes, Git, sysinfo, exec...) are forwarded
 * to a Python helper (agent.py --helper) started in the background: starting a
 * Python interpreter takes several seconds on the emulated CPU.
 *
 * Wire format both ways: <type u8><channel u32 LE><length u32 LE><payload>.
 * OPEN payload: <cols u16><rows u16> cwd \0 user \0 [argv0 \0 argv1 \0 ...]
 * Built inside the guest by tools/build-guest.mjs.
 */
#define _GNU_SOURCE
#include <ctype.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <ftw.h>
#include <grp.h>
#include <poll.h>
#include <pty.h>
#include <pwd.h>
#include <signal.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/mount.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>

enum { F_OPEN = 1, F_DATA = 2, F_RESIZE = 3, F_CLOSE = 4, F_REQUEST = 5, F_ATTACH = 6, F_PING = 7, F_SYNC = 8 };
enum { F_HELLO = 0x80, F_OUTPUT = 0x82, F_OPENED = 0x83, F_EXIT = 0x84, F_RESPONSE = 0x85, F_PONG = 0x86 };
#define HEADER 9
#define MAX_SESSIONS 64
#define RING 65536
#define MAX_REQUESTS 256

struct session {
    uint32_t id;
    pid_t pid;
    int master;
    int status_known, status, eof, hung_up;
    double kill_at;
    unsigned char *outbox;
    size_t outlen, outcap;
    unsigned char ring[RING];
    size_t ringlen;
};

static int port = -1;
static char hello[200];
static struct session *sessions[MAX_SESSIONS];
static pid_t helper_pid = -1;
static int helper_in = -1, helper_out = -1;
static double helper_restart_at = 0;
static unsigned char helper_buf[1 << 20];
static size_t helper_len = 0;
static uint32_t requests[MAX_REQUESTS];
static int request_count = 0;

static double now(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return t.tv_sec + t.tv_nsec / 1e9;
}
static void logf_(const char *format, ...) {
    va_list args;
    va_start(args, format);
    fprintf(stderr, "[agent %.2f] ", now());
    vfprintf(stderr, format, args);
    fputc('\n', stderr);
    va_end(args);
}
static void write_all(int fd, const void *data, size_t length) {
    const unsigned char *p = data;
    while (length) {
        ssize_t n = write(fd, p, length);
        if (n < 0) {
            if (errno == EINTR) continue;
            if (errno == EAGAIN) { struct pollfd w = { fd, POLLOUT, 0 }; poll(&w, 1, 100); continue; }
            return;
        }
        p += n;
        length -= (size_t)n;
    }
}
static void send_frame(int type, uint32_t channel, const void *payload, uint32_t length) {
    unsigned char header[HEADER];
    header[0] = (unsigned char)type;
    memcpy(header + 1, &channel, 4);
    memcpy(header + 5, &length, 4);
    if (length && length <= 65536) {
        unsigned char frame[HEADER + 65536];
        memcpy(frame, header, HEADER);
        memcpy(frame + HEADER, payload, length);
        write_all(port, frame, HEADER + length);
    } else {
        write_all(port, header, HEADER);
        if (length) write_all(port, payload, length);
    }
}
static void send_text(int type, uint32_t channel, const char *text) { send_frame(type, channel, text, (uint32_t)strlen(text)); }
/* Minimal JSON string escaping for paths in replies. */
static void json_string(char *out, size_t size, const char *text) {
    size_t n = 0;
    out[n++] = '"';
    for (const unsigned char *p = (const unsigned char *)text; *p && n + 8 < size; p++) {
        if (*p == '"' || *p == '\\') { out[n++] = '\\'; out[n++] = (char)*p; }
        else if (*p < 0x20) n += (size_t)snprintf(out + n, size - n, "\\u%04x", *p);
        else out[n++] = (char)*p;
    }
    out[n++] = '"';
    out[n] = 0;
}

/* ---- System setup: what PID 1 would do, without spawning a single process ---- */
static void ensure_mount(const char *fstype, const char *target, unsigned long flags, const char *data) {
    FILE *mounts = fopen("/proc/mounts", "r");
    char line[512];
    int mounted = 0;
    while (mounts && fgets(line, sizeof line, mounts)) {
        char *a = strchr(line, ' ');
        if (!a) continue;
        char *b = strchr(a + 1, ' ');
        if (b && (size_t)(b - a - 1) == strlen(target) && !strncmp(a + 1, target, strlen(target))) mounted = 1;
    }
    if (mounts) fclose(mounts);
    if (mounted) return;
    mkdir(target, 0755);
    if (mount(fstype, target, fstype, flags, data)) logf_("mount %s: %s", target, strerror(errno));
}
static char *read_file(const char *path, size_t *size) {
    int fd = open(path, O_RDONLY);
    if (fd < 0) return NULL;
    size_t cap = 4096, len = 0;
    char *data = malloc(cap + 1);
    for (;;) {
        if (len == cap) data = realloc(data, (cap *= 2) + 1);
        ssize_t n = read(fd, data + len, cap - len);
        if (n <= 0) break;
        len += (size_t)n;
    }
    close(fd);
    data[len] = 0;
    if (size) *size = len;
    return data;
}
static void write_file(const char *path, const char *text, mode_t mode) {
    char temp[256];
    snprintf(temp, sizeof temp, "%s.ricedos-new", path);
    int fd = open(temp, O_WRONLY | O_CREAT | O_TRUNC, mode);
    if (fd < 0) return;
    write_all(fd, text, strlen(text));
    fchmod(fd, mode);
    close(fd);
    rename(temp, path);
}
static int chown_entry(const char *path, const struct stat *st, int flag, struct FTW *ftw) {
    (void)st; (void)flag; (void)ftw;
    lchown(path, 1000, 1000);
    return 0;
}
static void fix_accounts(void) {
    /* The image ships "user" with /bin/sh; use bash and the usual desktop groups. */
    char *passwd = read_file("/etc/passwd", NULL);
    if (passwd) {
        char *line = strstr(passwd, "\nuser:");
        line = line ? line + 1 : (!strncmp(passwd, "user:", 5) ? passwd : NULL);
        if (line) {
            char *end = strchr(line, '\n');
            size_t length = end ? (size_t)(end - line) : strlen(line);
            if (length > 8 && !strncmp(line + length - 8, ":/bin/sh", 8)) {
                size_t total = strlen(passwd);
                char *out = malloc(total + 8);
                size_t head = (size_t)(line - passwd) + length - 7;
                memcpy(out, passwd, head);
                strcpy(out + head, "/bin/bash");
                strcat(out, line + length);
                write_file("/etc/passwd", out, 0644);
                free(out);
            }
        }
        free(passwd);
    }
    char *group = read_file("/etc/group", NULL);
    if (group) {
        static const char *wanted[] = { "sudo", "audio", "video", "plugdev", "users", NULL };
        size_t cap = strlen(group) + 128;
        char *out = malloc(cap), *line = group;
        out[0] = 0;
        int changed = 0;
        while (*line) {
            char *end = strchr(line, '\n');
            size_t length = end ? (size_t)(end - line) : strlen(line);
            char row[1024];
            snprintf(row, sizeof row, "%.*s", (int)length, line);
            for (int i = 0; wanted[i]; i++) {
                size_t n = strlen(wanted[i]);
                if (strncmp(row, wanted[i], n) || row[n] != ':') continue;
                char *members = strrchr(row, ':') + 1;
                char copy[1024];
                snprintf(copy, sizeof copy, ",%s,", members);
                if (!strstr(copy, ",user,")) {
                    strcat(row, *members ? ",user" : "user");
                    changed = 1;
                }
            }
            strcat(out, row);
            strcat(out, "\n");
            if (!end) break;
            line = end + 1;
        }
        if (changed) write_file("/etc/group", out, 0644);
        free(out);
        free(group);
    }
    struct stat st;
    if (!stat("/home/user", &st) && st.st_uid != 1000) nftw("/home/user", chown_entry, 32, FTW_PHYS);
}
static void system_setup(void) {
    const unsigned long nosuid_nodev = MS_NOSUID | MS_NODEV;
    ensure_mount("tmpfs", "/run", nosuid_nodev, "mode=755");
    ensure_mount("tmpfs", "/tmp", nosuid_nodev, "mode=1777");
    ensure_mount("devpts", "/dev/pts", 0, "gid=5,mode=620,ptmxmode=666");
    ensure_mount("tmpfs", "/dev/shm", nosuid_nodev, "mode=1777");
    mkdir("/run/ricedos", 0755);
    mkdir("/run/ricedos/greet", 01777);
    chmod("/run/ricedos/greet", 01777);
    int log = open("/run/ricedos/agent.log", O_WRONLY | O_CREAT | O_APPEND, 0644);
    if (log >= 0) { dup2(log, 2); close(log); }
    static const char *links[][2] = {
        { "/dev/ptmx", "pts/ptmx" }, { "/dev/fd", "/proc/self/fd" }, { "/dev/stdin", "/proc/self/fd/0" },
        { "/dev/stdout", "/proc/self/fd/1" }, { "/dev/stderr", "/proc/self/fd/2" },
    };
    for (size_t i = 0; i < sizeof links / sizeof *links; i++) {
        struct stat st;
        if (lstat(links[i][0], &st)) symlink(links[i][1], links[i][0]);
    }
    sethostname("ricedos", 7);
    char *hostname = read_file("/etc/hostname", NULL);
    if (!hostname || strcmp(hostname, "ricedos\n")) write_file("/etc/hostname", "ricedos\n", 0644);
    free(hostname);
    char *hosts = read_file("/etc/hosts", NULL);
    if (!hosts || !strstr(hosts, "ricedos"))
        write_file("/etc/hosts", "127.0.0.1\tlocalhost\n127.0.1.1\tricedos\n::1\tlocalhost ip6-localhost ip6-loopback\n", 0644);
    free(hosts);
    fix_accounts();
    /* Tools the Debian image lacks (procps and friends), served by BusyBox. */
    static const char *applets[] = { "ps", "top", "free", "pkill", "pgrep", "killall", "watch", "uptime", "pstree",
                                     "pidof", "vmstat", "iostat", "nc", "wget", "unzip", "less", "xxd", "bc", "telnet", NULL };
    struct stat st;
    /* The copied BusyBox is linked against the initramfs's uClibc; its names never clash with glibc. */
    if (!stat("/usr/lib/ricedos/uclibc/ld-uClibc.so.0", &st)) {
        if (lstat("/lib/ld-uClibc.so.0", &st)) symlink("/usr/lib/ricedos/uclibc/ld-uClibc.so.0", "/lib/ld-uClibc.so.0");
        if (lstat("/lib/libc.so.0", &st)) symlink("/usr/lib/ricedos/uclibc/libc.so.0", "/lib/libc.so.0");
    }
    if (!stat("/usr/lib/ricedos/busybox", &st) && !stat("/lib/ld-uClibc.so.0", &st)) {
        for (int i = 0; applets[i]; i++) {
            char a[96], b[96], c[96];
            snprintf(a, sizeof a, "/usr/bin/%s", applets[i]);
            snprintf(b, sizeof b, "/bin/%s", applets[i]);
            snprintf(c, sizeof c, "/usr/local/bin/%s", applets[i]);
            if (lstat(a, &st) && lstat(b, &st) && lstat(c, &st)) symlink("/usr/lib/ricedos/busybox", c);
        }
    }
}

/* ---- Python helper for JSON requests ---- */
static void start_helper(void) {
    int to_helper[2], from_helper[2];
    if (pipe2(to_helper, O_CLOEXEC) || pipe2(from_helper, O_CLOEXEC)) return;
    pid_t pid = fork();
    if (pid == 0) {
        dup2(to_helper[0], 0);
        dup2(from_helper[1], 1);
        execl("/usr/bin/python3", "python3", "-S", "-E", "-u", "/usr/lib/ricedos/agent.py", "--helper", (char *)NULL);
        _exit(127);
    }
    close(to_helper[0]);
    close(from_helper[1]);
    if (pid < 0) { close(to_helper[1]); close(from_helper[0]); return; }
    helper_pid = pid;
    helper_in = to_helper[1];
    helper_out = from_helper[0];
    helper_len = 0;
    fcntl(helper_out, F_SETFL, O_NONBLOCK);
    logf_("helper started (pid %d)", pid);
}
static void fail_requests(const char *reason) {
    char text[256];
    snprintf(text, sizeof text, "{\"ok\":false,\"error\":\"%s\"}", reason);
    for (int i = 0; i < request_count; i++) send_text(F_RESPONSE, requests[i], text);
    request_count = 0;
}
static void forget_request(uint32_t id) {
    for (int i = 0; i < request_count; i++)
        if (requests[i] == id) { requests[i] = requests[--request_count]; return; }
}
static void helper_readable(void) {
    ssize_t n = read(helper_out, helper_buf + helper_len, sizeof helper_buf - helper_len);
    if (n <= 0) return;
    helper_len += (size_t)n;
    size_t offset = 0;
    while (helper_len - offset >= HEADER) {
        uint32_t channel, length;
        memcpy(&channel, helper_buf + offset + 1, 4);
        memcpy(&length, helper_buf + offset + 5, 4);
        if (helper_len - offset - HEADER < length) break;
        if (helper_buf[offset] == F_RESPONSE) forget_request(channel);
        write_all(port, helper_buf + offset, HEADER + length);
        offset += HEADER + length;
    }
    memmove(helper_buf, helper_buf + offset, helper_len - offset);
    helper_len -= offset;
    if (helper_len == sizeof helper_buf) helper_len = 0; /* A broken frame; drop it. */
}

/* ---- Sessions ---- */
static struct session *find_session(uint32_t id) {
    for (int i = 0; i < MAX_SESSIONS; i++)
        if (sessions[i] && sessions[i]->id == id) return sessions[i];
    return NULL;
}
static void signal_session(pid_t sid, int sig) {
    DIR *proc = opendir("/proc");
    struct dirent *entry;
    while (proc && (entry = readdir(proc))) {
        if (!isdigit((unsigned char)entry->d_name[0])) continue;
        char path[300], buf[512];
        snprintf(path, sizeof path, "/proc/%s/stat", entry->d_name);
        int fd = open(path, O_RDONLY);
        if (fd < 0) continue;
        ssize_t n = read(fd, buf, sizeof buf - 1);
        close(fd);
        if (n <= 0) continue;
        buf[n] = 0;
        char *close_paren = strrchr(buf, ')');
        int ppid, pgrp, session;
        char state;
        if (!close_paren || sscanf(close_paren + 2, "%c %d %d %d", &state, &ppid, &pgrp, &session) != 4) continue;
        if (session == sid) {
            pid_t pid = atoi(entry->d_name);
            kill(pid, sig);
            if (sig == SIGHUP) kill(pid, SIGCONT);
        }
    }
    if (proc) closedir(proc);
}
static void open_session(uint32_t id, const unsigned char *payload, uint32_t length) {
    struct session *existing = find_session(id);
    if (existing || length < 4) return;
    int slot = -1;
    for (int i = 0; i < MAX_SESSIONS; i++) if (!sessions[i]) { slot = i; break; }
    if (slot < 0) { send_text(F_EXIT, id, "{\"status\":127,\"error\":\"Too many terminals are open.\"}"); return; }
    uint16_t cols, rows;
    memcpy(&cols, payload, 2);
    memcpy(&rows, payload + 2, 2);
    /* NUL-separated strings: cwd, user, argv... */
    char *strings[64];
    int count = 0;
    char *text = malloc(length - 4 + 1);
    memcpy(text, payload + 4, length - 4);
    text[length - 4] = 0;
    for (size_t i = 0, start = 0; i <= length - 4 && count < 63; i++) {
        if (i == length - 4 || text[i] == 0) { strings[count++] = text + start; start = i + 1; if (i == length - 4) break; }
    }
    while (count > 2 && !*strings[count - 1]) count--;
    const char *cwd = count > 0 && *strings[0] ? strings[0] : "/home/user";
    const char *user = count > 1 && *strings[1] ? strings[1] : "user";
    struct passwd *account = getpwnam(user);
    if (!account) {
        free(text);
        send_text(F_EXIT, id, "{\"status\":127,\"error\":\"Unknown user.\"}");
        return;
    }
    struct stat st;
    if (stat(cwd, &st) || !S_ISDIR(st.st_mode)) cwd = account->pw_dir;
    struct winsize size = { rows ? rows : 24, cols ? cols : 80, 0, 0 };
    int master;
    pid_t pid = forkpty(&master, NULL, NULL, &size);
    if (pid == 0) {
        if (account->pw_uid != 0) {
            if (initgroups(account->pw_name, account->pw_gid) || setgid(account->pw_gid) || setuid(account->pw_uid)) _exit(126);
        }
        if (chdir(cwd)) { /* stays in / */ }
        clearenv();
        setenv("HOME", account->pw_dir, 1);
        setenv("USER", account->pw_name, 1);
        setenv("LOGNAME", account->pw_name, 1);
        setenv("SHELL", "/bin/bash", 1);
        setenv("TERM", "xterm-256color", 1);
        setenv("COLORTERM", "truecolor", 1);
        setenv("LANG", "C.UTF-8", 1);
        setenv("LC_ALL", "C.UTF-8", 1);
        setenv("PATH", "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin", 1);
        setenv("EDITOR", "vim", 1);
        setenv("RICEDOS", "1", 1);
        setenv("HOSTNAME", "ricedos", 1);
        setenv("PWD", cwd, 1);
        signal(SIGPIPE, SIG_DFL);
        signal(SIGCHLD, SIG_DFL);
        if (count > 2) {
            strings[count] = NULL;
            execvp(strings[2], strings + 2);
        } else {
            execl("/bin/bash", "-bash", (char *)NULL);
        }
        fprintf(stderr, "RicedOS: cannot start shell: %s\r\n", strerror(errno));
        _exit(127);
    }
    free(text);
    if (pid < 0) { send_text(F_EXIT, id, "{\"status\":127,\"error\":\"Cannot create a terminal.\"}"); return; }
    fcntl(master, F_SETFL, fcntl(master, F_GETFL) | O_NONBLOCK);
    fcntl(master, F_SETFD, FD_CLOEXEC);
    struct session *s = calloc(1, sizeof *s);
    s->id = id;
    s->pid = pid;
    s->master = master;
    sessions[slot] = s;
    char json[1200], quoted[1100];
    json_string(quoted, sizeof quoted, cwd);
    snprintf(json, sizeof json, "{\"pid\":%d,\"cwd\":%s}", pid, quoted);
    send_text(F_OPENED, id, json);
}
static void flush_session(struct session *s) {
    while (s->outlen) {
        ssize_t n = write(s->master, s->outbox, s->outlen > 4096 ? 4096 : s->outlen);
        if (n <= 0) { if (n < 0 && errno == EAGAIN) return; s->outlen = 0; return; }
        memmove(s->outbox, s->outbox + n, s->outlen - (size_t)n);
        s->outlen -= (size_t)n;
    }
}
static void queue_input(struct session *s, const unsigned char *data, uint32_t length) {
    if (s->outlen + length > s->outcap) {
        s->outcap = (s->outlen + length) * 2;
        s->outbox = realloc(s->outbox, s->outcap);
    }
    memcpy(s->outbox + s->outlen, data, length);
    s->outlen += length;
    flush_session(s);
}
static void remember(struct session *s, const unsigned char *data, size_t length) {
    if (length >= RING) { memcpy(s->ring, data + length - RING, RING); s->ringlen = RING; return; }
    if (s->ringlen + length > RING) {
        size_t drop = s->ringlen + length - RING;
        memmove(s->ring, s->ring + drop, s->ringlen - drop);
        s->ringlen -= drop;
    }
    memcpy(s->ring + s->ringlen, data, length);
    s->ringlen += length;
}
static void finish_session(int slot) {
    struct session *s = sessions[slot];
    char json[128];
    if (WIFSIGNALED(s->status))
        snprintf(json, sizeof json, "{\"status\":%d,\"signal\":%d}", 128 + WTERMSIG(s->status), WTERMSIG(s->status));
    else
        snprintf(json, sizeof json, "{\"status\":%d}", WEXITSTATUS(s->status));
    send_text(F_EXIT, s->id, json);
    close(s->master);
    free(s->outbox);
    free(s);
    sessions[slot] = NULL;
}

/* ---- Main loop ---- */
static unsigned char inbox[1 << 20];
static size_t inlen = 0;

static void handle(int type, uint32_t id, const unsigned char *payload, uint32_t length) {
    struct session *s;
    switch (type) {
    case F_OPEN: open_session(id, payload, length); break;
    case F_DATA: if ((s = find_session(id))) queue_input(s, payload, length); break;
    case F_RESIZE:
        if ((s = find_session(id)) && length >= 4) {
            uint16_t cols, rows;
            memcpy(&cols, payload, 2);
            memcpy(&rows, payload + 2, 2);
            struct winsize size = { rows, cols, 0, 0 };
            ioctl(s->master, TIOCSWINSZ, &size);
            pid_t group = tcgetpgrp(s->master);
            if (group > 0) killpg(group, SIGWINCH);
        }
        break;
    case F_CLOSE:
        if ((s = find_session(id))) { signal_session(s->pid, SIGHUP); s->kill_at = now() + 2; }
        break;
    case F_ATTACH:
        if ((s = find_session(id))) send_frame(F_OUTPUT, id, s->ring, (uint32_t)s->ringlen);
        else send_text(F_EXIT, id, "{\"status\":0,\"missing\":true}");
        break;
    case F_REQUEST:
        if (helper_in < 0) { send_text(F_RESPONSE, id, "{\"ok\":false,\"error\":\"The request helper is not running.\"}"); break; }
        if (request_count < MAX_REQUESTS) requests[request_count++] = id;
        {
            unsigned char header[HEADER];
            header[0] = F_REQUEST;
            memcpy(header + 1, &id, 4);
            memcpy(header + 5, &length, 4);
            write_all(helper_in, header, HEADER);
            write_all(helper_in, payload, length);
        }
        break;
    case F_PING: send_frame(F_PONG, id, payload, length); break;
    case F_SYNC: send_text(F_HELLO, 0, hello); break; /* A host that attached late asks again. */
    }
}
static void port_readable(void) {
    ssize_t n = read(port, inbox + inlen, sizeof inbox - inlen);
    if (n <= 0) { usleep(50000); return; }
    inlen += (size_t)n;
    size_t offset = 0;
    while (inlen - offset >= HEADER) {
        uint32_t id, length;
        memcpy(&id, inbox + offset + 1, 4);
        memcpy(&length, inbox + offset + 5, 4);
        if (inlen - offset - HEADER < length) break;
        handle(inbox[offset], id, inbox + offset + HEADER, length);
        offset += HEADER + length;
    }
    memmove(inbox, inbox + offset, inlen - offset);
    inlen -= offset;
    if (inlen == sizeof inbox) inlen = 0;
}
static void reap(void) {
    int status;
    pid_t pid;
    while ((pid = waitpid(-1, &status, WNOHANG)) > 0) {
        if (pid == helper_pid) {
            logf_("helper exited (%d)", status);
            close(helper_in);
            close(helper_out);
            helper_in = helper_out = -1;
            helper_pid = -1;
            fail_requests("The request helper restarted; try again.");
            helper_restart_at = now() + 1;
            continue;
        }
        for (int i = 0; i < MAX_SESSIONS; i++)
            if (sessions[i] && sessions[i]->pid == pid) { sessions[i]->status = status; sessions[i]->status_known = 1; }
    }
}
static volatile sig_atomic_t child_signal = 0;
static void on_child(int sig) { (void)sig; child_signal = 1; }

int main(int argc, char **argv) {
    signal(SIGPIPE, SIG_IGN);
    struct sigaction sa = { 0 };
    sa.sa_handler = on_child;
    sigaction(SIGCHLD, &sa, NULL);
    if (getuid() == 0) system_setup();
    const char *path = argc > 1 ? argv[1] : "/dev/hvc1";
    for (int i = 0; i < 100 && access(path, F_OK); i++) usleep(100000);
    port = open(path, O_RDWR | O_NOCTTY | O_CLOEXEC);
    if (port < 0) { logf_("cannot open %s: %s", path, strerror(errno)); return 1; }
    struct termios raw;
    if (!tcgetattr(port, &raw)) { cfmakeraw(&raw); tcsetattr(port, TCSANOW, &raw); }
    /* Bytes the host sent before we opened the port (SYNC probes) are stale. */
    tcflush(port, TCIFLUSH);
    snprintf(hello, sizeof hello, "{\"version\":3,\"pid\":%d,\"sessions\":[],\"python\":\"\",\"native\":true}", getpid());
    send_text(F_HELLO, 0, hello);
    logf_("hello");
    start_helper();
    for (;;) {
        struct pollfd fds[MAX_SESSIONS + 2];
        int slots[MAX_SESSIONS + 2], count = 0;
        fds[count] = (struct pollfd){ port, POLLIN, 0 }; slots[count++] = -1;
        if (helper_out >= 0) { fds[count] = (struct pollfd){ helper_out, POLLIN, 0 }; slots[count++] = -2; }
        for (int i = 0; i < MAX_SESSIONS; i++) {
            struct session *s = sessions[i];
            if (!s || s->eof) continue;
            fds[count] = (struct pollfd){ s->master, (short)(POLLIN | (s->outlen ? POLLOUT : 0)), 0 };
            slots[count++] = i;
        }
        int ready = poll(fds, (nfds_t)count, 500);
        if (child_signal) { child_signal = 0; reap(); }
        if (ready > 0) {
            for (int k = 0; k < count; k++) {
                if (!fds[k].revents) continue;
                if (slots[k] == -1) { port_readable(); continue; }
                if (slots[k] == -2) { helper_readable(); continue; }
                struct session *s = sessions[slots[k]];
                if (!s) continue;
                if (fds[k].revents & POLLOUT) flush_session(s);
                if (fds[k].revents & (POLLIN | POLLHUP | POLLERR)) {
                    unsigned char data[16384];
                    ssize_t n = read(s->master, data, sizeof data);
                    if (n > 0) { remember(s, data, (size_t)n); send_frame(F_OUTPUT, s->id, data, (uint32_t)n); }
                    else if (n == 0 || (errno != EAGAIN && errno != EINTR)) s->eof = 1;
                }
            }
        }
        double t = now();
        if (helper_pid < 0 && helper_restart_at && t >= helper_restart_at) { helper_restart_at = 0; start_helper(); }
        for (int i = 0; i < MAX_SESSIONS; i++) {
            struct session *s = sessions[i];
            if (!s) continue;
            if (s->eof && !s->status_known) {
                int status;
                if (waitpid(s->pid, &status, WNOHANG) == s->pid) { s->status = status; s->status_known = 1; }
            }
            if (s->eof && s->status_known) { finish_session(i); continue; }
            if (s->status_known && !s->eof && !s->hung_up) {
                /* The shell exited but a background job still holds the PTY open. */
                s->hung_up = 1;
                signal_session(s->pid, SIGHUP);
                s->kill_at = t + 2;
            }
            if (s->kill_at && t >= s->kill_at) { s->kill_at = 0; signal_session(s->pid, SIGKILL); }
        }
    }
}
