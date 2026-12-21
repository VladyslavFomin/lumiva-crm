// src/pages/sequences/sequenceShared.ts — общее для страниц цепочек и блока в карточке лида
import type { TFunction } from 'i18next';
import type { SequenceStep, SequenceStepType, EnrollmentStatus } from '../../api/sequences';

export const STEP_TYPES: SequenceStepType[] = ['email', 'task', 'whatsapp', 'sms', 'telegram'];

/** В переводах токены писем записаны как [[first_name]] (i18next сам подставляет {{…}}) */
export const tokensFromI18n = (s: string) => s.replace(/\[\[([^\]]+)\]\]/g, '{{$1}}');

export const stepTypeLabel = (type: string, t: TFunction) => t(`crm.sequences.stepTypes.${type}`);

export const enrollmentStatusLabel = (s: EnrollmentStatus | string, t: TFunction) => t(`crm.sequences.enrollStatus.${s}`);

export function stopReasonLabel(reason: string | null | undefined, t: TFunction): string {
  if (!reason) return '';
  if (reason.startsWith('reply:')) return t('crm.sequences.stopReasons.reply', { channel: stepTypeLabel(reason.slice(6), t) });
  const k = `crm.sequences.stopReasons.${reason}`;
  const v = t(k);
  return v === k ? reason : v;
}

/** «через 2 дн. 3 ч» / «сразу» */
export function delayLabel(step: Pick<SequenceStep, 'delayDays' | 'delayHours'>, t: TFunction): string {
  const d = step.delayDays || 0;
  const h = step.delayHours || 0;
  if (!d && !h) return t('crm.sequences.delay.immediately');
  const parts = [d ? t('crm.sequences.delay.days', { count: d }) : '', h ? t('crm.sequences.delay.hours', { count: h }) : ''].filter(Boolean);
  return t('crm.sequences.delay.after', { value: parts.join(' ') });
}

/** День цепочки, на который выпадает шаг (1 — день добавления), без учёта окна отправки */
export function stepDays(steps: SequenceStep[]): number[] {
  let hours = 0;
  return steps.map((s) => {
    hours += (s.delayDays || 0) * 24 + (s.delayHours || 0);
    return Math.floor(hours / 24) + 1;
  });
}

/** То же правило подстановки, что на сервере (sequence-render.util.ts) — для предпросмотра */
export function renderPreview(template: string, data: Record<string, unknown>): string {
  const out = String(template ?? '').replace(/\{\{\s*([^}|]+?)\s*(?:\|([^}]*))?\}\}/g, (_m, path: string, fallback?: string) => {
    let v: unknown = data;
    for (const part of path.split('.')) {
      if (v === null || v === undefined) break;
      v = (v as Record<string, unknown>)[part.trim()];
    }
    const s = v === null || v === undefined || typeof v === 'object' ? '' : String(v).trim();
    return s || (fallback ?? '').trim();
  });
  return out.replace(/[ \t]+([,.!?;:])/g, '$1').replace(/,(\s*[!?.])/g, '$1').replace(/[ \t]{2,}/g, ' ');
}

export const PREVIEW_TOKENS = ['first_name', 'name', 'company_name', 'manager_name', 'email', 'phone'];

export function previewData(t: TFunction) {
  return {
    first_name: t('crm.sequences.preview.firstName'),
    name: t('crm.sequences.preview.name'),
    company_name: t('crm.sequences.preview.company'),
    manager_name: t('crm.sequences.preview.manager'),
    email: 'anna@example.com',
    phone: '+90 555 000 00 00',
    lead: { name: t('crm.sequences.preview.name'), email: 'anna@example.com', phone: '+90 555 000 00 00' },
  };
}

/** Что не так с шагом (для подсветки в таймлайне и проверки перед сохранением) */
export function stepProblem(step: SequenceStep, t: TFunction): string | null {
  const c = step.config || {};
  switch (step.type) {
    case 'email':
      if (!String(c.subject || '').trim() && !c.threadReply) return t('crm.sequences.problems.subject');
      if (!String(c.body || '').trim()) return t('crm.sequences.problems.body');
      return null;
    case 'whatsapp':
      if (!c.integrationConnectionId) return t('crm.sequences.problems.waConnection');
      if (!String(c.templateName || '').trim() && !String(c.text || '').trim()) return t('crm.sequences.problems.text');
      return null;
    case 'sms':
    case 'telegram':
      return String(c.text || '').trim() ? null : t('crm.sequences.problems.text');
    case 'task':
      return String(c.title || '').trim() ? null : t('crm.sequences.problems.taskTitle');
    default:
      return null;
  }
}

export function stepPreviewLine(step: SequenceStep, t: TFunction): string {
  const c = step.config || {};
  if (step.type === 'email') return c.threadReply ? t('crm.sequences.editor.threadReplyShort') + ' ' + firstLine(c.body) : String(c.subject || '') || firstLine(c.body);
  if (step.type === 'task') return String(c.title || '');
  if (step.type === 'whatsapp' && c.templateName) return t('crm.sequences.editor.waTemplateShort', { name: c.templateName });
  return firstLine(c.text);
}

function firstLine(v: unknown): string {
  return String(v || '').split('\n').map((x) => x.trim()).find(Boolean) || '';
}

export function newStepId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function defaultStep(type: SequenceStepType, isFirst: boolean, t: TFunction): SequenceStep {
  const base = { id: newStepId(), type, delayDays: isFirst ? 0 : 2, delayHours: 0 };
  switch (type) {
    case 'email':
      return { ...base, config: { subject: '', body: '', threadReply: !isFirst } };
    case 'task':
      return { ...base, config: { title: t('crm.sequences.editor.defaultTaskTitle'), note: '', taskKind: 'call' } };
    default:
      return { ...base, config: { text: '' } };
  }
}

export function fmtDateTime(iso: string | null | undefined, lang: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(lang || undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Готовые цепочки: тексты берутся из переводов на языке интерфейса */
export type SequenceTemplateId = 'inbound' | 'cold' | 'revive';
export const SEQUENCE_TEMPLATES: SequenceTemplateId[] = ['inbound', 'cold', 'revive'];

export function buildTemplate(id: SequenceTemplateId, t: TFunction) {
  const k = (x: string) => tokensFromI18n(t(`crm.sequences.templates.${id}.${x}`));
  const email = (days: number, hours: number, n: number, thread: boolean): SequenceStep => ({
    id: newStepId(),
    type: 'email',
    delayDays: days,
    delayHours: hours,
    config: { subject: thread ? '' : k(`e${n}Subject`), body: k(`e${n}Body`), threadReply: thread },
  });
  const task = (days: number, hours: number, n: number): SequenceStep => ({
    id: newStepId(),
    type: 'task',
    delayDays: days,
    delayHours: hours,
    config: { title: k(`t${n}Title`), note: k(`t${n}Note`), taskKind: 'call' },
  });
  let steps: SequenceStep[];
  if (id === 'inbound') steps = [email(0, 0, 1, false), task(0, 2, 1), email(2, 0, 2, true), email(4, 0, 3, true)];
  else if (id === 'cold') steps = [email(0, 0, 1, false), task(2, 0, 1), email(2, 0, 2, true), email(4, 0, 3, true), email(5, 0, 4, true)];
  else steps = [email(0, 0, 1, false), email(5, 0, 2, true), task(4, 0, 1)];
  return { name: k('name'), description: k('desc'), steps };
}


/** Текст ошибки API/JS для тоста (ApiError и Error несут message) */
export function errorMessage(e: unknown): string {
  return e && typeof e === 'object' && 'message' in e ? String((e as { message?: unknown }).message || '') : '';
}
