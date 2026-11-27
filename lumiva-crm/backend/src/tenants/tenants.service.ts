// backend/src/tenants/tenants.service.ts
import { effectiveDateFormat, isDateFormat, normalizeWeekStart } from '../company-time/company-format';
import { mergeCrmLayout, readCrmLayout } from './crm-layout';
import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomUUID } from 'crypto';

import { Tenant } from './tenant.entity';
import { StaffUsersService } from '../staff/staff-users.service';
import type { StaffRole } from '../staff/staff-user.entity';
import { UpdateTenantSettingsDto } from './dto/update-tenant-settings.dto';
import { MailService } from '../mail/mail.service';
import { Site } from '../sites/site.entity';
import { TenantLogsService } from './tenant-logs.service';
import { getTenantBlockReason } from './tenant-status.util';
import { currentCatalog, isItemIncludedInPlan, ITEM_KEYS } from '../billing/price-catalog';
import { hasItem, loadItems } from '../billing/billing-sync';
import { setGiftItemQty } from '../billing/billing-apply';
import { IntegrationConnection } from '../integrations/integration-connection.entity';
import {
  applyTenantModuleToggle,
  buildPlanEntitlements,
  COMPONENT_KEYS,
  componentDefault,
  isComponentAllowedByPlan,
  isCustomDomainIncludedInPlan,
  isModuleAllowedByPlan,
  isTenantModuleEnabled,
  MODULE_KEYS,
  normalizeTenantPlan,
  pickSiteModuleOverride,
} from './plan-entitlements';
import { getTotalStorageQuotaBytes } from './storage-quota.util';
import { cloudMediaBytes } from '../storage-quota/cloud-media-bytes.util';
import {
  extractRelativePathFromPublicUrl,
  sizeBytesForRelativeUploadPath,
  sumTenantUploadsBytesOnDisk,
  toRelativeUploadsUrl,
  unlinkUploadsRelative,
} from '../common/uploads-root.util';
import { stat } from 'fs/promises';
import type { AutomationsService as AutomationsServiceType } from '../automations/automations.service';
import { companyTimezone, DEFAULT_WORKING_HOURS, isValidTimezone, sanitizeWorkingHours } from '../company-time/company-time';
import { CompanyTimeService } from '../company-time/company-time.service';

function numStorageBytes(v: string | bigint | null | undefined): number {
  if (v === undefined || v === null) return 0;
  const n = typeof v === 'bigint' ? Number(v) : Number(v);
  return Number.isFinite(n) ? n : 0;
}

@Injectable()
export class TenantsService {
  private readonly logger = new Logger(TenantsService.name);

  constructor(
    @InjectRepository(Tenant)
    private readonly repo: Repository<Tenant>,
    @InjectRepository(Site)
    private readonly sitesRepo: Repository<Site>,
    @InjectRepository(IntegrationConnection)
    private readonly integrationsRepo: Repository<IntegrationConnection>,
    private readonly staffUsers: StaffUsersService,
    private readonly mail: MailService,
    private readonly tenantLogs: TenantLogsService,
    private readonly moduleRef: ModuleRef,
    private readonly companyTime: CompanyTimeService,
  ) {}

  private applyPlanEntitlements(tenant: Tenant) {
    const entitlements = buildPlanEntitlements({
      plan: tenant.plan,
      enabledModules: tenant.enabledModules,
      enabledComponents: tenant.enabledComponents,
    });
    tenant.plan = entitlements.normalizedPlan;
    tenant.enabledModules = entitlements.enabledModules;
    tenant.enabledComponents = entitlements.enabledComponents;
  }

  /**
   * Список всех тенантов (для админ-панели и т.п.)
   */
  async findAll() {
    return this.repo.find({
      order: { createdAt: 'DESC' as any },
    });
  }

  async findOne(id: string) {
    return this.repo.findOne({ where: { id } });
  }

  /**
   * Все сайты/интеграции по всем тенантам (для админ-панели)
   */
  async findAllSitesWithTenant(params?: { tenantId?: string }) {
    const where = params?.tenantId ? { tenantId: params.tenantId } : {};
    return this.sitesRepo.find({
      where,
      relations: ['tenant'],
      order: { createdAt: 'DESC' },
    });
  }

  async findIntegrations(params?: { tenantId?: string }) {
    const where: any = { isDeleted: false };
    if (params?.tenantId) where.tenantId = params.tenantId;
    return this.integrationsRepo.find({
      where,
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * ========= Настройки компании (для /app/settings) =========
   */

  private mapCompanySettings(tenant: Tenant) {
    const extra = numStorageBytes(tenant.storageExtraBytes as any);
    const used = numStorageBytes(tenant.storageUsedBytes as any);
    const quota = getTotalStorageQuotaBytes(tenant.plan, extra);
    return {
      id: tenant.id,
      name: tenant.name,
      clientKey: tenant.clientKey,
      logoUrl: toRelativeUploadsUrl(tenant.logoUrl) ?? tenant.logoUrl ?? null,
      uiLanguage: tenant.uiLanguage,
      primaryCurrency: tenant.primaryCurrency || 'EUR',
      timezone: tenant.timezone ?? null,
      effectiveTimezone: companyTimezone(tenant),
      workingHours: tenant.workingHours ?? DEFAULT_WORKING_HOURS,
      weekStart: tenant.weekStart ?? null,
      dateFormat: tenant.dateFormat ?? null,
      effectiveDateFormat: effectiveDateFormat(tenant),
      status: tenant.status,
      plan: tenant.plan,
      apiEnabled: tenant.apiEnabled,
      activeUntil: tenant.activeUntil,
      trialEndsAt: tenant.trialEndsAt,
      ownerName: tenant.ownerName,
      ownerEmail: tenant.ownerEmail,
      notes: tenant.notes,
      documentRequisites: tenant.documentRequisites,
      documentManagerName: tenant.documentManagerName,
      legalRequisites: tenant.legalRequisites ?? [],
      createdAt: tenant.createdAt,
      updatedAt: tenant.updatedAt,
      storageUsedBytes: used,
      storageExtraBytes: extra,
      storageQuotaBytes: quota,
      aiWrapperEmailTemplateId: tenant.aiWrapperEmailTemplateId ?? null,
    };
  }

  async getCompanySettings(tenantId: string) {
    const tenant = await this.repo.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    const normalizedLogo = toRelativeUploadsUrl(tenant.logoUrl);
    if (
      normalizedLogo &&
      tenant.logoUrl &&
      normalizedLogo !== tenant.logoUrl
    ) {
      tenant.logoUrl = normalizedLogo;
      await this.repo.save(tenant);
    }

    const base = this.mapCompanySettings(tenant);
    let disk = 0;
    try {
      disk = (await sumTenantUploadsBytesOnDisk(tenantId)) + (await cloudMediaBytes(this.repo, tenantId));
    } catch {
      disk = 0;
    }
    return {
      ...base,
      storageUsedBytes: Math.max(base.storageUsedBytes, disk),
    };
  }

  async setLogoFromFile(
    tenantId: string,
    file: { path: string; filename: string },
  ) {
    const tenant = await this.repo.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }
    const newRelPath = `tenants/${tenantId}/${file.filename}`;
    const oldRel = tenant.logoUrl
      ? extractRelativePathFromPublicUrl(tenant.logoUrl)
      : null;
    const stNew = await stat(file.path);
    const used = BigInt(tenant.storageUsedBytes || '0');

    if (!oldRel) {
      tenant.storageUsedBytes = (used + BigInt(stNew.size)).toString();
    } else if (oldRel !== newRelPath) {
      const oldSz = (await sizeBytesForRelativeUploadPath(oldRel)) ?? 0;
      await unlinkUploadsRelative(oldRel).catch(() => {});
      const next = used - BigInt(oldSz) + BigInt(stNew.size);
      tenant.storageUsedBytes = (next < 0n ? 0n : next).toString();
    }

    /** Относительный путь — фронт собирает URL через API_BASE (без привязки к Host из запроса). */
    tenant.logoUrl = `/v1/uploads/${newRelPath}`;
    await this.repo.save(tenant);
    const base = this.mapCompanySettings(tenant);
    let disk = 0;
    try {
      disk = (await sumTenantUploadsBytesOnDisk(tenantId)) + (await cloudMediaBytes(this.repo, tenantId));
    } catch {
      disk = 0;
    }
    return {
      ...base,
      storageUsedBytes: Math.max(base.storageUsedBytes, disk),
    };
  }

  async updateCompanySettings(
    tenantId: string,
    patch: UpdateTenantSettingsDto,
  ) {
    const tenant = await this.repo.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    if (typeof patch.name === 'string' && patch.name.trim()) {
      tenant.name = patch.name.trim();
    }

    if (patch.logoUrl !== undefined) {
      if (!patch.logoUrl || !String(patch.logoUrl).trim()) {
        tenant.logoUrl = null;
      } else {
        const raw = String(patch.logoUrl).trim();
        tenant.logoUrl = toRelativeUploadsUrl(raw) ?? raw;
      }
    }

    if (patch.uiLanguage !== undefined) {
      tenant.uiLanguage = patch.uiLanguage || null;
    }

    if (patch.primaryCurrency !== undefined) {
      tenant.primaryCurrency = (patch.primaryCurrency || 'EUR').toUpperCase();
    }

    if ((patch as any).timezone !== undefined) {
      const tz = (patch as any).timezone;
      if (tz !== null && tz !== '' && !isValidTimezone(tz)) throw new BadRequestException('Неизвестный часовой пояс');
      tenant.timezone = tz || null;
    }

    if ((patch as any).weekStart !== undefined) {
      try {
        tenant.weekStart = normalizeWeekStart((patch as any).weekStart);
      } catch (e: any) {
        throw new BadRequestException(e?.message || 'Неверное начало недели');
      }
    }

    if ((patch as any).dateFormat !== undefined) {
      const f = (patch as any).dateFormat;
      if (f !== null && f !== '' && !isDateFormat(f)) throw new BadRequestException('Неизвестный формат даты');
      tenant.dateFormat = f || null;
    }

    if ((patch as any).workingHours !== undefined) {
      try {
        tenant.workingHours = sanitizeWorkingHours((patch as any).workingHours);
      } catch (e: any) {
        throw new BadRequestException(e?.message || 'Неверные рабочие часы');
      }
    }

    if (patch.plan !== undefined) {
      tenant.plan = patch.plan;
      // Осознанный выбор тарифа — если тенант был на триале, он больше не актуален (иначе
      // tenant-trial.scheduler.ts мог бы позже откатить именно этот выбор на free_locked).
      tenant.trialEndsAt = null;
    }
    this.applyPlanEntitlements(tenant);

    if (patch.activeUntil !== undefined) {
      tenant.activeUntil = patch.activeUntil
        ? new Date(patch.activeUntil)
        : null;
    }

    if (patch.ownerName !== undefined) {
      tenant.ownerName = patch.ownerName ? patch.ownerName.trim() : null;
    }

    if (patch.ownerEmail !== undefined) {
      tenant.ownerEmail = patch.ownerEmail ? patch.ownerEmail.trim() : null;
    }

    if (patch.apiEnabled !== undefined) {
      tenant.apiEnabled = patch.apiEnabled;
    }

    if (patch.notes !== undefined) {
      tenant.notes = patch.notes || null;
    }

    if (patch.documentRequisites !== undefined) {
      tenant.documentRequisites = patch.documentRequisites ? patch.documentRequisites.trim() : null;
    }

    if (patch.documentManagerName !== undefined) {
      tenant.documentManagerName = patch.documentManagerName ? patch.documentManagerName.trim() : null;
    }

    if (patch.legalRequisites !== undefined) {
      tenant.legalRequisites = Array.isArray(patch.legalRequisites)
        ? patch.legalRequisites.filter((it) => it && it.value && String(it.value).trim())
        : null;
    }

    if (patch.aiWrapperEmailTemplateId !== undefined) {
      const v = patch.aiWrapperEmailTemplateId;
      tenant.aiWrapperEmailTemplateId =
        v && String(v).trim() ? String(v).trim() : null;
    }

    await this.repo.save(tenant);
    this.companyTime.invalidate(tenantId);

    return this.mapCompanySettings(tenant);
  }

   /**
   * ========= Базовое создание tenant (+ владелец) =========
   */

  async createTenant(dto: {
    name: string;
    ownerEmail: string;
    ownerFullName?: string;
    avatarUrl?: string | null;
    clientKey?: string;
    logoUrl?: string | null;
    uiLanguage?: string | null;
  }) {
    const rawKey =
      dto.clientKey?.trim() ||
      dto.name
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '-')
        .replace(/[^a-z0-9-]/g, '');
    const baseKey = rawKey || `client-${randomUUID().slice(0, 8)}`;
    let clientKey = baseKey;
    let attempts = 0;
    while (await this.repo.findOne({ where: { clientKey } })) {
      attempts += 1;
      clientKey = `${baseKey}-${randomUUID().slice(0, 4)}`;
      if (attempts > 5) break;
    }

    const tenant = this.repo.create({
      clientKey,
      name: dto.name.trim(),
      status: 'active',
      plan: 'standard',
      logoUrl: dto.logoUrl ?? null,
      uiLanguage: dto.uiLanguage ?? 'ru',
    });
    this.applyPlanEntitlements(tenant);

    await this.repo.save(tenant);

    const ownerTenantUser = await this.createTenantLocalUser(
      tenant.id,
      dto.ownerEmail,
      dto.ownerFullName ?? dto.ownerEmail,
      dto.avatarUrl ?? null,
    );

    await this.staffUsers.createForTenant(tenant.id, {
      email: dto.ownerEmail,
      fullName: dto.ownerFullName ?? dto.ownerEmail,
      department: 'Management',
      role: 'owner' as StaffRole,
      avatarUrl: dto.avatarUrl ?? null,
      externalId: ownerTenantUser.id,
    });

    try {
      // Ленивый import — статический сломал бы бут приложения циклом
      // tenants.service -> automations.service -> integrations.service -> tenants.service.
      const { AutomationsService } = await import('../automations/automations.service.js');
      const automationsService = this.moduleRef.get<AutomationsServiceType>(AutomationsService, { strict: false });
      await automationsService.seedDefaultBookingAutomation(tenant.id);
    } catch (error) {
      this.logger.error('Failed to seed default booking automation', error as Error);
    }

    return tenant;
  }

  async findByClientKey(clientKey: string) {
    return this.repo.findOne({ where: { clientKey } });
  }

  /**
   * Временная «фейковая» реализация tenant_users —
   * потом заменишь на реальную таблицу.
   */
  private async createTenantLocalUser(
    tenantId: string,
    email: string,
    fullName: string,
    avatarUrl: string | null,
  ) {
    return {
      id: randomUUID(),
      tenantId,
      email,
      fullName,
      avatarUrl,
    };
  }

  /**
   * ===== Админ-операции =====
   */

  /**
   * Создание тенанта из админ-панели.
   */
  async platformCreateTenant(dto: {
    name: string;
    ownerEmail: string;
    ownerFullName?: string;
    clientKey?: string;
    status?: string;
    plan?: string;
    apiEnabled?: boolean;
    activeUntil?: string | null;
    ownerName?: string | null;
    notes?: string | null;
  }) {
    // 1) базовое создание + owner/staff-user
    const created = await this.createTenant({
      name: dto.name,
      ownerEmail: dto.ownerEmail,
      ownerFullName: dto.ownerFullName ?? dto.ownerName ?? dto.ownerEmail,
      clientKey: dto.clientKey,
      avatarUrl: null,
      logoUrl: null,
      uiLanguage: 'ru',
    });

    // 2) админские поля
    if (dto.status) created.status = dto.status as any;
    if (dto.plan) created.plan = dto.plan as any;
    if (typeof dto.apiEnabled === 'boolean') {
      created.apiEnabled = dto.apiEnabled;
    }
    if (dto.activeUntil !== undefined) {
      created.activeUntil = dto.activeUntil
        ? new Date(dto.activeUntil)
        : null;
    }
    if (dto.ownerName !== undefined) {
      created.ownerName = dto.ownerName;
    }
    if (dto.ownerEmail !== undefined) {
      created.ownerEmail = dto.ownerEmail;
    }
    if (dto.notes !== undefined) {
      created.notes = dto.notes;
    }

    this.applyPlanEntitlements(created);
    await this.repo.save(created);

    // 3) Отправляем инвайт владельцу
    try {
      // ВАЖНО: используем PASSWORD_RESET_URL,
      // у тебя он уже есть в .env:
      // PASSWORD_RESET_URL=https://crm.lumiva.agency/set-password
      const baseUrl =
        process.env.PASSWORD_RESET_URL ||
        'https://crm.lumiva.agency/set-password';

      const fullName =
        dto.ownerFullName ?? dto.ownerName ?? dto.ownerEmail;

      // Фронтовый URL: /set-password?email=...&clientKey=...
      const inviteLink = `${baseUrl}?email=${encodeURIComponent(
        dto.ownerEmail,
      )}&clientKey=${encodeURIComponent(created.clientKey)}`;

      this.logger.log(
        `Sending owner invite to ${dto.ownerEmail} for tenant=${created.clientKey}, link=${inviteLink}`,
      );

      await this.mail.sendOwnerInviteEmail({
        to: dto.ownerEmail,
        fullName,
        tenantName: created.name,
        link: inviteLink,
      });

      this.logger.log(
        `Owner invite sent to ${dto.ownerEmail} for tenant=${created.clientKey}`,
      );
    } catch (err) {
      this.logger.error(
        `Failed to send owner invite to ${dto.ownerEmail}`,
        (err as any).stack || String(err),
      );
      // Ошибку наружу не кидаем — создание тенанта не должно падать из-за SMTP
    }

    return created;
  }

  /**
   * Обновление тенанта из админ-панели.
   */
  async platformUpdateTenant(
    id: string,
    patch: {
      name?: string;
      clientKey?: string;
      status?: string;
      plan?: string;
      apiEnabled?: boolean;
      activeUntil?: string | null;
      ownerName?: string | null;
      ownerEmail?: string | null;
      notes?: string | null;
      paymentProvider?: 'stripe' | 'yookassa' | 'iyzico' | 'paddle' | 'wayforpay' | 'mono' | null;
    },
  ) {
    const tenant = await this.repo.findOne({ where: { id } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    const prevStatus = tenant.status;
    const prevActiveUntil = tenant.activeUntil;

    if (patch.name !== undefined && patch.name.trim()) {
      tenant.name = patch.name.trim();
    }
    if (patch.clientKey !== undefined && patch.clientKey.trim()) {
      tenant.clientKey = patch.clientKey.trim();
    }
    if (patch.status !== undefined) {
      tenant.status = patch.status as any;
    }
    if (patch.plan !== undefined) {
      tenant.plan = patch.plan as any;
      // pl1-админ явно назначил тариф — если тенант был на триале, снимаем метку, иначе
      // tenant-trial.scheduler.ts мог бы позже откатить это ручное назначение на free_locked.
      tenant.trialEndsAt = null;
    }
    this.applyPlanEntitlements(tenant);
    if (typeof patch.apiEnabled === 'boolean') {
      tenant.apiEnabled = patch.apiEnabled;
    }
    if (patch.activeUntil !== undefined) {
      tenant.activeUntil = patch.activeUntil
        ? new Date(patch.activeUntil)
        : null;
    }
    if (patch.ownerName !== undefined) {
      tenant.ownerName = patch.ownerName;
    }
    if (patch.ownerEmail !== undefined) {
      tenant.ownerEmail = patch.ownerEmail;
    }
    if (patch.notes !== undefined) {
      tenant.notes = patch.notes;
    }
    if (patch.paymentProvider !== undefined) {
      tenant.paymentProvider = patch.paymentProvider;
    }

    await this.repo.save(tenant);

    if (
      this.tenantLogs &&
      (prevStatus !== tenant.status ||
        (prevActiveUntil?.getTime() || null) !==
          (tenant.activeUntil?.getTime() || null))
    ) {
      await this.tenantLogs.record({
        tenantId: tenant.id,
        type: 'status_changed',
        message: `Tenant status updated to ${tenant.status}`,
        meta: {
          prevStatus,
          nextStatus: tenant.status,
          prevActiveUntil,
          nextActiveUntil: tenant.activeUntil,
        },
      });
    }

    return tenant;
  }

  /**
   * Записать запрошенный кастомный домен тенанта (из pl1) и перевести в pending — реальный
   * выпуск сертификата/vhost делает scripts/provision-tenant-domain.sh вручную, он же по
   * итогу вызовет markCustomDomainActive/Failed.
   */
  async setTenantCustomDomain(id: string, customDomain: string | null) {
    const tenant = await this.repo.findOne({ where: { id } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    if (customDomain === null) {
      tenant.customDomain = null;
      tenant.customDomainStatus = 'none';
      tenant.customDomainError = null;
      return this.repo.save(tenant);
    }

    if (!isCustomDomainIncludedInPlan(tenant.plan)) {
      throw new ForbiddenException(
        'Кастомный домен доступен только на тарифе Ultimate',
      );
    }

    const normalized = customDomain.trim().toLowerCase();
    if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(normalized)) {
      throw new BadRequestException('Некорректный домен');
    }

    const existing = await this.repo.findOne({ where: { customDomain: normalized } });
    if (existing && existing.id !== id) {
      throw new BadRequestException('Этот домен уже используется другим тенантом');
    }

    tenant.customDomain = normalized;
    tenant.customDomainStatus = 'pending';
    tenant.customDomainError = null;
    return this.repo.save(tenant);
  }

  /** Вызывается провижининг-скриптом (или вручную из pl1) после успешного выпуска vhost+сертификата. */
  async markCustomDomainActive(id: string) {
    const tenant = await this.repo.findOne({ where: { id } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }
    tenant.customDomainStatus = 'active';
    tenant.customDomainError = null;
    return this.repo.save(tenant);
  }

  /** Вызывается провижининг-скриптом при ошибке certbot/nginx — причина видна в pl1. */
  async markCustomDomainFailed(id: string, error: string) {
    const tenant = await this.repo.findOne({ where: { id } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }
    tenant.customDomainStatus = 'failed';
    tenant.customDomainError = error;
    return this.repo.save(tenant);
  }

  /**
   * Публичный резолвинг тенанта по хосту запроса — используется страницей логина CRM, чтобы
   * на кастомном домене клиента подставить его clientKey автоматически. Отдаёт результат
   * только для доменов в статусе active, независимо от того, заблокирован ли сам тенант
   * (блокировку логин всё равно проверит по clientKey при попытке входа).
   */
  async findTenantByCustomDomain(
    host: string,
  ): Promise<{ clientKey: string; companyName: string } | null> {
    const normalized = host.trim().toLowerCase();
    const tenant = await this.repo.findOne({
      where: { customDomain: normalized, customDomainStatus: 'active' },
    });
    return tenant ? { clientKey: tenant.clientKey, companyName: tenant.name } : null;
  }

  /**
   * Удаление тенанта вместе со всеми связанными данными.
   *
   * Большинство доменных таблиц (40+) каскадно удаляются сами при `DELETE FROM tenants`,
   * поскольку их `tenant_id`/`tenantId` FK объявлен с `ON DELETE CASCADE`. Но часть таблиц
   * этого не делает — либо потому что их FK на tenants исторически создан без ON DELETE
   * CASCADE (crm_projects/crm_project_activities/crm_staff_users — исправлено миграцией
   * 20260901130000, но чиним и здесь на случай, если миграция ещё не накатана), либо потому
   * что они блокируют удаление СВЯЗАННЫХ таблиц ещё до того, как дело доходит до самого
   * tenants: sales.lead_id/contact_id/project_id/channel_id и
   * crm_project_activities.project_id указывают на leads/contacts/crm_projects/sales_channels
   * без ON DELETE CASCADE, а staff_users.department_id и departments.manager_id образуют
   * взаимную (циклическую) ссылку друг на друга. Раньше эта функция знала только про 5
   * таблиц из ранней версии схемы (staff_users/api_tokens/leads/sites/users) — с тех пор
   * появилось множество модулей (Sales/Projects/Departments и т.д.), и удаление тенанта с
   * реальными данными стабильно падало 500-й из-за FK-ограничений в этих новых таблицах.
   */
  async platformDeleteTenant(id: string) {
    const tenant = await this.repo.findOne({ where: { id } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    this.logger.log(`Deleting tenant ${id} (${tenant.clientKey}) with cascade…`);

    await this.repo.manager.transaction(async (em) => {
      // Разрываем циклическую ссылку staff_users.department_id <-> departments.manager_id —
      // иначе ни одну из двух таблиц не удалить первой без нарушения FK на другой.
      await em.query(`UPDATE staff_users SET department_id = NULL WHERE tenant_id = $1`, [id]);
      await em.query(`UPDATE departments SET manager_id = NULL WHERE tenant_id = $1`, [id]);

      // Освобождаем project_tables от ссылки crm_projects.table_id (NO ACTION).
      await em.query(`UPDATE crm_projects SET table_id = NULL WHERE tenant_id = $1`, [id]);

      // Продажи — лист графа зависимостей (на них никто не ссылается), но сами они
      // ссылаются на leads/contacts/crm_projects/sales_channels без ON DELETE CASCADE —
      // удаляем их первыми, иначе не удалить ни один из этих четырёх типов записей.
      await em.query(`DELETE FROM sales WHERE "tenantId" = $1`, [id]);

      // Активность по проектам ссылается на crm_projects без каскада — сначала она.
      await em.query(`DELETE FROM crm_project_activities WHERE tenant_id = $1`, [id]);
      await em.query(`DELETE FROM crm_projects WHERE tenant_id = $1`, [id]);

      // Легаси/неиспользуемая таблица с прямым (без каскада) FK на tenants — если в ней
      // остались строки для этого тенанта, DELETE FROM tenants упадёт.
      await em.query(`DELETE FROM crm_staff_users WHERE tenant_id = $1`, [id]);

      // Таблицы без собственного FK на tenants вообще — каскад от tenants их не заденет,
      // удаляем явно (project_tables уже свободна от ссылок из crm_projects выше;
      // sales_channels уже свободна от ссылок из sales выше).
      await em.query(`DELETE FROM project_tables WHERE "tenantId" = $1`, [id]);
      await em.query(`DELETE FROM sales_channels WHERE "tenantId" = $1`, [id]);

      // Универсальная зачистка (аудит 2026-09-02): раньше здесь заканчивался захардкоженный
      // список из нескольких таблиц, который приходилось вручную дополнять при каждом новом
      // модуле — и он стабильно отставал: на момент аудита нашлось ~100 таблиц с колонкой
      // tenantId/tenant_id, у которых НЕТ вообще никакого FK на tenants (ни каскадного, ни
      // обычного) — Bookings/Hotels/Products/Marketing/WhatsApp/Telephony/Esign/Helpdesk/AI/
      // Payments и другие целые модули. Вместо ещё одного ручного списка — рантайм-обнаружение
      // ВСЕХ таблиц с такой колонкой через information_schema и удаление их строк для этого
      // тенанта с повторными проходами: каждая попытка — в своём SAVEPOINT (Postgres/TypeORM
      // поддерживают вложенные транзакции через SAVEPOINT), поэтому FK-ошибка на одной таблице
      // не обрушивает всю операцию — просто откладываем её на следующий проход, когда табицы,
      // от которых она зависела, уже опустеют. Само собой чинит порядок между модулями и не
      // требует, чтобы кто-то помнил дополнить список при добавлении новой таблицы в будущем.
      const tenantColumns: { table_name: string; column_name: string }[] = await em.query(
        `SELECT table_name, column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND column_name IN ('tenantId', 'tenant_id')
           AND table_name <> 'tenants'`,
      );
      let remaining = tenantColumns.map((c) => ({ table: c.table_name, column: c.column_name }));
      const lastError: Record<string, string> = {};
      let previousCount = -1;
      while (remaining.length > 0 && remaining.length !== previousCount) {
        previousCount = remaining.length;
        const stillRemaining: typeof remaining = [];
        for (const t of remaining) {
          try {
            await em.transaction(async (em2) => {
              await em2.query(`DELETE FROM "${t.table}" WHERE "${t.column}" = $1`, [id]);
            });
          } catch (err: any) {
            lastError[t.table] = err?.message || String(err);
            stillRemaining.push(t);
          }
        }
        remaining = stillRemaining;
      }
      if (remaining.length > 0) {
        throw new Error(
          `platformDeleteTenant: не удалось очистить ${remaining.length} таблиц(у) ` +
            `(неразрешимая FK-зависимость): ${remaining
              .map((t) => `${t.table} — ${lastError[t.table]}`)
              .join('; ')}`,
        );
      }

      // Сам тенант — всё остальное (то немногое, что реально каскадируется через ON DELETE
      // CASCADE на tenant_id/tenantId FK) удалится автоматически; всё остальное уже пусто
      // после зачистки выше.
      await em
        .createQueryBuilder()
        .delete()
        .from(Tenant)
        .where('id = :id', { id })
        .execute();
    });

    this.logger.log(`Tenant ${id} deleted successfully`);

    return { ok: true };
  }

  async getTenantLogs(tenantId: string, limit = 50) {
    return this.tenantLogs.findRecent(tenantId, limit);
  }

  async getAllLogs(params?: { tenantId?: string; limit?: number }) {
    return this.tenantLogs.findRecentAll(params);
  }

  async pruneResetTokens() {
    await this.staffUsers.pruneExpiredTokens();
    return { ok: true };
  }

  async issueOwnerPasswordResetLink(id: string) {
    const tenant = await this.repo.findOne({ where: { id } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }
    if (!tenant.ownerEmail) {
      throw new NotFoundException('Owner email is not set for this tenant');
    }

    const res = await this.staffUsers.issuePasswordResetToken({
      tenantId: tenant.id,
      email: tenant.ownerEmail,
      fullName: tenant.ownerName ?? tenant.ownerEmail,
      tenantName: tenant.name,
      sendEmail: false,
      actor: { source: 'admin' },
    });

    return {
      link: res.link,
      expiresAt: res.expiresAt,
      email: tenant.ownerEmail,
    };
  }

  async sendOwnerPasswordResetEmail(id: string, to?: string) {
    const tenant = await this.repo.findOne({ where: { id } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }
    if (!tenant.ownerEmail) {
      throw new NotFoundException('Owner email is not set for this tenant');
    }

    await this.staffUsers.issuePasswordResetToken({
      tenantId: tenant.id,
      email: tenant.ownerEmail,
      fullName: tenant.ownerName ?? tenant.ownerEmail,
      tenantName: tenant.name,
      sendEmail: true,
      sendTo: to || tenant.ownerEmail,
      emailTemplate: 'reset',
      actor: { source: 'admin' },
    });

    return { ok: true, sentTo: to || tenant.ownerEmail };
  }

  async getTenantInfo(tenantId: string) {
    const tenant = await this.repo.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    return {
      id: tenant.id,
      clientKey: tenant.clientKey ?? null,
      name: tenant.name ?? null,
      status: tenant.status ?? null,
      plan: tenant.plan ?? null,
      apiEnabled: tenant.apiEnabled ?? null,
      activeUntil: tenant.activeUntil ?? null,
      trialEndsAt: tenant.trialEndsAt ?? null,
      ownerName: tenant.ownerName ?? null,
      ownerEmail: tenant.ownerEmail ?? null,
    };
  }

  async getTenantMeta(tenantId: string) {
    const tenant = await this.repo.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    return {
      enabledModules: tenant.enabledModules ?? {},
      enabledComponents: tenant.enabledComponents ?? {},
    };
  }

  /**
   * ===== Управление модулями тенента =====
   */

  /**
   * Получить список модулей тенента
   */
  async getTenantModules(tenantId: string, site?: Site | null) {
    const tenant = await this.repo.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    const enabledModules = tenant.enabledModules || {};
    const siteOverrides = site?.enabledModules ?? null;

    return MODULE_KEYS.map((key) => {
      const tenantOn = isTenantModuleEnabled(key, enabledModules);
      const ov = pickSiteModuleOverride(key, siteOverrides);
      const raw = ov === undefined ? tenantOn : ov;
      const enabled =
        isModuleAllowedByPlan(key, tenant.plan) && tenantOn && raw;
      return {
        key,
        enabled,
        allowedByPlan: isModuleAllowedByPlan(key, tenant.plan),
        plan: normalizeTenantPlan(tenant.plan),
      };
    });
  }

  /**
   * Идемпотентно выставить модуль тенанта (интеграции Wizard / служебные сценарии).
   * Не включает модуль, если план не позволяет; не пишет в БД, если состояние уже такое.
   */
  async reconcileTenantModule(
    tenantId: string,
    moduleKey: string,
    desired: boolean,
  ): Promise<void> {
    const tenant = await this.repo.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }
    const current = isTenantModuleEnabled(moduleKey, tenant.enabledModules || {});
    if (current === desired) return;
    if (desired && !isModuleAllowedByPlan(moduleKey, tenant.plan)) {
      return;
    }
    await this.toggleTenantModule(tenantId, moduleKey, desired);
  }

  /**
   * Включить/выключить модуль у тенента
   */
  async toggleTenantModule(
    tenantId: string,
    moduleKey: string,
    enabled: boolean,
  ) {
    const tenant = await this.repo.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    if (enabled && !isModuleAllowedByPlan(moduleKey, tenant.plan)) {
      throw new BadRequestException(
        `Module "${moduleKey}" is not available on current plan "${normalizeTenantPlan(tenant.plan)}"`,
      );
    }

    const enabledModules = tenant.enabledModules || {};
    applyTenantModuleToggle(moduleKey, enabled, enabledModules);
    tenant.enabledModules = enabledModules;

    await this.repo.save(tenant);

    return {
      key: moduleKey,
      enabled,
      allowedByPlan: isModuleAllowedByPlan(moduleKey, tenant.plan),
      plan: normalizeTenantPlan(tenant.plan),
    };
  }

  /**
   * Получить модули тенента по clientKey (для публичного API)
   */
  async getTenantModulesByClientKey(clientKey: string) {
    const tenant = await this.repo.findOne({ where: { clientKey } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    return this.getTenantModules(tenant.id);
  }

  /**
   * ===== Управление компонентами CRM =====
   */

  async getCrmLayout(tenantId: string) {
    const t = await this.repo.findOne({ where: { id: tenantId }, select: ['id', 'crmLayout'] as any });
    if (!t) throw new NotFoundException('Tenant not found');
    return readCrmLayout((t as any).crmLayout);
  }

  async saveCrmLayout(tenantId: string, patch: Record<string, unknown>) {
    const t = await this.repo.findOne({ where: { id: tenantId }, select: ['id', 'crmLayout'] as any });
    if (!t) throw new NotFoundException('Tenant not found');
    const next = mergeCrmLayout((t as any).crmLayout, patch);
    await this.repo.update({ id: tenantId }, { crmLayout: next } as any);
    return next;
  }

  /**
   * Получить список компонентов тенента
   */
  async getTenantComponents(tenantId: string) {
    const tenant = await this.repo.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    const enabledComponents = tenant.enabledComponents || {};
    const planAllowed = (key: string) => isComponentAllowedByPlan(key, tenant.plan);
    // разделы платных позиций, которые уже входят в тариф (например «Счета клиентов» в Enterprise):
    // выключенными они показываются в меню как «в тарифе», а не «платно»
    const cat = currentCatalog();
    const plan = normalizeTenantPlan(tenant.plan);
    const included = new Set<string>();
    for (const k of ITEM_KEYS) if (isItemIncludedInPlan(cat, k, plan)) (cat.items[k].components || []).forEach((c) => included.add(c));

    return COMPONENT_KEYS.map((key) => ({
      key,
      // явно заданное в pl1 — как есть (в том числе сверх тарифа); не задано — прежний общий тумблер, иначе тариф
      enabled: typeof enabledComponents[key] === 'boolean' ? enabledComponents[key] as boolean : planAllowed(key) && componentDefault(key, enabledComponents as Record<string, boolean>),
      allowedByPlan: planAllowed(key),
      includedInPlan: included.has(key),
      plan: normalizeTenantPlan(tenant.plan),
    }));
  }

  /**
   * Включить/выключить компонент у тенента
   */
  async toggleTenantComponent(
    tenantId: string,
    componentKey: string,
    enabled: boolean,
  ) {
    const tenant = await this.repo.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    if (enabled && !isComponentAllowedByPlan(componentKey, tenant.plan)) {
      throw new BadRequestException(
        `Component "${componentKey}" is not available on current plan "${normalizeTenantPlan(tenant.plan)}"`,
      );
    }

    tenant.enabledComponents = { ...(tenant.enabledComponents || {}), [componentKey]: enabled };

    await this.repo.save(tenant);

    // Платный раздел (финмодель 2026-11-22): включение в pl1 без покупки = подарок позиции подписки,
    // иначе синхронизация подписки выключит его обратно. Выключение подарок не трогает.
    if (enabled) {
      const cat = currentCatalog();
      const itemKey = ITEM_KEYS.find((k) => cat.items[k].components?.includes(componentKey));
      if (itemKey) {
        const q = (sql: string, p?: unknown[]) => this.repo.query(sql, p);
        const items = await loadItems(q, tenantId);
        if (!hasItem(cat, items, itemKey, tenant.plan)) {
          await setGiftItemQty(q, tenantId, itemKey, 1, 'включено в pl1 (тумблер раздела)');
        }
      }
    }

    return {
      key: componentKey,
      enabled,
      allowedByPlan: isComponentAllowedByPlan(componentKey, tenant.plan),
      plan: normalizeTenantPlan(tenant.plan),
    };
  }

  /**
   * Получить компоненты тенента по clientKey (для публичного API)
   */
  async getTenantComponentsByClientKey(clientKey: string) {
    const tenant = await this.repo.findOne({ where: { clientKey } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    return this.getTenantComponents(tenant.id);
  }
}
