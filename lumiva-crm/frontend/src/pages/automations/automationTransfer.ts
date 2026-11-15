import type { Automation, CreateAutomationDto } from '../../api/automations';

/** Формат файла переноса сценариев между компаниями / резервной копии. */
export const AUTOMATION_FILE_FORMAT = 'lumiva.automations';
export const AUTOMATION_FILE_VERSION = 1;

/** Поля, которые переносятся. Счётчики, ошибки, id и даты — нет: это история конкретной компании. */
export function toTransferItem(a: Automation): CreateAutomationDto {
  return {
    name: a.name,
    description: a.description ?? undefined,
    triggerEvent: a.triggerEvent,
    conditions: a.conditions ?? undefined,
    actions: a.actions,
    isActive: a.isActive,
    maxExecutions: a.maxExecutions ?? undefined,
    cooldownSeconds: a.cooldownSeconds ?? undefined,
    meta: (a.meta as Record<string, any> | null | undefined) ?? undefined,
  };
}

export function downloadAutomations(list: Automation[], fileBase: string) {
  const payload = {
    format: AUTOMATION_FILE_FORMAT,
    version: AUTOMATION_FILE_VERSION,
    exportedAt: new Date().toISOString(),
    automations: list.map(toTransferItem),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safe = fileBase.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80) || 'automations';
  a.download = `${safe}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export class AutomationFileError extends Error {}

/**
 * Разбирает файл: наш формат { format, automations: [...] }, массив сценариев или один сценарий.
 * Возвращает DTO для создания; импортированные сценарии всегда выключены —
 * в них могут быть id сотрудников/шаблонов/этапов другой компании, владелец должен проверить.
 */
export function parseAutomationFile(text: string): CreateAutomationDto[] {
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new AutomationFileError('notJson');
  }
  const raw: any[] = Array.isArray(data)
    ? data
    : Array.isArray(data?.automations)
      ? data.automations
      : data && typeof data === 'object'
        ? [data]
        : [];
  const items = raw.filter(
    (x) =>
      x &&
      typeof x === 'object' &&
      typeof x.name === 'string' &&
      x.name.trim() &&
      typeof x.triggerEvent === 'string' &&
      Array.isArray(x.actions),
  );
  if (!items.length) throw new AutomationFileError('empty');
  return items.map((x) => ({
    name: String(x.name).trim().slice(0, 255),
    description: typeof x.description === 'string' ? x.description : undefined,
    triggerEvent: x.triggerEvent,
    conditions: Array.isArray(x.conditions) ? x.conditions : undefined,
    actions: x.actions,
    isActive: false,
    maxExecutions: Number.isInteger(x.maxExecutions) && x.maxExecutions >= 0 ? x.maxExecutions : undefined,
    cooldownSeconds: Number.isInteger(x.cooldownSeconds) && x.cooldownSeconds >= 0 ? x.cooldownSeconds : undefined,
    meta: x.meta && typeof x.meta === 'object' && !Array.isArray(x.meta) ? x.meta : undefined,
  }));
}
