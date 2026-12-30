import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from '../tenants/tenant.entity';
import { getTenantAccessState, getTenantBlockReason } from '../tenants/tenant-status.util';
import { HotelSiteKey, HotelSiteScope } from './hotel-site.entities';
import { hashSiteKey, ipAllowed, plainIp, readSiteSession, type HotelSiteSession } from './hotel-site.util';

const SCOPE = 'hotelSiteScope';
/** Какое разрешение ключа нужно методу */
export const SiteScope = (scope: HotelSiteScope) => SetMetadata(SCOPE, scope);

export interface HotelSiteContext {
  tenantId: string;
  hotelId: string;
  keyId: string;
  session: HotelSiteSession | null;
}

export const SiteCtx = createParamDecorator((_: unknown, ctx: ExecutionContext): HotelSiteContext => ctx.switchToHttp().getRequest().hotelSite);

/**
 * Вход сервера сайта отеля: заголовок X-Site-Key. Отель и компания берутся из ключа, а не из запроса —
 * чужой отель запросить нельзя. Запрос из браузера отклоняем: ключ в коде страницы виден всем.
 */
@Injectable()
export class HotelSiteKeyGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectRepository(HotelSiteKey) private readonly keys: Repository<HotelSiteKey>,
    @InjectRepository(Tenant) private readonly tenants: Repository<Tenant>,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const raw = String(req.headers['x-site-key'] || '').trim();
    // один ответ на «нет», «неверный», «отозван» — чтобы по ответу нельзя было узнать состояние ключа
    const denied = () => new UnauthorizedException({ code: 'HOTEL_SITE_KEY', message: 'Ключ сайта не подходит' });
    if (!/^lhs_[A-Za-z0-9_-]{43}$/.test(raw)) throw denied();
    const key = await this.keys.findOne({ where: { keyHash: hashSiteKey(raw) } });
    if (!key || key.revokedAt || (key.expiresAt && key.expiresAt.getTime() <= Date.now())) throw denied();

    // (Sec-Fetch-Mode шлёт и серверный fetch из Node — на него не смотрим)
    if (req.headers.origin || req.headers['sec-fetch-site']) {
      await this.keys.update({ id: key.id }, { browserSeenAt: new Date() });
      throw new ForbiddenException({ code: 'HOTEL_SITE_KEY_IN_BROWSER', message: 'Ключ сайта пришёл из браузера: храните его только на сервере сайта и замените этот ключ' });
    }
    const ip = plainIp(req.ip);
    if (!ipAllowed(key.allowedIps, ip)) throw new ForbiddenException({ code: 'HOTEL_SITE_KEY_IP', message: 'Этот адрес не разрешён для ключа' });

    const scope = this.reflector.getAllAndOverride<HotelSiteScope>(SCOPE, [ctx.getHandler(), ctx.getClass()]);
    if (!scope || !key.scopes.includes(scope)) throw new ForbiddenException({ code: 'HOTEL_SITE_KEY_SCOPE', message: 'У ключа нет разрешения на это действие' });

    const tenant = await this.tenants.findOne({ where: { id: key.tenantId } });
    if (getTenantBlockReason(tenant) === 'blocked') throw new ForbiddenException({ code: 'TENANT_INACTIVE', message: 'CRM отеля отключена' });
    const state = getTenantAccessState(tenant);
    if (state === 'blocked' || (state === 'read_only' && req.method !== 'GET')) throw new ForbiddenException({ code: 'TENANT_READ_ONLY', message: 'Онлайн-заявки временно не принимаются' });

    if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > 60_000 || key.lastUsedIp !== ip) {
      await this.keys.update({ id: key.id }, { lastUsedAt: new Date(), lastUsedIp: ip.slice(0, 64) });
    }
    const context: HotelSiteContext = { tenantId: key.tenantId, hotelId: key.hotelId, keyId: key.id, session: readSiteSession(req.headers['x-guest-session'], key.hotelId) };
    req.hotelSite = context;
    return true;
  }
}
