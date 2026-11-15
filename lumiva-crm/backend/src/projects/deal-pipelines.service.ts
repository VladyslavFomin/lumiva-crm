// src/projects/deal-pipelines.service.ts
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomBytes } from 'crypto';
import { DealPipeline } from './deal-pipeline.entity';
import { ProjectStatusDefinition } from './project-status.entity';
import { Project } from './project.entity';
import { BUILT_IN_DEAL_STATUSES } from './project-statuses.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAIN_DEAL_KIND = 'deal';
const MAX_PIPELINES = 20;

export interface DealPipelineView {
  /** null — основная воронка. */
  id: string | null;
  name: string | null;
  statusKind: string;
  order: number;
  dealsCount: number;
}

@Injectable()
export class DealPipelinesService {
  constructor(
    @InjectRepository(DealPipeline) private readonly repo: Repository<DealPipeline>,
    @InjectRepository(ProjectStatusDefinition) private readonly statuses: Repository<ProjectStatusDefinition>,
    @InjectRepository(Project) private readonly projects: Repository<Project>,
  ) {}

  /** Основная воронка первой (name = null — интерфейс подставляет перевод), дальше — свои. */
  async list(tenantId: string): Promise<DealPipelineView[]> {
    const rows = await this.repo.find({ where: { tenantId }, order: { order: 'ASC', createdAt: 'ASC' } });
    const counts: Array<{ pid: string | null; n: number }> = await this.projects.query(
      `SELECT pipeline_id AS pid, COUNT(*)::int AS n FROM crm_projects
        WHERE tenant_id = $1 AND kind = 'deal' AND is_deleted = false GROUP BY pipeline_id`,
      [tenantId],
    );
    const byPid = new Map(counts.map((c) => [c.pid ?? 'main', Number(c.n)]));
    return [
      { id: null, name: null, statusKind: MAIN_DEAL_KIND, order: -1, dealsCount: byPid.get('main') ?? 0 },
      ...rows.map((r) => ({ id: r.id, name: r.name, statusKind: r.statusKind, order: r.order, dealsCount: byPid.get(r.id) ?? 0 })),
    ];
  }

  /** Набор этапов сделки: основная — 'deal', иначе statusKind воронки. Чужая/несуществующая воронка → 400. */
  async statusKindFor(tenantId: string, pipelineId: string | null | undefined): Promise<string> {
    if (!pipelineId) return MAIN_DEAL_KIND;
    if (!UUID.test(pipelineId)) throw new BadRequestException('Неизвестная воронка');
    const row = await this.repo.findOne({ where: { id: pipelineId, tenantId }, select: ['id', 'statusKind'] });
    if (!row) throw new BadRequestException('Неизвестная воронка');
    return row.statusKind;
  }

  /** Обратное: по ключу набора этапов — id воронки (null — основная). Для переименования этапов. */
  async pipelineIdForKind(tenantId: string, statusKind: string): Promise<string | null> {
    if (statusKind === MAIN_DEAL_KIND) return null;
    const row = await this.repo.findOne({ where: { tenantId, statusKind }, select: ['id'] });
    if (!row) throw new BadRequestException('Неизвестная воронка');
    return row.id;
  }

  async assertStatusKind(tenantId: string, kind: string): Promise<void> {
    if (kind === 'project' || kind === MAIN_DEAL_KIND) return;
    await this.pipelineIdForKind(tenantId, kind);
  }

  /** Новая воронка: этапы копируются из основной (названия, цвета, исходы, порядок). */
  async create(tenantId: string, body: { name?: unknown }): Promise<DealPipelineView> {
    const name = String(body?.name ?? '').trim().slice(0, 80);
    if (!name) throw new BadRequestException('Укажите название воронки');
    const rows = await this.repo.find({ where: { tenantId } });
    if (rows.length >= MAX_PIPELINES) throw new BadRequestException(`Не больше ${MAX_PIPELINES} воронок`);
    if (rows.some((r) => r.name.toLowerCase() === name.toLowerCase())) throw new ConflictException('Воронка с таким названием уже есть');
    let statusKind = '';
    for (let i = 0; i < 5 && (!statusKind || rows.some((r) => r.statusKind === statusKind)); i++) statusKind = `deal_${randomBytes(4).toString('hex')}`;
    const saved = await this.repo.save(this.repo.create({ tenantId, name, statusKind, order: rows.length ? Math.max(...rows.map((r) => r.order)) + 1 : 0 }));
    const main = await this.statuses.find({ where: { tenantId, kind: MAIN_DEAL_KIND }, order: { order: 'ASC' } });
    const seed = main.length
      ? main.map((s, i) => ({ value: s.value, color: s.color, outcome: s.outcome, order: i, isBuiltIn: s.isBuiltIn }))
      : BUILT_IN_DEAL_STATUSES.map((s, i) => ({ value: s.value, color: s.color, outcome: s.outcome ?? null, order: i, isBuiltIn: true }));
    await this.statuses.save(seed.map((s) => this.statuses.create({ tenantId, kind: statusKind, ...s })));
    return { id: saved.id, name: saved.name, statusKind, order: saved.order, dealsCount: 0 };
  }

  async rename(tenantId: string, id: string, body: { name?: unknown }): Promise<DealPipelineView> {
    const row = await this.repo.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('Воронка не найдена');
    const name = String(body?.name ?? '').trim().slice(0, 80);
    if (!name) throw new BadRequestException('Укажите название воронки');
    const dup = await this.repo.find({ where: { tenantId } });
    if (dup.some((r) => r.id !== id && r.name.toLowerCase() === name.toLowerCase())) throw new ConflictException('Воронка с таким названием уже есть');
    row.name = name;
    await this.repo.save(row);
    return (await this.list(tenantId)).find((p) => p.id === id)!;
  }

  async reorder(tenantId: string, orderedIds: unknown): Promise<DealPipelineView[]> {
    if (!Array.isArray(orderedIds)) throw new BadRequestException('orderedIds required');
    const rows = await this.repo.find({ where: { tenantId } });
    const byId = new Map(rows.map((r) => [r.id, r]));
    let n = 0;
    for (const id of orderedIds) {
      const r = byId.get(String(id));
      if (!r) continue;
      r.order = n++;
      byId.delete(r.id);
    }
    for (const r of byId.values()) r.order = n++;
    await this.repo.save(rows);
    return this.list(tenantId);
  }

  /**
   * Удаление воронки. Сделки из неё переносятся в moveTo ('main' или id другой воронки); этап, которого
   * в новой воронке нет, меняется на её первый этап (выигранные — на её «выигрыш», проигранные — на «проигрыш»).
   */
  async remove(tenantId: string, id: string, moveTo?: string): Promise<{ moved: number }> {
    const row = await this.repo.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('Воронка не найдена');
    const deals = await this.projects.find({ where: { tenantId, kind: 'deal' as any, pipelineId: id }, select: ['id', 'status'] as any, withDeleted: true } as any);
    let moved = 0;
    if (deals.length) {
      if (!moveTo) throw new ConflictException({ message: 'В воронке есть сделки — выберите, куда их перенести', code: 'pipeline_in_use', count: deals.length });
      const targetId = moveTo === 'main' ? null : moveTo;
      if (targetId === id) throw new BadRequestException('Выберите другую воронку');
      const targetKind = await this.statusKindFor(tenantId, targetId);
      const [fromStatuses, toStatuses] = await Promise.all([
        this.statuses.find({ where: { tenantId, kind: row.statusKind } }),
        this.statuses.find({ where: { tenantId, kind: targetKind }, order: { order: 'ASC' } }),
      ]);
      if (!toStatuses.length) throw new BadRequestException('В выбранной воронке нет этапов');
      const outcomeOf = new Map(fromStatuses.map((s) => [s.value, s.outcome]));
      const toValues = new Set(toStatuses.map((s) => s.value));
      const firstWon = toStatuses.find((s) => s.outcome === 'won')?.value;
      const firstLost = toStatuses.find((s) => s.outcome === 'lost')?.value;
      for (const d of deals) {
        let status = d.status as string;
        if (!toValues.has(status)) {
          const o = outcomeOf.get(status);
          status = (o === 'won' ? firstWon : o === 'lost' ? firstLost : undefined) ?? toStatuses[0].value;
        }
        await this.projects.update({ id: d.id, tenantId } as any, { pipelineId: targetId, status: status as any });
        moved++;
      }
    }
    await this.statuses.delete({ tenantId, kind: row.statusKind });
    await this.repo.delete({ id: row.id, tenantId });
    return { moved };
  }
}

/**
 * Исход сделки (won/lost/null) по этапу её воронки и название воронки — для аналитики модулей,
 * которые не зависят от ProjectsModule (компании, контакты). q — любой объект с .query (repo/manager).
 */
export async function loadDealOutcomes(q: { query: (sql: string, params?: unknown[]) => Promise<any> }, tenantId: string) {
  const [pipes, stages]: [Array<{ id: string; name: string; statusKind: string }>, Array<{ kind: string; value: string; outcome: 'won' | 'lost' | null }>] =
    await Promise.all([
      q.query(`SELECT id, name, "statusKind" FROM crm_deal_pipelines WHERE "tenantId" = $1`, [tenantId]),
      q.query(`SELECT kind, value, outcome FROM project_status_definitions WHERE "tenantId" = $1 AND (kind = 'deal' OR kind LIKE 'deal\\_%')`, [tenantId]),
    ]);
  const kindOf = new Map(pipes.map((p) => [p.id, p.statusKind]));
  const outcome = new Map(stages.map((s) => [`${s.kind}|${s.value}`, s.outcome ?? null]));
  return {
    outcomeOf: (d: { pipelineId?: string | null; status: string }): 'won' | 'lost' | null =>
      outcome.get(`${(d.pipelineId && kindOf.get(d.pipelineId)) || MAIN_DEAL_KIND}|${d.status}`) ?? null,
    pipelineName: (pid: string | null | undefined) => (pid ? pipes.find((p) => p.id === pid)?.name ?? null : null),
  };
}
