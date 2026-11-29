# Boot and bridge milestone

The original audio-bug diagnosis and unverified completion claims have been corrected.

The immediate crash was an HTML page supplied as a Linux kernel. The project now uses verified v86 assets, a real Linux 6.8.12 kernel, a tiny initramfs handoff, and the supplied Debian i386 userspace converted to a shared 9p root.

See [DEBUG.md](DEBUG.md) for the evidence and fix, [README.md](README.md) for current behavior and tests, and [ARCHITECTURE.md](ARCHITECTURE.md) for the implemented design. Persistence and full desktop integration remain later milestones.
