#!/usr/bin/env python3
"""Create a deterministic newc overlay; the kernel supplies static BusyBox."""
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
output = bytearray()

def add(name, data, mode, ino):
    name = name.encode() + b'\0'
    fields = [ino, mode, 0, 0, 1, 0, len(data), 0, 0, 0, 0, len(name), 0]
    output.extend(b'070701' + ''.join(f'{n:08x}' for n in fields).encode())
    output.extend(name)
    output.extend(b'\0' * (-len(output) % 4))
    output.extend(data)
    output.extend(b'\0' * (-len(output) % 4))

add('init', (ROOT / 'tools/guest/init').read_bytes(), 0o100755, 1)
add('TRAILER!!!', b'', 0, 2)
output.extend(b'\0' * (-len(output) % 512))
target = ROOT / 'public/v86/rise-initrd.img'
target.write_bytes(output)
print(f'{target}: {len(output)} bytes')
