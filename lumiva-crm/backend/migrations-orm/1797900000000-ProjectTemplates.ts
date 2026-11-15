import { MigrationInterface, QueryRunner } from 'typeorm';

/** Шаблоны проектов и сделок компании: поля, статус, метки и задачи со сроком «через N дней». */
export class ProjectTemplates1797900000000 implements MigrationInterface {
  name = 'ProjectTemplates1797900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "crm_project_templates" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
      "kind" varchar(16) NOT NULL DEFAULT 'project',
      "name" varchar(120) NOT NULL,
      "payload" jsonb NOT NULL DEFAULT '{}',
      "order" integer NOT NULL DEFAULT 0,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_crm_project_templates_tenant_kind" ON "crm_project_templates" ("tenantId", "kind")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "crm_project_templates"`);
  }
}
