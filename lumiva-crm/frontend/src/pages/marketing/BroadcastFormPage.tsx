// src/pages/marketing/BroadcastFormPage.tsx
import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  fetchBroadcast,
  createBroadcast,
  updateBroadcast,
  scheduleBroadcast,
  type MarketingBroadcast,
  type BroadcastChannel,
  type BroadcastStep,
} from '../../api/marketing-broadcasts';
import { fetchSegments, type MarketingSegment } from '../../api/marketing';
import { fetchEmailAccounts, type EmailAccount } from '../../api/email';
import { MainLayout } from '../../layout/MainLayout';
import { PageHelpButton } from '../../components/help/PageHelpButton';
import { useAlertModal } from '../../contexts/AlertModalContext';
import './BroadcastFormPage.css';

const emptyStep = (order: number): BroadcastStep => ({ order, delayDays: order === 0 ? 0 : 3, subject: '', body: '' });

export const BroadcastFormPage: React.FC = () => {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const { showAlert } = useAlertModal();

  const [broadcast, setBroadcast] = useState<MarketingBroadcast | null>(null);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [scheduling, setScheduling] = useState(false);

  const [name, setName] = useState('');
  const [channel, setChannel] = useState<BroadcastChannel>('email');
  const [segmentId, setSegmentId] = useState<string>('');
  const [fromEmailAccountId, setFromEmailAccountId] = useState('');
  const [trackOpens, setTrackOpens] = useState(false);
  const [steps, setSteps] = useState<BroadcastStep[]>([emptyStep(0)]);

  const [segments, setSegments] = useState<MarketingSegment[]>([]);
  const [emailAccounts, setEmailAccounts] = useState<EmailAccount[]>([]);

  const [sendMode, setSendMode] = useState<'now' | 'later'>('now');
  const [sendAt, setSendAt] = useState('');

  useEffect(() => {
    fetchSegments().then(setSegments).catch(() => setSegments([]));
    fetchEmailAccounts().then(setEmailAccounts).catch(() => setEmailAccounts([]));
  }, []);

  useEffect(() => {
    if (isNew) return;
    setLoading(true);
    fetchBroadcast(id!)
      .then((b) => {
        setBroadcast(b);
        setName(b.name);
        setChannel(b.channel);
        setSegmentId(b.segmentId || '');
        setFromEmailAccountId(b.fromEmailAccountId || '');
        setTrackOpens(b.trackOpens);
        setSteps(b.steps.length ? b.steps : [emptyStep(0)]);
      })
      .catch((e: unknown) => showAlert(
        e instanceof Error ? e.message : t('crm.marketingBroadcasts.form.errors.loadFailed'),
        { variant: 'error' },
      ))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const isDraft = !broadcast || broadcast.status === 'draft';

  const updateStep = (idx: number, patch: Partial<BroadcastStep>) => {
    setSteps((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const addStep = () => setSteps((prev) => [...prev, emptyStep(prev.length)]);
  const removeStep = (idx: number) => setSteps((prev) => prev.filter((_, i) => i !== idx).map((s, i) => ({ ...s, order: i })));

  const buildDto = () => ({
    name: name.trim(),
    channel,
    segmentId: segmentId || null,
    fromEmailAccountId: channel === 'email' ? (fromEmailAccountId || null) : null,
    trackOpens: channel === 'email' ? trackOpens : false,
    steps,
  });

  const handleSave = async () => {
    if (!name.trim()) { showAlert(t('crm.marketingBroadcasts.form.errors.nameRequired'), { variant: 'error' }); return; }
    setSaving(true);
    try {
      const dto = buildDto();
      const saved = isNew ? await createBroadcast(dto) : await updateBroadcast(id!, dto);
      setBroadcast(saved);
      if (isNew) navigate(`/marketing/broadcasts/${saved.id}`, { replace: true });
    } catch (e: unknown) {
      showAlert(e instanceof Error ? e.message : t('crm.marketingBroadcasts.form.errors.saveFailed'), { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleSchedule = async () => {
    if (!broadcast) return;
    setScheduling(true);
    try {
      const dto = buildDto();
      await updateBroadcast(broadcast.id, dto);
      const scheduledAt = sendMode === 'later' && sendAt ? new Date(sendAt).toISOString() : null;
      const updated = await scheduleBroadcast(broadcast.id, scheduledAt);
      setBroadcast(updated);
      showAlert(
        t(sendMode === 'now' ? 'crm.marketingBroadcasts.form.success.sent' : 'crm.marketingBroadcasts.form.success.scheduled'),
        { variant: 'success' },
      );
    } catch (e: unknown) {
      showAlert(e instanceof Error ? e.message : t('crm.marketingBroadcasts.form.errors.scheduleFailed'), { variant: 'error' });
    } finally {
      setScheduling(false);
    }
  };

  if (loading) {
    return (
      <MainLayout>
        <div className="broadcast-form-loading" role="status">
          <span className="broadcasts-spinner" aria-hidden="true" />
          {t('crm.marketingBroadcasts.form.loading')}
        </div>
      </MainLayout>
    );
  }

  return (
    <MainLayout>
      <PageHelpButton topic="marketingBroadcasts" />
      <div className="broadcast-form-page">
        <header className="broadcast-form-header">
          <div>
            <span className="broadcast-form-kicker">{t('crm.marketingBroadcasts.list.title')}</span>
            <h1>{isNew ? t('crm.marketingBroadcasts.form.titleNew') : name || t('crm.marketingBroadcasts.form.titleNew')}</h1>
            <p>
              {broadcast
                ? t('crm.marketingBroadcasts.form.subtitleStatus', { status: broadcast.status })
                : t('crm.marketingBroadcasts.form.subtitleNew')}
            </p>
          </div>
          <Link to="/marketing/broadcasts" className="broadcast-form-back">
            <span aria-hidden="true">←</span>
            {t('crm.marketingBroadcasts.form.back')}
          </Link>
        </header>

        <div className="broadcast-form-layout">
          <div className="broadcast-form-main">
            <section className="broadcast-form-card" aria-labelledby="broadcast-setup-title">
              <div className="broadcast-form-card-heading">
                <span className="broadcast-form-index">01</span>
                <div>
                  <h2 id="broadcast-setup-title">{t('crm.marketingBroadcasts.form.channelLabel')}</h2>
                  <p>{t('crm.marketingBroadcasts.form.subtitleNew')}</p>
                </div>
              </div>

              <div className="broadcast-form-fields">
                <label className="broadcast-field">
                  <span>{t('crm.marketingBroadcasts.form.fieldName')}</span>
                  <input
                    className="input"
                    value={name}
                    disabled={!isDraft}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t('crm.marketingBroadcasts.form.fieldNamePlaceholder')}
                  />
                </label>

                <div className="broadcast-field" data-tour="broadcast-channel">
                  <span>{t('crm.marketingBroadcasts.form.channelLabel')}</span>
                  <div className="broadcast-channel-options">
                    {(['email', 'sms'] as BroadcastChannel[]).map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        disabled={!isDraft}
                        aria-pressed={channel === ch}
                        onClick={() => setChannel(ch)}
                        className={`broadcast-channel-option${channel === ch ? ' is-selected' : ''}`}
                      >
                        <span className="broadcast-channel-icon" aria-hidden="true">
                          {ch === 'email' ? (
                            <svg viewBox="0 0 24 24" fill="none">
                              <rect x="3.5" y="5" width="17" height="14" rx="3" />
                              <path d="m5 7 7 5.5L19 7" />
                            </svg>
                          ) : (
                            <svg viewBox="0 0 24 24" fill="none">
                              <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-2.5 2v-6.2A7.5 7.5 0 1 1 20 11.5Z" />
                              <path d="M8 11.5h8" />
                            </svg>
                          )}
                        </span>
                        <strong>{ch.toUpperCase()}</strong>
                        <span className="broadcast-channel-check" aria-hidden="true">✓</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="broadcast-field" data-tour="broadcast-audience">
                  <label htmlFor="broadcast-audience">{t('crm.marketingBroadcasts.form.audienceLabel')}</label>
                  <select
                    id="broadcast-audience"
                    className="input"
                    value={segmentId}
                    disabled={!isDraft}
                    onChange={(e) => setSegmentId(e.target.value)}
                  >
                    <option value="">
                      {t(channel === 'email'
                        ? 'crm.marketingBroadcasts.form.audienceAllEmail'
                        : 'crm.marketingBroadcasts.form.audienceAllPhone')}
                    </option>
                    {segments.map((segment) => (
                      <option key={segment.id} value={segment.id}>{segment.name}</option>
                    ))}
                  </select>
                  <small>{t('crm.marketingBroadcasts.form.audienceHint')}</small>
                </div>

                {channel === 'email' && (
                  <>
                    <div className="broadcast-field">
                      <label htmlFor="broadcast-sender">{t('crm.marketingBroadcasts.form.fromLabel')}</label>
                      <select
                        id="broadcast-sender"
                        className="input"
                        value={fromEmailAccountId}
                        disabled={!isDraft}
                        onChange={(e) => setFromEmailAccountId(e.target.value)}
                      >
                        <option value="">{t('crm.marketingBroadcasts.form.fromPlaceholder')}</option>
                        {emailAccounts.map((account) => (
                          <option key={account.id} value={account.id}>{account.name || account.email}</option>
                        ))}
                      </select>
                    </div>
                    <label className="broadcast-track-opens">
                      <span>
                        <strong>{t('crm.marketingBroadcasts.form.trackOpensLabel')}</strong>
                      </span>
                      <input
                        type="checkbox"
                        checked={trackOpens}
                        disabled={!isDraft}
                        onChange={(e) => setTrackOpens(e.target.checked)}
                      />
                      <span className="broadcast-switch" aria-hidden="true" />
                    </label>
                  </>
                )}
              </div>
            </section>

            <section data-tour="broadcast-steps" className="broadcast-form-card broadcast-steps-card">
              <div className="broadcast-form-card-heading broadcast-steps-heading">
                <span className="broadcast-form-index">02</span>
                <div>
                  <h2>{t('crm.marketingBroadcasts.form.stepsHeading')}</h2>
                  <p>{t('crm.marketingBroadcasts.form.stepsHint')}</p>
                </div>
                {isDraft && (
                  <button type="button" onClick={addStep} className="broadcast-add-step">
                    <span aria-hidden="true">+</span>
                    {t('crm.marketingBroadcasts.form.addStep')}
                  </button>
                )}
              </div>

              <div className="broadcast-steps-list">
                {steps.map((step, idx) => (
                  <article className="broadcast-step" key={idx}>
                    <div className="broadcast-step-rail" aria-hidden="true">
                      <span>{String(idx + 1).padStart(2, '0')}</span>
                      {idx < steps.length - 1 && <i />}
                    </div>
                    <div className="broadcast-step-content">
                      <div className="broadcast-step-top">
                        <h3>{t('crm.marketingBroadcasts.form.stepLabel', { n: idx + 1 })}</h3>
                        {isDraft && steps.length > 1 && (
                          <button type="button" onClick={() => removeStep(idx)} className="broadcast-remove-step">
                            {t('crm.marketingBroadcasts.form.removeStep')}
                          </button>
                        )}
                      </div>
                      <label className="broadcast-delay">
                        <span>{t('crm.marketingBroadcasts.form.delayDaysLabel')}</span>
                        <input
                          type="number"
                          min={0}
                          className="input"
                          value={step.delayDays}
                          disabled={!isDraft}
                          onChange={(e) => updateStep(idx, { delayDays: Math.max(0, parseInt(e.target.value, 10) || 0) })}
                        />
                      </label>
                      {channel === 'email' && (
                        <input
                          className="input"
                          aria-label={t('crm.marketingBroadcasts.form.subjectPlaceholder')}
                          placeholder={t('crm.marketingBroadcasts.form.subjectPlaceholder')}
                          value={step.subject || ''}
                          disabled={!isDraft}
                          onChange={(e) => updateStep(idx, { subject: e.target.value })}
                        />
                      )}
                      <textarea
                        className="input broadcast-step-body"
                        aria-label={t(channel === 'email'
                          ? 'crm.marketingBroadcasts.form.bodyPlaceholderEmail'
                          : 'crm.marketingBroadcasts.form.bodyPlaceholderSms')}
                        placeholder={t(channel === 'email'
                          ? 'crm.marketingBroadcasts.form.bodyPlaceholderEmail'
                          : 'crm.marketingBroadcasts.form.bodyPlaceholderSms')}
                        value={step.body}
                        disabled={!isDraft}
                        onChange={(e) => updateStep(idx, { body: e.target.value })}
                      />
                    </div>
                  </article>
                ))}
              </div>
            </section>
          </div>

          <aside className="broadcast-form-aside">
            {isDraft ? (
              <section data-tour="broadcast-launch" className="broadcast-launch-card">
                <div className="broadcast-launch-heading">
                  <span className="broadcast-form-index">03</span>
                  <div>
                    <span>{t('crm.marketingBroadcasts.form.launchHeading')}</span>
                    <h2>{t('crm.marketingBroadcasts.form.launchHeading')}</h2>
                  </div>
                </div>

                <div className="broadcast-send-modes" role="group" aria-label={t('crm.marketingBroadcasts.form.launchHeading')}>
                  <button
                    type="button"
                    aria-pressed={sendMode === 'now'}
                    onClick={() => setSendMode('now')}
                    className={sendMode === 'now' ? 'is-selected' : ''}
                  >
                    {t('crm.marketingBroadcasts.form.sendNow')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={sendMode === 'later'}
                    onClick={() => setSendMode('later')}
                    className={sendMode === 'later' ? 'is-selected' : ''}
                  >
                    {t('crm.marketingBroadcasts.form.sendLater')}
                  </button>
                </div>

                {sendMode === 'later' && (
                  <label className="broadcast-field broadcast-schedule-field">
                    <span>{t('crm.marketingBroadcasts.form.sendLater')}</span>
                    <input
                      type="datetime-local"
                      className="input"
                      value={sendAt}
                      onChange={(e) => setSendAt(e.target.value)}
                    />
                  </label>
                )}

                <p className="broadcast-draft-hint">
                  {broadcast
                    ? t('crm.marketingBroadcasts.form.subtitleStatus', { status: broadcast.status })
                    : t('crm.marketingBroadcasts.form.draftHint')}
                </p>

                <div className="broadcast-launch-actions">
                  <button type="button" onClick={handleSave} disabled={saving} className="broadcast-save-button">
                    {saving ? t('crm.marketingBroadcasts.form.saving') : t('crm.marketingBroadcasts.form.saveDraft')}
                  </button>
                  <button
                    type="button"
                    onClick={handleSchedule}
                    disabled={scheduling || !broadcast || (sendMode === 'later' && !sendAt)}
                    className="broadcast-submit-button"
                  >
                    {scheduling
                      ? t('crm.marketingBroadcasts.form.launching')
                      : t(sendMode === 'now'
                        ? 'crm.marketingBroadcasts.form.saveAndSend'
                        : 'crm.marketingBroadcasts.form.saveAndSchedule')}
                  </button>
                </div>
              </section>
            ) : (
              <section className="broadcast-launch-card broadcast-stats-card">
                <span className="broadcast-form-index">03</span>
                <h2>{t('crm.marketingBroadcasts.form.launchHeading')}</h2>
                <p>
                  {t('crm.marketingBroadcasts.form.statsLine', {
                    done: broadcast.stats.completed + broadcast.stats.active,
                    total: broadcast.stats.total,
                  })}
                  {broadcast.stats.failed > 0 && (
                    <span className="broadcast-stats-failed">
                      {t('crm.marketingBroadcasts.form.statsFailed', { count: broadcast.stats.failed })}
                    </span>
                  )}
                </p>
              </section>
            )}
          </aside>
        </div>
      </div>
    </MainLayout>
  );
};
