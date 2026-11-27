import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * Покупка, созданная у провайдера, который не возвращает наши метаданные надёжно
 * (WayForPay — только orderReference; Paddle — custom_data есть, но возврат пользователя
 * и public-страница чекаута работают по id транзакции). Храним связку ref → что оплачено,
 * как iyzico_billing_checkouts, но общей таблицей для новых провайдеров.
 */
@Entity('billing_provider_checkouts')
export class BillingProviderCheckout {
  /** `${provider}:${externalId}` — paddle:txn_…, wayforpay:<orderReference> */
  @PrimaryColumn({ type: 'varchar', length: 200 })
  ref: string;

  @Column({ type: 'varchar', length: 16 })
  provider: string;

  @Column({ type: 'uuid' })
  tenantId: string;

  @Column({ type: 'varchar', length: 32 })
  plan: string;

  @Column({ type: 'varchar', length: 16 })
  period: string;

  @Column({ type: 'varchar', length: 32, nullable: true })
  purchaseType: string | null;

  @Column({ type: 'int', nullable: true })
  extraSlots: number | null;

  @Column({ type: 'jsonb', nullable: true })
  meta: Record<string, string> | null;

  /** Сумма/валюта, которые мы выставили — сверяем с ответом провайдера перед активацией. */
  @Column({ type: 'int' })
  amountMinor: number;

  @Column({ type: 'varchar', length: 3 })
  currency: string;

  @Column({ type: 'text' })
  successUrl: string;

  @Column({ type: 'text' })
  cancelUrl: string;

  @Column({ type: 'varchar', length: 16, default: 'pending' })
  status: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
