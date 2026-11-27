import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { PlatformAdminGuard } from '../platform-admin/platform-admin.guard';
import { BillingRefundService } from './billing-refund.service';

/** pl1 → «Платежи и возвраты»: оплаты через mono / WayForPay / Paddle и возврат с откатом покупки. */
@Controller('platform/billing/payments')
@UseGuards(PlatformAdminGuard)
export class BillingRefundController {
  constructor(private readonly refunds: BillingRefundService) {}

  @Get()
  async list(@Query('limit') limit?: string) {
    return this.refunds.list(Number(limit) || 200);
  }

  @Post(':ref/refund')
  async refund(
    @Param('ref') ref: string,
    @Body() body: { amountMinor?: number | null; rollback?: boolean },
    @Req() req: Request,
  ) {
    const user = (req as any).user || {};
    return this.refunds.refund({
      ref,
      amountMinor: body?.amountMinor ?? null,
      rollback: body?.rollback !== false,
      by: String(user.email || user.id || 'pl1'),
    });
  }
}
