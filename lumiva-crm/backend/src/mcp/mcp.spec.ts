import type { AiToolsService } from '../ai/ai-tools.service';
import type { AuditLogService } from '../audit-log/audit-log.service';
import type { RbacService } from '../rbac/rbac.service';
import { redact } from './mcp-output.util';
import type { McpPrincipal } from './mcp-tokens.service';
import { MCP_TOOLS } from './mcp.catalog';
import { McpService } from './mcp.service';

const principal = (over: Partial<McpPrincipal> = {}): McpPrincipal => ({
  tokenId: 'tok',
  russian: true,
  tokenName: 'Claude',
  tenantId: 'tenant-1',
  userId: 'user-1',
  email: 'a@b.c',
  role: 'manager',
  staffUserId: 'staff-1',
  canWrite: true,
  enabledComponents: { deals: true },
  ...over,
});

function setup(result: unknown = { ok: true }, denied: string[] = []) {
  const execute = jest.fn().mockResolvedValue(JSON.stringify(result));
  const canForUser = jest.fn(
    (_t: string, _u: string, _r: string, perm: string) =>
      Promise.resolve(!denied.includes(perm)),
  );
  const log = jest.fn().mockResolvedValue(undefined);
  const service = new McpService(
    { execute } as unknown as AiToolsService,
    { canForUser } as unknown as RbacService,
    { log } as unknown as AuditLogService,
  );
  return { service, execute, log };
}
const body = (r: { content: unknown }) =>
  JSON.parse((r.content as Array<{ text: string }>)[0].text);

describe('MCP catalog', () => {
  const tools = [...MCP_TOOLS.values()];

  it('exposes no deletes, mailings, pricing or reservation writes', () => {
    const names = tools.map((t) => t.spec.name).join(' ');
    expect(names).not.toMatch(
      /delete|remove|send|email|rate|stop_sale|import|workspace|reservation_(create|update)|booking_(create|update|set)/,
    );
  });

  it('marks read and write tools correctly', () => {
    for (const { spec, definition } of tools) {
      expect(definition.annotations.readOnlyHint).toBe(!spec.write);
      // каталог Claude отклоняет описания, которые командуют моделью
      expect(JSON.stringify(definition)).not.toMatch(
        /ВСЕГДА|НИКОГДА|ОБЯЗАТЕЛЬНО|вызывай|ПЕРЕДАВАЙ|используй crm_/i,
      );
      expect(spec.titleEn).toMatch(/^[ -~]+$/);
      if (/_(create|update|change|add)_|_(create|update)$/.test(spec.name))
        expect(spec.write).toBeDefined();
    }
  });

  it('never refers to tools or chat mechanics the client does not have', () => {
    const readable = new Set(
      tools.filter((t) => !t.spec.write).map((t) => t.spec.name),
    );
    for (const { spec, definition } of tools) {
      const text = JSON.stringify([
        definition.description,
        definition.inputSchema,
      ]);
      for (const ref of text.match(/crm_[a-z_]+/g) ?? []) {
        const ok = spec.write ? MCP_TOOLS.has(ref) : readable.has(ref);
        expect(`${spec.name} -> ${ref}: ${ok}`).toBe(
          `${spec.name} -> ${ref}: true`,
        );
      }
      expect(text).not.toMatch(/REPORT:|системном промпте/);
    }
  });
});

describe('McpService', () => {
  it('read-only token neither sees nor can call write tools', async () => {
    const { service, execute } = setup();
    const p = principal({ canWrite: false });
    expect(
      (await service.listTools(p)).every((t) => t.annotations.readOnlyHint),
    ).toBe(true);
    expect(
      body(await service.callTool(p, 'crm_create_lead', { name: 'X' })).error,
    ).toBe('tool_not_available');
    expect(execute).not.toHaveBeenCalled();
  });

  it('hides tools of modules that are off and of sections without permission', async () => {
    const { service, execute } = setup({}, ['marketing']);
    const p = principal({ enabledComponents: { hotels: false } });
    const names = (await service.listTools(p)).map((t) => t.name);
    expect(names.some((n) => /hotel|reviews|deal|marketing/.test(n))).toBe(
      false,
    );
    expect(names).toContain('crm_list_leads');
    for (const n of [
      'crm_hotel_list',
      'crm_deal_list',
      'crm_marketing_roi',
      'crm_delete_contact',
    ]) {
      expect(body(await service.callTool(p, n, {})).error).toBe(
        'tool_not_available',
      );
    }
    expect(execute).not.toHaveBeenCalled();
  });

  it('rejects arguments outside the schema', async () => {
    const { service, execute } = setup();
    for (const extra of [
      { meta: { deleted: true } },
      { tenantId: 'other' },
      { amount: 1 },
      { name: { $ne: 1 } },
    ]) {
      const r = await service.callTool(principal(), 'crm_update_lead', {
        leadId: 'l1',
        ...extra,
      });
      expect(body(r).error).toBe('invalid_arguments');
    }
    expect(execute).not.toHaveBeenCalled();
  });

  it('runs the tool as the token owner and logs the change', async () => {
    const { service, execute, log } = setup({
      ok: true,
      lead: { id: 'l1', name: 'New', meta: { x: 1 } },
    });
    const r = await service.callTool(principal(), 'crm_update_lead', {
      leadId: 'l1',
      name: 'New',
    });
    expect(body(r)).toEqual({ ok: true, lead: { id: 'l1', name: 'New' } });
    expect(execute.mock.calls[0][2]).toEqual({
      tenantId: 'tenant-1',
      userId: 'user-1',
      userEmail: 'a@b.c',
      userRole: 'manager',
      staffUserId: 'staff-1',
    });
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: 'lead',
        entityId: 'l1',
        action: 'update',
        actorUserId: 'user-1',
      }),
    );
  });

  it('checks that referenced records are accessible before writing', async () => {
    const { service, execute } = setup({
      ok: false,
      error: 'lead_not_accessible',
    });
    const calls: Array<[string, Record<string, unknown>, string]> = [
      [
        'crm_create_note',
        { entityType: 'lead', entityId: 'x', content: 'c' },
        'crm_get_lead',
      ],
      ['crm_create_project', { name: 'P', companyId: 'x' }, 'crm_get_company'],
      ['crm_list_notes', { entityType: 'sale', entityId: 'x' }, 'crm_get_sale'],
      ['crm_list_company_tasks', { companyId: 'x' }, 'crm_get_company'],
    ];
    for (const [tool, args, check] of calls) {
      execute.mockClear();
      expect(body(await service.callTool(principal(), tool, args)).error).toBe(
        'record_not_accessible',
      );
      expect(execute.mock.calls.map((c) => c[0])).toEqual([check]);
    }
  });

  it('returns tool failures as MCP errors and does not log them', async () => {
    const { service, log } = setup({ ok: false, error: 'lead_not_accessible' });
    const r = await service.callTool(principal(), 'crm_update_lead', {
      leadId: 'l1',
      name: 'New',
    });
    expect(r.isError).toBe(true);
    expect(log).not.toHaveBeenCalled();
  });

  it('never returns guest documents and paginates reservations', async () => {
    const row = (i: number) => ({
      id: `r${i}`,
      tenantId: 'tenant-1',
      guestName: 'Guest',
      checkIn: '2026-06-01',
      total: '100',
      notes: 'SECRET-NOTE',
      guests: [
        {
          fullName: 'Guest',
          passportNumber: 'AB1234567',
          tcKimlikNo: '10000000146',
        },
      ],
      payments: [{ amount: '1' }],
    });
    const { service } = setup(Array.from({ length: 60 }, (_, i) => row(i)));
    const r = await service.callTool(
      principal(),
      'crm_hotel_reservation_search',
      { from: '2026-06-01', page: 3, limit: 25 },
    );
    expect(JSON.stringify(r)).not.toMatch(
      /AB1234567|10000000146|SECRET-NOTE|tenant-1/,
    );
    expect(body(r)).toMatchObject({ total: 60, hasMore: false });
    expect(body(r).reservations).toHaveLength(10);
  });

  it('refuses oversized results instead of cutting them', async () => {
    const { service } = setup({ ok: true, leads: ['x'.repeat(100_000)] });
    expect(
      body(await service.callTool(principal(), 'crm_list_leads', {})).error,
    ).toBe('result_too_large');
  });

  it('gives the ready marketing table instead of the chat placeholder', async () => {
    const { service } = setup({
      ok: true,
      rows: [],
      insert: '[[REPORT:1]]',
      note: 'n',
      _markdown: '| a |',
    });
    expect(
      body(
        await service.callTool(principal(), 'crm_marketing_report', {
          from: '2026-01-01',
          to: '2026-01-31',
        }),
      ),
    ).toEqual({ ok: true, rows: [], table: '| a |' });
  });
});

describe('redact', () => {
  it('drops secrets and identity documents at any depth', () => {
    expect(
      redact({
        a: 1,
        feedToken: 't',
        apiKey: 'k',
        tenantId: 'x',
        list: [{ passportNumber: 'p', birthDate: 'd', name: 'n' }],
      }),
    ).toEqual({ a: 1, list: [{ name: 'n' }] });
  });
});
