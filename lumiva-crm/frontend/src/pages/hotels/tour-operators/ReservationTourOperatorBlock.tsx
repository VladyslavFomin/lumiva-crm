import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useAlertModal } from '../../../contexts/AlertModalContext';
import { hotelErrorText } from '../ReservationLifecycle';
import { confirmToOperator, fetchToReservationInfo, type HotelToReservationInfo } from '../../../api/hotelTourOperators';
import './tour-operators.css';

/** Блок «Туроператор» в карточке брони: источник, ваучер, ТО, цена ТО и расхождение, ответ ТО (подтвердить / отказать) */
export const ReservationTourOperatorBlock: React.FC<{
  reservationId: string;
  voucherNo: string | null;
  operatorName: string | null;
  externalAmount: string | null;
  externalCurrency: string | null;
  total: string;
  currency: string;
  operatorNote: string | null;
  refreshKey?: string;
}> = ({ reservationId, voucherNo, operatorName, externalAmount, externalCurrency, total, currency, operatorNote, refreshKey }) => {
  const { t, i18n } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.hotels.to.block.${key}`, o);
  const lang = i18n.language?.startsWith('tr') ? 'tr-TR' : i18n.language?.startsWith('en') ? 'en-US' : 'ru-RU';
  const { showAlert, showPrompt } = useAlertModal();
  const navigate = useNavigate();
  const [info, setInfo] = useState<HotelToReservationInfo | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const load = () => { void fetchToReservationInfo(reservationId).then(setInfo).catch(() => setInfo(null)); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [reservationId, refreshKey]);
  if (info === undefined || info === null) return null;
  const ext = externalAmount !== null ? Number(externalAmount) : null;
  const ours = Number(total) || 0;
  const diffPct = ext && ours && (!externalCurrency || externalCurrency === currency) ? Math.round(((ext - ours) / ours) * 1000) / 10 : null;
  const answer = async (a: 'confirm' | 'refuse') => {
    let note: string | undefined;
    if (a === 'refuse') {
      const v = await showPrompt({ title: k('refuse'), label: k('refuseReason'), confirmLabel: k('refuse') });
      if (v === null || !String(v).trim()) return;
      note = String(v).trim();
    }
    setBusy(true);
    confirmToOperator(reservationId, { answer: a, note })
      .then(() => { showAlert(a === 'confirm' ? k('confirmedOk') : k('refusedOk'), { variant: 'success' }); load(); })
      .catch((e) => showAlert(hotelErrorText(t, e, k('error')), { variant: 'error' }))
      .finally(() => setBusy(false));
  };
  return (
    <div className="to-block">
      <div className="to-block-head">
        <b>{k('title')}</b>
        <span className="htl-sub">{info.connection?.name || '—'}</span>
      </div>
      <div className="to-block-grid">
        <div><span>{k('voucher')}</span><b className="mono">{voucherNo || '—'}</b></div>
        <div><span>{k('operator')}</span><b>{operatorName || '—'}</b></div>
        <div><span>{k('toPrice')}</span><b>{ext !== null ? `${ext.toLocaleString(lang)} ${externalCurrency || ''}` : '—'}</b>{diffPct !== null && Math.abs(diffPct) >= 0.1 && <em className={Math.abs(diffPct) > 2 ? 'to-neg' : ''}>{k('diff', { pct: diffPct > 0 ? `+${diffPct}` : diffPct })}</em>}</div>
        <div><span>{k('answer')}</span><b>{info.confirmationStatus ? k(`answer_${info.confirmationStatus}`) : k('noAnswer')}</b>{info.confirmationSentAt && <em>{new Date(info.confirmationSentAt).toLocaleString(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</em>}</div>
      </div>
      {operatorNote && <div className="htl-sub" style={{ whiteSpace: 'pre-wrap', margin: '6px 0' }}>{k('note')}: {operatorNote}</div>}
      {!info.canConfirmRemote && <div className="htl-hint">{k('manualAnswerHint')}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button type="button" className="btn btn-sm" style={{ flex: 1 }} disabled={busy} onClick={() => answer('confirm')}>{k('confirm')}</button>
        <button type="button" className="btn btn-sm" style={{ flex: 1, color: '#9a1f31' }} disabled={busy} onClick={() => answer('refuse')}>{k('refuse')}</button>
      </div>
      <button type="button" className="to-block-link" onClick={() => navigate('/hotels/tour-operators?tab=inbox')}>{k('openInbox')}</button>
    </div>
  );
};
