"""RicedOS guest agent. Runs INSIDE the v86 Linux guest as root. Python 3.7.

It owns one virtio-console port (named "virtio-1" by v86) and multiplexes:
  * terminal sessions: real PTYs (job control, resize, full-screen programs),
  * requests: JSON operations only the running kernel can answer
    (processes, signals, Git, system statistics, command execution).

Files never pass through here: the desktop reads and writes the same 9p tree
directly in JavaScript.

Wire format, both directions: <type u8><channel u32 LE><length u32 LE><payload>.
v86 announces every virtio port as a console port, so port 1 is the TTY
/dev/hvc1. It is switched to raw mode for binary-safe framing. v86 drops
host->guest bytes when no guest receive buffer is free; the host therefore
checks buffer availability before each send.
"""
import fcntl, json, os, pwd, grp, select, signal, stat, struct, sys, termios, time, tty
# subprocess and threading cost ~0.5 s to import in the emulator; they load after HELLO.
subprocess = threading = None


def load_late_modules():
    global subprocess, threading
    if threading is None:
        import threading as threading_module
        threading = threading_module
    if subprocess is None:
        import subprocess as subprocess_module
        subprocess = subprocess_module

VERSION = 2
HEADER = struct.Struct('<BII')
# host -> guest
OPEN, DATA, RESIZE, CLOSE, REQUEST, ATTACH, PING, SYNC = 1, 2, 3, 4, 5, 6, 7, 8
# guest -> host
HELLO, OUTPUT, OPENED, EXIT, RESPONSE, PONG = 0x80, 0x82, 0x83, 0x84, 0x85, 0x86

USER = 'user'
SCROLLBACK = 64 * 1024
ENV_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'


def log(message):
    sys.stderr.write('[agent %.2f] %s\n' % (time.monotonic(), message))


def write_if_changed(path, text, mode=None):
    try:
        with open(path) as source:
            if source.read() == text:
                return
    except OSError:
        pass
    with open(path, 'w') as target:
        target.write(text)
    if mode is not None:
        os.chmod(path, mode)


def system_setup():
    """Everything PID 1 would normally do, as direct syscalls: each fork+exec costs
    100-400 ms in the emulator, so this replaces ~30 shell commands. Idempotent:
    it also runs when the agent restarts."""
    import ctypes
    libc = ctypes.CDLL(None, use_errno=True)
    with open('/proc/mounts') as source:
        mounted = {line.split()[1] for line in source}
    nosuid_nodev = 2 | 4
    for fstype, target, flags, data in (('tmpfs', '/run', nosuid_nodev, 'mode=755'),
                                        ('tmpfs', '/tmp', nosuid_nodev, 'mode=1777'),
                                        ('devpts', '/dev/pts', 0, 'gid=5,mode=620,ptmxmode=666'),
                                        ('tmpfs', '/dev/shm', nosuid_nodev, 'mode=1777')):
        if target in mounted:
            continue
        os.makedirs(target, exist_ok=True)
        if libc.mount(fstype.encode(), target.encode(), fstype.encode(), flags, data.encode()) != 0:
            log('mount %s failed: %s' % (target, os.strerror(ctypes.get_errno())))
    os.makedirs('/run/ricedos/greet', exist_ok=True)
    os.chmod('/run/ricedos/greet', 0o1777)
    log_fd = os.open('/run/ricedos/agent.log', os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o644)
    os.dup2(log_fd, 2)
    os.close(log_fd)
    for link, target in (('/dev/ptmx', 'pts/ptmx'), ('/dev/fd', '/proc/self/fd'), ('/dev/stdin', '/proc/self/fd/0'),
                         ('/dev/stdout', '/proc/self/fd/1'), ('/dev/stderr', '/proc/self/fd/2')):
        if not os.path.lexists(link):
            try:
                os.symlink(target, link)
            except OSError as error:
                log('link %s: %s' % (link, error))
    libc.sethostname(b'ricedos', 7)
    write_if_changed('/etc/hostname', 'ricedos\n')
    try:
        with open('/etc/hosts') as source:
            hosts = source.read()
    except OSError:
        hosts = ''
    if 'ricedos' not in hosts:
        write_if_changed('/etc/hosts', '127.0.0.1\tlocalhost\n127.0.1.1\tricedos\n::1\tlocalhost ip6-localhost ip6-loopback\n')
    # The image ships "user" with /bin/sh; give it bash and the usual desktop groups.
    with open('/etc/passwd') as source:
        lines = source.read().splitlines()
    changed = [line[:-len('/bin/sh')] + '/bin/bash' if line.startswith('user:') and line.endswith(':/bin/sh') else line for line in lines]
    if changed != lines:
        write_if_changed('/etc/passwd', '\n'.join(changed) + '\n', 0o644)
    with open('/etc/group') as source:
        lines = source.read().splitlines()
    groups = []
    for line in lines:
        parts = line.split(':')
        if len(parts) == 4 and parts[0] in ('sudo', 'audio', 'video', 'plugdev', 'users') and 'user' not in parts[3].split(','):
            parts[3] = ','.join(filter(None, parts[3].split(',') + ['user']))
        groups.append(':'.join(parts))
    if groups != lines:
        write_if_changed('/etc/group', '\n'.join(groups) + '\n', 0o644)
    # The base image has /home/user owned by root.
    if os.stat('/home/user').st_uid != 1000:
        for root, folders, files in os.walk('/home/user'):
            for name in [root] + [os.path.join(root, item) for item in folders + files]:
                try:
                    os.lchown(name, 1000, 1000)
                except OSError:
                    pass


def after_hello():
    """Work that is not needed for the first terminal; runs on a background thread."""
    try:
        subprocess.run(['ip', 'link', 'set', 'lo', 'up'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        with open('/proc/cmdline') as source:
            if 'rise.net=1' in source.read():
                network_up({})
    except Exception as error:
        log('after_hello: %s' % error)


def find_port(port=1):
    # Console ports register in order, so virtio-console port N is /dev/hvcN.
    path = '/dev/hvc%d' % port
    for _ in range(100):
        if os.path.exists(path):
            return path
        time.sleep(0.1)
    raise SystemExit('RicedOS agent: %s not found' % path)


class NoLock:
    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


class Channel:
    def __init__(self, path):
        self.fd = os.open(path, os.O_RDWR | os.O_NOCTTY)
        if os.isatty(self.fd):
            tty.setraw(self.fd, termios.TCSANOW)
            termios.tcflush(self.fd, termios.TCIFLUSH)  # Stale SYNC probes from the host.
        self.lock = NoLock()  # Replaced by a real lock before any worker thread starts.
        self.pending = b''

    def send(self, kind, channel, payload=b''):
        if isinstance(payload, str):
            payload = payload.encode('utf-8')
        frame = HEADER.pack(kind, channel, len(payload)) + payload
        with self.lock:
            view = memoryview(frame)
            while view:
                try:
                    written = os.write(self.fd, view)
                except InterruptedError:
                    continue
                view = view[written:]

    def send_json(self, kind, channel, value):
        self.send(kind, channel, json.dumps(value, separators=(',', ':'), ensure_ascii=True))

    def read_frames(self):
        chunk = os.read(self.fd, 65536)
        if not chunk:
            return None
        self.pending += chunk
        frames = []
        while len(self.pending) >= HEADER.size:
            kind, channel, length = HEADER.unpack_from(self.pending)
            if len(self.pending) < HEADER.size + length:
                break
            payload = self.pending[HEADER.size:HEADER.size + length]
            self.pending = self.pending[HEADER.size + length:]
            frames.append((kind, channel, payload))
        return frames


class Session:
    def __init__(self, channel_id, pid, master, cwd):
        self.id = channel_id
        self.pid = pid
        self.master = master
        self.cwd = cwd
        self.outbox = b''
        self.ring = bytearray()
        self.status = None
        self.eof = False
        self.hung_up = False
        self.started = time.time()

    def remember(self, data):
        self.ring += data
        if len(self.ring) > SCROLLBACK:
            del self.ring[:len(self.ring) - SCROLLBACK]


def session_members(sid):
    members = []
    for name in os.listdir('/proc'):
        if not name.isdigit():
            continue
        try:
            with open('/proc/' + name + '/stat') as source:
                fields = source.read().rsplit(')', 1)[1].split()
            if int(fields[3]) == sid:
                members.append(int(name))
        except (OSError, ValueError, IndexError):
            pass
    return members


def signal_session(sid, number):
    """Signal every process of a terminal session, including background jobs."""
    for pid in session_members(sid):
        try:
            os.kill(pid, number)
            if number == signal.SIGHUP:
                os.kill(pid, signal.SIGCONT)
        except OSError:
            pass


def user_env(account, extra=None):
    env = {
        'HOME': account.pw_dir, 'USER': account.pw_name, 'LOGNAME': account.pw_name,
        'SHELL': '/bin/bash', 'TERM': 'xterm-256color', 'COLORTERM': 'truecolor',
        'LANG': 'C.UTF-8', 'LC_ALL': 'C.UTF-8', 'PATH': ENV_PATH, 'EDITOR': 'vim',
        'RICEDOS': '1', 'HOSTNAME': 'ricedos',
    }
    if isinstance(extra, dict):
        for key, value in extra.items():
            if isinstance(key, str) and isinstance(value, str) and key.isidentifier():
                env[key] = value
    return env


def decode_open(payload):
    """<cols u16><rows u16> cwd NUL user [NUL argv...] (shared with agent.c)."""
    cols, rows = struct.unpack('<HH', payload[:4])
    parts = payload[4:].decode('utf-8', 'replace').split('\0')
    options = dict(cols=cols, rows=rows, cwd=parts[0] if parts else '', user=parts[1] if len(parts) > 1 and parts[1] else USER)
    if len(parts) > 2 and parts[2]:
        options['command'] = parts[2:]
    return options


def set_winsize(fd, cols, rows):
    try:
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', max(1, rows), max(1, cols), 0, 0))
    except OSError:
        pass


def drop_privileges(account):
    os.setgroups([g.gr_gid for g in grp.getgrall() if account.pw_name in g.gr_mem] + [account.pw_gid])
    os.setgid(account.pw_gid)
    os.setuid(account.pw_uid)


def spawn_shell(options):
    account = pwd.getpwnam(options.get('user') or USER)
    cwd = options.get('cwd') or account.pw_dir
    if not isinstance(cwd, str) or not os.path.isdir(cwd):
        cwd = account.pw_dir
    cols, rows = int(options.get('cols') or 80), int(options.get('rows') or 24)
    command = options.get('command')
    pid, master = os.forkpty()
    if pid == 0:
        try:
            set_winsize(0, cols, rows)
            if account.pw_uid != 0:
                drop_privileges(account)
            os.chdir(cwd)
            env = user_env(account, options.get('env'))
            env['PWD'] = cwd
            if isinstance(command, list) and command and all(isinstance(a, str) for a in command):
                os.execvpe(command[0], command, env)
            os.execve('/bin/bash', ['-bash'], env)
        except BaseException as error:
            os.write(2, ('RicedOS: cannot start shell: %s\r\n' % error).encode())
        os._exit(127)
    fcntl.fcntl(master, fcntl.F_SETFL, fcntl.fcntl(master, fcntl.F_GETFL) | os.O_NONBLOCK)
    set_winsize(master, cols, rows)
    return pid, master, cwd


# ---- Requests (run on worker threads; never touch sessions) -----------------

def home_folder(value):
    if not isinstance(value, str) or not value.startswith('/') or '\0' in value:
        raise ValueError('Use an absolute path.')
    value = os.path.normpath(value)
    if value != '/home/user' and not value.startswith('/home/user/'):
        raise ValueError('Choose a folder inside /home/user.')
    return value


def as_user(account):
    def prepare():
        drop_privileges(account)
    return prepare


def git_run(folder, args, timeout=30):
    account = pwd.getpwnam(USER)
    try:
        result = subprocess.run(['git', '-C', folder] + args, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                timeout=timeout, check=False, env=user_env(account), preexec_fn=as_user(account))
    except FileNotFoundError:
        raise ValueError('Git is not installed in this Linux image.')
    except subprocess.TimeoutExpired:
        raise ValueError('Git took too long. Try the command in Terminal.')
    return result


def git_root(folder):
    result = git_run(folder, ['rev-parse', '--show-toplevel'])
    if result.returncode:
        raise ValueError('This folder is not inside a Git repository.')
    root = os.fsdecode(result.stdout.strip())
    home_folder(root)
    return root


def git_relative(root, value):
    if not isinstance(value, str) or not value or '\0' in value or os.path.isabs(value):
        raise ValueError('Choose a repository-relative file.')
    candidate = os.path.normpath(os.path.join(root, value))
    if os.path.commonpath((root, candidate)) != root or candidate == root:
        raise ValueError('The file must be inside this repository.')
    return os.path.relpath(candidate, root)


def git_operation(req):
    folder = home_folder(req.get('path'))
    if not os.path.isdir(folder):
        raise ValueError('Choose an existing folder.')
    action = req['op']
    if action == 'git-init':
        if git_run(folder, ['rev-parse', '--show-toplevel']).returncode == 0:
            raise ValueError('This folder is already inside a Git repository.')
        result = git_run(folder, ['init'])
        if result.returncode:
            raise ValueError(os.fsdecode(result.stderr).strip() or 'Git init failed.')
        return True
    root = git_root(folder)
    if action == 'git-status':
        result = git_run(root, ['status', '--porcelain=v1', '-z', '--untracked-files=normal'])
        if result.returncode:
            raise ValueError(os.fsdecode(result.stderr).strip() or 'Git status failed.')
        branch = git_run(root, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
        name = os.fsdecode(branch.stdout).strip() if branch.returncode == 0 else 'detached HEAD'
        author_name = git_run(root, ['config', '--local', '--get', 'user.name'])
        author_email = git_run(root, ['config', '--local', '--get', 'user.email'])
        entries, records, index = [], result.stdout.split(b'\0'), 0
        while index < len(records) and records[index]:
            record = records[index]
            if len(record) < 4 or record[2:3] != b' ':
                raise ValueError('Git returned an unexpected status record.')
            status = record[:2].decode('ascii', 'replace')
            entry = dict(status=status, path=os.fsdecode(record[3:]))
            if 'R' in status or 'C' in status:
                index += 1
                if index >= len(records):
                    raise ValueError('Git returned an incomplete rename record.')
                entry['oldPath'] = os.fsdecode(records[index])
            entries.append(entry)
            index += 1
        return dict(root=root, branch=name, entries=entries[:400], truncated=len(entries) > 400,
                    authorName=os.fsdecode(author_name.stdout).strip() if author_name.returncode == 0 else '',
                    authorEmail=os.fsdecode(author_email.stdout).strip() if author_email.returncode == 0 else '')
    if action == 'git-identity':
        author_name = str(req.get('authorName', '')).strip()
        author_email = str(req.get('authorEmail', '')).strip()
        if not author_name or not author_email or len(author_name) > 120 or len(author_email) > 200 \
                or '\n' in author_name + author_email or '\0' in author_name + author_email:
            raise ValueError('Enter a name and email for this repository.')
        for key, value in (('user.name', author_name), ('user.email', author_email)):
            result = git_run(root, ['config', '--local', key, value])
            if result.returncode:
                raise ValueError(os.fsdecode(result.stderr).strip() or 'Could not save Git identity.')
        return True
    if action == 'git-commit':
        message = str(req.get('message', '')).strip()
        if not message or len(message) > 200 or '\0' in message or '\n' in message:
            raise ValueError('Enter a single-line commit message (up to 200 characters).')
        result = git_run(root, ['commit', '-m', message], timeout=60)
    else:
        relative = git_relative(root, req.get('file'))
        if action == 'git-stage':
            result = git_run(root, ['add', '--', relative])
        elif action == 'git-unstage':
            result = git_run(root, ['reset', '--', relative])
        elif action == 'git-diff':
            args = ['diff', '--no-ext-diff'] + (['--cached'] if req.get('staged') else [])
            result = git_run(root, args + ['--', relative])
            if result.returncode:
                raise ValueError(os.fsdecode(result.stderr).strip() or 'Git diff failed.')
            limit = 256 * 1024
            return os.fsdecode(result.stdout[:limit]) + ('\n[Diff truncated]' if len(result.stdout) > limit else '')
        else:
            raise ValueError('Unknown Git operation.')
    if result.returncode:
        raise ValueError(os.fsdecode(result.stderr).strip() or os.fsdecode(result.stdout).strip() or 'Git command failed.')
    return os.fsdecode(result.stdout).strip() or True


def process_list():
    processes = []
    try:
        page_size, ticks = os.sysconf('SC_PAGE_SIZE'), os.sysconf('SC_CLK_TCK')
    except (ValueError, OSError):
        page_size, ticks = 4096, 100
    users = {}
    for name in os.listdir('/proc'):
        if not name.isdigit():
            continue
        try:
            with open('/proc/' + name + '/stat') as source:
                raw = source.read()
            end = raw.rfind(')')
            fields = raw[end + 2:].split()
            command = raw[raw.find('(') + 1:end]
            try:
                with open('/proc/' + name + '/cmdline', 'rb') as source:
                    cmdline = source.read(2048).replace(b'\0', b' ').decode('utf-8', 'replace').strip()
            except OSError:
                cmdline = ''
            uid = os.stat('/proc/' + name).st_uid
            if uid not in users:
                try:
                    users[uid] = pwd.getpwuid(uid).pw_name
                except KeyError:
                    users[uid] = str(uid)
            processes.append(dict(pid=int(name), ppid=int(fields[1]), state=fields[0], started=fields[19],
                                  command=cmdline or '[%s]' % command, user=users[uid],
                                  cpuSeconds=round((int(fields[11]) + int(fields[12])) / ticks, 2),
                                  rssBytes=max(0, int(fields[21])) * page_size if len(fields) > 21 else 0,
                                  kernel=not cmdline))
        except (OSError, ValueError, IndexError):
            continue
    return sorted(processes, key=lambda item: item['pid'])[:400]


def process_signal(req):
    pid = int(req['pid'])
    if pid <= 1 or pid == os.getpid() or pid == os.getppid():
        raise ValueError('This process is required by the desktop.')
    with open('/proc/%d/stat' % pid) as source:
        fields = source.read().rsplit(')', 1)[1].split()
    if fields[19] != req.get('started'):
        raise ValueError('The process changed. Refresh before trying again.')
    number = {'terminate': signal.SIGTERM, 'kill': signal.SIGKILL, 'pause': signal.SIGSTOP,
              'resume': signal.SIGCONT}.get(req.get('action'))
    if number is None:
        raise ValueError('Unsupported process action.')
    os.kill(pid, number)
    return True


def read_text(path, limit=65536):
    with open(path, 'rb') as source:
        return source.read(limit).decode('utf-8', 'replace')


def system_info():
    memory = {}
    for line in read_text('/proc/meminfo').splitlines():
        key, _, rest = line.partition(':')
        parts = rest.split()
        if parts:
            memory[key] = int(parts[0]) * 1024
    cpu = [int(x) for x in read_text('/proc/stat').splitlines()[0].split()[1:]]
    idle = cpu[3] + (cpu[4] if len(cpu) > 4 else 0)
    uname = os.uname()
    disk = os.statvfs('/')
    return dict(
        kernel='%s %s' % (uname.sysname, uname.release), machine=uname.machine, hostname=uname.nodename,
        uptime=float(read_text('/proc/uptime').split()[0]), load=[float(x) for x in read_text('/proc/loadavg').split()[:3]],
        memTotal=memory.get('MemTotal', 0), memAvailable=memory.get('MemAvailable', memory.get('MemFree', 0)),
        cpuTotal=sum(cpu), cpuIdle=idle,
        cpuModel=next((line.split(':', 1)[1].strip() for line in read_text('/proc/cpuinfo').splitlines()
                       if line.startswith('model name')), 'x86'),
        diskTotal=disk.f_blocks * disk.f_frsize, diskFree=disk.f_bavail * disk.f_frsize,
        distro=next((line.split('=', 1)[1].strip().strip('"') for line in read_text('/etc/os-release').splitlines()
                     if line.startswith('PRETTY_NAME=')), 'Linux'),
    )


def execute(req):
    argv = req.get('argv')
    if not isinstance(argv, list) or not argv or not all(isinstance(a, str) for a in argv):
        raise ValueError('Expected an argument list.')
    account = pwd.getpwnam(req.get('user') or USER)
    cwd = req.get('cwd') or account.pw_dir
    timeout = min(float(req.get('timeout') or 30), 300)
    stdin = req.get('input')
    try:
        result = subprocess.run(argv, cwd=cwd, input=stdin.encode() if isinstance(stdin, str) else None,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout,
                                env=user_env(account), preexec_fn=as_user(account) if account.pw_uid else None)
    except FileNotFoundError:
        raise ValueError('%s: command not found' % argv[0])
    except subprocess.TimeoutExpired:
        raise ValueError('The command took longer than %d seconds.' % timeout)
    limit = 1024 * 1024
    return dict(status=result.returncode, stdout=os.fsdecode(result.stdout[:limit]), stderr=os.fsdecode(result.stderr[:limit]))


def network_up(req):
    """Static configuration for v86's built-in virtual router (fetch or Wisp backend)."""
    commands = [['ip', 'link', 'set', 'eth0', 'up'], ['ip', 'addr', 'flush', 'dev', 'eth0'],
                ['ip', 'addr', 'add', '192.168.86.100/24', 'dev', 'eth0'],
                ['ip', 'route', 'replace', 'default', 'via', '192.168.86.1']]
    for command in commands:
        subprocess.run(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
    with open('/etc/resolv.conf', 'w') as target:
        target.write('nameserver 192.168.86.1\n')
    return dict(address='192.168.86.100')


LIVE_ROOTS = ('/dev', '/proc', '/sys', '/run', '/tmp')


def live_path(value):
    if not isinstance(value, str) or not value.startswith('/') or '\0' in value:
        raise ValueError('Use an absolute path.')
    value = os.path.normpath(value)
    if not any(value == root or value.startswith(root + '/') for root in LIVE_ROOTS):
        raise ValueError('Only live kernel folders are read through the agent.')
    return value


def live_list(req):
    folder = live_path(req.get('path'))
    entries = []
    with os.scandir(folder) as scan:
        for entry in scan:
            try:
                info = entry.stat(follow_symlinks=False)
                directory = entry.is_dir()
            except OSError:
                info, directory = None, False
            entries.append(dict(name=entry.name, path=os.path.join(folder, entry.name), directory=directory,
                                symlink=entry.is_symlink(), size=info.st_size if info else 0,
                                modified=info.st_mtime if info else 0,
                                mode=stat.filemode(info.st_mode) if info else '?---------', virtual=True))
            if len(entries) >= 5000:
                break
    return sorted(entries, key=lambda e: (not e['directory'], e['name'].lower()))


def live_read(req):
    target = live_path(req.get('path'))
    if os.path.isdir(target):
        raise ValueError('This is a folder.')
    fd = os.open(target, os.O_RDONLY | os.O_NONBLOCK)
    try:
        data = b''
        while len(data) <= 2 * 1024 * 1024:
            chunk = os.read(fd, 65536)
            if not chunk:
                break
            data += chunk
    finally:
        os.close(fd)
    if len(data) > 2 * 1024 * 1024:
        raise ValueError('The file exceeds the size limit (2 MiB).')
    if b'\0' in data:
        data = data.replace(b'\0', b'\n')
    return dict(text=data.decode('utf-8', 'replace'))


def operation(req):
    op = req.get('op')
    if op == 'live-list':
        return live_list(req)
    if op == 'live-read':
        return live_read(req)
    if op == 'processes':
        return process_list()
    if op == 'process-signal':
        return process_signal(req)
    if op == 'sysinfo':
        return system_info()
    if op == 'exec':
        return execute(req)
    if op == 'net-up':
        return network_up(req)
    if op == 'sync':
        os.sync()
        return True
    if isinstance(op, str) and op.startswith('git-'):
        return git_operation(req)
    raise ValueError('Unknown operation: %s' % op)


# ---- Main loop -------------------------------------------------------------

class Agent:
    def __init__(self, port):
        self.port = Channel(port)
        self.sessions = {}
        self.by_fd = {}

    def send_hello(self):
        sessions = [dict(id=s.id, pid=s.pid) for s in self.sessions.values()]
        self.port.send_json(HELLO, 0, dict(version=VERSION, pid=os.getpid(), sessions=sessions,
                                           python=sys.version.split()[0]))

    def respond(self, request_id, payload):
        load_late_modules()
        try:
            req = json.loads(payload.decode('utf-8'))
            result = dict(ok=True, value=operation(req))
        except Exception as error:  # Report every failure to the desktop.
            result = dict(ok=False, error=str(error) or error.__class__.__name__)
        self.port.send_json(RESPONSE, request_id, result)

    def open_session(self, channel_id, payload):
        if channel_id in self.sessions:
            self.close_session(channel_id)
        try:
            pid, master, cwd = spawn_shell(decode_open(payload))
        except Exception as error:
            self.port.send_json(EXIT, channel_id, dict(status=127, error=str(error)))
            return
        session = Session(channel_id, pid, master, cwd)
        self.sessions[channel_id] = session
        self.by_fd[master] = session
        self.port.send_json(OPENED, channel_id, dict(pid=pid, cwd=cwd))

    def close_session(self, channel_id):
        session = self.sessions.get(channel_id)
        if not session:
            return
        signal_session(session.pid, signal.SIGHUP)
        # Programs that ignore SIGHUP are stopped shortly afterwards.
        load_late_modules()
        threading.Timer(2.0, signal_session, (session.pid, signal.SIGKILL)).start()

    def finish(self, session):
        self.by_fd.pop(session.master, None)
        self.sessions.pop(session.id, None)
        try:
            os.close(session.master)
        except OSError:
            pass
        status = session.status if session.status is not None else 0
        if os.WIFSIGNALED(status):
            result = dict(status=128 + os.WTERMSIG(status), signal=os.WTERMSIG(status))
        else:
            result = dict(status=os.WEXITSTATUS(status))
        self.port.send_json(EXIT, session.id, result)

    def handle(self, kind, channel_id, payload):
        if kind == DATA:
            session = self.sessions.get(channel_id)
            if session:
                session.outbox += payload
                self.flush(session)
        elif kind == OPEN:
            self.open_session(channel_id, payload)
        elif kind == RESIZE and len(payload) >= 4:
            session = self.sessions.get(channel_id)
            if session:
                cols, rows = struct.unpack('<HH', payload[:4])
                set_winsize(session.master, cols, rows)
                try:
                    os.killpg(os.tcgetpgrp(session.master), signal.SIGWINCH)
                except OSError:
                    pass
        elif kind == CLOSE:
            self.close_session(channel_id)
        elif kind == ATTACH:
            session = self.sessions.get(channel_id)
            if session:
                self.port.send(OUTPUT, channel_id, bytes(session.ring))
            else:
                self.port.send_json(EXIT, channel_id, dict(status=0, missing=True))
        elif kind == REQUEST:
            load_late_modules()
            threading.Thread(target=self.respond, args=(channel_id, payload), daemon=True).start()
        elif kind == PING:
            self.port.send(PONG, channel_id, payload)
        elif kind == SYNC:
            self.send_hello()

    def flush(self, session):
        while session.outbox:
            try:
                written = os.write(session.master, session.outbox[:4096])
            except BlockingIOError:
                return
            except OSError:
                session.outbox = b''
                return
            session.outbox = session.outbox[written:]

    def reap(self):
        while True:
            try:
                pid, status = os.waitpid(-1, os.WNOHANG)
            except ChildProcessError:
                return
            if not pid:
                return
            for session in self.sessions.values():
                if session.pid == pid:
                    session.status = status

    def run(self):
        signal.signal(signal.SIGCHLD, lambda *_: None)
        log('hello')
        self.send_hello()
        load_late_modules()
        self.port.lock = threading.Lock()
        threading.Thread(target=after_hello, daemon=True).start()
        while True:
            readers = [self.port.fd] + list(self.by_fd)
            writers = [s.master for s in self.sessions.values() if s.outbox]
            try:
                readable, writable, _ = select.select(readers, writers, [], 1.0)
            except InterruptedError:
                readable, writable = [], []
            self.reap()
            for fd in writable:
                session = self.by_fd.get(fd)
                if session:
                    self.flush(session)
            for fd in readable:
                if fd == self.port.fd:
                    frames = self.port.read_frames()
                    if frames is None:
                        time.sleep(0.05)  # Host side closed; keep the port open.
                        continue
                    for kind, channel_id, payload in frames:
                        self.handle(kind, channel_id, payload)
                    continue
                session = self.by_fd.get(fd)
                if not session:
                    continue
                try:
                    data = os.read(fd, 16384)
                except BlockingIOError:
                    continue
                except OSError:  # EIO: every process holding the PTY slave has exited.
                    data = b''
                if data:
                    session.remember(data)
                    self.port.send(OUTPUT, session.id, data)
                else:
                    session.eof = True
            for session in list(self.sessions.values()):
                if session.eof and session.status is None:
                    try:
                        pid, status = os.waitpid(session.pid, os.WNOHANG)
                        if pid:
                            session.status = status
                    except ChildProcessError:
                        session.status = 0
                if session.eof and session.status is not None:
                    self.finish(session)
                elif session.status is not None and not session.hung_up:
                    # The shell exited but a background job still holds the PTY open.
                    session.hung_up = True
                    signal_session(session.pid, signal.SIGHUP)
                    load_late_modules()
                    threading.Timer(2.0, signal_session, (session.pid, signal.SIGKILL)).start()


def helper_main():
    """Request helper behind the native agent (agent.c): frames on stdin/stdout."""
    load_late_modules()
    lock = threading.Lock()

    def send(kind, channel, value):
        payload = json.dumps(value, separators=(',', ':'), ensure_ascii=True).encode()
        frame = HEADER.pack(kind, channel, len(payload)) + payload
        with lock:
            view = memoryview(frame)
            while view:
                view = view[os.write(1, view):]

    def respond(request_id, payload):
        try:
            result = dict(ok=True, value=operation(json.loads(payload.decode('utf-8'))))
        except Exception as error:
            result = dict(ok=False, error=str(error) or error.__class__.__name__)
        send(RESPONSE, request_id, result)

    threading.Thread(target=after_hello, daemon=True).start()
    pending = b''
    while True:
        chunk = os.read(0, 65536)
        if not chunk:
            return
        pending += chunk
        while len(pending) >= HEADER.size:
            kind, channel, length = HEADER.unpack_from(pending)
            if len(pending) < HEADER.size + length:
                break
            payload = pending[HEADER.size:HEADER.size + length]
            pending = pending[HEADER.size + length:]
            if kind == REQUEST:
                threading.Thread(target=respond, args=(channel, payload), daemon=True).start()


if __name__ == '__main__':
    if '--helper' in sys.argv:
        helper_main()
        sys.exit(0)
    log('start')
    if os.getuid() == 0:
        try:
            system_setup()
        except Exception as error:
            log('system setup: %s' % error)
    log('setup done')
    Agent(sys.argv[1] if len(sys.argv) > 1 else find_port()).run()
