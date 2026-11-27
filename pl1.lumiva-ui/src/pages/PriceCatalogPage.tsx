import React, { useEffect, useState } from "react";
import BankInvoicesPanel from "../components/billing/BankInvoicesPanel";
import { fetchPriceCatalog, savePriceCatalog, type PlanCode, type PriceCatalog, type PriceCatalogAdmin } from "../api/billingCatalog";

/**
 * pl1 → «Цены»: прайс платформы по финмодели (md/billing_finmodel_plan.md). Значения по умолчанию — в коде
 * (backend/src/billing/price-catalog.ts), здесь — переопределения. Всё, что берёт деньги у клиентов, считает по этому прайсу.
 * Новые цены действуют для новых счетов; уже оплаченные периоды не пересчитываются.
 */
const PLANS: PlanCode[] = ["standard", "professional", "enterprise", "ultimate"];
const UNIT: Record<string, string> = { item: "€ / мес", user: "€ / польз. / мес", room: "€ / номер / мес", object: "€ / объект / мес" };

const Num: React.FC<{ value: number | undefined; onChange: (v: number) => void; step?: number; w?: string }> = ({ value, onChange, step = 1, w = "w-24" }) => (
  <input
    type="number"
    step={step}
    className={`pl1-input ${w}`}
    value={value ?? ""}
    onChange={(e) => onChange(Number(e.target.value))}
  />
);

const PriceCatalogPage: React.FC = () => {
  const [data, setData] = useState<PriceCatalogAdmin | null>(null);
  const [cat, setCat] = useState<PriceCatalog | null>(null);
  const [autopay, setAutopay] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = () =>
    fetchPriceCatalog()
      .then((d) => {
        setData(d);
        setCat(JSON.parse(JSON.stringify(d.catalog)));
        setAutopay(d.monoAutopay);
      })
      .catch((e) => setError(e.message));
  useEffect(() => {
    void load();
  }, []);

  if (!cat || !data) return <div className="pl1-page text-sm text-slate-400">{error || "Загружаем…"}</div>;

  const upd = (fn: (c: PriceCatalog) => void) => {
    const c = JSON.parse(JSON.stringify(cat)) as PriceCatalog;
    fn(c);
    setCat(c);
    setSaved(null);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const overrides = {
        yearlyDiscountPct: cat.yearlyDiscountPct,
        trialDays: cat.trialDays,
        trialMaxUsers: cat.trialMaxUsers,
        graceDays: cat.graceDays,
        reminderDaysBefore: cat.reminderDaysBefore,
        aiMarkup: cat.aiMarkup,
        plans: cat.plans,
        items: Object.fromEntries(Object.entries(cat.items).map(([k, i]) => [k, { monthEur: i.monthEur, yearMonthEur: i.yearMonthEur, minMonthEur: i.minMonthEur, limitPerQty: i.limit?.perQty }])),
        oneOff: Object.fromEntries(Object.entries(cat.oneOff).map(([k, i]) => [k, { eur: i.eur, packUnits: i.pack?.units, byPlan: i.byPlan }])),
      };
      const d = await savePriceCatalog(overrides, autopay);
      setData(d);
      setCat(JSON.parse(JSON.stringify(d.catalog)));
      setSaved(`Сохранено ${new Date().toLocaleTimeString()}`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const th = "text-left text-[11px] uppercase tracking-[0.12em] text-slate-500 pb-2 pr-3";
  const td = "py-1.5 pr-3 text-sm text-slate-200 align-middle";

  return (
    <div className="pl1-page space-y-4 md:space-y-5">
      <div className="pl1-card p-5 md:p-6 space-y-2">
        <div className="text-[11px] uppercase tracking-[0.18em] text-slate-400">Финмодель</div>
        <h2 className="text-2xl font-semibold text-slate-50">Цены</h2>
        <p className="text-sm text-slate-400 max-w-3xl">
          Все суммы, которые CRM берёт с клиентов: тарифы, доп. пользователи, ИИ, модули, разовые услуги. Клиент видит цену до оплаты; продление =
          тариф + все подключённые позиции − скидка компании. Новые цены действуют с ближайшего счёта, уже оплаченный период не пересчитывается.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button className="pl1-btn-primary" disabled={saving} onClick={() => void save()}>
            {saving ? "Сохраняем…" : "Сохранить цены"}
          </button>
          <button className="pl1-btn-outline" disabled={saving} onClick={() => { setCat(JSON.parse(JSON.stringify(data.defaults))); setSaved(null); }}>
            Вернуть значения финмодели
          </button>
          {saved ? <span className="text-xs text-emerald-300">{saved}</span> : null}
          {error ? <span className="text-xs text-rose-300">{error}</span> : null}
          {data.updatedAt ? <span className="text-xs text-slate-500">Последнее изменение: {new Date(data.updatedAt).toLocaleString()} · {data.updatedBy}</span> : null}
        </div>
      </div>

      <div className="pl1-card p-5 md:p-6 space-y-3">
        <div className="text-[11px] uppercase tracking-[0.18em] text-slate-400">Общие правила</div>
        <div className="grid gap-3 md:grid-cols-3 text-sm text-slate-300">
          <label className="flex items-center justify-between gap-3">Скидка за год, % <Num value={cat.yearlyDiscountPct} onChange={(v) => upd((c) => { c.yearlyDiscountPct = v; })} /></label>
          <label className="flex items-center justify-between gap-3">Пробный период, дней <Num value={cat.trialDays} onChange={(v) => upd((c) => { c.trialDays = v; })} /></label>
          <label className="flex items-center justify-between gap-3">Пользователей на триале <Num value={cat.trialMaxUsers} onChange={(v) => upd((c) => { c.trialMaxUsers = v; })} /></label>
          <label className="flex items-center justify-between gap-3">Отсрочка после неоплаты, дней <Num value={cat.graceDays} onChange={(v) => upd((c) => { c.graceDays = v; })} /></label>
          <label className="flex items-center justify-between gap-3">Напоминание до продления, дней <Num value={cat.reminderDaysBefore} onChange={(v) => upd((c) => { c.reminderDaysBefore = v; })} /></label>
          <label className="flex items-center justify-between gap-3">Наценка ИИ к цене API, × <Num step={0.1} value={cat.aiMarkup} onChange={(v) => upd((c) => { c.aiMarkup = v; })} /></label>
        </div>
        <label className="flex items-start gap-3 rounded-xl border border-slate-800/80 bg-slate-900/60 p-4 text-sm text-slate-300">
          <input type="checkbox" className="mt-1" checked={autopay} onChange={(e) => { setAutopay(e.target.checked); setSaved(null); }} />
          <span>
            <b className="text-slate-100">Автосписание через plata by mono</b>
            <br />
            При оплате тарифа карта сохраняется в кошелёк компании, продление списывается по токену в день окончания периода (повтор раз в сутки
            в пределах отсрочки). Включайте после того, как mono включит токенизацию для мерчанта — иначе оплата карты с сохранением может не пройти.
          </span>
        </label>
      </div>

      <div className="pl1-card p-5 md:p-6 overflow-x-auto">
        <div className="text-[11px] uppercase tracking-[0.18em] text-slate-400 mb-3">Тарифы CRM (цена за компанию)</div>
        <table className="w-full">
          <thead>
            <tr>
              <th className={th}>Тариф</th>
              <th className={th}>€ / мес</th>
              <th className={th}>Пользователей включено</th>
              <th className={th}>Доп. пользователь, € / мес</th>
              <th className={th}>ИИ-сотрудников в тарифе</th>
              <th className={th}>Год, € (−{cat.yearlyDiscountPct}%)</th>
            </tr>
          </thead>
          <tbody>
            {PLANS.map((p) => (
              <tr key={p} className="border-t border-slate-800/80">
                <td className={td}>
                  {p}
                  {cat.plans[p].onRequest ? <span className="ml-2 text-xs text-amber-300">по запросу</span> : null}
                </td>
                <td className={td}><Num value={cat.plans[p].monthEur} onChange={(v) => upd((c) => { c.plans[p].monthEur = v; })} /></td>
                <td className={td}><Num value={cat.plans[p].includedUsers} onChange={(v) => upd((c) => { c.plans[p].includedUsers = v; })} /></td>
                <td className={td}><Num value={cat.plans[p].extraUserMonthEur} onChange={(v) => upd((c) => { c.plans[p].extraUserMonthEur = v; })} /></td>
                <td className={td}><Num value={cat.plans[p].includedAiEmployees} onChange={(v) => upd((c) => { c.plans[p].includedAiEmployees = v; })} /></td>
                <td className={`${td} text-slate-400`}>{Math.round(cat.plans[p].monthEur * 12 * (1 - cat.yearlyDiscountPct / 100) * 100) / 100}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-xs text-slate-500">Ultimate на сайте — «по запросу»; конкретной компании цену можно поставить в её карточке (Компании → подписка).</p>
      </div>

      <div className="pl1-card p-5 md:p-6 overflow-x-auto">
        <div className="text-[11px] uppercase tracking-[0.18em] text-slate-400 mb-3">ИИ, модули, дополнительно (ежемесячно)</div>
        <table className="w-full">
          <thead>
            <tr>
              <th className={th}>Позиция</th>
              <th className={th}>Цена</th>
              <th className={th}>Минимум, € / мес</th>
              <th className={th}>Лимит на 1</th>
              <th className={th}>Входит в тарифы</th>
            </tr>
          </thead>
          <tbody>
            {Object.values(cat.items)
              .filter((i) => i.key !== "user_seat")
              .map((i) => (
                <tr key={i.key} className="border-t border-slate-800/80">
                  <td className={td}>{i.title.ru}</td>
                  <td className={td}>
                    <span className="inline-flex items-center gap-2">
                      <Num value={i.monthEur} step={0.5} onChange={(v) => upd((c) => { c.items[i.key].monthEur = v; })} />
                      <span className="text-xs text-slate-500">{UNIT[i.unit] || ""}</span>
                    </span>
                  </td>
                  <td className={td}>
                    {i.minMonthEur != null ? <Num value={i.minMonthEur} onChange={(v) => upd((c) => { c.items[i.key].minMonthEur = v; })} /> : <span className="text-slate-600">—</span>}
                  </td>
                  <td className={td}>
                    {i.limit ? (
                      <span className="inline-flex items-center gap-2">
                        <Num value={i.limit.perQty} onChange={(v) => upd((c) => { c.items[i.key].limit!.perQty = v; })} />
                        <span className="text-xs text-slate-500">{i.limit.unit === "employee_dialog" ? "диалогов" : i.limit.unit === "office_task" ? "задач" : "запросов"} / мес</span>
                      </span>
                    ) : (
                      <span className="text-slate-600">—</span>
                    )}
                  </td>
                  <td className={`${td} text-slate-400`}>{(i.includedIn || []).join(", ") || "—"}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      <div className="pl1-card p-5 md:p-6 overflow-x-auto">
        <div className="text-[11px] uppercase tracking-[0.18em] text-slate-400 mb-3">Разовые услуги и пакеты</div>
        <table className="w-full">
          <tbody>
            {Object.values(cat.oneOff).map((o) => (
              <tr key={o.key} className="border-t border-slate-800/80">
                <td className={td}>{o.title.ru}</td>
                <td className={td}>
                  {o.byPlan ? (
                    <span className="flex flex-wrap gap-3">
                      {PLANS.map((p) => (
                        <label key={p} className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                          {p} <Num value={o.byPlan![p]} onChange={(v) => upd((c) => { c.oneOff[o.key].byPlan![p] = v; })} w="w-20" /> €
                        </label>
                      ))}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-2">
                      <Num value={o.eur} onChange={(v) => upd((c) => { c.oneOff[o.key].eur = v; })} /> €
                    </span>
                  )}
                </td>
                <td className={td}>
                  {o.pack ? (
                    <span className="inline-flex items-center gap-2 text-xs text-slate-400">
                      <Num value={o.pack.units} onChange={(v) => upd((c) => { c.oneOff[o.key].pack!.units = v; })} /> шт. в текущий месяц
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500">после оплаты — заявка в «Запросы»</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <BankInvoicesPanel />
    </div>
  );
};

export default PriceCatalogPage;
