import { Controller, Get, Header, Param, Post } from '@nestjs/common';
import { ProspectingOutreachService } from './prospecting-outreach.service';

/**
 * Публичная отписка из писем рассылки (без входа). GET — клик по ссылке в письме: сразу отписывает и
 * показывает страницу; POST — для почтовых клиентов с кнопкой «Отписаться» (One-Click).
 */
@Controller('public/prospecting')
export class ProspectingPublicController {
  constructor(private readonly outreach: ProspectingOutreachService) {}

  @Get('unsubscribe/:token')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  async unsubscribe(@Param('token') token: string) {
    const r = await this.outreach.unsubscribe(token);
    return this.outreach.unsubscribePage(r.ok, r.lang);
  }

  @Post('unsubscribe/:token')
  async unsubscribeOneClick(@Param('token') token: string) {
    const r = await this.outreach.unsubscribe(token);
    return { ok: r.ok };
  }
}
