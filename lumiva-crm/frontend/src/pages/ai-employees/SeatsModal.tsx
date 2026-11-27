/**
 * Места ИИ-сотрудников (2026-11-22): сколько входит в тариф, сколько докуплено, докупить ещё.
 * Оплата на месяц у закреплённого за компанией провайдера; возврат с оплаты подтверждает useSeatPaymentReturn.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { checkoutEmployeeSeats, confirmSeatPayment, type AiPlanSnapshot } from '../../api/aiEmployees';
import { useAlertModal } from '../../contexts/AlertModalContext';

const PENDING = 'lumiva-ai-seat-pending';

export function SeatsModal({ open, onClose, plan }: { open: boolean; onClose: () => void; plan?: AiPlanSnapshot | null }) {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.aiEmployees.seats.${key}`, o) as string;
  const { showAlert } = useAlertModal();
  const included = plan?.included ?? plan?.limit ?? 0;
  const active = plan?.extraSlots ?? 0;
  const minExtra = Math.max(1, (plan?.used ?? 0) - included + 1, active);
  const [n, setN] = useState(minExtra);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setN(minExtra);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (!open) return null;
  const price = plan?.seatPriceEur ?? 79;
  const pay = async () => {
    setBusy(true);
    try {
      const r = await checkoutEmployeeSeats(n);
      if (r.provider === 'yookassa' && r.ref) sessionStorage.setItem(PENDING, JSON.stringify({ provider: 'yookassa', ref: r.ref }));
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
            <div className="mt-1 text-xs text-slate-500">{k('sub', { included, used: plan?.used ?? 0, limit: plan?.limit ?? included })}</div>
          </div>
          <button className="modal-close-btn" onClick={onClose} type="button" disabled={busy}>
            {k('close')}
          </button>
        </div>
        <div className="space-y-4 p-6">
          <p className="text-sm leading-6 text-slate-600">{k('body')}</p>
          {active && plan?.extraUntil ? <p className="text-xs text-slate-500">{k('activeUntil', { n: active, date: new Date(plan.extraUntil).toLocaleDateString() })}</p> : null}
          <div className="flex items-center gap-3">
            <button type="button" className="aib ghost" disabled={busy || n <= minExtra} onClick={() => setN((x) => Math.max(minExtra, x - 1))} aria-label="−">
              −
            </button>
            <b className="text-lg" style={{ minWidth: 32, textAlign: 'center' }}>
              {n}
            </b>
            <button type="button" className="aib ghost" disabled={busy || n >= 50} onClick={() => setN((x) => Math.min(50, x + 1))} aria-label="+">
              +
            </button>
            <span className="text-sm text-slate-600">{k('total', { n, price, total: n * price })}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="aib" disabled={busy} onClick={() => void pay()}>
              {busy ? k('paying') : k('pay', { total: n * price })}
            </button>
            <button className="aib ghost" onClick={() => { window.location.href = '/billing'; }}>
              {k('upgrade')}
            </button>
          </div>
          <p className="text-xs text-slate-500">{k('note')}</p>
        </div>
      </div>
    </div>
  );
}

/** Возврат с оплаты мест: подтверждаем платёж на сервере (редиректу не доверяем). */
export function useSeatPaymentReturn(onDone: () => void) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { showAlert } = useAlertModal();
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('seatpaid') !== '1' && !(q.get('provider') === 'iyzico' && q.get('status'))) return;
    (async () => {
      let ok = q.get('status') === 'paid';
      try {
        if (q.get('session_id')) ok = (await confirmSeatPayment({ provider: 'stripe', sessionId: q.get('session_id')! })).ok;
        else {
          const pend = JSON.parse(sessionStorage.getItem(PENDING) || 'null');
          if (pend?.provider === 'yookassa' && pend.ref) ok = (await confirmSeatPayment({ provider: 'yookassa', ref: pend.ref })).ok;
        }
      } catch {
        ok = false;
      }
      sessionStorage.removeItem(PENDING);
      showAlert(t(ok ? 'crm.aiEmployees.seats.paid' : 'crm.aiEmployees.seats.notPaid'), { variant: ok ? 'success' : 'error' });
      navigate('/ai-employees', { replace: true });
      onDone();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
