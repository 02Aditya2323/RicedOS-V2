/* ricedos: control the RicedOS desktop from Linux.
 *
 *   ricedos open <file|folder|url>...   open in the desktop (Files, Code, Viewer, Preview)
 *   ricedos preview <port> [path]       show a web server running in Linux in a window
 *   ricedos notify <title> [body]       desktop notification (also: notify-send)
 *   ricedos copy [text]                 copy text, or standard input, to the clipboard
 *   ricedos theme [name]                apply a rice preset; without a name, list them
 *   ricedos wallpaper <image>           use an image file from Linux as the wallpaper
 *
 * Talks to the RicedOS agent over /run/ricedos/desktop.sock: one JSON line out, one
 * reply line back ("0 message" or "1 error"). Built inside the guest by
 * `npm run guest:build`; source shipped at /usr/local/src/ricedos/ricedos.c. */
#include <errno.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

#define SOCKET_PATH "/run/ricedos/desktop.sock"
#define STDIN_LIMIT (1 << 20)

struct buf { char *data; size_t len, cap; };
static void put(struct buf *b, const char *s, size_t n) {
    if (b->len + n + 1 > b->cap) {
        b->cap = (b->len + n + 1) * 2;
        b->data = realloc(b->data, b->cap);
        if (!b->data) { perror("ricedos"); exit(1); }
    }
    memcpy(b->data + b->len, s, n);
    b->len += n;
    b->data[b->len] = 0;
}
static void puts_(struct buf *b, const char *s) { put(b, s, strlen(s)); }
static void put_json(struct buf *b, const char *s, size_t n) {
    puts_(b, "\"");
    for (size_t i = 0; i < n; i++) {
        unsigned char c = (unsigned char)s[i];
        char esc[8];
        if (c == '"' || c == '\\') { esc[0] = '\\'; esc[1] = (char)c; put(b, esc, 2); }
        else if (c == '\n') puts_(b, "\\n");
        else if (c == '\r') puts_(b, "\\r");
        else if (c == '\t') puts_(b, "\\t");
        else if (c < 0x20) { snprintf(esc, sizeof esc, "\\u%04x", c); puts_(b, esc); }
        else put(b, (const char *)&c, 1);
    }
    puts_(b, "\"");
}

static int usage(void) {
    fputs("usage: ricedos open <file|folder|url>...\n"
          "       ricedos preview <port> [path]\n"
          "       ricedos notify <title> [body]\n"
          "       ricedos copy [text]            (or pipe text in)\n"
          "       ricedos theme [name]\n"
          "       ricedos wallpaper <image>\n", stderr);
    return 2;
}

/* Paths are resolved here, where the caller's working directory is known. */
static int is_url(const char *s) { return strstr(s, "://") != NULL || !strncmp(s, "mailto:", 7); }

int main(int argc, char **argv) {
    const char *self = strrchr(argv[0], '/') ? strrchr(argv[0], '/') + 1 : argv[0];
    const char *cmd;
    int first;
    /* Behave as the standard tools when installed under their names. */
    if (!strcmp(self, "xdg-open") || !strcmp(self, "sensible-browser") || !strcmp(self, "www-browser")) { cmd = "open"; first = 1; }
    else if (!strcmp(self, "notify-send")) { cmd = "notify"; first = 1; }
    else if (!strcmp(self, "pbcopy")) { cmd = "copy"; first = 1; }
    else {
        if (argc < 2 || !strcmp(argv[1], "-h") || !strcmp(argv[1], "--help")) return usage();
        cmd = argv[1];
        first = 2;
    }
    if (strcmp(cmd, "open") && strcmp(cmd, "preview") && strcmp(cmd, "notify") && strcmp(cmd, "copy")
        && strcmp(cmd, "theme") && strcmp(cmd, "wallpaper")) return usage();

    struct buf req = { 0 };
    char cwd[PATH_MAX];
    if (!getcwd(cwd, sizeof cwd)) strcpy(cwd, "/");
    puts_(&req, "{\"cmd\":");
    put_json(&req, cmd, strlen(cmd));
    puts_(&req, ",\"cwd\":");
    put_json(&req, cwd, strlen(cwd));
    puts_(&req, ",\"args\":[");
    int count = 0;
    for (int i = first; i < argc; i++) {
        const char *arg = argv[i];
        /* notify-send options (-u critical, -t 5000, -i icon...) are accepted and ignored. */
        if (!strcmp(cmd, "notify") && arg[0] == '-' && arg[1]) {
            if (strchr("utiac", arg[1]) && !arg[2] && i + 1 < argc) i++;
            continue;
        }
        char resolved[PATH_MAX];
        if ((!strcmp(cmd, "open") || !strcmp(cmd, "wallpaper")) && !is_url(arg)) {
            if (!realpath(arg, resolved)) { fprintf(stderr, "ricedos: %s: %s\n", arg, strerror(errno)); return 1; }
            arg = resolved;
        }
        if (count++) puts_(&req, ",");
        put_json(&req, arg, strlen(arg));
    }
    puts_(&req, "]");
    if (!strcmp(cmd, "copy") && count == 0) {
        if (isatty(0)) { fputs("ricedos copy: pipe text in, or give it as an argument\n", stderr); return 2; }
        struct buf in = { 0 };
        char chunk[65536];
        ssize_t n;
        while ((n = read(0, chunk, sizeof chunk)) > 0) {
            if (in.len + (size_t)n > STDIN_LIMIT) { fputs("ricedos copy: input is larger than 1 MiB\n", stderr); return 1; }
            put(&in, chunk, (size_t)n);
        }
        puts_(&req, ",\"stdin\":");
        put_json(&req, in.data ? in.data : "", in.len);
    }
    if ((!strcmp(cmd, "open") || !strcmp(cmd, "preview") || !strcmp(cmd, "wallpaper") || !strcmp(cmd, "notify")) && count == 0) return usage();
    puts_(&req, "}\n");

    int fd = socket(AF_UNIX, SOCK_STREAM, 0);
    struct sockaddr_un addr = { 0 };
    addr.sun_family = AF_UNIX;
    snprintf(addr.sun_path, sizeof addr.sun_path, "%s", SOCKET_PATH);
    if (fd < 0 || connect(fd, (struct sockaddr *)&addr, sizeof addr)) {
        fprintf(stderr, "ricedos: the desktop is not connected (%s)\n", strerror(errno));
        return 1;
    }
    for (size_t sent = 0; sent < req.len;) {
        ssize_t n = write(fd, req.data + sent, req.len - sent);
        if (n <= 0) { perror("ricedos"); return 1; }
        sent += (size_t)n;
    }
    struct buf reply = { 0 };
    char chunk[4096];
    ssize_t n;
    while ((n = read(fd, chunk, sizeof chunk)) > 0) put(&reply, chunk, (size_t)n);
    close(fd);
    if (!reply.len) { fputs("ricedos: no answer from the desktop\n", stderr); return 1; }
    int failed = reply.data[0] != '0';
    const char *text = reply.len > 2 ? reply.data + 2 : "";
    if (*text && strcmp(text, "\n")) fputs(text, failed ? stderr : stdout);
    return failed;
}
