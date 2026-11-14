import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAlertModal } from '../../contexts/AlertModalContext';
import {
  fetchProjectTables,
  createProjectTable,
  updateProjectTable,
  deleteProjectTable,
  type ProjectTable,
} from '../../api/projectTables';
import {
  defaultProjectsViewSettings,
  loadTableViewSettings,
  saveTableViewSettings,
  type ProjectsViewSettings,
  type ProjectsViewType,
} from './projectsViewSettings';
import { DEALS_VIEW_KEY, type ProjectsKind } from './projectsKind';
import { ProjectTableMembersSection } from '../../components/projects/ProjectTableMembersSection';

type Props = {
  currentType: ProjectsViewType;
  activeTableId: string;
  onOpenType: (type: ProjectsViewType) => void;
  onTableChange: (tableId: string) => void;
  onSettingsChange: (settings: ProjectsViewSettings) => void;
  onTablesChange?: (tables: ProjectTable[]) => void;
  projectCount?: number;
  /** 'deal' — та же панель у сделок: без «таблиц проектов» и календаря. */
  kind?: ProjectsKind;
};

type KanbanFieldKey = NonNullable<ProjectsViewSettings['kanbanCardFields']>[number];

const VIEW_TYPES: ProjectsViewType[] = ['table', 'kanban', 'calendar'];

const KANBAN_FIELD_OPTIONS: Array<{
  key: KanbanFieldKey;
  labelKey: string;
  previewKey: string;
}> = [
  { key: 'owner', labelKey: 'crm.projects.viewsBar.fields.owner', previewKey: 'crm.projects.viewsBar.preview.owner' },
  { key: 'amount', labelKey: 'crm.projects.viewsBar.fields.amount', previewKey: 'crm.projects.viewsBar.preview.amount' },
  { key: 'progress', labelKey: 'crm.projects.viewsBar.fields.progress', previewKey: 'crm.projects.viewsBar.preview.progress' },
  { key: 'created', labelKey: 'crm.projects.viewsBar.fields.created', previewKey: 'crm.projects.viewsBar.preview.created' },
  { key: 'priority', labelKey: 'crm.projects.viewsBar.fields.priority', previewKey: 'crm.projects.viewsBar.preview.priority' },
  { key: 'tags', labelKey: 'crm.projects.viewsBar.fields.tags', previewKey: 'crm.projects.viewsBar.preview.tags' },
  { key: 'deadline', labelKey: 'crm.projects.viewsBar.fields.deadline', previewKey: 'crm.projects.viewsBar.preview.deadline' },
];

export const ProjectsViewsBar: React.FC<Props> = ({
  currentType,
  activeTableId,
  onOpenType,
  onTableChange,
  onSettingsChange,
  onTablesChange,
  projectCount,
  kind = 'project',
}) => {
  const isDeal = kind === 'deal';
  // у сделок таблиц нет — настройки вида храним под отдельным ключом
  const viewKey = isDeal ? DEALS_VIEW_KEY : activeTableId;
  const viewTypes = isDeal ? VIEW_TYPES.filter((v) => v !== 'calendar') : VIEW_TYPES;
  const { t } = useTranslation();
  const { showAlert, showConfirm, showPrompt } = useAlertModal();

  const [tables, setTables] = useState<ProjectTable[]>([]);
  const [tablesLoading, setTablesLoading] = useState(true);
  const [tableMenuId, setTableMenuId] = useState<string | null>(null);
  const [tableMenuPosition, setTableMenuPosition] = useState({ top: 0, left: 0 });

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState<ProjectsViewSettings>({});
  const [kanbanEntity, setKanbanEntity] = useState<'deal' | 'subdeal'>('deal');
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    if (isDeal) {
      setTablesLoading(false);
      return () => {
        alive = false;
      };
    }
    setTablesLoading(true);
    fetchProjectTables()
      .then((list) => {
        if (!alive) return;
        setTables(list);
        onTablesChange?.(list);
      })
      .catch((e) => console.error('Ошибка загрузки таблиц проектов:', e))
      .finally(() => {
        if (alive) setTablesLoading(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const menuOpen = Boolean(tableMenuId);
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current && !menuRef.current.contains(target)) {
        setTableMenuId(null);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  const settings = useMemo(
    () =>
      viewKey
        ? loadTableViewSettings(viewKey, currentType)
        : defaultProjectsViewSettings(currentType),
    [viewKey, currentType],
  );

  useEffect(() => {
    onSettingsChange(settings);
  }, [settings, onSettingsChange]);

  const activeTable = tables.find((tbl) => tbl.id === activeTableId) || null;

  const openSettings = () => {
    setSettingsDraft(settings);
    setSettingsOpen(true);
  };


  const saveSettings = () => {
    if (viewKey) {
      saveTableViewSettings(viewKey, currentType, settingsDraft);
    }
    onSettingsChange({ ...defaultProjectsViewSettings(currentType), ...settingsDraft });
    setSettingsOpen(false);
  };

  const createTable = async () => {
    const name = await showPrompt({
      title: t('crm.projects.viewsBar.prompts.tableNameTitle', 'Новая таблица'),
      label: t('crm.projects.viewsBar.prompts.tableName', 'Название'),
      placeholder: t('crm.projects.views.table'),
      confirmLabel: t('crm.common.create', 'Создать'),
    });
    if (!name) return;
    try {
      const created = await createProjectTable({ name });
      const next = [...tables, created];
      setTables(next);
      onTablesChange?.(next);
      onTableChange(created.id);
    } catch (e: any) {
      showAlert(e?.message || 'Не удалось создать таблицу', { title: 'Ошибка', variant: 'error' });
    }
  };

  const renameTable = async (table: ProjectTable) => {
    setTableMenuId(null);
    const name = await showPrompt({
      title: t('crm.projects.viewsBar.prompts.renameTableTitle', 'Переименовать таблицу'),
      label: t('crm.projects.viewsBar.prompts.tableName', 'Название'),
      placeholder: table.name,
      confirmLabel: t('crm.common.save'),
    });
    if (!name) return;
    try {
      const updated = await updateProjectTable(table.id, { name });
      const next = tables.map((tbl) => (tbl.id === table.id ? updated : tbl));
      setTables(next);
      onTablesChange?.(next);
    } catch (e: any) {
      showAlert(e?.message || 'Не удалось переименовать таблицу', { title: 'Ошибка', variant: 'error' });
    }
  };

  const removeTable = async (table: ProjectTable) => {
    setTableMenuId(null);
    const ok = await showConfirm(
      t('crm.projects.viewsBar.confirm.deleteTable', {
        name: table.name,
        defaultValue: 'Удалить таблицу «{{name}}»? Проекты будут перенесены в основную таблицу.',
      }) as string,
      {
        title: t('crm.projects.viewsBar.confirm.deleteTableTitle', { defaultValue: 'Удаление' }) as string,
        confirmLabel: t('crm.common.delete') as string,
        cancelLabel: t('crm.common.cancel') as string,
        danger: true,
      },
    );
    if (!ok) return;
    try {
      await deleteProjectTable(table.id);
      const next = tables.filter((tbl) => tbl.id !== table.id);
      setTables(next);
      onTablesChange?.(next);
      if (activeTableId === table.id) {
        const main = next.find((tbl) => tbl.slug === 'main');
        if (main) onTableChange(main.id);
      }
    } catch (e: any) {
      showAlert(e?.message || 'Не удалось удалить таблицу', { title: 'Ошибка', variant: 'error' });
    }
  };

  const tabIcon = (type: ProjectsViewType) => {
    if (type === 'table') return (
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden><rect x="1" y="1" width="14" height="14" rx="2" /><path d="M1 5h14M5 5v10" /></svg>
    );
    if (type === 'kanban') return (
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden><rect x="1" y="1" width="4" height="14" rx="1" /><rect x="6" y="1" width="4" height="10" rx="1" /><rect x="11" y="1" width="4" height="12" rx="1" /></svg>
    );
    return (
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden><rect x="1" y="2" width="14" height="13" rx="2" /><path d="M1 6h14M5 1v2M11 1v2" /></svg>
    );
  };

  return (
    <>
      <div data-tour="projects-views" className="lv-view-tabs">
        {isDeal ? (
          <button className="lv-view-tab active" type="button">
            {t('crm.deals.title')}
            {typeof projectCount === 'number' && <span className="badge">{projectCount}</span>}
          </button>
        ) : tablesLoading && tables.length === 0 ? (
          <span className="text-[11px] text-slate-400 px-2">…</span>
        ) : (
          tables.map((table) => (
            <div key={table.id} className="group relative flex items-center">
              <button
                className={`lv-view-tab${activeTableId === table.id ? ' active' : ''}`}
                type="button"
                onClick={() => onTableChange(table.id)}
              >
                {table.name}
                {activeTableId === table.id && typeof projectCount === 'number' && (
                  <span className="badge">{projectCount}</span>
                )}
              </button>
              {table.slug !== 'main' && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const rect = (e.currentTarget as HTMLButtonElement).getBoundingClientRect();
                    setTableMenuPosition({
                      top: rect.bottom + 6,
                      left: Math.min(rect.left, window.innerWidth - 240),
                    });
                    setTableMenuId((prev) => (prev === table.id ? null : table.id));
                  }}
                  className={`lv-view-tab-menu-btn${tableMenuId === table.id ? ' visible' : ''}`}
                  title={t('crm.projects.viewsBar.menu.tabMenu')}
                >
                  ···
                </button>
              )}
            </div>
          ))
        )}
        {!isDeal && (
          <button
            type="button"
            className="lv-view-tabs-add"
            title={t('crm.projects.viewsBar.menu.newTableTab', 'Новая таблица')}
            onClick={() => void createTable()}
          >
            +
          </button>
        )}

        <div className="lv-view-tabs-sep" aria-hidden />

        {viewTypes.map((type) => (
          <button
            key={type}
            className={`lv-view-tab${currentType === type ? ' active' : ''}`}
            type="button"
            onClick={() => onOpenType(type)}
          >
            {tabIcon(type)}
            {t(
              type === 'table'
                ? 'crm.projects.views.table'
                : type === 'kanban'
                  ? 'crm.projects.views.kanban'
                  : 'crm.projects.views.calendar',
            )}
          </button>
        ))}

        <button
          type="button"
          className="lv-view-tabs-add"
          data-tour="projects-settings"
          title={t('crm.projects.viewsBar.menu.settings')}
          onClick={openSettings}
        >
          ⚙
        </button>
      </div>

      {menuOpen && (
        <div
          ref={menuRef}
          className="fixed w-56 rounded-2xl border border-slate-200 bg-white shadow-2xl p-2 z-[1400]"
          style={{ top: tableMenuPosition.top, left: tableMenuPosition.left }}
        >
          <button
            type="button"
            onClick={() => {
              const table = tables.find((tbl) => tbl.id === tableMenuId);
              if (table) void renameTable(table);
            }}
            className="w-full text-left px-2 py-1.5 text-[11px] rounded-lg text-slate-700 hover:bg-slate-100"
          >
            {t('crm.projects.viewsBar.menu.renameTable', 'Переименовать')}
          </button>
          <button
            type="button"
            onClick={() => {
              const table = tables.find((tbl) => tbl.id === tableMenuId);
              if (table) void removeTable(table);
            }}
            className="w-full text-left px-2 py-1.5 text-[11px] rounded-lg text-[#9a1f31] hover:bg-[#fbecef]"
          >
            {t('crm.projects.viewsBar.menu.deleteTable', 'Удалить')}
          </button>
        </div>
      )}

      {settingsOpen && (
        <div className="lv-backdrop fixed inset-0 z-[8500] bg-black/35">
          <button
            type="button"
            aria-label={t('crm.projects.viewsBar.settings.close')}
            className="absolute inset-0 h-full w-full cursor-default"
            onClick={() => setSettingsOpen(false)}
          />
          <div className="lv-sheet-right absolute right-0 top-0 h-screen w-full max-w-2xl border-l border-slate-200 bg-white shadow-2xl">
            <div className="h-full overflow-y-auto p-5">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">
                  {t('crm.projects.viewsBar.settings.title')}
                </h3>
                <div className="text-[12px] text-slate-500">{activeTable?.name || ''}</div>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="h-7 w-7 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100"
              >
                ×
              </button>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 mb-4">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Тип вида
              </label>
              <div className="mt-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900">
                {currentType === 'table'
                  ? t('crm.projects.views.table')
                  : currentType === 'kanban'
                    ? t('crm.projects.views.kanban')
                    : t('crm.projects.views.calendar')}
              </div>
            </div>

            {/* Статусы, метки и валюты — общие настройки компании: одно место, Настройки → «Настройка CRM» */}
            <div className="rounded-2xl border border-slate-200 p-4 mb-4">
              <div className="text-sm font-semibold text-slate-800">
                {t('crm.projects.viewsBar.settings.dictMovedTitle')}
              </div>
              <div className="mt-1 text-[12px] text-slate-500">
                {t('crm.projects.viewsBar.settings.dictMovedHint')}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <a className="btn-secondary" href={`/settings?tab=structure&ent=${isDeal ? 'deal' : 'project'}&sub=statuses`}>
                  {t('crm.projects.viewsBar.settings.dictMovedStatuses')}
                </a>
                <a className="btn-secondary" href="/settings?tab=structure&ent=project&sub=tags">
                  {t('crm.projects.viewsBar.settings.dictMovedTags')}
                </a>
                <a className="btn-secondary" href="/settings?tab=structure&ent=money&sub=currencies">
                  {t('crm.projects.viewsBar.settings.dictMovedCurrencies')}
                </a>
              </div>
            </div>

            {activeTable && activeTable.slug !== 'main' && (
              <div className="mb-4">
                <ProjectTableMembersSection tableId={activeTable.id} />
              </div>
            )}

            {currentType === 'kanban' && (
              <div className="space-y-4 rounded-2xl border border-slate-200 p-4">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-semibold text-slate-800">
                    {t('crm.projects.viewsBar.settings.kanbanCardTitle')}
                  </div>
                </div>
                <div className="inline-flex rounded-xl border border-slate-300 bg-white p-1">
                  <button
                    type="button"
                    onClick={() => setKanbanEntity('deal')}
                    className={`px-4 py-1.5 text-xs rounded-lg ${kanbanEntity === 'deal' ? 'bg-[#d8eef7] text-slate-900 border border-[#72c3db]' : 'text-slate-600'}`}
                  >
                    Deal
                  </button>
                  <button
                    type="button"
                    onClick={() => setKanbanEntity('subdeal')}
                    className={`px-4 py-1.5 text-xs rounded-lg ${kanbanEntity === 'subdeal' ? 'bg-[#d8eef7] text-slate-900 border border-[#72c3db]' : 'text-slate-600'}`}
                  >
                    Sub-deal
                  </button>
                </div>
                <div className="text-xs text-slate-600">
                  {t('crm.projects.viewsBar.settings.kanbanFieldsHint')}
                </div>
                <div className="flex flex-wrap gap-2">
                  {KANBAN_FIELD_OPTIONS.map((field) => {
                    const list = settingsDraft.kanbanCardFields || [];
                    const checked = list.includes(field.key);
                  return (
                      <button
                        key={field.key}
                        type="button"
                        onClick={() =>
                          setSettingsDraft((prev) => {
                            const current = prev.kanbanCardFields || [];
                            return {
                              ...prev,
                              kanbanCardFields: checked
                                ? current.filter((item) => item !== field.key)
                                : [...current, field.key],
                            };
                          })
                        }
                        className={`rounded-lg border px-2.5 py-1.5 text-xs transition ${
                          checked
                            ? 'border-[#72c3db] bg-[#d8eef7] text-slate-900'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {t(field.labelKey)}
                      </button>
                    );
                  })}
                </div>

                <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4">
                  <div className="mx-auto max-w-sm rounded-2xl border border-slate-300 bg-white p-3">
                    <div className="text-sm font-semibold text-slate-800 mb-2">
                      {t('crm.projects.viewsBar.settings.previewTitle')}
                    </div>
                    <div className="space-y-1.5">
                      {(settingsDraft.kanbanCardFields || []).length ? (
                        (settingsDraft.kanbanCardFields || []).map((fieldKey) => {
                          const option = KANBAN_FIELD_OPTIONS.find((item) => item.key === fieldKey);
                          if (!option) return null;
                          return (
                            <div key={fieldKey} className="inline-flex mr-1 mb-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-700">
                              {t(option.previewKey)}
                            </div>
                          );
                        })
                      ) : (
                        <div className="text-xs text-slate-500">
                          {t('crm.projects.viewsBar.settings.previewEmpty')}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {currentType === 'calendar' && (
              <div className="space-y-3 rounded-2xl border border-slate-200 p-4">
                <div className="text-sm font-semibold text-slate-800">
                  {t('crm.projects.viewsBar.settings.calendarFilterTitle')}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      calendarImportantOnly: !prev.calendarImportantOnly,
                    }))
                  }
                  className={`w-full flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                    settingsDraft.calendarImportantOnly
                      ? 'border-[#72c3db] bg-[#d8eef7] text-slate-900'
                      : 'border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  {t('crm.projects.viewsBar.settings.calendarImportantOnly')}
                  <span>
                    {settingsDraft.calendarImportantOnly
                      ? t('crm.projects.viewsBar.settings.enabled')
                      : t('crm.projects.viewsBar.settings.disabled')}
                  </span>
                </button>
              </div>
            )}

            {currentType === 'table' && (
              <div className="space-y-3 rounded-2xl border border-slate-200 p-4">
                <div className="text-sm font-semibold text-slate-800">
                  {t('crm.projects.viewsBar.settings.densityTitle', 'Плотность строк')}
                </div>
                <div className="text-xs text-slate-600">
                  {t(
                    'crm.projects.viewsBar.settings.densityHint',
                    'Высота строк таблицы. Настройка сохраняется в этом браузере.',
                  )}
                </div>
                <div className="inline-flex rounded-xl border border-slate-300 bg-white p-1">
                  {(['compact', 'comfortable', 'spacious'] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setSettingsDraft((prev) => ({ ...prev, density: d }))}
                      className={`px-4 py-1.5 text-xs rounded-lg ${
                        (settingsDraft.density || 'comfortable') === d
                          ? 'bg-[#d8eef7] text-slate-900 border border-[#72c3db]'
                          : 'text-slate-600'
                      }`}
                    >
                      {d === 'compact'
                        ? t('crm.projects.viewsBar.settings.densityCompact', 'Компактно')
                        : d === 'comfortable'
                          ? t('crm.projects.viewsBar.settings.densityComfortable', 'Обычно')
                          : t('crm.projects.viewsBar.settings.densitySpacious', 'Просторно')}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="px-3 py-1.5 text-xs rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100"
              >
                {t('crm.common.cancel')}
              </button>
              <button
                type="button"
                onClick={saveSettings}
                className="px-3 py-1.5 text-xs rounded-xl bg-[#222222] text-white hover:bg-black"
              >
                {t('crm.common.save')}
              </button>
            </div>
          </div>
          </div>
        </div>
      )}
    </>
  );
};
