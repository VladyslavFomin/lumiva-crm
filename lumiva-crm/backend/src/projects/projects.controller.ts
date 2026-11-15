import { CrmDictionariesService } from '../crm-dictionaries/crm-dictionaries.service';
import { DealPipelinesService } from './deal-pipelines.service';
import { ModuleRef } from '@nestjs/core';
import { ProjectStatusesService } from './project-statuses.service';
import { ColumnAccessService } from '../column-access/column-access.service';
import { ColumnAccessInterceptor, ColumnAccessTable } from '../column-access/column-access.interceptor';
// backend/src/projects/projects.controller.ts

import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Delete,
  Query,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  ForbiddenException,
  BadRequestException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FileInterceptor } from '@nestjs/platform-express';
import { ProjectMediaService } from '../media/project-media.service';
import { MEDIA_CHUNK_BYTES } from '../media/media.constants';

import { ProjectsService } from './projects.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { CurrentUserPayload } from '../common/decorators/current-user.decorator';
import { RbacGuard } from '../rbac/rbac.guard';
import { RequirePermission } from '../rbac/require-permission.decorator';
import { RbacService } from '../rbac/rbac.service';
import { ProjectTablesService } from '../project-tables/project-tables.service';
import { ProjectTableAccessGuard } from '../project-tables/project-table-access.guard';
import { RequireTableRole } from '../project-tables/require-table-role.decorator';

import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { ChangeStatusDto } from './dto/change-status.dto';

import { User } from '../users/user.entity';
import { StaffUser } from '../staff/staff-user.entity';

@Controller('projects')
@UseGuards(JwtAuthGuard, RbacGuard, ProjectTableAccessGuard)
@UseInterceptors(ColumnAccessInterceptor)
@RequirePermission('projects', 'read')
export class ProjectsController {
  private readonly logger = new Logger(ProjectsController.name);

  constructor(
    private readonly columnAccess: ColumnAccessService,
    private readonly projectsService: ProjectsService,
    private readonly projectTablesService: ProjectTablesService,

    @InjectRepository(User)
    private readonly userRepo: Repository<User>,

    @InjectRepository(StaffUser)
    private readonly staffRepo: Repository<StaffUser>,

    private readonly rbac: RbacService,
    private readonly statuses: ProjectStatusesService,
    private readonly pipelines: DealPipelinesService,
    private readonly moduleRef: ModuleRef,
    private readonly crmDictionaries: CrmDictionariesService,
  ) {}

  // ================== POST /projects/:id/create-sale ==================
  /** «Создать продажу» из выигранной сделки (повторно — та же продажа, без дублей). */
  @Post(':id/create-sale')
  @RequireTableRole('owner', 'editor')
  async createSaleFromDeal(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    const { tenantId, role } = user;
    const canSales = await this.rbac.canForUser(tenantId, (user as any).staffUserId || '', role as any, 'sales');
    if (!canSales) throw new ForbiddenException('Недостаточно прав для создания продажи');
    const deal = await this.projectsService.findOneForTenant(tenantId, id);
    if (deal.kind !== 'deal') throw new BadRequestException('Продажу из карточки можно создать только у сделки');
    if (role !== 'owner') {
      const staff = await this.getCurrentStaff(user);
      if (!staff || !this.canWriteProject(deal, staff)) throw new ForbiddenException('Недостаточно прав для этой сделки');
    }
    const outcome = await this.statuses.outcomeOf(tenantId, await this.projectsService.statusKindOf(tenantId, deal), deal.status);
    if (outcome !== 'won') throw new BadRequestException('Сначала переведите сделку в выигранный статус');
    const { SalesService } = require('../sales/sales.service');
    const sales = this.moduleRef.get(SalesService, { strict: false });
    const r = await sales.createFromDeal(tenantId, {
      id: deal.id,
      name: deal.name,
      amount: deal.amount,
      currency: deal.currency,
      leadId: deal.leadId,
      contactId: deal.contactId,
      ownerName: deal.ownerName,
    });
    if (r.created) {
      await this.projectsService.createActivity({
        tenantId,
        projectId: deal.id,
        action: 'sale_created',
        actor: { userId: user.userId ?? user.sub, email: user.email, name: (user as any).name },
        payload: { saleId: r.sale.id, amount: r.sale.amount, currency: r.sale.currency },
      });
    }
    return { saleId: r.sale.id, created: r.created };
  }

  /** Проект принадлежит основной ("Таблица") таблице тенанта — тогда действует старая
   * логика ownerUserIds/isProjectMine. На приватных таблицах эту проверку не делаем:
   * доступ уже ограничен ProjectTableAccessGuard по членству в таблице. */
  private async isDefaultTable(tenantId: string, tableId: string | null | undefined): Promise<boolean> {
    if (!tableId) return true;
    const main = await this.projectTablesService.ensureDefaultTable(tenantId);
    return tableId === main.id;
  }

  /** Находим staff-профиль для текущего JWT пользователя */
  private async getCurrentStaff(
    user: CurrentUserPayload,
  ): Promise<StaffUser | null> {
    this.logger.debug(`getCurrentStaff.user = ${JSON.stringify(user)}`);

    const { userId, tenantId, email } = user as any;

    // 1) Пытаемся найти сотрудника ПО EMAIL ИЗ JWT
    if (email) {
      const staffByEmail = await this.staffRepo.findOne({
        where: { tenantId, email },
      });
      if (staffByEmail) {
        this.logger.debug(
          `getCurrentStaff -> staff by email ${email}: ${staffByEmail.id}`,
        );
        return staffByEmail;
      }
    }

    // 2) Если по email не нашли — пробуем через таблицу users
    if (userId) {
      const authUser = await this.userRepo.findOne({
        where: { id: userId, tenantId },
      });
      this.logger.debug(
        `getCurrentStaff.authUser = ${
          authUser
            ? JSON.stringify({ id: authUser.id, email: authUser.email })
            : 'null'
        }`,
      );

      if (!authUser) return null;

      const staffViaUser = await this.staffRepo.findOne({
        where: { tenantId, email: authUser.email },
      });
      this.logger.debug(
        `getCurrentStaff.staff (via user email) = ${
          staffViaUser
            ? JSON.stringify({ id: staffViaUser.id, email: staffViaUser.email })
            : 'null'
        }`,
      );

      return staffViaUser ?? null;
    }

    return null;
  }

  /** Проверяем, является ли сотрудник владельцем проекта */
  private isProjectMine(project: any, staff: StaffUser | null): boolean {
    if (!staff) return false;

    const staffId = staff.id;
    const fullName = staff.fullName?.trim();

    const mineByIds =
      Array.isArray(project.ownerUserIds) &&
      project.ownerUserIds.includes(staffId);
    const mineById = project.ownerUserId && project.ownerUserId === staffId;
    const mineByName =
      fullName &&
      project.ownerName &&
      project.ownerName.trim() === fullName;

    this.logger.debug(
      `isProjectMine = ${JSON.stringify({
        projectId: project.id,
        projectOwnerUserId: project.ownerUserId ?? null,
        projectOwnerName: project.ownerName ?? null,
        staffId,
        staffFullName: fullName ?? null,
        mineByIds,
        mineById,
        mineByName,
      })}`,
    );

    return Boolean(mineByIds || mineById || mineByName);
  }

  /** Наблюдатель проекта (Project.accessMembers): 'reader' | 'editor' | null. */
  private watcherRole(project: any, staff: StaffUser | null): 'reader' | 'editor' | null {
    if (!staff || !Array.isArray(project?.accessMembers)) return null;
    const row = project.accessMembers.find((m: any) => m?.staffUserId === staff.id);
    return row ? (row.role === 'editor' ? 'editor' : 'reader') : null;
  }

  /** Видеть проект основной таблицы: ответственный, любой наблюдатель или право
   * «Видеть все проекты» (projects_view_all — только просмотр, напр. для аналитики). */
  private canReadProject(project: any, staff: StaffUser | null, viewAll = false): boolean {
    return viewAll || this.isProjectMine(project, staff) || this.watcherRole(project, staff) !== null;
  }

  private async canViewAllProjects(user: CurrentUserPayload): Promise<boolean> {
    return this.rbac.canForUser(user.tenantId, (user as any).staffUserId || '', user.role as any, 'projects_view_all');
  }

  /** Менять проект основной таблицы: ответственный или наблюдатель-редактор. */
  private canWriteProject(project: any, staff: StaffUser | null): boolean {
    return this.isProjectMine(project, staff) || this.watcherRole(project, staff) === 'editor';
  }

  /** Для фронта: 'reader' — карточка только для просмотра. */
  private withMyAccess<T extends object>(project: T, access: 'full' | 'reader'): T & { myAccess: 'full' | 'reader' } {
    return Object.assign(project, { myAccess: access });
  }

  // ================== GET /projects ==================
  @Get()
  @ColumnAccessTable('projects')
  @RequireTableRole('owner', 'editor', 'reader')
  async list(
    @CurrentUser() user: CurrentUserPayload,
    @Query('status') status?: string,
    @Query('leadId') leadId?: string,
    @Query('q') q?: string,
    @Query('archived') archived?: string,
    @Query('deleted') deleted?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('tableId') tableId?: string,
    @Query('kind') kindParam?: string,
    @Query('pipeline') pipelineParam?: string,
  ) {
    const { tenantId, role } = user;
    const isDeals = kindParam === 'deal';
    // воронка сделок: 'main' или id своей воронки (чужой/неверный id → 400)
    const pipeline = isDeals && pipelineParam ? pipelineParam : undefined;
    if (pipeline && pipeline !== 'main') await this.pipelines.statusKindFor(tenantId, pipeline);

    const main = await this.projectTablesService.ensureDefaultTable(tenantId);
    // сделки — отдельный раздел без «таблиц проектов»: видимость как у основной таблицы
    const effectiveTableId = isDeals ? undefined : tableId || main.id;

    const raw = await this.projectsService.findAllForTenant({
      tenantId,
      kind: isDeals ? 'deal' : 'project',
      pipeline,
      tableId: effectiveTableId,
      status: status as any,
      leadId,
      q,
      includeArchived: archived === '1' || archived === 'true',
      onlyArchived: archived === '1' || archived === 'true',
      onlyDeleted: deleted === '1' || deleted === 'true',
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });

    // Приватная (не основная) таблица: доступ уже проверен ProjectTableAccessGuard —
    // любой участник таблицы видит все её проекты, без пофильтровки по ownerUserIds.
    if (!isDeals && effectiveTableId !== main.id) {
      return raw;
    }

    // owner видит всё
    if (role === 'owner') {
      return raw;
    }

    // остальные – только свои проекты
    const staff = await this.getCurrentStaff(user);
    if (!staff) {
      this.logger.debug('list: staff not found for current user');
      return { total: 0, items: [] };
    }

    const viewAll = await this.canViewAllProjects(user);
    const items = raw.items
      .filter((p) => this.canReadProject(p, staff, viewAll))
      .map((p) => this.withMyAccess(p, this.canWriteProject(p, staff) ? 'full' : 'reader'));
    return { total: items.length, items };
  }

  // ================== GET /projects/:id ==================
  @Get(':id')
  @ColumnAccessTable('projects')
  @RequireTableRole('owner', 'editor', 'reader')
  async getOne(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const { tenantId, role } = user;

    const project = await this.projectsService.findOneForTenant(tenantId, id);
    if (!project) {
      throw new NotFoundException('Project not found');
    }

    if (!(await this.isDefaultTable(tenantId, project.tableId))) {
      return project;
    }

    if (role === 'owner') {
      return project;
    }

    const staff = await this.getCurrentStaff(user);
    if (!this.canReadProject(project, staff, await this.canViewAllProjects(user))) {
      throw new ForbiddenException('Недостаточно прав для просмотра проекта');
    }

    return this.withMyAccess(project, this.canWriteProject(project, staff) ? 'full' : 'reader');
  }

  // ================== POST /projects ==================
  @Post()
  @ColumnAccessTable('projects')
  @RequireTableRole('owner', 'editor')
  async create(
    @CurrentUser() user: CurrentUserPayload,
    @Body() dto: CreateProjectDto,
  ) {
    const { tenantId, role } = user;
    const canCreate = await this.rbac.canForUser(
      tenantId,
      (user as any).staffUserId || '',
      role as any,
      'projects_manage',
    );
    if (!canCreate) {
      throw new ForbiddenException('Недостаточно прав для создания проекта');
    }

    this.logger.debug(
      `create.dto.before = ${JSON.stringify(dto, null, 2)}`,
    );

    const staff = await this.getCurrentStaff(user);

    if (role === 'owner') {
      // Владельцу разрешаем явно задавать ответственного.
      // Если не задан – ставим его самого (если есть staff-профиль).
      if (
        (!dto.ownerUserIds || !dto.ownerUserIds.length) &&
        (!dto.ownerUserId || !dto.ownerName) &&
        staff
      ) {
        dto.ownerUserIds = [staff.id];
        dto.ownerUserId = staff.id;
        dto.ownerName = staff.fullName;
      }
    } else {
      // manager / sales – ВСЕГДА становятся владельцами проекта,
      // даже если фронт прислал другие ownerUserId/ownerName.
      if (staff) {
        dto.ownerUserIds = [staff.id];
        dto.ownerUserId = staff.id;
        dto.ownerName = staff.fullName;
      }
    }

    this.logger.debug(
      `create.dto.after = ${JSON.stringify(dto, null, 2)}`,
    );

    return this.projectsService.createForTenant(tenantId, dto, {
      userId: (user as any).userId,
      email: (user as any).email,
      name: (user as any).name ?? (user as any).email,
    });
  }

  // ================== PATCH /projects/:id ==================
  @Patch(':id')
  @ColumnAccessTable('projects')
  @RequireTableRole('owner', 'editor')
  async update(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateProjectDto,
  ) {
    const { tenantId, role } = user;
    // Скрытые колонки (сумма, пользовательские поля) нельзя изменить «вслепую».
    this.columnAccess.protectIncoming(
      dto as Record<string, any>,
      await this.columnAccess.hiddenFor(tenantId, 'projects', user),
    );
    const canEdit = await this.rbac.canForUser(tenantId, (user as any).staffUserId || '', role as any, 'projects_manage');
    if (!canEdit) {
      throw new ForbiddenException('Недостаточно прав для изменения проекта');
    }

    // Отдельные granular-права поверх общего доступа к редактированию проекта. Владелец компании
    // всегда проходит (canForUser сразу true для role='owner').
    if (dto.amount !== undefined) {
      const canEditAmount = await this.rbac.canForUser(
        tenantId,
        (user as any).staffUserId || '',
        role as any,
        'projects_edit_amount',
      );
      if (!canEditAmount) {
        throw new ForbiddenException('Недостаточно прав для изменения суммы проекта');
      }
    }
    const project = await this.projectsService.findOneForTenant(tenantId, id);
    await this.assertDealRules(tenantId, project, (dto as any).status, (dto as any).amount);

    // Фронт шлёт проект целиком при любом сохранении (в т.ч. ответственных) — право на смену
    // ответственного проверяем только при реальном изменении состава, иначе любой не-владелец
    // без projects_edit_owner получал 403 на любое сохранение своего проекта.
    const idSet = (list: unknown) =>
      JSON.stringify([...new Set((Array.isArray(list) ? list : []).filter(Boolean).map(String))].sort());
    const currentIds = project.ownerUserIds?.length ? project.ownerUserIds : project.ownerUserId ? [project.ownerUserId] : [];
    const nextIds =
      dto.ownerUserIds !== undefined
        ? dto.ownerUserIds || []
        : dto.ownerUserId !== undefined
          ? dto.ownerUserId
            ? [dto.ownerUserId]
            : []
          : currentIds;
    const nameChanged =
      dto.ownerName !== undefined && (dto.ownerName || null) !== (project.ownerName || null) && !nextIds.length;
    const triesToReassignOwner = idSet(nextIds) !== idSet(currentIds) || nameChanged;
    if (triesToReassignOwner) {
      // Без явной настройки в «Правах доступа» доступно только владельцу компании — как и было
      // раньше (жёсткий hardcode "только role==='owner'"), просто теперь это настраиваемо, а не
      // зашито намертво, и отказ явный (403), а не молчаливое игнорирование полей.
      const canEditOwner = await this.rbac.canForUser(
        tenantId,
        (user as any).staffUserId || '',
        role as any,
        'projects_edit_owner',
      );
      if (!canEditOwner) {
        throw new ForbiddenException('Недостаточно прав для смены ответственного по проекту');
      }
    }

    // Список наблюдателей меняют владелец компании, ответственный за проект или тот, кому
    // можно менять ответственных (projects_edit_owner). Наблюдатель-редактор — нет.
    // Фронт шлёт проект целиком при любом сохранении — проверяем только реальное изменение.
    const accessKey = (list: any) =>
      JSON.stringify(
        (Array.isArray(list) ? list : [])
          .map((m: any) => `${m?.staffUserId}:${m?.role === 'editor' ? 'editor' : 'reader'}`)
          .sort(),
      );
    const accessChanged =
      dto.accessMembers !== undefined && accessKey(dto.accessMembers) !== accessKey(project.accessMembers);
    if (accessChanged && role !== 'owner') {
      const staffForAccess = await this.getCurrentStaff(user);
      const canEditOwnerPerm = await this.rbac.canForUser(
        tenantId,
        (user as any).staffUserId || '',
        role as any,
        'projects_edit_owner',
      );
      if (!this.isProjectMine(project, staffForAccess) && !canEditOwnerPerm) {
        throw new ForbiddenException('Наблюдателей может менять только ответственный за проект или владелец');
      }
    }

    if (!(await this.isDefaultTable(tenantId, project.tableId))) {
      // приватная таблица: доступ уже проверен ProjectTableAccessGuard
      return this.projectsService.updateForTenant(tenantId, id, dto, {
        userId: (user as any).userId,
        email: (user as any).email,
        name: (user as any).name ?? (user as any).email,
      });
    }

    if (role === 'owner') {
      return this.projectsService.updateForTenant(tenantId, id, dto, {
        userId: (user as any).userId,
        email: (user as any).email,
        name: (user as any).name ?? (user as any).email,
      });
    }

    // manager / sales – только свои проекты
    const staff = await this.getCurrentStaff(user);
    if (!this.canWriteProject(project, staff)) {
      throw new ForbiddenException('Можно изменять только свои проекты');
    }

    return this.projectsService.updateForTenant(tenantId, id, dto, {
      userId: (user as any).userId,
      email: (user as any).email,
      name: (user as any).name ?? (user as any).email,
    });
  }

  /** Правила компании для сделок (Настройка CRM → Правила): «выиграна» только с суммой. Только ручные изменения. */
  private async assertDealRules(tenantId: string, project: { kind?: string | null; status: string; amount?: any; pipelineId?: string | null }, nextStatus: unknown, nextAmount: unknown) {
    if (project.kind !== 'deal' || typeof nextStatus !== 'string' || nextStatus === project.status) return;
    if ((await this.statuses.outcomeOf(tenantId, await this.projectsService.statusKindOf(tenantId, project), nextStatus)) !== 'won') return;
    const rules = await this.crmDictionaries.getRules(tenantId);
    const amount = nextAmount !== undefined ? nextAmount : project.amount;
    if (rules.deal.wonAmountRequired && !(Number(amount) > 0)) {
      throw new BadRequestException({ message: 'Не выполнены правила компании для этого статуса', code: 'crm_rule', violations: ['deal.wonAmountRequired'] });
    }
  }

  // ================== PATCH /projects/:id/status ==================
  @Patch(':id/status')
  @ColumnAccessTable('projects')
  @RequireTableRole('owner', 'editor')
  async changeStatus(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ChangeStatusDto,
  ) {
    const { tenantId, role } = user;
    const canEdit = await this.rbac.canForUser(tenantId, (user as any).staffUserId || '', role as any, 'projects_manage');
    if (!canEdit) {
      throw new ForbiddenException('Недостаточно прав для изменения статуса');
    }

    const project = await this.projectsService.findOneForTenant(tenantId, id);
    await this.assertDealRules(tenantId, project, dto.status, undefined);
    const isDefault = await this.isDefaultTable(tenantId, project.tableId);

    if (isDefault && role !== 'owner') {
      const staff = await this.getCurrentStaff(user);
      if (!this.canWriteProject(project, staff)) {
        throw new ForbiddenException(
          'Можно менять статус только своих проектов',
        );
      }
    }

    return this.projectsService.changeStatusForTenant(
      tenantId,
      id,
      dto.status,
      {
        userId: (user as any).userId,
        email: (user as any).email,
        name: (user as any).name ?? (user as any).email,
      },
    );
  }

  // ================== PATCH /projects/:id/archive ==================
  @Patch(':id/archive')
  @ColumnAccessTable('projects')
  @RequireTableRole('owner', 'editor')
  async archive(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const { tenantId, role } = user;
    const canEdit = await this.rbac.canForUser(tenantId, (user as any).staffUserId || '', role as any, 'projects_manage');
    if (!canEdit) {
      throw new ForbiddenException('Недостаточно прав для архивирования проекта');
    }

    const project = await this.projectsService.findOneForTenant(tenantId, id);
    const isDefault = await this.isDefaultTable(tenantId, project.tableId);

    if (isDefault && role !== 'owner') {
      const staff = await this.getCurrentStaff(user);
      if (!this.canWriteProject(project, staff)) {
        throw new ForbiddenException(
          'Можно архивировать только свои проекты',
        );
      }
    }

    return this.projectsService.archiveForTenant(tenantId, id, {
      userId: (user as any).userId,
      email: (user as any).email,
      name: (user as any).name ?? (user as any).email,
    });
  }

  // ================== PATCH /projects/:id/unarchive ==================
  @Patch(':id/unarchive')
  @ColumnAccessTable('projects')
  @RequireTableRole('owner', 'editor')
  async unarchive(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const { tenantId, role } = user;
    const canEdit = await this.rbac.canForUser(tenantId, (user as any).staffUserId || '', role as any, 'projects_manage');
    if (!canEdit) {
      throw new ForbiddenException('Недостаточно прав для разархивирования проекта');
    }

    const project = await this.projectsService.findOneForTenant(tenantId, id);
    const isDefault = await this.isDefaultTable(tenantId, project.tableId);

    if (isDefault && role !== 'owner') {
      const staff = await this.getCurrentStaff(user);
      if (!this.canWriteProject(project, staff)) {
        throw new ForbiddenException(
          'Можно разархивировать только свои проекты',
        );
      }
    }

    return this.projectsService.unarchiveForTenant(tenantId, id, {
      userId: (user as any).userId,
      email: (user as any).email,
      name: (user as any).name ?? (user as any).email,
    });
  }

  // ================== DELETE /projects/:id ==================
  @Delete(':id')
  @RequirePermission('projects_manage_trash', 'delete')
  async delete(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const { tenantId } = user;

    await this.projectsService.softDeleteForTenant(tenantId, id, {
      userId: (user as any).userId,
      email: (user as any).email,
      name: (user as any).name ?? (user as any).email,
    });
    return { ok: true };
  }

  // ================== PATCH /projects/:id/restore ==================
  @Patch(':id/restore')
  @ColumnAccessTable('projects')
  @RequirePermission('projects_manage_trash', 'write')
  async restore(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const { tenantId } = user;

    return this.projectsService.restoreForTenant(tenantId, id, {
      userId: (user as any).userId,
      email: (user as any).email,
      name: (user as any).name ?? (user as any).email,
    });
  }

  // ================== DELETE /projects/:id/permanent ==================
  @Delete(':id/permanent')
  @RequirePermission('projects_manage_trash', 'delete')
  async permanentDelete(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const { tenantId } = user;

    return this.projectsService.hardDeleteForTenant(tenantId, id);
  }

  // ================== DELETE /projects/trash/empty ==================
  @Delete('trash/empty')
  @RequirePermission('projects_manage_trash', 'delete')
  async emptyTrash(@CurrentUser() user: CurrentUserPayload) {
    const { tenantId } = user;

    return this.projectsService.emptyTrashForTenant(tenantId);
  }

  // ================== МЕДИА ПРОЕКТА ==================
  // Папки медиатеки, подключённые к проекту. Доступ — по правам на проект (кто видит проект,
  // видит и файлы; загружают редакторы проекта, если папка подключена «с загрузкой»).
  // Подключить/создать папку может только тот, у кого есть доступ к Медиа и к этой папке.

  private get projectMedia(): ProjectMediaService {
    return this.moduleRef.get(ProjectMediaService, { strict: false });
  }

  private actorOf(user: CurrentUserPayload) {
    return { userId: (user as any).userId ?? (user as any).sub, email: (user as any).email, name: (user as any).name ?? (user as any).email };
  }

  private loginId(user: CurrentUserPayload): string | null {
    return ((user as any).userId ?? (user as any).id ?? (user as any).sub) || null;
  }

  /** Права текущего пользователя на медиа проекта. need='write' — 403, если редактировать нельзя. */
  private async mediaAccess(user: CurrentUserPayload, id: string, need: 'read' | 'write') {
    const { tenantId, role } = user;
    const project = await this.projectsService.findOneForTenant(tenantId, id);
    const canManage = await this.rbac.canForUser(tenantId, (user as any).staffUserId || '', role as any, 'projects_manage');
    let read = true;
    let write = canManage;
    // приватная таблица: членство и роль уже проверил ProjectTableAccessGuard
    if (role !== 'owner' && (await this.isDefaultTable(tenantId, project.tableId))) {
      const staff = await this.getCurrentStaff(user);
      read = this.canReadProject(project, staff, await this.canViewAllProjects(user));
      write = write && this.canWriteProject(project, staff);
    }
    if (!read) throw new ForbiddenException('Недостаточно прав для просмотра проекта');
    if (need === 'write' && !write) throw new ForbiddenException('Недостаточно прав для изменения проекта');
    const canMedia = await this.rbac.canForUser(tenantId, (user as any).staffUserId || '', role as any, 'media');
    return { project, write, canLink: write && canMedia, canMedia };
  }

  @Get(':id/media')
  @RequireTableRole('owner', 'editor', 'reader')
  async mediaList(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    const a = await this.mediaAccess(user, id, 'read');
    const r = await this.projectMedia.list(user.tenantId, id);
    return { ...r, canEdit: a.write, canLink: a.canLink, canOpenMedia: a.canMedia };
  }

  @Get(':id/media/folders/:folderId')
  @RequireTableRole('owner', 'editor', 'reader')
  async mediaBrowse(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Param('folderId') folderId: string) {
    const a = await this.mediaAccess(user, id, 'read');
    const r = await this.projectMedia.browse(user.tenantId, id, folderId);
    return { ...r, canUpload: a.write && r.mode === 'edit' };
  }

  @Post(':id/media/link')
  @RequireTableRole('owner', 'editor')
  async mediaLink(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() b: { folderId?: string; mode?: 'read' | 'edit' }) {
    const a = await this.mediaAccess(user, id, 'write');
    if (!a.canLink) throw new ForbiddenException('Подключать папки может сотрудник с доступом к Медиа');
    const acc = await this.projectMedia.allowedHotels(user.tenantId, this.loginId(user), user.role);
    const r = await this.projectMedia.link(user.tenantId, this.loginId(user), id, String(b?.folderId || ''), b?.mode === 'read' ? 'read' : 'edit', acc);
    const f = r.folders.find((x) => x.folderId === b?.folderId);
    await this.projectsService.createActivity({ tenantId: user.tenantId, projectId: id, action: 'media_linked', actor: this.actorOf(user), payload: { folderId: b?.folderId, folderName: f?.name ?? null } });
    return { ...r, canEdit: a.write, canLink: a.canLink, canOpenMedia: a.canMedia };
  }

  @Post(':id/media/create-folder')
  @RequireTableRole('owner', 'editor')
  async mediaCreateFolder(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    const a = await this.mediaAccess(user, id, 'write');
    if (!a.canLink) throw new ForbiddenException('Создавать папки может сотрудник с доступом к Медиа');
    const acc = await this.projectMedia.allowedHotels(user.tenantId, this.loginId(user), user.role);
    const before = new Set((await this.projectMedia.list(user.tenantId, id)).folders.map((f) => f.folderId));
    const r = await this.projectMedia.createForProject(user.tenantId, this.loginId(user), id, a.project.name, acc);
    const f = r.folders.find((x) => !before.has(x.folderId));
    await this.projectsService.createActivity({ tenantId: user.tenantId, projectId: id, action: 'media_linked', actor: this.actorOf(user), payload: { folderId: f?.folderId ?? null, folderName: f?.name ?? null, created: true } });
    return { ...r, canEdit: a.write, canLink: a.canLink, canOpenMedia: a.canMedia, createdFolderId: f?.folderId ?? null };
  }

  @Patch(':id/media/links/:linkId')
  @RequireTableRole('owner', 'editor')
  async mediaSetMode(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Param('linkId', new ParseUUIDPipe()) linkId: string, @Body() b: { mode?: 'read' | 'edit' }) {
    const a = await this.mediaAccess(user, id, 'write');
    if (!a.canLink) throw new ForbiddenException('Менять доступ к папке может сотрудник с доступом к Медиа');
    const r = await this.projectMedia.setMode(user.tenantId, id, linkId, b?.mode === 'read' ? 'read' : 'edit');
    return { ...r, canEdit: a.write, canLink: a.canLink, canOpenMedia: a.canMedia };
  }

  @Delete(':id/media/links/:linkId')
  @RequireTableRole('owner', 'editor')
  async mediaUnlink(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Param('linkId', new ParseUUIDPipe()) linkId: string) {
    const a = await this.mediaAccess(user, id, 'write');
    const prev = (await this.projectMedia.list(user.tenantId, id)).folders.find((x) => x.linkId === linkId);
    const r = await this.projectMedia.unlink(user.tenantId, id, linkId);
    if (prev) await this.projectsService.createActivity({ tenantId: user.tenantId, projectId: id, action: 'media_unlinked', actor: this.actorOf(user), payload: { folderId: prev.folderId, folderName: prev.name } });
    return { ...r, canEdit: a.write, canLink: a.canLink, canOpenMedia: a.canMedia };
  }

  @Post(':id/media/folders')
  @RequireTableRole('owner', 'editor')
  async mediaNewSubfolder(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() b: { parentId?: string; name?: string }) {
    await this.mediaAccess(user, id, 'write');
    return this.projectMedia.createSubfolder(user.tenantId, this.loginId(user), id, String(b?.parentId || ''), String(b?.name || ''));
  }

  @Patch(':id/media/files/:fileId')
  @RequireTableRole('owner', 'editor')
  async mediaRenameFile(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Param('fileId', new ParseUUIDPipe()) fileId: string, @Body() b: { name?: string }) {
    await this.mediaAccess(user, id, 'write');
    return this.projectMedia.renameFile(user.tenantId, id, fileId, String(b?.name || ''));
  }

  @Post(':id/media/files/delete')
  @RequireTableRole('owner', 'editor')
  async mediaDeleteFiles(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() b: { ids?: string[] }) {
    await this.mediaAccess(user, id, 'write');
    return this.projectMedia.deleteFiles(user.tenantId, id, Array.isArray(b?.ids) ? b.ids : []);
  }

  @Post(':id/media/download')
  @RequireTableRole('owner', 'editor', 'reader')
  async mediaDownload(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() b: { fileIds?: string[]; folderIds?: string[] }) {
    await this.mediaAccess(user, id, 'read');
    return this.projectMedia.downloadTicket(user.tenantId, id, b || {});
  }

  @Post(':id/media/uploads')
  @RequireTableRole('owner', 'editor')
  async mediaInitUpload(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() b: { folderId?: string; name?: string; size?: number }) {
    await this.mediaAccess(user, id, 'write');
    return this.projectMedia.initUpload(user.tenantId, this.loginId(user), id, b || {});
  }

  @Post(':id/media/uploads/:uploadId/chunk')
  @RequireTableRole('owner', 'editor')
  @UseInterceptors(FileInterceptor('chunk', { limits: { fileSize: MEDIA_CHUNK_BYTES + 1024 } }))
  async mediaChunk(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Param('uploadId') uploadId: string, @Query('offset') offset: string, @UploadedFile() file: any) {
    await this.mediaAccess(user, id, 'write');
    return this.projectMedia.appendChunk(user.tenantId, id, uploadId, Number(offset) || 0, file?.buffer);
  }

  @Post(':id/media/uploads/:uploadId/complete')
  @RequireTableRole('owner', 'editor')
  @UseInterceptors(FileInterceptor('thumb', { limits: { fileSize: 2 * 1024 * 1024 } }))
  async mediaComplete(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Param('uploadId') uploadId: string, @Body() b: Record<string, string>, @UploadedFile() thumb: any) {
    await this.mediaAccess(user, id, 'write');
    return this.projectMedia.completeUpload(user.tenantId, id, uploadId, { width: Number(b?.width), height: Number(b?.height), durationSec: Number(b?.durationSec) }, thumb?.buffer);
  }

  @Delete(':id/media/uploads/:uploadId')
  @RequireTableRole('owner', 'editor')
  async mediaAbortUpload(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Param('uploadId') uploadId: string) {
    await this.mediaAccess(user, id, 'write');
    return this.projectMedia.abortUpload(user.tenantId, id, uploadId);
  }

  // ================== GET /projects/:id/activities ==================
  @Get(':id/activities')
  @RequireTableRole('owner', 'editor', 'reader')
  async activities(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const { tenantId, role } = user;
    const project = await this.projectsService.findOneForTenant(tenantId, id);
    const isDefault = await this.isDefaultTable(tenantId, project.tableId);
    if (isDefault && role !== 'owner') {
      const staff = await this.getCurrentStaff(user);
      if (!this.canReadProject(project, staff, await this.canViewAllProjects(user))) {
        throw new ForbiddenException('Недостаточно прав для просмотра истории');
      }
    }
    return this.projectsService.listActivitiesForTenant(tenantId, id);
  }
}