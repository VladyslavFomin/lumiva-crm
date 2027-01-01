import { api } from './client';

export type McpTokenScope = 'read' | 'read_write';

export interface McpTokenItem {
  id: string;
  name: string;
  tokenHint: string;
  scope: McpTokenScope;
  expiresAt: string;
  lastUsedAt: string | null;
  createdAt: string;
  /** Подключено через вход (OAuth), а не созданным вручную токеном. */
  isOauth: boolean;
  isMine: boolean;
  userName: string | null;
}

/** Адрес для Claude отдаёт сервер: на своём домене компании он отличается от адреса в строке браузера. */
export async function fetchMcpServer(): Promise<{ url: string }> {
  return api.get('/mcp-tokens/server');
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

export interface OauthConsentInfo {
  clientName: string;
  redirectHost: string;
  companyName: string;
  email: string | null;
  canWrite: boolean;
}

type OauthRequest = Record<string, string>;

export async function fetchOauthConsent(request: OauthRequest): Promise<OauthConsentInfo> {
  return api.post('/oauth/authorize/info', { request });
}

export async function decideOauthConsent(request: OauthRequest, approve: boolean, access: McpTokenScope): Promise<{ redirectTo: string }> {
  return api.post('/oauth/authorize', { request, approve, access });
}
