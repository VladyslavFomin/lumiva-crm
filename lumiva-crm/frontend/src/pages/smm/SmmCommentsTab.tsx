/**
 * Комментарии под постами (Instagram, Facebook): ИИ помечает тон и готовит ответ на языке автора,
 * человек правит и отправляет одной кнопкой. Сбор — каждые 15 минут (content-comments.service.ts).
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { contentApi, type CommentsList, type ContentComment } from '../../api/content';
import { Ic, Net, Seg, sx, Thumb, useToast } from './smmAura';
import { useAlertModal } from '../../contexts/AlertModalContext';

type Filter = 'new' | 'neg' | 'all';

export function SmmCommentsTab({ locale, onOpen, onTab, onCounts }: { locale: string; onOpen: (id: string) => void; onTab: (t: 'channels') => void; onCounts?: (n: number) => void }) {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.smm2.comments.${key}`, o) as string;
  const toast = useToast();
  const { showAlert } = useAlertModal();
  const [filter, setFilter] = useState<Filter>('new');
  const [data, setData] = useState<CommentsList | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const load = (f = filter) =>
    contentApi
      .comments(f)
      .then((r) => {
        setData(r);
        onCounts?.(r.counts.new);
      })
      .catch(() => setData({ items: [], counts: { new: 0, neg: 0 }, error: null, checkedAt: null }));
  useEffect(() => {
    void load(filter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  const sync = async () => {
    setBusy('sync');
    try {
      const r = await contentApi.syncComments();
      toast(r.added ? k('synced', { count: r.added }) : k('syncedNone'));
      await load();
    } catch (e: any) {
      showAlert(e?.message || k('error'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };
  const send = async (c: ContentComment) => {
    const text = (drafts[c.id] ?? c.aiReply ?? '').trim();
    if (!text) return;
    setBusy(c.id);
    try {
      await contentApi.replyComment(c.id, text);
      toast(k('sent'));
      await load();
    } catch (e: any) {
      showAlert(e?.message || k('error'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };
  const done = async (c: ContentComment) => {
    setBusy(c.id);
    try {
      await contentApi.commentStatus(c.id, 'done');
      await load();
    } finally {
      setBusy(null);
    }
  };

  const items = data?.items || [];
  const permission = data?.error === 'PERMISSION';

  return (
    <div className="sa-view" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="sa-an-top">
        <Seg
          items={[
            ['new', `${k('fNew')}${data?.counts.new ? ` · ${data.counts.new}` : ''}`],
            ['neg', `${k('fNeg')}${data?.counts.neg ? ` · ${data.counts.neg}` : ''}`],
            ['all', k('fAll')],
          ]}
          value={filter}
          onChange={setFilter}
        />
        <button type="button" className="sa-pill sm" disabled={!!busy} onClick={() => void sync()}>
          <Ic n="refresh" s={14} />
          {busy === 'sync' ? k('syncing') : k('sync')}
        </button>
        <span className="sa-hint">{data?.checkedAt ? k('checked', { at: new Date(data.checkedAt).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }) : k('auto')}</span>
      </div>

      {data?.error ? (
        <div className="sa-note">
          <b>{permission ? k('permTitle') : k('errTitle')}</b> {permission ? k('permText') : data.error}
          {permission ? (
            <button type="button" className="sa-lnk" onClick={() => onTab('channels')}>
              {k('toChannels')} <Ic n="arrow" s={14} />
            </button>
          ) : null}
        </div>
      ) : null}

      {data && !items.length ? (
        <div className="sa-empty sa-panel">
          <b>{filter === 'all' ? k('emptyAll') : k('emptyNew')}</b>
          {k('emptyText')}
        </div>
      ) : null}

      <div className="sa-cm">
        {items.map((c, i) => {
          const draft = drafts[c.id] ?? c.aiReply ?? '';
          return (
            <article key={c.id} className={sx('sa-cm-it', c.sentiment === 'neg' && c.status === 'new' && 'neg')} style={{ ['--i' as any]: Math.min(i, 20) }}>
              <button type="button" className="sa-cm-post" onClick={() => c.postId && onOpen(c.postId)}>
                <Thumb media={c.thumb ? { url: c.thumb, kind: /\.(mp4|mov|webm)$/i.test(c.thumb) ? 'video' : 'image' } : null} seed={c.postId || c.id} cls="im" />
                <span>
                  <b>{c.postTitle || '—'}</b>
                  <small>
                    <Net k={c.network} s={16} lt /> {c.channelName}
                  </small>
                </span>
              </button>
              <div className="sa-cm-b">
                <div className="h">
                  <b>{c.author || k('someone')}</b>
                  {c.sentiment ? <span className={sx('sa-st', c.sentiment === 'neg' ? 'err' : c.sentiment === 'pos' ? 'ok' : '')}>{k(`s.${c.sentiment}`)}</span> : null}
                  {c.isReply ? <span className="sa-hint">{k('inThread')}</span> : null}
                  <span className="sa-hint tm">{c.commentedAt ? new Date(c.commentedAt).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}</span>
                </div>
                <p className="tx">{c.text}</p>
                {c.status === 'replied' ? (
                  <p className="rp">
                    <Ic n="send" s={13} /> {c.replyText} <span className="sa-hint">· {c.repliedBy}</span>
                  </p>
                ) : c.status === 'done' ? (
                  <p className="sa-hint">{k('closed')}</p>
                ) : (
                  <>
                    <textarea className="sa-in sa-cm-ta" rows={2} value={draft} placeholder={k('replyPh')} onChange={(e) => setDrafts((d) => ({ ...d, [c.id]: e.target.value }))} />
                    {c.aiReply && draft === c.aiReply ? <span className="sa-hint">{k('aiDraft')}</span> : null}
                    {c.error ? <span className="sa-hint sa-warn-t">{c.error === 'PERMISSION' ? k('permText') : c.error}</span> : null}
                    <div className="a">
                      <button type="button" className="sa-pill sm dark" disabled={!!busy || !draft.trim()} onClick={() => void send(c)}>
                        <Ic n="send" s={14} />
                        {busy === c.id ? k('sending') : k('reply')}
                      </button>
                      <button type="button" className="sa-pill sm" disabled={!!busy} onClick={() => void done(c)}>
                        {k('noReply')}
                      </button>
                      {c.postUrl ? (
                        <a className="sa-lnk" href={c.postUrl} target="_blank" rel="noreferrer">
                          {k('openPost')} <Ic n="ext" s={13} />
                        </a>
                      ) : null}
                    </div>
                  </>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
