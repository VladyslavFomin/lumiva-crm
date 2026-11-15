import {
  ValidateIf,
  IsString,
  IsOptional,
  IsNumberString,
  IsUUID,
  IsArray,
  IsObject,
  IsBoolean,
  Length,
  IsIn,
  ArrayMaxSize,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import type { ProjectStatus, ProjectAccessRole } from '../project.entity';

export class ProjectAccessMemberDto {
  @IsUUID()
  staffUserId: string;

  @IsIn(['reader', 'editor'])
  role: ProjectAccessRole;
}

export class CreateProjectDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsNumberString()
  amount: string; // "11000.00"

  // crm_projects.currency — character(3): без этой проверки тенантская валюта длиннее
  // 3 символов (валидация в CreateProjectCurrencyDto раньше допускала до 8) валила
  // сохранение проекта сырой ошибкой Postgres "value too long for type character(3)".
  @IsOptional()
  @IsString()
  @Length(3, 3)
  currency?: string; // EUR / TRY etc.

  // необязателен: без статуса проект получает «Новый», сделка — первый этап воронки
  @IsOptional()
  @IsString()
  status?: ProjectStatus; // валидируется по тенантским ProjectStatusDefinition в ProjectsService

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  tags?: string; // "CRM,IT,WEB" – для удобства с фронта

  @IsOptional()
  @IsString()
  ownerName?: string;

  @IsOptional()
  @IsUUID()
  ownerUserId?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  ownerUserIds?: string[];

  /** Наблюдатели (см. Project.accessMembers). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ProjectAccessMemberDto)
  accessMembers?: ProjectAccessMemberDto[];

  @IsOptional()
  @IsUUID()
  leadId?: string;

  @IsOptional()
  @IsUUID()
  tableId?: string;

  /** 'project' (по умолчанию) или 'deal' — сделка. После создания не меняется. */
  @IsOptional()
  @IsIn(['project', 'deal'])
  kind?: 'project' | 'deal';

  /** Воронка сделки (crm_deal_pipelines.id); null/не задано — основная. У проектов игнорируется. */
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsUUID()
  pipelineId?: string | null;

  @IsOptional()
  @IsUUID()
  companyId?: string;

  @IsOptional()
  @IsUUID()
  contactId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  relatedProjectIds?: string[];

  @IsOptional()
  @IsString()
  briefFileName?: string;

  @IsOptional()
  @IsString()
  briefFileUrl?: string;

  @IsOptional()
  @IsArray()
  @Type(() => Object)
  files?: any[];

  @IsOptional()
  @IsArray()
  @Type(() => Object)
  tasks?: any[];

  @IsOptional()
  @IsArray()
  @Type(() => Object)
  comments?: any[];

  @IsOptional()
  @IsObject()
  customFields?: Record<string, any>;

  @IsOptional()
  @IsBoolean()
  isArchived?: boolean;
}