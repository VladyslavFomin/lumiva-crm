// src/automations/automation.entity.ts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import { Tenant } from '../tenants/tenant.entity';

/**
 * Rule-based автоматизации
 * IF/THEN логика для различных событий
 */

export enum TriggerEvent {
  // Контакты
  CONTACT_CREATED = 'contact.created',
  CONTACT_UPDATED = 'contact.updated',
  CONTACT_TAG_ADDED = 'contact.tag_added',
  
  // Компании
  COMPANY_CREATED = 'company.created',
  COMPANY_UPDATED = 'company.updated',
  
  // Лиды
  LEAD_CREATED = 'lead.created',
  LEAD_UPDATED = 'lead.updated',
  LEAD_STATUS_CHANGED = 'lead.status_changed',
  LEAD_ASSIGNED = 'lead.assigned',
  
  // Сделки
  SALE_CREATED = 'sale.created',
  SALE_UPDATED = 'sale.updated',
  SALE_STATUS_CHANGED = 'sale.status_changed',
  
  // Проекты
  PROJECT_CREATED = 'project.created',
  PROJECT_STATUS_CHANGED = 'project.status_changed',

  // Задачи
  TASK_CREATED = 'task.created',
  TASK_UPDATED = 'task.updated',
  TASK_STATUS_CHANGED = 'task.status_changed',
  
  // Email
  EMAIL_RECEIVED = 'email.received',
  EMAIL_SENT = 'email.sent',
  
  // Telegram
  TELEGRAM_MESSAGE_RECEIVED = 'telegram.message_received',

  // WhatsApp (Cloud API, входящее от клиента)
  WHATSAPP_MESSAGE_RECEIVED = 'whatsapp.message_received',
  
  // Заметки
  NOTE_CREATED = 'note.created',

  // Отчёты по расписанию
  REPORT_SCHEDULED = 'report.scheduled',

  /** Действия по расписанию (расписание в meta.schedule, как у отчётов) */
  SCHEDULED = 'scheduled',

  // Custom objects (no-code tables)
  CUSTOM_OBJECT_RECORD_CREATED = 'custom_object.record_created',
  CUSTOM_OBJECT_RECORD_UPDATED = 'custom_object.record_updated',
  CUSTOM_OBJECT_STATUS_CHANGED = 'custom_object.status_changed',

  // Shopify
  SHOPIFY_PAYMENT_RECEIVED = 'shopify.payment_received',

  // Бронирования (Booking)
  BOOKING_RESERVATION_CREATED = 'booking.reservation_created',
  BOOKING_RESERVATION_STATUS_CHANGED = 'booking.reservation_status_changed',
  BOOKING_RESERVATION_RESCHEDULED = 'booking.reservation_rescheduled',
  BOOKING_WAITLIST_ENTRY_CREATED = 'booking.waitlist_entry_created',

  // Отели (Hotels / Система резервации)
  HOTEL_RESERVATION_CREATED = 'hotel.reservation_created',
  HOTEL_RESERVATION_STATUS_CHANGED = 'hotel.reservation_status_changed',
  HOTEL_PRICE_CHANGED = 'hotel.price_changed',
  HOTEL_STOP_SALE_SET = 'hotel.stop_sale_set',
  HOTEL_LOW_AVAILABILITY = 'hotel.low_availability',
  /**
   * Путь гостя (по времени, проверяет HotelGuestJourneyService раз в 10 минут, по часам отеля). Настройка — в
   * meta автоматизации: offsetDays (за/через сколько дней), sendTime ('HH:MM' по времени отеля), hotelIds (пусто — все).
   * Каждой брони — один раз на автоматизацию. Данные события — плоские токены брони + ссылки ({{precheckin_link}}…).
   */
  HOTEL_GUEST_BEFORE_ARRIVAL = 'hotel.guest_before_arrival',
  HOTEL_GUEST_ARRIVAL_DAY = 'hotel.guest_arrival_day',
  HOTEL_GUEST_IN_STAY = 'hotel.guest_in_stay',
  HOTEL_GUEST_AFTER_DEPARTURE = 'hotel.guest_after_departure',
  HOTEL_DEPOSIT_DUE = 'hotel.deposit_due',
  /** Онлайн-оплата брони получена (ссылка на оплату) */
  HOTEL_PAYMENT_RECEIVED = 'hotel.payment_received',
  /** Гость ответил на опрос ({{score}} 1–5, {{comment}}); negative — оценка 3 и ниже */
  HOTEL_GUEST_FEEDBACK = 'hotel.guest_feedback',
  HOTEL_GUEST_FEEDBACK_NEGATIVE = 'hotel.guest_feedback_negative',
  /** Лояльность: участник вступил / новый уровень / баллы зачислены / баллы скоро сгорят (токены: {{tier_name}}, {{points_balance}}, {{loyalty_link}}…) */
  HOTEL_LOYALTY_JOINED = 'hotel.loyalty_joined',
  HOTEL_LOYALTY_TIER_UP = 'hotel.loyalty_tier_up',
  HOTEL_LOYALTY_POINTS_EARNED = 'hotel.loyalty_points_earned',
  HOTEL_LOYALTY_POINTS_EXPIRING = 'hotel.loyalty_points_expiring',
  /** Туроператоры: пришла / отменена бронь от ТО ({{voucher_no}}, {{tour_operator}}); подключение к ТО в ошибке ({{connection_name}}, {{error}}) */
  HOTEL_TO_BOOKING_RECEIVED = 'hotel.to_booking_received',
  HOTEL_TO_BOOKING_CANCELLED = 'hotel.to_booking_cancelled',
  HOTEL_TO_CONNECTION_ERROR = 'hotel.to_connection_error',
  /** Склад F&B: товар ниже минимума ({{item_name}}, {{warehouse_name}}, {{qty}}, {{min_qty}}, {{unit}}) */
  HOTEL_STOCK_LOW = 'hotel.stock_low',

  // Товары (Products)
  PRODUCT_PRICE_CHANGED = 'product.price_changed',
  PRODUCT_STATUS_CHANGED = 'product.status_changed',
  PRODUCT_STOCK_LOW = 'product.stock_low',

  // Поддержка (Helpdesk): новая заявка (портал / внутренний запрос) и ответ клиента в заявке
  /** Отзывы отелей (hotel-reputation): данные события — плоские токены {{hotel_name}}, {{rating10}}, {{text}}… */
  REVIEW_CREATED = 'review.created',
  REVIEW_NEGATIVE = 'review.negative',
  REVIEW_NO_REPLY = 'review.no_reply',
  REVIEW_RATING_LOWERED = 'review.rating_lowered',
  REVIEW_REPLIED = 'review.replied',
  REVIEW_TOPIC_SPIKE = 'review.topic_spike',
  REVIEW_RATING_DROP = 'review.rating_drop',

  HELPDESK_TICKET_CREATED = 'helpdesk.ticket_created',
  HELPDESK_MESSAGE_RECEIVED = 'helpdesk.message_received',

  /**
   * Зависшие лиды/сделки — единственные "staleness" события, которые проверяются по расписанию
   * (см. AutomationsSchedulerService), а не срабатывают по записи. Порог в днях настраивается на
   * самой автоматизации через meta.staleDays (по умолчанию 14, как в остальных report/scheduled
   * триггерах через meta.schedule).
   */
  LEAD_STALE = 'lead.stale',
  SALE_STALE = 'sale.stale',

  // ИИ-отделы (ИИ-офис): события, которые отделы отдают в автоматизации
  AI_OFFICE_TASK_DONE = 'ai_office.task_done',
  AI_OFFICE_TASK_FAILED = 'ai_office.task_failed',
  AI_OFFICE_TASK_REJECTED = 'ai_office.task_rejected',
  AI_OFFICE_APPROVAL_NEEDED = 'ai_office.approval_needed',
  AI_OFFICE_HELP_NEEDED = 'ai_office.help_needed',
  AI_OFFICE_BUDGET_EXHAUSTED = 'ai_office.budget_exhausted',

  // Цепочки касаний (sequences): данные события — lead, leadId, sequence { id, name }, enrollment
  /** Клиент ответил (email / WhatsApp / Telegram), цепочка остановлена; {{reply_channel}} — канал ответа */
  SEQUENCE_REPLIED = 'sequence.replied',
  /** Все шаги пройдены, ответа не было (напр. перевести лида в «Проигрыш» или передать другому менеджеру) */
  SEQUENCE_COMPLETED = 'sequence.completed',
}

export enum ActionType {
  // Задачи
  CREATE_TASK = 'create_task',
  ASSIGN_TASK = 'assign_task',
  
  // Уведомления
  SEND_EMAIL = 'send_email',
  SEND_TELEGRAM = 'send_telegram',
  /** Slack Incoming Webhook (подключение third_party_link catalog slack) или webhookUrl в конфиге */
  SEND_SLACK = 'send_slack',
  /** Microsoft Teams Incoming Webhook (third_party_link · ms_teams) */
  SEND_TEAMS = 'send_teams',
  /** Mailchimp Marketing API — подписка в аудитории (third_party_link · mailchimp) */
  SEND_MAILCHIMP = 'send_mailchimp',
  /** Mailchimp Marketing API — разовая email-кампания всей аудитории (list), create + content + send */
  SEND_MAILCHIMP_CAMPAIGN = 'send_mailchimp_campaign',
  /** Zapier Catch Hook (third_party_link · zapier) */
  SEND_ZAPIER = 'send_zapier',
  /** WhatsApp Cloud API (third_party_link · whatsapp) */
  SEND_WHATSAPP = 'send_whatsapp',
  /** SMS через Twilio / SMSC.ru / SMS.ru (настройки в sms_configs) */
  SEND_SMS = 'send_sms',
  /** Google Calendar — событие по OAuth-токену (third_party_link · google_calendar) */
  SEND_GOOGLE_CALENDAR = 'send_google_calendar',
  /** Microsoft 365 / Outlook — событие в календаре (third_party_link · outlook) */
  SEND_OUTLOOK_CALENDAR = 'send_outlook_calendar',
  /** Битрикс24 — вызов REST по входящему вебхуку (third_party_link · bitrix) */
  SEND_BITRIX = 'send_bitrix',
  /** amoCRM — запрос API v4 (third_party_link · amocrm) */
  SEND_AMOCRM = 'send_amocrm',
  /** HubSpot — запрос CRM API (third_party_link · hubspot) */
  SEND_HUBSPOT = 'send_hubspot',
  /** Google Ads API (third_party_link · google_ads) */
  SEND_GOOGLE_ADS = 'send_google_ads',
  /** Meta Marketing API / Graph (third_party_link · meta_ads) */
  SEND_META_ADS = 'send_meta_ads',
  SEND_NOTIFICATION = 'send_notification',
  
  // Обновления
  UPDATE_FIELD = 'update_field',
  ADD_TAG = 'add_tag',
  REMOVE_TAG = 'remove_tag',
  CHANGE_STATUS = 'change_status',
  ASSIGN_USER = 'assign_user',
  
  // Webhook
  TRIGGER_WEBHOOK = 'trigger_webhook',
  
  // Заметки
  CREATE_NOTE = 'create_note',

  // Отчёты
  SEND_REPORT = 'send_report',

  /** Отправка результата предыдущего шага (JSON / XLSX / PDF) на email или в Telegram */
  SEND_DATA_EXPORT = 'send_data_export',

  /** Копирование строки из пользовательской таблицы (триггер custom_object.*) в другую таблицу */
  CREATE_CUSTOM_OBJECT_RECORD = 'create_custom_object_record',

  /** ИИ-офис: поставить задачу ИИ-отделу (исполнит отдел автономно, см. ai-office) */
  AI_OFFICE_TASK = 'ai_office_task',

  /** Jira — создание задачи по REST API (third_party_link · jira) */
  CREATE_JIRA_ISSUE = 'create_jira_issue',

  // Связки модулей (Настройки → «Настройка CRM» → Связки): запись из записи, без дублей
  /** Лид → сделка (сумма, валюта, контакт, компания, ответственные) */
  CREATE_DEAL = 'create_deal',
  /** Лид или сделка → проект */
  CREATE_PROJECT = 'create_project',
  /** Выигранная сделка или лид → продажа */
  CREATE_SALE = 'create_sale',
  /** Проект/сделка → папка в Медиа, подключённая к карточке */
  CREATE_MEDIA_FOLDER = 'create_media_folder',

  // Цепочки касаний
  /** Добавить лида из события в цепочку (config.sequenceId) */
  ENROLL_IN_SEQUENCE = 'enroll_in_sequence',
  /** Остановить цепочку для лида (config.sequenceId; пусто — все цепочки лида) */
  STOP_SEQUENCE = 'stop_sequence',
}

@Entity('automations')
@Index(['tenantId', 'isActive'])
@Index(['tenantId', 'triggerEvent'])
export class Automation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // ==== MULTI-TENANT ====
  @Column({ type: 'uuid' })
  tenantId: string;

  @ManyToOne(() => Tenant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tenantId' })
  tenant: Tenant;

  // ==== ОСНОВНЫЕ ДАННЫЕ ====
  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  // ==== ТРИГГЕР (IF) ====
  @Column({ type: 'varchar', length: 100 })
  triggerEvent: string; // Событие, которое запускает автоматизацию

  // ==== УСЛОВИЯ (IF условия) ====
  @Column({ type: 'jsonb', nullable: true })
  conditions: Array<{
    field: string; // Поле для проверки
    operator: string; // 'equals', 'not_equals', 'contains', 'greater_than', 'less_than', 'is_empty', 'is_not_empty'
    value?: any; // Значение для сравнения (опционально для операторов is_empty, is_not_empty)
  }> | null;

  // ==== ДЕЙСТВИЯ (THEN) ====
  @Column({
    type: 'jsonb',
    default: () => "'[]'::jsonb",
  })
  actions: Array<{
    type: string; // Тип действия
    /**
     * Конфигурация действия. Ключи с подчёркиванием — метаданные шага, а не параметры самого
     * действия (тот же jsonb-мешок, чтобы не менять схему сущности под каждую новую возможность):
     * - `_conditions`: Condition[] — выполнить действие, только если условия проходят по текущему ctx
     *   (иначе шаг молча пропускается, выполнение продолжается со следующего действия).
     * - `_delayMinutes`: number — подождать столько минут после предыдущего действия, прежде чем
     *   выполнить это (0/не задано = сразу, как раньше). Пауза не блокирует запрос — выполнение
     *   останавливается (`AutomationExecution.status = 'paused_delay'`) и возобновляется по крону
     *   (`AutomationsService.resumeDueExecutions`).
     * - `_requireApproval`: boolean — остановиться перед этим действием и не выполнять его, пока
     *   сотрудник не подтвердит (`AutomationExecution.status = 'paused_approval'`,
     *   `POST /automations/executions/:id/approve|reject`).
     */
    config: Record<string, any>;
  }>;

  // ==== СТАТУС ====
  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'integer', default: 0 })
  executionCount: number; // Количество выполнений

  @Column({ type: 'integer', default: 0 })
  errorCount: number; // Количество ошибок

  @Column({ type: 'timestamp', nullable: true })
  lastExecutedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  lastError: string | null;

  // ==== ОГРАНИЧЕНИЯ ====
  @Column({ type: 'integer', nullable: true })
  maxExecutions: number | null; // Максимум выполнений (null = без ограничений)

  @Column({ type: 'integer', nullable: true })
  cooldownSeconds: number | null; // Задержка между выполнениями (в секундах)

  // ==== META ====
  @Column({ type: 'jsonb', nullable: true })
  meta: any | null;

  // ==== AUDIT ====
  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
