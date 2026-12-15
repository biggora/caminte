# Contributing to CaminteJS

CaminteJS lives in this repository on its own. `caminte-cli`,
`caminte-generator` and `connect-caminte` are separate repositories, each
with its own tests and its own `CONTRIBUTING.md`.

## Getting started

Working on the repository needs Node.js 20.19 or newer (the package itself
runs on Node.js 18 or newer) and npm.

```bash
git clone https://github.com/biggora/caminte.git
cd caminte
nvm use            # .nvmrc names Node.js 20
npm install
```

The database drivers are development dependencies of the repository, so
nothing else has to be installed for the test suites. The integration suites
need Docker; see "Running tests" in the README.

## Before you open a pull request

```bash
npm run lint          # ESLint; it must end without an error
npm run check:types   # TypeScript against types/index.d.ts and the TypeScript example
npm test              # the unit and the security suites
npm run test:cov      # the same under coverage; fails below the thresholds
npx tsx examples/typescript/basic-usage.ts   # the TypeScript example, run to its end
```

When you touch an adapter, run its integration suite as well:
`npm run docker:up`, then `npm run docker:test:<driver>`.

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

`test/before.js` loads every suite. With `CAMINTE_DRIVER` set, the suites
that need a database run against that driver; without it they skip.

A new adapter gets a stand-in in `test/unit/adapters-<name>.js` and an
entry in `test/security/query-injection.test.js`. A server for its
integration suite goes into `docker-compose.yml` and into the integration
matrix of `.github/workflows/ci.yml`.

Coverage of `lib/` without the adapters is checked by `.nycrc`: 80 % of the
statements, lines and functions, 65 % of the branches.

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
