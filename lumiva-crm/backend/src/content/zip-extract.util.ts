import { inflateRawSync } from 'zlib';

/**
 * Минимальный распаковщик zip (без зависимостей): центральный каталог → файлы. Поддерживает
 * методы 0 (без сжатия) и 8 (deflate) — этого хватает для архивов экспорта (Gamma PNG-export).
 * Защита: не больше maxFiles файлов и maxBytes суммарно после распаковки.
 */
export function extractZip(buf: Buffer, opts: { maxFiles?: number; maxBytes?: number } = {}): Array<{ name: string; data: Buffer }> {
  const maxFiles = opts.maxFiles ?? 50;
  const maxBytes = opts.maxBytes ?? 200 * 1024 * 1024;
  // End Of Central Directory: сигнатура 0x06054b50, ищем с конца (комментарий архива до 64 КБ)
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip archive');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out: Array<{ name: string; data: Buffer }> = [];
  let total = 0;
  for (let n = 0; n < count && out.length < maxFiles; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('broken zip central directory');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue; // папка
    if (buf.readUInt32LE(localOff) !== 0x04034b50) throw new Error('broken zip local header');
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(start, start + compSize);
    let data: Buffer;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) data = inflateRawSync(raw, { maxOutputLength: maxBytes - total });
    else continue; // другие методы сжатия не нужны
    total += data.length;
    if (total > maxBytes) throw new Error('zip is too large');
    out.push({ name, data });
  }
  return out;
}
