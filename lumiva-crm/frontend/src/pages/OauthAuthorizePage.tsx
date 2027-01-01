import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { decideOauthConsent, fetchOauthConsent, type McpTokenScope, type OauthConsentInfo } from '../api/mcpTokens';
import { ApiError } from '../api/client';
import { clearOauthReturn, saveOauthReturn } from '../auth/oauthReturn';
import { clearSession, getAccessToken } from '../auth/session';
import './account/account-design.css';

const framed = window.top !== window.self;

/** Согласие на подключение Claude к CRM (OAuth). Сюда браузер приходит из Claude, отсюда возвращается с кодом. */
export const OauthAuthorizePage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { search } = useLocation();
  const token = getAccessToken();
  const request = useMemo(() => Object.fromEntries(new URLSearchParams(search)), [search]);
  const [info, setInfo] = useState<OauthConsentInfo | null>(null);
  const [access, setAccess] = useState<McpTokenScope>('read');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const explain = (err: unknown) =>
    err instanceof ApiError && err.status === 403 && err.message.includes('api_disabled') ? t('crm.mcp.oauth.apiDisabled') : t('crm.mcp.oauth.badRequest');

  useEffect(() => {
    if (framed) return;
    // до запроса: если сессия истекла, клиент API сам отправит на вход
    saveOauthReturn(search);
    if (!token) return;
    fetchOauthConsent(request)
      .then(setInfo)
      .catch((err) => {
        clearOauthReturn();
        setError(explain(err));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, token]);

  // чужой сайт не должен показывать страницу согласия внутри себя
  if (framed) return null;
  if (!token) {
    saveOauthReturn(search);
    return <Navigate to="/login" replace />;
  }

  const decide = async (approve: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const { redirectTo } = await decideOauthConsent(request, approve, access);
      clearOauthReturn();
      window.location.assign(redirectTo);
    } catch (err) {
      setError(explain(err));
      setBusy(false);
    }
  };

  const switchUser = () => {
    clearSession();
    navigate('/login', { replace: true });
  };

  return (
    <div className="acc-scope" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: 'var(--bg-soft)' }}>
      <div className="acc-card" style={{ width: '100%', maxWidth: 440, background: 'var(--bg)' }}>
        <div className="acc-card-head">
          <div>
            <h3>{info ? t('crm.mcp.oauth.title', { name: info.clientName, interpolation: { escapeValue: false } }) : 'Lumiva CRM'}</h3>
            {info && <div className="sub">{t('crm.mcp.oauth.redirect', { host: info.redirectHost, interpolation: { escapeValue: false } })}</div>}
          </div>
        </div>
        <div className="acc-body" style={{ display: 'grid', gap: 14 }}>
          {error && (
            <div className="acc-note" role="alert">
              <span>{error}</span>
            </div>
          )}
          {!info && !error && <div className="acc-log-empty">{t('crm.mcp.loading')}</div>}
          {info && (
            <>
              <div>
                <div className="acc-kv">
                  <span className="k">{t('crm.mcp.oauth.company')}</span>
                  <span className="v">{info.companyName}</span>
                </div>
                <div className="acc-kv">
                  <span className="k">{t('crm.mcp.oauth.account')}</span>
                  <span className="v" style={{ overflowWrap: 'anywhere' }}>{info.email}</span>
                </div>
              </div>
              <div className="acc-f">
                <label>{t('crm.mcp.access')}</label>
                {(info.canWrite ? (['read', 'read_write'] as const) : (['read'] as const)).map((s) => {
                  const key = s === 'read' ? 'crm.mcp.scopeRead' : 'crm.mcp.scopeWrite';
                  return (
                    <button key={s} type="button" aria-pressed={access === s} className={`acc-choice${access === s ? ' on' : ''}`} style={{ textAlign: 'left' }} onClick={() => setAccess(s)}>
                      <div className="t">{t(key)}</div>
                      <div className="d">{t(`${key}Hint`)}</div>
                    </button>
                  );
                })}
              </div>
              <div style={{ fontSize: 12.5, lineHeight: 1.55, color: 'var(--fg-2)' }}>
                {t('crm.mcp.tokensHint')} {t('crm.mcp.oauth.revokeHint')}{' '}
                <a href="/privacy" target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>
                  {t('crm.mcp.oauth.privacy')}
                </a>
              </div>
            </>
          )}
        </div>
        {info && (
          <div className="acc-modal-foot" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-sm" style={{ marginRight: 'auto' }} onClick={switchUser} disabled={busy}>
              {t('crm.mcp.oauth.switchUser')}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void decide(false)} disabled={busy}>
              {t('crm.mcp.cancel')}
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void decide(true)} disabled={busy}>
              {t('crm.mcp.oauth.allow')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
