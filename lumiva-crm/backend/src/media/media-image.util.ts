import type { Readable } from 'stream';
// sharp — только для уменьшенных копий при скачивании; оригинал на диске/в облаке не меняется.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const sharp = require('sharp');

sharp.cache(false); // не держим декодированные картинки в памяти между запросами
sharp.concurrency(2);

/** Допустимые варианты «качества» при скачивании: процент от стороны оригинала. 100 — оригинал. */
export const MEDIA_DL_SCALES = [100, 70, 50] as const;
export type MediaDlScale = (typeof MEDIA_DL_SCALES)[number];

export function parseDlScale(q: unknown): MediaDlScale {
  const n = Number(q);
  return (MEDIA_DL_SCALES as readonly number[]).includes(n) ? (n as MediaDlScale) : 100;
}

// HEIC/GIF/SVG/RAW не трогаем: HEIC sharp не декодирует, GIF теряет анимацию, SVG — вектор.
const RESIZABLE = new Set(['jpg', 'jpeg', 'png', 'webp', 'avif', 'tif', 'tiff']);

export function isResizableImage(f: { kind?: string; ext?: string | null }): boolean {
  return f.kind === 'image' && RESIZABLE.has(String(f.ext || '').toLowerCase());
}

/**
 * Уменьшенная копия: стороны × scale/100 (пропорции сохраняются, без обрезки), пересжатие.
 * TIFF отдаём как JPEG. Возвращает null, если копия не меньше оригинала или файл не читается —
 * тогда вызывающий отдаёт оригинал.
 */
export async function downscaleImage(
  input: string | Readable,
  f: { ext?: string | null; name: string; sizeBytes?: number | string; width?: number | null },
  scale: MediaDlScale,
): Promise<{ buffer: Buffer; name: string; mime: string } | null> {
  if (scale >= 100) return null;
  const ext = String(f.ext || '').toLowerCase();
  try {
    const src = typeof input === 'string' ? sharp(input, { failOn: 'none' }) : input.pipe(sharp({ failOn: 'none' }));
    const img = src.rotate(); // учесть EXIF-поворот до уменьшения
    const meta = await img.metadata();
    // после rotate() метаданные ещё исходные: при orientation 5–8 ширина и высота меняются местами
    const w0 = (meta.orientation ?? 1) >= 5 ? meta.height : meta.width;
    if (!w0) return null;
    const w = Math.max(1, Math.round((w0 * scale) / 100));
    let pipe = img.resize({ width: w, withoutEnlargement: true }).keepIccProfile();
    let outExt = ext;
    let mime = 'image/jpeg';
    if (ext === 'png') {
      pipe = pipe.png({ compressionLevel: 9, adaptiveFiltering: true });
      mime = 'image/png';
    } else if (ext === 'webp') {
      pipe = pipe.webp({ quality: 80 });
      mime = 'image/webp';
    } else if (ext === 'avif') {
      pipe = pipe.avif({ quality: 60 });
      mime = 'image/avif';
    } else {
      pipe = pipe.jpeg({ quality: 82, mozjpeg: true });
      if (ext === 'tif' || ext === 'tiff') outExt = 'jpg';
    }
    const buffer: Buffer = await pipe.toBuffer();
    const orig = Number(f.sizeBytes) || 0;
    if (orig && buffer.length >= orig && outExt === ext) return null;
    const base = f.name.replace(/\.[^.]+$/, '');
    return { buffer, name: `${base}_${scale}.${outExt}`, mime };
  } catch {
    return null;
  }
}
