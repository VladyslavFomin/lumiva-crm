// src/sequences/sequences.module.ts
import { Injectable, Module, forwardRef } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Sequence } from './sequence.entity';
import { SequenceEnrollment } from './sequence-enrollment.entity';
import { SequencesService } from './sequences.service';
import { SequencesController } from './sequences.controller';
import { Lead } from '../leads/lead.entity';
import { Contact } from '../contacts/contact.entity';
import { Company } from '../companies/company.entity';
import { Tenant } from '../tenants/tenant.entity';
import { TelegramContact } from '../telegram-crm/telegram-contact.entity';
import { AutomationsModule } from '../automations/automations.module';
import { NotesModule } from '../notes/notes.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { StaffUsersModule } from '../staff/staff-users.module';
import { CrmDictionariesModule } from '../crm-dictionaries/crm-dictionaries.module';
import { RbacModule } from '../rbac/rbac.module';

@Injectable()
export class SequencesScheduler {
  constructor(private readonly sequences: SequencesService) {}

  /** Раз в минуту: шаги, срок которых наступил (в окне отправки) */
  @Cron('* * * * *')
  async run() {
    await this.sequences.processDue();
  }
}

@Module({
  imports: [
    TypeOrmModule.forFeature([Sequence, SequenceEnrollment, Lead, Contact, Company, Tenant, TelegramContact]),
    forwardRef(() => AutomationsModule),
    forwardRef(() => NotesModule),
    NotificationsModule,
    StaffUsersModule,
    CrmDictionariesModule,
    RbacModule,
  ],
  controllers: [SequencesController],
  providers: [SequencesService, SequencesScheduler],
  exports: [SequencesService],
})
export class SequencesModule {}
