import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RbacGuard } from '../rbac/rbac.guard';
import { RequirePermission } from '../rbac/require-permission.decorator';
import { CurrentUser, type CurrentUserPayload } from '../common/decorators/current-user.decorator';
import { ProspectingService } from './prospecting.service';
import { ProspectingAgentService } from './prospecting-agent.service';
import { ProspectingOutreachService, type OutreachSettings } from './prospecting-outreach.service';

/** Поиск клиентов (платный модуль marketing_prospecting). Каждый запрос проверяет, что модуль оплачен. */
@Controller('prospecting')
@UseGuards(JwtAuthGuard, RbacGuard)
export class ProspectingController {
  constructor(
    private readonly svc: ProspectingService,
    private readonly agents: ProspectingAgentService,
    private readonly outreach: ProspectingOutreachService,
  ) {}

  @Get('folders')
  @RequirePermission('marketing', 'read')
  async folders(@CurrentUser() user: CurrentUserPayload) {
    return this.svc.listFolders(await this.svc.assertOn(user?.tenantId));
  }

  @Post('search')
  @RequirePermission('marketing', 'write')
  async search(@CurrentUser() user: CurrentUserPayload, @Body() body: { country?: string; city?: string; businessType?: string; max?: number }) {
    const tid = await this.svc.assertOn(user?.tenantId);
    return this.svc.startSearch(tid, (user?.userId ?? user?.id ?? user?.sub ?? null) as string | null, body || {});
  }

  @Delete('folders/:id')
  @RequirePermission('marketing', 'write')
  async deleteFolder(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.svc.deleteFolder(await this.svc.assertOn(user?.tenantId), id);
  }

  @Get('folders/:id/prospects')
  @RequirePermission('marketing', 'read')
  async prospects(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('status') status?: string,
    @Query('q') q?: string,
  ) {
    return this.svc.listProspects(await this.svc.assertOn(user?.tenantId), id, { status, q });
  }

  @Patch('prospects/:id')
  @RequirePermission('marketing', 'write')
  async update(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: { status?: string; note?: string | null; email?: string | null }) {
    return this.svc.updateProspect(await this.svc.assertOn(user?.tenantId), id, body || {});
  }

  @Post('prospects/:id/refresh')
  @RequirePermission('marketing', 'write')
  async refresh(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.svc.refreshProspect(
      await this.svc.assertOn(user?.tenantId),
      id,
      (user?.userId ?? user?.id ?? user?.sub ?? null) as string | null,
    );
  }

  @Post('prospects/:id/contacts')
  @RequirePermission('marketing', 'write')
  async contacts(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.svc.getProspectContacts(
      await this.svc.assertOn(user?.tenantId),
      id,
      (user?.userId ?? user?.id ?? user?.sub ?? null) as string | null,
    );
  }

  @Delete('prospects/:id')
  @RequirePermission('marketing', 'write')
  async remove(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.svc.deleteProspect(await this.svc.assertOn(user?.tenantId), id);
  }

  // ───────── ИИ-агент поиска лидов (роль lead_finder): профиль и запуск ─────────

  @Get('agents/:agentId/profile')
  @RequirePermission('ai_employees', 'read')
  async agentProfile(@CurrentUser() user: CurrentUserPayload, @Param('agentId', new ParseUUIDPipe()) agentId: string) {
    return this.agents.getProfile(await this.svc.assertOn(user?.tenantId), agentId);
  }

  @Put('agents/:agentId/profile')
  @RequirePermission('ai_employees', 'write')
  async saveAgentProfile(@CurrentUser() user: CurrentUserPayload, @Param('agentId', new ParseUUIDPipe()) agentId: string, @Body() body: unknown) {
    return this.agents.saveProfile(await this.svc.assertOn(user?.tenantId), agentId, body);
  }

  @Post('agents/:agentId/run')
  @RequirePermission('ai_employees', 'write')
  async runAgent(@CurrentUser() user: CurrentUserPayload, @Param('agentId', new ParseUUIDPipe()) agentId: string) {
    return this.agents.runNow(
      await this.svc.assertOn(user?.tenantId),
      agentId,
      (user?.userId ?? user?.id ?? user?.sub ?? null) as string | null,
    );
  }

  // ───────── рассылка предложений по папке (отдел продаж ИИ-офиса) ─────────

  @Get('folders/:id/outreach')
  @RequirePermission('marketing', 'read')
  async outreachSettings(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.outreach.getSettings(await this.svc.assertOn(user?.tenantId), id);
  }

  @Put('folders/:id/outreach')
  @RequirePermission('marketing', 'write')
  async saveOutreach(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: Partial<OutreachSettings>) {
    return this.outreach.saveSettings(await this.svc.assertOn(user?.tenantId), id, body || {});
  }

  @Post('folders/:id/outreach/proposal')
  @RequirePermission('marketing', 'write')
  async generateOutreachProposal(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: { offer?: string; departmentId?: string | null; language?: string },
  ) {
    return this.outreach.generateSegmentOffer(await this.svc.assertOn(user?.tenantId), id, body || {});
  }

  @Post('folders/:id/outreach/test')
  @RequirePermission('marketing', 'write')
  async sendOutreachTest(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: { offer?: string; segmentOffer?: string; departmentId?: string | null; language?: string },
  ) {
    return this.outreach.sendTest(await this.svc.assertOn(user?.tenantId), id, body || {});
  }

  @Get('folders/:id/messages')
  @RequirePermission('marketing', 'read')
  async messages(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Query('status') status?: string) {
    return this.outreach.listMessages(await this.svc.assertOn(user?.tenantId), id, status || undefined);
  }

  @Post('messages/:id/approve')
  @RequirePermission('marketing', 'write')
  async approve(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: { subject?: string; body?: string }) {
    const tid = await this.svc.assertOn(user?.tenantId);
    return this.outreach.approve(tid, id, (user?.userId ?? user?.id ?? user?.sub ?? null) as string | null, body || {});
  }

  @Post('messages/:id/reject')
  @RequirePermission('marketing', 'write')
  async reject(@CurrentUser() user: CurrentUserPayload, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.outreach.reject(await this.svc.assertOn(user?.tenantId), id);
  }
}
