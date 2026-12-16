# Agent onboarding evaluation — 2026-12-16

Evaluated commit: `1028fcdf51401b99fdaadcd8b250ffdb950b0426`.
Result: **documentation-led success**.

A fresh-context agent worked in an independent local clone, without project
conversation history or sibling checkouts. It read AGENTS.md, README,
CONTRIBUTING, the adapter guide and focused async examples. No implementation
inspection or repository package checker was needed.

The agent completed normal `npm ci`, packed this checkout, installed its actual
archive into a separate consumer, then asserted create/read/update/delete with
memory and real SQLite. Memory worked before installing a driver. SQLite used
the separately installed `sqlite3` package and `autoupdate()`, selected from the
documented migration semantics. Both connections were closed in finally; the
SQLite file header was checked. The coordinator independently reran both CRUD
scripts successfully.

Environment: Windows x64, Node 20.19.4, npm 10.8.2; installed caminte 1.0.1
from this checkout's archive and sqlite3 6.0.1. No links, core overrides,
dependency patches, failed attempts or consumer workarounds were needed.
Engine/deprecation/audit notices are retained in the logs and were not treated
as successful compatibility checks of every dependency.

This trial supports the usability of the documented install/CRUD path.
It does not establish server-adapter compatibility, other platforms or other
agent models, and has no older-documentation control group. No full repository
test matrix was substituted for the consumer task.

The checkout stayed clean. API, commands and tracked files were unchanged.
This dated report is the only addition to the original repository.

Local evidence is retained in the enclosing workspace at
`reports/2026-12-16-agent-onboarding/caminte/`: exact task, cloned document
snapshots, command logs, result.json, archive, consumer manifest/lockfile and
runnable CRUD harness. The aggregate report records all four commits and
coordinator reruns. These raw local artifacts are not part of this repository
or npm archive; their paths are machine-specific.
