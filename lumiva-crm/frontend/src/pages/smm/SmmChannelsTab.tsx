/**
 * Каналы (Claude Design marketing-smm-aura.html → Channels): карточки подключённых аккаунтов — подписчики,
 * охват и ER за 30 дней (content_channel_stats + метрики постов), режим «Предложения / Помощник / Авто»,
 * вкл/выкл, правила и отделы ИИ-офиса. «Подключить ещё» — плитки сетей, по клику открывается сценарий
 * подключения этой сети (Meta, Telegram-бот, LinkedIn, VK, Threads, YouTube, TikTok, Canva).
 */
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAlertModal } from '../../contexts/AlertModalContext';
import { contentApi, type Autonomy, type CanvaStatus, type ChannelStats, type ConnectOptions, type ContentChannel, type GammaDimensions, type GammaStatus, type GammaTheme, type Network } from '../../api/content';
import { getMetaAuthUrl } from '../../api/smm';
import { aiOfficeApi } from '../../api/aiOffice';
import { canApproveContent } from './PostEditorDrawer';
import { BrandKitPanel } from './BrandKitPanel';
import { AUTONOMY_ORDER, localeOf } from './smmShared';
import { Count, Ic, kf, Net, NET, sx, useToast } from './smmAura';

type ConnKey = 'meta' | 'telegram' | 'linkedin' | 'vk' | 'threads' | 'youtube' | 'tiktok' | 'canva' | 'gamma';
const CONN: Array<{ id: ConnKey; net: Network | null }> = [
  { id: 'meta', net: 'instagram' },
  { id: 'telegram', net: 'telegram' },
  { id: 'linkedin', net: 'linkedin' },
  // VK скрыт 2026-11-08: приложение VK ID заблокировано без подтверждённого юрлица РФ (код подключения оставлен)
  { id: 'threads', net: 'threads' },
  { id: 'youtube', net: 'youtube' },
  // TikTok убран 2026-11-08 (без аудита TikTok посты видны только автору; код подключения оставлен)
  { id: 'canva', net: null },
  { id: 'gamma', net: null },
];
const connOf = (n: Network): ConnKey => (n === 'instagram' || n === 'facebook' ? 'meta' : (n as ConnKey));

export function SmmChannelsTab({ channels, stats, onChanged }: { channels: ContentChannel[]; stats: Record<string, ChannelStats>; onChanged: () => void }) {
  const { t, i18n } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.smm2.channels.${key}`, o) as string;
  const a = (key: string, o?: Record<string, unknown>) => t(`crm.smm2.aura.${key}`, o) as string;
  const locale = localeOf(i18n.language);
  const { showAlert, showConfirm } = useAlertModal();
  const toast = useToast();
  const manager = canApproveContent();
  const [opts, setOpts] = useState<ConnectOptions | null>(null);
  const [optsErr, setOptsErr] = useState<string | null>(null);
  const [depts, setDepts] = useState<Array<{ id: string; name: string }>>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [tgBot, setTgBot] = useState('');
  const [tgChannel, setTgChannel] = useState('');
  const [open, setOpen] = useState<ConnKey | null>(null);
  const [canva, setCanva] = useState<CanvaStatus | null>(null);
  const [gamma, setGamma] = useState<GammaStatus | null>(null);
  const [gammaKey, setGammaKey] = useState('');
  const [gammaThemes, setGammaThemes] = useState<GammaTheme[] | null>(null);

  const loadOpts = () =>
    contentApi
      .options()
      .then((o) => {
        setOpts(o);
        setOptsErr(null);
        if (!tgBot && o.telegram.bots[0]) setTgBot(o.telegram.bots[0].id);
      })
      .catch((e) => setOptsErr(e?.message || k('loadError')));
  useEffect(() => {
    void loadOpts();
    contentApi.canvaStatus().then(setCanva).catch(() => setCanva(null));
    contentApi.gammaStatus().then(setGamma).catch(() => setGamma(null));
    aiOfficeApi
      .departments()
      .then((d) => setDepts(d.map((x) => ({ id: x.id, name: x.name }))))
      .catch(() => setDepts([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (label: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(label);
    try {
      await fn();
      if (ok) toast(ok);
      onChanged();
      await loadOpts();
    } catch (e: any) {
      showAlert(e?.message || k('error'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };
  const go = async (fn: () => Promise<{ url: string }>) => {
    try {
      const r = await fn();
      window.location.href = r.url;
    } catch (e: any) {
      showAlert(e?.message || k('error'), { variant: 'error' });
    }
  };
  const auth: Record<Exclude<ConnKey, 'telegram' | 'gamma'>, () => Promise<void>> = {
    meta: () => go(() => getMetaAuthUrl('/marketing/smm')),
    linkedin: () => go(contentApi.linkedinAuthUrl),
    vk: () => go(contentApi.vkAuthUrl),
    threads: () => go(contentApi.threadsAuthUrl),
    youtube: () => go(contentApi.youtubeAuthUrl),
    tiktok: () => go(contentApi.tiktokAuthUrl),
    canva: () => go(contentApi.canvaAuthUrl),
  };
  /** «Переподключить» у сломанного канала: OAuth-сети — снова авторизация, Telegram — раскрыть форму бота. */
  const reconnect = (c: ContentChannel) => {
    const key = connOf(c.network);
    if (key === 'telegram') {
      setOpen('telegram');
      return;
    }
    void auth[key as Exclude<ConnKey, 'telegram' | 'gamma'>]();
  };
  const connState = (id: ConnKey): 'on' | 'off' | 'na' => {
    if (!opts) return 'off';
    if (id === 'meta') return opts.meta.connected ? 'on' : 'off';
    if (id === 'telegram') return opts.telegram.bots.length ? 'on' : 'na';
    if (id === 'canva') return !canva?.configured || canva.planLocked ? 'na' : canva.connected ? 'on' : 'off';
    if (id === 'gamma') return gamma?.connected ? 'on' : 'off';
    if (id === 'threads' && opts.threads?.planLocked) return 'na';
    const o = (opts as any)[id];
    if (!o?.configured) return 'na';
    return o.connections?.length ? 'on' : 'off';
  };

  return (
    <div className="sa-view" style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
      {channels.length ? (
        <div className="sa-chlist">
          {channels.map((c, i) => (
            <ChannelCard
              key={c.id}
              i={i}
              c={c}
              st={stats[c.id]}
              depts={depts}
              manager={manager}
              locale={locale}
              onReconnect={() => reconnect(c)}
              onPatch={(body, msg) => run(`ch:${c.id}`, () => contentApi.updateChannel(c.id, body), msg)}
              onRemove={async () => {
                if (!(await showConfirm(k('removeConfirm', { name: c.accountName }), { title: k('remove'), confirmLabel: k('remove'), cancelLabel: k('cancel'), danger: true }))) return;
                await run(`rm:${c.id}`, () => contentApi.removeChannel(c.id));
              }}
            />
          ))}
        </div>
      ) : (
        <section className="sa-panel">
          <div className="sa-empty">
            <span className="art">
              <Ic n="plug" s={36} />
            </span>
            <b>{t('crm.smm2.overview.noChannelsTitle')}</b>
            {t('crm.smm2.overview.noChannelsText')}
          </div>
        </section>
      )}

      <section className="sa-panel" style={{ ['--i' as any]: 6 }}>
        <div className="sa-ph">
          <h3>{a('ch.addTitle')}</h3>
          <span className="sa-hint">{a('ch.addHint')}</span>
        </div>
        {optsErr ? <div className="sa-note err">{optsErr}</div> : null}
        <div className="sa-conn">
          {CONN.map((x, i) => {
            const s = connState(x.id);
            return (
              <button key={x.id} type="button" className={sx('sa-cn', open === x.id && 'on')} style={{ ['--i' as any]: i }} onClick={() => setOpen((o) => (o === x.id ? null : x.id))} aria-expanded={open === x.id}>
                {x.net ? (
                  <span style={{ display: 'flex', gap: 4 }}>
                    <Net k={x.net} s={42} />
                    {x.id === 'meta' ? <Net k="facebook" s={42} /> : null}
                  </span>
                ) : (
                  <span className="sa-net" style={{ width: 42, height: 42, fontWeight: 700, fontSize: 18 }}>
                    {x.id === 'gamma' ? 'γ' : 'C'}
                  </span>
                )}
                <span>
                  <b>{a(`ch.net.${x.id}`)}</b>
                  <br />
                  <small>{a(`ch.netD.${x.id}`)}</small>
                </span>
                <span className="go">
                  {s === 'on' ? a('ch.manage') : s === 'na' ? (x.id === 'telegram' ? a('ch.howTo') : a('ch.soon')) : a('connect')}
                  <Ic n="arrow" s={14} />
                </span>
              </button>
            );
          })}
        </div>
        {open ? (
          <div className="sa-cpanel" key={open}>
            {!opts ? <p className="sa-hint">{a('loading')}</p> : renderConnect(open)}
          </div>
        ) : null}
      </section>

      <BrandKitPanel manager={manager} />
    </div>
  );

  // сценарии подключения — те же, что и раньше, в разметке макета
  function renderConnect(id: ConnKey) {
    const o = opts!;
    const Row = ({ img, ph, title, sub, children }: { img?: string | null; ph?: Network; title: string; sub: string; children?: ReactNode }) => (
      <div className="sa-acc">
        {img ? <img src={img} alt="" /> : <Net k={ph} s={36} lt />}
        <span className="nm">
          <b>{title}</b>
          <small>{sub}</small>
        </span>
        {children}
      </div>
    );
    const AddBtn = ({ added, onClick, label }: { added: boolean; onClick: () => void; label?: string }) => (
      <button type="button" className={sx('sa-pill sm', !added && 'dark')} disabled={!manager || added || !!busy} onClick={onClick}>
        {added ? (
          <>
            <Ic n="check" s={13} w={2.2} />
            {k('isAdded')}
          </>
        ) : (
          label || k('add')
        )}
      </button>
    );
    const AuthBtn = ({ again, label, againLabel, onClick }: { again: boolean; label: string; againLabel: string; onClick: () => void }) => (
      <button type="button" className={sx('sa-pill sm', !again && 'dark')} disabled={!manager} onClick={onClick}>
        <Ic n="plug" s={14} />
        {again ? againLabel : label}
      </button>
    );
    if (id === 'meta')
      return (
        <>
          <p className="sa-hint">{k('metaHint')}</p>
          {!o.meta.connected ? (
            <AuthBtn again={false} label={k('connectMeta')} againLabel="" onClick={() => void auth.meta()} />
          ) : (
            <>
              {o.meta.pages.length ? (
                o.meta.pages.map((p) => (
                  <Row key={p.pageId} img={p.picture} ph="facebook" title={p.name} sub={p.instagram ? `Instagram @${p.instagram.username ?? p.instagram.id}` : k('noInstagram')}>
                    {p.instagram ? (
                      <AddBtn added={p.instagram.added} label={k('addInstagram')} onClick={() => void run('ig', () => contentApi.addChannel({ network: 'instagram', pageId: p.pageId, igUserId: p.instagram!.id }), k('added'))} />
                    ) : null}
                    <AddBtn added={p.facebookAdded} label={k('addFacebook')} onClick={() => void run('fb', () => contentApi.addChannel({ network: 'facebook', pageId: p.pageId }), k('added'))} />
                  </Row>
                ))
              ) : (
                <p className="sa-hint">{o.meta.error || k('noPages')}</p>
              )}
              <AuthBtn again label="" againLabel={k('reconnectMeta')} onClick={() => void auth.meta()} />
            </>
          )}
        </>
      );
    if (id === 'telegram')
      return (
        <>
          <p className="sa-hint">{k('telegramHint')}</p>
          {o.telegram.bots.length ? (
            <div className="sa-xrow">
              <select className="sa-sel" value={tgBot} onChange={(e) => setTgBot(e.target.value)}>
                {o.telegram.bots.map((b) => (
                  <option key={b.id} value={b.id}>
                    @{b.username || b.id.slice(0, 8)}
                  </option>
                ))}
              </select>
              <input className="sa-in" value={tgChannel} placeholder="@my_channel" onChange={(e) => setTgChannel(e.target.value)} />
              <button
                type="button"
                className="sa-pill sm dark"
                disabled={!manager || !tgChannel.trim() || !!busy}
                onClick={() => void run('tg', () => contentApi.addChannel({ network: 'telegram', botId: tgBot, channel: tgChannel.trim() }), k('added')).then(() => setTgChannel(''))}
              >
                {k('add')}
              </button>
            </div>
          ) : (
            <p className="sa-hint">
              {k('noBots')} <a className="sa-lnk" href="/telegram">{k('openTelegram')}</a>
            </p>
          )}
        </>
      );
    if (id === 'canva')
      return (
        <>
          <p className="sa-hint">{k('canvaHint')}</p>
          {canva?.planLocked ? (
            <p className="sa-hint">{k('enterpriseOnly')}</p>
          ) : !canva?.configured ? (
            <p className="sa-hint">{k('canvaNotConfigured')}</p>
          ) : canva.connected ? (
            <>
              <Row title={canva.name || 'Canva'} sub={k('canvaConnected')}>
                <button
                  type="button"
                  className="sa-pill sm"
                  disabled={!manager}
                  onClick={async () => {
                    try {
                      await contentApi.canvaDisconnect();
                      setCanva((c) => (c ? { ...c, connected: false, name: null } : c));
                    } catch (e: any) {
                      showAlert(e?.message || k('error'), { variant: 'error' });
                    }
                  }}
                >
                  {k('remove')}
                </button>
              </Row>
              <AuthBtn again label="" againLabel={k('reconnectCanva')} onClick={() => void auth.canva()} />
            </>
          ) : (
            <AuthBtn again={false} label={k('connectCanva')} againLabel="" onClick={() => void auth.canva()} />
          )}
        </>
      );
    if (id === 'gamma') {
      const loadThemes = () => contentApi.gammaThemes().then(setGammaThemes).catch((e: any) => { setGammaThemes([]); showAlert(e?.message || k('error'), { variant: 'error' }); });
      return (
        <>
          <p className="sa-hint">{k('gammaHint')}</p>
          {gamma?.connected ? (
            <>
              <Row title={gamma.name || 'Gamma'} sub={k('gammaConnected', { tail: gamma.keyTail || '' })}>
                <button
                  type="button"
                  className="sa-pill sm"
                  disabled={!manager}
                  onClick={async () => {
                    try {
                      setGamma(await contentApi.gammaDisconnect());
                      setGammaThemes(null);
                    } catch (e: any) {
                      showAlert(e?.message || k('error'), { variant: 'error' });
                    }
                  }}
                >
                  {k('remove')}
                </button>
              </Row>
              <div className="sa-xrow">
                <span className="sa-hint">{k('gammaTheme')}</span>
                {gammaThemes ? (
                  <select
                    className="sa-sel"
                    disabled={!manager}
                    value={gamma.themeId || ''}
                    onChange={async (e) => {
                      const th = gammaThemes.find((x) => x.id === e.target.value);
                      try {
                        setGamma(await contentApi.gammaSettings({ themeId: th?.id || null, themeName: th?.name || null }));
                        toast(k('saved'));
                      } catch (err: any) {
                        showAlert(err?.message || k('error'), { variant: 'error' });
                      }
                    }}
                  >
                    <option value="">{k('gammaThemeDefault')}</option>
                    {gammaThemes.map((th) => (
                      <option key={th.id} value={th.id}>
                        {th.name}
                        {th.type === 'custom' ? ` · ${k('gammaThemeCustom')}` : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <button type="button" className="sa-pill sm" onClick={() => void loadThemes()}>
                    {gamma.themeName || k('gammaThemeChoose')}
                  </button>
                )}
                <span className="sa-hint">{k('gammaSize')}</span>
                <select
                  className="sa-sel"
                  disabled={!manager}
                  value={gamma.dimensions}
                  onChange={async (e) => {
                    try {
                      setGamma(await contentApi.gammaSettings({ dimensions: e.target.value as GammaDimensions }));
                    } catch (err: any) {
                      showAlert(err?.message || k('error'), { variant: 'error' });
                    }
                  }}
                >
                  {(['4x5', '1x1', '9x16'] as GammaDimensions[]).map((d) => (
                    <option key={d} value={d}>
                      {t(`crm.smm2.editor.gammaDim.${d}`)}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : (
            <div className="sa-xrow">
              <input className="sa-in" type="password" autoComplete="off" value={gammaKey} placeholder="sk-gamma-…" onChange={(e) => setGammaKey(e.target.value)} />
              <button
                type="button"
                className="sa-pill sm dark"
                disabled={!manager || !gammaKey.trim() || !!busy}
                onClick={async () => {
                  setBusy('gamma');
                  try {
                    setGamma(await contentApi.gammaConnect(gammaKey.trim()));
                    setGammaKey('');
                    toast(k('gammaAdded'));
                  } catch (e: any) {
                    showAlert(e?.message || k('error'), { variant: 'error' });
                  } finally {
                    setBusy(null);
                  }
                }}
              >
                {busy === 'gamma' ? k('gammaChecking') : k('gammaConnect')}
              </button>
              <a className="sa-lnk" href="https://developers.gamma.app/docs/getting-started" target="_blank" rel="noreferrer">
                {k('gammaWhere')}
              </a>
            </div>
          )}
        </>
      );
    }
    if (id === 'linkedin')
      return (
        <>
          <p className="sa-hint">{o.linkedin.orgEnabled ? k('linkedinHintOrg') : k('linkedinHint')}</p>
          {!o.linkedin.configured ? (
            <p className="sa-hint">{k('linkedinNotConfigured')}</p>
          ) : (
            <>
              {o.linkedin.connections.flatMap((c) =>
                c.targets.map((tg) => (
                  <Row
                    key={tg.urn}
                    img={tg.kind === 'person' ? c.avatarUrl : null}
                    ph="linkedin"
                    title={tg.name}
                    sub={`${tg.kind === 'person' ? k('linkedinPerson') : k('linkedinOrg')}${c.expiresAt ? ` · ${k('until', { date: new Date(c.expiresAt).toLocaleDateString(locale) })}` : ''}`}
                  >
                    <AddBtn added={tg.added} onClick={() => void run('li', () => contentApi.addChannel({ network: 'linkedin', connectionId: c.id, urn: tg.urn }), k('added'))} />
                  </Row>
                )),
              )}
              <AuthBtn again={!!o.linkedin.connections.length} label={k('connectLinkedin')} againLabel={k('reconnectLinkedin')} onClick={() => void auth.linkedin()} />
            </>
          )}
        </>
      );
    if (id === 'vk')
      return (
        <>
          <p className="sa-hint">{k('vkHint')}</p>
          {!o.vk?.configured ? (
            <p className="sa-hint">{k('vkNotConfigured')}</p>
          ) : (
            <>
              {o.vk.connections.flatMap((c) =>
                c.groups.map((g) => (
                  <Row key={`${c.id}-${g.id}`} img={g.photo} ph="vk" title={g.name} sub={`${g.screenName ? `vk.com/${g.screenName}` : k('vkGroup')}${c.name ? ` · ${c.name}` : ''}`}>
                    <AddBtn added={g.added} onClick={() => void run('vk', () => contentApi.addChannel({ network: 'vk', connectionId: c.id, groupId: g.id }), k('added'))} />
                  </Row>
                )),
              )}
              {o.vk.connections.length && !o.vk.connections.some((c) => c.groups.length) ? <p className="sa-hint">{k('vkNoGroups')}</p> : null}
              <AuthBtn again={!!o.vk.connections.length} label={k('connectVk')} againLabel={k('reconnectVk')} onClick={() => void auth.vk()} />
            </>
          )}
        </>
      );
    if (id === 'threads')
      return (
        <>
          <p className="sa-hint">{k('threadsHint')}</p>
          {o.threads?.planLocked ? (
            <p className="sa-hint">{k('enterpriseOnly')}</p>
          ) : !o.threads?.configured ? (
            <p className="sa-hint">{k('threadsNotConfigured')}</p>
          ) : (
            <>
              {o.threads.connections.map((c) => (
                <Row key={c.id} img={c.avatarUrl} ph="threads" title={c.name || 'Threads'} sub={c.expiresAt ? k('until', { date: new Date(c.expiresAt).toLocaleDateString(locale) }) : k('threadsProfile')}>
                  <AddBtn added={c.added} onClick={() => void run('th', () => contentApi.addChannel({ network: 'threads', connectionId: c.id }), k('added'))} />
                </Row>
              ))}
              <AuthBtn again={!!o.threads.connections.length} label={k('connectThreads')} againLabel={k('reconnectThreads')} onClick={() => void auth.threads()} />
            </>
          )}
        </>
      );
    // youtube / tiktok
    const net = id as 'youtube' | 'tiktok';
    const vo = o[net];
    const cap = net === 'youtube' ? 'YouTube' : 'TikTok';
    return (
      <>
        <p className="sa-hint">{k(`${net}Hint`)}</p>
        {!vo?.configured ? (
          <p className="sa-hint">{k(`${net}NotConfigured`)}</p>
        ) : (
          <>
            {vo.connections.map((c) => (
              <Row key={c.id} img={c.avatarUrl} ph={net} title={c.name || cap} sub={c.username || k(`${net}Account`)}>
                <AddBtn added={c.added} onClick={() => void run(net, () => contentApi.addChannel({ network: net, connectionId: c.id }), k('added'))} />
              </Row>
            ))}
            <AuthBtn again={!!vo.connections.length} label={k(`connect${cap}`)} againLabel={k(`reconnect${cap}`)} onClick={() => void auth[net]()} />
          </>
        )}
      </>
    );
  }
}

function ChannelCard({
  i,
  c,
  st,
  depts,
  manager,
  locale,
  onPatch,
  onRemove,
  onReconnect,
}: {
  i: number;
  c: ContentChannel;
  st: ChannelStats | undefined;
  depts: Array<{ id: string; name: string }>;
  manager: boolean;
  locale: string;
  onPatch: (body: Partial<Pick<ContentChannel, 'autonomy' | 'enabled' | 'rules' | 'departmentIds'>>, okMsg?: string) => void;
  onRemove: () => void;
  onReconnect: () => void;
}) {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.smm2.channels.${key}`, o) as string;
  const a = (key: string, o?: Record<string, unknown>) => t(`crm.smm2.aura.${key}`, o) as string;
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(String(c.rules.dailyLimit ?? ''));
  const [hashtags, setHashtags] = useState(c.rules.hashtags ?? '');
  const [signature, setSignature] = useState(c.rules.signature ?? '');
  const broken = c.enabled && c.status !== 'ok';
  const mi = Math.max(0, AUTONOMY_ORDER.indexOf(c.autonomy));
  const kind = c.rules.kind === 'organization' ? a('ch.kind.org') : c.rules.kind === 'person' ? a('ch.kind.person') : a(`ch.kind.${c.network}`);
  const rulesLine = [c.rules.signature ? a('ch.r.signature') : null, c.rules.hashtags ? a('ch.r.hashtags') : null, c.rules.dailyLimit ? a('ch.r.limit', { n: c.rules.dailyLimit }) : null].filter(Boolean).join(', ');
  return (
    <section className={sx('sa-panel sa-ch sa-spot', !c.enabled && 'off', broken && 'broken')} style={{ ['--i' as any]: i }}>
      <div className="sa-ch-hd">
        <Net k={c.network} s={48} st={broken ? 'err' : c.enabled ? 'ok' : 'off'} />
        <div className="tx">
          <b>{c.accountName}</b>
          <small>
            {NET[c.network].n} · {kind}
          </small>
        </div>
        <button
          type="button"
          className={sx('sa-sw', c.enabled && 'on')}
          disabled={!manager}
          onClick={() => onPatch({ enabled: !c.enabled }, c.enabled ? a('ch.paused', { name: c.accountName }) : a('ch.enabled', { name: c.accountName }))}
          aria-label={c.enabled ? k('enabled') : k('disabled')}
          aria-pressed={c.enabled}
        />
      </div>
      <div className="sa-ch-st">
        <div>
          <span>{a('followersCap')}</span>
          <b>{st?.followers != null ? <Count v={st.followers} locale={locale} /> : '—'}</b>
        </div>
        <div>
          <span>{a('ch.reach30')}</span>
          <b>{st?.measured30 ? kf(st.reach30, locale) : '—'}</b>
        </div>
        <div>
          <span>ER</span>
          <b>{st?.er30 != null ? `${st.er30.toLocaleString(locale)}%` : '—'}</b>
        </div>
      </div>
      <div className="sa-modes" role="radiogroup" aria-label={k('mode')}>
        <span className="ind" style={{ transform: `translateX(${mi * 100}%)` }} />
        {AUTONOMY_ORDER.map((m: Autonomy) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={c.autonomy === m}
            className={c.autonomy === m ? 'on' : ''}
            disabled={!manager || !c.enabled}
            onClick={() => onPatch({ autonomy: m }, a('ch.modeSet', { name: c.accountName, mode: t(`crm.smm2.autonomy.${m}`) }))}
          >
            <b>{t(`crm.smm2.autonomy.${m}`)}</b>
            <small>{t(`crm.smm2.autonomyHint.${m}`)}</small>
          </button>
        ))}
      </div>
      <div className="sa-ch-ft">
        {broken ? (
          <>
            <span className="sa-st err" title={c.lastError || undefined}>
              {c.lastError ? c.lastError.slice(0, 60) : k('broken')}
            </span>
            <button type="button" className="sa-pill sm dark" disabled={!manager} onClick={onReconnect}>
              <Ic n="refresh" s={14} />
              {a('ch.reconnect')}
            </button>
          </>
        ) : (
          <>
            <span className="sa-hint">{rulesLine || a('ch.noRules')}</span>
            <button type="button" className="sa-lnk" onClick={() => setOpen((x) => !x)} aria-expanded={open}>
              {a('ch.rules')} <Ic n={open ? 'up' : 'arrow'} s={14} />
            </button>
          </>
        )}
      </div>
      {broken ? (
        <button type="button" className="sa-lnk" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen((x) => !x)} aria-expanded={open}>
          {a('ch.rules')} <Ic n={open ? 'up' : 'arrow'} s={14} />
        </button>
      ) : null}
      {open ? (
        <div className="sa-rules">
          <div className="sa-fields">
            <label>
              <span>{k('dailyLimit')}</span>
              <input className="sa-in" type="number" min={0} max={50} value={limit} disabled={!manager} onChange={(e) => setLimit(e.target.value)} onBlur={() => onPatch({ rules: { dailyLimit: Number(limit) || 0 } })} />
            </label>
            <label>
              <span>{k('hashtags')}</span>
              <input className="sa-in" value={hashtags} disabled={!manager} placeholder="#brand #city" onChange={(e) => setHashtags(e.target.value)} onBlur={() => onPatch({ rules: { hashtags } })} />
            </label>
            <label>
              <span>{k('signature')}</span>
              <input className="sa-in" value={signature} disabled={!manager} onChange={(e) => setSignature(e.target.value)} onBlur={() => onPatch({ rules: { signature } })} />
            </label>
            <label>
              <span>{k('lang')}</span>
              <select className="sa-sel" value={c.rules.lang || ''} disabled={!manager} onChange={(e) => onPatch({ rules: { lang: (e.target.value || null) as any } })}>
                <option value="">{k('langAsWritten')}</option>
                {(['ru', 'en', 'tr', 'de'] as const).map((l) => (
                  <option key={l} value={l}>
                    {k(`langs.${l}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="sa-chk">
            <input type="checkbox" checked={c.rules.utm !== false} disabled={!manager} onChange={(e) => onPatch({ rules: { utm: e.target.checked } })} />
            <span>
              {k('utm')}
              <small className="sa-hint" style={{ display: 'block' }}>
                {k('utmHint')}
              </small>
            </span>
          </label>
          {depts.length ? (
            <div>
              <div className="sa-fl-l">{k('departments')}</div>
              <div className="sa-chips">
                {depts.map((d) => {
                  const on = c.departmentIds.includes(d.id);
                  return (
                    <button key={d.id} type="button" className={on ? 'on' : ''} disabled={!manager} onClick={() => onPatch({ departmentIds: on ? c.departmentIds.filter((x) => x !== d.id) : [...c.departmentIds, d.id] })}>
                      {d.name}
                    </button>
                  );
                })}
              </div>
              <p className="sa-hint" style={{ margin: '8px 0 0' }}>
                {c.departmentIds.length ? k('departmentsSome') : k('departmentsAll')}
              </p>
            </div>
          ) : null}
          {manager ? (
            <button type="button" className="sa-pill sm danger" style={{ alignSelf: 'flex-start' }} onClick={onRemove}>
              <Ic n="trash" s={14} />
              {k('remove')}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
