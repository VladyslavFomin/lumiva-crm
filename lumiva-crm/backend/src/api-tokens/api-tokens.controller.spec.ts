import { ForbiddenException } from '@nestjs/common';
import { ApiTokensController } from './api-tokens.controller';
import { ApiTokensService } from './api-tokens.service';

const SECRET = 'tok_0123456789abcdef0123456789';

describe('ApiTokensController', () => {
  const row = {
    id: 'id1',
    tenantId: 't1',
    name: 'site',
    token: SECRET,
    isActive: true,
  };
  const repo = {
    find: () => Promise.resolve([{ ...row }]),
    findOne: () => Promise.resolve({ ...row }),
    create: (x: object) => x,
    save: (x: object) => Promise.resolve(x),
    remove: () => Promise.resolve(),
  };
  const service = new ApiTokensService(repo as never, repo as never);
  const auth = { verifyUserPassword: () => Promise.resolve(true) };
  const rbac = { canForUser: jest.fn(() => Promise.resolve(false)) };
  const c = new ApiTokensController(service, auth as never, rbac as never);
  const owner = { tenantId: 't1', userId: 'u1', role: 'owner' } as never;
  const sales = {
    tenantId: 't1',
    userId: 'u2',
    role: 'sales',
    staffUserId: 's2',
  } as never;

  it('is closed to employees without the company settings permission', async () => {
    for (const call of [
      () => c.list(sales),
      () => c.getOne(sales, 'id1'),
      () => c.create(sales, { name: 'x' }),
      () => c.update(sales, 'id1', {}),
      () => c.remove(sales, 'id1'),
      () => c.revealMarketingToken(sales, { password: 'p' }),
      () => c.regenerateMarketingToken(sales, { password: 'p' }),
    ])
      await expect(call()).rejects.toBeInstanceOf(ForbiddenException);
    rbac.canForUser.mockResolvedValueOnce(true);
    expect(await c.list(sales)).toHaveLength(1);
  });

  it('returns the full token only once, on creation', async () => {
    for (const r of [
      await c.list(owner),
      await c.getOne(owner, 'id1'),
      await c.update(owner, 'id1', { isActive: false }),
    ])
      expect(JSON.stringify(r)).not.toContain(SECRET);
    expect((await c.list(owner))[0].tokenPreview).toBe('••••••••6789');

    const created = await c.create(owner, {
      name: 'x',
      token: 'weak',
    } as never);
    expect(created.token).toMatch(/^tok_[0-9a-f]{48}$/);
  });
});
