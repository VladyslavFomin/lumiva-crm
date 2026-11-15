import { isIntakeAutoAssigned } from '../crm-dictionaries/lead-intake.subscriber';
import { ColumnAccessService } from '../column-access/column-access.service';
import { ColumnAccessInterceptor, ColumnAccessTable } from '../column-access/column-access.interceptor';
// src/leads/leads.controller.ts

import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  UseGuards,
  ForbiddenException,
  NotFoundException,
  Query,
  BadRequestException,
  UseInterceptors,
  UploadedFile,
  Res,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { mkdirSync } from 'fs';
import { unlink } from 'fs/promises';
import { extname, join, relative } from 'path';
import { randomUUID } from 'crypto';
import type { Response } from 'express';
import { Call } from '../telephony/call.entity';
import { CallAnalysisService } from '../telephony/call-analysis.service';
import { TelephonyService } from '../telephony/telephony.service';
import { StorageQuotaService } from '../storage-quota/storage-quota.service';
import { getUploadsRoot } from '../common/uploads-root.util';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';

import { CrmDictionariesService } from '../crm-dictionaries/crm-dictionaries.service';
import { LeadsService } from './leads.service';
import { Lead } from './lead.entity';
import { CreateLeadDto } from './dto/create-lead.dto';
import { UpdateLeadDto } from './dto/update-lead.dto';
import { ConvertLeadDto } from './dto/convert-lead.dto';
import { LeadActivityService } from './lead-activity.service';
import { LeadsManagerRoiService } from './leads-manager-roi.service';
import { LeadAccessService, EffectiveTier } from './lead-access.service';
import { LeadAccessGrant, LeadAccessScopeType, LeadAccessTier } from './lead-access-grant.entity';

import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RbacGuard } from '../rbac/rbac.guard';
import { RequirePermission } from '../rbac/require-permission.decorator';
import { RbacService } from '../rbac/rbac.service';

import { User } from '../users/user.entity';
import { StaffUser, StaffRole } from '../staff/staff-user.entity';
import { SearchLeadsQueryDto } from './dto/search-leads-query.dto';
import { parseCsvRobust } from '../lib/import-spreadsheet.util';
import { NotificationsService } from '../notifications/notifications.service';
import { StaffUsersService } from '../staff/staff-users.service';
import { DataVisibilityService } from '../data-visibility/data-visibility.service';

interface CurrentUserPayload {
  userId?: string;   // id из таблицы users — реальное поле, которое кладёт JwtStrategy
  id?: string;       // альтернативное имя, см. другие контроллеры
  sub?: string;      // JWT-claim; JwtStrategy его не прокидывает, оставлено для совместимости
  tenantId: string;  // текущий tenant
  role?: StaffRole;  // роль (из users.role)
  email?: string;
  staffUserId?: string | null; // id из staff_users — для персональных исключений RBAC
}

const UUID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

interface LeadAccessCtx {
  staff: StaffUser | null;
  fullAccess: boolean;
  grants: LeadAccessGrant[];
  /** 'hide' | 'masked' | 'full' — Data Visibility rule for this role, see data-visibility.service.ts. */
  foreignRecords: string;
  /** 'all' | 'owner_manager' | 'hidden' — Data Visibility rule for this role. */
  amountsVisibility: string;
  /** 'show' | 'mask_until_assigned' | 'always_mask' — Data Visibility rule for this role. */
  contactMasking: string;
}

const CALL_AUDIO_EXT = new Set(['.mp3', '.m4a', '.wav', '.ogg', '.oga', '.opus', '.webm', '.mp4', '.mpeg', '.mpga', '.aac', '.flac', '.amr']);

@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(ColumnAccessInterceptor)
@RequirePermission('leads', 'read')
@Controller('leads')
export class LeadsController {
  constructor(
    private readonly columnAccess: ColumnAccessService,
    private readonly leadsService: LeadsService,
    private readonly crmDictionaries: CrmDictionariesService,
    private readonly leadActivity: LeadActivityService,
    private readonly leadAccess: LeadAccessService,

    @InjectRepository(User)
    private readonly userRepo: Repository<User>,

    @InjectRepository(StaffUser)
    private readonly staffRepo: Repository<StaffUser>,

    private readonly notifications: NotificationsService,
    private readonly staffUsersService: StaffUsersService,
    private readonly rbac: RbacService,
    private readonly dataVisibility: DataVisibilityService,
    private readonly managerRoi: LeadsManagerRoiService,

    @InjectRepository(Call)
    private readonly callRepo: Repository<Call>,
    private readonly callAnalysis: CallAnalysisService,
    private readonly telephony: TelephonyService,
    private readonly storageQuota: StorageQuotaService,
  ) {}

  /**
   * Вспомогательный метод: находим staff-профиль для текущего
   * авторизованного пользователя по связке users.email == staff_users.email
   */
  private async getCurrentStaff(
    payload: CurrentUserPayload,
  ): Promise<StaffUser | null> {
    const { tenantId } = payload;
    const userId = payload.userId ?? payload.id ?? payload.sub;

    const authUser = await this.userRepo.findOne({
      where: { id: userId, tenantId },
    });
    if (!authUser) return null;

    const staff = await this.staffRepo.findOne({
      where: {
        tenantId,
        email: authUser.email,
      },
    });

    return staff ?? null;
  }

  /** Full access (owner/manager role, or head of any department) sees & can manage everything.
   * Everyone else gets a per-lead tier: 'owner' for their own assigned leads, else the highest
   * matching lead_access_grants tier for that lead's `source`, else a Data Visibility-driven
   * fallback (see tierFor) instead of flat invisibility. */
  private async getAccessContext(user: CurrentUserPayload): Promise<LeadAccessCtx> {
    const staff = await this.getCurrentStaff(user);
    const fullAccess = await this.leadAccess.hasFullAccess(user.tenantId, staff, user.role);
    const grants = !fullAccess && staff ? await this.leadAccess.getGrantsForStaff(user.tenantId, staff.id) : [];
    if (fullAccess) {
      return { staff, fullAccess, grants, foreignRecords: 'full', amountsVisibility: 'all', contactMasking: 'show' };
    }
    const [foreignRecords, amountsVisibility, contactMasking] = await Promise.all([
      this.dataVisibility.getRuleValue(user.tenantId, (user.role as StaffRole) || 'viewer', 'foreign_records'),
      this.dataVisibility.getRuleValue(user.tenantId, (user.role as StaffRole) || 'viewer', 'amounts_visibility'),
      this.dataVisibility.getRuleValue(user.tenantId, (user.role as StaffRole) || 'viewer', 'contact_masking'),
    ]);
    return { staff, fullAccess, grants, foreignRecords, amountsVisibility, contactMasking };
  }

  private extractAssigneeStaffIds(lead: Pick<Lead, 'assignedUserId' | 'assignedUserIds'>): string[] {
    const ids = new Set<string>();
    if (lead.assignedUserId) ids.add(lead.assignedUserId);
    (lead.assignedUserIds || []).forEach((id) => id && ids.add(id));
    return [...ids];
  }

  /** Уведомляет в колокольчик только НОВЫХ ответственных (сравнение с предыдущим состоянием),
   * чтобы не спамить при каждом сохранении лида, где назначение не менялось. */
  private async notifyNewLeadAssignees(
    tenantId: string,
    previousStaffIds: string[],
    lead: Lead,
    actorStaffId?: string | null,
  ): Promise<void> {
    const nextIds = this.extractAssigneeStaffIds(lead);
    const newIds = nextIds.filter((id) => !previousStaffIds.includes(id) && id !== actorStaffId);
    if (!newIds.length) return;

    const userIds = await this.staffUsersService.resolveNotificationUserIdsForTenant(tenantId, newIds);
    if (!userIds.length) return;

    // Личная настройка «Новый лид на мне» (Аккаунт → Интерфейс) — по умолчанию включена,
    // preferences может отсутствовать у пользователей, ещё не заходивших на эту вкладку.
    const recipients = await this.userRepo.find({ where: { id: In(userIds) } });
    const allowedUserIds = recipients
      .filter((u) => u.preferences?.notifications?.newLead !== false)
      .map((u) => u.id);
    if (!allowedUserIds.length) return;

    await this.notifications.create(
      tenantId,
      allowedUserIds,
      'Вам назначен лид',
      lead.name?.trim() || lead.email?.trim() || lead.phone?.trim() || 'Новый лид',
      { type: 'lead.assigned', leadId: lead.id, link: `/leads/${lead.id}` },
    );
  }

  /** Grant/assignment tier if one applies; otherwise falls back to the tenant's Data Visibility
   * "foreign records" rule instead of flat 'none' — a viewer-tier floor (read-only, no edit/
   * manage; see canEdit/canManage) so someone @mentioned in a comment or just checking a
   * colleague's deal isn't hard-403'd when the tenant has explicitly chosen to show foreign
   * records (full or masked). Only 'hide' keeps the old opt-in-only behavior. */
  private tierFor(lead: Lead, ctx: LeadAccessCtx): EffectiveTier {
    if (ctx.fullAccess) return 'owner';
    const grantTier = this.leadAccess.getEffectiveTier(lead as any, ctx.staff, ctx.grants);
    if (grantTier !== 'none') return grantTier;
    return ctx.foreignRecords === 'hide' ? 'none' : 'viewer';
  }

  /** Bolts UI-facing permission flags onto a lead — the frontend uses these to hide controls it
   * can't use instead of letting the user hit a 403 after the fact. Also applies the Data
   * Visibility amount mask here (not a separate pass) so every read path (list/search/getOne)
   * gets it for free via the one call each already makes. */
  private decorate(lead: Lead, ctx: LeadAccessCtx): Lead {
    const tier = this.tierFor(lead, ctx);
    const isAssignedToMe = !!(ctx.staff && this.leadAccess.isAssignedTo(lead as any, ctx.staff));
    const maskAmount =
      !ctx.fullAccess &&
      !isAssignedToMe &&
      (ctx.amountsVisibility === 'owner_manager' || ctx.amountsVisibility === 'hidden');
    const maskContact =
      !ctx.fullAccess &&
      (ctx.contactMasking === 'always_mask' || (ctx.contactMasking === 'mask_until_assigned' && !isAssignedToMe));
    return {
      ...lead,
      ...(maskAmount ? { amount: null as any } : null),
      ...(maskContact ? { phone: null, email: null } : null),
      myAccessTier: tier,
      canViewAnalytics: ctx.fullAccess || this.leadAccess.canViewAnalytics(tier),
      canEdit: ctx.fullAccess || this.leadAccess.canEdit(tier),
      canDelete: ctx.fullAccess || this.leadAccess.canManage(tier),
      canReassign: ctx.fullAccess || this.leadAccess.canManage(tier),
    };
  }

  private filterVisible(leads: Lead[], ctx: LeadAccessCtx): Lead[] {
    if (ctx.fullAccess) return leads;
    return leads.filter((lead) => this.tierFor(lead, ctx) !== 'none');
  }

  /** null = unrestricted (full-access user). Otherwise the ids of leads this user may see
   * analytics/ROI numbers for — assigned leads plus analyst-tier-or-better grants; a
   * viewer-tier-only grant does not unlock aggregate numbers. */
  private async getAnalyticsLeadIds(user: CurrentUserPayload): Promise<string[] | null> {
    const ctx = await this.getAccessContext(user);
    if (ctx.fullAccess) return null;
    if (!ctx.staff) return [];
    const all = await this.leadsService.listForTenant(user.tenantId);
    return all
      .filter((lead) => this.leadAccess.canViewAnalytics(this.tierFor(lead, ctx)))
      .map((lead) => lead.id);
  }

  // ====================== GET /leads ======================
  // full access (owner/manager/руководитель отдела) -> видит все лиды арендатора
  // остальные -> свои + то, что дали по гранту (см. LeadAccessService)
  @Get()
  @ColumnAccessTable('leads')
  async list(@CurrentUser() user: CurrentUserPayload): Promise<Lead[]> {
    const allLeads = await this.leadsService.listForTenant(user.tenantId);
    const ctx = await this.getAccessContext(user);
    return this.filterVisible(allLeads, ctx).map((lead) => this.decorate(lead, ctx));
  }

  // ====================== GET /leads/search ======================
  // Поиск лида по имени / email / телефону
  @Get('search')
  @ColumnAccessTable('leads')
  async search(
    @CurrentUser() user: CurrentUserPayload,
    @Query() query: SearchLeadsQueryDto,
  ): Promise<Lead[]> {
    const { tenantId } = user;

    const q = (query.q || '').trim();
    const limit = query.limit || 10;

    if (!q) {
      return [];
    }

    const allMatches = await this.leadsService.searchForTenant(
      tenantId,
      q,
      limit,
    );

    const ctx = await this.getAccessContext(user);
    return this.filterVisible(allMatches, ctx).map((lead) => this.decorate(lead, ctx));
  }

  // ====================== GET /leads/stats ======================
  // Общая аналитика по лидам (для дашборда)
  @Get('stats')
  async stats(
    @CurrentUser() user: CurrentUserPayload,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const restrictToLeadIds = await this.getAnalyticsLeadIds(user);
    return this.leadsService.getStatsForTenant(user.tenantId, from, to, restrictToLeadIds);
  }

  // ====================== GET /leads/lost/stats ======================
  // Статистика по утраченным лидам: количество, сумма, по менеджерам
  @Get('lost/stats')
  async lostStats(
    @CurrentUser() user: CurrentUserPayload,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const restrictToLeadIds = await this.getAnalyticsLeadIds(user);
    return this.leadsService.getLostStatsForTenant(user.tenantId, from, to, restrictToLeadIds);
  }

  // ====================== GET /leads/analytics ======================
  // Алиас, чтобы фронт, который дергает /leads/analytics, тоже работал
  @Get('analytics')
  async analytics(
    @CurrentUser() user: CurrentUserPayload,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const restrictToLeadIds = await this.getAnalyticsLeadIds(user);
    return this.leadsService.getStatsForTenant(user.tenantId, from, to, restrictToLeadIds);
  }

  // ====================== GET /leads/roi ======================
  // ROI по лидам: суммы продаж, выручка, ROI-показатели
  @Get('roi')
  @RequirePermission('leads_view_roi', 'read')
  async roi(
    @CurrentUser() user: CurrentUserPayload,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('source') source?: 'sales' | 'projects',
    @Query('currencyMode') currencyMode?: 'native' | 'converted',
    @Query('displayCurrency') displayCurrency?: string,
    @Query('rates') rates?: string,
  ) {
    const { tenantId } = user;
    const restrictToLeadIds = await this.getAnalyticsLeadIds(user);
    return this.leadsService.getRoiForTenant(tenantId, {
      from,
      restrictToLeadIds,
      to,
      source: source === 'projects' ? 'projects' : 'sales',
      currencyMode: currencyMode === 'converted' ? 'converted' : 'native',
      displayCurrency,
      rates,
    });
  }

  // ====================== GET /leads/roi/managers ======================
  // Итоги лидов по менеджерам: выиграно/проиграно, выручка и повторные покупки (помесячно)
  @Get('roi/managers')
  @RequirePermission('leads_view_roi', 'read')
  async roiByManagers(
    @CurrentUser() user: CurrentUserPayload,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('source') source?: 'sales' | 'projects',
    @Query('currency') currency?: string,
  ) {
    const restrictToLeadIds = await this.getAnalyticsLeadIds(user);
    return this.managerRoi.getManagerRoi(user.tenantId, {
      fromMonth: from,
      toMonth: to,
      source: source === 'projects' ? 'projects' : 'sales',
      displayCurrency: currency,
      restrictToLeadIds,
    });
  }

  // ====================== GET /leads/:id/history ======================
  // full access -> любую историю; остальные -> только видимые им лиды (свои/по гранту)
  @Get('funnel-today')
  async funnelToday(@CurrentUser() user: CurrentUserPayload) {
    const restrictToLeadIds = await this.getAnalyticsLeadIds(user);
    return this.leadsService.getFunnelToday(user.tenantId, restrictToLeadIds);
  }

  @Get('sources-weekly')
  async sourcesWeekly(@CurrentUser() user: CurrentUserPayload) {
    const restrictToLeadIds = await this.getAnalyticsLeadIds(user);
    return this.leadsService.getSourcesWeekly(user.tenantId, restrictToLeadIds);
  }

  @Get('access-grants')
  async listAccessGrants(@CurrentUser() user: CurrentUserPayload) {
    const ctx = await this.getAccessContext(user);
    if (!ctx.fullAccess) {
      throw new ForbiddenException('Недостаточно прав для просмотра настроек доступа');
    }
    return this.leadAccess.listAllGrants(user.tenantId);
  }

  @Get(':id/history')
  async getLeadHistory(
    @Param('id') id: string,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    const { tenantId } = user;

    // Если id не похож на UUID — сразу 404, чтобы не падать на "analytics"
    if (!UUID_RE.test(id)) {
      throw new NotFoundException('Lead not found');
    }

    const lead = await this.leadsService.findOneForTenant(tenantId, id);
    const ctx = await this.getAccessContext(user);
    if (this.tierFor(lead, ctx) === 'none') {
      throw new ForbiddenException('Недостаточно прав для просмотра истории лида');
    }

    // порядок аргументов: tenantId, leadId
    return this.leadActivity.getHistory(id, tenantId);
  }

  // ====================== GET /leads/:id ======================
  // full access -> любой лид; остальные -> только видимые им (свои/по гранту), иначе 403
  @Get(':id')
  @ColumnAccessTable('leads')
  async getOne(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
  ): Promise<Lead> {
    const { tenantId } = user;

    if (!UUID_RE.test(id)) {
      throw new NotFoundException('Lead not found');
    }

    // тянем лид с проектами
    const lead = await this.leadsService.getLeadWithProjects(tenantId, id);
    if (!lead) {
      throw new NotFoundException('Lead not found');
    }

    const ctx = await this.getAccessContext(user);
    if (this.tierFor(lead, ctx) === 'none') {
      throw new ForbiddenException('Недостаточно прав для просмотра лида');
    }

    return this.decorate(lead, ctx);
  }

  // ====================== POST /leads ======================
  // owner/manager всегда проходят через ctx.fullAccess (LeadAccessService.FULL_ACCESS_ROLES),
  // как и любой руководитель отдела (headsADepartment) — это отдельная, более старая логика
  // LeadAccessService, не трогаем. Для всех остальных — настраиваемое право leads_create
  // (раньше был хардкод ['owner','manager','sales'], теперь то же по умолчанию, но видно и
  // меняется на вкладке «Права доступа»).
  @Post()
  @ColumnAccessTable('leads')
  async create(
    @CurrentUser() user: CurrentUserPayload,
    @Body() dto: CreateLeadDto,
  ): Promise<Lead> {
    const { tenantId, role } = user;
    const ctx = await this.getAccessContext(user);

    if (!ctx.fullAccess) {
      const canCreate = await this.rbac.canForUser(
        tenantId,
        user.staffUserId || '',
        (role as any) || 'viewer',
        'leads_create',
      );
      if (!canCreate) {
        throw new ForbiddenException('Недостаточно прав для создания лида');
      }
    }

    const created = await this.leadsService.createForTenant(tenantId, dto, user.staffUserId ?? null);
    const actorStaff = await this.getCurrentStaff(user);
    // назначенного правилами приёма лидов уведомляет LeadIntakeSubscriber (для всех каналов) — без дубля
    if (!isIntakeAutoAssigned(created)) {
      await this.notifyNewLeadAssignees(tenantId, [], created, actorStaff?.id).catch(() => undefined);
    }
    return created;
  }

  private static readonly REASSIGN_FIELDS = ['assignedUserId', 'assignedUserIds', 'assignedTo', 'assignedToList'] as const;

  // ====================== PATCH /leads/:id ======================
  // full access -> любой лид; editor+ по грант/своим полям, owner-грант нужен для переназначения
  @Patch(':id')
  @ColumnAccessTable('leads')
  async update(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
    @Body() dto: UpdateLeadDto,
  ): Promise<Lead> {
    const { tenantId } = user;

    if (!UUID_RE.test(id)) {
      throw new NotFoundException('Lead not found');
    }

    const lead = await this.leadsService.findOneForTenant(tenantId, id);
    const ctx = await this.getAccessContext(user);

    // Колонки с ограниченным просмотром: скрытые значения пришли бы из карточки пустыми, а
    // customFields/meta сервис заменяет целиком — возвращаем им текущие значения.
    this.columnAccess.protectIncoming(
      dto as Record<string, any>,
      await this.columnAccess.hiddenFor(tenantId, 'leads', user),
      lead as unknown as Record<string, any>,
    );

    if (!ctx.fullAccess) {
      const tier = this.tierFor(lead, ctx);
      if (!this.leadAccess.canEdit(tier)) {
        throw new ForbiddenException('Недостаточно прав для изменения лида');
      }
      const triesToReassign = LeadsController.REASSIGN_FIELDS.some((f) => (dto as any)[f] !== undefined);
      if (triesToReassign && !this.leadAccess.canManage(tier)) {
        throw new ForbiddenException('Недостаточно прав для переназначения ответственного');
      }
    }

    // Отдельное granular-право на сумму — не связано с LeadAccessService (тот управляет
    // доступом к самой записи и переназначением, не отдельными полями). Владелец компании
    // всегда проходит (canForUser сразу true для role='owner').
    if (dto.amount !== undefined) {
      const canEditAmount = await this.rbac.canForUser(
        tenantId,
        user.staffUserId || '',
        (user.role as any) || 'viewer',
        'leads_edit_amount',
      );
      if (!canEditAmount) {
        throw new ForbiddenException('Недостаточно прав для изменения суммы лида');
      }
    }

    // Корзина/архив: фиксируем, кто и когда перенёс лид (показывается на /leads/trash и /leads/archive).
    if (dto.meta && typeof dto.meta === 'object') {
      const prev = (lead.meta ?? {}) as { deleted?: unknown; archived?: unknown };
      const next = dto.meta as Record<string, unknown>;
      const actorName = ctx.staff?.fullName ?? (user as { email?: string }).email ?? null;
      if (next.deleted === true && prev.deleted !== true) {
        next.deletedAt = next.deletedAt ?? new Date().toISOString();
        next.deletedBy = next.deletedBy ?? actorName;
      }
      if (next.archived === true && prev.archived !== true) {
        next.archivedAt = next.archivedAt ?? new Date().toISOString();
        next.archivedBy = next.archivedBy ?? actorName;
      }
    }

    const previousAssigneeIds = this.extractAssigneeStaffIds(lead);
    const saved = await this.leadsService.updateForTenant(tenantId, id, dto, user.staffUserId ?? null, { enforceRules: true });
    await this.notifyNewLeadAssignees(tenantId, previousAssigneeIds, saved, ctx.staff?.id).catch(() => undefined);
    return this.decorate(saved, ctx);
  }

  // ====================== POST /leads/:id/convert ======================
  // Конвертация лида в клиента: находит-или-создаёт Contact/Company и
  // привязывает их к лиду. Не требует конкретного статуса лида — доступно
  // и для лидов в работе (например, повторный клиент), не только для "won".
  @Post(':id/convert')
  async convert(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
    @Body() dto: ConvertLeadDto,
  ) {
    const { tenantId, role } = user;

    if (!UUID_RE.test(id)) {
      throw new NotFoundException('Lead not found');
    }

    const lead = await this.leadsService.findOneForTenant(tenantId, id);
    const ctx = await this.getAccessContext(user);
    if (!ctx.fullAccess && !this.leadAccess.canEdit(this.tierFor(lead, ctx))) {
      throw new ForbiddenException('Недостаточно прав для конвертации лида');
    }

    const canContacts = await this.rbac.canForUser(
      tenantId,
      user.staffUserId || '',
      (role as any) || 'viewer',
      'contacts',
    );
    const canCompanies = await this.rbac.canForUser(
      tenantId,
      user.staffUserId || '',
      (role as any) || 'viewer',
      'companies',
    );
    if (!canContacts || (dto.companyName && !canCompanies)) {
      throw new ForbiddenException('Недостаточно прав для создания контакта/компании');
    }

    const actorStaff = await this.getCurrentStaff(user);
    return this.leadsService.convertForTenant(tenantId, id, dto, actorStaff?.id ?? null);
  }

  // ====================== DELETE /leads/:id ======================
  // full access -> любой лид; иначе нужен owner-тир (свой лид или owner-грант по source)
  @Delete(':id')
  async remove(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
  ): Promise<void> {
    const { tenantId } = user;

    if (!UUID_RE.test(id)) {
      throw new NotFoundException('Lead not found');
    }

    const lead = await this.leadsService.findOneForTenant(tenantId, id);
    const ctx = await this.getAccessContext(user);
    if (!ctx.fullAccess && !this.leadAccess.canManage(this.tierFor(lead, ctx))) {
      throw new ForbiddenException('Недостаточно прав для удаления лида');
    }

    return this.leadsService.removeForTenant(tenantId, id);
  }

  // ====================== GET /leads/funnel-today ======================

  // ====================== GET /leads/sources-weekly ======================

  // ====================== ACCESS GRANTS (управление доступом к лидам) ======================
  // Кто может видеть/менять: только full-access (owner/manager/руководитель отдела).

  @Post('access-grants')
  async createAccessGrant(
    @CurrentUser() user: CurrentUserPayload,
    @Body() body: { staffUserId: string; scopeType: LeadAccessScopeType; scopeValue?: string | null; tier: LeadAccessTier },
  ) {
    const ctx = await this.getAccessContext(user);
    if (!ctx.fullAccess) {
      throw new ForbiddenException('Недостаточно прав для управления доступом к лидам');
    }
    return this.leadAccess.upsertGrant(user.tenantId, body);
  }

  @Delete('access-grants/:grantId')
  async deleteAccessGrant(
    @CurrentUser() user: CurrentUserPayload,
    @Param('grantId') grantId: string,
  ) {
    const ctx = await this.getAccessContext(user);
    if (!ctx.fullAccess) {
      throw new ForbiddenException('Недостаточно прав для управления доступом к лидам');
    }
    await this.leadAccess.deleteGrant(user.tenantId, grantId);
    return { success: true };
  }

  // ====================== CSV IMPORT ======================

  /**
   * POST /leads/import/preview
   * Returns first 5 rows + headers without importing.
   */
  @Post('import/preview')
  async previewCsvImport(
    @CurrentUser() user: CurrentUserPayload,
    @Body() body: { csvData: string; hasHeaderRow?: boolean },
  ): Promise<{ headers: string[]; rows: string[][]; totalRows: number }> {
    const { tenantId, role } = user;
    const canImport = await this.rbac.canForUser(
      tenantId,
      user.staffUserId || '',
      (role as any) || 'viewer',
      'leads_manage_import',
    );
    if (!canImport) {
      throw new ForbiddenException('Недостаточно прав для импорта лидов');
    }

    if (!body.csvData || typeof body.csvData !== 'string') {
      throw new BadRequestException('csvData is required');
    }

    const parsed = parseCsvRobust(body.csvData);
    const previewRows = parsed.rows.slice(0, 5).map((row) =>
      parsed.columns.map((col) => row[col] ?? ''),
    );

    return {
      headers: parsed.columns,
      rows: previewRows,
      totalRows: parsed.rows.length,
    };
  }

  /**
   * POST /leads/import
   * Import leads from CSV using a column mapping.
   */
  @Post('import')
  async importLeadsWithMapping(
    @CurrentUser() user: CurrentUserPayload,
    @Body()
    body: {
      csvData: string;
      columnMapping: Record<string, string>; // csvColumn -> leadField
      options?: { hasHeaderRow?: boolean };
    },
  ): Promise<{ imported: number; skipped: number; errors: number }> {
    const { tenantId, role } = user;
    const canImport = await this.rbac.canForUser(
      tenantId,
      user.staffUserId || '',
      (role as any) || 'viewer',
      'leads_manage_import',
    );
    if (!canImport) {
      throw new ForbiddenException('Недостаточно прав для импорта лидов');
    }

    if (!body.csvData || typeof body.csvData !== 'string') {
      throw new BadRequestException('csvData is required');
    }

    const parsed = parseCsvRobust(body.csvData);
    const mapping = body.columnMapping || {};

    // Build reverse map: leadField -> csvColumn
    const fieldToCol: Record<string, string> = {};
    for (const [csvCol, leadField] of Object.entries(mapping)) {
      if (leadField && leadField !== 'skip') {
        fieldToCol[leadField] = csvCol;
      }
    }

    let imported = 0;
    let skipped = 0;
    let errors = 0;

    // статус из файла — ключ или название статуса компании (без учёта регистра)
    const leadStatusDefs = (await this.crmDictionaries.leadOutcomes(tenantId)).items;
    const statusByText = new Map<string, string>();
    for (const d of leadStatusDefs) {
      statusByText.set(d.key.toLowerCase(), d.key);
      if (d.label) statusByText.set(d.label.trim().toLowerCase(), d.key);
    }

    for (const row of parsed.rows) {
      try {
        const get = (field: string): string | undefined => {
          const col = fieldToCol[field];
          if (!col) return undefined;
          const v = row[col]?.trim();
          return v || undefined;
        };

        // firstName + lastName => name, or direct name field
        let name = get('name');
        if (!name) {
          const firstName = get('firstName') || '';
          const lastName = get('lastName') || '';
          const combined = [firstName, lastName].filter(Boolean).join(' ').trim();
          if (combined) name = combined;
        }

        const email = get('email');
        const phone = get('phone');
        const source = get('source');
        const rawStatus = get('status');
        const status = rawStatus ? statusByText.get(rawStatus.trim().toLowerCase()) : undefined;
        const company = get('company');
        const notes = get('notes');

        // Skip completely empty rows
        if (!name && !email && !phone) {
          skipped++;
          continue;
        }

        await this.leadsService.createForTenant(tenantId, {
          name: name || email || phone || 'Unknown',
          email: email || undefined,
          phone: phone || undefined,
          source: source || 'csv_import',
          status: status || 'new',
          meta: {
            importedFromCsv: true,
            company: company || undefined,
            notes: notes || undefined,
          },
        });

        imported++;
      } catch {
        errors++;
      }
    }

    return { imported, skipped, errors };
  }

  // ====================== Звонки лида + AI-разбор ======================
  // Права те же, что на сам лид: видит лид — видит звонки; может редактировать — может
  // загружать запись и перезапускать разбор. Не требует телефонии Twilio: запись можно
  // загрузить вручную (звонок с мобильного, запись из другой АТС).

  private async leadForCalls(user: CurrentUserPayload, leadId: string, needEdit: boolean): Promise<Lead> {
    if (!UUID_RE.test(leadId)) throw new NotFoundException('Lead not found');
    const lead = await this.leadsService.findOneForTenant(user.tenantId, leadId).catch(() => null);
    if (!lead) throw new NotFoundException('Lead not found');
    const ctx = await this.getAccessContext(user);
    const tier = this.tierFor(lead, ctx);
    if (tier === 'none') throw new ForbiddenException('Недостаточно прав для просмотра лида');
    if (needEdit && !ctx.fullAccess && !this.leadAccess.canEdit(tier)) {
      throw new ForbiddenException('Недостаточно прав для изменения лида');
    }
    return lead;
  }

  private callDto(c: Call) {
    return {
      id: c.id,
      source: c.source,
      direction: c.direction,
      status: c.status,
      durationSeconds: c.durationSeconds,
      fromNumber: c.fromNumber,
      toNumber: c.toNumber,
      originalFilename: c.originalFilename,
      hasRecording: !!(c.recordingPath || c.recordingSid),
      transcript: c.transcript,
      transcriptStatus: c.transcriptStatus,
      sentiment: c.sentiment,
      sentimentTopic: c.sentimentTopic,
      aiAnalysis: c.aiAnalysis,
      analysisStatus: c.analysisStatus,
      analysisError: c.analysisError,
      analyzedAt: c.analyzedAt,
      staffUserId: c.staffUserId || c.uploadedByStaffId,
      startedAt: c.startedAt,
      createdAt: c.createdAt,
    };
  }

  @Get(':id/calls')
  async listCalls(@CurrentUser() user: CurrentUserPayload, @Param('id') id: string) {
    await this.leadForCalls(user, id, false);
    const rows = await this.callRepo.find({
      where: { tenantId: user.tenantId, linkedLeadId: id },
      order: { createdAt: 'DESC' },
      take: 50,
    });
    return rows.map((c) => this.callDto(c));
  }

  @Post(':id/calls')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (req, _file, cb) => {
          const tenantId = (req as any).user?.tenantId as string | undefined;
          if (!tenantId) {
            cb(new BadRequestException('Missing tenant'), '');
            return;
          }
          const dir = join(getUploadsRoot(), 'tenants', tenantId, 'calls');
          mkdirSync(dir, { recursive: true });
          cb(null, dir);
        },
        filename: (_req, file, cb) => {
          const ext = extname(file.originalname || '').toLowerCase();
          cb(null, `${randomUUID()}${CALL_AUDIO_EXT.has(ext) ? ext : '.mp3'}`);
        },
      }),
      // Лимит Whisper — 25 МБ на файл.
      limits: { fileSize: 25 * 1024 * 1024 },
      fileFilter: (_req, file, cb) => {
        const ext = extname(file.originalname || '').toLowerCase();
        const okMime = /^(audio\/|video\/(mp4|webm|ogg|quicktime))/.test(file.mimetype || '');
        if (okMime || CALL_AUDIO_EXT.has(ext)) cb(null, true);
        else cb(new BadRequestException('Нужен аудиофайл: mp3, m4a, wav, ogg, webm, mp4'), false);
      },
    }),
  )
  async uploadCall(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
    @UploadedFile() file: { path?: string; originalname?: string } | undefined, // без Express.Multer.File — isolatedModules
    @Body() body: { direction?: string },
  ) {
    try {
      await this.leadForCalls(user, id, true);
    } catch (e) {
      if (file?.path) await unlink(file.path).catch(() => undefined);
      throw e;
    }
    if (!file?.path) throw new BadRequestException('Файл не получен');
    await this.storageQuota.assertAfterWrite(user.tenantId, file.path);

    const call = await this.callRepo.save(
      this.callRepo.create({
        tenantId: user.tenantId,
        source: 'upload',
        direction: body?.direction === 'inbound' ? 'inbound' : 'outbound',
        status: 'completed',
        linkedLeadId: id,
        uploadedByStaffId: user.staffUserId || null,
        staffUserId: user.staffUserId || null,
        recordingPath: relative(getUploadsRoot(), file.path),
        originalFilename: (file.originalname || '').slice(0, 255) || null,
        analysisStatus: 'transcribing',
        transcriptStatus: 'pending',
        startedAt: new Date(),
      }),
    );
    // Распознавание + разбор занимают до минуты — не держим запрос, фронт опрашивает статус.
    setImmediate(() => void this.callAnalysis.processUploaded(call.id));
    return this.callDto(call);
  }

  @Get(':id/calls/:callId/audio')
  async callAudio(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
    @Param('callId') callId: string,
    @Res() res: Response,
  ) {
    await this.leadForCalls(user, id, false);
    const call = await this.callRepo.findOne({ where: { id: callId, tenantId: user.tenantId, linkedLeadId: id } });
    if (!call) throw new NotFoundException('Call not found');
    if (call.recordingPath) {
      const abs = join(getUploadsRoot(), call.recordingPath);
      if (!abs.startsWith(getUploadsRoot())) throw new NotFoundException('Recording not found');
      return res.sendFile(abs);
    }
    const audio = await this.telephony.fetchRecordingAudio(user.tenantId, call.id);
    res.setHeader('Content-Type', audio.contentType);
    return res.send(audio.buffer);
  }

  @Post(':id/calls/:callId/reanalyze')
  async reanalyzeCall(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
    @Param('callId') callId: string,
  ) {
    await this.leadForCalls(user, id, true);
    const call = await this.callRepo.findOne({ where: { id: callId, tenantId: user.tenantId, linkedLeadId: id } });
    if (!call) throw new NotFoundException('Call not found');
    if (call.analysisStatus === 'transcribing' || call.analysisStatus === 'analyzing') return this.callDto(call);
    if (call.transcript?.trim()) {
      call.analysisStatus = 'analyzing';
      await this.callRepo.save(call);
      setImmediate(() => void this.callAnalysis.analyze(call, call.aiAnalysis?.language ?? null));
    } else if (call.recordingPath) {
      call.analysisStatus = 'transcribing';
      await this.callRepo.save(call);
      setImmediate(() => void this.callAnalysis.processUploaded(call.id));
    } else {
      throw new BadRequestException('У звонка нет записи для разбора');
    }
    return this.callDto(call);
  }

  @Delete(':id/calls/:callId')
  async deleteCall(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
    @Param('callId') callId: string,
  ) {
    await this.leadForCalls(user, id, true);
    const call = await this.callRepo.findOne({ where: { id: callId, tenantId: user.tenantId, linkedLeadId: id } });
    if (!call) throw new NotFoundException('Call not found');
    // Звонки Twilio — журнал телефонии, их здесь не удаляем; только вручную загруженные записи.
    if (call.source !== 'upload') throw new BadRequestException('Можно удалить только загруженную вручную запись');
    if (call.recordingPath) await unlink(join(getUploadsRoot(), call.recordingPath)).catch(() => undefined);
    await this.callRepo.delete({ id: call.id, tenantId: user.tenantId });
    return { ok: true };
  }
}
