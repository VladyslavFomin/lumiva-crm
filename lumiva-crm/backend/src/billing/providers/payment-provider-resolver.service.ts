import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from '../../tenants/tenant.entity';
import { PlatformSettingsService } from '../../platform-settings/platform-settings.service';
import type { BillingProviderCode } from './tenant-plan-activation.service';

/**
 * Резолвит и один раз фиксирует провайдера оплаты тарифа на тенанте: ru→yookassa, tr→iyzico,
 * иначе→«международный» (хранится как 'stripe'); тенанты, уже платившие через Stripe до этой
 * фичи (есть stripeCustomerId), тоже международные. Переопределить можно вручную из pl1
 * (Tenant.paymentProvider).
 *
 * «Международный» = платформенная настройка intlBillingProvider (pl1): stripe / paddle /
 * wayforpay / mono. Сохранённое 'stripe' означает именно «международный».
 *
 * 2026-11-22: если местный провайдер (ЮKassa / iyzico) не настроен в pl1 — тенант платит через
 * международного, иначе клиент упирался в «not configured» на кнопке оплаты. Проверяется на
 * каждом чекауте (не сохраняется), поэтому подключение ключей в pl1 сразу вернёт местного.
 */
@Injectable()
export class PaymentProviderResolverService {
  constructor(
    @InjectRepository(Tenant)
    private readonly tenantsRepo: Repository<Tenant>,
    private readonly settings: PlatformSettingsService,
  ) {}

  async resolveForTenant(tenant: Tenant): Promise<BillingProviderCode> {
    let stored = tenant.paymentProvider;
    if (!stored) {
      const lang = String(tenant.uiLanguage || '').toLowerCase();
      if (tenant.stripeCustomerId) stored = 'stripe';
      else if (lang === 'ru') stored = 'yookassa';
      else if (lang === 'tr') stored = 'iyzico';
      else stored = 'stripe';
      tenant.paymentProvider = stored;
      await this.tenantsRepo.update({ id: tenant.id }, { paymentProvider: stored });
    }
    const cfg = await this.settings.getSettings();
    if (stored === 'yookassa' && (cfg?.yookassaShopId || '').trim() && (cfg?.yookassaSecretKey || '').trim()) return 'yookassa';
    if (stored === 'iyzico' && (cfg?.iyzicoApiKey || '').trim() && (cfg?.iyzicoSecretKey || '').trim()) return 'iyzico';
    if (stored !== 'stripe' && stored !== 'yookassa' && stored !== 'iyzico') return stored;
    const intl = cfg?.intlBillingProvider;
    return intl === 'paddle' || intl === 'wayforpay' || intl === 'mono' ? intl : 'stripe';
  }

  /** Валюта, в которой провайдер реально списывает (для подсказки «≈ N ₴» на странице оплаты). */
  async chargeCurrency(provider: BillingProviderCode): Promise<'EUR' | 'UAH' | 'RUB' | 'TRY'> {
    if (provider === 'wayforpay') return 'UAH';
    if (provider === 'yookassa') return 'RUB';
    if (provider === 'iyzico') return 'TRY';
    if (provider === 'mono') {
      const cfg = await this.settings.getSettings();
      return cfg?.monoCurrency === 'EUR' ? 'EUR' : 'UAH';
    }
    return 'EUR';
  }
}
