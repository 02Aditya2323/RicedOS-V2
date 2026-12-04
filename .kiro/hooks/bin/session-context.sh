#!/bin/sh
# SessionStart: print a short state of the repo so the agent starts from facts.
# Its stdout is added to the agent's context. Never fails the session.
cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)" || exit 0

echo "RicedOS v2 session context"
echo "- branch: $(git branch --show-current 2>/dev/null)"
echo "- uncommitted files: $(git status --short 2>/dev/null | wc -l | tr -d ' ')"
echo "- last commits:"
git log --oneline -5 2>/dev/null | sed 's/^/    /'

v86=$(node -p "require('./package.json').dependencies.v86" 2>/dev/null)
echo "- v86 pinned: ${v86:-unknown} (internals typed in src/runtime/v86-internals.ts)"

if [ -f public/debian-9p/fs.json ]; then
  echo "- Debian 9p tree: present (public/debian-9p)"
else
  echo "- Debian 9p tree: MISSING. Run: npm run rootfs:prepare -- /absolute/path/linux.ext2"
fi
if [ -f public/boot-manifest.json ]; then
  echo "- boot manifest: present. Check assets with: npm run assets:check"
else
  echo "- boot manifest: MISSING. Run: npm run assets:prepare"
fi
exit 0
