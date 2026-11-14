import { CurrencyModule } from '../currency/currency.module';
import { MarketingRoiService } from './marketing-roi.service';
import { MarketingAccountClient } from './marketing-account-client.entity';
import { ClientRevenueMonthly } from './client-revenue-monthly.entity';
// src/marketing/marketing.module.ts
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { MarketingController } from './marketing.controller';
import { MarketingService } from './marketing.service';
import { MarketingSyncService } from './marketing-sync.service';
import { YandexDirectApiService } from './yandex-direct/yandex-direct-api.service';
import { VkAdsApiService } from './vk-ads/vk-ads-api.service';

import { MarketingTraffic } from './marketing-traffic.entity';
import { MarketingGa4Host } from './marketing-ga4-host.entity';
import { MarketingUtmTemplate } from './marketing-utm-template.entity';
import { MarketingUtmLink } from './marketing-utm-link.entity';
import { MarketingOauthToken } from './marketing-oauth-token.entity';
import { MetaAdsOauthService } from './meta-ads-oauth.service';
import { IntegrationTokenExpiryScheduler } from './integration-token-expiry.scheduler';
import { IntegrationOwnerNotifier } from './integration-owner-notifier.service';
import { IntegrationHealthService } from './integration-health.service';
import { Ga4RevenueAlertsScheduler } from './ga4-revenue-alerts.scheduler';
import { IntegrationConnection } from '../integrations/integration-connection.entity';
import { TelegramBot } from '../telegram-crm/telegram-bot.entity';
import { InstagramAccount } from '../instagram-crm/instagram-account.entity';
import { MailModule } from '../mail/mail.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SmmIntegration } from '../smm/smm-integration.entity';
import { SmmProfile } from '../smm/smm-profile.entity';
import { StaffUser } from '../staff/staff-user.entity';
import { Tenant } from '../tenants/tenant.entity';
import { User } from '../users/user.entity';
import { MarketingIntegration } from './marketing-integration.entity';
import { MarketingAutomation } from './marketing-automation.entity';
import { MarketingSegment } from './marketing-segment.entity';
import { SeoSettings } from './seo-settings.entity';
import { SeoGscMetric } from './seo-gsc-metric.entity';
import { SeoPageSpeedMetric } from './seo-pagespeed-metric.entity';
import { SeoGscDaily } from './seo-gsc-daily.entity';

import { ApiToken } from '../api-tokens/api-token.entity';
import { ApiTokenGuard } from '../api-tokens/api-token.guard';
import { ApiTokensModule } from '../api-tokens/api-tokens.module';
import { TenantsModule } from '../tenants/tenants.module';
import { PlatformSettingsModule } from '../platform-settings/platform-settings.module';
import { Lead } from '../leads/lead.entity';
import { LeadsModule } from '../leads/leads.module';

@Module({
  imports: [
    CurrencyModule,
    TypeOrmModule.forFeature([
      MarketingTraffic,
      MarketingGa4Host,
        MarketingAccountClient,
        ClientRevenueMonthly,
        MarketingUtmTemplate,
        MarketingUtmLink,
        MarketingOauthToken,
        SmmIntegration,
        SmmProfile,
        StaffUser,
        Tenant,
        User,
        MarketingIntegration,
        MarketingAutomation,
        MarketingSegment,
        SeoSettings,
        SeoGscMetric,
        SeoPageSpeedMetric,
        SeoGscDaily,
        Lead,
        IntegrationConnection,
        TelegramBot,
        InstagramAccount,
        ApiToken, // <- репозиторий для ApiTokenGuard
      ]),
    ApiTokensModule, // <- чтобы не ломать существующий /api-tokens/*
    TenantsModule,   // -> TenantLogsService для ApiTokenGuard
    PlatformSettingsModule,
    MailModule,
    NotificationsModule,
    forwardRef(() => LeadsModule),
  ],
  controllers: [MarketingController],
  providers: [MarketingService, MarketingRoiService, MetaAdsOauthService, IntegrationTokenExpiryScheduler, IntegrationOwnerNotifier, IntegrationHealthService, Ga4RevenueAlertsScheduler, MarketingSyncService, ApiTokenGuard, YandexDirectApiService, VkAdsApiService],
  exports: [MarketingService, MarketingRoiService, IntegrationHealthService],
})
export class MarketingModule {}
