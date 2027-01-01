import { Column, Entity, PrimaryColumn } from 'typeorm';
import type { McpTokenScope } from './mcp-token.entity';

/** Одноразовый код авторизации OAuth (живёт минуты). Хранится только sha256. */
@Entity('mcp_oauth_codes')
export class McpOauthCode {
  @PrimaryColumn({ type: 'varchar', length: 64 })
  codeHash: string;

  /** id будущего подключения в mcp_tokens: при повторном предъявлении кода его отзываем. */
  @Column({ type: 'uuid' })
  tokenId: string;

  @Column({ type: 'uuid' })
  tenantId: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 64 })
  clientHash: string;

  @Column({ type: 'varchar', length: 80 })
  clientName: string;

  @Column({ type: 'text' })
  redirectUri: string;

  @Column({ type: 'varchar', length: 64 })
  codeChallenge: string;

  @Column({ type: 'varchar', length: 16 })
  scope: McpTokenScope;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  usedAt: Date | null;
}
