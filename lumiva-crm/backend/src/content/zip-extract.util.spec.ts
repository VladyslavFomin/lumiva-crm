import archiver from 'archiver';
import { PassThrough } from 'stream';
import { extractZip } from './zip-extract.util';

async function makeZip(files: Array<{ name: string; data: Buffer; store?: boolean }>): Promise<Buffer> {
  const a = archiver('zip', { zlib: { level: 9 } });
  const out = new PassThrough();
  const chunks: Buffer[] = [];
  out.on('data', (c) => chunks.push(c));
  const done = new Promise((r) => out.on('end', r));
  a.pipe(out);
  for (const f of files) a.append(f.data, { name: f.name, store: f.store });
  await a.finalize();
  await done;
  return Buffer.concat(chunks);
}

describe('extractZip', () => {
  it('reads deflated and stored files, skips folders', async () => {
    const big = Buffer.alloc(50_000, 7);
    const zip = await makeZip([
      { name: 'cards/2.png', data: Buffer.from('second') },
      { name: 'cards/1.png', data: big },
      { name: 'raw.txt', data: Buffer.from('plain'), store: true },
    ]);
    const files = extractZip(zip);
    expect(files.map((f) => f.name).sort()).toEqual(['cards/1.png', 'cards/2.png', 'raw.txt']);
    expect(files.find((f) => f.name === 'cards/1.png')!.data.equals(big)).toBe(true);
    expect(files.find((f) => f.name === 'raw.txt')!.data.toString()).toBe('plain');
  });
  it('rejects non-zip and enforces limits', async () => {
    expect(() => extractZip(Buffer.from('hello world, definitely not a zip file'))).toThrow();
    const zip = await makeZip([{ name: 'a.png', data: Buffer.alloc(10_000, 1) }]);
    expect(() => extractZip(zip, { maxBytes: 1000 })).toThrow();
  });
});
