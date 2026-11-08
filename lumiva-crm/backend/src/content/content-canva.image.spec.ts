import axios from 'axios';
import { ContentCanvaService } from './content-canva.service';

describe('Canva image generation', () => {
  const conn = { id: 'c1', tenant_id: 't1' } as any;
  function make(caps: string[], jobs: any[]) {
    const appended: any[] = [];
    const content: any = {
      registerCanva: () => undefined,
      getPost: async () => ({ id: 'p1', media: [], format: 'post' }),
      saveImage: async () => ({ url: '/uploads/content/x.png', path: '' }),
      savePost: async (_t: string, _a: any, _id: string, patch: any) => {
        appended.push(patch);
        return { id: 'p1', ...patch };
      },
    };
    const svc = new ContentCanvaService({} as any, {} as any, content);
    const calls: any[] = [];
    (svc as any).connectionFor = async () => conn;
    (svc as any).api = async (_c: any, method: string, path: string, data?: any) => {
      calls.push({ method, path, data });
      if (path === '/users/me/capabilities') return { capabilities: caps };
      if (path === '/image-generations' && method === 'POST') return { job: { id: 'job1', status: 'in_progress' } };
      if (path === '/image-generations/job1') return { job: jobs.shift() };
      throw new Error(`unexpected ${path}`);
    };
    return { svc, calls, appended };
  }
  beforeEach(() => {
    jest.spyOn(axios, 'get').mockResolvedValue({ data: Buffer.from('img'), headers: { 'content-type': 'image/png' } } as any);
    jest.spyOn(global, 'setTimeout').mockImplementation(((fn: any) => fn()) as any);
  });
  afterEach(() => jest.restoreAllMocks());

  it('refuses without the image_generation capability', async () => {
    const { svc, calls } = make(['autofill'], []);
    await expect(svc.generateImage('t1', { userId: 'u' }, 'p1', { prompt: 'cat' })).rejects.toThrow(/недоступна/);
    expect(calls.some((c) => c.path === '/image-generations')).toBe(false);
    expect((await svc.imageGenLine('t1'))).toBe('');
  });

  it('generates, waits for the job and appends the image', async () => {
    const { svc, calls, appended } = make(['image_generation'], [{ status: 'in_progress' }, { status: 'success', result: { image: { url: 'https://cdn/x.png', width: 1080, height: 1350 } } }]);
    await svc.generateImage('t1', { userId: 'u' }, 'p1', { prompt: 'hotel pool at sunset', aspect: 'square' });
    const create = calls.find((c) => c.path === '/image-generations');
    expect(create.data).toMatchObject({ prompt: 'hotel pool at sunset', aspect_ratio: 'square' });
    expect(create.data.idempotency_key).toMatch(/^[0-9a-f-]{36}$/);
    expect(appended[0].media).toEqual([{ url: '/uploads/content/x.png', kind: 'image', approved: null, note: 'Canva AI' }]);
    expect(await svc.imageGenLine('t1')).toContain('canvaImagePrompt');
  });

  it('surfaces a failed job', async () => {
    const { svc } = make(['image_generation'], [{ status: 'failed', error: { code: 'unsafe_input', message: 'Prompt rejected' } }]);
    await expect(svc.generateImage('t1', { userId: 'u' }, 'p1', { prompt: 'x', aspect: 'bogus' })).rejects.toThrow(/Prompt rejected/);
  });
});
