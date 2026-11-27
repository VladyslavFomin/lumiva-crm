import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SalesProspect } from './sales-prospect.entity';
import { SalesInvitation } from './sales-invitation.entity';
import { SalesApiUsage } from './sales-api-usage.entity';
import { GooglePlacesBudget } from './google-places-budget.entity';
import { GooglePlacesRequestLock } from './google-places-request-lock.entity';
import { GooglePlacesSearchCache } from './google-places-search-cache.entity';
import { GooglePlacesUsageEvent } from './google-places-usage-event.entity';
import { GooglePlacesControlsService } from './google-places-controls.service';
import { SalesReplyPollState } from './sales-reply-poll-state.entity';
import { SalesEmailTemplate } from './sales-email-template.entity';
import { GooglePlacesService } from './google-places.service';
import { WebsiteEmailScraperService } from './website-email-scraper.service';
import { SalesPanelService } from './sales-panel.service';
import { SalesInvitationsService } from './sales-invitations.service';
import { SalesReplyPollService } from './sales-reply-poll.service';
import { SalesAttachmentsService } from './sales-attachments.service';
import { SalesPanelController } from './sales-panel.controller';
import { MailModule } from '../mail/mail.module';
import { PlatformAdminModule } from '../platform-admin/platform-admin.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SalesProspect,
      SalesInvitation,
      SalesApiUsage,
      GooglePlacesBudget,
      GooglePlacesRequestLock,
      GooglePlacesSearchCache,
      GooglePlacesUsageEvent,
      SalesReplyPollState,
      SalesEmailTemplate,
    ]),
    MailModule,
    PlatformAdminModule,
    NotificationsModule,
  ],
  controllers: [SalesPanelController],
  providers: [
    GooglePlacesService,
    GooglePlacesControlsService,
    WebsiteEmailScraperService,
    SalesPanelService,
    SalesInvitationsService,
    SalesReplyPollService,
    SalesAttachmentsService,
  ],
  // поиск клиентов для компаний-клиентов (prospecting/) использует тот же поиск Google и сбор email
  exports: [GooglePlacesService, WebsiteEmailScraperService],
})
export class SalesPanelModule {}
