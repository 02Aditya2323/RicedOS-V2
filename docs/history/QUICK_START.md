# Quick start

```sh
npm install
npm run assets:prepare
# Needed only when the generated Debian tree is absent:
npm run rootfs:prepare -- /absolute/path/to/linux.ext2
npm run dev -- --host 127.0.0.1
```

Open http://127.0.0.1:5173. Wait for `root@rise:/home/user#`.

Try `uname -a`, `cat /etc/debian_version`, `python3 --version`, and `gcc --version`.

In the development browser console:

```js
await rise.fs.writeFileText('/home/user/hello.py', "print('Shared files work')\n")
```

Then run `python3 /home/user/hello.py` in the terminal.

Changes reset on reload. Split panes share the same serial console. See [README.md](README.md) for validation and current scope, and [DEBUG.md](DEBUG.md) for the actual initialization fix.
