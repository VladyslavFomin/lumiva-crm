import { MigrationInterface, QueryRunner } from 'typeorm';

/** Проекты ↔ Медиа: папка медиатеки, подключённая к проекту/сделке (без копирования файлов) */
export class ProjectMediaFolders1797600000000 implements MigrationInterface {
  name = 'ProjectMediaFolders1797600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "project_media_folders" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
      "projectId" uuid NOT NULL REFERENCES "crm_projects"("id") ON DELETE CASCADE,
      "folderId" uuid NOT NULL REFERENCES "media_folders"("id") ON DELETE CASCADE,
      "mode" varchar(8) NOT NULL DEFAULT 'edit',
      "createdByUserId" uuid NULL,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "UQ_project_media_folder" UNIQUE ("projectId", "folderId")
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_project_media_folders_project" ON "project_media_folders" ("tenantId", "projectId")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_project_media_folders_folder" ON "project_media_folders" ("tenantId", "folderId")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "project_media_folders"`);
  }
}
