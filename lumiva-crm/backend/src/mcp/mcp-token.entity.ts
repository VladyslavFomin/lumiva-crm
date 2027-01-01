import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/** read — только чтение; read_write — ещё создание и изменение записей (без удаления и рассылок). */
export type McpTokenScope = 'read' | 'read_write';

/**
 * Личный токен сотрудника для MCP. В отличие от api_tokens привязан к пользователю, а не к компании:
 * инструменты проверяют его роль, личные права и видимость данных. Сам токен не хранится — только sha256.
 */
@Entity('mcp_tokens')
@Index('mcp_tokens_tenant_user_idx', ['tenantId', 'userId'])
export class McpToken {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  tenantId: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Index('mcp_tokens_hash_uq', { unique: true })
  @Column({ type: 'varchar', length: 64, select: false })
  tokenHash: string;

  /** Последние символы токена — чтобы узнать его в списке. */
  @Column({ type: 'varchar', length: 8 })
  tokenHint: string;

  @Column({ type: 'varchar', length: 16, default: 'read' })
  scope: McpTokenScope;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  lastUsedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
