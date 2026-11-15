// src/audit-log/audit-settings.decorator.ts
import { SetMetadata } from '@nestjs/common';

export const AUDIT_SETTINGS_AREA = 'auditSettingsArea';

/**
 * Изменение настроек компании — попадает в журнал изменений (Настройки → Журнал) после успешного
 * ответа: кто, когда, какой раздел и какие поля. area — ключ раздела (перевод на фронте:
 * crm.settings.auditLog.areas.<area>); ':dict' — взять из параметра маршрута :dict.
 */
export const AuditSettings = (area: string) => SetMetadata(AUDIT_SETTINGS_AREA, area);
