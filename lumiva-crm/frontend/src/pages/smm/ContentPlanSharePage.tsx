/**
 * Публичная страница согласования контент-плана клиентом (/cp/:token) — без входа в CRM.
 * Клиент видит посты «как в ленте», одобряет или пишет, что поправить. Язык — компании (ru/en/tr),
 * можно переключить. Имя спрашиваем один раз (хранится в браузере).
 */
import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import i18n, { ensureLanguageLoaded } from '../../i18n';
import { sharedPlanApi, type SharedPlan } from '../../api/content';
import './content-share.css';

const LANGS = ['ru', 'en', 'tr', 'uk'] as const;
const NAME_KEY = 'lumiva-cp-name';
const NETS: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', telegram: 'Telegram', linkedin: 'LinkedIn', threads: 'Threads', vk: 'VK', youtube: 'YouTube', tiktok: 'TikTok' };

export function ContentPlanSharePage() {
  const { token = '' } = useParams();
  const [data, setData] = useState<SharedPlan | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [lang, setLang] = useState<string>(() => {
    try {
      return localStorage.getItem('lumiva-cp-lang') || '';
    } catch {
      return '';
    }
  });
  const L = (LANGS as readonly string[]).includes(lang) ? lang : (LANGS as readonly string[]).includes(String(data?.company.lang)) ? String(data!.company.lang) : 'ru';
  const [langReady, setLangReady] = useState(0);
  useEffect(() => {
    void ensureLanguageLoaded(L as Parameters<typeof ensureLanguageLoaded>[0]).then(() => setLangReady((x) => x + 1));
  }, [L]);
  const t = useMemo(() => i18n.getFixedT(L), [L, langReady]);
  const k = (key: string, o?: Record<string, unknown>) => t(`publicPages.contentPlan.${key}`, o) as string;
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem(NAME_KEY) || '';
    } catch {
      return '';
    }
  });
  const [ask, setAsk] = useState<null | { postId: string; action: 'approve' | 'changes' }>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    sharedPlanApi(token)
      .then(setData)
      .catch((e) => setErr(e?.message || 'Error'));
  }, [token]);
  useEffect(() => {
    if (data?.company.name) document.title = `${data.plan.title} · ${data.company.name}`;
  }, [data]);
  useEffect(() => {
    if (!toast) return;
    const h = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(h);
  }, [toast]);

  const act = async (postId: string, action: 'approve' | 'changes', who = name) => {
    if (!who.trim()) return setAsk({ postId, action });
    if (action === 'changes' && !String(notes[postId] || '').trim()) return setToast(k('needNote'));
    setBusy(postId);
    try {
      const r = await sharedPlanApi(token, `/posts/${postId}`, { name: who, action, note: notes[postId] || '' });
      setData(r);
      setNotes((n) => ({ ...n, [postId]: '' }));
      setToast(action === 'approve' ? k('approvedToast') : k('changesToast'));
    } catch (e: any) {
      setToast(e?.message || 'Error');
    } finally {
      setBusy(null);
    }
  };

  const fmtAt = (s: string | null) => (s ? new Date(s).toLocaleString(L, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : k('noDate'));
  const fmtDay = (s: string | null) => (s ? new Date(`${s}T12:00:00`).toLocaleDateString(L, { day: 'numeric', month: 'long' }) : '');

  if (err) {
    return (
      <div className="cps" lang={L}>
        <div className="cps-empty">
          <b>{k('notFound')}</b>
          <span>{k('notFoundText')}</span>
        </div>
      </div>
    );
  }
  if (!data) return <div className="cps" lang={L}><div className="cps-empty">…</div></div>;
  const left = data.posts.filter((p) => ['draft', 'review', 'changes'].includes(p.status)).length;

  return (
    <div className="cps" lang={L}>
      <header className="cps-hd">
        <div className="co">
          {data.company.logoUrl ? <img src={data.company.logoUrl} alt="" /> : <span className="lg">{data.company.name.slice(0, 1)}</span>}
          <span>{data.company.name}</span>
        </div>
        <div className="lng" role="group" aria-label="Language">
          {LANGS.map((l) => (
            <button
              key={l}
              type="button"
              className={L === l ? 'on' : ''}
              onClick={() => {
                setLang(l);
                try {
                  localStorage.setItem('lumiva-cp-lang', l);
                } catch {
                  /* приватный режим */
                }
              }}
            >
              {l.toUpperCase()}
            </button>
          ))}
        </div>
      </header>
      <section className="cps-top">
        <small>{k('kicker')}</small>
        <h1>{data.plan.title}</h1>
        <p>
          {data.plan.periodFrom ? `${fmtDay(data.plan.periodFrom)} — ${fmtDay(data.plan.periodTo)} · ` : ''}
          {k('posts', { count: data.posts.length })} · {left ? k('left', { count: left }) : k('allDone')}
        </p>
        <p className="hint">{k('how')}</p>
      </section>

      <main className="cps-list">
        {data.posts.map((p) => {
          const st = ['approved', 'scheduled', 'published', 'partial', 'publishing'].includes(p.status) ? 'ok' : p.status === 'changes' ? 'warn' : '';
          const long = p.text.length > 280;
          return (
            <article key={p.id} className="cps-post">
              <div className="meta">
                <span className={`st ${st}`}>{k(`st.${st || 'wait'}`)}</span>
                <span className="fmt">{k(`fmt.${p.format}`)}</span>
                {p.rubric ? <span className="fmt">{p.rubric}</span> : null}
              </div>
              {p.media[0] ? (
                <div className={`im ${p.format === 'story' || p.format === 'reel' ? 'tall' : ''}`}>
                  {p.media[0].kind === 'video' ? <video src={p.media[0].url} controls playsInline preload="metadata" /> : <img src={p.media[0].url} alt="" loading="lazy" />}
                  {p.media.length > 1 ? <span className="cnt">1/{p.media.length}</span> : null}
                </div>
              ) : null}
              {p.media.length > 1 ? (
                <div className="more">
                  {p.media.slice(1).map((m, i) => (m.kind === 'image' ? <img key={i} src={m.url} alt="" loading="lazy" /> : null))}
                </div>
              ) : null}
              <h2>{p.title}</h2>
              <p className={`tx ${long && !open[p.id] ? 'clip' : ''}`}>{p.text}</p>
              {long ? (
                <button type="button" className="lnk" onClick={() => setOpen((o) => ({ ...o, [p.id]: !o[p.id] }))}>
                  {open[p.id] ? k('less') : k('more')}
                </button>
              ) : null}
              <ul className="where">
                {p.variants.map((v, i) => (
                  <li key={i}>
                    <b>{NETS[v.network] || v.network}</b> {v.account} · {fmtAt(v.at)}
                  </li>
                ))}
              </ul>
              {p.reviewNote ? (
                <p className="note">
                  <b>{k('changesAsked')}</b> {p.reviewNote}
                </p>
              ) : null}
              {p.clientNotes.length ? (
                <ul className="hist">
                  {p.clientNotes.map((c, i) => (
                    <li key={i}>
                      <b>{c.by}</b> · {k(`kind.${c.kind}`, { defaultValue: c.kind })}
                      {c.text ? `: ${c.text}` : ''}
                    </li>
                  ))}
                </ul>
              ) : null}
              {['draft', 'review', 'changes'].includes(p.status) ? (
                <div className="act">
                  <textarea rows={2} value={notes[p.id] || ''} placeholder={k('notePh')} onChange={(e) => setNotes((n) => ({ ...n, [p.id]: e.target.value }))} />
                  <div className="btns">
                    <button type="button" className="ok" disabled={busy === p.id} onClick={() => void act(p.id, 'approve')}>
                      ✓ {k('approve')}
                    </button>
                    <button type="button" disabled={busy === p.id} onClick={() => void act(p.id, 'changes')}>
                      {k('changes')}
                    </button>
                  </div>
                </div>
              ) : null}
            </article>
          );
        })}
      </main>
      <footer className="cps-ft">{k('footer')}</footer>

      {ask ? (
        <div className="cps-back" onMouseDown={(e) => e.target === e.currentTarget && setAsk(null)}>
          <form
            className="cps-modal"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim().length < 2) return;
              try {
                localStorage.setItem(NAME_KEY, name.trim());
              } catch {
                /* приватный режим */
              }
              const a = ask;
              setAsk(null);
              void act(a.postId, a.action, name.trim());
            }}
          >
            <b>{k('whoTitle')}</b>
            <span>{k('whoText')}</span>
            <input autoFocus value={name} maxLength={80} placeholder={k('whoPh')} onChange={(e) => setName(e.target.value)} />
            <button type="submit" disabled={name.trim().length < 2}>
              {k('continue')}
            </button>
          </form>
        </div>
      ) : null}
      {toast ? <div className="cps-toast">{toast}</div> : null}
    </div>
  );
}
