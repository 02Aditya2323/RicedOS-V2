# Rise OS: Final Architecture and Execution Plan (v86)

Capstone research context and build plan. Written 21 November 2026.

## 1. Decision in one paragraph

Rise OS keeps its own JavaScript desktop (windows, dock, animations, file manager, terminal UI). Underneath it, **v86** (a browser PC emulator, 32-bit x86) boots a **real Linux kernel**. Linux's root filesystem is a **9p filesystem that lives inside JavaScript memory**, so the desktop can read and write every file Linux sees (`/etc`, `/home`, `/usr`) by calling functions directly, with no helper program and no message passing. Files load **on demand** over HTTP, so the user gets a shell before the whole image is downloaded. Changes are saved to **IndexedDB**, so everything persists client-side.

This replaces the CheerpX execution layer. The desktop assets stay.

## In plain words

Your desktop is the screen. Linux is a real computer running quietly inside it. They share one set of files, so what you click and what you type always agree.

```
  YOU, in the browser
        |
  RISE OS DESKTOP  (your own JS: windows, dock, file manager, terminal window)
        |                                   |
   click a folder                      type a command
        |                                   |
        v                                   v
  THE FILES  <------- same files ------->  LINUX
  (kept in browser memory,                (a real Linux inside v86,
   each file loaded only                   runs your commands,
   when someone opens it)                  python, gcc, ls ...)
        |
        v
  SAVED IN YOUR BROWSER (IndexedDB)
  so your work is still there after a reload
```

Three things to remember: the files live in JavaScript so your file manager reads them instantly; Linux sees the same files through a built-in 9p link; and only changes are saved, because the base system never changes.

## 2. Why v86, and what was ruled out

| Option | Result |
| --- | --- |
| QEMU-WASM | Rejected for now. Experimental and slow. No built-in lazy loading and no built-in guest-to-JS filesystem access; both would be custom work. The demo preloads the whole image and a large memory block. |
| v86 | **Chosen.** Lazy per-file loading and a JS-owned root filesystem are documented built-in features. |
| v64 (x86-64 fork of v86) | Kept as a future 64-bit upgrade. Same API names, but a young one-person fork. I could not open its filesystem docs, so it is unverified. |
| brintOS, guest-agent-only designs | Not needed. They solve problems v86 already solves. |

Your current CheerpX setup is 32-bit, so v86's 32-bit limit is not a step backward.

## 3. What the v86 source confirms

I read v86's `starter.js` (official repository), its in-memory filesystem (`lib/filesystem.js`, from a mirror of the repository), its filesystem docs and its typings. Everything below is confirmed in that code.

- **The filesystem handle is `emulator.fs9p`.** It is an in-memory Unix filesystem: every inode keeps size, mode, owner, times and, for folders, a name-to-inode map.
- **Listing and reading:** `read_dir(path)` returns names; `read_file(path)` returns the bytes (async); `SearchPath(path)` and `GetInode(id)` give size, mode, uid, gid, times and link target.
- **Changing files:** `CreateBinaryFile`, `CreateDirectory`, `CreateSymlink`, `Rename` (returns 0 or a negative error), `Unlink`, `DeleteNode(path)` (recursive), `Write`, `ChangeSize`. Another filesystem can be mounted under a folder with `Mount(path, fs)`.
- **Lazy loading:** files from `fs.json` stay "on storage" with a sha256 and are fetched from `baseurl` the first time they are read (zstd supported). A fetched file's cached copy is released when it is closed, so memory stays modest. Modified files are held in memory.
- **Boot from the tree:** the option `bzimage_initrd_from_filesystem` boots the kernel and initramfs found in the tree (`/boot`), with no separate download.
- **State:** `fs9p.get_state()` and `set_state()` serialise the tree plus only the modified file data. A full `save_state` image overrides `basefs` when restored.
- **Channels:** `serial_send_bytes(port, bytes)` is binary-safe; extra serial ports (`uart1` to `uart3`) and a `virtio_console` option exist; built-in xterm.js adapters exist for the console.
- **Disk mode:** `hda` supports async chunked loading (`async`, `fixed_chunk_size`), the 206-style approach.
- **Networking:** fetch, Wisp and in-browser adapters are present.

**Not proven by reading code:** the change-notification method `NotifyListeners` is an empty stub in the version I read, but it is called on every create, write, delete and rename, so it can be overridden to get a change feed. Booting a real Debian tree on a 9p root, speed, and the event names of the extra serial and virtio channels still need a live test. Section 12 lists each one.

## 4. Architecture

```
+---------------------------------------------------------+
|                  RISE OS (your JS desktop)              |
|  Windows | Dock | Animations | File Manager | Notes      |
|  Terminal window (xterm.js)                             |
+--------+------------------+-----------------+-----------+
         |                  |                 |
   serial0 / hvc0     riseFS bridge     control channel
   (terminal bytes)   (direct JS calls) (virtio-console,
         |                  |            optional)
+--------v------------------v-----------------v-----------+
|  v86 emulator (x86 32-bit PC, wasm JIT)                 |
|  Linux kernel + Debian userspace                        |
|  Root = 9p filesystem (host9p)                          |
+----------------------------+----------------------------+
                             |
+----------------------------v----------------------------+
|  In-memory filesystem in JS  <-- lazy HTTP base files   |
|            |                                            |
|            +--> IndexedDB (changes, snapshots)          |
+---------------------------------------------------------+
```

There are exactly three channels between desktop and Linux:

1. **Terminal**: bytes between xterm.js and the Linux console (`serial0_send` and the serial output event, or the virtio console).
2. **Filesystem**: the riseFS bridge. This is the main one, and it is not a channel in the message-passing sense. The desktop and Linux share the same data structure.
3. **Control** (optional, later): a tiny guest program on the virtio console that answers questions only the kernel can answer (`/proc`, `/sys`, process list, command execution with exit codes).

Linux owns processes, users, permissions and services. Your JS owns every pixel of the desktop.

## 5. Filesystem design

**Mode A (primary): 9p root in JS memory**

- Linux boots with the 9p root arguments above. Use v86's own kernel image, which is built with 9p and virtio support, as the safe first try. v86 can also boot the kernel and initramfs straight from the 9p tree, but a Debian initramfs must include 9p support first. That is on the validation list.
- The image is converted once, offline: take your Debian image, extract its file tree, run `fs2json.py` to get `fs.json`, and `copy-to-sha256.py` to get the file store. At runtime, `fs.json` (the directory tree and metadata) loads at start, and each file body is fetched the first time Linux opens it.
- The Debian tree must be **i386**. Check with `file` on a binary such as `/bin/ls`.
- Extracting an ext2 image needs Linux (a Docker container or a Linux VM on your Mac). macOS cannot mount ext2 natively.
- Because files are fetched only when used, the image can contain `gcc`, `python3`, `vim` and more at almost no startup cost. Nobody downloads them until they run them.
- Files are named by hash, so they cache well and never go stale. Serve them with long cache headers.
- Mount with default cache settings (do not use loose caching). That way Linux sees JS-side writes immediately.

**Mode B (fallback): your existing ext2 image as a disk**

- Load it as `hda` with async chunked loading. This mirrors your CheerpX 206 setup exactly.
- The cost is that JS cannot see inside the disk. You would need a shared 9p folder for user files and a guest agent over the virtio console for reading other paths, which is slower.
- Use Mode B only if the Phase 1 decision gate shows Mode A has a compatibility or speed problem.

**Special filesystems**

`/proc`, `/sys` and `/dev` are generated live by the kernel. They are not stored files, so the in-JS filesystem does not hold them. The file manager shows them as read-only and reads them through the control channel (Phase 5). Normal paths (`/etc`, `/home`, `/usr`, `/var`) are fully editable from the desktop.

## 6. The riseFS bridge (fast, low-level)

The bridge is plain function calls on `emulator.fs9p`, so the desktop and Linux read and write the same in-memory data. v86 solves the `/etc` problem as long as the root is the JS-hosted 9p filesystem.

| Operation | Call | Notes |
| --- | --- | --- |
| List a folder | `fs9p.read_dir(path)` | names only, a map lookup, no network |
| Stat | `SearchPath(path)` then `GetInode(id)` | size, mode, uid, gid, times, link target |
| Read | `await fs9p.read_file(path)` | fetches from `baseurl` if the file is not loaded yet |
| Create a file | `CreateBinaryFile(name, parentId, bytes)` | `emulator.create_file(path, bytes)` wraps it |
| Make a folder | `CreateDirectory(name, parentId)` |  |
| Delete | `DeleteNode(path)` (recursive) or `Unlink(parentId, name)` |  |
| Rename or move | `await Rename(oldDirId, oldName, newDirId, newName)` | returns 0 or a negative errno |
| Symlink | `CreateSymlink(name, parentId, target)` |  |
| Overwrite a file | `ChangeSize` then `Write`, or `Unlink` then create | to validate: create alone expects a free name |

Expected cost is microseconds for loaded entries. Folder listings and stats never touch the network, because the whole tree is already in `fs.json`.

Rules:

- The bridge is a thin 1:1 adapter to the interface your file manager already calls. No extra layers.
- Writes from the desktop are visible to Linux immediately, and the reverse, because they are the same data.
- To refresh the file manager, use the change feed from section 7 and re-list only the affected folder.
- To run a program, write the source file with the bridge and execute it in the terminal (`python3 hello.py`). No copy step.
- `/proc`, `/sys` and `/dev` are not in this structure. Show them read-only through the control channel.

## 7. Persistence (all client-side, IndexedDB)

Only what changed is saved, in IndexedDB, keyed by inode id. The base image never changes and stays on the server.

1. **Base files:** immutable and named by hash, so the browser HTTP cache serves them after the first fetch.
2. **Change journal:** override `fs9p.NotifyListeners(id, action, info)`. v86 already calls it with the actions newdir, newfile, write, delete and rename. Mark the inode dirty, and after a short debounce write its state (`GetInode(id).get_state()`), its file bytes if modified, and its parent folder's entries to IndexedDB.
3. **Restore on boot:** load `fs.json`, then apply the saved inodes before the guest starts. Rebuilding a state array for `fs9p.set_state()` is the alternative. Which is simpler is on the validation list.
4. **Optional snapshot:** `save_state` into IndexedDB for instant resume. It is memory-sized, so offer it as a manual suspend.

Inode ids come from the order of `fs.json`, so store a hash of the base image with the journal and refuse to restore onto a different base. Overriding an internal method means pinning the v86 version and keeping the override in one small module.

## 8. Performance plan (M1 MacBook Air, 8 GB)

- Start with `memory_size` of 256 to 512 MB. Everything fetched stays in JS memory too, so keep an eye on the total.
- Ship a small base system. Put big tools in the tree anyway, since they only load when used.
- Keep the emulator and desktop responsive: start Linux in the background during your boot animation, and consider running the emulator in a worker if the desktop stutters.
- Disable features the MVP does not need (sound, networking, graphics adapter beyond the console).
- Measure instead of guessing. Benchmarks to record in every phase: time to first shell prompt, bytes downloaded before the prompt, `ls -R /usr | wc -l`, compiling a small C file, Python start-up time, and file manager list and read latency.

## 9. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| 9p root is slower for metadata-heavy work | Benchmark early; fall back to Mode B if needed |
| Debian quirks on a 9p root | Test early; try a smaller Debian or Alpine i386 tree |
| Internal methods (`fs9p`, `NotifyListeners`) are not public API | Pin the v86 version; keep them behind one small module |
| Inode ids depend on the `fs.json` version | Store a base-image hash with the journal |
| Memory pressure on 8 GB | Small guest RAM; one-hour session test |
| No 64-bit | Acceptable now; v64 stays as an upgrade path with the same API |
| Lost writes on a crash | Journal flush tests: write, kill the tab, reload, compare |

## 10. Capstone framing

**Contribution:** a browser-native operating system where the desktop and a real Linux guest share one JS-owned filesystem, with lazy loading and fully client-side persistence.

**Evaluation plan** (you already have CheerpX as the baseline):

- Time to first shell and bytes downloaded before it, against CheerpX.
- File manager operation latency (list, read, write) for the direct bridge versus the old JS virtual filesystem.
- Persistence correctness across reloads and tab crashes.
- Compatibility: a list of real programs and workflows that run (shell tools, Python, C compile).
- Memory use during a one-hour session.

## 11. Build stages (three)

1. **Boot and bridge.** Your Debian tree on a 9p root, with the bridge calls working from the browser console. Done when `/etc` lists from JS, a Python file written from JS runs in the terminal, and time to first shell is recorded.
2. **Persistence and terminal.** The change journal with restore, and xterm.js on the console. Done when edits survive a reload and a tab kill, and the terminal handles long output.
3. **Desktop integration.** The file manager on riseFS, the optional control channel for `/proc` and `/sys`, and the evaluation numbers collected.

## 12. Components to validate (for the agent)

These are the only things not proven by reading code. Each has a pass condition so the agent can verify it quickly and report back.

| # | Component | What to check | Pass condition |
| --- | --- | --- | --- |
| 1 | Debian i386 tree on a 9p root | Convert the ext2 image with `fs2json.py` and `copy-to-sha256.py`; boot with the 9p root arguments using v86's kernel first, then try `bzimage_initrd_from_filesystem` with a Debian initramfs that has 9p | Reaches a shell; `ls`, `python3` and `gcc` work |
| 2 | Lazy loading | Watch the network tab during boot and while using the shell | Prompt appears before most of the tree is downloaded; reopening a file hits the HTTP cache |
| 3 | Bridge calls | Run list, stat, read, create, mkdir, rename, delete on a live guest; test overwrite both ways | Guest sees each change at once through `ls` and `cat`, and the reverse |
| 4 | No guest-side caching | Write from JS, then `cat` in the guest with default mount options | New content appears with no remount |
| 5 | Change hook | Override `NotifyListeners`; log actions for guest writes, JS writes, renames and deletes | Every change yields an event whose id maps to the right inode |
| 6 | Persistence | Journal and restore; kill the tab mid-write | After reload the tree and contents match; base-hash check works |
| 7 | Terminal channel | Compare the built-in xterm.js console adapter with `virtio_console` | Low latency, large output works, resize works |
| 8 | Control channel | `uart1` or the virtio console with `serial_send_bytes`; find the output event names | Binary round trip works; `/proc/cpuinfo` read from JS |
| 9 | Speed | Time to prompt, bytes before the prompt, `ls -R /usr \| wc -l`, compile `hello.c`, Python start-up, bridge latency | Recorded against the CheerpX baseline |
| 10 | Memory | One-hour session at 256 to 512 MB guest RAM | Stays well inside the 8 GB budget with no steady growth |
| 11 | Fallback Mode B | Your ext2 image as `hda` with async chunks | Only needed if checks 1 or 9 fail |

## 13. Sources

- v86 filesystem docs: https://raw.githubusercontent.com/copy/v86/master/docs/filesystem.md
- v86 repository: https://github.com/copy/v86
- v86 typings (disk options, virtio console, events): https://huggingface.co/spaces/peterpeter8585/v86/blob/main/v86.d.ts
- v86 in-memory filesystem source: https://huggingface.co/spaces/peterpeter8585/v86/blob/main/lib/filesystem.js
- v86 starter source: https://raw.githubusercontent.com/copy/v86/HEAD/src/browser/starter.js
- Linux 9p documentation: https://docs.kernel.org/filesystems/9p.html
- v64 (future 64-bit option): https://github.com/speedyHKjournalist/v64
- QEMU-WASM (rejected for now): https://github.com/ktock/qemu-wasm
