// src/api/projectMedia.ts — папки Медиа, подключённые к проекту/сделке (файлы живут в Медиа, не копируются)
import { api } from './client';
import type { MediaFile } from './media';
import { uploadMediaFile } from './media';

export type ProjectMediaMode = 'read' | 'edit';

export interface ProjectMediaFolder {
  linkId: string;
  folderId: string;
  name: string;
  mode: ProjectMediaMode;
  place: { kind: 'hotel' | 'collection' | 'none'; name: string | null };
  /** родительские папки в Медиа (без самой папки) */
  path: string[];
  filesCount: number;
  bytes: number;
  subfolders: number;
  createdAt: string;
}

export interface ProjectMediaState {
  folders: ProjectMediaFolder[];
  totals: { folders: number; files: number; bytes: number };
  /** редактировать проект (загружать в папки «с загрузкой», отключать) */
  canEdit: boolean;
  /** подключать/создавать папки — нужен ещё доступ к Медиа */
  canLink: boolean;
  /** ссылка «Открыть в Медиа» */
  canOpenMedia: boolean;
  createdFolderId?: string | null;
}

export interface ProjectMediaBrowse {
  folderId: string;
  linkId: string;
  mode: ProjectMediaMode;
  canUpload: boolean;
  crumbs: Array<{ id: string; name: string }>;
  folders: Array<{ id: string; name: string; createdAt: string; filesCount: number; bytes: number }>;
  files: MediaFile[];
}

const b = (id: string) => `/projects/${id}/media`;

export const fetchProjectMedia = (id: string) => api.get<ProjectMediaState>(b(id));
export const browseProjectMedia = (id: string, folderId: string) => api.get<ProjectMediaBrowse>(`${b(id)}/folders/${folderId}`);
export const linkProjectMedia = (id: string, folderId: string, mode: ProjectMediaMode) => api.post<ProjectMediaState>(`${b(id)}/link`, { folderId, mode });
export const createProjectMediaFolder = (id: string) => api.post<ProjectMediaState & { createdFolderId?: string | null }>(`${b(id)}/create-folder`, {});
export const setProjectMediaMode = (id: string, linkId: string, mode: ProjectMediaMode) => api.patch<ProjectMediaState>(`${b(id)}/links/${linkId}`, { mode });
export const unlinkProjectMedia = (id: string, linkId: string) => api.del<ProjectMediaState>(`${b(id)}/links/${linkId}`);
export const createProjectMediaSubfolder = (id: string, parentId: string, name: string) => api.post<{ id: string; name: string }>(`${b(id)}/folders`, { parentId, name });
export const renameProjectMediaFile = (id: string, fileId: string, name: string) => api.patch<MediaFile>(`${b(id)}/files/${fileId}`, { name });
export const deleteProjectMediaFiles = (id: string, ids: string[]) => api.post<{ deleted: number }>(`${b(id)}/files/delete`, { ids });
export const projectMediaDownload = (id: string, body: { fileIds?: string[]; folderIds?: string[] }) => api.post<{ url: string }>(`${b(id)}/download`, body);
export const uploadProjectMediaFile = (id: string, folderId: string, file: File, onProgress: (f: number) => void, signal?: AbortSignal) =>
  uploadMediaFile(folderId, file, onProgress, signal, b(id));
