#!/bin/sh
# Starts the bundled Postgres (small memory settings for a 512 MB instance), then the API.
set -e
OPTS="-c listen_addresses=127.0.0.1 -k /tmp -c shared_buffers=32MB -c max_connections=20 -c work_mem=4MB -c maintenance_work_mem=16MB -c effective_cache_size=128MB"
echo "render-start: running as $(id)"
DATA="$PGDATA"
# Postgres insists on owning its data directory with mode 0700. If the platform runs
# this container as another user, work from a private copy instead.
if [ "$(id -u)" = "0" ]; then
  chown -R node "$PGDATA" && chmod 700 "$PGDATA"
  RUN="su node -s /bin/sh -c"
else
  if [ "$(stat -c %u "$PGDATA")" != "$(id -u)" ]; then
    DATA=/tmp/pgdata; cp -a "$PGDATA" "$DATA" 2>/dev/null || cp -r "$PGDATA" "$DATA"
  fi
  chmod 700 "$DATA"
  RUN="sh -c"
fi
if ! $RUN "PATH=$PATH pg_ctl -D $DATA -w -t 60 -l /tmp/pg.log -o '$OPTS' start"; then
  echo "render-start: postgres failed to start; its log:"; cat /tmp/pg.log; exit 1
fi
if [ "$(id -u)" = "0" ]; then exec su node -s /bin/sh -c "PATH=$PATH exec node dist/index.js"; fi
exec node dist/index.js
