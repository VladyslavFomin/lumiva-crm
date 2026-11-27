import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import axios from 'axios';
import { readFile } from 'fs/promises';
import { extractRelativePathFromPublicUrl, joinUploadsAbsolute } from '../common/uploads-root.util';
import { ADAPTERS, type MediaItem, type Network } from './content-adapters';
import { ContentService, pgRows } from './content.service';
import { ContentLibraryService } from './content-library.service';
import { ContentBrandService } from './content-brand.service';
import { ContentGrowthService, EVENT_KINDS } from './content-growth.service';
import { HOLIDAYS, defaultHolidayKeys, nextDate } from './content-holidays';

/** publishAt — местное «YYYY-MM-DD HH:mm» (праздник, старт скидки); без него — черновик без даты. */
type Draft = { key: string; title: string; rubric: string; text: string; media: MediaItem[]; brand: { layout: string; headline: string; kicker?: string; badge?: string }; publishAt?: string };

const LANG_NAMES: Record<string, string> = { ru: 'Russian', en: 'English', tr: 'Turkish', de: 'German' };
/** сколько постов одного вида в неделю максимум — события не должны заваливать ленту */
const PER_WEEK = 2;

/**
 * Посты из событий CRM (SMM → Контент-план → «Автопосты из событий»): свободные даты и акции отеля, новые товары,
 * снижение цены, скидки на товары, праздники. Отзывы убраны по решению владельца (2026-11-22). Каждый раз — черновик «без даты» в отдельном плане «События»: человек проверяет и ставит время.
 * Один источник — один пост (content_posts.event_key, уникальный на компанию).
 */
@Injectable()
export class ContentEventsService {
  private readonly log = new Logger(ContentEventsService.name);
  private running = false;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly content: ContentService,
    private readonly library: ContentLibraryService,
    private readonly brand: ContentBrandService,
    private readonly growth: ContentGrowthService,
  ) {}

  private async q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    return pgRows<T>(await this.db.query(sql, params));
  }

  @Cron('15 7 * * *')
  async daily(): Promise<void> {
    if (this.running || process.env.CONTENT_EVENTS_OFF === '1') return;
    this.running = true;
    try {
      const rows = await this.q<{ tenantId: string }>(
        `SELECT "tenantId" FROM content_settings WHERE ${EVENT_KINDS.map((k) => `(events->>'${k}')::boolean`).join(' OR ')}`,
      );
      for (const r of rows) await this.runTenant(r.tenantId).catch((e) => this.log.warn(`events ${r.tenantId}: ${(e as Error).message}`));
    } finally {
      this.running = false;
    }
  }

  /** Проход по одной компании (крон или кнопка «Проверить сейчас»). */
  async runTenant(tenantId: string): Promise<{ created: number; planId: string | null; kinds: Record<string, number> }> {
    const { events } = await this.growth.settings(tenantId);
    let chans = (await this.content.channelsForDepartment(tenantId, null)).filter((c) => c.status === 'ok');
    if (events.channelIds?.length) chans = chans.filter((c) => events.channelIds!.includes(c.id));
    if (!chans.length) return { created: 0, planId: null, kinds: {} };
    const [t] = await this.q<{ lang: string | null; tz: string | null }>(`SELECT "uiLanguage" AS lang, timezone AS tz FROM tenants WHERE id = $1`, [tenantId]);
    const tz = String(t?.tz || '') || 'Europe/Istanbul';
    // uiLanguage бывает «Tr» / «RU» — сравниваем в нижнем регистре
    const lang = LANG_NAMES[String(t?.lang || '').toLowerCase()] ? String(t!.lang).toLowerCase() : 'ru';

    const drafts: Draft[] = [];
    const safe = async (name: string, fn: () => Promise<Draft[]>) => fn().catch((e) => (this.log.warn(`${name}: ${(e as Error).message}`), [] as Draft[]));
    if (events.lowOccupancy) drafts.push(...(await safe('occupancy', () => this.occupancyDrafts(tenantId, lang))));
    if (events.hotelPromos) drafts.push(...(await safe('promos', () => this.promoDrafts(tenantId, lang))));
    if (events.products) drafts.push(...(await safe('products', () => this.productDrafts(tenantId, lang))));
    if (events.priceDrops) drafts.push(...(await safe('priceDrops', () => this.priceDropDrafts(tenantId, lang))));
    if (events.productSales) drafts.push(...(await safe('sales', () => this.saleDrafts(tenantId, lang))));
    if (events.holidays) drafts.push(...(await safe('holidays', () => this.holidayDrafts(tenantId, lang, events.holidayKeys?.length ? events.holidayKeys : defaultHolidayKeys(lang), events.holidayLeadDays || 7))));
    if (!drafts.length) return { created: 0, planId: null, kinds: {} };

    const [plan] = await this.q<{ id: string }>(
      `INSERT INTO content_plans (tenant_id, title, status, source) VALUES ($1, $2, 'review', 'event') RETURNING id`,
      [tenantId, `${{ ru: 'События', en: 'Events', tr: 'Etkinlikler', de: 'Ereignisse' }[lang]} · ${new Date().toISOString().slice(0, 10)}`],
    );
    const kinds: Record<string, number> = {};
    let created = 0;
    for (const d of drafts) {
      // сторис/рилс тут не нужны: обычный пост; Instagram требует картинку — без неё будет бренд-карточка
      const [row] = await this.q<{ id: string }>(
        `INSERT INTO content_posts (tenant_id, plan_id, title, rubric, format, text, media, status, source, event_key)
         VALUES ($1,$2,$3,$4,'post',$5,$6::jsonb,'draft','event',$7)
         ON CONFLICT (tenant_id, event_key) WHERE event_key IS NOT NULL DO NOTHING RETURNING id`,
        [tenantId, plan.id, d.title.slice(0, 255), d.rubric.slice(0, 120), d.text.slice(0, 60_000), JSON.stringify(d.media), d.key],
      );
      if (!row) continue;
      const at = d.publishAt ? await this.content.localToUtc(d.publishAt, tz) : null;
      for (const c of chans) {
        if (ADAPTERS[c.network as Network]?.caps.videoOnly) continue;
        await this.q(`INSERT INTO content_variants (tenant_id, post_id, channel_id, publish_at) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [tenantId, row.id, c.id, at]);
      }
      await this.brand
        .applyToPost(tenantId, null, row.id, { index: d.media.length ? 0 : undefined, ...d.brand })
        .catch((e) => this.log.warn(`event brand: ${(e as Error).message}`));
      if (chans.some((c) => c.rules?.lang)) await this.content.translateVariants(tenantId, row.id).catch(() => undefined);
      created++;
      const k = d.key.split(':')[0];
      kinds[k] = (kinds[k] || 0) + 1;
    }
    if (!created) {
      await this.q(`DELETE FROM content_plans WHERE id = $1`, [plan.id]);
      return { created: 0, planId: null, kinds };
    }
    return { created, planId: plan.id, kinds };
  }

  // ───────────── источники ─────────────

  private async weekCount(tenantId: string, prefix: string): Promise<number> {
    const [r] = await this.q<{ n: number }>(
      `SELECT count(*)::int n FROM content_posts WHERE tenant_id = $1 AND event_key LIKE $2 AND created_at > now() - interval '7 days'`,
      [tenantId, `${prefix}:%`],
    );
    return r?.n || 0;
  }

  /** Новые товары (7 дней) с картинкой — анонс «новинка». */
  private async productDrafts(tenantId: string, lang: string): Promise<Draft[]> {
    const left = PER_WEEK - (await this.weekCount(tenantId, 'product'));
    if (left <= 0) return [];
    const rows = await this.q<{ id: string; name: string; description: string | null; price: string | null; salePrice: string | null; currency: string | null; images: unknown }>(
      `SELECT p.id, p.name, p.description, p.price, p."salePrice", p.currency, p.images FROM products p
        WHERE p."tenantId" = $1 AND NOT p."isDeleted" AND p.status = 'active' AND p."createdAt" > now() - interval '7 days'
          AND jsonb_array_length(COALESCE(p.images, '[]'::jsonb)) > 0
          AND NOT EXISTS (SELECT 1 FROM content_posts c WHERE c.tenant_id = $1 AND c.event_key = 'product:' || p.id::text)
        ORDER BY p."createdAt" DESC LIMIT $2`,
      [tenantId, left],
    );
    const out: Draft[] = [];
    for (const p of rows) {
      const img = await this.productImage(tenantId, p.images);
      const price = p.salePrice || p.price;
      const ai = await this.aiJson(
        tenantId,
        `You write a short social media post announcing a new product. Language: ${LANG_NAMES[lang]}. Return JSON {"title": "<short internal title>", "headline": "<max 6 words for the image>", "text": "<post: hook, 2–3 sentences about the product from the description, call to action; then 3–5 hashtags>"}. Use only the given facts; mention the price only if it is given.`,
        `Product: ${p.name}\nPrice: ${price ? `${Number(price)} ${p.currency || ''}` : 'not given'}\nDescription: ${String(p.description || '').replace(/<[^>]+>/g, ' ').slice(0, 2000)}`,
      );
      if (!ai?.text) continue;
      out.push({
        key: `product:${p.id}`,
        title: String(ai.title || p.name),
        rubric: { ru: 'Новинки', en: 'New', tr: 'Yeni', de: 'Neu' }[lang]!,
        text: String(ai.text),
        media: img ? [img] : [],
        brand: { layout: img ? 'photo' : 'accent', headline: String(ai.headline || p.name).slice(0, 110), kicker: { ru: 'Новинка', en: 'New', tr: 'Yeni', de: 'Neu' }[lang], badge: price ? `${Number(price).toLocaleString('ru-RU')} ${p.currency || ''}`.trim() : undefined },
      });
    }
    return out;
  }

  /**
   * Свободные даты: отели, которые реально ведут брони в CRM (≥ 10 броней за 60 дней), окна от 3 ночей
   * с загрузкой < 40 % на ближайшие 30 дней. Скидок ИИ не придумывает — только «есть свободные номера».
   */
  private async occupancyDrafts(tenantId: string, lang: string): Promise<Draft[]> {
    const left = PER_WEEK - (await this.weekCount(tenantId, 'low'));
    if (left <= 0) return [];
    const hotels = await this.q<{ id: string; name: string; units: number }>(
      `SELECT h.id, h.name, (SELECT count(*)::int FROM hotel_room_units u WHERE u."hotelId" = h.id AND u.active) units
         FROM hotels h WHERE h."tenantId" = $1
          AND (SELECT count(*) FROM hotel_reservations r WHERE r."hotelId" = h.id AND r."createdAt" > now() - interval '60 days') >= 10`,
      [tenantId],
    );
    const out: Draft[] = [];
    for (const h of hotels.filter((x) => x.units >= 5)) {
      if (out.length >= left) break;
      const nights = await this.q<{ d: string; occ: number }>(
        `SELECT to_char(d, 'YYYY-MM-DD') d,
                (SELECT count(*)::int FROM hotel_reservations r WHERE r."hotelId" = $1 AND r.status NOT IN ('cancelled','no_show')
                    AND r."checkIn" <= d::date AND r."checkOut" > d::date) occ
           FROM generate_series(current_date + 3, current_date + 30, interval '1 day') d`,
        [h.id],
      );
      // первое окно ≥ 3 ночей подряд с загрузкой < 40 %
      let start = -1;
      let win: { from: string; to: string } | null = null;
      nights.forEach((n, i) => {
        const low = n.occ / h.units < 0.4;
        if (low && start < 0) start = i;
        if ((!low || i === nights.length - 1) && start >= 0 && !win) {
          const end = low ? i : i - 1;
          if (end - start + 1 >= 3) win = { from: nights[start].d, to: nights[end].d };
          start = -1;
        }
      });
      if (!win) continue;
      const w = win as { from: string; to: string };
      const key = `low:${h.id}:${w.from}`;
      const [dup] = await this.q(`SELECT 1 FROM content_posts WHERE tenant_id = $1 AND (event_key = $2 OR (event_key LIKE $3 AND created_at > now() - interval '7 days'))`, [tenantId, key, `low:${h.id}:%`]);
      if (dup) continue;
      const ai = await this.aiJson(
        tenantId,
        `You write a social media post for a hotel that has free rooms on some dates. Language: ${LANG_NAMES[lang]}. Return JSON {"title": "<short internal title>", "headline": "<max 7 words for the image>", "text": "<post: invite guests for these dates — why it is a good time to come, rooms are available, call to book (direct message or the link in profile); then 4–6 hashtags>"}.
Rules: NEVER invent discounts, prices, packages or amenities; do not say the hotel is empty.`,
        `Hotel: ${h.name}\nDates with free rooms: ${w.from} – ${w.to}`,
      );
      if (!ai?.text) continue;
      const fmt = (s: string) => new Date(`${s}T12:00:00Z`).toLocaleDateString(lang === 'en' ? 'en-GB' : lang, { day: 'numeric', month: 'short' });
      out.push({
        key,
        title: String(ai.title || h.name),
        rubric: { ru: 'Свободные даты', en: 'Available dates', tr: 'Müsait tarihler', de: 'Freie Termine' }[lang]!,
        text: String(ai.text),
        media: await this.hotelPhoto(tenantId, h.id),
        brand: { layout: 'photo', headline: String(ai.headline || h.name).slice(0, 110), kicker: h.name, badge: `${fmt(w.from)} – ${fmt(w.to)}` },
      });
    }
    return out;
  }

  /** Акции отеля (раннее бронирование, last minute, SPO, долгое проживание), созданные за 7 дней и ещё действующие. */
  private async promoDrafts(tenantId: string, lang: string): Promise<Draft[]> {
    const left = PER_WEEK - (await this.weekCount(tenantId, 'promo'));
    if (left <= 0) return [];
    const rows = await this.q<any>(
      `SELECT p.id, p.type, p.name, p.description, p."discountPct"::float AS pct, p."freeNights" AS free, to_char(p."bookTo", 'YYYY-MM-DD') AS "bookTo",
              to_char(p."stayFrom", 'YYYY-MM-DD') AS "stayFrom", to_char(p."stayTo", 'YYYY-MM-DD') AS "stayTo", p."minNights" AS "minNights", p."hotelId", h.name AS hotel
         FROM hotel_promotions p JOIN hotels h ON h.id = p."hotelId"
        WHERE p."tenantId" = $1 AND p.active AND (p."sellDirect" OR p."sellWebsite") AND p."createdAt" > now() - interval '7 days'
          AND (p."bookTo" IS NULL OR p."bookTo" >= current_date)
          AND NOT EXISTS (SELECT 1 FROM content_posts c WHERE c.tenant_id = $1 AND c.event_key = 'promo:' || p.id::text)
        ORDER BY p."createdAt" DESC LIMIT $2`,
      [tenantId, left],
    );
    const out: Draft[] = [];
    for (const p of rows) {
      const facts = [
        `Hotel: ${p.hotel}`,
        `Offer: ${p.name} (${p.type})`,
        p.pct > 0 ? `Discount: ${p.pct}%` : null,
        p.free > 0 ? `Free nights: ${p.free}` : null,
        p.bookTo ? `Book until: ${p.bookTo}` : null,
        p.stayFrom || p.stayTo ? `Stay dates: ${p.stayFrom || '…'} – ${p.stayTo || '…'}` : null,
        p.minNights > 1 ? `Minimum nights: ${p.minNights}` : null,
        p.description ? `Details: ${String(p.description).slice(0, 800)}` : null,
      ].filter(Boolean);
      const ai = await this.aiJson(
        tenantId,
        `You write a social media post announcing a hotel special offer. Language: ${LANG_NAMES[lang]}. Return JSON {"title": "<short internal title>", "headline": "<max 7 words for the image>", "text": "<post: hook, the offer in 2–3 sentences with its real conditions and deadline, call to book; then 4–6 hashtags>"}. Use ONLY the given facts — never invent other discounts, prices or amenities.`,
        facts.join('\n'),
      );
      if (!ai?.text) continue;
      out.push({
        key: `promo:${p.id}`,
        title: String(ai.title || p.name),
        rubric: { ru: 'Акции', en: 'Offers', tr: 'Kampanyalar', de: 'Angebote' }[lang]!,
        text: String(ai.text),
        media: await this.hotelPhoto(tenantId, p.hotelId),
        brand: { layout: 'photo', headline: String(ai.headline || p.name).slice(0, 110), kicker: p.hotel, badge: p.pct > 0 ? `−${Math.round(p.pct)}%` : p.free > 0 ? `+${p.free} ${{ ru: 'ночь', en: 'night', tr: 'gece', de: 'Nacht' }[lang]}` : undefined },
      });
    }
    return out;
  }

  /** Цена товара снижена за последние 3 дня (журнал изменений товара: field = price). */
  private async priceDropDrafts(tenantId: string, lang: string): Promise<Draft[]> {
    const left = PER_WEEK - (await this.weekCount(tenantId, 'pricedrop'));
    if (left <= 0) return [];
    const rows = await this.q<any>(
      `SELECT * FROM (
         SELECT DISTINCT ON (l."productId") l."productId" AS id, l."oldValue" AS old, l."newValue" AS new, p.name, p.description, p.currency, p.images
           FROM product_change_logs l JOIN products p ON p.id = l."productId"
          WHERE l."tenantId" = $1 AND l.field = 'price' AND l."createdAt" > now() - interval '3 days'
            AND NOT p."isDeleted" AND p.status = 'active'
            AND l."oldValue" ~ '^[0-9]+([.][0-9]+)?$' AND l."newValue" ~ '^[0-9]+([.][0-9]+)?$'
          ORDER BY l."productId", l."createdAt" DESC) x
        WHERE x.new::numeric < x.old::numeric
          AND NOT EXISTS (SELECT 1 FROM content_posts c WHERE c.tenant_id = $1 AND c.event_key = 'pricedrop:' || x.id::text || ':' || x.new)
        LIMIT $2`,
      [tenantId, left],
    );
    const out: Draft[] = [];
    for (const p of rows) {
      const img = await this.productImage(tenantId, p.images);
      const cur = p.currency || '';
      const ai = await this.aiJson(
        tenantId,
        `You write a short social media post: the price of a product went down. Language: ${LANG_NAMES[lang]}. Return JSON {"title": "<short internal title>", "headline": "<max 6 words for the image>", "text": "<post: hook about the lower price, 1–2 sentences about the product, old and new price, call to action; then 3–5 hashtags>"}. Use only the given facts.`,
        `Product: ${p.name}\nOld price: ${Number(p.old)} ${cur}\nNew price: ${Number(p.new)} ${cur}\nDescription: ${String(p.description || '').replace(/<[^>]+>/g, ' ').slice(0, 1500)}`,
      );
      if (!ai?.text) continue;
      out.push({
        key: `pricedrop:${p.id}:${p.new}`,
        title: String(ai.title || p.name),
        rubric: { ru: 'Цены', en: 'Prices', tr: 'Fiyatlar', de: 'Preise' }[lang]!,
        text: String(ai.text),
        media: img ? [img] : [],
        brand: { layout: img ? 'photo' : 'accent', headline: String(ai.headline || p.name).slice(0, 110), kicker: p.name.slice(0, 40), badge: `${Number(p.new).toLocaleString('ru-RU')} ${cur}`.trim() },
      });
    }
    return out;
  }

  /** Скидка на товар (salePrice < price): началась за 3 дня или начнётся в ближайшие 3 дня — пост ставим на дату старта. */
  private async saleDrafts(tenantId: string, lang: string): Promise<Draft[]> {
    const left = PER_WEEK - (await this.weekCount(tenantId, 'sale'));
    if (left <= 0) return [];
    const rows = await this.q<any>(
      `SELECT p.id, p.name, p.description, p.price::float AS price, p."salePrice"::float AS sale, p.currency, p.images,
              to_char(p."saleStartAt", 'YYYY-MM-DD') AS start, to_char(p."saleEndAt", 'YYYY-MM-DD') AS "end"
         FROM products p
        WHERE p."tenantId" = $1 AND NOT p."isDeleted" AND p.status = 'active' AND p."salePrice" > 0 AND p."salePrice" < p.price
          AND (p."saleEndAt" IS NULL OR p."saleEndAt" > now())
          AND (p."saleStartAt" BETWEEN now() - interval '3 days' AND now() + interval '3 days' OR (p."saleStartAt" IS NULL AND p."updatedAt" > now() - interval '3 days'))
          AND NOT EXISTS (SELECT 1 FROM content_posts c WHERE c.tenant_id = $1 AND c.event_key = 'sale:' || p.id::text || ':' || p."salePrice"::text)
        ORDER BY p."saleStartAt" NULLS LAST LIMIT $2`,
      [tenantId, left],
    );
    const out: Draft[] = [];
    for (const p of rows) {
      const img = await this.productImage(tenantId, p.images);
      const pct = Math.round((1 - p.sale / p.price) * 100);
      const ai = await this.aiJson(
        tenantId,
        `You write a short social media post about a discount on a product. Language: ${LANG_NAMES[lang]}. Return JSON {"title": "<short internal title>", "headline": "<max 6 words for the image>", "text": "<post: hook, the discount with old and new price${p.end ? ' and the end date' : ''}, 1 sentence about the product, call to action; then 3–5 hashtags>"}. Use only the given facts.`,
        `Product: ${p.name}\nPrice: ${p.price} ${p.currency || ''}\nSale price: ${p.sale} ${p.currency || ''} (−${pct}%)\n${p.end ? `Sale ends: ${p.end}\n` : ''}Description: ${String(p.description || '').replace(/<[^>]+>/g, ' ').slice(0, 1500)}`,
      );
      if (!ai?.text) continue;
      const today = new Date().toISOString().slice(0, 10);
      out.push({
        key: `sale:${p.id}:${p.sale}`,
        title: String(ai.title || p.name),
        rubric: { ru: 'Скидки', en: 'Sale', tr: 'İndirimler', de: 'Rabatte' }[lang]!,
        text: String(ai.text),
        media: img ? [img] : [],
        brand: { layout: img ? 'photo' : 'accent', headline: String(ai.headline || p.name).slice(0, 110), kicker: p.name.slice(0, 40), badge: `−${pct}%` },
        publishAt: p.start && p.start > today ? `${p.start} 10:00` : undefined,
      });
    }
    return out;
  }

  /** Праздники: за leadDays дней до даты — поздравление-черновик на утро праздника (без выдуманных акций). */
  private async holidayDrafts(tenantId: string, lang: string, keys: string[], leadDays: number): Promise<Draft[]> {
    const today = new Date().toISOString().slice(0, 10);
    const until = new Date(Date.now() + leadDays * 86_400_000).toISOString().slice(0, 10);
    const [co] = await this.q<{ name: string }>(`SELECT name FROM tenants WHERE id = $1`, [tenantId]);
    const out: Draft[] = [];
    for (const h of HOLIDAYS.filter((x) => keys.includes(x.key))) {
      const date = nextDate(h, today);
      if (!date || date <= today || date > until) continue;
      const key = `holiday:${h.key}:${date}`;
      const [dup] = await this.q(`SELECT 1 FROM content_posts WHERE tenant_id = $1 AND event_key = $2`, [tenantId, key]);
      if (dup) continue;
      const name = h.names[(lang === 'tr' || lang === 'en' ? lang : 'ru') as 'ru' | 'en' | 'tr'];
      const ai = h.kind === 'shopping'
        ? await this.aiJson(
            tenantId,
            `You write a short social media post for a shopping day (${name}). Language: ${LANG_NAMES[lang]}. Return JSON {"title": "<short internal title>", "headline": "<max 6 words for the image>", "text": "<post: it is ${name} — invite followers to look at the company's products/services and to follow for news; 2 short paragraphs; then 3–5 hashtags>"}. Do NOT congratulate (it is not a holiday) and NEVER invent discounts, prices or special offers.`,
            `Shopping day: ${name} (${date})\nCompany: ${co?.name || ''}`,
          )
        : await this.aiJson(
        tenantId,
        `You write a short, warm holiday greeting post for a company's social media. Language: ${LANG_NAMES[lang]}. Return JSON {"title": "<short internal title>", "headline": "<max 6 words greeting for the image>", "text": "<post: 2 short paragraphs — a sincere greeting in the spirit of the holiday and a light connection to the company; then 3–5 hashtags>"}. Be respectful (national/religious holidays); no sales pitch, never invent discounts or offers.`,
        `Holiday: ${name} (${date})\nCompany: ${co?.name || ''}`,
      );
      if (!ai?.text) continue;
      out.push({
        key,
        title: String(ai.title || name),
        rubric: { ru: 'Праздники', en: 'Holidays', tr: 'Bayramlar', de: 'Feiertage' }[lang]!,
        text: String(ai.text),
        media: [],
        brand: { layout: 'accent', headline: String(ai.headline || name).slice(0, 110), kicker: name.slice(0, 40) },
        publishAt: `${date} 10:00`,
      });
    }
    return out;
  }

  // ───────────── помощники ─────────────

  private async aiJson(tenantId: string, system: string, user: string): Promise<Record<string, any> | null> {
    const raw = await this.content.aiText(tenantId, null, system, user).catch((e) => {
      this.log.warn(`events ai: ${(e as Error).message}`);
      return '';
    });
    try {
      return JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, ''));
    } catch {
      return null;
    }
  }

  /** Фото отеля из «Медиа» (папки этого отеля), давно не бывшее в постах. */
  private async hotelPhoto(tenantId: string, hotelId: string): Promise<MediaItem[]> {
    const [f] = await this.q<{ id: string }>(
      `SELECT f.id FROM media_files f JOIN media_folders d ON d.id = f."folderId"
        WHERE f."tenantId" = $1 AND d."hotelId" = $2 AND f.kind = 'image'
          AND NOT EXISTS (SELECT 1 FROM content_posts p CROSS JOIN LATERAL jsonb_array_elements(p.media) m
                           WHERE p.tenant_id = $1 AND p.created_at > now() - interval '30 days' AND m->'origin'->>'mediaFileId' = f.id::text)
        ORDER BY random() LIMIT 1`,
      [tenantId, hotelId],
    );
    if (!f) return [];
    return this.library.importFiles(tenantId, [f.id], null).then((r) => r.items).catch(() => []);
  }

  /** Первая картинка товара → копия в контент (своя загрузка — с диска, внешняя — по ссылке). */
  private async productImage(tenantId: string, images: unknown): Promise<MediaItem | null> {
    const arr = Array.isArray(images) ? images : [];
    const first = arr[0] as unknown;
    const url = typeof first === 'string' ? first : (first as any)?.url || (first as any)?.src || '';
    if (!url) return null;
    let buf: Buffer | null = null;
    const rel = extractRelativePathFromPublicUrl(String(url));
    if (rel && rel.includes(tenantId)) buf = await readFile(joinUploadsAbsolute(rel)).catch(() => null);
    // внешняя ссылка — только https на публичный хост (адрес задаёт пользователь, а качает сервер)
    const host = (() => {
      try {
        return new URL(url).hostname;
      } catch {
        return '';
      }
    })();
    const privateHost = !host || /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[?::1\]?$)/i.test(host) || !host.includes('.');
    if (!buf && !privateHost && /^https:\/\//i.test(url)) buf = await axios.get(url, { responseType: 'arraybuffer', timeout: 20_000, maxContentLength: 15 * 1024 * 1024 }).then((r) => Buffer.from(r.data)).catch(() => null);
    if (!buf) return null;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const sharp = require('sharp');
    const jpg: Buffer | null = await sharp(buf, { failOn: 'none' }).rotate().resize({ width: 2160, height: 2160, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 86 }).toBuffer().catch(() => null);
    if (!jpg) return null;
    const saved = await this.content.saveImage(tenantId, jpg, '.jpg');
    return { url: saved.url, kind: 'image', approved: null };
  }
}
