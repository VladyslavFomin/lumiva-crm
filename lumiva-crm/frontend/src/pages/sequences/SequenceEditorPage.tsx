// src/pages/sequences/SequenceEditorPage.tsx — редактор цепочки: шаги, настройки, лиды, статистика
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { MainLayout } from '../../layout/MainLayout';
import { PageHero } from '../../components/ui';
import { TimeInput } from '../../components/ui/TimeInput';
import { useAlertModal } from '../../contexts/AlertModalContext';
import {
  createSequence,
  enrollLeads,
  fetchSequence,
  fetchSequenceEnrollments,
  fetchSequenceStats,
  pauseEnrollment,
  resumeEnrollment,
  stopEnrollment,
  updateSequence,
  type Sequence,
  type SequenceEnrollment,
  type SequenceSettings,
  type SequenceStats,
  type SequenceStep,
  type SequenceStepType,
} from '../../api/sequences';
import { fetchEmailAccounts, type EmailAccount } from '../../api/email';
import { fetchIntegrations, type IntegrationConnectionDto } from '../../api/integrations';
import { fetchTelegramBots, type TelegramBot } from '../../api/telegram-crm';
import { searchLeadsQuick, type Lead } from '../../api/leads';
import {
  PREVIEW_TOKENS,
  STEP_TYPES,
  buildTemplate,
  defaultStep,
  errorMessage,
  delayLabel,
  enrollmentStatusLabel,
  fmtDateTime,
  previewData,
  renderPreview,
  stepDays,
  stepPreviewLine,
  stepProblem,
  stepTypeLabel,
  stopReasonLabel,
  tokensFromI18n,
  type SequenceTemplateId,
  SEQUENCE_TEMPLATES,
} from './sequenceShared';
import { EnrollmentHistory, StepIcon } from './sequenceComponents';
import './sequences.css';

type Draft = Pick<Sequence, 'name' | 'description' | 'isActive' | 'steps' | 'settings'>;
type Tab = 'steps' | 'leads' | 'stats';

const browserTz = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
})();

const DEFAULT_SETTINGS: SequenceSettings = {
  timezone: browserTz,
  sendDays: [1, 2, 3, 4, 5],
  sendFrom: '09:00',
  sendTo: '18:00',
  stopOnReply: true,
  stopOnOutcome: true,
  allowReenroll: false,
  notifyOnReply: true,
};

function timezones(current?: string | null): string[] {
  let list: string[] = [];
  try {
    list = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') || [];
  } catch {
    list = [];
  }
  if (!list.length) list = ['UTC', 'Europe/Istanbul', 'Europe/Moscow', 'Europe/Kyiv', 'Europe/Berlin', 'Europe/London', 'America/New_York', 'Asia/Dubai'];
  const extra = [current, browserTz, 'UTC'].filter((z): z is string => !!z && !list.includes(z));
  return [...extra, ...list];
}

export const SequenceEditorPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { showAlert, showConfirm } = useAlertModal();

  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState<string>('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<number | 'settings'>('settings');
  const [addAt, setAddAt] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>('steps');
  const [stats, setStats] = useState<SequenceStats | null>(null);
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [leadsReload, setLeadsReload] = useState(0);

  const [emailAccounts, setEmailAccounts] = useState<EmailAccount[]>([]);
  const [waConnections, setWaConnections] = useState<IntegrationConnectionDto[]>([]);
  const [tgBots, setTgBots] = useState<TelegramBot[]>([]);

  // ── загрузка ─────────────────────────────────────────────────────────
  useEffect(() => {
    let alive = true;
    setLoadError(null);
    if (isNew) {
      const tpl = params.get('template') as SequenceTemplateId | null;
      const base: Draft =
        tpl && SEQUENCE_TEMPLATES.includes(tpl)
          ? { ...buildTemplate(tpl, t), isActive: true, settings: { ...DEFAULT_SETTINGS } }
          : { name: '', description: '', isActive: true, steps: [], settings: { ...DEFAULT_SETTINGS } };
      setDraft(base);
      setSaved('');
      setSelected(base.steps.length ? 0 : 'settings');
      if (!base.steps.length) setAddAt(0);
      return;
    }
    fetchSequence(id!)
      .then((s) => {
        if (!alive) return;
        const d: Draft = { name: s.name, description: s.description, isActive: s.isActive, steps: s.steps, settings: { ...DEFAULT_SETTINGS, ...s.settings } };
        setDraft(d);
        setSaved(JSON.stringify(d));
        setSelected('settings');
      })
      .catch((e) => alive && setLoadError(errorMessage(e) || t('crm.sequences.errors.load')));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    fetchEmailAccounts().then(setEmailAccounts).catch(() => setEmailAccounts([]));
    fetchIntegrations()
      .then((all) => setWaConnections(all.filter((c) => c.kind === 'third_party_link' && c.linkCatalogId === 'whatsapp')))
      .catch(() => setWaConnections([]));
    fetchTelegramBots().then(setTgBots).catch(() => setTgBots([]));
  }, []);

  const loadStats = useCallback(() => {
    if (isNew || !id) return;
    fetchSequenceStats(id).then(setStats).catch(() => setStats(null));
  }, [id, isNew]);
  useEffect(() => { loadStats(); }, [loadStats, leadsReload]);

  const dirty = !!draft && JSON.stringify(draft) !== saved;

  // предупреждение при уходе со страницы с несохранёнными изменениями
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  // ── правка черновика ─────────────────────────────────────────────────
  const patch = (p: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const patchSettings = (p: Partial<SequenceSettings>) => setDraft((d) => (d ? { ...d, settings: { ...d.settings, ...p } } : d));
  const patchStep = (i: number, p: Partial<SequenceStep>) =>
    setDraft((d) => (d ? { ...d, steps: d.steps.map((s, j) => (j === i ? { ...s, ...p } : s)) } : d));
  const patchStepConfig = (i: number, p: Record<string, unknown>) =>
    setDraft((d) => (d ? { ...d, steps: d.steps.map((s, j) => (j === i ? { ...s, config: { ...s.config, ...p } } : s)) } : d));

  const insertStep = (at: number, type: SequenceStepType) => {
    if (!draft) return;
    const step = defaultStep(type, at === 0, t);
    if (type === 'email' && !draft.steps.some((s) => s.type === 'email')) step.config.threadReply = false;
    if (type === 'whatsapp' && waConnections.length === 1) step.config.integrationConnectionId = waConnections[0].id;
    const steps = [...draft.steps];
    steps.splice(at, 0, step);
    patch({ steps });
    setSelected(at);
    setAddAt(null);
  };

  const removeStep = (i: number) => {
    if (!draft) return;
    patch({ steps: draft.steps.filter((_, j) => j !== i) });
    setSelected('settings');
  };

  const moveStep = (i: number, dir: -1 | 1) => {
    if (!draft) return;
    const j = i + dir;
    if (j < 0 || j >= draft.steps.length) return;
    const steps = [...draft.steps];
    [steps[i], steps[j]] = [steps[j], steps[i]];
    patch({ steps });
    setSelected(j);
  };

  // ── сохранение ───────────────────────────────────────────────────────
  const validate = (): string | null => {
    if (!draft) return null;
    if (!draft.name.trim()) return t('crm.sequences.problems.name');
    if (!draft.steps.length) return t('crm.sequences.problems.noSteps');
    const bad = draft.steps.findIndex((s) => stepProblem(s, t));
    if (bad >= 0) {
      setSelected(bad);
      setTab('steps');
      return t('crm.sequences.problems.stepN', { n: bad + 1, problem: stepProblem(draft.steps[bad], t) });
    }
    if (!draft.settings.sendDays?.length) return t('crm.sequences.problems.days');
    if ((draft.settings.sendFrom || '00:00') >= (draft.settings.sendTo || '24:00') && draft.settings.sendTo !== '24:00') {
      return t('crm.sequences.problems.window');
    }
    return null;
  };

  const save = async (): Promise<string | null> => {
    if (!draft) return null;
    const problem = validate();
    if (problem) {
      showAlert(problem, { variant: 'error' });
      return null;
    }
    setSaving(true);
    try {
      const body = { ...draft, name: draft.name.trim(), description: draft.description?.trim() || null };
      const res = isNew ? await createSequence(body) : await updateSequence(id!, body);
      const d: Draft = { name: res.name, description: res.description, isActive: res.isActive, steps: res.steps, settings: { ...DEFAULT_SETTINGS, ...res.settings } };
      setDraft(d);
      setSaved(JSON.stringify(d));
      showAlert(t('crm.sequences.editor.saved'), { variant: 'success' });
      if (isNew) navigate(`/automations/sequences/${res.id}`, { replace: true });
      return res.id;
    } catch (e) {
      showAlert(errorMessage(e) || t('crm.sequences.errors.save'), { variant: 'error' });
      return null;
    } finally {
      setSaving(false);
    }
  };

  const openEnroll = async () => {
    if (dirty || isNew) {
      const ok = await showConfirm(t('crm.sequences.editor.saveBeforeEnroll'), {
        title: t('crm.sequences.editor.unsavedTitle'),
        confirmLabel: t('crm.sequences.actions.saveAndContinue'),
        cancelLabel: t('crm.sequences.actions.cancel'),
      });
      if (!ok) return;
      const savedId = await save();
      if (!savedId) return;
    }
    setEnrollOpen(true);
  };

  const days = useMemo(() => (draft ? stepDays(draft.steps) : []), [draft]);
  const statFor = (stepId: string) => stats?.steps.find((s) => s.stepId === stepId);
  const tzList = useMemo(() => timezones(draft?.settings.timezone), [draft?.settings.timezone]);

  if (loadError) {
    return (
      <MainLayout>
        <div className="sq">
          <div className="sq-empty" style={{ marginTop: 24 }}>
            <h3>{t('crm.sequences.errors.load')}</h3>
            <p>{loadError}</p>
            <Link className="btn-secondary" to="/automations/sequences">{t('crm.sequences.actions.back')}</Link>
          </div>
        </div>
      </MainLayout>
    );
  }
  if (!draft) {
    return (
      <MainLayout>
        <div className="sq"><div className="sq-empty" style={{ marginTop: 24 }}><p>{t('crm.sequences.loading')}</p></div></div>
      </MainLayout>
    );
  }

  const sel = typeof selected === 'number' ? draft.steps[selected] : null;
  const counts = stats?.counts;

  return (
    <MainLayout>
      <div className="sq">
        <PageHero
          kicker={
            <>
              <Link to="/automations/sequences" style={{ color: 'inherit', textDecoration: 'none' }}>{t('crm.sequences.kicker')}</Link>
              {' · '}
              {isNew ? t('crm.sequences.editor.newKicker') : draft.isActive ? t('crm.sequences.status.on') : t('crm.sequences.status.off')}
            </>
          }
          title={
            <input
              className="sq-title-input"
              value={draft.name}
              onChange={(e) => patch({ name: e.target.value })}
              placeholder={t('crm.sequences.editor.namePlaceholder')}
              aria-label={t('crm.sequences.editor.nameLabel')}
              maxLength={255}
            />
          }
          subtitle={t('crm.sequences.editor.subtitle')}
          actions={
            <>
              {!isNew && (
                <button type="button" className="btn-secondary" onClick={() => patch({ isActive: !draft.isActive })}>
                  {draft.isActive ? t('crm.sequences.actions.pauseSequence') : t('crm.sequences.actions.activate')}
                </button>
              )}
              <button type="button" className="btn-secondary" onClick={openEnroll}>
                + {t('crm.sequences.actions.addLeads')}
              </button>
              <button type="button" className="btn-primary" disabled={saving || (!dirty && !isNew)} onClick={() => void save()}>
                {saving ? t('crm.sequences.actions.saving') : t('crm.sequences.actions.save')}
              </button>
            </>
          }
        />

        {!isNew && (
          <div className="sq-tabs" role="tablist">
            {(['steps', 'leads', 'stats'] as Tab[]).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
                {t(`crm.sequences.editor.tabs.${k}`)}
                {k === 'leads' && counts ? <span className="n">{counts.total}</span> : null}
              </button>
            ))}
          </div>
        )}

        {tab === 'steps' && (
          <div className="sq-cols">
            {/* ── таймлайн шагов ── */}
            <div className="sq-panel">
              <div className="sq-panel-h">
                <h3>{t('crm.sequences.editor.stepsTitle')}</h3>
                <button type="button" className={`sq-mini${selected === 'settings' ? ' dark' : ''}`} onClick={() => setSelected('settings')}>
                  {t('crm.sequences.editor.settingsTitle')}
                </button>
              </div>
              <div className="sq-flow">
                <div className="sq-node-start">
                  <span className="mono mut" style={{ fontSize: 10.5 }}>START</span>
                  {t('crm.sequences.editor.startNode')}
                </div>
                {draft.steps.map((s, i) => {
                  const st = statFor(s.id);
                  const problem = stepProblem(s, t);
                  return (
                    <React.Fragment key={s.id}>
                      <div className="sq-link">
                        <button type="button" className="sq-delay" onClick={() => setSelected(i)} title={t('crm.sequences.editor.delayHint')}>
                          {delayLabel(s, t)}
                        </button>
                        <button type="button" className="sq-ins" onClick={() => setAddAt(i)} aria-label={t('crm.sequences.editor.insertHere')} title={t('crm.sequences.editor.insertHere')}>+</button>
                      </div>
                      {addAt === i && <AddStep t={t} onPick={(type) => insertStep(i, type)} onCancel={() => setAddAt(null)} />}
                      <button type="button" className={`sq-step${selected === i ? ' on' : ''}${problem ? ' bad' : ''}`} onClick={() => setSelected(i)}>
                        <span className="ic"><StepIcon type={s.type} size={17} /></span>
                        <span style={{ minWidth: 0 }}>
                          <span className="ttl">
                            <span className="day">{t('crm.sequences.editor.dayN', { n: days[i] })}</span>
                            {s.type === 'task' ? stepTypeLabel(`task_${s.config?.taskKind || 'call'}`, t) : stepTypeLabel(s.type, t)}
                          </span>
                          <span className="pv" style={{ display: 'block' }}>{stepPreviewLine(s, t) || '—'}</span>
                          {problem && <span className="warn" style={{ display: 'block' }}>{problem}</span>}
                        </span>
                        {st && (
                          <span className="st">
                            {s.type === 'task' ? (
                              <span><b>{st.tasksDone}</b> {t('crm.sequences.stats.doneShort')}</span>
                            ) : (
                              <span><b>{st.sent}</b> {t('crm.sequences.stats.sentShort')}</span>
                            )}
                            {st.replied > 0 && <span><b>{st.replied}</b> {t('crm.sequences.stats.repliedShort')}</span>}
                            {st.waiting > 0 && <span><b>{st.waiting}</b> {t('crm.sequences.stats.waitingShort')}</span>}
                          </span>
                        )}
                      </button>
                    </React.Fragment>
                  );
                })}
                <div className="sq-link" />
                {addAt === draft.steps.length ? (
                  <AddStep t={t} onPick={(type) => insertStep(draft.steps.length, type)} onCancel={draft.steps.length ? () => setAddAt(null) : undefined} />
                ) : (
                  <button type="button" className="btn-secondary" style={{ alignSelf: 'flex-start' }} onClick={() => setAddAt(draft.steps.length)}>
                    + {t('crm.sequences.editor.addStep')}
                  </button>
                )}
                {draft.settings.stopOnReply !== false && draft.steps.length > 0 && (
                  <p className="sq-help" style={{ marginTop: 14 }}>{t('crm.sequences.editor.stopNote')}</p>
                )}
              </div>
            </div>

            {/* ── правая панель: шаг или настройки ── */}
            <div className="sq-panel sq-sticky">
              {sel && typeof selected === 'number' ? (
                <StepEditor
                  key={sel.id}
                  t={t}
                  step={sel}
                  index={selected}
                  total={draft.steps.length}
                  firstEmailId={draft.steps.find((s) => s.type === 'email')?.id || null}
                  emailAccounts={emailAccounts}
                  waConnections={waConnections}
                  tgBots={tgBots}
                  onPatch={(p) => patchStep(selected, p)}
                  onConfig={(p) => patchStepConfig(selected, p)}
                  onMove={(dir) => moveStep(selected, dir)}
                  onRemove={() => removeStep(selected)}
                  onClose={() => setSelected('settings')}
                />
              ) : (
                <SettingsEditor
                  t={t}
                  draft={draft}
                  tzList={tzList}
                  onPatch={patch}
                  onSettings={patchSettings}
                />
              )}
            </div>
          </div>
        )}

        {tab === 'leads' && !isNew && (
          <EnrollmentsPanel
            sequenceId={id!}
            steps={draft.steps}
            reloadKey={leadsReload}
            onChanged={() => setLeadsReload((n) => n + 1)}
            onAdd={openEnroll}
            lang={i18n.language}
          />
        )}

        {tab === 'stats' && !isNew && <StatsPanel t={t} stats={stats} steps={draft.steps} />}

        {enrollOpen && !isNew && (
          <EnrollModal
            sequenceId={id!}
            onClose={() => setEnrollOpen(false)}
            onDone={() => {
              setEnrollOpen(false);
              setLeadsReload((n) => n + 1);
              setTab('leads');
            }}
          />
        )}
      </div>
    </MainLayout>
  );
};

// ═══════════════════════════════════════════════════════════════════════
//  Части редактора
// ═══════════════════════════════════════════════════════════════════════

const AddStep: React.FC<{ t: TFunction; onPick: (type: SequenceStepType) => void; onCancel?: () => void }> = ({ t, onPick, onCancel }) => (
  <div className="sq-add">
    <div className="h">{t('crm.sequences.editor.chooseType')}</div>
    <div className="sq-types">
      {STEP_TYPES.map((type) => (
        <button key={type} type="button" className="sq-type" onClick={() => onPick(type)}>
          <StepIcon type={type} size={14} /> {stepTypeLabel(type, t)}
        </button>
      ))}
    </div>
    {onCancel && (
      <div><button type="button" className="btn-ghost" onClick={onCancel}>{t('crm.sequences.actions.cancel')}</button></div>
    )}
  </div>
);

const TokenBar: React.FC<{ t: TFunction; onInsert: (token: string) => void }> = ({ t, onInsert }) => (
  <div className="sq-tokens" aria-label={t('crm.sequences.editor.tokens')}>
    {PREVIEW_TOKENS.map((k) => (
      <button key={k} type="button" className="sq-token" onClick={() => onInsert(`{{${k}}}`)} title={t(`crm.sequences.tokens.${k}`)}>
        {`{{${k}}}`}
      </button>
    ))}
  </div>
);

/** Вставка токена в позицию курсора поля */
function useInsertAt(value: string, onChange: (v: string) => void) {
  const ref = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const insert = (token: string) => {
    const el = ref.current;
    if (!el) return onChange(value + token);
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const next = value.slice(0, start) + token + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };
  return { ref, insert };
}

const StepEditor: React.FC<{
  t: TFunction;
  step: SequenceStep;
  index: number;
  total: number;
  firstEmailId: string | null;
  emailAccounts: EmailAccount[];
  waConnections: IntegrationConnectionDto[];
  tgBots: TelegramBot[];
  onPatch: (p: Partial<SequenceStep>) => void;
  onConfig: (p: Record<string, unknown>) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
  onClose: () => void;
}> = ({ t, step, index, total, firstEmailId, emailAccounts, waConnections, tgBots, onPatch, onConfig, onMove, onRemove, onClose }) => {
  const c = step.config || {};
  const textKey = step.type === 'email' ? 'body' : step.type === 'task' ? 'note' : 'text';
  const textVal = String(c[textKey] || '');
  const { ref: bodyRef, insert: insertBody } = useInsertAt(textVal, (v) => onConfig({ [textKey]: v }));
  const { ref: subjRef, insert: insertSubj } = useInsertAt(String(c.subject || ''), (v) => onConfig({ subject: v }));
  const sample = previewData(t);
  const isThread = step.type === 'email' && !!c.threadReply && firstEmailId !== step.id;

  return (
    <>
      <div className="sq-panel-h">
        <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <StepIcon type={step.type} /> {t('crm.sequences.editor.stepN', { n: index + 1 })} · {stepTypeLabel(step.type, t)}
        </h3>
        <button type="button" className="btn-ghost" onClick={onClose}>{t('crm.sequences.actions.close')}</button>
      </div>
      <div className="sq-panel-b">
        <div className="sq-field">
          <label>{index === 0 ? t('crm.sequences.editor.delayFirst') : t('crm.sequences.editor.delayNext')}</label>
          <div className="sq-row">
            <div className="sq-field">
              <span className="sq-lbl">{t('crm.sequences.editor.delayDays')}</span>
              <input className="sq-input" type="number" min={0} max={365} value={step.delayDays} onChange={(e) => onPatch({ delayDays: Math.max(0, Math.min(365, Number(e.target.value) || 0)) })} />
            </div>
            <div className="sq-field">
              <span className="sq-lbl">{t('crm.sequences.editor.delayHours')}</span>
              <input className="sq-input" type="number" min={0} max={23} value={step.delayHours} onChange={(e) => onPatch({ delayHours: Math.max(0, Math.min(23, Number(e.target.value) || 0)) })} />
            </div>
          </div>
          <span className="sq-help">{t('crm.sequences.editor.delayWindowHelp')}</span>
        </div>

        {step.type === 'email' && (
          <>
            <div className="sq-field">
              <label>{t('crm.sequences.editor.fromMailbox')}</label>
              <select className="sq-select" value={c.accountId || ''} onChange={(e) => onConfig({ accountId: e.target.value || undefined })}>
                <option value="">{t('crm.sequences.editor.defaultMailbox')}</option>
                {emailAccounts.map((a) => <option key={a.id} value={a.id}>{a.name ? `${a.name} · ${a.email}` : a.email}</option>)}
              </select>
              <span className="sq-help">{c.accountId ? t('crm.sequences.editor.mailboxHelpAccount') : t('crm.sequences.editor.mailboxHelpDefault')}</span>
            </div>
            {firstEmailId !== step.id && (
              <label className="sq-check">
                <input type="checkbox" checked={!!c.threadReply} onChange={(e) => onConfig({ threadReply: e.target.checked })} />
                <span>
                  {t('crm.sequences.editor.threadReply')}
                  <div className="d">{t('crm.sequences.editor.threadReplyHelp')}</div>
                </span>
              </label>
            )}
            {!isThread && (
              <div className="sq-field">
                <label>{t('crm.sequences.editor.subject')} *</label>
                <input ref={subjRef} className="sq-input" value={String(c.subject || '')} onChange={(e) => onConfig({ subject: e.target.value })} placeholder={tokensFromI18n(t('crm.sequences.editor.subjectPlaceholder'))} />
                <TokenBar t={t} onInsert={insertSubj} />
              </div>
            )}
          </>
        )}

        {step.type === 'whatsapp' && (
          <>
            <div className="sq-field">
              <label>{t('crm.sequences.editor.waConnection')} *</label>
              <select className="sq-select" value={c.integrationConnectionId || ''} onChange={(e) => onConfig({ integrationConnectionId: e.target.value || undefined })}>
                <option value="">{t('crm.sequences.editor.pick')}</option>
                {waConnections.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
              {waConnections.length === 0 && (
                <span className="sq-help">{t('crm.sequences.editor.waNone')} <Link to="/integrations-hub">{t('crm.sequences.editor.connect')}</Link></span>
              )}
            </div>
            <div className="sq-field">
              <label>{t('crm.sequences.editor.waTemplate')}</label>
              <input className="sq-input" value={String(c.templateName || '')} onChange={(e) => onConfig({ templateName: e.target.value })} placeholder="welcome_offer" />
              <span className="sq-help">{t('crm.sequences.editor.waTemplateHelp')}</span>
            </div>
            {String(c.templateName || '').trim() && (
              <div className="sq-field">
                <label>{t('crm.sequences.editor.waParams')}</label>
                <textarea
                  className="sq-textarea"
                  style={{ minHeight: 80 }}
                  value={Array.isArray(c.templateParams) ? c.templateParams.join('\n') : String(c.templateParams || '')}
                  onChange={(e) => onConfig({ templateParams: e.target.value })}
                  placeholder={'{{first_name}}\n{{company_name}}'}
                />
                <span className="sq-help">{tokensFromI18n(t('crm.sequences.editor.waParamsHelp'))}</span>
              </div>
            )}
          </>
        )}

        {step.type === 'telegram' && (
          <div className="sq-field">
            <label>{t('crm.sequences.editor.tgBot')}</label>
            <select className="sq-select" value={c.botId || ''} onChange={(e) => onConfig({ botId: e.target.value || undefined })}>
              <option value="">{t('crm.sequences.editor.tgAnyBot')}</option>
              {tgBots.map((b) => <option key={b.id} value={b.id}>{b.botName || b.botUsername || b.id}</option>)}
            </select>
            <span className="sq-help">{t('crm.sequences.editor.tgHelp')}</span>
          </div>
        )}

        {step.type === 'sms' && <span className="sq-help">{t('crm.sequences.editor.smsHelp')}</span>}

        {step.type === 'task' && (
          <>
            <div className="sq-field">
              <label>{t('crm.sequences.editor.taskKind')}</label>
              <div className="sq-types">
                {(['call', 'meeting', 'social', 'other'] as const).map((k) => (
                  <button key={k} type="button" className={`sq-type${(c.taskKind || 'call') === k ? ' on' : ''}`} onClick={() => onConfig({ taskKind: k })}>
                    {stepTypeLabel(`task_${k}`, t)}
                  </button>
                ))}
              </div>
            </div>
            <div className="sq-field">
              <label>{t('crm.sequences.editor.taskTitle')} *</label>
              <input className="sq-input" value={String(c.title || '')} onChange={(e) => onConfig({ title: e.target.value })} />
            </div>
          </>
        )}

        {!(step.type === 'whatsapp' && String(c.templateName || '').trim()) && (
          <div className="sq-field">
            <label>
              {step.type === 'email' ? t('crm.sequences.editor.body') : step.type === 'task' ? t('crm.sequences.editor.taskNote') : t('crm.sequences.editor.text')}
              {step.type !== 'task' && ' *'}
            </label>
            <textarea
              ref={bodyRef}
              className="sq-textarea"
              style={step.type === 'task' || step.type === 'sms' ? { minHeight: 90 } : undefined}
              value={textVal}
              onChange={(e) => onConfig({ [textKey]: e.target.value })}
              placeholder={step.type === 'task' ? t('crm.sequences.editor.taskNotePlaceholder') : tokensFromI18n(t('crm.sequences.editor.textPlaceholder'))}
            />
            {step.type !== 'task' && <TokenBar t={t} onInsert={insertBody} />}
            {step.type !== 'task' && <span className="sq-help">{tokensFromI18n(t('crm.sequences.editor.fallbackHelp'))}</span>}
            {step.type === 'sms' && <span className="sq-help mono">{t('crm.sequences.editor.smsLength', { n: textVal.length })}</span>}
          </div>
        )}

        {step.type !== 'task' && (textVal.trim() || (step.type === 'email' && c.subject)) && (
          <div className="sq-field">
            <label>{t('crm.sequences.editor.preview')}</label>
            <div className="sq-preview">
              {step.type === 'email' && (
                <div className="s">
                  {isThread ? t('crm.sequences.editor.previewThread') : renderPreview(String(c.subject || ''), sample)}
                </div>
              )}
              {renderPreview(textVal, sample)}
            </div>
          </div>
        )}

        <div className="sq-step-tools">
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="sq-mini" disabled={index === 0} onClick={() => onMove(-1)}>↑ {t('crm.sequences.actions.up')}</button>
            <button type="button" className="sq-mini" disabled={index === total - 1} onClick={() => onMove(1)}>↓ {t('crm.sequences.actions.down')}</button>
          </div>
          <button type="button" className="btn-danger" onClick={onRemove}>{t('crm.sequences.actions.removeStep')}</button>
        </div>
      </div>
    </>
  );
};

const SettingsEditor: React.FC<{
  t: TFunction;
  draft: Draft;
  tzList: string[];
  onPatch: (p: Partial<Draft>) => void;
  onSettings: (p: Partial<SequenceSettings>) => void;
}> = ({ t, draft, tzList, onPatch, onSettings }) => {
  const s = draft.settings;
  const daysOn = new Set(s.sendDays || []);
  const toggleDay = (d: number) => {
    const next = new Set(daysOn);
    if (next.has(d)) next.delete(d);
    else next.add(d);
    onSettings({ sendDays: [...next].sort() });
  };
  const flag = (key: keyof SequenceSettings, label: string, help: string, def: boolean) => (
    <label className="sq-check">
      <input type="checkbox" checked={s[key] === undefined ? def : !!s[key]} onChange={(e) => onSettings({ [key]: e.target.checked } as Partial<SequenceSettings>)} />
      <span>
        {label}
        <div className="d">{help}</div>
      </span>
    </label>
  );
  return (
    <>
      <div className="sq-panel-h"><h3>{t('crm.sequences.editor.settingsTitle')}</h3></div>
      <div className="sq-panel-b">
        <div className="sq-field">
          <label>{t('crm.sequences.editor.description')}</label>
          <input className="sq-input" value={draft.description || ''} onChange={(e) => onPatch({ description: e.target.value })} placeholder={t('crm.sequences.editor.descriptionPlaceholder')} />
        </div>
        <div className="sq-field">
          <label>{t('crm.sequences.editor.sendDays')}</label>
          <div className="sq-days">
            {[1, 2, 3, 4, 5, 6, 7].map((d) => (
              <button key={d} type="button" className={`sq-day${daysOn.has(d) ? ' on' : ''}`} onClick={() => toggleDay(d)} aria-pressed={daysOn.has(d)}>
                {t(`crm.sequences.weekdays.d${d}`)}
              </button>
            ))}
          </div>
        </div>
        <div className="sq-row">
          <div className="sq-field">
            <label>{t('crm.sequences.editor.sendFrom')}</label>
            <TimeInput value={s.sendFrom || '09:00'} onChange={(v) => onSettings({ sendFrom: v })} />
          </div>
          <div className="sq-field">
            <label>{t('crm.sequences.editor.sendTo')}</label>
            <TimeInput value={s.sendTo || '18:00'} onChange={(v) => onSettings({ sendTo: v })} />
          </div>
        </div>
        <div className="sq-field">
          <label>{t('crm.sequences.editor.timezone')}</label>
          <select className="sq-select" value={s.timezone || 'UTC'} onChange={(e) => onSettings({ timezone: e.target.value })}>
            {tzList.map((z) => <option key={z} value={z}>{z}</option>)}
          </select>
          <span className="sq-help">{t('crm.sequences.editor.windowHelp')}</span>
        </div>
        {flag('stopOnReply', t('crm.sequences.editor.stopOnReply'), t('crm.sequences.editor.stopOnReplyHelp'), true)}
        {flag('stopOnOutcome', t('crm.sequences.editor.stopOnOutcome'), t('crm.sequences.editor.stopOnOutcomeHelp'), true)}
        {flag('notifyOnReply', t('crm.sequences.editor.notifyOnReply'), t('crm.sequences.editor.notifyOnReplyHelp'), true)}
        {flag('allowReenroll', t('crm.sequences.editor.allowReenroll'), t('crm.sequences.editor.allowReenrollHelp'), false)}
        <p className="sq-help">
          {t('crm.sequences.editor.automationHint')} <Link to="/automations/new">{t('crm.sequences.editor.automationLink')}</Link>
        </p>
      </div>
    </>
  );
};

// ── Лиды в цепочке ─────────────────────────────────────────────────────

const STATUS_FILTERS = ['', 'active', 'waiting_task', 'paused', 'replied', 'completed', 'stopped'] as const;

const EnrollmentsPanel: React.FC<{
  sequenceId: string;
  steps: SequenceStep[];
  reloadKey: number;
  onChanged: () => void;
  onAdd: () => void;
  lang: string;
}> = ({ sequenceId, steps, reloadKey, onChanged, onAdd, lang }) => {
  const { t } = useTranslation();
  const { showAlert } = useAlertModal();
  const [status, setStatus] = useState<string>('');
  const [rows, setRows] = useState<SequenceEnrollment[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    setRows(null);
    fetchSequenceEnrollments(sequenceId, status || undefined).then(setRows).catch(() => setRows([]));
  }, [sequenceId, status, reloadKey]);

  const act = async (e: SequenceEnrollment, fn: (id: string) => Promise<SequenceEnrollment>) => {
    setBusy(e.id);
    try {
      const upd = await fn(e.id);
      setRows((prev) => (prev || []).map((r) => (r.id === e.id ? { ...r, ...upd, lead: r.lead } : r)));
      onChanged();
    } catch (err) {
      showAlert(errorMessage(err) || t('crm.sequences.errors.save'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="sq-chips">
        {STATUS_FILTERS.map((s) => (
          <button key={s || 'all'} type="button" className={`sq-chip${status === s ? ' on' : ''}`} onClick={() => setStatus(s)}>
            {s ? enrollmentStatusLabel(s, t) : t('crm.sequences.enrollStatus.all')}
          </button>
        ))}
      </div>
      {rows === null && <div className="sq-empty"><p>{t('crm.sequences.loading')}</p></div>}
      {rows && rows.length === 0 && (
        <div className="sq-empty">
          <h3>{t('crm.sequences.leads.emptyTitle')}</h3>
          <p>{t('crm.sequences.leads.emptyText')}</p>
          <button type="button" className="btn-secondary" onClick={onAdd}>+ {t('crm.sequences.actions.addLeads')}</button>
        </div>
      )}
      {rows && rows.length > 0 && (
        <div className="sq-table-wrap">
          <table className="sq-table">
            <thead>
              <tr>
                <th>{t('crm.sequences.leads.colLead')}</th>
                <th>{t('crm.sequences.leads.colStatus')}</th>
                <th>{t('crm.sequences.leads.colStep')}</th>
                <th>{t('crm.sequences.leads.colNext')}</th>
                <th>{t('crm.sequences.leads.colAdded')}</th>
                <th aria-label={t('crm.sequences.list.colActions')} />
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => {
                const step = steps[e.currentStep];
                const live = e.status === 'active' || e.status === 'waiting_task' || e.status === 'paused';
                return (
                  <React.Fragment key={e.id}>
                    <tr className="click" onClick={() => setOpen(open === e.id ? null : e.id)}>
                      <td>
                        <Link to={`/leads/${e.leadId}`} className="sq-name" onClick={(ev) => ev.stopPropagation()} style={{ textDecoration: 'none' }}>
                          {e.lead?.name || e.lead?.email || e.lead?.phone || t('crm.sequences.leadFallback')}
                        </Link>
                        <div className="sq-sub">{[e.lead?.email, e.lead?.phone].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td>
                        <span className={`sq-badge s-${e.status}`}>{enrollmentStatusLabel(e.status, t)}</span>
                        {e.stopReason && <div className="sq-sub">{stopReasonLabel(e.stopReason, t)}</div>}
                        {e.lastError && live && <div className="sq-sub" style={{ color: '#9a1f31' }} title={e.lastError}>{t('crm.sequences.leads.retrying', { n: e.attempts })}</div>}
                      </td>
                      <td>
                        {live && step ? (
                          <>
                            <span className="mono">{e.currentStep + 1}/{steps.length}</span> <span className="mut">{stepTypeLabel(step.type, t)}</span>
                          </>
                        ) : (
                          <span className="mono mut">{Math.min(e.currentStep, steps.length)}/{steps.length}</span>
                        )}
                      </td>
                      <td className="mono">{e.status === 'active' ? fmtDateTime(e.nextRunAt, lang) : e.status === 'waiting_task' ? t('crm.sequences.leads.waitingManager') : '—'}</td>
                      <td className="mono mut">{fmtDateTime(e.createdAt, lang)}</td>
                      <td onClick={(ev) => ev.stopPropagation()} style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                        {(e.status === 'active' || e.status === 'waiting_task') && (
                          <button type="button" className="btn-ghost" disabled={busy === e.id} onClick={() => act(e, pauseEnrollment)}>{t('crm.sequences.actions.pause')}</button>
                        )}
                        {e.status === 'paused' && (
                          <button type="button" className="btn-ghost" disabled={busy === e.id} onClick={() => act(e, resumeEnrollment)}>{t('crm.sequences.actions.resume')}</button>
                        )}
                        {live && (
                          <button type="button" className="btn-ghost" style={{ color: '#9a1f31' }} disabled={busy === e.id} onClick={() => act(e, stopEnrollment)}>{t('crm.sequences.actions.stop')}</button>
                        )}
                      </td>
                    </tr>
                    {open === e.id && (
                      <tr>
                        <td colSpan={6} style={{ background: '#fcfcfc' }}>
                          <EnrollmentHistory e={e} steps={steps} lang={lang} />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
};

// ── Статистика ─────────────────────────────────────────────────────────

const StatsPanel: React.FC<{ t: TFunction; stats: SequenceStats | null; steps: SequenceStep[] }> = ({ t, stats, steps }) => {
  if (!stats) return <div className="sq-empty"><p>{t('crm.sequences.loading')}</p></div>;
  const c = stats.counts;
  const days = stepDays(steps);
  return (
    <>
      <div className="sq-kpis">
        <div className="sq-kpi"><div className="l">{t('crm.sequences.stats.total')}</div><div className="v">{c.total}</div></div>
        <div className="sq-kpi"><div className="l">{t('crm.sequences.stats.inProgress')}</div><div className="v">{c.active + c.waiting_task + c.paused}</div><div className="d">{t('crm.sequences.stats.waitingTasks', { n: c.waiting_task })}</div></div>
        <div className="sq-kpi"><div className="l">{t('crm.sequences.stats.replied')}</div><div className="v">{c.replied}</div><div className="d">{t('crm.sequences.kpi.replyRate', { rate: stats.replyRate })}</div></div>
        <div className="sq-kpi"><div className="l">{t('crm.sequences.stats.noReply')}</div><div className="v">{c.completed}</div><div className="d">{t('crm.sequences.stats.stopped', { n: c.stopped })}</div></div>
      </div>
      <div className="sq-table-wrap">
        <table className="sq-table">
          <thead>
            <tr>
              <th>{t('crm.sequences.stats.colStep')}</th>
              <th className="num">{t('crm.sequences.stats.colSent')}</th>
              <th className="num">{t('crm.sequences.stats.colSkipped')}</th>
              <th className="num">{t('crm.sequences.stats.colFailed')}</th>
              <th className="num">{t('crm.sequences.stats.colReplied')}</th>
              <th className="num">{t('crm.sequences.stats.colWaiting')}</th>
            </tr>
          </thead>
          <tbody>
            {stats.steps.map((s) => (
              <tr key={s.stepId}>
                <td>
                  <span className="mono mut" style={{ marginRight: 8 }}>{t('crm.sequences.editor.dayN', { n: days[s.index] })}</span>
                  {t('crm.sequences.editor.stepN', { n: s.index + 1 })} · {stepTypeLabel(s.type, t)}
                </td>
                <td className="num">{s.type === 'task' ? s.tasksDone : s.sent}</td>
                <td className="num">{s.type === 'task' ? s.tasksSkipped : s.skipped}</td>
                <td className="num">{s.failed || '—'}</td>
                <td className="num">{s.replied || '—'}</td>
                <td className="num">{s.waiting || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="sq-help" style={{ marginTop: 10 }}>{t('crm.sequences.stats.help')}</p>
    </>
  );
};

// ── Добавить лидов ─────────────────────────────────────────────────────

const EnrollModal: React.FC<{ sequenceId: string; onClose: () => void; onDone: () => void }> = ({ sequenceId, onClose, onDone }) => {
  const { t } = useTranslation();
  const { showAlert } = useAlertModal();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Lead[]>([]);
  const [picked, setPicked] = useState<Lead[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ enrolled: number; skipped: Array<{ leadId: string; reason: string }> } | null>(null);

  useEffect(() => {
    const h = setTimeout(() => {
      searchLeadsQuick(q.trim(), 30).then(setFound).catch(() => setFound([]));
    }, 250);
    return () => clearTimeout(h);
  }, [q]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);

  const toggle = (l: Lead) => setPicked((p) => (p.some((x) => x.id === l.id) ? p.filter((x) => x.id !== l.id) : [...p, l]));

  const submit = async () => {
    setBusy(true);
    try {
      const r = await enrollLeads(sequenceId, picked.map((l) => l.id));
      if (!r.skipped.length) {
        showAlert(t('crm.sequences.enroll.done', { count: r.enrolled }), { variant: 'success' });
        onDone();
      } else {
        setResult(r);
      }
    } catch (e) {
      showAlert(errorMessage(e) || t('crm.sequences.errors.save'), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const nameOf = (id: string) => {
    const l = picked.find((x) => x.id === id);
    return l?.name || l?.email || l?.phone || id.slice(0, 8);
  };

  return (
    <div className="lv-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="lv-dialog sq-modal sq" role="dialog" aria-modal="true" aria-label={t('crm.sequences.enroll.title')}>
        <div className="sq-modal-h">
          <h3>{result ? t('crm.sequences.enroll.resultTitle') : t('crm.sequences.enroll.title')}</h3>
          {!result && <p className="sq-help" style={{ marginTop: 4 }}>{t('crm.sequences.enroll.subtitle')}</p>}
        </div>
        {result ? (
          <>
            <div className="sq-modal-b">
              <p style={{ fontSize: 13, margin: 0 }}>{t('crm.sequences.enroll.done', { count: result.enrolled })}</p>
              <p className="sq-help">{t('crm.sequences.enroll.skippedIntro', { count: result.skipped.length })}</p>
              <ul className="sq-hist">
                {result.skipped.map((s) => (
                  <li key={s.leadId}>
                    <span className="x">{nameOf(s.leadId)}</span>
                    <span className="mut">{t(`crm.sequences.enroll.reasons.${s.reason}`)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="sq-modal-f">
              <button type="button" className="btn-primary" onClick={onDone}>{t('crm.sequences.actions.close')}</button>
            </div>
          </>
        ) : (
          <>
            <div className="sq-modal-b">
              <input className="sq-input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('crm.sequences.enroll.search')} />
              {picked.length > 0 && (
                <div className="sq-picked">
                  {picked.map((l) => (
                    <span key={l.id}>
                      {l.name || l.email || l.phone}
                      <button type="button" onClick={() => toggle(l)} aria-label={t('crm.sequences.actions.remove')}>×</button>
                    </span>
                  ))}
                </div>
              )}
              <div className="sq-pick">
                {found.length === 0 && <div className="sq-help" style={{ padding: 12 }}>{t('crm.sequences.enroll.nothing')}</div>}
                {found.map((l) => (
                  <label key={l.id}>
                    <input type="checkbox" checked={picked.some((x) => x.id === l.id)} onChange={() => toggle(l)} />
                    <span style={{ minWidth: 0 }}>
                      <div>{l.name || '—'}</div>
                      <div className="m">{[l.email, l.phone].filter(Boolean).join(' · ') || t('crm.sequences.enroll.noContacts')}</div>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div className="sq-modal-f">
              <button type="button" className="btn-secondary" onClick={onClose}>{t('crm.sequences.actions.cancel')}</button>
              <button type="button" className="btn-primary" disabled={busy || !picked.length} onClick={submit}>
                {t('crm.sequences.enroll.submit', { count: picked.length })}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default SequenceEditorPage;
