import React, { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { createMcpToken, fetchMcpTokens, fetchMcpServer, revokeMcpToken, type McpTokenItem, type McpTokenScope } from '../../../api/mcpTokens';
import { ApiError } from '../../../api/client';
import { useAlertModal } from '../../../contexts/AlertModalContext';

const SCOPES: Array<{ id: McpTokenScope; key: string }> = [
  { id: 'read', key: 'crm.mcp.scopeRead' },
  { id: 'read_write', key: 'crm.mcp.scopeWrite' },
];

function CopyLine({ text }: { text: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // буфер недоступен — текст можно выделить вручную
    }
  };
  return (
    <div className="acc-code">
      <code>{text}</code>
      <button type="button" className="btn btn-sm" onClick={() => void copy()}>
        {copied ? t('crm.mcp.copied') : t('crm.mcp.copy')}
      </button>
    </div>
  );
}

/** Подключение CRM к Claude по MCP: личные токены сотрудника и инструкция. */
export const AccountClaudeTab: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { showAlert, showConfirm } = useAlertModal();
  const [tokens, setTokens] = useState<McpTokenItem[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [created, setCreated] = useState<string | null>(null);

  const [open, setOpen] = useState(false);
  const [name, setName] = useState('Claude');
  const [scope, setScope] = useState<McpTokenScope>('read');
  const [ttlDays, setTtlDays] = useState(90);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [url, setUrl] = useState(`${window.location.origin}/v1/mcp`);
  const formatDate = (iso: string) => new Date(iso).toLocaleDateString(i18n.language || 'ru');

  const load = () => {
    fetchMcpTokens()
      .then((r) => {
        setTokens(r);
        setLoadError(false);
      })
      .catch(() => setLoadError(true));
  };
  useEffect(load, []);
  useEffect(() => {
    fetchMcpServer()
      .then((r) => setUrl(r.url))
      .catch(() => undefined);
  }, []);

  const close = () => {
    setOpen(false);
    setPassword('');
    setError(null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await createMcpToken({ name: name.trim(), scope, ttlDays, password });
      setCreated(r.token);
      close();
      load();
    } catch (err) {
      setError(err instanceof ApiError && err.message.includes('invalid_password') ? t('crm.mcp.wrongPassword') : err instanceof Error ? err.message : t('crm.mcp.createError'));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (tok: McpTokenItem) => {
    const ok = await showConfirm(t('crm.mcp.revokeText', { name: tok.name, interpolation: { escapeValue: false } }), {
      title: t('crm.mcp.revokeTitle'),
      confirmLabel: t('crm.mcp.revoke'),
      cancelLabel: t('crm.mcp.cancel'),
      danger: true,
    });
    if (!ok) return;
    try {
      await revokeMcpToken(tok.id);
      load();
    } catch (err) {
      showAlert(err instanceof Error ? err.message : t('crm.mcp.revokeError'), { variant: 'error' });
    }
  };

  const expired = (tok: McpTokenItem) => new Date(tok.expiresAt).getTime() <= Date.now();

  return (
    <div className="acc-grid">
      <div className="acc-col">
        {created && (
          <div className="acc-card">
            <div className="acc-card-head">
              <div>
                <h3>{t('crm.mcp.createdTitle')}</h3>
                <div className="sub">{t('crm.mcp.createdHint')}</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setCreated(null)}>
                {t('crm.mcp.done')}
              </button>
            </div>
            <div className="acc-body">
              <CopyLine text={created} />
            </div>
          </div>
        )}

        <div className="acc-card">
          <div className="acc-card-head">
            <div>
              <h3>{t('crm.mcp.tokensTitle')}</h3>
              <div className="sub">{t('crm.mcp.tokensHint')}</div>
            </div>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setOpen(true)}>
              {t('crm.mcp.createToken')}
            </button>
          </div>
          <div className="acc-body tight">
            {loadError ? (
              <div className="acc-log-empty">{t('crm.mcp.loadError')}</div>
            ) : !tokens ? (
              <div className="acc-log-empty">{t('crm.mcp.loading')}</div>
            ) : tokens.length === 0 ? (
              <div className="acc-log-empty">{t('crm.mcp.empty')}</div>
            ) : (
              tokens.map((tok) => (
                <div key={tok.id} className="acc-row" style={{ gridTemplateColumns: 'minmax(0,1fr) auto auto' }}>
                  <div>
                    <div className="t">
                      {tok.name} <span className="when">{tok.isOauth ? t('crm.mcp.oauth.viaLogin') : `…${tok.tokenHint}`}</span>
                    </div>
                    <div className="d">
                      {[
                        tok.isMine ? '' : tok.userName || t('crm.mcp.employee'),
                        t(expired(tok) ? 'crm.mcp.expiredOn' : 'crm.mcp.validUntil', { date: formatDate(tok.expiresAt) }),
                        tok.lastUsedAt ? t('crm.mcp.usedOn', { date: formatDate(tok.lastUsedAt) }) : t('crm.mcp.neverUsed'),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  <span className={`acc-pill${expired(tok) ? ' warn' : ''}`}>
                    {t(expired(tok) ? 'crm.mcp.expired' : tok.scope === 'read' ? 'crm.mcp.pillRead' : 'crm.mcp.pillWrite')}
                  </span>
                  <button type="button" className="btn btn-sm btn-danger" onClick={() => void revoke(tok)}>
                    {t('crm.mcp.revoke')}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="acc-card">
          <div className="acc-card-head">
            <h3>{t('crm.mcp.howTitle')}</h3>
          </div>
          <div className="acc-body">
            <ol className="acc-steps">
              <li>
                <Trans
                  i18nKey="crm.mcp.step1"
                  components={{ 1: <a href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }} /> }}
                />
                <CopyLine text={url} />
              </li>
              <li>{t('crm.mcp.step2')}</li>
              <li>{t('crm.mcp.step3')}</li>
            </ol>
            <p style={{ fontSize: 12.5, color: 'var(--fg-2)', margin: '16px 0 0' }}>{t('crm.mcp.codeHint')}</p>
            <CopyLine text={`claude mcp add --transport http lumiva ${url}`} />
            <p style={{ fontSize: 12.5, color: 'var(--fg-2)', margin: '16px 0 0' }}>{t('crm.mcp.tokenHint')}</p>
            <p style={{ fontSize: 12.5, margin: '12px 0 0' }}>
              <a href="https://crm.lumiva.agency/integrations/claude" target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>
                {t('crm.mcp.guide')}
              </a>
            </p>
          </div>
        </div>
      </div>

      <div className="acc-col">
        <div className="acc-card">
          <div className="acc-card-head">
            <h3>{t('crm.mcp.accessTitle')}</h3>
          </div>
          <div className="acc-body">
            {[1, 2, 3, 4, 5, 6, 7].map((x) => (
              <div key={x} className="acc-kv">
                <span className="v" style={{ textAlign: 'left' }}>{t(`crm.mcp.access${x}`)}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="acc-card">
          <div className="acc-card-head">
            <h3>{t('crm.mcp.securityTitle')}</h3>
          </div>
          <div className="acc-body" style={{ fontSize: 12.5, lineHeight: 1.55, color: 'var(--fg-2)' }}>
            {t('crm.mcp.securityText')}
          </div>
        </div>
      </div>

      {open && (
        <div className="acc-modal-back" role="dialog" aria-modal="true" aria-labelledby="mcp-token-title" onMouseDown={(e) => e.target === e.currentTarget && !busy && close()}>
          <form className="acc-modal" onSubmit={(e) => void submit(e)}>
            <div className="acc-modal-head">
              <h3 id="mcp-token-title">{t('crm.mcp.newToken')}</h3>
              <button type="button" className="acc-modal-close" aria-label={t('crm.mcp.close')} onClick={close}>
                ×
              </button>
            </div>
            <div className="acc-modal-body" style={{ display: 'grid', gap: 14 }}>
              {error && (
                <div className="acc-note">
                  <span>{error}</span>
                </div>
              )}
              <div className="acc-f">
                <label htmlFor="mcp-name">{t('crm.mcp.name')}</label>
                <input id="mcp-name" className="acc-in" value={name} maxLength={80} required onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="acc-f">
                <label>{t('crm.mcp.access')}</label>
                {SCOPES.map((s) => (
                  <button key={s.id} type="button" aria-pressed={scope === s.id} className={`acc-choice${scope === s.id ? ' on' : ''}`} style={{ textAlign: 'left' }} onClick={() => setScope(s.id)}>
                    <div className="t">{t(s.key)}</div>
                    <div className="d">{t(`${s.key}Hint`)}</div>
                  </button>
                ))}
              </div>
              <div className="acc-f">
                <label htmlFor="mcp-ttl">{t('crm.mcp.ttl')}</label>
                <select id="mcp-ttl" className="acc-sel" value={ttlDays} onChange={(e) => setTtlDays(Number(e.target.value))}>
                  <option value={30}>{t('crm.mcp.ttlDays', { days: 30 })}</option>
                  <option value={90}>{t('crm.mcp.ttlDays', { days: 90 })}</option>
                  <option value={365}>{t('crm.mcp.ttlYear')}</option>
                </select>
              </div>
              <div className="acc-f">
                <label htmlFor="mcp-pass">{t('crm.mcp.password')}</label>
                <input id="mcp-pass" className="acc-in" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
            </div>
            <div className="acc-modal-foot">
              <button type="button" className="btn btn-sm" onClick={close} disabled={busy}>
                {t('crm.mcp.cancel')}
              </button>
              <button type="submit" className="btn btn-sm btn-primary" disabled={busy || !name.trim() || !password}>
                {busy ? t('crm.mcp.creating') : t('crm.mcp.create')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
