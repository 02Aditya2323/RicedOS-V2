#!/bin/sh
# PostFileSave on server/relay.mjs: make sure the relay's safety checks are still there.
# The relay is an open TCP proxy for whoever can reach it; these lines are what keep it
# from reaching the host's private network or being used from other sites.
cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)" || exit 0
file=server/relay.mjs
[ -f "$file" ] || exit 0

missing=""
grep -q "function isPrivateAddress" "$file"     || missing="$missing isPrivateAddress()"
grep -q "RICEDOS_RELAY_PRIVATE" "$file"         || missing="$missing RICEDOS_RELAY_PRIVATE switch"
grep -q "const hostAllowed" "$file"             || missing="$missing hostAllowed() Host/Origin check"
grep -q "req.headers.origin" "$file"            || missing="$missing Origin comparison"
grep -q "isLoopbackPeer(req)" "$file"           || missing="$missing no-Origin loopback rule"
grep -q "RICEDOS_ALLOWED_HOSTS" "$file"         || missing="$missing RICEDOS_ALLOWED_HOSTS"

if [ -n "$missing" ]; then
  echo "Relay safety check failed in $file. Missing:$missing" >&2
  echo "See .kiro/steering/networking-relay.md. Restore the check, then run: npm run test:network" >&2
  exit 1
fi
exit 0
