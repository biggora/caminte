# Release preparation — 2026-12-16

Candidate: **caminte 1.0.2**, prepared from base commit `2eb50cc`.
Not published or tagged by this stage.

The registry latest version was 1.0.1. Its gitHead matches both local and remote
v1.0.1's peeled commit (`b497130`). Version 1.0.2 and tag v1.0.2 were free at the
time of checking. package.json, package-lock.json and its root package entry now
all say 1.0.2, correcting the old lockfile's 1.0.0 metadata. Dependency resolutions,
public exports/types, runtime code, engines and commands are unchanged.

The release changelog includes adapter loader fixes, aliases, the static registry
and capability metadata, test profiles/CI generation, documentation packaging and
archive consumer verification. Unreleased remains available for future changes.

An independent staging clone received these candidate edits and normal npm ci.
On Windows Node 24.21.0 it passed lint, adapter-document drift checking, types,
2277 unit/security tests and 2426 SQLite-selected tests, with zero pending.
The candidate archive passed clean consumer installation on Windows and Linux
Node 24.24.0 (Debian trixie/glibc 2.41). Memory, SQLite aliases, loader errors,
bundled documentation and TypeScript consumers were exercised.

The first Windows archive run completed functional assertions but failed guarded
temporary-directory removal with EPERM. The checker now retries transient cleanup
locks five times with 100ms base delay, matching the other repositories. Its final
Windows and Linux runs passed. Already-passed source suites were not rerun for
this cleanup-only change. Existing connection-refused messages in core source
test stderr are retained; they do not establish server-adapter compatibility.

A separate clean cohort consumer installed all four candidates, including this
core 1.0.2. Registry snapshots matched; core Memory/SQLite CRUD, CLI generated
lifecycle, generator HTTP CRUD and store cross-process Express sessions passed.
This explicitly installed archive cohort is separate from ordinary package
checks, where downstream packages resolved published core 1.0.1.

The exact archive, SHA-256/SHA-512 integrity, registry/tag snapshots and all logs
are retained in the enclosing workspace's
`reports/2026-12-16-release-preparation/`. The final-archives directory contains
the working-tree release artifacts; those also passed repeat Windows/Linux and
joint candidate checks. Staging archive differences were verified to be CRLF/LF
only, recorded separately rather than conflating their hashes.
Publish core before downstream packages
so their ordinary installs can resolve it. Remote Actions, Node 20/22 and the full
server-adapter matrix were not executed in this stage. No commits, tags, push,
GitHub releases or npm publication were performed.
