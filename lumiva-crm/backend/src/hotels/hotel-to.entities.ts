import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * Брони туроператоров (ТО) → PMS. Каждый источник (Sejour / Hotel2Sejour, Excel-списки, письма) превращает данные ТО
 * в одну «ревизию брони ТО» (HotelToRevision); дальше одна общая логика: журнал входящих → сопоставление кодов →
 * проверки → применение через обычный сервис броней → «получено» источнику.
 */

export const HOTEL_TO_PROVIDERS = ['sejour', 'excel', 'email'] as const;
export type HotelToProvider = (typeof HOTEL_TO_PROVIDERS)[number];
export type HotelToConnectionStatus = 'active' | 'paused' | 'error';

export interface HotelToSettings {
  /** окно загрузки по дате заезда: от сегодня −backDays до +aheadDays */
  backDays?: number;
  aheadDays?: number;
  /** порог расхождения цены ТО и нашей, % (по умолчанию 2) */
  priceDiffPct?: number;
  /** сразу отправлять ТО «подтверждено» после записи брони */
  autoConfirm?: boolean;
  /** партнёр по умолчанию — для источников без кода агентства (Excel / письма одного ТО) */
  defaultAgencyId?: string | null;
  /** Sejour: адрес API (рабочий выдаёт SanTSG; по умолчанию тестовый stage) */
  baseUrl?: string | null;
  /** письма: от каких адресов / доменов брать письма ТО из подключённой почты */
  senders?: string[];
  /** письма: из какого ящика CRM (email_accounts.id); пусто — из всех ящиков тенанта */
  mailAccountId?: string | null;
}

/** Подключение отеля к источнику броней ТО. Логин и пароль — только в зашифрованном виде. */
@Entity('hotel_to_connections')
@Index(['tenantId', 'hotelId'])
export class HotelToConnection {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) tenantId: string;
  @Column({ type: 'uuid' }) hotelId: string;
  @Column({ type: 'varchar', length: 16 }) provider: HotelToProvider;
  @Column({ type: 'varchar', length: 120 }) name: string;
  @Column({ type: 'varchar', length: 12, default: 'active' }) status: HotelToConnectionStatus;
  /** manual — всё ждёт «Принять» во «Входящих»; auto — сопоставленные и безопасные ревизии применяются сами */
  @Column({ type: 'varchar', length: 8, default: 'manual' }) mode: 'manual' | 'auto';
  @Column({ type: 'varchar', length: 12, default: 'production' }) environment: string;
  @Column({ type: 'text', nullable: true }) loginEnc: string | null;
  @Column({ type: 'text', nullable: true }) passwordEnc: string | null;
  /** ID отеля у оператора (Sejour: paximumId) */
  @Column({ type: 'varchar', length: 80, nullable: true }) externalHotelId: string | null;
  /** «код пользователя 2» / точное название отеля в системе ТО (несколько отелей под одним логином) */
  @Column({ type: 'varchar', length: 160, nullable: true }) externalHotelName: string | null;
  @Column({ type: 'jsonb', default: {} }) settings: HotelToSettings;
  @Column({ type: 'timestamptz', nullable: true }) lastPullAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) lastSuccessAt: Date | null;
  @Column({ type: 'text', nullable: true }) lastError: string | null;
  @Column({ type: 'integer', default: 0 }) failCount: number;
  @Column({ type: 'timestamptz', nullable: true }) backoffUntil: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) errorNotifiedAt: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

export const HOTEL_TO_MAPPING_KINDS = ['room', 'board', 'agency', 'operator'] as const;
export type HotelToMappingKind = (typeof HOTEL_TO_MAPPING_KINDS)[number];

/** Сопоставление кода ТО с нашей сущностью. Строки появляются сами из первых загруженных броней — «не сопоставлено». */
@Entity('hotel_to_mappings')
@Index(['connectionId', 'kind', 'externalCode'], { unique: true })
export class HotelToMapping {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) tenantId: string;
  @Column({ type: 'uuid' }) connectionId: string;
  @Column({ type: 'varchar', length: 12 }) kind: HotelToMappingKind;
  @Column({ type: 'varchar', length: 160 }) externalCode: string;
  @Column({ type: 'varchar', length: 255, nullable: true }) externalName: string | null;
  /** room → тип номера (+ размещение, если код ТО различает размещения) */
  @Column({ type: 'uuid', nullable: true }) roomTypeId: string | null;
  @Column({ type: 'uuid', nullable: true }) occupancyTypeId: string | null;
  /** board → питание (RO/BB/HB/FB/AI/UAI) и, при желании, тариф */
  @Column({ type: 'varchar', length: 8, nullable: true }) boardType: string | null;
  @Column({ type: 'uuid', nullable: true }) ratePlanId: string | null;
  /** agency → партнёр PMS */
  @Column({ type: 'uuid', nullable: true }) agencyId: string | null;
  /** operator → как писать ТО в брони (TUI / FTI …); пусто — как прислал ТО */
  @Column({ type: 'varchar', length: 120, nullable: true }) label: string | null;
  /** «не нужно» — код осознанно не сопоставляется (например, оператор не важен для учёта) */
  @Column({ type: 'boolean', default: false }) ignored: boolean;
  @Column({ type: 'integer', default: 0 }) seenCount: number;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

/** Гость в ревизии ТО */
export interface HotelToGuest {
  fullName: string;
  title?: string | null;
  birthDate?: string | null;
  age?: number | null;
  /** ISO-2 */
  nationality?: string | null;
  passportNumber?: string | null;
  arrivalFlight?: string | null;
  arrivalTime?: string | null;
  departureFlight?: string | null;
  departureTime?: string | null;
}

/** Общий формат: одна строка номера брони ТО */
export interface HotelToRevision {
  /** стабильный ключ строки у источника (Sejour KeyField, иначе ваучер#n) */
  externalKey: string;
  voucherNo: string;
  kind: 'new' | 'modify' | 'cancel';
  /** ok — подтверждённая; on_request / option — ожидает (наш pending) */
  status: 'ok' | 'on_request' | 'option';
  optionUntil?: string | null;
  agencyCode?: string | null;
  agencyName?: string | null;
  operatorCode?: string | null;
  operatorName?: string | null;
  roomCode: string;
  roomName?: string | null;
  boardCode?: string | null;
  boardName?: string | null;
  checkIn: string;
  checkOut: string;
  nights?: number | null;
  adults: number;
  /** возрасты детей на дату заезда (младенцы — тоже здесь, по возрасту) */
  childAges: number[];
  infants?: number;
  guests: HotelToGuest[];
  price?: number | null;
  currency?: string | null;
  sellDate?: string | null;
  /** guarantee — гарантированная квота (принимаем даже при переполнении, с пометкой) */
  quotaType?: 'guarantee' | 'normal' | 'request' | null;
  freeOfCharge?: boolean;
  honeymoon?: boolean;
  note?: string | null;
  /** для «получено» у источника (Sejour LogId / ServiceId) */
  ackRef?: { serviceId?: string | null; logId?: string | null } | null;
}

export type HotelToInboxState = 'pending' | 'needs_mapping' | 'needs_decision' | 'applied' | 'ignored' | 'failed';

export interface HotelToBlocker {
  code:
    | 'unmapped_room'
    | 'unmapped_board'
    | 'unmapped_agency'
    | 'not_found'
    | 'manual_match'
    | 'cancel_in_house'
    | 'in_house_change'
    | 'closed_days'
    | 'no_availability'
    | 'resurrect'
    | 'missing_in_file'
    | 'ai_check'
    | 'bad_data';
  value?: string | null;
  /** кандидаты для «Связать с бронью…» */
  candidates?: Array<{ id: string; guestName: string; checkIn: string; checkOut: string; status: string }>;
}

export interface HotelToFlag {
  code: 'price_diff' | 'overbooking_guarantee' | 'unit_released' | 'nights_mismatch' | 'from_ai';
  value?: string | number | null;
}

/** Журнал входящих: каждая полученная ревизия как есть (исходник + общий формат + отпечаток) */
@Entity('hotel_to_inbox')
@Index(['tenantId', 'hotelId', 'state'])
@Index(['connectionId', 'externalKey'])
export class HotelToInbox {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) tenantId: string;
  @Column({ type: 'uuid' }) hotelId: string;
  @Column({ type: 'uuid' }) connectionId: string;
  @Column({ type: 'varchar', length: 160 }) externalKey: string;
  @Column({ type: 'varchar', length: 120, nullable: true }) voucherNo: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true }) externalAgency: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true }) externalOperator: string | null;
  @Column({ type: 'varchar', length: 8 }) kind: 'new' | 'modify' | 'cancel';
  /** исходные данные (JSON строки, текст письма) — чистятся через 180 дней после выезда */
  @Column({ type: 'jsonb', nullable: true }) payloadRaw: unknown;
  @Column({ type: 'jsonb' }) normalized: HotelToRevision;
  @Column({ type: 'varchar', length: 64 }) hash: string;
  @Column({ type: 'varchar', length: 16, default: 'pending' }) state: HotelToInboxState;
  @Column({ type: 'jsonb', default: [] }) blockers: HotelToBlocker[];
  @Column({ type: 'jsonb', default: [] }) flags: HotelToFlag[];
  /** что изменится: поле → [было, стало] */
  @Column({ type: 'jsonb', nullable: true }) diff: Record<string, [unknown, unknown]> | null;
  /** наша цена брони по контракту / прайсу (для сравнения с ценой ТО) */
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true }) ourAmount: string | null;
  @Column({ type: 'text', nullable: true }) error: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true }) sourceRef: string | null;
  @Column({ type: 'uuid', nullable: true }) reservationId: string | null;
  @Column({ type: 'timestamptz', nullable: true }) appliedAt: Date | null;
  /** id пользователя или «auto» */
  @Column({ type: 'varchar', length: 64, nullable: true }) appliedBy: string | null;
  @Column({ type: 'timestamptz', nullable: true }) ackedAt: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) receivedAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

/** Бронь ↔ строка у источника: (подключение, внешний ключ) уникально */
@Entity('hotel_to_links')
@Index(['connectionId', 'externalKey'], { unique: true })
@Index(['reservationId'])
export class HotelToLink {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) tenantId: string;
  @Column({ type: 'uuid' }) connectionId: string;
  @Column({ type: 'varchar', length: 160 }) externalKey: string;
  @Column({ type: 'uuid' }) reservationId: string;
  @Column({ type: 'varchar', length: 64, nullable: true }) lastHash: string | null;
  @Column({ type: 'varchar', length: 16, nullable: true }) lastExternalStatus: string | null;
  @Column({ type: 'uuid', nullable: true }) lastInboxId: string | null;
  /** ответ отеля туроператору: confirmed / refused */
  @Column({ type: 'varchar', length: 12, nullable: true }) confirmationStatus: 'confirmed' | 'refused' | null;
  @Column({ type: 'text', nullable: true }) confirmationNote: string | null;
  @Column({ type: 'timestamptz', nullable: true }) confirmationSentAt: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}
