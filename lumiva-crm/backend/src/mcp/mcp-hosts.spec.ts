import { McpHostsService } from './mcp-hosts.service';

describe('McpHostsService', () => {
  const findOne = jest.fn(
    ({
      where,
    }: {
      where: { customDomain: string; customDomainStatus: string };
    }) =>
      Promise.resolve(
        where.customDomain === 'crm.client.com' &&
          where.customDomainStatus === 'active'
          ? { id: 'tenant-a' }
          : null,
      ),
  );
  const hosts = new McpHostsService({ findOne } as never);
  const main = { base: 'https://crm.lumiva.agency', tenantId: null };
  const own = { base: 'https://crm.client.com', tenantId: 'tenant-a' };

  beforeAll(() => {
    process.env.MCP_PUBLIC_URL = main.base;
  });
  afterAll(() => {
    delete process.env.MCP_PUBLIC_URL;
  });

  it('answers with the client domain only when it is active', async () => {
    expect(await hosts.byHost('CRM.client.com')).toEqual(own);
    for (const h of [undefined, '', 'evil.com', 'crm.client.com:81', 'a/b@c'])
      expect(await hosts.byHost(h)).toEqual(main);
  });

  it('accepts only the exact MCP address as a resource', async () => {
    expect(await hosts.byResource(`${main.base}/v1/mcp`)).toEqual(main);
    expect(await hosts.byResource(`${own.base}/v1/mcp/`)).toEqual(own);
    for (const r of [
      'https://evil.com/v1/mcp',
      'http://crm.client.com/v1/mcp',
      'https://crm.client.com/v1/other',
      'https://crm.client.com@evil.com/v1/mcp',
      'junk',
    ])
      expect([r, await hosts.byResource(r)]).toEqual([r, null]);
  });

  it('does not query the database on every request', async () => {
    findOne.mockClear();
    await hosts.byHost('crm.client.com');
    await hosts.byHost('crm.client.com');
    expect(findOne).not.toHaveBeenCalled();
  });
});
