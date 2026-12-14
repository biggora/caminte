#!/usr/bin/env bash
# Prepares the Couchbase server of docker-compose.yml for the integration
# suite. A freshly started server has no services, no administrator and no
# bucket; the steps are the ones the web console would take. The server can
# be provisioned only once, so run this after `docker compose up` and before
# the first test, and recreate the container to start over.
#
#   docker compose up -d --wait couchbase
#   npm run docker:couchbase:init
#   npm run docker:test:couchbase
#
# COUCHBASE_PORT is the host port of the server (8091 unless the compose
# file is told otherwise); the query service is reached on 8093.
set -u
port="${COUCHBASE_PORT:-8091}"
base="http://127.0.0.1:${port}"
query="http://127.0.0.1:8093"
auth="Administrator:password"

call() { curl -s -w ' [%{http_code}]' "$@" | cut -c1-200; }

echo "memory quota:                    $(call -X POST "$base/pools/default" -d clusterName=caminte -d memoryQuota=256 -d indexMemoryQuota=256)"
echo "services (data, query, index):   $(call -X POST "$base/node/controller/setupServices" -d 'services=kv,n1ql,index')"
echo "administrator password:          $(call -X POST "$base/settings/web" -d username=Administrator -d password=password -d port=SAME)"
# without a storage mode the server refuses every index
# (PleaseSetIndexerStorageModeBeforeCreateIndex), and `forestdb` is the only
# mode this edition of the server accepts
echo "index storage mode:              $(call -X POST -u "$auth" "$base/settings/indexes" -d storageMode=forestdb)"
echo "bucket test:                     $(call -X POST -u "$auth" "$base/pools/default/buckets" -d name=test -d bucketType=couchbase -d ramQuotaMB=100 -d authType=sasl)"

state=unknown
for i in $(seq 1 60); do
  state=$(curl -s -u "$auth" "$base/pools/default/buckets/test" | tr -d '\n' | sed -n 's/.*"status":"\([a-z]*\)".*/\1/p')
  [ "$state" = "healthy" ] && break
  sleep 2
done
echo "bucket state:                    $state (after $((i * 2))s)"

answer=''
for i in $(seq 1 60); do
  answer=$(curl -s -u "$auth" "$query/query/service" -d 'statement=SELECT 1 AS one' | tr -d '\n ')
  case "$answer" in *'"one":1'*) break;; esac
  sleep 2
done
echo "query service:                   $(echo "$answer" | cut -c1-60) (after $((i * 2))s)"

# the index service comes up last: the queries of the suite need the
# primary index of the bucket
index=''
for i in $(seq 1 60); do
  index=$(curl -s -u "$auth" "$query/query/service" --data-urlencode 'statement=CREATE PRIMARY INDEX IF NOT EXISTS ON `test`' | tr -d '\n ')
  case "$index" in *'"status":"success"'*) break;; esac
  sleep 2
done
echo "primary index:                   $(echo "$index" | cut -c1-60) (after $((i * 2))s)"

if [ "$state" != "healthy" ]; then
  echo "the bucket did not become healthy" >&2
  exit 1
fi
case "$answer" in
  *'"one":1'*) ;;
  *) echo "the query service does not answer" >&2; exit 1;;
esac
case "$index" in
  *'"status":"success"'*) ;;
  *) echo "the primary index cannot be created" >&2; exit 1;;
esac
echo "services of the node:            $(curl -s -u "$auth" "$base/pools/default" | tr -d '\n' | grep -o '"services":\[[^]]*\]' | head -1)"
