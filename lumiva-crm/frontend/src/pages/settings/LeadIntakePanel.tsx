/**
 * Настройки → «Настройка CRM» → Лид → Приём лидов: для каждого источника — статус нового лида и кто
 * становится ответственным (сотрудник / по кругу / тому, у кого меньше открытых лидов), плюс дежурный
 * вне рабочих часов. Применяет сервер при создании лида (все каналы); явно указанное не перезаписывается.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAlertModal } from '../../contexts/AlertModalContext';
import {
  fetchLeadIntake,
  saveLeadIntake,
  type IntakeAssignMode,
  type IntakeRule,
  type LeadIntakeConfig,
} from '../../api/crmDictionaries';
import { useLeadSources, useLeadStatuses } from '../../hooks/useCrmDictionary';
import { fetchStaff, type StaffUser } from '../../api/staff';
import { fetchDepartments, type Department } from '../../api/departments';
import './lead-intake.css';

type K = (key: string, o?: Record<string, unknown>) => string;

const MODES: IntakeAssignMode[] = ['none', 'user', 'round_robin', 'least_loaded'];
const emptyRule = (source: string): IntakeRule => ({ source, status: null, assign: { mode: 'none', userIds: [], departmentId: null } });

/** Почему правило пока нельзя сохранить (null — можно). */
function ruleProblem(r: IntakeRule): string | null {
  if (r.assign.mode === 'user' && !r.assign.userIds.length) return 'needUser';
  if ((r.assign.mode === 'round_robin' || r.assign.mode === 'least_loaded') && !r.assign.departmentId && !r.assign.userIds.length) return 'needPool';
  return null;
}

export const LeadIntakePanel: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { t } = useTranslation();
  const k: K = (key, o) => t(`crm.settings.dict.intake.${key}`, o) as string;
  const { showAlert } = useAlertModal();
  const sources = useLeadSources();
  const ls = useLeadStatuses();
  const [cfg, setCfg] = useState<LeadIntakeConfig | null>(null);
  const [staff, setStaff] = useState<StaffUser[]>([]);
  const [depts, setDepts] = useState<Department[]>([]);
  const [adding, setAdding] = useState('');
  const [savedAt, setSavedAt] = useState(0);

  useEffect(() => {
    let alive = true;
    fetchLeadIntake()
      .then((c) => alive && setCfg(c))
      .catch((e) => showAlert(e?.message || k('loadError'), { variant: 'error' }));
    fetchStaff()
      .then((s) => alive && setStaff(s.filter((x) => x.isActive)))
      .catch(() => undefined);
    fetchDepartments()
      .then((d) => alive && setDepts(d))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openStatuses = useMemo(() => ls.visible.filter((s) => !s.outcome), [ls.visible]);
  const staffName = (id: string) => staff.find((s) => s.id === id)?.fullName || '—';

  /** Меняем черновик; на сервер уходит, только когда всё заполнено (иначе — подсказка у правила). */
  const commit = async (next: LeadIntakeConfig) => {
    setCfg(next);
    if (next.rules.some((r) => ruleProblem(r)) || (next.offHours.mode === 'user' && !next.offHours.userId)) return;
    try {
      const saved = await saveLeadIntake(next);
      setCfg(saved);
      setSavedAt(Date.now());
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
      fetchLeadIntake().then(setCfg).catch(() => undefined);
    }
  };
  const patchRule = (source: string, fn: (r: IntakeRule) => IntakeRule) =>
    cfg && void commit({ ...cfg, rules: cfg.rules.map((r) => (r.source === source ? fn(r) : r)) });

  if (!cfg) return <div className="cs-empty">{k('loading')}</div>;

  const used = new Set(cfg.rules.map((r) => r.source));
  const addable = sources.visible.filter((s) => !used.has(s.key));

  return (
    <div className="cs-dict li-wrap">
      <p className="cs-stages-hint">{k('hint')}</p>

      <div className="li-rules">
        {cfg.rules.map((r) => {
          const problem = ruleProblem(r);
          const pool = r.assign.departmentId ? `d:${r.assign.departmentId}` : 'users';
          return (
            <section key={r.source} className={`li-rule${problem ? ' warn' : ''}`}>
              <header className="li-rule-hd">
                <span className="li-dot" style={{ background: r.source === '*' ? '#222' : sources.color(r.source) }} />
                <b>{r.source === '*' ? k('allSources') : sources.labelOfKey(r.source)}</b>
                {r.source === '*' ? <small>{k('allSourcesHint')}</small> : null}
                {r.source !== '*' && canEdit ? (
                  <button
                    type="button"
                    className="btn-ghost li-del"
                    onClick={() => void commit({ ...cfg, rules: cfg.rules.filter((x) => x.source !== r.source) })}
                  >
                    {k('remove')}
                  </button>
                ) : null}
              </header>

              <div className="li-grid">
                <label className="li-f">
                  <span>{k('status')}</span>
                  <select
                    value={r.status || ''}
                    disabled={!canEdit}
                    onChange={(e) => patchRule(r.source, (x) => ({ ...x, status: e.target.value || null }))}
                  >
                    <option value="">{k('statusAsIs')}</option>
                    {openStatuses.map((s) => (
                      <option key={s.key} value={s.key}>
                        {ls.label(s.key)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="li-f">
                  <span>{k('assignee')}</span>
                  <select
                    value={r.assign.mode}
                    disabled={!canEdit}
                    onChange={(e) =>
                      patchRule(r.source, (x) => ({
                        ...x,
                        assign: { mode: e.target.value as IntakeAssignMode, userIds: e.target.value === 'user' ? x.assign.userIds.slice(0, 1) : x.assign.userIds, departmentId: e.target.value === 'user' || e.target.value === 'none' ? null : x.assign.departmentId },
                      }))
                    }
                  >
                    {MODES.map((m) => (
                      <option key={m} value={m}>
                        {k(`mode.${m}`)}
                      </option>
                    ))}
                  </select>
                </label>

                {r.assign.mode === 'user' ? (
                  <label className="li-f">
                    <span>{k('employee')}</span>
                    <select
                      value={r.assign.userIds[0] || ''}
                      disabled={!canEdit}
                      onChange={(e) => patchRule(r.source, (x) => ({ ...x, assign: { ...x.assign, userIds: e.target.value ? [e.target.value] : [] } }))}
                    >
                      <option value="">{k('choose')}</option>
                      {staff.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.fullName}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}

                {r.assign.mode === 'round_robin' || r.assign.mode === 'least_loaded' ? (
                  <label className="li-f">
                    <span>{k('pool')}</span>
                    <select
                      value={pool}
                      disabled={!canEdit}
                      onChange={(e) =>
                        patchRule(r.source, (x) => ({
                          ...x,
                          assign: { ...x.assign, departmentId: e.target.value.startsWith('d:') ? e.target.value.slice(2) : null, userIds: e.target.value.startsWith('d:') ? [] : x.assign.userIds },
                        }))
                      }
                    >
                      <option value="users">{k('poolUsers')}</option>
                      {depts.map((d) => (
                        <option key={d.id} value={`d:${d.id}`}>
                          {k('poolDept', { name: d.name })}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>

              {(r.assign.mode === 'round_robin' || r.assign.mode === 'least_loaded') && !r.assign.departmentId ? (
                <div className="li-people" role="group" aria-label={k('poolUsers')}>
                  {staff.map((s) => {
                    const on = r.assign.userIds.includes(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        className={`li-chip${on ? ' on' : ''}`}
                        aria-pressed={on}
                        disabled={!canEdit}
                        onClick={() =>
                          patchRule(r.source, (x) => ({
                            ...x,
                            assign: { ...x.assign, userIds: on ? x.assign.userIds.filter((id) => id !== s.id) : [...x.assign.userIds, s.id] },
                          }))
                        }
                      >
                        {s.fullName}
                      </button>
                    );
                  })}
                  {!staff.length ? <span className="li-muted">{k('noStaff')}</span> : null}
                </div>
              ) : null}

              <p className={`li-note${problem ? ' warn' : ''}`}>
                {problem ? k(`problem.${problem}`) : k(`explain.${r.assign.mode}`, { name: staffName(r.assign.userIds[0] || '') })}
              </p>
            </section>
          );
        })}
      </div>

      {canEdit && addable.length ? (
        <form
          className="cs-stage-add"
          onSubmit={(e) => {
            e.preventDefault();
            if (!adding) return;
            void commit({ ...cfg, rules: [...cfg.rules, emptyRule(adding)] });
            setAdding('');
          }}
        >
          <select className="cs-stage-out li-add-sel" value={adding} onChange={(e) => setAdding(e.target.value)} aria-label={k('addFor')}>
            <option value="">{k('addFor')}</option>
            {addable.map((s) => (
              <option key={s.key} value={s.key}>
                {sources.labelOfKey(s.key)}
              </option>
            ))}
          </select>
          <button type="submit" className="btn-secondary" disabled={!adding}>
            {k('add')}
          </button>
        </form>
      ) : null}

      <section className="li-rule li-off">
        <header className="li-rule-hd">
          <b>{k('offHours')}</b>
          <small>{k('offHoursHint')}</small>
        </header>
        <div className="li-grid">
          <label className="li-f">
            <span>{k('offHoursMode')}</span>
            <select
              value={cfg.offHours.mode}
              disabled={!canEdit}
              onChange={(e) => void commit({ ...cfg, offHours: { mode: e.target.value as 'same' | 'user', userId: e.target.value === 'user' ? cfg.offHours.userId : null } })}
            >
              <option value="same">{k('offSame')}</option>
              <option value="user">{k('offUser')}</option>
            </select>
          </label>
          {cfg.offHours.mode === 'user' ? (
            <label className="li-f">
              <span>{k('duty')}</span>
              <select
                value={cfg.offHours.userId || ''}
                disabled={!canEdit}
                onChange={(e) => void commit({ ...cfg, offHours: { mode: 'user', userId: e.target.value || null } })}
              >
                <option value="">{k('choose')}</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        {cfg.offHours.mode === 'user' && !cfg.offHours.userId ? <p className="li-note warn">{k('problem.needDuty')}</p> : null}
      </section>

      {savedAt ? (
        <p className="li-saved" key={savedAt}>
          {k('saved')}
        </p>
      ) : null}
    </div>
  );
};
