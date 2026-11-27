import PDFDocument from 'pdfkit';
import { existsSync } from 'fs';
import { resolveUnicodePdfFont } from '../common/pdf-font.util';

/** Реквизиты продавца (ФОП) — pl1 → «Цены» → «Оплата по счёту». Снимок кладётся в счёт при выставлении. */
export interface SellerRequisites {
  nameUk?: string;
  nameEn?: string;
  taxId?: string;
  addressUk?: string;
  addressEn?: string;
  email?: string;
  phone?: string;
  ibanUah?: string;
  ibanEur?: string;
  bankUk?: string;
  bankEn?: string;
  swift?: string;
  /** для EUR: банк-посредник / доп. инструкции SWIFT (как дал банк) */
  eurInstructions?: string;
  vatNote?: string;
}

export interface BuyerRequisites {
  name: string;
  taxId?: string;
  vatId?: string;
  address?: string;
  country: string;
  email?: string;
}

export interface BankDocLine {
  uk: string;
  en: string;
  qty: number;
  unitUk: string;
  unitEn: string;
  price: number;
  amount: number;
}

export interface BankDocInput {
  kind: 'invoice' | 'act';
  number: number;
  date: Date;
  dueAt?: Date | null;
  periodFrom?: Date | null;
  periodTo?: Date | null;
  months: number;
  currency: 'UAH' | 'EUR';
  lines: BankDocLine[];
  discount: number;
  total: number;
  seller: SellerRequisites;
  buyer: BuyerRequisites;
}

const money = (n: number, ccy: string) =>
  `${n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ /g, ' ')} ${ccy}`;
const d = (x?: Date | null) => (x ? new Date(x).toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—');

export const invoiceNo = (n: number) => `LV-${String(n).padStart(5, '0')}`;
export const actNo = (n: number) => `A-${String(n).padStart(5, '0')}`;

/** Счёт-оферта или акт оказанных услуг (PDF, A4, укр. + англ. — подходит и украинским, и иностранным компаниям). */
export function renderBankDocPdf(inp: BankDocInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 44, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    const regular = resolveUnicodePdfFont();
    const boldPath = regular ? regular.replace(/DejaVuSans\.ttf$/, 'DejaVuSans-Bold.ttf') : null;
    const bold = boldPath && existsSync(boldPath) ? boldPath : regular;
    const R = () => (regular ? doc.font(regular) : doc.font('Helvetica'));
    const B = () => (bold ? doc.font(bold) : doc.font('Helvetica-Bold'));
    const s = inp.seller;
    const b = inp.buyer;
    const W = doc.page.width - 88;
    const left = 44;
    const isAct = inp.kind === 'act';
    const no = isAct ? actNo(inp.number) : invoiceNo(inp.number);
    const iban = inp.currency === 'EUR' ? s.ibanEur : s.ibanUah;

    // заголовок
    B().fontSize(15).fillColor('#111').text(isAct ? `АКТ НАДАННЯ ПОСЛУГ № ${no}` : `РАХУНОК-ОФЕРТА № ${no}`, left, 44);
    R().fontSize(10).fillColor('#555').text(isAct ? `Certificate of services rendered No. ${no}` : `Invoice No. ${no}`);
    doc.moveDown(0.3);
    R().fontSize(9.5).fillColor('#222').text(
      isAct
        ? `Дата / Date: ${d(inp.date)}    ·    До рахунку / Under invoice: ${invoiceNo(inp.number)}`
        : `Дата / Date: ${d(inp.date)}    ·    Сплатити до / Due date: ${d(inp.dueAt)}`,
    );
    doc.moveDown(0.8);

    // стороны
    const colW = (W - 20) / 2;
    const y0 = doc.y;
    const party = (x: number, titleUk: string, titleEn: string, rows: Array<[string, string | undefined]>) => {
      doc.y = y0;
      B().fontSize(9).fillColor('#888').text(`${titleUk} / ${titleEn}`.toUpperCase(), x, y0, { width: colW });
      doc.moveDown(0.2);
      for (const [k, v] of rows) {
        if (!v) continue;
        if (!k) {
          R().fontSize(9).fillColor('#111').text(v, x, doc.y, { width: colW });
          continue;
        }
        R().fontSize(9).fillColor('#555').text(k, x, doc.y, { width: colW, continued: true });
        R().fillColor('#111').text(` ${v}`);
      }
      return doc.y;
    };
    const ySeller = party(left, 'Виконавець', 'Seller', [
      ['', s.nameUk],
      ['', s.nameEn],
      ['РНОКПП / Tax ID:', s.taxId],
      ['Адреса / Address:', [s.addressUk, s.addressEn].filter(Boolean).join(' / ') || undefined],
      ['IBAN:', iban],
      ['Банк / Bank:', [s.bankUk, s.bankEn].filter(Boolean).join(' / ') || undefined],
      ['SWIFT:', inp.currency === 'EUR' ? s.swift : undefined],
      ['Email:', s.email],
      ['Тел. / Phone:', s.phone],
    ]);
    const yBuyer = party(left + colW + 20, 'Замовник', 'Buyer', [
      ['', b.name],
      ['Код / Reg. No.:', b.taxId],
      ['VAT:', b.vatId],
      ['Адреса / Address:', b.address],
      ['Країна / Country:', b.country],
      ['Email:', b.email],
    ]);
    doc.y = Math.max(ySeller, yBuyer) + 14;

    // таблица
    const cols = [W * 0.5, W * 0.12, W * 0.18, W * 0.2];
    const th = (txt: string, i: number, x: number, y: number) =>
      B().fontSize(8.5).fillColor('#555').text(txt, x, y, { width: cols[i] - 6, align: i === 0 ? 'left' : 'right' });
    let y = doc.y;
    doc.moveTo(left, y).lineTo(left + W, y).strokeColor('#ddd').lineWidth(0.8).stroke();
    y += 5;
    let x = left;
    ['Послуга / Service', 'К-сть / Qty', 'Ціна / Price', 'Сума / Amount'].forEach((h, i) => {
      th(h, i, x, y);
      x += cols[i];
    });
    y += 24;
    for (const l of inp.lines) {
      x = left;
      R().fontSize(9).fillColor('#111');
      const h1 = doc.heightOfString(`${l.uk}\n${l.en}`, { width: cols[0] - 6 });
      doc.text(l.uk, x, y, { width: cols[0] - 6 });
      R().fontSize(8.5).fillColor('#666').text(l.en, x, doc.y, { width: cols[0] - 6 });
      x += cols[0];
      R().fontSize(9).fillColor('#111').text(`${l.qty} ${l.unitUk}`, x, y, { width: cols[1] - 6, align: 'right' });
      x += cols[1];
      doc.text(money(l.price, inp.currency), x, y, { width: cols[2] - 6, align: 'right' });
      x += cols[2];
      doc.text(money(l.amount, inp.currency), x, y, { width: cols[3] - 6, align: 'right' });
      y += Math.max(h1, 22) + 8;
      doc.moveTo(left, y - 4).lineTo(left + W, y - 4).strokeColor('#eee').lineWidth(0.5).stroke();
    }
    const totalRow = (label: string, val: string, strong = false) => {
      (strong ? B() : R()).fontSize(strong ? 10.5 : 9.5).fillColor('#111');
      doc.text(label, left, y, { width: W - cols[3] - 6, align: 'right' });
      doc.text(val, left + W - cols[3], y, { width: cols[3] - 6, align: 'right' });
      y += strong ? 18 : 15;
    };
    if (inp.discount > 0) totalRow('Знижка / Discount:', `−${money(inp.discount, inp.currency)}`);
    totalRow('Разом до сплати / Total due:', money(inp.total, inp.currency), true);
    R().fontSize(8.5).fillColor('#555').text(s.vatNote || 'Без ПДВ: виконавець не є платником ПДВ. / VAT not applicable: the seller is not a VAT payer.', left, y, { width: W });
    doc.moveDown(1);

    if (!isAct) {
      B().fontSize(9.5).fillColor('#111').text('Призначення платежу / Payment reference:', left, doc.y, { width: W });
      R().fontSize(9.5).text(`Оплата за доступ до Lumiva CRM згідно з рахунком ${no}, без ПДВ / Payment for Lumiva CRM subscription, invoice ${no}`, { width: W });
      if (inp.currency === 'EUR' && s.eurInstructions) {
        doc.moveDown(0.4);
        B().fontSize(9).text('Інструкції для SWIFT / SWIFT instructions:', { width: W });
        R().fontSize(8.5).fillColor('#333').text(s.eurInstructions, { width: W });
      }
      doc.moveDown(0.9);
      R().fontSize(8).fillColor('#555').text(
        `Цей рахунок є офертою. Оплата рахунку означає згоду Замовника з Умовами використання Lumiva CRM (https://crm.lumiva.agency/terms). ` +
          `Доступ надається на ${inp.months} міс. з дати зарахування оплати. Послуги вважаються наданими та прийнятими, якщо протягом 5 робочих днів ` +
          `після надання доступу Замовник не надіслав письмових заперечень. Рахунок дійсний до ${d(inp.dueAt)}.`,
        { width: W },
      );
      doc.moveDown(0.4);
      doc.text(
        `This invoice is an offer. Payment of this invoice constitutes the Buyer's acceptance of the Lumiva CRM Terms of Service (https://crm.lumiva.agency/terms). ` +
          `Access is provided for ${inp.months} month(s) from the date the payment is received. Services are deemed rendered and accepted unless the Buyer sends a written objection ` +
          `within 5 business days after access is provided. This invoice is valid until ${d(inp.dueAt)}.`,
        { width: W },
      );
    } else {
      R().fontSize(9.5).fillColor('#111').text(
        `Виконавець надав Замовнику доступ до програмного забезпечення Lumiva CRM (SaaS) за період з ${d(inp.periodFrom)} по ${d(inp.periodTo)}. ` +
          `Послуги надано в повному обсязі та в строк. Сторони претензій одна до одної не мають.`,
        left, doc.y, { width: W },
      );
      doc.moveDown(0.4);
      R().fontSize(9).fillColor('#444').text(
        `The Seller has provided the Buyer with access to Lumiva CRM software (SaaS) for the period from ${d(inp.periodFrom)} to ${d(inp.periodTo)}. ` +
          `The services were rendered in full and on time. The parties have no claims against each other.`,
        { width: W },
      );
    }

    // подписи
    doc.moveDown(2.2);
    const ys = doc.y;
    const sign = (xx: number, titleUk: string, titleEn: string, name?: string) => {
      R().fontSize(8.5).fillColor('#888').text(`${titleUk} / ${titleEn}`, xx, ys, { width: colW });
      doc.moveTo(xx, ys + 38).lineTo(xx + colW - 30, ys + 38).strokeColor('#bbb').lineWidth(0.6).stroke();
      R().fontSize(9).fillColor('#111').text(name || '', xx, ys + 42, { width: colW });
    };
    sign(left, 'Виконавець', 'Seller', s.nameUk);
    if (isAct) sign(left + colW + 20, 'Замовник', 'Buyer', b.name);
    doc.end();
  });
}
