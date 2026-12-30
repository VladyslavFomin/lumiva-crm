# Сайт отеля Lumiva

Все номера, цены, услуги, тексты и фото приходят из CRM. Брони и заявки уходят туда же.

```
браузер ──/api──▶ сервер сайта (server/) ──ключ──▶ CRM /v1/hotel-site
```

Ключ CRM лежит только в `.env` на сервере сайта. В код, сборку (`dist`) и браузер он не попадает.

## Запуск

1. В CRM: **Отели → Сайт**. На вкладке «Ключ доступа» создайте ключ. Он показывается один раз.
2. На сервере сайта (нужен Node 22):

   ```bash
   npm ci && npm run build
   cp .env.example .env && chmod 600 .env   # впишите LUMIVA_API_URL и LUMIVA_SITE_KEY
   npm start                                # http://127.0.0.1:4180
   ```
3. Постоянный запуск — `/etc/systemd/system/lumiva-resort.service`:

   ```ini
   [Unit]
   Description=Lumiva hotel site
   After=network.target

   [Service]
   User=lumiva-site
   WorkingDirectory=/var/www/lumiva-resort
   ExecStart=/usr/bin/node server/index.mjs
   Restart=always
   NoNewPrivileges=true
   ProtectSystem=strict
   ProtectHome=true

   [Install]
   WantedBy=multi-user.target
   ```

   Владелец `.env` — пользователь `lumiva-site`.
4. nginx (сертификат HTTPS обязателен). Заголовки нужны для лимитов и защищённых кук:

   ```nginx
   location / {
     proxy_pass http://127.0.0.1:4180;
     proxy_set_header Host $host;
     proxy_set_header X-Real-IP $remote_addr;
     proxy_set_header X-Forwarded-Proto $scheme;
   }
   ```

Разработка: `npm run dev` (страницы, порт 5180) и `npm run server` (API, порт 4180). Проверка сервера: `npm test`.

## Если ключ утёк

CRM → Отели → Сайт → Ключ доступа → заменить ключ без отсрочки. Новый ключ впишите в `.env` и перезапустите сервис. Плановая замена — с отсрочкой 24 часа: старый ключ работает, пока вы меняете `.env`.

Правки в CRM появляются на сайте в течение минуты.
