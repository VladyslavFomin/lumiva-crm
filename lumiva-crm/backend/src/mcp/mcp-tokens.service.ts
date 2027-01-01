import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import { In, IsNull, Repository } from 'typeorm';
import { AuditLogService } from '../audit-log/audit-log.service';
import { AuthService } from '../auth/auth.service';
import { StaffUser } from '../staff/staff-user.entity';
import { Tenant } from '../tenants/tenant.entity';
import { getTenantAccessState } from '../tenants/tenant-status.util';
import { User } from '../users/user.entity';
import { sha256, unsign } from './mcp-oauth.util';
import { McpToken, type McpTokenScope } from './mcp-token.entity';

export const MCP_TOKEN_PREFIX = 'lmcp_';
export const MCP_ACCESS_PREFIX = 'lmoa_';
export const MCP_TOKEN_TTL_DAYS = [30, 90, 365];
const MAX_TOKENS_PER_USER = 10;

/** От чьего имени идёт MCP-запрос. Роль и права берутся из БД на каждый запрос, а не из токена. */
export interface McpPrincipal {
  tokenId: string;
  tokenName: string;
  tenantId: string;
  userId: string;
  email: string;
  role: string;
  staffUserId: string | null;
  canWrite: boolean;
  enabledComponents: Record<string, unknown>;
  /** Язык названий инструментов: русский — для ru и uk, иначе английский. */
  russian: boolean;
}

@Injectable()
export class McpTokensService {
  constructor(
    @InjectRepository(McpToken) private readonly tokens: Repository<McpToken>,
    @InjectRepository(Tenant) private readonly tenants: Repository<Tenant>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(StaffUser) private readonly staff: Repository<StaffUser>,
    private readonly auth: AuthService,
    private readonly audit: AuditLogService,
  ) {}

  /** Свои токены; владелец видит токены всей компании (может отозвать токен любого сотрудника). */
  async list(tenantId: string, userId: string, role: string) {
    const rows = await this.tokens.find({
      where: role === 'owner' ? { tenantId } : { tenantId, userId },
      order: { createdAt: 'DESC' },
    });
    const users = rows.length
      ? await this.users.find({
          where: { tenantId, id: In([...new Set(rows.map((r) => r.userId))]) },
          select: ['id', 'name', 'email'],
        })
      : [];
    const byId = new Map(users.map((u) => [u.id, u.name || u.email]));
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      tokenHint: r.tokenHint,
      scope: r.scope,
      expiresAt: r.expiresAt,
      lastUsedAt: r.lastUsedAt,
      createdAt: r.createdAt,
      isOauth: !!r.clientHash,
      isMine: r.userId === userId,
      userName: byId.get(r.userId) ?? null,
    }));
  }

  async create(
    actor: { tenantId: string; userId: string; email?: string },
    dto: {
      name: string;
      scope: McpTokenScope;
      ttlDays: number;
      password: string;
    },
  ) {
    if (!(await this.auth.verifyUserPassword(actor.userId, dto.password))) {
      throw new ForbiddenException('invalid_password');
    }
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('name_required');
    if (
      (await this.tokens.count({
        where: {
          tenantId: actor.tenantId,
          userId: actor.userId,
          clientHash: IsNull(),
        },
      })) >= MAX_TOKENS_PER_USER
    ) {
      throw new BadRequestException(
        `Не больше ${MAX_TOKENS_PER_USER} токенов на сотрудника — отзовите ненужные`,
      );
    }
    const raw = MCP_TOKEN_PREFIX + randomBytes(32).toString('base64url');
    const row = await this.tokens.save(
      this.tokens.create({
        tenantId: actor.tenantId,
        userId: actor.userId,
        name,
        tokenHash: sha256(raw),
        tokenHint: raw.slice(-4),
        scope: dto.scope,
        expiresAt: new Date(Date.now() + dto.ttlDays * 86400_000),
      }),
    );
    await this.logSecurity(
      actor,
      actor.userId,
      'create',
      `Создан токен MCP «${name}» (${dto.scope === 'read' ? 'только чтение' : 'чтение и запись'})`,
    );
    // единственный момент, когда токен виден целиком
    return {
      id: row.id,
      name,
      scope: row.scope,
      expiresAt: row.expiresAt,
      token: raw,
    };
  }

  async revoke(
    actor: { tenantId: string; userId: string; email?: string; role: string },
    id: string,
  ) {
    const row = await this.tokens.findOne({
      where: { id, tenantId: actor.tenantId },
    });
    if (!row || (row.userId !== actor.userId && actor.role !== 'owner'))
      throw new NotFoundException('Токен не найден');
    await this.tokens.delete({ id: row.id, tenantId: actor.tenantId });
    await this.logSecurity(
      actor,
      row.userId,
      'delete',
      `Отозван токен MCP «${row.name}»`,
    );
    return { ok: true };
  }

  /** Проверка токена запроса: те же условия, что у входа в CRM (JwtStrategy), плюс тумблер API компании. */
  async authenticate(raw: string): Promise<McpPrincipal> {
    const row = await this.findByToken(raw);
    if (!row) throw new UnauthorizedException('Invalid MCP token');
    if (row.expiresAt.getTime() <= Date.now())
      throw new UnauthorizedException('MCP token has expired');
    const principal = await this.principalFor(row);
    if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
      void this.tokens
        .update({ id: row.id }, { lastUsedAt: new Date() })
        .catch(() => undefined);
    }
    return principal;
  }

  /** Личный токен ищем по хешу; у токена OAuth проверяем подпись и срок, затем берём подключение по id. */
  private findByToken(raw: string): Promise<McpToken | null> {
    if (raw.startsWith(MCP_TOKEN_PREFIX))
      return this.tokens.findOne({ where: { tokenHash: sha256(raw) } });
    const data = unsign('access', MCP_ACCESS_PREFIX, raw);
    if (!data) return Promise.resolve(null);
    const [id, exp] = data.split(':');
    if (Number(exp) * 1000 <= Date.now())
      throw new UnauthorizedException('MCP token has expired');
    return this.tokens.findOne({ where: { id } });
  }

  async principalFor(row: McpToken): Promise<McpPrincipal> {
    const [tenant, user] = await Promise.all([
      this.tenants.findOne({ where: { id: row.tenantId } }),
      this.users.findOne({ where: { id: row.userId, tenantId: row.tenantId } }),
    ]);
    if (!user || user.status !== 'active')
      throw new UnauthorizedException('User is disabled');
    const staff = await this.staff.findOne({
      where: { tenantId: row.tenantId, email: user.email },
    });
    if (staff && !staff.isActive)
      throw new UnauthorizedException('User is disabled');

    const access = getTenantAccessState(tenant);
    if (!tenant || access === 'blocked')
      throw new ForbiddenException('Tenant is blocked');
    if (!tenant.apiEnabled)
      throw new ForbiddenException('Tenant API is disabled for this company');

    return {
      tokenId: row.id,
      tokenName: row.name,
      tenantId: row.tenantId,
      userId: user.id,
      email: user.email,
      role: user.role,
      staffUserId: staff?.id ?? null,
      // оплата закончилась — CRM только на просмотр (см. TenantReadOnlyInterceptor)
      canWrite: row.scope === 'read_write' && access !== 'read_only',
      enabledComponents:
        (tenant.enabledComponents as Record<string, unknown> | null) ?? {},
      russian: /^(ru|uk)/.test(tenant.uiLanguage ?? 'ru'),
    };
  }

  private logSecurity(
    actor: { tenantId: string; userId: string; email?: string },
    ownerUserId: string,
    action: 'create' | 'delete',
    summary: string,
  ) {
    return this.audit.log({
      tenantId: actor.tenantId,
      entityType: 'user_security',
      entityId: ownerUserId,
      action,
      summary,
      actorUserId: actor.userId,
      actorName: actor.email ?? null,
    });
  }
}
