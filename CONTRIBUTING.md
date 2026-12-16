# Contributing to CaminteJS

CaminteJS lives in this repository on its own. No sibling checkout is
required. See [AGENTS.md](https://github.com/biggora/caminte/blob/master/AGENTS.md) for a file map and change recipes,
and [the ecosystem guide](./docs/ecosystem.md) for the other packages.

## Getting started

Working on the repository needs Node.js 20.19 or newer (the package itself
runs on Node.js 18 or newer) and npm.

```bash
git clone https://github.com/biggora/caminte.git
cd caminte
nvm use            # .nvmrc names Node.js 20
npm ci
```

The development dependencies include the drivers used by the normal suites;
SQLite needs a working native installation. Not every built-in adapter has
its driver installed or a real-database test (see docs/adapters.md).
Driver/tool engine warnings are distinct from the runtime requirement of the
core; record them rather than treating a successful install as compatibility
with every declared Node version.

## Before you open a pull request

```bash
npm run lint          # ESLint; it must end without an error
npm run check:types   # TypeScript against types/index.d.ts and the TypeScript example
npm test              # the unit and the security suites
npm run test:sqlite   # real SQLite, no database server required
npm run test:cov      # the same under coverage; fails below the thresholds
npx tsx examples/typescript/basic-usage.ts   # the TypeScript example, run to its end
```

When you touch an adapter, run its real-database suite as well. Choose only
the required dedicated services from `docker-compose.yml`, check their ports
for conflicts, then run `CAMINTE_DOCKER=1 node docker/wait-ready.js <driver>` and the matching
`npm run docker:test:<driver>`. See "Running tests" in README.md for startup
details. The SQLite script keeps `CAMINTE_DRIVER=sqlite`; the canonical schema
name is `sqlite3`. Test selection accepts legacy profiles and core names or
aliases case-insensitively; see the test profiles below.

`npm run docker:down` removes Compose volumes. Use it only for the test
environment you intended to discard, not a shared database installation.

`npm run format` runs prettier over the whole repository. It is not one of
the checks and it is not run on commit: most of the files are not formatted
with it, and formatting them all would bury a change in the diff. Run it in
a commit of its own, or leave it.

The pre-commit hook (husky, installed by `npm install`) runs lint-staged,
which is `eslint --fix` on the staged JavaScript files.

## Code

- Write for Node.js 18, in CommonJS, the way the surrounding code is
  written: 4 spaces, single quotes, semicolons.
- A method of a model or an adapter takes a callback as its last argument
  and returns a promise. Keep both working.
- A value in a query is a bound parameter, never part of the query text. An
  identifier that comes from a query (`where`, `order`, `fields`) is
  validated with `utils.isColumnName` and quoted with `utils.quoteName`
  where the query language needs it.
- An unknown `where` operator is refused with
  `Unsupported where operator "..."`.
- A condition that cannot be built rejects the promise (and reaches the
  callback); it does not throw from inside a promise chain.
- A change in what a query means belongs in two places:
  `test/security/query-injection.test.js` and the `or` tests of
  `test/schema/queries.js`.

## Tests

```
test/
├── unit/         # no database: utils, sql, the model, adapters with recording stand-ins
├── security/     # query injection, prototype pollution
├── integration/  # article, category, user: run for one CAMINTE_DRIVER
├── model/        # the same models through the promise API
├── schema/       # queries, relations, hooks, validation, types, scopes, blobs
└── benchmark/    # npm run test:bench
```

`npm test` explicitly selects the unit and security directories. Bare `mocha`
uses `test/before.js`, which loads all suites, including database tests.
`CAMINTE_DRIVER` selects their test profile; without it, they use SQLite.

A new adapter gets a stand-in in `test/unit/adapters-<name>.js` and an
entry in `test/security/query-injection.test.js`. A server for its
integration suite goes into `docker-compose.yml` and into the integration
matrix of `.github/workflows/ci.yml`.

### Test profiles and CI

`test/lib/adapter-profiles.json` maps test profiles to canonical adapters in
`lib/adapter-registry.json`, their suite category and Compose service. The
legacy names remain valid, including `sqlite`, `mongo`, `couchdb` and `tingo`.
Canonical names (`sqlite3`, `mongodb`, `nano`, `tingodb`) and core aliases
(`postgresql`, `arangodb`, `mysqldb`, `couch`, `rethink`) select the same profiles.
The named `mariadb` profile takes precedence over the core alias: it uses the
`mysql` adapter with the MariaDB server and its separate port.

`test/lib/database.js` retains connection settings and environment overrides.
Canonical driver names and GitLab service hosts come from the profiles.
Suites call `test/lib/helper.js`'s `getDbConfig()` for a fresh configuration;
they do not index it with the unnormalized environment value. Suite selection
defaults to SQLite. The helper's no-argument default remains memory.
An invalid or unconfigured `CAMINTE_DRIVER` fails before integration suites
load, rather than silently testing memory or failing with an undefined config.

The categories describe existing coverage: memory uses unit tests, SQLite
uses the Node matrix, and configured servers use integration jobs. TingoDB's
legacy configuration remains available but its optional driver is not installed
by `npm ci`; it has no CI integration job. Riak has no integration configuration
or development driver; HTTP needs a browser. These exclusions are explicit and
do not remove adapters from the public ORM.

Run `node scripts/test-matrix.js` to inspect the JSON used by GitHub Actions.
CI builds its integration matrix from the profiles without importing drivers
or installing dependencies. MariaDB keeps its own job; MongoDB and Mongoose
share one MongoDB service. Couchbase retains its initialization command.
`test/unit/test-profiles.js` checks registry coverage, aliases, legacy choices,
connection overrides, readiness dispatch, Compose services and the existing
matrix. A new adapter must receive a profile or an explicit exclusion reason.
The adapter-specific SQL suites still have their deliberate coverage subsets;
a broad capability flag does not enable untested cases automatically.

The built-in names, aliases and driver packages are recorded in
`lib/adapter-registry.json`. A new adapter or alias must update that file.
`test/unit/adapter-registry.js` checks coverage and alias uniqueness;
`test/unit/adapter-loading.js` checks actual driver loading, error preservation
and legacy extension paths in isolated processes, without database servers.

Each registry entry also has `capabilities`, describing Caminte operations,
not every feature of the database driver. `test/unit/adapter-capabilities.js`
checks real adapter methods through recording stand-in drivers in isolated
processes, including migration effects, unsupported APIs and inherited methods.
When changing behavior, review its declaration and the relevant integration
suite. These stand-ins do not establish compatibility with a live server.

The table in `docs/adapters.md` comes from the registry. After editing it:

```bash
node scripts/sync-adapter-docs.js
node scripts/sync-adapter-docs.js --check
```

Only the marked table is regenerated. Unit tests check drift and preservation
of surrounding prose. Keep adapter-specific limitations in the guide, and
sync the complete registry into both CLI repositories using their existing
`scripts/sync-adapters.js`. Metadata does not change runtime dispatch.

Coverage of `lib/` without the adapters is checked by `.nycrc`: 80 % of the
statements, lines and functions, 65 % of the branches.

## Reproducible baseline and package inspection

Use `npm ci` in a clean clone, and record `git rev-parse HEAD`, `node --version`
and `npm --version` from inside the repository: a version manager can select
a different Node version there. Record test skips and lint warnings separately
from exit codes. The [December 2026 baseline](https://github.com/biggora/caminte/blob/master/docs/maintenance/baseline-2026-12-16.md)
is a historical measurement, not a live test count.

`npm pack --dry-run --json --ignore-scripts` lists the publishable files
without publishing. The package includes the consumer guides under `docs/`,
TROUBLESHOOTING.md and this contribution guide. Historical baseline reports,
agent instructions, test tooling and examples remain repository-only.

From a source checkout, run `node scripts/check-package.js`. It creates an
archive, installs it in a new temporary project without this repository's
development dependencies, verifies documentation and local links, then runs
memory CRUD before installing a driver, SQLite CRUD and a TypeScript consumer
compilation. The check installs its own driver and TypeScript tooling and
needs network access and a working native SQLite installation. It runs in CI
and before publishing. Failed projects are retained with their path printed;
successful projects are removed. A nonstandard npm layout can use
`npm exec -- node scripts/check-package.js` to identify npm's CLI path.

## Commit messages

Follow [Conventional Commits](https://www.conventionalcommits.org/):
`type(scope): subject`, with a type of `feat`, `fix`, `docs`, `style`,
`refactor`, `perf`, `test` or `chore`.

## Reporting issues

A bug report names the Node.js and CaminteJS versions, the database adapter
and the version of its driver, and comes with the smallest piece of code
that shows the problem. Do not open a public issue for a security
vulnerability: write to **aleksej@gordejev.lv**.

## License

By contributing, you agree that your contributions will be licensed under
the [MIT License](./LICENSE).
