import React, { useEffect, useMemo, useState } from 'react';
import { rotateMonFirst, useWeekStart, weekOffset } from '../../utils/companyFormat';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { MainLayout } from '../../layout/MainLayout';
import {
  fetchCustomObjects,
  fetchCustomObjectFields,
  fetchCustomObjectRecords,
  createCustomObjectRecord,
  refreshWorkspaceAiColumn,
  type CustomObject,
  type CustomObjectField,
  type CustomObjectRecord,
} from '../../api/customObjects';
import { WorkspaceViewTabs } from '../../components/workspace/WorkspaceViewTabs';
import { useWorkspaceViewAccess } from '../../workspace/useWorkspaceViewAccess';
import { getWorkspaceTableKind } from '../../workspace/workspaceTableKind';
import { dayKeysFromStartEndStrings, parseToLocalYMD, toLocalDateKey } from '../../utils/calendarLocalDates';

export const WorkspaceCalendarViewPage: React.FC = () => {
  const { t } = useTranslation();
  const { objectId = '' } = useParams();
  useWorkspaceViewAccess(objectId, 'calendar');
  const [fields, setFields] = useState<CustomObjectField[]>([]);
  const [objectMeta, setObjectMeta] = useState<CustomObject['meta'] | null>(null);
  const [records, setRecords] = useState<CustomObjectRecord[]>([]);
  const [activeRecord, setActiveRecord] = useState<CustomObjectRecord | null>(null);
  const [aiBusyKey, setAiBusyKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'month' | 'week'>('month');
  const [anchorDate, setAnchorDate] = useState<Date>(new Date());
  const [search, setSearch] = useState('');
  const [dateFieldKey, setDateFieldKey] = useState('');
  const [visibleFieldKeys, setVisibleFieldKeys] = useState<string[]>([]);
  const [showTime, setShowTime] = useState(true);
  const [showNewModal, setShowNewModal] = useState(false);
  const [newRecordName, setNewRecordName] = useState('');
  const [creatingRecord, setCreatingRecord] = useState(false);

  useEffect(() => {
    if (!objectId) return;
    setLoading(true);
    Promise.all([fetchCustomObjectFields(objectId), fetchCustomObjects().catch(() => [] as CustomObject[])])
      .then(async ([loadedFields, objects]) => {
        const object = objects.find((item) => item.id === objectId);
        const enrich =
          getWorkspaceTableKind(object?.meta as Record<string, unknown> | null) === 'board';
        const res = await fetchCustomObjectRecords(objectId, undefined, {
          enrichColumnBindings: enrich,
        });
        setFields(loadedFields.filter((field) => field.isActive));
        setRecords(res.items);
        setObjectMeta((object?.meta as Record<string, any> | null) || null);
      })
      .finally(() => setLoading(false));
  }, [objectId]);

  const cardTitleField = useMemo(() => {
    const saved = String((objectMeta as Record<string, any> | null)?.kanban?.cardTitleField || '').trim();
    if (saved) return saved;
    return (
      fields.find((field) => field.key === 'name')?.key ||
      fields.find((field) => field.key === 'title')?.key ||
      ''
    );
  }, [fields, objectMeta]);
  /** Порядок полей в схеме: 1-я дата — начало (заказ и т.п.), 2-я — конец (доставка); диапазон по обеим. */
  const customDateFieldKeys = useMemo(
    () =>
      fields
        .filter((field) => field.type === 'date' || field.type === 'datetime')
        .map((field) => field.key),
    [fields],
  );
  const activeDateFieldKeys = useMemo(
    () => (dateFieldKey && customDateFieldKeys.includes(dateFieldKey) ? [dateFieldKey] : customDateFieldKeys),
    [customDateFieldKeys, dateFieldKey],
  );
  const resolveSystemValue = (record: CustomObjectRecord, key: string) => {
    if (key === '$record.id') return record.id;
    if (key === '$record.externalId') return record.externalId || '';
    if (key === '$record.createdAt') return record.createdAt || '';
    if (key === '$record.updatedAt') return record.updatedAt || '';
    return '';
  };
  const resolveFieldText = (record: CustomObjectRecord, key: string) => {
    if (!key) return '';
    const raw = key.startsWith('$record.') ? resolveSystemValue(record, key) : record.values?.[key];
    if (raw === undefined || raw === null) return '';
    if (Array.isArray(raw)) return raw.map((value) => String(value)).join(', ');
    if (typeof raw === 'object') return '';
    return String(raw).trim();
  };
  const resolveEventTitle = (record: CustomObjectRecord) =>
    resolveFieldText(record, cardTitleField) ||
    String(record.values?.name || record.values?.title || record.id);
  /** Ключи дней (локальные YYYY-MM-DD), в которые попадает запись. */
  const pickDayKeysForRecord = (record: CustomObjectRecord): string[] => {
    if (activeDateFieldKeys.length >= 2) {
      const startRaw = resolveFieldText(record, activeDateFieldKeys[0]);
      const endRaw = resolveFieldText(record, activeDateFieldKeys[1]);
      if (startRaw || endRaw) {
        return dayKeysFromStartEndStrings(startRaw || endRaw, endRaw || startRaw);
      }
    }
    if (activeDateFieldKeys.length === 1) {
      const startRaw = resolveFieldText(record, activeDateFieldKeys[0]);
      if (startRaw) {
        return dayKeysFromStartEndStrings(startRaw, null);
      }
    }
    const created = record.createdAt;
    if (!created) return [];
    const k = toLocalDateKey(created);
    return k ? [k] : [];
  };
  const renderRecordValue = (value: any): string => {
    if (value === undefined || value === null || value === '') return '—';
    if (Array.isArray(value)) return value.map((item) => String(item)).join(', ') || '—';
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  };

  const displayFields = useMemo(
    () => fields.filter((field) => !activeDateFieldKeys.includes(field.key) && field.key !== cardTitleField),
    [fields, activeDateFieldKeys, cardTitleField],
  );
  const selectedDisplayFields = useMemo(
    () => displayFields.filter((field) => visibleFieldKeys.includes(field.key)).slice(0, 4),
    [displayFields, visibleFieldKeys],
  );
  const formatDateValue = (raw: unknown, includeTime = false) => {
    const value = String(raw ?? '').trim();
    if (!value) return '';
    const parsed = parseToLocalYMD(value);
    if (!parsed) return value;
    const dateLabel = new Date(parsed.y, parsed.m - 1, parsed.d).toLocaleDateString(undefined, {
      day: 'numeric', month: 'short', year: 'numeric',
    });
    if (!includeTime || !value.includes('T')) return dateLabel;
    const time = value.match(/T(\d{2}):(\d{2})/);
    if (!time || (time[1] === '00' && time[2] === '00')) return dateLabel;
    return `${dateLabel}, ${time[1]}:${time[2]}`;
  };
  const formatRecordDate = (record: CustomObjectRecord) => {
    const key = activeDateFieldKeys[0];
    return key ? formatDateValue(record.values?.[key], showTime) : formatDateValue(record.createdAt, showTime);
  };

  const upcomingRecords = useMemo(
    () => [...records]
      .filter((record) => pickDayKeysForRecord(record).length > 0)
      .sort((a, b) => formatRecordDate(a).localeCompare(formatRecordDate(b)))
      .slice(0, 12),
    [records, activeDateFieldKeys, showTime],
  );

  const refreshAiField = async (record: CustomObjectRecord, field: CustomObjectField) => {
    const key = `${record.id}:${field.key}`;
    setAiBusyKey(key);
    try {
      const res = await refreshWorkspaceAiColumn(objectId, record.id, field.key);
      if (res.ok && typeof res.value === 'string') {
        const val = res.value;
        setRecords((prev) => prev.map((r) => (r.id === record.id ? { ...r, values: { ...(r.values || {}), [field.key]: val } } : r)));
        setActiveRecord((prev) => (prev && prev.id === record.id ? { ...prev, values: { ...(prev.values || {}), [field.key]: val } } : prev));
      }
    } finally {
      setAiBusyKey(null);
    }
  };

  const grouped = useMemo(() => {
    return records.reduce<Record<string, CustomObjectRecord[]>>((acc, rec) => {
      if (search.trim()) {
        const haystack = `${resolveEventTitle(rec)} ${String(rec.values?.description || '')}`.toLowerCase();
        if (!haystack.includes(search.trim().toLowerCase())) return acc;
      }
      const dayKeys = pickDayKeysForRecord(rec);
      if (!dayKeys.length) {
        const k = 'without_date';
        acc[k] = acc[k] || [];
        acc[k].push(rec);
        return acc;
      }
      const seen = new Set<string>();
      dayKeys.forEach((key) => {
        if (seen.has(key)) return;
        seen.add(key);
        acc[key] = acc[key] || [];
        acc[key].push(rec);
      });
      return acc;
    }, {});
  }, [records, search, cardTitleField, activeDateFieldKeys]);

  const monthLabel = useMemo(
    () => anchorDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
    [anchorDate],
  );

  const ws = useWeekStart();
  const monthDays = useMemo(() => {
    const year = anchorDate.getFullYear();
    const month = anchorDate.getMonth();
    const first = new Date(year, month, 1);
    const startWeekDay = weekOffset(first, ws);
    const result: Array<{ iso: string; day: number; inCurrentMonth: boolean }> = [];
    const cursor = new Date(year, month, 1 - startWeekDay);
    for (let i = 0; i < 42; i++) {
      result.push({
        iso: toLocalDateKey(cursor),
        day: cursor.getDate(),
        inCurrentMonth: cursor.getMonth() === month,
      });
      cursor.setDate(cursor.getDate() + 1);
    }
    return result;
  }, [anchorDate, ws]);

  const weekDays = useMemo(() => {
    const base = new Date(anchorDate);
    const weekday = weekOffset(base, ws);
    base.setDate(base.getDate() - weekday);
    return Array.from({ length: 7 }).map((_, i) => {
      const d = new Date(base);
      d.setDate(base.getDate() + i);
      return {
        iso: toLocalDateKey(d),
        label: d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }),
      };
    });
  }, [anchorDate, ws]);

  const hasItems = records.length > 0;

  const weekdayLabels = rotateMonFirst([
    t('crm.calendar.weekdays.mon'),
    t('crm.calendar.weekdays.tue'),
    t('crm.calendar.weekdays.wed'),
    t('crm.calendar.weekdays.thu'),
    t('crm.calendar.weekdays.fri'),
    t('crm.calendar.weekdays.sat'),
    t('crm.calendar.weekdays.sun'),
  ], ws);

  const createRecord = async () => {
    const name = newRecordName.trim();
    if (!name || creatingRecord) return;
    setCreatingRecord(true);
    try {
      const created = await createCustomObjectRecord(objectId, { values: { name } });
      setRecords((prev) => [created, ...prev]);
      setNewRecordName('');
      setShowNewModal(false);
    } catch {
      // ignore
    } finally {
      setCreatingRecord(false);
    }
  };

  return (
    <MainLayout>
      <div className="w-full pb-8 min-w-0 space-y-5">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">{t('crm.workspace.calendar.title')}</h1>
          <div className="text-xs text-slate-500 mt-1">{t('crm.workspace.calendar.subtitle')}</div>
        </div>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <WorkspaceViewTabs objectId={objectId} active="calendar" />
          </div>
          <button
            type="button"
            onClick={() => { setShowNewModal(true); setNewRecordName(''); }}
            className="rounded-xl bg-lumiva-accent px-3 py-2 text-sm font-medium text-white hover:-translate-y-0.5 hover:shadow-md transition-all duration-200"
          >
            + {t('crm.workspace.common.newRecord')}
          </button>
        </div>
        {showNewModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center">
            <div className="lv-backdrop absolute inset-0 bg-black/30" onClick={() => setShowNewModal(false)} />
            <div className="lv-dialog relative z-10 w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
              <h2 className="text-base font-semibold text-slate-900 mb-3">{t('crm.workspace.common.newRecord')}</h2>
              <input
                autoFocus
                value={newRecordName}
                onChange={(e) => setNewRecordName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void createRecord(); if (e.key === 'Escape') setShowNewModal(false); }}
                placeholder={t('crm.workspace.kanban.cardNamePlaceholder')}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm mb-3"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void createRecord()}
                  disabled={!newRecordName.trim() || creatingRecord}
                  className="rounded-xl bg-lumiva-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  {creatingRecord ? t('crm.workspace.common.updating') : t('crm.workspace.common.create')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
                >
                  {t('crm.workspace.common.cancel')}
                </button>
              </div>
            </div>
          </div>
        )}
        <div className="rounded-[14px] border border-slate-200 bg-white p-4 shadow-[0_8px_24px_rgba(15,23,42,0.08)]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="text-sm text-slate-600">{monthLabel}</div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setViewMode('month')}
                className={`px-3 py-2 rounded-xl border text-sm transition-all duration-200 ${
                  viewMode === 'month'
                    ? 'border-slate-300 bg-slate-100 text-lumiva-accent'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {t('crm.workspace.calendar.month')}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('week')}
                className={`px-3 py-2 rounded-xl border text-sm transition-all duration-200 ${
                  viewMode === 'week'
                    ? 'border-slate-300 bg-slate-100 text-lumiva-accent'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {t('crm.workspace.calendar.week')}
              </button>
              <button
                type="button"
                onClick={() =>
                  setAnchorDate((prev) => {
                    const next = new Date(prev);
                    next.setDate(next.getDate() + (viewMode === 'month' ? -30 : -7));
                    return next;
                  })
                }
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-700 transition-all duration-200 hover:bg-slate-50"
              >
                {t('crm.workspace.calendar.prev')}
              </button>
              <button
                type="button"
                onClick={() =>
                  setAnchorDate((prev) => {
                    const next = new Date(prev);
                    next.setDate(next.getDate() + (viewMode === 'month' ? 30 : 7));
                    return next;
                  })
                }
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-700 transition-all duration-200 hover:bg-slate-50"
              >
                {t('crm.workspace.calendar.next')}
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('crm.workspace.calendar.searchEvents')}
              className="w-full md:w-72 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {customDateFieldKeys.length > 0 && (
              <select
                value={dateFieldKey}
                onChange={(e) => setDateFieldKey(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                aria-label={t('crm.workspace.calendar.dateField')}
              >
                <option value="">{t('crm.workspace.calendar.dateFieldAuto')}</option>
                {fields.filter((field) => customDateFieldKeys.includes(field.key)).map((field) => (
                  <option key={field.key} value={field.key}>{field.label}</option>
                ))}
              </select>
            )}
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 transition-colors hover:border-slate-400">
              <input
                type="checkbox"
                checked={showTime}
                onChange={(e) => setShowTime(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-lumiva-accent accent-lumiva-accent focus:ring-2 focus:ring-lumiva-accent/30"
              />
              {t('crm.workspace.calendar.showTime')}
            </label>
          </div>
          {displayFields.length > 0 && (
            <details className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <summary className="cursor-pointer text-sm font-medium text-slate-700">
                {t('crm.workspace.calendar.displayColumns')}
              </summary>
              <div className="mt-2 flex flex-wrap gap-3">
                {displayFields.map((field) => (
                  <label key={field.key} className="inline-flex items-center gap-2 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={visibleFieldKeys.includes(field.key)}
                      onChange={(e) => setVisibleFieldKeys((prev) => e.target.checked ? [...prev, field.key] : prev.filter((key) => key !== field.key))}
                      className="h-4 w-4 rounded border-slate-300 text-lumiva-accent accent-lumiva-accent focus:ring-2 focus:ring-lumiva-accent/30"
                    />
                    {field.label}
                  </label>
                ))}
              </div>
            </details>
          )}
        </div>

        {loading ? (
          <div className="text-sm text-slate-500">{t('crm.workspace.common.loading')}</div>
        ) : !hasItems ? (
          <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-slate-500">
            {t('crm.workspace.calendar.noDatedRecords')}
          </div>
        ) : viewMode === 'month' ? (
          <div className="rounded-[14px] border border-slate-200 bg-white p-4 shadow-[0_8px_24px_rgba(15,23,42,0.08)]">
            <div className="grid grid-cols-7 gap-2 text-[11px] text-slate-500 mb-2">
              {weekdayLabels.map((day) => <div key={day} className="px-2 py-1">{day}</div>)}
            </div>
            <div className="grid grid-cols-7 gap-2">
            {monthDays.map((d) => {
              const dayItems = grouped[d.iso] || [];
              return (
                <div
                  key={d.iso}
                  className={`rounded-xl border min-h-28 p-2 transition-all duration-200 hover:shadow-sm ${
                    d.inCurrentMonth
                      ? 'border-slate-200 bg-white'
                      : 'border-slate-100 bg-slate-50'
                  }`}
                >
                  <div className="text-xs text-slate-500 mb-1">{d.day}</div>
                  <div className="space-y-1">
                    {dayItems.slice(0, 3).map((rec) => (
                      <button
                        type="button"
                        key={rec.id}
                        onClick={() => setActiveRecord(rec)}
                        className="w-full text-left text-[11px] rounded-md bg-slate-100 text-lumiva-accent px-1.5 py-0.5 truncate hover:bg-slate-200/80 transition-colors"
                      >
                        {resolveEventTitle(rec)}
                        {showTime && formatRecordDate(rec) && <span className="ml-1 text-slate-500">{formatRecordDate(rec)}</span>}
                        {selectedDisplayFields.map((field) => {
                          const value = renderRecordValue(rec.values?.[field.key]);
                          return value !== '—' ? <span key={field.key} className="block truncate text-slate-500">{field.label}: {value}</span> : null;
                        })}
                      </button>
                    ))}
                    {dayItems.length > 3 && (
                      <div className="text-[11px] text-slate-500">
                        {t('crm.workspace.calendar.moreCount', { count: dayItems.length - 3 })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            </div>
          </div>
        ) : (
          <div className="rounded-[14px] border border-slate-200 bg-white p-4 shadow-[0_8px_24px_rgba(15,23,42,0.08)]">
            <div className="grid grid-cols-1 md:grid-cols-7 gap-2">
            {weekDays.map((d) => {
              const dayItems = grouped[d.iso] || [];
              return (
                <div key={d.iso} className="rounded-xl border border-slate-200 bg-white p-2 min-h-44 transition-all duration-200 hover:shadow-sm">
                  <div className="text-xs uppercase tracking-[0.12em] text-slate-500 mb-2">
                    {d.label}
                </div>
                <div className="space-y-2">
                  {dayItems.map((rec) => (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => setActiveRecord(rec)}
                      className="w-full text-left rounded-lg border border-slate-100 bg-slate-50 p-2 text-xs hover:bg-slate-100 transition-colors"
                    >
                      {resolveEventTitle(rec)}
                      {showTime && formatRecordDate(rec) && <span className="block text-slate-500">{formatRecordDate(rec)}</span>}
                      {selectedDisplayFields.map((field) => {
                        const value = renderRecordValue(rec.values?.[field.key]);
                        return value !== '—' ? <span key={field.key} className="block truncate text-slate-500">{field.label}: {value}</span> : null;
                      })}
                    </button>
                  ))}
                  {dayItems.length === 0 && (
                    <div className="text-[11px] text-slate-400">{t('crm.workspace.common.noRecords')}</div>
                  )}
                </div>
              </div>
            );
            })}
            </div>
          </div>
        )}

        <div className="rounded-[14px] border border-slate-200 bg-white p-4 shadow-[0_8px_24px_rgba(15,23,42,0.08)]">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">{t('crm.workspace.calendar.upcomingTitle')}</h2>
          <div className="overflow-x-auto">
            <table className="min-w-[600px] w-full text-xs">
              <thead className="text-slate-500">
                <tr>
                  <th className="text-left px-2 py-1">{t('crm.workspace.calendar.upcomingDate')}</th>
                  <th className="text-left px-2 py-1">{t('crm.workspace.calendar.upcomingRecord')}</th>
                  {selectedDisplayFields.map((field) => (
                    <th key={field.key} className="text-left px-2 py-1">{field.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {upcomingRecords.map((record) => (
                  <tr key={record.id} className="border-t border-slate-200">
                    <td className="px-2 py-1.5 text-slate-700 whitespace-nowrap">{formatRecordDate(record)}</td>
                    <td className="px-2 py-1.5">
                      <button type="button" onClick={() => setActiveRecord(record)} className="text-sky-600 hover:text-sky-700 hover:underline">
                        {resolveEventTitle(record)}
                      </button>
                    </td>
                    {selectedDisplayFields.map((field) => (
                      <td key={field.key} className="px-2 py-1.5 text-slate-600">{renderRecordValue(record.values?.[field.key])}</td>
                    ))}
                  </tr>
                ))}
                {!upcomingRecords.length && !loading && (
                  <tr><td colSpan={2 + selectedDisplayFields.length} className="px-2 py-3 text-center text-slate-500">{t('crm.workspace.calendar.upcomingEmpty')}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {activeRecord && (
          <div className="fixed inset-0 z-40">
            <div className="lv-backdrop absolute inset-0 bg-black/30" onClick={() => setActiveRecord(null)} />
            <div className="lv-sheet-right absolute right-0 top-0 h-full w-full max-w-xl bg-white border-l border-slate-200 shadow-2xl p-4 overflow-y-auto">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold text-slate-900">
                  {resolveEventTitle(activeRecord)}
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveRecord(null)}
                  className="rounded-full border border-slate-300 px-2 py-1 text-xs"
                >
                  {t('crm.workspace.recordDrawer.close')}
                </button>
              </div>
              <div className="space-y-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="text-[11px] uppercase tracking-[0.14em] text-slate-500">
                    {t('crm.workspace.common.created')}
                  </div>
                  <div className="text-sm text-slate-800">{formatRecordDate(activeRecord)}</div>
                </div>
                {fields.map((field) => (
                  <div key={`calendar-field-${field.id}`} className="rounded-lg border border-slate-200 px-3 py-2">
                    <div className="text-[11px] uppercase tracking-[0.14em] text-slate-500 flex items-center gap-1.5">
                      {field.type === 'ai' ? <span aria-hidden className="text-violet-500">✦</span> : null}
                      {field.label}
                    </div>
                    <div className="text-sm text-slate-800 mt-1 flex items-center justify-between gap-2">
                      <span>{renderRecordValue(activeRecord.values?.[field.key])}</span>
                      {field.type === 'ai' ? (
                        <button
                          type="button"
                          disabled={aiBusyKey === `${activeRecord.id}:${field.key}`}
                          onClick={() => void refreshAiField(activeRecord, field)}
                          className="flex-shrink-0 rounded-md border border-slate-200 px-2 py-0.5 text-[11px] text-slate-500 hover:text-violet-600 hover:border-violet-200 disabled:opacity-50"
                        >
                          {aiBusyKey === `${activeRecord.id}:${field.key}`
                            ? t('crm.workspace.recordDrawer.aiColumnRefreshing')
                            : t('crm.workspace.recordDrawer.aiColumnRefresh')}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </MainLayout>
  );
};

