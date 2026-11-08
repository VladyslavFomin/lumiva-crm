import archiver from 'archiver';
import { PassThrough } from 'stream';
import { exportImages } from './content-gamma.service';

const PNG = (t: string) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(t)]);

describe('Gamma export images', () => {
  it('accepts a single PNG (1-card export)', () => {
    const r = exportImages(PNG('one'));
    expect(r).toHaveLength(1);
    expect(r[0].ext).toBe('.png');
  });
  it('accepts a zip of cards, ordered, images only', async () => {
    const a = archiver('zip');
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on('data', (c) => chunks.push(c));
    const end = new Promise((r) => out.on('end', r));
    a.pipe(out);
    a.append(PNG('b'), { name: '2.png' });
    a.append(PNG('a'), { name: '1.png' });
    a.append(Buffer.from('note'), { name: 'x.txt' });
    await a.finalize();
    await end;
    expect(exportImages(Buffer.concat(chunks)).map((f) => f.name)).toEqual(['1.png', '2.png']);
  });
  it('rejects unknown content (e.g. an HTML error page)', () => {
    expect(() => exportImages(Buffer.from('<html>expired</html>'))).toThrow(/формат/);
  });
});
