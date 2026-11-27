/**
 * Маркетинг → SMM: «Контент и публикации» — порт Claude Design marketing-smm-aura.html (components/smm-aura.jsx).
 * Один движок для всех сетей (бэкенд content/*): Обзор · Контент-план · Согласование · Посты · Каналы · Аналитика.
 * Всё на реальных данных: посты/варианты, каналы со статистикой (content_channel_stats), журнал (/content/activity).
 */
import { weekOffset } from '../../utils/companyFormat';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { MainLayout } from '../../layout/MainLayout';
import { PageHelpButton } from '../../components/help/PageHelpButton';
import { useAlertModal } from '../../contexts/AlertModalContext';
import {
  contentApi,
  type ActivityEvent,
  type ChannelStats,
  type ContentChannel,
  type ContentPlan,
  type ContentPost,
  type ContentVariant,
  type PostStatus,
} from '../../api/content';
import { PostEditorDrawer, canApproveContent } from './PostEditorDrawer';
import { SmmChannelsTab } from './SmmChannelsTab';
import { SmmAnalyticsTab } from './SmmAnalyticsTab';
import { NewPlanModal } from './NewPlanModal';
import { localeOf } from './smmShared';
import { ClientLinkBar, EventsPanel, EvergreenPanel, RubricPanel } from './SmmGrowth';
import { SmmCommentsTab } from './SmmCommentsTab';
import { Count, coverOf, dkey, fmtT, Ic, kf, Net, NET, Phone, Seg, startOfDay, Status, sx, Thumb, ToastHost, TONE, useInd, useNow, useToast } from './smmAura';
import './smm-aura.css';

type Tab = 'overview' | 'plan' | 'review' | 'posts' | 'comments' | 'channels' | 'analytics';
const TABS: Tab[] = ['overview', 'plan', 'review', 'posts', 'comments', 'channels', 'analytics'];
type EditorState = { postId: string | null; initial?: { publishAt?: string; channelIds?: string[]; planId?: string | null } } | null;

type Ctx = {
  posts: ContentPost[];
  channels: ContentChannel[];
  chById: Map<string, ContentChannel>;
  stats: Record<string, ChannelStats>;
  plans: ContentPlan[];
  locale: string;
  approver: boolean;
  onOpen: (id: string) => void;
  onNew: (atIso?: string | null) => void;
  onTab: (t: Tab) => void;
  reload: () => void;
};

const useA = () => {
  const { t } = useTranslation();
  return (key: string, o?: Record<string, unknown>) => t(`crm.smm2.aura.${key}`, o) as string;
};
const useStatusLabel = () => {
  const { t } = useTranslation();
  return (s: PostStatus) => t(`crm.smm2.status.${s}`) as string;
};
const PSt: React.FC<{ s: PostStatus; live?: boolean }> = ({ s, live }) => {
  const label = useStatusLabel();
  return <Status tone={TONE[s]} label={label(s)} live={live} />;
};
const titleOf = (p: ContentPost) => p.title || p.text.slice(0, 60) || '—';
const isPending = (v: ContentVariant) => !['published', 'publishing', 'skipped'].includes(v.status);

const fmtD = (t: number | string, locale: string, a: ReturnType<typeof useA>) => {
  const diff = Math.round((startOfDay(new Date(t)).getTime() - startOfDay(Date.now()).getTime()) / 864e5);
  return diff === 0 ? a('today') : diff === 1 ? a('tomorrow') : diff === -1 ? a('yesterday') : new Date(t).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
};
const fmtDT = (t: number | string | null | undefined, locale: string, a: ReturnType<typeof useA>) => (t ? `${fmtD(t, locale, a)}, ${fmtT(t, locale)}` : '—');

/** Ближайшее время поста: первая неопубликованная дата, иначе последняя публикация. */
const postWhen = (p: ContentPost): number | null => {
  const pend = p.variants.filter((v) => v.publishAt && isPending(v)).map((v) => new Date(v.publishAt!).getTime());
  if (pend.length) return Math.min(...pend);
  const pub = p.variants.filter((v) => v.publishedAt).map((v) => new Date(v.publishedAt!).getTime());
  return pub.length ? Math.max(...pub) : null;
};
const postReach = (p: ContentPost): number | null => {
  const m = p.variants.filter((v) => v.metrics);
  return m.length ? m.reduce((s, v) => s + Number(v.metrics?.reach || 0), 0) : null;
};

export const SmmContentPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const a = useA();
  const locale = localeOf(i18n.language);
  const { showAlert } = useAlertModal();
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.includes(params.get('tab') as Tab) ? (params.get('tab') as Tab) : 'overview';
  const setTab = useCallback(
    (x: Tab) =>
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          n.set('tab', x);
          ['meta', 'linkedin', 'vk', 'threads', 'youtube', 'tiktok', 'canva', 'post'].forEach((key) => n.delete(key));
          return n;
        },
        { replace: true },
      ),
    [setParams],
  );
  const [channels, setChannels] = useState<ContentChannel[]>([]);
  const [stats, setStats] = useState<Record<string, ChannelStats>>({});
  const [plans, setPlans] = useState<ContentPlan[]>([]);
  const [posts, setPosts] = useState<ContentPost[] | null>(null);
  const [editor, setEditor] = useState<EditorState>(null);
  const [rev, setRev] = useState(0);
  const [q, setQ] = useState('');
  const reload = useCallback(() => setRev((x) => x + 1), []);
  // новые комментарии под постами — счётчик на вкладке
  const [commentsNew, setCommentsNew] = useState(0);
  useEffect(() => {
    contentApi
      .comments('new')
      .then((r) => setCommentsNew(r.counts.new))
      .catch(() => setCommentsNew(0));
  }, [rev]);

  useEffect(() => {
    contentApi.channels().then(setChannels).catch(() => setChannels([]));
    contentApi.channelStats().then(setStats).catch(() => setStats({}));
    contentApi.plans().then(setPlans).catch(() => setPlans([]));
    contentApi
      .posts()
      .then(setPosts)
      .catch((e) => {
        setPosts([]);
        showAlert(e?.message || t('crm.smm2.loadError'), { variant: 'error' });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev]);

  // возврат из OAuth (Meta/LinkedIn/VK/Threads/YouTube/TikTok/Canva)
  useEffect(() => {
    const meta = params.get('meta');
    const li = params.get('linkedin') || params.get('vk') || params.get('threads') || params.get('youtube') || params.get('tiktok');
    const cv = params.get('canva');
    const cvPost = params.get('post');
    if (cv) {
      if (cv === 'connected' || cv === 'imported') showAlert(t(cv === 'imported' ? 'crm.smm2.canvaImported' : 'crm.smm2.connected'), { variant: 'success' });
      else showAlert(t('crm.smm2.connectFailed', { code: cv }), { variant: 'error' });
      if (cvPost && /^[0-9a-f-]{36}$/i.test(cvPost)) {
        setTab('posts');
        setEditor({ postId: cvPost });
      } else setTab('channels');
      return;
    }
    if (meta || li) {
      if ((meta || li) === 'connected') showAlert(t('crm.smm2.connected'), { variant: 'success' });
      else showAlert(t('crm.smm2.connectFailed', { code: meta || li }), { variant: 'error' });
      setTab('channels');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ⌘K / Ctrl+K — поиск постов
  const searchRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  // подсветка под курсором у панелей .sa-spot (как в макете)
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const mv = (e: PointerEvent) => {
      const c = (e.target as HTMLElement)?.closest?.('.sa-spot') as HTMLElement | null;
      if (!c) return;
      const r = c.getBoundingClientRect();
      c.style.setProperty('--mx', `${e.clientX - r.left}px`);
      c.style.setProperty('--my', `${e.clientY - r.top}px`);
    };
    el.addEventListener('pointermove', mv);
    return () => el.removeEventListener('pointermove', mv);
  }, []);

  const chById = useMemo(() => new Map(channels.map((c) => [c.id, c])), [channels]);
  const list = posts || [];
  const firstChannel = () => channels.filter((c) => c.enabled && c.status === 'ok').slice(0, 1).map((c) => c.id);
  const ctx: Ctx = {
    posts: list,
    channels,
    chById,
    stats,
    plans,
    locale,
    approver: canApproveContent(),
    onOpen: (id) => setEditor({ postId: id }),
    onNew: (at) => setEditor({ postId: null, initial: { publishAt: at || undefined, channelIds: firstChannel() } }),
    onTab: setTab,
    reload,
  };
  const reviewCount = list.filter((p) => p.status === 'review' || p.status === 'changes').length;
  const broken = channels.some((c) => c.enabled && c.status !== 'ok');
  const on = channels.filter((c) => c.enabled);
  const clk = useNow(30000);
  const [tbox, tind] = useInd(tab);
  const engineState = !channels.length ? a('engine.none') : broken ? a('engine.issues') : a('engine.ok');

  const exportPlan = () => exportPlanPrint(list, chById, locale, a, t);

  return (
    <MainLayout fullBleed>
      <PageHelpButton topic="marketingSmm" />
      <ToastHost>
          <div ref={rootRef} className="sa-shell sa-root">
            <div className="sa-aura" aria-hidden="true">
              <i className="b1" />
              <i className="b2" />
              <i className="b3" />
              <i className="b4" />
              <i className="grain" />
            </div>
            <div className="sa-page">
              <header className="sa-head sa-rise" style={{ ['--i' as any]: 0 }}>
                <div className="sa-head-t">
                  <div className="sa-head-tt">
                    <div className="sa-kick">
                      <span className={sx('sa-dot', broken && 'err', !channels.length && 'off')} />
                      {a('kicker')}
                      <em>
                        {engineState} · {new Date(clk).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
                      </em>
                    </div>
                    <h1>{t('crm.smm2.title')}</h1>
                  </div>
                  <div className="sa-head-ch" title={a('connectedChannels')}>
                    {on.map((c, i) => (
                      <span key={c.id} className="sa-head-net" style={{ ['--i' as any]: i }} title={`${NET[c.network].n} · ${c.accountName}`}>
                        <Net k={c.network} s={34} lt st={c.status !== 'ok' ? 'err' : 'ok'} />
                      </span>
                    ))}
                    <button type="button" className="sa-head-add" onClick={() => setTab('channels')} title={a('connectChannel')}>
                      +
                    </button>
                  </div>
                  <div className="sa-acts">
                    <button type="button" className="sa-pill sm" onClick={exportPlan}>
                      <Ic n="share" s={14} />
                      {a('exportPlan')}
                    </button>
                    <button type="button" className="sa-pill sm dark" onClick={() => ctx.onNew(null)}>
                      <span className="pl">+</span>
                      {a('newPost')}
                    </button>
                  </div>
                </div>
                <div className="sa-head-b">
                  <nav className="sa-tabs" ref={tbox as React.RefObject<HTMLElement>} role="tablist">
                    <span className="ind" style={tind} />
                    {TABS.map((id) => (
                      <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
                        {t(`crm.smm2.tabs.${id}`)}
                        {id === 'review' && reviewCount > 0 ? (
                          <span className="n" key={reviewCount}>
                            {reviewCount}
                          </span>
                        ) : null}
                        {id === 'channels' && broken ? <span className="n err">!</span> : null}
                        {id === 'comments' && commentsNew > 0 ? (
                          <span className="n" key={commentsNew}>
                            {commentsNew}
                          </span>
                        ) : null}
                      </button>
                    ))}
                  </nav>
                  <label className="sa-hsearch">
                    <Ic n="search" s={15} />
                    <input
                      ref={searchRef}
                      value={q}
                      onChange={(e) => {
                        setQ(e.target.value);
                        if (e.target.value.trim() && tab !== 'posts') setTab('posts');
                      }}
                      placeholder={a('searchPh')}
                    />
                    <kbd>⌘K</kbd>
                  </label>
                </div>
              </header>

              {posts === null ? (
                <section className="sa-panel sa-view">
                  <div className="sa-empty">{a('loading')}</div>
                </section>
              ) : (
                <div key={tab}>
                  {tab === 'overview' ? <Overview {...ctx} /> : null}
                  {tab === 'plan' ? <Plan {...ctx} /> : null}
                  {tab === 'review' ? <Review {...ctx} /> : null}
                  {tab === 'posts' ? <Posts {...ctx} q={q} /> : null}
                  {tab === 'comments' ? <SmmCommentsTab locale={ctx.locale} onOpen={ctx.onOpen} onTab={() => setTab('channels')} onCounts={setCommentsNew} /> : null}
                  {tab === 'channels' ? <SmmChannelsTab channels={channels} stats={stats} onChanged={reload} /> : null}
                  {tab === 'analytics' ? <SmmAnalyticsTab onOpen={ctx.onOpen} /> : null}
                </div>
              )}
            </div>
          </div>

          {editor ? (
            <PostEditorDrawer
              key={editor.postId || 'new'}
              postId={editor.postId}
              initial={editor.initial}
              channels={channels}
              plans={plans}
              posts={list}
              onClose={() => setEditor(null)}
              onOpenPost={(id) => {
                reload();
                setEditor({ postId: id });
              }}
              onSaved={(p) => {
                reload();
                if (p && !editor.postId) setEditor({ postId: p.id });
              }}
            />
          ) : null}
      </ToastHost>
    </MainLayout>
  );
};

export default SmmContentPage;

// ───────────────────────── Обзор ─────────────────────────

function Overview(p: Ctx) {
  return (
    <div className="sa-view sa-ov">
      <Pipeline {...p} />
      <div className="sa-ov-2">
        <NextPost {...p} />
        <IgGrid {...p} />
      </div>
      <WeekStrip {...p} />
      <EvergreenPanel locale={p.locale} onOpen={p.onOpen} />
      <div className="sa-ov-3">
        <ChannelHealth {...p} />
        <div className="sa-col">
          <Attention {...p} />
          <Activity {...p} />
        </div>
      </div>
    </div>
  );
}

/** Конвейер: черновик → согласование → одобрено → в очереди → опубликовано (за 7 дней). */
function Pipeline({ posts, onTab, locale }: Ctx) {
  const a = useA();
  const weekAgo = Date.now() - 7 * 864e5;
  const S: Array<[string, (p: ContentPost) => boolean, Tab]> = [
    ['drafts', (p) => p.status === 'draft', 'posts'],
    ['review', (p) => p.status === 'review' || p.status === 'changes', 'review'],
    ['approved', (p) => p.status === 'approved', 'plan'],
    ['queue', (p) => p.status === 'scheduled' || p.status === 'partial', 'plan'],
    ['published', (p) => p.status === 'published' && p.variants.some((v) => v.publishedAt && new Date(v.publishedAt).getTime() > weekAgo), 'analytics'],
  ];
  const tot = posts.filter((p) => !['rejected', 'failed'].includes(p.status)).length || 1;
  return (
    <section className="sa-panel sa-pipe" style={{ ['--i' as any]: 0 }}>
      <div className="sa-ph">
        <h3>{a('pipe.title')}</h3>
        <span className="sa-hint">{a('pipe.hint')}</span>
      </div>
      <div className="sa-pipe-row">
        {S.map(([id, test, to], i) => {
          const list = posts.filter(test);
          const v = list.length;
          return (
            <React.Fragment key={id}>
              {i > 0 ? (
                <span className="sa-flow" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
              ) : null}
              <button type="button" className={sx('sa-stage', i === 4 && 'dk', id === 'review' && v && 'hot')} style={{ ['--i' as any]: i }} onClick={() => onTab(to)}>
                <span className="no">{String(i + 1).padStart(2, '0')}</span>
                <span className="nm">{a(`pipe.${id}`)}</span>
                <span className="v">
                  <Count v={v} locale={locale} />
                </span>
                <span className="th">
                  {list.slice(0, 4).map((x, j) => (
                    <Thumb key={x.id} media={coverOf(x)} seed={x.id} style={{ ['--j' as any]: j }} />
                  ))}
                  {v > 4 ? <em>+{v - 4}</em> : null}
                </span>
                <span className="d">{a(`pipe.${id}D`)}</span>
                <span className="bar">
                  <i style={{ width: `${Math.max(6, (v / tot) * 100)}%` }} />
                </span>
              </button>
            </React.Fragment>
          );
        })}
      </div>
    </section>
  );
}

/** Следующая публикация: обратный отсчёт до ближайшего варианта в расписании + превью. */
function NextPost({ posts, chById, onOpen, approver, reload, locale }: Ctx) {
  const a = useA();
  const { showAlert } = useAlertModal();
  const toast = useToast();
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const next = useMemo(() => {
    const all = posts.flatMap((p) => p.variants.filter((v) => (v.status === 'scheduled' || v.status === 'publishing') && v.publishAt).map((v) => ({ p, v, at: new Date(v.publishAt!).getTime() })));
    return all.filter((x) => x.at > now - 60_000).sort((x, y) => x.at - y.at)[0] || null;
  }, [posts, now]);
  if (!next)
    return (
      <section className="sa-panel" style={{ ['--i' as any]: 1 }}>
        <div className="sa-empty">
          <b>{a('next.emptyTitle')}</b>
          {a('next.emptyText')}
        </div>
      </section>
    );
  const { p, v } = next;
  const c = chById.get(v.channelId);
  const left = Math.max(0, next.at - now);
  const h = Math.floor(left / 3600e3);
  const m = Math.floor((left % 3600e3) / 60e3);
  const s = Math.floor((left % 60e3) / 1e3);
  const segs: Array<[number, string]> = h ? [[h, a('u.h')], [m, a('u.min')], [s, a('u.sec')]] : [[m, a('u.min')], [s, a('u.sec')]];
  const nets = p.variants.filter((x) => x.publishAt && isPending(x)).map((x) => chById.get(x.channelId)).filter(Boolean) as ContentChannel[];
  const publishNow = async () => {
    setBusy(true);
    try {
      await contentApi.publishNow(p.id);
      toast(a('next.queued'));
      reload();
    } catch (e: any) {
      showAlert(e?.message || a('error'), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="sa-panel sa-next2 sa-spot" style={{ ['--i' as any]: 1 }}>
      <div className="sa-next2-b">
        <div className="sa-ph" style={{ marginBottom: 0 }}>
          <h3>{a('next.title')}</h3>
          <PSt s={p.status} live />
        </div>
        <div className="sa-clock">
          {segs.map(([val, u], i) => (
            <React.Fragment key={u}>
              {i > 0 ? <span className="sep">:</span> : null}
              <span className="cell">
                <b key={val}>{String(val).padStart(2, '0')}</b>
                <small>{u}</small>
              </span>
            </React.Fragment>
          ))}
        </div>
        <h4>{titleOf(p)}</h4>
        <div className="sa-meta">
          <span className="sa-chip">
            <Ic n="clock" s={13} />
            {fmtDT(next.at, locale, a)}
          </span>
          {nets.map((x) => (
            <span key={x.id} className="sa-chip">
              <Net k={x.network} s={18} />
              {x.accountName}
            </span>
          ))}
          {p.source !== 'manual' ? (
            <span className="sa-chip">
              <Ic n="spark" s={13} />
              {a(`src.${p.source}`)}
            </span>
          ) : null}
        </div>
        <div className="sa-rv-a">
          <button type="button" className="sa-pill sm dark" onClick={() => onOpen(p.id)}>
            <Ic n="edit" s={14} />
            {a('openPost')}
          </button>
          {approver ? (
            <button type="button" className="sa-pill sm" disabled={busy} onClick={() => void publishNow()}>
              <Ic n="bolt" s={14} />
              {a('publishNow')}
            </button>
          ) : null}
        </div>
      </div>
      <div className="sa-next2-pv">
        <Phone net={c?.network || 'instagram'} name={c?.accountName || ''} text={v.text || p.text} media={p.media} placeholder={a('textPh')} seed={p.id} format={p.format} />
      </div>
    </section>
  );
}

/** Сетка профиля Instagram: что выйдет (пунктиром) поверх уже опубликованного. */
function IgGrid({ posts, channels, onOpen, onTab, locale }: Ctx) {
  const a = useA();
  const ig = channels.find((c) => c.network === 'instagram' && c.enabled);
  if (!ig)
    return (
      <section className="sa-panel sa-ig" style={{ ['--i' as any]: 2 }}>
        <div className="sa-ph">
          <h3>{a('ig.title')}</h3>
        </div>
        <div className="sa-empty">
          <span className="art">
            <Net k="instagram" s={44} />
          </span>
          <b>{a('ig.noTitle')}</b>
          {a('ig.noText')}
          <button type="button" className="sa-pill sm dark" style={{ marginTop: 8 }} onClick={() => onTab('channels')}>
            {a('connect')}
          </button>
        </div>
      </section>
    );
  const now = Date.now();
  // сторис в сетку профиля не попадают (живут 24 ч поверх ленты)
  const items = posts.filter((p) => p.format !== 'story').flatMap((p) => p.variants.filter((v) => v.channelId === ig.id).map((v) => ({ p, v })));
  const up = items
    .filter(({ p, v }) => v.publishAt && isPending(v) && new Date(v.publishAt).getTime() > now && !['failed', 'rejected'].includes(p.status))
    .sort((x, y) => new Date(y.v.publishAt!).getTime() - new Date(x.v.publishAt!).getTime())
    .slice(-3)
    .map((x) => ({ ...x, soon: true, at: new Date(x.v.publishAt!).getTime() }));
  const past = items
    .filter(({ v }) => v.status === 'published' && v.publishedAt)
    .sort((x, y) => new Date(y.v.publishedAt!).getTime() - new Date(x.v.publishedAt!).getTime())
    .map((x) => ({ ...x, soon: false, at: new Date(x.v.publishedAt!).getTime() }));
  const cells = [...up, ...past].slice(0, 9);
  return (
    <section className="sa-panel sa-ig" style={{ ['--i' as any]: 2 }}>
      <div className="sa-ph">
        <h3>{a('ig.title')}</h3>
        <span className="sa-chip">
          <Net k="instagram" s={18} />
          {ig.accountHandle || ig.accountName}
        </span>
      </div>
      {cells.length ? (
        <div className="sa-ig-g">
          {cells.map((x, i) => (
            <button key={x.v.id} type="button" className={sx('sa-ig-c', x.soon && 'soon')} style={{ ['--i' as any]: i }} onClick={() => onOpen(x.p.id)}>
              <Thumb media={coverOf(x.p)} seed={x.p.id} />
              {x.soon ? (
                <span className="tag">
                  {fmtD(x.at, locale, a)} · {fmtT(x.at, locale)}
                </span>
              ) : null}
              <span className="ov">{titleOf(x.p)}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="sa-empty">
          <b>{a('ig.emptyTitle')}</b>
          {a('ig.emptyText')}
        </div>
      )}
      <p className="sa-hint" style={{ margin: '14px 0 0' }}>
        {a('ig.hint')}
      </p>
    </section>
  );
}

/** Ближайшие 7 дней лентой: посты карточками (один пост — одна карточка на день). */
function WeekStrip({ posts, chById, onOpen, onNew, onTab, locale }: Ctx) {
  const a = useA();
  const { t } = useTranslation();
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = startOfDay(Date.now());
    d.setDate(d.getDate() + i);
    return d;
  });
  const byDay = useMemo(() => {
    const m = new Map<string, Map<string, { p: ContentPost; at: number; nets: ContentChannel[] }>>();
    for (const p of posts) {
      if (p.status === 'rejected') continue;
      for (const v of p.variants) {
        const when = v.publishAt || v.publishedAt;
        if (!when) continue;
        const k = dkey(when);
        const day = m.get(k) || new Map();
        const at = new Date(when).getTime();
        const cur = day.get(p.id) || { p, at, nets: [] };
        cur.at = Math.min(cur.at, at);
        const c = chById.get(v.channelId);
        if (c && !cur.nets.includes(c)) cur.nets.push(c);
        day.set(p.id, cur);
        m.set(k, day);
      }
    }
    return m;
  }, [posts, chById]);
  return (
    <section className="sa-panel" style={{ ['--i' as any]: 3 }}>
      <div className="sa-ph">
        <h3>{a('week.title')}</h3>
        <button type="button" className="sa-lnk" onClick={() => onTab('plan')}>
          {a('week.all')} <Ic n="arrow" s={14} />
        </button>
      </div>
      <div className="sa-week">
        {days.map((d, i) => {
          const list = [...(byDay.get(dkey(d))?.values() || [])].sort((x, y) => x.at - y.at);
          return (
            <div key={i} className={sx('sa-wd', i === 0 && 'today')} style={{ ['--i' as any]: i }}>
              <div className="sa-wd-h">
                <b>{d.getDate()}</b>
                <span>{i === 0 ? a('today') : i === 1 ? a('tomorrow') : d.toLocaleDateString(locale, { weekday: 'long' })}</span>
                <em>{list.length || ''}</em>
              </div>
              {list.map((x, j) => (
                <button key={x.p.id} type="button" className="sa-wc" style={{ ['--i' as any]: j }} onClick={() => onOpen(x.p.id)}>
                  <Thumb media={coverOf(x.p)} seed={x.p.id} cls="im" k={x.p.format !== 'post' ? (t(`crm.smm2.format.${x.p.format}`) as string) : null} />
                  <span className="r">
                    <span className="tm">{fmtT(x.at, locale)}</span>
                    <span className="ns">
                      {x.nets.map((c) => (
                        <Net key={c.id} k={c.network} s={18} lt />
                      ))}
                    </span>
                  </span>
                  <b>{titleOf(x.p)}</b>
                  <PSt s={x.p.status} />
                </button>
              ))}
              {!list.length ? (
                <button type="button" className="sa-wd-add" onClick={() => onNew(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 10, 0).toISOString())}>
                  <span>+</span>
                  {a('week.empty')}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Каналы: подписчики (последний снимок) и их ряд за 14 дней. */
function ChannelHealth({ channels, stats, onTab, locale }: Ctx) {
  const a = useA();
  const { t } = useTranslation();
  return (
    <section className="sa-panel" style={{ ['--i' as any]: 4 }}>
      <div className="sa-ph">
        <h3>{a('health.title')}</h3>
        <button type="button" className="sa-lnk" onClick={() => onTab('channels')}>
          {a('health.setup')} <Ic n="arrow" s={14} />
        </button>
      </div>
      {channels.length ? (
        <div className="sa-hl">
          {channels.map((c, i) => {
            const st = stats[c.id];
            const vals = (st?.series || []).filter((x): x is number => x !== null);
            const mx = Math.max(...vals);
            const mn = Math.min(...vals);
            const d =
              vals.length > 1
                ? vals.map((v, j) => `${j ? 'L' : 'M'}${((j / (vals.length - 1)) * 100).toFixed(1)} ${(30 - (mx === mn ? 0.5 : (v - mn) / (mx - mn)) * 28).toFixed(1)}`).join(' ')
                : null;
            const bad = c.enabled && c.status !== 'ok';
            return (
              <div key={c.id} className={sx('sa-hc', !c.enabled && 'off', bad && 'bad')} style={{ ['--i' as any]: i }}>
                <div className="t">
                  <Net k={c.network} s={36} st={bad ? 'err' : c.enabled ? 'ok' : 'off'} />
                  <span>
                    <b>{c.accountName}</b>
                    <small>{bad ? c.lastError || a('health.broken') : c.enabled ? a('health.mode', { mode: t(`crm.smm2.autonomy.${c.autonomy}`) }) : a('health.paused')}</small>
                  </span>
                </div>
                <div className="b">
                  <span>
                    <b>{st?.followers != null ? kf(st.followers, locale) : '—'}</b>
                    <small>{st?.followers != null ? a('followers') : a('noFollowers')}</small>
                  </span>
                  {d ? (
                    <svg viewBox="0 0 100 32" preserveAspectRatio="none">
                      <path d={d} pathLength={1} />
                    </svg>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="sa-empty">
          <b>{a('health.noneTitle')}</b>
          {a('health.noneText')}
          <button type="button" className="sa-pill sm dark" style={{ marginTop: 8 }} onClick={() => onTab('channels')}>
            {a('connect')}
          </button>
        </div>
      )}
    </section>
  );
}

function Attention({ posts, channels, chById, onOpen, onTab }: Ctx) {
  const a = useA();
  const broken = channels.filter((c) => c.enabled && c.status !== 'ok');
  const failed = posts.flatMap((p) => p.variants.filter((v) => v.status === 'failed').map((v) => ({ p, v })));
  const ch = posts.filter((p) => p.status === 'changes');
  const n = broken.length + failed.length + ch.length;
  return (
    <section className="sa-panel" style={{ ['--i' as any]: 3 }}>
      <div className="sa-ph">
        <h3>
          {a('att.title')} <span className="n">{n}</span>
        </h3>
      </div>
      {n ? (
        <div className="sa-att">
          {broken.map((c) => (
            <button key={c.id} type="button" className="sa-att-i" onClick={() => onTab('channels')}>
              <span className="ic">
                <Ic n="plug" />
              </span>
              <span style={{ flex: 1 }}>
                <b>
                  {NET[c.network].n} · {c.accountName}
                </b>
                <small>{a('att.reconnect', { error: c.lastError || a('health.broken') })}</small>
              </span>
              <Ic n="arrow" s={14} />
            </button>
          ))}
          {failed.slice(0, 5).map(({ p, v }) => (
            <button key={v.id} type="button" className="sa-att-i" onClick={() => onOpen(p.id)}>
              <span className="ic">
                <Ic n="alert" />
              </span>
              <span style={{ flex: 1 }}>
                <b>{titleOf(p)}</b>
                <small>
                  {chById.get(v.channelId) ? `${NET[chById.get(v.channelId)!.network].n}: ` : ''}
                  {v.error || a('att.failed')} · {a('att.canRetry')}
                </small>
              </span>
              <Ic n="arrow" s={14} />
            </button>
          ))}
          {ch.map((p) => (
            <button key={p.id} type="button" className="sa-att-i" onClick={() => onOpen(p.id)}>
              <span className="ic warn">
                <Ic n="edit" />
              </span>
              <span style={{ flex: 1 }}>
                <b>{titleOf(p)}</b>
                <small>{a('att.changes', { note: p.reviewNote || '—' })}</small>
              </span>
              <Ic n="arrow" s={14} />
            </button>
          ))}
        </div>
      ) : (
        <div className="sa-ok-box">
          <Ic n="check" s={28} />
          {a('att.ok')}
        </div>
      )}
    </section>
  );
}

const evKey = (e: ActivityEvent) => `${e.kind}|${e.at}|${e.postId || e.title}`;
/** Журнал: события движка за 14 дней, обновляется раз в минуту; новые подсвечиваются. */
function Activity({ onOpen, locale }: Ctx) {
  const a = useA();
  const [items, setItems] = useState<ActivityEvent[] | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  useEffect(() => {
    let alive = true;
    const load = () =>
      contentApi
        .activity(30)
        .then((r) => {
          if (!alive) return;
          if (seen.current) setFresh(new Set(r.map(evKey).filter((k) => !seen.current!.has(k))));
          seen.current = new Set(r.map(evKey));
          setItems(r);
        })
        .catch(() => alive && setItems((x) => x || []));
    void load();
    const i = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(i);
    };
  }, []);
  const now = useNow(30_000);
  const ago = (iso: string) => {
    const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
    if (m < 1) return a('ago.now');
    if (m < 60) return a('ago.min', { n: m });
    const h = Math.round(m / 60);
    if (h < 24) return a('ago.h', { n: h });
    return new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  };
  const who = (e: ActivityEvent) => {
    if (e.kind === 'published' || e.kind === 'failed') return { ai: true, name: a('log.publisher') };
    if ((e.kind === 'created' || e.kind === 'plan_created') && e.source && e.source !== 'manual') return { ai: true, name: a(`src.${e.source}`) };
    return { ai: false, name: e.who || a('log.someone') };
  };
  const initials = (n: string) =>
    n
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((x) => x[0]?.toUpperCase())
      .join('') || '•';
  const text = (e: ActivityEvent) => {
    const net = e.network ? NET[e.network]?.n : '';
    switch (e.kind) {
      case 'published':
        return a('log.published', { net });
      case 'failed':
        return a('log.failed', { net });
      case 'plan_created':
        return a('log.planCreated', { count: Number(e.note || 0) });
      case 'plan_approved':
        return a('log.planApproved');
      case 'created':
        return a('log.created');
      default: {
        const k = e.kind.replace(/^post_/, '');
        return ['approved', 'changes', 'rejected', 'image_rejected', 'comment', 'duplicated', 'ab_created'].includes(k) ? a(`log.${k}`) : a('log.updated');
      }
    }
  };
  return (
    <section className="sa-panel" style={{ ['--i' as any]: 5 }}>
      <div className="sa-ph">
        <h3>{a('log.title')}</h3>
        <span className="sa-live">
          <i />
          Live
        </span>
      </div>
      {items === null ? (
        <p className="sa-hint">{a('loading')}</p>
      ) : items.length ? (
        <div className="sa-log">
          {items.slice(0, 8).map((e) => {
            const w = who(e);
            const k = evKey(e);
            return (
              <div
                key={k}
                className={sx('sa-lg', fresh.has(k) && 'fresh', e.postId && 'link')}
                role={e.postId ? 'button' : undefined}
                tabIndex={e.postId ? 0 : undefined}
                onClick={() => e.postId && onOpen(e.postId)}
                onKeyDown={(ev) => ev.key === 'Enter' && e.postId && onOpen(e.postId)}
              >
                <span className={sx('av', w.ai && 'ai')}>{w.ai ? <Ic n="spark" s={14} /> : initials(w.name)}</span>
                <span className="tx">
                  <b>{w.name}</b> — {text(e)}
                  {e.title || e.excerpt ? (
                    <>
                      {' '}
                      · <i>{e.title || e.excerpt}</i>
                    </>
                  ) : null}
                </span>
                <span className="ago">{ago(e.at)}</span>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="sa-hint">{a('log.empty')}</p>
      )}
    </section>
  );
}

// ───────────────────────── Контент-план ─────────────────────────

/** «3–9 нояб.» / «с 3 нояб.» / «по 9 нояб.» — период контент-плана (даты yyyy-mm-dd). */
function fmtPeriod(from: string | null, to: string | null, locale: string) {
  const f = (d: string) => new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  if (from && to) return `${f(from)} – ${f(to)}`;
  return from ? `${f(from)} →` : `→ ${f(to!)}`;
}

function Plan({ posts, channels, chById, plans, onOpen, onNew, reload, approver, locale }: Ctx) {
  const a = useA();
  const { t } = useTranslation();
  const { showAlert, showConfirm, showPrompt } = useAlertModal();
  const toast = useToast();
  const [mode, setMode] = useState<'week' | 'month'>('week');
  const [anchor, setAnchor] = useState(() => startOfDay(Date.now()));
  const [flt, setFlt] = useState('');
  const [drag, setDrag] = useState<{ postId: string; variantId: string | null; variantIds?: string[] } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const day0 = startOfDay(Date.now());
  const days = useMemo(() => {
    const out: Date[] = [];
    if (mode === 'week') {
      const s = new Date(anchor);
      s.setDate(s.getDate() - weekOffset(s));
      for (let i = 0; i < 7; i++) out.push(new Date(s.getFullYear(), s.getMonth(), s.getDate() + i));
    } else {
      const f = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
      const s = new Date(f);
      s.setDate(f.getDate() - weekOffset(f));
      for (let i = 0; i < 42; i++) out.push(new Date(s.getFullYear(), s.getMonth(), s.getDate() + i));
    }
    return out;
  }, [mode, anchor]);
  // один пост в нескольких сетях в одно время — одна карточка со значками сетей (а не карточка на каждый канал)
  const by = useMemo(() => {
    const m = new Map<string, Array<{ p: ContentPost; v: ContentVariant; vs: ContentVariant[]; at: number }>>();
    const groups = new Map<string, { p: ContentPost; v: ContentVariant; vs: ContentVariant[]; at: number }>();
    for (const p of posts)
      for (const v of p.variants) {
        const when = v.publishAt || v.publishedAt;
        if (!when || (flt && v.channelId !== flt)) continue;
        const at = new Date(when).getTime();
        const tone = v.status === 'published' ? 'published' : v.status === 'failed' ? 'failed' : 'other';
        const gk = `${p.id}|${Math.floor(at / 60000)}|${tone}`;
        const g = groups.get(gk);
        if (g) {
          g.vs.push(v);
          continue;
        }
        const item = { p, v, vs: [v], at };
        groups.set(gk, item);
        const k = dkey(when);
        m.set(k, [...(m.get(k) || []), item]);
      }
    for (const l of m.values()) l.sort((x, y) => x.at - y.at);
    return m;
  }, [posts, flt]);
  const un = posts.filter((p) => !['published', 'rejected'].includes(p.status) && p.variants.every((v) => !v.publishAt));
  const shift = (d: number) => setAnchor((x) => (mode === 'week' ? new Date(x.getFullYear(), x.getMonth(), x.getDate() + 7 * d) : new Date(x.getFullYear(), x.getMonth() + d, 1)));
  const label =
    mode === 'week'
      ? `${days[0].toLocaleDateString(locale, { day: 'numeric', month: 'short' })} — ${days[6].toLocaleDateString(locale, { day: 'numeric', month: 'short' })}`
      : anchor.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  const tk = dkey(day0);
  const lim = mode === 'month' ? 3 : 8;

  /** Перенос на другой день: время сохраняется; у поста без даты — 10:00 на всех его каналах. */
  const drop = async (d: Date) => {
    const dr = drag;
    setDrag(null);
    setOver(null);
    if (!dr) return;
    const p = posts.find((x) => x.id === dr.postId);
    if (!p) return;
    if (!p.variants.length) {
      onOpen(p.id);
      return;
    }
    const move = (iso: string | null) => {
      const base = iso ? new Date(iso) : new Date(d.getFullYear(), d.getMonth(), d.getDate(), 10, 0);
      return new Date(d.getFullYear(), d.getMonth(), d.getDate(), base.getHours(), base.getMinutes()).toISOString();
    };
    const variants = p.variants.map((v) => ({
      channelId: v.channelId,
      text: v.text,
      publishAt: (dr.variantIds?.length ? dr.variantIds.includes(v.id) : dr.variantId ? v.id === dr.variantId : isPending(v)) && isPending(v) ? move(v.publishAt) : v.publishAt,
    }));
    try {
      await contentApi.update(p.id, { variants });
      const at = new Date(variants.find((v) => (dr.variantId ? p.variants.find((x) => x.id === dr.variantId)?.channelId === v.channelId : true))?.publishAt || d);
      toast(a('plan.moved', { title: titleOf(p), when: `${at.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })}, ${fmtT(at, locale)}` }));
      reload();
    } catch (e: any) {
      showAlert(e?.message || a('error'), { variant: 'error' });
    }
  };
  const [planModal, setPlanModal] = useState(false);
  const createPlan = async (v: { title: string; periodFrom?: string; periodTo?: string }) => {
    try {
      await contentApi.createPlan(v);
      setPlanModal(false);
      toast(a('plan.created'));
      reload();
    } catch (e: any) {
      showAlert(e?.message || a('error'), { variant: 'error' });
    }
  };
  const approvePlan = async (id: string) => {
    try {
      await contentApi.approvePlan(id);
      toast(t('crm.smm2.plan.planApproved'));
      reload();
    } catch (e: any) {
      showAlert(e?.message || a('error'), { variant: 'error' });
    }
  };

  // ссылка согласования для клиента (/cp/:token): создать и скопировать / скопировать / выключить
  const sharePlan = async (id: string, token?: string | null) => {
    try {
      const tk = token || (await contentApi.sharePlan(id)).token;
      const url = `${window.location.origin}/cp/${tk}`;
      try {
        await navigator.clipboard.writeText(url);
        toast(t('crm.smm2.plan.shareCopied'));
      } catch {
        await showPrompt({ title: t('crm.smm2.plan.shareCopyManual'), defaultValue: url });
      }
      if (!token) reload();
    } catch (e: any) {
      showAlert(e?.message || a('error'), { variant: 'error' });
    }
  };
  const unsharePlan = async (id: string) => {
    if (!(await showConfirm(t('crm.smm2.plan.shareOffConfirm'), { confirmLabel: t('crm.smm2.plan.shareOff') }))) return;
    await contentApi.unsharePlan(id).catch(() => undefined);
    reload();
  };

  return (
    <div className="sa-view sa-plan">
      {planModal ? <NewPlanModal onClose={() => setPlanModal(false)} onCreate={createPlan} /> : null}
      <section className="sa-panel" style={{ ['--i' as any]: 0 }}>
        <div className="sa-ptools">
          <Seg
            items={[
              ['week', t('crm.smm2.plan.week')],
              ['month', t('crm.smm2.plan.month')],
            ]}
            value={mode}
            onChange={setMode}
          />
          <button type="button" className="sa-rb sm" onClick={() => shift(-1)} aria-label="‹">
            <Ic n="left" />
          </button>
          <span className="sa-range" key={label} style={{ animation: 'saFade .35s both', textTransform: 'capitalize' }}>
            {label}
          </span>
          <button type="button" className="sa-rb sm" onClick={() => shift(1)} aria-label="›">
            <Ic n="right" />
          </button>
          <button type="button" className="sa-pill sm" onClick={() => setAnchor(startOfDay(Date.now()))}>
            {t('crm.smm2.plan.today')}
          </button>
          <span className="sa-sp" />
          <select className="sa-sel" value={flt} onChange={(e) => setFlt(e.target.value)}>
            <option value="">{t('crm.smm2.plan.allChannels')}</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {NET[c.network].n} · {c.accountName}
              </option>
            ))}
          </select>
        </div>
        <div className={`sa-cal ${mode}`} key={mode + label}>
          {days.slice(0, 7).map((d) => (
            <div key={`h${d.getDay()}`} className="sa-dow">
              {d.toLocaleDateString(locale, { weekday: 'short' })}
            </div>
          ))}
          {days.map((d, i) => {
            const k = dkey(d);
            const list = by.get(k) || [];
            const past = d < day0;
            const other = mode === 'month' && d.getMonth() !== anchor.getMonth();
            return (
              <div
                key={k}
                className={sx('sa-day', other && 'other', past && 'past', k === tk && 'today', over === k && 'drop')}
                style={{ ['--i' as any]: i }}
                onDragOver={(e) => {
                  if (!past && drag) {
                    e.preventDefault();
                    setOver(k);
                  }
                }}
                onDragLeave={() => setOver((o) => (o === k ? null : o))}
                onDrop={() => void drop(d)}
              >
                <div className="num">
                  <b>{d.getDate()}</b>
                  <span className="dw">{d.toLocaleDateString(locale, { weekday: 'long' })}</span>
                  {!past ? (
                    <button type="button" className="add" onClick={() => onNew(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 10, 0).toISOString())} title={t('crm.smm2.plan.addPost')}>
                      +
                    </button>
                  ) : null}
                </div>
                {list.slice(0, lim).map(({ p, v, vs, at }, j) => {
                  const movable = isPending(v) && p.status !== 'published';
                  const chans = vs.map((x) => chById.get(x.channelId)).filter(Boolean) as ContentChannel[];
                  return (
                    <button
                      key={v.id}
                      type="button"
                      draggable={movable}
                      className={sx('sa-it', TONE[v.status === 'published' ? 'published' : v.status === 'failed' ? 'failed' : p.status], drag?.variantId === v.id && 'drag')}
                      style={{ ['--i' as any]: j, cursor: movable ? undefined : 'pointer' }}
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = 'move';
                        setDrag({ postId: p.id, variantId: v.id, variantIds: vs.filter(isPending).map((x) => x.id) });
                      }}
                      onDragEnd={() => {
                        setDrag(null);
                        setOver(null);
                      }}
                      onClick={() => onOpen(p.id)}
                      title={`${chans.map((c) => `${NET[c.network].n} · ${c.accountName}`).join(', ')}${chans.length ? ' — ' : ''}${titleOf(p)}`}
                    >
                      <span className="tm">
                        {fmtT(at, locale)}
                        {chans.length ? (
                          <span className="sa-it-nets">
                            {chans.slice(0, 6).map((c) => (
                              <Net key={c.id} k={c.network} s={14} />
                            ))}
                          </span>
                        ) : null}
                      </span>
                      <span className="nm">{titleOf(p)}</span>
                    </button>
                  );
                })}
                {list.length > lim ? <span className="sa-more">+{list.length - lim}</span> : null}
              </div>
            );
          })}
        </div>
        <div className="sa-legend">
          {(['draft', 'review', 'scheduled', 'published', 'failed'] as PostStatus[]).map((s) => (
            <PSt key={s} s={s} />
          ))}
          <span className="sa-hint">{a('plan.dragHint')}</span>
        </div>
      </section>
      <aside className="sa-side">
        <section className="sa-panel" style={{ ['--i' as any]: 1, padding: 24 }}>
          <div className="sa-ph" style={{ marginBottom: 8 }}>
            <h3 style={{ fontSize: 19 }}>{t('crm.smm2.plan.plans')}</h3>
            <button type="button" className="sa-lnk" onClick={() => setPlanModal(true)}>
              + {a('plan.new')}
            </button>
          </div>
          <p className="sa-hint" style={{ margin: '0 0 6px' }}>
            {a('plan.autoHint')}
          </p>
          {plans.length ? (
            plans.map((pl) => {
              const done = posts.filter((x) => x.planId === pl.id && x.status === 'published').length;
              return (
                <div key={pl.id} className="sa-pr">
                  <div style={{ flex: 1 }}>
                    <b>{pl.title}</b>
                    <small>
                      {t('crm.smm2.plan.postsCount', { count: pl.posts })} · {a(`src.${pl.source}`)}
                      {pl.periodFrom || pl.periodTo ? <> · {fmtPeriod(pl.periodFrom, pl.periodTo, locale)}</> : null}
                    </small>
                    <div className="sa-bar">
                      <i style={{ width: `${pl.posts ? (done / pl.posts) * 100 : 0}%` }} />
                    </div>
                    {approver ? (
                      <div className="sa-share">
                        <button type="button" className="sa-pill sm" onClick={() => void sharePlan(pl.id, pl.shareToken)}>
                          <Ic n="copy" s={13} />
                          {pl.shareToken ? t('crm.smm2.plan.shareCopy') : t('crm.smm2.plan.share')}
                        </button>
                        {pl.shareToken ? (
                          <>
                            <span className="sa-hint">{t('crm.smm2.plan.shareOn', { n: pl.approvedPosts ?? 0, total: pl.posts })}</span>
                            <button type="button" className="sa-lnk mut" onClick={() => void unsharePlan(pl.id)}>
                              {t('crm.smm2.plan.shareOff')}
                            </button>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  {pl.status === 'approved' ? (
                    <span className="sa-st ok">{t('crm.smm2.plan.approved')}</span>
                  ) : approver ? (
                    <button type="button" className="sa-pill sm dark" onClick={() => void approvePlan(pl.id)}>
                      {t('crm.smm2.plan.approve')}
                    </button>
                  ) : (
                    <span className="sa-st warn">{t('crm.smm2.plan.onReview')}</span>
                  )}
                </div>
              );
            })
          ) : (
            <p className="sa-hint">{t('crm.smm2.plan.noPlans')}</p>
          )}
        </section>
        <section className="sa-panel" style={{ ['--i' as any]: 2, padding: 24 }}>
          <div className="sa-ph" style={{ marginBottom: 14 }}>
            <h3 style={{ fontSize: 19 }}>
              {t('crm.smm2.plan.unscheduled')} <span className="n">{un.length}</span>
            </h3>
          </div>
          <div className="sa-un">
            {un.length ? (
              un.slice(0, 20).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="sa-un-i"
                  draggable={!!p.variants.length}
                  onDragStart={() => setDrag({ postId: p.id, variantId: null })}
                  onDragEnd={() => {
                    setDrag(null);
                    setOver(null);
                  }}
                  onClick={() => onOpen(p.id)}
                >
                  <Thumb media={coverOf(p)} seed={p.id} style={{ width: 40, height: 40, borderRadius: 12 }} />
                  <span style={{ flex: 1 }}>
                    <b>{titleOf(p)}</b>
                    <PSt s={p.status} />
                  </span>
                </button>
              ))
            ) : (
              <p className="sa-hint">{t('crm.smm2.plan.noUnscheduled')}</p>
            )}
          </div>
        </section>
        <RubricPanel manager={approver} reloadKey={posts} />
        <EventsPanel manager={approver} channels={channels} onDone={reload} />
      </aside>
    </div>
  );
}

// ───────────────────────── Согласование ─────────────────────────

function Review({ posts, chById, onOpen, reload, approver, locale, plans }: Ctx) {
  const a = useA();
  const { t } = useTranslation();
  const { showAlert } = useAlertModal();
  const toast = useToast();
  const [out, setOut] = useState<Record<string, boolean>>({});
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const q = posts.filter((p) => p.status === 'review' || p.status === 'changes');
  const act = async (p: ContentPost, ok: boolean) => {
    try {
      if (ok) await contentApi.approve(p.id);
      else await contentApi.changes(p.id, note.trim());
      setOut((o) => ({ ...o, [p.id]: true }));
      toast(ok ? a('rv.approved', { title: titleOf(p) }) : a('rv.sentBack', { title: titleOf(p) }));
      setNoteFor(null);
      setNote('');
      setTimeout(reload, 480);
    } catch (e: any) {
      showAlert(e?.message || a('error'), { variant: 'error' });
    }
  };
  const clientBar = approver ? <ClientLinkBar plans={plans} onChanged={reload} /> : null;
  if (!q.length)
    return (
      <div className="sa-view" style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {clientBar}
      <section className="sa-panel">
        <div className="sa-empty">
          <span className="art">
            <Ic n="check" s={38} w={1.6} />
          </span>
          <b>{t('crm.smm2.review.emptyTitle')}</b>
          {t('crm.smm2.review.emptyText')}
        </div>
      </section>
      </div>
    );
  return (
    <div className="sa-view" style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
    {clientBar}
    <div className="sa-review">
      {q.map((p, i) => {
        const c = chById.get(p.variants[0]?.channelId || '');
        return (
          <article key={p.id} className={sx('sa-panel sa-rv sa-spot', out[p.id] && 'out')} style={{ ['--i' as any]: i }}>
            <Phone net={c?.network || 'instagram'} name={c?.accountName || ''} text={p.variants[0]?.text || p.text} media={p.media} placeholder={a('textPh')} seed={p.id} format={p.format} />
            <div className="sa-rv-b">
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <PSt s={p.status} />
                {p.ownerHold ? <span className="sa-src sa-hold">{t('crm.smm2.editor.ownerHold')}</span> : null}
                {p.source !== 'manual' ? (
                  <span className="sa-src">
                    <Ic n="spark" s={11} />
                    {a(`src.${p.source}`)}
                  </span>
                ) : null}
              </div>
              <h4>{titleOf(p)}</h4>
              <div className="sa-meta">
                {p.variants.map((v) => {
                  const ch = chById.get(v.channelId);
                  return ch ? (
                    <span key={v.id} className="sa-chip" title={ch.accountName}>
                      <Net k={ch.network} s={18} />
                      {fmtDT(v.publishAt, locale, a)}
                    </span>
                  ) : null;
                })}
              </div>
              <p>{p.text}</p>
              {p.reviewNote ? <div className="sa-note">{p.reviewNote}</div> : null}
              {noteFor === p.id ? (
                <div className="sa-note-in">
                  <textarea className="sa-ta sm" autoFocus value={note} placeholder={a('rv.notePh')} onChange={(e) => setNote(e.target.value)} />
                  <div className="sa-rv-a">
                    <button type="button" className="sa-pill sm dark" disabled={!note.trim()} onClick={() => void act(p, false)}>
                      {a('rv.send')}
                    </button>
                    <button type="button" className="sa-pill sm" onClick={() => setNoteFor(null)}>
                      {a('cancel')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="sa-rv-a">
                  {approver && p.status === 'review' ? (
                    <button type="button" className="sa-pill sm dark" onClick={() => void act(p, true)}>
                      <Ic n="check" s={14} w={2} />
                      {t('crm.smm2.review.approve')}
                    </button>
                  ) : null}
                  {approver ? (
                    <button
                      type="button"
                      className="sa-pill sm"
                      onClick={() => {
                        setNote('');
                        setNoteFor(p.id);
                      }}
                    >
                      {a('rv.changes')}
                    </button>
                  ) : null}
                  <button type="button" className="sa-pill sm" onClick={() => onOpen(p.id)}>
                    <Ic n="edit" s={14} />
                    {t('crm.smm2.review.open')}
                  </button>
                </div>
              )}
            </div>
          </article>
        );
      })}
    </div>
    </div>
  );
}

// ───────────────────────── Посты ─────────────────────────

const FL: Array<'all' | PostStatus> = ['all', 'draft', 'review', 'changes', 'approved', 'scheduled', 'published', 'failed'];
function Posts({ posts, chById, onOpen, locale, q }: Ctx & { q: string }) {
  const a = useA();
  const { t } = useTranslation();
  const label = useStatusLabel();
  const [f, setF] = useState<'all' | PostStatus>('all');
  const [own, setOwn] = useState('');
  const needle = (own || q).trim().toLowerCase();
  const match = (p: ContentPost) => !needle || `${p.title} ${p.text} ${p.rubric || ''}`.toLowerCase().includes(needle);
  const base = posts.filter(match);
  const list = base.filter((p) => f === 'all' || p.status === f).sort((x, y) => (postWhen(y) ?? 9e15) - (postWhen(x) ?? 9e15));
  return (
    <section className="sa-panel sa-view">
      <div className="sa-ptop">
        <input className="sa-in" placeholder={a('posts.searchPh')} value={own} onChange={(e) => setOwn(e.target.value)} />
        <div className="sa-chips">
          {FL.map((s) => (
            <button key={s} type="button" className={f === s ? 'on' : ''} onClick={() => setF(s)}>
              {s === 'all' ? t('crm.smm2.posts.all') : label(s)}
              <em>{s === 'all' ? base.length : base.filter((p) => p.status === s).length}</em>
            </button>
          ))}
        </div>
      </div>
      <div className="sa-rows">
        <div className="sa-rh">
          <span />
          <span>{a('posts.post')}</span>
          <span>{a('posts.channels')}</span>
          <span>{a('posts.status')}</span>
          <span>{a('posts.when')}</span>
          <span>{a('posts.reach')}</span>
        </div>
        {list.length ? (
          list.map((p, i) => {
            const reach = postReach(p);
            return (
              <button key={p.id + f} type="button" className="sa-row" style={{ ['--i' as any]: Math.min(i, 20) }} onClick={() => onOpen(p.id)}>
                <Thumb media={coverOf(p)} seed={p.id} cls="t52" />
                <span className="nm">
                  <b>{titleOf(p)}</b>
                  <small>
                    {[p.rubric, t(`crm.smm2.format.${p.format}`), p.source !== 'manual' ? a(`src.${p.source}`) : null].filter(Boolean).join(' · ')}
                  </small>
                </span>
                <span className="sa-nets">
                  {p.variants.map((v) => {
                    const c = chById.get(v.channelId);
                    return c ? <Net key={v.id} k={c.network} s={26} lt cls={v.status === 'published' ? 'ok' : v.status === 'failed' ? 'err' : ''} /> : null;
                  })}
                </span>
                <span>
                  <PSt s={p.status} />
                </span>
                <span className="mn">{fmtDT(postWhen(p), locale, a)}</span>
                <span className={sx('mn', reach === null && 'mut')}>{reach === null ? '—' : kf(reach, locale)}</span>
              </button>
            );
          })
        ) : (
          <div className="sa-empty">
            <b>{t('crm.smm2.posts.emptyTitle')}</b>
            {t('crm.smm2.posts.emptyText')}
          </div>
        )}
      </div>
    </section>
  );
}

// ───────────────────────── экспорт плана ─────────────────────────

/** «Экспорт плана»: таблица ближайших 30 дней в окне печати — оттуда «Сохранить как PDF». */
function exportPlanPrint(posts: ContentPost[], chById: Map<string, ContentChannel>, locale: string, a: ReturnType<typeof useA>, t: (k: string, o?: any) => string) {
  const now = Date.now();
  const rows = posts
    .flatMap((p) =>
      p.variants
        .filter((v) => v.publishAt && isPending(v) && new Date(v.publishAt).getTime() >= now - 864e5 && new Date(v.publishAt).getTime() < now + 31 * 864e5 && p.status !== 'rejected')
        .map((v) => ({ p, v, at: new Date(v.publishAt!) })),
    )
    .sort((x, y) => x.at.getTime() - y.at.getTime());
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
  const body = rows
    .map(({ p, v, at }) => {
      const c = chById.get(v.channelId);
      return `<tr><td>${esc(at.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' }))}</td><td>${esc(fmtT(at, locale))}</td><td>${esc(c ? `${NET[c.network].n} · ${c.accountName}` : '—')}</td><td><b>${esc(titleOf(p))}</b><br><small>${esc((v.text || p.text).slice(0, 220))}</small></td><td>${esc(t(`crm.smm2.status.${p.status}`))}</td></tr>`;
    })
    .join('');
  const w = window.open('', '_blank');
  if (!w) return;
  w.document.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>${esc(a('export.title'))}</title><style>body{font:13px Inter,Arial,sans-serif;color:#1b1b1b;margin:32px}h1{font:600 24px 'Roboto Condensed',Arial,sans-serif;margin:0 0 4px}p{color:#888;margin:0 0 18px}table{width:100%;border-collapse:collapse}th,td{text-align:left;vertical-align:top;padding:8px 10px;border-bottom:1px solid #e7e7e7}th{font:500 10px 'JetBrains Mono',monospace;text-transform:uppercase;letter-spacing:.08em;color:#888}small{color:#555}</style></head><body><h1>${esc(a('export.title'))}</h1><p>${esc(a('export.sub', { from: new Date().toLocaleDateString(locale), n: rows.length }))}</p><table><thead><tr><th>${esc(a('export.date'))}</th><th>${esc(a('export.time'))}</th><th>${esc(a('export.channel'))}</th><th>${esc(a('export.post'))}</th><th>${esc(a('export.status'))}</th></tr></thead><tbody>${body || `<tr><td colspan="5">${esc(a('export.empty'))}</td></tr>`}</tbody></table><script>window.onload=function(){window.print()}<\/script></body></html>`,
  );
  w.document.close();
}
