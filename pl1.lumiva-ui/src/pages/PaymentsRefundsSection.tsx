import React, { useEffect, useState } from "react";
import { fetchPlatformPayments, refundPlatformPayment, type PlatformPayment } from "../api/payments";

const PURCHASE_LABEL: Record<string, string> = {
  ai_office_slots: "Слоты ИИ-отделов",
  ai_employee_slots: "Места ИИ-сотрудников",
  ai_prepaid: "AI-кредиты",
  storage_pack: "Пакет хранилища",
  telephony_addon: "Телефония",
};
const STATUS_LABEL: Record<string, string> = {
  paid: "Оплачен",
  refunded: "Возвращён",
  partially_refunded: "Частичный возврат",
};
const PROVIDER_LABEL: Record<string, string> = { mono: "plata by mono", wayforpay: "WayForPay", paddle: "Paddle" };

const money = (minor: number, cur: string) =>
  `${(minor / 100).toLocaleString("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${cur}`;

const what = (p: PlatformPayment) =>
  p.purchaseType
    ? `${PURCHASE_LABEL[p.purchaseType] || p.purchaseType}${p.extraSlots ? ` × ${p.extraSlots}` : ""}`
    : `Тариф ${p.plan} · ${p.period === "year" ? "год" : "месяц"}`;

/** pl1 → Billing Monitor: оплаты через mono / WayForPay / Paddle и кнопка «Вернуть» (отмена у провайдера + откат покупки). */
const PaymentsRefundsSection: React.FC = () => {
  const [rows, setRows] = useState<PlatformPayment[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [target, setTarget] = useState<PlatformPayment | null>(null);
  const [amount, setAmount] = useState("");
  const [rollback, setRollback] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setRows(await fetchPlatformPayments());
    } catch (e: any) {
      setError(e?.message || "Не удалось загрузить платежи");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);

  const open = (p: PlatformPayment) => {
    setTarget(p);
    setAmount(String((p.amountMinor - p.refundedMinor) / 100));
    setRollback(!p.refundedMinor);
    setError(null);
    setDone(null);
  };

  const submit = async () => {
    if (!target) return;
    const left = target.amountMinor - target.refundedMinor;
    const minor = Math.round(Number(amount.replace(",", ".")) * 100);
    if (!(minor > 0) || minor > left) {
      setError(`Сумма должна быть от 0.01 до ${money(left, target.currency)}`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await refundPlatformPayment(target.ref, { amountMinor: minor === left && !target.refundedMinor ? null : minor, rollback });
      setDone(
        `Возврат ${money(minor, target.currency)} — ${target.tenantName || target.tenantId}. ${
          r.rolledBack ? `Откат: ${r.rolledBack}.` : "Покупка не откатывалась."
        }`,
      );
      setTarget(null);
      await load();
    } catch (e: any) {
      setError(e?.message || "Возврат не прошёл");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="pl1-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Платежи и возвраты</h2>
          <p className="text-xs text-slate-400">
            Оплаты через plata by mono, WayForPay и Paddle. «Вернуть» отменяет платёж у провайдера (деньги уходят на карту
            клиента) и по желанию откатывает покупку. Stripe / ЮKassa / iyzico возвращаются в их кабинетах.
          </p>
        </div>
        <button type="button" className="pl1-btn-outline" onClick={() => void load()} disabled={loading}>
          {loading ? "Обновляем…" : "Обновить"}
        </button>
      </div>

      {error && !target && (
        <div className="pl1-alert pl1-alert-error">
          <span className="pl1-alert-badge">ERROR</span>
          <span>{error}</span>
        </div>
      )}
      {done && <div className="rounded-2xl border border-emerald-700/50 bg-emerald-900/30 px-4 py-3 text-sm text-emerald-50">{done}</div>}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-[0.15em] text-slate-500">
              <th className="py-2 pr-3">Дата</th>
              <th className="py-2 pr-3">Компания</th>
              <th className="py-2 pr-3">Покупка</th>
              <th className="py-2 pr-3">Сумма</th>
              <th className="py-2 pr-3">Провайдер</th>
              <th className="py-2 pr-3">Статус</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="py-6 text-center text-slate-500">
                  {loading ? "Загрузка…" : "Платежей пока нет"}
                </td>
              </tr>
            )}
            {rows.map((p) => {
              const left = p.amountMinor - p.refundedMinor;
              const canRefund = (p.status === "paid" || p.status === "partially_refunded") && left > 0 && p.provider !== "paddle";
              return (
                <tr key={p.ref} className="border-t border-slate-800 text-slate-200">
                  <td className="py-2 pr-3 whitespace-nowrap">{new Date(p.createdAt).toLocaleString("ru-RU")}</td>
                  <td className="py-2 pr-3">{p.tenantName || p.tenantId}</td>
                  <td className="py-2 pr-3">{what(p)}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">
                    {money(p.amountMinor, p.currency)}
                    {p.refundedMinor > 0 && <div className="text-[11px] text-amber-300">возвращено {money(p.refundedMinor, p.currency)}</div>}
                  </td>
                  <td className="py-2 pr-3">{PROVIDER_LABEL[p.provider] || p.provider}</td>
                  <td className="py-2 pr-3">
                    {STATUS_LABEL[p.status] || p.status}
                    {p.refundedBy && <div className="text-[11px] text-slate-500">{p.refundedBy}</div>}
                  </td>
                  <td className="py-2 text-right">
                    {canRefund && (
                      <button type="button" className="pl1-btn-outline" onClick={() => open(p)}>
                        Вернуть
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {target && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onMouseDown={(e) => e.target === e.currentTarget && !busy && setTarget(null)}>
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <div>
              <div className="text-lg font-semibold text-slate-100">Вернуть платёж</div>
              <div className="mt-1 text-xs text-slate-400">
                {target.tenantName || target.tenantId} · {what(target)} · {money(target.amountMinor, target.currency)} ·{" "}
                {new Date(target.createdAt).toLocaleDateString("ru-RU")}
              </div>
            </div>
            <label className="block text-[11px] uppercase tracking-[0.2em] text-slate-500">
              Сумма возврата, {target.currency}
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                inputMode="decimal"
                className="mt-2 w-full rounded-2xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm text-slate-100"
              />
              <span className="mt-1 block normal-case tracking-normal text-slate-500">
                Можно меньше — частичный возврат (например, за потраченные AI-кредиты).
              </span>
            </label>
            {!target.refundedMinor && (
              <label className="flex items-start gap-2 text-sm text-slate-300">
                <input type="checkbox" className="mt-1" checked={rollback} onChange={(e) => setRollback(e.target.checked)} />
                <span>
                  Откатить покупку
                  <span className="block text-xs text-slate-500">
                    Тариф — минус оплаченный период (и прежний тариф, если это был последний платёж); слоты и места — минус месяц;
                    кредиты и хранилище — списать; телефония — выключить.
                  </span>
                </span>
              </label>
            )}
            {error && <div className="text-sm text-rose-300">{error}</div>}
            <div className="flex justify-end gap-2">
              <button type="button" className="pl1-btn-outline" onClick={() => setTarget(null)} disabled={busy}>
                Отмена
              </button>
              <button type="button" className="pl1-btn-primary" onClick={() => void submit()} disabled={busy}>
                {busy ? "Возвращаем…" : "Вернуть деньги"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

export default PaymentsRefundsSection;
