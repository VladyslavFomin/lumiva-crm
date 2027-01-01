import { createHash, createHmac, timingSafeEqual } from 'crypto';
import type { McpTokenScope } from './mcp-token.entity';

/** Публичный адрес CRM: он же issuer OAuth. Должен совпадать с адресом, который вводят в Claude. */
export const publicBase = () =>
  (
    process.env.MCP_PUBLIC_URL ||
    process.env.FRONTEND_URL ||
    'https://crm.lumiva.agency'
  ).replace(/\/+$/, '');
export const mcpUrl = () => `${publicBase()}/v1/mcp`;
export const resourceMetadataUrl = () =>
  `${publicBase()}/.well-known/oauth-protected-resource/v1/mcp`;

export const SCOPE_READ = 'crm:read';
export const SCOPE_WRITE = 'crm:write';
export const SCOPES = [SCOPE_READ, SCOPE_WRITE];
export const scopeString = (s: McpTokenScope) =>
  s === 'read_write' ? SCOPES.join(' ') : SCOPE_READ;

export const sha256 = (s: string) =>
  createHash('sha256').update(s).digest('hex');

/** Подпись с разделением назначений: клиентский id нельзя выдать за токен и наоборот. */
const mac = (purpose: string, data: string) =>
  createHmac('sha256', process.env.JWT_SECRET!)
    .update(`mcp-oauth:${purpose}\0${data}`)
    .digest('base64url');

export function sign(purpose: string, prefix: string, data: string): string {
  return `${prefix}${data}.${mac(purpose, data)}`;
}

/** Данные из подписанной строки или null, если подпись не наша. */
export function unsign(
  purpose: string,
  prefix: string,
  value: unknown,
): string | null {
  if (typeof value !== 'string' || !value.startsWith(prefix)) return null;
  const dot = value.lastIndexOf('.');
  const data = value.slice(prefix.length, dot);
  const given = Buffer.from(value.slice(dot + 1));
  const expected = Buffer.from(mac(purpose, data));
  return given.length === expected.length && timingSafeEqual(given, expected)
    ? data
    : null;
}

const CLAUDE_CALLBACKS = [
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback',
];

const loopback = (uri: string): URL | null => {
  try {
    const u = new URL(uri);
    return u.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) &&
      !u.username &&
      !u.password &&
      !u.hash
      ? u
      : null;
  } catch {
    return null;
  }
};

/**
 * Куда можно вернуть код. Регистрация клиентов открыта, поэтому без этого списка любой сайт мог бы
 * зарегистрироваться под именем «Claude» и выманить доступ через нашу страницу согласия.
 * Другие MCP-клиенты добавляются точным адресом в MCP_OAUTH_REDIRECT_URIS (через запятую).
 */
export function isRedirectAllowed(uri: string): boolean {
  const extra = (process.env.MCP_OAUTH_REDIRECT_URIS || '')
    .split(',')
    .map((s) => s.trim());
  return (
    !!uri &&
    (CLAUDE_CALLBACKS.includes(uri) || extra.includes(uri) || !!loopback(uri))
  );
}

/** Точное совпадение; у локального адреса порт любой (RFC 8252: Claude Code каждый раз берёт свободный). */
export function redirectMatches(registered: string, actual: string): boolean {
  if (registered === actual) return true;
  const a = loopback(registered);
  const b = loopback(actual);
  return (
    !!a &&
    !!b &&
    a.hostname === b.hostname &&
    a.pathname === b.pathname &&
    a.search === b.search
  );
}

export function verifyPkce(verifier: unknown, challenge: string): boolean {
  return (
    typeof verifier === 'string' &&
    /^[A-Za-z0-9\-._~]{43,128}$/.test(verifier) &&
    createHash('sha256').update(verifier).digest('base64url') === challenge
  );
}
