/**
 * Фронтенд передаёт successUrl в Stripe-формате (`?session_id={CHECKOUT_SESSION_ID}`). Для
 * провайдеров, которые сами подтверждают оплату на сервере до редиректа (iyzico, WayForPay,
 * Paddle), этот плейсхолдер убираем и дописываем `provider` + `status` — страницы биллинга,
 * ИИ-офиса и мест ИИ-сотрудников уже умеют читать этот формат (см. iyzico-callback).
 */
export function buildProviderReturnUrl(baseUrl: string, provider: string, status: 'paid' | 'failed' | 'pending'): string {
  const fallback = `${(process.env.FRONTEND_URL || '').replace(/\/$/, '')}/billing`;
  let url: URL;
  try {
    url = new URL(baseUrl || fallback);
  } catch {
    url = new URL(fallback);
  }
  url.searchParams.delete('session_id');
  url.searchParams.set('provider', provider);
  url.searchParams.set('status', status);
  return url.toString();
}

/**
 * Принимаем возвратные URL только на свой фронтенд (или на подтверждённый домен тенанта) —
 * иначе это открытый редирект с нашего API.
 */
export function sanitizeReturnUrl(raw: string | undefined | null, tenantDomain?: string | null): string {
  const frontend = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
  const fallback = `${frontend}/billing`;
  if (!raw) return fallback;
  try {
    const u = new URL(raw.replace('{CHECKOUT_SESSION_ID}', 'x'));
    const allowed = new URL(frontend || 'https://crm.lumiva.agency');
    const okHost = u.host === allowed.host || (!!tenantDomain && u.host === tenantDomain.toLowerCase());
    if (u.protocol !== 'https:' || !okHost) return fallback;
    return raw;
  } catch {
    return fallback;
  }
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
