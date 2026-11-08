import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BlurModal } from './BlurModal';
import { IntegrationBrandIcon } from '../../pages/automations/IntegrationBrandIcon';
import { OpenAiConnectModal } from './OpenAiConnectModal';
import { aiKeysApi, type AiKeyTotals, type AiKeyUsage } from '../../api/aiKeys';

type Props = { open: boolean; onClose: () => void; onChanged?: () => void };

/** USD × 1e6 → «$0.42» (мелочь — с 4 знаками, чтобы не показывать $0.00 при реальном расходе). */
function fmtUsd(micros: number): string {
  const usd = micros / 1_000_000;
  if (usd === 0) return '$0';
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
const fmtTok = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

const SOURCES = ['chat', 'employee', 'office', 'helper', 'other'] as const;

/**
 * Интеграции → «Ключи и расход»: несколько своих ключей Claude / ChatGPT, какой из них основной
 * (чат и помощники), где каждый используется и сколько по нему потрачено.
 */
export const AiKeysModal: React.FC<Props> = ({ open, onClose, onChanged }) => {
  const { t } = useTranslation();
  const [keys, setKeys] = useState<AiKeyUsage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(() => {
    setError(null);
    aiKeysApi
      .list()
      .then((r) => setKeys(r.keys))
      .catch((e) => {
        setKeys([]);
        setError(e instanceof Error ? e.message : String(e));
      });
  }, []);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const makeDefault = async (id: string) => {
    setBusy(id);
    try {
      const r = await aiKeysApi.setDefault(id);
      setKeys(r.keys);
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const monthTotal = (keys ?? []).reduce((s, k) => s + k.month.micros, 0);

  const Stat = ({ label, v }: { label: string; v: AiKeyTotals }) => (
    <div className="min-w-0 rounded-xl border border-[#e7e7e7] bg-[#fafafa] px-3 py-2">
      <div className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#888]">{label}</div>
      <div className="mt-0.5 text-[15px] font-semibold text-[#222]">{fmtUsd(v.micros)}</div>
      <div className="text-[10.5px] text-[#888]">
        {t('crm.integrationsHub.aiKeys.tokens', { inp: fmtTok(v.promptTokens), out: fmtTok(v.completionTokens) })} · {t('crm.integrationsHub.aiKeys.calls', { count: v.calls })}
      </div>
    </div>
  );

  return (
    <>
      <BlurModal open={open && !adding} onClose={onClose} size="lg">
        <div className="flex max-h-[min(88vh,860px)] w-full flex-col overflow-y-auto overscroll-contain bg-white p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <IntegrationBrandIcon catalogId="openai" label="AI" size={36} />
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-[#222]">{t('crm.integrationsHub.aiKeys.title')}</h2>
                <p className="text-xs text-[#888]">{t('crm.integrationsHub.aiKeys.subtitle')}</p>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <button type="button" onClick={() => setAdding(true)} className="rounded-lg bg-[#222] px-3 py-1.5 text-[12px] font-medium text-white transition hover:bg-black">
                + {t('crm.integrationsHub.aiKeys.add')}
              </button>
              <button type="button" onClick={onClose} className="rounded-lg border border-[#e7e7e7] bg-white px-3 py-1.5 text-[12px] font-medium text-[#222] transition hover:border-[#222]">
                {t('crm.integrationsHub.aiKeys.close')}
              </button>
            </div>
          </div>

          {error ? <div className="mb-3 rounded-xl border border-[#f0c8cf] bg-[#fbecef] px-3 py-2 text-[12px] text-[#9a1f31]">{error}</div> : null}

          {keys === null ? (
            <div className="py-8 text-center text-[12px] text-[#888]">{t('crm.integrationsHub.aiKeys.loading')}</div>
          ) : keys.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#d9d9d9] px-4 py-8 text-center text-[12px] text-[#555]">{t('crm.integrationsHub.aiKeys.empty')}</div>
          ) : (
            <>
              <div className="mb-3 text-[12px] text-[#555]">
                {t('crm.integrationsHub.aiKeys.monthTotal', { v: fmtUsd(monthTotal), n: keys.length })}
              </div>
              <div className="space-y-3">
                {keys.map((k) => {
                  const srcMax = Math.max(1, ...k.bySource.map((s) => s.micros || s.calls));
                  return (
                    <div key={k.id} className={`rounded-2xl border bg-white p-4 ${k.isDefault ? 'border-[#222]' : 'border-[#e7e7e7]'}`}>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-[13.5px] font-semibold text-[#222]">
                            {k.label}
                            {k.isDefault ? <span className="rounded-md border border-[#222] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em]">{t('crm.integrationsHub.aiKeys.default')}</span> : null}
                            {!k.isEnabled ? <span className="rounded-md border border-[#e7e7e7] bg-[#fafafa] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] text-[#888]">{t('crm.integrationsHub.aiKeys.disabled')}</span> : null}
                          </div>
                          <div className="mt-0.5 text-[11.5px] text-[#888]">
                            {k.provider === 'anthropic' ? 'Claude (Anthropic)' : 'ChatGPT (OpenAI)'} · …{k.keyTail}
                            {k.model ? ` · ${k.model}` : ''}
                            {k.lastUsedAt ? ` · ${t('crm.integrationsHub.aiKeys.lastUsed', { date: new Date(k.lastUsedAt).toLocaleString() })}` : ` · ${t('crm.integrationsHub.aiKeys.neverUsed')}`}
                          </div>
                        </div>
                        {!k.isDefault && k.isEnabled ? (
                          <button
                            type="button"
                            disabled={busy === k.id}
                            onClick={() => void makeDefault(k.id)}
                            className="shrink-0 rounded-lg border border-[#e7e7e7] bg-white px-3 py-1.5 text-[12px] font-medium text-[#222] transition hover:border-[#222] disabled:opacity-50"
                          >
                            {t('crm.integrationsHub.aiKeys.makeDefault')}
                          </button>
                        ) : null}
                      </div>

                      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <Stat label={t('crm.integrationsHub.aiKeys.month')} v={k.month} />
                        <Stat label={t('crm.integrationsHub.aiKeys.prevMonth')} v={k.prevMonth} />
                        <Stat label={t('crm.integrationsHub.aiKeys.allTime')} v={k.total} />
                      </div>

                      {k.bySource.length ? (
                        <div className="mt-3">
                          <div className="mb-1 font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#888]">{t('crm.integrationsHub.aiKeys.whereMonth')}</div>
                          <div className="space-y-1">
                            {k.bySource
                              .slice()
                              .sort((a, b) => SOURCES.indexOf(a.key as any) - SOURCES.indexOf(b.key as any))
                              .map((s) => (
                                <div key={s.key} className="flex items-center gap-2 text-[11.5px] text-[#555]">
                                  <span className="w-28 shrink-0 truncate">{t(`crm.integrationsHub.aiKeys.source.${(SOURCES as readonly string[]).includes(s.key) ? s.key : 'other'}`)}</span>
                                  <span className="h-1.5 min-w-0 flex-1 rounded-full bg-[#f0f0f0]">
                                    <span className="block h-full rounded-full bg-[#222]" style={{ width: `${Math.max(2, ((s.micros || s.calls) / srcMax) * 100)}%` }} />
                                  </span>
                                  <span className="w-16 shrink-0 text-right tabular-nums text-[#222]">{fmtUsd(s.micros)}</span>
                                  <span className="hidden w-24 shrink-0 whitespace-nowrap text-right tabular-nums text-[#888] sm:block">{t('crm.integrationsHub.aiKeys.calls', { count: s.calls })}</span>
                                </div>
                              ))}
                          </div>
                        </div>
                      ) : null}

                      {k.byDepartment.length ? (
                        <div className="mt-2 text-[11.5px] text-[#555]">
                          <span className="text-[#888]">{t('crm.integrationsHub.aiKeys.byDepartment')}: </span>
                          {k.byDepartment.map((d) => `${d.name} ${fmtUsd(d.micros)}`).join(' · ')}
                        </div>
                      ) : null}

                      {k.usedBy.employees.length || k.usedBy.departmentAgents.length ? (
                        <div className="mt-2 text-[11.5px] text-[#555]">
                          <span className="text-[#888]">{t('crm.integrationsHub.aiKeys.usedBy')}: </span>
                          {[...k.usedBy.employees, ...k.usedBy.departmentAgents].join(', ')}
                        </div>
                      ) : null}

                      {!k.priceKnown || k.byModel.some((m) => !m.priceKnown) ? (
                        <div className="mt-2 text-[11px] text-[#7a4a09]">{t('crm.integrationsHub.aiKeys.priceUnknown')}</div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              <p className="mt-4 text-[11px] leading-relaxed text-[#888]">{t('crm.integrationsHub.aiKeys.footnote')}</p>
            </>
          )}
        </div>
      </BlurModal>
      <OpenAiConnectModal
        open={adding}
        onClose={() => setAdding(false)}
        onCreated={() => {
          load();
          onChanged?.();
        }}
      />
    </>
  );
};
