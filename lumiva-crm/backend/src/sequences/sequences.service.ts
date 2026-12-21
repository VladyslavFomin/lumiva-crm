// src/sequences/sequences.service.ts
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { randomUUID } from 'crypto';

import {
  Sequence,
  SequenceSettings,
  SequenceStep,
  SequenceStepType,
  SEQUENCE_STEP_TYPES,
} from './sequence.entity';
import {
  EnrollmentHistoryEntry,
  EnrollmentStatus,
  LIVE_ENROLLMENT_STATUSES,
  SequenceEnrollment,
} from './sequence-enrollment.entity';
import { computeStepDueAt, isValidTimezone, isWithinWindow, nextAllowedTime, SendWindow } from './sequence-schedule.util';
import { renderSequenceTemplate } from './sequence-render.util';
import { Lead } from '../leads/lead.entity';
import { Contact } from '../contacts/contact.entity';
import { Company } from '../companies/company.entity';
import { Tenant } from '../tenants/tenant.entity';
import { TelegramContact } from '../telegram-crm/telegram-contact.entity';
import { AutomationsService } from '../automations/automations.service';
import { TriggerEvent } from '../automations/automation.entity';
import { NotesService } from '../notes/notes.service';
import { EntityType, NoteType } from '../notes/dto/create-note.dto';
import { NotificationsService } from '../notifications/notifications.service';
import { StaffUsersService } from '../staff/staff-users.service';
import { CrmDictionariesService } from '../crm-dictionaries/crm-dictionaries.service';

/** Повтор шага при ошибке отправки: через 15 минут, потом через час; третья неудача — шаг пропускается. */
const RETRY_DELAYS_MIN = [15, 60];
const MAX_ATTEMPTS = RETRY_DELAYS_MIN.length + 1;
const LOCK_MINUTES = 5;
const BATCH = 100;

const DEFAULT_SETTINGS: Required<Omit<SequenceSettings, 'timezone'>> = {
  sendDays: [1, 2, 3, 4, 5],
  sendFrom: '09:00',
  sendTo: '18:00',
  stopOnReply: true,
  stopOnOutcome: true,
  allowReenroll: false,
  notifyOnReply: true,
};

const REPLY_EVENTS: Record<string, string> = {
  [TriggerEvent.EMAIL_RECEIVED]: 'email',
  [TriggerEvent.WHATSAPP_MESSAGE_RECEIVED]: 'whatsapp',
  [TriggerEvent.TELEGRAM_MESSAGE_RECEIVED]: 'telegram',
};

/** Автоответы и отбойники не считаются ответом клиента. */
const AUTO_REPLY_SUBJECT =
  /^(auto(matic)?[ -]?reply|autoreply|out of (the )?office|automatische antwort|réponse automatique|автоответ|автоматический ответ|otomatik yanıt|undeliverable|delivery status notification|mail delivery (failed|subsystem)|returned mail)/i;
const AUTO_REPLY_FROM = /(mailer-daemon|postmaster|no-?reply|do-?not-?reply)@/i;

export interface SequenceInput {
  name?: string;
  description?: string | null;
  isActive?: boolean;
  steps?: Array<Partial<SequenceStep>>;
  settings?: SequenceSettings;
}

type Actor = { userId?: string | null; staffUserId?: string | null; name?: string | null };

@Injectable()
export class SequencesService {
  private readonly logger = new Logger(SequencesService.name);
  private processing = false;

  constructor(
    @InjectRepository(Sequence) private readonly sequenceRepo: Repository<Sequence>,
    @InjectRepository(SequenceEnrollment) private readonly enrollmentRepo: Repository<SequenceEnrollment>,
    @InjectRepository(Lead) private readonly leadRepo: Repository<Lead>,
    @InjectRepository(Contact) private readonly contactRepo: Repository<Contact>,
    @InjectRepository(Company) private readonly companyRepo: Repository<Company>,
    @InjectRepository(Tenant) private readonly tenantRepo: Repository<Tenant>,
    @InjectRepository(TelegramContact) private readonly tgContactRepo: Repository<TelegramContact>,
    @Inject(forwardRef(() => AutomationsService)) private readonly automations: AutomationsService,
    private readonly notes: NotesService,
    private readonly notifications: NotificationsService,
    private readonly staffUsers: StaffUsersService,
    private readonly dictionaries: CrmDictionariesService,
  ) {}

  // ════════════════════════════════════════════════════════════════════
  //  Цепочки: CRUD
  // ════════════════════════════════════════════════════════════════════

  async findAll(tenantId: string) {
    const items = await this.sequenceRepo.find({ where: { tenantId }, order: { createdAt: 'DESC' } });
    if (!items.length) return [];
    const rows: Array<{ sequenceId: string; status: string; count: string }> = await this.enrollmentRepo.query(
      `SELECT "sequenceId", status, COUNT(*)::int AS count
         FROM sequence_enrollments
        WHERE "tenantId" = $1
        GROUP BY "sequenceId", status`,
      [tenantId],
    );
    return items.map((s) => ({ ...s, counts: this.countsFor(rows.filter((r) => r.sequenceId === s.id)) }));
  }

  async findOne(tenantId: string, id: string): Promise<Sequence> {
    const s = await this.sequenceRepo.findOne({ where: { id, tenantId } });
    if (!s) throw new NotFoundException('Цепочка не найдена');
    return s;
  }

  async create(tenantId: string, input: SequenceInput, actor: Actor): Promise<Sequence> {
    const name = String(input.name || '').trim();
    if (!name) throw new BadRequestException('Укажите название цепочки');
    const tenant = await this.tenantRepo.findOne({ where: { id: tenantId } });
    const seq = this.sequenceRepo.create({
      tenantId,
      name: name.slice(0, 255),
      description: input.description ?? null,
      isActive: input.isActive !== false,
      steps: this.normalizeSteps(input.steps || []),
      settings: this.normalizeSettings(input.settings, tenant?.timezone),
      createdBy: actor.staffUserId || actor.userId || null,
    });
    return this.sequenceRepo.save(seq);
  }

  async update(tenantId: string, id: string, input: SequenceInput): Promise<Sequence> {
    const seq = await this.findOne(tenantId, id);
    if (input.name !== undefined) {
      const name = String(input.name || '').trim();
      if (!name) throw new BadRequestException('Укажите название цепочки');
      seq.name = name.slice(0, 255);
    }
    if (input.description !== undefined) seq.description = input.description;
    if (input.settings !== undefined) seq.settings = this.normalizeSettings(input.settings, seq.settings?.timezone);
    if (input.steps !== undefined) {
      const steps = this.normalizeSteps(input.steps);
      await this.remapLiveEnrollments(seq, steps);
      seq.steps = steps;
    }
    if (input.isActive !== undefined) {
      const wasActive = seq.isActive;
      seq.isActive = !!input.isActive;
      // Включили обратно: просроченные за время паузы шаги не уходят пачкой в одну минуту —
      // переносим их на ближайшее окно отправки.
      if (!wasActive && seq.isActive) {
        await this.enrollmentRepo
          .createQueryBuilder()
          .update(SequenceEnrollment)
          .set({ nextRunAt: nextAllowedTime(new Date(), this.windowOf(seq)) })
          .where(`"sequenceId" = :id AND status = 'active' AND "nextRunAt" < now()`, { id: seq.id })
          .execute();
      }
    }
    return this.sequenceRepo.save(seq);
  }

  async remove(tenantId: string, id: string): Promise<void> {
    const seq = await this.findOne(tenantId, id);
    await this.sequenceRepo.remove(seq); // enrollments — ON DELETE CASCADE
  }

  async duplicate(tenantId: string, id: string, actor: Actor): Promise<Sequence> {
    const src = await this.findOne(tenantId, id);
    return this.create(
      tenantId,
      {
        name: `${src.name} (копия)`,
        description: src.description,
        isActive: false,
        steps: src.steps.map((s) => ({ ...s, id: undefined })),
        settings: src.settings,
      },
      actor,
    );
  }

  // ════════════════════════════════════════════════════════════════════
  //  Лиды в цепочке
  // ════════════════════════════════════════════════════════════════════

  async enroll(
    tenantId: string,
    sequenceId: string,
    leadIds: string[],
    opts: { via?: 'manual' | 'bulk' | 'automation'; actor?: Actor } = {},
  ): Promise<{ enrolled: number; skipped: Array<{ leadId: string; reason: string }> }> {
    const seq = await this.findOne(tenantId, sequenceId);
    if (!seq.steps.length) throw new BadRequestException('В цепочке нет шагов');
    const ids = [...new Set((leadIds || []).map(String).filter(Boolean))].slice(0, 1000);
    const skipped: Array<{ leadId: string; reason: string }> = [];
    if (!ids.length) return { enrolled: 0, skipped };

    const leads = await this.leadRepo.find({ where: { tenantId, id: In(ids), deletedAt: IsNull() } as any });
    const found = new Set(leads.map((l) => l.id));
    ids.filter((id) => !found.has(id)).forEach((leadId) => skipped.push({ leadId, reason: 'lead_not_found' }));

    const existing = await this.enrollmentRepo.find({
      where: { tenantId, sequenceId, leadId: In([...found]) },
      select: ['id', 'leadId', 'status'],
    });
    const settings = this.settingsOf(seq);
    const outcomes = settings.stopOnOutcome ? await this.dictionaries.leadOutcomes(tenantId).catch(() => null) : null;
    const now = new Date();
    const firstDue = computeStepDueAt(now, seq.steps[0].delayDays, seq.steps[0].delayHours, this.windowOf(seq));

    let enrolled = 0;
    for (const lead of leads) {
      const mine = existing.filter((e) => e.leadId === lead.id);
      if (mine.some((e) => LIVE_ENROLLMENT_STATUSES.includes(e.status))) {
        skipped.push({ leadId: lead.id, reason: 'already_enrolled' });
        continue;
      }
      if (mine.length && !settings.allowReenroll) {
        skipped.push({ leadId: lead.id, reason: 'already_finished' });
        continue;
      }
      if (outcomes && (outcomes.isWon(lead.status) || outcomes.isLost(lead.status))) {
        skipped.push({ leadId: lead.id, reason: 'lead_closed' });
        continue;
      }
      try {
        await this.enrollmentRepo.insert({
          tenantId,
          sequenceId,
          leadId: lead.id,
          status: 'active',
          currentStep: 0,
          nextRunAt: firstDue,
          enrolledVia: opts.via || 'manual',
          enrolledBy: opts.actor?.staffUserId || opts.actor?.userId || null,
          history: [],
        });
        enrolled++;
      } catch (e: any) {
        // частичный уникальный индекс: параллельный запрос уже добавил этого лида
        if (String(e?.code) === '23505') skipped.push({ leadId: lead.id, reason: 'already_enrolled' });
        else throw e;
      }
    }
    return { enrolled, skipped };
  }

  async listEnrollments(
    tenantId: string,
    sequenceId: string,
    opts: { status?: string; limit?: number; offset?: number } = {},
  ) {
    await this.findOne(tenantId, sequenceId);
    const qb = this.enrollmentRepo
      .createQueryBuilder('e')
      .leftJoin(Lead, 'l', 'l.id = e."leadId"')
      .addSelect(['l.id', 'l.name', 'l.email', 'l.phone', 'l.status', 'l.assignedTo'])
      .where('e."tenantId" = :tenantId AND e."sequenceId" = :sequenceId', { tenantId, sequenceId })
      .orderBy('e.updatedAt', 'DESC')
      // limit/offset, а не take/skip: join «один к одному», а take с сырым orderBy ломает TypeORM
      .limit(Math.min(500, opts.limit || 200))
      .offset(opts.offset || 0);
    if (opts.status) qb.andWhere('e.status = :status', { status: opts.status });
    const { entities, raw } = await qb.getRawAndEntities();
    return entities.map((e, i) => ({
      ...e,
      lead: { id: raw[i]?.l_id, name: raw[i]?.l_name, email: raw[i]?.l_email, phone: raw[i]?.l_phone, status: raw[i]?.l_status, assignedTo: raw[i]?.l_assignedTo },
    }));
  }

  async listForLead(tenantId: string, leadId: string) {
    const rows = await this.enrollmentRepo.find({ where: { tenantId, leadId }, order: { createdAt: 'DESC' }, take: 50 });
    if (!rows.length) return [];
    const seqs = await this.sequenceRepo.find({ where: { tenantId, id: In([...new Set(rows.map((r) => r.sequenceId))]) } });
    return rows.map((r) => {
      const s = seqs.find((x) => x.id === r.sequenceId);
      return { ...r, sequence: s ? { id: s.id, name: s.name, steps: s.steps, isActive: s.isActive } : null };
    });
  }

  /** Ручные шаги, которые ждут менеджера (звонок, встреча…). mine — только лиды, где я ответственный. */
  async listOpenTasks(tenantId: string, actor: Actor, mine: boolean) {
    const qb = this.enrollmentRepo
      .createQueryBuilder('e')
      .innerJoin(Sequence, 's', 's.id = e."sequenceId"')
      .innerJoin(Lead, 'l', 'l.id = e."leadId"')
      .addSelect(['s.id', 's.name', 's.steps', 'l.id', 'l.name', 'l.email', 'l.phone', 'l.assignedTo'])
      .where(`e."tenantId" = :tenantId AND e.status = 'waiting_task'`, { tenantId })
      .andWhere('l.deleted_at IS NULL')
      .orderBy('e.updatedAt', 'ASC')
      .limit(300);
    if (mine) {
      const sid = actor.staffUserId || actor.userId;
      if (!sid) return [];
      // «Мои» = лид на мне; у лида без ответственного задача того, кто добавил его в цепочку
      // (ему же уходит уведомление — см. notifyAssignees).
      qb.andWhere(
        `(l."assignedUserId" = :sid OR :sid = ANY(l."assignedUserIds")
          OR (l."assignedUserId" IS NULL AND coalesce(cardinality(l."assignedUserIds"), 0) = 0 AND e."enrolledBy" = :sid))`,
        { sid },
      );
    }
    const { entities, raw } = await qb.getRawAndEntities();
    return entities.map((e, i) => {
      const steps: SequenceStep[] = raw[i]?.s_steps || [];
      const step = steps[e.currentStep];
      const opened = [...(e.history || [])].reverse().find((h) => h.step === e.currentStep && h.status === 'task_open');
      return {
        id: e.id,
        sequence: { id: raw[i]?.s_id, name: raw[i]?.s_name },
        lead: { id: raw[i]?.l_id, name: raw[i]?.l_name, email: raw[i]?.l_email, phone: raw[i]?.l_phone, assignedTo: raw[i]?.l_assignedTo },
        stepIndex: e.currentStep,
        stepsTotal: steps.length,
        step: step ? { id: step.id, type: step.type, config: step.config } : null,
        openedAt: opened?.at || e.updatedAt,
      };
    });
  }

  async pause(tenantId: string, enrollmentId: string) {
    const e = await this.getEnrollment(tenantId, enrollmentId);
    if (e.status !== 'active' && e.status !== 'waiting_task') throw new BadRequestException('Цепочка уже не идёт');
    // ручной шаг помним через history: при возобновлении вернёмся к нему же
    e.status = 'paused';
    e.lockedUntil = null;
    return this.enrollmentRepo.save(e);
  }

  async resume(tenantId: string, enrollmentId: string) {
    const e = await this.getEnrollment(tenantId, enrollmentId);
    if (e.status !== 'paused') throw new BadRequestException('Цепочка не на паузе');
    const seq = await this.findOne(tenantId, e.sequenceId);
    const step = seq.steps[e.currentStep];
    const taskOpen = step?.type === 'task' && (e.history || []).some((h) => h.step === e.currentStep && h.status === 'task_open');
    if (taskOpen) {
      e.status = 'waiting_task';
      e.nextRunAt = null;
    } else {
      e.status = 'active';
      const due = e.nextRunAt && e.nextRunAt > new Date() ? e.nextRunAt : new Date();
      e.nextRunAt = nextAllowedTime(due, this.windowOf(seq));
    }
    return this.enrollmentRepo.save(e);
  }

  async stop(tenantId: string, enrollmentId: string, actor?: Actor) {
    const e = await this.getEnrollment(tenantId, enrollmentId);
    if (!LIVE_ENROLLMENT_STATUSES.includes(e.status)) return e;
    this.finish(e, 'stopped', 'manual', actor?.name || null);
    return this.enrollmentRepo.save(e);
  }

  /** Остановить цепочки лида (из автоматизации или при удалении/закрытии лида). */
  async stopForLead(tenantId: string, leadId: string, sequenceId: string | null, reason: string): Promise<number> {
    const live = await this.enrollmentRepo.find({
      where: { tenantId, leadId, status: In(LIVE_ENROLLMENT_STATUSES), ...(sequenceId ? { sequenceId } : {}) },
    });
    for (const e of live) {
      this.finish(e, 'stopped', reason);
      await this.enrollmentRepo.save(e);
    }
    return live.length;
  }

  /** Менеджер выполнил (или пропустил) ручной шаг — цепочка идёт дальше. */
  async completeTask(tenantId: string, enrollmentId: string, outcome: 'done' | 'skipped', note: string | null, actor: Actor) {
    const e = await this.getEnrollment(tenantId, enrollmentId);
    if (e.status !== 'waiting_task') throw new BadRequestException('Этот шаг уже не ждёт выполнения');
    const seq = await this.findOne(tenantId, e.sequenceId);
    const step = seq.steps[e.currentStep];
    e.history = [
      ...(e.history || []),
      {
        step: e.currentStep,
        stepId: step?.id || '',
        type: 'task',
        status: outcome === 'done' ? 'task_done' : 'task_skipped',
        at: new Date().toISOString(),
        detail: note?.trim() ? note.trim().slice(0, 2000) : null,
        by: actor.name || null,
      },
    ];
    if (outcome === 'done') {
      const title = String(step?.config?.title || 'Задача цепочки');
      await this.notes
        .create(
          tenantId,
          {
            entityType: EntityType.LEAD,
            entityId: e.leadId,
            title: `Цепочка «${seq.name}» · ${title}`,
            content: note?.trim() ? note.trim() : 'Шаг выполнен',
            type: NoteType.NOTE,
            metadata: { channel: 'sequence', sequenceId: seq.id, enrollmentId: e.id, step: e.currentStep },
          } as any,
          undefined,
          actor.name || 'Цепочки',
        )
        .catch(() => undefined);
    }
    e.status = 'active';
    await this.advance(e, seq, new Date());
    return this.enrollmentRepo.save(e);
  }

  // ════════════════════════════════════════════════════════════════════
  //  Статистика
  // ════════════════════════════════════════════════════════════════════

  async stats(tenantId: string, sequenceId: string) {
    const seq = await this.findOne(tenantId, sequenceId);
    const byStatus: Array<{ status: string; count: number }> = await this.enrollmentRepo.query(
      `SELECT status, COUNT(*)::int AS count FROM sequence_enrollments
        WHERE "tenantId" = $1 AND "sequenceId" = $2 GROUP BY status`,
      [tenantId, sequenceId],
    );
    const byStep: Array<{ stepId: string; status: string; count: number }> = await this.enrollmentRepo.query(
      `SELECT h->>'stepId' AS "stepId", h->>'status' AS status, COUNT(*)::int AS count
         FROM sequence_enrollments e, jsonb_array_elements(e.history) h
        WHERE e."tenantId" = $1 AND e."sequenceId" = $2
        GROUP BY 1, 2`,
      [tenantId, sequenceId],
    );
    const waiting: Array<{ step: number; count: number }> = await this.enrollmentRepo.query(
      `SELECT "currentStep" AS step, COUNT(*)::int AS count FROM sequence_enrollments
        WHERE "tenantId" = $1 AND "sequenceId" = $2 AND status IN ('active', 'waiting_task', 'paused')
        GROUP BY 1`,
      [tenantId, sequenceId],
    );
    const counts = this.countsFor(byStatus.map((r) => ({ ...r, count: String(r.count) })));
    const finished = counts.replied + counts.completed + counts.stopped;
    return {
      counts,
      replyRate: counts.total ? Math.round((counts.replied / counts.total) * 1000) / 10 : 0,
      finished,
      steps: seq.steps.map((s, i) => {
        const of = (st: string) => byStep.find((r) => r.stepId === s.id && r.status === st)?.count || 0;
        return {
          stepId: s.id,
          index: i,
          type: s.type,
          sent: of('sent'),
          skipped: of('skipped'),
          failed: of('failed') + of('unknown'),
          replied: of('replied'),
          tasksDone: of('task_done'),
          tasksSkipped: of('task_skipped'),
          waiting: waiting.find((w) => Number(w.step) === i)?.count || 0,
        };
      }),
    };
  }

  // ════════════════════════════════════════════════════════════════════
  //  События CRM: ответ клиента, выигрыш/проигрыш
  // ════════════════════════════════════════════════════════════════════

  async handleAutomationEvent(tenantId: string, event: string, data: any): Promise<void> {
    if (!data || typeof data !== 'object') return;

    if (event === TriggerEvent.LEAD_STATUS_CHANGED) {
      const outcome = data.newStatusOutcome;
      const leadId = data.lead?.id || (data.entityType === 'lead' ? data.entityId : null);
      if ((outcome === 'won' || outcome === 'lost') && leadId) {
        await this.stopLive(tenantId, { leadIds: [String(leadId)] }, outcome, (s) => this.settingsOf(s).stopOnOutcome);
      }
      return;
    }

    const channel = REPLY_EVENTS[event];
    if (!channel) return;

    if (channel === 'email') {
      const msg = data.email || {};
      if (msg.direction && msg.direction !== 'incoming') return;
      if (AUTO_REPLY_SUBJECT.test(String(msg.subject || '').trim()) || AUTO_REPLY_FROM.test(String(msg.from || ''))) return;
    }

    const leadIds = new Set<string>();
    const contactIds = new Set<string>();
    const add = (set: Set<string>, v: unknown) => v && set.add(String(v));
    add(leadIds, data.leadId);
    add(leadIds, data.email?.leadId);
    add(leadIds, data.contact?.leadId);
    add(contactIds, data.email?.contactId);
    add(contactIds, data.contact?.contactId);

    // лиды контакта и (для почты) лиды с тем же адресом — только среди тех, кто сейчас в цепочке
    const fromEmail = channel === 'email' ? this.extractEmail(String(data.email?.from || '')) : null;
    if (contactIds.size || fromEmail) {
      const params: any[] = [tenantId];
      const ors: string[] = [];
      if (contactIds.size) {
        params.push([...contactIds]);
        ors.push(`l."contactId" = ANY($${params.length}::uuid[])`);
      }
      if (fromEmail) {
        params.push(fromEmail);
        ors.push(`lower(trim(l.email)) = $${params.length}`);
      }
      const rows: Array<{ id: string }> = await this.enrollmentRepo.query(
        `SELECT DISTINCT l.id FROM sequence_enrollments e JOIN leads l ON l.id = e."leadId"
          WHERE e."tenantId" = $1 AND e.status IN ('active', 'waiting_task', 'paused') AND (${ors.join(' OR ')})`,
        params,
      );
      rows.forEach((r) => leadIds.add(r.id));
    }
    if (!leadIds.size) return;

    await this.stopLive(tenantId, { leadIds: [...leadIds] }, 'replied', (s) => this.settingsOf(s).stopOnReply, channel);
  }

  // ════════════════════════════════════════════════════════════════════
  //  Исполнитель шагов (крон раз в минуту)
  // ════════════════════════════════════════════════════════════════════

  async processDue(): Promise<void> {
    if (this.processing) return; // предыдущий прогон ещё идёт в этом процессе
    this.processing = true;
    try {
      // захват пачки: FOR UPDATE SKIP LOCKED + lockedUntil — другой инстанс API эти записи не возьмёт
      const claimed: Array<{ id: string }> = await this.enrollmentRepo.query(
        `UPDATE sequence_enrollments SET "lockedUntil" = now() + interval '${LOCK_MINUTES} minutes'
          WHERE id IN (
            SELECT e.id FROM sequence_enrollments e
              JOIN sequences s ON s.id = e."sequenceId" AND s."isActive" = true
             WHERE e.status = 'active' AND e."nextRunAt" <= now()
               AND (e."lockedUntil" IS NULL OR e."lockedUntil" < now())
             ORDER BY e."nextRunAt"
             LIMIT ${BATCH}
             FOR UPDATE OF e SKIP LOCKED
          )
          RETURNING id`,
      );
      const ids = (Array.isArray(claimed[0]) ? claimed[0] : claimed).map((r: any) => r.id);
      for (const id of ids) {
        await this.processOne(id).catch((err) => this.logger.error(`sequence enrollment ${id}: ${err?.message || err}`));
      }
    } finally {
      this.processing = false;
    }
  }

  private async processOne(id: string): Promise<void> {
    const e = await this.enrollmentRepo.findOne({ where: { id } });
    if (!e) return;
    // за время ожидания клиент мог ответить, менеджер — поставить паузу
    if (e.status !== 'active') return this.unlock(e);
    const seq = await this.sequenceRepo.findOne({ where: { id: e.sequenceId } });
    if (!seq || !seq.isActive) return this.unlock(e);

    const lead = await this.leadRepo.findOne({ where: { id: e.leadId, tenantId: e.tenantId } });
    if (!lead || (lead as any).deletedAt) {
      this.finish(e, 'stopped', 'lead_deleted');
      return this.saveUnlocked(e);
    }
    const settings = this.settingsOf(seq);
    if (settings.stopOnOutcome) {
      const o = await this.dictionaries.leadOutcomes(e.tenantId).catch(() => null);
      if (o && (o.isWon(lead.status) || o.isLost(lead.status))) {
        this.finish(e, 'stopped', o.isWon(lead.status) ? 'won' : 'lost');
        return this.saveUnlocked(e);
      }
    }

    const step = seq.steps[e.currentStep];
    if (!step) {
      // шаги удалили, пока лид ждал — завершаем
      await this.complete(e, seq, lead);
      return this.saveUnlocked(e);
    }

    const window = this.windowOf(seq);
    const now = new Date();
    if (!isWithinWindow(now, window)) {
      e.nextRunAt = nextAllowedTime(now, window);
      return this.saveUnlocked(e);
    }

    // Процесс упал между «начали отправку» и «записали итог»: не повторяем — клиенту дважды не пишем
    const last = e.history?.[e.history.length - 1];
    if (last && last.step === e.currentStep && last.stepId === step.id && last.status === 'sending') {
      last.status = 'unknown';
      last.detail = 'Отправка прервана (перезапуск сервера); шаг не повторялся';
      await this.advance(e, seq, now, lead);
      return this.saveUnlocked(e);
    }

    if (step.type === 'task') {
      await this.openTask(e, seq, step, lead);
      return this.saveUnlocked(e);
    }

    const ctx = await this.buildContext(e.tenantId, lead, seq, e);
    const prepared = await this.prepareAction(e, seq, step, lead, ctx);
    if ('skip' in prepared) {
      this.pushHistory(e, step, 'skipped', prepared.skip);
      await this.advance(e, seq, now, lead);
      return this.saveUnlocked(e);
    }

    this.pushHistory(e, step, 'sending');
    await this.enrollmentRepo.save(e);
    try {
      await this.automations.runSequenceAction(e.tenantId, prepared.action, ctx);
      const h = e.history[e.history.length - 1];
      h.status = 'sent';
      h.at = new Date().toISOString();
      h.detail = prepared.summary;
      e.lastError = null;
      if (prepared.note) await this.writeSentNote(e, seq, step, prepared.note);
      await this.advance(e, seq, new Date(), lead);
    } catch (err: any) {
      const msg = String(err?.message || err).slice(0, 1000);
      e.history.pop(); // 'sending' — отправка точно не состоялась (исполнитель бросил ошибку)
      e.attempts = (e.attempts || 0) + 1;
      e.lastError = msg;
      if (e.attempts < MAX_ATTEMPTS) {
        e.nextRunAt = nextAllowedTime(new Date(Date.now() + RETRY_DELAYS_MIN[e.attempts - 1] * 60_000), window);
      } else {
        this.pushHistory(e, step, 'failed', msg);
        await this.advance(e, seq, new Date(), lead);
      }
    }
    return this.saveUnlocked(e);
  }

  /** Готовит действие автоматизации для шага: адрес получателя, тексты с подставленными данными. */
  private async prepareAction(
    e: SequenceEnrollment,
    seq: Sequence,
    step: SequenceStep,
    lead: Lead,
    ctx: Record<string, any>,
  ): Promise<{ skip: string } | { action: { type: string; config: Record<string, any> }; summary: string; note?: string }> {
    const c = step.config || {};
    const render = (v: unknown) => renderSequenceTemplate(String(v ?? ''), ctx);
    const email = String(lead.email || ctx.contact?.email || '').trim();
    const phone = String(lead.phone || ctx.contact?.phone || '').trim();

    switch (step.type) {
      case 'email': {
        if (!email) return { skip: 'У лида нет email' };
        let subject = render(c.subject).trim();
        if (c.threadReply) {
          const firstEmail = seq.steps.find((s) => s.type === 'email');
          const firstSubject = firstEmail ? render(firstEmail.config?.subject).trim() : '';
          if (firstEmail && firstEmail.id !== step.id && firstSubject) subject = `Re: ${firstSubject}`;
        }
        if (!subject) subject = seq.name;
        const body = render(c.body);
        if (!body.trim()) return { skip: 'Пустой текст письма' };
        const config: Record<string, any> = { to: email, subject, textBody: body };
        if (c.accountId) config.accountId = String(c.accountId);
        return {
          action: { type: 'send_email', config },
          summary: `${email} · ${subject}`,
          // письмо с ящика по умолчанию не попадает в почту CRM — фиксируем факт в карточке лида
          note: c.accountId ? undefined : `Кому: ${email}\nТема: ${subject}\n\n${body}`,
        };
      }
      case 'whatsapp': {
        if (!phone) return { skip: 'У лида нет телефона' };
        if (!c.integrationConnectionId) return { skip: 'Не выбрано подключение WhatsApp' };
        const config: Record<string, any> = { integrationConnectionId: String(c.integrationConnectionId), to: phone };
        if (String(c.templateName || '').trim()) {
          config.templateName = String(c.templateName).trim();
          config.templateLanguage = c.templateLanguage || 'auto';
          config.templateParams = (Array.isArray(c.templateParams) ? c.templateParams : String(c.templateParams || '').split('\n')).map(render);
        } else {
          const text = render(c.text);
          if (!text.trim()) return { skip: 'Пустой текст сообщения' };
          config.text = text;
        }
        return { action: { type: 'send_whatsapp', config }, summary: phone };
      }
      case 'sms': {
        if (!phone) return { skip: 'У лида нет телефона' };
        const text = render(c.text);
        if (!text.trim()) return { skip: 'Пустой текст SMS' };
        return { action: { type: 'send_sms', config: { to: phone, text } }, summary: phone, note: text };
      }
      case 'telegram': {
        const tg = await this.findTelegramContact(e.tenantId, lead, c.botId ? String(c.botId) : null);
        if (!tg) return { skip: 'Лид не писал в Telegram-бота — написать первым нельзя' };
        const botId = String(c.botId || tg.botId || '');
        if (!botId) return { skip: 'Не выбран Telegram-бот' };
        const text = render(c.text);
        if (!text.trim()) return { skip: 'Пустой текст сообщения' };
        return {
          action: { type: 'send_telegram', config: { botId, telegramUserId: tg.telegramUserId, text } },
          summary: tg.telegramUsername ? `@${tg.telegramUsername}` : tg.telegramUserId,
        };
      }
      default:
        return { skip: `Неизвестный тип шага: ${step.type}` };
    }
  }

  private async findTelegramContact(tenantId: string, lead: Lead, botId: string | null): Promise<TelegramContact | null> {
    const ors: any[] = [{ tenantId, leadId: lead.id, ...(botId ? { botId } : {}) }];
    if (lead.contactId) ors.push({ tenantId, contactId: lead.contactId, ...(botId ? { botId } : {}) });
    const found = await this.tgContactRepo.find({ where: ors, order: { updatedAt: 'DESC' }, take: 1 });
    const c = found[0];
    return c && c.status !== 'blocked' ? c : null;
  }

  private async openTask(e: SequenceEnrollment, seq: Sequence, step: SequenceStep, lead: Lead) {
    this.pushHistory(e, step, 'task_open');
    e.status = 'waiting_task';
    e.nextRunAt = null;
    e.attempts = 0;
    const title = String(step.config?.title || 'Задача по цепочке').trim();
    const who = lead.name?.trim() || lead.email || lead.phone || 'лид';
    await this.notifyAssignees(e.tenantId, lead, `Цепочка «${seq.name}»: ${title}`, who, {
      type: 'sequence.task',
      leadId: lead.id,
      enrollmentId: e.id,
      link: `/automations/sequences?tab=tasks`,
    }, e.enrolledBy);
  }

  /** Следующий шаг или завершение. base — момент, от которого считается пауза следующего шага. */
  private async advance(e: SequenceEnrollment, seq: Sequence, base: Date, lead?: Lead | null) {
    e.currentStep += 1;
    e.attempts = 0;
    const next = seq.steps[e.currentStep];
    if (!next) {
      const l = lead ?? (await this.leadRepo.findOne({ where: { id: e.leadId, tenantId: e.tenantId } }));
      await this.complete(e, seq, l);
      return;
    }
    e.status = 'active';
    e.nextRunAt = computeStepDueAt(base, next.delayDays, next.delayHours, this.windowOf(seq));
  }

  private async complete(e: SequenceEnrollment, seq: Sequence, lead: Lead | null) {
    this.finish(e, 'completed', null);
    if (lead) void this.fireEvent(TriggerEvent.SEQUENCE_COMPLETED, e, seq, lead, {});
  }

  private finish(e: SequenceEnrollment, status: EnrollmentStatus, reason: string | null, by: string | null = null) {
    e.status = status;
    e.stopReason = reason;
    e.nextRunAt = null;
    e.lockedUntil = null;
    e.finishedAt = new Date();
    if (status === 'stopped' && reason) {
      e.history = [
        ...(e.history || []),
        { step: e.currentStep, stepId: '', type: 'stop', status: 'stopped', at: new Date().toISOString(), detail: reason, by },
      ];
    }
  }

  private async stopLive(
    tenantId: string,
    where: { leadIds: string[] },
    reason: 'replied' | 'won' | 'lost',
    applies: (s: Sequence) => boolean | undefined,
    channel?: string,
  ) {
    const live = await this.enrollmentRepo.find({
      where: { tenantId, leadId: In(where.leadIds), status: In(LIVE_ENROLLMENT_STATUSES) },
    });
    if (!live.length) return;
    const seqs = await this.sequenceRepo.find({ where: { tenantId, id: In([...new Set(live.map((e) => e.sequenceId))]) } });
    for (const e of live) {
      const seq = seqs.find((s) => s.id === e.sequenceId);
      if (!seq || !applies(seq)) continue;
      if (reason === 'replied') {
        // ответ засчитываем последнему отправленному шагу — так видно, какое касание «сработало»
        const lastSent = [...(e.history || [])].reverse().find((h) => h.status === 'sent');
        e.history = [
          ...(e.history || []),
          {
            step: lastSent?.step ?? e.currentStep,
            stepId: lastSent?.stepId ?? '',
            type: lastSent?.type ?? 'reply',
            status: 'replied',
            at: new Date().toISOString(),
            detail: channel || null,
          },
        ];
        this.finish(e, 'replied', channel ? `reply:${channel}` : 'reply');
      } else {
        this.finish(e, 'stopped', reason);
      }
      await this.enrollmentRepo.save(e);
      if (reason === 'replied') {
        const lead = await this.leadRepo.findOne({ where: { id: e.leadId, tenantId } });
        if (!lead) continue;
        void this.fireEvent(TriggerEvent.SEQUENCE_REPLIED, e, seq, lead, { reply_channel: channel || '' });
        if (this.settingsOf(seq).notifyOnReply) {
          await this.notifyAssignees(tenantId, lead, `Клиент ответил · цепочка «${seq.name}»`, lead.name?.trim() || lead.email || lead.phone || 'Лид', {
            type: 'sequence.replied',
            leadId: lead.id,
            link: `/leads/${lead.id}`,
          }, e.enrolledBy).catch(() => undefined);
        }
      }
    }
  }

  private async fireEvent(event: TriggerEvent, e: SequenceEnrollment, seq: Sequence, lead: Lead, extra: Record<string, any>) {
    try {
      await this.automations.triggerAutomation(e.tenantId, event, {
        entityType: 'lead',
        entityId: lead.id,
        leadId: lead.id,
        lead,
        sequence: { id: seq.id, name: seq.name },
        sequence_name: seq.name,
        enrollment: { id: e.id, status: e.status, stopReason: e.stopReason },
        ...extra,
      });
    } catch (err: any) {
      this.logger.warn(`sequence event ${event} failed: ${err?.message || err}`);
    }
  }

  private async notifyAssignees(
    tenantId: string,
    lead: Lead,
    title: string,
    body: string,
    meta: Record<string, any>,
    fallbackStaffId?: string | null,
  ) {
    let staffIds = [...new Set([lead.assignedUserId, ...(lead.assignedUserIds || [])].filter(Boolean) as string[])];
    // нет ответственного — тому, кто добавил лида в цепочку; иначе никому (resolve без списка = весь штат, это спам)
    if (!staffIds.length && fallbackStaffId) staffIds = [fallbackStaffId];
    if (!staffIds.length) return;
    const userIds = await this.staffUsers
      .resolveNotificationUserIdsForTenant(tenantId, staffIds)
      .catch(() => [] as string[]);
    if (userIds.length) await this.notifications.create(tenantId, userIds, title, body, meta);
  }

  private async writeSentNote(e: SequenceEnrollment, seq: Sequence, step: SequenceStep, content: string) {
    const kind: Record<SequenceStepType, string> = { email: 'Email', whatsapp: 'WhatsApp', sms: 'SMS', telegram: 'Telegram', task: 'Задача' };
    await this.notes
      .create(
        e.tenantId,
        {
          entityType: EntityType.LEAD,
          entityId: e.leadId,
          title: `Цепочка «${seq.name}» · шаг ${e.currentStep + 1} · ${kind[step.type]}`,
          content: content.slice(0, 10000),
          type: NoteType.NOTE,
          metadata: { channel: 'sequence', sequenceId: seq.id, enrollmentId: e.id, step: e.currentStep },
        } as any,
        undefined,
        'Цепочки',
      )
      .catch(() => undefined);
  }

  private async buildContext(tenantId: string, lead: Lead, seq: Sequence, e: SequenceEnrollment) {
    const contact = lead.contactId ? await this.contactRepo.findOne({ where: { id: lead.contactId, tenantId } }) : null;
    const company = lead.companyId ? await this.companyRepo.findOne({ where: { id: lead.companyId, tenantId } }) : null;
    const fullName = (contact?.firstName || contact?.lastName)
      ? [contact?.firstName, contact?.lastName].filter(Boolean).join(' ')
      : String(lead.name || '').trim();
    const firstName = contact?.firstName?.trim() || fullName.split(/\s+/)[0] || '';
    return {
      tenantId,
      entityType: 'lead',
      entityId: lead.id,
      leadId: lead.id,
      contactId: contact?.id,
      companyId: company?.id,
      lead,
      contact,
      company,
      sequence: { id: seq.id, name: seq.name },
      enrollmentId: e.id,
      // короткие токены для писем: {{first_name}}, {{name}}, {{company_name}}, {{manager_name}}
      name: fullName,
      first_name: firstName,
      company_name: company?.name || '',
      manager_name: lead.assignedTo || '',
      email: lead.email || contact?.email || '',
      phone: lead.phone || contact?.phone || '',
    };
  }

  // ════════════════════════════════════════════════════════════════════
  //  Вспомогательное
  // ════════════════════════════════════════════════════════════════════

  private pushHistory(e: SequenceEnrollment, step: SequenceStep, status: string, detail: string | null = null) {
    e.history = [
      ...(e.history || []),
      { step: e.currentStep, stepId: step.id, type: step.type, status, at: new Date().toISOString(), detail } as EnrollmentHistoryEntry,
    ];
  }

  private async getEnrollment(tenantId: string, id: string) {
    const e = await this.enrollmentRepo.findOne({ where: { id, tenantId } });
    if (!e) throw new NotFoundException('Запись не найдена');
    return e;
  }

  private async unlock(e: SequenceEnrollment) {
    await this.enrollmentRepo.update({ id: e.id }, { lockedUntil: null });
  }

  private async saveUnlocked(e: SequenceEnrollment) {
    e.lockedUntil = null;
    await this.enrollmentRepo.save(e);
  }

  private settingsOf(seq: Sequence): Required<Omit<SequenceSettings, 'timezone'>> & { timezone: string | null } {
    const s = seq.settings || {};
    return {
      timezone: s.timezone || null,
      sendDays: Array.isArray(s.sendDays) ? s.sendDays : DEFAULT_SETTINGS.sendDays,
      sendFrom: s.sendFrom || DEFAULT_SETTINGS.sendFrom,
      sendTo: s.sendTo || DEFAULT_SETTINGS.sendTo,
      stopOnReply: s.stopOnReply !== false,
      stopOnOutcome: s.stopOnOutcome !== false,
      allowReenroll: s.allowReenroll === true,
      notifyOnReply: s.notifyOnReply !== false,
    };
  }

  private windowOf(seq: Sequence): SendWindow {
    const s = this.settingsOf(seq);
    return { timezone: s.timezone, sendDays: s.sendDays, sendFrom: s.sendFrom, sendTo: s.sendTo };
  }

  private normalizeSettings(input: SequenceSettings | undefined, fallbackTz?: string | null): SequenceSettings {
    const s = input || {};
    const hm = (v: unknown, d: string) => (/^([01]?\d|2[0-4]):[0-5]\d$/.test(String(v || '')) ? String(v) : d);
    const tzRaw = String(s.timezone || fallbackTz || '').trim();
    const days = Array.isArray(s.sendDays)
      ? [...new Set(s.sendDays.map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))].sort()
      : DEFAULT_SETTINGS.sendDays;
    const sendFrom = hm(s.sendFrom, DEFAULT_SETTINGS.sendFrom);
    const sendTo = hm(s.sendTo, DEFAULT_SETTINGS.sendTo);
    if (sendFrom >= sendTo && sendTo !== '24:00') {
      throw new BadRequestException('Окно отправки: время «с» должно быть раньше времени «до»');
    }
    return {
      timezone: tzRaw && isValidTimezone(tzRaw) ? tzRaw : 'UTC',
      sendDays: days.length ? days : DEFAULT_SETTINGS.sendDays,
      sendFrom,
      sendTo,
      stopOnReply: s.stopOnReply !== false,
      stopOnOutcome: s.stopOnOutcome !== false,
      allowReenroll: s.allowReenroll === true,
      notifyOnReply: s.notifyOnReply !== false,
    };
  }

  private normalizeSteps(raw: Array<Partial<SequenceStep>>): SequenceStep[] {
    if (!Array.isArray(raw)) throw new BadRequestException('steps должен быть массивом');
    if (raw.length > 30) throw new BadRequestException('Не больше 30 шагов в цепочке');
    const seen = new Set<string>();
    return raw.map((s, i) => {
      const type = String(s?.type || '') as SequenceStepType;
      if (!SEQUENCE_STEP_TYPES.includes(type)) throw new BadRequestException(`Шаг ${i + 1}: неизвестный тип «${type}»`);
      let id = String(s?.id || '').trim();
      if (!id || seen.has(id) || id.length > 64) id = randomUUID();
      seen.add(id);
      const delayDays = Math.min(365, Math.max(0, Math.floor(Number(s?.delayDays) || 0)));
      const delayHours = Math.min(23, Math.max(0, Math.floor(Number(s?.delayHours) || 0)));
      const config = s?.config && typeof s.config === 'object' && !Array.isArray(s.config) ? { ...s.config } : {};
      return { id, type, delayDays, delayHours, config };
    });
  }

  /**
   * Шаги переставили/удалили, а лиды уже идут по цепочке: держим их на том же шаге по его id.
   * Если текущий шаг удалён — лид переходит к шагу, который теперь стоит на его месте.
   */
  private async remapLiveEnrollments(seq: Sequence, next: SequenceStep[]) {
    const live = await this.enrollmentRepo.find({ where: { sequenceId: seq.id, status: In(LIVE_ENROLLMENT_STATUSES) } });
    for (const e of live) {
      const curId = seq.steps[e.currentStep]?.id;
      const idx = curId ? next.findIndex((s) => s.id === curId) : -1;
      const target = idx >= 0 ? idx : Math.min(e.currentStep, next.length);
      // ручной шаг удалили — лид больше не ждёт задачу, идёт дальше по расписанию
      if (e.status === 'waiting_task' && (idx < 0 || next[idx]?.type !== 'task')) {
        e.status = 'active';
        e.nextRunAt = nextAllowedTime(new Date(), this.windowOf(seq));
      }
      e.currentStep = target;
      await this.enrollmentRepo.save(e);
    }
  }

  private countsFor(rows: Array<{ status: string; count: string | number }>) {
    const c = { total: 0, active: 0, waiting_task: 0, paused: 0, replied: 0, completed: 0, stopped: 0 };
    for (const r of rows) {
      const n = Number(r.count) || 0;
      c.total += n;
      if (r.status in c) (c as any)[r.status] += n;
    }
    return c;
  }

  private extractEmail(v: string): string | null {
    const m = /[^\s<>"']+@[^\s<>"']+/.exec(v);
    return m ? m[0].toLowerCase() : null;
  }
}
