import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ProjectTemplate, type ProjectTemplatePayload, type ProjectTemplateTask } from './project-template.entity';

const MAX_TEMPLATES = 50;
const MAX_TASKS = 100;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Приводит присланное содержимое шаблона к безопасному виду (ничего лишнего в jsonb). */
export function cleanTemplatePayload(raw: unknown): ProjectTemplatePayload {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, any>) : {};
  const amount = Number(r.amount);
  const tasks: ProjectTemplateTask[] = (Array.isArray(r.tasks) ? r.tasks : [])
    .slice(0, MAX_TASKS)
    .map((t: any) => {
      const off = Number(t?.offsetDays);
      return {
        title: str(t?.title, 300),
        priority: str(t?.priority, 32) || 'Обычный',
        offsetDays: Number.isFinite(off) && off >= 0 ? Math.min(Math.round(off), 3650) : null,
        checklist: (Array.isArray(t?.checklist) ? t.checklist : []).map((c: unknown) => str(c, 300)).filter(Boolean).slice(0, 50),
      };
    })
    .filter((t: ProjectTemplateTask) => t.title);
  return {
    description: str(r.description, 20000),
    status: str(r.status, 64) || null,
    amount: Number.isFinite(amount) && amount > 0 ? amount : 0,
    currency: /^[A-Z]{3}$/.test(String(r.currency || '')) ? String(r.currency) : null,
    category: str(r.category, 128) || null,
    tags: (Array.isArray(r.tags) ? r.tags : []).map((x: unknown) => str(x, 64)).filter(Boolean).slice(0, 30),
    tasks,
    pipelineId: typeof r.pipelineId === 'string' && /^[0-9a-f-]{36}$/i.test(r.pipelineId) ? r.pipelineId : null,
    media: {
      folder: !!r.media?.folder,
      subfolders: r.media?.folder
        ? [...new Set((Array.isArray(r.media?.subfolders) ? r.media.subfolders : []).map((x: unknown) => str(x, 120)).filter(Boolean))].slice(0, 30) as string[]
        : [],
    },
  };
}

@Injectable()
export class ProjectTemplatesService {
  constructor(@InjectRepository(ProjectTemplate) private readonly repo: Repository<ProjectTemplate>) {}

  private kindOf(v: unknown): 'project' | 'deal' {
    return v === 'deal' ? 'deal' : 'project';
  }

  list(tenantId: string, kind: unknown) {
    return this.repo.find({ where: { tenantId, kind: this.kindOf(kind) }, order: { order: 'ASC', createdAt: 'ASC' } });
  }

  async create(tenantId: string, body: { kind?: unknown; name?: unknown; payload?: unknown }) {
    const kind = this.kindOf(body?.kind);
    const name = str(body?.name, 120);
    if (!name) throw new BadRequestException('Укажите название шаблона');
    const count = await this.repo.count({ where: { tenantId, kind } });
    if (count >= MAX_TEMPLATES) throw new BadRequestException(`Не больше ${MAX_TEMPLATES} шаблонов`);
    return this.repo.save(this.repo.create({ tenantId, kind, name, payload: cleanTemplatePayload(body?.payload), order: count }));
  }

  async update(tenantId: string, id: string, body: { name?: unknown; payload?: unknown }) {
    const row = await this.repo.findOne({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('Шаблон не найден');
    if (body?.name !== undefined) {
      const name = str(body.name, 120);
      if (!name) throw new BadRequestException('Укажите название шаблона');
      row.name = name;
    }
    if (body?.payload !== undefined) row.payload = cleanTemplatePayload(body.payload);
    return this.repo.save(row);
  }

  async remove(tenantId: string, id: string) {
    const res = await this.repo.delete({ id, tenantId });
    if (!res.affected) throw new NotFoundException('Шаблон не найден');
    return { ok: true };
  }

  async reorder(tenantId: string, kind: unknown, orderedIds: unknown) {
    if (!Array.isArray(orderedIds)) throw new BadRequestException('orderedIds required');
    const rows = await this.list(tenantId, kind);
    const pos = new Map((orderedIds as string[]).map((id, i) => [id, i]));
    rows.forEach((r, i) => (r.order = pos.has(r.id) ? pos.get(r.id)! : orderedIds.length + i));
    await this.repo.save(rows);
    return this.list(tenantId, kind);
  }
}
