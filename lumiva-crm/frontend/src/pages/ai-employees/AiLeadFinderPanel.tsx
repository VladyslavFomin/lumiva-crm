/**
 * ИИ-агент поиска лидов (роль lead_finder): целевой профиль (страны, города, типы бизнеса, фильтры),
 * дневной лимит и час запуска, «Искать сейчас», итог последнего поиска. Поиск делает бэкенд
 * prospecting/prospecting-agent.service.ts, компании ложатся в «Маркетинг → Поиск клиентов».
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';

type Target = { country: string; cities: string[]; types: string[] };
type Profile = { targets: Target[]; minRating: number | null; minReviews: number | null; requireEmail: boolean; excludeWords: string[]; dailyLimit: number; runHourUtc: number };
type Summary = { added: number; withEmail: number; skipped: number; spent: number; folders: Array<{ id: string; label: string; added: number }>; error: string | null };
type Data = {
  profile: Profile; today: { spent: number; limit: number }; lastRunAt: string | null; last: Summary | null; running: boolean;
  usage: { found: number; foundLimit: number; foundLeft: number };
};

const L = {
  ru: {
    title: 'Целевой профиль', sub: 'Где и кого искать. Агент каждый день проходит по кругу все сочетания страна × город × тип бизнеса и добавляет новые компании в «Поиск клиентов».',
    country: 'Страна', cities: 'Города (через запятую)', types: 'Типы бизнеса (через запятую)', addTarget: '+ Страна', remove: 'Убрать',
    filters: 'Фильтры', minRating: 'Мин. рейтинг Google', minReviews: 'Мин. отзывов', requireEmail: 'Только компании с email', exclude: 'Исключить, если в названии (через запятую)',
    schedule: 'Расписание', daily: 'Компаний в день', hour: 'Час запуска (UTC)', save: 'Сохранить', saved: 'Сохранено', runNow: 'Искать сейчас', running: 'Идёт поиск…',
    today: 'Сегодня', of: 'из', month: 'В этом месяце', last: 'Последний поиск', found: 'новых', withEmail: 'с email', skipped: 'пропущено', open: 'Открыть «Поиск клиентов»',
    hint: 'Фильтры по рейтингу и стоп-словам срабатывают до платного запроса к Google — отсеянные компании квоту не тратят.',
    notActive: 'Сотрудник на паузе — поиск по расписанию не идёт.', quota: 'Квота месяца исчерпана.', cap: 'Дневной лимит платформы исчерпан — продолжит завтра.', none: 'Новых компаний по профилю не нашлось — добавьте города или типы.',
    empty: 'Добавьте хотя бы одну страну с городами и типами бизнеса.',
  },
  en: {
    title: 'Target profile', sub: 'Where and whom to look for. Every day the agent cycles through all country × city × business type combinations and adds new companies to Prospecting.',
    country: 'Country', cities: 'Cities (comma-separated)', types: 'Business types (comma-separated)', addTarget: '+ Country', remove: 'Remove',
    filters: 'Filters', minRating: 'Min Google rating', minReviews: 'Min reviews', requireEmail: 'Only companies with an email', exclude: 'Exclude if the name contains (comma-separated)',
    schedule: 'Schedule', daily: 'Companies per day', hour: 'Run hour (UTC)', save: 'Save', saved: 'Saved', runNow: 'Search now', running: 'Searching…',
    today: 'Today', of: 'of', month: 'This month', last: 'Last search', found: 'new', withEmail: 'with email', skipped: 'skipped', open: 'Open Prospecting',
    hint: 'Rating and stop-word filters apply before the paid Google request — filtered companies do not use the quota.',
    notActive: 'The employee is paused — scheduled search is not running.', quota: 'Monthly quota is used up.', cap: 'Platform daily limit reached — continues tomorrow.', none: 'No new companies for the profile — add cities or types.',
    empty: 'Add at least one country with cities and business types.',
  },
  tr: {
    title: 'Hedef profil', sub: 'Nerede ve kimi arayacağı. Ajan her gün tüm ülke × şehir × iş türü kombinasyonlarını sırayla dolaşır ve yeni şirketleri Müşteri bulma’ya ekler.',
    country: 'Ülke', cities: 'Şehirler (virgülle)', types: 'İş türleri (virgülle)', addTarget: '+ Ülke', remove: 'Kaldır',
    filters: 'Filtreler', minRating: 'Min. Google puanı', minReviews: 'Min. yorum', requireEmail: 'Sadece e-postası olan şirketler', exclude: 'Adında geçerse hariç tut (virgülle)',
    schedule: 'Zamanlama', daily: 'Günlük şirket', hour: 'Başlama saati (UTC)', save: 'Kaydet', saved: 'Kaydedildi', runNow: 'Şimdi ara', running: 'Aranıyor…',
    today: 'Bugün', of: '/', month: 'Bu ay', last: 'Son arama', found: 'yeni', withEmail: 'e-postalı', skipped: 'atlandı', open: 'Müşteri bulma’yı aç',
    hint: 'Puan ve yasaklı kelime filtreleri ücretli Google isteğinden önce uygulanır — elenen şirketler kotayı harcamaz.',
    notActive: 'Çalışan duraklatıldı — zamanlanmış arama çalışmıyor.', quota: 'Aylık kota doldu.', cap: 'Platformun günlük limiti doldu — yarın devam eder.', none: 'Profile uyan yeni şirket yok — şehir veya tür ekleyin.',
    empty: 'Şehirleri ve iş türleriyle en az bir ülke ekleyin.',
  },
};

const input = 'h-9 w-full rounded-lg border border-[#e7e7e7] bg-white px-2.5 text-[13px] outline-none focus:border-[#222]';
const label = 'mb-1 block text-[11px] text-[#888]';
const card = 'rounded-[12px] border border-[#e7e7e7] bg-white p-5';

export function AiLeadFinderPanel({ agentId, agentStatus }: { agentId: string; agentStatus: string }) {
  const { i18n } = useTranslation();
  const lang = (i18n.language || 'ru').slice(0, 2);
  const t = L[(lang in L ? lang : 'en') as keyof typeof L];
  const [data, setData] = useState<Data | null>(null);
  const [p, setP] = useState<Profile | null>(null);
  // поля-списки редактируются строкой, в профиль уходят массивами
  const [raw, setRaw] = useState<Array<{ country: string; cities: string; types: string }>>([]);
  const [exclude, setExclude] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState('');

  const apply = (d: Data) => {
    setData(d);
    setP(d.profile);
    setRaw(d.profile.targets.length ? d.profile.targets.map((x) => ({ country: x.country, cities: x.cities.join(', '), types: x.types.join(', ') })) : [{ country: '', cities: '', types: '' }]);
    setExclude(d.profile.excludeWords.join(', '));
  };
  const load = () => api.get<Data>(`/prospecting/agents/${agentId}/profile`).then(apply);
  useEffect(() => {
    load().catch((e) => setMsg({ ok: false, text: e?.message || 'Error' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId]);
  // пока идёт поиск — обновляем итог
  useEffect(() => {
    if (!data?.running) return;
    const h = window.setInterval(() => void api.get<Data>(`/prospecting/agents/${agentId}/profile`).then((d) => setData(d)).catch(() => undefined), 4000);
    return () => window.clearInterval(h);
  }, [data?.running, agentId]);

  if (!p || !data) return <div className={card}>{msg?.text || '…'}</div>;

  const save = async () => {
    setBusy('save');
    setMsg(null);
    try {
      const body: Profile = {
        ...p,
        targets: raw.map((r) => ({ country: r.country, cities: r.cities.split(',').map((x) => x.trim()).filter(Boolean), types: r.types.split(',').map((x) => x.trim()).filter(Boolean) })),
        excludeWords: exclude.split(',').map((x) => x.trim()).filter(Boolean),
      };
      apply(await api.put<Data>(`/prospecting/agents/${agentId}/profile`, body));
      setMsg({ ok: true, text: t.saved });
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || 'Error' });
    } finally {
      setBusy('');
    }
  };
  const runNow = async () => {
    setBusy('run');
    setMsg(null);
    try {
      await api.post(`/prospecting/agents/${agentId}/run`, {});
      setData({ ...data, running: true });
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || 'Error' });
    } finally {
      setBusy('');
    }
  };

  const last = data.last;
  const lastNote = last?.error === 'quota' ? t.quota : last?.error === 'daily_cap' ? t.cap : last && !last.spent && !last.error ? t.none : null;

  return (
    <div className="space-y-4">
      {agentStatus !== 'active' && <div className="rounded-lg border border-[#f0d9a8] bg-[#fbf2dc] px-3 py-2 text-[12.5px] text-[#7a4a09]">{t.notActive}</div>}

      <div className={`${card} grid grid-cols-1 gap-4 md:grid-cols-3`}>
        <div>
          <div className="font-[var(--ff-mono-ui)] text-[10px] uppercase tracking-[.08em] text-[#888]">{t.today}</div>
          <div className="mt-1 text-[26px] font-semibold leading-none tabular-nums" style={{ fontFamily: 'var(--ff-heading)' }}>{data.today.spent} <span className="text-[14px] text-[#888]">{t.of} {data.today.limit}</span></div>
        </div>
        <div>
          <div className="font-[var(--ff-mono-ui)] text-[10px] uppercase tracking-[.08em] text-[#888]">{t.month}</div>
          <div className="mt-1 text-[26px] font-semibold leading-none tabular-nums" style={{ fontFamily: 'var(--ff-heading)' }}>{data.usage.found} <span className="text-[14px] text-[#888]">{t.of} {data.usage.foundLimit}</span></div>
        </div>
        <div>
          <div className="font-[var(--ff-mono-ui)] text-[10px] uppercase tracking-[.08em] text-[#888]">{t.last}</div>
          {data.running ? (
            <div className="mt-1 text-[13px] text-[#1769d1]">{t.running}</div>
          ) : last ? (
            <div className="mt-1 text-[13px] text-[#222]">
              +{last.added} {t.found} · {last.withEmail} {t.withEmail} · {last.skipped} {t.skipped}
              {data.lastRunAt && <div className="text-[11.5px] text-[#888]">{new Date(data.lastRunAt).toLocaleString()}</div>}
              {lastNote && <div className="mt-1 text-[12px] text-[#7a4a09]">{lastNote}</div>}
            </div>
          ) : (
            <div className="mt-1 text-[13px] text-[#888]">—</div>
          )}
          <Link to="/marketing/prospecting" className="mt-1 inline-block text-[12px] text-[#555] underline">{t.open}</Link>
        </div>
      </div>

      <div className={card}>
        <h3 className="text-[16px] font-semibold" style={{ fontFamily: 'var(--ff-heading)' }}>{t.title}</h3>
        <p className="mb-4 mt-1 max-w-[640px] text-[12.5px] text-[#888]">{t.sub}</p>
        <div className="space-y-3">
          {raw.map((r, i) => (
            <div key={i} className="grid grid-cols-1 gap-2 md:grid-cols-[180px_1fr_1fr_auto] md:items-end">
              <label><span className={label}>{t.country}</span><input className={input} value={r.country} placeholder="Türkiye" onChange={(e) => setRaw(raw.map((x, j) => (j === i ? { ...x, country: e.target.value } : x)))} /></label>
              <label><span className={label}>{t.cities}</span><input className={input} value={r.cities} placeholder="Antalya, Alanya, Kemer" onChange={(e) => setRaw(raw.map((x, j) => (j === i ? { ...x, cities: e.target.value } : x)))} /></label>
              <label><span className={label}>{t.types}</span><input className={input} value={r.types} placeholder="hotel, dental clinic" onChange={(e) => setRaw(raw.map((x, j) => (j === i ? { ...x, types: e.target.value } : x)))} /></label>
              <button type="button" className="btn-ghost h-9" disabled={raw.length <= 1} onClick={() => setRaw(raw.filter((_, j) => j !== i))}>{t.remove}</button>
            </div>
          ))}
          {raw.length < 10 && <button type="button" className="btn-secondary btn-sm" onClick={() => setRaw([...raw, { country: '', cities: '', types: '' }])}>{t.addTarget}</button>}
        </div>

        <h3 className="mt-6 text-[15px] font-semibold" style={{ fontFamily: 'var(--ff-heading)' }}>{t.filters}</h3>
        <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-3">
          <label><span className={label}>{t.minRating}</span>
            <select className={`base-select ${input}`} value={p.minRating ?? ''} onChange={(e) => setP({ ...p, minRating: e.target.value ? Number(e.target.value) : null })}>
              <option value="">—</option>
              {[3.5, 4, 4.3, 4.5, 4.7].map((n) => <option key={n} value={n}>{n}+</option>)}
            </select>
          </label>
          <label><span className={label}>{t.minReviews}</span>
            <input type="number" min={0} className={input} value={p.minReviews ?? ''} onChange={(e) => setP({ ...p, minReviews: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) })} />
          </label>
          <label className="flex items-center gap-2 md:mt-5">
            <input type="checkbox" checked={p.requireEmail} onChange={(e) => setP({ ...p, requireEmail: e.target.checked })} />
            <span className="text-[13px] text-[#222]">{t.requireEmail}</span>
          </label>
          <label className="md:col-span-3"><span className={label}>{t.exclude}</span><input className={input} value={exclude} placeholder="hostel, camping" onChange={(e) => setExclude(e.target.value)} /></label>
        </div>
        <p className="mt-2 text-[12px] text-[#888]">{t.hint}</p>

        <h3 className="mt-6 text-[15px] font-semibold" style={{ fontFamily: 'var(--ff-heading)' }}>{t.schedule}</h3>
        <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-3">
          <label><span className={label}>{t.daily}</span>
            <select className={`base-select ${input}`} value={p.dailyLimit} onChange={(e) => setP({ ...p, dailyLimit: Number(e.target.value) })}>
              {[5, 10, 20, 30, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label><span className={label}>{t.hour}</span>
            <select className={`base-select ${input}`} value={p.runHourUtc} onChange={(e) => setP({ ...p, runHourUtc: Number(e.target.value) })}>
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
            </select>
          </label>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          <button type="button" className="btn-primary" disabled={!!busy} onClick={() => void save()}>{t.save}</button>
          <button type="button" className="btn-secondary" disabled={!!busy || data.running || agentStatus !== 'active' || !data.profile.targets.length} title={!data.profile.targets.length ? t.empty : undefined} onClick={() => void runNow()}>
            {data.running ? t.running : t.runNow}
          </button>
          {msg && <span className={`text-[12.5px] ${msg.ok ? 'text-[#175c3d]' : 'text-[#9a1f31]'}`}>{msg.text}</span>}
        </div>
      </div>
    </div>
  );
}
