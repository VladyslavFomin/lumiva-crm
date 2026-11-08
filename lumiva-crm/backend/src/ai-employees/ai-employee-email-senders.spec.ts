import { accountSenderAddresses, allowedSendersFor, resolveAiFromEmail } from './ai-employee-email-senders';
import { emailAllowedByReadAliases, extractEmailAddresses, sanitizeEmailInboxAccess } from './ai-employee-triggers';

const ID = '11111111-1111-4111-8111-111111111111';
const gmail = {
  id: ID,
  email: 'vlad@lumiva.agency',
  name: 'Vlad',
  oauthProvider: 'gmail',
  oauthRefreshToken: 'rt',
  meta: {
    gmailSendAs: {
      addresses: [
        { sendAsEmail: 'vlad@lumiva.agency', displayName: 'Vlad', isPrimary: true, isDefault: true, canSend: true },
        { sendAsEmail: 'Sales@lumiva.agency', displayName: 'Sales', isPrimary: false, isDefault: false, canSend: true },
        { sendAsEmail: 'pending@lumiva.agency', displayName: '', isPrimary: false, isDefault: false, canSend: false },
      ],
    },
  },
};
const smtp = { id: ID, email: 'info@x.com', name: null, oauthProvider: null, meta: null };

describe('AI employee email aliases', () => {
  it('lists only sendable addresses, default first, lowercased', () => {
    expect(accountSenderAddresses(gmail).map((s) => s.email)).toEqual(['vlad@lumiva.agency', 'sales@lumiva.agency']);
    expect(accountSenderAddresses(smtp).map((s) => s.email)).toEqual(['info@x.com']);
  });

  it('legacy config (no sendAliases entry) = default sender only', () => {
    const access = sanitizeEmailInboxAccess({ accountIds: [ID] });
    expect(allowedSendersFor(access, gmail).map((s) => s.email)).toEqual(['vlad@lumiva.agency']);
    expect(resolveAiFromEmail(access, gmail, undefined)).toBeUndefined();
    expect(() => resolveAiFromEmail(access, gmail, 'sales@lumiva.agency')).toThrow(/not allowed/);
  });

  it('granted alias is used; default omitted when not granted', () => {
    const access = sanitizeEmailInboxAccess({ sendAliases: { [ID]: ['SALES@lumiva.agency'] } });
    expect(resolveAiFromEmail(access, gmail, undefined)).toBe('sales@lumiva.agency');
    expect(resolveAiFromEmail(access, gmail, 'sales@lumiva.agency')).toBe('sales@lumiva.agency');
    expect(() => resolveAiFromEmail(access, gmail, 'vlad@lumiva.agency')).toThrow(/not allowed/);
  });

  it('empty grant forbids sending from the mailbox', () => {
    const access = sanitizeEmailInboxAccess({ sendAliases: { [ID]: [] } });
    expect(() => resolveAiFromEmail(access, gmail, undefined)).toThrow(/not allowed/);
  });

  it('non-gmail never passes fromEmail', () => {
    const access = sanitizeEmailInboxAccess({ sendAliases: { [ID]: ['info@x.com'] } });
    expect(resolveAiFromEmail(access, smtp, 'info@x.com')).toBeUndefined();
  });

  it('read aliases filter incoming by To/Cc', () => {
    const access = sanitizeEmailInboxAccess({ accountIds: [ID], readAliases: { [ID]: ['support@lumiva.agency'] } });
    expect(emailAllowedByReadAliases(access, ID, extractEmailAddresses(['Support <Support@lumiva.agency>']))).toBe(true);
    expect(emailAllowedByReadAliases(access, ID, extractEmailAddresses(['sales@lumiva.agency']))).toBe(false);
    expect(emailAllowedByReadAliases(sanitizeEmailInboxAccess({ accountIds: [ID] }), ID, [])).toBe(true);
  });

  it('sanitizer drops junk keys/emails', () => {
    const a = sanitizeEmailInboxAccess({ readAliases: { bad: ['a@b.c'], [ID]: ['nope', 'ok@b.co'] } });
    expect(a.readAliases).toEqual({ [ID]: ['ok@b.co'] });
    expect(a.sendAliases).toEqual({});
  });
});
