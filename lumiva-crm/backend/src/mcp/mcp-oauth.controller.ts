import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsObject } from 'class-validator';
import {
  CurrentUser,
  type CurrentUserPayload,
} from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { McpOauthService } from './mcp-oauth.service';
import type { McpTokenScope } from './mcp-token.entity';

export class OauthRequestDto {
  /** Параметры из адреса /oauth/authorize — как их прислал клиент. */
  @IsObject()
  request!: Record<string, unknown>;
}

export class OauthDecisionDto extends OauthRequestDto {
  @IsBoolean()
  approve!: boolean;

  @IsIn(['read', 'read_write'])
  access!: McpTokenScope;
}

/** Метаданные OAuth — в корне домена, вне префикса /v1 (см. setGlobalPrefix в main.ts и nginx). */
@ApiExcludeController()
@Controller('.well-known')
export class McpOauthMetadataController {
  constructor(private readonly oauth: McpOauthService) {}

  @Get(['oauth-protected-resource', 'oauth-protected-resource/v1/mcp'])
  resource() {
    return this.oauth.protectedResource();
  }

  @Get('oauth-authorization-server')
  server() {
    return this.oauth.authorizationServer();
  }
}

/** Сама страница согласия — на фронте: /oauth/authorize. */
@ApiExcludeController()
@Controller('oauth')
export class McpOauthController {
  constructor(private readonly oauth: McpOauthService) {}

  @Post('register')
  @Header('Cache-Control', 'no-store')
  register(@Body() body: Record<string, unknown>) {
    return this.oauth.register(body ?? {});
  }

  @Post('token')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  token(@Body() body: Record<string, unknown>) {
    return this.oauth.token(body ?? {});
  }

  @Post('revoke')
  @HttpCode(200)
  revoke(@Body() body: Record<string, unknown>) {
    return this.oauth.revoke(body ?? {});
  }

  @Post('authorize/info')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  info(@CurrentUser() user: CurrentUserPayload, @Body() dto: OauthRequestDto) {
    return this.oauth.describe(this.actor(user), dto.request);
  }

  @Post('authorize')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  decide(
    @CurrentUser() user: CurrentUserPayload,
    @Body() dto: OauthDecisionDto,
  ) {
    return this.oauth.decide(
      this.actor(user),
      dto.request,
      dto.approve,
      dto.access,
    );
  }

  private actor(user: CurrentUserPayload) {
    return {
      tenantId: user.tenantId,
      userId: user.userId!,
      email: user.email,
    };
  }
}
