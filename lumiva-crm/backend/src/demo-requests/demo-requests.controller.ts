import { Body, Controller, Get, Patch, Param, Post, UseGuards } from '@nestjs/common';
import { PlatformAdminGuard } from '../platform-admin/platform-admin.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser, type CurrentUserPayload } from '../common/decorators/current-user.decorator';
import { DemoRequestsService } from './demo-requests.service';

@Controller('public/demo-requests')
export class DemoRequestsPublicController {
  constructor(private readonly demoRequests: DemoRequestsService) {}

  @Post()
  async create(
    @Body()
    body: {
      firstName?: string;
      lastName?: string;
      name?: string;
      email: string;
      phone?: string;
      ordersPerMonth?: string;
      contactMethod?: string;
      topic?: string;
      company?: string;
      teamSize?: string;
      message?: string;
      botField?: string;
      utm?: any;
      utmSource?: string;
      utm_source?: string;
      utmMedium?: string;
      utm_medium?: string;
      utmCampaign?: string;
      utm_campaign?: string;
      utmContent?: string;
      utm_content?: string;
      utmTerm?: string;
      utm_term?: string;
    },
  ) {
    const req = await this.demoRequests.create({
      ...body,
      utm: body.utm,
      utmSource: body.utmSource ?? body.utm_source,
      utmMedium: body.utmMedium ?? body.utm_medium,
      utmCampaign: body.utmCampaign ?? body.utm_campaign,
      utmContent: body.utmContent ?? body.utm_content,
      utmTerm: body.utmTerm ?? body.utm_term,
    });
    return { ok: true, id: req.id };
  }
}

// Список заявок с контактами потенциальных клиентов — только для админа платформы (pl1).
@UseGuards(PlatformAdminGuard)
@Controller('platform/demo-requests')
export class DemoRequestsPlatformController {
  constructor(private readonly demoRequests: DemoRequestsService) {}

  @Get()
  async list() {
    return this.demoRequests.listAll();
  }

  @Patch(':id/status')
  async updateStatus(
    @Param('id') id: string,
    @Body() body: { status: string },
  ) {
    return this.demoRequests.updateStatus(id, body.status);
  }
}

/** CRM → экран платного модуля → «Запросить подключение» (заявка в pl1 «Запросы»). */
@UseGuards(JwtAuthGuard)
@Controller('module-requests')
export class ModuleRequestsController {
  constructor(private readonly demoRequests: DemoRequestsService) {}

  @Post()
  async create(@CurrentUser() user: CurrentUserPayload, @Body() body: { componentKey?: string }) {
    return this.demoRequests.createModuleRequest({
      tenantId: user.tenantId,
      userId: user.userId ?? user.sub ?? user.id ?? null,
      componentKey: String(body?.componentKey || ''),
    });
  }
}
