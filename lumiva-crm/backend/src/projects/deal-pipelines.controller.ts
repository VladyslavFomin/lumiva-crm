import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuditSettings } from '../audit-log/audit-settings.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser, type CurrentUserPayload } from '../common/decorators/current-user.decorator';
import { RequirePermission } from '../rbac/require-permission.decorator';
import { RbacGuard } from '../rbac/rbac.guard';
import { DealPipelinesService } from './deal-pipelines.service';

/** Воронки сделок: список видят все (переключатель в канбане), меняет владелец или право company_settings. */
@Controller('deal-pipelines')
@UseGuards(JwtAuthGuard, RbacGuard)
export class DealPipelinesController {
  constructor(private readonly service: DealPipelinesService) {}

  @Get()
  list(@CurrentUser() user: CurrentUserPayload) {
    return this.service.list(user.tenantId);
  }

  @Post()
  @AuditSettings('deal_pipelines')
  @RequirePermission('company_settings', 'write')
  create(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.service.create(user.tenantId, body || {});
  }

  @Patch('reorder')
  @AuditSettings('deal_pipelines')
  @RequirePermission('company_settings', 'write')
  reorder(@CurrentUser() user: CurrentUserPayload, @Body() body: any) {
    return this.service.reorder(user.tenantId, body?.orderedIds);
  }

  @Patch(':id')
  @AuditSettings('deal_pipelines')
  @RequirePermission('company_settings', 'write')
  rename(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: any) {
    return this.service.rename(user.tenantId, id, body || {});
  }

  @Delete(':id')
  @AuditSettings('deal_pipelines')
  @RequirePermission('company_settings', 'write')
  remove(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Query('moveTo') moveTo?: string) {
    return this.service.remove(user.tenantId, id, moveTo || undefined);
  }
}
