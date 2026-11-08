import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('ai_usage_logs')
@Index(['tenantId', 'createdAt'])
export class AiUsageLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  tenantId: string;

  @Column({ type: 'uuid', nullable: true })
  userId: string | null;

  @Column({ type: 'varchar', length: 32 })
  kind: 'chat' | 'image' | 'embedding' | 'audio';

  @Column({ type: 'varchar', length: 128, nullable: true })
  model: string | null;

  @Column({ type: 'int', default: 0 })
  promptTokens: number;

  @Column({ type: 'int', default: 0 })
  completionTokens: number;

  /** Списано с квоты Lumiva (центы). У расхода по своему ключу — 0 (см. byokMicros). */
  @Column({ type: 'int', default: 0 })
  costCents: number;

  @Column({ type: 'text', nullable: true })
  sessionId: string | null;

  /** ИИ-офис: расход отдела / задачи (колонки — ai-office-schema.service.ts) */
  @Column({ name: 'department_id', type: 'uuid', nullable: true })
  departmentId: string | null;

  @Column({ name: 'office_task_id', type: 'uuid', nullable: true })
  officeTaskId: string | null;

  /** Свой ключ (integration_connections.id), если запрос шёл не на ключе платформы. */
  @Column({ name: 'connection_id', type: 'uuid', nullable: true })
  connectionId: string | null;

  @Column({ type: 'varchar', length: 16, nullable: true })
  provider: string | null;

  /** chat | employee | office | helper | other — откуда пришёл расход. */
  @Column({ type: 'varchar', length: 16, nullable: true })
  source: string | null;

  /** Оценка стоимости по своему ключу, USD × 1e6 (провайдер списывает с клиента напрямую). */
  @Column({ name: 'byok_micros', type: 'bigint', default: 0, transformer: { to: (v: number) => v, from: (v: string | null) => Number(v ?? 0) } })
  byokMicros: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
