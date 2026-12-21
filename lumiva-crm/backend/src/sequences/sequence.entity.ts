// src/sequences/sequence.entity.ts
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
 * Цепочка касаний (sequence): заранее заданная серия писем / сообщений / ручных задач,
 * которую лид проходит по шагам, пока не ответит, не будет выигран/проигран или пока шаги
 * не закончатся. Сами отправки делают те же исполнители, что и в автоматизациях
 * (send_email / send_whatsapp / send_sms / Telegram), поэтому ящики, подключения и
 * журнал в карточке лида — общие.
 */

export type SequenceStepType = 'email' | 'whatsapp' | 'sms' | 'telegram' | 'task';

export const SEQUENCE_STEP_TYPES: SequenceStepType[] = ['email', 'whatsapp', 'sms', 'telegram', 'task'];

export interface SequenceStep {
  /** Стабильный id шага (для истории и статистики, не меняется при перестановке) */
  id: string;
  type: SequenceStepType;
  /** Пауза после предыдущего шага (у первого — после добавления в цепочку) */
  delayDays: number;
  delayHours: number;
  /**
   * email:    { accountId?, subject, body, threadReply? }  — threadReply: тема «Re: …» первого письма
   * whatsapp: { integrationConnectionId, text?, templateName?, templateLanguage?, templateParams? }
   * sms:      { text }
   * telegram: { botId?, text }
   * task:     { title, note?, taskKind?: 'call' | 'meeting' | 'social' | 'other' }
   */
  config: Record<string, any>;
}

export interface SequenceSettings {
  timezone?: string | null;
  /** ISO-дни недели 1..7 (пн..вс); пусто — все дни */
  sendDays?: number[];
  sendFrom?: string; // 'HH:MM'
  sendTo?: string; // 'HH:MM'
  /** Остановить цепочку, когда клиент ответил (email / WhatsApp / Telegram). По умолчанию — да. */
  stopOnReply?: boolean;
  /** Остановить, когда лид выигран или проигран (по смыслу статуса компании). По умолчанию — да. */
  stopOnOutcome?: boolean;
  /** Можно ли добавить лида повторно после завершения. По умолчанию — нет. */
  allowReenroll?: boolean;
  /** Уведомить ответственных, когда клиент ответил. По умолчанию — да. */
  notifyOnReply?: boolean;
}

@Entity('sequences')
@Index(['tenantId', 'isActive'])
export class Sequence {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  tenantId: string;

  @ManyToOne(() => Tenant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tenantId' })
  tenant: Tenant;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  steps: SequenceStep[];

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  settings: SequenceSettings;

  @Column({ type: 'uuid', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
