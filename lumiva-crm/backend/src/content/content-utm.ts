/**
 * UTM-метки на ссылки в тексте поста (при публикации): лид, пришедший по ссылке, несёт utm_content=p<8 символов id поста>
 * — так в аналитике видно, какой пост принёс заявку (leads."utmContent"). Ссылки на соцсети/мессенджеры не трогаем,
 * уже размеченные (есть utm_*) — тоже. Без зависимостей: импортируется публикатором и тестами.
 */
const SKIP_HOSTS = /(^|\.)(instagram\.com|facebook\.com|fb\.me|t\.me|telegram\.me|wa\.me|whatsapp\.com|linkedin\.com|threads\.net|vk\.com|youtube\.com|youtu\.be|tiktok\.com|twitter\.com|x\.com)$/i;

export const postUtmContent = (postId: string) => `p${String(postId).replace(/-/g, '').slice(0, 8)}`;

const TR: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u',
};

/** Метка кампании латиницей (кириллица в UTM превращается в %D0%… и плохо читается в отчётах). */
export function utmSlug(s: string | null | undefined): string {
  return (
    String(s || '')
      .toLowerCase()
      .split('')
      .map((c) => TR[c] ?? c)
      .join('')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'smm'
  );
}

export function tagLinks(text: string, o: { network: string; campaign: string; content: string }): string {
  return String(text || '').replace(/https?:\/\/[^\s<>"'«»()]+[^\s<>"'«»().,!?:;]/gi, (raw) => {
    let u: URL;
    try {
      u = new URL(raw);
    } catch {
      return raw;
    }
    if (SKIP_HOSTS.test(u.hostname)) return raw;
    if ([...u.searchParams.keys()].some((k) => k.toLowerCase().startsWith('utm_'))) return raw;
    u.searchParams.set('utm_source', o.network);
    u.searchParams.set('utm_medium', 'social');
    u.searchParams.set('utm_campaign', o.campaign);
    u.searchParams.set('utm_content', o.content);
    // голый домен «https://site.com» без пути — URL добавит «/»: оставляем как есть, только с параметрами
    const out = u.toString();
    return !/\/$/.test(raw) && u.pathname === '/' && !raw.replace(/^https?:\/\/[^/?#]+/i, '').startsWith('/') ? out.replace('/?', '?') : out;
  });
}
