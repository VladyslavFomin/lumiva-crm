import { DataSource } from 'typeorm';
import { TenantMailService } from '../mail/tenant-mail.service';
import { AiOpenAiService } from '../ai/ai-openai.service';
import { AiAssistantService } from '../ai/ai-assistant.service';
import { AiQuotaService } from '../ai/ai-quota.service';
import { LeadsService } from '../leads/leads.service';
import { ProspectingOutreachService } from './prospecting-outreach.service';

describe('ProspectingOutreachService', () => {
  const folder = { country: 'Turkey', city: 'Antalya', businessType: 'hotel' };
  const query = jest.fn(async (sql: string) => {
    if (sql.includes('FROM prospect_folders')) return [folder];
    if (sql.includes('FROM ai_departments')) return [{ name: 'Sales', mission: 'Find hospitality partners' }];
    if (sql.includes('FROM tenants')) return [{ name: 'Example CRM' }];
    if (sql.includes('FROM prospects')) return [{ gName: 'Example Hotel', gWebsite: null, gAddress: null, email: 'hotel@example.test' }];
    return [];
  });
  const send = jest.fn(async () => ({ ok: true as const, via: 'tenant' as const, from: 'sales@example.test' }));
  const chatCompletionWithConfig = jest.fn(async () => ({ message: { content: '{"subject":"A partnership","body":"Hello, shall we talk?"}' } }));
  const service = new ProspectingOutreachService(
    { query } as unknown as DataSource,
    {
      status: jest.fn(async () => ({
        account: { id: 'mailbox-1', email: 'owner@example.test', name: null, personal: false, provider: 'smtp' },
        selectedAccountId: 'mailbox-1',
        senderEmail: 'sales@example.test',
        reason: 'ok' as const,
      })),
      send,
    } as unknown as TenantMailService,
    { chatCompletionWithConfig } as unknown as AiOpenAiService,
    { resolveTenantOpenAiOverride: jest.fn(async () => null) } as unknown as AiAssistantService,
    { consumeUnit: jest.fn(async () => undefined) } as unknown as AiQuotaService,
    {} as LeadsService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('generates a segment-specific offer from supplied product facts', async () => {
    chatCompletionWithConfig.mockResolvedValueOnce({
      message: { content: 'Offer booking workflow improvements to Antalya hotels.' },
    });

    await expect(service.generateSegmentOffer('tenant-1', 'folder-1', {
      offer: 'We provide hotel booking software with multilingual guest messaging.',
      departmentId: 'department-1',
      language: 'en',
    })).resolves.toEqual({ segmentOffer: 'Offer booking workflow improvements to Antalya hotels.' });
    expect(chatCompletionWithConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        messages: expect.arrayContaining([
          expect.objectContaining({ content: expect.stringContaining('hotel, Antalya, Turkey') }),
        ]),
      }),
      null,
    );
  });

  it('sends a test only to the connected mailbox, not the sample prospect', async () => {
    const result = await service.sendTest('tenant-1', 'folder-1', {
      offer: 'We provide hotel booking software with multilingual guest messaging.',
      segmentOffer: 'Help Antalya hotels manage guest bookings and messages.',
      departmentId: 'department-1',
      language: 'en',
    });

    expect(result).toMatchObject({ ok: true, to: 'owner@example.test' });
    expect(send).toHaveBeenCalledWith('tenant-1', expect.objectContaining({ to: 'owner@example.test' }));
    expect(send).not.toHaveBeenCalledWith('tenant-1', expect.objectContaining({ to: 'hotel@example.test' }));
    expect(query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO prospect_messages'), expect.anything());
  });

  it('does not send a test without an approved segment offer', async () => {
    await expect(service.sendTest('tenant-1', 'folder-1', {
      offer: 'We provide hotel booking software with multilingual guest messaging.',
      departmentId: 'department-1',
      language: 'en',
    })).rejects.toThrow('Add verified product facts and approve a segment offer before sending a test');
    expect(send).not.toHaveBeenCalled();
  });
});
