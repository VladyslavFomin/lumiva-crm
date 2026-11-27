/**
 * Выбор фото/видео из «Медиа» для поста SMM: слева отели → разделы → папки (как в медиатеке, с учётом
 * доступа по отелям), справа файлы папки. Выбранное сервер копирует в пост (POST content/media/from-library).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { fetchMediaFiles, fetchMediaOverview, mediaUrl, type MediaFile, type MediaFolder, type MediaOverview } from '../../api/media';
import { IC, Ico } from './smmShared';
import { Ic, sx } from './smmAura';

type Group = { key: string; name: string; roots: MediaFolder[] };

export function MediaLibraryPicker({
  accept,
  max,
  busy,
  onClose,
  onPick,
}: {
  /** какие файлы можно выбрать: фото, только видео (Reels) или и то и другое */
  accept: 'image' | 'video' | 'any';
  /** сколько ещё можно добавить в пост */
  max: number;
  busy: boolean;
  onClose: () => void;
  onPick: (fileIds: string[]) => void;
}) {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.smm2.editor.lib.${key}`, o) as string;
  const [ov, setOv] = useState<MediaOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [files, setFiles] = useState<MediaFile[] | null>(null);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string[]>([]);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  useEffect(() => {
    fetchMediaOverview()
      .then(setOv)
      .catch((e: any) => setError(e?.message || k('loadError')));
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!folderId) return;
    let alive = true;
    setFiles(null);
    fetchMediaFiles(folderId)
      .then((r) => alive && setFiles(r))
      .catch((e: any) => alive && setError(e?.message || k('loadError')));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderId]);

  // дерево: группы (отели, разделы, «без отеля») → корневые папки → вложенные
  const { groups, kids } = useMemo(() => {
    const kids = new Map<string | null, MediaFolder[]>();
    for (const f of ov?.folders || []) {
      const arr = kids.get(f.parentId) || [];
      arr.push(f);
      kids.set(f.parentId, arr);
    }
    const roots = kids.get(null) || [];
    const groups: Group[] = [];
    for (const h of ov?.hotels || []) {
      const r = roots.filter((f) => f.hotelId === h.id);
      if (r.length) groups.push({ key: `h:${h.id}`, name: h.name, roots: r });
    }
    for (const c of ov?.collections || []) {
      const r = roots.filter((f) => !f.hotelId && f.collectionId === c.id);
      if (r.length) groups.push({ key: `c:${c.id}`, name: c.name, roots: r });
    }
    const none = roots.filter((f) => !f.hotelId && !f.collectionId);
    if (none.length) groups.push({ key: 'none', name: k('noHotel'), roots: none });
    return { groups, kids };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ov]);

  // файлов в папке вместе с вложенными — пустые ветки приглушаем
  const deep = useMemo(() => {
    const m = new Map<string, number>();
    const walk = (f: MediaFolder): number => {
      if (m.has(f.id)) return m.get(f.id)!;
      const n = f.filesCount + (kids.get(f.id) || []).reduce((s, c) => s + walk(c), 0);
      m.set(f.id, n);
      return n;
    };
    (ov?.folders || []).forEach(walk);
    return m;
  }, [ov, kids]);

  // первая папка с файлами — сразу открыта
  useEffect(() => {
    if (folderId || !ov) return;
    const first = ov.folders.find((f) => f.filesCount > 0);
    if (first) setFolderId(first.id);
  }, [ov, folderId]);

  const fits = (f: MediaFile) => (accept === 'any' ? f.kind === 'image' || f.kind === 'video' : f.kind === accept);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (files || []).filter((f) => fits(f) && (!s || f.name.toLowerCase().includes(s)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, q, accept]);
  const other = (files || []).filter((f) => !fits(f)).length;
  const limit = Math.max(1, max);
  const toggle = (id: string) =>
    setSel((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : limit === 1 ? [id] : cur.length >= limit ? cur : [...cur, id]));

  const folderRow = (f: MediaFolder, depth: number): React.ReactElement => {
    const ch = kids.get(f.id) || [];
    const isOpen = open[f.id] ?? false;
    return (
      <div key={f.id}>
        <div className={sx('sc-mp-node', folderId === f.id && 'on', !deep.get(f.id) && 'empty')} style={{ paddingLeft: 8 + depth * 14 }}>
          {ch.length ? (
            <button type="button" className="tw" aria-label={isOpen ? k('collapse') : k('expand')} onClick={() => setOpen((o) => ({ ...o, [f.id]: !isOpen }))}>
              <span style={{ display: 'inline-block', transform: isOpen ? 'rotate(90deg)' : undefined, transition: 'transform .2s' }}>›</span>
            </button>
          ) : (
            <span className="tw" />
          )}
          <button type="button" className="nm" onClick={() => setFolderId(f.id)}>
            <span>{f.name}</span>
            <em>{f.filesCount || ''}</em>
          </button>
        </div>
        {isOpen ? ch.map((c) => folderRow(c, depth + 1)) : null}
      </div>
    );
  };

  return createPortal(
    <div className="sc-back lv-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="sc-cv sc-mp lv-dialog" role="dialog" aria-modal="true" aria-label={k('title')}>
        <header className="sc-cv-hd">
          <b>{k('title')}</b>
          <button type="button" className="btn-icon" aria-label={k('close')} onClick={onClose} disabled={busy}>
            <Ico d={IC.x} size={14} />
          </button>
        </header>
        {error ? <p className="sc-hint sc-err-t" style={{ padding: '12px 18px' }}>{error}</p> : null}
        {!ov && !error ? <p className="sc-hint" style={{ padding: '12px 18px' }}>{k('loading')}</p> : null}
        {ov && !groups.length ? <p className="sc-hint" style={{ padding: '12px 18px' }}>{k('empty')}</p> : null}
        {ov && groups.length ? (
          <div className="sc-mp-body">
            <nav className="sc-mp-tree" aria-label={k('folders')}>
              {groups.map((g) => (
                <div key={g.key} className="sc-mp-grp">
                  <div className="gh">{g.name}</div>
                  {g.roots.map((f) => folderRow(f, 0))}
                </div>
              ))}
            </nav>
            <div className="sc-mp-files">
              <input className="sc-in" value={q} placeholder={k('search')} onChange={(e) => setQ(e.target.value)} />
              {!folderId ? <p className="sc-hint">{k('pickFolder')}</p> : files === null ? <p className="sc-hint">{k('loading')}</p> : null}
              {files && !shown.length ? <p className="sc-hint">{accept === 'video' ? k('noVideos') : k('noFiles')}</p> : null}
              <div className="sc-mp-grid">
                {shown.map((f) => {
                  const n = sel.indexOf(f.id);
                  const th = mediaUrl(f.thumbUrl);
                  return (
                    <button key={f.id} type="button" className={sx('sc-mp-it', n >= 0 && 'on')} disabled={busy} aria-pressed={n >= 0} title={f.name} onClick={() => toggle(f.id)}>
                      {th ? <img src={th} alt="" loading="lazy" /> : <span className="ph"><Ic n={f.kind === 'video' ? 'video' : 'img'} s={22} /></span>}
                      {f.kind === 'video' ? <span className="vd"><Ic n="video" s={12} /></span> : null}
                      <span className="ck">{n >= 0 ? (limit > 1 ? n + 1 : '✓') : ''}</span>
                      <span className="tx">{f.name}</span>
                    </button>
                  );
                })}
              </div>
              {other > 0 ? <p className="sc-hint">{accept === 'video' ? k('otherHiddenVideo', { count: other }) : k('otherHidden', { count: other })}</p> : null}
            </div>
          </div>
        ) : null}
        <footer className="sc-mp-ft">
          <span className="sc-hint">{limit > 1 ? k('selected', { n: sel.length, max: limit }) : k('selectOne')}</span>
          <button type="button" className="btn-ghost" disabled={busy} onClick={onClose}>
            {k('cancel')}
          </button>
          <button type="button" className="btn-primary" disabled={busy || !sel.length} onClick={() => onPick(sel)}>
            {busy ? k('adding') : k('add', { count: sel.length })}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
