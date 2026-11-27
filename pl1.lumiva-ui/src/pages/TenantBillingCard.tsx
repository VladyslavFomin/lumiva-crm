import React, { useEffect, useState } from "react";
import { fetchTenantBilling, setTenantGift, setTenantTerms, type TenantBilling } from "../api/billingCatalog";

/**
 * pl1 → компания → «Подписка» (финмодель 2026-11-22): что подключено и сколько стоит продление, подарки (не списываются),
 * скидка компании (ранний клиент −20% на год, реферал и т.п.), индивидуальная цена тарифа (Ultimate по запросу), счета.
 */
const STATE: Record<string, [string, string]> = {
  trial: ["триал", "bg-sky-950/60 text-sky-300 border-sky-800/70"],
  active: ["активна", "bg-emerald-950/60 text-emerald-300 border-emerald-800/70"],
  grace: ["отсрочка", "bg-amber-950/60 text-amber-300 border-amber-800/70"],
  read_only: ["только просмотр", "bg-rose-950/60 text-rose-300 border-rose-800/70"],
  blocked: ["заблокирована", "bg-rose-950/60 text-rose-300 border-rose-800/70"],
};

const TenantBillingCard: React.FC<{ tenantId: string }> = ({ tenantId }) => {
  const [d, setD] = useState<TenantBilling | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [giftKey, setGiftKey] = useState("ai_employee");
  const [giftQty, setGiftQty] = useState(1);
  const [giftNote, setGiftNote] = useState("");
  const [terms, setTerms] = useState<{ pct: string; until: string; note: string; custom: string; period: "month" | "year" }>({ pct: "", until: "", note: "", custom: "", period: "month" });

  const apply = (x: TenantBilling) => {
    setD(x);
    setTerms({
      pct: x.discount.pct ? String(x.discount.pct) : "",
      until: x.discount.until ? String(x.discount.until).slice(0, 10) : "",
      note: x.discount.note || "",
      custom: x.customPlanMonthEur != null ? String(x.customPlanMonthEur) : "",
      period: x.period,
    });
  };

  useEffect(() => {
    fetchTenantBilling(tenantId).then(apply).catch((e) => setError(e.message));
  }, [tenantId]);

  const run = async (fn: () => Promise<TenantBilling>) => {
    setBusy(true);
    setError(null);
    try {
      apply(await fn());
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!d) return <div className="pl1-card p-5 md:p-6 text-xs text-slate-500">{error || "Загружаем подписку…"}</div>;
  const [stLabel, stClass] = STATE[d.state] || [d.state, ""];
  const eur = (n: number) => `${(Math.round(n * 100) / 100).toLocaleString()} €`;

  return (
    <div className="pl1-card p-5 md:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-[11px] uppercase tracking-[0.18em] text-slate-400">Подписка и цены</div>
        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${stClass}`}>{stLabel}</span>
      </div>
      {error ? <div className="text-xs text-rose-300">{error}</div> : null}

      <div className="grid gap-3 md:grid-cols-3 text-sm">
        <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-3">
          <div className="text-xs text-slate-500">Продление</div>
          <div className="text-lg font-semibold text-slate-100">{d.quote ? eur(d.quote.totalEur) : "—"}</div>
          <div className="text-xs text-slate-500">{d.period === "year" ? "за год" : "за месяц"} · до {d.activeUntil ? new Date(d.activeUntil).toLocaleDateString() : "—"}</div>
        </div>
        <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-3">
          <div className="text-xs text-slate-500">Пользователи</div>
          <div className="text-lg font-semibold text-slate-100">{d.users}</div>
          <div className="text-xs text-slate-500">тариф {d.plan}</div>
        </div>
        <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-3">
          <div className="text-xs text-slate-500">Автосписание</div>
          <div className="text-sm font-semibold text-slate-100">{d.autopay.cardMask ? d.autopay.cardMask : "карта не сохранена"}</div>
          <div className="text-xs text-slate-500">{d.autopay.enabled ? "включено" : "выключено"}{d.autopay.attempts ? ` · попыток: ${d.autopay.attempts}` : ""}</div>
        </div>
      </div>

      {d.quote?.upgradeHint ? (
        <div className="rounded-xl border border-amber-800/70 bg-amber-950/40 p-3 text-xs text-amber-200">
          Выгоднее перейти на {d.quote.upgradeHint.plan}: {eur(d.quote.upgradeHint.monthEur)} / мес вместо {eur(d.quote.upgradeHint.currentMonthEur)} / мес за ту же команду — предложите клиенту.
        </div>
      ) : null}

      {d.quote ? (
        <table className="w-full text-sm">
          <tbody>
            {d.quote.lines.map((l) => (
              <tr key={`${l.key}-${l.source}`} className="border-t border-slate-800/80">
                <td className="py-1.5 text-slate-200">{l.title}{l.qty > 1 ? ` × ${l.qty}` : ""}</td>
                <td className="py-1.5 text-xs text-slate-500">{l.source === "gift" ? "подарок" : l.source === "included" ? "в тарифе" : ""}</td>
                <td className="py-1.5 text-right text-slate-200">{l.periodEur ? eur(l.periodEur) : "—"}</td>
              </tr>
            ))}
            {d.quote.discountPct ? (
              <tr className="border-t border-slate-800/80">
                <td className="py-1.5 text-emerald-300">Скидка {d.quote.discountPct}%</td>
                <td />
                <td className="py-1.5 text-right text-emerald-300">−{eur(d.quote.discountEur)}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      ) : null}

      <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-4 space-y-2">
        <div className="text-xs text-slate-400 uppercase tracking-[0.12em]">Подарить позицию (не списывается)</div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="pl1-input" value={giftKey} onChange={(e) => setGiftKey(e.target.value)}>
            {d.itemKeys.map((k) => (
              <option key={k.key} value={k.key}>{k.title}</option>
            ))}
          </select>
          <input type="number" min={0} className="pl1-input w-20" value={giftQty} onChange={(e) => setGiftQty(Number(e.target.value))} />
          <input className="pl1-input flex-1 min-w-[160px]" placeholder="Причина (видна в pl1)" value={giftNote} onChange={(e) => setGiftNote(e.target.value)} />
          <button className="pl1-btn-outline" disabled={busy} onClick={() => void run(() => setTenantGift(tenantId, giftKey, giftQty, giftNote || null))}>
            {giftQty > 0 ? "Подарить" : "Убрать подарок"}
          </button>
        </div>
        {d.items.filter((i) => i.source === "gift").length ? (
          <div className="text-xs text-slate-400">
            Подарено: {d.items.filter((i) => i.source === "gift").map((i) => `${d.itemKeys.find((k) => k.key === i.itemKey)?.title || i.itemKey} × ${i.quantity}${i.note ? ` (${i.note})` : ""}`).join("; ")}
          </div>
        ) : null}
      </div>

      <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-4 space-y-2">
        <div className="text-xs text-slate-400 uppercase tracking-[0.12em]">Условия компании</div>
        <div className="grid gap-2 md:grid-cols-2 text-sm text-slate-300">
          <label className="flex items-center justify-between gap-2">Скидка, % <input type="number" className="pl1-input w-24" value={terms.pct} onChange={(e) => setTerms({ ...terms, pct: e.target.value })} /></label>
          <label className="flex items-center justify-between gap-2">Скидка до <input type="date" className="pl1-input" value={terms.until} onChange={(e) => setTerms({ ...terms, until: e.target.value })} /></label>
          <label className="flex items-center justify-between gap-2 md:col-span-2">Основание <input className="pl1-input flex-1" placeholder="ранний клиент / реферал / партнёр" value={terms.note} onChange={(e) => setTerms({ ...terms, note: e.target.value })} /></label>
          <label className="flex items-center justify-between gap-2">Своя цена тарифа, € / мес <input type="number" className="pl1-input w-24" placeholder="прайс" value={terms.custom} onChange={(e) => setTerms({ ...terms, custom: e.target.value })} /></label>
          <label className="flex items-center justify-between gap-2">
            Период оплаты
            <select className="pl1-input" value={terms.period} onChange={(e) => setTerms({ ...terms, period: e.target.value as "month" | "year" })}>
              <option value="month">месяц</option>
              <option value="year">год (−15%)</option>
            </select>
          </label>
        </div>
        <p className="text-xs text-slate-500">Ранний клиент (первые 20): −20% до даты через год. Своя цена — для Ultimate «по запросу», пустое поле = цена из прайса.</p>
        <button
          className="pl1-btn-primary"
          disabled={busy}
          onClick={() =>
            void run(() =>
              setTenantTerms(tenantId, {
                discountPct: terms.pct ? Number(terms.pct) : 0,
                discountUntil: terms.until || null,
                discountNote: terms.note || null,
                customPlanMonthEur: terms.custom ? Number(terms.custom) : null,
                period: terms.period,
              }),
            )
          }
        >
          Сохранить условия
        </button>
      </div>

      <div>
        <div className="text-xs text-slate-400 uppercase tracking-[0.12em] mb-2">Счета</div>
        {d.invoices.length ? (
          <table className="w-full text-xs">
            <tbody>
              {d.invoices.map((i) => (
                <tr key={i.id} className="border-t border-slate-800/80">
                  <td className="py-1.5 text-slate-500">№{i.number}</td>
                  <td className="py-1.5 text-slate-400">{new Date(i.paidAt || i.createdAt).toLocaleDateString()}</td>
                  <td className="py-1.5 text-slate-300">{i.kind}{i.autopay ? " · авто" : ""} · {i.provider}</td>
                  <td className="py-1.5 text-right text-slate-200">{eur(i.totalEurCents / 100)}</td>
                  <td className="py-1.5 text-right text-slate-200">{i.chargedMinor != null ? `${(i.chargedMinor / 100).toLocaleString()} ${i.currency || ""}` : ""}</td>
                  <td className="py-1.5 text-right">{i.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="text-xs text-slate-500">Счетов нет</div>
        )}
      </div>
    </div>
  );
};

export default TenantBillingCard;
