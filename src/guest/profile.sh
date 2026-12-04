# /etc/profile.d/ricedos.sh — shared by every RicedOS login shell.
# Bash builtins only: each extra process costs ~100 ms in the emulator.
export EDITOR="${EDITOR:-vim}"
export PAGER="${PAGER:-less}"
# Links opened by programs (python -m webbrowser, git, npm...) open on the desktop.
export BROWSER="${BROWSER:-xdg-open}"
alias ls='ls --color=auto'
alias ll='ls -alF'
alias la='ls -A'
alias grep='grep --color=auto'
if [ -n "$PS1" ] && [ "${EUID:-0}" != 0 ] && [ ! -e "/run/ricedos/greet/$EUID" ]; then
    : > "/run/ricedos/greet/$EUID" 2>/dev/null
    [ -x /usr/local/bin/ricefetch ] && /usr/local/bin/ricefetch
fi
