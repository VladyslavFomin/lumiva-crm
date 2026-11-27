import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Автопилот куратора (2026-11-22): пост с ценами/акциями ждёт владельца даже в утверждённом куратором плане
 * и в канале «Авто» сам не выходит. content_posts — snake_case.
 */
export class AiCuratorAutopilot1798900000000 implements MigrationInterface {
  name = 'AiCuratorAutopilot1798900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE content_posts ADD COLUMN IF NOT EXISTS owner_hold boolean NOT NULL DEFAULT false`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE content_posts DROP COLUMN IF EXISTS owner_hold`);
  }
}
