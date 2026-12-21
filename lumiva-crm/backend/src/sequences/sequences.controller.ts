// src/sequences/sequences.controller.ts
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RbacGuard } from '../rbac/rbac.guard';
import { RequirePermission } from '../rbac/require-permission.decorator';
import { CurrentUser, type CurrentUserPayload } from '../common/decorators/current-user.decorator';
import { SequencesService, type SequenceInput } from './sequences.service';

const actorOf = (u: CurrentUserPayload) => ({
  userId: u.userId || u.id || u.sub || null,
  staffUserId: u.staffUserId || null,
  name: u.name || u.email || null,
});

/** Цепочки касаний. Права — те же, что у автоматизаций (tools_automation). */
@Controller('sequences')
@UseGuards(JwtAuthGuard, RbacGuard)
export class SequencesController {
  constructor(private readonly sequences: SequencesService) {}

  @Get()
  @RequirePermission('tools_automation', 'read')
  list(@CurrentUser() user: CurrentUserPayload) {
    return this.sequences.findAll(user.tenantId);
  }

  /** Ручные шаги, ждущие менеджера. mine=1 — только мои лиды. */
  @Get('tasks')
  @RequirePermission('tools_automation', 'read')
  tasks(@CurrentUser() user: CurrentUserPayload, @Query('mine') mine?: string) {
    return this.sequences.listOpenTasks(user.tenantId, actorOf(user), mine === '1' || mine === 'true');
  }

  /** Цепочки конкретного лида (блок в карточке лида) */
  @Get('by-lead/:leadId')
  @RequirePermission('tools_automation', 'read')
  byLead(@CurrentUser() user: CurrentUserPayload, @Param('leadId', new ParseUUIDPipe()) leadId: string) {
    return this.sequences.listForLead(user.tenantId, leadId);
  }

  @Get(':id')
  @RequirePermission('tools_automation', 'read')
  get(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.sequences.findOne(user.tenantId, id);
  }

  @Get(':id/stats')
  @RequirePermission('tools_automation', 'read')
  stats(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.sequences.stats(user.tenantId, id);
  }

  @Get(':id/enrollments')
  @RequirePermission('tools_automation', 'read')
  enrollments(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('status') status?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.sequences.listEnrollments(user.tenantId, id, {
      status: status || undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
      offset: offset ? parseInt(offset, 10) : undefined,
    });
  }

  @Post()
  @RequirePermission('tools_automation', 'write')
  create(@CurrentUser() user: CurrentUserPayload, @Body() body: SequenceInput) {
    return this.sequences.create(user.tenantId, body || {}, actorOf(user));
  }

  @Patch(':id')
  @RequirePermission('tools_automation', 'write')
  update(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: SequenceInput,
  ) {
    return this.sequences.update(user.tenantId, id, body || {});
  }

  @Post(':id/duplicate')
  @RequirePermission('tools_automation', 'write')
  duplicate(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.sequences.duplicate(user.tenantId, id, actorOf(user));
  }

  @Delete(':id')
  @RequirePermission('tools_automation', 'delete')
  async remove(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    await this.sequences.remove(user.tenantId, id);
    return { ok: true };
  }

  /** Добавить лидов в цепочку: { leadIds: string[] } */
  @Post(':id/enroll')
  @RequirePermission('tools_automation', 'write')
  enroll(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: { leadIds?: string[] },
  ) {
    const leadIds = Array.isArray(body?.leadIds) ? body.leadIds.map(String) : [];
    return this.sequences.enroll(user.tenantId, id, leadIds, {
      via: leadIds.length > 1 ? 'bulk' : 'manual',
      actor: actorOf(user),
    });
  }

  @Post('enrollments/:enrollmentId/pause')
  @RequirePermission('tools_automation', 'write')
  pause(@CurrentUser() user: CurrentUserPayload, @Param('enrollmentId', new ParseUUIDPipe()) eid: string) {
    return this.sequences.pause(user.tenantId, eid);
  }

  @Post('enrollments/:enrollmentId/resume')
  @RequirePermission('tools_automation', 'write')
  resume(@CurrentUser() user: CurrentUserPayload, @Param('enrollmentId', new ParseUUIDPipe()) eid: string) {
    return this.sequences.resume(user.tenantId, eid);
  }

  @Post('enrollments/:enrollmentId/stop')
  @RequirePermission('tools_automation', 'write')
  stop(@CurrentUser() user: CurrentUserPayload, @Param('enrollmentId', new ParseUUIDPipe()) eid: string) {
    return this.sequences.stop(user.tenantId, eid, actorOf(user));
  }

  /** Ручной шаг: { outcome: 'done' | 'skipped', note? } */
  @Post('enrollments/:enrollmentId/task')
  @RequirePermission('tools_automation', 'write')
  completeTask(
    @CurrentUser() user: CurrentUserPayload,
    @Param('enrollmentId', new ParseUUIDPipe()) eid: string,
    @Body() body: { outcome?: string; note?: string },
  ) {
    const outcome = body?.outcome === 'skipped' ? 'skipped' : 'done';
    return this.sequences.completeTask(user.tenantId, eid, outcome, body?.note ?? null, actorOf(user));
  }
}
