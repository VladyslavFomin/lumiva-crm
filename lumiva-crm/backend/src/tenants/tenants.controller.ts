// backend/src/tenants/tenants.controller.ts
import { AuditSettings } from '../audit-log/audit-settings.decorator';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Patch,
  Put,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { mkdirSync } from 'fs';

import { getUploadsRoot } from '../common/uploads-root.util';
import { randomUUID } from 'crypto';
import { TenantsService } from './tenants.service';
import { CompanyFilesService } from './company-files.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  CurrentUser,
  type CurrentUserPayload, // <-- ВАЖНО: type-импорт
} from '../common/decorators/current-user.decorator';
import { UpdateTenantSettingsDto } from './dto/update-tenant-settings.dto';
import { UserSessionsService } from '../auth/user-sessions.service';
import { PlatformAdminGuard } from '../platform-admin/platform-admin.guard';
import { StorageQuotaService } from '../storage-quota/storage-quota.service';
import { RbacService } from '../rbac/rbac.service';
import { assertCanEditCompanySettings, canEditCompanySettings } from '../common/company-settings-access';

/** Поля PATCH /tenants/settings, которые компания меняет сама (остальное — только pl1). */
const TENANT_EDITABLE_SETTINGS = [
  'name', 'logoUrl', 'uiLanguage', 'primaryCurrency', 'aiWrapperEmailTemplateId',
  'documentRequisites', 'documentManagerName', 'legalRequisites', 'timezone', 'workingHours', 'weekStart', 'dateFormat',
] as const;

@Controller('tenants')
export class TenantsController {
  constructor(
    private readonly tenantsService: TenantsService,
    private readonly userSessions: UserSessionsService,
    private readonly companyFiles: CompanyFilesService,
    private readonly storageQuota: StorageQuotaService,
    private readonly rbac: RbacService,
  ) {}

  /** Все компании платформы (владельцы, реквизиты, Stripe ID) — только админ платформы. */
  @UseGuards(PlatformAdminGuard)
  @Get()
  async getTenants() {
    return this.tenantsService.findAll();
  }

  /**
   * Резолвинг тенанта по кастомному домену — вызывается страницей логина CRM при заходе не с
   * crm.lumiva.agency, чтобы подставить clientKey автоматически. Публичный (без JWT): нужен
   * до аутентификации, отдаёт только сам slug, ничего чувствительного.
   */
  @Get('by-domain')
  async getByDomain(@Query('host') host?: string) {
    if (!host) {
      throw new BadRequestException('host обязателен');
    }
    // companyName — чтобы страница входа на домене клиента показывала его бренд, а не Lumiva.
    const found = await this.tenantsService.findTenantByCustomDomain(host);
    if (!found) {
      throw new NotFoundException('Домен не настроен');
    }
    return found;
  }

  // ---- Получить настройки компании ----
  @UseGuards(JwtAuthGuard)
  @Get('settings')
  async getSettings(@CurrentUser() user: CurrentUserPayload) {
    if (!user?.tenantId) {
      throw new BadRequestException('No tenant in auth payload');
    }

    const uid = user.userId ?? user.sub;
    if (!uid) {
      throw new BadRequestException('No user in auth payload');
    }

    const base = await this.tenantsService.getCompanySettings(user.tenantId);
    const canDeleteTenantStorage =
      await this.companyFiles.canUserDeleteStorage(user.tenantId, uid);
    const canEditSettings = await canEditCompanySettings(this.rbac, user);
    return { ...base, canDeleteTenantStorage, canEditSettings };
  }

  // ---- Получить компоненты текущего тенанта ----
  @UseGuards(JwtAuthGuard)
  @Get('components')
  async getComponents(@CurrentUser() user: CurrentUserPayload) {
    if (!user?.tenantId) {
      throw new BadRequestException('No tenant in auth payload');
    }

    return this.tenantsService.getTenantComponents(user.tenantId);
  }

  /** Структура CRM: блоки карточек лида/проекта/сделки и бюджет проектов (читают все, меняет владелец). */
  @UseGuards(JwtAuthGuard)
  @Get('crm-layout')
  async getCrmLayout(@CurrentUser() user: CurrentUserPayload) {
    if (!user?.tenantId) throw new BadRequestException('No tenant in auth payload');
    return this.tenantsService.getCrmLayout(user.tenantId);
  }

  @UseGuards(JwtAuthGuard)
  @AuditSettings('crm_layout')
  @Put('crm-layout')
  async putCrmLayout(@CurrentUser() user: CurrentUserPayload, @Body() body: Record<string, unknown>) {
    if (!user?.tenantId) throw new BadRequestException('No tenant in auth payload');
    await assertCanEditCompanySettings(this.rbac, user);
    return this.tenantsService.saveCrmLayout(user.tenantId, body || {});
  }

  // ---- Обновить настройки компании (владелец или право 'company_settings') ----
  // Guard здесь обязателен: без него req.user пуст и любой запрос падал 400 (2026-11-06…11-14).
  @UseGuards(JwtAuthGuard)
  @AuditSettings('company_general')
  @Patch('settings')
  async updateSettings(
    @CurrentUser() user: CurrentUserPayload,
    @Body() body: UpdateTenantSettingsDto,
  ) {
    if (!user?.tenantId) {
      throw new BadRequestException('No tenant in auth payload');
    }
    await assertCanEditCompanySettings(this.rbac, user);

    // Только поля, которые компания меняет сама. Тариф, срок доступа, API, владелец и заметки
    // платформы ставит только pl1 — иначе компания могла бы выдать себе тариф одним PATCH.
    const allowed: UpdateTenantSettingsDto = {};
    for (const k of TENANT_EDITABLE_SETTINGS) {
      if ((body as any)?.[k] !== undefined) (allowed as any)[k] = (body as any)[k];
    }
    return this.tenantsService.updateCompanySettings(user.tenantId, allowed);
  }

  /** Загрузка логотипа (multipart field "file"), только owner */
  @UseGuards(JwtAuthGuard)
  @AuditSettings('company_logo')
  @Post('settings/logo')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (req, _file, cb) => {
          const tenantId = (req as any).user?.tenantId as string | undefined;
          if (!tenantId) {
            cb(new BadRequestException('No tenant'), '');
            return;
          }
          const dir = join(getUploadsRoot(), 'tenants', tenantId);
          mkdirSync(dir, { recursive: true });
          cb(null, dir);
        },
        filename: (_req, file, cb) => {
          const ext = extname(file.originalname).toLowerCase() || '.png';
          const allowed = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];
          const e = allowed.includes(ext) ? ext : '.png';
          cb(null, `logo${e}`);
        },
      }),
      limits: { fileSize: 2 * 1024 * 1024 },
      fileFilter: (_req, file, cb) => {
        if (/^image\/(png|jpeg|gif|webp)$/.test(file.mimetype)) {
          cb(null, true);
        } else {
          cb(
            new BadRequestException('Only PNG, JPEG, GIF or WebP images are allowed'),
            false,
          );
        }
      },
    }),
  )
  async uploadLogo(
    @CurrentUser() user: CurrentUserPayload,
    @UploadedFile() file: { path: string; filename: string; mimetype: string },
  ) {
    if (!user?.tenantId) {
      throw new BadRequestException('No tenant in auth payload');
    }
    await assertCanEditCompanySettings(this.rbac, user);
    if (!file) {
      throw new BadRequestException('file is required');
    }
    await this.storageQuota.assertAfterWrite(user.tenantId, file.path);
    return this.tenantsService.setLogoFromFile(user.tenantId, file);
  }

  /** Агрегированный список файлов тенанта (хранилище, логотип, вложения и т.д.) */
  @UseGuards(JwtAuthGuard)
  @Get('storage/files')
  async listStorageFiles(@CurrentUser() user: CurrentUserPayload) {
    if (!user?.tenantId) {
      throw new BadRequestException('No tenant in auth payload');
    }
    return this.companyFiles.listAggregated(user.tenantId);
  }

  @UseGuards(JwtAuthGuard)
  @Delete('storage/files/:fileId')
  async deleteStorageFile(
    @CurrentUser() user: CurrentUserPayload,
    @Param('fileId') fileId: string,
  ) {
    if (!user?.tenantId) {
      throw new BadRequestException('No tenant in auth payload');
    }
    await this.companyFiles.deleteAggregated(user, fileId);
    return { ok: true };
  }

  /** Активные входы (JWT-сессии), только owner */
  @UseGuards(JwtAuthGuard)
  @Get('sessions')
  async listSessions(@CurrentUser() user: CurrentUserPayload) {
    if (!user?.tenantId) {
      throw new BadRequestException('No tenant in auth payload');
    }
    const role = (user.role || '').toLowerCase();
    if (role !== 'owner') {
      throw new ForbiddenException('Only owner can view sessions');
    }
    return this.userSessions.listActiveForTenant(user.tenantId);
  }

  @UseGuards(JwtAuthGuard)
  @Delete('sessions/:sessionId')
  async revokeSession(
    @CurrentUser() user: CurrentUserPayload,
    @Param('sessionId') sessionId: string,
  ) {
    if (!user?.tenantId) {
      throw new BadRequestException('No tenant in auth payload');
    }
    const role = (user.role || '').toLowerCase();
    if (role !== 'owner') {
      throw new ForbiddenException('Only owner can revoke sessions');
    }
    await this.userSessions.revokeSessionForTenant(user.tenantId, sessionId);
    return { ok: true };
  }

  /** Завершить все сессии пользователя (по users.id) */
  @UseGuards(JwtAuthGuard)
  @Delete('users/:userId/sessions')
  async revokeAllUserSessions(
    @CurrentUser() user: CurrentUserPayload,
    @Param('userId') userId: string,
  ) {
    if (!user?.tenantId) {
      throw new BadRequestException('No tenant in auth payload');
    }
    const role = (user.role || '').toLowerCase();
    if (role !== 'owner') {
      throw new ForbiddenException('Only owner can revoke sessions');
    }
    const revoked = await this.userSessions.revokeAllForUser(
      user.tenantId,
      userId,
    );
    return { ok: true, revoked };
  }
}