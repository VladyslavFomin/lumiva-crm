#!/usr/bin/env node
/**
 * Вымышленные данные для тестовой компании, которую смотрят проверяющие каталога Claude. Данные на английском.
 *
 *   CRM_URL=https://crm.lumiva.agency CLIENT_KEY=… EMAIL=… PASSWORD=… node scripts/seed-demo-company.mjs
 *
 * Сначала создайте отдельную компанию и её владельца, включите ей нужные модули и 25 номеров PMS.
 * Если в компании уже есть лиды или отели, скрипт
 * ничего не делает: так он не засорит рабочую компанию и не удвоит данные при повторном запуске.
 */
const { CRM_URL = 'https://crm.lumiva.agency', CLIENT_KEY, EMAIL, PASSWORD } = process.env;
if (!CLIENT_KEY || !EMAIL || !PASSWORD) {
  console.error('Нужны переменные CLIENT_KEY, EMAIL и PASSWORD');
  process.exit(1);
}

let auth = {};
async function api(method, path, body, headers = {}) {
  const r = await fetch(`${CRM_URL}/v1${path}`, {
    method,
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...auth, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

const session = await api('POST', '/auth/login', { clientKey: CLIENT_KEY, email: EMAIL, password: PASSWORD });
if (!session.accessToken) throw new Error('Вход не выполнен: отключите двухфакторный вход у тестового владельца');
auth = { authorization: `Bearer ${session.accessToken}` };

// Записи CRM создаём через сам MCP: заодно видно, что запись через него работает
const mcpToken = await api('POST', '/mcp-tokens', { name: 'Demo data', scope: 'read_write', ttlDays: 30, password: PASSWORD });
let rpc = 0;
async function tool(name, args = {}) {
  const r = await api(
    'POST',
    '/mcp',
    { jsonrpc: '2.0', id: ++rpc, method: 'tools/call', params: { name, arguments: args } },
    { authorization: `Bearer ${mcpToken.token}` },
  );
  const text = r.result?.content?.[0]?.text ?? '';
  if (r.error || r.result?.isError) throw new Error(`${name}: ${r.error?.message ?? text}`);
  return JSON.parse(text);
}
const idOf = (r) => r.id ?? r.leadId ?? r.lead?.id;
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

try {
  const [leads, hotels] = [await tool('crm_list_leads'), await api('GET', '/hotels')];
  if (leads.leads.length || (hotels.items ?? hotels).length) throw new Error('В компании уже есть данные — нужна пустая тестовая компания');

  // Отель первым: если номера PMS не подключены, останавливаемся, пока в компании ещё пусто
  const hotel = await api('POST', '/hotels', { name: 'Seaside Demo Hotel', city: 'Antalya', country: 'TR', stars: 5, currency: 'EUR', status: 'active' });
  try {
    for (const [name, basePrice, quantity] of [
      ['Standard Room', '120', 12],
      ['Family Room', '180', 9],
      ['Sea View Suite', '290', 4],
    ])
      await api('POST', `/hotels/${hotel.id}/room-types`, { name, basePrice, quantity, currency: 'EUR' });
  } catch (e) {
    await api('DELETE', `/hotels/${hotel.id}`);
    throw new Error(`Компании нужно 25 номеров PMS (их можно подарить в pl1). ${e.message}`);
  }
  await api('POST', '/hotels/demo-reservations', { count: 120 });

  const companies = [];
  for (const [name, country, city] of [
    ['Atlas Travel (demo)', 'DE', 'Berlin'],
    ['Northwind Events (demo)', 'GB', 'London'],
    ['Blue Harbor Tours (demo)', 'NL', 'Rotterdam'],
  ])
    companies.push(await api('POST', '/companies', { name, country, city, email: `info@${name.split(' ')[0].toLowerCase()}.example.com` }));

  for (const [i, [firstName, lastName, position]] of [
    ['Anna', 'Keller', 'Travel manager'],
    ['James', 'Brown', 'Event producer'],
    ['Sophie', 'de Vries', 'Owner'],
  ].entries())
    await tool('crm_create_contact', { firstName, lastName, position, companyId: companies[i].id, email: `${firstName.toLowerCase()}@example.com`, phone: `+1 202 555 010${i}` });

  const leadIds = [];
  for (const [i, [name, status, source, country]] of [
    ['Emma Wagner — family room in July', 'new', 'google', 'DE'],
    ['Lukas Schmidt — sea view suite', 'new', 'instagram', 'AT'],
    ['Oliver Smith — wedding for 60 guests', 'in_progress', 'website', 'GB'],
    ['Maria Novak — group booking, 12 rooms', 'in_progress', 'website', 'PL'],
    ['Daniel Kowalski — long stay', 'waiting', 'google', 'PL'],
    ['Aylin Demir — corporate retreat', 'won', 'referral', 'TR'],
  ].entries())
    leadIds.push(idOf(await tool('crm_create_lead', { name, status, source, country, email: `lead${i + 1}@example.com`, phone: `+1 202 555 011${i}` })));
  await tool('crm_add_lead_meeting', { leadId: leadIds[2], title: 'Wedding venue call', startsAt: `${day(2)}T10:00:00Z`, endsAt: `${day(2)}T10:30:00Z` });
  await tool('crm_create_note', { entityType: 'lead', entityId: leadIds[2], content: 'Prefers the garden terrace. Budget is about EUR 18,000.' });

  for (const [i, [name, amount]] of [
    ['Website for Atlas Travel', 4200],
    ['Autumn conference for Northwind', 9800],
  ].entries())
    await tool('crm_create_project', { name, amount, currency: 'EUR', companyId: companies[i].id });
  for (const [i, [title, priority, due]] of [
    ['Send the updated offer', 'high', 1],
    ['Confirm the guest list', 'medium', 4],
    ['Prepare the contract', 'medium', 7],
  ].entries())
    await tool('crm_create_company_task', { companyId: companies[i].id, title, priority, dueDate: day(due) });

  // Сделки — отдельный модуль, у компании он может быть выключен
  try {
    for (const [i, [name, amount]] of [
      ['Wedding package', 18000],
      ['Group stay, 12 rooms', 14400],
      ['Corporate retreat', 7600],
    ].entries())
      await tool('crm_deal_create', { name, amount, currency: 'EUR', leadId: leadIds[i === 2 ? 5 : i + 2] });
  } catch (e) {
    console.warn(`⚠ сделки пропущены: ${e.message}`);
  }

  // Реклама за 60 дней: цифры повторяются от запуска к запуску
  const items = [];
  for (let d = 60; d >= 1; d--)
    for (const [k, [dataSource, source, campaign, country]] of [
      ['google_ads', 'google', 'Search — hotel', 'DE'],
      ['google_ads', 'google', 'Search — brand', 'GB'],
      ['meta_ads', 'facebook', 'Summer offer', 'NL'],
    ].entries()) {
      const clicks = 40 + ((d * 7 + k * 13) % 35);
      items.push({ date: day(-d), dataSource, source, medium: 'cpc', campaign, country, clicks, sessions: clicks, impressions: clicks * 28, leads: (d + k) % 4, cost: +(clicks * (0.6 + k * 0.15)).toFixed(2), currency: 'EUR' });
    }
  const { token } = await api('POST', '/api-tokens/marketing/reveal', { password: PASSWORD });
  await api('POST', '/marketing/traffic/import', { items }, { 'x-api-token': token });

  console.log('✓ тестовые данные созданы');
} finally {
  await api('DELETE', `/mcp-tokens/${mcpToken.item?.id ?? mcpToken.id}`).catch((e) => console.warn(`⚠ отзовите токен «Demo data» в профиле: ${e.message}`));
}
