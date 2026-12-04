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
#include <arpa/inet.h>
#include <net/if.h>
#include <net/route.h>
#include <netinet/in.h>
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
#include <sys/socket.h>
#include <sys/un.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>

enum { F_OPEN = 1, F_DATA = 2, F_RESIZE = 3, F_CLOSE = 4, F_REQUEST = 5, F_ATTACH = 6, F_PING = 7, F_SYNC = 8,
       F_CONNECT = 9, F_REPLY = 10 };
enum { F_HELLO = 0x80, F_OUTPUT = 0x82, F_OPENED = 0x83, F_EXIT = 0x84, F_RESPONSE = 0x85, F_PONG = 0x86,
       F_EVENT = 0x88 };
#define DESKTOP_SOCKET "/run/ricedos/desktop.sock"
#define MAX_CLIENTS 16
#define HEADER 9
#define MAX_SESSIONS 64
#define RING 65536
#define MAX_REQUESTS 256

struct session {
    uint32_t id;
    pid_t pid;
    int master;          /* PTY master, or the socket of a TCP channel */
    int tcp, connecting; /* TCP channel: the desktop talking to a server inside Linux */
    uint16_t tcp_port;
    int tried_v6;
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
/* ---- Network: static configuration for the virtual router in the browser ----
 * The router (src/runtime/net.ts) is 192.168.86.1 and also answers DNS. Configured with
 * ioctls because every fork+exec of `ip` costs 100-400 ms on the emulated CPU. */
static void set_ipv4(struct sockaddr *sa, const char *ip) {
    struct sockaddr_in *in = (struct sockaddr_in *)sa;
    memset(in, 0, sizeof *in);
    in->sin_family = AF_INET;
    inet_pton(AF_INET, ip, &in->sin_addr);
}

static void interface_up(int fd, const char *name) {
    struct ifreq ifr;
    memset(&ifr, 0, sizeof ifr);
    snprintf(ifr.ifr_name, IFNAMSIZ, "%s", name);
    if (ioctl(fd, SIOCGIFFLAGS, &ifr)) return;
    ifr.ifr_flags |= IFF_UP | IFF_RUNNING;
    ioctl(fd, SIOCSIFFLAGS, &ifr);
}

static void network_setup(void) {
    int fd = socket(AF_INET, SOCK_DGRAM | SOCK_CLOEXEC, 0);
    if (fd < 0) return;
    interface_up(fd, "lo");
    struct ifreq ifr;
    memset(&ifr, 0, sizeof ifr);
    snprintf(ifr.ifr_name, IFNAMSIZ, "eth0");
    if (ioctl(fd, SIOCGIFFLAGS, &ifr)) { logf_("network: no eth0"); close(fd); return; }
    set_ipv4(&ifr.ifr_addr, "192.168.86.100");
    if (ioctl(fd, SIOCSIFADDR, &ifr)) logf_("network: address: %s", strerror(errno));
    set_ipv4(&ifr.ifr_netmask, "255.255.255.0");
    ioctl(fd, SIOCSIFNETMASK, &ifr);
    interface_up(fd, "eth0");
    struct rtentry rt;
    memset(&rt, 0, sizeof rt);
    set_ipv4(&rt.rt_dst, "0.0.0.0");
    set_ipv4(&rt.rt_genmask, "0.0.0.0");
    set_ipv4(&rt.rt_gateway, "192.168.86.1");
    rt.rt_flags = RTF_UP | RTF_GATEWAY;
    rt.rt_dev = "eth0";
    if (ioctl(fd, SIOCADDRT, &rt) && errno != EEXIST) logf_("network: route: %s", strerror(errno));
    close(fd);
    const char *resolv = "nameserver 192.168.86.1\noptions timeout:3 attempts:2\n";
    char *current = read_file("/etc/resolv.conf", NULL);
    if (!current || strcmp(current, resolv)) { unlink("/etc/resolv.conf"); write_file("/etc/resolv.conf", resolv, 0644); }
    free(current);
}

/* Debian 10 moved to archive.debian.org. The image ships package lists fetched from
 * deb.debian.org; renaming them lets `apt install` work before the first `apt update`. */
static void adopt_apt_lists(void) {
    const char *dir = "/var/lib/apt/lists";
    DIR *d = opendir(dir);
    if (!d) return;
    struct dirent *e;
    while ((e = readdir(d))) {
        if (strncmp(e->d_name, "deb.debian.org_", 15)) continue;
        char from[512], to[512];
        snprintf(from, sizeof from, "%s/%s", dir, e->d_name);
        snprintf(to, sizeof to, "%s/archive.debian.org_%s", dir, e->d_name + 15);
        struct stat st;
        if (lstat(to, &st)) rename(from, to);
        else unlink(from);
    }
    closedir(d);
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
    network_setup();
    adopt_apt_lists();
    /* Standard desktop-integration commands, answered by the RicedOS desktop through
     * `ricedos`, unless the real packages get installed. */
    static const char *shims[] = { "xdg-open", "notify-send", "sensible-browser", "pbcopy", NULL };
    for (int i = 0; shims[i]; i++) {
        char real[96], shim[96];
        struct stat st;
        snprintf(real, sizeof real, "/usr/bin/%s", shims[i]);
        snprintf(shim, sizeof shim, "/usr/local/bin/%s", shims[i]);
        if (lstat(real, &st) && lstat(shim, &st)) symlink("ricedos", shim);
    }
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
            int real = !lstat(a, &st) || !lstat(b, &st);
            char target[64];
            ssize_t n = readlink(c, target, sizeof target - 1);
            int shim = n > 0 && (target[n] = 0, !strcmp(target, "/usr/lib/ricedos/busybox"));
            /* Once apt installs the real tool, the BusyBox stand-in steps aside. */
            if (real && shim) unlink(c);
            else if (!real && n < 0 && lstat(c, &st)) symlink("/usr/lib/ricedos/busybox", c);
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

/* ---- TCP channels ----
 * The desktop previews web servers running in Linux. Connecting from inside the guest
 * reaches servers bound to 127.0.0.1 too (Flask, Vite, Jupyter), which the virtual
 * network card cannot. */
static int tcp_dial(struct session *s, int v6) {
    int fd = socket(v6 ? AF_INET6 : AF_INET, SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
    if (fd < 0) return -1;
    int rc;
    if (v6) {
        struct sockaddr_in6 a = { 0 };
        a.sin6_family = AF_INET6;
        a.sin6_port = htons(s->tcp_port);
        a.sin6_addr = in6addr_loopback;
        rc = connect(fd, (struct sockaddr *)&a, sizeof a);
    } else {
        struct sockaddr_in a = { 0 };
        a.sin_family = AF_INET;
        a.sin_port = htons(s->tcp_port);
        a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
        rc = connect(fd, (struct sockaddr *)&a, sizeof a);
    }
    if (rc && errno != EINPROGRESS) { close(fd); return -1; }
    s->master = fd;
    s->connecting = rc != 0;
    s->tried_v6 = v6;
    if (!s->connecting) send_text(F_OPENED, s->id, "{\"pid\":0,\"tcp\":true}");
    return 0;
}
static void connect_channel(uint32_t id, const unsigned char *payload, uint32_t length) {
    if (find_session(id) || length < 2) return;
    int slot = -1;
    for (int i = 0; i < MAX_SESSIONS; i++) if (!sessions[i]) { slot = i; break; }
    if (slot < 0) { send_text(F_EXIT, id, "{\"status\":1,\"error\":\"Too many open channels.\"}"); return; }
    struct session *s = calloc(1, sizeof *s);
    s->id = id;
    s->tcp = 1;
    s->master = -1;
    memcpy(&s->tcp_port, payload, 2);
    if (tcp_dial(s, 0) && tcp_dial(s, 1)) {
        send_text(F_EXIT, id, "{\"status\":1,\"error\":\"Nothing is listening on that port in Linux.\"}");
        free(s);
        return;
    }
    sessions[slot] = s;
}
static void finish_tcp(int slot, const char *error) {
    struct session *s = sessions[slot];
    char json[200];
    if (error) snprintf(json, sizeof json, "{\"status\":1,\"error\":\"%s\"}", error);
    else snprintf(json, sizeof json, "{\"status\":0}");
    send_text(F_EXIT, s->id, json);
    if (s->master >= 0) close(s->master);
    free(s->outbox);
    free(s);
    sessions[slot] = NULL;
}
/* A non-blocking connect finished: report it, or retry over IPv6 (::1). */
static void tcp_connected(int slot) {
    struct session *s = sessions[slot];
    int error = 0;
    socklen_t len = sizeof error;
    getsockopt(s->master, SOL_SOCKET, SO_ERROR, &error, &len);
    if (!error) {
        s->connecting = 0;
        send_text(F_OPENED, s->id, "{\"pid\":0,\"tcp\":true}");
        flush_session(s);
        return;
    }
    close(s->master);
    s->master = -1;
    if (!s->tried_v6 && !tcp_dial(s, 1)) return;
    finish_tcp(slot, "Nothing is listening on that port in Linux.");
}

/* ---- Listening ports ----
 * Scanned every 2 s from /proc/net/tcp{,6}; the desktop is told only when the set changes,
 * so it can offer to open a preview the moment a server starts. */
#define MAX_PORTS 64
static uint16_t ports_now[MAX_PORTS];
static int ports_count = -1;
static double ports_at = 0;

static int collect_ports(uint16_t *out) {
    int count = 0;
    const char *files[] = { "/proc/net/tcp", "/proc/net/tcp6" };
    for (int f = 0; f < 2; f++) {
        FILE *in = fopen(files[f], "r");
        if (!in) continue;
        char line[512];
        if (!fgets(line, sizeof line, in)) { fclose(in); continue; }
        while (fgets(line, sizeof line, in) && count < MAX_PORTS) {
            char local[64];
            unsigned state;
            if (sscanf(line, "%*d: %63s %*s %x", local, &state) != 2 || state != 0x0A) continue;
            char *colon = strrchr(local, ':');
            if (!colon) continue;
            unsigned port = (unsigned)strtoul(colon + 1, NULL, 16);
            int seen = 0;
            for (int i = 0; i < count; i++) if (out[i] == port) seen = 1;
            if (!seen && port) out[count++] = (uint16_t)port;
        }
        fclose(in);
    }
    for (int i = 1; i < count; i++)
        for (int j = i; j > 0 && out[j - 1] > out[j]; j--) { uint16_t t = out[j]; out[j] = out[j - 1]; out[j - 1] = t; }
    return count;
}
/* The process holding a listening socket, found through /proc/<pid>/fd links. */
static void port_owner(uint16_t port, char *name, size_t size, int *pid_out) {
    *name = 0;
    *pid_out = 0;
    unsigned long inode = 0;
    const char *files[] = { "/proc/net/tcp", "/proc/net/tcp6" };
    for (int f = 0; f < 2 && !inode; f++) {
        FILE *in = fopen(files[f], "r");
        if (!in) continue;
        char line[512];
        while (fgets(line, sizeof line, in)) {
            char local[64];
            unsigned state;
            unsigned long node;
            if (sscanf(line, "%*d: %63s %*s %x %*s %*s %*s %*d %*d %lu", local, &state, &node) != 3 || state != 0x0A) continue;
            char *colon = strrchr(local, ':');
            if (colon && strtoul(colon + 1, NULL, 16) == port) { inode = node; break; }
        }
        fclose(in);
    }
    if (!inode) return;
    char want[64];
    snprintf(want, sizeof want, "socket:[%lu]", inode);
    DIR *proc = opendir("/proc");
    struct dirent *p;
    while (proc && (p = readdir(proc)) && !*pid_out) {
        if (!isdigit((unsigned char)p->d_name[0])) continue;
        char dir[300];
        snprintf(dir, sizeof dir, "/proc/%s/fd", p->d_name);
        DIR *fds = opendir(dir);
        struct dirent *fd;
        while (fds && (fd = readdir(fds))) {
            char link[600], target[128];
            snprintf(link, sizeof link, "%s/%s", dir, fd->d_name);
            ssize_t n = readlink(link, target, sizeof target - 1);
            if (n <= 0) continue;
            target[n] = 0;
            if (strcmp(target, want)) continue;
            *pid_out = atoi(p->d_name);
            char comm_path[300];
            snprintf(comm_path, sizeof comm_path, "/proc/%s/comm", p->d_name);
            char *comm = read_file(comm_path, NULL);
            if (comm) { comm[strcspn(comm, "\n")] = 0; snprintf(name, size, "%s", comm); free(comm); }
            break;
        }
        if (fds) closedir(fds);
    }
    if (proc) closedir(proc);
}
static void announce_ports(int force) {
    uint16_t found[MAX_PORTS];
    int count = collect_ports(found);
    if (!force && count == ports_count && !memcmp(found, ports_now, sizeof(uint16_t) * (size_t)count)) return;
    memcpy(ports_now, found, sizeof found);
    ports_count = count;
    char json[8192];
    size_t used = (size_t)snprintf(json, sizeof json, "{\"type\":\"ports\",\"ports\":[");
    for (int i = 0; i < count && used < sizeof json - 200; i++) {
        char name[64], quoted[160];
        int pid;
        port_owner(found[i], name, sizeof name, &pid);
        json_string(quoted, sizeof quoted, name);
        used += (size_t)snprintf(json + used, sizeof json - used, "%s{\"port\":%u,\"pid\":%d,\"name\":%s}", i ? "," : "", found[i], pid, quoted);
    }
    snprintf(json + used, sizeof json - used, "]}");
    send_text(F_EVENT, 0, json);
}

/* ---- Desktop socket ----
 * `ricedos open|notify|copy|preview|theme|wallpaper` (src/guest/ricedos.c) and the
 * xdg-open / notify-send shims talk to the desktop through this socket: one JSON line in,
 * one reply line out. */
struct client { int fd; uint32_t id; size_t len; char *buf; double deadline; int sent; };
static struct client clients[MAX_CLIENTS];
static int desktop_fd = -1;
static uint32_t next_client = 1;

static void desktop_listen(void) {
    int fd = socket(AF_UNIX, SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
    if (fd < 0) return;
    struct sockaddr_un a = { 0 };
    a.sun_family = AF_UNIX;
    snprintf(a.sun_path, sizeof a.sun_path, "%s", DESKTOP_SOCKET);
    unlink(DESKTOP_SOCKET);
    if (bind(fd, (struct sockaddr *)&a, sizeof a) || listen(fd, 8)) { logf_("desktop socket: %s", strerror(errno)); close(fd); return; }
    chmod(DESKTOP_SOCKET, 0666);
    desktop_fd = fd;
}
static void drop_client(int i, const char *reply) {
    if (reply) write_all(clients[i].fd, reply, strlen(reply));
    close(clients[i].fd);
    free(clients[i].buf);
    memset(&clients[i], 0, sizeof clients[i]);
    clients[i].fd = -1;
}
static void desktop_accept(void) {
    int fd = accept4(desktop_fd, NULL, NULL, SOCK_NONBLOCK | SOCK_CLOEXEC);
    if (fd < 0) return;
    for (int i = 0; i < MAX_CLIENTS; i++) {
        if (clients[i].fd > 0) continue;
        clients[i] = (struct client){ fd, next_client++, 0, malloc(4096), now() + 60, 0 };
        return;
    }
    write_all(fd, "1 The desktop is busy.\n", 23);
    close(fd);
}
static void client_readable(int i) {
    struct client *c = &clients[i];
    char chunk[16384];
    ssize_t n = read(c->fd, chunk, sizeof chunk);
    if (n <= 0) { if (n == 0 || errno != EAGAIN) drop_client(i, NULL); return; }
    if (c->len + (size_t)n > (1 << 20)) { drop_client(i, "1 Request too large (1 MiB maximum).\n"); return; }
    c->buf = realloc(c->buf, c->len + (size_t)n + 1);
    memcpy(c->buf + c->len, chunk, (size_t)n);
    c->len += (size_t)n;
    char *end = memchr(c->buf, '\n', c->len);
    if (!end || c->sent) return;
    *end = 0;
    struct ucred peer;
    socklen_t plen = sizeof peer;
    int uid = getsockopt(c->fd, SOL_SOCKET, SO_PEERCRED, &peer, &plen) ? -1 : (int)peer.uid;
    size_t size = strlen(c->buf) + 96;
    char *json = malloc(size);
    snprintf(json, size, "{\"type\":\"cli\",\"id\":%u,\"uid\":%d,\"request\":%s}", c->id, uid, c->buf);
    send_text(F_EVENT, 0, json);
    free(json);
    c->sent = 1;
}
static void desktop_reply(uint32_t id, const unsigned char *payload, uint32_t length) {
    for (int i = 0; i < MAX_CLIENTS; i++) {
        if (clients[i].fd <= 0 || clients[i].id != id) continue;
        write_all(clients[i].fd, payload, length);
        write_all(clients[i].fd, "\n", 1);
        drop_client(i, NULL);
        return;
    }
}

/* ---- Main loop ---- */
static unsigned char inbox[1 << 20];
static size_t inlen = 0;

static void handle(int type, uint32_t id, const unsigned char *payload, uint32_t length) {
    struct session *s;
    switch (type) {
    case F_OPEN: open_session(id, payload, length); break;
    case F_CONNECT: connect_channel(id, payload, length); break;
    case F_REPLY: desktop_reply(id, payload, length); break;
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
        if ((s = find_session(id))) {
            if (s->tcp) {
                for (int i = 0; i < MAX_SESSIONS; i++) if (sessions[i] == s) finish_tcp(i, NULL);
            } else { signal_session(s->pid, SIGHUP); s->kill_at = now() + 2; }
        }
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
    case F_SYNC: send_text(F_HELLO, 0, hello); announce_ports(1); break; /* A host that attached late asks again. */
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
            if (sessions[i] && !sessions[i]->tcp && sessions[i]->pid == pid) { sessions[i]->status = status; sessions[i]->status_known = 1; }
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
    for (int i = 0; i < MAX_CLIENTS; i++) clients[i].fd = -1;
    desktop_listen();
    for (;;) {
        struct pollfd fds[MAX_SESSIONS + MAX_CLIENTS + 3];
        int slots[MAX_SESSIONS + MAX_CLIENTS + 3], count = 0;
        fds[count] = (struct pollfd){ port, POLLIN, 0 }; slots[count++] = -1;
        if (helper_out >= 0) { fds[count] = (struct pollfd){ helper_out, POLLIN, 0 }; slots[count++] = -2; }
        if (desktop_fd >= 0) { fds[count] = (struct pollfd){ desktop_fd, POLLIN, 0 }; slots[count++] = -3; }
        for (int i = 0; i < MAX_CLIENTS; i++)
            if (clients[i].fd > 0) { fds[count] = (struct pollfd){ clients[i].fd, POLLIN, 0 }; slots[count++] = -100 - i; }
        for (int i = 0; i < MAX_SESSIONS; i++) {
            struct session *s = sessions[i];
            if (!s || s->eof) continue;
            short events = s->connecting ? POLLOUT : (short)(POLLIN | (s->outlen ? POLLOUT : 0));
            fds[count] = (struct pollfd){ s->master, events, 0 };
            slots[count++] = i;
        }
        int ready = poll(fds, (nfds_t)count, 500);
        if (child_signal) { child_signal = 0; reap(); }
        if (ready > 0) {
            for (int k = 0; k < count; k++) {
                if (!fds[k].revents) continue;
                if (slots[k] == -1) { port_readable(); continue; }
                if (slots[k] == -2) { helper_readable(); continue; }
                if (slots[k] == -3) { desktop_accept(); continue; }
                if (slots[k] <= -100) { if (clients[-100 - slots[k]].fd > 0) client_readable(-100 - slots[k]); continue; }
                struct session *s = sessions[slots[k]];
                if (!s) continue;
                if (s->connecting) { tcp_connected(slots[k]); continue; }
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
        if (t >= ports_at) { ports_at = t + 2; announce_ports(0); }
        for (int i = 0; i < MAX_CLIENTS; i++)
            if (clients[i].fd > 0 && t > clients[i].deadline) drop_client(i, "1 The desktop did not answer.\n");
        for (int i = 0; i < MAX_SESSIONS; i++) {
            struct session *s = sessions[i];
            if (!s) continue;
            if (s->tcp) { if (s->eof) finish_tcp(i, NULL); continue; }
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
