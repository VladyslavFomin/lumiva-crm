import { MigrationInterface, QueryRunner } from 'typeorm';

export class ProspectingSegmentOffer1800100000000 implements MigrationInterface {
  name = 'ProspectingSegmentOffer1800100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "prospect_outreach" ADD COLUMN IF NOT EXISTS "segmentOffer" text NOT NULL DEFAULT ''`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "prospect_outreach" DROP COLUMN IF EXISTS "segmentOffer"`);
  }
}
