import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useAlertModal } from '../../../contexts/AlertModalContext';
import { API_BASE } from '../../../api/client';
import { Ic, HTL_ICON } from '../HotelIcons';
import { hotelErrorText } from '../ReservationLifecycle';
import { HOTEL_SITE_SCOPES, createSiteKey, fetchSiteKeys, revokeSiteKey, rotateSiteKey, updateSiteKey, type Hotel, type HotelSiteKeyRow, type HotelSiteScope } from '../../../api/hotels';

type Dialog = { mode: 'create' } | { mode: 'rotate'; key: HotelSiteKeyRow } | { mode: 'edit'; key: HotelSiteKeyRow };
const dt = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });

/** Ключ сайта: создать, заменить, отозвать. Сам ключ показывается один раз — в CRM хранится только его хеш. */
export const SiteKeysTab: React.FC<{ hotel: Hotel }> = ({ hotel }) => {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.hotels.website.${key}`, o);
  const { showAlert, showConfirm } = useAlertModal();
  const [keys, setKeys] = useState<HotelSiteKeyRow[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const load = useCallback(() => fetchSiteKeys(hotel.id).then((r) => { setKeys(r); setFailed(null); }).catch((e) => setFailed((e as Error).message)), [hotel.id]);
  useEffect(() => { void load(); }, [load]);

  const revoke = async (x: HotelSiteKeyRow) => {
    if (!(await showConfirm(k('revokeBody', { name: x.name }), { title: k('revoke'), confirmLabel: k('revoke') }))) return;
    revokeSiteKey(x.id).then(() => load()).catch((e) => showAlert(hotelErrorText(t, e, k('error')), { variant: 'error' }));
  };

  return (
    <>
      <div className="htl-panel">
        <h3 className="htl-h3">{k('keysTitle')}</h3>
        <ol className="hw-steps">
          {[1, 2, 3].map((n) => <li key={n}>{k(`step${n}`)}</li>)}
        </ol>
        <div className="hw-env"><code>LUMIVA_API_URL={new URL(API_BASE, window.location.origin).toString().replace(/\/$/, '')}</code><code>LUMIVA_SITE_KEY=lhs_…</code></div>
        <p className="htl-sub">{k('keysSafe')}</p>
      </div>
      <div className="rtp-bar" style={{ marginBottom: 12 }}>
        <p className="htl-sub">{k('keysNote')}</p>
        <button type="button" className="btn btn-primary" onClick={() => setDialog({ mode: 'create' })}><Ic d={HTL_ICON.plus} size={13} />{k('createKey')}</button>
      </div>
      {failed ? (
        <div className="htl-empty"><h4>{k('loadError')}</h4><p>{failed}</p></div>
      ) : !keys ? (
        <div className="htl-rack-skel">{[0, 1].map((i) => <div key={i} />)}</div>
      ) : !keys.length ? (
        <div className="htl-empty"><h4>{k('noKeys')}</h4><p>{k('noKeysHint')}</p></div>
      ) : (
        <div className="gc-list">
          {keys.map((x) => {
            const live = x.status === 'active' || x.status === 'replacing';
            return (
              <div key={x.id} className={`gc-card${live ? '' : ' st-done'}`}>
                <div className="gc-top">
                  <b className="gc-room">{x.name}</b>
                  <span className="rtp-code">{x.masked}</span>
                  <span className={`rtp-pill${x.status === 'active' ? ' ok' : x.status === 'replacing' ? ' nrf' : ''}`}>{k(`keyStatus.${x.status}`, { date: x.expiresAt ? dt(x.expiresAt) : '' })}</span>
                  <span className="gc-time">{x.lastUsedAt ? k('lastUsed', { date: dt(x.lastUsedAt), ip: x.lastUsedIp || '—' }) : k('neverUsed')}</span>
                </div>
                <div className="gc-meta">
                  <span>{x.scopes.map((s) => k(`scope.${s}`)).join(' · ')}</span>
                  <span>{x.allowedIps.length ? k('ips', { list: x.allowedIps.join(', ') }) : k('anyIp')}</span>
                </div>
                {x.browserSeenAt && live && <div className="hw-warn">{k('browserSeen', { date: dt(x.browserSeenAt) })}</div>}
                {live && (
                  <div className="gc-actions">
                    <button type="button" className="btn btn-sm" onClick={() => setDialog({ mode: 'rotate', key: x })}>{k('rotate')}</button>
                    <button type="button" className="btn btn-sm" onClick={() => setDialog({ mode: 'edit', key: x })}>{k('edit')}</button>
                    <button type="button" className="btn btn-sm" onClick={() => revoke(x)}>{k('revoke')}</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {dialog && <KeyDialog hotel={hotel} dialog={dialog} onClose={() => setDialog(null)} onDone={(raw) => { setDialog(null); setFresh(raw); void load(); }} />}
      {fresh && <FreshKey value={fresh} onClose={() => setFresh(null)} />}
    </>
  );
};

const Shell: React.FC<{ title: string; onClose?: () => void; foot: React.ReactNode; children: React.ReactNode }> = ({ title, onClose, foot, children }) => {
  const { t } = useTranslation();
  return createPortal(
    <div className="px-scope">
      <div className="lv-backdrop bk-modal-back" onClick={onClose} />
      <div className="bk-modal narrow" role="dialog" aria-modal="true">
        <div className="bk-modal-head"><h3>{title}</h3>{onClose && <button type="button" onClick={onClose} aria-label={t('crm.hotels.website.cancel')}><Ic d={HTL_ICON.x} size={16} /></button>}</div>
        <div className="bk-modal-body">{children}</div>
        <div className="bk-modal-foot">{foot}</div>
      </div>
    </div>,
    document.body,
  );
};

const KeyDialog: React.FC<{ hotel: Hotel; dialog: Dialog; onClose: () => void; onDone: (raw: string | null) => void }> = ({ hotel, dialog, onClose, onDone }) => {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.hotels.website.${key}`, o);
  const { showAlert } = useAlertModal();
  const cur = dialog.mode === 'create' ? null : dialog.key;
  const [name, setName] = useState(cur?.name || k('defaultKeyName'));
  const [scopes, setScopes] = useState<HotelSiteScope[]>([...HOTEL_SITE_SCOPES]);
  const [ips, setIps] = useState((cur?.allowedIps || []).join('\n'));
  const [now, setNow] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const list = ips.split(/[\s,;]+/).filter(Boolean);
  const save = () => {
    setBusy(true);
    const req: Promise<string | null> =
      dialog.mode === 'create' ? createSiteKey({ hotelId: hotel.id, name, scopes, allowedIps: list, password }).then((r) => r.key)
      : dialog.mode === 'rotate' ? rotateSiteKey(dialog.key.id, { password, now }).then((r) => r.key)
      : updateSiteKey(dialog.key.id, { name, allowedIps: list }).then(() => null);
    req.then(onDone).catch((e) => showAlert(hotelErrorText(t, e, k('error')), { variant: 'error' })).finally(() => setBusy(false));
  };
  return (
    <Shell
      title={k(`dlg.${dialog.mode}`)}
      onClose={onClose}
      foot={(
        <>
          <button type="button" className="btn" onClick={onClose}>{k('cancel')}</button>
          <button type="button" className="btn btn-primary" disabled={busy || (dialog.mode !== 'edit' && !password) || (dialog.mode === 'create' && !scopes.length)} onClick={save}>{k(`dlgOk.${dialog.mode}`)}</button>
        </>
      )}
    >
      {dialog.mode === 'rotate' ? (
        <>
          <p className="htl-sub" style={{ marginBottom: 10 }}>{k('rotateHint')}</p>
          <label className="hw-check"><input type="checkbox" checked={now} onChange={(e) => setNow(e.target.checked)} />{k('rotateNow')}</label>
        </>
      ) : (
        <>
          <label>{k('keyName')}</label>
          <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          {dialog.mode === 'create' && (
            <>
              <label>{k('keyScopes')}</label>
              {HOTEL_SITE_SCOPES.map((s) => <label key={s} className="hw-check"><input type="checkbox" checked={scopes.includes(s)} onChange={(e) => setScopes((x) => (e.target.checked ? [...x, s] : x.filter((y) => y !== s)))} />{k(`scope.${s}`)}</label>)}
            </>
          )}
          <label>{k('keyIps')}</label>
          <textarea rows={2} value={ips} onChange={(e) => setIps(e.target.value)} placeholder="203.0.113.10" />
          <div className="htl-hint">{k('keyIpsHint')}</div>
        </>
      )}
      {dialog.mode !== 'edit' && (
        <>
          <label>{k('password')}</label>
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </>
      )}
    </Shell>
  );
};

const FreshKey: React.FC<{ value: string; onClose: () => void }> = ({ value, onClose }) => {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.hotels.website.${key}`, o);
  const [copied, setCopied] = useState(false);
  const line = `LUMIVA_SITE_KEY=${value}`;
  return (
    <Shell title={k('freshTitle')} foot={<button type="button" className="btn btn-primary" onClick={onClose}>{k('freshDone')}</button>}>
      <p className="htl-sub" style={{ marginBottom: 10 }}>{k('freshHint')}</p>
      <div className="hw-key"><code>{line}</code></div>
      <button type="button" className="btn btn-sm" onClick={() => { void navigator.clipboard.writeText(line).then(() => setCopied(true)); }}><Ic d={HTL_ICON.copy} size={13} />{copied ? k('copied') : k('copy')}</button>
    </Shell>
  );
};
