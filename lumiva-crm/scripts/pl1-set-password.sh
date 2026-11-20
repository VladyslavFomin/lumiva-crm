#!/usr/bin/env bash
# Сменить пароль администратора pl1 (таблица platform_admin_users).
# Пароль вводится скрыто, не попадает в историю shell и в логи.
# Использование: bash lumiva-crm/scripts/pl1-set-password.sh vlad@lumiva.agency
set -euo pipefail

EMAIL="${1:-}"
if [ -z "$EMAIL" ]; then
  echo "Укажи email: $0 vlad@lumiva.agency" >&2
  exit 1
fi

FOUND=$(docker exec lumiva_crm_db psql -U lumiva -d lumiva_crm -tAc \
  "select count(*) from platform_admin_users where email = '$(printf %s "$EMAIL" | sed "s/'/''/g")'")
if [ "$FOUND" != "1" ]; then
  echo "Админ $EMAIL не найден" >&2
  exit 1
fi

read -rsp "Новый пароль (мин. 12 символов): " P1; echo
read -rsp "Повтори пароль: " P2; echo
if [ "$P1" != "$P2" ]; then echo "Пароли не совпадают" >&2; exit 1; fi
if [ "${#P1}" -lt 12 ]; then echo "Слишком короткий" >&2; exit 1; fi

HASH=$(printf %s "$P1" | docker exec -i lumiva_crm_api node -e '
  let s = ""; process.stdin.on("data", d => s += d).on("end", () =>
    process.stdout.write(require("bcryptjs").hashSync(s, 12)));')
unset P1 P2

echo 'update platform_admin_users set "passwordHash" = :'"'"'hash'"'"', "updatedAt" = now() where email = :'"'"'email'"'"';' \
  | docker exec -i lumiva_crm_db psql -U lumiva -d lumiva_crm -v ON_ERROR_STOP=1 -q \
      -v email="$EMAIL" -v hash="$HASH"
echo "Готово: пароль для $EMAIL изменён. Старые входы в pl1 продолжат работать до истечения токена."
