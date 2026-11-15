/**
 * Настройки → «Настройка CRM»: справочники компании — статусы лидов (со своими «выиграно/проигрыш»),
 * причины проигрыша, правила обязательности, статусы проектов/этапы сделок, метки, валюты.
 * Каждая настройка хранится в одном месте; канбаны, списки и карточки читают те же API.
 * Менять может владелец или сотрудник с правом «Менять настройки компании» (canEdit).
 */
import { useDealPipelines } from '../projects/useDealPipelines';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAlertModal } from '../../contexts/AlertModalContext';
import {
  createCrmDictionaryItem,
  crmDictionaryItemUsage,
  deleteCrmDictionaryItem,
  reorderCrmDictionary,
  saveCrmRules,
  updateCrmDictionaryItem,
  type CrmDictionary,
  type CrmDictionaryItem,
  type CrmRules,
} from '../../api/crmDictionaries';
import { refreshCrmDictionary, setCrmRulesCache, useCrmDictionary, useCrmRules, useLeadSources, useLeadStatuses, useSaleStatuses, useTaskPriorities } from '../../hooks/useCrmDictionary';
import {
  createProjectStatus,
  deleteProjectStatus,
  fetchProjectStatuses,
  reorderProjectStatuses,
  updateProjectStatus,
  type ProjectStatusDefinition,
} from '../../api/project-statuses';
import {
  createProjectTagDefinition,
  deleteProjectTagDefinition,
  fetchProjectTagDefinitions,
  reorderProjectTagDefinitions,
  updateProjectTagDefinition,
  type ProjectTagDefinition,
} from '../../api/project-tags';
import {
  createProjectCurrencyDefinition,
  deleteProjectCurrencyDefinition,
  fetchProjectCurrencyDefinitions,
  reorderProjectCurrencyDefinitions,
  updateProjectCurrencyDefinition,
  type ProjectCurrencyDefinition,
} from '../../api/project-currencies';
import '../../components/leads/lostReason.css';
import { fetchLinkPresets, setLinkPreset, type LinkPresetState } from '../../api/automations';

type K = (key: string, o?: Record<string, unknown>) => string;
const useK = (): K => {
  const { t } = useTranslation();
  return (key, o) => t(`crm.settings.dict.${key}`, o) as string;
};

const P = {
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6',
  plus: 'M12 5v14M5 12h14',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  eyeOff: 'M3 3l18 18M10.6 10.6a3 3 0 0 0 4.2 4.2M9.9 5.1A10.4 10.4 0 0 1 12 5c6 0 10 7 10 7a17.6 17.6 0 0 1-3.2 3.9M6.6 6.6C3.9 8.4 2 12 2 12s4 7 10 7a9.9 9.9 0 0 0 4.4-1',
  star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z',
};
const Ic: React.FC<{ d: string; s?: number }> = ({ d, s = 13 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

export const Switch: React.FC<{ on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }> = ({ on, onChange, disabled, label }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={`cs-switch${on ? ' on' : ''}`} onClick={() => onChange(!on)}>
    <i />
  </button>
);

/** Кнопки «вверх / вниз / удалить» строки справочника. */
const RowTools: React.FC<{
  canEdit: boolean;
  first: boolean;
  last: boolean;
  onMove: (d: -1 | 1) => void;
  onDelete?: () => void;
  deleteTitle?: string;
  extra?: React.ReactNode;
  k: K;
}> = ({ canEdit, first, last, onMove, onDelete, deleteTitle, extra, k }) => (
  <span className="cs-stage-tools">
    {extra}
    <button type="button" className="btn-icon" disabled={!canEdit || first} onClick={() => onMove(-1)} aria-label={k('up')}>
      <Ic d={P.up} />
    </button>
    <button type="button" className="btn-icon" disabled={!canEdit || last} onClick={() => onMove(1)} aria-label={k('down')}>
      <Ic d={P.down} />
    </button>
    <button
      type="button"
      className="btn-icon btn-icon-danger"
      disabled={!canEdit || !onDelete}
      title={deleteTitle}
      onClick={onDelete}
      aria-label={k('delete')}
    >
      <Ic d={P.trash} />
    </button>
  </span>
);

const swap = <T,>(arr: T[], i: number, d: -1 | 1): T[] | null => {
  const j = i + d;
  if (j < 0 || j >= arr.length) return null;
  const next = [...arr];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
};

/* ===================== статусы лидов ===================== */

export const LeadStatusesPanel: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const k = useK();
  const { showAlert } = useAlertModal();
  const ls = useLeadStatuses();
  const rows = ls.all;
  const [newName, setNewName] = useState('');
  const [newOutcome, setNewOutcome] = useState<'' | 'won' | 'lost'>('');
  const [moveDlg, setMoveDlg] = useState<{ row: CrmDictionaryItem; count: number } | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    } finally {
      await refreshCrmDictionary('lead_status').catch(() => undefined);
    }
  };
  const move = (i: number, d: -1 | 1) => {
    const next = swap(rows, i, d);
    if (next) void run(() => reorderCrmDictionary('lead_status', next.map((r) => r.id)));
  };
  const remove = async (row: CrmDictionaryItem) => {
    try {
      const { count } = await crmDictionaryItemUsage('lead_status', row.id);
      if (count > 0) {
        setMoveDlg({ row, count });
        return;
      }
      await run(() => deleteCrmDictionaryItem('lead_status', row.id));
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    }
  };

  return (
    <div className="cs-dict">
      <p className="cs-stages-hint">{k('leadStatuses.hint')}</p>
      <div className="cs-funnel">
        {rows.map((r, i) => (
          <div key={r.id} className={`cs-stage cs-stage-wide${r.hidden ? ' is-hidden' : ''}`}>
            <span className="cs-stage-n">{String(i + 1).padStart(2, '0')}</span>
            <input
              type="color"
              className="cs-color"
              value={r.color}
              disabled={!canEdit}
              onChange={() => undefined}
              onBlur={(e) => e.target.value !== r.color && void run(() => updateCrmDictionaryItem('lead_status', r.id, { color: e.target.value }))}
              aria-label={k('color')}
            />
            <input
              key={`${r.id}:${r.label ?? ''}`}
              className="cs-stage-name"
              defaultValue={r.label ?? ''}
              placeholder={r.isBuiltIn ? ls.label(r.key) : ''}
              disabled={!canEdit}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v !== (r.label ?? '')) void run(() => updateCrmDictionaryItem('lead_status', r.id, { label: v || null }));
              }}
            />
            <select
              className="cs-stage-out"
              value={r.outcome || ''}
              disabled={!canEdit || r.isBuiltIn}
              title={r.isBuiltIn ? k('leadStatuses.builtInOutcome') : undefined}
              onChange={(e) => void run(() => updateCrmDictionaryItem('lead_status', r.id, { outcome: (e.target.value || null) as any }))}
            >
              <option value="">{k('outcome.open')}</option>
              <option value="won">{k('outcome.won')}</option>
              <option value="lost">{k('outcome.lost')}</option>
            </select>
            <RowTools
              k={k}
              canEdit={canEdit}
              first={i === 0}
              last={i === rows.length - 1}
              onMove={(d) => move(i, d)}
              onDelete={r.isBuiltIn ? undefined : () => void remove(r)}
              deleteTitle={r.isBuiltIn ? k('leadStatuses.builtInDelete') : undefined}
              extra={
                <button
                  type="button"
                  className="btn-icon"
                  disabled={!canEdit || ['new', 'won', 'lost'].includes(r.key)}
                  title={['new', 'won', 'lost'].includes(r.key) ? k('leadStatuses.cantHide') : r.hidden ? k('show') : k('hide')}
                  onClick={() => void run(() => updateCrmDictionaryItem('lead_status', r.id, { hidden: !r.hidden }))}
                  aria-label={r.hidden ? k('show') : k('hide')}
                >
                  <Ic d={r.hidden ? P.eyeOff : P.eye} />
                </button>
              }
            />
          </div>
        ))}
      </div>
      {canEdit ? (
        <form
          className="cs-stage-add"
          onSubmit={(e) => {
            e.preventDefault();
            const v = newName.trim();
            if (!v) return;
            void run(() => createCrmDictionaryItem('lead_status', { label: v, outcome: newOutcome || null, color: newOutcome === 'won' ? '#10b981' : newOutcome === 'lost' ? '#ef4444' : '#6366f1' })).then(() => {
              setNewName('');
              setNewOutcome('');
            });
          }}
        >
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={k('leadStatuses.newPlaceholder')} maxLength={80} />
          <select className="cs-stage-out" value={newOutcome} onChange={(e) => setNewOutcome(e.target.value as any)} aria-label={k('outcome.label')}>
            <option value="">{k('outcome.open')}</option>
            <option value="won">{k('outcome.won')}</option>
            <option value="lost">{k('outcome.lost')}</option>
          </select>
          <button type="submit" className="btn-secondary">
            <Ic d={P.plus} /> {k('add')}
          </button>
        </form>
      ) : null}

      {moveDlg ? (
        <MoveToDialog
          k={k}
          row={moveDlg.row}
          count={moveDlg.count}
          options={rows.filter((r) => r.id !== moveDlg.row.id)}
          labelOf={(key) => ls.label(key)}
          onCancel={() => setMoveDlg(null)}
          onConfirm={(moveTo) => {
            const row = moveDlg.row;
            setMoveDlg(null);
            void run(() => deleteCrmDictionaryItem('lead_status', row.id, moveTo));
          }}
        />
      ) : null}
    </div>
  );
};

/* ===================== статусы продаж ===================== */

/** Статусы продаж — встроенный набор: свои названия, цвета, порядок и видимость; смысл не меняется. */
const SALE_UNHIDEABLE = new Set(['new', 'confirmed']);

export const SaleStatusesPanel: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const k = useK();
  const { showAlert } = useAlertModal();
  const ss = useSaleStatuses();
  const rows = ss.all;
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    } finally {
      await refreshCrmDictionary('sale_status').catch(() => undefined);
    }
  };
  const move = (i: number, d: -1 | 1) => {
    const next = swap(rows, i, d);
    if (next) void run(() => reorderCrmDictionary('sale_status', next.map((r) => r.id)));
  };
  const meaning = (key: string) => k(`saleStatuses.meaning.${key}`);

  return (
    <div className="cs-dict">
      <p className="cs-stages-hint">{k('saleStatuses.hint')}</p>
      <div className="cs-funnel">
        {rows.map((r, i) => (
          <div key={r.id} className={`cs-stage cs-stage-wide${r.hidden ? ' is-hidden' : ''}`}>
            <span className="cs-stage-n">{String(i + 1).padStart(2, '0')}</span>
            <input
              type="color"
              className="cs-color"
              value={r.color}
              disabled={!canEdit || r.id.startsWith('builtin-')}
              onChange={() => undefined}
              onBlur={(e) => e.target.value !== r.color && void run(() => updateCrmDictionaryItem('sale_status', r.id, { color: e.target.value }))}
              aria-label={k('color')}
            />
            <input
              key={`${r.id}:${r.label ?? ''}`}
              className="cs-stage-name"
              defaultValue={r.label ?? ''}
              placeholder={ss.label(r.key)}
              disabled={!canEdit || r.id.startsWith('builtin-')}
              maxLength={80}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v !== (r.label ?? '')) void run(() => updateCrmDictionaryItem('sale_status', r.id, { label: v || null }));
              }}
            />
            <span className="cs-stage-out" style={{ border: 0, background: 'transparent', color: 'var(--fg-3)', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', alignSelf: 'center' }} title={k('saleStatuses.meaningHint')}>
              {meaning(r.key)}
            </span>
            <span className="cs-stage-tools">
              <button
                type="button"
                className="btn-icon"
                disabled={!canEdit || SALE_UNHIDEABLE.has(r.key)}
                title={SALE_UNHIDEABLE.has(r.key) ? k('saleStatuses.cantHide') : r.hidden ? k('show') : k('hide')}
                onClick={() => void run(() => updateCrmDictionaryItem('sale_status', r.id, { hidden: !r.hidden }))}
                aria-label={r.hidden ? k('show') : k('hide')}
              >
                <Ic d={r.hidden ? P.eyeOff : P.eye} />
              </button>
              <button type="button" className="btn-icon" disabled={!canEdit || i === 0} onClick={() => move(i, -1)} aria-label={k('up')}>
                <Ic d={P.up} />
              </button>
              <button type="button" className="btn-icon" disabled={!canEdit || i === rows.length - 1} onClick={() => move(i, 1)} aria-label={k('down')}>
                <Ic d={P.down} />
              </button>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

const MoveToDialog: React.FC<{
  k: K;
  row: CrmDictionaryItem;
  count: number;
  options: CrmDictionaryItem[];
  labelOf: (key: string) => string;
  onCancel: () => void;
  onConfirm: (moveTo: string) => void;
}> = ({ k, row, count, options, labelOf, onCancel, onConfirm }) => {
  const [target, setTarget] = useState(options.find((o) => o.outcome === row.outcome)?.key || options[0]?.key || '');
  return (
    <div className="lv-backdrop lr-back" role="dialog" aria-modal onMouseDown={onCancel}>
      <div className="lv-dialog lr-dialog" onMouseDown={(e) => e.stopPropagation()}>
        <h3>{k('moveTo.title', { name: labelOf(row.key) })}</h3>
        <p className="lr-sub">{k('moveTo.sub', { count })}</p>
        <label className="lr-note">
          <span>{k('moveTo.target')}</span>
          <select className="base-select" value={target} onChange={(e) => setTarget(e.target.value)}>
            {options.map((o) => (
              <option key={o.key} value={o.key}>
                {labelOf(o.key)}
              </option>
            ))}
          </select>
        </label>
        <div className="lr-foot">
          <button type="button" className="btn-secondary" onClick={onCancel}>
            {k('cancel')}
          </button>
          <button type="button" className="btn-danger" disabled={!target} onClick={() => onConfirm(target)}>
            {k('moveTo.confirm')}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ===================== причины проигрыша ===================== */

export const LostReasonsPanel: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const k = useK();
  const { showAlert, showConfirm } = useAlertModal();
  const { items: rows } = useCrmDictionary('lead_lost_reason');
  const [newName, setNewName] = useState('');
  const dict: CrmDictionary = 'lead_lost_reason';
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    } finally {
      await refreshCrmDictionary(dict).catch(() => undefined);
    }
  };
  const suggestions = (k('lostReasons.suggestions') || '')
    .split('|')
    .map((s) => s.trim())
    .filter((s) => s && !rows.some((r) => (r.label || '').toLowerCase() === s.toLowerCase()));
  const remove = async (r: CrmDictionaryItem) => {
    const { count } = await crmDictionaryItemUsage(dict, r.id).catch(() => ({ count: 0 }));
    if (count > 0) {
      const ok = await showConfirm(k('lostReasons.deleteUsed', { count }), { danger: true });
      if (!ok) return;
    }
    await run(() => deleteCrmDictionaryItem(dict, r.id));
  };
  return (
    <div className="cs-dict">
      <p className="cs-stages-hint">{k('lostReasons.hint')}</p>
      {rows.length ? (
        <div className="cs-funnel">
          {rows.map((r, i) => (
            <div key={r.id} className="cs-stage cs-stage-simple">
              <span className="cs-stage-n">{String(i + 1).padStart(2, '0')}</span>
              <input
                type="color"
                className="cs-color"
                value={r.color}
                disabled={!canEdit}
                onChange={() => undefined}
                onBlur={(e) => e.target.value !== r.color && void run(() => updateCrmDictionaryItem(dict, r.id, { color: e.target.value }))}
                aria-label={k('color')}
              />
              <input
                key={`${r.id}:${r.label ?? ''}`}
                className="cs-stage-name"
                defaultValue={r.label ?? ''}
                disabled={!canEdit}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v && v !== r.label) void run(() => updateCrmDictionaryItem(dict, r.id, { label: v }));
                }}
              />
              <RowTools
                k={k}
                canEdit={canEdit}
                first={i === 0}
                last={i === rows.length - 1}
                onMove={(d) => {
                  const next = swap(rows, i, d);
                  if (next) void run(() => reorderCrmDictionary(dict, next.map((x) => x.id)));
                }}
                onDelete={() => void remove(r)}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="cs-empty">{k('lostReasons.empty')}</div>
      )}
      {canEdit ? (
        <>
          <form
            className="cs-stage-add"
            onSubmit={(e) => {
              e.preventDefault();
              const v = newName.trim();
              if (v) void run(() => createCrmDictionaryItem(dict, { label: v, color: '#9a9a9a' })).then(() => setNewName(''));
            }}
          >
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={k('lostReasons.newPlaceholder')} maxLength={80} />
            <button type="submit" className="btn-secondary">
              <Ic d={P.plus} /> {k('add')}
            </button>
          </form>
          {suggestions.length ? (
            <div className="cs-suggest">
              <span>{k('lostReasons.suggestTitle')}</span>
              {suggestions.map((s) => (
                <button key={s} type="button" className="cs-chip" onClick={() => void run(() => createCrmDictionaryItem(dict, { label: s, color: '#9a9a9a' }))}>
                  + {s}
                </button>
              ))}
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
};

/* ===================== правила ===================== */

export const RulesPanel: React.FC<{ entity: 'lead' | 'deal'; canEdit: boolean }> = ({ entity, canEdit }) => {
  const k = useK();
  const { showAlert } = useAlertModal();
  const rules = useCrmRules();
  const { items: reasons } = useCrmDictionary('lead_lost_reason');
  const keys = entity === 'lead' ? (['lostReasonRequired', 'wonAmountRequired', 'wonContactRequired'] as const) : (['wonAmountRequired'] as const);
  const set = async (key: string, v: boolean) => {
    try {
      const saved = await saveCrmRules({ [entity]: { [key]: v } } as any);
      setCrmRulesCache(saved as CrmRules);
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    }
  };
  return (
    <div className="cs-dict">
      <p className="cs-stages-hint">{k('rules.hint')}</p>
      <div className="cs-group">
        {keys.map((key) => {
          const on = (rules[entity] as Record<string, boolean>)[key];
          const noReasons = entity === 'lead' && key === 'lostReasonRequired' && reasons.length === 0;
          return (
            <div key={key} className={`cs-row${on ? '' : ' off'}`}>
              <span className="cs-row-tx">
                <b>{k(`rules.${entity}.${key}`)}</b>
                <small>{noReasons ? k('rules.noReasons') : k(`rules.${entity}.${key}Hint`)}</small>
              </span>
              <span className="cs-pill">{on ? k('rules.required') : k('rules.optional')}</span>
              <Switch on={on} disabled={!canEdit} onChange={(v) => void set(key, v)} label={k(`rules.${entity}.${key}`)} />
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* ===================== статусы проектов / этапы сделок ===================== */

/** kind: 'project', 'deal' (основная воронка) или statusKind доп. воронки. */
export const ProjectStatusesPanel: React.FC<{ kind: string; canEdit: boolean; hideHint?: boolean }> = ({ kind, canEdit, hideHint }) => {
  const k = useK();
  const { showAlert } = useAlertModal();
  const [rows, setRows] = useState<ProjectStatusDefinition[]>([]);
  const [newName, setNewName] = useState('');
  const load = () =>
    fetchProjectStatuses(kind)
      .then((r) => setRows([...r].sort((a, b) => a.order - b.order)))
      .catch((e) => showAlert(e?.message || k('loadError'), { variant: 'error' }));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    } finally {
      await load();
    }
  };
  // у проектов встроенные названия зашиты в аналитику — меняются только цвет и порядок
  const renameLocked = (r: ProjectStatusDefinition) => kind === 'project' && r.isBuiltIn;
  return (
    <div className="cs-dict">
      {hideHint ? null : <p className="cs-stages-hint">{k(kind !== 'project' ? 'stages.hintDeal' : 'stages.hintProject')}</p>}
      <div className="cs-funnel">
        {rows.map((r, i) => (
          <div key={r.id} className="cs-stage">
            <span className="cs-stage-n">{String(i + 1).padStart(2, '0')}</span>
            <input
              type="color"
              className="cs-color"
              value={r.color}
              disabled={!canEdit}
              onChange={(e) => setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, color: e.target.value } : x)))}
              onBlur={(e) => void run(() => updateProjectStatus(r.id, { color: e.target.value }))}
              aria-label={k('color')}
            />
            <input
              key={`${r.id}:${r.value}`}
              className="cs-stage-name"
              defaultValue={r.value}
              disabled={!canEdit || renameLocked(r)}
              title={renameLocked(r) ? k('stages.builtInName') : undefined}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v && v !== r.value) void run(() => updateProjectStatus(r.id, { value: v }));
              }}
            />
            <select
              className="cs-stage-out"
              value={r.outcome || ''}
              disabled={!canEdit || r.isBuiltIn}
              title={r.isBuiltIn ? k('leadStatuses.builtInOutcome') : undefined}
              onChange={(e) => void run(() => updateProjectStatus(r.id, { outcome: (e.target.value || null) as any }))}
            >
              <option value="">{k('outcome.open')}</option>
              <option value="won">{k('outcome.won')}</option>
              <option value="lost">{k('outcome.lost')}</option>
            </select>
            <RowTools
              k={k}
              canEdit={canEdit}
              first={i === 0}
              last={i === rows.length - 1}
              onMove={(d) => {
                const next = swap(rows, i, d);
                if (next) void run(() => reorderProjectStatuses(next.map((x) => x.id), kind));
              }}
              onDelete={r.isBuiltIn ? undefined : () => void run(() => deleteProjectStatus(r.id))}
              deleteTitle={r.isBuiltIn ? k('leadStatuses.builtInDelete') : undefined}
            />
          </div>
        ))}
      </div>
      {canEdit ? (
        <form
          className="cs-stage-add"
          onSubmit={(e) => {
            e.preventDefault();
            const v = newName.trim();
            if (v) void run(() => createProjectStatus({ value: v, color: '#777777' }, kind)).then(() => setNewName(''));
          }}
        >
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={k('stages.newPlaceholder')} maxLength={64} />
          <button type="submit" className="btn-secondary">
            <Ic d={P.plus} /> {k('add')}
          </button>
        </form>
      ) : null}
    </div>
  );
};

/* ===================== метки (общие для проектов и сделок) ===================== */

export const ProjectTagsPanel: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const k = useK();
  const { showAlert, showConfirm } = useAlertModal();
  const [rows, setRows] = useState<ProjectTagDefinition[]>([]);
  const [newName, setNewName] = useState('');
  const load = () =>
    fetchProjectTagDefinitions()
      .then((r) => setRows([...r].sort((a, b) => a.order - b.order)))
      .catch((e) => showAlert(e?.message || k('loadError'), { variant: 'error' }));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    } finally {
      await load();
    }
  };
  return (
    <div className="cs-dict">
      <p className="cs-stages-hint">{k('tags.hint')}</p>
      {rows.length ? (
        <div className="cs-funnel">
          {rows.map((r, i) => (
            <div key={r.id} className="cs-stage cs-stage-simple">
              <span className="cs-stage-n">{String(i + 1).padStart(2, '0')}</span>
              <input
                type="color"
                className="cs-color"
                value={r.color}
                disabled={!canEdit}
                onChange={(e) => setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, color: e.target.value } : x)))}
                onBlur={(e) => void run(() => updateProjectTagDefinition(r.id, { color: e.target.value }))}
                aria-label={k('color')}
              />
              <input
                key={`${r.id}:${r.value}`}
                className="cs-stage-name"
                defaultValue={r.value}
                disabled={!canEdit}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v && v !== r.value) void run(() => updateProjectTagDefinition(r.id, { value: v }));
                }}
              />
              <RowTools
                k={k}
                canEdit={canEdit}
                first={i === 0}
                last={i === rows.length - 1}
                onMove={(d) => {
                  const next = swap(rows, i, d);
                  if (next) void run(() => reorderProjectTagDefinitions(next.map((x) => x.id)));
                }}
                onDelete={async () => {
                  const ok = await showConfirm(k('tags.deleteConfirm', { name: r.value }), { danger: true });
                  if (ok) void run(() => deleteProjectTagDefinition(r.id));
                }}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="cs-empty">{k('tags.empty')}</div>
      )}
      {canEdit ? (
        <form
          className="cs-stage-add"
          onSubmit={(e) => {
            e.preventDefault();
            const v = newName.trim();
            if (v) void run(() => createProjectTagDefinition({ value: v, color: '#6366f1' })).then(() => setNewName(''));
          }}
        >
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={k('tags.newPlaceholder')} maxLength={64} />
          <button type="submit" className="btn-secondary">
            <Ic d={P.plus} /> {k('add')}
          </button>
        </form>
      ) : null}
    </div>
  );
};

/* ===================== метки лидов ===================== */

export const LeadTagsPanel: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const k = useK();
  const { showAlert, showConfirm } = useAlertModal();
  const { items: rows } = useCrmDictionary('lead_tag');
  const [newName, setNewName] = useState('');
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    } finally {
      await refreshCrmDictionary('lead_tag').catch(() => undefined);
    }
  };
  const remove = async (r: CrmDictionaryItem) => {
    try {
      const { count } = await crmDictionaryItemUsage('lead_tag', r.id);
      const ok = await showConfirm(
        count > 0 ? k('leadTags.deleteUsed', { name: r.label || r.key, count }) : k('tags.deleteConfirm', { name: r.label || r.key }),
        { danger: true },
      );
      if (ok) await run(() => deleteCrmDictionaryItem('lead_tag', r.id));
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    }
  };
  return (
    <div className="cs-dict">
      <p className="cs-stages-hint">{k('leadTags.hint')}</p>
      {rows.length ? (
        <div className="cs-funnel">
          {rows.map((r, i) => (
            <div key={r.id} className={`cs-stage cs-stage-simple${r.hidden ? ' is-hidden' : ''}`}>
              <span className="cs-stage-n">{String(i + 1).padStart(2, '0')}</span>
              <input
                type="color"
                className="cs-color"
                value={r.color}
                disabled={!canEdit}
                onChange={() => undefined}
                onBlur={(e) => e.target.value !== r.color && void run(() => updateCrmDictionaryItem('lead_tag', r.id, { color: e.target.value }))}
                aria-label={k('color')}
              />
              <input
                key={`${r.id}:${r.label ?? ''}`}
                className="cs-stage-name"
                defaultValue={r.label ?? ''}
                disabled={!canEdit}
                maxLength={80}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v && v !== (r.label ?? '')) void run(() => updateCrmDictionaryItem('lead_tag', r.id, { label: v }));
                }}
              />
              <RowTools
                k={k}
                canEdit={canEdit}
                first={i === 0}
                last={i === rows.length - 1}
                onMove={(d) => {
                  const next = swap(rows, i, d);
                  if (next) void run(() => reorderCrmDictionary('lead_tag', next.map((x) => x.id)));
                }}
                onDelete={() => void remove(r)}
                extra={
                  <button
                    type="button"
                    className="btn-icon"
                    disabled={!canEdit}
                    title={r.hidden ? k('show') : k('leadTags.hideHint')}
                    onClick={() => void run(() => updateCrmDictionaryItem('lead_tag', r.id, { hidden: !r.hidden }))}
                    aria-label={r.hidden ? k('show') : k('hide')}
                  >
                    <Ic d={r.hidden ? P.eyeOff : P.eye} />
                  </button>
                }
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="cs-empty">{k('leadTags.empty')}</div>
      )}
      {canEdit ? (
        <form
          className="cs-stage-add"
          onSubmit={(e) => {
            e.preventDefault();
            const v = newName.trim();
            if (v) void run(() => createCrmDictionaryItem('lead_tag', { label: v, color: '#6366f1' })).then(() => setNewName(''));
          }}
        >
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={k('leadTags.newPlaceholder')} maxLength={80} />
          <button type="submit" className="btn-secondary">
            <Ic d={P.plus} /> {k('add')}
          </button>
        </form>
      ) : null}
    </div>
  );
};

/* ===================== валюты компании ===================== */

export const CurrenciesPanel: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const k = useK();
  const { showAlert } = useAlertModal();
  const [rows, setRows] = useState<ProjectCurrencyDefinition[]>([]);
  const [code, setCode] = useState('');
  const load = () =>
    fetchProjectCurrencyDefinitions()
      .then((r) => setRows([...r].sort((a, b) => a.order - b.order)))
      .catch((e) => showAlert(e?.message || k('loadError'), { variant: 'error' }));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    } finally {
      await load();
    }
  };
  return (
    <div className="cs-dict">
      <p className="cs-stages-hint">{k('currencies.hint')}</p>
      <div className="cs-funnel">
        {rows.map((r, i) => (
          <div key={r.id} className="cs-stage cs-stage-cur">
            <span className="cs-stage-n">{String(i + 1).padStart(2, '0')}</span>
            <b className="cs-cur-code">{r.code}</b>
            <input
              key={`${r.id}:${r.label ?? ''}`}
              className="cs-stage-name"
              defaultValue={r.label ?? ''}
              placeholder={k('currencies.labelPlaceholder')}
              disabled={!canEdit}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v !== (r.label ?? '')) void run(() => updateProjectCurrencyDefinition(r.id, { label: v }));
              }}
            />
            <button
              type="button"
              className={`cs-default${r.isDefault ? ' on' : ''}`}
              disabled={!canEdit || r.isDefault}
              onClick={() => void run(() => updateProjectCurrencyDefinition(r.id, { isDefault: true }))}
            >
              <Ic d={P.star} s={12} /> {r.isDefault ? k('currencies.default') : k('currencies.makeDefault')}
            </button>
            <RowTools
              k={k}
              canEdit={canEdit}
              first={i === 0}
              last={i === rows.length - 1}
              onMove={(d) => {
                const next = swap(rows, i, d);
                if (next) void run(() => reorderProjectCurrencyDefinitions(next.map((x) => x.id)));
              }}
              onDelete={r.isDefault || rows.length <= 1 ? undefined : () => void run(() => deleteProjectCurrencyDefinition(r.id))}
              deleteTitle={r.isDefault ? k('currencies.cantDeleteDefault') : undefined}
            />
          </div>
        ))}
      </div>
      {canEdit ? (
        <form
          className="cs-stage-add"
          onSubmit={(e) => {
            e.preventDefault();
            const v = code.trim().toUpperCase();
            if (!/^[A-Z]{3}$/.test(v)) {
              showAlert(k('currencies.badCode'), { variant: 'error' });
              return;
            }
            void run(() => createProjectCurrencyDefinition({ code: v })).then(() => setCode(''));
          }}
        >
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder={k('currencies.newPlaceholder')} maxLength={3} />
          <button type="submit" className="btn-secondary">
            <Ic d={P.plus} /> {k('add')}
          </button>
        </form>
      ) : null}
    </div>
  );
};

/* ===================== связки модулей (готовые автоматизации) ===================== */

const LINK_FLOW: Record<string, [string, string]> = {
  lead_won_create_deal: ['lead', 'deal'],
  lead_won_create_project: ['lead', 'project'],
  lead_won_create_sale: ['lead', 'sale'],
  deal_won_create_sale: ['deal', 'sale'],
  deal_won_create_project: ['deal', 'project'],
  project_created_media_folder: ['project', 'media'],
};

export const LinksPanel: React.FC<{ canEdit: boolean; isEnabled: (key: string) => boolean }> = ({ canEdit, isEnabled }) => {
  const k = useK();
  const { showAlert } = useAlertModal();
  const [rows, setRows] = useState<LinkPresetState[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const dealPipes = useDealPipelines(isEnabled('deals'));
  useEffect(() => {
    fetchLinkPresets()
      .then(setRows)
      .catch((e) => {
        setRows([]);
        showAlert(e?.message || k('loadError'), { variant: 'error' });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toggle = async (key: string, on: boolean, opts: { pipelineId?: string | null } = {}) => {
    setBusy(key);
    try {
      const saved = await setLinkPreset(key, on, opts);
      setRows((prev) => (prev || []).map((r) => (r.key === key ? saved : r)));
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };
  if (!rows) return <div className="cs-loading">…</div>;
  return (
    <div className="cs-dict">
      <p className="cs-stages-hint">{k('links.hint')}</p>
      <div className="cs-group">
        {rows.map((r) => {
          const available = !r.needs || isEnabled(r.needs);
          const [from, to] = LINK_FLOW[r.key] || ['', ''];
          return (
            <div key={r.key} className={`cs-row cs-link${r.enabled && available ? '' : ' off'}`}>
              <span className="cs-row-tx">
                <b>
                  {k(`links.when.${r.key}`)} <span className="cs-link-arrow">→</span> {k(`links.then.${r.key}`)}
                </b>
                <small>
                  {!available ? k(`links.needs.${r.needs}`) : k(`links.desc.${r.key}`)}
                  {r.enabled && r.automationId ? (
                    <>
                      {' · '}
                      <a href={`/automations/${r.automationId}`}>{k('links.open')}</a>
                    </>
                  ) : null}
                </small>
                {r.enabled && r.lastError ? <small className="cs-link-err">{k('links.lastError', { error: r.lastError })}</small> : null}
                {r.pipelineId !== undefined && available && dealPipes.pipelines.length > 1 ? (
                  <select
                    className="cs-stage-out cs-link-pipe"
                    value={r.pipelineId ?? ''}
                    disabled={!canEdit || busy === r.key}
                    aria-label={k('links.pipeline')}
                    onChange={(e) => void toggle(r.key, r.enabled, { pipelineId: e.target.value || null })}
                  >
                    {dealPipes.pipelines.map((p) => (
                      <option key={p.id ?? 'main'} value={p.id ?? ''}>
                        {k('links.pipelineOption', { name: dealPipes.nameOf(p) })}
                      </option>
                    ))}
                  </select>
                ) : null}
              </span>
              <span className="cs-pill">{k(`links.entity.${from}`)} → {k(`links.entity.${to}`)}</span>
              <Switch
                on={r.enabled && available}
                disabled={!canEdit || !available || busy === r.key}
                onChange={(v) => void toggle(r.key, v)}
                label={k(`links.when.${r.key}`)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* ===================== источники лидов ===================== */

export const LeadSourcesPanel: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const k = useK();
  const { showAlert, showConfirm } = useAlertModal();
  const src = useLeadSources();
  const rows = src.all;
  const [newName, setNewName] = useState('');
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    } finally {
      await refreshCrmDictionary('lead_source').catch(() => undefined);
    }
  };
  const remove = async (r: CrmDictionaryItem) => {
    try {
      const { count } = await crmDictionaryItemUsage('lead_source', r.id);
      const name = src.labelOfKey(r.key);
      const ok = await showConfirm(count > 0 ? k('leadSources.deleteUsed', { name, count }) : k('tags.deleteConfirm', { name }), { danger: true });
      if (ok) await run(() => deleteCrmDictionaryItem('lead_source', r.id));
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    }
  };
  const fixed = new Set(['manual', 'other']);
  return (
    <div className="cs-dict">
      <p className="cs-stages-hint">{k('leadSources.hint')}</p>
      <div className="cs-funnel">
        {rows.map((r, i) => (
          <div key={r.id} className={`cs-stage cs-stage-simple${r.hidden ? ' is-hidden' : ''}`}>
            <span className="cs-stage-n">{String(i + 1).padStart(2, '0')}</span>
            <input
              type="color"
              className="cs-color"
              value={r.color}
              disabled={!canEdit}
              onChange={() => undefined}
              onBlur={(e) => e.target.value !== r.color && void run(() => updateCrmDictionaryItem('lead_source', r.id, { color: e.target.value }))}
              aria-label={k('color')}
            />
            <input
              key={`${r.id}:${r.label ?? ''}`}
              className="cs-stage-name"
              defaultValue={r.label ?? ''}
              placeholder={r.isBuiltIn ? src.labelOfKey(r.key) : ''}
              title={r.isBuiltIn && r.aliases?.length ? k('leadSources.aliases', { list: [r.key, ...r.aliases].join(', ') }) : undefined}
              disabled={!canEdit}
              maxLength={80}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v === (r.label ?? '')) return;
                if (!v && !r.isBuiltIn) return;
                void run(() => updateCrmDictionaryItem('lead_source', r.id, { label: v || null }));
              }}
            />
            <RowTools
              k={k}
              canEdit={canEdit}
              first={i === 0}
              last={i === rows.length - 1}
              onMove={(d) => {
                const next = swap(rows, i, d);
                if (next) void run(() => reorderCrmDictionary('lead_source', next.map((x) => x.id)));
              }}
              onDelete={r.isBuiltIn ? undefined : () => void remove(r)}
              deleteTitle={r.isBuiltIn ? k('leadSources.builtInDelete') : undefined}
              extra={
                <button
                  type="button"
                  className="btn-icon"
                  disabled={!canEdit || fixed.has(r.key)}
                  title={fixed.has(r.key) ? k('leadSources.cantHide') : r.hidden ? k('show') : k('leadSources.hideHint')}
                  onClick={() => void run(() => updateCrmDictionaryItem('lead_source', r.id, { hidden: !r.hidden }))}
                  aria-label={r.hidden ? k('show') : k('hide')}
                >
                  <Ic d={r.hidden ? P.eyeOff : P.eye} />
                </button>
              }
            />
          </div>
        ))}
      </div>
      {canEdit ? (
        <form
          className="cs-stage-add"
          onSubmit={(e) => {
            e.preventDefault();
            const v = newName.trim();
            if (v) void run(() => createCrmDictionaryItem('lead_source', { label: v, color: '#0ea5e9' })).then(() => setNewName(''));
          }}
        >
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={k('leadSources.newPlaceholder')} maxLength={80} />
          <button type="submit" className="btn-secondary">
            <Ic d={P.plus} /> {k('add')}
          </button>
        </form>
      ) : null}
    </div>
  );
};

/* ===================== задачи: приоритеты и типы ===================== */

export const TaskDictionariesPanel: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const k = useK();
  const { showAlert, showConfirm } = useAlertModal();
  const tp = useTaskPriorities();
  const { items: types } = useCrmDictionary('task_type');
  const [newType, setNewType] = useState('');
  const run = async (dict: 'task_priority' | 'task_type', fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    } finally {
      await refreshCrmDictionary(dict).catch(() => undefined);
    }
  };
  const removeType = async (r: CrmDictionaryItem) => {
    try {
      const { count } = await crmDictionaryItemUsage('task_type', r.id);
      const name = r.label || r.key;
      const ok = await showConfirm(count > 0 ? k('taskTypes.deleteUsed', { name, count }) : k('tags.deleteConfirm', { name }), { danger: true });
      if (ok) await run('task_type', () => deleteCrmDictionaryItem('task_type', r.id));
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    }
  };
  return (
    <div className="cs-dict">
      <p className="cs-stages-hint">{k('taskPriorities.hint')}</p>
      <div className="cs-funnel">
        {tp.all.map((r, i) => (
          <div key={r.id} className={`cs-stage cs-stage-simple${r.hidden ? ' is-hidden' : ''}`}>
            <span className="cs-stage-n">{String(i + 1).padStart(2, '0')}</span>
            <input
              type="color"
              className="cs-color"
              value={r.color}
              disabled={!canEdit || r.id.startsWith('builtin-')}
              onChange={() => undefined}
              onBlur={(e) => e.target.value !== r.color && void run('task_priority', () => updateCrmDictionaryItem('task_priority', r.id, { color: e.target.value }))}
              aria-label={k('color')}
            />
            <input
              key={`${r.id}:${r.label ?? ''}`}
              className="cs-stage-name"
              defaultValue={r.label ?? ''}
              placeholder={tp.label(r.key)}
              disabled={!canEdit || r.id.startsWith('builtin-')}
              maxLength={80}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v !== (r.label ?? '')) void run('task_priority', () => updateCrmDictionaryItem('task_priority', r.id, { label: v || null }));
              }}
            />
            <RowTools
              k={k}
              canEdit={canEdit && !r.id.startsWith('builtin-')}
              first={i === 0}
              last={i === tp.all.length - 1}
              onMove={(d) => {
                const next = swap(tp.all, i, d);
                if (next) void run('task_priority', () => reorderCrmDictionary('task_priority', next.map((x) => x.id)));
              }}
              deleteTitle={k('taskPriorities.cantDelete')}
              extra={
                <button
                  type="button"
                  className="btn-icon"
                  disabled={!canEdit || r.key === 'Обычный' || r.id.startsWith('builtin-')}
                  title={r.key === 'Обычный' ? k('taskPriorities.cantHide') : r.hidden ? k('show') : k('hide')}
                  onClick={() => void run('task_priority', () => updateCrmDictionaryItem('task_priority', r.id, { hidden: !r.hidden }))}
                  aria-label={r.hidden ? k('show') : k('hide')}
                >
                  <Ic d={r.hidden ? P.eyeOff : P.eye} />
                </button>
              }
            />
          </div>
        ))}
      </div>

      <p className="cs-stages-hint" style={{ marginTop: 22 }}>{k('taskTypes.hint')}</p>
      {types.length ? (
        <div className="cs-funnel">
          {types.map((r, i) => (
            <div key={r.id} className={`cs-stage cs-stage-simple${r.hidden ? ' is-hidden' : ''}`}>
              <span className="cs-stage-n">{String(i + 1).padStart(2, '0')}</span>
              <input
                type="color"
                className="cs-color"
                value={r.color}
                disabled={!canEdit}
                onChange={() => undefined}
                onBlur={(e) => e.target.value !== r.color && void run('task_type', () => updateCrmDictionaryItem('task_type', r.id, { color: e.target.value }))}
                aria-label={k('color')}
              />
              <input
                key={`${r.id}:${r.label ?? ''}`}
                className="cs-stage-name"
                defaultValue={r.label ?? ''}
                disabled={!canEdit}
                maxLength={80}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v && v !== (r.label ?? '')) void run('task_type', () => updateCrmDictionaryItem('task_type', r.id, { label: v }));
                }}
              />
              <RowTools
                k={k}
                canEdit={canEdit}
                first={i === 0}
                last={i === types.length - 1}
                onMove={(d) => {
                  const next = swap(types, i, d);
                  if (next) void run('task_type', () => reorderCrmDictionary('task_type', next.map((x) => x.id)));
                }}
                onDelete={() => void removeType(r)}
                extra={
                  <button
                    type="button"
                    className="btn-icon"
                    disabled={!canEdit}
                    title={r.hidden ? k('show') : k('taskTypes.hideHint')}
                    onClick={() => void run('task_type', () => updateCrmDictionaryItem('task_type', r.id, { hidden: !r.hidden }))}
                    aria-label={r.hidden ? k('show') : k('hide')}
                  >
                    <Ic d={r.hidden ? P.eyeOff : P.eye} />
                  </button>
                }
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="cs-empty">{k('taskTypes.empty')}</div>
      )}
      {canEdit ? (
        <form
          className="cs-stage-add"
          onSubmit={(e) => {
            e.preventDefault();
            const v = newType.trim();
            if (v) void run('task_type', () => createCrmDictionaryItem('task_type', { label: v, color: '#64748b' })).then(() => setNewType(''));
          }}
        >
          <input value={newType} onChange={(e) => setNewType(e.target.value)} placeholder={k('taskTypes.newPlaceholder')} maxLength={80} />
          <button type="submit" className="btn-secondary">
            <Ic d={P.plus} /> {k('add')}
          </button>
        </form>
      ) : null}
    </div>
  );
};
