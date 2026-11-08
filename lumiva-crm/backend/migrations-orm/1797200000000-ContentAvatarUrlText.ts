import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Аватары профилей (Threads, Instagram и др.) приходят подписанными CDN-ссылками длиннее 600 символов —
 * подключение Threads падало на «value too long for type character varying(600)». Обрезать нельзя (ломается подпись).
 */
export class ContentAvatarUrlText1797200000000 implements MigrationInterface {
  name = 'ContentAvatarUrlText1797200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "content_connections" ALTER COLUMN "avatar_url" TYPE text`);
    await q.query(`ALTER TABLE "content_channels" ALTER COLUMN "avatar_url" TYPE text`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "content_connections" ALTER COLUMN "avatar_url" TYPE varchar(600) USING left("avatar_url", 600)`);
    await q.query(`ALTER TABLE "content_channels" ALTER COLUMN "avatar_url" TYPE varchar(600) USING left("avatar_url", 600)`);
  }
}
