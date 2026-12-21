// src/api/automations.ts
import { api } from './client';

export type TriggerEvent =
  | 'contact.created'
  | 'contact.updated'
  | 'contact.tag_added'
  | 'company.created'
  | 'company.updated'
  | 'lead.created'
  | 'lead.updated'
  | 'lead.status_changed'
  | 'lead.assigned'
  | 'sale.created'
  | 'sale.updated'
  | 'sale.status_changed'
  | 'project.created'
  | 'project.status_changed'
  | 'task.created'
  | 'task.updated'
  | 'task.status_changed'
  | 'report.scheduled'
  | 'scheduled'
  | 'email.received'
  | 'email.sent'
  | 'telegram.message_received'
  | 'note.created'
  | 'custom_object.record_created'
  | 'custom_object.record_updated'
  | 'custom_object.status_changed'
  | 'shopify.payment_received'
  | 'booking.reservation_created'
  | 'booking.reservation_status_changed'
  | 'booking.reservation_rescheduled'
  | 'booking.waitlist_entry_created'
  | 'hotel.reservation_created'
  | 'hotel.reservation_status_changed'
  | 'hotel.price_changed'
  | 'hotel.stop_sale_set'
  | 'hotel.low_availability'
  | 'hotel.guest_before_arrival'
  | 'hotel.guest_arrival_day'
  | 'hotel.guest_in_stay'
  | 'hotel.guest_after_departure'
  | 'hotel.deposit_due'
  | 'hotel.payment_received'
  | 'hotel.guest_feedback'
  | 'hotel.guest_feedback_negative'
  | 'hotel.loyalty_joined'
  | 'hotel.loyalty_tier_up'
  | 'hotel.loyalty_points_earned'
  | 'hotel.loyalty_points_expiring'
  | 'hotel.to_booking_received'
  | 'hotel.to_booking_cancelled'
  | 'hotel.to_connection_error'
  | 'hotel.stock_low'
  | 'review.created'
  | 'review.negative'
  | 'review.no_reply'
  | 'review.rating_lowered'
  | 'review.replied'
  | 'review.topic_spike'
  | 'review.rating_drop'
  | 'product.price_changed'
  | 'product.status_changed'
  | 'product.stock_low'
  | 'helpdesk.ticket_created'
  | 'helpdesk.message_received'
  | 'lead.stale'
  | 'sale.stale'
  | 'ai_office.task_done'
  | 'ai_office.task_failed'
  | 'ai_office.task_rejected'
  | 'ai_office.approval_needed'
  | 'ai_office.help_needed'
  | 'ai_office.budget_exhausted'
  | 'sequence.replied'
  | 'sequence.completed';

export type ActionType =
  | 'create_task'
  | 'assign_task'
  | 'send_email'
  | 'send_telegram'
  | 'send_slack'
  | 'send_teams'
  | 'send_mailchimp'
  | 'send_mailchimp_campaign'
  | 'send_zapier'
  | 'send_whatsapp'
  | 'send_sms'
  | 'send_google_calendar'
  | 'send_outlook_calendar'
  | 'send_bitrix'
  | 'send_amocrm'
  | 'send_hubspot'
  | 'send_google_ads'
  | 'send_meta_ads'
  | 'send_notification'
  | 'update_field'
  | 'add_tag'
  | 'remove_tag'
  | 'change_status'
  | 'assign_user'
  | 'trigger_webhook'
  | 'create_note'
  | 'send_report'
  | 'send_data_export'
  | 'create_custom_object_record'
  | 'create_jira_issue'
  | 'ai_office_task'
  | 'create_deal'
  | 'create_project'
  | 'create_sale'
  | 'create_media_folder'
  | 'enroll_in_sequence'
  | 'stop_sequence';

export interface Condition {
  field: string;
  operator:
    | 'equals'
    | 'not_equals'
    | 'contains'
    | 'not_contains'
    | 'greater_than'
    | 'less_than'
    | 'greater_or_equal'
    | 'less_or_equal'
    | 'is_empty'
    | 'is_not_empty'
    | 'starts_with'
    | 'ends_with';
  value?: any;
}

export interface Action {
  type: ActionType;
  config: Record<string, any>;
}

export interface Automation {
  id: string;
  tenantId: string;
  name: string;
  description: string | null;
  triggerEvent: TriggerEvent;
  conditions: Condition[] | null;
  actions: Action[];
  isActive: boolean;
  executionCount: number;
  errorCount: number;
  lastExecutedAt: string | null;
  lastError: string | null;
  maxExecutions: number | null;
  cooldownSeconds: number | null;
  meta?: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationExecution {
  id: string;
  tenantId: string;
  automationId: string;
  triggerEvent: TriggerEvent;
  triggerData: any;
  entityType: string | null;
  entityId: string | null;
  status: 'pending' | 'success' | 'error' | 'skipped' | 'paused_delay' | 'paused_approval' | 'rejected';
  errorMessage: string | null;
  executionResult: any | null;
  actionsExecuted: number;
  pausedAtStep?: number | null;
  resumeAt?: string | null;
  ctxSnapshot?: any | null;
  approvalDecidedBy?: string | null;
  approvalDecidedAt?: string | null;
  approvalNote?: string | null;
  createdAt: string;
  automation?: Pick<Automation, 'id' | 'name'>;
}

export interface AutomationUsageStats {
  periodDays: number;
  since: string;
  executions: {
    total: number;
    success: number;
    error: number;
    pending: number;
    skipped: number;
  };
  byTrigger: Array<{ triggerEvent: string; count: number }>;
  topAutomations: Array<{ automationId: string; name: string; runs: number }>;
  automations: { total: number; active: number };
}

export interface CreateAutomationDto {
  name: string;
  description?: string;
  triggerEvent: TriggerEvent;
  conditions?: Condition[];
  actions: Action[];
  isActive?: boolean;
  maxExecutions?: number;
  cooldownSeconds?: number;
  meta?: Record<string, unknown>;
}

export interface UpdateAutomationDto extends Partial<CreateAutomationDto> {}

export async function fetchAutomations(isActive?: boolean): Promise<Automation[]> {
  const res = await api.get<Automation[]>('/automations', {
    params: isActive !== undefined ? { isActive } : {},
  });
  return res;
}

export async function fetchAutomation(id: string): Promise<Automation> {
  const res = await api.get<Automation>(`/automations/${id}`);
  return res;
}

export async function createAutomation(dto: CreateAutomationDto): Promise<Automation> {
  const res = await api.post<Automation>('/automations', dto);
  return res;
}

export async function updateAutomation(
  id: string,
  dto: UpdateAutomationDto,
): Promise<Automation> {
  const res = await api.patch<Automation>(`/automations/${id}`, dto);
  return res;
}

export async function deleteAutomation(id: string): Promise<void> {
  await api.delete(`/automations/${id}`);
}

export interface RunAutomationNowResult {
  success: boolean;
  errorMessage?: string | null;
}

export type RunAutomationNowBody = {
  rangePreset?: 'last_7_days' | 'last_30_days' | 'this_month' | 'yesterday' | 'custom';
  dateFrom?: string;
  dateTo?: string;
};

export async function runAutomationNow(
  id: string,
  body?: RunAutomationNowBody,
): Promise<RunAutomationNowResult> {
  return api.post<RunAutomationNowResult>(`/automations/${id}/run-now`, body ?? {});
}

export async function fetchAutomationExecutions(
  automationId?: string,
  limit?: number,
  status?: string,
): Promise<AutomationExecution[]> {
  if (automationId) {
    return api.get<AutomationExecution[]>(`/automations/${automationId}/executions`, {
      params: { limit, status },
    });
  }
  return api.get<AutomationExecution[]>('/automations/executions', {
    params: { limit, status },
  });
}

export async function fetchPendingApprovals(): Promise<AutomationExecution[]> {
  return api.get<AutomationExecution[]>('/automations/executions/pending-approvals');
}

export async function approveExecution(id: string, note?: string): Promise<AutomationExecution> {
  return api.post<AutomationExecution>(`/automations/executions/${id}/approve`, { note });
}

export async function rejectExecution(id: string, note?: string): Promise<AutomationExecution> {
  return api.post<AutomationExecution>(`/automations/executions/${id}/reject`, { note });
}

export async function fetchAutomationUsageStats(
  days?: number,
): Promise<AutomationUsageStats> {
  return api.get<AutomationUsageStats>('/automations/usage', {
    params: days !== undefined ? { days } : {},
  });
}

/* ===== «Связки» (Настройки → «Настройка CRM» → Связки) ===== */

export interface LinkPresetState {
  key: string;
  /** Нужен включённый модуль: сделки или Медиа. */
  needs: 'deals' | 'media' | null;
  enabled: boolean;
  /** Автоматизация, которую создала связка (можно донастроить в «Автоматизациях»). */
  automationId: string | null;
  lastError: string | null;
  /** Только у «лид выигран → сделка»: воронка новой сделки (null — основная). */
  pipelineId?: string | null;
}

export const fetchLinkPresets = () => api.get<LinkPresetState[]>('/automations/link-presets');
export const setLinkPreset = (key: string, enabled: boolean, opts: { pipelineId?: string | null } = {}) =>
  api.put<LinkPresetState>(`/automations/link-presets/${encodeURIComponent(key)}`, { enabled, ...opts });
