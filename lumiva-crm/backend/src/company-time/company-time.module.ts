import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tenant } from '../tenants/tenant.entity';
import { CompanyTimeService } from './company-time.service';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([Tenant])],
  providers: [CompanyTimeService],
  exports: [CompanyTimeService],
})
export class CompanyTimeModule {}
