import { BadRequestException, Logger } from '@nestjs/common';
import type { ModuleRef } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { IntegrationConnection } from '../integrations/integration-connection.entity';
import { resolveTenantAiOverrideFromRepo } from '../ai/tenant-ai-override.util';
import { normalizeCountry } from '../common/countries';
import type { HotelToRevision } from './hotel-to.entities';
import { childAgesFrom, parseAnyDate } from './hotel-to-sources';

type AiOpenAiService = import('../ai/ai-openai.service').AiOpenAiService;
type AiQuotaService = import('../ai/ai-quota.service').AiQuotaService;

const log = new Logger('HotelToMail');
const MODEL = 'gpt-4o-mini';
const IN_PRICE = 0.15;
const OUT_PRICE = 0.6;

const PROMPT = [
  'You extract hotel reservations from a tour operator e-mail or voucher (Turkish, English, Russian or German). Reply with JSON only:',
  '{"bookings":[{"voucherNo":"","kind":"new"|"modify"|"cancel","status":"ok"|"option"|"on_request","agency":"","operator":"",',
  '"room":"","board":"","checkIn":"YYYY-MM-DD","checkOut":"YYYY-MM-DD","nights":0,"adults":0,"childAges":[],',
  '"guests":[{"fullName":"","birthDate":"YYYY-MM-DD"|null,"nationality":"ISO-2"|null,"arrivalFlight":null,"departureFlight":null}],',
  '"price":null,"currency":null,"note":""}]}',
  'Rules: one item per ROOM (a voucher with 3 rooms → 3 items with the same voucherNo, guests split by room as written). ',
  'room and board — copy the codes/names exactly as written (e.g. "DBL SV", "AI"); never translate or guess our room names. ',
  'kind: cancel if the letter cancels (iptal, cancel, аннуляция); modify if it changes an existing booking (değişiklik, amendment, изменение); else new. ',
  'Dates: Turkish/Russian letters use DD.MM.YYYY. childAges — ages of children at check-in if stated (infants too). ',
  'Never invent: leave a field empty/null if it is not in the text. Return {"bookings":[]} if the text is not a reservation.',
].join('');

function toRevisions(data: any, childMaxAge: number): HotelToRevision[] {
  const list: any[] = Array.isArray(data?.bookings) ? data.bookings : [];
  const seq = new Map<string, number>();
  const out: HotelToRevision[] = [];
  for (const b of list.slice(0, 30)) {
    const voucher = String(b?.voucherNo || '').trim();
    const checkIn = parseAnyDate(b?.checkIn) || '';
    const checkOut = parseAnyDate(b?.checkOut) || '';
    const guests = (Array.isArray(b?.guests) ? b.guests : []).slice(0, 12).map((g: any) => ({
      fullName: String(g?.fullName || '').trim().slice(0, 200),
      birthDate: parseAnyDate(g?.birthDate),
      nationality: normalizeCountry(String(g?.nationality || '')),
      arrivalFlight: g?.arrivalFlight ? String(g.arrivalFlight).slice(0, 40) : null,
      departureFlight: g?.departureFlight ? String(g.departureFlight).slice(0, 40) : null,
    })).filter((g: any) => g.fullName);
    const statedAges = (Array.isArray(b?.childAges) ? b.childAges : []).map(Number).filter((n: number) => Number.isFinite(n) && n >= 0 && n < 18);
    const n = (seq.get(voucher) || 0) + 1;
    seq.set(voucher, n);
    out.push({
      externalKey: `${voucher}#${n}`,
      voucherNo: voucher,
      kind: b?.kind === 'cancel' ? 'cancel' : b?.kind === 'modify' ? 'modify' : 'new',
      status: b?.status === 'option' ? 'option' : b?.status === 'on_request' ? 'on_request' : 'ok',
      agencyCode: b?.agency ? String(b.agency).trim().slice(0, 160) : null,
      agencyName: b?.agency ? String(b.agency).trim().slice(0, 160) : null,
      operatorCode: b?.operator ? String(b.operator).trim().slice(0, 160) : null,
      operatorName: b?.operator ? String(b.operator).trim().slice(0, 160) : null,
      roomCode: String(b?.room || '').trim().slice(0, 160),
      roomName: String(b?.room || '').trim().slice(0, 160) || null,
      boardCode: b?.board ? String(b.board).trim().slice(0, 40) : null,
      boardName: b?.board ? String(b.board).trim().slice(0, 40) : null,
      checkIn,
      checkOut,
      nights: Number(b?.nights) > 0 ? Math.round(Number(b.nights)) : null,
      adults: Math.max(1, Math.round(Number(b?.adults) || 0) || Math.max(1, guests.length - statedAges.length)),
      childAges: statedAges.length ? statedAges : childAgesFrom(guests, checkIn, childMaxAge),
      guests,
      price: Number(b?.price) > 0 ? Number(b.price) : null,
      currency: b?.currency ? String(b.currency).toUpperCase().slice(0, 3) : null,
      note: b?.note ? String(b.note).slice(0, 2000) : null,
    });
  }
  return out;
}

/**
 * Письмо / текст PDF-ваучера → ревизии ТО через ИИ (свой ключ тенанта или платформенный с квотой).
 * Результат всегда идёт во «Входящие» на проверку человеком — сам ничего не применяет.
 * HOTEL_TO_AI_MOCK=1 (только тест-стенды): вместо ИИ берётся JSON из блока ```json … ``` в тексте.
 */
export async function parseToMail(
  moduleRef: ModuleRef,
  tenantId: string,
  userId: string | null,
  input: { text: string; subject: string | null; from: string | null; childMaxAge: number },
): Promise<HotelToRevision[]> {
  if (process.env.HOTEL_TO_AI_MOCK === '1') {
    const m = /```json\s*([\s\S]*?)```/.exec(input.text);
    if (!m) return [];
    return toRevisions(JSON.parse(m[1]), input.childMaxAge);
  }
  const ds = moduleRef.get(DataSource, { strict: false });
  const override = await resolveTenantAiOverrideFromRepo(ds.getRepository(IntegrationConnection), tenantId);
  const byok = !!override;
  const quota: AiQuotaService = moduleRef.get(require('../ai/ai-quota.service').AiQuotaService, { strict: false });
  if (!byok && (await quota.getQuotaSnapshot(tenantId)).totalAvailableCents <= 0) {
    throw new BadRequestException({ code: 'AI_QUOTA_EXCEEDED', message: 'Квота ИИ исчерпана — письма туроператоров разберутся, когда она пополнится' });
  }
  const oai: AiOpenAiService = moduleRef.get(require('../ai/ai-openai.service').AiOpenAiService, { strict: false });
  const content = [input.subject && `Subject: ${input.subject}`, input.from && `From: ${input.from}`, '', input.text].filter((x) => x !== null && x !== undefined).join('\n');
  const { message, usage } = await oai
    .chatCompletionWithConfig(
      { tenantId, messages: [{ role: 'system', content: PROMPT }, { role: 'user', content }], modelOverride: byok ? undefined : MODEL, temperatureOverride: 0, jsonMode: true, timeoutMs: 60_000 } as any,
      byok ? override : undefined,
    )
    .catch((e) => {
      if (byok) throw e;
      log.warn(`tenant ${tenantId}: TO mail parse failed: ${(e as Error).message}`);
      throw new BadRequestException({ code: 'AI_UNAVAILABLE', message: 'ИИ временно недоступен — повторите позже' });
    });
  if (!byok) {
    const cents = oai.estimateCostCents(usage.prompt_tokens || 0, usage.completion_tokens || 0, IN_PRICE, OUT_PRICE);
    await quota
      .chargeCents(tenantId, cents, { userId: userId || undefined, kind: 'chat', model: MODEL, promptTokens: usage.prompt_tokens || 0, completionTokens: usage.completion_tokens || 0 })
      .catch((e) => log.warn(`tenant ${tenantId}: TO mail quota charge failed: ${(e as Error).message}`));
  }
  let data: any;
  try {
    data = JSON.parse(String(message.content || '{}'));
  } catch {
    throw new BadRequestException({ code: 'HOTEL_TO_MAIL_PARSE', message: 'ИИ вернул не JSON — письмо оставлено без разбора' });
  }
  return toRevisions(data, input.childMaxAge);
}
