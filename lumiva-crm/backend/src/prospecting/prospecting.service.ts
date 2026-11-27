import { BadRequestException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { GooglePlacesService, type GooglePlaceDetails } from '../sales-panel/google-places.service';
import type { GooglePlacesRequestContext } from '../sales-panel/google-places-controls.service';
import { WebsiteEmailScraperService } from '../sales-panel/website-email-scraper.service';
import { isComponentAllowedByPlan } from '../tenants/plan-entitlements';
import { PROSPECTING_COMPONENT, PROSPECTING_QUOTA, PROSPECT_STATUSES, GOOGLE_CACHE_DAYS } from './prospecting.constants';

const ym = () => new Date().toISOString().slice(0, 7);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const clean = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export type SearchResult = { added: number; skipped: number; withEmail: number; spent: number; error: string | null };

/** Фильтры целевого профиля агента поиска лидов (settings.prospecting ИИ-сотрудника). */
export type ProspectFilter = { minRating: number | null; minReviews: number | null; requireEmail: boolean; excludeWords: string[] };

function passesPreFilter(f: ProspectFilter, name: string | null, rating: number | null, reviews: number | null): boolean {
  if (f.minRating != null && (rating == null || rating < f.minRating)) return false;
  if (f.minReviews != null && (reviews == null || reviews < f.minReviews)) return false;
  const n = String(name || '').toLowerCase();
  return !f.excludeWords.some((w) => w && n.includes(w.toLowerCase()));
}

/** Насколько компания подходит: email +2, сайт +1, рейтинг ≥ 4.5 +1, ≥ 50 отзывов +1 → hot ≥ 4, warm ≥ 2. */
export function fitScore(hasEmail: boolean, hasSite: boolean, rating: number | null | undefined, reviews: number | null | undefined): 'hot' | 'warm' | 'cold' {
  const p = (hasEmail ? 2 : 0) + (hasSite ? 1 : 0) + (rating != null && rating >= 4.5 ? 1 : 0) + (reviews != null && reviews >= 50 ? 1 : 0);
  return p >= 4 ? 'hot' : p >= 2 ? 'warm' : 'cold';
}

/**
 * Поиск клиентов (md/prospecting_plan.md). Этап 1: папки Страна → Город → Тип бизнеса, поиск через
 * Google Places search results are stored first; contact details and website email are fetched on demand.
 * Навсегда храним только placeId; данные Google — кэш на GOOGLE_CACHE_DAYS дней (крон стирает),
 * «Обновить» перезапрашивает их и тратит квоту.
 */
@Injectable()
export class ProspectingService {
  private readonly log = new Logger(ProspectingService.name);
  private readonly running = new Set<string>();

  constructor(
    private readonly ds: DataSource,
    private readonly places: GooglePlacesService,
    private readonly scraper: WebsiteEmailScraperService,
  ) {}

  private q = (sql: string, params?: unknown[]) => this.ds.query(sql, params);

  // ───────────────────────── доступ и квота ─────────────────────────

  async assertOn(tenantId?: string | null): Promise<string> {
    if (!tenantId) throw new BadRequestException('Tenant required');
    const [t] = await this.q(`SELECT "enabledComponents" AS c, plan FROM tenants WHERE id = $1`, [tenantId]);
    const c = t?.c?.[PROSPECTING_COMPONENT];
    const on = typeof c === 'boolean' ? c : false; // платная позиция: только явно включённая (оплата/подарок)
    if (!t || !on || !isComponentAllowedByPlan(PROSPECTING_COMPONENT, t.plan)) {
      throw new ForbiddenException({ code: 'PROSPECTING_NOT_PAID', message: 'Prospecting module is not connected' });
    }
    return tenantId;
  }

  async usage(tenantId: string) {
    const [u] = await this.q(`SELECT "found", "emailsSent" FROM prospect_usage WHERE "tenantId" = $1 AND "periodYm" = $2`, [tenantId, ym()]);
    const found = Number(u?.found || 0);
    const emailsSent = Number(u?.emailsSent || 0);
    return {
      period: ym(),
      found,
      foundLimit: PROSPECTING_QUOTA.foundPerMonth,
      foundLeft: Math.max(0, PROSPECTING_QUOTA.foundPerMonth - found),
      emailsSent,
      emailsLimit: PROSPECTING_QUOTA.emailsPerMonth,
      cacheDays: GOOGLE_CACHE_DAYS,
    };
  }

  /** Атомарно берёт 1 единицу квоты «найдено/обновлено»; false — квота месяца кончилась. */
  private async takeFound(tenantId: string): Promise<boolean> {
    await this.q(`INSERT INTO prospect_usage ("tenantId", "periodYm") VALUES ($1, $2) ON CONFLICT DO NOTHING`, [tenantId, ym()]);
    const rows = await this.q(
      `UPDATE prospect_usage SET "found" = "found" + 1 WHERE "tenantId" = $1 AND "periodYm" = $2 AND "found" < $3 RETURNING "found"`,
      [tenantId, ym(), PROSPECTING_QUOTA.foundPerMonth],
    );
    return Array.isArray(rows?.[0]) ? rows[0].length > 0 : (rows?.length ?? 0) > 0;
  }

  // ───────────────────────── папки ─────────────────────────

  async listFolders(tenantId: string) {
    const rows = await this.q(
      `SELECT f."id", f."country", f."city", f."businessType", f."searchStatus", f."searchError", f."lastAdded", f."lastSearchAt", f."createdAt",
              count(p."id")::int AS "total",
              count(p."id") FILTER (WHERE p."email" IS NOT NULL)::int AS "withEmail",
              count(p."id") FILTER (WHERE p."status" = 'contacted')::int AS "contacted",
              count(p."id") FILTER (WHERE p."status" = 'replied')::int AS "replied",
              count(p."id") FILTER (WHERE p."leadId" IS NOT NULL)::int AS "leads",
              count(p."id") FILTER (WHERE p."gCachedAt" IS NULL)::int AS "expired"
         FROM prospect_folders f
         LEFT JOIN prospects p ON p."folderId" = f."id"
        WHERE f."tenantId" = $1
        GROUP BY f."id"
        ORDER BY lower(f."country"), lower(f."city"), lower(f."businessType")`,
      [tenantId],
    );
    return { folders: rows, usage: await this.usage(tenantId) };
  }

  private async folder(tenantId: string, id: string) {
    const [f] = await this.q(`SELECT * FROM prospect_folders WHERE "id" = $1 AND "tenantId" = $2`, [id, tenantId]);
    if (!f) throw new NotFoundException('Folder not found');
    return f;
  }

  async deleteFolder(tenantId: string, id: string) {
    await this.folder(tenantId, id);
    await this.q(`DELETE FROM prospect_folders WHERE "id" = $1 AND "tenantId" = $2`, [id, tenantId]);
    return { ok: true };
  }

  // ───────────────────────── поиск ─────────────────────────

  /**
   * Запускает поиск в фоне (Google + сайты занимают до минуты) и сразу возвращает папку со статусом
   * searching; фронт опрашивает список папок. Найденные раньше компании (тот же placeId) не тратят квоту.
   */
  async startSearch(tenantId: string, userId: string | null, body: { country?: string; city?: string; businessType?: string; max?: number }) {
    const country = clean(body.country, 120);
    const city = clean(body.city, 160);
    const businessType = clean(body.businessType, 160);
    if (!country || !city || !businessType) throw new BadRequestException('Country, city and business type are required');
    const max = Math.max(1, Math.min(60, Math.round(Number(body.max) || 20)));
    const u = await this.usage(tenantId);
    if (u.foundLeft <= 0) throw new ForbiddenException({ code: 'PROSPECTING_QUOTA', message: `Monthly limit of ${u.foundLimit} companies is used up` });

    const f = await this.ensureFolder(tenantId, country, city, businessType, userId);
    // поиск по этой папке уже идёт (двойной клик); статус «searching» после рестарта API не мешает начать заново
    if (this.running.has(f.id)) return f;
    await this.q(`UPDATE prospect_folders SET "searchStatus" = 'searching', "searchError" = NULL, "lastSearchAt" = now() WHERE "id" = $1`, [f.id]);
    this.running.add(f.id);
    void this.runSearch(tenantId, userId, f.id, country, city, businessType, Math.min(max, u.foundLeft))
      .catch((e) => this.log.warn(`search ${f.id}: ${(e as Error).message}`))
      .finally(() => this.running.delete(f.id));
    return { ...f, searchStatus: 'searching' };
  }

  private async runSearch(tenantId: string, userId: string | null, folderId: string, country: string, city: string, businessType: string, max: number) {
    const r = await this.searchInto(tenantId, folderId, country, city, businessType, max, { userId });
    await this.finishFolder(folderId, r);
  }

  async finishFolder(folderId: string, r: SearchResult) {
    await this.q(
      `UPDATE prospect_folders SET "searchStatus" = $2, "searchError" = $3, "lastAdded" = $4, "lastSearchAt" = now(), "updatedAt" = now() WHERE "id" = $1`,
      [folderId, r.error && r.added === 0 && r.error !== 'quota' && r.error !== 'daily_cap' ? 'error' : 'done', r.error, r.added],
    );
  }

  /** Папка Страна/Город/Тип (создаёт, если нет). */
  async ensureFolder(tenantId: string, country: string, city: string, businessType: string, userId: string | null) {
    const [f] = await this.q(
      `INSERT INTO prospect_folders ("tenantId", "country", "city", "businessType", "createdBy")
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT ("tenantId", lower("country"), lower("city"), lower("businessType")) DO UPDATE SET "updatedAt" = now()
       RETURNING *`,
      [tenantId, clean(country, 120), clean(city, 160), clean(businessType, 160), userId],
    );
    return f;
  }

  /**
   * Поиск в папку. max limits how many new companies may be stored against the monthly Prospecting quota.
   * Фильтры профиля по рейтингу/отзывам/стоп-словам применяются ДО запроса деталей по данным выдачи — отсеянные
   * не стоят ничего и не сохраняются. «Только с email» проверяется после (email ищется на сайте): такие компании
   * сохраняются как пропущенные, чтобы завтра не платить за них снова.
   */
  async searchInto(
    tenantId: string,
    folderId: string,
    country: string,
    city: string,
    businessType: string,
    max: number,
    opts: { agentId?: string | null; filter?: ProspectFilter; userId?: string | null },
  ): Promise<SearchResult> {
    const out: SearchResult = { added: 0, skipped: 0, withEmail: 0, spent: 0, error: null };
    const f = opts.filter;
    const context: GooglePlacesRequestContext = {
      tenantId,
      userId: opts.userId || 'system:prospecting',
      source: 'prospecting',
    };
    try {
      let pageToken: string | undefined;
      for (let page = 0; page < 3 && out.spent < max; page++) {
        let resp: Awaited<ReturnType<GooglePlacesService['textSearch']>> | null = null;
        if (pageToken) {
          // next_page_token у Google становится валидным через 2–4 с; раньше — INVALID_REQUEST. Пробуем до 3 раз,
          // а если следующая страница так и не открылась — просто заканчиваем с тем, что уже нашли (это не ошибка поиска).
          for (let attempt = 0; attempt < 3 && !resp; attempt++) {
            await sleep(2200 + attempt * 1500);
            try {
              resp = await this.places.textSearch(`${city}, ${country}`, businessType, pageToken, context);
            } catch (e) {
              if (!/INVALID_REQUEST/.test((e as Error).message) || attempt === 2) {
                if (out.added || out.skipped) {
                  this.log.warn(`search page ${page + 1} for ${folderId}: ${(e as Error).message}`);
                  return out;
                }
                throw e;
              }
            }
          }
        } else {
          resp = await this.places.textSearch(`${city}, ${country}`, businessType, undefined, context);
        }
        const { results, nextPageToken } = resp!;
        const ids = results.map((r) => r.placeId).filter(Boolean);
        const known: Array<{ placeId: string }> = ids.length
          ? await this.q(`SELECT "placeId" FROM prospects WHERE "tenantId" = $1 AND "placeId" = ANY($2)`, [tenantId, ids])
          : [];
        const knownSet = new Set(known.map((k) => k.placeId));
        for (const r of results) {
          if (out.spent >= max) break;
          if (!r.placeId || knownSet.has(r.placeId)) continue;
          if (f && !passesPreFilter(f, r.name, r.rating, r.userRatingsTotal)) continue;
          if (!(await this.takeFound(tenantId))) {
            out.error = 'quota';
            break;
          }
          out.spent++;
          const needsAgentEmailCheck = Boolean(opts.agentId && f?.requireEmail);
          let d: GooglePlaceDetails | null = null;
          let mail: { email: string | null; status: string } | null = null;
          if (needsAgentEmailCheck) {
            try {
              d = await this.places.fetchDetails(r.placeId, context);
              mail = d.website
                ? await this.scraper.findBusinessEmail(d.website).catch((error: unknown) => {
                    this.log.warn(`email scrape ${r.placeId}: ${(error as Error).message}`);
                    return { email: null, status: 'not_found' };
                  })
                : { email: null, status: 'not_found' };
            } catch (e) {
              this.log.warn(`details ${r.placeId}: ${(e as Error).message}`);
              if (e instanceof HttpException && e.getStatus() === 429) {
                out.error = 'daily_cap';
                break;
              }
              continue;
            }
          }
          const email = mail?.email ? mail.email.toLowerCase() : null;
          const rating = d?.rating ?? r.rating;
          const reviews = d?.userRatingsTotal ?? r.userRatingsTotal;
          const skipReason = needsAgentEmailCheck && f?.requireEmail && !email ? 'no_email' : null;
          const website = d?.website ?? null;
          const fit = d
            ? skipReason
              ? 'skip'
              : fitScore(!!email, !!website, rating, reviews)
            : null;
          const ins = await this.q(
            `INSERT INTO prospects ("tenantId", "folderId", "placeId", "email", "emailStatus",
                "gName", "gAddress", "gPhone", "gWebsite", "gMapsUrl", "gRating", "gRatingsTotal", "gCachedAt",
                "gLat", "gLng", "gDetailsFetchedAt", "fit", "skipReason", "status", "foundByAgentId")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now(), $13, $14, $15, $16, $17, $18, $19)
             ON CONFLICT ("tenantId", "placeId") DO NOTHING RETURNING "id"`,
            [
              tenantId,
              folderId,
              r.placeId,
              email,
              mail?.status ?? 'pending',
              d?.name || r.name || null,
              d?.formattedAddress ?? r.formattedAddress,
              d?.phone ?? null,
              website,
              d?.googleMapsUrl ?? r.googleMapsUrl ?? null,
              rating,
              reviews,
              r.lat,
              r.lng,
              d ? new Date() : null,
              fit,
              skipReason,
              skipReason ? 'skipped' : 'new',
              opts.agentId || null,
            ],
          );
          if (!ins?.length) continue;
          knownSet.add(r.placeId);
          if (skipReason) out.skipped++;
          else {
            out.added++;
            if (email) out.withEmail++;
          }
        }
        if (out.error || !nextPageToken) break;
        pageToken = nextPageToken;
      }
    } catch (e) {
      out.error = (e as Error).message.slice(0, 500);
    }
    return out;
  }

  // ───────────────────────── компании ─────────────────────────

  async listProspects(tenantId: string, folderId: string, query: { status?: string; q?: string }) {
    const folder = await this.folder(tenantId, folderId);
    const params: unknown[] = [tenantId, folderId];
    let where = `"tenantId" = $1 AND "folderId" = $2`;
    if (query.status && (PROSPECT_STATUSES as readonly string[]).includes(query.status)) {
      params.push(query.status);
      where += ` AND "status" = $${params.length}`;
    }
    if (query.q?.trim()) {
      params.push(`%${query.q.trim().toLowerCase()}%`);
      where += ` AND (lower(coalesce("gName", '')) LIKE $${params.length} OR lower(coalesce("email", '')) LIKE $${params.length} OR lower(coalesce("gWebsite", '')) LIKE $${params.length})`;
    }
    const rows = await this.q(
      `SELECT "id", "placeId", "email", "emailStatus", "status", "note", "leadId", "fit", "skipReason", "foundByAgentId", "gName", "gAddress", "gPhone", "gWebsite", "gMapsUrl",
              "gRating", "gRatingsTotal", "gCachedAt", "gLat", "gLng", "gDetailsFetchedAt", "createdAt", "updatedAt"
         FROM prospects WHERE ${where} ORDER BY ("email" IS NULL), "createdAt" DESC LIMIT 2000`,
      params,
    );
    return { folder, prospects: rows };
  }

  async updateProspect(tenantId: string, id: string, body: { status?: string; note?: string | null; email?: string | null }) {
    const [p] = await this.q(`SELECT "id" FROM prospects WHERE "id" = $1 AND "tenantId" = $2`, [id, tenantId]);
    if (!p) throw new NotFoundException('Company not found');
    const sets: string[] = [];
    const params: unknown[] = [id];
    if (body.status !== undefined) {
      if (!(PROSPECT_STATUSES as readonly string[]).includes(body.status)) throw new BadRequestException('Unknown status');
      params.push(body.status);
      sets.push(`"status" = $${params.length}`);
    }
    if (body.note !== undefined) {
      params.push(body.note ? clean(body.note, 2000) : null);
      sets.push(`"note" = $${params.length}`);
    }
    if (body.email !== undefined) {
      const e = body.email ? clean(body.email, 320).toLowerCase() : null;
      if (e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new BadRequestException('Invalid email');
      params.push(e);
      sets.push(`"email" = $${params.length}`, `"emailStatus" = ${e ? `'manual'` : `'not_found'`}`);
    }
    if (!sets.length) return { ok: true };
    await this.q(`UPDATE prospects SET ${sets.join(', ')}, "updatedAt" = now() WHERE "id" = $1`, params);
    return { ok: true };
  }

  async deleteProspect(tenantId: string, id: string) {
    await this.q(`DELETE FROM prospects WHERE "id" = $1 AND "tenantId" = $2`, [id, tenantId]);
    return { ok: true };
  }

  async getProspectContacts(tenantId: string, id: string, userId?: string | null) {
    const [prospect] = await this.q(
      `SELECT * FROM prospects WHERE "id" = $1 AND "tenantId" = $2`,
      [id, tenantId],
    );
    if (!prospect) throw new NotFoundException('Company not found');
    const detailsFetchedAt = prospect.gDetailsFetchedAt
      ? new Date(prospect.gDetailsFetchedAt).getTime()
      : 0;
    if (detailsFetchedAt && Date.now() - detailsFetchedAt < GOOGLE_CACHE_DAYS * 24 * 60 * 60 * 1000) {
      return prospect;
    }

    const context: GooglePlacesRequestContext = {
      tenantId,
      userId: userId || 'system:prospecting',
      source: 'prospecting',
    };
    const details = await this.places.fetchDetails(prospect.placeId, context);
    let email = prospect.email as string | null;
    let emailStatus = prospect.emailStatus as string;
    if (!email && details.website) {
      const scraped = await this.scraper.findBusinessEmail(details.website);
      email = scraped.email ? scraped.email.toLowerCase() : null;
      emailStatus = scraped.status;
    } else if (!email && !details.website) {
      emailStatus = 'no_website';
    }
    const storedRating = prospect.gRating == null ? null : Number(prospect.gRating);
    const rating = details.rating ?? storedRating;
    const reviews = details.userRatingsTotal ?? prospect.gRatingsTotal;
    const fit = prospect.skipReason
      ? 'skip'
      : fitScore(!!email, !!details.website || !!prospect.gWebsite, rating, reviews);

    await this.q(
      `UPDATE prospects SET
          "gName" = COALESCE($2, "gName"),
          "gAddress" = COALESCE($3, "gAddress"),
          "gPhone" = COALESCE($4, "gPhone"),
          "gWebsite" = COALESCE($5, "gWebsite"),
          "gMapsUrl" = COALESCE($6, "gMapsUrl"),
          "gRating" = COALESCE($7, "gRating"),
          "gRatingsTotal" = COALESCE($8, "gRatingsTotal"),
          "gLat" = COALESCE($9, "gLat"),
          "gLng" = COALESCE($10, "gLng"),
          "gCachedAt" = now(),
          "gDetailsFetchedAt" = now(),
          "email" = COALESCE($11, "email"),
          "emailStatus" = $12,
          "fit" = $13,
          "updatedAt" = now()
        WHERE "id" = $1 AND "tenantId" = $14`,
      [
        id,
        details.name || null,
        details.formattedAddress,
        details.phone,
        details.website,
        details.googleMapsUrl,
        details.rating,
        details.userRatingsTotal,
        details.lat,
        details.lng,
        email,
        emailStatus,
        fit,
        tenantId,
      ],
    );
    const [updated] = await this.q(
      `SELECT * FROM prospects WHERE "id" = $1 AND "tenantId" = $2`,
      [id, tenantId],
    );
    return updated;
  }

  /** Обновить данные Google по placeId (после 30 дней кэш стёрт). Тратит 1 единицу квоты. */
  async refreshProspect(tenantId: string, id: string, userId?: string | null) {
    const [p] = await this.q(`SELECT "id", "placeId", "email" FROM prospects WHERE "id" = $1 AND "tenantId" = $2`, [id, tenantId]);
    if (!p) throw new NotFoundException('Company not found');
    if (!(await this.takeFound(tenantId))) throw new ForbiddenException({ code: 'PROSPECTING_QUOTA', message: 'Monthly limit is used up' });
    const d = await this.places.fetchDetails(p.placeId, {
      tenantId,
      userId: userId || 'system:prospecting',
      source: 'prospecting',
    });
    let email = p.email as string | null;
    let emailStatus: string | null = null;
    if (!email && d.website) {
      const m = await this.scraper.findBusinessEmail(d.website).catch(() => ({ email: null, status: 'not_found' as const }));
      email = m.email ? m.email.toLowerCase() : null;
      emailStatus = m.status;
    }
    await this.q(
      `UPDATE prospects SET "gName" = COALESCE($2, "gName"), "gAddress" = COALESCE($3, "gAddress"), "gPhone" = COALESCE($4, "gPhone"), "gWebsite" = COALESCE($5, "gWebsite"), "gMapsUrl" = COALESCE($6, "gMapsUrl"), "gRating" = COALESCE($7, "gRating"), "gRatingsTotal" = COALESCE($8, "gRatingsTotal"),
              "gLat" = COALESCE($11, "gLat"), "gLng" = COALESCE($12, "gLng"), "gCachedAt" = now(), "gDetailsFetchedAt" = now(),
              "email" = $9, "emailStatus" = COALESCE($10, "emailStatus"), "updatedAt" = now()
        WHERE "id" = $1`,
      [id, d.name || null, d.formattedAddress, d.phone, d.website, d.googleMapsUrl, d.rating, d.userRatingsTotal, email, emailStatus, d.lat, d.lng],
    );
    const [row] = await this.q(`SELECT * FROM prospects WHERE "id" = $1`, [id]);
    return row;
  }

  // ───────────────────────── условия Google: кэш 30 дней ─────────────────────────

  @Cron('40 2 * * *')
  async purgeGoogleCache() {
    try {
      const r = await this.q(
        `UPDATE prospects SET "gName" = NULL, "gAddress" = NULL, "gPhone" = NULL, "gWebsite" = NULL, "gMapsUrl" = NULL,
                "gRating" = NULL, "gRatingsTotal" = NULL, "gLat" = NULL, "gLng" = NULL,
                "gCachedAt" = NULL, "gDetailsFetchedAt" = NULL
          WHERE "gCachedAt" < now() - make_interval(days => $1)`,
        [GOOGLE_CACHE_DAYS],
      );
      const n = Array.isArray(r) ? Number(r[1] || 0) : 0;
      if (n) this.log.log(`google cache purged: ${n}`);
    } catch (e) {
      this.log.error(`purge: ${(e as Error).message}`);
    }
  }
}
