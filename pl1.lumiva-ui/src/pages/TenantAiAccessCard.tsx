import React, { useEffect, useState } from "react";
import { fetchTenantAiAccess, setTenantAiAccess, type TenantAiAccess } from "../api/aiAccess";

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/**
 * pl1 → компания → «ИИ платформы»: отключить компании доступ к ИИ на ключе Lumiva.
 * Запросы на ключе платформы перестают уходить сразу (кэш ≤ 30 с), очереди компании встают на паузу.
 * Свой ключ клиента (Интеграции → OpenAI / LLM) продолжает работать.
 */
const TenantAiAccessCard: React.FC<{ tenantId: string }> = ({ tenantId }) => {
  const [data, setData] = useState<TenantAiAccess | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reason, setReason] = useState("");

  useEffect(() => {
    let alive = true;
    fetchTenantAiAccess(tenantId)
      .then((d) => {
        if (!alive) return;
        setData(d);
        setReason(d.reason || "");
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [tenantId]);

  const toggle = async () => {
    if (!data) return;
    const next = !data.disabled;
    if (next && !window.confirm("Отключить компании ИИ платформы? Все запросы на ключе Lumiva перестанут уходить, очереди встанут на паузу.")) return;
    setSaving(true);
    setError(null);
    try {
      setData(await setTenantAiAccess(tenantId, next, next ? reason.trim() || null : null));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pl1-card p-5 md:p-6 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="text-[11px] uppercase tracking-[0.18em] text-slate-400">ИИ платформы</div>
        {data ? (
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
              data.disabled ? "bg-rose-950/60 text-rose-300 border-rose-800/70" : "bg-emerald-950/60 text-emerald-300 border-emerald-800/70"
            }`}
          >
            {data.disabled ? "отключён" : "включён"}
          </span>
        ) : null}
      </div>
      {error ? <div className="text-xs text-rose-300">{error}</div> : null}
      {!data ? (
        <div className="text-xs text-slate-500">Загружаем…</div>
      ) : (
        <>
          <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-4 space-y-1">
            <div className="text-xs text-slate-500 uppercase tracking-[0.12em]">Расход на ключе Lumiva в этом месяце</div>
            <div className="text-sm text-slate-200 font-semibold">
              {money(data.monthCents)} · {data.monthCalls} запросов
            </div>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            {data.disabled
              ? "Запросы этой компании на ключе Lumiva не уходят: чат, ИИ-сотрудники, ИИ-отделы, разбор отзывов и остальное стоят. Свой ключ клиента (Интеграции → OpenAI / LLM) работает."
              : "Отключите, чтобы компания не тратила ключ Lumiva (например, большая очередь разбора отзывов). Свой ключ клиента продолжит работать."}
          </p>
          {!data.disabled ? (
            <input
              className="pl1-input w-full"
              placeholder="Причина (видна только в pl1)"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
            />
          ) : data.reason ? (
            <div className="text-xs text-slate-300">Причина: {data.reason}</div>
          ) : null}
          {data.updatedAt ? (
            <div className="text-[11px] text-slate-500">
              Изменено {new Date(data.updatedAt).toLocaleString("ru-RU")}
              {data.updatedBy ? ` · ${data.updatedBy}` : ""}
            </div>
          ) : null}
          <button
            type="button"
            className={`px-4 py-[9px] text-sm w-full rounded-xl font-semibold transition ${
              data.disabled ? "pl1-btn-outline" : "border border-rose-700 bg-rose-900/40 text-rose-100 hover:bg-rose-800/60"
            }`}
            disabled={saving}
            onClick={() => void toggle()}
          >
            {saving ? "Сохраняем…" : data.disabled ? "Включить ИИ платформы" : "Отключить ИИ платформы"}
          </button>
        </>
      )}
    </div>
  );
};

export default TenantAiAccessCard;
