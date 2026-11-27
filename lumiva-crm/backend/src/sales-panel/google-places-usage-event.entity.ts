import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('google_places_usage_events')
@Index('idx_google_places_usage_scope_method', ['scopeId', 'method', 'createdAt'])
@Index('idx_google_places_usage_user_method', ['scopeId', 'userId', 'method', 'createdAt'])
export class GooglePlacesUsageEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 64 })
  scopeId: string;

  @Column({ type: 'uuid', nullable: true })
  tenantId: string | null;

  @Column({ type: 'varchar', length: 128 })
  userId: string;

  @Column({ type: 'varchar', length: 32 })
  source: string;

  @Column({ type: 'varchar', length: 8 })
  apiVersion: 'legacy' | 'new';

  @Column({ type: 'varchar', length: 16 })
  method: 'search' | 'details';

  @Column({ type: 'text' })
  fieldMask: string;

  @Column({ type: 'text', array: true })
  skuNames: string[];

  @Column({ type: 'numeric', precision: 12, scale: 6 })
  estimatedCostUsd: string;

  @Column({ type: 'varchar', length: 16, default: 'reserved' })
  status: 'reserved' | 'succeeded' | 'failed';

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
