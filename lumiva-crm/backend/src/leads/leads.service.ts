// src/leads/leads.service.ts
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, ILike, In } from 'typeorm';

import { Lead } from './lead.entity';
import { Site } from '../sites/site.entity';
import { CreateLeadDto } from './dto/create-lead.dto';
import { UpdateLeadDto } from './dto/update-lead.dto';
import { ConvertLeadDto } from './dto/convert-lead.dto';
import { Sale } from '../sales/sale.entity';
import { Project } from '../projects/project.entity';
import { AutomationsService } from '../automations/automations.service';
import { IntegrationsService } from '../integrations/integrations.service';
import { TriggerEvent } from '../automations/automation.entity';
import { isOriginAllowedForSite } from '../embed-forms/embed-origin.util';
import { AiEmployeesService } from '../ai-employees/ai-employees.service';
import { CrmDictionariesService } from '../crm-dictionaries/crm-dictionaries.service';
import { LeadActivityService } from './lead-activity.service';
import { ContactsService } from '../contacts/contacts.service';
import { Contact } from '../contacts/contact.entity';
import { CompaniesService } from '../companies/companies.service';
import { Company } from '../companies/company.entity';

// Типы для статистики (форма ответа под фронт)
export interface LeadStatusStat {
  status: string;
  count: number;
}

export interface LeadSourceStat {
  source: string;
  count: number;
}

export interface LeadCountryStat {
  country: string;
  count: number;
}

export interface LeadManagerStat {
  manager: string; // assignedTo или "Без ответственного"
  total: number;
  won: number;
  lost: number;
}

export interface LeadStats {
  total: number;
  byStatus: LeadStatusStat[];
  bySource: LeadSourceStat[];
  byCountry: LeadCountryStat[];
  byManager: LeadManagerStat[];
}

// ===== ROI по лидам (используется и для продаж, и для проектов) =====
type RoiCurrencyMode = 'native' | 'converted';

export interface LeadRoiRow {
  leadId: string;
  leadName: string | null;
  status: string | null;

  manager: string | null; // assignedTo
  channel: string | null; // source

  totalRevenue: number;
  dealsCount: number;

  firstDealAt: string | null;
  lastDealAt: string | null;

  currency: string;
  sourceCurrencies?: string[];
}

export interface LeadsRoiStats {
  currency: string;          // базовая валюта отчёта
  currencyMode?: RoiCurrencyMode;
  displayCurrency?: string;
  totalRevenue: number;      // total по всем лидам
  leadsWithRevenue: number;  // кол-во лидов, давших деньги
  dealsCount: number;        // всего сделок/проектов
  avgCheck: number;          // средний чек (сделка/проект)
  from?: string | null;
  to?: string | null;
  items: LeadRoiRow[];
}

type RoiCurrencyOptions = {
  currencyMode?: RoiCurrencyMode;
  displayCurrency?: string;
  rates?: string;
};

// ===== Утраты (lost) =====
export interface LostLeadManagerStat {
  manager: string;
  lost: number;
  amount: number;
}

export interface LostLeadItem {
  leadId: string;
  leadName: string | null;
  manager: string | null;
  lostReason: string | null;
  amount: number;
  currency: string;
  createdAt: string;
}

export interface LostLeadsStats {
  totalLost: number;
  totalAmount: number;
  currency: string;
  byManager: LostLeadManagerStat[];
  /** Разбивка по причинам проигрыша (ключ справочника; null — без причины). */
  byReason: Array<{ reason: string | null; lost: number; amount: number }>;
  items: LostLeadItem[];
}

@Injectable()
export class LeadsService {
  constructor(
    @InjectRepository(Lead)
    private readonly leadsRepo: Repository<Lead>,

    @InjectRepository(Site)
    private readonly sitesRepo: Repository<Site>,

    @InjectRepository(Sale)
    private readonly salesRepo: Repository<Sale>,

    @InjectRepository(Project)
    private readonly projectsRepo: Repository<Project>,

    @Inject(forwardRef(() => AutomationsService))
    private readonly automationsService: AutomationsService,

    @Inject(forwardRef(() => IntegrationsService))
    private readonly integrationsService: IntegrationsService,

    @Inject(forwardRef(() => AiEmployeesService))
    private readonly aiEmployeesService: AiEmployeesService,

    private readonly leadActivityService: LeadActivityService,

    private readonly crmDictionaries: CrmDictionariesService,

    private readonly contactsService: ContactsService,
    private readonly companiesService: CompaniesService,
  ) {}

  /**
   * Двусторонняя связка лид ↔ контакт ↔ компания. Контакт принадлежит компании через
   * contact.companyId (по нему компания показывает своих контактов, а контакт — свою компанию),
   * поэтому лид с парой «контакт + компания» не должен оставлять контакт «без компании»:
   *  - у лида есть компания, а у контакта нет → контакт получает эту компанию;
   *  - у лида нет компании, а у контакта есть → лид получает компанию контакта.
   * Контакт другой компании не перепривязывается (это осознанный выбор пользователя).
   */
  private async syncContactCompanyLink(tenantId: string, lead: Lead): Promise<void> {
    if (!lead.contactId) return;
    try {
      const contact = await this.contactsService.findOne(tenantId, lead.contactId);
      if (lead.companyId && !contact.companyId) {
        await this.companiesService.findOne(tenantId, lead.companyId); // компания должна быть этого тенанта
        await this.contactsService.update(tenantId, contact.id, { companyId: lead.companyId });
      } else if (!lead.companyId && contact.companyId) {
        lead.companyId = contact.companyId;
        await this.leadsRepo.update({ id: lead.id, tenantId }, { companyId: contact.companyId });
      }
    } catch (e) {
      console.error('Lead contact/company link sync failed:', e);
    }
  }

  /** meta.deleted — корзина; не участвует в агрегатах и ROI */
  private isLeadMetaDeleted(lead: Pick<Lead, 'meta'>): boolean {
    const m = lead.meta as { deleted?: boolean } | null | undefined;
    return Boolean(m?.deleted);
  }

  /** meta.deleted | meta.archived — как операционный список без архива */
  private isLeadOmittedFromDashboardStats(lead: Pick<Lead, 'meta'>): boolean {
    const m = lead.meta as { deleted?: boolean; archived?: boolean } | null | undefined;
    return Boolean(m?.deleted || m?.archived);
  }

  // ====== PRIVATE (CRM) ======

  private normalizeAssignees(dto: {
    assignedUserId?: string | null;
    assignedUserIds?: string[] | null;
    assignedTo?: string | null;
    assignedToList?: string[] | null;
  }) {
    const idsFromList = Array.isArray(dto.assignedUserIds)
      ? dto.assignedUserIds.filter(Boolean)
      : [];
    const namesFromList = Array.isArray(dto.assignedToList)
      ? dto.assignedToList.filter(Boolean)
      : [];
    const ids = idsFromList.length
      ? idsFromList
      : dto.assignedUserId
        ? [dto.assignedUserId]
        : [];
    const names = namesFromList.length
      ? namesFromList
      : dto.assignedTo
        ? [dto.assignedTo]
        : [];
    return {
      assignedUserIds: ids.length ? ids : null,
      assignedToList: names.length ? names : null,
      assignedUserId: ids.length ? ids[0] : dto.assignedUserId ?? null,
      assignedTo: names.length ? names.join(', ') : dto.assignedTo ?? null,
    };
  }

  async listForTenant(tenantId: string): Promise<Lead[]> {
    const leads = await this.leadsRepo.find({
      where: { tenantId },
      order: { createdAt: 'DESC' },
    });
    const commentsCounts = await this.leadActivityService.getCommentsCountByTenant(tenantId);
    for (const lead of leads) {
      lead.commentsCount = commentsCounts[lead.id] ?? 0;
    }
    return leads;
  }

  async findOneForTenant(tenantId: string, id: string): Promise<Lead> {
    const lead = await this.leadsRepo.findOne({
      where: { id, tenantId },
    });

    if (!lead) {
      throw new NotFoundException('Lead not found');
    }
    return lead;
  }

  async getLeadWithProjects(
    tenantId: string,
    id: string,
  ): Promise<Lead | null> {
    return this.leadsRepo.findOne({
      where: { id, tenantId },
      relations: ['projects'],
    });
  }

  async createForTenant(
    tenantId: string,
    dto: CreateLeadDto,
    actorUserId?: string | null,
  ): Promise<Lead> {
    const normalizedAssignees = this.normalizeAssignees(dto);
    if (dto.status) await this.crmDictionaries.assertLeadStatus(tenantId, dto.status);
    const lead = this.leadsRepo.create({
      tenantId,
      siteId: dto.siteId ?? null,

      name: dto.name ?? null,
      phone: dto.phone ?? null,
      email: dto.email ?? null,
      country: dto.country ?? null,

      status: dto.status ?? 'new',
      source: dto.source ?? 'crm',

      utmSource: dto.utmSource ?? null,
      utmMedium: dto.utmMedium ?? null,
      utmCampaign: dto.utmCampaign ?? null,
      utmContent: dto.utmContent ?? null,
      utmTerm: dto.utmTerm ?? null,

      // ответственный
      assignedUserId: normalizedAssignees.assignedUserId,
      assignedUserIds: normalizedAssignees.assignedUserIds,
      assignedTo: normalizedAssignees.assignedTo,
      assignedToList: normalizedAssignees.assignedToList,

      // связи
      contactId: dto.contactId ?? null,
      companyId: dto.companyId ?? null,

      meta: dto.meta ?? null,
      customFields: dto.customFields ?? null,

      amount: dto.amount ?? '0',
      // без валюты — основная валюта компании (LeadDefaultCurrencySubscriber)
      currency: dto.currency || undefined,
      lostReason: dto.lostReason ?? null,
      lostReasonNote: dto.lostReasonNote ?? null,
      tags: dto.tags ? await this.crmDictionaries.cleanLeadTags(tenantId, dto.tags) : [],
      tasks: dto.tasks ?? null,
      comments: dto.comments ?? null,
    });

    const saved = await this.leadsRepo.save(lead);
    await this.syncContactCompanyLink(tenantId, saved);

    try {
      const m = (saved.meta as { meetings?: unknown[] } | null)?.meetings;
      if (Array.isArray(m) && m.length > 0) {
        void this.integrationsService
          .onLeadMeetingsChanged(tenantId, saved, null)
          .catch(() => undefined);
      }
    } catch {
      /* ignore calendar sync */
    }

    // Триггерим автоматизацию
    try {
      await this.automationsService.triggerAutomation(
        tenantId,
        TriggerEvent.LEAD_CREATED,
        {
          entityType: 'lead',
          entityId: saved.id,
          lead: saved,
        },
      );
    } catch (error) {
      console.error('Failed to trigger automation:', error);
    }

    void this.aiEmployeesService.onLeadCreated(tenantId, saved.id).catch(() => undefined);

    try {
      await this.leadActivityService.add({
        tenantId,
        leadId: saved.id,
        type: 'created',
        userId: actorUserId ?? null,
      });
    } catch (error) {
      console.error('Failed to log lead activity:', error);
    }

    return saved;
  }

  async updateForTenant(
    tenantId: string,
    id: string,
    dto: UpdateLeadDto,
    actorUserId?: string | null,
    opts?: { enforceRules?: boolean },
  ): Promise<Lead> {
    const lead = await this.findOneForTenant(tenantId, id);
    // ВАЖНО: захватываем ДО применения патча ниже — иначе oldStatus/oldAssignedTo будут уже
    // новыми значениями (lead.status и т.п. мутируются в этом же объекте несколькими строками
    // ниже), и сравнение "изменился ли статус" всегда будет ложным.
    const oldStatus = lead.status;
    const oldAssignedTo = lead.assignedTo;
    const oldAssignedUserId = lead.assignedUserId;
    const previousMeetings = Array.isArray((lead.meta as { meetings?: unknown[] })?.meetings)
      ? JSON.parse(
          JSON.stringify((lead.meta as { meetings?: unknown[] }).meetings),
        )
      : null;

    // базовые поля
    if (dto.name !== undefined) lead.name = dto.name;
    if (dto.phone !== undefined) lead.phone = dto.phone;
    if (dto.email !== undefined) lead.email = dto.email;
    if (dto.country !== undefined) lead.country = dto.country;
    if (dto.status !== undefined && dto.status !== lead.status) {
      await this.crmDictionaries.assertLeadStatus(tenantId, dto.status);
    }
    if (dto.status !== undefined) lead.status = dto.status;
    if (dto.lostReason !== undefined) lead.lostReason = dto.lostReason || null;
    if (dto.lostReasonNote !== undefined) lead.lostReasonNote = dto.lostReasonNote?.trim() || null;
    if (dto.tags !== undefined) lead.tags = await this.crmDictionaries.cleanLeadTags(tenantId, dto.tags || []);
    if (dto.source !== undefined) lead.source = dto.source;
    if (dto.utmSource !== undefined) lead.utmSource = dto.utmSource;
    if (dto.utmMedium !== undefined) lead.utmMedium = dto.utmMedium;
    if (dto.utmCampaign !== undefined) lead.utmCampaign = dto.utmCampaign;
    if (dto.utmContent !== undefined) lead.utmContent = dto.utmContent;
    if (dto.utmTerm !== undefined) lead.utmTerm = dto.utmTerm;
    if (dto.meta !== undefined) lead.meta = dto.meta;
    if (dto.customFields !== undefined) lead.customFields = dto.customFields;
    if (dto.siteId !== undefined) lead.siteId = dto.siteId;
    if (dto.contactId !== undefined) lead.contactId = dto.contactId ?? null;
    if (dto.companyId !== undefined) lead.companyId = dto.companyId ?? null;
    if (dto.amount !== undefined) lead.amount = dto.amount;
    if (dto.currency !== undefined) lead.currency = dto.currency;
    if (dto.tasks !== undefined) lead.tasks = dto.tasks;
    if (dto.comments !== undefined) lead.comments = dto.comments as any;

    // ответственный
    const shouldUpdateAssignees =
      dto.assignedUserId !== undefined ||
      dto.assignedUserIds !== undefined ||
      dto.assignedTo !== undefined ||
      dto.assignedToList !== undefined;
    if (shouldUpdateAssignees) {
      const normalizedAssignees = this.normalizeAssignees(dto);
      lead.assignedUserId = normalizedAssignees.assignedUserId;
      lead.assignedUserIds = normalizedAssignees.assignedUserIds;
      lead.assignedTo = normalizedAssignees.assignedTo;
      lead.assignedToList = normalizedAssignees.assignedToList;
    }

    // Причина проигрыша живёт только у проигранного лида; правила компании — только для ручных изменений
    const outcomes = await this.crmDictionaries.leadOutcomes(tenantId);
    if (!outcomes.isLost(lead.status)) {
      lead.lostReason = null;
      lead.lostReasonNote = null;
    }
    const statusChanged = dto.status !== undefined && dto.status !== oldStatus;
    if (opts?.enforceRules && (statusChanged || dto.lostReason !== undefined)) {
      await this.crmDictionaries.assertLeadRules(tenantId, lead);
    }

    const wasTrash = this.isLeadMetaDeleted(lead);
    const saved = await this.leadsRepo.save(lead);
    if (dto.contactId !== undefined || dto.companyId !== undefined) {
      await this.syncContactCompanyLink(tenantId, saved);
    }
    const nowTrash = this.isLeadMetaDeleted(saved);

    // Перевели лида в корзину — отвязать продажи (новые заказы не должны цепляться к «удалённым»)
    if (!wasTrash && nowTrash) {
      await this.salesRepo
        .createQueryBuilder()
        .update(Sale)
        .set({ leadId: null })
        .where('tenantId = :tid', { tid: tenantId })
        .andWhere('leadId = :lid', { lid: saved.id })
        .execute();
    }

    // Триггерим автоматизацию для обновления
    try {
      await this.automationsService.triggerAutomation(
        tenantId,
        TriggerEvent.LEAD_UPDATED,
        {
          entityType: 'lead',
          entityId: saved.id,
          lead: saved,
          changes: dto,
        },
      );

      // Если изменился статус, триггерим отдельное событие
      if (dto.status !== undefined && dto.status !== oldStatus) {
        await this.automationsService.triggerAutomation(
          tenantId,
          TriggerEvent.LEAD_STATUS_CHANGED,
          {
            entityType: 'lead',
            entityId: saved.id,
            lead: saved,
            oldStatus,
            newStatus: dto.status,
          },
        );
      }

      // Если изменился ответственный
      if (
        dto.assignedUserId !== undefined ||
        dto.assignedUserIds !== undefined ||
        dto.assignedTo !== undefined ||
        dto.assignedToList !== undefined
      ) {
        await this.automationsService.triggerAutomation(
          tenantId,
          TriggerEvent.LEAD_ASSIGNED,
          {
            entityType: 'lead',
            entityId: saved.id,
            lead: saved,
          },
        );
      }
    } catch (error) {
      console.error('Failed to trigger automation:', error);
    }

    try {
      if (dto.meta !== undefined) {
        void this.integrationsService
          .onLeadMeetingsChanged(tenantId, saved, previousMeetings)
          .catch(() => undefined);
      }
    } catch {
      /* ignore calendar sync */
    }

    try {
      if (dto.status !== undefined && dto.status !== oldStatus) {
        await this.leadActivityService.add({
          tenantId,
          leadId: saved.id,
          type: 'status_changed',
          userId: actorUserId ?? null,
          fromValue: oldStatus,
          toValue: saved.status,
        });
      }

      if (shouldUpdateAssignees && saved.assignedUserId !== oldAssignedUserId) {
        // assignedTo — это display-имя, которое передаёт вызывающая сторона (не резолвится
        // сервером) и не всегда присутствует в патче — поэтому сравниваем реальный id, а для
        // отображения в истории берём имя, если оно было передано, иначе сам id.
        await this.leadActivityService.add({
          tenantId,
          leadId: saved.id,
          type: 'assignee_changed',
          userId: actorUserId ?? null,
          fromValue: oldAssignedTo || oldAssignedUserId || null,
          toValue: saved.assignedTo || saved.assignedUserId || null,
        });
      }
    } catch (error) {
      console.error('Failed to log lead activity:', error);
    }

    return saved;
  }

  /**
   * Конвертация лида в клиента: находит-или-создаёт Contact (по phone/email,
   * приоритет телефону — как в resolveLeadAndContact для bookings/sales) и,
   * если указано явно, Company. Никогда не угадывает компанию по имени лида —
   * на Lead нет отдельного поля названия компании, только связь через
   * companyId/уже привязанный контакт.
   */
  async convertForTenant(
    tenantId: string,
    id: string,
    dto: ConvertLeadDto,
    actorUserId?: string | null,
  ): Promise<{
    lead: Lead;
    contact: Contact;
    company: Company | null;
    contactCreated: boolean;
    companyCreated: boolean;
  }> {
    const lead = await this.findOneForTenant(tenantId, id);

    // ---- Company: явная связь на лиде побеждает; иначе — только если явно указано имя ----
    let company: Company | null = null;
    let companyCreated = false;
    if (lead.companyId) {
      company = await this.companiesService.findOne(tenantId, lead.companyId);
    } else if (dto.companyName?.trim()) {
      const name = dto.companyName.trim();
      company = await this.companiesService.findByNameOrWebsite(tenantId, name);
      if (!company) {
        company = await this.companiesService.create(
          tenantId,
          {
            name,
            taxId: dto.taxId,
            industry: dto.industry,
            size: dto.size,
            phone: lead.phone || undefined,
            email: lead.email || undefined,
            country: lead.country || undefined,
          },
          actorUserId,
        );
        companyCreated = true;
      }
    }

    // ---- Contact: явная связь на лиде побеждает; иначе матч по phone/email; иначе создаём ----
    // Три сервиса (Companies/Contacts/Leads), три собственных репозитория — единой БД-транзакции
    // на весь convertForTenant() не сделать без сквозного EntityManager через все три. Раз
    // компания уже могла быть создана шагом выше — при падении шага контакта подчищаем её сами
    // (best-effort компенсация), а не оставляем безымянный сиротский Company навсегда.
    let contact: Contact;
    let contactCreated = false;
    try {
      if (lead.contactId) {
        contact = await this.contactsService.findOne(tenantId, lead.contactId);
      } else {
        const phone = lead.phone?.trim() || undefined;
        const email = lead.email?.trim() || undefined;
        const existing =
          (phone && (await this.contactsService.findByEmailOrPhone(tenantId, undefined, phone))) ||
          (email && (await this.contactsService.findByEmailOrPhone(tenantId, email, undefined))) ||
          null;
        if (existing) {
          contact = existing;
        } else {
          const [firstName, ...rest] = (lead.name || '').trim().split(/\s+/).filter(Boolean);
          contact = await this.contactsService.create(
            tenantId,
            {
              firstName: firstName || undefined,
              lastName: rest.length ? rest.join(' ') : undefined,
              email,
              phone,
              country: lead.country || undefined,
              companyId: company?.id,
              position: dto.position,
              city: dto.city,
              telegram: dto.telegram,
              linkedin: dto.linkedin,
              status: 'active',
            },
            actorUserId,
          );
          contactCreated = true;
        }
      }
    } catch (error) {
      if (companyCreated && company) {
        await this.companiesService.delete(tenantId, company.id).catch(() => undefined);
      }
      throw error;
    }

    // Если компания не указана явно, но у найденного/созданного контакта она уже есть —
    // используем её, а не оставляем лид без компании.
    if (!company && contact.companyId) {
      company = await this.companiesService.findOne(tenantId, contact.companyId);
    }

    // ---- Привязка обратно к лиду — идемпотентно, никогда не перезаписываем уже заполненное ----
    const patch: UpdateLeadDto = {};
    if (!lead.contactId) patch.contactId = contact.id;
    if (!lead.companyId && company) patch.companyId = company.id;
    if (dto.markWon && !(await this.crmDictionaries.leadOutcomes(tenantId)).isWon(lead.status)) patch.status = 'won';

    const updatedLead = Object.keys(patch).length
      ? await this.updateForTenant(tenantId, id, patch)
      : lead;

    return { lead: updatedLead, contact, company, contactCreated, companyCreated };
  }

  async removeForTenant(tenantId: string, id: string): Promise<void> {
  const lead = await this.findOneForTenant(tenantId, id);

  // ⛔ защита от FK-ошибок: не удаляем если привязаны продажи/проекты
  const salesCount = await this.salesRepo.count({ where: { leadId: lead.id } as any });
  const projectsCount = await this.projectsRepo.count({ where: { leadId: lead.id } as any });

  if (salesCount > 0 || projectsCount > 0) {
    throw new BadRequestException(
      `Нельзя удалить лид: есть связи (sales=${salesCount}, projects=${projectsCount}). Сначала отвяжи/удали продажи или проекты.`,
    );
  }

  await this.leadsRepo.remove(lead);
  }

  // ====== PUBLIC (сайты, формы, WP / CF7) ======

  /**
   * Создание лида из публичного API `/v1/public/leads`.
   * Только с валидным apiToken сайта; вызов только с tenantId без секрета отключён.
   */
  async createFromPublic(
    dto: any,
    referer?: string | null,
    origin?: string | null,
  ): Promise<Lead> {
    let tenantId: string;
    let siteId: string | null = null;

    if (!dto?.apiToken) {
      throw new BadRequestException('apiToken is required');
    }

    const site = await this.sitesRepo.findOne({
      where: { apiToken: dto.apiToken },
    });

    if (!site) {
      throw new BadRequestException('Invalid apiToken');
    }

    tenantId = site.tenantId;
    siteId = site.id;

    const relaxed =
      process.env.EMBED_RELAXED_ORIGIN === '1' || process.env.NODE_ENV === 'test';
    if (!relaxed && !isOriginAllowedForSite(site.domain, origin || undefined, referer || undefined)) {
      throw new ForbiddenException({
        code: 'ORIGIN_NOT_ALLOWED',
        message: 'Request origin does not match registered site domain',
      });
    }

    const meta = {
      ...(dto.meta || {}),
      message: dto.message ?? dto.meta?.message ?? undefined,
      channel: dto.channel ?? dto.source ?? 'cf7',
    };

    const {
      utmSource,
      utmMedium,
      utmCampaign,
      utmContent,
      utmTerm,
    } = this.extractUtm(dto, referer);

    const lead = this.leadsRepo.create({
      tenantId,
      siteId,

      name: dto.name ?? null,
      phone: dto.phone ?? null,
      email: dto.email ?? null,
      country: dto.country ?? null,

      status: dto.status ?? 'new',
      source: dto.source ?? dto.channel ?? 'web',

      utmSource,
      utmMedium,
      utmCampaign,
      utmContent,
      utmTerm,

      // из публичных форм обычно ответственный не проставляется
      assignedUserId: null,
      assignedUserIds: null,
      assignedTo: null,
      assignedToList: null,

      meta,
    });

    return this.leadsRepo.save(lead);
  }

  /**
   * Лид с веб-формы (модуль embed-forms), после публичной валидации.
   */
  async createFromEmbedForm(args: {
    tenantId: string;
    siteId: string;
    formId: string;
    publicId: string;
    formName: string;
    templateKey: string;
    referer: string | null;
    fieldValues: Record<string, unknown>;
  }): Promise<Lead> {
    const fv = { ...args.fieldValues };
    const files = fv['__files'] as
      | Array<{ name: string; path: string; id: string }>
      | undefined;
    if ('__files' in fv) {
      delete fv['__files'];
    }

    const name = (fv['name'] as string) || null;
    const email = (fv['email'] as string) || null;
    const phone = (fv['phone'] as string) || null;

    const textMsg =
      (fv['message'] as string) ||
      (fv['topic'] as string) ||
      (fv['brief'] as string) ||
      '';

    const {
      utmSource,
      utmMedium,
      utmCampaign,
      utmContent,
      utmTerm,
    } = this.extractUtm({}, args.referer);

    const meta: Record<string, unknown> = {
      ...(Object.keys(fv).length ? { embedFormPayload: fv } : {}),
      embedForm: {
        formId: args.formId,
        publicId: args.publicId,
        formName: args.formName,
        templateKey: args.templateKey,
        attachments: files ?? [],
      },
      message: textMsg || undefined,
    };

    const lead = this.leadsRepo.create({
      tenantId: args.tenantId,
      siteId: args.siteId,
      name,
      phone,
      email,
      country: (fv['country'] as string) || null,
      status: 'new',
      source: 'embed_form',
      utmSource,
      utmMedium,
      utmCampaign,
      utmContent,
      utmTerm,
      assignedUserId: null,
      assignedUserIds: null,
      assignedTo: null,
      assignedToList: null,
      meta,
    });

    return this.leadsRepo.save(lead);
  }

  private extractUtm(dto: any, referer?: string | null) {
    const utm = dto?.utm || dto?.meta?.utm || {};
    let utmSource =
      dto.utmSource ??
      dto.utm_source ??
      dto?.meta?.utmSource ??
      dto?.meta?.utm_source ??
      utm.utmSource ??
      utm.utm_source ??
      null;
    let utmMedium =
      dto.utmMedium ??
      dto.utm_medium ??
      dto?.meta?.utmMedium ??
      dto?.meta?.utm_medium ??
      utm.utmMedium ??
      utm.utm_medium ??
      null;
    let utmCampaign =
      dto.utmCampaign ??
      dto.utm_campaign ??
      dto?.meta?.utmCampaign ??
      dto?.meta?.utm_campaign ??
      utm.utmCampaign ??
      utm.utm_campaign ??
      null;
    let utmContent =
      dto.utmContent ??
      dto.utm_content ??
      dto?.meta?.utmContent ??
      dto?.meta?.utm_content ??
      utm.utmContent ??
      utm.utm_content ??
      null;
    let utmTerm =
      dto.utmTerm ??
      dto.utm_term ??
      dto?.meta?.utmTerm ??
      dto?.meta?.utm_term ??
      utm.utmTerm ??
      utm.utm_term ??
      null;

    const candidates = [
      dto.pageUrl,
      dto.page_url,
      dto.url,
      dto.page,
      dto.referrer,
      dto.referer,
      dto?.meta?.pageUrl,
      dto?.meta?.page_url,
      dto?.meta?.url,
      dto?.meta?.page,
      dto?.meta?.referrer,
      dto?.meta?.referer,
      referer,
    ];

    for (const candidate of candidates) {
      if (
        utmSource &&
        utmMedium &&
        utmCampaign &&
        utmContent &&
        utmTerm
      ) {
        break;
      }
      const parsed = this.parseUtmFromUrl(candidate);
      if (!utmSource && parsed.utmSource) utmSource = parsed.utmSource;
      if (!utmMedium && parsed.utmMedium) utmMedium = parsed.utmMedium;
      if (!utmCampaign && parsed.utmCampaign) utmCampaign = parsed.utmCampaign;
      if (!utmContent && parsed.utmContent) utmContent = parsed.utmContent;
      if (!utmTerm && parsed.utmTerm) utmTerm = parsed.utmTerm;
    }

    return { utmSource, utmMedium, utmCampaign, utmContent, utmTerm };
  }

  private parseUtmFromUrl(value?: string | null) {
    if (!value) return {};
    try {
      const url = value.startsWith('http')
        ? new URL(value)
        : new URL(value, 'https://example.com');
      return {
        utmSource: url.searchParams.get('utm_source') || null,
        utmMedium: url.searchParams.get('utm_medium') || null,
        utmCampaign: url.searchParams.get('utm_campaign') || null,
        utmContent: url.searchParams.get('utm_content') || null,
        utmTerm: url.searchParams.get('utm_term') || null,
      };
    } catch {
      return {};
    }
  }

  // ====== SEARCH ДЛЯ ПРИВЯЗКИ ЗАКАЗОВ К ЛИДАМ ======
  async searchForTenant(
    tenantId: string,
    q: string,
    limit = 10,
  ): Promise<Lead[]> {
    const term = q.trim();
    if (!term) return [];

    const batch = await this.leadsRepo.find({
      where: [
        { tenantId, name: ILike(`%${term}%`) },
        { tenantId, email: ILike(`%${term}%`) },
        { tenantId, phone: ILike(`%${term}%`) },
      ],
      order: { createdAt: 'DESC' },
      take: Math.min(limit * 6, 120),
    });
    return batch
      .filter((l) => !this.isLeadOmittedFromDashboardStats(l))
      .slice(0, limit);
  }

  // ====== СТАТИСТИКА ДЛЯ ДАШБОРДА ======
  async getStatsForTenant(
    tenantId: string,
    from?: string,
    to?: string,
    restrictToLeadIds?: string[] | null,
  ): Promise<LeadStats> {
    // БЕЗ QueryBuilder — чтобы не ловить alias-ошибки
    const restrictSet = restrictToLeadIds ? new Set(restrictToLeadIds) : null;
    const all = (await this.listForTenant(tenantId)).filter(
      (l) => !this.isLeadOmittedFromDashboardStats(l) && (!restrictSet || restrictSet.has(l.id)),
    );

    let leads = all;

    if (from || to) {
      const fromDate = from ? new Date(from) : null;
      const toDate = to ? new Date(to) : null;

      // включительно по "to" до конца дня
      let toEnd: Date | null = null;
      if (toDate) {
        toEnd = new Date(toDate);
        toEnd.setHours(23, 59, 59, 999);
      }

      leads = all.filter((l) => {
        const created =
          l.createdAt instanceof Date
            ? l.createdAt
            : new Date((l as any).createdAt);

        if (fromDate && created < fromDate) return false;
        if (toEnd && created > toEnd) return false;
        return true;
      });
    }

    const total = leads.length;
    const outcomes = await this.crmDictionaries.leadOutcomes(tenantId);

    const byStatusMap = new Map<string, number>();
    const bySourceMap = new Map<string, number>();
    const byCountryMap = new Map<string, number>();
    const byManagerMap = new Map<
      string,
      { total: number; won: number; lost: number }
    >();

    for (const lead of leads) {
      const status = (lead.status as string) || 'unknown';
      byStatusMap.set(status, (byStatusMap.get(status) ?? 0) + 1);

      const source = (lead.source as string) || 'unknown';
      bySourceMap.set(source, (bySourceMap.get(source) ?? 0) + 1);

      const country = (lead.country as string) || '';
      byCountryMap.set(country, (byCountryMap.get(country) ?? 0) + 1);

      const managerKey = lead.assignedTo?.trim() || 'Без ответственного';
      const row =
        byManagerMap.get(managerKey) ?? { total: 0, won: 0, lost: 0 };

      row.total += 1;
      if (outcomes.isWon(lead.status)) row.won += 1;
      if (outcomes.isLost(lead.status)) row.lost += 1;

      byManagerMap.set(managerKey, row);
    }

    const byStatus: LeadStatusStat[] = Array.from(
      byStatusMap.entries(),
    ).map(([status, count]) => ({ status, count }));

    const bySource: LeadSourceStat[] = Array.from(
      bySourceMap.entries(),
    ).map(([source, count]) => ({ source, count }));

    const byCountry: LeadCountryStat[] = Array.from(
      byCountryMap.entries(),
    ).map(([country, count]) => ({ country, count }));

    const byManager: LeadManagerStat[] = Array.from(
      byManagerMap.entries(),
    ).map(([manager, row]) => ({
      manager,
      total: row.total,
      won: row.won,
      lost: row.lost,
    }));

    return {
      total,
      byStatus,
      bySource,
      byCountry,
      byManager,
    };
  }

  private normalizeRoiCurrency(currency?: string | null) {
    return String(currency || 'EUR').toUpperCase().slice(0, 8) || 'EUR';
  }

  private parseRoiRates(raw?: string): Record<string, number> {
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return Object.fromEntries(
        Object.entries(parsed)
          .map(([currency, rate]) => ({
            currency: this.normalizeRoiCurrency(currency),
            rate: Number(rate),
          }))
          .filter(({ rate }) => Number.isFinite(rate) && rate > 0)
          .map(({ currency, rate }) => [currency, rate]),
      );
    } catch {
      return {};
    }
  }

  private convertRoiAmount(
    amountRaw: unknown,
    currencyRaw: unknown,
    options?: RoiCurrencyOptions,
  ) {
    const amount = Number(amountRaw) || 0;
    const currency = this.normalizeRoiCurrency(String(currencyRaw || 'EUR'));
    const mode = options?.currencyMode === 'converted' ? 'converted' : 'native';
    const displayCurrency = this.normalizeRoiCurrency(options?.displayCurrency);
    if (mode !== 'converted') return amount;
    if (currency === displayCurrency) return amount;
    const rate = this.parseRoiRates(options?.rates)[currency];
    return rate && Number.isFinite(rate) && rate > 0 ? amount * rate : 0;
  }

  // ====== helper: конструируем LeadsRoiStats из сырых рядов + лидов ======
  private buildRoiStats(
    raw: {
      leadId: string;
      totalRevenue: string;
      dealsCount: string;
      firstDealAt: string | null;
      lastDealAt: string | null;
      currency: string | null;
    }[],
    leads: Lead[],
    options?: RoiCurrencyOptions,
  ): LeadsRoiStats {
    const currencyMode = options?.currencyMode === 'converted' ? 'converted' : 'native';
    const displayCurrency = this.normalizeRoiCurrency(options?.displayCurrency);
    if (!raw.length) {
      return {
        currency: currencyMode === 'converted' ? displayCurrency : 'EUR',
        currencyMode,
        displayCurrency,
        totalRevenue: 0,
        avgCheck: 0,
        leadsWithRevenue: 0,
        dealsCount: 0,
        items: [],
      };
    }

    const leadMap = new Map<string, Lead>();
    for (const l of leads) {
      if (!this.isLeadMetaDeleted(l)) leadMap.set(l.id, l);
    }

    const rawActive = raw.filter((r) => leadMap.has(r.leadId));

    if (!rawActive.length) {
      return {
        currency: currencyMode === 'converted' ? displayCurrency : 'EUR',
        currencyMode,
        displayCurrency,
        totalRevenue: 0,
        avgCheck: 0,
        leadsWithRevenue: 0,
        dealsCount: 0,
        items: [],
      };
    }

    const byLead = new Map<string, LeadRoiRow>();
    const sourceCurrenciesByLead = new Map<string, Set<string>>();
    for (const r of rawActive) {
      const lead = leadMap.get(r.leadId);
      const rowCurrency = this.normalizeRoiCurrency(r.currency);
      const current =
        byLead.get(r.leadId) ||
        ({
          leadId: r.leadId,
          leadName: lead?.name ?? null,
          status: (lead?.status as string) ?? null,
          manager: lead?.assignedTo ?? null,
          channel: (lead?.source as string) ?? null,
          totalRevenue: 0,
          dealsCount: 0,
          firstDealAt: null,
          lastDealAt: null,
          currency: currencyMode === 'converted' ? displayCurrency : rowCurrency,
          sourceCurrencies: [],
        } satisfies LeadRoiRow);
      current.totalRevenue += this.convertRoiAmount(
        r.totalRevenue,
        rowCurrency,
        options,
      );
      current.dealsCount += Number(r.dealsCount) || 0;
      const firstDealAt = r.firstDealAt ? new Date(r.firstDealAt).toISOString() : null;
      const lastDealAt = r.lastDealAt ? new Date(r.lastDealAt).toISOString() : null;
      current.firstDealAt =
        !current.firstDealAt || (firstDealAt && firstDealAt < current.firstDealAt)
          ? firstDealAt
          : current.firstDealAt;
      current.lastDealAt =
        !current.lastDealAt || (lastDealAt && lastDealAt > current.lastDealAt)
          ? lastDealAt
          : current.lastDealAt;

      const currencies = sourceCurrenciesByLead.get(r.leadId) || new Set<string>();
      currencies.add(rowCurrency);
      sourceCurrenciesByLead.set(r.leadId, currencies);
      byLead.set(r.leadId, current);
    }

    const items = Array.from(byLead.values()).map((row) => {
      const sourceCurrencies = Array.from(sourceCurrenciesByLead.get(row.leadId) || []);
      return {
        ...row,
        currency:
          currencyMode === 'converted'
            ? displayCurrency
            : sourceCurrencies.length > 1
              ? sourceCurrencies.join(', ')
              : row.currency,
        sourceCurrencies,
      };
    });

    const totalRevenue = items.reduce(
      (sum, row) => sum + row.totalRevenue,
      0,
    );
    const dealsCount = items.reduce(
      (sum, row) => sum + row.dealsCount,
      0,
    );
    const leadsWithRevenue = items.length;
    const avgCheck = dealsCount > 0 ? totalRevenue / dealsCount : 0;
    const currency =
      currencyMode === 'converted' ? displayCurrency : items[0]?.currency || 'EUR';

    return {
      currency,
      currencyMode,
      displayCurrency,
      totalRevenue,
      avgCheck,
      leadsWithRevenue,
      dealsCount,
      items,
    };
  }

  // ====== УТРАЧЕННЫЕ ЛИДЫ: количество и сумма проектов по lost ======
  async getLostStatsForTenant(
    tenantId: string,
    from?: string,
    to?: string,
    restrictToLeadIds?: string[] | null,
  ): Promise<LostLeadsStats> {
    const lostKeys = (await this.crmDictionaries.leadOutcomes(tenantId)).lostKeys;
    const allLost = (
      await this.leadsRepo.find({
        where: restrictToLeadIds
          ? { tenantId, status: In(lostKeys), id: In(restrictToLeadIds) }
          : { tenantId, status: In(lostKeys) },
        order: { createdAt: 'DESC' },
      })
    ).filter((l) => !this.isLeadMetaDeleted(l));

    let leads = allLost;

    if (from || to) {
      const fromDate = from ? new Date(from) : null;
      const toDate = to ? new Date(to) : null;
      let toEnd: Date | null = null;
      if (toDate) {
        toEnd = new Date(toDate);
        toEnd.setHours(23, 59, 59, 999);
      }

      leads = allLost.filter((l) => {
        const created =
          l.createdAt instanceof Date
            ? l.createdAt
            : new Date((l as any).createdAt);
        if (fromDate && created < fromDate) return false;
        if (toEnd && created > toEnd) return false;
        return true;
      });
    }

    const totalLost = leads.length;
    if (!totalLost) {
      return {
        totalLost: 0,
        totalAmount: 0,
        currency: 'EUR',
        byManager: [],
        byReason: [],
        items: [],
      };
    }

    const leadIds = leads.map((l) => l.id);

    // Суммируем по проектам, привязанным к утраченным лидам
    const projects = leadIds.length
      ? await this.projectsRepo.find({
          where: {
            tenantId,
            leadId: In(leadIds),
            isDeleted: false as any,
          },
        })
      : [];

    const byLeadAmount = new Map<string, number>();
    let currency = 'EUR';

    for (const p of projects) {
      const amount = Number(p.amount) || 0;
      const leadId = p.leadId || '';
      currency = p.currency || currency;
      byLeadAmount.set(leadId, (byLeadAmount.get(leadId) ?? 0) + amount);
    }

    const byManagerMap = new Map<string, { lost: number; amount: number }>();
    const byReasonMap = new Map<string | null, { lost: number; amount: number }>();
    const items: LostLeadItem[] = [];

    for (const lead of leads) {
      const manager = lead.assignedTo?.trim() || 'Без ответственного';
      const leadAmount = byLeadAmount.get(lead.id) ?? 0;

      const row = byManagerMap.get(manager) ?? { lost: 0, amount: 0 };
      row.lost += 1;
      row.amount += leadAmount;

      byManagerMap.set(manager, row);

      const rk = lead.lostReason || null;
      const rr = byReasonMap.get(rk) ?? { lost: 0, amount: 0 };
      rr.lost += 1;
      rr.amount += leadAmount;
      byReasonMap.set(rk, rr);

      items.push({
        leadId: lead.id,
        leadName: lead.name ?? null,
        manager: lead.assignedTo ?? null,
        lostReason: lead.lostReason ?? null,
        amount: leadAmount,
        currency,
        createdAt:
          lead.createdAt instanceof Date
            ? lead.createdAt.toISOString()
            : new Date((lead as any).createdAt).toISOString(),
      });
    }

    // сортируем по сумме убыв., потом по дате
    items.sort((a, b) => {
      if (b.amount !== a.amount) return b.amount - a.amount;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    const byManager: LostLeadManagerStat[] = Array.from(
      byManagerMap.entries(),
    ).map(([manager, row]) => ({
      manager,
      lost: row.lost,
      amount: row.amount,
    }));

    const totalAmount = Array.from(byLeadAmount.values()).reduce(
      (sum, v) => sum + v,
      0,
    );

    const byReason = Array.from(byReasonMap.entries())
      .map(([reason, row]) => ({ reason, lost: row.lost, amount: row.amount }))
      .sort((a, b) => b.lost - a.lost);

    return {
      totalLost,
      totalAmount,
      currency,
      byManager,
      byReason,
      items,
    };
  }

  // ====== ПУБЛИЧНЫЙ метод ROI (переключатель sales / projects) ======
  async getRoiForTenant(
    tenantId: string,
    opts?: {
      from?: string;
      to?: string;
      source?: 'sales' | 'projects';
      restrictToLeadIds?: string[] | null;
    } & RoiCurrencyOptions,
  ): Promise<LeadsRoiStats> {
    const { from, to, source, restrictToLeadIds } = opts || {};

    if (source === 'projects') {
      return this.getProjectsRoiForTenantInternal(tenantId, from, to, opts, restrictToLeadIds);
    }
    // по умолчанию считаем по продажам
    return this.getSalesRoiForTenantInternal(tenantId, from, to, opts, restrictToLeadIds);
  }

  // ====== ROI ДЛЯ ЛИДОВ ПО ПРОДАЖАМ (sales) ======
  private async getSalesRoiForTenantInternal(
    tenantId: string,
    from?: string,
    to?: string,
    options?: RoiCurrencyOptions,
    restrictToLeadIds?: string[] | null,
  ): Promise<LeadsRoiStats> {
    const qb = this.salesRepo
      .createQueryBuilder('s')
      .innerJoin(Lead, 'l', 'l.id = s.lead_id')
      .innerJoin(
        's.channel',
        'roiCh',
        'roiCh.isDeleted = :roiChDeleted',
        { roiChDeleted: false },
      )
      .select('s.lead_id', 'leadId')
      .addSelect('SUM(s.amount)', 'totalRevenue')
      .addSelect('COUNT(*)', 'dealsCount')
      .addSelect('MIN(s."createdAt")', 'firstDealAt')
      .addSelect('MAX(s."createdAt")', 'lastDealAt')
      .addSelect('s.currency', 'currency')
      .where('l."tenantId" = :tenantId', { tenantId })
      .andWhere('s.lead_id IS NOT NULL');

    if (restrictToLeadIds) {
      if (!restrictToLeadIds.length) return this.buildRoiStats([], [], options);
      qb.andWhere('l.id IN (:...restrictToLeadIds)', { restrictToLeadIds });
    }
    if (from) {
      qb.andWhere('s."createdAt" >= :from', { from });
    }
    if (to) {
      const toDate = new Date(to);
      toDate.setHours(23, 59, 59, 999);
      qb.andWhere('s."createdAt" <= :to', { to: toDate.toISOString() });
    }

    qb.groupBy('s.lead_id').addGroupBy('s.currency');

    const raw = await qb.getRawMany<{
      leadId: string;
      totalRevenue: string;
      dealsCount: string;
      firstDealAt: string | null;
      lastDealAt: string | null;
      currency: string | null;
    }>();

    const leadIds = raw.map((r) => r.leadId);
    const leads = leadIds.length
      ? await this.leadsRepo.find({
          where: { tenantId, id: In(leadIds) },
        })
      : [];

    return this.buildRoiStats(raw, leads, options);
  }

  // ====== ROI ДЛЯ ЛИДОВ ПО ПРОЕКТАМ (projects) ======
private async getProjectsRoiForTenantInternal(
  tenantId: string,
  from?: string,
  to?: string,
  options?: RoiCurrencyOptions,
  restrictToLeadIds?: string[] | null,
): Promise<LeadsRoiStats> {
  const qb = this.projectsRepo
    .createQueryBuilder('p')
    .innerJoin(Lead, 'l', 'l.id = p.lead_id')
    .select('p.lead_id', 'leadId')
    .addSelect('SUM(p.amount)', 'totalRevenue')
    .addSelect('COUNT(*)', 'dealsCount')
    // дата проекта — имя колонки в БД: created_at
    .addSelect('MIN(p."created_at")', 'firstDealAt')
    .addSelect('MAX(p."created_at")', 'lastDealAt')
    .addSelect('p.currency', 'currency')
    .where('l."tenantId" = :tenantId', { tenantId })
    .andWhere('p.lead_id IS NOT NULL')
    // 👇 здесь была ошибка: isDeleted vs is_deleted
    .andWhere('p."is_deleted" = false');

  if (restrictToLeadIds) {
    if (!restrictToLeadIds.length) return this.buildRoiStats([], [], options);
    qb.andWhere('l.id IN (:...restrictToLeadIds)', { restrictToLeadIds });
  }
  if (from) {
    qb.andWhere('p."created_at" >= :from', { from });
  }
  if (to) {
    const toDate = new Date(to);
    toDate.setHours(23, 59, 59, 999);
    qb.andWhere('p."created_at" <= :to', { to: toDate.toISOString() });
  }

  qb.groupBy('p.lead_id').addGroupBy('p.currency');

  const raw = await qb.getRawMany<{
    leadId: string;
    totalRevenue: string;
    dealsCount: string;
    firstDealAt: string | null;
    lastDealAt: string | null;
    currency: string | null;
  }>();

  const leadIds = raw.map((r) => r.leadId);
  const leads = leadIds.length
    ? await this.leadsRepo.find({
        where: { tenantId, id: In(leadIds) },
      })
    : [];

  return this.buildRoiStats(raw, leads, options);
}

  /**
   * Email покупателя из WooCommerce / rawPayload (billing, shipping, customer…).
   */
  private extractSaleCustomerEmail(sale: Sale): string | null {
    const raw = sale.rawPayload as Record<string, any> | null | undefined;
    if (!raw || typeof raw !== 'object') return null;

    const billing = raw.billing && typeof raw.billing === 'object' ? raw.billing : {};
    const shipping =
      raw.shipping && typeof raw.shipping === 'object' ? raw.shipping : {};

    const candidates: Array<string | null | undefined> = [
      typeof billing.email === 'string' ? billing.email : null,
      typeof shipping.email === 'string' ? shipping.email : null,
      typeof raw.customer?.email === 'string' ? raw.customer.email : null,
      typeof raw.customer_email === 'string' ? raw.customer_email : null,
      typeof raw.billing_email === 'string' ? raw.billing_email : null,
    ];

    if (Array.isArray(raw.meta_data)) {
      for (const m of raw.meta_data as { key?: string; value?: unknown }[]) {
        const k = String(m?.key || '').toLowerCase();
        if (!k.includes('mail')) continue;
        const v = m?.value;
        if (typeof v === 'string' && v.includes('@')) candidates.push(v);
      }
    }

    for (const e of candidates) {
      if (!e || typeof e !== 'string') continue;
      const t = e.trim().toLowerCase();
      if (t.includes('@')) return t;
    }

    return null;
  }

  /** Finds non-deleted lead UUID by email (case-insensitive). Returns null if not found. */
  async findLeadIdByEmail(tenantId: string, email: string): Promise<string | null> {
    if (!tenantId || !email) return null;
    const normalized = email.toLowerCase().trim();
    if (!normalized) return null;
    const lead = await this.leadsRepo
      .createQueryBuilder('l')
      .select(['l.id'])
      .where('l.tenantId = :tenantId', { tenantId })
      .andWhere('LOWER(TRIM(l.email)) = :email', { email: normalized })
      .andWhere(
        `NOT (
          COALESCE(l.meta::jsonb, '{}'::jsonb) @> '{"deleted":true}'::jsonb
          OR COALESCE(l.meta::jsonb, '{}'::jsonb) @> '{"deleted":"true"}'::jsonb
        )`,
      )
      .orderBy('l.updatedAt', 'DESC')
      .getOne();
    return lead?.id ?? null;
  }

  /**
   * Новая продажа с известным email → лид (новый или существующий по email в тенанте).
   * Лиды в корзине (meta.deleted) не подбираются; привязка к такому лиду сбрасывается.
   * Без email авто-привязки нет (остаётся ручная в CRM).
   */
  async ensureLeadLinkedForSale(sale: Sale): Promise<Sale> {
    if (!sale.tenantId) return sale;

    const tenantId = sale.tenantId as string;

    // Уже есть привязка — проверить, что лид живой и не в корзине
    if (sale.leadId) {
      const linked = await this.leadsRepo.findOne({
        where: { id: sale.leadId, tenantId },
      });
      if (!linked || this.isLeadMetaDeleted(linked)) {
        sale.leadId = null;
        await this.salesRepo.save(sale);
      } else {
        return sale;
      }
    }

    const email = this.extractSaleCustomerEmail(sale);
    if (!email) return sale;

    /** Лид не в корзине: meta.deleted не true */
    let lead = await this.leadsRepo
      .createQueryBuilder('l')
      .where('l.tenantId = :tenantId', { tenantId })
      .andWhere('LOWER(TRIM(l.email)) = :email', { email })
      .andWhere(
        `NOT (
          COALESCE(l.meta::jsonb, '{}'::jsonb) @> '{"deleted":true}'::jsonb
          OR COALESCE(l.meta::jsonb, '{}'::jsonb) @> '{"deleted":"true"}'::jsonb
        )`,
      )
      .orderBy('l.updatedAt', 'DESC')
      .getOne();

    // Тот же email в корзине — не создаём второго лида, восстанавливаем карточку
    if (!lead) {
      const trashed = await this.leadsRepo
        .createQueryBuilder('l')
        .where('l.tenantId = :tenantId', { tenantId })
        .andWhere('LOWER(TRIM(l.email)) = :email', { email })
        .andWhere(
          `(COALESCE(l.meta::jsonb, '{}'::jsonb) @> '{"deleted":true}'::jsonb
            OR COALESCE(l.meta::jsonb, '{}'::jsonb) @> '{"deleted":"true"}'::jsonb)`,
        )
        .orderBy('l.updatedAt', 'DESC')
        .getOne();

      if (trashed) {
        const prevMeta =
          trashed.meta && typeof trashed.meta === 'object'
            ? { ...trashed.meta }
            : {};
        prevMeta.deleted = false;
        prevMeta.restoredFromWooSaleId = sale.id;
        trashed.meta = prevMeta;
        if (!trashed.source) trashed.source = 'woocommerce';
        lead = await this.leadsRepo.save(trashed);
      }
    }

    if (!lead) {
      const raw = sale.rawPayload as Record<string, any> | undefined;
      const billingPhone =
        raw?.billing &&
        typeof raw.billing.phone === 'string' &&
        raw.billing.phone.trim()
          ? String(raw.billing.phone).trim()
          : null;
      const guest =
        sale.guestName?.trim() ||
        sale.agentName?.trim() ||
        'Клиент из заказа';

      lead = await this.leadsRepo.save(
        this.leadsRepo.create({
          tenantId,
          siteId: null,
          name: guest,
          phone: billingPhone,
          email,
          country: sale.market?.trim() || null,
          status: 'new',
          source: 'woocommerce',
          meta: {
            fromSaleId: sale.id,
            saleExternalId: sale.externalId,
            saleExternalOrderNo: sale.externalOrderNo,
          },
          assignedUserId: null,
          assignedUserIds: null,
          assignedTo: null,
          assignedToList: null,
        }),
      );
    }

    sale.leadId = lead.id;
    return this.salesRepo.save(sale);
  }

  // ===== DASHBOARD WIDGETS =====

  async getFunnelToday(tenantId: string, restrictToLeadIds?: string[] | null): Promise<{ statuses: Array<{ status: string; count: number }> }> {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    if (restrictToLeadIds && !restrictToLeadIds.length) return { statuses: [] };
    const qb = this.leadsRepo
      .createQueryBuilder('l')
      .select('l.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .where('l.tenantId = :tenantId', { tenantId })
      .andWhere('l.createdAt >= :todayStart', { todayStart });
    if (restrictToLeadIds) qb.andWhere('l.id IN (:...restrictToLeadIds)', { restrictToLeadIds });
    const rows = await qb.groupBy('l.status').getRawMany();
    return { statuses: rows.map((r) => ({ status: r.status, count: Number(r.count) })) };
  }

  async getSourcesWeekly(tenantId: string, restrictToLeadIds?: string[] | null): Promise<{ sources: Array<{ source: string; count: number }> }> {
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);
    weekAgo.setHours(0, 0, 0, 0);
    if (restrictToLeadIds && !restrictToLeadIds.length) return { sources: [] };
    const qb = this.leadsRepo
      .createQueryBuilder('l')
      .select("COALESCE(l.source, 'unknown')", 'source')
      .addSelect('COUNT(*)', 'count')
      .where('l.tenantId = :tenantId', { tenantId })
      .andWhere('l.createdAt >= :weekAgo', { weekAgo });
    if (restrictToLeadIds) qb.andWhere('l.id IN (:...restrictToLeadIds)', { restrictToLeadIds });
    const rows = await qb.groupBy("COALESCE(l.source, 'unknown')").orderBy('count', 'DESC').getRawMany();
    return { sources: rows.map((r) => ({ source: r.source, count: Number(r.count) })) };
  }
}
