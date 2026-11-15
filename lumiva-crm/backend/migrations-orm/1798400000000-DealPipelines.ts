import { MigrationInterface, QueryRunner } from 'typeorm';

/** Несколько воронок сделок: доп. воронки + привязка сделки к воронке (null — основная). */
export class DealPipelines1798400000000 implements MigrationInterface {
  name = 'DealPipelines1798400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "crm_deal_pipelines" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "name" varchar(80) NOT NULL,
        "statusKind" varchar(16) NOT NULL,
        "order" int NOT NULL DEFAULT 0,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_deal_pipelines_tenant_kind" ON "crm_deal_pipelines" ("tenantId", "statusKind")`);
    await q.query(`ALTER TABLE "crm_projects" ADD COLUMN IF NOT EXISTS "pipeline_id" uuid NULL REFERENCES "crm_deal_pipelines"("id") ON DELETE SET NULL`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_crm_projects_pipeline" ON "crm_projects" ("pipeline_id") WHERE "pipeline_id" IS NOT NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "crm_projects" DROP COLUMN IF EXISTS "pipeline_id"`);
    await q.query(`DROP TABLE IF EXISTS "crm_deal_pipelines"`);
  }
}
