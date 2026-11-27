import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tenant } from '../tenants/tenant.entity';
import { StaffUser } from '../staff/staff-user.entity';
import { User } from '../users/user.entity';
import { BillingService } from './billing.service';
import { BillingController } from './billing.controller';
import { PlatformSettingsModule } from '../platform-settings/platform-settings.module';
import { MailModule } from '../mail/mail.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { IyzicoApiService } from '../integrations/iyzico/iyzico-api.service';
import { YookassaApiService } from '../integrations/yookassa/yookassa-api.service';
import { IyzicoBillingCheckout } from './providers/iyzico-billing-checkout.entity';
import { TenantPlanActivationService } from './providers/tenant-plan-activation.service';
import { PaymentProviderResolverService } from './providers/payment-provider-resolver.service';
import { YookassaBillingProvider } from './providers/yookassa-billing.provider';
import { IyzicoBillingProvider } from './providers/iyzico-billing.provider';
import { BillingAlertsService } from './billing-alerts.service';
import { BillingProviderCheckout } from './providers/billing-provider-checkout.entity';
import { PaddleBillingProvider } from './providers/paddle-billing.provider';
import { WayforpayBillingProvider } from './providers/wayforpay-billing.provider';
import { MonoBillingProvider } from './providers/mono-billing.provider';
import { BillingRefundService } from './billing-refund.service';
import { BillingRefundController } from './billing-refund.controller';
import { CurrencyModule } from '../currency/currency.module';
import { BillingPricingService } from './billing-pricing.service';
import { BillingSubscriptionService } from './billing-subscription.service';
import { BankInvoiceService } from './bank-invoice.service';
import { BillingSubscriptionController, PlatformBillingController } from './billing-subscription.controller';
import { BillingRenewalScheduler } from './billing-renewal.scheduler';

@Module({
  imports: [
    TypeOrmModule.forFeature([Tenant, IyzicoBillingCheckout, BillingProviderCheckout, StaffUser, User]),
    PlatformSettingsModule,
    MailModule,
    NotificationsModule,
    CurrencyModule,
  ],
  controllers: [BillingController, BillingRefundController, BillingSubscriptionController, PlatformBillingController],
  providers: [
    BillingService,
    IyzicoApiService,
    YookassaApiService,
    TenantPlanActivationService,
    PaymentProviderResolverService,
    YookassaBillingProvider,
    IyzicoBillingProvider,
    BillingAlertsService,
    PaddleBillingProvider,
    WayforpayBillingProvider,
    MonoBillingProvider,
    BillingRefundService,
    BillingPricingService,
    BillingSubscriptionService,
    BankInvoiceService,
    BillingRenewalScheduler,
  ],
  exports: [BillingAlertsService, BillingPricingService, BillingSubscriptionService],
})
export class BillingModule {}
