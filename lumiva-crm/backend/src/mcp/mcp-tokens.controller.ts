import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsIn, IsInt, IsString, MaxLength, MinLength } from 'class-validator';
import {
  CurrentUser,
  type CurrentUserPayload,
} from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { McpHostsService } from './mcp-hosts.service';
import { MCP_PATH } from './mcp-oauth.util';
import type { McpTokenScope } from './mcp-token.entity';
import { MCP_TOKEN_TTL_DAYS, McpTokensService } from './mcp-tokens.service';

export class CreateMcpTokenDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @IsIn(['read', 'read_write'])
  scope!: McpTokenScope;

  @IsInt()
  @IsIn(MCP_TOKEN_TTL_DAYS)
  ttlDays!: number;

  @IsString()
  @MinLength(1, { message: 'password_required' })
  password!: string;
}

/** Управление личными токенами MCP (Аккаунт → Claude). Сам MCP-сервер — McpController. */
@Controller('mcp-tokens')
@UseGuards(JwtAuthGuard)
export class McpTokensController {
  constructor(
    private readonly tokens: McpTokensService,
    private readonly hosts: McpHostsService,
  ) {}

  @Get()
  list(@CurrentUser() user: CurrentUserPayload) {
    return this.tokens.list(user.tenantId, user.userId!, user.role);
  }

  @Get('server')
  async server(@Headers('host') host: string) {
    return { url: `${(await this.hosts.byHost(host)).base}${MCP_PATH}` };
  }

  // принимает пароль — ограничение частоты как у входа
  @Throttle({
    short: { limit: 3, ttl: 1000 },
    medium: { limit: 10, ttl: 60000 },
    long: { limit: 30, ttl: 900000 },
  })
  @Post()
  create(
    @CurrentUser() user: CurrentUserPayload,
    @Body() dto: CreateMcpTokenDto,
  ) {
    return this.tokens.create(
      { tenantId: user.tenantId, userId: user.userId!, email: user.email },
      dto,
    );
  }

  @Delete(':id')
  revoke(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.tokens.revoke(
      {
        tenantId: user.tenantId,
        userId: user.userId!,
        email: user.email,
        role: user.role,
      },
      id,
    );
  }
}
