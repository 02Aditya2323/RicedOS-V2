#!/usr/bin/env python3
"""Check every referenced file, not just whether fs.json exists."""
import hashlib
import json
import pathlib
import stat
import struct
import sys

root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'public/debian-9p')
fs = json.loads((root / 'fs.json').read_text())
assert fs['version'] == 3, 'Unsupported manifest version'
entries = {}
verified = {}

def walk(nodes, parent=''):
    for node in nodes:
        name, size, mtime, mode, uid, gid, *target = node
        assert name not in ('', '.', '..') and '/' not in name, f'Invalid name: {name}'
        path = parent + '/' + name
        assert path not in entries, f'Duplicate path: {path}'
        entries[path] = node
        if stat.S_ISDIR(mode):
            walk(target[0], path)
        elif stat.S_ISREG(mode):
            filename = target[0]
            assert pathlib.PurePosixPath(filename).name == filename
            if filename not in verified:
                data = (root / 'base' / filename).read_bytes()
                assert hashlib.sha256(data).hexdigest()[:10] + '.bin' == filename, f'Bad content hash: {filename}'
                verified[filename] = len(data)
            assert verified[filename] == size, f'Size mismatch: {path}'

walk(fs['fsroot'])
for path in ('/dev', '/proc', '/sys', '/home/user', '/sbin/rise-init', '/etc/rise.bashrc', '/bin/bash', '/usr/bin/python3.7', '/usr/bin/i686-linux-gnu-gcc-8'):
    assert path in entries, f'Missing required path: {path}'
for path in ('/bin/bash', '/usr/bin/python3.7', '/usr/bin/i686-linux-gnu-gcc-8'):
    data = (root / 'base' / entries[path][6]).read_bytes()
    assert data[:5] == b'\x7fELF\x01' and struct.unpack_from('<H', data, 18)[0] == 3, f'Not i386 ELF: {path}'
print(f'Rootfs verified: {len(entries)} entries, {len(verified)} unique files, {sum(verified.values()):,} bytes.')
