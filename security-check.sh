#!/usr/bin/env bash
# Проверка безопасности сервера Lumiva одной командой. Только читает — ничего не меняет.
#   sudo /root/security-check.sh            — быстрая проверка (~1–2 мин)
#   sudo /root/security-check.sh --full     — + npm audit всех проектов и полный скан истории git
#   sudo /root/security-check.sh --load     — + нагрузочная проверка лимита запросов (450 запросов)
# Итог: число FAIL/WARN, код выхода 1 при любом FAIL.
set -uo pipefail

FULL=0; LOAD=0
for a in "$@"; do case "$a" in --full) FULL=1;; --load) LOAD=1;; esac; done

DOMAINS=(crm.lumiva.agency lumiva.agency pl2.lumiva.agency atgdesk.com crm.nsm-swissconsulting.com)
PROJECTS=(/root/lumiva-crm/backend /root/lumiva-crm/frontend /root/lumiva-agency-backend /root/pl1.lumiva-ui /root/lumiva-site /root/lumiva-admin)
API=https://crm.lumiva.agency/v1

R=$'\e[31m'; G=$'\e[32m'; Y=$'\e[33m'; B=$'\e[1m'; N=$'\e[0m'
FAILS=0; WARNS=0
ok()   { echo "  ${G}OK${N}   $*"; }
warn() { echo "  ${Y}WARN${N} $*"; WARNS=$((WARNS+1)); }
fail() { echo "  ${R}FAIL${N} $*"; FAILS=$((FAILS+1)); }
hdr()  { echo; echo "${B}== $* ==${N}"; }
code() { curl -sk -o /dev/null -w '%{http_code}' --max-time 10 "$@"; }

hdr "1. Сеть и порты"
if ufw status 2>/dev/null | grep -q "Status: active"; then ok "UFW включён"; else fail "UFW выключен"; fi
pub=$(ss -tlnH | awk '{print $4}' | grep -vE '^(127\.|\[::1\]|\[::ffff:127)' | grep -oE '[0-9]+$' | sort -un | grep -vxE '22|80|443' | tr '\n' ' ')
[ -z "$pub" ] && ok "Снаружи слушают только 22/80/443" || warn "Слушают на всех интерфейсах (закрыты UFW, но лучше 127.0.0.1): $pub"
dpub=$(docker ps --format '{{.Names}} {{.Ports}}' 2>/dev/null | grep -E '0\.0\.0\.0:|:::' )
[ -z "$dpub" ] && ok "Docker-порты только на 127.0.0.1" || fail "Docker публикует порт наружу: $dpub"

hdr "2. SSH"
pa=$(sshd -T 2>/dev/null | awk '/^passwordauthentication/{print $2}')
pr=$(sshd -T 2>/dev/null | awk '/^permitrootlogin/{print $2}')
[ "$pa" = "no" ] && ok "Вход по паролю выключен" || warn "SSH пускает по паролю (root=$pr) — лучше ключи; держится на fail2ban"
if systemctl is-active -q fail2ban && fail2ban-client status sshd >/dev/null 2>&1; then
  ok "fail2ban sshd активен (забанено сейчас: $(fail2ban-client status sshd | awk -F: '/Currently banned/{gsub(/ /,"",$2);print $2}'))"
else fail "fail2ban для SSH не работает"; fi
nfail=$(journalctl -u ssh --since -24h 2>/dev/null | grep -c 'Failed password')
echo "       неудачных SSH-паролей за 24ч: $nfail"

hdr "3. База данных"
docker port lumiva_crm_db 2>/dev/null | grep -qv '127.0.0.1' && fail "Postgres опубликован не только на localhost" || ok "Postgres только на 127.0.0.1"
ss -tlnH | awk '{print $4}' | grep -qE '^(0\.0\.0\.0|\*|\[::\]):(3306|5432|6379|27017)$' && fail "Порт БД открыт на всех интерфейсах" || ok "Порты БД (3306/5432/6379) не слушают наружу"
# trust для 127.0.0.1/::1/local — это localhost ВНУТРИ контейнера (дефолт образа postgres); с хоста
# подключения идут через docker-сеть (172.x) и попадают под scram-sha-256.
hba=$(docker exec lumiva_crm_db sh -c 'cat $PGDATA/pg_hba.conf' 2>/dev/null | awk '$1=="host" && $NF=="trust" && $4!="127.0.0.1/32" && $4!="::1/128"')
[ -n "$hba" ] && fail "pg_hba: trust для не-локальных адресов: $hba" || ok "pg_hba: снаружи контейнера только по паролю (scram-sha-256)"

hdr "4. Секреты: файлы и права"
bad=$(find /root /var/www -xdev \( -name '.env' -o -name '.env.*' -o -name '*.env' \) -not -name '*.example' -not -path '*/node_modules/*' -not -path '/root/.codex/*' -not -path '/tmp/*' -perm /044 2>/dev/null)
[ -z "$bad" ] && ok "Все .env файлы закрыты (600)" || { fail "Читаемые всеми .env:"; echo "$bad" | sed 's/^/         /'; }
dumps=$(find /var/www /root -maxdepth 2 \( -name '*.sql' -o -name '*.sql.gz' -o -name '*.zip' -o -name '*.tar.gz' \) -perm /044 2>/dev/null)
[ -z "$dumps" ] && ok "Дампы/архивы не читаемы посторонними" || warn "Дампы с открытыми правами: $(echo $dumps)"
docker exec lumiva_crm_api test -f /app/.env 2>/dev/null && warn "В образе API лежит /app/.env (пересоберите: есть .dockerignore)" || ok "В образе API нет .env"
for d in "${DOMAINS[@]}" pl1.lumiva.agency; do
  for p in .env .env.local .env.production .git/config docker-compose.yml backend/.env wp-config.php.bak; do
    # SPA на неизвестный путь отдаёт свой index.html (text/html) — это не утечка.
    r=$(curl -sk -o /dev/null --max-time 8 -w '%{http_code} %{content_type}' "https://$d/$p")
    case "$r" in "200 text/html"*) ;; 200*) fail "Отдаётся по HTTP: https://$d/$p ($r)";; esac
  done
done; ok "Проверены .env/.git/compose на ${#DOMAINS[@]}+1 доменах (FAIL выше, если что-то отдаётся)"

hdr "5. Ключи в коде и в истории git"
PAT='(sk-proj-[A-Za-z0-9_-]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|sk_live_[A-Za-z0-9]{16,}|rk_live_[A-Za-z0-9]{16,}|whsec_[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|xox[bpa]-[A-Za-z0-9-]{20,}|AIza[0-9A-Za-z_-]{35}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|[0-9]{8,10}:AA[A-Za-z0-9_-]{33})'
hits=$(cd /root && git grep -IEn "$PAT" -- . ':!*.lock' ':!*package-lock.json' 2>/dev/null | grep -v 'ai-office-catalog.ts' | cut -c1-80)
[ -z "$hits" ] && ok "В отслеживаемом коде ключей не найдено" || { fail "Похоже на ключ в коде:"; echo "$hits" | sed -E 's/(.{50}).*/\1…/; s/^/         /'; }
if git -C /root config --get remote.origin.url | grep -qE '://[^@/]+@'; then fail "В URL git remote зашит токен"; else ok "URL git remote без токена"; fi
if [ $FULL = 1 ]; then
  h=$(cd /root && git log -p --all --no-color 2>/dev/null | grep -E '^\+' | grep -cE "$PAT")
  [ "$h" = 0 ] && ok "Полная история git: ключей не найдено" || fail "В истории git $h строк с похожими на ключи значениями — ротируйте ключи"
else echo "       (полный скан истории: --full)"; fi

hdr "6. Заголовки безопасности и CORS"
for d in "${DOMAINS[@]}"; do
  H=$(curl -sk -o /dev/null -D - --max-time 10 "https://$d/login" | tr -d '\r' | tr 'A-Z' 'a-z')
  miss=""
  for h in strict-transport-security x-content-type-options x-frame-options referrer-policy; do echo "$H" | grep -q "^$h:" || miss="$miss $h"; done
  echo "$H" | grep -qE '^server: nginx/[0-9]' && miss="$miss (версия nginx видна)"
  [ -z "$miss" ] && ok "$d: заголовки на месте" || fail "$d: нет$miss"
done
e=$(curl -sk -o /dev/null -D - --max-time 10 "https://crm.lumiva.agency/embed/x" | tr -d '\r' | grep -ic '^x-frame-options')
[ "$e" = 0 ] && ok "/embed/* можно встраивать iframe'ом (как и задумано)" || warn "/embed/* запрещён во фреймах — сломаются формы на сайтах клиентов"
acao=$(curl -sk -o /dev/null -D - -H 'Origin: https://evil.example' "$API/health" | tr -d '\r' | grep -i '^access-control-allow-origin')
[ -z "$acao" ] && ok "CORS: чужой Origin не допускается" || fail "CORS разрешает чужой Origin: $acao"

hdr "7. Закрытые эндпоинты (без входа должно быть 401/403/404)"
for u in "$API/tenants" "$API/platform/demo-requests" "$API/platform/tenants" "$API/leads" "$API/contacts" "$API/staff-users" "$API/docs" \
         https://lumiva.agency/api/admin/contacts https://lumiva.agency/api/admin/newsletter \
         https://pl2.lumiva.agency/api/forms https://pl2.lumiva.agency/api/newsletter/subscribers https://pl2.lumiva.agency/api/docs; do
  c=$(code "$u")
  case "$c" in 401|403|404|405) ok "$c  $u";; 429) warn "429 (лимит) $u";; *) fail "$c  $u — открыт без авторизации?";; esac
done
c=$(code https://pl1.lumiva.agency/); [ "$c" = 401 ] && ok "pl1 закрыт basic-auth" || fail "pl1 отвечает $c без basic-auth"

hdr "8. Режим продакшена"
ne=$(docker exec lumiva_crm_api printenv NODE_ENV 2>/dev/null); [ "$ne" = production ] && ok "API: NODE_ENV=production" || fail "API: NODE_ENV=$ne"
sw=$(docker exec lumiva_crm_api printenv SWAGGER_ENABLED 2>/dev/null); [ "$sw" = true ] && warn "Swagger включён в проде" || ok "Swagger выключен"
jl=$(docker exec lumiva_crm_api sh -c 'printf %s "$JWT_SECRET" | wc -c' 2>/dev/null); [ "${jl:-0}" -ge 32 ] && ok "JWT_SECRET длиной $jl" || fail "JWT_SECRET короче 32 символов"
grep -q '^NODE_ENV=production' /root/lumiva-agency-backend/.env 2>/dev/null && ok "pl2: NODE_ENV=production" || warn "pl2: NODE_ENV не production"
st=$(curl -sk -X POST -H 'Content-Type: application/json' -d '{"x":' "$API/auth/login" | grep -c '"stack"')
[ "$st" = 0 ] && ok "Ошибки не показывают stack trace" || fail "В ответе об ошибке виден stack trace"
ls /var/www/crm.lumiva.agency/assets/*.map >/dev/null 2>&1 && warn "В проде лежат sourcemap'ы (*.map)" || ok "Sourcemap'ов в проде нет"

hdr "9. Лимиты запросов"
grep -q 'limit_req_zone' /etc/nginx/conf.d/*.conf 2>/dev/null && ok "nginx: limit_req настроен" || fail "nginx: лимитов нет"
grep -q 'server_tokens off' /etc/nginx/conf.d/*.conf /etc/nginx/nginx.conf 2>/dev/null && ok "nginx: server_tokens off" || warn "nginx показывает версию"
if [ $LOAD = 1 ]; then
  n429=$(seq 450 | xargs -P 60 -I{} curl -s -o /dev/null -w '%{http_code}\n' --max-time 10 "$API/health" | grep -c 429)
  [ "$n429" -gt 0 ] && ok "450 одновременных запросов → $n429 отбито (429)" || fail "Флуд не ограничивается"
else echo "       (нагрузочный тест лимита: --load)"; fi

hdr "10. TLS-сертификаты"
for d in "${DOMAINS[@]}" pl1.lumiva.agency; do
  end=$(echo | timeout 8 openssl s_client -servername "$d" -connect "$d:443" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
  [ -z "$end" ] && { warn "$d: не удалось прочитать сертификат"; continue; }
  days=$(( ( $(date -d "$end" +%s) - $(date +%s) ) / 86400 ))
  [ "$days" -gt 14 ] && ok "$d: ещё $days дн." || fail "$d: сертификат истекает через $days дн."
done

hdr "11. Уязвимые зависимости"
if [ $FULL = 1 ]; then
  for p in "${PROJECTS[@]}"; do
    [ -f "$p/package-lock.json" ] || continue
    r=$(cd "$p" && npm audit --omit=dev --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const v=JSON.parse(s).metadata.vulnerabilities;console.log(v.critical,v.high,v.moderate)}catch{console.log("? ? ?")}})')
    set -- $r
    if [ "$1" != 0 ] || [ "$2" != 0 ]; then fail "$p: critical $1, high $2, moderate $3  →  cd $p && npm audit fix"
    else ok "$p: critical 0, high 0 (moderate $3)"; fi
  done
else echo "       (npm audit всех проектов: --full)"; fi

hdr "12. Система"
up=$(apt list --upgradable 2>/dev/null | grep -c security)
[ "$up" = 0 ] && ok "Нет ожидающих security-обновлений ОС" || warn "$up security-обновлений ОС: apt upgrade"
[ -f /var/run/reboot-required ] && warn "Нужна перезагрузка после обновлений ядра" || ok "Перезагрузка не требуется"
du=$(df --output=pcent / | tail -1 | tr -dc 0-9); [ "$du" -lt 85 ] && ok "Диск занят на $du%" || warn "Диск занят на $du%"

echo
if [ $FAILS = 0 ]; then echo "${G}${B}Итог: FAIL 0, WARN $WARNS${N}"; else echo "${R}${B}Итог: FAIL $FAILS, WARN $WARNS${N}"; fi
[ $FAILS = 0 ]
