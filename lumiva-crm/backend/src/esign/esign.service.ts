// src/esign/esign.service.ts
import { effectiveDateFormat, formatCompanyToday } from '../company-time/company-format';
import { companyTimezone } from '../company-time/company-time';
import { CrmDictionariesService } from '../crm-dictionaries/crm-dictionaries.service';
import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ModuleRef } from '@nestjs/core';
import { In, Repository } from 'typeorm';
import * as fs from 'fs/promises';
import { dirname } from 'path';
import { EsignDocument } from './esign-document.entity';
import { EsignTemplate } from './esign-template.entity';
import { EsignSequenceCounter } from './esign-sequence-counter.entity';
import { ESIGN_DEFAULT_TEMPLATES, quoteTemplateFor } from './esign-default-templates';
import { ESIGN_AUTO_KEYS, ESIGN_ITEM_KEYS, ESIGN_KEY_GROUPS, ESIGN_QUOTE_KEY_SET, ESIGN_SEQUENCE_KEYS, extractKeys, renderKeys } from './esign-keys';
import { buildLegalRequisitesText } from '../common/legal-requisites';
import { computeItemValues, ESIGN_QUOTE_PARAM_KEYS, parsePercent, type EsignDocumentItem, type EsignItemPick } from './esign-items';
import { Contact } from '../contacts/contact.entity';
import { Tenant } from '../tenants/tenant.entity';
import { Lead } from '../leads/lead.entity';
import { Company } from '../companies/company.entity';
import { Project } from '../projects/project.entity';
import { Sale } from '../sales/sale.entity';
import { User } from '../users/user.entity';
import { Product } from '../products/product.entity';
import { BookingService } from '../bookings/booking-service.entity';
import { StaffUser } from '../staff/staff-user.entity';
import { MailService } from '../mail/mail.service';
import { TenantMailService } from '../mail/tenant-mail.service';
import { tenantFrontend } from '../common/tenant-branding.util';
import { renderEsignPdf, type PdfHeader } from './esign-pdf.util';
import { signEsignToken, verifyEsignToken } from './esign-token.util';
import { extractRelativePathFromPublicUrl, joinUploadsAbsolute } from '../common/uploads-root.util';
import { StorageQuotaService } from '../storage-quota/storage-quota.service';

export type EsignLinkType = 'lead' | 'company' | 'project';

function sanitizeFileName(s: string): string {
  const cleaned = s
    .replace(/[^\p{L}\p{N}\s.-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
  return cleaned.slice(0, 120) || 'document';
}

function parseAmount(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/[\s ]/g, '')
    .replace(',', '.')
    .replace(/[^\d.]/g, '');
  if (!cleaned) return null;
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n.toFixed(2) : null;
}

/** Номер документа по формату компании: {N} — порядковый номер с нулями до pad, {YYYY}/{YY}/{MM} — дата выдачи. */
export function formatDocNumber(format: string, pad: number, seq: number, at: Date): string {
  const n = String(seq).padStart(Math.max(1, Math.min(10, pad || 1)), '0');
  const yyyy = String(at.getFullYear());
  return (format || '{N}')
    .replace(/\{YYYY\}/g, yyyy)
    .replace(/\{YY\}/g, yyyy.slice(-2))
    .replace(/\{MM\}/g, String(at.getMonth() + 1).padStart(2, '0'))
    .replace(/\{N\}/g, n);
}

@Injectable()
export class EsignService {
  constructor(
    private readonly crmDictionaries: CrmDictionariesService,
    @InjectRepository(EsignDocument) private readonly docRepo: Repository<EsignDocument>,
    @InjectRepository(EsignTemplate) private readonly templateRepo: Repository<EsignTemplate>,
    @InjectRepository(EsignSequenceCounter) private readonly sequenceRepo: Repository<EsignSequenceCounter>,
    @InjectRepository(Contact) private readonly contactRepo: Repository<Contact>,
    @InjectRepository(Tenant) private readonly tenantRepo: Repository<Tenant>,
    @InjectRepository(Lead) private readonly leadRepo: Repository<Lead>,
    @InjectRepository(Company) private readonly companyRepo: Repository<Company>,
    @InjectRepository(Project) private readonly projectRepo: Repository<Project>,
    @InjectRepository(Sale) private readonly saleRepo: Repository<Sale>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    @InjectRepository(Product) private readonly productRepo: Repository<Product>,
    @InjectRepository(BookingService) private readonly bookingServiceRepo: Repository<BookingService>,
    @InjectRepository(StaffUser) private readonly staffUserRepo: Repository<StaffUser>,
    private readonly mail: MailService,
    private readonly tenantMail: TenantMailService,
    private readonly storageQuota: StorageQuotaService,
    private readonly moduleRef: ModuleRef,
  ) {}

  /** Letterhead (logo + name + requisites) — used for commercial offers only; contracts carry
   * the parties' requisites in their own text, so a header there would duplicate them. */
  private async pdfHeaderFor(doc: Pick<EsignDocument, 'tenantId' | 'extraFields'>): Promise<PdfHeader | null> {
    if (doc.extraFields?.IS_QUOTE !== '1') return null;
    const tenant = await this.tenantRepo.findOne({ where: { id: doc.tenantId } });
    if (!tenant) return null;
    const rel = tenant.logoUrl ? extractRelativePathFromPublicUrl(tenant.logoUrl) : null;
    return {
      orgName: tenant.name,
      requisites: buildLegalRequisitesText(tenant.legalRequisites) || tenant.documentRequisites || null,
      logoPath: rel ? joinUploadsAbsolute(rel) : null,
    };
  }

  /** Open (not won/lost, not in trash) leads of a contact — what a КП can be attached to. */
  async getLeadOptions(tenantId: string, contactId: string) {
    if (!contactId) return [];
    const leads = await this.leadRepo.find({ where: { contactId, tenantId } as any, order: { createdAt: 'DESC' } as any, take: 20 });
    const leadOutcomes = await this.crmDictionaries.leadOutcomes(tenantId);
    return leads
      .filter((l: any) => !leadOutcomes.isClosed(l.status) && !(l.meta as any)?.deleted && !(l.meta as any)?.archived)
      .map((l: any) => ({ id: l.id, name: l.name || 'Лид', status: l.status, amount: String(l.amount ?? '0'), currency: l.currency || '' }));
  }

  /** A signed КП attached to a lead closes the deal: lead → "won" with the offer's amount.
   * Goes through LeadsService so status history and automations fire as for a manual change.
   * Never throws — signing must succeed even if the lead update doesn't. */
  private async applySignedQuoteToLead(doc: EsignDocument) {
    if (doc.extraFields?.IS_QUOTE !== '1' || doc.entityType !== 'lead' || !doc.entityId) return;
    try {
      const { LeadsService } = await import('../leads/leads.service.js');
      const { LeadActivityService } = await import('../leads/lead-activity.service.js');
      const leads = this.moduleRef.get(LeadsService, { strict: false });
      const activity = this.moduleRef.get(LeadActivityService, { strict: false });
      const lead = await this.leadRepo.findOne({ where: { id: doc.entityId, tenantId: doc.tenantId } });
      if (!lead) return;
      const no = doc.extraFields?.CONTRACT_NO ? ` № ${doc.extraFields.CONTRACT_NO}` : '';
      const sum = doc.amount ? ` — ${Number(doc.amount).toLocaleString('ru-RU', { minimumFractionDigits: 2 })} ${doc.currency || ''}` : '';
      if (!(await this.crmDictionaries.leadOutcomes(doc.tenantId)).isWon(lead.status)) {
        await leads.updateForTenant(doc.tenantId, lead.id, {
          status: 'won',
          ...(doc.amount ? { amount: doc.amount, currency: doc.currency || lead.currency } : {}),
        } as any);
      }
      await activity.add({
        tenantId: doc.tenantId,
        leadId: lead.id,
        type: 'comment',
        comment: `КП${no} подписано клиентом (${doc.signerName || ''})${sum}`,
      });
    } catch (e) {
      console.error('[esign] failed to update lead after signed КП', e);
    }
  }

  private async noteDeclinedQuoteOnLead(doc: EsignDocument) {
    if (doc.extraFields?.IS_QUOTE !== '1' || doc.entityType !== 'lead' || !doc.entityId) return;
    try {
      const { LeadActivityService } = await import('../leads/lead-activity.service.js');
      const activity = this.moduleRef.get(LeadActivityService, { strict: false });
      const no = doc.extraFields?.CONTRACT_NO ? ` № ${doc.extraFields.CONTRACT_NO}` : '';
      await activity.add({ tenantId: doc.tenantId, leadId: doc.entityId, type: 'comment', comment: `КП${no} отклонено клиентом` });
    } catch (e) {
      console.error('[esign] failed to note declined КП on lead', e);
    }
  }

  private get secret(): string {
    const s = process.env.JWT_SECRET;
    if (!s) throw new UnauthorizedException('Esign auth misconfigured');
    return s;
  }

  /** enforceQuota=false только для подписи контрагентом: внешний подписант не должен упираться в лимит компании. */
  private async writePdf(
    tenantId: string,
    documentId: string,
    suffix: 'draft' | 'signed',
    buffer: Buffer,
    enforceQuota = true,
  ): Promise<string> {
    const relPath = `esign/${tenantId}/${documentId}-${suffix}.pdf`;
    const absPath = joinUploadsAbsolute(relPath);
    if (enforceQuota) {
      // Перезапись черновика заменяет старый файл — считаем только прирост.
      const prev = await fs.stat(absPath).then((st) => st.size).catch(() => 0);
      await this.storageQuota.assertCanAdd(tenantId, buffer.length - prev);
    }
    await fs.mkdir(dirname(absPath), { recursive: true });
    await fs.writeFile(absPath, buffer);
    return `/v1/uploads/${relPath}`;
  }

  private repoForLinkType(type: EsignLinkType): Repository<{ id: string; name: string | null; tenantId: string | null }> {
    if (type === 'lead') return this.leadRepo as any;
    if (type === 'company') return this.companyRepo as any;
    return this.projectRepo as any;
  }

  private async resolveEntityLabel(tenantId: string, type: string | null, id: string | null): Promise<string | null> {
    if (!type || !id) return null;
    if (type !== 'lead' && type !== 'company' && type !== 'project') return null;
    const repo = this.repoForLinkType(type);
    const row = await repo.findOne({ where: { id, tenantId } as any });
    return row?.name || null;
  }

  async searchLinkEntities(tenantId: string, type: EsignLinkType, search?: string) {
    if (type !== 'lead' && type !== 'company' && type !== 'project') throw new BadRequestException('Неизвестный тип привязки');
    const repo = this.repoForLinkType(type);
    const qb = repo.createQueryBuilder('e').where('e.tenantId = :tenantId', { tenantId }).andWhere('e.name IS NOT NULL');
    if (search?.trim()) qb.andWhere('e.name ILIKE :s', { s: `%${search.trim()}%` });
    const rows = await qb.orderBy('e.name', 'ASC').limit(10).getMany();
    return rows.map((r: any) => ({ id: r.id, name: r.name }));
  }

  // ========= {KEY} resolution =========

  getKeyCatalog() {
    return ESIGN_KEY_GROUPS;
  }

  private contactDisplayName(contact: Contact): string {
    return contact.fullName || [contact.firstName, contact.lastName].filter(Boolean).join(' ');
  }

  private async resolveAutoValues(tenantId: string, contactId: string | null, userId: string | null): Promise<Record<string, string>> {
    const [contact, tenant, user] = await Promise.all([
      contactId ? this.contactRepo.findOne({ where: { id: contactId, tenantId }, relations: ['company'] }) : Promise.resolve(null),
      this.tenantRepo.findOne({ where: { id: tenantId } }),
      userId ? this.userRepo.findOne({ where: { id: userId } }) : Promise.resolve(null),
    ]);

    const values: Record<string, string> = {};
    if (contact) {
      const name = this.contactDisplayName(contact);
      values.NAME = name || '';
      values.FIRST_NAME = contact.firstName || (name ? name.split(' ')[0] : '');
      values.PHONE = contact.phone || '';
      values.EMAIL = contact.email || '';
      values.ADDRESS = contact.address || '';
      values.PASSPORT = (contact.customFields?.passport as string) || '';
      values.COMPANY = contact.company?.name || '';
      values.TAX_ID = contact.company?.taxId || (contact.customFields?.taxId as string) || '';
      values.COMPANY_REQUISITES = buildLegalRequisitesText(contact.company?.legalRequisites) || '';
    }
    // {ORG_NAME}/{ORG_TAX}/{MANAGER} come straight from the tenant's real "Настройки компании"
    // page — filled in once there, not in a separate esign-only settings screen.
    values.ORG_NAME = tenant?.name || '';
    values.ORG_TAX = buildLegalRequisitesText(tenant?.legalRequisites) || tenant?.documentRequisites || '';
    values.MANAGER = tenant?.documentManagerName || user?.name || '';
    values.TODAY = formatCompanyToday(effectiveDateFormat(tenant), companyTimezone(tenant));
    return values;
  }

  /** Read-only peek at the number the *next* document consuming {CONTRACT_NO} will get —
   * for UI display only, doesn't reserve it (concurrent issues can still race past a preview).
   * The stored nextContractSeq is the LAST used number (see entity), so the next one is +1. */
  async previewNextContractNumber(tenantId: string): Promise<string> {
    const row = await this.sequenceRepo.findOne({ where: { tenantId } });
    const now = new Date();
    const seq = !row ? 401 : row.resetYearly && row.seqYear !== null && row.seqYear !== now.getFullYear() ? 1 : row.nextContractSeq + 1;
    return formatDocNumber(row?.numberFormat || '{N}', row?.padDigits ?? 7, seq, now);
  }

  /** Atomically claims the next {CONTRACT_NO} for this tenant — single UPDATE...RETURNING (or
   * INSERT on first use), safe under concurrent issuance since Postgres serializes per-row.
   * With resetYearly the counter restarts at 1 in a new calendar year. */
  private async consumeNextContractNumber(tenantId: string): Promise<string> {
    const now = new Date();
    const year = now.getFullYear();
    const rows: Array<{ nextContractSeq: number; numberFormat: string; padDigits: number }> = await this.sequenceRepo.manager.query(
      `INSERT INTO "esign_sequence_counters" ("id", "tenantId", "nextContractSeq", "seqYear", "createdAt", "updatedAt")
       VALUES (gen_random_uuid(), $1, 401, $2, now(), now())
       ON CONFLICT ("tenantId") DO UPDATE SET
         "nextContractSeq" = CASE
           WHEN "esign_sequence_counters"."resetYearly" AND "esign_sequence_counters"."seqYear" IS DISTINCT FROM $2 THEN 1
           ELSE "esign_sequence_counters"."nextContractSeq" + 1 END,
         "seqYear" = $2,
         "updatedAt" = now()
       RETURNING "nextContractSeq", "numberFormat", "padDigits"`,
      [tenantId, year],
    );
    const r = rows[0];
    return formatDocNumber(r?.numberFormat || '{N}', r?.padDigits ?? 7, r?.nextContractSeq ?? 401, now);
  }

  /* ===== настройки документов (Настройки → «Настройка CRM» → Документы) ===== */

  async getDocumentSettings(tenantId: string) {
    const row = await this.sequenceRepo.findOne({ where: { tenantId } });
    const now = new Date();
    const nextNumber = !row ? 401 : row.resetYearly && row.seqYear !== null && row.seqYear !== now.getFullYear() ? 1 : row.nextContractSeq + 1;
    return {
      numberFormat: row?.numberFormat || '{N}',
      padDigits: row?.padDigits ?? 7,
      resetYearly: !!row?.resetYearly,
      nextNumber,
      preview: formatDocNumber(row?.numberFormat || '{N}', row?.padDigits ?? 7, nextNumber, now),
      defaultTaxPercent: row?.defaultTaxPercent != null ? Number(row.defaultTaxPercent) : null,
      quoteValidDays: row?.quoteValidDays ?? null,
      totalRounding: (row?.totalRounding === 'whole' ? 'whole' : null) as 'whole' | null,
    };
  }

  async saveDocumentSettings(tenantId: string, body: Record<string, unknown>) {
    const cur = await this.getDocumentSettings(tenantId);
    const patch: Record<string, unknown> = {};
    if (body.numberFormat !== undefined) {
      const f = String(body.numberFormat ?? '').trim().slice(0, 64);
      if (!f.includes('{N}')) throw new BadRequestException('В формате номера должен быть {N} — порядковый номер');
      if (/[<>]/.test(f)) throw new BadRequestException('Недопустимые символы в формате номера');
      patch.numberFormat = f;
    }
    if (body.padDigits !== undefined) {
      const n = Math.round(Number(body.padDigits));
      if (!Number.isFinite(n) || n < 1 || n > 10) throw new BadRequestException('Цифр в номере: от 1 до 10');
      patch.padDigits = n;
    }
    if (body.resetYearly !== undefined) patch.resetYearly = !!body.resetYearly;
    if (body.defaultTaxPercent !== undefined) {
      if (body.defaultTaxPercent === null || body.defaultTaxPercent === '') patch.defaultTaxPercent = null;
      else {
        const n = Number(String(body.defaultTaxPercent).replace(',', '.'));
        if (!Number.isFinite(n) || n < 0 || n > 100) throw new BadRequestException('Налог: от 0 до 100%');
        patch.defaultTaxPercent = n.toFixed(2);
      }
    }
    if (body.quoteValidDays !== undefined) {
      if (body.quoteValidDays === null || body.quoteValidDays === '') patch.quoteValidDays = null;
      else {
        const n = Math.round(Number(body.quoteValidDays));
        if (!Number.isFinite(n) || n < 1 || n > 365) throw new BadRequestException('Срок действия КП: от 1 до 365 дней');
        patch.quoteValidDays = n;
      }
    }
    if (body.totalRounding !== undefined) {
      if (body.totalRounding !== null && body.totalRounding !== '' && body.totalRounding !== 'whole') throw new BadRequestException('Округление: whole или пусто');
      patch.totalRounding = body.totalRounding || null;
    }
    if (body.nextNumber !== undefined) {
      const n = Math.round(Number(body.nextNumber));
      if (!Number.isFinite(n) || n < 1 || n > 99_999_999) throw new BadRequestException('Следующий номер: от 1');
      // Уменьшить номер можно только вместе со сменой формата — иначе номера повторятся.
      const formatChanged = patch.numberFormat !== undefined && patch.numberFormat !== cur.numberFormat;
      if (n < cur.nextNumber && !formatChanged) {
        throw new BadRequestException(`Номер ${n} меньше уже выданных — иначе номера повторятся. Укажите не меньше ${cur.nextNumber} или поменяйте формат.`);
      }
      patch.nextContractSeq = n - 1; // храним последний выданный
      patch.seqYear = new Date().getFullYear();
    }
    await this.sequenceRepo.manager.query(
      `INSERT INTO "esign_sequence_counters" ("id", "tenantId", "nextContractSeq", "createdAt", "updatedAt") VALUES (gen_random_uuid(), $1, 400, now(), now())
       ON CONFLICT ("tenantId") DO NOTHING`,
      [tenantId],
    );
    if (Object.keys(patch).length) await this.sequenceRepo.update({ tenantId }, patch as any);
    return this.getDocumentSettings(tenantId);
  }

  /** Candidate amounts for {AMOUNT} pulled from every place real money is tied to this contact
   * — Leads, Projects and Sales — so the issue wizard can offer a pick list instead of the user
   * having to remember which record has the right number. Most recent first, capped per source. */
  async getAmountSuggestions(tenantId: string, contactId: string) {
    const [leads, projects, sales] = await Promise.all([
      this.leadRepo.find({ where: { contactId, tenantId } as any, order: { createdAt: 'DESC' } as any, take: 5 }),
      this.projectRepo.find({ where: { contactId, tenantId } as any, order: { createdAt: 'DESC' } as any, take: 5 }),
      this.saleRepo.find({ where: { contactId, tenantId } as any, order: { createdAt: 'DESC' } as any, take: 5 }),
    ]);

    type Suggestion = { source: 'lead' | 'project' | 'sale'; refId: string; label: string; amount: string; currency: string; createdAt: Date };
    const suggestions: Suggestion[] = [
      ...leads
        .filter((l: any) => Number(l.amount) > 0)
        .map((l: any) => ({ source: 'lead' as const, refId: l.id, label: l.title || l.name || 'Лид', amount: String(l.amount), currency: l.currency || '', createdAt: l.createdAt })),
      ...projects
        .filter((p: any) => Number(p.amount) > 0)
        .map((p: any) => ({ source: 'project' as const, refId: p.id, label: p.name || 'Проект', amount: String(p.amount), currency: p.currency || '', createdAt: p.createdAt })),
      ...sales
        .filter((s: any) => Number(s.amount) > 0)
        .map((s: any) => ({
          source: 'sale' as const,
          refId: s.id,
          label: s.externalOrderNo || s.guestName || 'Продажа',
          amount: String(s.amount),
          currency: s.currency || '',
          createdAt: s.createdAt,
        })),
    ];
    suggestions.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return suggestions.map(({ createdAt, ...rest }) => rest);
  }

  async getAutoValues(tenantId: string, contactId: string | null, userId: string | null) {
    if (contactId) {
      const exists = await this.contactRepo.count({ where: { id: contactId, tenantId } });
      if (!exists) throw new NotFoundException('Клиент не найден');
    }
    return this.resolveAutoValues(tenantId, contactId, userId);
  }

  /** Resolves picked products/booking-services against the real catalog and snapshots them —
   * prices in a contract must come from the tenant's own data, never trust the client payload. */
  private async resolveItems(tenantId: string, picks: EsignItemPick[] | undefined): Promise<EsignDocumentItem[]> {
    if (!picks?.length) return [];
    const items: EsignDocumentItem[] = [];
    for (const pick of picks) {
      const quantity = pick.quantity == null ? 1 : Number(pick.quantity);
      if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000) {
        throw new BadRequestException('Некорректное количество в позиции');
      }
      const discountPercent = pick.discountPercent == null ? 0 : Number(pick.discountPercent);
      if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
        throw new BadRequestException('Скидка по позиции должна быть от 0 до 100%');
      }
      const qtyFields = { quantity: Math.round(quantity * 1000) / 1000, discountPercent: Math.round(discountPercent * 100) / 100 };
      if (pick.kind === 'product') {
        const p = await this.productRepo.findOne({ where: { id: pick.refId, tenantId } });
        if (!p) throw new BadRequestException('Товар не найден — возможно, он был удалён');
        items.push({ kind: 'product', refId: p.id, name: p.name, sku: p.sku, price: p.price, currency: p.currency, ...qtyFields });
      } else if (pick.kind === 'service') {
        const s = await this.bookingServiceRepo.findOne({ where: { id: pick.refId, tenantId } });
        if (!s) throw new BadRequestException('Услуга не найдена — возможно, она была удалена');
        let masterId = pick.masterId || null;
        if (!masterId && s.staffUserIds?.length === 1) masterId = s.staffUserIds[0];
        let masterName: string | null = null;
        if (masterId) {
          const su = await this.staffUserRepo.findOne({ where: { id: masterId, tenantId } });
          masterName = su?.fullName || null;
        }
        items.push({
          kind: 'service',
          refId: s.id,
          name: s.name,
          price: s.price,
          currency: s.currency,
          durationMinutes: s.durationMinutes,
          masterId,
          masterName,
          ...qtyFields,
        });
      } else {
        throw new BadRequestException('Неизвестный тип позиции');
      }
    }
    return items;
  }

  // ========= documents =========

  private decorateRow(d: EsignDocument, contactById: Map<string, Contact>, companyById: Map<string, Company>) {
    const contact = d.contactId ? contactById.get(d.contactId) : null;
    const linkedCompany = d.entityType === 'company' && d.entityId ? companyById.get(d.entityId) : null;
    return {
      id: d.id,
      kind: d.kind,
      status: d.status,
      source: d.source || 'generated',
      title: d.title,
      notes: d.notes,
      companyId: linkedCompany?.id || null,
      companyName: linkedCompany?.name || null,
      contactId: d.contactId,
      contactName: contact ? this.contactDisplayName(contact) : null,
      contactCompany: contact?.company?.name || linkedCompany?.name || null,
      docNo: d.extraFields?.CONTRACT_NO || null,
      amount: d.amount,
      currency: d.currency,
      fileName: d.fileName,
      fileSizeBytes: d.fileSizeBytes,
      pageCount: d.pageCount,
      sentAt: d.sentAt,
      viewedAt: d.viewedAt,
      signedAt: d.signedAt,
      createdAt: d.createdAt,
    };
  }

  async listDocuments(tenantId: string) {
    const docs = await this.docRepo.find({ where: { tenantId }, order: { createdAt: 'DESC' } });
    const contactIds = [...new Set(docs.map((d) => d.contactId).filter((id): id is string => !!id))];
    const contacts = contactIds.length ? await this.contactRepo.find({ where: { id: In(contactIds) }, relations: ['company'] }) : [];
    const contactById = new Map(contacts.map((c) => [c.id, c]));
    const companyIds = [...new Set(docs.filter((d) => d.entityType === 'company' && d.entityId).map((d) => d.entityId as string))];
    const companies = companyIds.length ? await this.companyRepo.find({ where: { id: In(companyIds), tenantId } }) : [];
    const companyById = new Map(companies.map((c) => [c.id, c]));
    return docs.map((d) => this.decorateRow(d, contactById, companyById));
  }

  async getDocument(tenantId: string, id: string) {
    const doc = await this.docRepo.findOne({ where: { id, tenantId } });
    if (!doc) throw new NotFoundException('Документ не найден');
    const contact = doc.contactId ? await this.contactRepo.findOne({ where: { id: doc.contactId }, relations: ['company'] }) : null;
    return {
      ...doc,
      contactName: contact ? this.contactDisplayName(contact) : null,
      contactCompany: contact?.company?.name || null,
      entityLabel: await this.resolveEntityLabel(doc.tenantId, doc.entityType, doc.entityId),
    };
  }

  /** Issues a document from a template: resolves {KEY}s from the client's card + org profile,
   * merges in the manually entered contract fields (the keys a template uses that aren't on
   * the client's card, e.g. {CONTRACT_NO}/{AMOUNT}/{SERVICE}), renders the PDF and stores it. */
  async issueDocument(
    tenantId: string,
    userId: string,
    input: { templateId: string; contactId: string; extraFields?: Record<string, string>; items?: EsignItemPick[]; leadId?: string | null },
  ) {
    const tpl = await this.templateRepo.findOne({ where: { id: input.templateId, tenantId } });
    if (!tpl) throw new NotFoundException('Шаблон не найден');
    if (!input.contactId) throw new BadRequestException('Выберите клиента');
    const contact = await this.contactRepo.findOne({ where: { id: input.contactId, tenantId }, relations: ['company'] });
    if (!contact) throw new BadRequestException('Клиент не найден');

    const needed = extractKeys(tpl.bodyTemplate);
    const [auto, resolvedItems] = await Promise.all([
      this.resolveAutoValues(tenantId, input.contactId, userId),
      this.resolveItems(tenantId, input.items),
    ]);
    if (needed.includes('CONTRACT_NO')) {
      auto.CONTRACT_NO = await this.consumeNextContractNumber(tenantId);
    }
    const tenant = await this.tenantRepo.findOne({ where: { id: tenantId } });
    const docSettings = await this.getDocumentSettings(tenantId);
    const quoteParams = {
      discountPercent: parsePercent(input.extraFields?.DISCOUNT_PERCENT),
      taxPercent: parsePercent(input.extraFields?.TAX_PERCENT),
      validUntil: input.extraFields?.VALID_UNTIL?.trim() || null,
      lang: tenant?.uiLanguage || null,
      dateFormat: effectiveDateFormat(tenant),
      rounding: docSettings.totalRounding,
    };
    const { values: itemValues, quoteError } = computeItemValues(resolvedItems, quoteParams);
    const isQuote = needed.some((k) => ESIGN_QUOTE_KEY_SET.has(k));
    if (isQuote && quoteError === 'mixed_currency') {
      throw new BadRequestException('Все позиции коммерческого предложения должны быть в одной валюте');
    }
    const manualKeys = needed.filter((k) => !ESIGN_AUTO_KEYS.has(k) && !ESIGN_ITEM_KEYS.has(k) && !ESIGN_SEQUENCE_KEYS.has(k));
    const extra: Record<string, string> = {};
    for (const k of manualKeys) {
      const v = input.extraFields?.[k];
      if (v && v.trim()) extra[k] = v.trim();
    }
    // Quote parameters aren't template placeholders, but they're needed to re-issue
    // ("Дублировать") the same offer, so they're kept alongside the manual fields.
    let leadId: string | null = null;
    if (isQuote) {
      for (const k of ESIGN_QUOTE_PARAM_KEYS) {
        const v = input.extraFields?.[k];
        if (v && v.trim()) extra[k] = v.trim();
      }
      extra.IS_QUOTE = '1';
      if (input.leadId) {
        const lead = await this.leadRepo.findOne({ where: { id: input.leadId, tenantId } });
        if (!lead) throw new BadRequestException('Лид не найден');
        leadId = lead.id;
      }
    }
    const values = { ...auto, ...itemValues, ...extra };
    if (isQuote && itemValues.VALID_UNTIL) values.VALID_UNTIL = itemValues.VALID_UNTIL;
    // Auto-assigned, not a manual field, but still worth keeping in extraFields so the
    // documents list ("docNo") and duplicate/audit trail can show it without re-deriving it.
    if (values.CONTRACT_NO) extra.CONTRACT_NO = values.CONTRACT_NO;

    const bodyText = renderKeys(tpl.bodyTemplate, values);
    const fileNameBase = renderKeys(tpl.fileNamePattern || '{KIND}-{NAME}-{CONTRACT_DATE}', { ...values, KIND: tpl.kind });
    const fileName = `${sanitizeFileName(fileNameBase)}.pdf`;
    const title = `${tpl.kind} · ${values.NAME || this.contactDisplayName(contact) || 'документ'}`;

    const doc = await this.docRepo.save(
      this.docRepo.create({
        tenantId,
        contactId: input.contactId,
        createdByUserId: userId,
        templateId: tpl.id,
        title,
        kind: tpl.kind,
        bodyText,
        signerEmail: contact.email || null,
        extraFields: extra,
        items: resolvedItems.length ? resolvedItems : null,
        ...(leadId ? { entityType: 'lead', entityId: leadId } : {}),
        // a КП's amount is its computed total unless the template also has a manual {AMOUNT}
        amount: parseAmount(extra.AMOUNT) ?? (isQuote ? itemValues.QUOTE_TOTAL_NUMBER || null : null),
        currency: extra.CURRENCY || (isQuote ? itemValues.QUOTE_CURRENCY || null : null),
        fileName,
      }),
    );

    const pdf = await renderEsignPdf(doc.title, doc.bodyText, undefined, await this.pdfHeaderFor(doc));
    doc.draftPdfUrl = await this.writePdf(tenantId, doc.id, 'draft', pdf.buffer);
    doc.pageCount = pdf.pageCount;
    doc.fileSizeBytes = pdf.buffer.length;
    await this.docRepo.save(doc);
    return this.getDocument(tenantId, doc.id);
  }

  /** Lets a draft's already-substituted text be hand-edited before it's sent — e.g. to fix a
   * leftover {KEY} mark or tweak wording the template didn't anticipate. Draft-only: once a
   * document has been sent, its text is part of the audit trail of what the signer saw. */
  // ========= uploaded (already signed) documents =========

  private parseUploadMeta(input: Record<string, any>) {
    const str = (v: any, max: number) => {
      const t = typeof v === 'string' ? v.trim() : '';
      return t ? t.slice(0, max) : null;
    };
    let signedAt: Date | null | undefined;
    if (input.signedAt !== undefined) {
      const raw = str(input.signedAt, 40);
      if (!raw) signedAt = null;
      else {
        // date-only values are pinned to noon UTC so the calendar day survives any timezone
        const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T12:00:00Z` : raw);
        if (Number.isNaN(d.getTime())) throw new BadRequestException('Некорректная дата подписания');
        signedAt = d;
      }
    }
    let amount: string | null | undefined;
    if (input.amount !== undefined) {
      const raw = str(input.amount, 32);
      if (!raw) amount = null;
      else {
        const n = parseFloat(raw.replace(/\s/g, '').replace(',', '.'));
        if (!Number.isFinite(n) || n < 0 || n >= 1e12) throw new BadRequestException('Некорректная сумма договора');
        amount = n.toFixed(2);
      }
    }
    return {
      title: str(input.title, 255),
      kind: str(input.kind, 64),
      docNo: input.docNo !== undefined ? str(input.docNo, 64) : undefined,
      notes: input.notes !== undefined ? str(input.notes, 5000) : undefined,
      currency: input.currency !== undefined ? str(input.currency, 8)?.toUpperCase() ?? null : undefined,
      companyId: input.companyId !== undefined ? str(input.companyId, 64) : undefined,
      signedAt,
      amount,
    };
  }

  private async assertCompany(tenantId: string, companyId: string) {
    const company = await this.companyRepo.findOne({ where: { id: companyId, tenantId } });
    if (!company) throw new BadRequestException('Компания не найдена');
    return company;
  }

  private countPdfPages(buffer: Buffer): number {
    const m = buffer.toString('latin1').match(/\/Type\s*\/Page(?![a-zA-Z])/g);
    return Math.max(1, m?.length || 1);
  }

  /** Archives an already-signed PDF received from a counterparty (e.g. by email, printed and signed). */
  async uploadSignedDocument(tenantId: string, userId: string | null, file: any, input: Record<string, any>) {
    if (!file?.buffer?.length) throw new BadRequestException('Прикрепите PDF-файл');
    const buffer: Buffer = file.buffer;
    if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw new BadRequestException('Файл должен быть в формате PDF');

    const meta = this.parseUploadMeta(input);
    if (!meta.signedAt) throw new BadRequestException('Укажите дату подписания');
    if (!meta.companyId) throw new BadRequestException('Выберите компанию — вторую сторону документа');
    const company = await this.assertCompany(tenantId, meta.companyId);

    // multer decodes multipart file names as latin1
    let originalName = String(file.originalname || 'document.pdf');
    try {
      originalName = Buffer.from(originalName, 'latin1').toString('utf8');
    } catch {
      /* keep as is */
    }
    const baseName = originalName.replace(/\.pdf$/i, '').trim() || 'document';

    const doc = this.docRepo.create({
      tenantId,
      createdByUserId: userId,
      source: 'uploaded',
      status: 'signed',
      kind: meta.kind || 'Договор',
      title: meta.title || baseName,
      bodyText: '',
      entityType: 'company',
      entityId: company.id,
      signedAt: meta.signedAt,
      amount: meta.amount ?? null,
      currency: meta.amount ? meta.currency ?? null : null,
      extraFields: meta.docNo ? { CONTRACT_NO: meta.docNo } : null,
      notes: meta.notes ?? null,
      fileName: /\.pdf$/i.test(originalName) ? originalName.slice(0, 255) : `${baseName}.pdf`.slice(0, 255),
      fileSizeBytes: buffer.length,
      pageCount: this.countPdfPages(buffer),
    });
    await this.docRepo.save(doc);
    doc.signedPdfUrl = await this.writePdf(tenantId, doc.id, 'signed', buffer);
    await this.docRepo.save(doc);
    return this.getDocument(tenantId, doc.id);
  }

  private async updateUploadedMeta(doc: EsignDocument, input: Record<string, any>) {
    const meta = this.parseUploadMeta(input);
    if (meta.title) doc.title = meta.title;
    if (meta.kind) doc.kind = meta.kind;
    if (meta.signedAt === null) throw new BadRequestException('Укажите дату подписания');
    if (meta.signedAt) doc.signedAt = meta.signedAt;
    if (meta.companyId !== undefined) {
      if (!meta.companyId) throw new BadRequestException('Выберите компанию — вторую сторону документа');
      const company = await this.assertCompany(doc.tenantId, meta.companyId);
      doc.entityType = 'company';
      doc.entityId = company.id;
    }
    if (meta.amount !== undefined) doc.amount = meta.amount;
    if (meta.currency !== undefined) doc.currency = meta.currency;
    if (!doc.amount) doc.currency = null;
    if (meta.docNo !== undefined) {
      const fields = { ...(doc.extraFields || {}) };
      if (meta.docNo) fields.CONTRACT_NO = meta.docNo;
      else delete fields.CONTRACT_NO;
      doc.extraFields = Object.keys(fields).length ? fields : null;
    }
    if (meta.notes !== undefined) doc.notes = meta.notes;
    await this.docRepo.save(doc);
    return this.getDocument(doc.tenantId, doc.id);
  }

  async updateDocument(tenantId: string, id: string, input: Record<string, any>) {
    const doc = await this.docRepo.findOne({ where: { id, tenantId } });
    if (!doc) throw new NotFoundException('Документ не найден');
    if (doc.source === 'uploaded') return this.updateUploadedMeta(doc, input);
    if (doc.status !== 'draft') throw new BadRequestException('Редактировать можно только черновики');
    if (input.bodyText !== undefined) {
      if (!input.bodyText.trim()) throw new BadRequestException('Текст документа не может быть пустым');
      doc.bodyText = input.bodyText.trim();
    }

    const pdf = await renderEsignPdf(doc.title, doc.bodyText, undefined, await this.pdfHeaderFor(doc));
    doc.draftPdfUrl = await this.writePdf(tenantId, doc.id, 'draft', pdf.buffer);
    doc.pageCount = pdf.pageCount;
    doc.fileSizeBytes = pdf.buffer.length;
    await this.docRepo.save(doc);
    return this.getDocument(tenantId, doc.id);
  }

  async deleteDocument(tenantId: string, id: string) {
    const doc = await this.docRepo.findOne({ where: { id, tenantId } });
    if (!doc) throw new NotFoundException('Документ не найден');
    // uploaded archive copies may be removed (e.g. wrong file); documents that went through the
    // signing flow are kept as history
    if (doc.status !== 'draft' && doc.source !== 'uploaded') throw new BadRequestException('Удалить можно только черновик — отправленные и подписанные документы хранятся как история');

    for (const url of [doc.draftPdfUrl, doc.source === 'uploaded' ? doc.signedPdfUrl : null]) {
      if (!url) continue;
      const relPath = url.replace(/^\/v1\/uploads\//, '');
      try {
        await fs.unlink(joinUploadsAbsolute(relPath));
      } catch {
        /* file may already be gone — not fatal */
      }
    }
    await this.docRepo.remove(doc);
    return { ok: true };
  }

  /** Re-issues a document from the same template/client/fields — a fresh draft with today's
   * date and a new number, ready to send again (e.g. a renewal). Documents created before
   * templateId was tracked fall back to a static copy of the rendered text. */
  async duplicateDocument(tenantId: string, id: string, userId: string) {
    const source = await this.docRepo.findOne({ where: { id, tenantId } });
    if (!source) throw new NotFoundException('Документ не найден');
    if (source.source === 'uploaded') throw new BadRequestException('Загруженный документ нельзя дублировать');

    if (source.templateId && source.contactId) {
      const tplExists = await this.templateRepo.count({ where: { id: source.templateId, tenantId } });
      if (tplExists) {
        return this.issueDocument(tenantId, userId, {
          templateId: source.templateId,
          contactId: source.contactId,
          extraFields: source.extraFields || {},
          leadId: source.entityType === 'lead' ? source.entityId : null,
          items: (source.items || []).map((i) => ({
            kind: i.kind,
            refId: i.refId,
            masterId: i.masterId,
            quantity: i.quantity ?? 1,
            discountPercent: i.discountPercent ?? 0,
          })),
        });
      }
    }

    const doc = await this.docRepo.save(
      this.docRepo.create({
        tenantId,
        contactId: source.contactId,
        createdByUserId: userId,
        templateId: source.templateId,
        title: `${source.title} (копия)`,
        kind: source.kind,
        bodyText: source.bodyText,
        signerEmail: source.signerEmail,
        extraFields: source.extraFields,
        items: source.items,
        amount: source.amount,
        currency: source.currency,
        fileName: source.fileName,
      }),
    );
    const pdf = await renderEsignPdf(doc.title, doc.bodyText, undefined, await this.pdfHeaderFor(doc));
    doc.draftPdfUrl = await this.writePdf(tenantId, doc.id, 'draft', pdf.buffer);
    doc.pageCount = pdf.pageCount;
    doc.fileSizeBytes = pdf.buffer.length;
    await this.docRepo.save(doc);
    return this.getDocument(tenantId, doc.id);
  }

  async getDocumentFile(tenantId: string, id: string, variant?: 'draft' | 'signed'): Promise<{ buffer: Buffer; fileName: string }> {
    const doc = await this.docRepo.findOne({ where: { id, tenantId } });
    if (!doc) throw new NotFoundException('Документ не найден');
    const url = variant === 'signed' ? doc.signedPdfUrl : variant === 'draft' ? doc.draftPdfUrl : doc.signedPdfUrl || doc.draftPdfUrl;
    if (!url) throw new NotFoundException('Файл ещё не сформирован');
    const relPath = url.replace(/^\/v1\/uploads\//, '');
    const buffer = await fs.readFile(joinUploadsAbsolute(relPath));
    return { buffer, fileName: doc.fileName || `${doc.kind}-${doc.id}.pdf` };
  }

  private async sendSignatureEmail(doc: EsignDocument, isReminder: boolean) {
    if (!doc.signerEmail) throw new BadRequestException('У документа нет email получателя — привяжите клиента с email');
    const tenant = await this.tenantRepo.findOne({ where: { id: doc.tenantId } });

    const token = signEsignToken(doc.id, this.secret);
    const signUrl = `${await tenantFrontend((sql, p) => this.tenantRepo.query(sql, p), doc.tenantId)}/esign/${token}`;
    const subjectPrefix = isReminder ? 'Напоминание: документ на подпись' : 'Документ на подпись';

    // документ клиенту — с почты компании; не подключена — понятная ошибка вместо письма от платформы
    await this.tenantMail.sendOrThrow(doc.tenantId, {
      to: doc.signerEmail,
      subject: `${subjectPrefix}: ${doc.title} — ${tenant?.name || ''}`,
      html: `<!doctype html><html><body style="font-family:sans-serif;color:#0f172a;padding:24px;">
        <p>Здравствуйте!</p>
        <p>${isReminder ? 'Напоминаем, что ' : ''}<strong>${tenant?.name || 'Компания'}</strong> отправила вам документ на подписание: <strong>${doc.title}</strong>.</p>
        <p><a href="${signUrl}" style="display:inline-block;padding:10px 18px;background:#111;color:#fff;border-radius:8px;text-decoration:none;">Просмотреть и подписать</a></p>
        <p style="font-size:12px;color:#64748b;">Ссылка действует 30 дней.</p>
      </body></html>`,
    });
  }

  /** Single "Отправить клиенту" action used by the documents list row: sends for the first
   * time if still a draft, otherwise re-sends a reminder to whoever hasn't signed yet. */
  async sendOrRemind(tenantId: string, id: string) {
    const doc = await this.docRepo.findOne({ where: { id, tenantId } });
    if (!doc) throw new NotFoundException('Документ не найден');
    if (doc.status === 'signed') throw new BadRequestException('Документ уже подписан');
    if (doc.status === 'declined') throw new BadRequestException('Документ был отклонён');

    if (doc.status === 'draft') {
      await this.sendSignatureEmail(doc, false);
      doc.status = 'sent';
      doc.sentAt = new Date();
    } else {
      await this.sendSignatureEmail(doc, true);
      if (doc.status === 'expired') doc.status = 'sent';
    }
    await this.docRepo.save(doc);
    return this.getDocument(tenantId, doc.id);
  }

  // ========= templates =========

  /** Called once on tenant signup (see AuthService.signup) so a brand-new tenant's "Мои
   * документы" page never starts with an empty template gallery. Idempotent. */
  async seedDefaultTemplates(tenantId: string) {
    const existing = await this.templateRepo.count({ where: { tenantId } });
    if (existing > 0) return;
    const tenant = await this.tenantRepo.findOne({ where: { id: tenantId } });
    const all = [...ESIGN_DEFAULT_TEMPLATES, quoteTemplateFor(tenant?.uiLanguage)];
    await this.templateRepo.save(all.map((tpl) => this.templateRepo.create({ tenantId, ...tpl })));
  }

  async listTemplates(tenantId: string) {
    return this.templateRepo.find({ where: { tenantId }, order: { createdAt: 'DESC' } });
  }

  async createTemplate(
    tenantId: string,
    input: { name: string; description?: string; kind?: string; bodyTemplate: string; fileNamePattern?: string },
  ) {
    if (!input.name?.trim()) throw new BadRequestException('Укажите название шаблона');
    if (!input.bodyTemplate?.trim()) throw new BadRequestException('Текст шаблона не может быть пустым');
    return this.templateRepo.save(
      this.templateRepo.create({
        tenantId,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        kind: input.kind?.trim() || 'Договор',
        bodyTemplate: input.bodyTemplate.trim(),
        fileNamePattern: input.fileNamePattern?.trim() || '{KIND}-{NAME}-{CONTRACT_DATE}',
      }),
    );
  }

  async updateTemplate(
    tenantId: string,
    id: string,
    input: { name?: string; description?: string; kind?: string; bodyTemplate?: string; fileNamePattern?: string },
  ) {
    const tpl = await this.templateRepo.findOne({ where: { id, tenantId } });
    if (!tpl) throw new NotFoundException('Шаблон не найден');
    if (input.name !== undefined) tpl.name = input.name.trim();
    if (input.description !== undefined) tpl.description = input.description?.trim() || null;
    if (input.kind !== undefined) tpl.kind = input.kind.trim();
    if (input.bodyTemplate !== undefined) tpl.bodyTemplate = input.bodyTemplate.trim();
    if (input.fileNamePattern !== undefined) tpl.fileNamePattern = input.fileNamePattern.trim() || '{KIND}-{NAME}-{CONTRACT_DATE}';
    return this.templateRepo.save(tpl);
  }

  async deleteTemplate(tenantId: string, id: string) {
    const tpl = await this.templateRepo.findOne({ where: { id, tenantId } });
    if (!tpl) throw new NotFoundException('Шаблон не найден');
    await this.templateRepo.remove(tpl);
    return { ok: true };
  }

  // ========= public signing flow =========

  private async resolveByToken(token: string): Promise<EsignDocument> {
    const result = verifyEsignToken(token, this.secret);
    if (!result.valid) throw new UnauthorizedException('Ссылка недействительна или истекла');
    const doc = await this.docRepo.findOne({ where: { id: result.documentId } });
    if (!doc) throw new NotFoundException('Документ не найден');
    return doc;
  }

  async getPublicDocument(token: string) {
    const doc = await this.resolveByToken(token);
    if (doc.status === 'sent') {
      doc.status = 'viewed';
      doc.viewedAt = new Date();
      await this.docRepo.save(doc);
    }
    return {
      id: doc.id,
      title: doc.title,
      bodyText: doc.bodyText,
      status: doc.status,
      signerEmail: doc.signerEmail,
      signedAt: doc.signedAt,
      signerName: doc.signerName,
    };
  }

  async signDocument(token: string, input: { signerName: string; ip: string; userAgent: string }) {
    const doc = await this.resolveByToken(token);
    if (doc.status === 'signed') return doc;
    if (doc.status === 'declined') throw new BadRequestException('Документ был отклонён ранее');
    if (!input.signerName?.trim()) throw new BadRequestException('Укажите ваше имя');

    doc.status = 'signed';
    doc.signerName = input.signerName.trim();
    doc.signatureIp = input.ip;
    doc.signatureUserAgent = input.userAgent.slice(0, 500);
    doc.signedAt = new Date();

    const pdf = await renderEsignPdf(
      doc.title,
      doc.bodyText,
      {
        signerName: doc.signerName,
        signedAt: doc.signedAt,
        ip: doc.signatureIp,
        userAgent: doc.signatureUserAgent,
      },
      await this.pdfHeaderFor(doc),
    );
    doc.signedPdfUrl = await this.writePdf(doc.tenantId, doc.id, 'signed', pdf.buffer, false);
    doc.pageCount = pdf.pageCount;
    doc.fileSizeBytes = pdf.buffer.length;

    const saved = await this.docRepo.save(doc);
    await this.applySignedQuoteToLead(saved);
    return saved;
  }

  async declineDocument(token: string) {
    const doc = await this.resolveByToken(token);
    if (doc.status === 'signed') throw new BadRequestException('Документ уже подписан');
    doc.status = 'declined';
    doc.declinedAt = new Date();
    const saved = await this.docRepo.save(doc);
    await this.noteDeclinedQuoteOnLead(saved);
    return saved;
  }
}
