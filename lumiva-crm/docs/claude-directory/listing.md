# Карточка Lumiva CRM в каталоге Claude

Документация Claude: https://claude.com/docs/connectors/building/submission (сверено 1 января 2027). Вопросы — mcp-review@anthropic.com.

## Порядок подачи

Подать может любой платный аккаунт Claude: Pro, Max, Ultra — сам пользователь, Team и Enterprise — владелец организации. Карточка принадлежит той организации, из которой подана.

1. https://claude.ai/directory/manage → **Submit new** → **MCP connector**.
2. **Connection** — адрес сервера `https://crm.lumiva.agency/v1/mcp`. Варианты с несколькими адресами не нужны: клиенты со своим доменом вписывают его на странице входа.
3. **Tools** — список загрузится сам. Ошибок про title и annotations быть не должно.
4. **Listing** — поля из таблицы ниже.
5. **Use cases** — примеры запросов ниже. Что нужно пользователю: аккаунт Lumiva CRM. Данные: чтение и запись.
6. **Company** — название, сайт и контакт, на который придут ответы.
7. **Authentication** — OAuth с динамической регистрацией клиента (DCR). Client ID и secret не нужны.
8. **Data handling** — API собственный; медицинских данных и рекламы нет.
9. **Test & launch** — подтвердить, что каждый инструмент проверен. Пароли в форму не вписывать.
10. **Compliance** — семь подтверждений, затем **Submit**.

После одобрения нажмите **Publish** на странице заявки: сама карточка не публикуется. Срок проверки Anthropic не называет. Сначала коннектор получает метку Community, для неё тестовый вход не нужен. Для проверки Verified рецензент сам напишет и попросит тестовый доступ.

Название и описание потом можно менять (правки проходят проверку), slug — нельзя.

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
