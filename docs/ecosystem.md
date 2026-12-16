# Choosing a CaminteJS package

The four CaminteJS packages have independent repositories. Each can be cloned
on its own; no shared workspace, sibling checkout or global tool is required to
develop a repository using its normal dependency installation.

| Goal | Package | Entry point |
|------|---------|-------------|
| Define models and query a database in an application | [caminte](https://github.com/biggora/caminte) | `require('caminte').Schema` |
| Add model, route, test or OpenAPI scaffolding to an existing project | [caminte-cli](https://github.com/biggora/caminte-cli) | `caminte` |
| Generate a complete Express 5 REST application | [caminte-generator](https://github.com/biggora/caminte-generator) | `cjs-rest` |
| Store Express 4/5 sessions using a CaminteJS adapter | [connect-caminte](https://github.com/biggora/connect-caminte) | `require('connect-caminte')(session)` |

## Runnable applications and usage recipes

[caminte-examples](https://github.com/biggora/caminte-examples) is a separate
repository of complete applications and step-by-step usage recipes:

- [Express API](https://github.com/biggora/caminte-examples/tree/main/examples/express-api): core ORM models, validation, relations, CRUD and persistent SQLite sessions.
- [React + Vite](https://github.com/biggora/caminte-examples/tree/main/examples/react-vite) and [Vue + Vite](https://github.com/biggora/caminte-examples/tree/main/examples/vue-vite): browser clients that call the Express API.
- [Next.js](https://github.com/biggora/caminte-examples/tree/main/examples/nextjs): direct ORM integration in Server Components and Server Actions.
- [caminte-cli recipe](https://github.com/biggora/caminte-examples/blob/main/docs/recipes/caminte-cli.md): scaffold and run routes inside an existing Express project.
- [caminte-generator recipe](https://github.com/biggora/caminte-examples/blob/main/docs/recipes/caminte-generator.md): generate and run a complete REST application with `cjs-rest`.

The examples install published packages. Follow their own READMEs for Node.js
requirements, pinned dependencies, database setup and verification commands.

## Choosing a CLI

Both CLI packages also expose the legacy executable name `cjs`. Use
`caminte` and `cjs-rest` to select the intended tool when both are installed.
The aliases remain supported; these recommendations do not rename commands.

| Operation | caminte-cli | caminte-generator |
|-----------|-------------|-------------------|
| Initialize | `caminte --init` inside a project with package.json | `cjs-rest --init myapp` creates an application |
| Add a model | `caminte --model User name email` | `cjs-rest --generate User name email` inside the generated app |
| Preview writes | `--dry-run` | No dry-run option |
| Generate TypeScript models | `--typescript` | `--typescript` / `-T`, then the app's `npm run build:models` |
| Meaning of `-p` | Destination path | API URL prefix |

Generated code and database configuration differ between the tools. Follow
the chosen tool's README rather than transferring flags between them.

## Drivers and compatibility

The core has no runtime dependencies; install the database driver's npm
package in the consuming application. Adapter names are not npm package
names: for example, `postgres` uses `pg`, and `mysql` uses `mysql2`.
See the [adapter guide](./adapters.md) for accepted core names and behavior.
The generator's accepted adapters are listed in its `lib/adapters.js`;
do not infer them from the core's complete list.

The packages declare their Node requirement in `package.json`. Individual
drivers and development dependencies can require a newer Node version.
For development, follow `.nvmrc` and CONTRIBUTING.md in the chosen repository.

## Working on the ecosystem

Each repository has an `AGENTS.md`, CONTRIBUTING.md and its own test commands.
Start with its normal `npm ci` installation. Testing against unreleased core
changes is an explicit additional path, documented in the consuming
repository; it is not evidence that the published dependency was tested.
