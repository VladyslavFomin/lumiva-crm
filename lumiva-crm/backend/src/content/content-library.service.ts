import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Cron } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import { stat, unlink } from 'fs/promises';
import { joinUploadsAbsolute } from '../common/uploads-root.util';
import { StorageQuotaService } from '../storage-quota/storage-quota.service';
import { RbacService } from '../rbac/rbac.service';
import { ContentService, pgRows, type ContentLibraryHooks } from './content.service';
import type { MediaItem } from './content-adapters';

/** Длинная сторона фото в посте: хватает для 1080-px лент и сторис, файл остаётся < 8 МБ (лимит Instagram). */
const MAX_SIDE = 2160;
const VIDEO_EXT = new Set(['mp4', 'mov', 'm4v', 'webm']);
const MAX_VIDEO_BYTES = 500 * 1024 * 1024;

/**
 * SMM ← «Медиа»: фото и видео медиатеки в пост. Файлы Медиа закрыты (подписанные ссылки, доступ по отелям),
 * а соцсети забирают картинку по публичной ссылке — поэтому в пост кладётся КОПИЯ (фото — уменьшенная до
 * 2160 px, с поворотом по EXIF). Удаление/перенос файла в Медиа запланированный пост не ломает.
 * MediaService берём лениво (ModuleRef): MediaModule ↔ Leads ↔ AI ↔ Content — цикл модулей.
 */
/** Сколько файлов медиатеки показываем ИИ в промпте (описанные и давно не использованные — первыми). */
const CATALOG_LIMIT = 80;
/** Сколько фото описываем за проход на компанию (vision detail=low ≈ 0,01 ¢ за кадр). */
const CAPTION_BATCH = 30;

@Injectable()
export class ContentLibraryService implements OnModuleInit, ContentLibraryHooks {
  private readonly log = new Logger(ContentLibraryService.name);
  private captioning = false;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly moduleRef: ModuleRef,
    private readonly content: ContentService,
    private readonly quota: StorageQuotaService,
    private readonly rbac: RbacService,
  ) {}

  onModuleInit(): void {
    this.content.registerLibrary(this);
  }

  private async q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    return pgRows<T>(await this.db.query(sql, params));
  }

  // ───────────── ИИ: каталог медиатеки ─────────────

  /**
   * Каталог для промпта ИИ-офиса / ИИ-сотрудника: ref (первые 8 символов id) · фото/видео · отель / папка ·
   * имя · описание · когда последний раз было в посте. Пусто — в «Медиа» нет фото/видео.
   */
  async promptLine(tenantId: string): Promise<string> {
    type Row = { id: string; name: string; kind: string; width: number | null; height: number | null; durationSec: number | null; sizeBytes: string; aiCaption: string | null; folder: string; hotel: string | null; used: string | null };
    // фото и видео — отдельными списками: видео мало, но их нельзя вытеснить сотней фото (из них делаются Reels и сторис)
    const pick = (kind: 'image' | 'video', limit: number) =>
      this.q<Row>(
      `WITH used AS (
         SELECT m->'origin'->>'mediaFileId' AS fid, max(p.created_at) AS at
           FROM content_posts p CROSS JOIN LATERAL jsonb_array_elements(p.media) m
          WHERE p.tenant_id = $1 AND m ? 'origin'
          GROUP BY 1
       )
       SELECT f.id, f.name, f.kind, f.width, f.height, f."durationSec", f."sizeBytes", f."aiCaption", d.name AS folder, h.name AS hotel, to_char(u.at, 'YYYY-MM-DD') AS used
         FROM media_files f
         JOIN media_folders d ON d.id = f."folderId"
         LEFT JOIN hotels h ON h.id = d."hotelId"
         LEFT JOIN used u ON u.fid = f.id::text
        WHERE f."tenantId" = $1 AND f.kind = $2
        ORDER BY (f."aiCaption" IS NULL), u.at NULLS FIRST, f."createdAt" DESC
        LIMIT ${limit}`,
      [tenantId, kind],
    );
    const [photos, videos] = await Promise.all([pick('image', CATALOG_LIMIT), pick('video', 30)]);
    if (!photos.length && !videos.length) return '';
    const line = (r: Row) => {
      const shape = r.width && r.height ? (r.width > r.height * 1.1 ? 'landscape' : r.height > r.width * 1.1 ? 'portrait' : 'square') : '';
      const where = [r.hotel, r.folder].filter(Boolean).join(' / ');
      const vid = r.kind === 'video' ? `${r.durationSec ? ` ${r.durationSec}s` : ''} ${Math.max(1, Math.round(Number(r.sizeBytes || 0) / 1048576))} MB` : '';
      return `- ${r.id.slice(0, 8)} · ${r.kind === 'video' ? 'VIDEO' : 'photo'}${shape ? ` ${shape}` : ''}${vid} · ${where} · "${r.name}"${r.aiCaption ? ` · ${r.aiCaption}` : ''}${r.used ? ` · used in a post ${r.used}` : ''}`;
    };
    const rows = [...videos, ...photos];
    return `MEDIA LIBRARY — the company's REAL photos and videos (section «Медиа»). For posts about the company, its hotels, rooms, food, places, team or events PREFER these over AI-generated images: put their ids in posts[].mediaIds (up to 10 photos = carousel; ONE video id = a video post: format "reel" for Instagram Reels, or "story" for a video story; Telegram takes videos ≤ 20 MB, a vertical (portrait) video suits Reels/stories best) and then leave imagePrompt/canva*/gamma out. Pick files whose hotel/folder/description match the post topic; never use a photo of one hotel in a post about another. Avoid files used in a post during the last 30 days unless nothing else fits. The brand overlay (headline + logo) is put on the real photo automatically; brand.layout "logo" = clean photo with only the logo. If nothing fits, use the usual image options.
${rows.map(line).join('\n')}`;
  }

  /** Ссылки ИИ (8 символов id или полный id) → копии в пост. Неизвестные ссылки молча пропускаем. */
  async importForAi(tenantId: string, refs: string[]): Promise<MediaItem[]> {
    const clean = [...new Set(refs.map((r) => String(r || '').toLowerCase().trim()).filter((r) => /^[0-9a-f-]{8,36}$/.test(r)))].slice(0, 10);
    if (!clean.length) return [];
    const rows = await this.q<{ id: string }>(
      `SELECT id FROM media_files WHERE "tenantId" = $1 AND kind IN ('image','video') AND left(id::text, 8) = ANY($2::text[])`,
      [tenantId, clean.map((r) => r.slice(0, 8))],
    );
    const byRef = new Map(rows.map((r) => [r.id.slice(0, 8), r.id]));
    const ids = clean.map((r) => (r.length === 36 && rows.some((x) => x.id === r) ? r : byRef.get(r.slice(0, 8)))).filter((x): x is string => !!x);
    if (!ids.length) return [];
    return (await this.importFiles(tenantId, ids, null)).items;
  }

  // ───────────── ИИ: описания фото ─────────────

  /**
   * Описываем фото медиатеки (vision), чтобы ИИ выбирал не по имени «IMG_2034.jpg». Только у компаний с
   * подключёнными каналами SMM. aiCaptionAt ставится и на нечитаемой картинке (не крутимся на битом файле);
   * ИИ недоступен (баланс, ИИ отключён компании) — компанию пропускаем до следующего прохода, файлы не помечаем.
   */
  @Cron('*/20 * * * *')
  async captionPending(): Promise<void> {
    if (this.captioning || process.env.CONTENT_CAPTIONS_OFF === '1') return;
    this.captioning = true;
    try {
      const tenants = await this.q<{ tenant_id: string }>(
        `SELECT DISTINCT c.tenant_id FROM content_channels c
          WHERE c.enabled = true AND EXISTS (SELECT 1 FROM media_files f WHERE f."tenantId" = c.tenant_id AND f."aiCaptionAt" IS NULL AND f.kind IN ('image','video'))`,
      );
      for (const t of tenants) await this.captionTenant(t.tenant_id).catch((e) => this.log.warn(`captions ${t.tenant_id}: ${(e as Error).message}`));
    } finally {
      this.captioning = false;
    }
  }

  async captionTenant(tenantId: string, limit = CAPTION_BATCH): Promise<{ done: number; failed: number }> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const sharp = require('sharp');
    const svc = this.media();
    const files = await this.q<{ id: string; name: string; kind: string; storagePath: string; thumbPath: string | null; storageBackend: 'local' | 's3'; folder: string; hotel: string | null }>(
      `SELECT f.id, f.name, f.kind, f."storagePath", f."thumbPath", f."storageBackend", d.name AS folder, h.name AS hotel
         FROM media_files f JOIN media_folders d ON d.id = f."folderId" LEFT JOIN hotels h ON h.id = d."hotelId"
        WHERE f."tenantId" = $1 AND f."aiCaptionAt" IS NULL AND (f.kind = 'image' OR (f.kind = 'video' AND f."thumbPath" IS NOT NULL))
        ORDER BY f."createdAt" DESC LIMIT $2`,
      [tenantId, limit],
    );
    let done = 0;
    let failed = 0;
    for (const f of files) {
      let jpeg: Buffer | null = null;
      try {
        const src: Buffer = await svc.fileBuffer({ storagePath: f.thumbPath || f.storagePath, storageBackend: f.storageBackend });
        jpeg = await sharp(src, { failOn: 'none' }).rotate().resize({ width: 512, height: 512, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
      } catch {
        jpeg = null;
      }
      if (!jpeg) {
        await this.q(`UPDATE media_files SET "aiCaptionAt" = now() WHERE id = $1`, [f.id]);
        failed++;
        continue;
      }
      try {
        const hint = `${[f.hotel, f.folder].filter(Boolean).join(' / ')} / ${f.name}${f.kind === 'video' ? ' (first frame of a video)' : ''}`;
        const cap = await this.content.aiCaption(tenantId, `data:image/jpeg;base64,${jpeg.toString('base64')}`, hint);
        await this.q(`UPDATE media_files SET "aiCaption" = $2, "aiCaptionAt" = now() WHERE id = $1`, [f.id, cap || null]);
        done++;
      } catch (e) {
        // ИИ недоступен (нет баланса, ИИ платформы отключён компании, сбой провайдера) — файлы не помечаем,
        // попробуем в следующий проход; битые картинки помечены выше
        this.log.warn(`captions ${tenantId}: AI unavailable (${String((e as Error).message || '').slice(0, 160)})`);
        break;
      }
    }
    if (done || failed) this.log.log(`captions ${tenantId}: ${done} described, ${failed} skipped`);
    return { done, failed };
  }

  private media(): any {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { MediaService } = require('../media/media.service');
    const svc = this.moduleRef.get(MediaService, { strict: false });
    if (!svc) throw new BadRequestException('Модуль «Медиа» недоступен');
    return svc;
  }

  /** Доступ сотрудника: право «Медиа» + отели (как в самом модуле). userId=null — ИИ компании (все отели). */
  async accessFor(tenantId: string, userId: string | null, role: string): Promise<string[] | null> {
    if (userId) {
      const ok = await this.rbac.canUserAccess(tenantId, role, userId, 'media' as any).catch(() => false);
      if (!ok) throw new BadRequestException('Нет доступа к разделу «Медиа»');
      return this.media().allowedHotels(tenantId, userId, role);
    }
    return null;
  }

  /** Скопировать файлы Медиа в пост: MediaItem[] в порядке выбора. PDF и прочее пропускаются. */
  async importFiles(tenantId: string, fileIds: string[], acc: string[] | null): Promise<{ items: MediaItem[]; skipped: string[] }> {
    const svc = this.media();
    const rows: Array<{ file: any; folderName: string | null; hotelId: string | null; hotelName: string | null }> = await svc.filesForContent(tenantId, fileIds, acc);
    if (!rows.length) throw new BadRequestException('Файлы не найдены или нет доступа');
    const items: MediaItem[] = [];
    const skipped: string[] = [];
    for (const r of rows.slice(0, 10)) {
      const f = r.file;
      const origin = { mediaFileId: f.id, name: f.name, folderId: f.folderId, folderName: r.folderName ?? undefined, hotelId: r.hotelId, hotelName: r.hotelName };
      try {
        if (f.kind === 'image') {
          items.push({ ...(await this.importImage(tenantId, svc, f)), origin });
        } else if (f.kind === 'video') {
          items.push({ ...(await this.importVideo(tenantId, svc, f)), origin });
        } else skipped.push(f.name);
      } catch (e) {
        this.log.warn(`import ${f.id}: ${(e as Error).message}`);
        if (e instanceof BadRequestException && rows.length === 1) throw e;
        skipped.push(f.name);
      }
    }
    if (!items.length) throw new BadRequestException(`Не удалось взять файлы: ${skipped.join(', ')}`);
    return { items, skipped };
  }

  private async importImage(tenantId: string, svc: any, f: any): Promise<MediaItem> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const sharp = require('sharp');
    const src: Buffer = await svc.fileBuffer(f);
    let out: Buffer;
    let w: number | undefined;
    let h: number | undefined;
    try {
      const r = await sharp(src, { failOn: 'none' })
        .rotate()
        .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 86, mozjpeg: true })
        .toBuffer({ resolveWithObject: true });
      out = r.data;
      w = r.info.width;
      h = r.info.height;
    } catch {
      throw new BadRequestException(`«${f.name}»: этот формат фото не подходит для соцсетей — нужен JPG, PNG или WEBP`);
    }
    const saved = await this.content.saveImage(tenantId, out, '.jpg');
    return { url: saved.url, kind: 'image', approved: null, size: out.length, w, h };
  }

  private async importVideo(tenantId: string, svc: any, f: any): Promise<MediaItem> {
    const ext = String(f.ext || '').toLowerCase();
    if (!VIDEO_EXT.has(ext)) throw new BadRequestException(`«${f.name}»: видео для соцсетей — MP4, MOV или WEBM`);
    const size = Number(f.sizeBytes || 0);
    if (size > MAX_VIDEO_BYTES) throw new BadRequestException(`«${f.name}»: видео больше 500 МБ`);
    await this.quota.assertCanAdd(tenantId, size);
    const rel = `content/${tenantId}/${randomUUID()}.${ext === 'm4v' ? 'mp4' : ext}`;
    const abs = joinUploadsAbsolute(rel);
    try {
      await svc.fileToPath(f, abs);
    } catch (e) {
      await unlink(abs).catch(() => undefined);
      throw e;
    }
    const st = await stat(abs);
    return { url: `${this.content.publicUploadUrl(rel)}`, kind: 'video', approved: null, size: st.size, w: f.width ?? undefined, h: f.height ?? undefined };
  }
}
