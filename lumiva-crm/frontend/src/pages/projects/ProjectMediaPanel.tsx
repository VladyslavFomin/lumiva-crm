// src/pages/projects/ProjectMediaPanel.tsx — вкладка «Медиа» в карточке проекта/сделки.
// Показывает папки медиатеки, подключённые к проекту: файлы лежат в Медиа и не копируются,
// здесь — живой вид их поддерева (тот же просмотр фото/видео/PDF, загрузка, скачивание ZIP).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { fetchMediaOverview, startBrowserDownload, type MediaFile, type MediaFolder, type MediaOverview } from '../../api/media';
import {
  browseProjectMedia,
  createProjectMediaFolder,
  createProjectMediaSubfolder,
  deleteProjectMediaFiles,
  fetchProjectMedia,
  linkProjectMedia,
  projectMediaDownload,
  renameProjectMediaFile,
  setProjectMediaMode,
  unlinkProjectMedia,
  uploadProjectMediaFile,
  type ProjectMediaBrowse,
  type ProjectMediaFolder,
  type ProjectMediaMode,
  type ProjectMediaState,
} from '../../api/projectMedia';
import { useAlertModal } from '../../contexts/AlertModalContext';
import { FolderGlyph, Ic, MIC, Thumb, cx, dims, fmtBytes, fmtDate } from '../media/mediaUi';
import { MediaLightbox } from '../media/MediaLightbox';
import '../media/media.css';
import './ProjectMediaPanel.css';

const ACCEPT = '.jpg,.jpeg,.png,.webp,.gif,.svg,.heic,.tif,.tiff,.mp4,.m4v,.mov,.webm,.pdf,image/*,video/*,application/pdf';
const OK_EXT = /\.(jpe?g|png|webp|gif|svg|heic|tiff?|mp4|m4v|mov|webm|pdf)$/i;
const VIEW_KEY = 'lumiva-project-media-view';

type Kind = 'all' | 'image' | 'video' | 'pdf';
type Up = { key: string; name: string; progress: number; error?: string };
type MenuItem = { label: string; icon: React.ReactNode; run: () => void; danger?: boolean };

const errText = (e: unknown, fb: string) => (e as { message?: string })?.message || fb;

export const ProjectMediaPanel: React.FC<{
  projectId: string;
  /** счётчик на вкладке */
  onTotals?: (t: ProjectMediaState['totals']) => void;
}> = ({ projectId, onTotals }) => {
  const { t, i18n } = useTranslation();
  const lang = (i18n.language || 'ru').slice(0, 2);
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.projects.media.${key}`, o) as string;
  const { showAlert, showConfirm, showPrompt } = useAlertModal();

  const [st, setSt] = useState<ProjectMediaState | null>(null);
  const [stErr, setStErr] = useState<string | null>(null);
  const [cur, setCur] = useState<string | null>(null);
  const [data, setData] = useState<ProjectMediaBrowse | null>(null);
  const [loading, setLoading] = useState(false);
  const [browseErr, setBrowseErr] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>('all');
  const [q, setQ] = useState('');
  const [view, setView] = useState<'grid' | 'list'>(() => {
    try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'; } catch { return 'grid'; }
  });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [ups, setUps] = useState<Up[]>([]);
  const [lb, setLb] = useState<number | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const inp = useRef<HTMLInputElement | null>(null);
  const onTotalsRef = useRef(onTotals);
  onTotalsRef.current = onTotals;

  useEffect(() => { try { localStorage.setItem(VIEW_KEY, view); } catch { /* private mode */ } }, [view]);

  const applyState = useCallback((s: ProjectMediaState, focus?: string | null) => {
    setSt(s);
    setStErr(null);
    onTotalsRef.current?.(s.totals);
    setCur((c) => {
      if (focus) return focus;
      // текущая папка осталась в проекте (подключение могло быть удалено) — иначе первая подключённая
      if (c && data && s.folders.some((f) => f.linkId === data.linkId)) return c;
      return s.folders[0]?.folderId ?? null;
    });
  }, [data]);

  const reload = useCallback(async (focus?: string | null) => {
    try {
      applyState(await fetchProjectMedia(projectId), focus);
    } catch (e) {
      setStErr(errText(e, k('loadError')));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, applyState]);

  useEffect(() => { void reload(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [projectId]);

  const browse = useCallback(async (folderId: string) => {
    setLoading(true);
    setBrowseErr(null);
    try {
      setData(await browseProjectMedia(projectId, folderId));
    } catch (e) {
      setData(null);
      setBrowseErr(errText(e, k('loadError')));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    setSel(new Set());
    setQ('');
    if (cur) void browse(cur);
    else setData(null);
  }, [cur, browse]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    return () => { window.removeEventListener('click', close); window.removeEventListener('scroll', close, true); };
  }, [menu]);

  const folders = st?.folders ?? [];
  const active = folders.find((f) => f.linkId === data?.linkId) ?? null;
  const canUpload = !!data?.canUpload;

  const files = useMemo(() => {
    const list = data?.files ?? [];
    const qq = q.trim().toLowerCase();
    return list.filter((f) => (kind === 'all' || f.kind === kind) && (!qq || f.name.toLowerCase().includes(qq)));
  }, [data, kind, q]);
  const kindCount = useMemo(() => {
    const c = { image: 0, video: 0, pdf: 0 } as Record<'image' | 'video' | 'pdf', number>;
    for (const f of data?.files ?? []) c[f.kind]++;
    return c;
  }, [data]);
  const subFolders = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return (data?.folders ?? []).filter((f) => !qq || f.name.toLowerCase().includes(qq));
  }, [data, q]);

  const placeLabel = (f: ProjectMediaFolder) =>
    f.place.kind === 'none' ? k('placeNone') : f.place.name || k('placeNone');

  // ───────── действия ─────────

  const download = async (body: { fileIds?: string[]; folderIds?: string[] }) => {
    try {
      const r = await projectMediaDownload(projectId, body);
      startBrowserDownload(r.url);
    } catch (e) {
      showAlert(errText(e, k('downloadError')), { variant: 'error' });
    }
  };

  const createFolder = async () => {
    setBusy(true);
    try {
      const r = await createProjectMediaFolder(projectId);
      applyState(r, r.createdFolderId ?? null);
      showAlert(k('createdToast'), { variant: 'success' });
    } catch (e) {
      showAlert(errText(e, k('actionError')), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const link = async (folderId: string, mode: ProjectMediaMode) => {
    const r = await linkProjectMedia(projectId, folderId, mode);
    setPicker(false);
    applyState(r, folderId);
    showAlert(k('linkedToast'), { variant: 'success' });
  };

  const unlink = async (f: ProjectMediaFolder) => {
    const ok = await showConfirm(k('unlinkConfirm', { name: f.name }), { confirmLabel: k('unlink') });
    if (!ok) return;
    try {
      const r = await unlinkProjectMedia(projectId, f.linkId);
      if (data?.linkId === f.linkId) setCur(null);
      applyState(r);
    } catch (e) {
      showAlert(errText(e, k('actionError')), { variant: 'error' });
    }
  };

  const setMode = async (f: ProjectMediaFolder, mode: ProjectMediaMode) => {
    try {
      applyState(await setProjectMediaMode(projectId, f.linkId, mode));
      if (cur) void browse(cur);
    } catch (e) {
      showAlert(errText(e, k('actionError')), { variant: 'error' });
    }
  };

  const newSubfolder = async () => {
    if (!cur) return;
    const name = await showPrompt({ title: k('newFolder'), label: k('folderName'), confirmLabel: k('create') });
    if (!name?.trim()) return;
    try {
      await createProjectMediaSubfolder(projectId, cur, name.trim());
      void browse(cur);
      void reload();
    } catch (e) {
      showAlert(errText(e, k('actionError')), { variant: 'error' });
    }
  };

  const renameFile = async (f: MediaFile) => {
    const name = await showPrompt({ title: k('rename'), label: k('fileName'), defaultValue: f.name, confirmLabel: k('save') });
    if (!name?.trim() || name.trim() === f.name) return;
    try {
      await renameProjectMediaFile(projectId, f.id, name.trim());
      if (cur) void browse(cur);
    } catch (e) {
      showAlert(errText(e, k('actionError')), { variant: 'error' });
    }
  };

  const removeFiles = async (ids: string[]) => {
    const ok = await showConfirm(k('deleteConfirm', { count: ids.length }), { danger: true, confirmLabel: k('delete') });
    if (!ok) return;
    try {
      const r = await deleteProjectMediaFiles(projectId, ids);
      setSel(new Set());
      showAlert(k('deletedToast', { count: r.deleted }), { variant: 'success' });
      if (cur) void browse(cur);
      void reload();
    } catch (e) {
      showAlert(errText(e, k('actionError')), { variant: 'error' });
    }
  };

  const upload = async (list: File[]) => {
    if (!cur || !canUpload) return;
    const target = cur;
    const ok = list.filter((f) => OK_EXT.test(f.name));
    const bad = list.length - ok.length;
    if (bad) showAlert(k('unsupported', { count: bad }), { variant: 'info' });
    if (!ok.length) return;
    const items: Up[] = ok.map((f, i) => ({ key: `${Date.now()}-${i}-${f.name}`, name: f.name, progress: 0 }));
    setUps((u) => [...items, ...u]);
    let done = 0;
    let failed = 0;
    // по два файла параллельно — видео до 2 ГБ режутся на куски внутри
    let next = 0;
    const worker = async () => {
      while (next < ok.length) {
        const i = next++;
        const it = items[i];
        try {
          await uploadProjectMediaFile(projectId, target, ok[i], (p) => setUps((u) => u.map((x) => (x.key === it.key ? { ...x, progress: p } : x))));
          done++;
          setUps((u) => u.filter((x) => x.key !== it.key));
        } catch (e) {
          failed++;
          setUps((u) => u.map((x) => (x.key === it.key ? { ...x, error: errText(e, k('uploadError')) } : x)));
        }
      }
    };
    await Promise.all([worker(), worker()]);
    if (done) {
      if (cur === target) void browse(target);
      void reload();
      showAlert(k('uploadedToast', { count: done }), { variant: 'success' });
    }
    if (failed) setTimeout(() => setUps((u) => u.filter((x) => !x.error)), 8000);
  };

  const sourceMenu = (f: ProjectMediaFolder, e: React.MouseEvent) => {
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const items: MenuItem[] = [];
    if (st?.canOpenMedia) items.push({ label: k('openInMedia'), icon: MIC.ext, run: () => window.open(`/media?folder=${f.folderId}`, '_blank', 'noopener') });
    items.push({ label: k('downloadZip'), icon: MIC.zip, run: () => void download({ folderIds: [f.folderId] }) });
    if (st?.canLink) {
      items.push(f.mode === 'edit'
        ? { label: k('makeRead'), icon: MIC.eye, run: () => void setMode(f, 'read') }
        : { label: k('makeEdit'), icon: MIC.upload, run: () => void setMode(f, 'edit') });
    }
    if (st?.canEdit) items.push({ label: k('unlink'), icon: MIC.x, danger: true, run: () => void unlink(f) });
    setMenu({ x: Math.max(8, Math.min(window.innerWidth - 230, r.right - 220)), y: r.bottom + 4, items });
  };

  const fileMenu = (f: MediaFile, e: React.MouseEvent) => {
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const items: MenuItem[] = [
      { label: k('open'), icon: MIC.eye, run: () => setLb(files.findIndex((x) => x.id === f.id)) },
      { label: k('download'), icon: MIC.dl, run: () => void download({ fileIds: [f.id] }) },
    ];
    if (canUpload) {
      items.push({ label: k('rename'), icon: MIC.edit, run: () => void renameFile(f) });
      items.push({ label: k('delete'), icon: MIC.trash, danger: true, run: () => void removeFiles([f.id]) });
    }
    setMenu({ x: Math.max(8, Math.min(window.innerWidth - 230, r.right - 220)), y: r.bottom + 4, items });
  };

  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  // ───────── рендер ─────────

  if (stErr && !st) {
    return (
      <div className="mf-scope pm">
        <div className="pm-empty">
          <h4>{k('loadError')}</h4>
          <p>{stErr}</p>
          <button type="button" className="btn" onClick={() => void reload()}>{k('retry')}</button>
        </div>
      </div>
    );
  }

  if (!st) {
    return (
      <div className="mf-scope pm">
        <div className="pm-srcs">{[0, 1].map((i) => <div key={i} className="md-skel" style={{ height: 66 }} />)}</div>
        <div className="mf-files" style={{ marginTop: 14 }}>{Array.from({ length: 6 }, (_, i) => <div key={i} className="md-skel" style={{ aspectRatio: '4/3' }} />)}</div>
      </div>
    );
  }

  const head = (
    <div className="pm-head">
      <div className="pm-head-tx">
        <h3>{k('title')}</h3>
        <p>{k('subtitle')}</p>
      </div>
      {st.canLink && folders.length > 0 && (
        <div className="pm-head-acts">
          <button type="button" className="btn" onClick={() => setPicker(true)}><Ic d={MIC.link} size={13} />{k('linkFolder')}</button>
          <button type="button" className="btn" disabled={busy} onClick={() => void createFolder()}><Ic d={MIC.folderPlus} size={13} />{k('createFolder')}</button>
        </div>
      )}
    </div>
  );

  const overlays = createPortal(
    <div className="mf-scope">
      {lb !== null && lb >= 0 && files[lb] && <MediaLightbox files={files} idx={lb} setIdx={setLb} onDownload={(f) => void download({ fileIds: [f.id] })} />}
      {menu && (
        <div className="mf-menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()} role="menu">
          {menu.items.map((it) => (
            <button key={it.label} type="button" role="menuitem" className={cx(it.danger && 'danger')} onClick={() => { setMenu(null); it.run(); }}>
              <Ic d={it.icon} size={13} />{it.label}
            </button>
          ))}
        </div>
      )}
      {picker && <FolderPicker linked={folders} onClose={() => setPicker(false)} onPick={link} />}
    </div>,
    document.body,
  );

  if (!folders.length) {
    return (
      <div className="mf-scope pm">
        {head}
        <div className="pm-empty">
          <div className="pm-empty-ic"><FolderGlyph n={0} /></div>
          <h4>{k('emptyTitle')}</h4>
          <p>{k('emptyText')}</p>
          {st.canLink ? (
            <div className="pm-empty-acts">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void createFolder()}><Ic d={MIC.folderPlus} size={13} />{k('createFolder')}</button>
              <button type="button" className="btn" onClick={() => setPicker(true)}><Ic d={MIC.link} size={13} />{k('linkExisting')}</button>
            </div>
          ) : (
            <p className="pm-note">{k('noRightsToLink')}</p>
          )}
          {st.canLink && <p className="pm-note">{k('createHint')}</p>}
        </div>
        {overlays}
      </div>
    );
  }

  const totalBytes = (data?.files ?? []).reduce((s, f) => s + f.sizeBytes, 0);

  return (
    <div className="mf-scope pm">
      {head}

      {/* подключённые папки */}
      <div className="pm-srcs">
        {folders.map((f) => (
          <div
            key={f.linkId}
            role="button"
            tabIndex={0}
            className={cx('pm-src', data?.linkId === f.linkId && 'on')}
            onClick={() => setCur(f.folderId)}
            onKeyDown={(e) => { if (e.key === 'Enter') setCur(f.folderId); }}
          >
            <span className="pm-src-ic"><Ic d={MIC.folder} size={16} /></span>
            <span className="pm-src-tx">
              <b title={f.name}>{f.name}</b>
              <small title={[placeLabel(f), ...f.path].join(' / ')}>
                <Ic d={f.place.kind === 'hotel' ? MIC.hotel : f.place.kind === 'collection' ? MIC.layers : MIC.building} size={11} />
                {[placeLabel(f), ...f.path].join(' / ')}
              </small>
            </span>
            <span className="pm-src-meta">
              <span className="mono">{k('filesN', { count: f.filesCount })} · {fmtBytes(f.bytes, lang)}</span>
              {st.canEdit && (
                <span className={cx('md-st', f.mode === 'read' && 'draft')} title={f.mode === 'edit' ? k('modeEditHint') : k('modeReadHint')}>
                  <Ic d={f.mode === 'edit' ? MIC.upload : MIC.eye} size={10} />{f.mode === 'edit' ? k('modeEditShort') : k('modeReadShort')}
                </span>
              )}
            </span>
            <button type="button" className="md-ib" aria-label={k('actions')} onClick={(e) => sourceMenu(f, e)}><Ic d={MIC.dots} size={13} /></button>
          </div>
        ))}
      </div>

      {/* содержимое выбранной папки */}
      <div
        className={cx('pm-card', drag && 'drag')}
        onDragOver={(e) => { if (canUpload && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false); }}
        onDrop={(e) => {
          if (!canUpload) return;
          e.preventDefault();
          setDrag(false);
          void upload(Array.from(e.dataTransfer.files || []));
        }}
      >
        <div className="pm-bar">
          <div className="pm-bar-top">
            <div className="mf-crumbs pm-crumbs">
              {(data?.crumbs ?? []).map((c, i, arr) => (
                <React.Fragment key={c.id}>
                  {i > 0 && <Ic d={MIC.chevR} size={11} />}
                  <span onClick={() => i < arr.length - 1 && setCur(c.id)} className={i === arr.length - 1 ? 'cur' : undefined}>{c.name}</span>
                </React.Fragment>
              ))}
              {!data && active && <span className="cur">{active.name}</span>}
            </div>
            <div className="pm-bar-acts">
              {cur && <button type="button" className="md-ib" title={k('downloadZip')} aria-label={k('downloadZip')} onClick={() => void download({ folderIds: [cur] })}><Ic d={MIC.zip} size={13} /></button>}
              {canUpload && <button type="button" className="btn" onClick={() => void newSubfolder()}><Ic d={MIC.folderPlus} size={13} />{k('newFolder')}</button>}
              {canUpload && <button type="button" className="btn" onClick={() => inp.current?.click()}><Ic d={MIC.upload} size={13} />{k('upload')}</button>}
              <input ref={inp} type="file" multiple accept={ACCEPT} hidden onChange={(e) => { const l = Array.from(e.target.files || []); e.target.value = ''; void upload(l); }} />
            </div>
          </div>
          <div className="pm-bar-filt">
            <div className="md-search pm-search"><Ic d={MIC.search} size={13} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={k('search')} /></div>
            <div className="md-seg" role="tablist" aria-label={k('kind')}>
              {(['all', 'image', 'video', 'pdf'] as Kind[]).map((x) => (
                <button key={x} type="button" className={cx(kind === x && 'on')} onClick={() => setKind(x)}>
                  {k(`kinds.${x}`)}{x !== 'all' && kindCount[x] > 0 && <span className="pm-n">{kindCount[x]}</span>}
                </button>
              ))}
            </div>
            <div className="md-seg" aria-label={k('view')}>
              <button type="button" className={cx(view === 'grid' && 'on')} onClick={() => setView('grid')} aria-label={k('viewGrid')}><Ic d={MIC.grid} size={13} /></button>
              <button type="button" className={cx(view === 'list' && 'on')} onClick={() => setView('list')} aria-label={k('viewList')}><Ic d={MIC.list} size={13} /></button>
            </div>
          </div>
        </div>

        <div className="pm-meta">
          <span>{k('filesN', { count: data?.files.length ?? 0 })}</span>
          <span>{fmtBytes(totalBytes, lang)}</span>
          {!!data?.folders.length && <span>{k('foldersN', { count: data.folders.length })}</span>}
          {data && !canUpload && <span className="pm-ro"><Ic d={MIC.lock} size={11} />{data.mode === 'read' ? k('readOnlyFolder') : k('readOnlyProject')}</span>}
        </div>

        <div className="pm-body">
          {browseErr && <div className="pm-err">{browseErr}</div>}
          {loading && !data ? (
            <div className="mf-files">{Array.from({ length: 8 }, (_, i) => <div key={i} className="md-skel" style={{ aspectRatio: '4/3' }} />)}</div>
          ) : data ? (
            <>
              {subFolders.length > 0 && (view === 'grid' ? (
                <div className="mf-folders">
                  {subFolders.map((f) => (
                    <div key={f.id} className="mf-fold" onClick={() => setCur(f.id)}>
                      <FolderGlyph n={f.filesCount} />
                      <div className="nm">{f.name}</div>
                      <div className="dt">{fmtBytes(f.bytes, lang)}</div>
                    </div>
                  ))}
                </div>
              ) : null)}

              {view === 'grid' ? (
                (files.length > 0 || ups.length > 0) && (
                  <div className={cx('mf-files', sel.size > 0 && 'selecting')}>
                    {ups.map((u) => (
                      <div key={u.key} className={cx('mf-file', 'up', u.error && 'err')} title={u.error || undefined}>
                        <div className="mf-th"><span className="ext">{(u.name.split('.').pop() || '').toUpperCase()}</span><div className="prog"><i style={{ width: `${Math.round(u.progress * 100)}%` }} /></div></div>
                        <div className="nm">{u.name}</div>
                        <div className="mt"><span>{u.error ? k('uploadFailed') : `${Math.round(u.progress * 100)}%`}</span></div>
                      </div>
                    ))}
                    {files.map((f, i) => (
                      <div key={f.id} className={cx('mf-file', sel.has(f.id) && 'sel')} onClick={() => (sel.size ? toggle(f.id) : setLb(i))}>
                        <Thumb f={f} />
                        <button type="button" className={cx('mf-ck', sel.has(f.id) && 'on')} aria-label={k('select')} onClick={(e) => { e.stopPropagation(); toggle(f.id); }}>
                          <Ic d={MIC.check} size={11} sw={2.2} />
                        </button>
                        <button type="button" className="md-ib pm-fdots" aria-label={k('actions')} onClick={(e) => fileMenu(f, e)}><Ic d={MIC.dots} size={12} /></button>
                        <div className="nm" title={f.name}>{f.name}</div>
                        <div className="mt"><span>{fmtBytes(f.sizeBytes, lang)}</span><span>{dims(f)}</span></div>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                (subFolders.length > 0 || files.length > 0) && (
                  <div className="pm-tbl-wrap">
                    <table className="md-tbl mf-tbl">
                      <thead>
                        <tr>
                          <th style={{ width: 34 }} />
                          <th>{k('colName')}</th>
                          <th>{k('colSize')}</th>
                          <th className="pm-hide-sm">{k('colDims')}</th>
                          <th className="pm-hide-sm">{k('colAdded')}</th>
                          <th style={{ width: 40 }} />
                        </tr>
                      </thead>
                      <tbody>
                        {subFolders.map((f) => (
                          <tr key={f.id} onClick={() => setCur(f.id)}>
                            <td><span className="mf-fico"><Ic d={MIC.folder} size={15} /></span></td>
                            <td><div className="fn">{f.name}</div><div className="mf-sub">{k('filesN', { count: f.filesCount })}</div></td>
                            <td className="num">{fmtBytes(f.bytes, lang)}</td>
                            <td className="pm-hide-sm" />
                            <td className="num pm-hide-sm">{fmtDate(f.createdAt, lang)}</td>
                            <td />
                          </tr>
                        ))}
                        {files.map((f, i) => (
                          <tr key={f.id} className={cx(sel.has(f.id) && 'sel')} onClick={() => setLb(i)}>
                            <td onClick={(e) => { e.stopPropagation(); toggle(f.id); }}>
                              <div className="mf-mini"><Thumb f={f} /></div>
                            </td>
                            <td><div className="fn" title={f.name}>{f.name}</div><div className="mf-sub">{(f.ext || f.kind).toUpperCase()}</div></td>
                            <td className="num">{fmtBytes(f.sizeBytes, lang)}</td>
                            <td className="num pm-hide-sm">{dims(f)}</td>
                            <td className="num pm-hide-sm">{fmtDate(f.createdAt, lang)}</td>
                            <td><button type="button" className="md-ib" aria-label={k('actions')} onClick={(e) => fileMenu(f, e)}><Ic d={MIC.dots} size={12} /></button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              )}

              {!files.length && !subFolders.length && !ups.length && (
                q || kind !== 'all' ? (
                  <div className="pm-none">{k('nothingFound')}</div>
                ) : canUpload ? (
                  <div className="mf-drop" onClick={() => inp.current?.click()}>
                    <Ic d={MIC.upload} size={18} />
                    <div><b>{k('dropTitle')}</b> {k('dropText')}</div>
                  </div>
                ) : (
                  <div className="pm-none">{k('emptyFolder')}</div>
                )
              )}
              {canUpload && (files.length > 0 || subFolders.length > 0) && <div className="pm-drophint"><Ic d={MIC.upload} size={12} />{k('dropHint')}</div>}
            </>
          ) : null}
        </div>

        {drag && <div className="pm-dropov"><Ic d={MIC.upload} size={22} /><b>{k('dropHere')}</b><span>{data?.crumbs[data.crumbs.length - 1]?.name}</span></div>}

        {sel.size > 0 && (
          <div className="mf-selbar">
            <span><b>{sel.size}</b> {k('selected')}</span>
            <button type="button" className="btn btn-sm" onClick={() => setSel(new Set())}><Ic d={MIC.x} size={12} />{k('clear')}</button>
            <button type="button" className="btn btn-sm" onClick={() => setSel(new Set(files.map((f) => f.id)))}>{k('selectAll')}</button>
            <span style={{ flex: 1 }} />
            {canUpload && <button type="button" className="btn btn-sm" onClick={() => void removeFiles([...sel])}><Ic d={MIC.trash} size={12} />{k('delete')}</button>}
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void download({ fileIds: [...sel] })}><Ic d={MIC.dl} size={12} />{k('download')}</button>
          </div>
        )}
      </div>
      {overlays}
    </div>
  );
};

// ───────── выбор папки из медиатеки ─────────

const FolderPicker: React.FC<{
  linked: ProjectMediaFolder[];
  onClose: () => void;
  onPick: (folderId: string, mode: ProjectMediaMode) => Promise<void>;
}> = ({ linked, onClose, onPick }) => {
  const { t, i18n } = useTranslation();
  const lang = (i18n.language || 'ru').slice(0, 2);
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.projects.media.${key}`, o) as string;
  const [ov, setOv] = useState<MediaOverview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const [mode, setMode] = useState<ProjectMediaMode>('edit');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  useEffect(() => {
    fetchMediaOverview().then(setOv).catch((e) => setErr(e?.status === 403 ? k('noMediaAccess') : errText(e, k('loadError'))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  const byId = useMemo(() => new Map((ov?.folders ?? []).map((f) => [f.id, f])), [ov]);
  const kids = useMemo(() => {
    const m = new Map<string | null, MediaFolder[]>();
    for (const f of ov?.folders ?? []) {
      const p = f.parentId && byId.has(f.parentId) ? f.parentId : null;
      if (!m.has(p)) m.set(p, []);
      m.get(p)!.push(f);
    }
    for (const l of m.values()) l.sort((a, b) => a.name.localeCompare(b.name, lang, { numeric: true }));
    return m;
  }, [ov, byId, lang]);
  const deep = useCallback((id: string): number => (byId.get(id)?.filesCount ?? 0) + (kids.get(id) ?? []).reduce((s, c) => s + deep(c.id), 0), [byId, kids]);
  const chain = useCallback((id: string): MediaFolder[] => {
    const out: MediaFolder[] = [];
    let c = byId.get(id);
    while (c) { out.unshift(c); c = c.parentId ? byId.get(c.parentId) : undefined; }
    return out;
  }, [byId]);
  const linkedIds = useMemo(() => new Set(linked.map((l) => l.folderId)), [linked]);
  /** уже в проекте: сама папка или её родитель подключены */
  const inProject = useCallback((id: string) => chain(id).some((c) => linkedIds.has(c.id)), [chain, linkedIds]);

  const roots = useMemo(() => {
    if (!ov) return [];
    const tops = kids.get(null) ?? [];
    const groups: Array<{ key: string; icon: React.ReactNode; label: string; list: MediaFolder[] }> = [
      ...ov.collections.map((c) => ({ key: `c:${c.id}`, icon: MIC.layers, label: c.name, list: tops.filter((f) => !f.hotelId && f.collectionId === c.id) })),
      ...ov.hotels.map((h) => ({ key: h.id, icon: MIC.hotel, label: h.name, list: tops.filter((f) => f.hotelId === h.id) })),
      { key: 'none', icon: MIC.building, label: k('placeNone'), list: tops.filter((f) => !f.hotelId && !f.collectionId) },
    ];
    return groups.filter((g) => g.list.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ov, kids]);

  const matches = useMemo(() => {
    const qq = q.trim().toLowerCase();
    if (!qq || !ov) return null;
    return ov.folders.filter((f) => f.name.toLowerCase().includes(qq)).slice(0, 80);
  }, [q, ov]);

  const placeOf = (f: MediaFolder) => {
    if (!ov) return '';
    const top = chain(f.id)[0] ?? f;
    if (top.hotelId) return ov.hotels.find((h) => h.id === top.hotelId)?.name ?? '';
    if (top.collectionId) return ov.collections.find((c) => c.id === top.collectionId)?.name ?? '';
    return k('placeNone');
  };

  const Row: React.FC<{ f: MediaFolder; depth: number; showPath?: boolean }> = ({ f, depth, showPath }) => {
    const ch = kids.get(f.id) ?? [];
    const isOpen = open.has(f.id);
    const taken = inProject(f.id);
    return (
      <>
        <div
          className={cx('pm-pk-row', pick === f.id && 'on', taken && 'taken')}
          style={{ paddingLeft: 10 + depth * 18 }}
          onClick={() => !taken && setPick(f.id)}
          onDoubleClick={() => !taken && ch.length && setOpen((s) => { const n = new Set(s); if (n.has(f.id)) n.delete(f.id); else n.add(f.id); return n; })}
        >
          {!showPath && ch.length > 0 ? (
            <button type="button" className={cx('pm-pk-tg', isOpen && 'open')} aria-label={k('expand')} onClick={(e) => { e.stopPropagation(); setOpen((s) => { const n = new Set(s); if (n.has(f.id)) n.delete(f.id); else n.add(f.id); return n; }); }}>
              <Ic d={MIC.chevR} size={11} />
            </button>
          ) : <span className="pm-pk-tg sp" />}
          <Ic d={MIC.folder} size={14} />
          <span className="pm-pk-nm">
            {f.name}
            {showPath && <small>{[placeOf(f), ...chain(f.id).slice(0, -1).map((c) => c.name)].join(' / ')}</small>}
          </span>
          {taken ? <em className="pm-pk-taken">{k('alreadyInProject')}</em> : <em>{k('filesN', { count: deep(f.id) })}</em>}
          {!!f.projects && !taken && <span className="md-st draft" title={k('inOtherProjects', { count: f.projects })}><Ic d={MIC.layers} size={10} />{f.projects}</span>}
        </div>
        {!showPath && isOpen && ch.map((c) => <Row key={c.id} f={c} depth={depth + 1} />)}
      </>
    );
  };

  const submit = async () => {
    if (!pick) return;
    setSaving(true);
    setSaveErr(null);
    try {
      await onPick(pick, mode);
    } catch (e) {
      setSaveErr(errText(e, k('actionError')));
    } finally {
      setSaving(false);
    }
  };

  const picked = pick ? byId.get(pick) : null;

  return (
    <div className="lv-backdrop pm-pk-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="lv-dialog pm-pk" role="dialog" aria-modal="true" aria-label={k('pickTitle')}>
        <div className="pm-pk-head">
          <div>
            <h3>{k('pickTitle')}</h3>
            <p>{k('pickSub')}</p>
          </div>
          <button type="button" className="md-ib" onClick={onClose} aria-label={k('close')}><Ic d={MIC.x} size={12} /></button>
        </div>
        <div className="pm-pk-search">
          <div className="md-search"><Ic d={MIC.search} size={13} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={k('findFolder')} /></div>
        </div>
        <div className="pm-pk-list">
          {err ? <div className="pm-err">{err}</div> : !ov ? (
            Array.from({ length: 6 }, (_, i) => <div key={i} className="md-skel" style={{ height: 30, margin: '6px 0' }} />)
          ) : matches ? (
            matches.length ? matches.map((f) => <Row key={f.id} f={f} depth={0} showPath />) : <div className="pm-none">{k('nothingFound')}</div>
          ) : roots.length ? (
            roots.map((g) => (
              <div key={g.key} className="pm-pk-grp">
                <div className="pm-pk-gh"><Ic d={g.icon} size={12} />{g.label}</div>
                {g.list.map((f) => <Row key={f.id} f={f} depth={0} />)}
              </div>
            ))
          ) : (
            <div className="pm-none">{k('mediaEmpty')}</div>
          )}
        </div>
        <div className="pm-pk-foot">
          <div className="pm-pk-mode">
            <div className="md-seg">
              <button type="button" className={cx(mode === 'edit' && 'on')} onClick={() => setMode('edit')}><Ic d={MIC.upload} size={12} />{k('modeEdit')}</button>
              <button type="button" className={cx(mode === 'read' && 'on')} onClick={() => setMode('read')}><Ic d={MIC.eye} size={12} />{k('modeRead')}</button>
            </div>
            <small>{mode === 'edit' ? k('modeEditHint') : k('modeReadHint')}</small>
          </div>
          {saveErr && <div className="pm-err">{saveErr}</div>}
          <div className="pm-pk-btns">
            <span className="pm-pk-sel">{picked ? <><Ic d={MIC.folder} size={12} />{picked.name}</> : k('pickHint')}</span>
            <button type="button" className="btn" onClick={onClose}>{k('cancel')}</button>
            <button type="button" className="btn btn-primary" disabled={!pick || saving} onClick={() => void submit()}>{saving ? k('linking') : k('link')}</button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProjectMediaPanel;
