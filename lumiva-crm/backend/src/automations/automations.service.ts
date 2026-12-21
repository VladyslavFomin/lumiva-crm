// src/automations/automations.service.ts
const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

import { CrmDictionariesService } from '../crm-dictionaries/crm-dictionaries.service';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Inject,
  forwardRef,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ModuleRef } from '@nestjs/core';
import { Repository, LessThan, LessThanOrEqual, Not, In } from 'typeorm';
import axios from 'axios';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { Automation, TriggerEvent, ActionType } from './automation.entity';
import { AutomationExecution } from './automation-execution.entity';
import { Lead } from '../leads/lead.entity';
import { Contact } from '../contacts/contact.entity';
import { Company } from '../companies/company.entity';
import { CompanyTask } from '../companies/company-task.entity';
import { Project } from '../projects/project.entity';
import { Sale } from '../sales/sale.entity';
import { CreateAutomationDto } from './dto/create-automation.dto';
import { UpdateAutomationDto } from './dto/update-automation.dto';
import { EmailService } from '../email/email.service';
import { TelegramCrmService } from '../telegram-crm/telegram-crm.service';
import { NotesService } from '../notes/notes.service';
import { EntityType as NoteEntityType } from '../notes/dto/create-note.dto';
import { ReportsService } from './reports.service';
import { CompaniesService } from '../companies/companies.service';
import { IntegrationsService } from '../integrations/integrations.service';
import { MarketingService } from '../marketing/marketing.service';
import type { RunAutomationNowDto } from './dto/run-automation-now.dto';
import { CustomObjectsService } from '../custom-objects/custom-objects.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SmsService } from '../sms/sms.service';
import { JiraApiService } from '../integrations/jira/jira-api.service';
import { JiraLinkService } from '../integrations/jira/jira-link.service';
import { StaffUsersService } from '../staff/staff-users.service';

/**
 * «Связки» модулей (Настройки → «Настройка CRM» → Связки) — готовые автоматизации «событие → действие».
 * Условия по смыслу статуса (newStatusOutcome), а не по названию: свои «выиграно» компании тоже работают.
 */
const WON = { field: 'newStatusOutcome', operator: 'equals', value: 'won' };
export const LINK_PRESETS: Array<{
  key: string;
  needs?: 'deals' | 'media';
  trigger: TriggerEvent;
  conditions: Array<{ field: string; operator: string; value?: any }>;
  actions: Array<{ type: string; config: Record<string, any> }>;
  name: { ru: string; en: string; tr: string };
}> = [
  {
    key: 'lead_won_create_deal',
    needs: 'deals',
    trigger: TriggerEvent.LEAD_STATUS_CHANGED,
    conditions: [WON],
    actions: [{ type: 'create_deal', config: {} }],
    name: { ru: 'Связка: лид выигран → сделка', en: 'Link: lead won → deal', tr: 'Bağlantı: kayıt kazanıldı → anlaşma' },
  },
  {
    key: 'lead_won_create_project',
    trigger: TriggerEvent.LEAD_STATUS_CHANGED,
    conditions: [WON],
    actions: [{ type: 'create_project', config: {} }],
    name: { ru: 'Связка: лид выигран → проект', en: 'Link: lead won → project', tr: 'Bağlantı: kayıt kazanıldı → proje' },
  },
  {
    key: 'lead_won_create_sale',
    trigger: TriggerEvent.LEAD_STATUS_CHANGED,
    conditions: [WON],
    actions: [{ type: 'create_sale', config: {} }],
    name: { ru: 'Связка: лид выигран → продажа', en: 'Link: lead won → sale', tr: 'Bağlantı: kayıt kazanıldı → satış' },
  },
  {
    key: 'deal_won_create_sale',
    needs: 'deals',
    trigger: TriggerEvent.PROJECT_STATUS_CHANGED,
    conditions: [{ field: 'entityKind', operator: 'equals', value: 'deal' }, WON],
    actions: [{ type: 'create_sale', config: {} }],
    name: { ru: 'Связка: сделка выиграна → продажа', en: 'Link: deal won → sale', tr: 'Bağlantı: anlaşma kazanıldı → satış' },
  },
  {
    key: 'deal_won_create_project',
    needs: 'deals',
    trigger: TriggerEvent.PROJECT_STATUS_CHANGED,
    conditions: [{ field: 'entityKind', operator: 'equals', value: 'deal' }, WON],
    actions: [{ type: 'create_project', config: {} }],
    name: { ru: 'Связка: сделка выиграна → проект', en: 'Link: deal won → project', tr: 'Bağlantı: anlaşma kazanıldı → proje' },
  },
  {
    key: 'project_created_media_folder',
    needs: 'media',
    trigger: TriggerEvent.PROJECT_CREATED,
    conditions: [{ field: 'entityKind', operator: 'equals', value: 'project' }],
    actions: [{ type: 'create_media_folder', config: {} }],
    name: { ru: 'Связка: новый проект → папка в Медиа', en: 'Link: new project → Media folder', tr: 'Bağlantı: yeni proje → Medya klasörü' },
  },
];

@Injectable()
export class AutomationsService {
  private readonly logger = new Logger(AutomationsService.name);
  private scheduleRunning = false;
  private staleCheckRunning = false;
  // cooldown/maxExecutions читаются в начале triggerAutomation, но пишутся обратно только в
  // конце runActionsFrom — два события для одной автоматизации, случившиеся близко друг к
  // другу (например, две записи созданы одна за другой в цикле импорта), оба проходят
  // проверку по ещё не обновлённым счётчикам, и лимит/кулдаун можно превысить на один лишний
  // запуск. Полноценная БД-блокировка держала бы строку на весь run (может включать email/AI-
  // вызовы) — вместо этого сериализуем по automation.id в памяти: для однопроцессного деплоя
  // (как этот) этого достаточно, чтобы второе событие увидело уже обновлённые счётчики первого
  // до своей собственной проверки, а не до, а после — то есть корректно.
  private readonly automationRunLocks = new Map<string, Promise<void>>();

  private runExclusive(key: string, fn: () => Promise<void>): Promise<void> {
    const prior = this.automationRunLocks.get(key) || Promise.resolve();
    const run = prior.then(fn, fn);
    this.automationRunLocks.set(key, run);
    run.finally(() => {
      if (this.automationRunLocks.get(key) === run) this.automationRunLocks.delete(key);
    });
    return run;
  }
  constructor(
    private readonly crmDictionaries: CrmDictionariesService,
    // Лениво (AiEmployeesModule сам зависит от модулей, импортирующих AutomationsModule — прямой DI дал бы цикл)
    private readonly moduleRef: ModuleRef,
    @InjectRepository(Automation)
    private readonly automationRepo: Repository<Automation>,
    @InjectRepository(AutomationExecution)
    private readonly executionRepo: Repository<AutomationExecution>,
    @InjectRepository(Lead)
    private readonly leadRepo: Repository<Lead>,
    @InjectRepository(Contact)
    private readonly contactRepo: Repository<Contact>,
    @InjectRepository(Company)
    private readonly companyRepo: Repository<Company>,
    @InjectRepository(Project)
    private readonly projectRepo: Repository<Project>,
    @InjectRepository(CompanyTask)
    private readonly companyTaskRepo: Repository<CompanyTask>,
    @InjectRepository(Sale)
    private readonly saleRepo: Repository<Sale>,
    @Inject(forwardRef(() => EmailService))
    private readonly emailService: EmailService,
    @Inject(forwardRef(() => TelegramCrmService))
    private readonly telegramCrmService: TelegramCrmService,
    @Inject(forwardRef(() => NotesService))
    private readonly notesService: NotesService,
    @Inject(forwardRef(() => CompaniesService))
    private readonly companiesService: CompaniesService,
    private readonly reportsService: ReportsService,
    private readonly integrationsService: IntegrationsService,
    private readonly marketingService: MarketingService,
    @Inject(forwardRef(() => CustomObjectsService))
    private readonly customObjectsService: CustomObjectsService,
    private readonly notificationsService: NotificationsService,
    private readonly staffUsersService: StaffUsersService,
    private readonly smsService: SmsService,
    private readonly jiraApi: JiraApiService,
    private readonly jiraLink: JiraLinkService,
  ) {}

  /**
   * Email-адреса активных владельцев/менеджеров тенанта — общий резолвер для триггеров других
   * модулей (бронирования, отели), которым нужно передать `adminEmails` в triggerData, чтобы
   * `send_email` action с `to: "{{adminEmails}}"` просто работал, без своего запроса в каждом
   * вызывающем сервисе.
   */
  async resolveAdminEmails(tenantId: string): Promise<string[]> {
    const staff = await this.staffUsersService.listForTenant(tenantId);
    return staff
      .filter((s: any) => s.isActive && (s.role === 'owner' || s.role === 'manager'))
      .map((s: any) => s.email)
      .filter((e: unknown): e is string => Boolean(e));
  }

  /**
   * Создаёт автоматизацию "Новая бронь → уведомить сотрудников" при заведении тенанта —
   * замена старого хардкодного notifyOwnersAndManagers() из ReservationsService.create().
   * Видна и редактируема в разделе Автоматизации, в отличие от прежнего скрытого поведения.
   */
  async seedDefaultBookingAutomation(tenantId: string): Promise<void> {
    const automation = this.automationRepo.create({
      tenantId,
      name: 'Новая бронь — уведомить сотрудников',
      description: 'Отправляет внутреннее уведомление сотрудникам при создании новой брони. Можно изменить получателей, текст или добавить email/Telegram.',
      triggerEvent: TriggerEvent.BOOKING_RESERVATION_CREATED,
      conditions: null,
      actions: [
        {
          type: ActionType.SEND_NOTIFICATION,
          config: {
            title: 'Новая бронь',
            body: '{{client_name}} — {{date}} {{time}}, {{service}}',
          },
        },
      ],
      isActive: true,
      maxExecutions: null,
      cooldownSeconds: null,
      meta: null,
      executionCount: 0,
      errorCount: 0,
    });
    await this.automationRepo.save(automation);
  }

  /**
   * Получить все автоматизации тенанта
   */
  async findAll(tenantId: string, isActive?: boolean): Promise<Automation[]> {
    const where: any = { tenantId };
    if (isActive !== undefined) {
      where.isActive = isActive;
    }

    return this.automationRepo.find({
      where,
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * Получить одну автоматизацию
   */
  async findOne(tenantId: string, id: string): Promise<Automation> {
    const automation = await this.automationRepo.findOne({
      where: { id, tenantId },
    });

    if (!automation) {
      throw new NotFoundException('Automation not found');
    }

    this.logger.debug(`Loading automation: ${automation.id}`);

    return automation;
  }

  /**
   * Создать автоматизацию
   */
  /* ===================== «Связки» (готовые автоматизации) ===================== */

  /** Список связок и их состояние у компании. Каждая — обычная автоматизация с meta.linkPreset. */
  async getLinkPresets(tenantId: string) {
    const rows = await this.automationRepo.find({ where: { tenantId } });
    return LINK_PRESETS.map((p) => {
      const a = rows.find((r) => (r.meta as any)?.linkPreset === p.key) || null;
      const dealAction = (a?.actions as any[] | undefined)?.find((x) => x?.type === 'create_deal');
      return {
        key: p.key,
        needs: p.needs ?? null,
        enabled: !!a?.isActive,
        automationId: a?.id ?? null,
        lastError: a?.lastError ?? null,
        // «лид выигран → сделка»: в какую воронку (null — основная)
        ...(p.actions.some((x) => x.type === 'create_deal') ? { pipelineId: dealAction?.config?.pipelineId ?? null } : {}),
      };
    });
  }

  /** Включить/выключить связку: первый раз создаёт автоматизацию, дальше — только переключает её. */
  async setLinkPreset(tenantId: string, key: string, enabled: boolean, opts: { pipelineId?: string | null } = {}) {
    const preset = LINK_PRESETS.find((p) => p.key === key);
    if (!preset) throw new NotFoundException('Unknown link preset');
    // воронка для «лид выигран → сделка»: только своя воронка компании
    let pipelineId: string | null | undefined = undefined;
    if (opts.pipelineId !== undefined && preset.actions.some((x) => x.type === 'create_deal')) {
      pipelineId = opts.pipelineId && opts.pipelineId !== 'main' ? String(opts.pipelineId) : null;
      if (pipelineId) {
        const { DealPipelinesService } = await import('../projects/deal-pipelines.service.js');
        await this.moduleRef.get(DealPipelinesService, { strict: false }).statusKindFor(tenantId, pipelineId);
      }
    }
    const withPipeline = (actions: any[]) =>
      pipelineId === undefined ? actions : actions.map((x) => (x?.type === 'create_deal' ? { ...x, config: { ...(x.config || {}), pipelineId } } : x));
    const rows = await this.automationRepo.find({ where: { tenantId } });
    let a = rows.find((r) => (r.meta as any)?.linkPreset === key) || null;
    if (a) {
      a.isActive = !!enabled;
      a.actions = withPipeline(a.actions as any[]) as any;
      await this.automationRepo.save(a);
    } else if (enabled) {
      const t = await this.automationRepo.manager.query(`SELECT "uiLanguage" FROM tenants WHERE id = $1`, [tenantId]);
      const lang = String(t?.[0]?.uiLanguage || 'ru').slice(0, 2) as 'ru' | 'en' | 'tr';
      a = await this.automationRepo.save(
        this.automationRepo.create({
          tenantId,
          name: preset.name[lang] || preset.name.ru,
          description: null,
          triggerEvent: preset.trigger,
          conditions: preset.conditions,
          actions: withPipeline(preset.actions as any[]) as any,
          isActive: true,
          maxExecutions: null,
          cooldownSeconds: null,
          meta: { linkPreset: key },
          executionCount: 0,
          errorCount: 0,
        }),
      );
    }
    return (await this.getLinkPresets(tenantId)).find((p) => p.key === key);
  }

  async create(
    tenantId: string,
    dto: CreateAutomationDto,
  ): Promise<Automation> {
    this.logger.debug(`Creating automation with ${dto.actions?.length ?? 0} actions`);
    
    // Преобразуем ActionDto[] в формат entity, гарантируя что config всегда объект
    const actions = dto.actions.map(action => ({
      type: action.type,
      config: action.config || {},
    }));
    
    const automation = this.automationRepo.create({
      tenantId,
      name: dto.name,
      description: dto.description || null,
      triggerEvent: dto.triggerEvent,
      conditions: dto.conditions || null,
      actions: actions,
      isActive: dto.isActive !== undefined ? dto.isActive : true,
      maxExecutions: dto.maxExecutions || null,
      cooldownSeconds: dto.cooldownSeconds || null,
      meta: dto.meta !== undefined ? dto.meta : null,
      executionCount: 0,
      errorCount: 0,
    });

    const saved = await this.automationRepo.save(automation);
    this.logger.debug(`Created automation ${saved.id}`);
    return saved;
  }

  /**
   * Обновить автоматизацию
   */
  async update(
    tenantId: string,
    id: string,
    dto: UpdateAutomationDto,
  ): Promise<Automation> {
    const automation = await this.findOne(tenantId, id);

    if (dto.name !== undefined) automation.name = dto.name;
    if (dto.description !== undefined) automation.description = dto.description || null;
    if (dto.triggerEvent !== undefined) automation.triggerEvent = dto.triggerEvent;
    if (dto.conditions !== undefined) automation.conditions = dto.conditions || null;
    if (dto.actions !== undefined) {
      this.logger.debug(`Updating actions for automation ${id}`);
      // Преобразуем ActionDto[] в формат entity, гарантируя что config всегда объект
      automation.actions = dto.actions.map(action => ({
        type: action.type,
        config: action.config || {},
      }));
    }
    if (dto.isActive !== undefined) automation.isActive = dto.isActive;
    if (dto.maxExecutions !== undefined) automation.maxExecutions = dto.maxExecutions || null;
    if (dto.cooldownSeconds !== undefined) automation.cooldownSeconds = dto.cooldownSeconds || null;
    if (dto.meta !== undefined) automation.meta = dto.meta;

    const saved = await this.automationRepo.save(automation);
    this.logger.debug(`Saved automation ${saved.id}`);
    return saved;
  }

  /**
   * Удалить автоматизацию
   */
  async delete(tenantId: string, id: string): Promise<void> {
    const automation = await this.findOne(tenantId, id);
    await this.automationRepo.remove(automation);
  }

  /**
   * Ручной запуск сценария (без ожидания cron / события).
   * Условия IF не проверяются — пользователь явно запросил выполнение.
   */
  async runNow(
    tenantId: string,
    automationId: string,
    dto?: RunAutomationNowDto,
  ): Promise<{ success: boolean; errorMessage?: string | null }> {
    const automation = await this.findOne(tenantId, automationId);
    const event = automation.triggerEvent as TriggerEvent;
    let triggerData: Record<string, unknown>;
    if (event === TriggerEvent.REPORT_SCHEDULED) {
      triggerData = {
        entityType: 'report',
        entityId: automation.id,
        report: true,
        manualRun: true,
        tenantId: automation.tenantId,
      };
    } else if (event === TriggerEvent.SCHEDULED) {
      triggerData = {
        entityType: 'scheduled',
        entityId: automation.id,
        scheduled: true,
        manualRun: true,
        tenantId: automation.tenantId,
      };
    } else {
      triggerData = {
        manualRun: true,
        tenantId: automation.tenantId,
        entityType: 'manual',
        entityId: automation.id,
      };
    }
    const rangeOv = this.resolveRunNowDateRange(dto);
    if (rangeOv) {
      triggerData.reportRangeOverride = rangeOv;
    }
    const execution = await this.executeAutomation(automation, event, triggerData);
    return {
      success: execution.status !== 'error',
      errorMessage: execution.status === 'error' ? execution.errorMessage ?? undefined : undefined,
    };
  }

  private resolveRunNowDateRange(
    dto?: RunAutomationNowDto,
  ): { from: string; to: string } | undefined {
    if (!dto) return undefined;
    if (dto.rangePreset && dto.rangePreset !== 'custom') {
      return this.reportsService.datePresetToRangeStrings(dto.rangePreset);
    }
    if (dto.rangePreset === 'custom' || (dto.dateFrom && dto.dateTo)) {
      if (!dto.dateFrom || !dto.dateTo) {
        throw new BadRequestException(
          'Для произвольного периода укажите dateFrom и dateTo в формате YYYY-MM-DD',
        );
      }
      return { from: dto.dateFrom.slice(0, 10), to: dto.dateTo.slice(0, 10) };
    }
    return undefined;
  }

  private resolveSendReportRange(
    config: Record<string, any>,
    frequency: string,
    triggerData: any,
  ): { from: Date; to: Date } {
    const ro = triggerData?.reportRangeOverride;
    if (ro?.from && ro?.to) {
      return this.reportsService.parseInclusiveDateRange(String(ro.from), String(ro.to));
    }
    const cf = config?.reportDateFrom;
    const ct = config?.reportDateTo;
    if (cf && ct) {
      return this.reportsService.parseInclusiveDateRange(String(cf), String(ct));
    }
    return this.reportsService.buildRange(frequency);
  }

  /**
   * Запустить автоматизацию по событию
   */
  async triggerAutomation(
    tenantId: string,
    event: TriggerEvent,
    triggerData: any,
  ): Promise<void> {
    // смысл статуса (выигрыш/проигрыш) — по настройкам компании; на нём держатся условия «Связок»
    triggerData = await this.withStatusOutcomes(tenantId, event, triggerData);

    // ── Telegram CRM notifications for key events ────────────────────────
    void this.dispatchTelegramNotification(tenantId, event, triggerData).catch(() => undefined);

    // ── ИИ-сотрудники: то же событие, что запускает правила ниже, получают подписанные на него ИИ ──
    // Импорт динамический: ai-employees.service транзитивно импортирует этот файл, статический
    // импорт даёт циклическую загрузку модулей и `undefined` в metadata конструкторов (Nest не стартует).
    void (async () => {
      const { AiEmployeesService } = await import('../ai-employees/ai-employees.service.js');
      await this.moduleRef
        .get(AiEmployeesService, { strict: false })
        .handleAutomationEvent(tenantId, event, triggerData);
    })().catch(() => undefined);

    // ── Цепочки касаний: ответ клиента / выигрыш-проигрыш лида останавливают цепочку ──
    // Динамический импорт по той же причине, что и у ИИ-сотрудников: sequences.service импортирует этот файл.
    if (!String(event).startsWith('sequence.')) {
      try {
        const { SequencesService } = await import('../sequences/sequences.service.js');
        await this.moduleRef
          .get(SequencesService, { strict: false })
          .handleAutomationEvent(tenantId, event, triggerData);
      } catch (e: any) {
        this.logger.warn(`sequences.handleAutomationEvent(${event}) failed: ${e?.message || e}`);
      }
    }

    // Находим все активные автоматизации для этого события
    const automations = await this.automationRepo.find({
      where: {
        tenantId,
        triggerEvent: event,
        isActive: true,
      },
    });

    for (const automationStub of automations) {
      await this.runOneGuarded(automationStub.id, event, triggerData);
    }
  }

  /** Источник для «Связок»: лид и/или сделка из события (из данных события или по entityId). */
  private async linkSource(
    tenantId: string,
    data: any,
    entityType: string | null,
    entityId: string | null,
  ): Promise<{ lead: Lead | null; deal: Project | null }> {
    const projectRepo = this.automationRepo.manager.getRepository(Project);
    const leadRepo = this.automationRepo.manager.getRepository(Lead);
    let deal: Project | null = null;
    let lead: Lead | null = null;
    const proj = data?.project?.id
      ? await projectRepo.findOne({ where: { id: String(data.project.id), tenantId } })
      : entityType === 'project' && entityId
        ? await projectRepo.findOne({ where: { id: String(entityId), tenantId } })
        : null;
    if (proj && proj.kind === 'deal') deal = proj;
    const leadId = data?.lead?.id || (entityType === 'lead' ? entityId : null);
    if (leadId) lead = await leadRepo.findOne({ where: { id: String(leadId), tenantId } });
    return { lead, deal };
  }

  /**
   * Добавляет к событию смены статуса newStatusOutcome / oldStatusOutcome ('won' | 'lost' | null) —
   * по статусам компании (свои «выиграно»/«проигрыш» тоже), а у проектов/сделок ещё и entityKind.
   * Условие «Связки» пишется как newStatusOutcome = won, без привязки к названию статуса.
   */
  private async withStatusOutcomes(tenantId: string, event: TriggerEvent, data: any): Promise<any> {
    if (!data || typeof data !== 'object') return data;
    try {
      if (event === TriggerEvent.LEAD_STATUS_CHANGED) {
        const o = await this.crmDictionaries.leadOutcomes(tenantId);
        const of = (s: unknown) => (o.isWon(String(s ?? '')) ? 'won' : o.isLost(String(s ?? '')) ? 'lost' : null);
        return { ...data, newStatusOutcome: of(data.newStatus ?? data.lead?.status), oldStatusOutcome: of(data.oldStatus) };
      }
      if (event === TriggerEvent.PROJECT_STATUS_CHANGED || event === TriggerEvent.PROJECT_CREATED) {
        // сделки — по этапам своей воронки (основная — 'deal', доп. — statusKind воронки)
        let kind = 'project';
        if (data.project?.kind === 'deal') {
          kind = 'deal';
          if (data.project?.pipelineId) {
            const pr = await this.automationRepo.manager.query(`SELECT "statusKind" FROM crm_deal_pipelines WHERE id = $1 AND "tenantId" = $2`, [data.project.pipelineId, tenantId]);
            kind = pr?.[0]?.statusKind || 'deal';
          }
        }
        const of = async (s: unknown) => {
          if (s == null || s === '') return null;
          const rows = await this.automationRepo.manager.query(
            `SELECT outcome FROM project_status_definitions WHERE "tenantId" = $1 AND kind = $2 AND value = $3 LIMIT 1`,
            [tenantId, kind, String(s)],
          );
          return rows?.[0]?.outcome ?? null;
        };
        return {
          ...data,
          entityKind: kind,
          newStatusOutcome: await of(data.newStatus ?? data.project?.status),
          oldStatusOutcome: event === TriggerEvent.PROJECT_STATUS_CHANGED ? await of(data.oldStatus) : null,
        };
      }
    } catch {
      /* без обогащения условия по смыслу просто не сработают */
    }
    return data;
  }

  /**
   * Запуск одной автоматизации (триггеры «по времени» для конкретной записи — путь гостя отеля): те же лимит,
   * кулдаун и условия, что у обычного события. Возвращает выполнение или null, если не запускалась.
   */
  async triggerOne(automationId: string, event: TriggerEvent, triggerData: any): Promise<AutomationExecution | null> {
    return this.runOneGuarded(automationId, event, triggerData);
  }

  private async runOneGuarded(automationId: string, event: TriggerEvent, triggerData: any): Promise<AutomationExecution | null> {
    let out: AutomationExecution | null = null;
    {
      // Лок сериализует, но исходный `automationStub` в этом массиве был прочитан ДО лока —
      // под локом перечитываем строку заново, иначе второй (ожидавший) вызов всё равно
      // проверял бы лимит/кулдаун по устаревшим счётчикам первого.
      await this.runExclusive(automationId, async () => {
        const automation = await this.automationRepo.findOne({ where: { id: automationId } });
        if (!automation || !automation.isActive || automation.triggerEvent !== event) return;

        if (automation.maxExecutions && automation.executionCount >= automation.maxExecutions) {
          return; // Достигнут лимит
        }

        if (automation.cooldownSeconds && automation.lastExecutedAt) {
          const cooldownMs = automation.cooldownSeconds * 1000;
          const timeSinceLastExecution = Date.now() - automation.lastExecutedAt.getTime();
          if (timeSinceLastExecution < cooldownMs) {
            return; // Ещё не прошло время cooldown
          }
        }

        if (automation.conditions && automation.conditions.length > 0) {
          const conditionsMet = this.checkConditions(automation.conditions, triggerData);
          if (!conditionsMet) return;
        }

        out = await this.executeAutomation(automation, event, triggerData);
      });
    }
    return out;
  }

  /**
   * Запуск расписанных отчётов (cron)
   */
  async runScheduledReports(): Promise<void> {
    if (this.scheduleRunning) return;
    this.scheduleRunning = true;
    const automations = await this.automationRepo.find({
      where: {
        triggerEvent: TriggerEvent.REPORT_SCHEDULED,
        isActive: true,
      } as any,
    });

    try {
      for (const automation of automations) {
        const reportAction = automation.actions?.find(
          (action) => action.type === 'send_report',
        );
        if (!reportAction) continue;

        if (!this.shouldRunSchedule(reportAction.config || {}, automation.lastExecutedAt)) {
          continue;
        }

        await this.triggerAutomation(
          automation.tenantId,
          TriggerEvent.REPORT_SCHEDULED,
          {
            entityType: 'report',
            entityId: automation.id,
            report: true,
          },
        );
      }

      const scheduledAutomations = await this.automationRepo.find({
        where: {
          triggerEvent: TriggerEvent.SCHEDULED,
          isActive: true,
        } as any,
      });

      for (const automation of scheduledAutomations) {
        const sched = automation.meta?.schedule;
        if (!sched || typeof sched !== 'object') {
          continue;
        }
        if (!this.shouldRunSchedule(sched, automation.lastExecutedAt)) {
          continue;
        }
        await this.executeAutomation(automation, TriggerEvent.SCHEDULED, {
          entityType: 'scheduled',
          entityId: automation.id,
          tenantId: automation.tenantId,
          scheduled: true,
        });
      }
    } finally {
      this.scheduleRunning = false;
    }
  }

  /**
   * Проверка зависших лидов/сделок (раз в день, см. AutomationsSchedulerService).
   * В отличие от остальных триггеров, которые срабатывают по записи (fire-on-write), это событие
   * по времени — "N дней без изменений" нельзя поймать в момент какой-либо записи, потому что
   * ничего не пишется, пока лид/сделка просто лежит без движения.
   *
   * Находки агрегируются в одно событие на автоматизацию за день (а не по одной сущности), потому
   * что triggerAutomation учитывает cooldownSeconds/maxExecutions самой автоматизации — при десятке
   * зависших лидов отдельные вызовы "съели" бы cooldown на первом же и заглушили остальные.
   */
  async runStaleEntityChecks(): Promise<void> {
    if (this.staleCheckRunning) return;
    this.staleCheckRunning = true;
    try {
      const automations = await this.automationRepo.find({
        where: [
          { triggerEvent: TriggerEvent.LEAD_STALE, isActive: true },
          { triggerEvent: TriggerEvent.SALE_STALE, isActive: true },
        ] as any,
      });

      const today = new Date().toISOString().slice(0, 10);
      for (const automation of automations) {
        if (automation.lastExecutedAt && automation.lastExecutedAt.toISOString().slice(0, 10) === today) {
          continue; // уже отработала сегодня
        }
        const configuredDays = Number((automation.meta as any)?.staleDays);
        const staleDays = configuredDays > 0 ? configuredDays : 14;
        const cutoff = new Date(Date.now() - staleDays * 24 * 60 * 60 * 1000);

        if (automation.triggerEvent === TriggerEvent.LEAD_STALE) {
          const staleLeads = await this.leadRepo.find({
            where: {
              tenantId: automation.tenantId,
              status: Not(In((await this.crmDictionaries.leadOutcomes(automation.tenantId)).closedKeys)),
              updatedAt: LessThan(cutoff),
            } as any,
            order: { updatedAt: 'ASC' },
            take: 200,
          });
          if (!staleLeads.length) continue;
          await this.triggerAutomation(automation.tenantId, TriggerEvent.LEAD_STALE, {
            entityType: 'lead_stale_digest',
            count: staleLeads.length,
            staleDays,
            leads: staleLeads.map((l) => ({ id: l.id, name: l.name, status: l.status, updatedAt: l.updatedAt })),
          });
        } else if (automation.triggerEvent === TriggerEvent.SALE_STALE) {
          const staleSales = await this.saleRepo.find({
            where: {
              tenantId: automation.tenantId,
              status: In(['new', 'pending', 'other']),
              updatedAt: LessThan(cutoff),
            } as any,
            order: { updatedAt: 'ASC' },
            take: 200,
          });
          if (!staleSales.length) continue;
          await this.triggerAutomation(automation.tenantId, TriggerEvent.SALE_STALE, {
            entityType: 'sale_stale_digest',
            count: staleSales.length,
            staleDays,
            sales: staleSales.map((s) => ({ id: s.id, status: s.status, updatedAt: s.updatedAt })),
          });
        }
      }
    } finally {
      this.staleCheckRunning = false;
    }
  }

  private shouldRunSchedule(config: Record<string, any>, lastExecutedAt?: Date | null) {
    const frequency = (config.scheduleFrequency || 'weekly') as string;
    const time = (config.scheduleTime || '09:00') as string;
    const timezone = (config.scheduleTimezone || 'UTC') as string;
    const dayOfWeek = Number(config.scheduleDayOfWeek || 1);
    const dayOfMonth = Number(config.scheduleDayOfMonth || 1);

    const now = new Date();
    const zoned = this.getZonedParts(now, timezone);
    if (!zoned) return false;

    const [hh, mm] = time.split(':').map((v) => Number(v));
    if (zoned.hour !== hh || zoned.minute !== mm) return false;

    if (frequency === 'weekly' && zoned.weekday !== dayOfWeek) return false;
    if (
      frequency === 'monthly' &&
      zoned.day !== dayOfMonth
    ) {
      return false;
    }
    if (frequency === 'quarterly') {
      const quarterStartMonths = [1, 4, 7, 10];
      if (!quarterStartMonths.includes(zoned.month)) return false;
      if (zoned.day !== dayOfMonth) return false;
    }

    if (lastExecutedAt) {
      const lastZoned = this.getZonedParts(lastExecutedAt, timezone);
      if (lastZoned && lastZoned.year === zoned.year && lastZoned.month === zoned.month && lastZoned.day === zoned.day) {
        return false;
      }
    }

    return true;
  }

  private getZonedParts(date: Date, timeZone: string) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        weekday: 'short',
        hour12: false,
      }).formatToParts(date);

      const get = (type: string) => parts.find((p) => p.type === type)?.value;
      const weekdayMap: Record<string, number> = {
        Mon: 1,
        Tue: 2,
        Wed: 3,
        Thu: 4,
        Fri: 5,
        Sat: 6,
        Sun: 7,
      };

      return {
        year: Number(get('year')),
        month: Number(get('month')),
        day: Number(get('day')),
        hour: Number(get('hour')),
        minute: Number(get('minute')),
        weekday: weekdayMap[get('weekday') || 'Mon'] ?? 1,
      };
    } catch {
      return null;
    }
  }

  /** Send Telegram notifications to tenant staff recipients for key CRM events */
  private async dispatchTelegramNotification(tenantId: string, event: TriggerEvent, data: any): Promise<void> {
    const lead = data?.lead;
    const statusLabels: Record<string, string> = {
      new: 'Новый', in_progress: 'В работе', contacted: 'Контакт установлен',
      qualified: 'Квалифицирован', proposal: 'Предложение', negotiation: 'Переговоры',
      won: 'Выиграно', lost: 'Проиграно', closed: 'Закрыт',
    };
    // свои названия статусов компании (Настройки → статусы лидов) важнее встроенных
    const leadStatusDefs = event === TriggerEvent.LEAD_STATUS_CHANGED
      ? (await this.crmDictionaries.leadOutcomes(tenantId).catch(() => null))?.items ?? []
      : [];
    const customLabel = new Map(leadStatusDefs.filter((d) => d.label).map((d) => [d.key, d.label as string]));
    const label = (s: string) => customLabel.get(s) || statusLabels[s] || s;
    const sourceLabels: Record<string, string> = {
      telegram: 'Telegram', website: 'Сайт', instagram: 'Instagram',
      facebook: 'Facebook', manual: 'Вручную', email: 'Email',
    };

    if (event === TriggerEvent.LEAD_CREATED && lead) {
      const src = lead.source ? ` · ${sourceLabels[lead.source] || lead.source}` : '';
      await this.telegramCrmService.notifyTenantRecipients(
        tenantId,
        `🆕 <b>Новый лид</b>${src}\n<b>${escHtml(lead.name || 'Без имени')}</b>` +
        (lead.phone ? `\n📞 ${lead.phone}` : '') +
        (lead.email ? `\n✉️ ${lead.email}` : ''),
      );
    } else if (event === TriggerEvent.LEAD_STATUS_CHANGED && lead) {
      const oldS = label(data?.oldStatus || '');
      const newS = label(data?.newStatus || '');
      await this.telegramCrmService.notifyTenantRecipients(
        tenantId,
        `🔄 <b>${escHtml(lead.name || 'Лид')}</b>\n${oldS} → <b>${newS}</b>`,
      );
    } else if (event === TriggerEvent.LEAD_ASSIGNED && lead) {
      const assignedIds: string[] = data?.newAssignedUserIds || data?.assignedUserIds ||
        (data?.newAssignedUserId ? [data.newAssignedUserId] : []);
      for (const uid of assignedIds) {
        await this.telegramCrmService.notifyStaffUser(
          tenantId, uid,
          `👤 <b>Вам назначен лид</b>\n<b>${escHtml(lead.name || 'Без имени')}</b>` +
          (lead.phone ? `\n📞 ${lead.phone}` : ''),
        );
      }
    }
  }

  /** Уведомляет сотрудников тенанта (in-app + Telegram), что шаг автоматизации ждёт подтверждения */
  private async notifyApprovalPending(automation: Automation, stepIndex: number, actionType: string): Promise<void> {
    const title = 'Требуется подтверждение';
    const body = `Автоматизация «${automation.name}» остановлена на шаге #${stepIndex + 1} (${actionType}) и ждёт вашего решения`;
    try {
      const targetIds = await this.staffUsersService.resolveNotificationUserIdsForTenant(automation.tenantId);
      if (targetIds.length) {
        await this.notificationsService.create(automation.tenantId, targetIds, title, body, {
          type: 'automation.approval_pending',
          link: '/app/automations/pending-approvals',
          automationId: automation.id,
        });
      }
    } catch (err: any) {
      this.logger.warn(`notifyApprovalPending: in-app notification failed: ${err.message}`);
    }
    await this.telegramCrmService.notifyTenantRecipients(
      automation.tenantId,
      `⏸ <b>Требуется подтверждение</b>\nАвтоматизация «${escHtml(automation.name)}»\nШаг #${stepIndex + 1} · ${escHtml(actionType)}`,
    );
  }

  /**
   * Проверить условия
   */
  private checkConditions(
    conditions: Array<{
      field: string;
      operator: string;
      value?: any;
    }>,
    data: any,
  ): boolean {
    return conditions.every((condition) => {
      const fieldValue = this.getFieldValue(data, condition.field);
      return this.evaluateCondition(fieldValue, condition.operator, condition.value);
    });
  }

  /**
   * Получить значение поля из данных (поддержка вложенных полей через точку)
   */
  private getFieldValue(data: any, field: string): any {
    // испорченное условие (старые записи [[]]) не должно ронять запуск
    if (typeof field !== 'string' || !field) return null;
    const parts = field.split('.');
    let value = data;
    for (const part of parts) {
      if (value === null || value === undefined) return null;
      value = value[part];
    }
    return value;
  }

  /**
   * Оценить условие
   */
  private evaluateCondition(
    fieldValue: any,
    operator: string,
    expectedValue: any,
  ): boolean {
    switch (operator) {
      case 'equals':
        return fieldValue === expectedValue;
      case 'not_equals':
        return fieldValue !== expectedValue;
      case 'contains':
        return String(fieldValue || '').includes(String(expectedValue || ''));
      case 'not_contains':
        return !String(fieldValue || '').includes(String(expectedValue || ''));
      case 'greater_than':
        return Number(fieldValue) > Number(expectedValue);
      case 'less_than':
        return Number(fieldValue) < Number(expectedValue);
      case 'greater_or_equal':
        return Number(fieldValue) >= Number(expectedValue);
      case 'less_or_equal':
        return Number(fieldValue) <= Number(expectedValue);
      case 'is_empty':
        return fieldValue === null || fieldValue === undefined || fieldValue === '';
      case 'is_not_empty':
        return fieldValue !== null && fieldValue !== undefined && fieldValue !== '';
      case 'starts_with':
        return String(fieldValue || '').startsWith(String(expectedValue || ''));
      case 'ends_with':
        return String(fieldValue || '').endsWith(String(expectedValue || ''));
      default:
        return false;
    }
  }

  /**
   * Для расписания с привязкой к лиду (meta.contextLeadId) — подмешиваем лид в triggerData,
   * чтобы send_email и шаблоны получали {{lead.*}} и адрес из карточки.
   */
  private async mergeScheduledLeadContext(
    automation: Automation,
    triggerData: any,
  ): Promise<any> {
    const leadId = automation.meta?.contextLeadId as string | undefined;
    if (!leadId || typeof leadId !== 'string') {
      return triggerData;
    }
    const lead = await this.leadRepo.findOne({
      where: { id: leadId, tenantId: automation.tenantId },
    });
    if (!lead) {
      return triggerData;
    }
    return {
      ...triggerData,
      leadId: lead.id,
      entityType: 'lead',
      entityId: lead.id,
      email: lead.email || triggerData.email,
      lead: lead as any,
    };
  }

  /**
   * Выполнить автоматизацию
   */
  private async executeAutomation(
    automation: Automation,
    event: TriggerEvent,
    triggerData: any,
  ): Promise<AutomationExecution> {
    let effectiveTriggerData =
      typeof triggerData === 'object' && triggerData !== null && !Array.isArray(triggerData)
        ? { ...triggerData }
        : { _raw: triggerData };
    if (!effectiveTriggerData.tenantId) {
      effectiveTriggerData.tenantId = automation.tenantId;
    }
    if (!effectiveTriggerData.automationId) {
      effectiveTriggerData.automationId = automation.id;
    }
    if (event === TriggerEvent.SCHEDULED && automation.meta?.contextLeadId) {
      effectiveTriggerData = await this.mergeScheduledLeadContext(
        automation,
        effectiveTriggerData,
      );
    }
    const execution = this.executionRepo.create({
      tenantId: automation.tenantId,
      automationId: automation.id,
      triggerEvent: event,
      triggerData: effectiveTriggerData,
      entityType: effectiveTriggerData?.entityType || null,
      entityId: effectiveTriggerData?.entityId || null,
      status: 'pending',
      actionsExecuted: 0,
    });

    await this.executionRepo.save(execution);

    const ctx: any =
      typeof effectiveTriggerData === 'object' &&
      effectiveTriggerData !== null &&
      !Array.isArray(effectiveTriggerData)
        ? { ...effectiveTriggerData }
        : { _trigger: effectiveTriggerData };

    return this.runActionsFrom(automation, execution, ctx, 0, [], false);
  }

  /**
   * Выполняет действия автоматизации начиная с indexа `startIndex`, продолжая накопленные
   * `priorResults`. Общий путь для первого запуска (startIndex=0, isResume=false) и возобновления
   * после паузы (delay/approval) — `isResume=true` гарантирует, что шаг, на котором стояла пауза,
   * не поставит паузу повторно (иначе возобновление зациклилось бы само на себя).
   */
  private async runActionsFrom(
    automation: Automation,
    execution: AutomationExecution,
    initialCtx: any,
    startIndex: number,
    priorResults: Array<{ action: string; success: boolean; result?: any; error?: string; skipped?: boolean }>,
    isResume: boolean,
  ): Promise<AutomationExecution> {
    const results = [...priorResults];
    let firstError: string | null = results.find((r) => !r.success)?.error || null;
    let ctx = initialCtx;

    for (let i = startIndex; i < automation.actions.length; i++) {
      const action = automation.actions[i];
      const resumingThisStep = isResume && i === startIndex;
      const stepConditions = (action.config as any)?._conditions as
        | Array<{ field: string; operator: string; value?: any }>
        | undefined;

      if (stepConditions?.length && !this.checkConditions(stepConditions, ctx)) {
        results.push({ action: action.type, success: true, skipped: true });
        continue;
      }

      const delayMinutes = Number((action.config as any)?._delayMinutes) || 0;
      if (!resumingThisStep && delayMinutes > 0) {
        execution.status = 'paused_delay';
        execution.pausedAtStep = i;
        execution.resumeAt = new Date(Date.now() + delayMinutes * 60_000);
        execution.ctxSnapshot = ctx;
        execution.executionResult = results;
        await this.executionRepo.save(execution);
        return execution;
      }

      if (!resumingThisStep && (action.config as any)?._requireApproval) {
        execution.status = 'paused_approval';
        execution.pausedAtStep = i;
        execution.resumeAt = null;
        execution.ctxSnapshot = ctx;
        execution.executionResult = results;
        await this.executionRepo.save(execution);
        await this.notifyApprovalPending(automation, i, action.type);
        return execution;
      }

      try {
        const result = await this.executeAction(action, ctx, automation.tenantId);
        results.push({ action: action.type, success: true, result });
        execution.actionsExecuted++;
        ctx = {
          ...ctx,
          lastActionResult: result,
          lastAction: { index: i, type: action.type, result },
        };
      } catch (error: any) {
        const msg = error?.message || String(error);
        results.push({ action: action.type, success: false, error: msg });
        if (!firstError) firstError = msg;
      }
    }

    automation.executionCount++;
    automation.lastExecutedAt = new Date();

    if (firstError) {
      automation.errorCount++;
      automation.lastError = firstError;
      execution.status = 'error';
      execution.errorMessage = firstError;
    } else {
      automation.lastError = null;
      execution.status = 'success';
      execution.errorMessage = null;
    }

    execution.executionResult = results;
    execution.pausedAtStep = null;
    execution.resumeAt = null;
    execution.ctxSnapshot = null;
    await this.automationRepo.save(automation);
    await this.executionRepo.save(execution);
    return execution;
  }

  /** Cron entry point: если процесс упал посреди runActionsFrom (между действиями), запись
   * execution так и остаётся в 'pending' навсегда — ни один код-путь больше её не трогает
   * (в отличие от 'paused_delay'/'paused_approval', у которых есть явный resume). 15 минут —
   * с большим запасом больше любого реального времени выполнения обычной автоматизации. */
  async cleanupStuckPendingExecutions(): Promise<void> {
    const cutoff = new Date(Date.now() - 15 * 60_000);
    await this.executionRepo
      .createQueryBuilder()
      .update(AutomationExecution)
      .set({ status: 'error', errorMessage: 'Execution stuck in pending — process likely crashed mid-run' })
      .where('status = :status AND "createdAt" < :cutoff', { status: 'pending', cutoff })
      .execute();
  }

  /** Cron entry point: resumes `paused_delay` executions whose wait has elapsed. */
  async resumeDueExecutions(): Promise<void> {
    const due = await this.executionRepo.find({
      where: { status: 'paused_delay', resumeAt: LessThanOrEqual(new Date()) } as any,
      take: 200,
    });
    for (const execution of due) {
      const automation = await this.automationRepo.findOne({ where: { id: execution.automationId } });
      if (!automation || !automation.isActive) {
        execution.status = 'error';
        execution.errorMessage = 'Automation was disabled or deleted while this run was paused';
        execution.pausedAtStep = null;
        execution.resumeAt = null;
        await this.executionRepo.save(execution).catch(() => undefined);
        continue;
      }
      await this.runActionsFrom(
        automation,
        execution,
        execution.ctxSnapshot,
        execution.pausedAtStep ?? 0,
        (execution.executionResult as any[]) || [],
        true,
      ).catch((e) => this.logger.error(`resumeDueExecutions(${execution.id}) failed: ${e.message}`));
    }
  }

  async listPendingApprovals(tenantId: string): Promise<AutomationExecution[]> {
    return this.executionRepo
      .createQueryBuilder('e')
      .leftJoinAndSelect('e.automation', 'a')
      .where('e.tenantId = :tenantId', { tenantId })
      .andWhere('e.status = :status', { status: 'paused_approval' })
      .orderBy('e.createdAt', 'DESC')
      .getMany();
  }

  async decideApproval(
    tenantId: string,
    executionId: string,
    staffUserId: string | undefined,
    approve: boolean,
    note?: string,
  ): Promise<AutomationExecution> {
    const execution = await this.executionRepo.findOne({ where: { id: executionId, tenantId } });
    if (!execution) throw new NotFoundException('Execution not found');
    if (execution.status !== 'paused_approval') {
      throw new BadRequestException('This execution is not waiting for approval');
    }

    execution.approvalDecidedBy = staffUserId || null;
    execution.approvalDecidedAt = new Date();
    execution.approvalNote = note || null;

    if (!approve) {
      execution.status = 'rejected';
      execution.pausedAtStep = null;
      execution.resumeAt = null;
      await this.executionRepo.save(execution);
      return execution;
    }

    await this.executionRepo.save(execution);
    const automation = await this.automationRepo.findOne({ where: { id: execution.automationId, tenantId } });
    if (!automation) throw new NotFoundException('Automation not found');
    await this.runActionsFrom(
      automation,
      execution,
      execution.ctxSnapshot,
      execution.pausedAtStep ?? 0,
      (execution.executionResult as any[]) || [],
      true,
    );
    return (await this.executionRepo.findOne({ where: { id: executionId } })) as AutomationExecution;
  }

  /**
   * Выполнить действие
   */
  /** Вариант текста на языке получателя: только непустые поля варианта заменяют основные */
  private withLangVariant(config: Record<string, any>, triggerData: any): Record<string, any> {
    const variants = config?.langVariants;
    const lang = String(triggerData?.recipient_lang || triggerData?.guest_lang || '').slice(0, 2).toLowerCase();
    if (!variants || typeof variants !== 'object' || !lang || !variants[lang]) return config;
    const v = variants[lang] as Record<string, unknown>;
    const out: Record<string, any> = { ...config };
    for (const [k, val] of Object.entries(v)) {
      if (typeof val === 'string' ? val.trim() !== '' : Array.isArray(val) ? val.length > 0 : val !== undefined && val !== null) out[k] = val;
    }
    return out;
  }

  /**
   * Один шаг цепочки касаний (sequences) теми же исполнителями, что и действия автоматизаций:
   * ящики, подключения WhatsApp/SMS, заметки в карточке лида — общие. Бросает ошибку, если отправка не удалась.
   */
  async runSequenceAction(
    tenantId: string,
    action: { type: string; config: Record<string, any> },
    ctx: Record<string, any>,
  ): Promise<any> {
    return this.executeAction(action, { ...ctx, tenantId }, tenantId);
  }

  /** Почта клиента (тенанта) по умолчанию — письма гостям только с его ящика (TenantMailService), не с платформы */
  private async sendViaTenantMailbox(tenantId: string, to: string[], subject: string, textBody?: string, htmlBody?: string) {
    const { TenantMailService } = await import('../mail/tenant-mail.service.js');
    const mail = this.moduleRef.get(TenantMailService, { strict: false });
    const esc = (v: string) => v.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch] as string));
    const html = htmlBody || (textBody ? `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.55;white-space:pre-wrap">${esc(textBody).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</div>` : '');
    const r = await mail.sendOrThrow(tenantId, { to, subject, html, text: textBody });
    return { emailSent: true, via: r.via, from: r.from, to };
  }

  private async executeAction(
    action: { type: string; config: Record<string, any> },
    triggerData: any,
    tenantId: string,
  ): Promise<any> {
    const { type } = action;
    // тексты по языку получателя: config.langVariants[lang] поверх основного текста (язык — {{guest_lang}} / {{recipient_lang}})
    const config = this.withLangVariant(action.config || {}, triggerData);
    const entityId = triggerData.entityId || triggerData.entity?.id || triggerData.contact?.id || triggerData.lead?.id || triggerData.sale?.id;
    const entityType = triggerData.entityType || triggerData.entity?.constructor?.name?.toLowerCase() || 
      (triggerData.contact ? 'contact' : null) ||
      (triggerData.lead ? 'lead' : null) ||
      (triggerData.sale ? 'sale' : null) ||
      (triggerData.company ? 'company' : null) ||
      (triggerData.project ? 'project' : null) ||
      (triggerData.task ? 'task' : null);

    switch (type) {
      case 'trigger_webhook': {
        const { url, method = 'POST', headers = {}, body = {} } = config;
        if (!url) {
          throw new Error('Webhook URL is required');
        }

        try {
          const response = await axios({
            method: method.toUpperCase(),
            url,
            headers: {
              'Content-Type': 'application/json',
              ...headers,
            },
            data: {
              ...body,
              triggerData,
            },
            timeout: 10000,
          });

          return { webhookCalled: true, status: response.status };
        } catch (error: any) {
          throw new Error(`Webhook failed: ${error.message}`);
        }
      }

      case 'send_slack': {
        const { integrationConnectionId, webhookUrl: cfgWebhook, text } = config;
        let webhookUrl = '';
        if (cfgWebhook) {
          webhookUrl = this.interpolateString(String(cfgWebhook), triggerData).trim();
        }
        if (!webhookUrl && integrationConnectionId) {
          webhookUrl =
            (await this.integrationsService.getSlackWebhookUrlForConnection(
              tenantId,
              String(integrationConnectionId),
            )) || '';
        }
        if (!webhookUrl) {
          throw new Error(
            'send_slack: укажите webhookUrl (https://hooks.slack.com/...) или integrationConnectionId подключения Slack',
          );
        }
        const message = this.interpolateString(
          String(text || 'Уведомление из Lumiva CRM'),
          triggerData,
        );
        await this.integrationsService.sendSlackIncomingWebhookRaw(webhookUrl, message);
        return { slackSent: true };
      }

      case 'send_teams': {
        const { integrationConnectionId, webhookUrl: cfgWebhook, title, text } = config;
        let webhookUrl = '';
        if (cfgWebhook) {
          webhookUrl = this.interpolateString(String(cfgWebhook), triggerData).trim();
        }
        if (!webhookUrl && integrationConnectionId) {
          webhookUrl =
            (await this.integrationsService.getTeamsWebhookUrlForConnection(
              tenantId,
              String(integrationConnectionId),
            )) || '';
        }
        if (!webhookUrl) {
          throw new Error(
            'send_teams: укажите webhookUrl или integrationConnectionId подключения Microsoft Teams',
          );
        }
        const cardTitle = this.interpolateString(
          String(title || 'Lumiva CRM'),
          triggerData,
        );
        const cardText = this.interpolateString(
          String(text || 'Уведомление из Lumiva CRM'),
          triggerData,
        );
        await this.integrationsService.sendTeamsIncomingWebhookRaw(
          webhookUrl,
          cardTitle,
          cardText,
        );
        return { teamsSent: true };
      }

      case 'send_mailchimp': {
        const {
          integrationConnectionId,
          listId,
          email: emailTpl,
          mergeFieldsJson,
          subscriptionStatus,
        } = config;
        if (!integrationConnectionId) {
          throw new Error(
            'send_mailchimp: укажите integrationConnectionId подключения Mailchimp',
          );
        }
        const apiKey = await this.integrationsService.getMailchimpApiKeyForConnection(
          tenantId,
          String(integrationConnectionId),
        );
        if (!apiKey) {
          throw new Error(
            'send_mailchimp: подключение не найдено или в нём не Mailchimp API key (каталог mailchimp)',
          );
        }
        const list = this.interpolateString(String(listId || ''), triggerData).trim();
        if (!list) {
          throw new Error(
            'send_mailchimp: укажите listId — Audience ID из Mailchimp (Audience → Settings → Audience name and defaults)',
          );
        }
        let email = '';
        if (emailTpl) {
          email = this.interpolateString(String(emailTpl), triggerData).trim();
        } else {
          const d = triggerData as Record<string, any>;
          email = String(d?.lead?.email || d?.contact?.email || d?.email || '').trim();
        }
        if (!email) {
          throw new Error(
            'send_mailchimp: не удалось определить email (заполните поле email в шаге или используйте триггер с лидом/контактом)',
          );
        }
        let merge: Record<string, unknown> = {};
        if (mergeFieldsJson) {
          const raw = this.interpolateString(String(mergeFieldsJson), triggerData);
          let parsed: unknown;
          try {
            parsed = JSON.parse(raw);
          } catch {
            throw new Error(
              'send_mailchimp: mergeFieldsJson должен быть JSON-объектом после подстановки переменных',
            );
          }
          if (
            parsed === null ||
            typeof parsed !== 'object' ||
            Array.isArray(parsed)
          ) {
            throw new Error(
              'send_mailchimp: mergeFieldsJson должен быть объектом { "FNAME": "…" }, не массивом',
            );
          }
          merge = parsed as Record<string, unknown>;
        }
        const statusStr = String(subscriptionStatus || 'subscribed')
          .trim()
          .toLowerCase();
        const memberStatus = statusStr === 'pending' ? 'pending' : 'subscribed';
        await this.integrationsService.mailchimpUpsertMemberRaw(
          apiKey,
          list,
          email,
          merge,
          { status: memberStatus },
        );
        await this.recordIntegrationResult(tenantId, entityType, entityId, {
          title: `Mailchimp: подписка (${memberStatus})`,
          content: `Email ${email} добавлен в аудиторию ${list} со статусом «${memberStatus}»`,
        });
        return { mailchimpSent: true };
      }

      case 'send_mailchimp_campaign': {
        const {
          integrationConnectionId,
          listId,
          subject,
          htmlBody,
          textBody,
          fromName,
          replyTo,
          campaignTitle,
        } = config;
        if (!integrationConnectionId) {
          throw new Error(
            'send_mailchimp_campaign: укажите integrationConnectionId подключения Mailchimp',
          );
        }
        const apiKey = await this.integrationsService.getMailchimpApiKeyForConnection(
          tenantId,
          String(integrationConnectionId),
        );
        if (!apiKey) {
          throw new Error(
            'send_mailchimp_campaign: подключение не найдено или в нём не Mailchimp API key (каталог mailchimp)',
          );
        }
        const list = this.interpolateString(String(listId || ''), triggerData).trim();
        if (!list) {
          throw new Error(
            'send_mailchimp_campaign: укажите listId — Audience ID из Mailchimp',
          );
        }
        const subj = this.interpolateString(String(subject || ''), triggerData).trim();
        const html = this.interpolateString(String(htmlBody || ''), triggerData).trim();
        if (!subj) {
          throw new Error('send_mailchimp_campaign: укажите subject (тему письма)');
        }
        if (!html) {
          throw new Error(
            'send_mailchimp_campaign: укажите htmlBody (HTML письма для всей аудитории)',
          );
        }
        const from = this.interpolateString(
          String(fromName || 'Lumiva CRM'),
          triggerData,
        ).trim();
        const reply = this.interpolateString(String(replyTo || ''), triggerData)
          .trim()
          .toLowerCase();
        if (!reply || !reply.includes('@')) {
          throw new Error(
            'send_mailchimp_campaign: укажите replyTo — email с домена, верифицированного в Mailchimp (настройки аудитории / домена)',
          );
        }
        const titleRaw = campaignTitle
          ? this.interpolateString(String(campaignTitle), triggerData).trim()
          : subj;
        const title = titleRaw.slice(0, 100);
        const plain = textBody
          ? this.interpolateString(String(textBody), triggerData).trim()
          : undefined;
        const { campaignId } =
          await this.integrationsService.mailchimpCreateAndSendCampaignRaw(apiKey, {
            listId: list,
            subjectLine: subj,
            campaignTitle: title,
            fromName: from,
            replyTo: reply,
            html,
            plainText: plain,
          });
        await this.recordIntegrationResult(tenantId, entityType, entityId, {
          title: `Mailchimp: рассылка «${subj}»`,
          content: `Кампания «${title}» отправлена аудитории ${list}` + (campaignId ? `\nID кампании: ${campaignId}` : ''),
        });
        return { mailchimpCampaignSent: true, mailchimpCampaignId: campaignId };
      }

      case 'send_zapier': {
        const { integrationConnectionId, webhookUrl: cfgHook, text, jsonPayload } = config;
        let hookUrl = '';
        if (cfgHook) {
          hookUrl = this.interpolateString(String(cfgHook), triggerData).trim();
        }
        if (!hookUrl && integrationConnectionId) {
          hookUrl =
            (await this.integrationsService.getZapierWebhookUrlForConnection(
              tenantId,
              String(integrationConnectionId),
            )) || '';
        }
        if (!hookUrl) {
          throw new Error(
            'send_zapier: укажите webhookUrl (hooks.zapier.com) или integrationConnectionId',
          );
        }
        let body: Record<string, unknown>;
        if (jsonPayload) {
          const raw = this.interpolateString(String(jsonPayload), triggerData);
          try {
            body = JSON.parse(raw) as Record<string, unknown>;
          } catch {
            throw new Error('send_zapier: jsonPayload должен быть валидным JSON после подстановки');
          }
        } else {
          const message = this.interpolateString(
            String(text || 'Событие из Lumiva CRM'),
            triggerData,
          );
          body = {
            source: 'lumiva-crm',
            text: message,
            triggerEvent: triggerData?.event || triggerData?.triggerEvent,
            at: new Date().toISOString(),
          };
        }
        await this.integrationsService.postZapierCatchHookRaw(hookUrl, body);
        return { zapierSent: true };
      }

      case 'send_sms': {
        const { to, text: smsText } = config;
        const toRaw = to
          ? this.interpolateString(String(to), triggerData).trim()
          : '';
        const toPhone =
          toRaw ||
          String(
            triggerData?.lead?.phone ||
              triggerData?.contact?.phone ||
              triggerData?.reservation?.customerPhone ||
              triggerData?.reservation?.guestPhone ||
              triggerData?.phone ||
              '',
          ).trim();
        if (!toPhone) {
          throw new Error('send_sms: укажите номер to или поле phone у лида/контакта/брони');
        }
        const message = this.interpolateString(
          String(smsText || 'Сообщение из Lumiva CRM'),
          triggerData,
        );
        await this.smsService.sendFromAutomation(
          tenantId,
          toPhone,
          message,
          triggerData?.lead?.id ? 'lead' : triggerData?.contact?.id ? 'contact' : undefined,
          triggerData?.lead?.id ?? triggerData?.contact?.id ?? undefined,
        );
        return { smsSent: true };
      }

      case 'send_whatsapp': {
        const {
          integrationConnectionId,
          phoneNumberId: cfgPid,
          accessToken: cfgTok,
          to,
          text,
        } = config;
        let phoneNumberId = cfgPid
          ? this.interpolateString(String(cfgPid), triggerData).trim()
          : '';
        let accessToken = cfgTok
          ? this.interpolateString(String(cfgTok), triggerData).trim()
          : '';
        if ((!phoneNumberId || !accessToken) && integrationConnectionId) {
          const creds = await this.integrationsService.getWhatsappCredentialsForConnection(
            tenantId,
            String(integrationConnectionId),
          );
          if (creds) {
            phoneNumberId = phoneNumberId || creds.phoneNumberId;
            accessToken = accessToken || creds.accessToken;
          }
        }
        if (!phoneNumberId || !accessToken) {
          throw new Error(
            'send_whatsapp: укажите integrationConnectionId (подключение WhatsApp) или phoneNumberId + accessToken',
          );
        }
        const toRaw = to
          ? this.interpolateString(String(to), triggerData).trim()
          : '';
        const toPhone =
          toRaw ||
          String(
            triggerData?.lead?.phone ||
              triggerData?.contact?.phone ||
              triggerData?.reservation?.customerPhone ||
              triggerData?.reservation?.guestPhone ||
              triggerData?.phone ||
              '',
          ).trim();
        if (!toPhone) {
          throw new Error(
            'send_whatsapp: укажите номер to или поле phone у лида/контакта в триггере',
          );
        }
        // Шаблон Meta (утверждённый): им можно написать первым — вне 24-часового окна обычный текст WhatsApp не доставит
        const templateName = String(config.templateName || '').trim();
        if (templateName) {
          const lang = String(config.templateLanguage || '').trim();
          const autoLang = String(triggerData?.recipient_lang || triggerData?.guest_lang || 'en').slice(0, 2).toLowerCase();
          const params = (Array.isArray(config.templateParams) ? config.templateParams : String(config.templateParams || '').split('\n'))
            .map((x: unknown) => String(x ?? ''))
            // пустые строки в конце списка — не параметры; пустой токен ({{room_number}} до заселения) Meta не примет — «—»
            .filter((x: string, i: number, arr: string[]) => x.trim() !== '' || arr.slice(i + 1).some((y) => y.trim() !== ''))
            .map((x: string) => this.interpolateString(x, triggerData).trim() || '—');
          const waT = await this.integrationsService.sendWhatsappTemplateRaw(phoneNumberId, accessToken, toPhone, {
            name: templateName,
            language: !lang || lang === 'auto' ? autoLang : lang,
            bodyParams: params,
          });
          await this.recordIntegrationResult(tenantId, entityType, entityId, {
            title: `WhatsApp (шаблон ${templateName}) → ${toPhone}`,
            content: params.join(' · ') + (waT?.messageId ? `\nID сообщения: ${waT.messageId}` : ''),
          });
          return { whatsappSent: true, whatsappTemplate: templateName, whatsappMessageId: waT?.messageId };
        }
        const message = this.interpolateString(
          String(text || 'Сообщение из Lumiva CRM'),
          triggerData,
        );
        const waResult = await this.integrationsService.sendWhatsappTextRaw(
          phoneNumberId,
          accessToken,
          toPhone,
          message,
        );
        await this.recordIntegrationResult(tenantId, entityType, entityId, {
          title: `WhatsApp → ${toPhone}`,
          content: message + (waResult?.messageId ? `\nID сообщения: ${waResult.messageId}` : ''),
        });
        return { whatsappSent: true, whatsappMessageId: waResult?.messageId };
      }

      case 'send_google_calendar': {
        const {
          integrationConnectionId,
          accessToken: cfgTok,
          calendarId: cfgCal,
          summary,
          description,
          durationMinutes,
          startOffsetMinutes,
          timeZone,
        } = config;
        let accessToken = cfgTok
          ? this.interpolateString(String(cfgTok), triggerData).trim()
          : '';
        let calendarId = cfgCal
          ? this.interpolateString(String(cfgCal), triggerData).trim()
          : '';
        if ((!accessToken || !calendarId) && integrationConnectionId) {
          const creds = await this.integrationsService.getGoogleCalendarCredentialsForConnection(
            tenantId,
            String(integrationConnectionId),
          );
          if (creds) {
            accessToken = accessToken || creds.accessToken;
            calendarId = calendarId || creds.calendarId;
          }
        }
        if (!accessToken) {
          throw new Error(
            'send_google_calendar: укажите integrationConnectionId (подключение Google Calendar) или accessToken',
          );
        }
        const cal = calendarId || 'primary';
        const tzRaw = timeZone
          ? this.interpolateString(String(timeZone), triggerData).trim()
          : '';
        const tz = tzRaw || 'UTC';
        const offsetMin = Number.parseInt(String(startOffsetMinutes ?? 0), 10);
        const durMin = Number.parseInt(String(durationMinutes ?? 60), 10);
        const off = Number.isFinite(offsetMin) ? offsetMin : 0;
        const dur = Number.isFinite(durMin) && durMin > 0 ? durMin : 60;
        const startMs = Date.now() + off * 60 * 1000;
        const endMs = startMs + dur * 60 * 1000;
        const startIso = new Date(startMs).toISOString();
        const endIso = new Date(endMs).toISOString();
        const summ = this.interpolateString(
          String(summary || 'Событие из Lumiva CRM'),
          triggerData,
        );
        const desc = description
          ? this.interpolateString(String(description), triggerData)
          : undefined;
        const gcalEvent = await this.integrationsService.createGoogleCalendarEventRaw(accessToken, cal, {
          summary: summ,
          description: desc,
          startIso,
          endIso,
          timeZone: tz,
        });
        await this.recordIntegrationResult(tenantId, entityType, entityId, {
          title: `Google Calendar: ${summ}`,
          content:
            `Создано событие «${summ}» на ${new Date(startMs).toLocaleString('ru-RU')}` +
            (gcalEvent?.id ? `\nID события: ${gcalEvent.id}` : ''),
        });
        return { googleCalendarEventCreated: true, googleCalendarEventId: gcalEvent?.id };
      }

      case 'send_outlook_calendar': {
        const {
          integrationConnectionId,
          accessToken: cfgTok,
          calendarId: cfgCal,
          summary,
          description,
          durationMinutes,
          startOffsetMinutes,
        } = config;
        let accessToken = cfgTok
          ? this.interpolateString(String(cfgTok), triggerData).trim()
          : '';
        let calStr = cfgCal
          ? this.interpolateString(String(cfgCal), triggerData).trim()
          : '';
        if ((!accessToken || calStr === '') && integrationConnectionId) {
          const creds = await this.integrationsService.getOutlookCalendarCredentialsForConnection(
            tenantId,
            String(integrationConnectionId),
          );
          if (creds) {
            if (!accessToken) accessToken = creds.accessToken;
            if (!calStr && creds.calendarGraphId) calStr = creds.calendarGraphId;
          }
        }
        const calendarGraphId = calStr.length > 0 ? calStr : null;
        if (!accessToken) {
          throw new Error(
            'send_outlook_calendar: укажите integrationConnectionId (подключение Outlook / Microsoft 365) или accessToken',
          );
        }
        const offsetMin = Number.parseInt(String(startOffsetMinutes ?? 0), 10);
        const durMin = Number.parseInt(String(durationMinutes ?? 60), 10);
        const off = Number.isFinite(offsetMin) ? offsetMin : 0;
        const dur = Number.isFinite(durMin) && durMin > 0 ? durMin : 60;
        const startMs = Date.now() + off * 60 * 1000;
        const endMs = startMs + dur * 60 * 1000;
        const startIsoUtc = new Date(startMs).toISOString();
        const endIsoUtc = new Date(endMs).toISOString();
        const subject = this.interpolateString(
          String(summary || 'Событие из Lumiva CRM'),
          triggerData,
        );
        const bodyText = description
          ? this.interpolateString(String(description), triggerData)
          : undefined;
        const ocalEvent = await this.integrationsService.createOutlookCalendarEventRaw(
          accessToken,
          calendarGraphId,
          {
            subject,
            bodyText,
            startIsoUtc,
            endIsoUtc,
          },
        );
        await this.recordIntegrationResult(tenantId, entityType, entityId, {
          title: `Outlook Calendar: ${subject}`,
          content:
            `Создано событие «${subject}» на ${new Date(startMs).toLocaleString('ru-RU')}` +
            (ocalEvent?.id ? `\nID события: ${ocalEvent.id}` : ''),
        });
        return { outlookCalendarEventCreated: true, outlookCalendarEventId: ocalEvent?.id };
      }

      case 'send_bitrix': {
        const { integrationConnectionId, webhookUrl: cfgWebhook, method, paramsJson } = config;
        let baseUrl = '';
        if (cfgWebhook) {
          baseUrl = this.interpolateString(String(cfgWebhook), triggerData).trim();
        }
        if (!baseUrl && integrationConnectionId) {
          baseUrl =
            (await this.integrationsService.getBitrixWebhookBaseForConnection(
              tenantId,
              String(integrationConnectionId),
            )) || '';
        }
        if (!baseUrl) {
          throw new Error(
            'send_bitrix: укажите webhookUrl (базовый URL входящего вебхука …/rest/1/…/) или integrationConnectionId подключения Битрикс24',
          );
        }
        const m = this.interpolateString(String(method || ''), triggerData).trim();
        if (!m) {
          throw new Error(
            'send_bitrix: укажите method (например crm.lead.add, tasks.task.add, im.message.add)',
          );
        }
        let payload: Record<string, unknown> = {};
        if (paramsJson) {
          const raw = this.interpolateString(String(paramsJson), triggerData);
          try {
            payload = JSON.parse(raw) as Record<string, unknown>;
          } catch {
            throw new Error(
              'send_bitrix: paramsJson должен быть валидным JSON-объектом после подстановки переменных',
            );
          }
          if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
            throw new Error('send_bitrix: paramsJson должен быть JSON-объектом (не массивом)');
          }
        }
        const bitrixResult = await this.integrationsService.callBitrixRestMethodRaw(baseUrl, m, payload);
        const bitrixResultId = (bitrixResult as { result?: unknown })?.result;
        await this.recordIntegrationResult(tenantId, entityType, entityId, {
          title: `Bitrix24: ${m}`,
          content:
            `Метод: ${m}` +
            (bitrixResultId !== undefined ? `\nРезультат: ${JSON.stringify(bitrixResultId)}` : ''),
        });
        // Тот же ключ meta.bitrixLeadId, что читает входящий вебхук Bitrix24 — чтобы повторное
        // событие по этому же Bitrix-лиду находило запись, а не заводило дубликат.
        if (
          entityType === 'lead' &&
          entityId &&
          m.toLowerCase() === 'crm.lead.add' &&
          (typeof bitrixResultId === 'number' || typeof bitrixResultId === 'string')
        ) {
          const leadRow = await this.leadRepo.findOne({ where: { id: entityId, tenantId } as any });
          if (leadRow) {
            leadRow.meta = { ...(leadRow.meta || {}), bitrixLeadId: String(bitrixResultId) };
            await this.leadRepo.save(leadRow);
          }
        }
        return { bitrixSent: true, bitrixResult: bitrixResultId };
      }

      case 'send_amocrm': {
        const {
          integrationConnectionId,
          webhookUrl: cfgBase,
          accessToken: cfgTok,
          httpMethod,
          apiPath,
          paramsJson,
        } = config;
        let baseUrl = '';
        if (cfgBase) {
          baseUrl = this.interpolateString(String(cfgBase), triggerData).trim();
        }
        let accessToken = '';
        if (cfgTok) {
          accessToken = this.interpolateString(String(cfgTok), triggerData).trim();
        }
        if ((!baseUrl || !accessToken) && integrationConnectionId) {
          const creds = await this.integrationsService.getAmocrmCredentialsForConnection(
            tenantId,
            String(integrationConnectionId),
          );
          if (creds) {
            if (!baseUrl) baseUrl = creds.baseUrl;
            if (!accessToken) accessToken = creds.accessToken;
          }
        }
        if (!baseUrl || !accessToken) {
          throw new Error(
            'send_amocrm: укажите базовый URL аккаунта (https://…amocrm.ru) и токен, или integrationConnectionId подключения amoCRM',
          );
        }
        const methodRaw = httpMethod
          ? this.interpolateString(String(httpMethod), triggerData).trim()
          : 'POST';
        const httpVerb = (methodRaw || 'POST').toUpperCase();
        if (!['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(httpVerb)) {
          throw new Error('send_amocrm: httpMethod должен быть GET, POST, PATCH, PUT или DELETE');
        }
        const path = this.interpolateString(String(apiPath || ''), triggerData).trim();
        if (!path) {
          throw new Error(
            'send_amocrm: укажите apiPath (например /api/v4/leads или /api/v4/contacts)',
          );
        }
        let body: unknown = undefined;
        if (httpVerb !== 'GET' && paramsJson) {
          const raw = this.interpolateString(String(paramsJson), triggerData);
          try {
            body = JSON.parse(raw) as unknown;
          } catch {
            throw new Error(
              'send_amocrm: paramsJson должен быть валидным JSON после подстановки переменных',
            );
          }
          if (body !== null && typeof body !== 'object') {
            throw new Error('send_amocrm: paramsJson должен быть JSON-объектом или массивом');
          }
        }
        const amocrmResult = await this.integrationsService.callAmocrmApiRaw(
          baseUrl,
          accessToken,
          httpVerb,
          path,
          body,
        );
        const amoEmbedded = (amocrmResult as { _embedded?: Record<string, Array<{ id?: unknown }>> })?._embedded;
        const amoCreatedId =
          amoEmbedded?.leads?.[0]?.id ??
          amoEmbedded?.contacts?.[0]?.id ??
          amoEmbedded?.companies?.[0]?.id ??
          (amocrmResult as { id?: unknown })?.id;
        await this.recordIntegrationResult(tenantId, entityType, entityId, {
          title: `amoCRM: ${httpVerb} ${path}`,
          content: `${httpVerb} ${path}` + (amoCreatedId !== undefined ? `\nID записи amoCRM: ${amoCreatedId}` : ''),
        });
        // Тот же ключ meta.amocrmLeadId, что уже использует входящий вебхук amoCRM — чтобы
        // повторный вебхук по этому лиду находил его, а не заводил дубликат.
        if (entityType === 'lead' && entityId && path.includes('leads') && amoCreatedId !== undefined) {
          const leadRow = await this.leadRepo.findOne({ where: { id: entityId, tenantId } as any });
          if (leadRow) {
            leadRow.meta = { ...(leadRow.meta || {}), amocrmLeadId: String(amoCreatedId) };
            await this.leadRepo.save(leadRow);
          }
        }
        return { amocrmSent: true, amocrmResultId: amoCreatedId };
      }

      case 'send_hubspot': {
        const {
          integrationConnectionId,
          webhookUrl: cfgBase,
          accessToken: cfgTok,
          httpMethod,
          apiPath,
          paramsJson,
        } = config;
        let baseUrl = '';
        if (cfgBase) {
          baseUrl = this.interpolateString(String(cfgBase), triggerData).trim();
        }
        let accessToken = '';
        if (cfgTok) {
          accessToken = this.interpolateString(String(cfgTok), triggerData).trim();
        }
        if ((!accessToken || !baseUrl) && integrationConnectionId) {
          const creds = await this.integrationsService.getHubspotCredentialsForConnection(
            tenantId,
            String(integrationConnectionId),
          );
          if (creds) {
            if (!accessToken) accessToken = creds.accessToken;
            if (!baseUrl) baseUrl = creds.baseUrl;
          }
        }
        if (!accessToken) {
          throw new Error(
            'send_hubspot: укажите access token (private app) или integrationConnectionId подключения HubSpot',
          );
        }
        const effectiveBase = baseUrl || 'https://api.hubapi.com';
        const methodRaw = httpMethod
          ? this.interpolateString(String(httpMethod), triggerData).trim()
          : 'POST';
        const httpVerb = (methodRaw || 'POST').toUpperCase();
        if (!['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(httpVerb)) {
          throw new Error('send_hubspot: httpMethod должен быть GET, POST, PATCH, PUT или DELETE');
        }
        const path = this.interpolateString(String(apiPath || ''), triggerData).trim();
        if (!path) {
          throw new Error(
            'send_hubspot: укажите apiPath (например /crm/v3/objects/contacts или /crm/v3/objects/deals)',
          );
        }
        let body: unknown = undefined;
        if (httpVerb !== 'GET' && paramsJson) {
          const raw = this.interpolateString(String(paramsJson), triggerData);
          try {
            body = JSON.parse(raw) as unknown;
          } catch {
            throw new Error(
              'send_hubspot: paramsJson должен быть валидным JSON после подстановки переменных',
            );
          }
          if (body !== null && typeof body !== 'object') {
            throw new Error('send_hubspot: paramsJson должен быть JSON-объектом или массивом');
          }
        }
        const hubspotResult = await this.integrationsService.callHubspotApiRaw(
          effectiveBase,
          accessToken,
          httpVerb,
          path,
          body,
        );
        const hubspotResultId = (hubspotResult as { id?: unknown })?.id;
        await this.recordIntegrationResult(tenantId, entityType, entityId, {
          title: `HubSpot: ${httpVerb} ${path}`,
          content: `${httpVerb} ${path}` + (hubspotResultId !== undefined ? `\nID записи HubSpot: ${hubspotResultId}` : ''),
        });
        // meta.hubspotObjectId — тот же принцип, что и meta.amocrmLeadId/meta.bitrixLeadId: если
        // это создание контакта/сделки для лида, привязываем результат к записи.
        if (
          entityType === 'lead' &&
          entityId &&
          httpVerb === 'POST' &&
          path.includes('/objects/') &&
          (typeof hubspotResultId === 'number' || typeof hubspotResultId === 'string')
        ) {
          const leadRow = await this.leadRepo.findOne({ where: { id: entityId, tenantId } as any });
          if (leadRow) {
            leadRow.meta = { ...(leadRow.meta || {}), hubspotObjectId: String(hubspotResultId) };
            await this.leadRepo.save(leadRow);
          }
        }
        return { hubspotSent: true, hubspotResultId };
      }

      case 'send_google_ads': {
        const {
          integrationConnectionId,
          marketingIntegrationId: marketingIntegrationIdRaw,
          accessToken: cfgTok,
          developerToken: cfgDev,
          customerId: cfgCust,
          httpMethod,
          apiPath,
          paramsJson,
        } = config;
        let developerToken = cfgDev
          ? this.interpolateString(String(cfgDev), triggerData).trim()
          : '';
        let accessToken = cfgTok
          ? this.interpolateString(String(cfgTok), triggerData).trim()
          : '';
        let customerIdStr = cfgCust
          ? this.interpolateString(String(cfgCust), triggerData).trim().replace(/\D/g, '')
          : '';
        const marketingIntegrationId = marketingIntegrationIdRaw
          ? this.interpolateString(String(marketingIntegrationIdRaw), triggerData).trim()
          : '';
        if ((!developerToken || !accessToken) && marketingIntegrationId) {
          const bundle = await this.marketingService.getGoogleAdsCredentialBundleForAutomation(
            tenantId,
            marketingIntegrationId,
          );
          if (bundle) {
            if (!developerToken) developerToken = bundle.developerToken;
            if (!accessToken) accessToken = bundle.accessToken;
            if (!customerIdStr && bundle.customerId) customerIdStr = bundle.customerId;
          }
        }
        if ((!developerToken || !accessToken) && integrationConnectionId) {
          const creds = await this.integrationsService.getGoogleAdsCredentialsForConnection(
            tenantId,
            String(integrationConnectionId),
          );
          if (creds) {
            if (!developerToken) developerToken = creds.developerToken;
            if (!accessToken) accessToken = creds.accessToken;
            if (!customerIdStr && creds.customerId) customerIdStr = creds.customerId;
          }
        }
        if (!developerToken || !accessToken) {
          throw new Error(
            'send_google_ads: укажите developer token и access token (или overrides), либо marketingIntegrationId из маркетинга, либо integrationConnectionId подключения автоматизаций',
          );
        }
        const methodRaw = httpMethod
          ? this.interpolateString(String(httpMethod), triggerData).trim()
          : 'POST';
        const httpVerb = (methodRaw || 'POST').toUpperCase();
        if (!['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(httpVerb)) {
          throw new Error(
            'send_google_ads: httpMethod должен быть GET, POST, PATCH, PUT или DELETE',
          );
        }
        const td: Record<string, unknown> =
          typeof triggerData === 'object' && triggerData !== null && !Array.isArray(triggerData)
            ? { ...(triggerData as Record<string, unknown>) }
            : {};
        if (customerIdStr) td.customerId = customerIdStr;
        const path = this.interpolateString(String(apiPath || ''), td).trim();
        if (!path) {
          throw new Error(
            'send_google_ads: укажите apiPath (например /customers/1234567890/googleAds:search)',
          );
        }
        let body: unknown = undefined;
        if (httpVerb !== 'GET' && paramsJson) {
          const raw = this.interpolateString(String(paramsJson), triggerData);
          try {
            body = JSON.parse(raw) as unknown;
          } catch {
            throw new Error(
              'send_google_ads: paramsJson должен быть валидным JSON после подстановки переменных',
            );
          }
          if (body !== null && typeof body !== 'object') {
            throw new Error('send_google_ads: paramsJson должен быть JSON-объектом или массивом');
          }
        }
        const data = await this.integrationsService.callGoogleAdsApiRaw(
          developerToken,
          accessToken,
          httpVerb,
          path,
          body,
        );
        return { googleAdsSent: true, data };
      }

      case 'send_meta_ads': {
        const {
          integrationConnectionId,
          marketingIntegrationId: marketingIntegrationIdRaw,
          accessToken: cfgTok,
          httpMethod,
          apiPath,
          paramsJson,
        } = config;
        let accessToken = cfgTok
          ? this.interpolateString(String(cfgTok), triggerData).trim()
          : '';
        const marketingIntegrationId = marketingIntegrationIdRaw
          ? this.interpolateString(String(marketingIntegrationIdRaw), triggerData).trim()
          : '';
        if (!accessToken && marketingIntegrationId) {
          const bundle = await this.marketingService.getMetaAdsCredentialBundleForAutomation(
            tenantId,
            marketingIntegrationId,
          );
          if (bundle) accessToken = bundle.accessToken;
        }
        if (!accessToken && integrationConnectionId) {
          const creds = await this.integrationsService.getMetaAdsCredentialsForConnection(
            tenantId,
            String(integrationConnectionId),
          );
          if (creds) accessToken = creds.accessToken;
        }
        if (!accessToken) {
          throw new Error(
            'send_meta_ads: укажите access token, или marketingIntegrationId из маркетинга, или integrationConnectionId подключения автоматизаций',
          );
        }
        const methodRaw = httpMethod
          ? this.interpolateString(String(httpMethod), triggerData).trim()
          : 'GET';
        const httpVerb = (methodRaw || 'GET').toUpperCase();
        if (!['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(httpVerb)) {
          throw new Error(
            'send_meta_ads: httpMethod должен быть GET, POST, PATCH, PUT или DELETE',
          );
        }
        const path = this.interpolateString(String(apiPath || ''), triggerData).trim();
        if (!path) {
          throw new Error(
            'send_meta_ads: укажите apiPath (например me/adaccounts или act_123456/campaigns)',
          );
        }
        let body: unknown = undefined;
        if (httpVerb !== 'GET' && paramsJson) {
          const raw = this.interpolateString(String(paramsJson), triggerData);
          try {
            body = JSON.parse(raw) as unknown;
          } catch {
            throw new Error(
              'send_meta_ads: paramsJson должен быть валидным JSON после подстановки переменных',
            );
          }
          if (body !== null && typeof body !== 'object') {
            throw new Error('send_meta_ads: paramsJson должен быть JSON-объектом или массивом');
          }
        }
        const data = await this.integrationsService.callMetaAdsGraphRaw(
          accessToken,
          httpVerb,
          path,
          body,
        );
        return { metaAdsSent: true, data };
      }

      case 'send_email': {
        const { accountId, to, subject, textBody, htmlBody, templateId } = config;
        // ящик не выбран — почта CRM по умолчанию (подключённый ящик клиента), шаблон тогда не поддерживается
        if (!accountId && templateId) {
          throw new Error('Email accountId is required');
        }

        // Извлекаем email получателя из triggerData если to не указан
        let recipientEmail: string[] = [];
        if (to) {
          const toArr = Array.isArray(to) ? to : [to];
          // interpolateString на массиве (напр. "{{adminEmails}}") даёт один склеенный через
          // запятую результат — разбиваем обратно на отдельные адреса, иначе получаем один
          // некорректный "email1,email2" вместо двух получателей.
          recipientEmail = [
            ...new Set(
              toArr
                .map((addr) => this.interpolateString(String(addr), triggerData).trim())
                .flatMap((v) => v.split(','))
                .map((v) => v.trim())
                .filter(Boolean),
            ),
          ];
        }
        if (!recipientEmail.length) {
          // Пытаемся извлечь email из triggerData — включая клиента брони/резервации
          // (Bookings кладёт customerEmail, Hotels — guestEmail, см. reservation в payload триггера)
          const emailFromData =
            triggerData.lead?.email ||
            triggerData.contact?.email ||
            triggerData.reservation?.customerEmail ||
            triggerData.reservation?.guestEmail ||
            triggerData.email ||
            triggerData.to;

          if (emailFromData) {
            recipientEmail = Array.isArray(emailFromData) ? emailFromData : [emailFromData];
          } else {
            throw new Error('Email recipient (to) is required');
          }
        }
        
        // Извлекаем ID сущностей из triggerData
        const leadId = triggerData.leadId || triggerData.lead?.id || triggerData.entityId;
        const contactId = triggerData.contactId || triggerData.contact?.id;
        const companyId = triggerData.companyId || triggerData.company?.id;
        const saleId = triggerData.saleId || triggerData.sale?.id;
        
        this.logger.debug(`Sending email to ${recipientEmail} (accountId=${accountId})`);
        
        if (!accountId) {
          return this.sendViaTenantMailbox(
            tenantId,
            recipientEmail,
            this.interpolateString(String(subject || config.subject || 'Notification'), triggerData),
            textBody ? this.interpolateString(textBody, triggerData) : undefined,
            htmlBody ? this.interpolateString(htmlBody, triggerData) : undefined,
          );
        }
        // Если указан templateId, передаем его и данные для интерполяции
        // Иначе используем прямые значения subject/textBody/htmlBody
        return await this.emailService.sendEmail(tenantId, {
          accountId,
          to: recipientEmail,
          subject: templateId ? undefined : (subject ? this.interpolateString(subject, triggerData) : (config.subject ? this.interpolateString(config.subject, triggerData) : 'Notification')),
          textBody: templateId ? undefined : (textBody ? this.interpolateString(textBody, triggerData) : undefined),
          htmlBody: templateId ? undefined : (htmlBody ? this.interpolateString(htmlBody, triggerData) : undefined),
          templateId: templateId || undefined,
          contactId,
          companyId,
          leadId,
          saleId,
        }, triggerData); // Передаем triggerData для интерполяции в шаблоне
      }

      case 'send_telegram': {
        const { botId, text } = config;
        const recipientIds: string[] = Array.isArray(config.recipientIds) ? config.recipientIds : [];
        const telegramUserId: string = String(config.telegramUserId || '').trim();

        if (!botId || !text) {
          throw new Error('Telegram botId and text are required');
        }
        if (!recipientIds.length && !telegramUserId) {
          throw new Error('Выберите хотя бы одного получателя Telegram');
        }

        const interpolated = this.interpolateString(text, triggerData);

        if (recipientIds.length) {
          // New path: resolve recipients from bot.meta.recipients
          const bot = await this.telegramCrmService.findBot(tenantId, botId);
          const allRecipients: any[] = (bot.meta?.recipients as any[]) || [];
          const targets = allRecipients.filter((r: any) => recipientIds.includes(r.id));
          if (!targets.length) {
            throw new Error('Указанные получатели Telegram не найдены в настройках бота');
          }
          for (const r of targets) {
            await this.telegramCrmService.sendDirectToChat(tenantId, botId, String(r.telegramChatId), interpolated);
          }
          return { telegramSent: targets.length };
        }

        // Legacy path: single telegramUserId (contact record required)
        return await this.telegramCrmService.sendMessage(
          tenantId,
          botId,
          telegramUserId,
          interpolated,
          {
            contactId: triggerData.contactId || triggerData.contact?.id,
            companyId: triggerData.companyId || triggerData.company?.id,
            leadId: triggerData.leadId || triggerData.lead?.id,
            saleId: triggerData.saleId || triggerData.sale?.id,
          },
        );
      }

      case 'create_note': {
        const { content, title, type = 'note', isPrivate = false } = config;
        if (!content || !entityId || !entityType) {
          throw new Error('Note content, entityId and entityType are required');
        }

        // Маппинг entityType к NoteEntityType
        const noteEntityType = this.mapEntityTypeToNoteEntityType(entityType);
        if (!noteEntityType) {
          throw new Error(`Unsupported entity type for notes: ${entityType}`);
        }

        return await this.notesService.create(
          tenantId,
          {
            entityType: noteEntityType,
            entityId,
            content: this.interpolateString(content, triggerData),
            title: title ? this.interpolateString(title, triggerData) : undefined,
            type,
            isPrivate,
          },
          triggerData.userId,
          triggerData.userName,
        );
      }

      case 'update_field': {
        const { field, value } = config;
        if (!field || value === undefined) {
          throw new Error('Field and value are required');
        }

        const resolved = await this.resolveAutomationActionTarget(
          tenantId,
          config,
          triggerData,
          entityType,
          entityId,
          String(field),
        );
        const fieldPath = this.stripEntityPrefix(String(field), resolved.type);
        const nextValue =
          typeof value === 'string'
            ? this.interpolateString(value, triggerData)
            : value;
        this.setAutomationEntityField(resolved.entity, fieldPath, nextValue);
        await this.saveAutomationActionEntity(resolved.type, resolved.entity);

        return {
          fieldUpdated: true,
          entityType: resolved.type,
          entityId: resolved.entity.id,
          field: fieldPath,
          value: nextValue,
        };
      }

      case 'add_tag': {
        const { tag } = config;
        if (!tag) {
          throw new Error('Tag is required');
        }

        const resolved = await this.resolveAutomationActionTarget(
          tenantId,
          config,
          triggerData,
          entityType,
          entityId,
        );
        const interpolatedTag = this.interpolateString(String(tag), triggerData).trim();
        if (!interpolatedTag) {
          throw new Error('Tag is required');
        }
        const tags = this.getAutomationEntityTags(resolved.entity);
        this.setAutomationEntityTags(resolved.entity, [
          ...new Set([...tags, interpolatedTag]),
        ]);
        await this.saveAutomationActionEntity(resolved.type, resolved.entity);

        return {
          tagAdded: true,
          entityType: resolved.type,
          entityId: resolved.entity.id,
          tag: interpolatedTag,
        };
      }

      case 'remove_tag': {
        const { tag } = config;
        if (!tag) {
          throw new Error('Tag is required');
        }

        const resolved = await this.resolveAutomationActionTarget(
          tenantId,
          config,
          triggerData,
          entityType,
          entityId,
        );
        const interpolatedTag = this.interpolateString(String(tag), triggerData).trim();
        if (!interpolatedTag) {
          throw new Error('Tag is required');
        }
        const tags = this.getAutomationEntityTags(resolved.entity).filter(
          (currentTag) => currentTag !== interpolatedTag,
        );
        this.setAutomationEntityTags(resolved.entity, tags);
        await this.saveAutomationActionEntity(resolved.type, resolved.entity);

        return {
          tagRemoved: true,
          entityType: resolved.type,
          entityId: resolved.entity.id,
          tag: interpolatedTag,
        };
      }

      case 'change_status': {
        const { status } = config;
        if (!status) {
          throw new Error('Status is required');
        }

        const resolved = await this.resolveAutomationActionTarget(
          tenantId,
          config,
          triggerData,
          entityType,
          entityId,
        );
        if (!('status' in resolved.entity)) {
          throw new Error(`change_status: entity type ${resolved.type} does not support status`);
        }
        const oldStatus = resolved.entity.status;
        const nextStatus = this.interpolateString(String(status), triggerData);
        resolved.entity.status = nextStatus;
        const saved = await this.saveAutomationActionEntity(resolved.type, resolved.entity);
        // Раньше эта мутация писала статус мимо LeadsService/SalesService/... — событие
        // *_STATUS_CHANGED (и завязанный на него Telegram-уведомитель) вообще не срабатывало,
        // если статус менял не человек в UI, а другая автоматизация. Из-за этого цепочки вида
        // "автоматизация A меняет статус → автоматизация B на смену статуса" не работали.
        if (oldStatus !== nextStatus) {
          await this.fireEntityStatusChangedEvent(tenantId, resolved.type, saved, oldStatus, nextStatus);
        }

        return {
          statusChanged: true,
          entityType: resolved.type,
          entityId: resolved.entity.id,
          status: nextStatus,
        };
      }

      case 'assign_user': {
        const configuredUserIds = Array.isArray(config.userIds)
          ? config.userIds
          : config.userId
            ? [config.userId]
            : [];
        const assignment = await this.resolveStaffAssignment(
          tenantId,
          configuredUserIds.map((id) => String(id || '').trim()).filter(Boolean),
        );
        if (!assignment.userIds.length) {
          throw new Error('assign_user: выберите хотя бы одного сотрудника');
        }

        const resolved = await this.resolveAutomationActionTarget(
          tenantId,
          config,
          triggerData,
          entityType,
          entityId,
        );
        this.assignAutomationEntityUsers(resolved.entity, assignment);
        const saved = await this.saveAutomationActionEntity(resolved.type, resolved.entity);
        // Тот же класс бага — переназначение мимо LeadsService, поэтому Telegram-уведомление
        // "вам назначен лид" никогда не уходило, если назначал не человек, а автоматизация.
        if (resolved.type === 'lead') {
          try {
            await this.triggerAutomation(tenantId, TriggerEvent.LEAD_ASSIGNED, {
              entityType: 'lead',
              entityId: saved.id,
              lead: saved,
            });
          } catch (error) {
            console.error('Failed to trigger automation:', error);
          }
        }

        return {
          userAssigned: true,
          entityType: resolved.type,
          entityId: resolved.entity.id,
          userIds: assignment.userIds,
        };
      }

      case 'assign_task': {
        const taskId =
          config.taskId ||
          triggerData.taskId ||
          triggerData.task?.id ||
          (entityType === 'task' ? entityId : null);
        const userId = String(config.userId || '').trim();
        if (!taskId || !userId) {
          throw new Error('assign_task: укажите taskId и сотрудника');
        }

        const assignment = await this.resolveStaffAssignment(tenantId, [userId]);
        if (!assignment.userIds.length) {
          throw new Error('assign_task: сотрудник не найден');
        }

        const task = await this.companyTaskRepo.findOne({
          where: { id: String(taskId), tenantId },
        });
        if (!task) {
          throw new Error('assign_task: задача не найдена');
        }
        task.assignedUserId = assignment.userIds[0];
        task.assignedTo = assignment.names[0] ?? null;
        await this.companyTaskRepo.save(task);

        return {
          taskAssigned: true,
          taskId: task.id,
          userId: task.assignedUserId,
        };
      }

      case 'create_task': {
        const title = config.title
          ? this.interpolateString(String(config.title), triggerData)
          : 'Задача из автоматизации';
        const companyId =
          config.companyId ||
          triggerData.companyId ||
          triggerData.company?.id ||
          triggerData.lead?.companyId ||
          (triggerData.lead as any)?.company?.id;
        if (!companyId) {
          throw new Error(
            'create_task: укажите companyId в действии или используйте триггер с компанией/лидом с компанией',
          );
        }
        return await this.companiesService.createTask(tenantId, {
          companyId: String(companyId),
          title,
          description: config.description
            ? this.interpolateString(String(config.description), triggerData)
            : null,
          status: this.normalizeCompanyTaskStatus(config.status),
          priority: config.priority ?? null,
          dueDate: this.resolveAutomationDueDate(config.dueDate),
          assignedUserId: config.assignedUserId ?? null,
          assignedTo: config.assignedUserId
            ? (await this.resolveStaffAssignment(tenantId, [String(config.assignedUserId)])).names[0] ?? null
            : null,
        });
      }

      case 'send_data_export': {
        const channel = (config.channel || 'email') as string;
        const fromPath = config.fromPath ? String(config.fromPath).trim() : '';
        const unwrap = config.unwrapData !== false;
        let payload: unknown = fromPath
          ? this.getValueAtPath(triggerData, fromPath)
          : triggerData.lastActionResult;
        if (payload == null || payload === undefined) {
          throw new Error(
            'send_data_export: нет данных предыдущего шага (lastActionResult). Разместите действие после запроса к API (Google Ads, Meta и т.д.).',
          );
        }
        if (
          unwrap &&
          typeof payload === 'object' &&
          payload !== null &&
          !Array.isArray(payload) &&
          'data' in (payload as object)
        ) {
          payload = (payload as { data: unknown }).data;
        }
        const formatJson = config.formatJson !== false;
        const formatXlsx = Boolean(config.formatXlsx);
        const formatPdf = Boolean(config.formatPdf);
        const attachments: Array<{
          filename: string;
          contentType: string;
          content: Buffer;
        }> = [];
        if (formatJson) {
          attachments.push({
            filename: 'data.json',
            contentType: 'application/json; charset=utf-8',
            content: Buffer.from(JSON.stringify(payload, null, 2), 'utf8'),
          });
        }
        if (formatXlsx) {
          attachments.push({
            filename: 'data.xlsx',
            contentType:
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            content: await this.bufferFromJsonExcel(payload),
          });
        }
        if (formatPdf) {
          attachments.push({
            filename: 'data.pdf',
            contentType: 'application/pdf',
            content: await this.bufferFromJsonPdf(payload),
          });
        }
        if (!attachments.length) {
          throw new Error(
            'send_data_export: включите хотя бы один формат (JSON, XLSX или PDF)',
          );
        }
        const subject = this.interpolateString(
          String(config.subject || 'Данные из сценария Lumiva CRM'),
          triggerData,
        );

        if (channel === 'telegram') {
          const botId = String(config.botId || '').trim();
          const recipientIds: string[] = Array.isArray(config.recipientIds) ? config.recipientIds : [];
          const telegramUserId = String(config.telegramUserId || '').trim();
          if (!botId || (!recipientIds.length && !telegramUserId)) {
            throw new Error('send_data_export: для Telegram укажите botId и получателей');
          }

          // Resolve chat IDs
          let chatIds: string[] = telegramUserId ? [telegramUserId] : [];
          if (recipientIds.length) {
            const bot = await this.telegramCrmService.findBot(tenantId, botId);
            const allRecipients: any[] = (bot.meta?.recipients as any[]) || [];
            chatIds = allRecipients
              .filter((r: any) => recipientIds.includes(r.id))
              .map((r: any) => String(r.telegramChatId));
          }

          for (const chatId of chatIds) {
            for (let i = 0; i < attachments.length; i++) {
              const a = attachments[i];
              await this.telegramCrmService.sendDocumentFromBuffer(
                tenantId,
                botId,
                chatId,
                a.filename,
                a.content,
                i === 0 ? subject : undefined,
                {
                  leadId: triggerData.leadId || triggerData.lead?.id,
                  contactId: triggerData.contactId || triggerData.contact?.id,
                  companyId: triggerData.companyId || triggerData.company?.id,
                  saleId: triggerData.saleId || triggerData.sale?.id,
                },
              );
            }
          }
          return { dataExportSent: true, channel: 'telegram', files: attachments.length };
        }

        const toRaw = config.to ? String(config.to) : '';
        const toList = toRaw
          .split(',')
          .map((v: string) => v.trim())
          .filter(Boolean);
        if (!config.accountId) {
          throw new Error('send_data_export: для Email укажите accountId');
        }
        if (!toList.length) {
          throw new Error('send_data_export: для Email укажите получателей to (через запятую)');
        }
        const htmlBody = `<p>${this.stripHtml(subject)}</p><p>Во вложении — результат предыдущего шага сценария.</p>`;
        return await this.emailService.sendEmail(
          tenantId,
          {
            accountId: config.accountId,
            to: toList.map((addr: string) => this.interpolateString(addr, triggerData)),
            subject,
            htmlBody,
            textBody: this.stripHtml(htmlBody),
            attachments,
          } as any,
        );
      }

      case 'send_report': {
        const reportType = (config.reportType || 'sales') as string;
        const channel = (config.channel || 'email') as string;
        const frequency = (config.scheduleFrequency || 'weekly') as string;
        const range = this.resolveSendReportRange(config, frequency, triggerData);

        let reportPayload;
        if (reportType === 'sales') {
          let rateMap = config.rates;
          if (typeof rateMap === 'string') {
            try {
              rateMap = JSON.parse(rateMap);
            } catch {
              rateMap = undefined;
            }
          }
          reportPayload = await this.reportsService.buildSalesReport(tenantId, range, {
            currencyMode: config.currencyMode,
            displayCurrency: config.displayCurrency,
            rates: rateMap,
            dateField: config.dateField,
          });
        } else if (reportType === 'projects') {
          reportPayload = await this.reportsService.buildProjectsReport(tenantId, range);
        } else if (reportType === 'tasks') {
          reportPayload = await this.reportsService.buildTasksReport(tenantId, range);
        } else if (reportType === 'marketing') {
          reportPayload = await this.reportsService.buildMarketingReport(tenantId, range);
        } else if (reportType === 'bookings') {
          reportPayload = await this.reportsService.buildBookingsReport(tenantId, range);
        } else if (reportType === 'hotels') {
          reportPayload = await this.reportsService.buildHotelsReport(tenantId, range);
        } else if (reportType === 'reviews') {
          reportPayload = await this.reportsService.buildReviewsReport(tenantId, range, {
            brandId: config.reviewsBrandId || undefined,
            hotelId: config.reviewsHotelId || undefined,
            platform: config.reviewsPlatform || undefined,
          });
        } else {
          reportPayload = await this.reportsService.buildLeadsReport(tenantId, range);
        }

        const html = this.reportsService.renderEmailHtml(reportPayload);
        const subject =
          config.subject ||
          `${reportPayload.title} · ${range.from.toISOString().slice(0, 10)} – ${range.to.toISOString().slice(0, 10)}`;

        const attachments: Array<{
          filename: string;
          contentType: string;
          content: Buffer;
        }> = [];

        if (config.formatPdf) {
          const pdf = await this.reportsService.renderPdf(reportPayload);
          attachments.push({
            filename: 'report.pdf',
            contentType: 'application/pdf',
            content: pdf,
          });
        }
        if (config.formatXls) {
          const xls = await this.reportsService.renderXlsx(reportPayload);
          attachments.push({
            filename: 'report.xlsx',
            contentType:
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            content: xls,
          });
        }
        if (config.formatCsv) {
          const csv = await this.reportsService.renderCsv(reportPayload);
          attachments.push({
            filename: 'report.csv',
            contentType: 'text/csv; charset=utf-8',
            content: csv,
          });
        }

        if (channel === 'telegram') {
          const text = this.buildTelegramReportText(reportPayload);
          return await this.telegramCrmService.sendMessage(
            tenantId,
            config.botId,
            config.telegramUserId,
            text,
          );
        }

        const toRaw = config.to || '';
        const toList = String(toRaw)
          .split(',')
          .map((v: string) => v.trim())
          .filter(Boolean);
        if (!config.accountId) {
          throw new Error('Email accountId is required');
        }
        if (!toList.length) {
          throw new Error('Email recipients are required');
        }

        return await this.emailService.sendEmail(tenantId, {
          accountId: config.accountId,
          to: toList,
          subject,
          htmlBody: html,
          textBody: this.stripHtml(html),
          attachments,
        } as any);
      }

      case 'create_custom_object_record': {
        const targetObjectId = String(config.targetObjectId || '').trim();
        if (!targetObjectId) {
          throw new Error('create_custom_object_record: targetObjectId is required');
        }
        const sourceObjectId = triggerData.objectId;
        const recordId = triggerData.recordId;
        if (!sourceObjectId || !recordId) {
          throw new Error(
            'create_custom_object_record: use a custom object record trigger (objectId and recordId)',
          );
        }
        const fieldMap =
          config.fieldMap && typeof config.fieldMap === 'object'
            ? (config.fieldMap as Record<string, string>)
            : undefined;
        const duplicateKeyTargetField =
          config.duplicateKeyTargetField != null
            ? String(config.duplicateKeyTargetField).trim() || null
            : null;
        const skipDuplicates = config.skipDuplicates !== false;
        const omitAutoTargetKeys = Array.isArray(config.omitAutoTargetKeys)
          ? (config.omitAutoTargetKeys as unknown[]).map((x) => String(x || '').trim()).filter(Boolean)
          : undefined;
        return await this.customObjectsService.pushRecordsToBoard(tenantId, String(sourceObjectId), {
          targetObjectId,
          recordIds: [String(recordId)],
          fieldMap,
          omitAutoTargetKeys,
          duplicateKeyTargetField,
          skipDuplicates,
        });
      }

      case 'ai_office_task': {
        // Задача ИИ-отделу: отдел исполнит её сам (очередь, права, согласования — ai-office).
        const departmentId = String(config.departmentId || '').trim();
        if (!departmentId) throw new Error('ai_office_task: выберите ИИ-отдел');
        const title = this.interpolateString(String(config.title || ''), triggerData).trim();
        if (!title) throw new Error('ai_office_task: укажите название задачи');
        const details = this.interpolateString(String(config.details || ''), triggerData);
        // цепочки «отдел сдал задачу → автоматизация → задача другому отделу» ограничены по глубине
        const depth = Number(triggerData?.handoffDepth ?? -1) + 1;
        if (depth > 3) throw new Error('ai_office_task: слишком длинная цепочка задач между отделами');
        const { AiOfficeService } = await import('../ai-office/ai-office.service.js');
        const office = this.moduleRef.get(AiOfficeService, { strict: false });
        const base = {
          departmentId,
          priority: Number(config.priority) || 2,
          source: 'automation',
          sourceRef: `automation:${triggerData.automationId ?? ''}`,
          handoffDepth: Math.max(0, depth),
        };
        // «зависшие» лиды/сделки приходят одной сводкой — отделу нужна задача на каждую запись
        const digest = Array.isArray(triggerData?.leads) ? { type: 'lead', items: triggerData.leads } : Array.isArray(triggerData?.sales) ? { type: 'sale', items: triggerData.sales } : null;
        if (digest) {
          const ids: string[] = [];
          for (const item of digest.items.slice(0, 25)) {
            const data = { ...triggerData, [digest.type]: item };
            const t = await office.createTask(tenantId, {
              ...base,
              title: this.interpolateString(String(config.title || ''), data).trim() || title,
              details: this.interpolateString(String(config.details || ''), data),
              entityType: digest.type,
              entityId: String(item.id),
            });
            ids.push(t.id);
          }
          return { aiOfficeTaskIds: ids };
        }
        // входящее сообщение (почта/Telegram/WhatsApp) — задача про лида этого клиента + сам текст
        const msgLead = triggerData?.leadId ?? triggerData?.contact?.leadId ?? null;
        const isMessage = ['telegram_message', 'whatsapp_message', 'email'].includes(String(entityType));
        const incoming = isMessage
          ? String(triggerData?.message?.text ?? triggerData?.text ?? triggerData?.subject ?? '').slice(0, 2000)
          : '';
        const supported = ['lead', 'contact', 'company', 'project', 'task', 'sale', 'custom_object_record', 'helpdesk_ticket', 'product', 'reservation', 'hotel_reservation'];
        const recType = isMessage ? (msgLead ? 'lead' : null) : entityType && supported.includes(String(entityType)) ? String(entityType) : null;
        const recId = isMessage ? msgLead : recType && entityId ? entityId : null;
        if (isMessage && !recId) return { skipped: 'message is not linked to a lead' };
        const task = await office.createTask(tenantId, {
          ...base,
          title,
          details: incoming ? `${details}\n\n${incoming ? `Incoming message:\n${incoming}` : ''}` : details,
          entityType: recType,
          entityId: recId ? String(recId) : null,
        });
        return { aiOfficeTaskId: task.id };
      }

      // ── Связки модулей: запись из записи, повторный запуск не плодит дубли ──
      case 'create_deal':
      case 'create_project': {
        const kind: 'deal' | 'project' = type === 'create_deal' ? 'deal' : 'project';
        const src = await this.linkSource(tenantId, triggerData, entityType, entityId);
        if (!src.lead && !src.deal) {
          throw new Error(`${type}: нужен триггер по лиду${kind === 'project' ? ' или сделке' : ''}`);
        }
        if (kind === 'deal' && !src.lead) throw new Error('create_deal: нужен триггер по лиду');
        const projectRepo = this.automationRepo.manager.getRepository(Project);
        if (config.skipIfExists !== false) {
          const qb = projectRepo
            .createQueryBuilder('p')
            .where('p.tenantId = :tenantId', { tenantId })
            .andWhere('p.kind = :kind', { kind })
            .andWhere('p.isDeleted = false');
          if (src.deal) qb.andWhere(`(',' || COALESCE(p."relatedProjectIds", '') || ',') LIKE :rel`, { rel: `%,${src.deal.id},%` });
          else qb.andWhere('p.leadId = :leadId', { leadId: src.lead!.id });
          const existing = await qb.getOne();
          if (existing) return { skipped: true, reason: 'already_exists', projectId: existing.id, kind };
        }
        const from: any = src.deal ?? src.lead;
        const name = config.name
          ? this.interpolateString(String(config.name), triggerData).slice(0, 255)
          : String(from?.name || (kind === 'deal' ? 'Сделка' : 'Проект')).slice(0, 255);
        const owners: string[] = src.deal
          ? (src.deal.ownerUserIds || (src.deal.ownerUserId ? [src.deal.ownerUserId] : []))
          : (src.lead!.assignedUserIds?.length ? src.lead!.assignedUserIds : src.lead!.assignedUserId ? [src.lead!.assignedUserId] : []);
        const { ProjectsService } = await import('../projects/projects.service.js');
        const projects = this.moduleRef.get(ProjectsService, { strict: false });
        // воронка сделки (config.pipelineId): удалённая/чужая — основная; этап не из этой воронки — её первый этап
        let pipelineId: string | null = null;
        let status: string | undefined = config.status ? String(config.status) : undefined;
        if (kind === 'deal') {
          const { DealPipelinesService } = await import('../projects/deal-pipelines.service.js');
          const { ProjectStatusesService } = await import('../projects/project-statuses.service.js');
          const pipes = this.moduleRef.get(DealPipelinesService, { strict: false });
          const statuses = this.moduleRef.get(ProjectStatusesService, { strict: false });
          let statusKind = 'deal';
          if (config.pipelineId && config.pipelineId !== 'main') {
            try {
              statusKind = await pipes.statusKindFor(tenantId, String(config.pipelineId));
              pipelineId = String(config.pipelineId);
            } catch {
              pipelineId = null;
            }
          }
          if (status && !(await statuses.isValidValue(tenantId, status, statusKind))) status = undefined;
        }
        const created = await projects.createForTenant(
          tenantId,
          {
            name,
            kind,
            ...(kind === 'deal' ? { pipelineId } : {}),
            amount: config.copyAmount === false ? '0' : String(Number(from?.amount) || 0),
            currency: from?.currency || undefined,
            status: kind === 'deal' ? status : config.status ? String(config.status) : undefined,
            leadId: src.deal?.leadId ?? src.lead?.id ?? undefined,
            contactId: from?.contactId ?? undefined,
            companyId: from?.companyId ?? undefined,
            ownerUserIds: owners.length ? owners : undefined,
            ownerName: src.deal ? src.deal.ownerName ?? undefined : src.lead?.assignedTo ?? undefined,
            relatedProjectIds: src.deal ? [src.deal.id] : undefined,
          } as any,
          { name: 'Автоматизация' },
        );
        return { created: true, projectId: created.id, kind };
      }

      case 'create_sale': {
        const src = await this.linkSource(tenantId, triggerData, entityType, entityId);
        const { SalesService } = await import('../sales/sales.service.js');
        const sales = this.moduleRef.get(SalesService, { strict: false });
        if (src.deal) {
          const r = await sales.createFromDeal(tenantId, {
            id: src.deal.id,
            name: src.deal.name,
            amount: src.deal.amount,
            currency: src.deal.currency,
            leadId: src.deal.leadId,
            contactId: src.deal.contactId,
            ownerName: src.deal.ownerName,
          });
          return { saleId: r.sale.id, created: r.created };
        }
        if (src.lead) {
          const r = await sales.createFromLead(tenantId, src.lead);
          return { saleId: r.sale.id, created: r.created };
        }
        throw new Error('create_sale: нужен триггер по сделке или лиду');
      }

      case 'create_media_folder': {
        const project = triggerData.project?.id
          ? triggerData.project
          : entityType === 'project' && entityId
            ? await this.automationRepo.manager.getRepository(Project).findOne({ where: { id: String(entityId), tenantId } })
            : null;
        if (!project) throw new Error('create_media_folder: нужен триггер по проекту или сделке');
        const linked = await this.automationRepo.manager.query(
          `SELECT 1 FROM project_media_folders WHERE "tenantId" = $1 AND "projectId" = $2 LIMIT 1`,
          [tenantId, project.id],
        );
        if (linked?.length) return { skipped: true, reason: 'already_linked', projectId: project.id };
        const { ProjectMediaService } = await import('../media/project-media.service.js');
        const media = this.moduleRef.get(ProjectMediaService, { strict: false });
        const name = config.name ? this.interpolateString(String(config.name), triggerData) : project.name;
        await media.createForProject(tenantId, null, project.id, name, null);
        return { created: true, projectId: project.id };
      }

      case 'enroll_in_sequence':
      case 'stop_sequence': {
        const leadId = triggerData.leadId || triggerData.lead?.id || (entityType === 'lead' ? entityId : null);
        if (!leadId) {
          throw new Error(`${type}: в событии нет лида (используйте триггер по лиду или входящему сообщению лида)`);
        }
        const { SequencesService } = await import('../sequences/sequences.service.js');
        const sequences = this.moduleRef.get(SequencesService, { strict: false });
        if (type === 'enroll_in_sequence') {
          const sequenceId = String(config.sequenceId || '').trim();
          if (!sequenceId) throw new Error('enroll_in_sequence: выберите цепочку');
          const r = await sequences.enroll(tenantId, sequenceId, [String(leadId)], { via: 'automation' });
          if (!r.enrolled && r.skipped[0]) return { enrolled: 0, skipped: r.skipped[0].reason };
          return { enrolled: r.enrolled };
        }
        const stopped = await sequences.stopForLead(
          tenantId,
          String(leadId),
          config.sequenceId ? String(config.sequenceId) : null,
          'automation',
        );
        return { stopped };
      }

      case 'send_notification': {
        const title = config.title ? this.interpolateString(String(config.title), triggerData) : null;
        const body = this.interpolateString(String(config.body || config.message || ''), triggerData);
        if (!body) throw new Error('send_notification: текст уведомления не может быть пустым');

        const configuredIds = Array.isArray(config.userIds)
          ? config.userIds.map((id) => String(id || '').trim()).filter(Boolean)
          : [];
        const targetIds = await this.staffUsersService.resolveNotificationUserIdsForTenant(
          tenantId,
          configuredIds.length > 0 ? configuredIds : undefined,
        );

        if (!targetIds.length) return { notificationsSent: 0 };

        await this.notificationsService.create(tenantId, targetIds, title, body, {
          automationId: triggerData.automationId,
          triggeredAt: new Date().toISOString(),
        });

        return { notificationsSent: targetIds.length };
      }

      case 'create_jira_issue': {
        const connectionId = action.config.integrationConnectionId as string;
        const title = this.interpolateString(action.config.title as string || 'Задача из Lumiva CRM', triggerData);
        const description = this.interpolateString(action.config.description as string || '', triggerData);
        const projectKey = (action.config.projectKey as string || '').trim();
        if (!connectionId) throw new Error('create_jira_issue: укажите integrationConnectionId подключения Jira');
        const conn = await this.integrationsService.findEntityForTenant(tenantId, connectionId);
        const cfg = await this.jiraApi.resolveConfigAndPersist(conn);
        if (!cfg) throw new Error('create_jira_issue: подключение Jira не настроено (войдите через OAuth или укажите jiraUrl / email / apiToken)');
        const createdIssue = await this.jiraApi.createIssue(cfg, {
          summary: title,
          description,
          projectKey: projectKey || cfg.projectKey || '',
          issueType: (action.config.issueType as string) || 'Task',
        });
        const td = triggerData as Record<string, any>;
        const linkEntityType = td?.entityType as 'lead' | 'sale' | 'project' | undefined;
        const linkEntityId = td?.entityId as string | undefined;
        if (linkEntityType && linkEntityId) {
          await this.jiraLink.attach(tenantId, linkEntityType, linkEntityId, {
            key: createdIssue.key,
            url: createdIssue.url,
            connectionId,
          });
        }
        return { jiraIssueCreated: true, jiraIssueKey: createdIssue.key, jiraIssueUrl: createdIssue.url };
      }

      default:
        throw new Error(`Unknown action type: ${type}`);
    }
  }

  private async fireEntityStatusChangedEvent(
    tenantId: string,
    entityType: string,
    entity: any,
    oldStatus: unknown,
    newStatus: unknown,
  ): Promise<void> {
    try {
      if (entityType === 'lead') {
        await this.triggerAutomation(tenantId, TriggerEvent.LEAD_STATUS_CHANGED, {
          entityType: 'lead',
          entityId: entity.id,
          lead: entity,
          oldStatus,
          newStatus,
        });
      } else if (entityType === 'sale') {
        await this.triggerAutomation(tenantId, TriggerEvent.SALE_STATUS_CHANGED, {
          entityType: 'sale',
          entityId: entity.id,
          sale: entity,
          oldStatus,
          newStatus,
        });
      } else if (entityType === 'task') {
        await this.triggerAutomation(tenantId, TriggerEvent.TASK_STATUS_CHANGED, {
          entityType: 'task',
          entityId: entity.id,
          task: entity,
          companyId: entity.companyId,
          oldStatus,
          newStatus,
        });
      }
      // company/contact/project: нет отдельного *_STATUS_CHANGED события в TriggerEvent
      // и раньше при обычном редактировании через UI/сервис — не регрессия, а тот же
      // охват, что уже был вне автоматизаций.
    } catch (error) {
      console.error('Failed to trigger automation:', error);
    }
  }

  private async resolveAutomationActionTarget(
    tenantId: string,
    config: Record<string, any>,
    triggerData: any,
    fallbackEntityType?: string | null,
    fallbackEntityId?: string | null,
    fieldPath?: string,
  ): Promise<{ type: string; entity: any }> {
    const fieldEntityType = fieldPath ? this.getEntityTypeFromFieldPath(fieldPath) : null;
    const rawType =
      config.entityType ||
      config.targetEntityType ||
      fieldEntityType ||
      fallbackEntityType;
    const type = this.normalizeAutomationEntityType(rawType);
    if (!type) {
      throw new Error('Не удалось определить тип сущности для действия автоматизации');
    }
    const id =
      config.entityId ||
      config.targetEntityId ||
      config[`${type}Id`] ||
      triggerData[`${type}Id`] ||
      triggerData[type]?.id ||
      (this.normalizeAutomationEntityType(fallbackEntityType) === type
        ? fallbackEntityId
        : null);

    if (!id) {
      throw new Error('Не удалось определить сущность для действия автоматизации');
    }

    const entity = await this.loadAutomationActionEntity(tenantId, type, String(id));
    if (!entity) {
      throw new Error(`Сущность ${type} не найдена`);
    }

    return { type, entity };
  }

  private normalizeAutomationEntityType(value: unknown): string | null {
    const raw = String(value || '').trim().toLowerCase();
    const map: Record<string, string> = {
      lead: 'lead',
      leads: 'lead',
      contact: 'contact',
      contacts: 'contact',
      company: 'company',
      companies: 'company',
      sale: 'sale',
      sales: 'sale',
      project: 'project',
      projects: 'project',
      task: 'task',
      companytask: 'task',
      company_task: 'task',
      companytaskentity: 'task',
    };
    return map[raw] || null;
  }

  private getEntityTypeFromFieldPath(fieldPath: string): string | null {
    const [firstPart] = fieldPath.split('.');
    return this.normalizeAutomationEntityType(firstPart);
  }

  private stripEntityPrefix(fieldPath: string, entityType: string): string {
    const parts = fieldPath
      .split('.')
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length > 1 && this.normalizeAutomationEntityType(parts[0]) === entityType) {
      return parts.slice(1).join('.');
    }
    return parts.join('.');
  }

  private async loadAutomationActionEntity(
    tenantId: string,
    entityType: string,
    entityId: string,
  ): Promise<any | null> {
    switch (entityType) {
      case 'lead':
        return this.leadRepo.findOne({ where: { id: entityId, tenantId } });
      case 'contact':
        return this.contactRepo.findOne({ where: { id: entityId, tenantId } });
      case 'company':
        return this.companyRepo.findOne({ where: { id: entityId, tenantId } });
      case 'project':
        return this.projectRepo.findOne({ where: { id: entityId, tenantId } });
      case 'task':
        return this.companyTaskRepo.findOne({ where: { id: entityId, tenantId } });
      case 'sale':
        return this.saleRepo.findOne({ where: { id: entityId, tenantId } as any });
      default:
        return null;
    }
  }

  private async saveAutomationActionEntity(
    entityType: string,
    entity: any,
  ): Promise<any> {
    switch (entityType) {
      case 'lead':
        return this.leadRepo.save(entity);
      case 'contact':
        return this.contactRepo.save(entity);
      case 'company':
        return this.companyRepo.save(entity);
      case 'project':
        return this.projectRepo.save(entity);
      case 'task':
        return this.companyTaskRepo.save(entity);
      case 'sale':
        return this.saleRepo.save(entity);
      default:
        throw new Error(`Unsupported entity type: ${entityType}`);
    }
  }

  private setAutomationEntityField(entity: any, fieldPath: string, value: any): void {
    const parts = fieldPath
      .split('.')
      .map((part) => part.trim())
      .filter(Boolean);
    if (!parts.length) {
      throw new Error('Field is required');
    }

    const blockedFields = new Set(['id', 'tenantId', 'createdAt', 'updatedAt']);
    if (blockedFields.has(parts[0])) {
      throw new Error(`Поле ${parts[0]} нельзя обновлять из автоматизации`);
    }

    if (parts[0] === 'customFields' || parts[0] === 'meta' || parts[0] === 'rawPayload') {
      entity[parts[0]] =
        typeof entity[parts[0]] === 'object' && entity[parts[0]] !== null
          ? entity[parts[0]]
          : {};
      this.setNestedAutomationValue(entity[parts[0]], parts.slice(1), value);
      return;
    }

    if (parts.length === 1 && parts[0] in entity) {
      entity[parts[0]] = value;
      return;
    }

    entity.customFields =
      typeof entity.customFields === 'object' && entity.customFields !== null
        ? entity.customFields
        : {};
    this.setNestedAutomationValue(entity.customFields, parts, value);
  }

  private setNestedAutomationValue(target: Record<string, any>, parts: string[], value: any): void {
    if (!parts.length) {
      throw new Error('Field is required');
    }
    let current = target;
    for (let index = 0; index < parts.length - 1; index++) {
      const part = parts[index];
      if (typeof current[part] !== 'object' || current[part] === null || Array.isArray(current[part])) {
        current[part] = {};
      }
      current = current[part];
    }
    current[parts[parts.length - 1]] = value;
  }

  private getAutomationEntityTags(entity: any): string[] {
    if (Array.isArray(entity.tags)) {
      return entity.tags.filter((tag: unknown): tag is string => typeof tag === 'string');
    }
    const customTags = entity.customFields?.tags;
    if (Array.isArray(customTags)) {
      return customTags.filter((tag: unknown): tag is string => typeof tag === 'string');
    }
    return [];
  }

  private setAutomationEntityTags(entity: any, tags: string[]): void {
    if ('tags' in entity) {
      entity.tags = tags;
      return;
    }
    entity.customFields =
      typeof entity.customFields === 'object' && entity.customFields !== null
        ? entity.customFields
        : {};
    entity.customFields.tags = tags;
  }

  private async resolveStaffAssignment(
    tenantId: string,
    staffIds: string[],
  ): Promise<{ userIds: string[]; names: string[] }> {
    const selectedIds = [...new Set(staffIds.filter(Boolean))];
    if (!selectedIds.length) {
      return { userIds: [], names: [] };
    }
    const staff = await this.staffUsersService.listForTenant(tenantId);
    const selectedStaff = staff.filter((user: any) => selectedIds.includes(user.id));
    return {
      userIds: selectedStaff.map((user: any) => user.id),
      names: selectedStaff.map((user: any) => user.fullName || user.email).filter(Boolean),
    };
  }

  private assignAutomationEntityUsers(
    entity: any,
    assignment: { userIds: string[]; names: string[] },
  ): void {
    const firstUserId = assignment.userIds[0] ?? null;
    const firstName = assignment.names[0] ?? null;
    const names = assignment.names.join(', ') || null;

    if ('assignedUserIds' in entity) entity.assignedUserIds = assignment.userIds;
    if ('assignedToList' in entity) entity.assignedToList = assignment.names;
    if ('assignedUserId' in entity) entity.assignedUserId = firstUserId;
    if ('assignedTo' in entity) entity.assignedTo = names;
    if ('ownerUserIds' in entity) entity.ownerUserIds = assignment.userIds;
    if ('ownerUserId' in entity) entity.ownerUserId = firstUserId;
    if ('ownerName' in entity) entity.ownerName = names;
    if ('managerName' in entity) entity.managerName = names;

    const hasAssignmentField =
      'assignedUserId' in entity ||
      'ownerUserId' in entity ||
      'managerName' in entity;
    if (!hasAssignmentField) {
      throw new Error('Эта сущность не поддерживает назначение сотрудника');
    }

    if ('assignedTo' in entity && !entity.assignedTo) {
      entity.assignedTo = firstName;
    }
  }

  private normalizeCompanyTaskStatus(value: unknown): any {
    const status = String(value || 'todo').trim();
    if (status === 'open') return 'todo';
    if (['todo', 'in_progress', 'review', 'done', 'cancelled'].includes(status)) {
      return status;
    }
    return 'todo';
  }

  private resolveAutomationDueDate(value: unknown): string | null {
    if (value === null || value === undefined || value === '') {
      return null;
    }
    const raw = String(value).trim();
    const dayMatch = raw.match(/^\+?(\d+)(?:\s*d(?:ay)?s?)?$/i);
    if (dayMatch) {
      const days = Number(dayMatch[1]);
      const dueDate = new Date();
      dueDate.setDate(dueDate.getDate() + days);
      return dueDate.toISOString();
    }
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }

  private getValueAtPath(root: any, path: string): any {
    const parts = path
      .split('.')
      .map((p) => p.trim())
      .filter(Boolean);
    let cur = root;
    for (const p of parts) {
      if (cur == null) return undefined;
      cur = /^\d+$/.test(p) ? cur[Number(p)] : cur[p];
    }
    return cur;
  }

  /** Плоский список [путь, значение] для таблицы в Excel (ограничение по строкам). */
  private flattenKeyValues(
    obj: unknown,
    prefix: string,
    depth: number,
    maxRows: number,
    out: string[][],
  ): void {
    if (out.length >= maxRows) return;
    if (obj === null || obj === undefined) {
      out.push([prefix || '(null)', '']);
      return;
    }
    if (typeof obj !== 'object') {
      out.push([prefix || 'value', String(obj)]);
      return;
    }
    if (Array.isArray(obj)) {
      out.push([prefix || 'array', JSON.stringify(obj).slice(0, 8000)]);
      return;
    }
    const entries = Object.entries(obj as object);
    if (!entries.length) {
      out.push([prefix || 'object', '{}']);
      return;
    }
    for (const [k, v] of entries) {
      if (out.length >= maxRows) break;
      const key = prefix ? `${prefix}.${k}` : k;
      if (v !== null && typeof v === 'object' && !Array.isArray(v) && depth < 5) {
        this.flattenKeyValues(v, key, depth + 1, maxRows, out);
      } else if (Array.isArray(v)) {
        out.push([key, JSON.stringify(v).slice(0, 4000)]);
      } else {
        out.push([key, v === null || v === undefined ? '' : String(v)]);
      }
    }
  }

  private async bufferFromJsonExcel(payload: unknown): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Data');
    if (
      Array.isArray(payload) &&
      payload.length > 0 &&
      typeof payload[0] === 'object' &&
      payload[0] !== null &&
      !Array.isArray(payload[0])
    ) {
      const keySet = new Set<string>();
      for (const row of payload as object[]) {
        Object.keys(row).forEach((k) => keySet.add(k));
      }
      const keys = [...keySet];
      ws.addRow(keys);
      for (const row of payload as Record<string, unknown>[]) {
        ws.addRow(
          keys.map((k) => {
            const v = row[k];
            if (v === null || v === undefined) return '';
            if (typeof v === 'object') return JSON.stringify(v).slice(0, 2000);
            return String(v);
          }),
        );
      }
    } else {
      ws.addRow(['Путь', 'Значение']);
      const rows: string[][] = [];
      this.flattenKeyValues(payload, '', 0, 8000, rows);
      for (const r of rows) {
        ws.addRow(r);
      }
    }
    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  private async bufferFromJsonPdf(payload: unknown): Promise<Buffer> {
    return await new Promise((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('error', reject);
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      const text = JSON.stringify(payload, null, 2).slice(0, 120000);
      doc.fontSize(8).text(text, { width: 515 });
      doc.end();
    });
  }

  private buildTelegramReportText(report: {
    title: string;
    range: { from: Date; to: Date };
    summary: any;
    summaryLabels?: { total?: string; amount?: string; avg?: string };
    sections: any[];
  }) {
    const lines: string[] = [];
    lines.push(report.title);
    lines.push(`Период: ${report.range.from.toISOString().slice(0, 10)} – ${report.range.to.toISOString().slice(0, 10)}`);
    lines.push(`${report.summaryLabels?.total ?? 'Всего'}: ${report.summary.totalCount}`);
    if (report.summary.totalAmount !== undefined) {
      lines.push(
        `${report.summaryLabels?.amount ?? 'Сумма'}: ${report.summary.totalAmount.toFixed(2)} ${report.summary.currency ?? ''}`,
      );
    }
    if (report.summary.avgAmount !== undefined) {
      lines.push(
        `${report.summaryLabels?.avg ?? 'Среднее'}: ${report.summary.avgAmount.toFixed(2)} ${report.summary.currency ?? ''}`,
      );
    }
    report.sections.forEach((section) => {
      lines.push('');
      lines.push(section.title);
      section.rows.forEach((row: any) => {
        const amt =
          row.amount !== undefined && row.amount !== null && Number(row.amount) !== 0
            ? ` · ${Number(row.amount).toFixed(2)}`
            : '';
        lines.push(`- ${row.label}: ${row.count}${amt}`);
      });
    });
    return lines.join('\n');
  }

  private stripHtml(html: string) {
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  /**
   * Интерполировать строку с переменными из triggerData
   * Поддерживает {{field}} и {{entity.field}} синтаксис
   */
  private interpolateString(template: string, data: any): string {
    return template.replace(/\{\{([^}]+)\}\}/g, (match, path) => {
      const parts = path.trim().split('.');
      let value = data;
      for (const part of parts) {
        if (value === null || value === undefined) return match;
        value = value[part];
      }
      return value !== null && value !== undefined ? String(value) : match;
    });
  }

  /**
   * Маппинг entityType к NoteEntityType
   */
  private mapEntityTypeToNoteEntityType(entityType: string): NoteEntityType | null {
    const mapping: Record<string, NoteEntityType> = {
      contact: NoteEntityType.CONTACT,
      company: NoteEntityType.COMPANY,
      lead: NoteEntityType.LEAD,
      sale: NoteEntityType.SALE,
      project: NoteEntityType.PROJECT,
    };
    return mapping[entityType.toLowerCase()] || null;
  }

  /**
   * Пишет результат исходящего интеграционного действия (Bitrix/amoCRM/HubSpot/Mailchimp/
   * WhatsApp/Calendar и т.п.) заметкой на сущность-инициатор — чтобы факт отправки и то, что
   * вернула внешняя система, не терялись после выполнения сценария (иначе "подключили и забыли").
   */
  private async recordIntegrationResult(
    tenantId: string,
    entityType: string | null | undefined,
    entityId: string | null | undefined,
    params: { title: string; content: string },
  ): Promise<void> {
    if (!entityType || !entityId) return;
    const noteEntityType = this.mapEntityTypeToNoteEntityType(entityType);
    if (!noteEntityType) return;
    try {
      await this.notesService.create(
        tenantId,
        {
          entityType: noteEntityType,
          entityId,
          content: params.content,
          title: params.title,
          type: 'note' as any,
        },
        undefined,
        'automation',
      );
    } catch (e) {
      this.logger.warn(`recordIntegrationResult failed: ${(e as Error).message}`);
    }
  }

  /**
   * Получить историю выполнений
   */
  async getExecutions(
    tenantId: string,
    automationId?: string,
    limit: number = 100,
    status?: string,
  ): Promise<AutomationExecution[]> {
    const qb = this.executionRepo
      .createQueryBuilder('e')
      .leftJoinAndSelect('e.automation', 'a')
      .where('e.tenantId = :tenantId', { tenantId })
      .orderBy('e.createdAt', 'DESC')
      .take(Math.min(Math.max(limit, 1), 500));

    if (automationId) {
      qb.andWhere('e.automationId = :automationId', { automationId });
    }
    if (status) {
      qb.andWhere('e.status = :status', { status });
    }

    return qb.getMany();
  }

  async getUsageStats(tenantId: string, days = 30) {
    const since = new Date(Date.now() - days * 86400000);

    const [totalsRaw, byTrigger, topAutomations, totalAll, totalActive] =
      await Promise.all([
        this.executionRepo
          .createQueryBuilder('e')
          .select('e.status', 'status')
          .addSelect('COUNT(*)', 'cnt')
          .where('e.tenantId = :tenantId', { tenantId })
          .andWhere('e.createdAt >= :since', { since })
          .groupBy('e.status')
          .getRawMany(),
        this.executionRepo
          .createQueryBuilder('e')
          .select('e.triggerEvent', 'triggerEvent')
          .addSelect('COUNT(*)', 'cnt')
          .where('e.tenantId = :tenantId', { tenantId })
          .andWhere('e.createdAt >= :since', { since })
          .groupBy('e.triggerEvent')
          .orderBy('cnt', 'DESC')
          .limit(15)
          .getRawMany(),
        this.executionRepo
          .createQueryBuilder('e')
          .leftJoin('e.automation', 'a')
          .select('e.automationId', 'automationId')
          .addSelect('a.name', 'name')
          .addSelect('COUNT(*)', 'cnt')
          .where('e.tenantId = :tenantId', { tenantId })
          .andWhere('e.createdAt >= :since', { since })
          .groupBy('e.automationId')
          .addGroupBy('a.name')
          .orderBy('cnt', 'DESC')
          .limit(10)
          .getRawMany(),
        this.automationRepo.count({ where: { tenantId } }),
        this.automationRepo.count({ where: { tenantId, isActive: true } }),
      ]);

    const executions = {
      total: 0,
      success: 0,
      error: 0,
      pending: 0,
      skipped: 0,
    };
    for (const row of totalsRaw) {
      const c = Number(row.cnt);
      executions.total += c;
      const st = String(row.status || '');
      if (st === 'success') executions.success += c;
      else if (st === 'error') executions.error += c;
      else if (st === 'pending') executions.pending += c;
      else if (st === 'skipped') executions.skipped += c;
    }

    return {
      periodDays: days,
      since: since.toISOString(),
      executions,
      byTrigger: byTrigger.map((r) => ({
        triggerEvent: r.triggerEvent,
        count: Number(r.cnt),
      })),
      topAutomations: topAutomations.map((r) => ({
        automationId: r.automationId,
        name: r.name || '—',
        runs: Number(r.cnt),
      })),
      automations: {
        total: totalAll,
        active: totalActive,
      },
    };
  }
}
