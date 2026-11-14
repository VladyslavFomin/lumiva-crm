// src/crm-dictionaries/crm-dictionaries.module.ts
import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CrmDictionaryItem } from './crm-dictionary-item.entity';
import { CrmDictionariesService } from './crm-dictionaries.service';
import { LeadDefaultCurrencySubscriber } from './lead-default-currency.subscriber';
import { CrmDictionariesController, CrmRulesController } from './crm-dictionaries.controller';
import { Tenant } from '../tenants/tenant.entity';
import { Lead } from '../leads/lead.entity';
import { RbacModule } from '../rbac/rbac.module';

/**
 * Глобальный: статусы лидов компании (исходы won/lost) нужны аналитике, ИИ, автоматизациям,
 * отделам, Aura и т.д. — без перестройки импортов ~15 модулей. Зависит только от репозиториев
 * и RbacModule, поэтому циклов не создаёт.
 */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([CrmDictionaryItem, Tenant, Lead]), RbacModule],
  providers: [CrmDictionariesService, LeadDefaultCurrencySubscriber],
  controllers: [CrmDictionariesController, CrmRulesController],
  exports: [CrmDictionariesService],
})
export class CrmDictionariesModule {}
