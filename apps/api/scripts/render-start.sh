#!/bin/sh
# Starts the bundled Postgres (small memory settings for a 512 MB instance), then the API.
set -e
pg_ctl -w -l /tmp/pg.log -o "-c listen_addresses=127.0.0.1 -k /tmp -c shared_buffers=32MB -c max_connections=20 -c work_mem=4MB -c maintenance_work_mem=16MB -c effective_cache_size=128MB" start
exec node dist/index.js
