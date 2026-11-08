import { MigrationInterface, QueryRunner } from 'typeorm';

/** Медиа: где лежат байты файла — диск сервера (local) или облако Backblaze B2 (s3). Старые файлы — local. */
export class MediaStorageBackend1797400000000 implements MigrationInterface {
  name = 'MediaStorageBackend1797400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "media_files" ADD COLUMN IF NOT EXISTS "storageBackend" varchar(8) NOT NULL DEFAULT 'local'`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_media_files_backend" ON "media_files" ("tenantId", "storageBackend")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "IDX_media_files_backend"`);
    await q.query(`ALTER TABLE "media_files" DROP COLUMN IF EXISTS "storageBackend"`);
  }
}
