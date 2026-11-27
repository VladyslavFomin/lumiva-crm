import React, { useEffect, useState } from "react";
import {
  cancelBankInvoiceAdmin,
  downloadBankInvoiceAdmin,
  fetchBankInvoices,
  fetchBankRequisites,
  graceBankInvoice,
  markBankInvoicePaid,
  saveBankRequisites,
  type BankInvoiceRow,
  type BankRequisites,
} from "../../api/billingCatalog";

/**
 * pl1 → «Цены» → оплата по счёту для компаний (2026-11-23).
 * Реквизиты ФОП попадают в каждый новый счёт (снимок). Когда деньги пришли на счёт — «Оплачено»:
 * тариф включается на оплаченный срок, клиенту уходит письмо, в его «Счетах» появляется акт.
 */
const FIELDS: Array<{ key: keyof BankRequisites; label: string; wide?: boolean; area?: boolean; ph?: string }> = [
  { key: "nameUk", label: "Название (укр.)", ph: "ФОП Прізвище Ім'я По батькові" },
  { key: "nameEn", label: "Название (англ.)", ph: "Sole proprietor Name Surname" },
  { key: "taxId", label: "РНОКПП (ИНН)" },
  { key: "email", label: "Email для счетов" },
  { key: "phone", label: "Телефон (необязательно)" },
  { key: "addressUk", label: "Адрес (укр., необязательно)", wide: true },
  { key: "addressEn", label: "Адрес (англ., необязательно)", wide: true },
  { key: "ibanUah", label: "IBAN в гривне (UAH)" },
  { key: "ibanEur", label: "IBAN в евро (EUR)" },
  { key: "swift", label: "SWIFT банка" },
  { key: "bankUk", label: "Банк (укр.)", ph: "АТ «Універсал Банк»" },
  { key: "bankEn", label: "Банк (англ.)", ph: "JSC Universal Bank" },
  { key: "eurInstructions", label: "Инструкции для SWIFT-платежей в EUR (банк-посредник и т.п., как дал банк)", wide: true, area: true },
  { key: "vatNote", label: "Строка про НДС (пусто — «Без ПДВ: виконавець не є платником ПДВ…»)", wide: true },
];

const money = (minor: number, ccy: string) => `${(minor / 100).toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${ccy}`;
const d = (x: string | null) => (x ? new Date(x).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" }) : "—");
const no = (n: number) => `LV-${String(n).padStart(5, "0")}`;
const PLAN: Record<string, string> = { standard: "Standard", professional: "Professional", enterprise: "Enterprise", ultimate: "Ultimate" };

const BankInvoicesPanel: React.FC = () => {
  const [req, setReq] = useState<BankRequisites | null>(null);
  const [rows, setRows] = useState<BankInvoiceRow[]>([]);
  const [filter, setFilter] = useState<"pending" | "" >("pending");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [payFor, setPayFor] = useState<{ id: string; date: string; note: string } | null>(null);

  const loadRows = (f = filter) => fetchBankInvoices(f || undefined).then(setRows).catch((e) => setMsg({ ok: false, text: e.message }));
  useEffect(() => {
    fetchBankRequisites().then(setReq).catch((e) => setMsg({ ok: false, text: e.message }));
    void loadRows();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (id: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(id);
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: ok });
      await loadRows();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(null);
    }
  };

  const ready = !!(req?.nameUk && req?.taxId && (req?.ibanUah || (req?.ibanEur && req?.swift)));
  const input = "pl1-input w-full";

  return (
    <div className="pl1-card p-5 md:p-6 space-y-4">
      <div>
        <div className="text-[11px] uppercase tracking-[0.18em] text-slate-400">Оплата по счёту (юрлица)</div>
        <p className="mt-1 text-sm text-slate-400 max-w-3xl">
          Клиент в «Тарифах» вводит реквизиты своей компании и получает счёт-оферту PDF на эти реквизиты. Деньги приходят на счёт ФОП —
          нажмите «Оплачено»: тариф включится на оплаченный срок, клиенту уйдёт письмо, акт появится у него в «Счетах».
          Счёт в EUR доступен, если заполнены IBAN EUR и SWIFT; украинские компании получают счёт в гривне.
          Компаниям из РФ и РБ счёт не выставляется.
        </p>
        <p className={`mt-1 text-sm ${ready ? "text-emerald-400" : "text-amber-400"}`}>
          {ready ? "Кнопка «Счёт для компании» у клиентов включена." : "Пока реквизиты не заполнены, клиенты кнопку «Счёт для компании» не видят."}
        </p>
      </div>

      {msg ? <div className={`text-sm ${msg.ok ? "text-emerald-400" : "text-rose-400"}`}>{msg.text}</div> : null}

      {req ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {FIELDS.map((f) => (
            <label key={f.key} className={`block ${f.wide ? "md:col-span-2 xl:col-span-3" : ""}`}>
              <span className="mb-1 block text-xs text-slate-400">{f.label}</span>
              {f.area ? (
                <textarea className={input} rows={3} value={req[f.key] || ""} placeholder={f.ph} onChange={(e) => setReq({ ...req, [f.key]: e.target.value })} />
              ) : (
                <input className={input} value={req[f.key] || ""} placeholder={f.ph} onChange={(e) => setReq({ ...req, [f.key]: e.target.value })} />
              )}
            </label>
          ))}
          <div className="md:col-span-2 xl:col-span-3">
            <button
              className="pl1-btn-primary"
              disabled={busy === "req"}
              onClick={() => void run("req", async () => setReq(await saveBankRequisites(req)), "Реквизиты сохранены. Они попадут в новые счета; уже выставленные не меняются.")}
            >
              Сохранить реквизиты
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex items-center gap-2 pt-2">
        <div className="text-sm font-semibold text-slate-200">Счета юрлиц</div>
        <select
          className="pl1-input w-auto"
          value={filter}
          onChange={(e) => {
            const f = e.target.value as "pending" | "";
            setFilter(f);
            void loadRows(f);
          }}
        >
          <option value="pending">Ждут оплаты</option>
          <option value="">Все</option>
        </select>
      </div>

      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-slate-800/80 align-top">
                  <td className="py-2 pr-3 font-mono text-slate-400">{no(r.number)}</td>
                  <td className="py-2 pr-3 text-slate-200">
                    <div>{r.tenantName}</div>
                    <div className="text-xs text-slate-500">
                      {r.buyer?.name} · {r.buyer?.country}{r.buyer?.taxId ? ` · ${r.buyer.taxId}` : ""}{r.buyer?.vatId ? ` · VAT ${r.buyer.vatId}` : ""}
                    </div>
                  </td>
                  <td className="py-2 pr-3 text-slate-300">
                    {PLAN[r.plan] || r.plan} · {r.months} мес.
                    <div className="text-xs text-slate-500">выставлен {d(r.createdAt)}{r.status === "pending" ? ` · до ${d(r.dueAt)}` : ""}</div>
                  </td>
                  <td className="py-2 pr-3 text-right font-semibold text-slate-100 tabular-nums">{money(r.chargedMinor, r.currency)}</td>
                  <td className="py-2 pr-3 text-xs">
                    {r.status === "paid" ? (
                      <span className="text-emerald-400">оплачен {d(r.paidAt)} · период {d(r.periodFrom)}–{d(r.periodTo)}{r.paymentNote ? ` · ${r.paymentNote}` : ""}</span>
                    ) : r.status === "cancelled" ? (
                      <span className="text-slate-500">отменён</span>
                    ) : (
                      <span className="text-amber-400">ждёт оплаты{r.graceUntil ? ` · доступ открыт до ${d(r.graceUntil)}` : ""}</span>
                    )}
                  </td>
                  <td className="py-2 text-right">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <button className="pl1-btn-outline" onClick={() => void downloadBankInvoiceAdmin(r.id, "invoice", `Lumiva-invoice-${no(r.number)}.pdf`).catch((e) => setMsg({ ok: false, text: e.message }))}>
                        Счёт
                      </button>
                      {r.status === "paid" ? (
                        <button className="pl1-btn-outline" onClick={() => void downloadBankInvoiceAdmin(r.id, "act", `Lumiva-act-A-${String(r.number).padStart(5, "0")}.pdf`).catch((e) => setMsg({ ok: false, text: e.message }))}>
                          Акт
                        </button>
                      ) : null}
                      {r.status === "pending" ? (
                        <>
                          <button className="pl1-btn-primary" disabled={!!busy} onClick={() => setPayFor({ id: r.id, date: new Date().toISOString().slice(0, 10), note: "" })}>
                            Оплачено
                          </button>
                          <button
                            className="pl1-btn-outline"
                            disabled={!!busy}
                            title="Открыть доступ до поступления денег"
                            onClick={() => {
                              const v = window.prompt("На сколько дней открыть доступ до оплаты? (1–14)", "5");
                              if (v) void run(r.id, () => graceBankInvoice(r.id, Number(v)), `Доступ открыт на ${v} дн. После оплаты срок посчитается с сегодняшнего дня — дни отсрочки не дарятся.`);
                            }}
                          >
                            Отсрочка
                          </button>
                          <button
                            className="pl1-btn-ghost"
                            disabled={!!busy}
                            onClick={() => {
                              if (window.confirm(`Отменить счёт ${no(r.number)}?${r.graceUntil ? " Отсрочка по нему тоже снимется." : ""}`)) void run(r.id, () => cancelBankInvoiceAdmin(r.id), "Счёт отменён");
                            }}
                          >
                            Отменить
                          </button>
                        </>
                      ) : null}
                    </div>
                    {payFor?.id === r.id ? (
                      <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
                        <input type="date" className="pl1-input w-auto" value={payFor.date} onChange={(e) => setPayFor({ ...payFor, date: e.target.value })} />
                        <input className="pl1-input w-56" placeholder="Комментарий (номер платёжки…)" value={payFor.note} onChange={(e) => setPayFor({ ...payFor, note: e.target.value })} />
                        <button
                          className="pl1-btn-primary"
                          disabled={!!busy}
                          onClick={() =>
                            void run(r.id, () => markBankInvoicePaid(r.id, { paidAt: payFor.date, note: payFor.note }), `${no(r.number)}: оплата проведена, тариф включён`).then(() => setPayFor(null))
                          }
                        >
                          Подтвердить оплату {money(r.chargedMinor, r.currency)}
                        </button>
                        <button className="pl1-btn-ghost" onClick={() => setPayFor(null)}>Отмена</button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="text-sm text-slate-500">{filter === "pending" ? "Неоплаченных счетов нет." : "Счетов пока нет."}</div>
      )}
    </div>
  );
};

export default BankInvoicesPanel;
