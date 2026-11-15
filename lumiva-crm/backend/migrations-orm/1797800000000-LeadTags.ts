import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Метки лидов: leads.tags — ключи справочника lead_tag (crm_dictionary_items), чтобы переименование
 * и цвет метки менялись в настройках компании и сразу были видны у всех лидов.
 */
export class LeadTags1797800000000 implements MigrationInterface {
  name = 'LeadTags1797800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "tags" text[] NOT NULL DEFAULT '{}'`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_leads_tags" ON "leads" USING GIN ("tags")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "IDX_leads_tags"`);
    await q.query(`ALTER TABLE "leads" DROP COLUMN IF EXISTS "tags"`);
  }
}
