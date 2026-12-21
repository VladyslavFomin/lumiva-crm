import type { TFunction } from 'i18next';
import { getActionLabel, getTriggerLabel } from './automationLabels';

export type AutomationLibItem = { id: string; label: string; icon: string; desc?: string };
export type AutomationLibGroup = { group: string; items: AutomationLibItem[] };

export function buildAutomationTriggerGroups(t: TFunction): AutomationLibGroup[] {
  return [
    {
      group: t('crm.automations.form.library.groups.leadsSales'),
      items: [
        { id: 'lead.created', label: getTriggerLabel('lead.created', t), icon: 'lead' },
        { id: 'lead.updated', label: getTriggerLabel('lead.updated', t), icon: 'lead' },
        { id: 'lead.status_changed', label: getTriggerLabel('lead.status_changed', t), icon: 'lead' },
        { id: 'lead.assigned', label: getTriggerLabel('lead.assigned', t), icon: 'user' },
        { id: 'sale.created', label: getTriggerLabel('sale.created', t), icon: 'sale' },
        { id: 'sale.updated', label: getTriggerLabel('sale.updated', t), icon: 'sale' },
        { id: 'sale.status_changed', label: getTriggerLabel('sale.status_changed', t), icon: 'sale' },
        {
          id: 'lead.stale',
          label: getTriggerLabel('lead.stale', t),
          icon: 'lead',
          desc: t('crm.automations.form.library.triggerDesc.stale'),
        },
        {
          id: 'sale.stale',
          label: getTriggerLabel('sale.stale', t),
          icon: 'sale',
          desc: t('crm.automations.form.library.triggerDesc.stale'),
        },
      ],
    },
    {
      group: t('crm.automations.form.library.groups.contactsCompanies'),
      items: [
        { id: 'contact.created', label: getTriggerLabel('contact.created', t), icon: 'contact' },
        { id: 'contact.updated', label: getTriggerLabel('contact.updated', t), icon: 'contact' },
        { id: 'company.created', label: getTriggerLabel('company.created', t), icon: 'globe' },
        { id: 'company.updated', label: getTriggerLabel('company.updated', t), icon: 'globe' },
      ],
    },
    {
      group: t('crm.automations.form.library.groups.projectsTasks'),
      items: [
        { id: 'project.created', label: getTriggerLabel('project.created', t), icon: 'custom' },
        { id: 'project.status_changed', label: getTriggerLabel('project.status_changed', t), icon: 'custom' },
        { id: 'task.created', label: getTriggerLabel('task.created', t), icon: 'task' },
        { id: 'task.updated', label: getTriggerLabel('task.updated', t), icon: 'task' },
        { id: 'task.status_changed', label: getTriggerLabel('task.status_changed', t), icon: 'task' },
      ],
    },
    {
      group: t('crm.automations.form.library.groups.messaging'),
      items: [
        { id: 'email.sent', label: getTriggerLabel('email.sent', t), icon: 'mail' },
        { id: 'email.received', label: getTriggerLabel('email.received', t), icon: 'mail' },
        { id: 'telegram.message_received', label: getTriggerLabel('telegram.message_received', t), icon: 'tg' },
        { id: 'note.created', label: getTriggerLabel('note.created', t), icon: 'note' },
      ],
    },
    {
      group: t('crm.automations.form.library.groups.timeApi'),
      items: [
        {
          id: 'scheduled',
          label: getTriggerLabel('scheduled', t),
          icon: 'clock',
          desc: t('crm.automations.form.library.triggerDesc.scheduled'),
        },
        { id: 'report.scheduled', label: getTriggerLabel('report.scheduled', t), icon: 'report' },
        {
          id: 'custom_object.record_created',
          label: getTriggerLabel('custom_object.record_created', t),
          icon: 'custom',
        },
        {
          id: 'custom_object.record_updated',
          label: getTriggerLabel('custom_object.record_updated', t),
          icon: 'custom',
        },
        {
          id: 'custom_object.status_changed',
          label: getTriggerLabel('custom_object.status_changed', t),
          icon: 'custom',
        },
        {
          id: 'shopify.payment_received',
          label: getTriggerLabel('shopify.payment_received', t),
          icon: 'sale',
        },
      ],
    },
    {
      group: t('crm.automations.form.library.groups.bookings'),
      items: [
        { id: 'booking.reservation_created', label: getTriggerLabel('booking.reservation_created', t), icon: 'calendar' },
        { id: 'booking.reservation_status_changed', label: getTriggerLabel('booking.reservation_status_changed', t), icon: 'calendar' },
        { id: 'booking.reservation_rescheduled', label: getTriggerLabel('booking.reservation_rescheduled', t), icon: 'calendar' },
        { id: 'booking.waitlist_entry_created', label: getTriggerLabel('booking.waitlist_entry_created', t), icon: 'user' },
      ],
    },
    {
      group: t('crm.automations.form.library.groups.hotels'),
      items: [
        { id: 'hotel.reservation_created', label: getTriggerLabel('hotel.reservation_created', t), icon: 'calendar' },
        { id: 'hotel.reservation_status_changed', label: getTriggerLabel('hotel.reservation_status_changed', t), icon: 'calendar' },
        { id: 'hotel.price_changed', label: getTriggerLabel('hotel.price_changed', t), icon: 'sale' },
        { id: 'hotel.stop_sale_set', label: getTriggerLabel('hotel.stop_sale_set', t), icon: 'bell' },
        { id: 'hotel.low_availability', label: getTriggerLabel('hotel.low_availability', t), icon: 'bell' },
      ],
    },
    {
      group: t('crm.automations.form.library.groups.hotelGuest'),
      items: [
        { id: 'hotel.guest_before_arrival', label: getTriggerLabel('hotel.guest_before_arrival', t), icon: 'calendar' },
        { id: 'hotel.guest_arrival_day', label: getTriggerLabel('hotel.guest_arrival_day', t), icon: 'calendar' },
        { id: 'hotel.guest_in_stay', label: getTriggerLabel('hotel.guest_in_stay', t), icon: 'calendar' },
        { id: 'hotel.guest_after_departure', label: getTriggerLabel('hotel.guest_after_departure', t), icon: 'calendar' },
        { id: 'hotel.deposit_due', label: getTriggerLabel('hotel.deposit_due', t), icon: 'sale' },
        { id: 'hotel.payment_received', label: getTriggerLabel('hotel.payment_received', t), icon: 'sale' },
        { id: 'hotel.guest_feedback', label: getTriggerLabel('hotel.guest_feedback', t), icon: 'user' },
        { id: 'hotel.guest_feedback_negative', label: getTriggerLabel('hotel.guest_feedback_negative', t), icon: 'bell' },
        { id: 'hotel.loyalty_joined', label: getTriggerLabel('hotel.loyalty_joined', t), icon: 'user' },
        { id: 'hotel.loyalty_tier_up', label: getTriggerLabel('hotel.loyalty_tier_up', t), icon: 'sale' },
        { id: 'hotel.loyalty_points_earned', label: getTriggerLabel('hotel.loyalty_points_earned', t), icon: 'sale' },
        { id: 'hotel.loyalty_points_expiring', label: getTriggerLabel('hotel.loyalty_points_expiring', t), icon: 'bell' },
        { id: 'hotel.to_booking_received', label: getTriggerLabel('hotel.to_booking_received', t), icon: 'calendar' },
        { id: 'hotel.to_booking_cancelled', label: getTriggerLabel('hotel.to_booking_cancelled', t), icon: 'bell' },
        { id: 'hotel.to_connection_error', label: getTriggerLabel('hotel.to_connection_error', t), icon: 'bell' },
        { id: 'hotel.stock_low', label: getTriggerLabel('hotel.stock_low', t), icon: 'bell' },
      ],
    },
    {
      group: t('crm.automations.form.library.groups.reviews'),
      items: [
        { id: 'review.created', label: getTriggerLabel('review.created', t), icon: 'bell' },
        { id: 'review.negative', label: getTriggerLabel('review.negative', t), icon: 'bell' },
        { id: 'review.no_reply', label: getTriggerLabel('review.no_reply', t), icon: 'bell' },
        { id: 'review.rating_lowered', label: getTriggerLabel('review.rating_lowered', t), icon: 'bell' },
        { id: 'review.replied', label: getTriggerLabel('review.replied', t), icon: 'user' },
        { id: 'review.topic_spike', label: getTriggerLabel('review.topic_spike', t), icon: 'bell' },
        { id: 'review.rating_drop', label: getTriggerLabel('review.rating_drop', t), icon: 'sale' },
      ],
    },
    {
      group: t('crm.automations.form.library.groups.products'),
      items: [
        { id: 'product.price_changed', label: getTriggerLabel('product.price_changed', t), icon: 'sale' },
        { id: 'product.status_changed', label: getTriggerLabel('product.status_changed', t), icon: 'custom' },
        { id: 'product.stock_low', label: getTriggerLabel('product.stock_low', t), icon: 'bell' },
      ],
    },
    {
      group: t('crm.automations.form.library.groups.helpdesk'),
      items: [
        { id: 'helpdesk.ticket_created', label: getTriggerLabel('helpdesk.ticket_created', t), icon: 'bell' },
        { id: 'helpdesk.message_received', label: getTriggerLabel('helpdesk.message_received', t), icon: 'bell' },
      ],
    },
    {
      group: t('crm.automations.form.library.groups.aiOffice'),
      items: [
        { id: 'ai_office.task_done', label: getTriggerLabel('ai_office.task_done', t), icon: 'task', desc: t('crm.automations.form.library.triggerDesc.aiOffice') },
        { id: 'ai_office.task_failed', label: getTriggerLabel('ai_office.task_failed', t), icon: 'bell' },
        { id: 'ai_office.task_rejected', label: getTriggerLabel('ai_office.task_rejected', t), icon: 'bell' },
        { id: 'ai_office.approval_needed', label: getTriggerLabel('ai_office.approval_needed', t), icon: 'user' },
        { id: 'ai_office.help_needed', label: getTriggerLabel('ai_office.help_needed', t), icon: 'bell' },
        { id: 'ai_office.budget_exhausted', label: getTriggerLabel('ai_office.budget_exhausted', t), icon: 'sale' },
      ],
    },
    {
      group: t('crm.sequences.automation.group'),
      items: [
        { id: 'sequence.replied', label: getTriggerLabel('sequence.replied', t), icon: 'mail', desc: t('crm.sequences.automation.repliedDesc') },
        { id: 'sequence.completed', label: getTriggerLabel('sequence.completed', t), icon: 'clock', desc: t('crm.sequences.automation.completedDesc') },
      ],
    },
  ];
}

export function buildAutomationActionGroups(t: TFunction): AutomationLibGroup[] {
  return [
    {
      group: t('crm.automations.form.library.groups.notifications'),
      items: [
        {
          id: 'send_email',
          label: getActionLabel('send_email', t),
          icon: 'mail',
          desc: t('crm.automations.form.library.actionDesc.send_email'),
        },
        { id: 'send_telegram', label: getActionLabel('send_telegram', t), icon: 'tg' },
        { id: 'send_slack', label: getActionLabel('send_slack', t), icon: 'slack' },
        { id: 'send_teams', label: getActionLabel('send_teams', t), icon: 'teams' },
        { id: 'send_whatsapp', label: getActionLabel('send_whatsapp', t), icon: 'whatsapp' },
        { id: 'send_sms', label: getActionLabel('send_sms', t), icon: 'phone' },
        { id: 'send_notification', label: getActionLabel('send_notification', t), icon: 'bell' },
      ],
    },
    {
      group: t('crm.automations.form.library.groups.crmObjects'),
      items: [
        { id: 'create_task', label: getActionLabel('create_task', t), icon: 'task' },
        { id: 'create_note', label: getActionLabel('create_note', t), icon: 'note' },
        { id: 'change_status', label: getActionLabel('change_status', t), icon: 'update' },
        { id: 'update_field', label: getActionLabel('update_field', t), icon: 'update' },
        { id: 'add_tag', label: getActionLabel('add_tag', t), icon: 'tag' },
        { id: 'remove_tag', label: getActionLabel('remove_tag', t), icon: 'tag' },
        { id: 'assign_user', label: getActionLabel('assign_user', t), icon: 'user' },
        { id: 'assign_task', label: getActionLabel('assign_task', t), icon: 'task' },
        {
          id: 'create_custom_object_record',
          label: getActionLabel('create_custom_object_record', t),
          icon: 'custom',
        },
      ],
    },
    {
      // «Связки» модулей: запись из записи (без дублей); готовые наборы — Настройки → «Настройка CRM» → Связки
      group: t('crm.automations.form.library.groups.links'),
      items: [
        { id: 'create_deal', label: getActionLabel('create_deal', t), icon: 'sale' },
        { id: 'create_project', label: getActionLabel('create_project', t), icon: 'task' },
        { id: 'create_sale', label: getActionLabel('create_sale', t), icon: 'sale' },
        { id: 'create_media_folder', label: getActionLabel('create_media_folder', t), icon: 'export' },
      ],
    },
    {
      group: t('crm.sequences.automation.group'),
      items: [
        { id: 'enroll_in_sequence', label: getActionLabel('enroll_in_sequence', t), icon: 'mail', desc: t('crm.sequences.automation.enrollDesc') },
        { id: 'stop_sequence', label: getActionLabel('stop_sequence', t), icon: 'update' },
      ],
    },
    {
      group: t('crm.automations.form.library.groups.aiOffice'),
      items: [
        {
          id: 'ai_office_task',
          label: getActionLabel('ai_office_task', t),
          icon: 'task',
          desc: t('crm.automations.form.library.actionDesc.ai_office_task'),
        },
      ],
    },
    {
      group: t('crm.automations.form.library.groups.reportsExport'),
      items: [
        { id: 'send_report', label: getActionLabel('send_report', t), icon: 'report' },
        { id: 'send_data_export', label: getActionLabel('send_data_export', t), icon: 'export' },
      ],
    },
    {
      group: t('crm.automations.form.library.groups.integrations'),
      items: [
        { id: 'trigger_webhook', label: getActionLabel('trigger_webhook', t), icon: 'webhook' },
        { id: 'send_mailchimp', label: getActionLabel('send_mailchimp', t), icon: 'mail' },
        { id: 'send_mailchimp_campaign', label: getActionLabel('send_mailchimp_campaign', t), icon: 'mail' },
        { id: 'send_zapier', label: getActionLabel('send_zapier', t), icon: 'zapier' },
        { id: 'send_bitrix', label: getActionLabel('send_bitrix', t), icon: 'api' },
        { id: 'send_amocrm', label: getActionLabel('send_amocrm', t), icon: 'api' },
        { id: 'send_hubspot', label: getActionLabel('send_hubspot', t), icon: 'api' },
        { id: 'send_google_ads', label: getActionLabel('send_google_ads', t), icon: 'globe' },
        { id: 'send_meta_ads', label: getActionLabel('send_meta_ads', t), icon: 'globe' },
        { id: 'send_google_calendar', label: getActionLabel('send_google_calendar', t), icon: 'calendar' },
        { id: 'send_outlook_calendar', label: getActionLabel('send_outlook_calendar', t), icon: 'calendar' },
        { id: 'create_jira_issue', label: getActionLabel('create_jira_issue', t), icon: 'api' },
      ],
    },
  ];
}
