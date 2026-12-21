import type { TFunction } from 'i18next';

const TRIGGER_EVENT_TO_FORM: Record<string, string> = {
  'contact.created': 'CONTACT_CREATED',
  'contact.updated': 'CONTACT_UPDATED',
  'company.created': 'COMPANY_CREATED',
  'company.updated': 'COMPANY_UPDATED',
  'lead.created': 'LEAD_CREATED',
  'lead.updated': 'LEAD_UPDATED',
  'lead.status_changed': 'LEAD_STATUS_CHANGED',
  'lead.assigned': 'LEAD_ASSIGNED',
  'sale.created': 'SALE_CREATED',
  'sale.updated': 'SALE_UPDATED',
  'sale.status_changed': 'SALE_STATUS_CHANGED',
  'project.created': 'PROJECT_CREATED',
  'project.status_changed': 'PROJECT_STATUS_CHANGED',
  'task.created': 'TASK_CREATED',
  'task.updated': 'TASK_UPDATED',
  'task.status_changed': 'TASK_STATUS_CHANGED',
  'report.scheduled': 'REPORT_SCHEDULED',
  'email.sent': 'EMAIL_SENT',
  'email.received': 'EMAIL_RECEIVED',
  'telegram.message_received': 'TELEGRAM_MESSAGE_RECEIVED',
  'whatsapp.message_received': 'WHATSAPP_MESSAGE_RECEIVED',
  'note.created': 'NOTE_CREATED',
  scheduled: 'SCHEDULED',
  'custom_object.record_created': 'CUSTOM_OBJECT_RECORD_CREATED',
  'custom_object.record_updated': 'CUSTOM_OBJECT_RECORD_UPDATED',
  'custom_object.status_changed': 'CUSTOM_OBJECT_STATUS_CHANGED',
  'shopify.payment_received': 'SHOPIFY_PAYMENT_RECEIVED',
  'booking.reservation_created': 'BOOKING_RESERVATION_CREATED',
  'booking.reservation_status_changed': 'BOOKING_RESERVATION_STATUS_CHANGED',
  'booking.reservation_rescheduled': 'BOOKING_RESERVATION_RESCHEDULED',
  'booking.waitlist_entry_created': 'BOOKING_WAITLIST_ENTRY_CREATED',
  'hotel.reservation_created': 'HOTEL_RESERVATION_CREATED',
  'hotel.reservation_status_changed': 'HOTEL_RESERVATION_STATUS_CHANGED',
  'hotel.price_changed': 'HOTEL_PRICE_CHANGED',
  'hotel.stop_sale_set': 'HOTEL_STOP_SALE_SET',
  'hotel.low_availability': 'HOTEL_LOW_AVAILABILITY',
  'hotel.guest_before_arrival': 'HOTEL_GUEST_BEFORE_ARRIVAL',
  'hotel.guest_arrival_day': 'HOTEL_GUEST_ARRIVAL_DAY',
  'hotel.guest_in_stay': 'HOTEL_GUEST_IN_STAY',
  'hotel.guest_after_departure': 'HOTEL_GUEST_AFTER_DEPARTURE',
  'hotel.deposit_due': 'HOTEL_DEPOSIT_DUE',
  'hotel.payment_received': 'HOTEL_PAYMENT_RECEIVED',
  'hotel.guest_feedback': 'HOTEL_GUEST_FEEDBACK',
  'hotel.guest_feedback_negative': 'HOTEL_GUEST_FEEDBACK_NEGATIVE',
  'hotel.loyalty_joined': 'HOTEL_LOYALTY_JOINED',
  'hotel.loyalty_tier_up': 'HOTEL_LOYALTY_TIER_UP',
  'hotel.loyalty_points_earned': 'HOTEL_LOYALTY_POINTS_EARNED',
  'hotel.loyalty_points_expiring': 'HOTEL_LOYALTY_POINTS_EXPIRING',
  'hotel.to_booking_received': 'HOTEL_TO_BOOKING_RECEIVED',
  'hotel.to_booking_cancelled': 'HOTEL_TO_BOOKING_CANCELLED',
  'hotel.to_connection_error': 'HOTEL_TO_CONNECTION_ERROR',
  'hotel.stock_low': 'HOTEL_STOCK_LOW',
  'review.created': 'REVIEW_CREATED',
  'review.negative': 'REVIEW_NEGATIVE',
  'review.no_reply': 'REVIEW_NO_REPLY',
  'review.rating_lowered': 'REVIEW_RATING_LOWERED',
  'review.replied': 'REVIEW_REPLIED',
  'review.topic_spike': 'REVIEW_TOPIC_SPIKE',
  'review.rating_drop': 'REVIEW_RATING_DROP',
  'product.price_changed': 'PRODUCT_PRICE_CHANGED',
  'product.status_changed': 'PRODUCT_STATUS_CHANGED',
  'product.stock_low': 'PRODUCT_STOCK_LOW',
  'helpdesk.ticket_created': 'HELPDESK_TICKET_CREATED',
  'helpdesk.message_received': 'HELPDESK_MESSAGE_RECEIVED',
  'lead.stale': 'LEAD_STALE',
  'sale.stale': 'SALE_STALE',
  'ai_office.task_done': 'AI_OFFICE_TASK_DONE',
  'ai_office.task_failed': 'AI_OFFICE_TASK_FAILED',
  'ai_office.task_rejected': 'AI_OFFICE_TASK_REJECTED',
  'ai_office.approval_needed': 'AI_OFFICE_APPROVAL_NEEDED',
  'ai_office.help_needed': 'AI_OFFICE_HELP_NEEDED',
  'ai_office.budget_exhausted': 'AI_OFFICE_BUDGET_EXHAUSTED',
  'sequence.replied': 'SEQUENCE_REPLIED',
  'sequence.completed': 'SEQUENCE_COMPLETED',
};

export const getTriggerLabel = (event: string, t: TFunction): string => {
  const formKey = TRIGGER_EVENT_TO_FORM[event];
  if (formKey) {
    const k = `crm.automations.form.triggers.${formKey}`;
    const label = t(k);
    if (label && label !== k) return label;
  }
  return event;
};

export const getActionLabel = (type: string, t: TFunction): string => {
  const k = `crm.automations.form.actionTypes.${type}`;
  const fromForm = t(k);
  if (fromForm && fromForm !== k) return fromForm;
  const legacy = `crm.automations.labels.actions.${type}`;
  const fromLegacy = t(legacy);
  if (fromLegacy && fromLegacy !== legacy) return fromLegacy;
  return type;
};
