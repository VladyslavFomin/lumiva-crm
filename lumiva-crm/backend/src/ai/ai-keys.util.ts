/**
 * Свои ключи ИИ тенанта (Интеграции → «OpenAI / LLM», catalogId 'openai', провайдер OpenAI или
 * Anthropic). Ключей может быть несколько: один помечается основным (config.isDefault) — его берут
 * чат и помощники; ИИ-сотрудники и агенты ИИ-отделов выбирают ключ явно.
 *
 * Расход по своему ключу провайдер списывает с клиента напрямую, квоту Lumiva он не трогает. Мы
 * пишем его в ai_usage_logs (connection_id, byok_micros) — оценка по публичным ценам моделей.
 */

/** Цена, USD за 1M токенов (вход / выход). Нет в таблице — считаем только токены. */
const PRICES: Array<{ re: RegExp; inp: number; out: number }> = [
  // Anthropic
  { re: /^claude-(fable|mythos)-5/, inp: 10, out: 50 },
  { re: /^claude-opus-5-5/, inp: 4, out: 20 },
  { re: /^claude-opus-(5|4-8|4-7|4-6)/, inp: 5, out: 25 },
  { re: /^claude-sonnet-5/, inp: 2, out: 10 },
  { re: /^claude-sonnet-4/, inp: 3, out: 15 },
  { re: /^claude-haiku-5-5/, inp: 0.1, out: 0.5 },
  { re: /^claude-haiku-4/, inp: 1, out: 5 },
  // OpenAI
  { re: /^gpt-4\.1-nano/, inp: 0.1, out: 0.4 },
  { re: /^gpt-4\.1-mini/, inp: 0.4, out: 1.6 },
  { re: /^gpt-4\.1/, inp: 2, out: 8 },
  { re: /^gpt-4o-mini/, inp: 0.15, out: 0.6 },
  { re: /^gpt-4o/, inp: 2.5, out: 10 },
  { re: /^gpt-4-turbo/, inp: 10, out: 30 },
  { re: /^gpt-3\.5/, inp: 0.5, out: 1.5 },
  { re: /^o3-mini|^o4-mini/, inp: 1.1, out: 4.4 },
  { re: /^o1(?!-mini)/, inp: 15, out: 60 },
];

export function modelPrice(model: string | null | undefined): { inp: number; out: number } | null {
  const m = String(model ?? '').trim().toLowerCase();
  if (!m) return null;
  const hit = PRICES.find((p) => p.re.test(m));
  return hit ? { inp: hit.inp, out: hit.out } : null;
}

/** Оценка стоимости в миллионных долях доллара (без округления мелких вызовов до нуля). */
export function estimateMicros(model: string | null | undefined, promptTokens: number, completionTokens: number): number {
  const p = modelPrice(model);
  if (!p) return 0;
  return Math.round(promptTokens * p.inp + completionTokens * p.out);
}

/** micros USD → центы (как остальной учёт ИИ, где цена считается в центах). */
export const microsToCents = (micros: number) => micros / 10_000;

/** Основной ключ: помеченный isDefault, иначе первый в списке (как было до нескольких ключей). */
export function pickDefaultKey<T extends { cfg: Record<string, any> | null | undefined }>(list: T[]): T | undefined {
  const usable = list.filter((x) => x.cfg?.apiToken);
  return usable.find((x) => x.cfg?.isDefault === true) ?? usable[0];
}

/** Откуда пришёл расход — для разбивки в «Ключи и расход». */
export type AiUsageSource = 'chat' | 'employee' | 'office' | 'helper' | 'other';
export type AiUsageMeta = {
  source?: AiUsageSource;
  userId?: string | null;
  departmentId?: string | null;
  officeTaskId?: string | null;
};
