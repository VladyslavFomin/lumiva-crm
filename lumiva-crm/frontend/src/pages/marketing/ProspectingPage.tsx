/**
 * Поиск клиентов (md/prospecting_plan.md, этап 1). Папки Страна → Город → Тип бизнеса плитками,
 * внутри — таблица компаний. Данные Google кэшируются 30 дней (условия Google), потом — «Обновить».
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../api/client';
import { PageHero } from '../../components/ui';
import { MainLayout } from '../../layout/MainLayout';
import { useAlertModal } from '../../contexts/AlertModalContext';
import { OutreachLettersPanel, OutreachSettingsPanel, useOutreachT } from './ProspectingOutreach';

type Folder = {
  id: string; country: string; city: string; businessType: string;
  searchStatus: 'idle' | 'searching' | 'done' | 'error'; searchError: string | null; lastAdded: number; lastSearchAt: string | null;
  total: number; withEmail: number; contacted: number; replied: number; leads: number; expired: number;
};
type Usage = { period: string; found: number; foundLimit: number; foundLeft: number; emailsSent: number; emailsLimit: number; cacheDays: number };
type Prospect = {
  id: string; placeId: string; email: string | null; emailStatus: string; status: string; note: string | null; leadId: string | null;
  gName: string | null; gAddress: string | null; gPhone: string | null; gWebsite: string | null; gMapsUrl: string | null;
  gRating: string | null; gRatingsTotal: number | null; gCachedAt: string | null; gDetailsFetchedAt: string | null;
  gLat: number | null; gLng: number | null; fit?: string | null;
};

const STATUSES = ['new', 'queued', 'contacted', 'replied', 'not_interested', 'unsubscribed', 'bounced', 'skipped'] as const;

const L = {
  ru: {
    fit: { hot: 'горячий', warm: 'тёплый', cold: 'холодный' },
    kicker: 'Маркетинг', title: 'Поиск клиентов', sub: 'Находите компании по стране, городу и типу бизнеса. База разложена по папкам, к ней всегда можно вернуться.',
    newSearch: '+ Новый поиск', more: 'Искать ещё', allCountries: 'Все страны', country: 'Страна', city: 'Город', type: 'Тип бизнеса', max: 'Сколько компаний найти',
    countryPh: 'Турция', cityPh: 'Анталья', typePh: 'отель, стоматология, автосервис…', start: 'Найти', cancel: 'Отмена', searching: 'Идёт поиск…',
    kFound: 'Найдено в этом месяце', kFolders: 'Папок', kCompanies: 'Компаний', kEmail: 'С email',
    of: 'из', companies: 'компаний', withEmail: 'с email', contacted: 'написали', replied: 'ответили', leads: 'лидов', added: 'добавлено',
    empty: 'Здесь пока пусто', emptyHint: 'Запустите первый поиск — например, «отель» в Анталье, Турция.',
    name: 'Компания', email: 'Email', phone: 'Телефон', rating: 'Рейтинг', status: 'Статус', site: 'Сайт',
    expired: 'Данные Google устарели', refresh: 'Обновить', del: 'Удалить', delFolder: 'Удалить папку', delFolderQ: 'Удалить папку и все компании в ней?',
    getContacts: 'Получить контакты', gettingContacts: 'Получаем…', allContacts: (n: number) => `Получить контакты у всех (${n})`, allContactsBusy: (a: number, n: number) => `Получаем контакты: ${a} из ${n}…`, allContactsStop: 'Стоп',
    search: 'Поиск по названию, email, сайту', notLoaded: '—', noEmail: 'не найден', noSite: 'нет сайта', back: 'Назад', quota: 'Квота месяца исчерпана',
    errDaily: 'Дневной лимит поиска платформы исчерпан — продолжится завтра.', errQuota: 'Квота месяца исчерпана.', errSearch: 'Поиск не удался',
    cacheNote: (d: number) => `По условиям Google данные компаний (название, адрес, телефон) хранятся ${d} дней, затем их можно обновить. Email и статусы хранятся всегда.`,
    st: { new: 'Новая', queued: 'В очереди', contacted: 'Написали', replied: 'Ответили', not_interested: 'Не интересно', unsubscribed: 'Отписались', bounced: 'Не доставлено', skipped: 'Пропущена' },
  },
  en: {
    fit: { hot: 'hot', warm: 'warm', cold: 'cold' },
    kicker: 'Marketing', title: 'Prospecting', sub: 'Find companies by country, city and business type. The base is organised in folders you can always come back to.',
    newSearch: '+ New search', more: 'Find more', allCountries: 'All countries', country: 'Country', city: 'City', type: 'Business type', max: 'How many companies',
    countryPh: 'Turkey', cityPh: 'Antalya', typePh: 'hotel, dentist, car service…', start: 'Search', cancel: 'Cancel', searching: 'Searching…',
    kFound: 'Found this month', kFolders: 'Folders', kCompanies: 'Companies', kEmail: 'With email',
    of: 'of', companies: 'companies', withEmail: 'with email', contacted: 'contacted', replied: 'replied', leads: 'leads', added: 'added',
    empty: 'Nothing here yet', emptyHint: 'Run your first search — e.g. “hotel” in Antalya, Turkey.',
    name: 'Company', email: 'Email', phone: 'Phone', rating: 'Rating', status: 'Status', site: 'Website',
    expired: 'Google data expired', refresh: 'Refresh', del: 'Delete', delFolder: 'Delete folder', delFolderQ: 'Delete the folder and all its companies?',
    getContacts: 'Get contacts', gettingContacts: 'Getting…', allContacts: (n: number) => `Get contacts for all (${n})`, allContactsBusy: (a: number, n: number) => `Getting contacts: ${a} of ${n}…`, allContactsStop: 'Stop',
    search: 'Search by name, email, website', notLoaded: '—', noEmail: 'not found', noSite: 'no website', back: 'Back', quota: 'Monthly quota used up',
    errDaily: 'Platform daily search limit reached — continues tomorrow.', errQuota: 'Monthly quota used up.', errSearch: 'Search failed',
    cacheNote: (d: number) => `Under Google's terms company data (name, address, phone) is kept for ${d} days, then it can be refreshed. Emails and statuses are kept permanently.`,
    st: { new: 'New', queued: 'Queued', contacted: 'Contacted', replied: 'Replied', not_interested: 'Not interested', unsubscribed: 'Unsubscribed', bounced: 'Bounced', skipped: 'Skipped' },
  },
  tr: {
    fit: { hot: 'sıcak', warm: 'ılık', cold: 'soğuk' },
    kicker: 'Pazarlama', title: 'Müşteri bulma', sub: 'Şirketleri ülke, şehir ve iş türüne göre bulun. Veri tabanı klasörlere ayrılır, her zaman geri dönebilirsiniz.',
    newSearch: '+ Yeni arama', more: 'Daha fazla bul', allCountries: 'Tüm ülkeler', country: 'Ülke', city: 'Şehir', type: 'İş türü', max: 'Kaç şirket',
    countryPh: 'Türkiye', cityPh: 'Antalya', typePh: 'otel, diş kliniği, oto servis…', start: 'Ara', cancel: 'İptal', searching: 'Aranıyor…',
    kFound: 'Bu ay bulunan', kFolders: 'Klasör', kCompanies: 'Şirket', kEmail: 'E-postalı',
    of: '/', companies: 'şirket', withEmail: 'e-postalı', contacted: 'yazıldı', replied: 'yanıtladı', leads: 'potansiyel', added: 'eklendi',
    empty: 'Henüz boş', emptyHint: 'İlk aramayı başlatın — örneğin Antalya, Türkiye’de “otel”.',
    name: 'Şirket', email: 'E-posta', phone: 'Telefon', rating: 'Puan', status: 'Durum', site: 'Web sitesi',
    expired: 'Google verisi eskidi', refresh: 'Yenile', del: 'Sil', delFolder: 'Klasörü sil', delFolderQ: 'Klasör ve içindeki tüm şirketler silinsin mi?',
    getContacts: 'İletişim bilgilerini al', gettingContacts: 'Alınıyor…', allContacts: (n: number) => `Tümünün iletişim bilgilerini al (${n})`, allContactsBusy: (a: number, n: number) => `İletişim bilgileri alınıyor: ${a} / ${n}…`, allContactsStop: 'Durdur',
    search: 'Ad, e-posta, site ile ara', notLoaded: '—', noEmail: 'bulunamadı', noSite: 'site yok', back: 'Geri', quota: 'Aylık kota doldu',
    errDaily: 'Platformun günlük arama limiti doldu — yarın devam eder.', errQuota: 'Aylık kota doldu.', errSearch: 'Arama başarısız',
    cacheNote: (d: number) => `Google koşulları gereği şirket verileri (ad, adres, telefon) ${d} gün saklanır, sonra yenilenebilir. E-postalar ve durumlar kalıcıdır.`,
    st: { new: 'Yeni', queued: 'Sırada', contacted: 'Yazıldı', replied: 'Yanıtladı', not_interested: 'İlgilenmiyor', unsubscribed: 'Abonelikten çıktı', bounced: 'İletilmedi', skipped: 'Atlandı' },
  },
  uk: {
    fit: { hot: 'гарячий', warm: 'теплий', cold: 'холодний' },
    kicker: 'Маркетинг', title: 'Пошук клієнтів', sub: 'Знаходьте компанії за країною, містом і типом бізнесу. База розкладена по папках, до неї завжди можна повернутися.',
    newSearch: '+ Новий пошук', more: 'Шукати ще', allCountries: 'Усі країни', country: 'Країна', city: 'Місто', type: 'Тип бізнесу', max: 'Скільки компаній знайти',
    countryPh: 'Туреччина', cityPh: 'Анталія', typePh: 'готель, стоматологія, автосервіс…', start: 'Знайти', cancel: 'Скасувати', searching: 'Триває пошук…',
    kFound: 'Знайдено цього місяця', kFolders: 'Папок', kCompanies: 'Компаній', kEmail: 'З email',
    of: 'з', companies: 'компаній', withEmail: 'з email', contacted: 'написали', replied: 'відповіли', leads: 'лідів', added: 'додано',
    empty: 'Тут поки порожньо', emptyHint: 'Запустіть перший пошук — наприклад, «готель» в Анталії, Туреччина.',
    name: 'Компанія', email: 'Email', phone: 'Телефон', rating: 'Рейтинг', status: 'Статус', site: 'Сайт',
    expired: 'Дані Google застаріли', refresh: 'Оновити', del: 'Видалити', delFolder: 'Видалити папку', delFolderQ: 'Видалити папку і всі компанії в ній?',
    getContacts: 'Отримати контакти', gettingContacts: 'Отримуємо…', allContacts: (n: number) => `Отримати контакти в усіх (${n})`, allContactsBusy: (a: number, n: number) => `Отримуємо контакти: ${a} з ${n}…`, allContactsStop: 'Стоп',
    search: 'Пошук за назвою, email, сайтом', notLoaded: '—', noEmail: 'не знайдено', noSite: 'немає сайту', back: 'Назад', quota: 'Квоту місяця вичерпано',
    errDaily: 'Денний ліміт пошуку платформи вичерпано — продовжиться завтра.', errQuota: 'Квоту місяця вичерпано.', errSearch: 'Пошук не вдався',
    cacheNote: (d: number) => `За умовами Google дані компаній (назва, адреса, телефон) зберігаються ${d} днів, потім їх можна оновити. Email і статуси зберігаються завжди.`,
    st: { new: 'Нова', queued: 'У черзі', contacted: 'Написали', replied: 'Відповіли', not_interested: 'Не цікаво', unsubscribed: 'Відписалися', bounced: 'Не доставлено', skipped: 'Пропущена' },
  },
};

const card = 'rounded-[12px] border border-[#e7e7e7] bg-white';
const mono = 'font-[var(--ff-mono-ui)] text-[10px] uppercase tracking-[.08em] text-[#888]';

export function ProspectingPage() {
  return (
    <MainLayout>
      <ProspectingContent />
    </MainLayout>
  );
}

function ProspectingContent() {
  const { i18n } = useTranslation();
  const lang = ((i18n.language || 'ru').slice(0, 2) as keyof typeof L) in L ? ((i18n.language || 'ru').slice(0, 2) as keyof typeof L) : 'ru';
  const t = L[lang];
  const { showAlert } = useAlertModal();

  const [folders, setFolders] = useState<Folder[] | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [country, setCountry] = useState<string | null>(null);
  const [city, setCity] = useState<string | null>(null);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [modal, setModal] = useState<null | { country: string; city: string; businessType: string; max: number }>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.get<{ folders: Folder[]; usage: Usage }>('/prospecting/folders');
      setFolders(r.folders);
      setUsage(r.usage);
      setLoadError(null);
    } catch (e: any) {
      setLoadError(e?.message || 'Error');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  // пока где-то идёт поиск — опрашиваем каждые 3 с
  const anySearching = !!folders?.some((f) => f.searchStatus === 'searching');
  useEffect(() => {
    if (!anySearching) return;
    const h = window.setInterval(() => void load(), 3000);
    return () => window.clearInterval(h);
  }, [anySearching, load]);

  const startSearch = async () => {
    if (!modal) return;
    setBusy(true);
    try {
      const f = await api.post<Folder>('/prospecting/search', modal);
      setModal(null);
      setCountry(f.country);
      setCity(f.city);
      setFolderId(f.id);
      await load();
    } catch (e: any) {
      showAlert(e?.message || t.errSearch, { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const list = folders || [];
  const countries = useMemo(() => group(list, (f) => f.country), [list]);
  const cities = useMemo(() => group(list.filter((f) => country && eq(f.country, country)), (f) => f.city), [list, country]);
  const types = list.filter((f) => country && city && eq(f.country, country) && eq(f.city, city));
  const folder = list.find((f) => f.id === folderId) || null;
  const sum = (k: keyof Folder) => list.reduce((s, f) => s + Number(f[k] || 0), 0);

  const crumbs = (
    <div className="mb-4 flex flex-wrap items-center gap-1.5 text-[13px]">
      <button type="button" className={country ? 'text-[#555] hover:text-[#222]' : 'font-medium text-[#222]'} onClick={() => { setCountry(null); setCity(null); setFolderId(null); }}>{t.allCountries}</button>
      {country && <><span className="text-[#b5b5b5]">/</span><button type="button" className={city ? 'text-[#555] hover:text-[#222]' : 'font-medium text-[#222]'} onClick={() => { setCity(null); setFolderId(null); }}>{country}</button></>}
      {city && <><span className="text-[#b5b5b5]">/</span><button type="button" className={folder ? 'text-[#555] hover:text-[#222]' : 'font-medium text-[#222]'} onClick={() => setFolderId(null)}>{city}</button></>}
      {folder && <><span className="text-[#b5b5b5]">/</span><span className="font-medium text-[#222]">{folder.businessType}</span></>}
    </div>
  );

  return (
    <div className="space-y-5">
      <PageHero
        kicker={t.kicker}
        title={t.title}
        subtitle={t.sub}
        actions={
          <button type="button" className="btn-primary" disabled={!!usage && usage.foundLeft <= 0} title={usage && usage.foundLeft <= 0 ? t.quota : undefined}
            onClick={() => setModal({ country: country || '', city: city || '', businessType: folder?.businessType || '', max: 20 })}>
            {t.newSearch}
          </button>
        }
      />

      {loadError && <div className={`${card} p-4 text-sm text-[#9a1f31]`}>{loadError}</div>}

      {usage && (
        <div className={`${card} grid grid-cols-2 md:grid-cols-4`}>
          {[
            [t.kFound, `${usage.found}`, `${t.of} ${usage.foundLimit}`],
            [t.kFolders, `${list.length}`, ''],
            [t.kCompanies, `${sum('total')}`, ''],
            [t.kEmail, `${sum('withEmail')}`, ''],
          ].map(([label, val, hint], i) => (
            <div key={i} className={`p-4 ${i ? 'border-l border-[#e7e7e7]' : ''}`}>
              <div className={mono}>{label}</div>
              <div className="mt-1 text-[27px] font-semibold leading-none tabular-nums" style={{ fontFamily: 'var(--ff-heading)' }}>{val}</div>
              {hint && <div className="mt-1 font-[var(--ff-mono-ui)] text-[10.5px] text-[#888]">{hint}</div>}
            </div>
          ))}
        </div>
      )}

      {folders && !folders.length && (
        <div className={`${card} flex flex-col items-center px-6 py-14 text-center`}>
          <div className="text-[15px] font-semibold text-[#222]">{t.empty}</div>
          <div className="mt-1 max-w-[420px] text-[13px] text-[#888]">{t.emptyHint}</div>
          <button type="button" className="btn-secondary mt-4" onClick={() => setModal({ country: '', city: '', businessType: '', max: 20 })}>{t.newSearch.replace('+ ', '')}</button>
        </div>
      )}

      {!!list.length && (
        <div>
          {crumbs}
          {!country && <Tiles items={countries.map(([name, fs]) => ({ key: name, title: name, fs }))} t={t} onOpen={(k) => setCountry(k)} />}
          {country && !city && <Tiles items={cities.map(([name, fs]) => ({ key: name, title: name, fs }))} t={t} onOpen={(k) => setCity(k)} />}
          {country && city && !folder && <Tiles items={types.map((f) => ({ key: f.id, title: f.businessType, fs: [f] }))} t={t} onOpen={(k) => setFolderId(k)} />}
          {folder && (
            <FolderView
              key={folder.id}
              folder={folder}
              t={t}
              usage={usage}
              onMore={() => setModal({ country: folder.country, city: folder.city, businessType: folder.businessType, max: 20 })}
              onDeleted={() => { setFolderId(null); void load(); }}
              onChanged={() => void load()}
            />
          )}
          {usage && <p className="mt-4 max-w-[720px] text-[12px] text-[#888]">{t.cacheNote(usage.cacheDays)}</p>}
        </div>
      )}

      {modal && (
        <div className="lv-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onMouseDown={(e) => e.target === e.currentTarget && !busy && setModal(null)}>
          <div className="lv-dialog w-full max-w-[440px] rounded-[14px] bg-white p-6 shadow-[0_24px_60px_rgba(0,0,0,.18)]">
            <h3 className="mb-4 text-[20px] font-semibold" style={{ fontFamily: 'var(--ff-heading)' }}>{t.newSearch.replace('+ ', '')}</h3>
            {([['country', t.country, t.countryPh], ['city', t.city, t.cityPh], ['businessType', t.type, t.typePh]] as const).map(([k, label, ph]) => (
              <label key={k} className="mb-3 block">
                <span className="mb-1 block text-[11px] text-[#888]">{label} *</span>
                <input className="h-9 w-full rounded-lg border border-[#e7e7e7] px-2.5 text-[13px] outline-none focus:border-[#222]" placeholder={ph}
                  list={`prosp-dl-${k}`} value={modal[k]} onChange={(e) => setModal({ ...modal, [k]: e.target.value })} />
                {/* уже существующие значения — чтобы «Турция» и «Türkey» не становились разными папками */}
                <datalist id={`prosp-dl-${k}`}>
                  {[...new Set(list.filter((f) => k === 'country' || (eq(f.country, modal.country) && (k === 'city' || eq(f.city, modal.city)))).map((f) => f[k]))].map((v) => <option key={v} value={v} />)}
                </datalist>
              </label>
            ))}
            <label className="mb-1 block">
              <span className="mb-1 block text-[11px] text-[#888]">{t.max}</span>
              <select className="base-select h-9 w-full rounded-lg border border-[#e7e7e7] px-2.5 text-[13px]" value={modal.max} onChange={(e) => setModal({ ...modal, max: Number(e.target.value) })}>
                {[10, 20, 40, 60].map((n) => <option key={n} value={n} disabled={!!usage && n > usage.foundLeft && n !== 10}>{n}</option>)}
              </select>
            </label>
            {usage && <div className="mb-4 font-[var(--ff-mono-ui)] text-[10.5px] text-[#888]">{t.kFound}: {usage.found} {t.of} {usage.foundLimit}</div>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => setModal(null)}>{t.cancel}</button>
              <button type="button" className="btn-primary" disabled={busy || !modal.country.trim() || !modal.city.trim() || !modal.businessType.trim()} onClick={() => void startSearch()}>{t.start}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function eq(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function group(fs: Folder[], key: (f: Folder) => string): Array<[string, Folder[]]> {
  const m = new Map<string, Folder[]>();
  for (const f of fs) {
    const k = key(f);
    const hit = [...m.keys()].find((x) => eq(x, k));
    m.set(hit ?? k, [...(m.get(hit ?? k) || []), f]);
  }
  return [...m.entries()];
}

function Tiles({ items, t, onOpen }: { items: Array<{ key: string; title: string; fs: Folder[] }>; t: (typeof L)['ru']; onOpen: (key: string) => void }) {
  return (
    <div className="lv-stagger grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(240px,1fr))]">
      {items.map((it) => {
        const s = (k: keyof Folder) => it.fs.reduce((a, f) => a + Number(f[k] || 0), 0);
        const searching = it.fs.some((f) => f.searchStatus === 'searching');
        return (
          <button key={it.key} type="button" onClick={() => onOpen(it.key)}
            className={`${card} lv-press p-4 text-left transition-colors hover:border-[#222]`}>
            <div className="flex items-start justify-between gap-2">
              <div className="text-[17px] font-semibold leading-tight text-[#222]" style={{ fontFamily: 'var(--ff-heading)' }}>{it.title}</div>
              {searching && <span className="shrink-0 rounded-md border border-[#bcd0e6] bg-[#eef3f9] px-1.5 py-0.5 text-[10px] text-[#1769d1]">{t.searching}</span>}
            </div>
            <div className="mt-3 text-[26px] font-semibold leading-none tabular-nums" style={{ fontFamily: 'var(--ff-heading)' }}>{s('total')}</div>
            <div className="mt-0.5 text-[12px] text-[#888]">{t.companies}</div>
            <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 font-[var(--ff-mono-ui)] text-[10.5px] text-[#555]">
              <span>{s('withEmail')} {t.withEmail}</span>
              <span>{s('contacted')} {t.contacted}</span>
              <span>{s('replied')} {t.replied}</span>
              <span>{s('leads')} {t.leads}</span>
            </div>
          </button>
        );
      })}
    </div>
  );
}

function FolderView({ folder, t, usage, onMore, onDeleted, onChanged }: {
  folder: Folder; t: (typeof L)['ru']; usage: Usage | null; onMore: () => void; onDeleted: () => void; onChanged: () => void;
}) {
  const { showAlert } = useAlertModal();
  const [rows, setRows] = useState<Prospect[] | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [confirmDel, setConfirmDel] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [view, setView] = useState<'companies' | 'outreach' | 'letters'>('companies');
  const ot = useOutreachT();

  const load = useCallback(async () => {
    const r = await api.get<{ prospects: Prospect[] }>(`/prospecting/folders/${folder.id}/prospects`, { params: { q: q || undefined, status: status || undefined } });
    setRows(r.prospects);
  }, [folder.id, q, status]);
  useEffect(() => {
    const h = window.setTimeout(() => void load().catch((e) => showAlert(e?.message || 'Error', { variant: 'error' })), q ? 300 : 0);
    return () => window.clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);
  // во время поиска таблица дополняется
  useEffect(() => {
    if (folder.searchStatus !== 'searching') return;
    const h = window.setInterval(() => void load().catch(() => undefined), 3000);
    return () => window.clearInterval(h);
  }, [folder.searchStatus, load]);
  useEffect(() => {
    if (folder.searchStatus === 'done' || folder.searchStatus === 'error') void load().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folder.searchStatus]);

  const patch = async (id: string, body: Partial<Prospect>) => {
    setBusyId(id);
    try {
      await api.patch(`/prospecting/prospects/${id}`, body);
      setRows((rs) => rs?.map((r) => (r.id === id ? { ...r, ...body } : r)) || rs);
      onChanged();
    } catch (e: any) {
      showAlert(e?.message || 'Error', { variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };
  const refresh = async (id: string) => {
    setBusyId(id);
    try {
      const r = await api.post<Prospect>(`/prospecting/prospects/${id}/refresh`, {});
      setRows((rs) => rs?.map((x) => (x.id === id ? r : x)) || rs);
      onChanged();
    } catch (e: any) {
      showAlert(e?.message || 'Error', { variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };
  const getContacts = async (id: string) => {
    setBusyId(id);
    try {
      const r = await api.post<Prospect>(`/prospecting/prospects/${id}/contacts`, {}, { timeout: 60000 });
      setRows((rs) => rs?.map((x) => (x.id === id ? r : x)) || rs);
      onChanged();
    } catch (e: any) {
      showAlert(e?.message || 'Error', { variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };
  // массово: только у компаний, по которым ещё не запрашивали детали (поиск вручную сохраняет их без контактов)
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
  const bulkStop = useRef(false);
  const needContacts = (rows || []).filter((r) => !!r.gCachedAt && !r.gDetailsFetchedAt);
  const getAllContacts = async () => {
    const ids = needContacts.map((r) => r.id);
    bulkStop.current = false;
    setBulk({ done: 0, total: ids.length });
    try {
      for (let i = 0; i < ids.length && !bulkStop.current; i++) {
        setBusyId(ids[i]);
        try {
          const r = await api.post<Prospect>(`/prospecting/prospects/${ids[i]}/contacts`, {}, { timeout: 60000 });
          setRows((rs) => rs?.map((x) => (x.id === ids[i] ? r : x)) || rs);
        } catch (e: any) {
          showAlert(e?.message || 'Error', { variant: 'error' });
          break;
        }
        setBulk({ done: i + 1, total: ids.length });
      }
    } finally {
      setBusyId(null);
      setBulk(null);
      onChanged();
    }
  };
  const remove = async (id: string) => {
    await api.del(`/prospecting/prospects/${id}`).catch((e: any) => showAlert(e?.message || 'Error', { variant: 'error' }));
    setRows((rs) => rs?.filter((r) => r.id !== id) || rs);
    onChanged();
  };
  const delFolder = async () => {
    await api.del(`/prospecting/folders/${folder.id}`).catch((e: any) => showAlert(e?.message || 'Error', { variant: 'error' }));
    setConfirmDel(false);
    onDeleted();
  };

  const err = folder.searchError === 'daily_cap' ? t.errDaily : folder.searchError === 'quota' ? t.errQuota : folder.searchStatus === 'error' ? `${t.errSearch}: ${folder.searchError || ''}` : null;

  const tabs = (
    <div className="flex gap-5 border-b border-[#e7e7e7]">
      {([['companies', t.kCompanies], ['outreach', ot.tabOutreach], ['letters', ot.tabLetters]] as const).map(([k, l]) => (
        <button key={k} type="button" onClick={() => setView(k)}
          className={`-mb-px border-b-2 pb-2 text-[13px] ${view === k ? 'border-[#222] font-medium text-[#222]' : 'border-transparent text-[#888] hover:text-[#222]'}`}>
          {l}{k === 'companies' ? <span className="ml-1 font-[var(--ff-mono-ui)] text-[10px] text-[#888]">{folder.total}</span> : null}
        </button>
      ))}
    </div>
  );
  if (view === 'outreach') return <div className="space-y-4">{tabs}<OutreachSettingsPanel folderId={folder.id} onChanged={onChanged} /></div>;
  if (view === 'letters') return <div className="space-y-4">{tabs}<OutreachLettersPanel folderId={folder.id} onChanged={onChanged} /></div>;

  return (
    <div className="space-y-3">
      {tabs}
      <div className="flex flex-wrap items-center gap-2">
        <input className="h-9 min-w-[240px] flex-1 rounded-lg border border-[#e7e7e7] bg-white px-2.5 text-[13px] outline-none focus:border-[#222]" placeholder={t.search} value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="base-select h-9 rounded-lg border border-[#e7e7e7] bg-white px-2.5 text-[13px]" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">{t.status}: —</option>
          {STATUSES.map((s) => <option key={s} value={s}>{t.st[s]}</option>)}
        </select>
        {folder.searchStatus === 'searching'
          ? <span className="rounded-md border border-[#bcd0e6] bg-[#eef3f9] px-2 py-1 text-[12px] text-[#1769d1]">{t.searching}</span>
          : <button type="button" className="btn-secondary" disabled={!!usage && usage.foundLeft <= 0} onClick={onMore}>{t.more}</button>}
        {bulk ? (
          <>
            <span className="rounded-md border border-[#bcd0e6] bg-[#eef3f9] px-2 py-1 text-[12px] text-[#1769d1]">{t.allContactsBusy(bulk.done, bulk.total)}</span>
            <button type="button" className="btn-ghost" onClick={() => { bulkStop.current = true; }}>{t.allContactsStop}</button>
          </>
        ) : needContacts.length > 0 && folder.searchStatus !== 'searching' ? (
          <button type="button" className="btn-secondary" disabled={!!busyId} onClick={() => void getAllContacts()}>{t.allContacts(needContacts.length)}</button>
        ) : null}
        <button type="button" className="btn-ghost" onClick={() => setConfirmDel(true)}>{t.delFolder}</button>
      </div>
      {folder.searchStatus !== 'searching' && folder.lastSearchAt && !err && (
        <div className="font-[var(--ff-mono-ui)] text-[10.5px] text-[#888]">+{folder.lastAdded} {t.added}</div>
      )}
      {err && <div className="rounded-lg border border-[#f0d9a8] bg-[#fbf2dc] px-3 py-2 text-[12.5px] text-[#7a4a09]">{err}</div>}

      <div className={`${card} overflow-x-auto`}>
        <table className="w-full min-w-[900px] text-[12.5px]">
          <thead className="bg-[#fafafa]">
            <tr>{[t.name, t.email, t.phone, t.rating, t.status, ''].map((h, i) => <th key={i} className={`${mono} border-b border-[#f0f0f0] px-3.5 py-2.5 text-left font-normal`}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows === null && <tr><td colSpan={6} className="px-3.5 py-6 text-center text-[#888]">…</td></tr>}
            {rows?.length === 0 && <tr><td colSpan={6} className="px-3.5 py-8 text-center text-[#888]">{folder.searchStatus === 'searching' ? t.searching : t.empty}</td></tr>}
            {rows?.map((r) => {
              const expired = !r.gCachedAt;
              const detailsStale = !r.gDetailsFetchedAt || Date.now() - new Date(r.gDetailsFetchedAt).getTime() >= 30 * 24 * 60 * 60 * 1000;
              return (
                <tr key={r.id} className="border-b border-[#f0f0f0] last:border-0 hover:bg-[#fafafa]">
                  <td className="px-3.5 py-2.5 align-top">
                    {expired ? (
                      <span className="text-[#888]">{t.expired}</span>
                    ) : (
                      <>
                        <div className="font-medium text-[#222]">
                          {r.gMapsUrl ? <a href={r.gMapsUrl} target="_blank" rel="noreferrer" className="hover:underline">{r.gName}</a> : r.gName}
                          {r.fit && r.fit !== 'skip' && (
                            <span className={`ml-1.5 rounded-md border px-1.5 py-px align-middle text-[10px] font-normal ${r.fit === 'hot' ? 'border-[#c5e3d2] bg-[#eaf4ee] text-[#175c3d]' : r.fit === 'warm' ? 'border-[#f0d9a8] bg-[#fbf2dc] text-[#7a4a09]' : 'border-[#e7e7e7] bg-[#f5f5f5] text-[#555]'}`}>{t.fit[r.fit as 'hot' | 'warm' | 'cold']}</span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11.5px] text-[#888]">{r.gAddress}</div>
                        {r.gLat != null && r.gLng != null && <div className="mt-0.5 font-[var(--ff-mono-ui)] text-[10px] text-[#999]">{r.gLat.toFixed(5)}, {r.gLng.toFixed(5)}</div>}
                        {r.gWebsite && <a href={r.gWebsite} target="_blank" rel="noreferrer" className="mt-0.5 block max-w-[280px] truncate text-[11.5px] text-[#555] underline">{r.gWebsite.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a>}
                      </>
                    )}
                  </td>
                  <td className="px-3.5 py-2.5 align-top">
                    {r.email ? <span className="text-[#222]">{r.email}</span> : <span className="text-[#b5b5b5]">{r.emailStatus === 'pending' ? t.notLoaded : r.emailStatus === 'no_website' ? t.noSite : t.noEmail}</span>}
                  </td>
                  <td className="px-3.5 py-2.5 align-top text-[#555]">{expired ? '—' : r.gPhone || '—'}</td>
                  <td className="px-3.5 py-2.5 align-top tabular-nums text-[#555]">{!expired && r.gRating ? `${Number(r.gRating).toFixed(1)} · ${r.gRatingsTotal ?? 0}` : '—'}</td>
                  <td className="px-3.5 py-2.5 align-top">
                    <select className="base-select h-8 rounded-lg border border-[#e7e7e7] bg-white px-2 text-[12px]" disabled={busyId === r.id} value={r.status} onChange={(e) => void patch(r.id, { status: e.target.value })}>
                      {STATUSES.map((s) => <option key={s} value={s}>{t.st[s]}</option>)}
                    </select>
                  </td>
                  <td className="whitespace-nowrap px-3.5 py-2.5 text-right align-top">
                    {expired && <button type="button" className="btn-secondary btn-sm mr-1" disabled={busyId === r.id} onClick={() => void refresh(r.id)}>{t.refresh}</button>}
                    {!expired && detailsStale && <button type="button" className="btn-secondary btn-sm mr-1" disabled={busyId === r.id} onClick={() => void getContacts(r.id)}>{busyId === r.id ? t.gettingContacts : t.getContacts}</button>}
                    <button type="button" className="btn-ghost btn-sm" disabled={busyId === r.id} onClick={() => void remove(r.id)}>{t.del}</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {confirmDel && (
        <div className="lv-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onMouseDown={(e) => e.target === e.currentTarget && setConfirmDel(false)}>
          <div className="lv-dialog w-full max-w-[400px] rounded-[14px] bg-white p-6 shadow-[0_24px_60px_rgba(0,0,0,.18)]">
            <h3 className="mb-2 text-[19px] font-semibold" style={{ fontFamily: 'var(--ff-heading)' }}>{t.delFolder}</h3>
            <p className="mb-5 text-[13px] text-[#555]">{t.delFolderQ}</p>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setConfirmDel(false)}>{t.cancel}</button>
              <button type="button" className="btn-danger" onClick={() => void delFolder()}>{t.del}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ProspectingPage;
