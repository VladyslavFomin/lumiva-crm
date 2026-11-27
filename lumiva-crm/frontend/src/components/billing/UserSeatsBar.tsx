/**
 * Места пользователей (2026-11-22): «занято X из Y» на странице сотрудников + окно докупки мест
 * (месяц €5 / год €4×12 за место). Возврат с оплаты: ?seatspaid=1&provider=…&status=… — сервер
 * уже проверил платёж у провайдера, здесь только показываем итог (Stripe — подтверждаем по session_id).
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { checkoutUserSeats, confirmCheckoutSession, fetchUserSeats, type UserSeatsInfo } from '../../api/client';
import { useAlertModal } from '../../contexts/AlertModalContext';

export function useUserSeats() {
  const [seats, setSeats] = useState<UserSeatsInfo | null>(null);
  const reload = useCallback(() => {
    fetchUserSeats().then(setSeats).catch(() => setSeats(null));
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);
  return { seats, reload };
}

export function UserSeatsModal({ open, onClose, seats }: { open: boolean; onClose: () => void; seats: UserSeatsInfo | null }) {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.staff.seats.${key}`, o) as string;
  const { showAlert } = useAlertModal();
  const minExtra = Math.max(1, (seats?.used ?? 0) - (seats?.included ?? 0) + 1, seats?.extraActive ?? 0);
  const [n, setN] = useState(minExtra);
  const [period] = useState<'month' | 'year'>('month');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setN(minExtra);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (!open || !seats) return null;
  const unit = period === 'year' ? seats.priceMonthEurYearly * 12 : seats.priceMonthEur;
  const total = n * unit;
  const pay = async () => {
    setBusy(true);
    try {
      const r = await checkoutUserSeats({ extraSeats: n, period });
      if (r.url) window.location.href = r.url;
      else window.location.reload();
    } catch (e: any) {
      showAlert(e?.message || k('error'), { variant: 'error' });
      setBusy(false);
    }
  };
  return (
    <div className="lv-backdrop modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="lv-dialog modal-panel max-w-lg">
        <div className="modal-header">
          <div>
            <div className="modal-title">{k('title')}</div>
            <div className="mt-1 text-xs text-slate-500">{k('sub', { included: seats.included, used: seats.used, limit: seats.limit })}</div>
          </div>
          <button className="modal-close-btn" onClick={onClose} type="button" disabled={busy}>
            {k('close')}
          </button>
        </div>
        <div className="space-y-4 p-6">
          <p className="text-sm leading-6 text-slate-600">{k('body')}</p>
          {seats.extraActive > 0 && seats.extraUntil ? (
            <p className="text-xs text-slate-500">{k('activeUntil', { n: seats.extraActive, date: new Date(seats.extraUntil).toLocaleDateString() })}</p>
          ) : null}
          {/* финмодель 2026-11-22: доп. места — позиция подписки, период = период подписки (выбор периода убран) */}
          <div className="flex items-center gap-3">
            <button type="button" className="btn-secondary" disabled={busy || n <= minExtra} onClick={() => setN((x) => Math.max(minExtra, x - 1))} aria-label="−">
              −
            </button>
            <b className="text-lg" style={{ minWidth: 32, textAlign: 'center' }}>
              {n}
            </b>
            <button type="button" className="btn-secondary" disabled={busy || n >= 500} onClick={() => setN((x) => Math.min(500, x + 1))} aria-label="+">
              +
            </button>
            <span className="text-sm text-slate-600">{k(period === 'year' ? 'totalYear' : 'totalMonth', { n, price: unit, total })}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy} onClick={() => void pay()} type="button">
              {busy ? k('paying') : k('pay', { total })}
            </button>
            <button className="btn-secondary" type="button" onClick={() => { window.location.href = '/billing'; }}>
              {k('upgrade')}
            </button>
          </div>
          <p className="text-xs text-slate-500">{k('note')}</p>
        </div>
      </div>
    </div>
  );
}

/** Полоса «Пользователи: X из Y · Добавить места» + обработка возврата с оплаты. */
export function UserSeatsBar({ seats, onBuy, onReturn }: { seats: UserSeatsInfo | null; onBuy: () => void; onReturn: () => void }) {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.staff.seats.${key}`, o) as string;
  const navigate = useNavigate();
  const { showAlert } = useAlertModal();
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('seatspaid') !== '1') return;
    (async () => {
      let ok = q.get('status') === 'paid';
      const sid = q.get('session_id');
      if (sid && sid !== '{CHECKOUT_SESSION_ID}') {
        try {
          ok = (await confirmCheckoutSession(sid)).ok;
        } catch {
          ok = false;
        }
      }
      showAlert(k(ok ? 'paid' : q.get('status') === 'pending' ? 'pending' : 'notPaid'), { variant: ok ? 'success' : 'error' });
      navigate('/staff', { replace: true });
      onReturn();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!seats) return null;
  const full = seats.used >= seats.limit;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm">
      <div className="text-slate-700">
        {k('bar', { used: seats.used, limit: seats.limit })}
        {seats.extraActive > 0 ? <span className="ml-2 text-xs text-slate-500">{k('barExtra', { n: seats.extraActive, included: seats.included })}</span> : null}
        {full ? <span className="ml-2 text-xs text-amber-600">{k('barFull')}</span> : null}
      </div>
      <button type="button" className={full ? 'btn-primary' : 'btn-secondary'} onClick={onBuy}>
        {k('buy')}
      </button>
    </div>
  );
}
