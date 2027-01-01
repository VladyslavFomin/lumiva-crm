import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from '../tenants/tenant.entity';
import { MCP_PATH, publicBase } from './mcp-oauth.util';

/** Адрес, на котором открыта CRM: общий (tenantId = null) или свой домен компании. */
export interface McpHost {
  base: string;
  tenantId: string | null;
}

const TTL_MS = 60_000;

/**
 * CRM работает и на общем адресе, и на доменах клиентов. Claude сверяет адреса в метаданных OAuth с тем,
 * который ввёл пользователь, поэтому каждый домен отвечает за себя. Верим только доменам со статусом active:
 * заголовок Host присылает клиент.
 */
@Injectable()
export class McpHostsService {
  private readonly cache = new Map<
    string,
    { at: number; tenantId: string | null }
  >();

  constructor(
    @InjectRepository(Tenant) private readonly tenants: Repository<Tenant>,
  ) {}

  /** Незнакомый Host → общий адрес. */
  async byHost(host: string | undefined): Promise<McpHost> {
    return (await this.find(host ?? '')) ?? this.main();
  }

  /** resource из запроса OAuth → адрес; null — это не наш MCP. */
  async byResource(resource: string): Promise<McpHost | null> {
    try {
      const u = new URL(resource);
      const found = await this.find(u.host);
      return found &&
        resource.replace(/\/+$/, '') === `${found.base}${MCP_PATH}`
        ? found
        : null;
    } catch {
      return null;
    }
  }

  private main(): McpHost {
    return { base: publicBase(), tenantId: null };
  }

  private async find(raw: string): Promise<McpHost | null> {
    const host = raw.trim().toLowerCase();
    if (host === new URL(publicBase()).host) return this.main();
    if (!/^[a-z0-9.-]{3,253}$/.test(host)) return null;

    let hit = this.cache.get(host);
    if (!hit || Date.now() - hit.at > TTL_MS) {
      const tenant = await this.tenants.findOne({
        where: { customDomain: host, customDomainStatus: 'active' },
        select: ['id'],
      });
      hit = { at: Date.now(), tenantId: tenant?.id ?? null };
      if (this.cache.size > 1000) this.cache.clear();
      this.cache.set(host, hit);
    }
    return hit.tenantId
      ? { base: `https://${host}`, tenantId: hit.tenantId }
      : null;
  }
}
