# caminte

Cross-database ORM for Node.js. This repository contains the runtime and
TypeScript declarations; database drivers are installed separately by users.
It is independent of the other CaminteJS repositories.

## Start here

- [README.md](./README.md): installation and public API examples.
- [CONTRIBUTING.md](./CONTRIBUTING.md): environment, checks and integration tests.
- [docs/adapters.md](./docs/adapters.md): adapter names, drivers and limitations.
- [docs/ecosystem.md](./docs/ecosystem.md): which related package to use.

## File map

| Task | Files |
|------|-------|
| Public exports | `index.js` |
| Schema, model factory, adapter loading and connection lifecycle | `lib/schema.js` |
| Built-in adapter names, aliases, npm drivers and capabilities | `lib/adapter-registry.json` |
| Generated capability table | `scripts/sync-adapter-docs.js`, `docs/adapters.md` |
| Test selection, legacy names, server groups and CI matrix | `test/lib/adapter-profiles.json`, `adapter-profiles.js`, `scripts/test-matrix.js` |
| Test connections and shared configuration accessor | `test/lib/database.js`, `helper.js` |
| Model persistence methods and relations | `lib/abstract-class.js` |
| Chainable queries | `lib/query.js` |
| SQL construction | `lib/sql.js`, `lib/utils.js` |
| Database-specific behavior | `lib/adapters/<name>.js` |
| Validation and hooks | `lib/validatable.js`, `lib/hookable.js` |
| Errors and shared helpers | `lib/utils.js` |
| Public types and compile-time examples | `types/index.d.ts`, `types/*.ts` |
| Archive installation, bundled documentation and consumer checks | `scripts/check-package.js` |

## Commands

Use the development Node version in `.nvmrc`. Run commands in this repository:

```bash
npm ci
npm run lint
npm test
npm run check:types
npm run test:sqlite
```

`npm test` covers unit and security suites without a database server.
SQLite needs its native driver but no server. Other adapter integration
suites need dedicated databases; follow CONTRIBUTING.md and inspect skips.
`npm run test:cov` checks the existing coverage thresholds.

## Change recipes and constraints

- Keep CommonJS and the surrounding file's style; do not format unrelated code.
- Preserve callback and Promise behavior. Calls to `find`, `findOne`, `all`
  and `remove` without conditions or callbacks can return a query builder;
  inspect existing tests before changing their return values.
- Bind query values. Validate and quote identifiers using existing helpers.
  Query changes need security tests and relevant `test/schema/queries.js` cases.
- For an adapter change, check `test/unit/adapters-*.js`,
  `test/security/query-injection.test.js`, and its real database suite.
  New server-backed adapters also affect `test/lib/database.js`,
  `docker-compose.yml`, `.github/workflows/ci.yml` and `docs/adapters.md`.
  Keep `lib/adapter-registry.json` in sync; loader and registry contracts
  are checked in `test/unit/adapter-loading.js` and `adapter-registry.js`.
  Capability behavior is checked in `test/unit/adapter-capabilities.js` with
  isolated recording drivers. Regenerate the guide table with
  `node scripts/sync-adapter-docs.js`; `--check` detects drift. Capabilities
  describe Caminte methods, including inherited migrations and no-op fallbacks,
  rather than all features of the database. Sync both CLI registry snapshots.
  Test profile coverage and legacy aliases are checked in
  `test/unit/test-profiles.js`. CI derives integration jobs from the profiles;
  classify new adapters explicitly. Preserve the separate MariaDB profile,
  existing `CAMINTE_DRIVER` values and connection environment overrides.
  Suites use `getDbConfig()` and canonical driver names for conditional cases.
- For a public API change, update `types/index.d.ts`, its compile-time
  examples and the relevant consumer documentation.
- Drivers remain optional at runtime. Use canonical adapter names from the
  adapter guide; a driver package name need not be a valid schema name.
- `automigrate()` can delete data; use dedicated test databases and consult
  the adapter guide before running migration commands.

Versions and commands come from `package.json`; historical measurements are
in [the baseline](./docs/maintenance/baseline-2026-12-16.md), not current counts.
Candidate release verification is recorded in
[the release preparation](./docs/maintenance/release-preparation-2026-12-16.md).
