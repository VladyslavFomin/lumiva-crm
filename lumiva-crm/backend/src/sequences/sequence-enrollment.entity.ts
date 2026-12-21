// src/sequences/sequence-enrollment.entity.ts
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
import { Sequence } from './sequence.entity';

/**
 * Лид в цепочке. Одна «живая» запись (active / paused / waiting_task) на пару цепочка+лид —
 * гарантируется частичным уникальным индексом в миграции, а не только проверкой в коде.
 *
 * status:
 *  - active        — ждёт срока следующего шага (nextRunAt)
 *  - waiting_task  — дошли до ручного шага (звонок и т.п.), ждём, пока менеджер отметит
 *  - paused        — поставлено на паузу вручную
 *  - replied       — клиент ответил, цепочка остановлена
 *  - completed     — все шаги пройдены, ответа не было
 *  - stopped       — остановлено: вручную, лид выигран/проигран, удалён (см. stopReason)
 */
export type EnrollmentStatus = 'active' | 'waiting_task' | 'paused' | 'replied' | 'completed' | 'stopped';

export const LIVE_ENROLLMENT_STATUSES: EnrollmentStatus[] = ['active', 'waiting_task', 'paused'];

export interface EnrollmentHistoryEntry {
  step: number;
  stepId: string;
  type: string;
  /**
   * sending — отправка начата (если процесс упал, шаг не повторяется: лучше не отправить,
   *           чем отправить клиенту дважды; запись станет 'unknown')
   * sent | skipped | failed | unknown — итог шага сообщения
   * task_open | task_done | task_skipped — ручной шаг
   * replied — клиент ответил после этого шага
   */
  status: string;
  at: string;
  detail?: string | null;
  by?: string | null;
}

@Entity('sequence_enrollments')
@Index(['tenantId', 'sequenceId', 'status'])
@Index(['tenantId', 'leadId'])
@Index(['status', 'nextRunAt'])
export class SequenceEnrollment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  tenantId: string;

  @ManyToOne(() => Tenant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tenantId' })
  tenant: Tenant;

  @Column({ type: 'uuid' })
  sequenceId: string;

  @ManyToOne(() => Sequence, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'sequenceId' })
  sequence: Sequence;

  @Column({ type: 'uuid' })
  leadId: string;

  @Column({ type: 'varchar', length: 32, default: 'active' })
  status: EnrollmentStatus;

  /** Индекс шага, который будет выполнен следующим (или ручной шаг, который ждёт) */
  @Column({ type: 'integer', default: 0 })
  currentStep: number;

  @Column({ type: 'timestamptz', nullable: true })
  nextRunAt: Date | null;

  /** Захват записи обработчиком (несколько инстансов API не выполнят шаг дважды) */
  @Column({ type: 'timestamptz', nullable: true })
  lockedUntil: Date | null;

  /** Попытки текущего шага (повтор при ошибке отправки: 15 мин → 1 ч → пропуск) */
  @Column({ type: 'integer', default: 0 })
  attempts: number;

  @Column({ type: 'varchar', length: 64, nullable: true })
  stopReason: string | null;

  @Column({ type: 'text', nullable: true })
  lastError: string | null;

  /** manual | bulk | automation */
  @Column({ type: 'varchar', length: 32, default: 'manual' })
  enrolledVia: string;

  @Column({ type: 'uuid', nullable: true })
  enrolledBy: string | null;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  history: EnrollmentHistoryEntry[];

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
