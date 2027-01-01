import { createHash } from 'crypto';
import {
  isRedirectAllowed,
  redirectMatches,
  sign,
  unsign,
  verifyPkce,
} from './mcp-oauth.util';

describe('MCP OAuth rules', () => {
  beforeAll(() => {
    process.env.JWT_SECRET = 'test';
    delete process.env.MCP_OAUTH_REDIRECT_URIS;
  });

  it('returns codes only to Claude and to the local machine', () => {
    for (const ok of [
      'https://claude.ai/api/mcp/auth_callback',
      'http://localhost:3118/callback',
      'http://127.0.0.1/callback',
    ])
      expect([ok, isRedirectAllowed(ok)]).toEqual([ok, true]);
    for (const bad of [
      '',
      'https://evil.com/api/mcp/auth_callback',
      'https://claude.ai.evil.com/api/mcp/auth_callback',
      'https://claude.ai/api/mcp/auth_callback?x=1',
      'https://claude.ai/redirect',
      'http://localhost@evil.com/callback',
      'http://localhost.evil.com/callback',
      'https://localhost/callback',
      'javascript:alert(1)',
    ])
      expect([bad, isRedirectAllowed(bad)]).toEqual([bad, false]);
  });

  it('ignores the port only for loopback redirects', () => {
    const reg = 'http://localhost/callback';
    expect(redirectMatches(reg, 'http://localhost:5000/callback')).toBe(true);
    expect(redirectMatches(reg, 'http://localhost:5000/other')).toBe(false);
    expect(redirectMatches(reg, 'http://127.0.0.1:5000/callback')).toBe(false);
    expect(redirectMatches('https://claude.ai/a', 'https://claude.ai/b')).toBe(
      false,
    );
  });

  it('accepts only its own signatures, each for its own purpose', () => {
    const s = sign('access', 'p_', 'id:1');
    expect(unsign('access', 'p_', s)).toBe('id:1');
    expect(unsign('refresh', 'p_', s)).toBeNull();
    expect(unsign('access', 'p_', s.replace('id:1', 'id:2'))).toBeNull();
    for (const junk of ['', 'p_', 'p_id:1', 'p_id:1.', null, {}])
      expect(unsign('access', 'p_', junk)).toBeNull();
  });

  it('checks PKCE S256', () => {
    const v = 'a'.repeat(43);
    const c = createHash('sha256').update(v).digest('base64url');
    expect(verifyPkce(v, c)).toBe(true);
    expect(verifyPkce('b'.repeat(43), c)).toBe(false);
    expect(verifyPkce(undefined, c)).toBe(false);
  });
});
