import { Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RbacGuard } from '../rbac/rbac.guard';
import { RequirePermission } from '../rbac/require-permission.decorator';
import { CurrentUser, type CurrentUserPayload } from '../common/decorators/current-user.decorator';
import { AiKeysService } from './ai-keys.service';

/** Интеграции → «Ключи и расход» (свои ключи OpenAI / Anthropic). Права — как у интеграций. */
@Controller('ai/keys')
@UseGuards(JwtAuthGuard, RbacGuard)
export class AiKeysController {
  constructor(private readonly keys: AiKeysService) {}

  @Get()
  @RequirePermission('tools_automation', 'read')
  list(@CurrentUser() user: CurrentUserPayload) {
    return this.keys.list(user.tenantId);
  }

  @Post(':id/default')
  @RequirePermission('tools_automation', 'write')
  setDefault(@CurrentUser() user: CurrentUserPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.keys.setDefault(user.tenantId, id);
  }
}
