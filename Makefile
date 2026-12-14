# The commands of the package for `make <target>`; `npm run <script>` is the
# same. The integration suites need the servers of docker-compose.yml:
#   docker compose up -d --wait
MOCHA = npx mocha
NYC = npx nyc
REPORTER = spec
# the integration suites wait for servers, the unit ones do not
TIMEOUT = 15000

check:
	@npx eslint index.js lib test

types:
	@npx tsc --noEmit --project tsconfig.json

test-unit:
	@$(MOCHA) test/unit test/security --exit --timeout 5000 -r should -R $(REPORTER)

test-unit-cov:
	@$(NYC) $(MOCHA) test/unit test/security --exit --timeout 5000 -r should -R dot

test-cov-check:
	@$(NYC) check-coverage

test-watch:
	@$(MOCHA) test/unit -r should -R $(REPORTER) -w

# the integration suite of one driver: `make test-mysql`, `make test-arango`.
# couchbase needs one step more after `docker compose up`:
#   npm run docker:couchbase:init
test-%:
	@CAMINTE_DOCKER=1 CAMINTE_DRIVER=$* $(MOCHA) --timeout $(TIMEOUT) -r should -R $(REPORTER) --exit

test: test-unit

test-sql: test-sqlite test-mysql test-mariadb test-postgres

test-nosql: test-mongo test-mongoose test-redis test-neo4j test-arango test-couchdb \
	test-rethinkdb test-cassandra test-firebird

test-all: test-sql test-nosql

audit:
	@npm audit --omit=dev --audit-level=high

clear:
	@node -e "for (const dir of ['coverage', 'coverage-integration', 'dist']) require('fs').rmSync(dir, { recursive: true, force: true })"

.PHONY: check types test test-unit test-unit-cov test-cov-check test-watch \
	test-sql test-nosql test-all audit clear
