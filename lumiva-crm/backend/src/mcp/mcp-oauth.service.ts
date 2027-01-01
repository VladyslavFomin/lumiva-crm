import {
  ForbiddenException,
  HttpException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes, randomUUID } from 'crypto';
import { DataSource, IsNull, LessThan, Not, Repository } from 'typeorm';
import { AuditLogService } from '../audit-log/audit-log.service';
import { Tenant } from '../tenants/tenant.entity';
import { getTenantAccessState } from '../tenants/tenant-status.util';
import { type McpHost, McpHostsService } from './mcp-hosts.service';
import { McpOauthCode } from './mcp-oauth-code.entity';
import {
  isRedirectAllowed,
  MCP_PATH,
  redirectMatches,
  SCOPE_WRITE,
  SCOPES,
  scopeString,
  sha256,
  sign,
  unsign,
  verifyPkce,
} from './mcp-oauth.util';
import { McpToken, type McpTokenScope } from './mcp-token.entity';
import { MCP_ACCESS_PREFIX, McpTokensService } from './mcp-tokens.service';

const CLIENT_PREFIX = 'lmcl_';
const REFRESH_PREFIX = 'lmrt_';
const CODE_TTL_MS = 5 * 60_000;
const ACCESS_TTL_S = 3600;
/** Подключение живёт, пока им пользуются: каждый refresh продлевает срок. */
const CONNECTION_TTL_MS = 90 * 86400_000;
/** Повтор прошлого refresh-токена в этом окне — потерянный ответ сети или параллельный запрос, а не кража. */
const REFRESH_GRACE_MS = 60_000;
const MAX_CONNECTIONS_PER_USER = 10;

type Params = Record<string, unknown>;
type Actor = { tenantId: string; userId: string; email?: string };
interface Client {
  name: string;
  redirectUris: string[];
}

/** Ошибка в формате OAuth (RFC 6749 §5.2): клиент разбирает поле error. */
const oauthError = (error: string, description: string, status = 400) =>
  new HttpException({ error, error_description: description }, status);

/**
 * OAuth 2.1 для MCP: публичные клиенты, PKCE S256, ротация refresh-токенов.
 * Токены и client_id подписаны, а не хранятся; подключение — строка mcp_tokens, её удаление отзывает всё сразу.
 */
@Injectable()
export class McpOauthService {
  constructor(
    @InjectRepository(McpToken) private readonly tokens: Repository<McpToken>,
    @InjectRepository(McpOauthCode)
    private readonly codes: Repository<McpOauthCode>,
    @InjectRepository(Tenant) private readonly tenants: Repository<Tenant>,
    private readonly mcpTokens: McpTokensService,
    private readonly hosts: McpHostsService,
    private readonly audit: AuditLogService,
    private readonly ds: DataSource,
  ) {}

  async protectedResource(host: string | undefined) {
    const { base } = await this.hosts.byHost(host);
    return {
      resource: `${base}${MCP_PATH}`,
      authorization_servers: [base],
      scopes_supported: SCOPES,
      bearer_methods_supported: ['header'],
      resource_name: 'Lumiva CRM',
    };
  }

  async authorizationServer(host: string | undefined) {
    const { base } = await this.hosts.byHost(host);
    const api = `${base}/v1/oauth`;
    return {
      issuer: base,
      authorization_endpoint: `${base}/oauth/authorize`,
      token_endpoint: `${api}/token`,
      registration_endpoint: `${api}/register`,
      revocation_endpoint: `${api}/revoke`,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      scopes_supported: SCOPES,
    };
  }

  /**
   * Регистрация клиента (RFC 7591) без записи в БД: client_id сам содержит подписанные данные.
   * Claude регистрируется заново при каждом подключении — таблица росла бы без пользы.
   */
  register(body: Params) {
    const uris = body.redirect_uris;
    if (
      !Array.isArray(uris) ||
      !uris.length ||
      uris.length > 5 ||
      !uris.every(
        (u): u is string =>
          typeof u === 'string' && u.length <= 300 && isRedirectAllowed(u),
      )
    ) {
      throw oauthError(
        'invalid_redirect_uri',
        'Only Claude callback and loopback redirect URIs are allowed',
      );
    }
    const name = this.cleanName(body.client_name);
    const data = Buffer.from(JSON.stringify({ n: name, r: uris })).toString(
      'base64url',
    );
    return {
      client_id: sign('client', CLIENT_PREFIX, data),
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: name,
      redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    };
  }

  /** Данные для страницы согласия. */
  async describe(actor: Actor, q: Params, host: string | undefined) {
    const r = await this.parseRequest(actor, q, host);
    const tenant = await this.assertTenant(actor.tenantId);
    return {
      clientName: r.client.name,
      redirectHost: new URL(r.redirectUri).host,
      companyName: tenant.name,
      email: actor.email ?? null,
      canWrite: r.canWrite,
    };
  }

  /** Решение пользователя → адрес, на который его вернуть. */
  async decide(
    actor: Actor,
    q: Params,
    approve: boolean,
    access: McpTokenScope,
    host: string | undefined,
  ) {
    const r = await this.parseRequest(actor, q, host);
    const back = new URL(r.redirectUri);
    if (typeof q.state === 'string') back.searchParams.set('state', q.state);
    back.searchParams.set('iss', r.issuer);
    if (!approve) {
      back.searchParams.set('error', 'access_denied');
      return { redirectTo: back.toString() };
    }
    await this.assertTenant(actor.tenantId);
    const code = randomBytes(32).toString('base64url');
    await this.codes.delete({ expiresAt: LessThan(new Date()) });
    await this.codes.insert({
      codeHash: sha256(code),
      tokenId: randomUUID(),
      tenantId: actor.tenantId,
      userId: actor.userId,
      clientHash: sha256(r.clientId),
      clientName: r.client.name,
      redirectUri: r.redirectUri,
      codeChallenge: r.codeChallenge,
      scope: r.canWrite && access === 'read_write' ? 'read_write' : 'read',
      expiresAt: new Date(Date.now() + CODE_TTL_MS),
      usedAt: null,
    });
    back.searchParams.set('code', code);
    return { redirectTo: back.toString() };
  }

  async token(body: Params) {
    await this.resolveResource(body.resource);
    if (body.grant_type === 'authorization_code') return this.exchange(body);
    if (body.grant_type === 'refresh_token') return this.refresh(body);
    throw oauthError('unsupported_grant_type', 'Unsupported grant_type');
  }

  /** RFC 7009: на чужой или неизвестный токен тоже отвечаем успехом. */
  async revoke(body: Params) {
    const id = (
      unsign('refresh', REFRESH_PREFIX, body.token) ??
      unsign('access', MCP_ACCESS_PREFIX, body.token)
    )?.split(':')[0];
    if (id) await this.tokens.delete({ id, clientHash: Not(IsNull()) });
    return {};
  }

  private async exchange(body: Params) {
    const bad = (why: string) => oauthError('invalid_grant', why);
    const code =
      typeof body.code === 'string'
        ? await this.codes.findOne({ where: { codeHash: sha256(body.code) } })
        : null;
    if (!code) throw bad('Authorization code is invalid');
    if (code.clientHash !== this.clientHash(body.client_id))
      throw bad('Authorization code was issued to another client');
    if (code.redirectUri !== body.redirect_uri)
      throw bad('redirect_uri does not match');
    if (code.expiresAt.getTime() <= Date.now())
      throw bad('Authorization code has expired');
    if (!verifyPkce(body.code_verifier, code.codeChallenge))
      throw bad('code_verifier does not match');

    const row = await this.ds.transaction(async (em) => {
      const used = await em.update(
        McpOauthCode,
        { codeHash: code.codeHash, usedAt: IsNull() },
        { usedAt: new Date() },
      );
      if (!used.affected) return null;
      return em.save(
        em.create(McpToken, {
          id: code.tokenId,
          tenantId: code.tenantId,
          userId: code.userId,
          name: code.clientName,
          tokenHash: null,
          tokenHint: '',
          scope: code.scope,
          clientHash: code.clientHash,
          expiresAt: new Date(Date.now() + CONNECTION_TTL_MS),
        }),
      );
    });
    if (!row) {
      // код предъявили второй раз — его могли перехватить, отзываем выданное по нему
      await this.tokens.delete({ id: code.tokenId });
      throw bad('Authorization code has already been used');
    }
    await this.assertUser(row);
    await this.dropOldConnections(row);
    await this.audit.log({
      tenantId: row.tenantId,
      entityType: 'user_security',
      entityId: row.userId,
      action: 'create',
      summary: `Подключено приложение «${row.name}» через MCP (${row.scope === 'read' ? 'только чтение' : 'чтение и запись'})`,
      actorUserId: row.userId,
      actorName: null,
    });
    return this.issue(row, 0);
  }

  private async refresh(body: Params) {
    const bad = (why: string) => oauthError('invalid_grant', why);
    const data = unsign('refresh', REFRESH_PREFIX, body.refresh_token);
    if (!data) throw bad('Refresh token is invalid');
    const [id, genText] = data.split(':');
    const gen = Number(genText);
    const row = await this.tokens.findOne({ where: { id } });
    if (!row?.clientHash || row.expiresAt.getTime() <= Date.now())
      throw bad('Refresh token is expired or revoked');
    if (row.clientHash !== this.clientHash(body.client_id))
      throw bad('Refresh token was issued to another client');
    await this.assertUser(row);

    const now = new Date();
    const rotated = await this.tokens.update(
      { id, refreshGen: gen },
      {
        refreshGen: gen + 1,
        refreshedAt: now,
        expiresAt: new Date(now.getTime() + CONNECTION_TTL_MS),
      },
    );
    if (rotated.affected) return this.issue(row, gen + 1);

    const current = await this.tokens.findOne({ where: { id } });
    if (
      current?.refreshedAt &&
      current.refreshGen === gen + 1 &&
      now.getTime() - current.refreshedAt.getTime() < REFRESH_GRACE_MS
    ) {
      return this.issue(current, current.refreshGen);
    }
    // старый refresh-токен всплыл позже — считаем украденным и закрываем подключение целиком
    await this.tokens.delete({ id });
    throw bad('Refresh token has already been used');
  }

  private issue(row: McpToken, gen: number) {
    const exp = Math.floor(Date.now() / 1000) + ACCESS_TTL_S;
    return {
      access_token: sign('access', MCP_ACCESS_PREFIX, `${row.id}:${exp}`),
      token_type: 'Bearer',
      expires_in: ACCESS_TTL_S,
      refresh_token: sign('refresh', REFRESH_PREFIX, `${row.id}:${gen}`),
      scope: scopeString(row.scope),
    };
  }

  private async parseRequest(
    actor: Actor,
    q: Params,
    host: string | undefined,
  ) {
    // 400, а не 401: фронт считает 401 концом сессии и разлогинил бы сотрудника
    const client = this.client(q.client_id, 400);
    const redirectUri = q.redirect_uri;
    // список мог сузиться после регистрации, поэтому проверяем и его, и зарегистрированные адреса
    if (
      typeof redirectUri !== 'string' ||
      !isRedirectAllowed(redirectUri) ||
      !client.redirectUris.some((u) => redirectMatches(u, redirectUri))
    )
      throw oauthError(
        'invalid_request',
        'redirect_uri is not registered for this client',
      );
    if (q.response_type !== 'code')
      throw oauthError(
        'unsupported_response_type',
        'Only response_type=code is supported',
      );
    if (
      q.code_challenge_method !== 'S256' ||
      typeof q.code_challenge !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(q.code_challenge)
    )
      throw oauthError('invalid_request', 'PKCE with S256 is required');
    const at =
      (await this.resolveResource(q.resource)) ??
      (await this.hosts.byHost(host));
    // домен компании подключает только её сотрудников
    if (at.tenantId && at.tenantId !== actor.tenantId)
      throw new ForbiddenException('wrong_company');
    const scopes =
      typeof q.scope === 'string' ? q.scope.split(' ').filter(Boolean) : [];
    return {
      client,
      clientId: q.client_id as string,
      redirectUri,
      issuer: at.base,
      codeChallenge: q.code_challenge,
      canWrite: !scopes.length || scopes.includes(SCOPE_WRITE),
    };
  }

  private client(clientId: unknown, status = 401): Client {
    const data = unsign('client', CLIENT_PREFIX, clientId);
    // invalid_client заставляет Claude зарегистрироваться заново (например, после смены JWT_SECRET)
    if (!data) throw oauthError('invalid_client', 'Unknown client_id', status);
    const c = JSON.parse(Buffer.from(data, 'base64url').toString()) as {
      n: string;
      r: string[];
    };
    return { name: c.n, redirectUris: c.r };
  }

  private clientHash(clientId: unknown): string {
    this.client(clientId);
    return sha256(clientId as string);
  }

  /** null — параметр не прислали. */
  private async resolveResource(resource: unknown): Promise<McpHost | null> {
    if (resource === undefined || resource === '') return null;
    const at =
      typeof resource === 'string'
        ? await this.hosts.byResource(resource)
        : null;
    if (!at) throw oauthError('invalid_target', 'Unknown resource');
    return at;
  }

  private async assertTenant(tenantId: string): Promise<Tenant> {
    const tenant = await this.tenants.findOne({ where: { id: tenantId } });
    if (
      !tenant ||
      getTenantAccessState(tenant) === 'blocked' ||
      !tenant.apiEnabled
    )
      throw new ForbiddenException('api_disabled');
    return tenant;
  }

  /** Отключённый сотрудник не получает новых токенов; блокировка компании проверяется при каждом вызове MCP. */
  private async assertUser(row: McpToken) {
    try {
      await this.mcpTokens.principalFor(row);
    } catch (e) {
      if (e instanceof UnauthorizedException)
        throw oauthError('invalid_grant', 'User is disabled');
      if (!(e instanceof ForbiddenException)) throw e;
    }
  }

  /** Каждое переподключение Claude — новая строка; держим последние, остальные отзываем. */
  private async dropOldConnections(row: McpToken) {
    const rows = await this.tokens.find({
      where: {
        tenantId: row.tenantId,
        userId: row.userId,
        clientHash: Not(IsNull()),
      },
    });
    const at = (t: McpToken) => (t.lastUsedAt ?? t.createdAt).getTime();
    const extra = rows
      .filter((t) => t.id !== row.id)
      .sort((a, b) => at(b) - at(a))
      .filter(
        (t, i) =>
          i >= MAX_CONNECTIONS_PER_USER - 1 ||
          t.expiresAt.getTime() <= Date.now(),
      );
    if (extra.length) await this.tokens.delete(extra.map((t) => t.id));
  }

  private cleanName(name: unknown): string {
    const s =
      typeof name === 'string'
        ? name
            .replace(/[^\p{L}\p{N} .,()_-]/gu, '')
            .trim()
            .slice(0, 60)
        : '';
    return s || 'MCP';
  }
}
