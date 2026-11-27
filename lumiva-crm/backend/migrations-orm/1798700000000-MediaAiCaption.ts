import { MigrationInterface, QueryRunner } from 'typeorm';

/** Описание фото/видео медиатеки для ИИ (SMM: ИИ сам выбирает настоящие фото в посты). */
export class MediaAiCaption1798700000000 implements MigrationInterface {
  name = 'MediaAiCaption1798700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "media_files" ADD COLUMN IF NOT EXISTS "aiCaption" text`);
    await q.query(`ALTER TABLE "media_files" ADD COLUMN IF NOT EXISTS "aiCaptionAt" timestamptz`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "media_files" DROP COLUMN IF EXISTS "aiCaptionAt"`);
    await q.query(`ALTER TABLE "media_files" DROP COLUMN IF EXISTS "aiCaption"`);
  }
}
