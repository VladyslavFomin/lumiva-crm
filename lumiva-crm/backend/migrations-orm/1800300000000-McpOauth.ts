import { MigrationInterface, QueryRunner } from 'typeorm';

/** Вход в MCP через OAuth: подключения живут в mcp_tokens рядом с личными токенами, коды — в отдельной таблице. */
export class McpOauth1800300000000 implements MigrationInterface {
  name = 'McpOauth1800300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "mcp_tokens"
        ALTER COLUMN "tokenHash" DROP NOT NULL,
        ADD COLUMN IF NOT EXISTS "clientHash" varchar(64),
        ADD COLUMN IF NOT EXISTS "refreshGen" integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "refreshedAt" timestamptz
    `);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "mcp_oauth_codes" (
        "codeHash" varchar(64) PRIMARY KEY,
        "tokenId" uuid NOT NULL,
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "userId" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "clientHash" varchar(64) NOT NULL,
        "clientName" varchar(80) NOT NULL,
        "redirectUri" text NOT NULL,
        "codeChallenge" varchar(64) NOT NULL,
        "scope" varchar(16) NOT NULL,
        "expiresAt" timestamptz NOT NULL,
        "usedAt" timestamptz
      )
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "mcp_oauth_codes"`);
    await q.query(`DELETE FROM "mcp_tokens" WHERE "tokenHash" IS NULL`);
    await q.query(`
      ALTER TABLE "mcp_tokens"
        ALTER COLUMN "tokenHash" SET NOT NULL,
        DROP COLUMN IF EXISTS "clientHash",
        DROP COLUMN IF EXISTS "refreshGen",
        DROP COLUMN IF EXISTS "refreshedAt"
    `);
  }
}
