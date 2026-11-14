// backend/src/common/company-settings-access.ts
// Кто меняет настройки компании (Настройки → Компания, «Настройка CRM», справочники статусов,
// меток, валют, причин проигрыша): владелец всегда, остальные — только с правом
// «Менять настройки компании» ('company_settings'), которое выдаёт владелец (в матрице ролей или
// индивидуально). Значений по умолчанию у права нет — без явной выдачи у сотрудника его нет.
import { ForbiddenException } from '@nestjs/common';
import type { RbacService } from '../rbac/rbac.service';
import type { StaffRole } from '../staff/staff-user.entity';

export interface CompanySettingsActor {
  tenantId: string;
  role?: string | null;
  staffUserId?: string | null;
}

export async function canEditCompanySettings(rbac: RbacService, actor: CompanySettingsActor | null | undefined): Promise<boolean> {
  if (!actor?.tenantId) return false;
  const role = (actor.role || '').toLowerCase();
  if (role === 'owner') return true;
  if (!actor.staffUserId) return false;
  return rbac.canForUser(actor.tenantId, actor.staffUserId, (role || 'viewer') as StaffRole, 'company_settings');
}

export async function assertCanEditCompanySettings(rbac: RbacService, actor: CompanySettingsActor | null | undefined): Promise<void> {
  if (!(await canEditCompanySettings(rbac, actor))) {
    throw new ForbiddenException('Менять настройки компании может владелец или сотрудник с правом «Менять настройки компании»');
  }
}
