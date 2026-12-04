/*
 * sudo for RicedOS: a passwordless, setuid-root launcher for the single-user
 * VM that runs entirely inside the browser tab. It supports the common forms:
 *   sudo CMD...        sudo -u USER CMD...     sudo -i     sudo -s
 *   sudo -E CMD...     sudo -- CMD...
 * Built inside the guest by tools/build-guest.mjs and shipped as /usr/local/bin/sudo.
 */
#define _GNU_SOURCE
#include <grp.h>
#include <pwd.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static void usage(void) {
    fputs("usage: sudo [-E] [-u user] [-i | -s] [--] [command [args...]]\n", stderr);
    exit(1);
}

int main(int argc, char **argv) {
    const char *target = "root";
    int login = 0, shell = 0, keep_env = 0, i = 1;
    for (; i < argc && argv[i][0] == '-'; i++) {
        if (!strcmp(argv[i], "--")) { i++; break; }
        else if (!strcmp(argv[i], "-u") && i + 1 < argc) target = argv[++i];
        else if (!strcmp(argv[i], "-i")) login = 1;
        else if (!strcmp(argv[i], "-s")) shell = 1;
        else if (!strcmp(argv[i], "-E")) keep_env = 1;
        else if (!strcmp(argv[i], "-n") || !strcmp(argv[i], "-H") || !strcmp(argv[i], "-k")) continue;
        else if (!strcmp(argv[i], "-v") || !strcmp(argv[i], "-V")) { puts("RicedOS sudo 1.0"); return 0; }
        else usage();
    }
    if (i >= argc && !login && !shell) usage();
    struct passwd *pw = getpwnam(target);
    if (!pw) { fprintf(stderr, "sudo: unknown user %s\n", target); return 1; }
    if (initgroups(pw->pw_name, pw->pw_gid) || setgid(pw->pw_gid) || setuid(pw->pw_uid)) {
        perror("sudo");
        return 1;
    }
    const char *sh = pw->pw_shell && *pw->pw_shell ? pw->pw_shell : "/bin/sh";
    if (!keep_env || login) {
        setenv("HOME", pw->pw_dir, 1);
        setenv("USER", pw->pw_name, 1);
        setenv("LOGNAME", pw->pw_name, 1);
        setenv("SHELL", sh, 1);
    }
    setenv("SUDO_USER", "user", 1);
    /* `sudo VAR=value command`, as with the real sudo. */
    while (i < argc && strchr(argv[i], '=') && argv[i][0] != '=' && argv[i][0] != '-') {
        char *eq = strchr(argv[i], '=');
        *eq = 0;
        setenv(argv[i], eq + 1, 1);
        *eq = '=';
        i++;
    }
    if (i >= argc && !login && !shell) usage();
    if (login) {
        if (chdir(pw->pw_dir)) { /* keep the current folder */ }
        if (i >= argc) execl(sh, "-sh", (char *)NULL);
        else { execl(sh, "-sh", "-c", argv[i], (char *)NULL); }
    } else if (shell && i >= argc) {
        execl(sh, sh, (char *)NULL);
    } else {
        execvp(argv[i], argv + i);
    }
    fprintf(stderr, "sudo: %s: command not found\n", i < argc ? argv[i] : sh);
    return 127;
}
