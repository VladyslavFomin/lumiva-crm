import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiModule } from '../ai/ai.module';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { AuthModule } from '../auth/auth.module';
import { RbacModule } from '../rbac/rbac.module';
import { StaffUser } from '../staff/staff-user.entity';
import { Tenant } from '../tenants/tenant.entity';
import { User } from '../users/user.entity';
import { McpAuthGuard } from './mcp-auth.guard';
import { McpToken } from './mcp-token.entity';
import { McpTokensController } from './mcp-tokens.controller';
import { McpTokensService } from './mcp-tokens.service';
import { McpController } from './mcp.controller';
import { McpService } from './mcp.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([McpToken, Tenant, User, StaffUser]),
    AiModule,
    AuthModule,
    AuditLogModule,
    RbacModule,
  ],
  controllers: [McpController, McpTokensController],
  providers: [McpService, McpTokensService, McpAuthGuard],
})
export class McpModule {}
