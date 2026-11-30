#!/usr/bin/env python3
"""PTY bridge for agy-web terminals.

stdin  -> pty master (keystrokes)
pty    -> stdout     (terminal output)
fd 3   <- control lines: "resize <rows> <cols>\n"
"""
import os, sys, pty, select, signal, fcntl, termios, struct, errno

cwd = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser('~')
shell = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] else os.environ.get('SHELL') or next((p for p in ['/data/data/com.termux/files/usr/bin/bash', '/bin/bash', '/bin/sh'] if os.path.exists(p)), '/bin/sh')
rows = int(sys.argv[3]) if len(sys.argv) > 3 else 24
cols = int(sys.argv[4]) if len(sys.argv) > 4 else 80

pid, fd = pty.fork()
if pid == 0:
    try:
        os.chdir(cwd)
    except Exception:
        pass
    os.environ['TERM'] = 'xterm-256color'
    os.environ['COLORTERM'] = 'truecolor'
    os.environ.pop('ANTIGRAVITY_AGENT', None)
    os.execvp(shell, [shell, '-l'])


def set_size(r, c):
    try:
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', r, c, 0, 0))
        os.kill(pid, signal.SIGWINCH)
    except Exception:
        pass


set_size(rows, cols)
ctl = 3
try:
    os.fstat(ctl)
except OSError:
    ctl = None

stdin = sys.stdin.fileno()
stdout = sys.stdout.fileno()
ctl_buf = b''
fds = [fd, stdin] + ([ctl] if ctl is not None else [])
while True:
    try:
        r, _, _ = select.select(fds, [], [])
    except InterruptedError:
        continue
    if fd in r:
        try:
            data = os.read(fd, 65536)
        except OSError as e:
            data = b''
        if not data:
            break
        os.write(stdout, data)
    if stdin in r:
        data = os.read(stdin, 65536)
        if not data:
            break
        os.write(fd, data)
    if ctl is not None and ctl in r:
        data = os.read(ctl, 4096)
        if not data:
            fds.remove(ctl)
            ctl = None
        else:
            ctl_buf += data
            while b'\n' in ctl_buf:
                line, ctl_buf = ctl_buf.split(b'\n', 1)
                parts = line.decode().split()
                if len(parts) == 3 and parts[0] == 'resize':
                    set_size(int(parts[1]), int(parts[2]))

try:
    os.kill(pid, signal.SIGHUP)
except Exception:
    pass
try:
    _, status = os.waitpid(pid, 0)
    sys.exit(os.waitstatus_to_exitcode(status) if hasattr(os, 'waitstatus_to_exitcode') else 0)
except Exception:
    sys.exit(0)
