import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  fetchBroadcasts,
  cancelBroadcast,
  deleteBroadcast,
  type MarketingBroadcast,
  type BroadcastStatus,
} from '../../api/marketing-broadcasts';
import { MainLayout } from '../../layout/MainLayout';
import { PageHelpButton } from '../../components/help/PageHelpButton';
import { useAlertModal } from '../../contexts/AlertModalContext';
import './BroadcastsPage.css';

const STATUS_BADGE: Record<BroadcastStatus, string> = {
  draft: 'draft',
  scheduled: 'scheduled',
  running: 'running',
  completed: 'completed',
  cancelled: 'cancelled',
};

const SUMMARY_STATUSES: BroadcastStatus[] = ['draft', 'scheduled', 'running', 'completed', 'cancelled'];

export const BroadcastsPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { showAlert, showConfirm } = useAlertModal();
  const [items, setItems] = useState<MarketingBroadcast[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await fetchBroadcasts());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : t('crm.marketingBroadcasts.list.errors.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  const handleCancel = async (id: string) => {
    if (!confirm(t('crm.marketingBroadcasts.list.confirmCancel'))) return;
    try {
      await cancelBroadcast(id);
      await load();
    } catch (e: unknown) {
      showAlert(e instanceof Error ? e.message : t('crm.marketingBroadcasts.list.errors.cancelFailed'), { variant: 'error' });
    }
  };

  const handleDelete = async (id: string) => {
    const ok = await showConfirm(t('crm.marketingBroadcasts.list.confirmDelete'), {
      title: 'Удаление',
      confirmLabel: 'Удалить',
      cancelLabel: 'Отмена',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteBroadcast(id);
      await load();
    } catch (e: unknown) {
      showAlert(e instanceof Error ? e.message : t('crm.marketingBroadcasts.list.errors.deleteFailed'), { variant: 'error' });
    }
  };

  return (
    <MainLayout>
      <PageHelpButton topic="marketingBroadcasts" />
      <div className="broadcasts-page">
        <header className="broadcasts-header">
          <div className="broadcasts-heading">
            <h1>{t('crm.marketingBroadcasts.list.title')}</h1>
            <p>{t('crm.marketingBroadcasts.list.subtitle')}</p>
          </div>
          <button
            data-tour="broadcasts-create"
            onClick={() => navigate('/marketing/broadcasts/new')}
            className="broadcasts-create"
          >
            {t('crm.marketingBroadcasts.list.create')}
          </button>
        </header>

        {loading ? (
          <div className="broadcasts-state" role="status" aria-live="polite">
            <span className="broadcasts-spinner" aria-hidden="true" />
            <span>{t('crm.marketingBroadcasts.list.loading')}</span>
          </div>
        ) : error ? (
          <div className="broadcasts-state broadcasts-error" role="alert">{error}</div>
        ) : items.length === 0 ? (
          <section className="broadcasts-empty" aria-labelledby="broadcasts-empty-title">
            <div className="broadcasts-empty-art" aria-hidden="true">
              <span className="broadcasts-art-orbit broadcasts-art-orbit-one" />
              <span className="broadcasts-art-orbit broadcasts-art-orbit-two" />
              <div className="broadcasts-art-card">
                <span className="broadcasts-art-dot" />
                <svg viewBox="0 0 52 40" fill="none">
                  <path d="M5 8.5 26 24l21-15.5" />
                  <rect x="3.5" y="3.5" width="45" height="33" rx="7" />
                  <path d="M4.5 8 20 20" />
                  <path d="m47.5 8-15.5 12" />
                </svg>
                <span className="broadcasts-art-line broadcasts-art-line-one" />
                <span className="broadcasts-art-line broadcasts-art-line-two" />
              </div>
              <span className="broadcasts-art-spark broadcasts-art-spark-one">✳</span>
              <span className="broadcasts-art-spark broadcasts-art-spark-two">✳</span>
            </div>
            <div className="broadcasts-empty-content">
              <span className="broadcasts-empty-eyebrow">{t('crm.marketingBroadcasts.form.channelLabel')}</span>
              <h2 id="broadcasts-empty-title">{t('crm.marketingBroadcasts.list.empty')}</h2>
              <p>{t('crm.marketingBroadcasts.form.subtitleNew')}</p>
              <div className="broadcasts-flow" aria-label={t('crm.marketingBroadcasts.list.title')}>
                {[
                  'crm.marketingBroadcasts.form.channelLabel',
                  'crm.marketingBroadcasts.form.audienceLabel',
                  'crm.marketingBroadcasts.form.stepsHeading',
                  'crm.marketingBroadcasts.form.launchHeading',
                ].map((key, index) => (
                  <div className="broadcasts-flow-step" key={key}>
                    <span>{String(index + 1).padStart(2, '0')}</span>
                    <strong>{t(key)}</strong>
                  </div>
                ))}
              </div>
            </div>
          </section>
        ) : (
          <>
            <section className="broadcasts-summary" aria-label={t('crm.marketingBroadcasts.list.colStatus')}>
              {SUMMARY_STATUSES.map((status) => {
                const count = items.filter((item) => item.status === status).length;
                return (
                  <div className={`broadcasts-summary-card is-${STATUS_BADGE[status]}`} key={status}>
                    <span className="broadcasts-summary-dot" aria-hidden="true" />
                    <div>
                      <strong>{count}</strong>
                      <span>{t(`crm.marketingBroadcasts.list.status.${status}`)}</span>
                    </div>
                  </div>
                );
              })}
            </section>

            <div className="broadcasts-table-card">
              <div className="broadcasts-table-heading">
                <h2>{t('crm.marketingBroadcasts.list.title')}</h2>
                <span>{items.length}</span>
              </div>
              <div className="broadcasts-table-scroll">
                <table data-tour="broadcasts-table" className="broadcasts-table">
                  <thead>
                    <tr>
                      <th>{t('crm.marketingBroadcasts.list.colName')}</th>
                      <th>{t('crm.marketingBroadcasts.list.colChannel')}</th>
                      <th>{t('crm.marketingBroadcasts.list.colStatus')}</th>
                      <th>{t('crm.marketingBroadcasts.list.colSteps')}</th>
                      <th>{t('crm.marketingBroadcasts.list.colSent')}</th>
                      <th>{t('crm.marketingBroadcasts.list.colScheduled')}</th>
                      <th className="broadcasts-actions-heading">{t('crm.marketingBroadcasts.list.colActions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((broadcast) => (
                      <tr key={broadcast.id}>
                        <td>
                          <button
                            className="broadcasts-name"
                            onClick={() => navigate(`/marketing/broadcasts/${broadcast.id}`)}
                          >
                            {broadcast.name}
                          </button>
                        </td>
                        <td><span className={`broadcasts-channel is-${broadcast.channel}`}>{broadcast.channel}</span></td>
                        <td>
                          <span className={`broadcasts-status is-${STATUS_BADGE[broadcast.status]}`}>
                            <span aria-hidden="true" />
                            {t(`crm.marketingBroadcasts.list.status.${broadcast.status}`)}
                          </span>
                        </td>
                        <td className="broadcasts-secondary">{broadcast.steps.length}</td>
                        <td className="broadcasts-secondary">
                          {broadcast.stats.completed + broadcast.stats.active} / {broadcast.stats.total}
                          {broadcast.stats.failed > 0 && (
                            <span className="broadcasts-failed">
                              {' '}{t('crm.marketingBroadcasts.list.failedSuffix', { count: broadcast.stats.failed })}
                            </span>
                          )}
                        </td>
                        <td className="broadcasts-secondary">
                          {broadcast.scheduledAt ? new Date(broadcast.scheduledAt).toLocaleString() : '—'}
                        </td>
                        <td className="broadcasts-actions">
                          {broadcast.status === 'draft' && (
                            <>
                              <button
                                className="broadcasts-action"
                                onClick={() => navigate(`/marketing/broadcasts/${broadcast.id}`)}
                              >
                                {t('crm.marketingBroadcasts.list.edit')}
                              </button>
                              <button
                                className="broadcasts-action is-danger"
                                onClick={() => handleDelete(broadcast.id)}
                              >
                                {t('crm.marketingBroadcasts.list.delete')}
                              </button>
                            </>
                          )}
                          {(broadcast.status === 'scheduled' || broadcast.status === 'running') && (
                            <button
                              className="broadcasts-action is-danger"
                              onClick={() => handleCancel(broadcast.id)}
                            >
                              {t('crm.marketingBroadcasts.list.cancel')}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </MainLayout>
  );
};
