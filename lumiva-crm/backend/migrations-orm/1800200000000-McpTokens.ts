import { MigrationInterface, QueryRunner } from 'typeorm';

/** Личные токены сотрудников для подключения CRM к Claude и другим MCP-клиентам. Хранится только sha256. */
export class McpTokens1800200000000 implements MigrationInterface {
  name = 'McpTokens1800200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "mcp_tokens" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tenantId" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
        "userId" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "name" varchar(80) NOT NULL,
        "tokenHash" varchar(64) NOT NULL,
        "tokenHint" varchar(8) NOT NULL,
        "scope" varchar(16) NOT NULL DEFAULT 'read',
        "expiresAt" timestamptz NOT NULL,
        "lastUsedAt" timestamptz,
        "createdAt" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "mcp_tokens_hash_uq" ON "mcp_tokens" ("tokenHash")`,
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS "mcp_tokens_tenant_user_idx" ON "mcp_tokens" ("tenantId", "userId")`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "mcp_tokens"`);
  }
}
