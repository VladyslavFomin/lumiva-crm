// src/pages/projects/projectsKind.tsx
// Таблица и канбан проектов работают в двух режимах: проекты и сделки (одна запись движка проектов,
// kind = 'project' | 'deal'). Сделки открываются теми же страницами, чтобы выглядеть одинаково:
// /deals — канбан (воронка), /deals/table — таблица, /deals/:id — та же карточка, что у проекта.
import React, { createContext, useContext } from 'react';

export type ProjectsKind = 'project' | 'deal';

const ProjectsKindContext = createContext<ProjectsKind>('project');

export const ProjectsKindProvider: React.FC<{ kind: ProjectsKind; children: React.ReactNode }> = ({ kind, children }) => (
  <ProjectsKindContext.Provider value={kind}>{children}</ProjectsKindContext.Provider>
);

export const useProjectsKind = (): ProjectsKind => useContext(ProjectsKindContext);

/** Адреса страниц режима. У сделок нет календаря и «таблиц проектов». */
export function projectsKindPaths(kind: ProjectsKind) {
  if (kind === 'deal') {
    return {
      table: '/deals/table',
      kanban: '/deals',
      calendar: '/deals',
      item: (id: string) => `/deals/${id}`,
      create: '/deals/new',
    };
  }
  return {
    table: '/projects',
    kanban: '/projects/board',
    calendar: '/projects/calendar',
    item: (id: string) => `/projects/${id}`,
    create: '/projects/new',
  };
}

/** Ключ хранения настроек вида у сделок (у проектов — id таблицы). */
export const DEALS_VIEW_KEY = 'deals';
