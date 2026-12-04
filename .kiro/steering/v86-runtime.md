---
inclusion: fileMatch
fileMatchPattern: ["src/runtime/**/*.ts", "src/LinuxRuntime.ts", "public/sw.js", "public/boot-manifest.json"]
---

# Working in the machine runtime

This code runs in the machine worker and is the only place that touches v86. Read
`DEBUG.md` before changing the boot chain: the first boot failure was blamed on audio,
but the real cause was an HTML page saved as the kernel.

## Rules

- **Type every internal.** Any v86 field or method not in the public API goes into
  `v86-internals.ts` first, then into ARCHITECTURE.md §10. Never use an untyped
  `(emulator as any).x`.
- **Verify before boot.** Assets listed in `boot-manifest.json` are checked by size and
  SHA-256, and the bzImage by its Linux boot header. A new asset adds a manifest entry and
  a check. "It loads in my browser" is not verification.
- **Phases are honest.** `machine.ts` reports `running` only after the agent's HELLO.
  Never mark Linux as running when v86 is merely constructed.
- **Write in place.** `fs.ts` overwrites file bodies in place so the inode, permissions,
  hard links and open guest handles are kept. Do not unlink and recreate a file to write it.
- **Live kernel folders are read-only.** `/dev`, `/proc`, `/sys`, `/run`, `/tmp`
  (`LIVE_MOUNTS`) hide the 9p tree. The bridge refuses writes there; reads go to the agent
  (`live-list`, `live-read`).
- **Protected paths stay protected.** `PROTECTED` in `fs.ts` (`/`, `/etc`, `/usr`, `/home/user`…)
  cannot be deleted or renamed from the desktop.
- **Copies, not views.** The base-file LRU hands out copies because v86 may write into the
  buffer it is given.
- **Flow control on the agent link.** v86 drops host→guest bytes when no receive buffer is
  free and truncates to 4 KiB. Send at most one ≤4 KiB chunk per free buffer
  (`count_requests()`), retry every 4 ms. Never write a large buffer in one call.

## Journal invariants (`journal.ts`)

- One IndexedDB database per base image: `RicedOSRootfs-<sha256(fs.json)[0:16]>`.
- Each save is **one transaction** across the inode and body stores. A killed tab leaves
  the old or the new state, never a mix.
- Restore is **lazy**: a saved body becomes an on-storage inode keyed `journal:<id>` and is
  read only when opened. Boot time must not grow with installed packages.
- The 3 s inode-table fingerprint exists because 9p `setattr` (chmod, chown, truncate,
  utime) has no v86 hook. Do not remove it to "save CPU".

## Verify a change here

```sh
npx tsc --noEmit -p .
npm run test:guest        # agent, PTYs, previews, CLI (13 checks)
npm run test:browser      # full desktop, reload + journal restore
```

If boot time may have moved, run `npm run bench:boot -- prod 3` and update
`TEST_RESULTS.md` with the new number and date.
