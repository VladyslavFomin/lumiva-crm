// src/projects/deal-pipeline.entity.ts
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * Дополнительные воронки сделок (Настройка CRM → Сделка → Воронки). Основная воронка — «виртуальная»:
 * сделки без pipeline_id и этапы project_status_definitions.kind = 'deal'. У доп. воронки свой набор
 * этапов: kind = statusKind ('deal_' + 8 hex), чтобы весь механизм статусов работал без изменений.
 */
@Entity('crm_deal_pipelines')
@Index(['tenantId', 'statusKind'], { unique: true })
export class DealPipeline {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  tenantId: string;

  @Column({ type: 'varchar', length: 80 })
  name: string;

  /** Ключ набора этапов в project_status_definitions.kind. */
  @Column({ type: 'varchar', length: 16 })
  statusKind: string;

  @Column({ type: 'int', default: 0 })
  order: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
