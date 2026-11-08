/**
 * Адреса отправки почтового ящика для ИИ-сотрудника (алиасы Gmail «Отправлять как»).
 *
 * Источник алиасов — account.meta.gmailSendAs.addresses (синхронизирует EmailOAuthService);
 * отправлять можно только с canSend (основной или подтверждённый). У не-Gmail ящиков адрес один —
 * account.email. Права см. AiEmailInboxAccess (sendAliases/readAliases) в ai-employee-triggers.ts.
 */
import type { AiEmailInboxAccess } from './ai-employee-triggers';

export type AiMailSender = { email: string; name: string; isDefault: boolean };

type AccountLike = {
  id: string;
  email: string;
  name?: string | null;
  oauthProvider?: string | null;
  meta?: Record<string, any> | null;
};

/** Все адреса ящика, с которых технически можно отправить; первый — адрес по умолчанию. */
export function accountSenderAddresses(account: AccountLike): AiMailSender[] {
  const own = String(account.email || '').trim().toLowerCase();
  const raw = account.oauthProvider === 'gmail' ? account.meta?.gmailSendAs?.addresses : null;
  const list = Array.isArray(raw) ? raw.filter((a: any) => a && a.canSend && typeof a.sendAsEmail === 'string') : [];
  if (!list.length) return own ? [{ email: own, name: account.name || '', isDefault: true }] : [];
  const def =
    list.find((a: any) => a.isDefault) || list.find((a: any) => a.isPrimary) || list[0];
  const primaryName = list.find((a: any) => a.isPrimary)?.displayName || account.name || '';
  const out: AiMailSender[] = [];
  const seen = new Set<string>();
  for (const a of [def, ...list]) {
    const email = String(a.sendAsEmail).trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    out.push({ email, name: a.displayName || primaryName, isDefault: a === def });
  }
  return out;
}

/** С каких адресов этого ящика ИИ разрешено писать. Нет записи — только адрес по умолчанию (как до алиасов). */
export function allowedSendersFor(access: AiEmailInboxAccess, account: AccountLike): AiMailSender[] {
  const all = accountSenderAddresses(account);
  const granted = access.sendAliases[account.id];
  if (!granted) return all.slice(0, 1);
  return all.filter((s) => granted.includes(s.email));
}

/**
 * Какой fromEmail передать в EmailService.sendEmail. undefined — отправка с адреса по умолчанию
 * (не-Gmail ящики иначе не умеют). Бросает Error с понятным текстом, если адрес не разрешён.
 */
export function resolveAiFromEmail(
  access: AiEmailInboxAccess,
  account: AccountLike & { oauthRefreshToken?: string | null },
  requested: unknown,
): string | undefined {
  const allowed = allowedSendersFor(access, account);
  if (!allowed.length) {
    throw new Error(`Sending from mailbox ${account.email} is not allowed for this AI employee`);
  }
  const want = String(requested ?? '').trim().toLowerCase();
  const pick = want ? allowed.find((s) => s.email === want) : allowed[0];
  if (!pick) {
    throw new Error(
      `Sender ${want} is not allowed for this AI employee (allowed: ${allowed.map((s) => s.email).join(', ')})`,
    );
  }
  const isGmail = account.oauthProvider === 'gmail' && !!account.oauthRefreshToken;
  if (!isGmail) return undefined;
  const def = accountSenderAddresses(account)[0];
  return def && def.email === pick.email ? undefined : pick.email;
}
