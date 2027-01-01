#!/usr/bin/env bash
# Подключает вход Claude (OAuth) во все vhost'ы CRM: общий адрес, домены клиентов и шаблон новых доменов.
# Запускать на сервере от root. Повторный запуск безопасен. Если nginx -t не проходит, всё возвращается как было.
# --dry-run — только показать, какие файлы изменятся.
set -euo pipefail
NGINX_DIR=${NGINX_DIR:-/etc/nginx}
WEB_ROOT=${WEB_ROOT:-/var/www/crm.lumiva.agency}
SRC="$(cd "$(dirname "$0")/../infra/snippets" && pwd)/lumiva-mcp-oauth.conf"
SNIPPET="$NGINX_DIR/snippets/lumiva-mcp-oauth.conf"
LINE="    include $SNIPPET;"
DRY=${1:-}

# vhost CRM узнаём по каталогу сборки и проксированию API
files=()
for f in "$NGINX_DIR"/sites-available/* "$NGINX_DIR"/templates/*; do
  [ -f "$f" ] || continue
  case "$f" in *.bak*|*~) continue ;; esac
  grep -qF "$WEB_ROOT" "$f" && grep -qE '^[[:space:]]*location /v1/ ' "$f" || continue
  if grep -qF "$SNIPPET" "$f"; then echo "уже подключено: $f"; continue; fi
  if grep -qE 'location[^{]*(/\.well-known/oauth-|[[:space:]]/oauth/)' "$f"; then
    echo "пропущен, блоки уже вписаны вручную: $f"; continue
  fi
  files+=("$f")
done
[ ${#files[@]} -eq 0 ] || printf 'будет изменён: %s\n' "${files[@]}"
[ "$DRY" = "--dry-run" ] && exit 0

BACKUP=$(mktemp -d "/root/nginx-mcp-backup-XXXXXX")
[ -f "$SNIPPET" ] && cp -p "$SNIPPET" "$BACKUP/snippet.old"
changed=()
# Сначала возвращаем файлы, потом сообщаем: обрыв вывода или Ctrl-C не должны оставить половину изменений.
restore() {
  trap '' HUP INT TERM PIPE
  trap - ERR
  set +e
  for f in "${changed[@]}"; do cp -p "$BACKUP/$(basename "$(dirname "$f")")__$(basename "$f")" "$f"; done
  if [ -f "$BACKUP/snippet.old" ]; then cp -p "$BACKUP/snippet.old" "$SNIPPET"; else rm -f "$SNIPPET"; fi
  echo "❌ не получилось (проверьте nginx -t) — прежние файлы возвращены" >&2
  exit 1
}
trap restore ERR HUP INT TERM PIPE
mkdir -p "$NGINX_DIR/snippets"
cp "$SRC" "$SNIPPET"
for f in "${files[@]}"; do
  cp -p "$f" "$BACKUP/$(basename "$(dirname "$f")")__$(basename "$f")"
  changed+=("$f")
  # пишем в тот же файл (а не sed -i), чтобы сохранить права и ссылки
  new=$(awk -v line="$LINE" '/^[[:space:]]*location \/v1\/ /{print line; print ""} {print}' "$f")
  printf '%s\n' "$new" > "$f"
done
nginx -t
systemctl reload nginx
trap - ERR HUP INT TERM PIPE
echo "✓ готово, копии прежних файлов: $BACKUP"
