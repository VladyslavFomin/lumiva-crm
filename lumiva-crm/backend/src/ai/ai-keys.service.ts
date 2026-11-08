import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { IntegrationsService } from '../integrations/integrations.service';
import { AiUsageLog } from './ai-usage-log.entity';
import { modelPrice, pickDefaultKey } from './ai-keys.util';

type Totals = { micros: number; promptTokens: number; completionTokens: number; calls: number };
const zero = (): Totals => ({ micros: 0, promptTokens: 0, completionTokens: 0, calls: 0 });

/**
 * Интеграции → «Ключи и расход»: все свои ключи ИИ тенанта, какой основной, где используется
 * и сколько по нему потрачено (оценка по цене модели — счёт выставляет провайдер).
 */
@Injectable()
export class AiKeysService {
  constructor(
    private readonly integrations: IntegrationsService,
    @InjectRepository(AiUsageLog) private readonly usage: Repository<AiUsageLog>,
  ) {}

  private async keyRows(tenantId: string) {
    const list = await this.integrations.findAllForTenant(tenantId);
    const conns = list.filter((c) => c.kind === 'third_party_link' && c.linkCatalogId === 'openai');
    return Promise.all(
      conns.map(async (c) => {
        const full = await this.integrations.findOneForTenant(tenantId, c.id);
        return { conn: c, cfg: (full.config ?? {}) as Record<string, any> };
      }),
    );
  }

  async list(tenantId: string) {
    const rows = await this.keyRows(tenantId);
    const ids = rows.map((r) => r.conn.id);
    const def = pickDefaultKey(rows.filter((r) => r.conn.isEnabled).map((r) => ({ id: r.conn.id, cfg: r.cfg })));
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const prevStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));

    const agg = ids.length
      ? await this.usage.query(
          `SELECT connection_id::text AS id,
                  CASE WHEN "createdAt" >= $2 THEN 'month' WHEN "createdAt" >= $3 THEN 'prev' ELSE 'older' END AS bucket,
                  COALESCE(source, 'other') AS source, COALESCE(model, '') AS model, department_id::text AS dept,
                  SUM(byok_micros)::bigint AS micros, SUM("promptTokens")::bigint AS pt, SUM("completionTokens")::bigint AS ct, count(*)::int AS calls,
                  max("createdAt") AS last_at
             FROM ai_usage_logs WHERE "tenantId" = $1 AND connection_id = ANY($4::uuid[])
            GROUP BY 1, 2, 3, 4, 5`,
          [tenantId, monthStart, prevStart, ids],
        )
      : [];
    const deptNames: Array<{ id: string; name: string }> = await this.usage
      .query(`SELECT id::text, name FROM ai_departments WHERE tenant_id = $1`, [tenantId])
      .catch(() => []);
    const agents: Array<{ id: string; name: string; conn: string | null; dept: string | null }> = await this.usage
      .query(`SELECT id::text, name, settings->>'openaiConnectionId' AS conn, department_id::text AS dept FROM ai_agents WHERE tenant_id = $1`, [tenantId])
      .catch(() => []);

    return {
      keys: rows.map(({ conn, cfg }) => {
        const mine = agg.filter((a: any) => a.id === conn.id);
        const sum = (bucket?: string) =>
          mine
            .filter((a: any) => !bucket || a.bucket === bucket)
            .reduce((t: Totals, a: any) => ({ micros: t.micros + Number(a.micros), promptTokens: t.promptTokens + Number(a.pt), completionTokens: t.completionTokens + Number(a.ct), calls: t.calls + Number(a.calls) }), zero());
        const group = (field: 'source' | 'model' | 'dept') => {
          const m = new Map<string, Totals>();
          for (const a of mine.filter((x: any) => x.bucket === 'month')) {
            const k = String(a[field] ?? '');
            const t = m.get(k) ?? zero();
            m.set(k, { micros: t.micros + Number(a.micros), promptTokens: t.promptTokens + Number(a.pt), completionTokens: t.completionTokens + Number(a.ct), calls: t.calls + Number(a.calls) });
          }
          return [...m.entries()].filter(([k]) => k).map(([k, v]) => ({ key: k, ...v })).sort((x, y) => y.micros - x.micros || y.calls - x.calls);
        };
        const lastAt = mine.reduce((d: Date | null, a: any) => (!d || new Date(a.last_at) > d ? new Date(a.last_at) : d), null as Date | null);
        const usedByAgents = agents.filter((a) => a.conn === conn.id);
        return {
          id: conn.id,
          label: conn.name || cfg.label || (cfg.provider === 'anthropic' ? 'Anthropic' : 'OpenAI'),
          provider: cfg.provider === 'anthropic' ? 'anthropic' : 'openai',
          model: cfg.model ? String(cfg.model) : null,
          keyTail: cfg.apiToken ? String(cfg.apiToken).slice(-4) : '',
          isEnabled: conn.isEnabled,
          isDefault: def?.id === conn.id,
          priceKnown: !!modelPrice(cfg.model),
          lastUsedAt: lastAt,
          month: sum('month'),
          prevMonth: sum('prev'),
          total: sum(),
          bySource: group('source'),
          byModel: group('model').map((x) => ({ ...x, priceKnown: !!modelPrice(x.key) })),
          byDepartment: group('dept').map((x) => ({ ...x, name: deptNames.find((d) => d.id === x.key)?.name ?? '—' })),
          usedBy: {
            employees: usedByAgents.filter((a) => !a.dept).map((a) => a.name),
            departmentAgents: usedByAgents.filter((a) => a.dept).map((a) => `${a.name} · ${deptNames.find((d) => d.id === a.dept)?.name ?? '—'}`),
          },
        };
      }),
      monthStart,
    };
  }

  /** Основной ключ — его берут чат ИИ и помощники. Остальные ключи остаются для сотрудников и отделов. */
  async setDefault(tenantId: string, id: string) {
    const rows = await this.keyRows(tenantId);
    const target = rows.find((r) => r.conn.id === id);
    if (!target) throw new NotFoundException('Key not found');
    if (!target.conn.isEnabled || !target.cfg.apiToken) throw new BadRequestException('This key is disabled or has no API token');
    for (const r of rows) {
      const want = r.conn.id === id;
      if (!!r.cfg.isDefault === want) continue;
      await this.integrations.updateForTenant(tenantId, r.conn.id, { config: { ...r.cfg, isDefault: want } } as any);
    }
    return this.list(tenantId);
  }
}
