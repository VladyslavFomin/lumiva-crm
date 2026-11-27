import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('google_places_request_locks')
export class GooglePlacesRequestLock {
  @PrimaryColumn({ type: 'varchar', length: 128 })
  lockKey: string;

  @Column({ type: 'uuid' })
  ownerToken: string;

  @Column({ type: 'timestamptz' })
  lockedUntil: Date;
}
