// src/components/sequences/LeadSequencesCard.tsx — цепочки касаний в карточке лида
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAlertModal } from '../../contexts/AlertModalContext';
import {
  completeSequenceTask,
  enrollLeads,
  fetchLeadSequences,
  fetchSequences,
  pauseEnrollment,
  resumeEnrollment,
  stopEnrollment,
  type Sequence,
  type SequenceEnrollment,
} from '../../api/sequences';
import { EnrollmentHistory } from '../../pages/sequences/sequenceComponents';
import {
  errorMessage,
  enrollmentStatusLabel,
  fmtDateTime,
  stepTypeLabel,
  stopReasonLabel,
} from '../../pages/sequences/sequenceShared';
import '../../pages/sequences/sequences.css';

const LIVE = new Set(['active', 'waiting_task', 'paused']);

export const LeadSequencesCard: React.FC<{ leadId: string }> = ({ leadId }) => {
  const { t, i18n } = useTranslation();
  const { showAlert } = useAlertModal();
  const [rows, setRows] = useState<SequenceEnrollment[] | null>(null);
  const [sequences, setSequences] = useState<Sequence[]>([]);
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(() => {
    fetchLeadSequences(leadId)
      .then(setRows)
      .catch((e) => {
        if (e?.status === 403) setForbidden(true);
        setRows([]);
      });
  }, [leadId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    fetchSequences().then((all) => setSequences(all.filter((s) => s.isActive && s.steps.length))).catch(() => setSequences([]));
  }, []);

  if (forbidden) return null; // нет права на автоматизации — блок не показываем

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    try {
      await fn();
      if (ok) showAlert(ok, { variant: 'success' });
      load();
    } catch (e) {
      showAlert(errorMessage(e) || t('crm.sequences.errors.save'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const enroll = () =>
    run('enroll', async () => {
      const r = await enrollLeads(pick, [leadId]);
      if (!r.enrolled && r.skipped[0]) throw new Error(t(`crm.sequences.enroll.reasons.${r.skipped[0].reason}`));
      setPick('');
    }, t('crm.sequences.lead.enrolled'));

  const live = (rows || []).filter((r) => LIVE.has(r.status));
  const past = (rows || []).filter((r) => !LIVE.has(r.status));
  const liveIds = new Set(live.map((r) => r.sequenceId));
  const available = sequences.filter((s) => !liveIds.has(s.id));

  const item = (e: SequenceEnrollment) => {
    const steps = e.sequence?.steps || [];
    const step = steps[e.currentStep];
    const done = LIVE.has(e.status) ? e.currentStep : steps.length;
    return (
      <div key={e.id} className="sq-lead-item">
        <div className="top">
          <Link className="nm" to={`/automations/sequences/${e.sequenceId}`}>{e.sequence?.name || t('crm.sequences.kicker')}</Link>
          <span className={`sq-badge s-${e.status}`}>{enrollmentStatusLabel(e.status, t)}</span>
        </div>
        {steps.length > 0 && <div className="sq-prog"><i style={{ width: `${Math.min(100, (done / steps.length) * 100)}%` }} /></div>}
        <div className="meta">
          {e.status === 'active' && step && t('crm.sequences.lead.next', { n: e.currentStep + 1, total: steps.length, type: stepTypeLabel(step.type, t), when: fmtDateTime(e.nextRunAt, i18n.language) })}
          {e.status === 'waiting_task' && step && t('crm.sequences.lead.taskWaiting', { title: step.config?.title || stepTypeLabel('task', t) })}
          {e.status === 'paused' && t('crm.sequences.lead.paused', { n: e.currentStep + 1, total: steps.length })}
          {!LIVE.has(e.status) && `${fmtDateTime(e.finishedAt || e.updatedAt, i18n.language)}${e.stopReason ? ` · ${stopReasonLabel(e.stopReason, t)}` : ''}`}
        </div>
        <div className="sq-lead-acts">
          {e.status === 'waiting_task' && (
            <>
              <button type="button" className="sq-mini dark" disabled={busy === e.id} onClick={() => run(e.id, () => completeSequenceTask(e.id, 'done'), t('crm.sequences.tasks.doneToast'))}>
                {t('crm.sequences.tasks.done')}
              </button>
              <button type="button" className="sq-mini" disabled={busy === e.id} onClick={() => run(e.id, () => completeSequenceTask(e.id, 'skipped'))}>
                {t('crm.sequences.tasks.skip')}
              </button>
            </>
          )}
          {(e.status === 'active' || e.status === 'waiting_task') && (
            <button type="button" className="sq-mini" disabled={busy === e.id} onClick={() => run(e.id, () => pauseEnrollment(e.id))}>{t('crm.sequences.actions.pause')}</button>
          )}
          {e.status === 'paused' && (
            <button type="button" className="sq-mini" disabled={busy === e.id} onClick={() => run(e.id, () => resumeEnrollment(e.id))}>{t('crm.sequences.actions.resume')}</button>
          )}
          {LIVE.has(e.status) && (
            <button type="button" className="sq-mini" disabled={busy === e.id} onClick={() => run(e.id, () => stopEnrollment(e.id))}>{t('crm.sequences.actions.stop')}</button>
          )}
          <button type="button" className="sq-mini" onClick={() => setOpen(open === e.id ? null : e.id)}>
            {open === e.id ? t('crm.sequences.lead.hideHistory') : t('crm.sequences.lead.history')}
          </button>
        </div>
        {open === e.id && <EnrollmentHistory e={e} steps={steps} lang={i18n.language} />}
      </div>
    );
  };

  return (
    <div className="ld-card sq" data-tour="lead-sequences">
      <div className="ld-card-h">
        <span className="kick">{t('crm.sequences.lead.title')}</span>
        <Link className="lk" to="/automations/sequences">{t('crm.sequences.lead.all')}</Link>
      </div>
      {rows === null && <div className="ld-empty">{t('crm.sequences.loading')}</div>}
      {rows && !rows.length && <div className="ld-empty">{t('crm.sequences.lead.empty')}</div>}
      {live.map(item)}
      {past.slice(0, 3).map(item)}
      {available.length > 0 ? (
        <div className="sq-lead-add">
          <select className="sq-select" value={pick} onChange={(e) => setPick(e.target.value)} aria-label={t('crm.sequences.lead.pick')}>
            <option value="">{t('crm.sequences.lead.pick')}</option>
            {available.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button type="button" className="sq-mini dark" disabled={!pick || busy === 'enroll'} onClick={enroll}>{t('crm.sequences.lead.add')}</button>
        </div>
      ) : (
        sequences.length === 0 && rows !== null && (
          <Link className="sq-mini" style={{ alignSelf: 'flex-start', textDecoration: 'none' }} to="/automations/sequences/new">
            + {t('crm.sequences.actions.create')}
          </Link>
        )
      )}
    </div>
  );
};

export default LeadSequencesCard;
