// src/crm-dictionaries/crm-dictionaries.service.ts
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { randomBytes } from 'crypto';
import { CrmDictionaryItem } from './crm-dictionary-item.entity';
import { Tenant } from '../tenants/tenant.entity';
import { Lead } from '../leads/lead.entity';
import { BUILT_IN_LEAD_SOURCES, LEAD_SOURCE_LABELS, UNHIDEABLE_LEAD_SOURCES, leadSourceKey, leadSourceRawValues } from './lead-sources';

export const CRM_DICTIONARIES = ['lead_status', 'lead_lost_reason', 'sale_status', 'lead_tag', 'lead_source', 'task_priority', 'task_type'] as const;
export type CrmDictionary = (typeof CRM_DICTIONARIES)[number];
export const isCrmDictionary = (v: unknown): v is CrmDictionary => CRM_DICTIONARIES.includes(v as CrmDictionary);

/** Встроенные статусы лидов: ключи уже лежат в leads.status у всех компаний. */
export const BUILT_IN_LEAD_STATUSES: Array<{ key: string; color: string; outcome: 'won' | 'lost' | null }> = [
  { key: 'new', color: '#3b82f6', outcome: null },
  { key: 'in_progress', color: '#22c55e', outcome: null },
  { key: 'waiting', color: '#f59e0b', outcome: null },
  { key: 'won', color: '#10b981', outcome: 'won' },
  { key: 'lost', color: '#ef4444', outcome: 'lost' },
];
/** Эти встроенные нельзя скрыть: 'new' — статус входящих заявок, won/lost — их ставит система (КП, интеграции). */
const UNHIDEABLE_LEAD_STATUSES = new Set(['new', 'won', 'lost']);

/**
 * Статусы продаж — фиксированный набор (sales.status — enum SaleStatus): на их смысле построены
 * выручка, BI, аналитика, ИИ и интеграции магазинов. Компания меняет только название, цвет,
 * порядок и скрывает ненужные; своих статусов продаж нет.
 */
export const BUILT_IN_SALE_STATUSES: Array<{ key: string; color: string; outcome: 'won' | 'lost' | null }> = [
  { key: 'new', color: '#3b82f6', outcome: null },
  { key: 'pending', color: '#f59e0b', outcome: null },
  { key: 'confirmed', color: '#10b981', outcome: 'won' },
  { key: 'cancelled', color: '#94a3b8', outcome: 'lost' },
  { key: 'refunded', color: '#ef4444', outcome: 'lost' },
  { key: 'other', color: '#a78bfa', outcome: null },
];
/** 'new' — так приходят заказы с сайта и из магазинов, 'confirmed' — выручка. */
const UNHIDEABLE_SALE_STATUSES = new Set(['new', 'confirmed']);
/**
 * Приоритеты задач — фиксированный набор: ключ = значение, которое уже лежит в задачах проектов
 * ('Высокий' / 'Обычный' / 'Низкий'); на нём сортировка и подсветка. Компания меняет название, цвет, порядок.
 */
export const BUILT_IN_TASK_PRIORITIES: Array<{ key: string; color: string; outcome: null }> = [
  { key: 'Высокий', color: '#ef4444', outcome: null },
  { key: 'Обычный', color: '#94a3b8', outcome: null },
  { key: 'Низкий', color: '#3b82f6', outcome: null },
];
/** Справочники, где нельзя добавлять и удалять значения — только встроенные. */
const FIXED_DICTIONARIES = new Set<string>(['sale_status', 'task_priority']);
const BUILT_INS: Partial<Record<string, Array<{ key: string; color: string; outcome: 'won' | 'lost' | null }>>> = {
  lead_status: BUILT_IN_LEAD_STATUSES,
  sale_status: BUILT_IN_SALE_STATUSES,
  lead_source: BUILT_IN_LEAD_SOURCES.map((s) => ({ key: s.key, color: s.color, outcome: null })),
  task_priority: BUILT_IN_TASK_PRIORITIES,
};
const UNHIDEABLE: Partial<Record<string, Set<string>>> = {
  lead_status: UNHIDEABLE_LEAD_STATUSES,
  sale_status: UNHIDEABLE_SALE_STATUSES,
  lead_source: UNHIDEABLE_LEAD_SOURCES,
  task_priority: new Set(['Обычный']),
};

export type CrmRules = {
  lead: { lostReasonRequired: boolean; wonAmountRequired: boolean; wonContactRequired: boolean };
  deal: { wonAmountRequired: boolean };
};
export const DEFAULT_CRM_RULES: CrmRules = {
  lead: { lostReasonRequired: false, wonAmountRequired: false, wonContactRequired: false },
  deal: { wonAmountRequired: false },
};

export function readCrmRules(raw: unknown): CrmRules {
  const r = raw && typeof raw === 'object' ? (raw as any) : {};
  const out = JSON.parse(JSON.stringify(DEFAULT_CRM_RULES)) as CrmRules;
  for (const ent of Object.keys(out) as Array<keyof CrmRules>) {
    for (const k of Object.keys(out[ent])) {
      if (typeof r?.[ent]?.[k] === 'boolean') (out[ent] as any)[k] = r[ent][k];
    }
  }
  return out;
}

/** Исходы статусов лидов компании — одна точка для всей логики «выигран / проигран / в работе». */
export class LeadOutcomes {
  readonly won: Set<string>;
  readonly lost: Set<string>;
  readonly keys: Set<string>;
  constructor(readonly items: CrmDictionaryItem[]) {
    this.won = new Set(items.filter((i) => i.outcome === 'won').map((i) => i.key));
    this.lost = new Set(items.filter((i) => i.outcome === 'lost').map((i) => i.key));
    this.keys = new Set(items.map((i) => i.key));
    // встроенные всегда на месте, даже если строки по какой-то причине нет
    this.won.add('won');
    this.lost.add('lost');
  }
  isWon = (s: string | null | undefined) => !!s && this.won.has(s);
  isLost = (s: string | null | undefined) => !!s && this.lost.has(s);
  isClosed = (s: string | null | undefined) => this.isWon(s) || this.isLost(s);
  get wonKeys() { return [...this.won]; }
  get lostKeys() { return [...this.lost]; }
  get closedKeys() { return [...this.won, ...this.lost]; }
  /** Для подсказок ИИ: «key — название (исход)». */
  describe(): string {
    return this.items
      .filter((i) => !i.hidden)
      .map((i) => `${i.key}${i.label ? ` — «${i.label}»` : ''}${i.outcome ? ` (${i.outcome})` : ''}`)
      .join(', ');
  }
}

const CACHE_TTL_MS = 30_000;

@Injectable()
export class CrmDictionariesService {
  private cache = new Map<string, { at: number; items: CrmDictionaryItem[] }>();

  constructor(
    @InjectRepository(CrmDictionaryItem) private readonly repo: Repository<CrmDictionaryItem>,
    @InjectRepository(Tenant) private readonly tenants: Repository<Tenant>,
    @InjectRepository(Lead) private readonly leads: Repository<Lead>,
  ) {}

  private cacheKey = (tenantId: string, dict: string) => `${tenantId}:${dict}`;
  private invalidate(tenantId: string, dict: string) {
    this.cache.delete(this.cacheKey(tenantId, dict));
  }

  private async ensureSeeded(tenantId: string, dict: CrmDictionary): Promise<void> {
    const builtIns = BUILT_INS[dict];
    if (!builtIns) return;
    const have = await this.repo.find({ where: { tenantId, dictionary: dict, key: In(builtIns.map((s) => s.key)) }, select: ['key'] });
    if (have.length === builtIns.length) return;
    const haveKeys = new Set(have.map((h) => h.key));
    const rows = builtIns.map((s, idx) => ({ ...s, idx }))
      .filter((s) => !haveKeys.has(s.key))
      .map((s) =>
        this.repo.create({ tenantId, dictionary: dict, key: s.key, color: s.color, outcome: s.outcome, order: s.idx, isBuiltIn: true }),
      );
    if (rows.length) await this.repo.createQueryBuilder().insert().into(CrmDictionaryItem).values(rows).orIgnore().execute();
  }

  async list(tenantId: string, dict: CrmDictionary): Promise<CrmDictionaryItem[]> {
    const ck = this.cacheKey(tenantId, dict);
    const hit = this.cache.get(ck);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.items;
    await this.ensureSeeded(tenantId, dict);
    const items = await this.repo.find({ where: { tenantId, dictionary: dict }, order: { order: 'ASC', createdAt: 'ASC' } });
    this.cache.set(ck, { at: Date.now(), items });
    return items;
  }

  async leadOutcomes(tenantId: string): Promise<LeadOutcomes> {
    return new LeadOutcomes(await this.list(tenantId, 'lead_status'));
  }

  /** Статус, который можно поставить лиду (существует у компании). */
  async assertLeadStatus(tenantId: string, status: string): Promise<void> {
    const o = await this.leadOutcomes(tenantId);
    if (!o.keys.has(status)) throw new BadRequestException(`Неизвестный статус лида: ${status}`);
  }

  async create(
    tenantId: string,
    dict: CrmDictionary,
    body: { label?: string; color?: string; outcome?: string | null },
  ): Promise<CrmDictionaryItem> {
    if (FIXED_DICTIONARIES.has(dict)) throw new BadRequestException('Здесь нельзя добавить своё значение — переименуйте или скройте встроенное');
    const label = String(body?.label ?? '').trim().slice(0, 80);
    if (!label) throw new BadRequestException('Укажите название');
    const items = await this.list(tenantId, dict);
    if (items.some((i) => (i.label || '').toLowerCase() === label.toLowerCase())) {
      throw new ConflictException('Такое название уже есть');
    }
    const row = this.repo.create({
      tenantId,
      dictionary: dict,
      key: `c_${randomBytes(5).toString('hex')}`,
      label,
      color: normColor(body?.color),
      outcome: dict === 'lead_status' ? normOutcome(body?.outcome) : null,
      order: items.length ? Math.max(...items.map((i) => i.order)) + 1 : 0,
      isBuiltIn: false,
    });
    const saved = await this.repo.save(row);
    this.invalidate(tenantId, dict);
    return saved;
  }

  async update(
    tenantId: string,
    dict: CrmDictionary,
    id: string,
    body: { label?: string | null; color?: string; outcome?: string | null; hidden?: boolean },
  ): Promise<CrmDictionaryItem> {
    const row = await this.repo.findOne({ where: { id, tenantId, dictionary: dict } });
    if (!row) throw new NotFoundException('Не найдено');
    if (body.label !== undefined) {
      const label = body.label === null ? '' : String(body.label).trim().slice(0, 80);
      if (!label && !row.isBuiltIn) throw new BadRequestException('Укажите название');
      row.label = label || null; // пустое у встроенного = вернуть название по умолчанию
    }
    if (body.color !== undefined) row.color = normColor(body.color);
    if (body.outcome !== undefined && dict !== 'lead_lost_reason') {
      if (row.isBuiltIn) throw new BadRequestException('Смысл встроенного статуса не меняется — добавьте свой статус');
      row.outcome = normOutcome(body.outcome);
    }
    if (body.hidden !== undefined) {
      if (UNHIDEABLE[dict]?.has(row.key) && body.hidden) {
        throw new BadRequestException('Этот статус нельзя скрыть');
      }
      row.hidden = !!body.hidden;
    }
    const saved = await this.repo.save(row);
    this.invalidate(tenantId, dict);
    return saved;
  }

  async reorder(tenantId: string, dict: CrmDictionary, orderedIds: string[]): Promise<CrmDictionaryItem[]> {
    if (!Array.isArray(orderedIds)) throw new BadRequestException('orderedIds required');
    const items = await this.repo.find({ where: { tenantId, dictionary: dict } });
    const byId = new Map(items.map((i) => [i.id, i]));
    let n = 0;
    const touched: CrmDictionaryItem[] = [];
    for (const id of orderedIds) {
      const it = byId.get(id);
      if (!it) continue;
      it.order = n++;
      touched.push(it);
      byId.delete(id);
    }
    for (const it of byId.values()) {
      it.order = n++;
      touched.push(it);
    }
    await this.repo.save(touched);
    this.invalidate(tenantId, dict);
    return this.list(tenantId, dict);
  }

  /** Сколько лидов сейчас используют значение (для предупреждения перед удалением). */
  async usage(tenantId: string, dict: CrmDictionary, id: string): Promise<{ count: number }> {
    const row = await this.repo.findOne({ where: { id, tenantId, dictionary: dict } });
    if (!row) throw new NotFoundException('Не найдено');
    return { count: await this.countUsage(tenantId, dict, row.key) };
  }

  private countUsage(tenantId: string, dict: CrmDictionary, key: string): Promise<number> {
    if (dict === 'sale_status' || dict === 'task_priority') return Promise.resolve(0); // значения не удаляются
    if (dict === 'task_type') {
      // задачи лежат JSON-текстом в projects.tasks; ключ c_… уникален — ищем по вхождению
      return this.leads.manager
        .query(`SELECT COUNT(*)::int AS n FROM crm_projects WHERE tenant_id = $1 AND tasks LIKE $2`, [tenantId, `%"type":"${key}"%`])
        .then((r: any[]) => Number(r?.[0]?.n || 0));
    }
    if (dict === 'lead_source') {
      return this.leads
        .createQueryBuilder('l')
        .withDeleted()
        .where('l."tenantId" = :tenantId AND LOWER(l.source) IN (:...raw)', { tenantId, raw: leadSourceRawValues(key).map((x) => x.toLowerCase()) })
        .getCount();
    }
    if (dict === 'lead_tag') {
      return this.leads
        .createQueryBuilder('l')
        .withDeleted()
        .where('l."tenantId" = :tenantId AND :key = ANY(l.tags)', { tenantId, key })
        .getCount();
    }
    return dict === 'lead_status'
      ? this.leads.count({ where: { tenantId, status: key }, withDeleted: true })
      : this.leads.count({ where: { tenantId, lostReason: key }, withDeleted: true });
  }

  /**
   * Удаление. Статус лида, который у кого-то стоит, удаляется только с переносом этих лидов в
   * другой статус (moveTo). Причина проигрыша у лидов просто снимается.
   */
  async remove(tenantId: string, dict: CrmDictionary, id: string, moveTo?: string): Promise<{ moved: number }> {
    const row = await this.repo.findOne({ where: { id, tenantId, dictionary: dict } });
    if (!row) throw new NotFoundException('Не найдено');
    if (row.isBuiltIn || FIXED_DICTIONARIES.has(dict)) throw new BadRequestException('Встроенный статус нельзя удалить — его можно переименовать или скрыть');
    let moved = 0;
    const used = await this.countUsage(tenantId, dict, row.key);
    if (dict === 'lead_status' && used > 0) {
      if (!moveTo) throw new ConflictException({ message: 'Статус используется — выберите, куда перенести лиды', code: 'status_in_use', count: used });
      if (moveTo === row.key) throw new BadRequestException('Выберите другой статус');
      await this.assertLeadStatus(tenantId, moveTo);
      const res = await this.leads
        .createQueryBuilder()
        .update(Lead)
        .set({ status: moveTo })
        .where('"tenantId" = :tenantId AND status = :key', { tenantId, key: row.key })
        .execute();
      moved = res.affected ?? used;
      // ушли из «проиграно» — причина проигрыша больше не актуальна
      const o = await this.leadOutcomes(tenantId);
      if (!o.isLost(moveTo)) {
        await this.leads.query(
          `UPDATE leads SET "lostReason" = NULL, "lostReasonNote" = NULL WHERE "tenantId" = $1 AND status = $2 AND "lostReason" IS NOT NULL`,
          [tenantId, moveTo],
        );
      }
    } else if (dict === 'lead_source' && used > 0) {
      // свой источник удалён — лиды остаются без источника (показываются как «Вручную»)
      await this.leads.query(`UPDATE leads SET source = NULL WHERE "tenantId" = $1 AND source = $2`, [tenantId, row.key]);
      moved = used;
    } else if (dict === 'lead_tag' && used > 0) {
      // метку просто снимаем со всех лидов
      await this.leads.query(`UPDATE leads SET tags = array_remove(tags, $2) WHERE "tenantId" = $1 AND $2 = ANY(tags)`, [tenantId, row.key]);
      moved = used;
    } else if (dict === 'lead_lost_reason' && used > 0) {
      await this.leads.query(`UPDATE leads SET "lostReason" = NULL WHERE "tenantId" = $1 AND "lostReason" = $2`, [tenantId, row.key]);
      moved = used;
    }
    await this.repo.delete({ id: row.id });
    this.invalidate(tenantId, dict);
    return { moved };
  }

  /** Метки лида: только существующие у компании ключи, без повторов, порядок как прислали. */
  async cleanLeadTags(tenantId: string, tags: unknown[]): Promise<string[]> {
    if (!Array.isArray(tags) || !tags.length) return [];
    const known = new Set((await this.list(tenantId, 'lead_tag')).map((i) => i.key));
    return [...new Set(tags.map((x) => String(x)))].filter((k) => known.has(k)).slice(0, 30);
  }

  /** Ключ источника лида по сырому leads.source (встроенный канал, свой c_… или «Другое»). */
  async leadSourceKeyOf(tenantId: string, raw: string | null | undefined): Promise<string> {
    const items = await this.list(tenantId, 'lead_source');
    return leadSourceKey(raw, new Set(items.filter((i) => !i.isBuiltIn).map((i) => i.key)));
  }

  /**
   * Источники лидов для ИИ и отчётов: ключ, название на языке компании и все сырые значения
   * leads.source для фильтра по каналу (встроенный источник = все его варианты написания).
   */
  async leadSourceInfo(tenantId: string) {
    const [items, t] = await Promise.all([
      this.list(tenantId, 'lead_source'),
      this.tenants.findOne({ where: { id: tenantId }, select: ['id', 'uiLanguage'] as any }),
    ]);
    const lang = (['ru', 'en', 'tr'].includes(String((t as any)?.uiLanguage || '').slice(0, 2)) ? String((t as any).uiLanguage).slice(0, 2) : 'ru') as 'ru' | 'en' | 'tr';
    const custom = new Set(items.filter((i) => !i.isBuiltIn).map((i) => i.key));
    const byKey = new Map(items.map((i) => [i.key, i]));
    const nameOfKey = (key: string) => byKey.get(key)?.label || LEAD_SOURCE_LABELS[lang][key] || key;
    const keyOf = (raw: string | null | undefined) => leadSourceKey(raw, custom);
    return {
      keyOf,
      nameOfKey,
      /** Название по сырому значению; неопознанное («Другое») — само значение. */
      label: (raw: string | null | undefined) => {
        const k = keyOf(raw);
        const v = String(raw ?? '').trim();
        return k === 'other' && v && v.toLowerCase() !== 'other' ? v : nameOfKey(k);
      },
      /** Сырые значения для WHERE: ключ встроенного источника, его название, свой источник или сырая строка. */
      rawValues: (q: string): string[] => {
        const v = String(q || '').trim();
        if (!v) return [];
        const low = v.toLowerCase();
        const hit = items.find((i) => i.key === v || i.key.toLowerCase() === low || (nameOfKey(i.key) || '').toLowerCase() === low);
        if (hit) return hit.isBuiltIn ? leadSourceRawValues(hit.key) : [hit.key];
        return [v];
      },
      list: () => items.filter((i) => !i.hidden).map((i) => ({ key: i.key, name: nameOfKey(i.key) })),
    };
  }

  /** Названия меток лидов по ключам. */
  async leadTagNames(tenantId: string): Promise<(keys: string[] | null | undefined) => string[]> {
    const items = await this.list(tenantId, 'lead_tag');
    const byKey = new Map(items.map((i) => [i.key, i.label || i.key]));
    return (keys) => (keys || []).map((k) => byKey.get(k)).filter(Boolean) as string[];
  }

  /* ===== правила обязательности ===== */

  async getRules(tenantId: string): Promise<CrmRules> {
    const t = await this.tenants.findOne({ where: { id: tenantId }, select: ['id', 'crmRules'] as any });
    return readCrmRules((t as any)?.crmRules);
  }

  async saveRules(tenantId: string, patch: unknown): Promise<CrmRules> {
    const cur = await this.getRules(tenantId);
    const p = patch && typeof patch === 'object' ? (patch as any) : {};
    const next = readCrmRules({ lead: { ...cur.lead, ...(p.lead || {}) }, deal: { ...cur.deal, ...(p.deal || {}) } });
    await this.tenants.update({ id: tenantId }, { crmRules: next } as any);
    return next;
  }

  /**
   * Проверка ручного перевода лида в другой статус по правилам компании. Вызывается только для
   * изменений, сделанных человеком (карточка, канбан, список) — автоматизации и системные события
   * правила не блокируют. Бросает 400 с code 'crm_rule' и списком нарушенных правил.
   */
  async assertLeadRules(
    tenantId: string,
    lead: { status: string; amount?: string | number | null; phone?: string | null; email?: string | null; contactId?: string | null; lostReason?: string | null },
  ): Promise<void> {
    const [rules, o] = await Promise.all([this.getRules(tenantId), this.leadOutcomes(tenantId)]);
    const violations: string[] = [];
    if (o.isLost(lead.status) && rules.lead.lostReasonRequired && !lead.lostReason) {
      // без единой причины в справочнике правило невыполнимо — не блокируем
      const reasons = (await this.list(tenantId, 'lead_lost_reason')).filter((r) => !r.hidden);
      if (reasons.length) violations.push('lead.lostReasonRequired');
    }
    if (lead.lostReason) {
      const reasons = await this.list(tenantId, 'lead_lost_reason');
      if (!reasons.some((r) => r.key === lead.lostReason)) throw new BadRequestException('Неизвестная причина проигрыша');
    }
    if (o.isWon(lead.status)) {
      if (rules.lead.wonAmountRequired && !(Number(lead.amount) > 0)) violations.push('lead.wonAmountRequired');
      if (rules.lead.wonContactRequired && !(lead.phone || lead.email || lead.contactId)) violations.push('lead.wonContactRequired');
    }
    if (violations.length) {
      throw new BadRequestException({ message: 'Не выполнены правила компании для этого статуса', code: 'crm_rule', violations });
    }
  }
}

function normColor(c: unknown): string {
  const s = String(c ?? '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : '#777777';
}
function normOutcome(o: unknown): 'won' | 'lost' | null {
  return o === 'won' || o === 'lost' ? o : null;
}
