import { Module, forwardRef } from '@nestjs/common';
import { SmmModule } from '../smm/smm.module';
import { PlatformSettingsModule } from '../platform-settings/platform-settings.module';
import { AiModule } from '../ai/ai.module';
import { StorageQuotaModule } from '../storage-quota/storage-quota.module';
import { RbacModule } from '../rbac/rbac.module';
import { ContentService } from './content.service';
import { ContentPublisherService } from './content-publisher.service';
import { ContentCanvaService } from './content-canva.service';
import { ContentGammaService } from './content-gamma.service';
import { ContentBrandService } from './content-brand.service';
import { ContentLibraryService } from './content-library.service';
import { ContentGrowthService } from './content-growth.service';
import { ContentEventsService } from './content-events.service';
import { ContentShareService } from './content-share.service';
import { ContentCommentsService } from './content-comments.service';
import { ContentVideoAccountsService } from './content-video-accounts.service';
import { ContentController, ContentLinkedinCallbackController, ContentVkCallbackController, ContentCanvaCallbackController, ContentThreadsCallbackController, ContentVideoCallbackController, ContentSharePublicController } from './content.controller';

/** Контент и публикации: единый движок + адаптеры сетей (md/content_engine_plan.md). */
@Module({
  imports: [SmmModule, PlatformSettingsModule, forwardRef(() => AiModule), StorageQuotaModule, RbacModule],
  controllers: [ContentController, ContentLinkedinCallbackController, ContentVkCallbackController, ContentCanvaCallbackController, ContentThreadsCallbackController, ContentVideoCallbackController, ContentSharePublicController],
  providers: [ContentService, ContentPublisherService, ContentCanvaService, ContentGammaService, ContentBrandService, ContentVideoAccountsService, ContentLibraryService, ContentGrowthService, ContentEventsService, ContentShareService, ContentCommentsService],
  exports: [ContentService, ContentLibraryService],
})
export class ContentModule {}
