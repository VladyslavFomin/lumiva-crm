import { api } from './client';
import type { Project, ProjectTask, TaskPriority } from '../pages/projects/projectTypes';

export interface ProjectTemplateTask {
  title: string;
  priority: string;
  /** Срок — через N дней от создания (null — без срока). */
  offsetDays: number | null;
  checklist: string[];
}
export interface ProjectTemplatePayload {
  description: string;
  status: string | null;
  amount: number;
  currency: string | null;
  category: string | null;
  tags: string[];
  tasks: ProjectTemplateTask[];
  /** Папка проекта в Медиа: создать при создании по шаблону + подпапки внутри. */
  media?: { folder: boolean; subfolders: string[] };
  /** Шаблон сделки: воронка (null — основная). */
  pipelineId?: string | null;
}
export interface ProjectTemplate {
  id: string;
  kind: 'project' | 'deal';
  name: string;
  payload: ProjectTemplatePayload;
  order: number;
}
export type TemplateKind = 'project' | 'deal';

export const EMPTY_TEMPLATE_PAYLOAD: ProjectTemplatePayload = {
  description: '',
  status: null,
  amount: 0,
  currency: null,
  category: null,
  tags: [],
  tasks: [],
};

export const fetchProjectTemplates = (kind: TemplateKind) => api.get<ProjectTemplate[]>(`/project-templates?kind=${kind}`);
export const createProjectTemplate = (body: { kind: TemplateKind; name: string; payload: ProjectTemplatePayload }) =>
  api.post<ProjectTemplate>('/project-templates', body);
export const updateProjectTemplate = (id: string, body: { name?: string; payload?: ProjectTemplatePayload }) =>
  api.patch<ProjectTemplate>(`/project-templates/${id}`, body);
export const deleteProjectTemplate = (id: string) => api.delete<{ ok: boolean }>(`/project-templates/${id}`);
export const reorderProjectTemplates = (kind: TemplateKind, orderedIds: string[]) =>
  api.patch<ProjectTemplate[]>('/project-templates/reorder', { kind, orderedIds });

const rid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Новый проект/сделка по шаблону: поля шаблона поверх текущих (имя, связь с лидом и т.п. не трогаем),
 * задачи — со сроком «сегодня + N дней». Статус берётся, только если он есть у компании.
 */
export function applyProjectTemplate(
  project: Project,
  tpl: ProjectTemplate,
  validStatuses: string[],
): { project: Project; tasks: ProjectTask[] } {
  const p = tpl.payload || EMPTY_TEMPLATE_PAYLOAD;
  const today = new Date();
  const tasks: ProjectTask[] = (p.tasks || []).map((t) => {
    let deadline: string | null = null;
    if (t.offsetDays != null) {
      const d = new Date(today);
      d.setDate(d.getDate() + t.offsetDays);
      deadline = isoDay(d);
    }
    return {
      id: rid('t'),
      title: t.title,
      assignees: [],
      status: 'К выполнению',
      priority: (['Обычный', 'Высокий', 'Низкий'].includes(t.priority) ? t.priority : 'Обычный') as TaskPriority,
      deadline,
      checklist: (t.checklist || []).map((c) => ({ id: rid('c'), title: c, done: false })),
    };
  });
  return {
    project: {
      ...project,
      description: p.description || project.description,
      status: (p.status && validStatuses.includes(p.status) ? p.status : project.status) as Project['status'],
      amount: p.amount > 0 ? p.amount : project.amount,
      currency: p.currency || project.currency,
      category: p.category || project.category,
      tags: p.tags?.length ? [...p.tags] : project.tags,
    },
    tasks,
  };
}

/** Шаблон из существующего проекта: сроки задач — сколько дней от сегодняшнего дня (прошедшие — без срока). */
export function templateFromProject(project: Project, tasks: ProjectTask[]): ProjectTemplatePayload {
  const today = new Date(isoDay(new Date())).getTime();
  return {
    ...(project.kind === 'deal' ? { pipelineId: project.pipelineId ?? null } : {}),
    description: project.description || '',
    status: project.status || null,
    amount: Number(project.amount) || 0,
    currency: project.currency || null,
    category: project.category || null,
    tags: [...(project.tags || [])],
    tasks: tasks.map((t) => {
      let offsetDays: number | null = null;
      if (t.deadline) {
        const diff = Math.round((new Date(t.deadline.slice(0, 10)).getTime() - today) / 86_400_000);
        offsetDays = diff >= 0 ? diff : null;
      }
      return { title: t.title, priority: t.priority, offsetDays, checklist: (t.checklist || []).map((c) => c.title) };
    }),
  };
}
