#!/bin/sh
# Stop: typecheck once at the end of the agent's turn, only when TypeScript changed.
# Silent when clean. On errors, prints the first 40 lines for the agent and exits 1.
cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)" || exit 0

changed=$(git status --porcelain -- 'src/*.ts' 'src/*.tsx' 'vite.config.ts' 'tsconfig.json' 2>/dev/null | wc -l | tr -d ' ')
[ "$changed" = "0" ] && exit 0

out=$(npx --no-install tsc --noEmit -p . 2>&1)
status=$?
if [ $status -ne 0 ]; then
  echo "TypeScript errors after this turn (npx tsc --noEmit -p .):" >&2
  printf '%s\n' "$out" | head -40 >&2
  exit 1
fi
exit 0
