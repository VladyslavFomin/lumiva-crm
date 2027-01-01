import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { McpHostsService } from './mcp-hosts.service';
import { resourceMetadataUrl, SCOPES } from './mcp-oauth.util';
import { McpTokensService, type McpPrincipal } from './mcp-tokens.service';

export type McpRequest = Request & { mcp: McpPrincipal };

/** Токен только в заголовке (Authorization: Bearer или X-Api-Key) — из URL не принимаем, он оседает в логах. */
@Injectable()
export class McpAuthGuard implements CanActivate {
  constructor(
    private readonly tokens: McpTokensService,
    private readonly hosts: McpHostsService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<McpRequest>();
    // claude.ai отправляет значение заголовка как введено — «Bearer » часто забывают, принимаем и без него
    const bearer = /^(?:Bearer\s+)?(\S+)$/i.exec(
      req.headers.authorization ?? '',
    )?.[1];
    const key = req.headers['x-api-key'];
    try {
      const raw = bearer || (typeof key === 'string' ? key.trim() : '');
      if (!raw) throw new UnauthorizedException('MCP token is required');
      // не req.user: это не сессия CRM, и ни один обычный guard не должен принять её за вход
      req.mcp = await this.tokens.authenticate(raw);
      return true;
    } catch (e) {
      if (e instanceof UnauthorizedException) {
        const { base } = await this.hosts.byHost(req.headers.host);
        ctx
          .switchToHttp()
          .getResponse<Response>()
          .setHeader(
            'WWW-Authenticate',
            `Bearer resource_metadata="${resourceMetadataUrl(base)}", scope="${SCOPES.join(' ')}"`,
          );
      }
      throw e;
    }
  }
}
