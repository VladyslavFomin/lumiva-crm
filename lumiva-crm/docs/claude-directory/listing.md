# Карточка Lumiva CRM в каталоге Claude

Подача: https://claude.ai/directory/manage → Submit new → MCP connector. Нужен платный план Claude. Вопросы — mcp-review@anthropic.com.

## Поля

| Поле | Значение |
|---|---|
| Name | Lumiva CRM |
| Slug (потом не меняется) | `lumiva-crm` |
| Server URL | https://crm.lumiva.agency/v1/mcp |
| Authentication | OAuth |
| Categories | Sales, Marketing, Productivity (ближайшие из списка в форме) |
| Documentation URL | https://crm.lumiva.agency/integrations/claude?lang=en |
| Privacy policy URL | https://crm.lumiva.agency/privacy?lang=en |
| Support | info@lumiva.agency |
| Icon | `docs/claude-directory/icon.png` (512×512) |

**One-liner**

> Ask Claude about your leads, deals, projects, hotel reservations and ad spend, and update your CRM in plain language.

**Description**

> Lumiva CRM brings sales, marketing and hotel operations into one system. This connector lets Claude work with your company's CRM data.
>
> Ask about:
> • Marketing: ad spend, clicks, ROI, channels and countries
> • Hotels: reservations by arrival date, occupancy, revenue and guest reviews
> • Sales: leads, meetings, contacts, companies, deals and sales
> • Work: projects, company tasks and notes
> • Services: bookings, staff and available times
>
> With write access, Claude can also create and update leads, contacts, projects, tasks and deals, schedule lead meetings and add notes. It cannot delete records, send emails, change prices or create reservations.
>
> You sign in with your Lumiva CRM account and choose read-only or read and write access. Claude sees only what your role allows, every change is recorded in the audit log, and you can disconnect at any time in your profile. Guest passport data is never shared.
>
> A Lumiva CRM account is required.

**Example prompts**

1. Which reservations check in tomorrow?
2. Compare ad spend by channel for last month.
3. Which deals are open and what are they worth?
4. Create a lead: Anna Keller, anna@example.com, wants a room in July.

## Компания для проверяющих

1. Создайте отдельную компанию: язык интерфейса — английский, доступ через API включён, срок доступа — с запасом на время проверки.
2. Включите модули «Маркетинг», «Отели», «Сделки», «Бронирования», «Отзывы» и подарите 25 номеров PMS в pl1.
3. Двухфакторный вход у владельца не включайте: проверяющие не смогут получить код.
4. Наполните компанию вымышленными данными:

   ```
   CLIENT_KEY=… EMAIL=… PASSWORD=… node scripts/seed-demo-company.mjs
   ```

   Скрипт работает только с пустой компанией. Бронирования услуг и отзывы он не создаёт: эти инструменты вернут пустые списки.
5. Ключ клиента, почту и пароль передайте проверяющим только тем способом, который они укажут. В форму заявки и в репозиторий их не вписывайте.

## Перед подачей

- [ ] backend и frontend выложены, `scripts/install-mcp-nginx.sh` запущен на сервере
- [ ] обе команды `curl` из `docs/mcp-lumiva-crm.md` отвечают JSON
- [ ] коннектор подключён в claude.ai через Add custom connector, каждый инструмент вызван на тестовой компании
