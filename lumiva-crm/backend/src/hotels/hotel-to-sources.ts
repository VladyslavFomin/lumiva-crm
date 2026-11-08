import { createHash } from 'crypto';
import { normalizeCountry } from '../common/countries';
import { normHeaderKey, parseCsvRobust, parseXlsxRobust } from '../lib/import-spreadsheet.util';
import type { HotelToGuest, HotelToRevision } from './hotel-to.entities';

/* ============================================================
   Общие помощники: отпечаток ревизии, даты, возраст на дату заезда
   ============================================================ */

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Отпечаток содержимого: та же бронь, пришедшая повторно, даёт тот же hash (служебные id источника не учитываются) */
export function revisionHash(r: HotelToRevision): string {
  // «новая» и «изменение» с одним содержимым — одно и то же состояние строки; отмена — другое
  const { ackRef: _ack, kind, ...base } = r;
  const rest = { ...base, kind: kind === 'cancel' ? 'cancel' : 'upsert' };
  const stable = JSON.stringify(rest, Object.keys(flatKeys(rest)).sort());
  return createHash('sha256').update(stable).digest('hex');
}

function flatKeys(o: unknown, acc: Record<string, true> = {}): Record<string, true> {
  if (Array.isArray(o)) o.forEach((x) => flatKeys(x, acc));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { acc[k] = true; flatKeys(v, acc); }
  return acc;
}

export function nightsBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** Полных лет на дату (возраст ребёнка считается на дату заезда, а не на сегодня) */
export function ageOn(birthDate: string, date: string): number | null {
  if (!ISO.test(birthDate) || !ISO.test(date)) return null;
  const [by, bm, bd] = birthDate.split('-').map(Number);
  const [y, m, d] = date.split('-').map(Number);
  let age = y - by;
  if (m < bm || (m === bm && d < bd)) age--;
  return age >= 0 && age < 130 ? age : null;
}

/**
 * Дата из источника → ISO. dotted — как читать «01.02.2027»: 'dmy' (Excel, письма — Турция/РФ) или 'mdy' (Sejour API).
 * Excel-дата (число дней с 1899-12-30) и объект Date тоже понимаются.
 */
export function parseAnyDate(v: unknown, dotted: 'dmy' | 'mdy' = 'dmy'): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86_400_000).toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/.exec(s);
  if (m) {
    const year = m[3].length === 2 ? `20${m[3]}` : m[3];
    const [dd, mm] = dotted === 'mdy' ? [m[2], m[1]] : [m[1], m[2]];
    if (Number(mm) < 1 || Number(mm) > 12 || Number(dd) < 1 || Number(dd) > 31) return null;
    return `${year}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }
  return null;
}

const num = (v: unknown) => {
  const n = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());

/** Возрасты детей на дату заезда: из даты рождения, иначе из возраста */
export function childAgesFrom(guests: HotelToGuest[], checkIn: string, childMaxAge = 12): number[] {
  const out: number[] = [];
  for (const g of guests) {
    const age = g.birthDate ? ageOn(g.birthDate, checkIn) : g.age ?? null;
    if (age !== null && age !== undefined && age < childMaxAge + 1 && age < 18) out.push(age);
  }
  return out;
}

/* ============================================================
   Sejour / Hotel2Sejour (SanTSG) — PMS Services
   Документация: docs.santsg.com/hotel2sejour/pmsservices. В документации только stage-хост и часть путей без
   описания — всё, что зависит от точного формата, собрано здесь, в одном месте.
   ============================================================ */

export const SEJOUR_STAGE_URL = 'https://admin.stage.hotel2sejour.com';

export class SejourError extends Error {
  constructor(message: string, readonly status: number | null = null, readonly auth = false) {
    super(message);
  }
}

interface SejourEnvelope<T> {
  Data?: T;
  Error?: { Code?: string | number; Message?: string } | null;
  InfoMessage?: string | null;
  IsSuccessful?: boolean;
}

/** mm.dd.yyyy — формат дат в запросах Sejour */
export const sejourDate = (iso: string) => `${iso.slice(5, 7)}.${iso.slice(8, 10)}.${iso.slice(0, 4)}`;

export class SejourClient {
  private token: string | null = null;

  constructor(
    private readonly baseUrl: string,
    private readonly user: string,
    private readonly pass: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private url(path: string, params: Record<string, string | number | boolean | undefined | null> = {}) {
    const u = new URL(path, this.baseUrl.endsWith('/') ? this.baseUrl : `${this.baseUrl}/`);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v));
    return u.toString();
  }

  private async call<T>(method: 'GET' | 'POST', path: string, params: Record<string, any> = {}, body?: unknown, retried = false): Promise<T> {
    if (!this.token && path !== 'api/system/login') await this.login();
    const res = await this.fetchImpl(this.url(path, method === 'GET' ? params : {}), {
      method,
      headers: { accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(this.token ? { cookie: this.token } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(60_000),
    }).catch((e) => {
      throw new SejourError(`Sejour недоступен: ${(e as Error).message}`);
    });
    if (res.status === 401 || res.status === 403) {
      if (!retried && path !== 'api/system/login') {
        this.token = null;
        return this.call(method, path, params, body, true);
      }
      throw new SejourError('Sejour: неверный логин или пароль', res.status, true);
    }
    const text = await res.text();
    let env: SejourEnvelope<T>;
    try {
      env = JSON.parse(text);
    } catch {
      throw new SejourError(`Sejour: ответ не JSON (HTTP ${res.status})`, res.status);
    }
    if (!res.ok || env.IsSuccessful === false) {
      const msg = env.Error?.Message || env.InfoMessage || `HTTP ${res.status}`;
      const auth = /login|password|auth|token|şifre|yetki/i.test(msg);
      throw new SejourError(`Sejour: ${msg}`, res.status, auth);
    }
    return env.Data as T;
  }

  async login() {
    const data = await this.call<any>('GET', 'api/system/login', { user: this.user, pass: this.pass });
    const token = typeof data === 'string' ? data : data?.Token || data?.token || data?.Cookie || null;
    if (!token) throw new SejourError('Sejour: вход не вернул токен', null, true);
    this.token = String(token);
    return this.token;
  }

  agencies() {
    return this.call<Array<{ Id: string; Name: string }>>('GET', 'api/pax/gethotelagencies');
  }

  mappingDictionary(paximumId: string, agencyId: string) {
    return this.call<any>('GET', 'api/pax/getsejourformapping', { paximumId, agencyId });
  }

  /** Брони, которые ещё не подтверждены как полученные. Большой список приходит как FileCode — дожидаемся файла. */
  async reservations(p: { paximumId: string; agencyId?: string | null; from: string; to: string }, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))) {
    let data = await this.call<any>('GET', 'api/pax/getReservationList', {
      checkInStart: sejourDate(p.from),
      checkInEnd: sejourDate(p.to),
      paximumId: p.paximumId,
      agencyId: p.agencyId || undefined,
      IsSendRequired: true,
    });
    const fileCode = data && !Array.isArray(data) ? data.FileCode || data.fileCode : null;
    if (fileCode) {
      data = null;
      for (let i = 0; i < 30; i++) {
        const f = await this.call<any>('GET', 'api/pax/checkreservationfile', { fileCode });
        const list = Array.isArray(f) ? f : f?.Reservations || f?.Data || null;
        if (Array.isArray(list)) {
          data = list;
          break;
        }
        await wait(i < 5 ? 2000 : 5000);
      }
      if (!data) throw new SejourError('Sejour: файл со списком броней не готов — повторим позже');
    }
    const list: any[] = Array.isArray(data) ? data : data?.Reservations || [];
    return list;
  }

  /** «Получено»: после этого строка не придёт повторно, пока не изменится */
  async ack(serviceId: string, logIds: string[]) {
    if (!logIds.length) return;
    await this.call('POST', 'api/Pax/postsentlogids', {}, { serviceId, logIds });
  }

  /** Ответ отеля ТО: E — подтверждено, H — отказ (причина обязательна) */
  async confirm(p: { serviceId: string; keyField: string; answer: 'E' | 'H'; comment?: string | null; reasonId?: string | null; confirmationNo?: string | null }) {
    return this.call('GET', 'api/pax/sendconfirmation', {
      serviceId: p.serviceId,
      keyField: p.keyField,
      status: p.answer,
      comment: (p.comment || '').slice(0, 500) || undefined,
      notConfirmMessageId: p.reasonId || undefined,
      confirmationNo: p.confirmationNo || undefined,
    });
  }
}

const pick = (o: any, ...keys: string[]) => {
  for (const k of keys) if (o && o[k] !== undefined && o[k] !== null && o[k] !== '') return o[k];
  return null;
};

/** Строка Sejour → общий формат */
export function sejourToRevision(r: any, childMaxAge = 12): HotelToRevision {
  const checkIn = parseAnyDate(pick(r, 'CheckIn', 'Checkin', 'CheckInDate'), 'mdy') || '';
  const checkOut = parseAnyDate(pick(r, 'CheckOut', 'Checkout', 'CheckOutDate'), 'mdy') || '';
  const pms = Number(pick(r, 'PmsStatus') ?? 0);
  const resStatus = Number(pick(r, 'ReservationStatus') ?? 0);
  const quota = Number(pick(r, 'QuotaType'));
  const customers: any[] = Array.isArray(r?.Customers) ? r.Customers : [];
  const guests: HotelToGuest[] = customers.map((c) => ({
    fullName: str(pick(c, 'Name', 'FullName')) || [str(c?.FirstName), str(c?.LastName)].filter(Boolean).join(' '),
    title: str(pick(c, 'Title')) || null,
    birthDate: parseAnyDate(pick(c, 'BirthDate', 'Birthdate'), 'mdy'),
    age: pick(c, 'Age') !== null ? num(c.Age) : null,
    nationality: normalizeCountry(str(pick(c, 'Nationality', 'NationalityCode'))) || null,
    arrivalFlight: str(pick(c, 'Arrival', 'ArrivalFlight')) || null,
    arrivalTime: str(pick(c, 'ArrivalTime')) || null,
    departureFlight: str(pick(c, 'Departure', 'DepartureFlight')) || null,
    departureTime: str(pick(c, 'DepartureTime')) || null,
  }));
  // взрослые / дети / младенцы: по числам строки, возрасты — из гостей на дату заезда
  const adults = Math.max(1, num(pick(r, 'Adults', 'Adult')) || guests.filter((g) => !/chd|inf|child/i.test(g.title || '')).length || 1);
  let childAges = childAgesFrom(guests, checkIn, childMaxAge);
  const declaredKids = num(pick(r, 'Childs', 'Children', 'Child')) + num(pick(r, 'Infants', 'Infant'));
  if (declaredKids > childAges.length) childAges = [...childAges, ...Array(declaredKids - childAges.length).fill(childMaxAge)];
  const roomId = str(pick(r, 'RoomId', 'RoomCode'));
  const roomTypeId = str(pick(r, 'RoomTypeId', 'RoomTypeCode'));
  const roomCode = [roomId, roomTypeId].filter(Boolean).join('/') || str(pick(r, 'RoomName', 'RoomTypeName'));
  const roomName = [str(pick(r, 'RoomName')), str(pick(r, 'RoomTypeName'))].filter(Boolean).join(' · ') || null;
  const keyField = str(pick(r, 'KeyField', 'Key'));
  const voucher = str(pick(r, 'VoucherNo', 'Voucher'));
  return {
    externalKey: keyField || `${voucher}#1`,
    voucherNo: voucher,
    kind: pms === 3 ? 'cancel' : pms === 2 ? 'modify' : 'new',
    status: resStatus === 1 ? 'on_request' : resStatus === 4 ? 'option' : 'ok',
    agencyCode: str(pick(r, 'AgencyId')) || null,
    agencyName: str(pick(r, 'AgencyName')) || null,
    operatorCode: str(pick(r, 'TourOpCode')) || null,
    operatorName: str(pick(r, 'TourOpName')) || null,
    roomCode,
    roomName,
    boardCode: str(pick(r, 'BoardId', 'BoardCode', 'Board', 'MealCode', 'Meal')) || null,
    boardName: str(pick(r, 'BoardName', 'MealName')) || null,
    checkIn,
    checkOut,
    nights: pick(r, 'Nights') !== null ? num(r.Nights) : null,
    adults,
    childAges,
    infants: num(pick(r, 'Infants', 'Infant')),
    guests,
    price: pick(r, 'SoldPrice') !== null ? num(r.SoldPrice) : null,
    currency: str(pick(r, 'SoldCurrency')).toUpperCase().slice(0, 3) || null,
    sellDate: parseAnyDate(pick(r, 'SellDate'), 'mdy'),
    quotaType: quota === 0 ? 'guarantee' : quota === 2 ? 'request' : quota === 1 ? 'normal' : null,
    freeOfCharge: !!pick(r, 'FreeOfCharge'),
    honeymoon: !!pick(r, 'HoneyMoon', 'Honeymoon'),
    note: [str(pick(r, 'Note')), Array.isArray(r?.ExtraServices) && r.ExtraServices.length ? `Доп. услуги: ${r.ExtraServices.map((x: any) => str(x?.Name || x)).filter(Boolean).join(', ')}` : ''].filter(Boolean).join('\n') || null,
    ackRef: { serviceId: str(pick(r, 'ServiceId')) || null, logId: str(pick(r, 'LogId')) || null },
  };
}

/* ============================================================
   Excel / CSV — списки ТО (rooming list, выгрузки кабинетов, Hotel-office SAMO)
   ============================================================ */

export const TO_SHEET_FIELDS = ['voucher', 'checkIn', 'checkOut', 'nights', 'room', 'board', 'adults', 'children', 'childAges', 'guest', 'birthDate', 'nationality', 'agency', 'operator', 'price', 'currency', 'status', 'note', 'flight'] as const;
export type ToSheetField = (typeof TO_SHEET_FIELDS)[number];

const SYN: Record<ToSheetField, string[]> = {
  voucher: ['voucher', 'voucher_no', 'ваучер', 'rez_no', 'rezervasyon_no', 'res_no', 'booking_no', 'booking', 'номер_заявки', 'заявка', 'claim', 'reservation_no', 'rezervasyon'],
  checkIn: ['check_in', 'checkin', 'c_in', 'giriş', 'giris', 'giriş_tarihi', 'заезд', 'дата_заезда', 'arrival', 'arrival_date', 'date_from', 'from'],
  checkOut: ['check_out', 'checkout', 'c_out', 'çıkış', 'cikis', 'çıkış_tarihi', 'выезд', 'дата_выезда', 'departure_date', 'date_to', 'to'],
  nights: ['nights', 'night', 'gece', 'ночей', 'ночи', 'n'],
  room: ['room', 'room_type', 'oda', 'oda_tipi', 'тип_номера', 'номер', 'category', 'категория', 'accommodation'],
  board: ['board', 'pansiyon', 'pans', 'питание', 'meal', 'meal_plan', 'board_type'],
  adults: ['adults', 'adult', 'ad', 'yetişkin', 'yetiskin', 'взр', 'взрослые', 'взрослых'],
  children: ['children', 'child', 'chd', 'çocuk', 'cocuk', 'дети', 'детей'],
  childAges: ['child_ages', 'ages', 'çocuk_yaşları', 'cocuk_yaslari', 'возраст_детей', 'возраст'],
  guest: ['guest', 'guests', 'guest_name', 'names', 'name', 'isim', 'ad_soyad', 'misafir', 'турист', 'туристы', 'гость', 'гости', 'фио', 'tourist', 'tourists', 'pax_names'],
  birthDate: ['birth_date', 'birthdate', 'dob', 'doğum_tarihi', 'dogum_tarihi', 'дата_рождения'],
  nationality: ['nationality', 'uyruk', 'гражданство', 'country', 'страна'],
  agency: ['agency', 'acente', 'агентство', 'agent'],
  operator: ['operator', 'tour_operator', 'tur_operatörü', 'туроператор', 'to'],
  price: ['price', 'amount', 'tutar', 'fiyat', 'сумма', 'цена', 'total', 'sold_price'],
  currency: ['currency', 'döviz', 'doviz', 'валюта', 'cur', 'curr'],
  status: ['status', 'durum', 'статус', 'state'],
  note: ['note', 'notes', 'not', 'примечание', 'remark', 'remarks', 'comment'],
  flight: ['flight', 'uçuş', 'ucus', 'рейс', 'flight_no'],
};

/** Колонки файла → наши поля (по точному совпадению, потом по вхождению; «to»/«from» — только точно) */
export function detectToColumns(columns: string[]): Partial<Record<ToSheetField, string>> {
  const out: Partial<Record<ToSheetField, string>> = {};
  const used = new Set<string>();
  const norm = columns.map((c) => ({ c, n: normHeaderKey(c).replace(/[-/]+/g, '_').replace(/[.:#№()]/g, '').replace(/_+/g, '_').replace(/^_|_$/g, '') }));
  for (const pass of ['exact', 'contains'] as const) {
    for (const f of TO_SHEET_FIELDS) {
      if (out[f]) continue;
      const hit = norm.find(({ c, n }) => !used.has(c) && SYN[f].some((s) => (pass === 'exact' ? n === s : s.length > 3 && n.includes(s))));
      if (hit) {
        out[f] = hit.c;
        used.add(hit.c);
      }
    }
  }
  return out;
}

export async function readToSheet(file: { buffer: Buffer; originalname?: string }) {
  const name = (file.originalname || '').toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.txt')) {
    const t = parseCsvRobust(file.buffer.toString('utf8'));
    return { columns: t.columns, rows: t.rows as Array<Record<string, any>> };
  }
  const t = await parseXlsxRobust(file.buffer);
  return { columns: t.columns, rows: t.rows };
}

const CANCEL_WORDS = /cancel|iptal|annul|отмен|аннул|storno/i;
const OPTION_WORDS = /option|opsiyon|опци|request|talep|запрос|ожидан|wait/i;

/**
 * Строки файла → ревизии. Если есть колонка «взрослые» — строка = номер; иначе строка = турист, туристы
 * одного ваучера с тем же номером и датами собираются в один номер. Ключ — ваучер#n (по порядку в файле).
 */
export function sheetToRevisions(
  rows: Array<Record<string, any>>,
  cols: Partial<Record<ToSheetField, string>>,
  opts: { childMaxAge?: number } = {},
): { revisions: HotelToRevision[]; errors: Array<{ row: number; message: string }> } {
  const childMaxAge = opts.childMaxAge ?? 12;
  const errors: Array<{ row: number; message: string }> = [];
  const get = (r: Record<string, any>, f: ToSheetField) => (cols[f] ? r[cols[f]!] : undefined);
  type Line = { rowNo: number; rev: HotelToRevision; groupKey: string };
  const lines: Line[] = [];
  const perGuest = !cols.adults;
  rows.forEach((r, i) => {
    const rowNo = i + 2;
    const voucher = str(get(r, 'voucher'));
    if (!voucher && !str(get(r, 'guest'))) return; // пустая строка
    if (!voucher) return errors.push({ row: rowNo, message: 'нет ваучера' });
    const checkIn = parseAnyDate(get(r, 'checkIn'));
    let checkOut = parseAnyDate(get(r, 'checkOut'));
    const nights = num(get(r, 'nights'));
    if (checkIn && !checkOut && nights > 0) {
      const d = new Date(`${checkIn}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + nights);
      checkOut = d.toISOString().slice(0, 10);
    }
    if (!checkIn || !checkOut || checkOut <= checkIn) return errors.push({ row: rowNo, message: `ваучер ${voucher}: неверные даты` });
    const room = str(get(r, 'room'));
    if (!room) return errors.push({ row: rowNo, message: `ваучер ${voucher}: нет типа номера` });
    const names = str(get(r, 'guest')).split(/\s*[;\n]\s*|\s*,\s*(?=[A-ZА-ЯÇĞİÖŞÜ][a-zа-яçğıöşü]+\s+[A-ZА-ЯÇĞİÖŞÜ])/u).map((s) => s.trim()).filter(Boolean);
    const birth = parseAnyDate(get(r, 'birthDate'));
    const nat = normalizeCountry(str(get(r, 'nationality')));
    const flight = str(get(r, 'flight')) || null;
    const guests: HotelToGuest[] = names.map((n, gi) => ({ fullName: n, birthDate: gi === 0 && perGuest ? birth : null, nationality: nat, arrivalFlight: flight }));
    const status = str(get(r, 'status'));
    const agesRaw = str(get(r, 'childAges'));
    const ages = agesRaw ? agesRaw.split(/[^\d]+/).filter(Boolean).map(Number).filter((n) => n >= 0 && n < 18) : [];
    const kids = num(get(r, 'children'));
    const rev: HotelToRevision = {
      externalKey: '',
      voucherNo: voucher,
      kind: CANCEL_WORDS.test(status) ? 'cancel' : 'new',
      status: OPTION_WORDS.test(status) ? 'option' : 'ok',
      agencyCode: str(get(r, 'agency')) || null,
      agencyName: str(get(r, 'agency')) || null,
      operatorCode: str(get(r, 'operator')) || null,
      operatorName: str(get(r, 'operator')) || null,
      roomCode: room,
      roomName: room,
      boardCode: str(get(r, 'board')) || null,
      boardName: str(get(r, 'board')) || null,
      checkIn,
      checkOut,
      nights: nights || null,
      adults: Math.max(1, num(get(r, 'adults')) || 1),
      childAges: ages.length ? ages : kids > 0 ? Array(kids).fill(childMaxAge) : [],
      guests,
      price: get(r, 'price') !== undefined && str(get(r, 'price')) !== '' ? num(get(r, 'price')) : null,
      currency: str(get(r, 'currency')).toUpperCase().slice(0, 3) || null,
      note: str(get(r, 'note')) || null,
    };
    lines.push({ rowNo, rev, groupKey: perGuest ? `${voucher}|${room}|${checkIn}|${checkOut}` : `${voucher}|row${i}` });
  });

  // строка = турист: собираем туристов в номер; взрослые = туристы старше возраста ребёнка
  const grouped = new Map<string, Line[]>();
  for (const l of lines) grouped.set(l.groupKey, [...(grouped.get(l.groupKey) || []), l]);
  const revs: HotelToRevision[] = [];
  const seq = new Map<string, number>();
  for (const group of grouped.values()) {
    const first = group[0].rev;
    const rev: HotelToRevision = { ...first };
    if (perGuest) {
      rev.guests = group.flatMap((l) => l.rev.guests);
      const ages = childAgesFrom(rev.guests, rev.checkIn, childMaxAge);
      rev.childAges = first.childAges.length ? first.childAges : ages;
      rev.adults = Math.max(1, rev.guests.length - rev.childAges.length);
      rev.kind = group.every((l) => l.rev.kind === 'cancel') ? 'cancel' : 'new';
      const prices = group.map((l) => l.rev.price).filter((p): p is number => p !== null && p !== undefined);
      rev.price = prices.length ? Math.max(...prices) : null;
    }
    const n = (seq.get(rev.voucherNo) || 0) + 1;
    seq.set(rev.voucherNo, n);
    rev.externalKey = `${rev.voucherNo}#${n}`;
    revs.push(rev);
  }
  return { revisions: revs, errors };
}

/** Ревизия из разбора письма ИИ: проверки кодом — ночи = выезд − заезд, гостей ≈ числу имён */
export function aiChecks(rev: HotelToRevision): string[] {
  const out: string[] = [];
  if (!ISO.test(rev.checkIn) || !ISO.test(rev.checkOut) || rev.checkOut <= rev.checkIn) out.push('даты заезда/выезда');
  else if (rev.nights && nightsBetween(rev.checkIn, rev.checkOut) !== rev.nights) out.push(`ночей в письме ${rev.nights}, по датам ${nightsBetween(rev.checkIn, rev.checkOut)}`);
  const pax = rev.adults + rev.childAges.length;
  if (rev.guests.length && rev.guests.length !== pax) out.push(`гостей ${pax}, имён ${rev.guests.length}`);
  if (!rev.voucherNo) out.push('нет ваучера');
  if (!rev.roomCode) out.push('нет типа номера');
  return out;
}
