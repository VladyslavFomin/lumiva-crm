import { Repository } from 'typeorm';
import type { IntegrationConnection } from '../integrations/integration-connection.entity';
import { pickDefaultKey } from './ai-keys.util';

export type TenantAiOverride = {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  provider?: 'openai' | 'anthropic';
  connectionId?: string;
  tenantId?: string;
};

/**
 * Свой ключ LLM тенанта (Интеграции → OpenAI / LLM) — та же логика, что
 * AiAssistantService.resolveTenantOpenAiOverride, но читает подключение напрямую из таблицы,
 * чтобы модули вне AiModule/IntegrationsModule (телефония) могли использовать BYOK без
 * циклического импорта модулей. Ключей может быть несколько — берётся основной (pickDefaultKey).
 */
export async function resolveTenantAiOverrideFromRepo(
  repo: Repository<IntegrationConnection>,
  tenantId: string,
): Promise<TenantAiOverride | undefined> {
  try {
    const rows = await repo.find({
      where: { tenantId, kind: 'third_party_link', isEnabled: true, isDeleted: false } as any,
      order: { createdAt: 'DESC' } as any,
    });
    const list: Array<{ id: string; cfg: Record<string, any> }> = [];
    for (const row of rows) {
      if (!row.configJson) continue;
      try {
        const cfg = JSON.parse(row.configJson);
        if (cfg?.catalogId === 'openai') list.push({ id: row.id, cfg });
      } catch {
        continue;
      }
    }
    const hit = pickDefaultKey(list);
    if (!hit) return undefined;
    return tenantAiOverrideFromConfig(tenantId, hit.id, hit.cfg);
  } catch {
    /* нет ключа тенанта — используем платформенный */
  }
  return undefined;
}

/** Конфиг подключения → override для AiOpenAiService (с id ключа для учёта расхода). */
export function tenantAiOverrideFromConfig(tenantId: string, connectionId: string, cfg: Record<string, any>): TenantAiOverride {
  return {
    apiKey: String(cfg.apiToken),
    baseUrl: cfg.webhookUrl ? String(cfg.webhookUrl) : undefined,
    model: cfg.model ? String(cfg.model) : undefined,
    provider: cfg.provider === 'anthropic' ? 'anthropic' : undefined,
    connectionId,
    tenantId,
  };
}
