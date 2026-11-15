/**
 * Настройки → «Настройка CRM» → Проект/Сделка → Шаблоны.
 * Шаблон подставляет в новый проект/сделку описание, статус, сумму, валюту, метки и задачи
 * (срок — «через N дней» от создания, чек-лист). Менять — владелец или право «Менять настройки компании».
 */
import { useDealPipelines } from '../projects/useDealPipelines';
import { useTaskPriorities } from '../../hooks/useCrmDictionary';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useAlertModal } from '../../contexts/AlertModalContext';
import {
  createProjectTemplate,
  deleteProjectTemplate,
  EMPTY_TEMPLATE_PAYLOAD,
  fetchProjectTemplates,
  reorderProjectTemplates,
  updateProjectTemplate,
  type ProjectTemplate,
  type ProjectTemplatePayload,
  type ProjectTemplateTask,
  type TemplateKind,
} from '../../api/projectTemplates';
import { fetchProjectStatuses, type ProjectStatusDefinition } from '../../api/project-statuses';
import { fetchProjectTagDefinitions, type ProjectTagDefinition } from '../../api/project-tags';
import { fetchProjectCurrencyDefinitions, type ProjectCurrencyDefinition } from '../../api/project-currencies';


const TaskRow: React.FC<{
  task: ProjectTemplateTask;
  onChange: (t: ProjectTemplateTask) => void;
  onRemove: () => void;
  onMove: (d: -1 | 1) => void;
  first: boolean;
  last: boolean;
  k: (key: string, o?: Record<string, unknown>) => string;
  priorityLabel: (p: string) => string;
  priorityKeys: string[];
}> = ({ task, onChange, onRemove, onMove, first, last, k, priorityLabel, priorityKeys }) => (
  <div className="pt-task">
    <div className="pt-task-row">
      <input
        className="cs-stage-name"
        value={task.title}
        placeholder={k('taskTitle')}
        maxLength={300}
        onChange={(e) => onChange({ ...task, title: e.target.value })}
      />
      <select className="cs-stage-out" value={task.priority} onChange={(e) => onChange({ ...task, priority: e.target.value })} aria-label={k('priorityLabel')}>
        {(priorityKeys.includes(task.priority) ? priorityKeys : [...priorityKeys, task.priority]).map((p) => (
          <option key={p} value={p}>
            {priorityLabel(p)}
          </option>
        ))}
      </select>
      <label className="pt-offset" title={k('offsetHint')}>
        <span>{k('dueIn')}</span>
        <input
          type="number"
          min={0}
          max={3650}
          value={task.offsetDays ?? ''}
          placeholder="—"
          onChange={(e) => onChange({ ...task, offsetDays: e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value) || 0)) })}
        />
        <span>{k('days')}</span>
      </label>
      <span className="cs-stage-tools">
        <button type="button" className="btn-icon" disabled={first} onClick={() => onMove(-1)} aria-label={k('up')}>
          ↑
        </button>
        <button type="button" className="btn-icon" disabled={last} onClick={() => onMove(1)} aria-label={k('down')}>
          ↓
        </button>
        <button type="button" className="btn-icon btn-icon-danger" onClick={onRemove} aria-label={k('removeTask')}>
          ×
        </button>
      </span>
    </div>
    <textarea
      className="pt-check"
      rows={Math.min(5, Math.max(1, task.checklist.length + 1))}
      value={task.checklist.join('\n')}
      placeholder={k('checklistPlaceholder')}
      onChange={(e) => onChange({ ...task, checklist: e.target.value.split('\n') })}
    />
  </div>
);

const Editor: React.FC<{
  kind: TemplateKind;
  initial: { name: string; payload: ProjectTemplatePayload };
  statuses: ProjectStatusDefinition[];
  tags: ProjectTagDefinition[];
  currencies: ProjectCurrencyDefinition[];
  onSave: (v: { name: string; payload: ProjectTemplatePayload }) => Promise<void>;
  onCancel: () => void;
  k: (key: string, o?: Record<string, unknown>) => string;
}> = ({ kind, initial, statuses: projectStatuses, tags, currencies, onSave, onCancel, k }) => {
  const { t } = useTranslation();
  const [name, setName] = useState(initial.name);
  const [p, setP] = useState<ProjectTemplatePayload>(initial.payload);
  // шаблон сделки: воронка и этапы этой воронки
  const dealPipes = useDealPipelines(kind === 'deal');
  const [pipeStatuses, setPipeStatuses] = useState<ProjectStatusDefinition[] | null>(null);
  const pipeKind = kind === 'deal' ? dealPipes.statusKindOf(p.pipelineId ?? null) : null;
  useEffect(() => {
    if (!pipeKind) return;
    let alive = true;
    fetchProjectStatuses(pipeKind)
      .then((s) => alive && setPipeStatuses([...s].sort((a, b) => a.order - b.order)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [pipeKind]);
  const statuses = kind === 'deal' && pipeStatuses ? pipeStatuses : projectStatuses;
  const [busy, setBusy] = useState(false);
  // приоритеты — по справочнику компании (названия, порядок, скрытые не предлагаются)
  const taskPrio = useTaskPriorities();
  const priorityLabel = (pr: string) => taskPrio.label(pr);
  const priorityKeys = taskPrio.visible.map((x) => x.key);
  const setTask = (i: number, task: ProjectTemplateTask) => setP((x) => ({ ...x, tasks: x.tasks.map((tt, j) => (j === i ? task : tt)) }));
  const moveTask = (i: number, d: -1 | 1) =>
    setP((x) => {
      const j = i + d;
      if (j < 0 || j >= x.tasks.length) return x;
      const next = [...x.tasks];
      [next[i], next[j]] = [next[j], next[i]];
      return { ...x, tasks: next };
    });
  const toggleTag = (v: string) => setP((x) => ({ ...x, tags: x.tags.includes(v) ? x.tags.filter((y) => y !== v) : [...x.tags, v] }));

  return (
    <form
      className="pt-editor"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        setBusy(true);
        const clean: ProjectTemplatePayload = {
          ...p,
          media: p.media?.folder ? { folder: true, subfolders: p.media.subfolders.map((x) => x.trim()).filter(Boolean) } : { folder: false, subfolders: [] },
          tasks: p.tasks
            .map((tt) => ({ ...tt, title: tt.title.trim(), checklist: tt.checklist.map((c) => c.trim()).filter(Boolean) }))
            .filter((tt) => tt.title),
        };
        void onSave({ name: name.trim(), payload: clean }).finally(() => setBusy(false));
      }}
    >
      <div className="pt-grid">
        <label className="pt-f pt-wide">
          <span>{k('name')}</span>
          <input className="cs-stage-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required autoFocus />
        </label>
        {kind === 'deal' && dealPipes.pipelines.length > 1 ? (
          <label className="pt-f">
            <span>{t('crm.deals.pipelines.label')}</span>
            <select
              className="cs-stage-out"
              value={p.pipelineId ?? ''}
              onChange={(e) => setP((x) => ({ ...x, pipelineId: e.target.value || null, status: null }))}
            >
              {dealPipes.pipelines.map((pp) => (
                <option key={pp.id ?? 'main'} value={pp.id ?? ''}>
                  {dealPipes.nameOf(pp)}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="pt-f">
          <span>{k(kind === 'deal' ? 'stage' : 'status')}</span>
          <select className="cs-stage-out" value={p.status || ''} onChange={(e) => setP((x) => ({ ...x, status: e.target.value || null }))}>
            <option value="">{k('statusDefault')}</option>
            {statuses.map((s) => (
              <option key={s.id} value={s.value}>
                {s.value}
              </option>
            ))}
          </select>
        </label>
        <label className="pt-f">
          <span>{k('amount')}</span>
          <span className="pt-money">
            <input
              className="cs-stage-name"
              type="number"
              min={0}
              value={p.amount || ''}
              placeholder="0"
              onChange={(e) => setP((x) => ({ ...x, amount: Math.max(0, Number(e.target.value) || 0) }))}
            />
            <select className="cs-stage-out" value={p.currency || ''} onChange={(e) => setP((x) => ({ ...x, currency: e.target.value || null }))}>
              <option value="">{k('currencyDefault')}</option>
              {currencies.map((c) => (
                <option key={c.id} value={c.code}>
                  {c.code}
                </option>
              ))}
            </select>
          </span>
        </label>
        <label className="pt-f pt-wide">
          <span>{k('description')}</span>
          <textarea className="pt-desc" rows={3} value={p.description} onChange={(e) => setP((x) => ({ ...x, description: e.target.value }))} />
        </label>
        {tags.length ? (
          <div className="pt-f pt-wide">
            <span>{k('tags')}</span>
            <div className="pt-tags">
              {tags.map((tg) => (
                <button
                  key={tg.id}
                  type="button"
                  className={`pt-tag${p.tags.includes(tg.value) ? ' on' : ''}`}
                  style={{ ['--c' as string]: tg.color }}
                  onClick={() => toggleTag(tg.value)}
                >
                  <i />
                  {tg.value}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <div className="pt-media">
        <label className="pt-media-on">
          <input
            type="checkbox"
            checked={!!p.media?.folder}
            onChange={(e) => setP((x) => ({ ...x, media: { folder: e.target.checked, subfolders: x.media?.subfolders || [] } }))}
          />
          <span>
            <b>{k('mediaFolder')}</b>
            <small>{k('mediaFolderHint')}</small>
          </span>
        </label>
        {p.media?.folder ? (
          <label className="pt-f pt-wide">
            <span>{k('mediaSubfolders')}</span>
            <textarea
              className="pt-desc"
              rows={Math.min(6, Math.max(2, (p.media?.subfolders.length || 0) + 1))}
              value={(p.media?.subfolders || []).join('\n')}
              placeholder={k('mediaSubfoldersPlaceholder')}
              onChange={(e) => setP((x) => ({ ...x, media: { folder: true, subfolders: e.target.value.split('\n') } }))}
            />
          </label>
        ) : null}
      </div>

      <div className="pt-tasks-hd">
        <b>{k('tasks')}</b>
        <small>{k('tasksHint')}</small>
      </div>
      {p.tasks.length ? (
        p.tasks.map((task, i) => (
          <TaskRow
            key={i}
            task={task}
            k={k}
            priorityLabel={priorityLabel}
            priorityKeys={priorityKeys}
            first={i === 0}
            last={i === p.tasks.length - 1}
            onChange={(tt) => setTask(i, tt)}
            onMove={(d) => moveTask(i, d)}
            onRemove={() => setP((x) => ({ ...x, tasks: x.tasks.filter((_, j) => j !== i) }))}
          />
        ))
      ) : (
        <div className="cs-empty">{k('noTasks')}</div>
      )}
      <button
        type="button"
        className="btn-secondary pt-addtask"
        onClick={() => setP((x) => ({ ...x, tasks: [...x.tasks, { title: '', priority: 'Обычный', offsetDays: null, checklist: [] }] }))}
      >
        + {k('addTask')}
      </button>

      <div className="pt-actions">
        <button type="button" className="btn-secondary" onClick={onCancel}>
          {t('crm.common.cancel')}
        </button>
        <button type="submit" className="btn-primary" disabled={busy || !name.trim()}>
          {busy ? '…' : t('crm.common.save')}
        </button>
      </div>
    </form>
  );
};

export const ProjectTemplatesPanel: React.FC<{ kind: TemplateKind; canEdit: boolean }> = ({ kind, canEdit }) => {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.projects.templates.${key}`, o) as string;
  const { showAlert, showConfirm } = useAlertModal();
  const navigate = useNavigate();
  const [rows, setRows] = useState<ProjectTemplate[]>([]);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [statuses, setStatuses] = useState<ProjectStatusDefinition[]>([]);
  const [tags, setTags] = useState<ProjectTagDefinition[]>([]);
  const [currencies, setCurrencies] = useState<ProjectCurrencyDefinition[]>([]);

  const load = () =>
    fetchProjectTemplates(kind)
      .then(setRows)
      .catch((e) => showAlert(e?.message || k('loadError'), { variant: 'error' }));
  useEffect(() => {
    setEditing(null);
    void load();
    fetchProjectStatuses(kind).then((s) => setStatuses([...s].sort((a, b) => a.order - b.order))).catch(() => undefined);
    fetchProjectTagDefinitions().then((s) => setTags([...s].sort((a, b) => a.order - b.order))).catch(() => undefined);
    fetchProjectCurrencyDefinitions().then((s) => setCurrencies([...s].sort((a, b) => a.order - b.order))).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  const save = async (id: string | 'new', v: { name: string; payload: ProjectTemplatePayload }) => {
    try {
      if (id === 'new') await createProjectTemplate({ kind, ...v });
      else await updateProjectTemplate(id, v);
      setEditing(null);
      await load();
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    }
  };
  const move = async (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    setRows(next);
    await reorderProjectTemplates(kind, next.map((r) => r.id)).catch(() => undefined);
  };
  const editorProps = { kind, statuses, tags, currencies, k, onCancel: () => setEditing(null) };
  const newPath = kind === 'deal' ? '/deals/new' : '/projects/new';

  return (
    <div className="cs-dict">
      <p className="cs-stages-hint">{k(kind === 'deal' ? 'hintDeal' : 'hint')}</p>
      {rows.length ? (
        <div className="cs-funnel">
          {rows.map((r, i) =>
            editing === r.id ? (
              <Editor key={r.id} {...editorProps} initial={{ name: r.name, payload: { ...EMPTY_TEMPLATE_PAYLOAD, ...r.payload } }} onSave={(v) => save(r.id, v)} />
            ) : (
              <div key={r.id} className="cs-stage pt-row">
                <span className="cs-stage-n">{String(i + 1).padStart(2, '0')}</span>
                <span className="pt-row-main">
                  <b>{r.name}</b>
                  <small>
                    {k('tasksCount', { count: r.payload?.tasks?.length || 0 })}
                    {r.payload?.status ? ` · ${r.payload.status}` : ''}
                    {r.payload?.amount ? ` · ${r.payload.amount.toLocaleString()} ${r.payload.currency || ''}` : ''}
                  </small>
                </span>
                <span className="cs-stage-tools">
                  <button type="button" className="btn-secondary btn-sm" onClick={() => navigate(`${newPath}?template=${r.id}`)}>
                    {k('createFrom')}
                  </button>
                  {canEdit ? (
                    <>
                      <button type="button" className="btn-secondary btn-sm" onClick={() => setEditing(r.id)}>
                        {k('edit')}
                      </button>
                      <button type="button" className="btn-icon" disabled={i === 0} onClick={() => void move(i, -1)} aria-label={k('up')}>
                        ↑
                      </button>
                      <button type="button" className="btn-icon" disabled={i === rows.length - 1} onClick={() => void move(i, 1)} aria-label={k('down')}>
                        ↓
                      </button>
                      <button
                        type="button"
                        className="btn-icon btn-icon-danger"
                        aria-label={k('delete')}
                        onClick={async () => {
                          if (!(await showConfirm(k('deleteConfirm', { name: r.name }), { danger: true }))) return;
                          await deleteProjectTemplate(r.id).catch((e) => showAlert(e?.message || k('saveError'), { variant: 'error' }));
                          await load();
                        }}
                      >
                        ×
                      </button>
                    </>
                  ) : null}
                </span>
              </div>
            ),
          )}
        </div>
      ) : editing !== 'new' ? (
        <div className="cs-empty">{k(kind === 'deal' ? 'emptyDeal' : 'empty')}</div>
      ) : null}
      {editing === 'new' ? (
        <Editor {...editorProps} initial={{ name: '', payload: { ...EMPTY_TEMPLATE_PAYLOAD } }} onSave={(v) => save('new', v)} />
      ) : canEdit ? (
        <button type="button" className="btn-secondary pt-new" onClick={() => setEditing('new')}>
          + {k('new')}
        </button>
      ) : null}
    </div>
  );
};
