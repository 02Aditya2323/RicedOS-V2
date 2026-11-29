export PS1='\[\e[38;5;203m\]root@ricedos\[\e[0m\]:\[\e[38;5;150m\]\w\[\e[0m\]# '
export TERM=xterm-256color
alias ls='ls --color=auto'
echo 'RicedOS rescue console (serial ttyS0, root). Desktop terminals run as "user".'
printf '\036RISE_SHELL_READY\037\n'
