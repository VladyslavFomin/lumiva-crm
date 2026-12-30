import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** Что разрешено ключу сайта. Ключ видит только свой отель, поэтому здесь — действия, а не разделы CRM. */
export const HOTEL_SITE_SCOPES = ['content', 'booking', 'requests', 'guest'] as const;
export type HotelSiteScope = (typeof HOTEL_SITE_SCOPES)[number];

/**
 * Ключ сайта отеля: доступ сервера сайта к данным одного отеля. Сам ключ показываем один раз при создании —
 * в базе только SHA-256 (утечка базы или бэкапа ключ не раскрывает) и начало/конец для узнавания в списке.
 */
@Entity('hotel_site_keys')
@Index(['tenantId', 'hotelId'])
export class HotelSiteKey {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) tenantId: string;
  @Column({ type: 'uuid' }) hotelId: string;
  @Column({ type: 'varchar', length: 80 }) name: string;
  @Index({ unique: true })
  @Column({ type: 'char', length: 64 }) keyHash: string;
  @Column({ type: 'varchar', length: 16 }) prefix: string;
  @Column({ type: 'varchar', length: 8 }) suffix: string;
  @Column({ type: 'text', array: true, default: '{}' }) scopes: HotelSiteScope[];
  /** адреса сервера сайта (IP или подсеть); пусто — с любого */
  @Column({ type: 'text', array: true, default: '{}' }) allowedIps: string[];
  /** после замены старый ключ живёт ещё сутки — сайт не падает, пока меняют .env */
  @Column({ type: 'timestamptz', nullable: true }) expiresAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) revokedAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) lastUsedAt: Date | null;
  @Column({ type: 'varchar', length: 64, nullable: true }) lastUsedIp: string | null;
  /** ключ пришёл из браузера — значит, он виден посетителям сайта и его надо заменить */
  @Column({ type: 'timestamptz', nullable: true }) browserSeenAt: Date | null;
  @Column({ type: 'uuid', nullable: true }) createdBy: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

/** Тексты и контакты сайта отеля; номера, цены и услуги сайт берёт из PMS, а не отсюда */
@Entity('hotel_site_settings')
export class HotelSiteSettings {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) tenantId: string;
  @Index({ unique: true })
  @Column({ type: 'uuid' }) hotelId: string;
  @Column({ type: 'varchar', length: 255, nullable: true }) siteUrl: string | null;
  /** начало кода брони с сайта: LMV → LMV-7K4Q2X */
  @Column({ type: 'varchar', length: 6, default: 'RES' }) bookingPrefix: string;
  @Column({ type: 'jsonb', default: {} }) content: Record<string, any>;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

export const HOTEL_SITE_SECTIONS = ['service_category', 'service', 'restaurant', 'event', 'kids', 'venue', 'faq'] as const;
export type HotelSiteSection = (typeof HOTEL_SITE_SECTIONS)[number];

/** Каталог сайта: услуги, рестораны, афиша, группы мини-клуба, площадки, вопросы — с ценой, временем и лимитом мест */
@Entity('hotel_site_items')
@Index(['tenantId', 'hotelId', 'section'])
export class HotelSiteItem {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) tenantId: string;
  @Column({ type: 'uuid' }) hotelId: string;
  @Column({ type: 'varchar', length: 20 }) section: HotelSiteSection;
  /** категория услуги */
  @Column({ type: 'uuid', nullable: true }) parentId: string | null;
  @Column({ type: 'varchar', length: 255 }) name: string;
  @Column({ type: 'varchar', length: 500, nullable: true }) shortText: string | null;
  @Column({ type: 'text', nullable: true }) description: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true }) hours: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true }) place: string | null;
  @Column({ type: 'varchar', length: 80, nullable: true }) duration: string | null;
  @Column({ type: 'varchar', length: 120, nullable: true }) audience: string | null;
  /** null — цена не указана (показываем priceNote), 0 — бесплатно */
  @Column({ type: 'numeric', precision: 14, scale: 2, nullable: true }) price: string | null;
  @Column({ type: 'varchar', length: 120, nullable: true }) priceNote: string | null;
  /** цена за каждого гостя (иначе — за запись целиком) */
  @Column({ type: 'boolean', default: false }) perGuest: boolean;
  @Column({ type: 'boolean', default: false }) bookable: boolean;
  /** 1 — понедельник … 7 — воскресенье; пусто — каждый день */
  @Column({ type: 'smallint', array: true, default: '{}' }) weekdays: number[];
  /** времена записи HH:MM; пусто — время не выбирается */
  @Column({ type: 'text', array: true, default: '{}' }) times: string[];
  /** гостей на одно время; null — без лимита */
  @Column({ type: 'integer', nullable: true }) capacity: number | null;
  @Column({ type: 'varchar', length: 512, nullable: true }) photoUrl: string | null;
  /** то, что есть только у своего раздела: меню и дресс-код ресторана, расписание группы мини-клуба… */
  @Column({ type: 'jsonb', default: {} }) data: Record<string, any>;
  @Column({ type: 'boolean', default: true }) active: boolean;
  @Column({ type: 'integer', default: 0 }) sortOrder: number;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

export const HOTEL_SITE_REQUEST_TYPES = ['service', 'table', 'event', 'kids', 'event_request', 'contact', 'guest', 'message', 'change_dates', 'newsletter'] as const;
export type HotelSiteRequestType = (typeof HOTEL_SITE_REQUEST_TYPES)[number];
export const HOTEL_SITE_REQUEST_STATUSES = ['new', 'confirmed', 'done', 'declined', 'cancelled'] as const;
export type HotelSiteRequestStatus = (typeof HOTEL_SITE_REQUEST_STATUSES)[number];

/** Заявка с сайта отеля: запись на услугу, стол, мини-клуб, мероприятие, сообщение гостя */
@Entity('hotel_site_requests')
@Index(['tenantId', 'hotelId', 'status', 'createdAt'])
@Index(['itemId', 'date'])
@Index(['reservationId'])
export class HotelSiteRequest {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) tenantId: string;
  @Column({ type: 'uuid' }) hotelId: string;
  @Column({ type: 'integer' }) number: number;
  @Column({ type: 'varchar', length: 20 }) type: HotelSiteRequestType;
  @Column({ type: 'varchar', length: 12, default: 'new' }) status: HotelSiteRequestStatus;
  @Column({ type: 'uuid', nullable: true }) itemId: string | null;
  /** что просили — снимок названия */
  @Column({ type: 'varchar', length: 255 }) title: string;
  @Column({ type: 'uuid', nullable: true }) reservationId: string | null;
  @Column({ type: 'varchar', length: 200, nullable: true }) guestName: string | null;
  @Column({ type: 'varchar', length: 40, nullable: true }) phone: string | null;
  @Column({ type: 'varchar', length: 200, nullable: true }) email: string | null;
  @Column({ type: 'date', nullable: true }) date: string | null;
  @Column({ type: 'varchar', length: 5, nullable: true }) time: string | null;
  @Column({ type: 'integer', default: 1 }) guests: number;
  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0 }) amount: string;
  @Column({ type: 'text', nullable: true }) comment: string | null;
  @Column({ type: 'jsonb', default: {} }) data: Record<string, any>;
  /** ответ отеля — гость видит его в «Моя бронь» */
  @Column({ type: 'text', nullable: true }) reply: string | null;
  @Column({ type: 'timestamptz', nullable: true }) repliedAt: Date | null;
  /** внутренняя заметка персонала */
  @Column({ type: 'text', nullable: true }) note: string | null;
  @Column({ type: 'uuid', nullable: true }) decidedBy: string | null;
  @Column({ type: 'timestamptz', nullable: true }) decidedAt: Date | null;
  @Column({ type: 'uuid', nullable: true }) folioLineId: string | null;
  @Column({ type: 'uuid', nullable: true }) leadId: string | null;
  /** заявка проживающего — в Guest Care */
  @Column({ type: 'uuid', nullable: true }) guestRequestId: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

/** Одноразовый код входа в клуб по email (в базе — только хеш) */
@Entity('hotel_site_logins')
@Index(['hotelId', 'email', 'createdAt'])
export class HotelSiteLogin {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) tenantId: string;
  @Column({ type: 'uuid' }) hotelId: string;
  @Column({ type: 'varchar', length: 200 }) email: string;
  @Column({ type: 'char', length: 64 }) codeHash: string;
  @Column({ type: 'smallint', default: 0 }) attempts: number;
  @Column({ type: 'timestamptz' }) expiresAt: Date;
  @Column({ type: 'timestamptz', nullable: true }) usedAt: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}
