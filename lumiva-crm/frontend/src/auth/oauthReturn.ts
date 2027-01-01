// Вход мог понадобиться посреди подключения Claude: запоминаем страницу согласия и возвращаемся на неё.
const KEY = 'lumiva_oauth_return';
const TTL_MS = 15 * 60_000;
const PATH = '/oauth/authorize';

export function saveOauthReturn(search: string) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ search, ts: Date.now() }));
  } catch {
    // хранилище недоступно — после входа откроется рабочий стол
  }
}

export function clearOauthReturn() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // нечего чистить
  }
}

/** Куда идти после входа. Путь фиксирован, из хранилища берутся только параметры. */
export function afterLoginPath(): string {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) || 'null') as { search?: unknown; ts?: unknown } | null;
    if (v && typeof v.search === 'string' && v.search.startsWith('?') && typeof v.ts === 'number' && Date.now() - v.ts < TTL_MS) {
      return `${PATH}${v.search}`;
    }
  } catch {
    // повреждённая запись — обычный вход
  }
  return '/dashboard';
}
