import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MainLayout } from '../../layout/MainLayout';
import { fetchSites, type Site } from '../../api/sites';
import { fetchEmbedForms, type EmbedFormRow } from '../../api/embedForms';
import {
  ADDABLE_FIELD_TYPES,
  fieldTypeLabel,
  presetDesc,
  DEFAULT_DESIGN,
  VISUAL_PRESETS,
} from './WebFormEditorPage';
import '../bookings/bookings-design.css';
import './WebForms.css';
import { PageHelpButton } from '../../components/help/PageHelpButton';

const cx = (...a: Array<string | false | null | undefined>) => a.filter(Boolean).join(' ');

const TABS = ['general', 'fields', 'design', 'notifications', 'domains', 'integrations', 'access'] as const;
type TabKey = (typeof TABS)[number];

export const WebFormsSettingsPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [tab, setTab] = useState<TabKey>('general');
  const [sites, setSites] = useState<Site[]>([]);
  const [rows, setRows] = useState<EmbedFormRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([fetchSites(), fetchEmbedForms()])
      .then(([s, r]) => {
        setSites(s);
        setRows(r);
      })
      .catch(() => {
        // информационная страница — молча показываем то, что успело загрузиться
      })
      .finally(() => setLoading(false));
  }, []);

  const sitesUsage = useMemo(() => sites.map((s) => {
    const forms = rows.filter((r) => r.siteId === s.id);
    return { site: s, total: forms.length, published: forms.filter((f) => f.published).length };
  }), [sites, rows]);

  const classicPreset = VISUAL_PRESETS.find((p) => p.key === 'classic');

  return (
    <MainLayout>
      <div className="px-scope lv-embed-page w-full min-w-0 max-w-none pb-16">
        <PageHelpButton topic="webFormsSettings" />
        <button type="button" onClick={() => navigate('/web-forms')} className="lv-embed-back">
          ← {t('crm.embedForms.list.title')}
        </button>

        <div className="bk-hero">
          <div>
            <div className="kicker"><span className="dot" />{t('crm.embedForms.kicker')}</div>
            <h1>{t('crm.embedForms.settingsPage.title')}</h1>
            <p className="sub">{t('crm.embedForms.settingsPage.sub')}</p>
          </div>
        </div>

        <div className="bk-tabs" style={{ marginTop: 16 }} data-tour="wfs-tabs">
          {TABS.map((tb) => (
            <div key={tb} className={cx('bk-tab', tb === tab && 'active')} onClick={() => setTab(tb)}>{t(`crm.embedForms.settingsPage.tabs.${tb}`)}</div>
          ))}
        </div>

        {tab === 'general' && (
          <div className="bk-panel">
            <div className="bk-panel-head"><div className="t">{t('crm.embedForms.settingsPage.general.head')}</div></div>
            <div className="bk-panel-body" style={{ padding: '6px 18px 14px' }}>
              <div className="bk-info-row"><span className="l">{t('crm.embedForms.settingsPage.general.style')}</span><span className="v">{classicPreset?.name || 'Classic'}</span></div>
              <div className="bk-info-row"><span className="l">{t('crm.embedForms.settingsPage.general.width')}</span><span className="v">{String(DEFAULT_DESIGN.formMaxWidthPx)} px</span></div>
              <div className="bk-info-row"><span className="l">{t('crm.embedForms.settingsPage.general.radius')}</span><span className="v">{String(DEFAULT_DESIGN.borderRadiusPx)} px</span></div>
              <div className="bk-info-row"><span className="l">{t('crm.embedForms.settingsPage.general.consent')}</span><span className="v"><span className="bk-badge confirmed">{t('crm.embedForms.settingsPage.general.consentV')}</span></span></div>
              <div className="bk-info-row"><span className="l">{t('crm.embedForms.settingsPage.general.publish')}</span><span className="v" style={{ fontWeight: 400, color: 'var(--fg-3)' }}>{t('crm.embedForms.settingsPage.general.publishV')}</span></div>
            </div>
          </div>
        )}

        {tab === 'fields' && (
          <div className="bk-panel">
            <div className="bk-panel-head"><div className="t">{t('crm.embedForms.settingsPage.fields.head')}</div></div>
            <div className="bk-panel-body" style={{ padding: '6px 18px 14px' }}>
              <div className="bk-info-row"><span className="l">{t('crm.embedForms.settingsPage.fields.count')}</span><span className="v">{ADDABLE_FIELD_TYPES.length}</span></div>
              <div className="bk-info-row"><span className="l">{t('crm.embedForms.settingsPage.fields.composite')}</span><span className="v">{t('crm.embedForms.settingsPage.fields.compositeV')}</span></div>
              <div className="bk-info-row"><span className="l">{t('crm.embedForms.settingsPage.fields.multistep')}</span><span className="v"><span className="bk-badge confirmed">{t('crm.embedForms.settingsPage.fields.supportedPl')}</span></span></div>
              <div className="bk-info-row"><span className="l">{t('crm.embedForms.settingsPage.fields.logic')}</span><span className="v"><span className="bk-badge confirmed">{t('crm.embedForms.settingsPage.fields.supported')}</span></span></div>
              <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {ADDABLE_FIELD_TYPES.map((ft) => (
                  <span key={ft} className="lv-embed-badge">{fieldTypeLabel(t, ft)}</span>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'design' && (
          <div className="bk-panel">
            <div className="bk-panel-head"><div className="t">{t('crm.embedForms.settingsPage.design.head')}</div></div>
            <div className="bk-panel-body" style={{ padding: '14px 18px' }}>
              <p style={{ fontSize: 11.5, color: 'var(--fg-3)', marginBottom: 14, lineHeight: 1.5 }}>
                {t('crm.embedForms.settingsPage.design.hint')}
              </p>
              <div className="lv-embed-preset-grid">
                {VISUAL_PRESETS.map((p) => (
                  <div key={p.key} className={cx('lv-embed-preset-card', p.key === 'classic' && 'is-active')}>
                    <div className="sw">
                      <span style={{ background: String(p.patch.backgroundColor || '#fff') }} />
                      <span style={{ background: String(p.patch.fieldBackground || '#eee') }} />
                      <span style={{ background: String(p.patch.buttonBackground || '#222') }} />
                    </div>
                    <div className="nm">{p.name}</div>
                    <div className="desc">{presetDesc(t, p.key)}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'notifications' && (
          <div className="bk-panel">
            <div className="bk-panel-head"><div className="t">{t('crm.embedForms.settingsPage.notifications.head')}</div></div>
            <div className="bk-panel-body" style={{ padding: '6px 18px 14px' }}>
              <div className="bk-info-row"><span className="l">{t('crm.embedForms.settingsPage.notifications.new')}</span><span className="v">{t('crm.embedForms.settingsPage.notifications.newV')}</span></div>
              <div className="bk-info-row"><span className="l">{t('crm.embedForms.settingsPage.notifications.staff')}</span><span className="v" style={{ fontWeight: 400, color: 'var(--fg-3)' }}>{t('crm.embedForms.settingsPage.notifications.staffV')}</span></div>
            </div>
          </div>
        )}

        {tab === 'domains' && (
          <div className="bk-panel">
            <div className="bk-panel-head"><div className="t">{t('crm.embedForms.settingsPage.domains.head')}</div></div>
            <div className="bk-panel-body" style={{ padding: '14px 18px' }}>
              <p style={{ fontSize: 11.5, color: 'var(--fg-3)', marginBottom: 12, lineHeight: 1.5 }}>
                {t('crm.embedForms.settingsPage.domains.hint')}
              </p>
              {loading ? (
                <p className="text-sm text-slate-500">{t('crm.embedForms.settingsPage.loading')}</p>
              ) : sites.length === 0 ? (
                <p style={{ fontSize: 12.5, color: 'var(--fg-3)' }}>{t('crm.embedForms.settingsPage.noSites')}</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {sites.map((s) => (
                    <div key={s.id} className="bk-info-row">
                      <span className="l" style={{ fontFamily: 'var(--ff-mono)', color: 'var(--ink)' }}>{s.domain}</span>
                      <span className="v" style={{ fontWeight: 400, color: 'var(--fg-3)' }}>{s.name || '—'}</span>
                    </div>
                  ))}
                </div>
              )}
              <div style={{ marginTop: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="bk-info-row"><span className="l">{t('crm.embedForms.settingsPage.domains.spam')}</span><span className="v"><span className="bk-badge confirmed">{t('crm.embedForms.settingsPage.domains.spamV')}</span></span></div>
                <div className="bk-info-row"><span className="l">{t('crm.embedForms.settingsPage.domains.origin')}</span><span className="v"><span className="bk-badge confirmed">{t('crm.embedForms.settingsPage.domains.originV')}</span></span></div>
              </div>
            </div>
          </div>
        )}

        {tab === 'integrations' && (
          <div className="bk-panel">
            <div className="bk-panel-head"><div className="t">{t('crm.embedForms.settingsPage.integrations.head')}</div></div>
            <div className="bk-panel-body" style={{ padding: '6px 18px 14px' }}>
              {loading ? (
                <p className="text-sm text-slate-500">{t('crm.embedForms.settingsPage.loading')}</p>
              ) : sitesUsage.length === 0 ? (
                <p style={{ fontSize: 12.5, color: 'var(--fg-3)' }}>{t('crm.embedForms.settingsPage.noSites')}</p>
              ) : (
                sitesUsage.map(({ site, total, published }) => (
                  <div key={site.id} className="bk-info-row">
                    <span className="l" style={{ fontFamily: 'var(--ff-mono)', color: 'var(--ink)' }}>{site.domain}</span>
                    <span className="v" style={{ fontWeight: 400, color: 'var(--fg-3)' }}>{total ? t('crm.embedForms.settingsPage.integrations.published', { published, total }) : t('crm.embedForms.settingsPage.integrations.none')}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'access' && (
          <div className="bk-panel">
            <div className="bk-panel-head"><div className="t">{t('crm.embedForms.settingsPage.access.head')}</div></div>
            <div className="bk-panel-body" style={{ padding: '14px 18px' }}>
              <p style={{ fontSize: 12.5, color: 'var(--fg-3)', lineHeight: 1.6, marginBottom: 12 }}>
                {t('crm.embedForms.settingsPage.access.hint')}
              </p>
              <button type="button" className="btn btn-sm" onClick={() => navigate('/app/staff/permissions')}>
                {t('crm.embedForms.settingsPage.access.open')}
              </button>
            </div>
          </div>
        )}
      </div>
    </MainLayout>
  );
};
