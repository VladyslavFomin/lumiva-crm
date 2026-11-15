// src/esign/esign-sequence-counter.entity.ts
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** Per-tenant document settings + running counter for {CONTRACT_NO} — auto-assigned sequentially at issue time
 * (never typed by hand), so contract numbers never collide or go out of order. One row per
 * tenant, created lazily on first use. `nextContractSeq` is the number the NEXT issued
 * document consuming {CONTRACT_NO} will receive; starts at 401. */
@Entity('esign_sequence_counters')
export class EsignSequenceCounter {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  tenantId: string;

  /** Фактически — ПОСЛЕДНИЙ выданный номер (имя историческое): следующий = это значение + 1. */
  @Column({ type: 'int', default: 401 })
  nextContractSeq: number;

  /** Формат номера: {N} — порядковый номер (дополняется нулями до padDigits), {YYYY}/{YY}/{MM} — дата выдачи. */
  @Column({ type: 'varchar', length: 64, default: '{N}' })
  numberFormat: string;

  @Column({ type: 'int', default: 7 })
  padDigits: number;

  /** С нового года нумерация начинается с 1. */
  @Column({ type: 'boolean', default: false })
  resetYearly: boolean;

  /** Год последней выдачи номера (для ежегодного сброса). */
  @Column({ type: 'int', nullable: true })
  seqYear: number | null;

  /** Налог в КП по умолчанию, %. */
  @Column({ type: 'numeric', precision: 5, scale: 2, nullable: true })
  defaultTaxPercent: string | null;

  /** Срок действия КП по умолчанию, дней. */
  @Column({ type: 'int', nullable: true })
  quoteValidDays: number | null;

  /** Округление итога КП: 'whole' — до целых, null — до копеек. */
  @Column({ type: 'varchar', length: 8, nullable: true })
  totalRounding: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
