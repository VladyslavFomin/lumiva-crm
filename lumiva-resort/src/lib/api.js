/** Браузер говорит только с сервером сайта (/api). Ключа CRM здесь нет и быть не должно. */
export async function api(path, { method = 'GET', body } = {}) {
  let r;
  try {
    r = await fetch(`/api/${path}`, { method, headers: method === 'GET' ? {} : { 'content-type': 'application/json' }, body: method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify(body || {}) });
  } catch {
    throw Object.assign(new Error('Нет связи. Проверьте интернет и попробуйте ещё раз.'), { code: 'OFFLINE' });
  }
  const data = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(data?.message || 'Не получилось. Попробуйте ещё раз.'), { code: data?.code, status: r.status });
  return data;
}
export const post = (path, body) => api(path, { method: 'POST', body });
export const query = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();
