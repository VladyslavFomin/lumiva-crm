import { CallHandler, ExecutionContext, ForbiddenException, Injectable, NestInterceptor } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { Observable } from 'rxjs';
import { getTenantAccessState } from './tenant-status.util';

/** Куда можно писать и без оплаты: оплатить, войти/выйти, профиль и выгрузка данных, заявка в поддержку. */
const WRITE_ALLOWED = [
  '/v1/billing',
  '/v1/auth',
  '/v1/account',
  '/v1/module-requests',
  '/v1/notifications',
  '/v1/users/me',
  '/v1/profile',
  '/v1/staff-auth',
  '/v1/oauth', // подключение Claude: в этом режиме он тоже только читает
];

/**
 * Режим «только чтение» на сервере (финмодель 2026-11-22: триал кончился без оплаты или прошла 7-дневная
 * отсрочка → данные видны, изменения закрыты до оплаты, ничего не удаляем). Раньше просрочка закрывала
 * только экран (размытие на фронте), а API и ИИ продолжали работать.
 * Работает после auth-guard'ов: смотрит req.user.tenantId; запросы без пользователя (вебхуки, формы сайта) не трогает.
 */
@Injectable()
export class TenantReadOnlyInterceptor implements NestInterceptor {
  private cache = new Map<string, { at: number; ro: boolean }>();

  constructor(private readonly ds: DataSource) {}

  private async isReadOnly(tenantId: string): Promise<boolean> {
    const hit = this.cache.get(tenantId);
    if (hit && Date.now() - hit.at < 30_000) return hit.ro;
    const [t] = await this.ds
      .query(`SELECT status, plan, "activeUntil", trial_ends_at AS "trialEndsAt" FROM tenants WHERE id = $1`, [tenantId])
      .catch(() => [] as any[]);
    const ro = t ? getTenantAccessState(t) === 'read_only' : false;
    if (this.cache.size > 5000) this.cache.clear();
    this.cache.set(tenantId, { at: Date.now(), ro });
    return ro;
  }

  async intercept(ctx: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    if (ctx.getType() !== 'http') return next.handle();
    const req = ctx.switchToHttp().getRequest();
    const method = String(req.method || 'GET').toUpperCase();
    const tenantId: string | undefined = req.user?.tenantId;
    if (!tenantId || method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next.handle();
    const path = String(req.originalUrl || req.url || '').split('?')[0];
    if (WRITE_ALLOWED.some((p) => path === p || path.startsWith(`${p}/`))) return next.handle();
    // ИИ-чат и поиск отправляются POST-ом, но ИИ и так закрыт в квоте; остальные POST-«чтения» тоже закрыты — это осознанно
    if (await this.isReadOnly(tenantId)) {
      throw new ForbiddenException({
        code: 'TENANT_READ_ONLY',
        message: 'Оплаченный период закончился — CRM работает только на просмотр. Оплатите тариф в разделе «Тарифы».',
      });
    }
    return next.handle();
  }
}
