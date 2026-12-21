import { SequencesService } from './sequences.service';
import { TriggerEvent } from '../automations/automation.entity';

/**
 * Логика исполнителя шагов на фейковых репозиториях: отправка и переход к следующему шагу,
 * повтор при ошибке, защита от двойной отправки после падения, остановка при ответе клиента.
 * Сырые SQL-запросы (захват пачки, статистика) проверяются отдельно на настоящем Postgres.
 */

const TENANT = '00000000-0000-0000-0000-000000000001';
const LEAD = '00000000-0000-0000-0000-0000000000aa';
const SEQ = '00000000-0000-0000-0000-0000000000bb';
const ENR = '00000000-0000-0000-0000-0000000000cc';

// окно «всегда»: тесты не зависят от текущего дня недели и часа
const ALWAYS = { timezone: 'UTC', sendDays: [1, 2, 3, 4, 5, 6, 7], sendFrom: '00:00', sendTo: '24:00' };

function makeSequence(over: any = {}) {
  return {
    id: SEQ,
    tenantId: TENANT,
    name: 'Test',
    isActive: true,
    settings: { ...ALWAYS },
    steps: [
      { id: 's1', type: 'email', delayDays: 0, delayHours: 0, config: { subject: 'Hi {{first_name}}', body: 'Hello {{first_name|there}}!' } },
      { id: 's2', type: 'task', delayDays: 2, delayHours: 0, config: { title: 'Call' } },
      { id: 's3', type: 'sms', delayDays: 1, delayHours: 0, config: { text: 'Ping' } },
    ],
    ...over,
  };
}

function setup(opts: { lead?: any; sequence?: any; enrollment?: any; runAction?: jest.Mock } = {}) {
  const lead = { id: LEAD, tenantId: TENANT, name: 'Anna Kim', email: 'anna@example.com', phone: '+100', status: 'new', contactId: null, companyId: null, assignedUserId: null, assignedUserIds: null, ...opts.lead };
  const sequence = makeSequence(opts.sequence);
  const enrollment: any = {
    id: ENR,
    tenantId: TENANT,
    sequenceId: SEQ,
    leadId: LEAD,
    status: 'active',
    currentStep: 0,
    nextRunAt: new Date(Date.now() - 1000),
    attempts: 0,
    history: [],
    lockedUntil: new Date(),
    enrolledBy: null,
    ...opts.enrollment,
  };
  const saved: any[] = [];
  const enrollmentRepo: any = {
    findOne: jest.fn(async ({ where }) => (where.id === enrollment.id ? enrollment : null)),
    find: jest.fn(async () => [enrollment].filter((e) => ['active', 'waiting_task', 'paused'].includes(e.status))),
    save: jest.fn(async (e) => {
      saved.push(JSON.parse(JSON.stringify(e)));
      return e;
    }),
    update: jest.fn(),
    query: jest.fn(async () => []),
  };
  const repo = (v: any) => ({ findOne: jest.fn(async () => v), find: jest.fn(async () => (v ? [v] : [])) });
  const runAction = opts.runAction || jest.fn(async () => ({ ok: true }));
  const automations: any = { runSequenceAction: runAction, triggerAutomation: jest.fn(async () => undefined) };
  const notes: any = { create: jest.fn(async () => ({})) };
  const notifications: any = { create: jest.fn(async () => []) };
  const staffUsers: any = { resolveNotificationUserIdsForTenant: jest.fn(async () => ['u1']) };
  const dictionaries: any = {
    leadOutcomes: jest.fn(async () => ({ isWon: (s: string) => s === 'won', isLost: (s: string) => s === 'lost' })),
  };
  const svc = new SequencesService(
    repo(sequence) as any,
    enrollmentRepo,
    repo(lead) as any,
    repo(null) as any,
    repo(null) as any,
    repo({ id: TENANT, timezone: 'UTC' }) as any,
    repo(null) as any,
    automations,
    notes,
    notifications,
    staffUsers,
    dictionaries,
  );
  return { svc, enrollment, lead, sequence, saved, runAction, automations, notes, notifications };
}

const processOne = (svc: SequencesService, id = ENR) => (svc as any).processOne(id);

describe('SequencesService · step runner', () => {
  it('sends an email with rendered tokens, logs it and schedules the next step', async () => {
    const { svc, enrollment, runAction, notes } = setup();
    await processOne(svc);

    expect(runAction).toHaveBeenCalledTimes(1);
    const [, action, ctx] = runAction.mock.calls[0];
    expect(action.type).toBe('send_email');
    expect(action.config).toMatchObject({ to: 'anna@example.com', subject: 'Hi Anna', textBody: 'Hello Anna!' });
    expect(ctx.leadId).toBe(LEAD);
    // ящик по умолчанию не пишет письмо в почту CRM — факт отправки уходит заметкой в карточку лида
    expect(notes.create).toHaveBeenCalledTimes(1);

    expect(enrollment.currentStep).toBe(1);
    expect(enrollment.status).toBe('active');
    expect(enrollment.history.map((h: any) => h.status)).toEqual(['sent']);
    // следующий шаг — через 2 дня
    const waitH = (enrollment.nextRunAt.getTime() - Date.now()) / 3600_000;
    expect(waitH).toBeGreaterThan(47.9);
    expect(waitH).toBeLessThan(48.1);
    expect(enrollment.lockedUntil).toBeNull();
  });

  it('opens a manual task and waits for the manager; completing it continues the sequence', async () => {
    const { svc, enrollment, runAction, notifications } = setup({ enrollment: { currentStep: 1 }, lead: { assignedUserId: 'staff-1' } });
    await processOne(svc);
    expect(runAction).not.toHaveBeenCalled();
    expect(enrollment.status).toBe('waiting_task');
    expect(enrollment.nextRunAt).toBeNull();
    expect(notifications.create).toHaveBeenCalledTimes(1);

    await svc.completeTask(TENANT, ENR, 'done', 'Talked, call back in May', { name: 'Oleg' });
    expect(enrollment.status).toBe('active');
    expect(enrollment.currentStep).toBe(2);
    expect(enrollment.history.map((h: any) => h.status)).toEqual(['task_open', 'task_done']);
  });

  it('retries a failed send twice, then marks the step failed and moves on', async () => {
    const runAction = jest.fn(async () => {
      throw new Error('SMTP down');
    });
    const { svc, enrollment } = setup({ runAction });

    await processOne(svc);
    expect(enrollment.attempts).toBe(1);
    expect(enrollment.currentStep).toBe(0);
    expect(enrollment.history).toEqual([]); // 'sending' снят: отправка точно не состоялась
    expect(enrollment.lastError).toBe('SMTP down');

    enrollment.nextRunAt = new Date(Date.now() - 1000);
    await processOne(svc);
    expect(enrollment.attempts).toBe(2);

    enrollment.nextRunAt = new Date(Date.now() - 1000);
    await processOne(svc);
    expect(runAction).toHaveBeenCalledTimes(3);
    expect(enrollment.currentStep).toBe(1);
    expect(enrollment.attempts).toBe(0);
    expect(enrollment.history.map((h: any) => h.status)).toEqual(['failed']);
  });

  it('never re-sends a step that was interrupted mid-send (crash after "sending")', async () => {
    const { svc, enrollment, runAction } = setup({
      enrollment: { history: [{ step: 0, stepId: 's1', type: 'email', status: 'sending', at: new Date().toISOString() }] },
    });
    await processOne(svc);
    expect(runAction).not.toHaveBeenCalled();
    expect(enrollment.history[0].status).toBe('unknown');
    expect(enrollment.currentStep).toBe(1);
  });

  it('skips a step when the lead has no address for the channel', async () => {
    const { svc, enrollment, runAction } = setup({ lead: { email: null } });
    await processOne(svc);
    expect(runAction).not.toHaveBeenCalled();
    expect(enrollment.history[0]).toMatchObject({ status: 'skipped' });
    expect(enrollment.currentStep).toBe(1);
  });

  it('stops instead of sending when the lead is already won', async () => {
    const { svc, enrollment, runAction } = setup({ lead: { status: 'won' } });
    await processOne(svc);
    expect(runAction).not.toHaveBeenCalled();
    expect(enrollment.status).toBe('stopped');
    expect(enrollment.stopReason).toBe('won');
  });

  it('postpones a due step to the send window instead of sending at night', async () => {
    const { svc, enrollment, runAction } = setup({
      sequence: { settings: { timezone: 'UTC', sendDays: [1, 2, 3, 4, 5, 6, 7], sendFrom: '00:00', sendTo: '00:01' } },
    });
    const now = new Date();
    const insideWindow = now.getUTCHours() === 0 && now.getUTCMinutes() === 0;
    await processOne(svc);
    if (!insideWindow) {
      expect(runAction).not.toHaveBeenCalled();
      expect(enrollment.nextRunAt.getUTCHours()).toBe(0);
      expect(enrollment.nextRunAt.getUTCMinutes()).toBe(0);
      expect(enrollment.nextRunAt.getTime()).toBeGreaterThan(now.getTime());
    }
  });

  it('completes after the last step and fires sequence.completed for automations', async () => {
    const { svc, enrollment, automations } = setup({ enrollment: { currentStep: 2 } });
    await processOne(svc);
    expect(enrollment.status).toBe('completed');
    expect(enrollment.finishedAt).toBeInstanceOf(Date);
    await new Promise((r) => setImmediate(r));
    expect(automations.triggerAutomation).toHaveBeenCalledWith(TENANT, TriggerEvent.SEQUENCE_COMPLETED, expect.objectContaining({ leadId: LEAD }));
  });

  it('does nothing for an enrollment that was paused while it waited', async () => {
    const { svc, enrollment, runAction } = setup({ enrollment: { status: 'paused' } });
    await processOne(svc);
    expect(runAction).not.toHaveBeenCalled();
    expect(enrollment.status).toBe('paused');
  });
});

describe('SequencesService · replies', () => {
  it('stops the sequence on an incoming email from the lead and credits the last sent step', async () => {
    const { svc, enrollment, automations, notifications } = setup({
      enrollment: { currentStep: 1, history: [{ step: 0, stepId: 's1', type: 'email', status: 'sent', at: new Date().toISOString() }] },
      lead: { assignedUserId: 'staff-1' },
    });
    await svc.handleAutomationEvent(TENANT, TriggerEvent.EMAIL_RECEIVED, {
      leadId: LEAD,
      email: { direction: 'incoming', from: 'Anna <anna@example.com>', subject: 'Re: Hi Anna' },
    });
    expect(enrollment.status).toBe('replied');
    expect(enrollment.stopReason).toBe('reply:email');
    expect(enrollment.history.at(-1)).toMatchObject({ status: 'replied', stepId: 's1' });
    expect(notifications.create).toHaveBeenCalledTimes(1);
    await new Promise((r) => setImmediate(r));
    expect(automations.triggerAutomation).toHaveBeenCalledWith(TENANT, TriggerEvent.SEQUENCE_REPLIED, expect.objectContaining({ reply_channel: 'email' }));
  });

  it('ignores out-of-office auto-replies and bounces', async () => {
    const { svc, enrollment } = setup();
    await svc.handleAutomationEvent(TENANT, TriggerEvent.EMAIL_RECEIVED, {
      leadId: LEAD,
      email: { direction: 'incoming', from: 'anna@example.com', subject: 'Automatic reply: Hi Anna' },
    });
    await svc.handleAutomationEvent(TENANT, TriggerEvent.EMAIL_RECEIVED, {
      leadId: LEAD,
      email: { direction: 'incoming', from: 'MAILER-DAEMON@mx.example.com', subject: 'Undelivered' },
    });
    expect(enrollment.status).toBe('active');
  });

  it('keeps going when the sequence is set not to stop on reply', async () => {
    const { svc, enrollment } = setup({ sequence: { settings: { ...ALWAYS, stopOnReply: false } } });
    await svc.handleAutomationEvent(TENANT, TriggerEvent.WHATSAPP_MESSAGE_RECEIVED, { leadId: LEAD, contact: { leadId: LEAD } });
    expect(enrollment.status).toBe('active');
  });

  it('stops when the lead status changes to won', async () => {
    const { svc, enrollment } = setup();
    await svc.handleAutomationEvent(TENANT, TriggerEvent.LEAD_STATUS_CHANGED, { lead: { id: LEAD }, newStatusOutcome: 'won' });
    expect(enrollment.status).toBe('stopped');
    expect(enrollment.stopReason).toBe('won');
  });
});
