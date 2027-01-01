import {
  Controller,
  Delete,
  Get,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { McpAuthGuard, type McpRequest } from './mcp-auth.guard';
import { sha256 } from './mcp-oauth.util';
import { McpService } from './mcp.service';

/** Запросы всех компаний приходят с нескольких адресов Claude, поэтому частоту считаем по токену, а не по IP. */
const byToken = (req: Record<string, any>): string =>
  sha256(
    String(
      (req as McpRequest).headers.authorization ??
        (req as McpRequest).headers['x-api-key'] ??
        (req as McpRequest).ip,
    ),
  );

/** MCP-сервер CRM: POST /v1/mcp (Streamable HTTP, без сессий — каждый запрос самостоятельный). */
@ApiExcludeController()
@Controller('mcp')
export class McpController {
  constructor(private readonly mcp: McpService) {}

  @Post()
  @Throttle({
    short: { limit: 60, ttl: 1000, getTracker: byToken },
    medium: { limit: 300, ttl: 10000, getTracker: byToken },
    long: { limit: 6000, ttl: 60000 }, // по IP: защита от перебора с одного адреса
  })
  @UseGuards(McpAuthGuard)
  async handle(@Req() req: McpRequest, @Res() res: Response): Promise<void> {
    const server = this.mcp.createServer(req.mcp);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }

  // Поток от сервера и закрытие сессии не поддерживаем — по спецификации на них отвечают 405.
  @Get()
  stream(@Res() res: Response) {
    this.methodNotAllowed(res);
  }

  @Delete()
  closeSession(@Res() res: Response) {
    this.methodNotAllowed(res);
  }

  private methodNotAllowed(res: Response) {
    res
      .status(405)
      .setHeader('Allow', 'POST')
      .json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed' },
        id: null,
      });
  }
}
