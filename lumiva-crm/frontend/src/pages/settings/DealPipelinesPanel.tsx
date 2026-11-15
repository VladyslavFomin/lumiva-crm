/**
 * Настройка CRM → Сделка → Воронки: основная воронка + свои (например «Опт» и «Розница»). У каждой —
 * свои этапы (тот же редактор этапов). Новая воронка получает копию этапов основной. Удаление воронки
 * со сделками — с переносом сделок в другую воронку.
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAlertModal } from '../../contexts/AlertModalContext';
import { createDealPipeline, deleteDealPipeline, renameDealPipeline } from '../../api/dealPipelines';
import { refreshDealPipelines, useDealPipelines } from '../projects/useDealPipelines';
import { ProjectStatusesPanel } from './CrmDictionariesPanels';
import '../projects/dealPipelines.css';

export const DealPipelinesPanel: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.deals.pipelines.${key}`, o) as string;
  const { showAlert, showConfirm, showPrompt } = useAlertModal();
  const { pipelines, nameOf } = useDealPipelines();
  const [selected, setSelected] = useState<string | null>(null);
  const [moveDlg, setMoveDlg] = useState<{ id: string; count: number; to: string } | null>(null);
  const current = pipelines.find((p) => (p.id ?? null) === selected) ?? pipelines[0];

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    } finally {
      await refreshDealPipelines().catch(() => undefined);
    }
  };

  const add = async () => {
    const name = await showPrompt({ title: k('addTitle'), label: k('addHint'), defaultValue: '', confirmLabel: k('add') });
    if (!name?.trim()) return;
    await run(async () => {
      const p = await createDealPipeline(name.trim());
      setSelected(p.id);
    });
  };
  const rename = async () => {
    if (!current?.id) return;
    const name = await showPrompt({ title: k('renameTitle'), label: k('name'), defaultValue: current.name || '', confirmLabel: t('crm.common.save') });
    if (!name?.trim() || name.trim() === current.name) return;
    await run(() => renameDealPipeline(current.id!, name.trim()));
  };
  const remove = async () => {
    if (!current?.id) return;
    if (current.dealsCount > 0) {
      setMoveDlg({ id: current.id, count: current.dealsCount, to: 'main' });
      return;
    }
    const ok = await showConfirm(k('deleteConfirm', { name: current.name }), { danger: true });
    if (!ok) return;
    await run(async () => {
      await deleteDealPipeline(current.id!);
      setSelected(null);
    });
  };

  if (!current) return <div className="cs-loading">…</div>;
  return (
    <div className="cs-dict">
      <p className="cs-stages-hint">{k('hint')}</p>
      <div className="dp-tabs" role="tablist">
        {pipelines.map((p) => {
          const on = (p.id ?? null) === (current.id ?? null);
          return (
            <button key={p.id ?? 'main'} type="button" role="tab" aria-selected={on} className={`dp-tab${on ? ' on' : ''}`} onClick={() => setSelected(p.id)}>
              {nameOf(p)}
              <span className="dp-n">{p.dealsCount}</span>
            </button>
          );
        })}
        {canEdit ? (
          <button type="button" className="dp-tab" onClick={() => void add()}>
            + {k('add')}
          </button>
        ) : null}
      </div>
      {current.id && canEdit ? (
        <div className="dp-actions">
          <button type="button" className="btn-ghost" onClick={() => void rename()}>
            {k('rename')}
          </button>
          <button type="button" className="btn-ghost dp-danger" onClick={() => void remove()}>
            {k('delete')}
          </button>
        </div>
      ) : null}
      <p className="cs-stages-hint">{current.id ? k('stagesHintOwn', { name: nameOf(current) }) : k('stagesHintMain')}</p>
      <ProjectStatusesPanel key={current.statusKind} kind={current.statusKind} canEdit={canEdit} hideHint />

      {moveDlg ? (
        <div className="lv-backdrop fixed inset-0 z-[10080] flex items-center justify-center p-4 bg-black/35 backdrop-blur-sm" onClick={() => setMoveDlg(null)}>
          <div className="lv-dialog dp-move bg-white rounded-2xl shadow-xl" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h3>{k('moveTitle')}</h3>
            <p>{k('moveText', { count: moveDlg.count })}</p>
            <select className="cs-stage-out" value={moveDlg.to} onChange={(e) => setMoveDlg({ ...moveDlg, to: e.target.value })}>
              {pipelines
                .filter((p) => p.id !== moveDlg.id)
                .map((p) => (
                  <option key={p.id ?? 'main'} value={p.id ?? 'main'}>
                    {nameOf(p)}
                  </option>
                ))}
            </select>
            <div className="dp-move-actions">
              <button type="button" className="btn-secondary" onClick={() => setMoveDlg(null)}>
                {t('crm.common.cancel')}
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  const d = moveDlg;
                  setMoveDlg(null);
                  void run(async () => {
                    await deleteDealPipeline(d.id, d.to);
                    setSelected(null);
                  });
                }}
              >
                {k('moveConfirm')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
