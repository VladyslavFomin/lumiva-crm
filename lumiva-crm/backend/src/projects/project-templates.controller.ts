import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuditSettings } from '../audit-log/audit-settings.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser, type CurrentUserPayload } from '../common/decorators/current-user.decorator';
import { RequirePermission } from '../rbac/require-permission.decorator';
import { RbacGuard } from '../rbac/rbac.guard';
import { ProjectTemplatesService } from './project-templates.service';

/** Шаблоны проектов/сделок: читают все сотрудники (выбор при создании), меняет владелец или право company_settings. */
@Controller('project-templates')
@UseGuards(JwtAuthGuard, RbacGuard)
export class ProjectTemplatesController {
  constructor(private readonly service: ProjectTemplatesService) {}

  @Get()
  list(@CurrentUser() user: CurrentUserPayload, @Query('kind') kind?: string) {
    return this.service.list(user.tenantId, kind);
  }

  @Post()
  @AuditSettings('project_templates')
  @RequirePermission('company_settings', 'write')
  create(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.service.create(user.tenantId, body || {});
  }

  @Patch('reorder')
  @AuditSettings('project_templates')
  @RequirePermission('company_settings', 'write')
  reorder(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.service.reorder(user.tenantId, body?.kind, body?.orderedIds);
  }

  @Patch(':id')
  @AuditSettings('project_templates')
  @RequirePermission('company_settings', 'write')
  update(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: any) {
    return this.service.update(user.tenantId, id, body || {});
  }

  @Delete(':id')
  @AuditSettings('project_templates')
  @RequirePermission('company_settings', 'write')
  remove(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.remove(user.tenantId, id);
  }
}
