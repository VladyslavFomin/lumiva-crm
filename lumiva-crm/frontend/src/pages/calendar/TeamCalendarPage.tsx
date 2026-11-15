// src/pages/calendar/TeamCalendarPage.tsx
import { rotateMonFirst, useWeekStart, weekOffset } from '../../utils/companyFormat';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MainLayout } from '../../layout/MainLayout';
import { fetchCalendarEvents, type CalendarEventDto, type CalendarEventType } from '../../api/calendar';
import { toLocalDateKey, dayKeysFromStartEndStrings } from '../../utils/calendarLocalDates';
import { PageHelpButton } from '../../components/help/PageHelpButton';

const formatEventRange = (e: CalendarEventDto, locale: string) => {
  if (!e.endDate) return null;
  const start = new Date(e.date);
  const end = new Date(e.endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  if (toLocalDateKey(start) === toLocalDateKey(end)) return null;
  const fmt = (d: Date) => d.toLocaleDateString(locale, { day: '2-digit', month: 'short' });
  return `${fmt(start)} – ${fmt(end)}`;
};

const monthStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1);
const monthEnd = (date: Date) => new Date(date.getFullYear(), date.getMonth() + 1, 0);
const addDays = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

const TYPE_META: Record<CalendarEventType, { labelKey: string; color: string; dot: string }> = {
  lead_meeting: { labelKey: 'leadMeeting', color: '#3b6cb6', dot: 'bg-[#3b6cb6]' },
  project_meeting: { labelKey: 'projectMeeting', color: '#7c3aed', dot: 'bg-[#7c3aed]' },
  project_task: { labelKey: 'projectTask', color: '#a06b1a', dot: 'bg-[#a06b1a]' },
  booking: { labelKey: 'booking', color: '#1f8a5e', dot: 'bg-[#1f8a5e]' },
  hotel_reservation: { labelKey: 'hotelReservation', color: '#7a4fc9', dot: 'bg-[#7a4fc9]' },
  custom_date: { labelKey: 'customField', color: '#c2410c', dot: 'bg-[#c2410c]' },
};

export const TeamCalendarPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [cursor, setCursor] = useState(() => monthStart(new Date()));
  const [events, setEvents] = useState<CalendarEventDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hiddenTypes, setHiddenTypes] = useState<Set<CalendarEventType>>(new Set());

  const dateLocale = i18n.language?.startsWith('tr') ? 'tr-TR' : i18n.language?.startsWith('en') ? 'en-US' : 'ru-RU';

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    // Pad a week on either side so the grid's leading/trailing days from adjacent months
    // still show their events.
    const from = addDays(monthStart(cursor), -7);
    const to = addDays(monthEnd(cursor), 7);
    fetchCalendarEvents(from, to)
      .then((data) => {
        if (alive) setEvents(data);
      })
      .catch((e: any) => {
        if (alive) setError(e?.message || t('crm.calendar.loadError'));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor]);

  const monthLabel = cursor.toLocaleDateString(dateLocale, { month: 'long', year: 'numeric' });

  const visibleEvents = useMemo(
    () => events.filter((e) => !hiddenTypes.has(e.type)),
    [events, hiddenTypes],
  );

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEventDto[]>();
    for (const e of visibleEvents) {
      const keys = e.endDate
        ? dayKeysFromStartEndStrings(e.date, e.endDate).slice(0, 366)
        : [toLocalDateKey(e.date)];
      for (const key of keys) {
        const list = map.get(key) || [];
        list.push(e);
        map.set(key, list);
      }
    }
    return map;
  }, [visibleEvents]);

  const ws = useWeekStart();
  const gridDays = useMemo(() => {
    const start = monthStart(cursor);
    const end = monthEnd(cursor);
    const firstWeekday = weekOffset(start, ws);
    const daysInMonth = end.getDate();
    const cells: Array<{ key: string; date: Date | null }> = [];
    for (let i = 0; i < firstWeekday; i += 1) cells.push({ key: `empty-start-${i}`, date: null });
    for (let d = 1; d <= daysInMonth; d += 1) {
      const date = new Date(cursor.getFullYear(), cursor.getMonth(), d);
      cells.push({ key: toLocalDateKey(date), date });
    }
    while (cells.length % 7 !== 0) cells.push({ key: `empty-end-${cells.length}`, date: null });
    return cells;
  }, [cursor, ws]);

  const todayKey = toLocalDateKey(new Date());

  const upcoming = useMemo(
    () =>
      [...visibleEvents]
        .filter((e) => toLocalDateKey(e.date) >= todayKey)
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(0, 12),
    [visibleEvents, todayKey],
  );

  const toggleType = (type: CalendarEventType) => {
    setHiddenTypes((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  };

  const weekdayLabels = rotateMonFirst([
    t('crm.calendar.weekdays.mon'),
    t('crm.calendar.weekdays.tue'),
    t('crm.calendar.weekdays.wed'),
    t('crm.calendar.weekdays.thu'),
    t('crm.calendar.weekdays.fri'),
    t('crm.calendar.weekdays.sat'),
    t('crm.calendar.weekdays.sun'),
  ], ws);

  return (
    <MainLayout>
      <PageHelpButton topic="teamCalendar" />
      <div className="w-full pb-8 min-w-0 space-y-5">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">{t('crm.calendar.title')}</h1>
          <div className="text-xs text-slate-500 mt-1">{t('crm.calendar.subtitle')}</div>
        </div>

        {error && (
          <div className="text-[12px] text-rose-600 bg-rose-50 border border-rose-200 rounded-2xl px-3 py-2">
            {error}
          </div>
        )}

        <div className="rounded-[14px] border border-slate-200 bg-white p-4 shadow-[0_8px_24px_rgba(15,23,42,0.08)]">
          <div className="flex flex-wrap gap-2" data-tour="calendar-types">
            {(Object.keys(TYPE_META) as CalendarEventType[]).map((type) => {
              const meta = TYPE_META[type];
              const active = !hiddenTypes.has(type);
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => toggleType(type)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs rounded-xl border transition-colors ${
                    active ? 'border-slate-300 text-slate-700 bg-white' : 'border-slate-200 text-slate-400 bg-slate-50'
                  }`}
                >
                  <span className={`h-2 w-2 rounded-full ${active ? meta.dot : 'bg-slate-300'}`} />
                  {t(`crm.calendar.types.${meta.labelKey}`)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-[14px] border border-slate-200 bg-white p-4 shadow-[0_8px_24px_rgba(15,23,42,0.08)]">
          <div className="mb-3 flex items-center justify-between" data-tour="calendar-month">
            <button
              type="button"
              onClick={() => setCursor((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))}
              className="px-3 py-1.5 text-xs rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100"
            >
              ←
            </button>
            <div className="text-sm font-semibold text-slate-900 capitalize">{monthLabel}</div>
            <button
              type="button"
              onClick={() => setCursor((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))}
              className="px-3 py-1.5 text-xs rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100"
            >
              →
            </button>
          </div>

          {loading ? (
            <div className="text-xs text-slate-500">{t('crm.calendar.loading')}</div>
          ) : (
            <>
              <div className="grid grid-cols-7 gap-2 text-[11px] text-slate-500 mb-2">
                {weekdayLabels.map((d) => (
                  <div key={d} className="px-2 py-1">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-2">
                {gridDays.map((cell) => {
                  if (!cell.date) {
                    return <div key={cell.key} className="min-h-[110px] rounded-2xl bg-slate-50" />;
                  }
                  const dayEvents = byDay.get(cell.key) || [];
                  const isToday = cell.key === todayKey;
                  return (
                    <div
                      key={cell.key}
                      className={`min-h-[110px] rounded-2xl border p-2 ${
                        isToday ? 'border-[#222222] bg-slate-50' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="text-[11px] font-semibold text-slate-700 mb-1">{cell.date.getDate()}</div>
                      <div className="space-y-1">
                        {dayEvents.slice(0, 3).map((e) => (
                          <button
                            key={e.id}
                            type="button"
                            onClick={() => navigate(e.link)}
                            className="w-full text-left rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 hover:bg-slate-100"
                          >
                            <div className="flex items-center gap-1.5">
                              <span className={`h-1.5 w-1.5 rounded-full flex-shrink-0 ${TYPE_META[e.type].dot}`} />
                              <span className="text-[10px] font-semibold text-slate-800 truncate">{e.title}</span>
                            </div>
                          </button>
                        ))}
                        {dayEvents.length > 3 && (
                          <div className="text-[10px] text-slate-500">
                            {t('crm.calendar.moreCount', { count: dayEvents.length - 3 })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="rounded-[14px] border border-slate-200 bg-white p-4 shadow-[0_8px_24px_rgba(15,23,42,0.08)]">
          <h2 className="text-sm font-semibold text-slate-900 mb-3" data-tour="calendar-upcoming">{t('crm.calendar.upcoming.title')}</h2>
          <div className="overflow-x-auto">
            <table className="min-w-[600px] w-full text-xs">
              <thead className="text-slate-500">
                <tr>
                  <th className="text-left px-2 py-1">{t('crm.calendar.upcoming.colDate')}</th>
                  <th className="text-left px-2 py-1">{t('crm.calendar.upcoming.colType')}</th>
                  <th className="text-left px-2 py-1">{t('crm.calendar.upcoming.colEvent')}</th>
                  <th className="text-left px-2 py-1">{t('crm.calendar.upcoming.colDetails')}</th>
                  <th className="text-left px-2 py-1">{t('crm.calendar.upcoming.colAssignee')}</th>
                </tr>
              </thead>
              <tbody>
                {upcoming.map((e) => (
                  <tr key={e.id} className="border-t border-slate-200">
                    <td className="px-2 py-1.5 text-slate-700 whitespace-nowrap">
                      {formatEventRange(e, dateLocale) ||
                        new Date(e.date).toLocaleDateString(dateLocale, { day: '2-digit', month: 'short' })}
                    </td>
                    <td className="px-2 py-1.5">
                      <span className="inline-flex items-center gap-1.5 text-slate-600">
                        <span className={`h-1.5 w-1.5 rounded-full ${TYPE_META[e.type].dot}`} />
                        {t(`crm.calendar.types.${TYPE_META[e.type].labelKey}`)}
                      </span>
                    </td>
                    <td className="px-2 py-1.5">
                      <button
                        type="button"
                        onClick={() => navigate(e.link)}
                        className="text-sky-600 hover:text-sky-700 hover:underline"
                      >
                        {e.title}
                      </button>
                    </td>
                    <td className="px-2 py-1.5 text-slate-600">{e.subtitle || '—'}</td>
                    <td className="px-2 py-1.5 text-slate-600">{e.assignee || '—'}</td>
                  </tr>
                ))}
                {!upcoming.length && !loading && (
                  <tr>
                    <td colSpan={5} className="px-2 py-3 text-center text-slate-500">
                      {t('crm.calendar.upcoming.empty')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </MainLayout>
  );
};

export default TeamCalendarPage;
