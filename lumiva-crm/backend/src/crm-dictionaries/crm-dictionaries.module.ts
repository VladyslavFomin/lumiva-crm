// src/crm-dictionaries/crm-dictionaries.module.ts
import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CrmDictionaryItem } from './crm-dictionary-item.entity';
import { CrmDictionariesService } from './crm-dictionaries.service';
import { LeadDefaultCurrencySubscriber } from './lead-default-currency.subscriber';
import { CrmDictionariesController, CrmRulesController, LeadIntakeController } from './crm-dictionaries.controller';
import { Tenant } from '../tenants/tenant.entity';
import { Lead } from '../leads/lead.entity';
import { RbacModule } from '../rbac/rbac.module';
import { StaffUser } from '../staff/staff-user.entity';
import { Department } from '../departments/department.entity';
import { LeadIntakeService } from './lead-intake.service';
import { LeadIntakeSubscriber } from './lead-intake.subscriber';

/**
 * Глобальный: статусы лидов компании (исходы won/lost) нужны аналитике, ИИ, автоматизациям,
 * отделам, Aura и т.д. — без перестройки импортов ~15 модулей. Зависит только от репозиториев
 * и RbacModule, поэтому циклов не создаёт.
 */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([CrmDictionaryItem, Tenant, Lead, StaffUser, Department]), RbacModule],
  providers: [CrmDictionariesService, LeadDefaultCurrencySubscriber, LeadIntakeService, LeadIntakeSubscriber],
  controllers: [CrmDictionariesController, CrmRulesController, LeadIntakeController],
  exports: [CrmDictionariesService, LeadIntakeService],
})
export class CrmDictionariesModule {}
