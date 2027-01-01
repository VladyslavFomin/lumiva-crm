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
import type { Response } from 'express';
import { McpAuthGuard, type McpRequest } from './mcp-auth.guard';
import { McpService } from './mcp.service';

/** MCP-сервер CRM: POST /v1/mcp (Streamable HTTP, без сессий — каждый запрос самостоятельный). */
@ApiExcludeController()
@Controller('mcp')
export class McpController {
  constructor(private readonly mcp: McpService) {}

  @Post()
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
