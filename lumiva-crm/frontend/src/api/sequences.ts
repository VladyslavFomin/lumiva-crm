// src/api/sequences.ts — цепочки касаний
import { api } from './client';

export type SequenceStepType = 'email' | 'whatsapp' | 'sms' | 'telegram' | 'task';

export interface SequenceStep {
  id: string;
  type: SequenceStepType;
  delayDays: number;
  delayHours: number;
  /** Свободный JSON шага (поля зависят от type — см. backend sequence.entity.ts) */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  config: Record<string, any>;
}

export interface SequenceSettings {
  timezone?: string | null;
  sendDays?: number[];
  sendFrom?: string;
  sendTo?: string;
  stopOnReply?: boolean;
  stopOnOutcome?: boolean;
  allowReenroll?: boolean;
  notifyOnReply?: boolean;
}

export interface SequenceCounts {
  total: number;
  active: number;
  waiting_task: number;
  paused: number;
  replied: number;
  completed: number;
  stopped: number;
}

export interface Sequence {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  steps: SequenceStep[];
  settings: SequenceSettings;
  createdAt: string;
  updatedAt: string;
  counts?: SequenceCounts;
}

export type EnrollmentStatus = 'active' | 'waiting_task' | 'paused' | 'replied' | 'completed' | 'stopped';

export interface EnrollmentHistoryEntry {
  step: number;
  stepId: string;
  type: string;
  status: string;
  at: string;
  detail?: string | null;
  by?: string | null;
}

export interface SequenceEnrollment {
  id: string;
  sequenceId: string;
  leadId: string;
  status: EnrollmentStatus;
  currentStep: number;
  nextRunAt: string | null;
  attempts: number;
  stopReason: string | null;
  lastError: string | null;
  enrolledVia: string;
  history: EnrollmentHistoryEntry[];
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lead?: { id: string; name: string | null; email: string | null; phone: string | null; status?: string; assignedTo?: string | null };
  sequence?: { id: string; name: string; steps: SequenceStep[]; isActive: boolean } | null;
}

export interface SequenceStepStats {
  stepId: string;
  index: number;
  type: SequenceStepType;
  sent: number;
  skipped: number;
  failed: number;
  replied: number;
  tasksDone: number;
  tasksSkipped: number;
  waiting: number;
}

export interface SequenceStats {
  counts: SequenceCounts;
  replyRate: number;
  finished: number;
  steps: SequenceStepStats[];
}

export interface SequenceTask {
  id: string;
  sequence: { id: string; name: string };
  lead: { id: string; name: string | null; email: string | null; phone: string | null; assignedTo: string | null };
  stepIndex: number;
  stepsTotal: number;
  step: Pick<SequenceStep, 'id' | 'type' | 'config'> | null;
  openedAt: string;
}

export type SequenceInput = Partial<Pick<Sequence, 'name' | 'description' | 'isActive' | 'steps' | 'settings'>>;

export const fetchSequences = () => api.get<Sequence[]>('/sequences');
export const fetchSequence = (id: string) => api.get<Sequence>(`/sequences/${id}`);
export const fetchSequenceStats = (id: string) => api.get<SequenceStats>(`/sequences/${id}/stats`);
export const fetchSequenceEnrollments = (id: string, status?: string) =>
  api.get<SequenceEnrollment[]>(`/sequences/${id}/enrollments${status ? `?status=${encodeURIComponent(status)}` : ''}`);
export const fetchLeadSequences = (leadId: string) => api.get<SequenceEnrollment[]>(`/sequences/by-lead/${leadId}`);
export const fetchSequenceTasks = (mine: boolean) => api.get<SequenceTask[]>(`/sequences/tasks${mine ? '?mine=1' : ''}`);

export const createSequence = (body: SequenceInput) => api.post<Sequence>('/sequences', body);
export const updateSequence = (id: string, body: SequenceInput) => api.patch<Sequence>(`/sequences/${id}`, body);
export const duplicateSequence = (id: string) => api.post<Sequence>(`/sequences/${id}/duplicate`, {});
export const deleteSequence = (id: string) => api.delete<{ ok: boolean }>(`/sequences/${id}`);

export const enrollLeads = (id: string, leadIds: string[]) =>
  api.post<{ enrolled: number; skipped: Array<{ leadId: string; reason: string }> }>(`/sequences/${id}/enroll`, { leadIds });

export const pauseEnrollment = (eid: string) => api.post<SequenceEnrollment>(`/sequences/enrollments/${eid}/pause`, {});
export const resumeEnrollment = (eid: string) => api.post<SequenceEnrollment>(`/sequences/enrollments/${eid}/resume`, {});
export const stopEnrollment = (eid: string) => api.post<SequenceEnrollment>(`/sequences/enrollments/${eid}/stop`, {});
export const completeSequenceTask = (eid: string, outcome: 'done' | 'skipped', note?: string) =>
  api.post<SequenceEnrollment>(`/sequences/enrollments/${eid}/task`, { outcome, note });
