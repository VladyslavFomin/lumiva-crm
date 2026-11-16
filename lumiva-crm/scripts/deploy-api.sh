#!/usr/bin/env bash
# Выкладка API без окна ошибок 500:
#   1) собрать новый образ (старый контейнер продолжает работать);
#   2) применить миграции НОВЫМ образом, пока работает старый код (миграции у нас аддитивные);
#   3) заменить контейнер и дождаться /v1/health.
# Раньше миграции запускали вручную после подъёма нового кода — минуты 500 на запросах к новым колонкам.
set -euo pipefail
cd "$(dirname "$0")/../infra"

t0=$(date +%s)
echo "▶ build (no cache — кэш docker compose здесь ненадёжен)"
docker compose build --no-cache api >/tmp/lumiva-api-build.log 2>&1 || { tail -40 /tmp/lumiva-api-build.log; exit 1; }

echo "▶ migrations (new image, old API still serving)"
docker compose run --rm --no-deps api npm run migration:run 2>&1 | grep -E "Migration .* has been executed|No migrations are pending|query failed|Error" || true

echo "▶ raw SQL vs live schema (tenant_id vs \"tenantId\" и т.п. — иначе ломается только в рантайме)"
SQL_JSON=$(mktemp /tmp/lumiva-sql-XXXX.json)
node ../backend/scripts/sql-check/extract-raw-sql.cjs > "$SQL_JSON"
if ! docker compose run --rm --no-deps -v "$SQL_JSON":/tmp/sql.json:ro \
     -v "$(cd ../backend && pwd)/scripts/sql-check/check-raw-sql.cjs":/app/zz-check-raw-sql.cjs:ro \
     api node /app/zz-check-raw-sql.cjs /tmp/sql.json 2> >(grep -v 'level=warning' >&2); then
  rm -f "$SQL_JSON"
  echo "❌ SQL ссылается на несуществующие колонки/таблицы — выкладка остановлена, старый API работает"; exit 1
fi
rm -f "$SQL_JSON"

echo "▶ swap container"
t1=$(date +%s)
docker compose up -d api >/dev/null

for i in $(seq 1 60); do
  code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/v1/health || true)
  if [ "$code" = "200" ]; then
    echo "✅ API up: $(( $(date +%s) - t1 ))s downtime window, $(( $(date +%s) - t0 ))s total"
    exit 0
  fi
  sleep 1
done
echo "❌ /v1/health не ответил за 60 с"; docker logs --tail 60 lumiva_crm_api; exit 1
