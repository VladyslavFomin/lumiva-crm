// src/crm-dictionaries/crm-dictionary-item.entity.ts
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * Справочники компании (Настройки → «Настройка CRM»).
 *  - lead_status: статусы лидов. `key` хранится в leads.status и не меняется; `label` — название,
 *    которое видит команда (null у встроенного = перевод по умолчанию). `outcome` won/lost — смысл
 *    статуса: вся логика выигрыша/проигрыша (аналитика, ROI, ИИ, автоматизации) идёт по нему.
 *  - lead_lost_reason: причины проигрыша (leads.lostReason = key).
 */
@Entity('crm_dictionary_items')
@Index(['tenantId', 'dictionary', 'key'], { unique: true })
export class CrmDictionaryItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  tenantId: string;

  @Column({ type: 'varchar', length: 32 })
  dictionary: string;

  @Column({ type: 'varchar', length: 48 })
  key: string;

  @Column({ type: 'varchar', length: 80, nullable: true })
  label: string | null;

  @Column({ type: 'varchar', length: 16, default: '#777777' })
  color: string;

  @Column({ type: 'integer', default: 0 })
  order: number;

  @Column({ type: 'boolean', default: false })
  isBuiltIn: boolean;

  @Column({ type: 'varchar', length: 8, nullable: true })
  outcome: 'won' | 'lost' | null;

  /** Скрыт из выбора (канбан, списки выбора); у старых записей по-прежнему показывается. */
  @Column({ type: 'boolean', default: false })
  hidden: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
