import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** Задача шаблона: срок — через N дней от создания проекта/сделки. */
export interface ProjectTemplateTask {
  title: string;
  priority: string;
  offsetDays: number | null;
  checklist: string[];
}

/** Что подставляется в новый проект/сделку из шаблона. */
export interface ProjectTemplatePayload {
  description: string;
  status: string | null;
  amount: number;
  currency: string | null;
  category: string | null;
  tags: string[];
  tasks: ProjectTemplateTask[];
  /** Папка проекта в Медиа: создать при создании проекта по шаблону + подпапки внутри. */
  media?: { folder: boolean; subfolders: string[] };
  /** Шаблон сделки: воронка (null — основная; удалённая воронка — основная при применении). */
  pipelineId?: string | null;
}

/** Шаблоны проектов и сделок компании (Настройки → «Настройка CRM» → Проект/Сделка → Шаблоны). */
@Entity('crm_project_templates')
@Index(['tenantId', 'kind'])
export class ProjectTemplate {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  tenantId: string;

  @Column({ type: 'varchar', length: 16, default: 'project' })
  kind: 'project' | 'deal';

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  payload: ProjectTemplatePayload;

  @Column({ type: 'integer', default: 0 })
  order: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
