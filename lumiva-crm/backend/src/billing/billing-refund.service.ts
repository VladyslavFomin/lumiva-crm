import { createHmac } from 'crypto';
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Tenant } from '../tenants/tenant.entity';
import { buildPlanEntitlements, normalizeTenantPlan } from '../tenants/plan-entitlements';
import { PlatformSettingsService } from '../platform-settings/platform-settings.service';
import { BillingProviderCheckout } from './providers/billing-provider-checkout.entity';

type RefundStatus = 'refunded' | 'partially_refunded';

/**
 * Возвраты из pl1 (2026-11-22): отмена платежа у провайдера + откат того, что было куплено.
 * Работает по таблице billing_provider_checkouts (mono / WayForPay / Paddle); Stripe, ЮKassa и
 * iyzico возвращаются в их кабинетах.
 *
 * Откат обратен активации (TenantPlanActivationService): тариф — activeUntil минус оплаченный
 * период (не раньше «сейчас») и прежний план, если это последний платёж за тариф; слоты/места —
 * минус месяц; AI-кредиты/хранилище — вычитаются (не ниже нуля); телефония — выключается.
 * Ключ в billing_applied_payments не снимаем — повторный вебхук не начислит покупку заново.
 */
@Injectable()
export class BillingRefundService {
  private readonly logger = new Logger(BillingRefundService.name);

  constructor(
    @InjectRepository(BillingProviderCheckout)
    private readonly checkoutsRepo: Repository<BillingProviderCheckout>,
    @InjectRepository(Tenant)
    private readonly tenantsRepo: Repository<Tenant>,
    private readonly settings: PlatformSettingsService,
  ) {}

  async list(limit = 200) {
    const rows: any[] = await this.checkoutsRepo.query(
      `SELECT c.ref, c.provider, c."tenantId", t.name AS "tenantName", c.plan, c.period, c."purchaseType",
              c."extraSlots", c."amountMinor", c.currency, c.status, c."createdAt",
              COALESCE((c.meta->>'_refundedMinor')::int, 0) AS "refundedMinor",
              c.meta->>'_refundedAt' AS "refundedAt", c.meta->>'_refundedBy' AS "refundedBy"
         FROM billing_provider_checkouts c
         LEFT JOIN tenants t ON t.id = c."tenantId"
        WHERE c.status IN ('paid', 'refunded', 'partially_refunded')
        ORDER BY c."createdAt" DESC
        LIMIT $1`,
      [Math.min(Math.max(limit, 1), 500)],
    );
    return rows;
  }

  async refund(input: { ref: string; amountMinor?: number | null; rollback: boolean; by: string }) {
    return this.checkoutsRepo.manager.transaction(async (m) => {
      const row = await m
        .createQueryBuilder(BillingProviderCheckout, 'c')
        .setLock('pessimistic_write')
        .where('c.ref = :ref', { ref: input.ref })
        .getOne();
      if (!row) throw new NotFoundException('Payment not found');
      if (row.status !== 'paid' && row.status !== 'partially_refunded') {
        throw new BadRequestException(`Payment status is "${row.status}" — nothing to refund`);
      }
      const already = Number(row.meta?._refundedMinor || 0);
      const left = row.amountMinor - already;
      const amount = input.amountMinor == null ? left : Math.round(Number(input.amountMinor));
      if (!(amount > 0) || amount > left) {
        throw new BadRequestException(`Amount must be between 0.01 and ${(left / 100).toFixed(2)} ${row.currency}`);
      }

      await this.refundAtProvider(row, amount);

      const refundedTotal = already + amount;
      const status: RefundStatus = refundedTotal >= row.amountMinor ? 'refunded' : 'partially_refunded';
      const meta = {
        ...(row.meta || {}),
        _refundedMinor: String(refundedTotal),
        _refundedAt: new Date().toISOString(),
        _refundedBy: input.by,
      };
      await m.update(BillingProviderCheckout, { ref: row.ref }, { status, meta });

      let rolledBack: string | null = null;
      // Откатываем покупку один раз — при первом возврате по этому платежу.
      if (input.rollback && !row.meta?._rolledBack) {
        rolledBack = await this.rollback(m, row);
        await m.update(BillingProviderCheckout, { ref: row.ref }, { meta: { ...meta, _rolledBack: '1' } });
      }
      this.logger.log(`refund ${row.ref}: ${amount / 100} ${row.currency} by ${input.by}; rollback=${rolledBack}`);
      return { ok: true, status, refundedMinor: refundedTotal, rolledBack };
    });
  }

  // ───────── провайдеры ─────────

  private async refundAtProvider(row: BillingProviderCheckout, amountMinor: number) {
    const cfg = await this.settings.getSettings();
    if (row.provider === 'mono') {
      const token = (cfg?.monoToken || '').trim();
      const invoiceId = row.meta?._invoiceId;
      if (!token || !invoiceId) throw new BadRequestException('mono is not configured or invoice id is missing');
      // сумму передаём только при частичном возврате — без amount mono отменяет платёж целиком
      const partial = amountMinor !== row.amountMinor;
      const res = await fetch('https://api.monobank.ua/api/merchant/invoice/cancel', {
        method: 'POST',
        headers: { 'X-Token': token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceId,
          extRef: `refund-${row.ref.slice(5, 60)}-${Date.now()}`,
          ...(partial ? { amount: amountMinor } : {}),
        }),
      });
      const j: any = await res.json().catch(() => ({}));
      if (!res.ok || j?.status === 'failure') {
        throw new BadRequestException(`mono refused the refund: ${j?.errText || j?.errCode || j?.status || res.status}`);
      }
      return;
    }
    if (row.provider === 'wayforpay') {
      const merchantAccount = (cfg?.wayforpayMerchantAccount || '').trim();
      const secret = (cfg?.wayforpaySecretKey || '').trim();
      if (!merchantAccount || !secret) throw new BadRequestException('WayForPay is not configured');
      const orderReference = row.ref.slice('wayforpay:'.length);
      const amount = String(amountMinor / 100);
      const sig = createHmac('md5', secret).update([merchantAccount, orderReference, amount, row.currency].join(';'), 'utf8').digest('hex');
      const res = await fetch('https://api.wayforpay.com/api', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactionType: 'REFUND', merchantAccount, orderReference, amount, currency: row.currency,
          comment: 'Refund by Lumiva', merchantSignature: sig, apiVersion: 1,
        }),
      });
      const j: any = await res.json().catch(() => ({}));
      const ok = ['Refunded', 'Voided', 'RefundInProcessing'].includes(j?.transactionStatus) || Number(j?.reasonCode) === 1100;
      if (!ok) throw new BadRequestException(`WayForPay refused the refund: ${j?.reason || j?.transactionStatus || res.status}`);
      return;
    }
    throw new BadRequestException(`Refunds for ${row.provider} are made in the ${row.provider} dashboard`);
  }

  // ───────── откат покупки ─────────

  private async rollback(m: EntityManager, row: BillingProviderCheckout): Promise<string> {
    const tid = row.tenantId;
    const pt = row.purchaseType;
    if (!pt) {
      const months = row.period === 'year' ? 12 : 1;
      const tenant = await m.findOne(Tenant, { where: { id: tid } });
      if (!tenant) return 'tenant not found';
      const base = tenant.activeUntil ? new Date(tenant.activeUntil) : new Date();
      base.setMonth(base.getMonth() - months);
      tenant.activeUntil = base.getTime() > Date.now() ? base : new Date();
      // Прежний тариф — только если это последний оплаченный тариф и тенант всё ещё на нём.
      const prev = row.meta?._prevPlan;
      const later: any[] = await m.query(
        `SELECT 1 FROM billing_provider_checkouts WHERE "tenantId" = $1 AND "purchaseType" IS NULL
           AND status = 'paid' AND "createdAt" > $2 LIMIT 1`,
        [tid, row.createdAt],
      );
      if (prev && !later.length && normalizeTenantPlan(tenant.plan) === normalizeTenantPlan(row.plan)) {
        const ent = buildPlanEntitlements({ plan: normalizeTenantPlan(prev), enabledModules: tenant.enabledModules, enabledComponents: tenant.enabledComponents });
        tenant.plan = ent.normalizedPlan;
        tenant.enabledModules = ent.enabledModules;
        tenant.enabledComponents = ent.enabledComponents;
      }
      await m.save(tenant);
      return `plan: -${months} mo${prev ? `, plan → ${tenant.plan}` : ''}`;
    }
    if (pt === 'ai_office_slots' || pt === 'ai_employee_slots') {
      const p = pt === 'ai_office_slots' ? 'ai_office' : 'ai_employee';
      await m.query(
        `UPDATE tenants SET ${p}_slots_until = ${p}_slots_until - interval '1 month' WHERE id = $1 AND ${p}_slots_until IS NOT NULL`,
        [tid],
      );
      await m.query(`UPDATE tenants SET ${p}_extra_slots = 0 WHERE id = $1 AND (${p}_slots_until IS NULL OR ${p}_slots_until <= now())`, [tid]);
      return `${pt}: -1 mo`;
    }
    if (pt === 'user_seats') {
      const months = row.period === 'year' ? 12 : 1;
      await m.query(
        `UPDATE tenants SET user_seats_until = user_seats_until - make_interval(months => $2) WHERE id = $1 AND user_seats_until IS NOT NULL`,
        [tid, months],
      );
      await m.query(`UPDATE tenants SET user_extra_seats = 0 WHERE id = $1 AND (user_seats_until IS NULL OR user_seats_until <= now())`, [tid]);
      return `user seats: -${months} mo`;
    }
    if (pt === 'telephony_month') {
      await m.query(`UPDATE tenants SET telephony_until = telephony_until - interval '1 month' WHERE id = $1 AND telephony_until IS NOT NULL`, [tid]);
      return 'telephony: -1 mo';
    }
    if (pt === 'ai_prepaid') {
      const cents = parseInt(String(row.meta?.creditsCents || '0'), 10) || 0;
      await m.query(`UPDATE tenants SET ai_prepaid_cents = GREATEST(0, COALESCE(ai_prepaid_cents, 0) - $2) WHERE id = $1`, [tid, cents]);
      return `ai credits: -${cents}c`;
    }
    if (pt === 'storage_pack') {
      const bytes = String(row.meta?.storageBytes || '1073741824');
      await m.query(`UPDATE tenants SET storage_extra_bytes = GREATEST(0, COALESCE(storage_extra_bytes, 0) - $2::bigint) WHERE id = $1`, [tid, bytes]);
      return 'storage: -pack';
    }
    if (pt === 'telephony_addon') {
      await m.update(Tenant, { id: tid }, { telephonyAddonEnabled: false });
      return 'telephony off';
    }
    return 'nothing';
  }
}
