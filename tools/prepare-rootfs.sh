#!/bin/sh
# Run in the conversion container. The source disk is always mounted read-only.
set -eu
mkdir -p /tree /output/base
debugfs -R 'rdump / /tree' /disk.ext2 >/tmp/extract.log 2>&1
test -x /tree/bin/bash
test -x /tree/usr/bin/python3.7
test -x /tree/usr/bin/i686-linux-gnu-gcc-8
mkdir -p /tree/dev /tree/proc /tree/sys /tree/run /tree/tmp /tree/home/user
cp /tools/guest/rise-init /tree/sbin/rise-init
cp /tools/guest/rise.bashrc /tree/etc/rise.bashrc
chmod 755 /tree/sbin/rise-init
# Virtual filesystems are provided by Linux, not by the JSON store.
python3 /tools/vendor/fs2json.py /tree --exclude /dev --exclude /proc --exclude /sys --out /output/fs.json
python3 /tools/vendor/copy-to-sha256.py /tree /output/base >/tmp/copy.log 2>&1
# Keep empty mountpoints in the metadata even though their old contents are excluded.
python3 - <<'PY'
import json
from pathlib import Path
p = Path('/output/fs.json')
fs = json.loads(p.read_text())
names = {node[0] for node in fs['fsroot']}
for name in ('dev', 'proc', 'sys'):
    if name not in names:
        fs['fsroot'].append([name, 0, 0, 0o40755, 0, 0, []])
p.write_text(json.dumps(fs, separators=(',', ':')))
PY
echo 'Debian rootfs converted successfully.'
du -sh /output/base
