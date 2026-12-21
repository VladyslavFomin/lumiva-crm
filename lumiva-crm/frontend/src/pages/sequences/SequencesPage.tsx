// src/pages/sequences/SequencesPage.tsx — список цепочек касаний и очередь ручных шагов
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MainLayout } from '../../layout/MainLayout';
import { PageHero } from '../../components/ui';
import { useAlertModal } from '../../contexts/AlertModalContext';
import {
  completeSequenceTask,
  deleteSequence,
  duplicateSequence,
  fetchSequenceTasks,
  fetchSequences,
  updateSequence,
  type Sequence,
  type SequenceTask,
} from '../../api/sequences';
import { SEQUENCE_TEMPLATES, errorMessage, fmtDateTime, stepTypeLabel } from './sequenceShared';
import { StepIcon } from './sequenceComponents';
import './sequences.css';

type Tab = 'sequences' | 'tasks';

export const SequencesPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { showAlert, showConfirm } = useAlertModal();
  const tab: Tab = params.get('tab') === 'tasks' ? 'tasks' : 'sequences';

  const [items, setItems] = useState<Sequence[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<SequenceTask[] | null>(null);
  const [mine, setMine] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(() => {
    setError(null);
    fetchSequences()
      .then(setItems)
      .catch((e) => setError(errorMessage(e) || t('crm.sequences.errors.load')));
  }, [t]);

  const loadTasks = useCallback(() => {
    fetchSequenceTasks(mine)
      .then(setTasks)
      .catch(() => setTasks([]));
  }, [mine]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadTasks(); }, [loadTasks]);

  const totals = useMemo(() => {
    const list = items || [];
    const sum = (k: keyof NonNullable<Sequence['counts']>) => list.reduce((a, s) => a + (s.counts?.[k] || 0), 0);
    const total = sum('total');
    const replied = sum('replied');
    return {
      activeSeq: list.filter((s) => s.isActive).length,
      inProgress: sum('active') + sum('waiting_task') + sum('paused'),
      replied,
      rate: total ? Math.round((replied / total) * 1000) / 10 : 0,
    };
  }, [items]);

  const setTab = (next: Tab) => {
    const p = new URLSearchParams(params);
    if (next === 'tasks') p.set('tab', 'tasks');
    else p.delete('tab');
    setParams(p, { replace: true });
  };

  const toggleActive = async (s: Sequence) => {
    setBusy(s.id);
    try {
      const upd = await updateSequence(s.id, { isActive: !s.isActive });
      setItems((prev) => (prev || []).map((x) => (x.id === s.id ? { ...x, isActive: upd.isActive } : x)));
    } catch (e) {
      showAlert(errorMessage(e) || t('crm.sequences.errors.save'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const onDuplicate = async (s: Sequence) => {
    try {
      const copy = await duplicateSequence(s.id);
      navigate(`/automations/sequences/${copy.id}`);
    } catch (e) {
      showAlert(errorMessage(e) || t('crm.sequences.errors.save'), { variant: 'error' });
    }
  };

  const onDelete = async (s: Sequence) => {
    const live = (s.counts?.active || 0) + (s.counts?.waiting_task || 0) + (s.counts?.paused || 0);
    const ok = await showConfirm(
      live ? t('crm.sequences.list.deleteConfirmLive', { count: live }) : t('crm.sequences.list.deleteConfirm'),
      { title: t('crm.sequences.list.deleteTitle'), confirmLabel: t('crm.sequences.actions.delete'), cancelLabel: t('crm.sequences.actions.cancel'), danger: true },
    );
    if (!ok) return;
    try {
      await deleteSequence(s.id);
      setItems((prev) => (prev || []).filter((x) => x.id !== s.id));
      showAlert(t('crm.sequences.list.deleted'), { variant: 'success' });
    } catch (e) {
      showAlert(errorMessage(e) || t('crm.sequences.errors.save'), { variant: 'error' });
    }
  };

  const finishTask = async (task: SequenceTask, outcome: 'done' | 'skipped') => {
    setBusy(task.id);
    try {
      await completeSequenceTask(task.id, outcome, outcome === 'done' ? note : undefined);
      setTasks((prev) => (prev || []).filter((x) => x.id !== task.id));
      setNoteFor(null);
      setNote('');
      showAlert(outcome === 'done' ? t('crm.sequences.tasks.doneToast') : t('crm.sequences.tasks.skippedToast'), { variant: 'success' });
    } catch (e) {
      showAlert(errorMessage(e) || t('crm.sequences.errors.save'), { variant: 'error' });
      loadTasks();
    } finally {
      setBusy(null);
    }
  };

  const templates = (
    <div className="sq-tpls">
      {SEQUENCE_TEMPLATES.map((id) => (
        <button key={id} type="button" className="sq-tpl" onClick={() => navigate(`/automations/sequences/new?template=${id}`)}>
          <span className="k">{t(`crm.sequences.templates.${id}.kicker`)}</span>
          <span className="t">{t(`crm.sequences.templates.${id}.name`)}</span>
          <span className="dsc">{t(`crm.sequences.templates.${id}.desc`)}</span>
        </button>
      ))}
    </div>
  );

  return (
    <MainLayout>
      <div className="sq">
        <PageHero
          kicker={<><Link to="/automations" style={{ color: 'inherit', textDecoration: 'none' }}>{t('crm.sequences.kickerParent')}</Link> · {t('crm.sequences.kicker')}</>}
          title={t('crm.sequences.title')}
          subtitle={t('crm.sequences.subtitle')}
          actions={
            <button type="button" className="btn-primary" onClick={() => navigate('/automations/sequences/new')}>
              + {t('crm.sequences.actions.create')}
            </button>
          }
        />

        <div className="sq-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'sequences'} className={tab === 'sequences' ? 'on' : ''} onClick={() => setTab('sequences')}>
            {t('crm.sequences.tabs.sequences')} <span className="n">{items?.length ?? ''}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'tasks'} className={tab === 'tasks' ? 'on' : ''} onClick={() => setTab('tasks')}>
            {t('crm.sequences.tabs.tasks')} <span className="n">{tasks?.length ?? ''}</span>
          </button>
        </div>

        {tab === 'sequences' && (
          <>
            <div className="sq-kpis">
              <div className="sq-kpi"><div className="l">{t('crm.sequences.kpi.activeSequences')}</div><div className="v">{items ? totals.activeSeq : '—'}</div></div>
              <div className="sq-kpi"><div className="l">{t('crm.sequences.kpi.inProgress')}</div><div className="v">{items ? totals.inProgress : '—'}</div><div className="d">{t('crm.sequences.kpi.inProgressHint')}</div></div>
              <div className="sq-kpi"><div className="l">{t('crm.sequences.kpi.replied')}</div><div className="v">{items ? totals.replied : '—'}</div><div className="d">{items ? t('crm.sequences.kpi.replyRate', { rate: totals.rate }) : ''}</div></div>
              <div className="sq-kpi"><div className="l">{t('crm.sequences.kpi.tasks')}</div><div className="v">{tasks ? tasks.length : '—'}</div><div className="d">{mine ? t('crm.sequences.kpi.tasksMine') : t('crm.sequences.kpi.tasksAll')}</div></div>
            </div>

            {error && (
              <div className="sq-empty">
                <h3>{t('crm.sequences.errors.load')}</h3>
                <p>{error}</p>
                <button type="button" className="btn-secondary" onClick={load}>{t('crm.sequences.actions.retry')}</button>
              </div>
            )}

            {!error && items === null && <div className="sq-empty"><p>{t('crm.sequences.loading')}</p></div>}

            {!error && items && items.length === 0 && (
              <div className="sq-empty">
                <h3>{t('crm.sequences.empty.title')}</h3>
                <p>{t('crm.sequences.empty.text')}</p>
                {templates}
                <div style={{ marginTop: 16 }}>
                  <button type="button" className="btn-secondary" onClick={() => navigate('/automations/sequences/new')}>
                    {t('crm.sequences.empty.fromScratch')}
                  </button>
                </div>
              </div>
            )}

            {!error && items && items.length > 0 && (
              <>
                <div className="sq-table-wrap">
                  <table className="sq-table">
                    <thead>
                      <tr>
                        <th>{t('crm.sequences.list.colName')}</th>
                        <th>{t('crm.sequences.list.colSteps')}</th>
                        <th className="num">{t('crm.sequences.list.colInProgress')}</th>
                        <th className="num">{t('crm.sequences.list.colReplied')}</th>
                        <th className="num">{t('crm.sequences.list.colCompleted')}</th>
                        <th>{t('crm.sequences.list.colStatus')}</th>
                        <th aria-label={t('crm.sequences.list.colActions')} />
                      </tr>
                    </thead>
                    <tbody className="lv-stagger">
                      {items.map((s) => {
                        const c = s.counts;
                        const inProgress = (c?.active || 0) + (c?.waiting_task || 0) + (c?.paused || 0);
                        const rate = c?.total ? Math.round((c.replied / c.total) * 100) : 0;
                        return (
                          <tr key={s.id} className={`click${s.isActive ? '' : ' off'}`} onClick={() => navigate(`/automations/sequences/${s.id}`)}>
                            <td>
                              <div className="sq-name">{s.name}</div>
                              {s.description && <div className="sq-sub">{s.description}</div>}
                            </td>
                            <td>
                              <div className="sq-chain" title={s.steps.map((st) => stepTypeLabel(st.type, t)).join(' → ')}>
                                {s.steps.slice(0, 8).map((st, i) => (
                                  <React.Fragment key={st.id}>
                                    {i > 0 && <b />}
                                    <i><StepIcon type={st.type} size={12} /></i>
                                  </React.Fragment>
                                ))}
                                {s.steps.length > 8 && <span className="mono mut" style={{ fontSize: 10.5, marginLeft: 6 }}>+{s.steps.length - 8}</span>}
                                {s.steps.length === 0 && <span className="mut" style={{ fontSize: 11.5 }}>{t('crm.sequences.list.noSteps')}</span>}
                              </div>
                            </td>
                            <td className="num">{inProgress}</td>
                            <td className="num">{c?.replied || 0}{c?.total ? <span className="mut"> · {rate}%</span> : null}</td>
                            <td className="num">{c?.completed || 0}</td>
                            <td>
                              <span className={`sq-badge${s.isActive ? ' s-replied' : ''}`}>
                                {s.isActive ? t('crm.sequences.status.on') : t('crm.sequences.status.off')}
                              </span>
                            </td>
                            <td onClick={(e) => e.stopPropagation()} style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                              <button type="button" className="btn-ghost" disabled={busy === s.id} onClick={() => toggleActive(s)}>
                                {s.isActive ? t('crm.sequences.actions.pauseSequence') : t('crm.sequences.actions.activate')}
                              </button>
                              <button type="button" className="btn-ghost" onClick={() => onDuplicate(s)}>{t('crm.sequences.actions.duplicate')}</button>
                              <button type="button" className="btn-ghost" style={{ color: '#9a1f31' }} onClick={() => onDelete(s)}>{t('crm.sequences.actions.delete')}</button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="sq-section-h"><h3>{t('crm.sequences.empty.templatesTitle')}</h3></div>
                {templates}
              </>
            )}
          </>
        )}

        {tab === 'tasks' && (
          <>
            <div className="sq-chips">
              <button type="button" className={`sq-chip${mine ? ' on' : ''}`} onClick={() => setMine(true)}>{t('crm.sequences.tasks.mine')}</button>
              <button type="button" className={`sq-chip${!mine ? ' on' : ''}`} onClick={() => setMine(false)}>{t('crm.sequences.tasks.all')}</button>
            </div>
            {tasks === null && <div className="sq-empty"><p>{t('crm.sequences.loading')}</p></div>}
            {tasks && tasks.length === 0 && (
              <div className="sq-empty">
                <h3>{t('crm.sequences.tasks.emptyTitle')}</h3>
                <p>{t('crm.sequences.tasks.emptyText')}</p>
              </div>
            )}
            {tasks && tasks.length > 0 && (
              <div className="sq-tasks lv-stagger">
                {tasks.map((task) => {
                  const c = task.step?.config || {};
                  const leadName = task.lead.name || task.lead.email || task.lead.phone || t('crm.sequences.leadFallback');
                  return (
                    <div key={task.id} className="sq-task">
                      <div style={{ minWidth: 0 }}>
                        <div className="k">
                          {task.sequence.name} · {t('crm.sequences.stepOf', { n: task.stepIndex + 1, total: task.stepsTotal })} · {fmtDateTime(task.openedAt, i18n.language)}
                        </div>
                        <div className="t">{String(c.title || t('crm.sequences.editor.defaultTaskTitle'))}</div>
                        <div className="who">
                          <Link to={`/leads/${task.lead.id}`}>{leadName}</Link>
                          {task.lead.phone && <a href={`tel:${task.lead.phone.replace(/[^\d+]/g, '')}`}>{task.lead.phone}</a>}
                          {task.lead.email && <span>{task.lead.email}</span>}
                          {task.lead.assignedTo && <span className="mut">{task.lead.assignedTo}</span>}
                        </div>
                        {String(c.note || '').trim() && <div className="note">{c.note}</div>}
                        {noteFor === task.id && (
                          <textarea
                            className="sq-textarea"
                            style={{ minHeight: 70 }}
                            autoFocus
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder={t('crm.sequences.tasks.notePlaceholder')}
                          />
                        )}
                      </div>
                      <div className="acts">
                        {noteFor === task.id ? (
                          <>
                            <button type="button" className="btn-secondary" onClick={() => { setNoteFor(null); setNote(''); }}>{t('crm.sequences.actions.cancel')}</button>
                            <button type="button" className="btn-primary" disabled={busy === task.id} onClick={() => finishTask(task, 'done')}>{t('crm.sequences.tasks.saveDone')}</button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="btn-ghost" disabled={busy === task.id} onClick={() => finishTask(task, 'skipped')}>{t('crm.sequences.tasks.skip')}</button>
                            <button type="button" className="btn-secondary" disabled={busy === task.id} onClick={() => { setNoteFor(task.id); setNote(''); }}>{t('crm.sequences.tasks.done')}</button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </MainLayout>
  );
};

export default SequencesPage;
