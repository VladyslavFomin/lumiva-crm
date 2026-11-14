// src/media/project-media.service.ts
// Проекты ↔ Медиа. В проекте хранится только связь с папкой медиатеки (project_media_folders):
// файлы лежат в Медиа и показываются в проекте живьём — вместе со всем поддеревом папки.
// Права на проект проверяет ProjectsController; здесь — что папка/файл/загрузка действительно
// входят в подключённое к проекту поддерево (доступ «через проект», без права на всю медиатеку).
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Hotel } from '../hotels/hotel.entity';
import { Tenant } from '../tenants/tenant.entity';
import { MediaCollection, MediaFile, MediaFolder, MediaUpload, ProjectMediaFolder } from './media.entities';
import { MediaService, type HotelAcc } from './media.service';

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROJECTS_SECTION: Record<string, string> = { ru: 'Проекты', en: 'Projects', tr: 'Projeler' };

type Mode = 'read' | 'edit';

@Injectable()
export class ProjectMediaService {
  constructor(
    @InjectRepository(ProjectMediaFolder) private readonly links: Repository<ProjectMediaFolder>,
    @InjectRepository(MediaFolder) private readonly folders: Repository<MediaFolder>,
    @InjectRepository(MediaFile) private readonly files: Repository<MediaFile>,
    @InjectRepository(MediaUpload) private readonly uploads: Repository<MediaUpload>,
    @InjectRepository(MediaCollection) private readonly collections: Repository<MediaCollection>,
    @InjectRepository(Hotel) private readonly hotels: Repository<Hotel>,
    @InjectRepository(Tenant) private readonly tenants: Repository<Tenant>,
    private readonly media: MediaService,
  ) {}

  allowedHotels(tenantId: string, userId: string | null, role: string | undefined): Promise<HotelAcc> {
    return this.media.allowedHotels(tenantId, userId, role);
  }

  private can(acc: HotelAcc, hotelId: string | null) {
    return !acc || !hotelId || acc.includes(hotelId);
  }

  /** Все папки тенанта одним запросом — дерево небольшое (десятки–сотни папок). */
  private async tree(tenantId: string) {
    const all = await this.folders.find({ where: { tenantId }, select: ['id', 'name', 'parentId', 'hotelId', 'collectionId', 'createdAt'] });
    const byId = new Map(all.map((f) => [f.id, f]));
    const kids = new Map<string | null, MediaFolder[]>();
    for (const f of all) {
      const k = f.parentId && byId.has(f.parentId) ? f.parentId : null;
      if (!kids.has(k)) kids.set(k, []);
      kids.get(k)!.push(f);
    }
    for (const list of kids.values()) list.sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true }));
    const subtree = (rootId: string): string[] => {
      const out: string[] = [];
      const st = [rootId];
      while (st.length) {
        const id = st.pop()!;
        out.push(id);
        for (const c of kids.get(id) || []) st.push(c.id);
      }
      return out;
    };
    const ancestors = (id: string): MediaFolder[] => {
      const out: MediaFolder[] = [];
      let cur = byId.get(id);
      const seen = new Set<string>();
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        out.unshift(cur);
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
      return out;
    };
    return { all, byId, kids, subtree, ancestors };
  }

  private async counts(tenantId: string, folderIds: string[]) {
    if (!folderIds.length) return new Map<string, { n: number; bytes: number }>();
    const rows: Array<{ folderId: string; n: number; bytes: string }> = await this.files.query(
      `SELECT "folderId", count(*)::int AS n, coalesce(sum("sizeBytes"),0)::bigint AS bytes
         FROM media_files WHERE "tenantId" = $1 AND "folderId" = ANY($2::uuid[]) GROUP BY "folderId"`,
      [tenantId, folderIds],
    );
    return new Map(rows.map((r) => [r.folderId, { n: r.n, bytes: Number(r.bytes) }]));
  }

  /** Подключённые папки проекта: где лежат в Медиа (путь), сколько файлов во всём поддереве. */
  async list(tenantId: string, projectId: string) {
    const rows = await this.links.find({ where: { tenantId, projectId }, order: { createdAt: 'ASC' } });
    if (!rows.length) return { folders: [], totals: { folders: 0, files: 0, bytes: 0 } };
    const tr = await this.tree(tenantId);
    const subs = new Map(rows.map((r) => [r.folderId, tr.subtree(r.folderId)]));
    const cnt = await this.counts(tenantId, [...new Set([...subs.values()].flat())]);
    const hotelIds = [...new Set(rows.map((r) => tr.byId.get(r.folderId)?.hotelId).filter(Boolean) as string[])];
    const collIds = [...new Set(rows.map((r) => tr.byId.get(r.folderId)?.collectionId).filter(Boolean) as string[])];
    const [hotels, colls] = await Promise.all([
      hotelIds.length ? this.hotels.find({ where: { tenantId, id: In(hotelIds) }, select: ['id', 'name'] }) : [],
      collIds.length ? this.collections.find({ where: { tenantId, id: In(collIds) } }) : [],
    ]);
    const hName = new Map<string, string>((hotels as Hotel[]).map((h) => [h.id, h.name]));
    const cName = new Map<string, string>((colls as MediaCollection[]).map((c) => [c.id, c.name]));
    const folders = rows
      .map((r) => {
        const f = tr.byId.get(r.folderId);
        if (!f) return null;
        const sub = subs.get(r.folderId) || [];
        const n = sub.reduce((s, id) => s + (cnt.get(id)?.n ?? 0), 0);
        const bytes = sub.reduce((s, id) => s + (cnt.get(id)?.bytes ?? 0), 0);
        return {
          linkId: r.id,
          folderId: f.id,
          name: f.name,
          mode: r.mode,
          place: f.hotelId ? { kind: 'hotel' as const, name: hName.get(f.hotelId) ?? null } : f.collectionId ? { kind: 'collection' as const, name: cName.get(f.collectionId) ?? null } : { kind: 'none' as const, name: null },
          path: tr.ancestors(f.id).slice(0, -1).map((a) => a.name),
          filesCount: n,
          bytes,
          subfolders: sub.length - 1,
          createdAt: r.createdAt,
        };
      })
      .filter(<T>(x: T | null): x is T => x !== null);
    return {
      folders,
      totals: {
        folders: folders.length,
        files: folders.reduce((s, f) => s + f.filesCount, 0),
        bytes: folders.reduce((s, f) => s + f.bytes, 0),
      },
    };
  }

  /** Подключить папку. Подключающий должен видеть её в Медиа (с учётом доступа к отелям). */
  async link(tenantId: string, userId: string | null, projectId: string, folderId: string, mode: Mode, acc: HotelAcc) {
    if (!uuidRe.test(String(folderId || ''))) throw new NotFoundException('Папка не найдена');
    const tr = await this.tree(tenantId);
    const f = tr.byId.get(folderId);
    if (!f || !this.can(acc, f.hotelId)) throw new NotFoundException('Папка не найдена');
    const rows = await this.links.find({ where: { tenantId, projectId } });
    if (rows.some((r) => r.folderId === folderId)) throw new BadRequestException('Эта папка уже подключена');
    // уже видна через подключённую родительскую папку — второй раз не нужна
    const anc = tr.ancestors(folderId).map((a) => a.id);
    const parent = rows.find((r) => anc.includes(r.folderId));
    if (parent) throw new BadRequestException(`Папка уже видна в проекте через «${tr.byId.get(parent.folderId)?.name ?? ''}»`);
    // подключаем родителя — вложенные подключения становятся лишними
    const sub = new Set(tr.subtree(folderId));
    const nested = rows.filter((r) => sub.has(r.folderId));
    if (nested.length) await this.links.delete({ tenantId, id: In(nested.map((r) => r.id)) });
    await this.links.save(this.links.create({ tenantId, projectId, folderId, mode: mode === 'read' ? 'read' : 'edit', createdByUserId: userId }));
    return this.list(tenantId, projectId);
  }

  async setMode(tenantId: string, projectId: string, linkId: string, mode: Mode) {
    const r = await this.links.findOne({ where: { tenantId, projectId, id: linkId } });
    if (!r) throw new NotFoundException('Связь не найдена');
    r.mode = mode === 'read' ? 'read' : 'edit';
    await this.links.save(r);
    return this.list(tenantId, projectId);
  }

  /** Отключить — удаляется только связь, файлы остаются в Медиа. */
  async unlink(tenantId: string, projectId: string, linkId: string) {
    await this.links.delete({ tenantId, projectId, id: linkId });
    return this.list(tenantId, projectId);
  }

  /** «Создать папку проекта»: в разделе «Проекты» (или в единственном отеле сотрудника) и сразу подключить. */
  async createForProject(tenantId: string, userId: string | null, projectId: string, projectName: string, acc: HotelAcc) {
    const base = String(projectName || '').trim().slice(0, 180) || 'Project';
    let place: { hotelId?: string | null; collectionId?: string | null } = {};
    if (acc) {
      if (acc.length !== 1) throw new BadRequestException('Выберите папку в своём отеле через «Подключить папку»');
      place = { hotelId: acc[0] };
    } else {
      const t = await this.tenants.findOne({ where: { id: tenantId }, select: ['id', 'uiLanguage'] });
      const names = Object.values(PROJECTS_SECTION);
      const all = await this.collections.find({ where: { tenantId } });
      let c = all.find((x) => names.includes(x.name.trim()));
      if (!c) c = await this.collections.save(this.collections.create({ tenantId, name: PROJECTS_SECTION[String(t?.uiLanguage || 'ru').slice(0, 2)] || PROJECTS_SECTION.ru }));
      place = { collectionId: c.id };
    }
    // не плодим одноимённые папки в одном месте
    const siblings = await this.folders.find({
      where: { tenantId, parentId: null as any, ...(place.hotelId ? { hotelId: place.hotelId } : { collectionId: place.collectionId! }) },
      select: ['id', 'name'],
    });
    const taken = new Set(siblings.map((s) => s.name.toLowerCase()));
    let name = base;
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} (${i})`;
    const f = await this.media.createFolder(tenantId, userId, { name, ...place }, acc);
    return this.link(tenantId, userId, projectId, f.id, 'edit', acc);
  }

  /** Папка внутри подключённого поддерева → режим связи. Иначе 404 (не раскрываем чужие папки). */
  private async scope(tenantId: string, projectId: string, folderId: string) {
    if (!uuidRe.test(String(folderId || ''))) throw new NotFoundException('Папка не найдена');
    const rows = await this.links.find({ where: { tenantId, projectId } });
    const tr = await this.tree(tenantId);
    const anc = tr.ancestors(folderId);
    if (!anc.length) throw new NotFoundException('Папка не найдена');
    const idx = anc.findIndex((a) => rows.some((r) => r.folderId === a.id));
    if (idx < 0) throw new NotFoundException('Папка не подключена к проекту');
    const root = rows.find((r) => r.folderId === anc[idx].id)!;
    return { tr, root, mode: root.mode, crumbs: anc.slice(idx) };
  }

  /** Содержимое папки для проекта: путь от подключённой папки, подпапки (со счётчиками), файлы. */
  async browse(tenantId: string, projectId: string, folderId: string) {
    const { tr, root, mode, crumbs } = await this.scope(tenantId, projectId, folderId);
    const kids = tr.kids.get(folderId) || [];
    const subs = new Map(kids.map((k) => [k.id, tr.subtree(k.id)]));
    const cnt = await this.counts(tenantId, [...new Set([...subs.values()].flat())]);
    const files = await this.files.find({ where: { tenantId, folderId }, order: { name: 'ASC' } });
    return {
      folderId,
      linkId: root.id,
      mode,
      crumbs: crumbs.map((c) => ({ id: c.id, name: c.name })),
      folders: kids.map((k) => {
        const s = subs.get(k.id) || [];
        return {
          id: k.id,
          name: k.name,
          createdAt: k.createdAt,
          filesCount: s.reduce((n, id) => n + (cnt.get(id)?.n ?? 0), 0),
          bytes: s.reduce((n, id) => n + (cnt.get(id)?.bytes ?? 0), 0),
        };
      }),
      files: files.map((f) => this.media.fileDto(f)),
    };
  }

  private async assertEdit(tenantId: string, projectId: string, folderId: string) {
    const s = await this.scope(tenantId, projectId, folderId);
    if (s.mode !== 'edit') throw new ForbiddenException('Папка подключена только для просмотра');
    return s;
  }

  async createSubfolder(tenantId: string, userId: string | null, projectId: string, parentId: string, name: string) {
    await this.assertEdit(tenantId, projectId, parentId);
    // доступ дан проектом — ограничение по отелям уже проверено при подключении папки
    return this.media.createFolder(tenantId, userId, { name, parentId }, null);
  }

  /** Файлы проекта (id) — только из подключённых поддеревьев. */
  private async filesInScope(tenantId: string, projectId: string, ids: string[]) {
    const list = [...new Set((ids || []).filter((x) => uuidRe.test(String(x))))];
    if (!list.length) return [];
    const rows = await this.files.find({ where: { tenantId, id: In(list) }, select: ['id', 'folderId'] });
    const out: Array<{ id: string; folderId: string; mode: Mode }> = [];
    const cache = new Map<string, Mode | null>();
    for (const r of rows) {
      if (!cache.has(r.folderId)) cache.set(r.folderId, await this.scope(tenantId, projectId, r.folderId).then((s) => s.mode).catch(() => null));
      const m = cache.get(r.folderId);
      if (m) out.push({ id: r.id, folderId: r.folderId, mode: m });
    }
    return out;
  }

  async deleteFiles(tenantId: string, projectId: string, ids: string[]) {
    const ok = (await this.filesInScope(tenantId, projectId, ids)).filter((f) => f.mode === 'edit');
    if (!ok.length) return { deleted: 0 };
    return this.media.deleteFiles(tenantId, ok.map((f) => f.id), null);
  }

  async renameFile(tenantId: string, projectId: string, id: string, name: string) {
    const [f] = await this.filesInScope(tenantId, projectId, [id]);
    if (!f) throw new NotFoundException('Файл не найден');
    if (f.mode !== 'edit') throw new ForbiddenException('Папка подключена только для просмотра');
    return this.media.renameFile(tenantId, id, name, null);
  }

  async downloadTicket(tenantId: string, projectId: string, body: { fileIds?: string[]; folderIds?: string[] }) {
    const fileIds = (await this.filesInScope(tenantId, projectId, body.fileIds || [])).map((f) => f.id);
    const folderIds: string[] = [];
    for (const id of body.folderIds || []) {
      await this.scope(tenantId, projectId, id);
      folderIds.push(id);
    }
    return this.media.crmDownloadTicket(tenantId, { fileIds, folderIds }, null);
  }

  // ───── загрузка по частям: тот же механизм, что в Медиа (квота, сжатие PDF, облако) ─────

  async initUpload(tenantId: string, userId: string | null, projectId: string, body: { folderId?: string; name?: string; size?: number }) {
    await this.assertEdit(tenantId, projectId, String(body.folderId || ''));
    return this.media.initUpload(tenantId, userId, body, null);
  }

  private async uploadInScope(tenantId: string, projectId: string, uploadId: string) {
    if (!uuidRe.test(String(uploadId || ''))) throw new NotFoundException('Загрузка не найдена');
    const up = await this.uploads.findOne({ where: { tenantId, id: uploadId }, select: ['id', 'folderId', 'createdByUserId'] });
    if (!up) throw new NotFoundException('Загрузка не найдена или устарела');
    await this.assertEdit(tenantId, projectId, up.folderId);
    return up;
  }

  async appendChunk(tenantId: string, projectId: string, uploadId: string, offset: number, chunk: Buffer | undefined) {
    await this.uploadInScope(tenantId, projectId, uploadId);
    return this.media.appendChunk(tenantId, uploadId, offset, chunk);
  }

  async completeUpload(tenantId: string, projectId: string, uploadId: string, meta: { width?: number; height?: number; durationSec?: number }, thumb: Buffer | undefined) {
    await this.uploadInScope(tenantId, projectId, uploadId);
    return this.media.completeUpload(tenantId, uploadId, meta, thumb);
  }

  async abortUpload(tenantId: string, projectId: string, uploadId: string) {
    const up = await this.uploadInScope(tenantId, projectId, uploadId).catch(() => null);
    if (!up) return { ok: true };
    return this.media.abortUpload(tenantId, uploadId);
  }
}
