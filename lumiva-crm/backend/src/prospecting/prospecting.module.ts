import { Module, forwardRef } from '@nestjs/common';
import { SalesPanelModule } from '../sales-panel/sales-panel.module';
import { RbacModule } from '../rbac/rbac.module';
import { ProspectingController } from './prospecting.controller';
import { ProspectingService } from './prospecting.service';
import { ProspectingAgentService } from './prospecting-agent.service';
import { ProspectingOutreachService } from './prospecting-outreach.service';
import { ProspectingPublicController } from './prospecting-public.controller';
import { MailModule } from '../mail/mail.module';
import { AiModule } from '../ai/ai.module';
import { LeadsModule } from '../leads/leads.module';
import { AiEmployeesModule } from '../ai-employees/ai-employees.module';
import { AiOfficeModule } from '../ai-office/ai-office.module';
import { ProspectingCuratorService } from './prospecting-curator.service';

@Module({
  imports: [SalesPanelModule, RbacModule, MailModule, AiModule, LeadsModule, forwardRef(() => AiEmployeesModule), forwardRef(() => AiOfficeModule)],
  controllers: [ProspectingController, ProspectingPublicController],
  providers: [ProspectingService, ProspectingAgentService, ProspectingOutreachService, ProspectingCuratorService],
})
export class ProspectingModule {}
