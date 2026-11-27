import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, UpdateDateColumn } from 'typeorm';

@Entity('google_places_search_cache')
@Index('idx_google_places_search_cache_expiry', ['expiresAt'])
export class GooglePlacesSearchCache {
  @PrimaryColumn({ type: 'varchar', length: 64 })
  cacheKey: string;

  @Column({ type: 'varchar', length: 64 })
  scopeId: string;

  @Column({ type: 'jsonb' })
  response: Record<string, unknown>;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
