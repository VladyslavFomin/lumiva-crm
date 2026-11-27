import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

@Entity('google_places_budgets')
export class GooglePlacesBudget {
  @PrimaryColumn({ type: 'varchar', length: 64 })
  scopeId: string;

  @PrimaryColumn({ type: 'varchar', length: 7 })
  periodYm: string;

  @Column({ type: 'numeric', precision: 12, scale: 6, default: 0 })
  spentUsd: string;

  @Column({ type: 'timestamptz', nullable: true })
  warningSentAt: Date | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
