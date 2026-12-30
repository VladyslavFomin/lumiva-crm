import { statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSite } from './app.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(root, '.env');
try {
  const mode = statSync(envFile).mode & 0o077;
  if (mode) console.warn('Внимание: .env доступен другим пользователям сервера. Выполните: chmod 600 .env');
  process.loadEnvFile(envFile);
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}

const { LUMIVA_API_URL: apiUrl, LUMIVA_SITE_KEY: key, HOST = '127.0.0.1', PORT = '4180', TRUST_PROXY = '1' } = process.env;
if (Object.keys(process.env).some((k) => k.startsWith('VITE_') && String(process.env[k]).startsWith('lhs_'))) {
  console.error('Ключ сайта лежит в переменной VITE_*: такие переменные попадают в браузер. Перенесите его в LUMIVA_SITE_KEY и замените ключ в CRM.');
  process.exit(1);
}
if (!apiUrl || !/^lhs_/.test(key || '')) {
  console.error('Заполните .env: LUMIVA_API_URL и LUMIVA_SITE_KEY (CRM → Отели → Сайт → Ключ доступа).');
  process.exit(1);
}
const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/.test(apiUrl);
if (!apiUrl.startsWith('https://') && !local) {
  console.error('LUMIVA_API_URL должен начинаться с https://, иначе ключ пойдёт по сети открытым текстом.');
  process.exit(1);
}
createSite({ apiUrl, key, dist: path.join(root, 'dist'), trustProxy: TRUST_PROXY !== '0' }).listen(Number(PORT), HOST, () => console.log(`Сайт: http://${HOST}:${PORT}`));
