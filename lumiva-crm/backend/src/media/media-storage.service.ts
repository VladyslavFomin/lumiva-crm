import { Injectable, Logger } from '@nestjs/common';
import { createReadStream, createWriteStream } from 'fs';
import { copyFile, mkdir, stat, unlink, writeFile } from 'fs/promises';
import { dirname } from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { joinUploadsAbsolute } from '../common/uploads-root.util';

/** Где лежат байты файла Медиа: диск сервера (том uploads) или объектное хранилище (Backblaze B2, S3-совместимое) */
export type MediaBackend = 'local' | 's3';

export interface MediaObjectHead {
  size: number;
}

/**
 * Хранилище файлов Медиа. Ключ объекта = storagePath / thumbPath из media_files (`media/<tenant>/<id>.<ext>`) —
 * один и тот же и на диске, и в bucket, схема путей не меняется.
 *
 * Включение облака: MEDIA_STORAGE=s3 + MEDIA_S3_ENDPOINT / MEDIA_S3_REGION / MEDIA_S3_BUCKET / MEDIA_S3_KEY_ID /
 * MEDIA_S3_SECRET. Без них всё работает как раньше (диск). Уже загруженные на диск файлы продолжают отдаваться с диска,
 * пока их не перенесёт `scripts/media-to-s3.js`.
 */
@Injectable()
export class MediaStorageService {
  private readonly log = new Logger(MediaStorageService.name);
  private client: S3Client | null = null;
  private readonly bucket = process.env.MEDIA_S3_BUCKET || '';

  /** Куда пишутся новые загрузки */
  get defaultBackend(): MediaBackend {
    return this.s3Configured ? 's3' : 'local';
  }

  get s3Configured(): boolean {
    return (
      process.env.MEDIA_STORAGE === 's3' &&
      !!process.env.MEDIA_S3_ENDPOINT &&
      !!process.env.MEDIA_S3_BUCKET &&
      !!process.env.MEDIA_S3_KEY_ID &&
      !!process.env.MEDIA_S3_SECRET
    );
  }

  /** redirect — 302 на подписанную ссылку bucket (Range отдаёт B2); proxy — байты идут через API (если CORS bucket не настроен) */
  get delivery(): 'redirect' | 'proxy' {
    return process.env.MEDIA_S3_DELIVERY === 'proxy' ? 'proxy' : 'redirect';
  }

  private s3(): S3Client {
    if (!this.s3Configured) throw new Error('Облачное хранилище Медиа не настроено (MEDIA_STORAGE / MEDIA_S3_*)');
    if (!this.client) {
      this.client = new S3Client({
        endpoint: process.env.MEDIA_S3_ENDPOINT,
        region: process.env.MEDIA_S3_REGION || 'us-east-1',
        credentials: { accessKeyId: process.env.MEDIA_S3_KEY_ID!, secretAccessKey: process.env.MEDIA_S3_SECRET! },
        forcePathStyle: process.env.MEDIA_S3_PATH_STYLE === '1',
        // B2 и другие S3-совместимые хранилища не понимают контрольные суммы «по умолчанию» новых SDK (aws-chunked)
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
        maxAttempts: 4,
      });
    }
    return this.client;
  }

  private static isNotFound(e: any) {
    return e?.name === 'NotFound' || e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404;
  }

  /** Залить локальный файл (большие — частями по 16 МБ) */
  async putFile(backend: MediaBackend, key: string, absPath: string, contentType: string): Promise<void> {
    if (backend === 'local') {
      const dst = joinUploadsAbsolute(key);
      if (dst === absPath) return;
      await mkdir(dirname(dst), { recursive: true });
      await copyFile(absPath, dst);
      return;
    }
    const size = (await stat(absPath)).size;
    const up = new Upload({
      client: this.s3(),
      params: { Bucket: this.bucket, Key: key, Body: createReadStream(absPath), ContentType: contentType || 'application/octet-stream', ContentLength: size },
      partSize: 16 * 1024 * 1024,
      queueSize: 3,
      leavePartsOnError: false,
    });
    await up.done();
    const head = await this.head('s3', key);
    if (!head || head.size !== size) throw new Error(`объект ${key} в хранилище ${head ? `${head.size} байт` : 'не найден'}, ожидалось ${size}`);
  }

  async putBuffer(backend: MediaBackend, key: string, buf: Buffer, contentType: string): Promise<void> {
    if (backend === 'local') {
      const dst = joinUploadsAbsolute(key);
      await mkdir(dirname(dst), { recursive: true });
      await writeFile(dst, buf);
      return;
    }
    await this.s3().send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: buf, ContentType: contentType, ContentLength: buf.length }));
  }

  async head(backend: MediaBackend, key: string): Promise<MediaObjectHead | null> {
    if (backend === 'local') {
      const st = await stat(joinUploadsAbsolute(key)).catch(() => null);
      return st ? { size: st.size } : null;
    }
    try {
      const r = await this.s3().send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return { size: Number(r.ContentLength || 0) };
    } catch (e) {
      if (MediaStorageService.isNotFound(e)) return null;
      throw e;
    }
  }

  async delete(backend: MediaBackend, key: string | null | undefined): Promise<void> {
    if (!key) return;
    if (backend === 'local') {
      await unlink(joinUploadsAbsolute(key)).catch(() => undefined);
      return;
    }
    try {
      await this.s3().send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
    } catch (e) {
      if (!MediaStorageService.isNotFound(e)) this.log.warn(`delete ${key}: ${(e as Error).message}`);
    }
  }

  /** Копия на той же стороне (дублирование раздела): на B2 — без скачивания, CopyObject */
  async copy(backend: MediaBackend, src: string, dst: string): Promise<void> {
    if (backend === 'local') {
      const to = joinUploadsAbsolute(dst);
      await mkdir(dirname(to), { recursive: true });
      await copyFile(joinUploadsAbsolute(src), to);
      return;
    }
    await this.s3().send(new CopyObjectCommand({ Bucket: this.bucket, Key: dst, CopySource: `${this.bucket}/${src.split('/').map(encodeURIComponent).join('/')}` }));
  }

  /** Поток байтов (ZIP папки, режим proxy); range — «bytes=0-1023» */
  async getStream(backend: MediaBackend, key: string, range?: string): Promise<{ stream: Readable; size: number; contentRange: string | null; length: number }> {
    if (backend === 'local') {
      const abs = joinUploadsAbsolute(key);
      const st = await stat(abs);
      return { stream: createReadStream(abs), size: st.size, contentRange: null, length: st.size };
    }
    const r = await this.s3().send(new GetObjectCommand({ Bucket: this.bucket, Key: key, ...(range ? { Range: range } : {}) }));
    const total = r.ContentRange ? Number(/\/(\d+)$/.exec(r.ContentRange)?.[1] || r.ContentLength || 0) : Number(r.ContentLength || 0);
    return { stream: r.Body as Readable, size: total, contentRange: r.ContentRange || null, length: Number(r.ContentLength || 0) };
  }

  /** Скачать объект во временный файл (перепаковка старых PDF уже в облаке) */
  async downloadToFile(backend: MediaBackend, key: string, absPath: string): Promise<void> {
    await mkdir(dirname(absPath), { recursive: true });
    if (backend === 'local') {
      await copyFile(joinUploadsAbsolute(key), absPath);
      return;
    }
    const { stream } = await this.getStream('s3', key);
    await pipeline(stream, createWriteStream(absPath));
  }

  /** Короткоживущая ссылка на объект в bucket (просмотр inline / скачивание attachment) */
  async signedUrl(key: string, ttlSec: number, opts: { contentType?: string; disposition?: string } = {}): Promise<string> {
    return getSignedUrl(
      this.s3(),
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ...(opts.contentType ? { ResponseContentType: opts.contentType } : {}),
        ...(opts.disposition ? { ResponseContentDisposition: opts.disposition } : {}),
      }),
      { expiresIn: Math.max(60, Math.min(7 * 24 * 3600, Math.round(ttlSec))) },
    );
  }
}
