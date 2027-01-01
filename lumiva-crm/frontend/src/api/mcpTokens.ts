import { api, API_BASE } from './client';

export type McpTokenScope = 'read' | 'read_write';

export interface McpTokenItem {
  id: string;
  name: string;
  tokenHint: string;
  scope: McpTokenScope;
  expiresAt: string;
  lastUsedAt: string | null;
  createdAt: string;
  isMine: boolean;
  userName: string | null;
}

/** Адрес MCP-сервера — полный, его вставляют в Claude. */
export function mcpServerUrl(): string {
  return new URL(`${API_BASE.replace(/\/$/, '')}/mcp`, window.location.origin).toString();
}

export async function fetchMcpTokens(): Promise<McpTokenItem[]> {
  return api.get('/mcp-tokens');
}

/** token приходит один раз: на сервере хранится только хеш. */
export async function createMcpToken(dto: { name: string; scope: McpTokenScope; ttlDays: number; password: string }): Promise<{ id: string; token: string }> {
  return api.post('/mcp-tokens', dto);
}

export async function revokeMcpToken(id: string): Promise<{ ok: boolean }> {
  return api.delete(`/mcp-tokens/${id}`);
}
