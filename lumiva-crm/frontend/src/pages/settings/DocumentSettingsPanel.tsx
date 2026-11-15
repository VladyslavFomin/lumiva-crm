/**
 * Настройки → «Настройка CRM» → Документы: формат номера договора/КП ({CONTRACT_NO}), следующий номер,
 * ежегодный сброс, налог и срок действия КП по умолчанию. Менять — владелец или право «Менять настройки компании».
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAlertModal } from '../../contexts/AlertModalContext';
import { fetchEsignDocumentSettings, saveEsignDocumentSettings, type EsignDocumentSettings } from '../../api/esign';
import { Switch } from './CrmDictionariesPanels';

const TOKENS = ['{N}', '{YYYY}', '{YY}', '{MM}'] as const;

function formatPreview(format: string, pad: number, seq: number, at = new Date()): string {
  const n = String(Math.max(1, seq || 1)).padStart(Math.max(1, Math.min(10, pad || 1)), '0');
  const yyyy = String(at.getFullYear());
  return (format || '{N}')
    .replace(/\{YYYY\}/g, yyyy)
    .replace(/\{YY\}/g, yyyy.slice(-2))
    .replace(/\{MM\}/g, String(at.getMonth() + 1).padStart(2, '0'))
    .replace(/\{N\}/g, n);
}

type Form = { numberFormat: string; padDigits: number; resetYearly: boolean; nextNumber: string; defaultTaxPercent: string; quoteValidDays: string; totalRounding: string };
const toForm = (s: EsignDocumentSettings): Form => ({
  numberFormat: s.numberFormat,
  padDigits: s.padDigits,
  resetYearly: s.resetYearly,
  nextNumber: String(s.nextNumber),
  defaultTaxPercent: s.defaultTaxPercent != null ? String(s.defaultTaxPercent) : '',
  quoteValidDays: s.quoteValidDays != null ? String(s.quoteValidDays) : '',
  totalRounding: s.totalRounding || '',
});

export const DocumentSettingsPanel: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.settings.docs.${key}`, o) as string;
  const { showAlert } = useAlertModal();
  const [saved, setSaved] = useState<EsignDocumentSettings | null>(null);
  const [f, setF] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchEsignDocumentSettings()
      .then((s) => {
        setSaved(s);
        setF(toForm(s));
      })
      .catch((e) => showAlert(e?.message || k('loadError'), { variant: 'error' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dirty = useMemo(() => !!f && !!saved && JSON.stringify(f) !== JSON.stringify(toForm(saved)), [f, saved]);
  if (!f || !saved) return <div className="cs-loading">…</div>;

  const preview = formatPreview(f.numberFormat, f.padDigits, Number(f.nextNumber) || saved.nextNumber);
  const formatOk = f.numberFormat.includes('{N}');
  const lowering = Number(f.nextNumber) < saved.nextNumber && f.numberFormat === saved.numberFormat;

  const save = async () => {
    setBusy(true);
    try {
      const patch: Record<string, unknown> = {};
      const was = toForm(saved);
      (Object.keys(f) as Array<keyof Form>).forEach((key) => {
        if (f[key] !== was[key]) patch[key] = f[key] === '' ? null : f[key];
      });
      const next = await saveEsignDocumentSettings(patch as any);
      setSaved(next);
      setF(toForm(next));
      showAlert(k('saved'), { variant: 'success' });
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cs-dict ds-panel">
      <p className="cs-stages-hint">{k('hint')}</p>

      <div className="ds-card">
        <div className="ds-card-hd">{k('numberTitle')}</div>
        <div className="ds-grid">
          <label className="pt-f pt-wide">
            <span>{k('format')}</span>
            <input
              className="cs-stage-name"
              value={f.numberFormat}
              maxLength={64}
              disabled={!canEdit}
              onChange={(e) => setF({ ...f, numberFormat: e.target.value })}
            />
            <span className="ds-tokens">
              {TOKENS.map((tk) => (
                <button key={tk} type="button" className="ds-token" disabled={!canEdit} onClick={() => setF({ ...f, numberFormat: f.numberFormat + tk })} title={k(`token.${tk.slice(1, -1)}`)}>
                  {tk}
                </button>
              ))}
              <small>{k('tokensHint')}</small>
            </span>
            {!formatOk ? <small className="ds-err">{k('needN')}</small> : null}
          </label>
          <label className="pt-f">
            <span>{k('padDigits')}</span>
            <select className="cs-stage-out" value={f.padDigits} disabled={!canEdit} onChange={(e) => setF({ ...f, padDigits: Number(e.target.value) })}>
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n} — {String(7).padStart(n, '0')}
                </option>
              ))}
            </select>
          </label>
          <label className="pt-f">
            <span>{k('nextNumber')}</span>
            <input
              className="cs-stage-name"
              type="number"
              min={1}
              value={f.nextNumber}
              disabled={!canEdit}
              onChange={(e) => setF({ ...f, nextNumber: e.target.value })}
            />
            {lowering ? <small className="ds-err">{k('lowering', { n: saved.nextNumber })}</small> : null}
          </label>
          <div className="pt-f">
            <span>{k('preview')}</span>
            <b className="ds-preview">{preview}</b>
          </div>
          <div className="pt-f pt-wide">
            <span className="ds-switch">
              <Switch on={f.resetYearly} disabled={!canEdit} onChange={(v) => setF({ ...f, resetYearly: v })} label={k('resetYearly')} />
              <b>{k('resetYearly')}</b>
            </span>
            <small className="ds-sub">{k('resetYearlyHint')}</small>
          </div>
        </div>
      </div>

      <div className="ds-card">
        <div className="ds-card-hd">{k('quoteTitle')}</div>
        <div className="ds-grid">
          <label className="pt-f">
            <span>{k('tax')}</span>
            <input
              className="cs-stage-name"
              inputMode="decimal"
              placeholder="—"
              value={f.defaultTaxPercent}
              disabled={!canEdit}
              onChange={(e) => setF({ ...f, defaultTaxPercent: e.target.value })}
            />
          </label>
          <label className="pt-f">
            <span>{k('validDays')}</span>
            <input
              className="cs-stage-name"
              type="number"
              min={1}
              max={365}
              placeholder="—"
              value={f.quoteValidDays}
              disabled={!canEdit}
              onChange={(e) => setF({ ...f, quoteValidDays: e.target.value })}
            />
          </label>
          <label className="pt-f">
            <span>{k('rounding')}</span>
            <select className="cs-stage-out" value={f.totalRounding} disabled={!canEdit} onChange={(e) => setF({ ...f, totalRounding: e.target.value })}>
              <option value="">{k('roundingCents')}</option>
              <option value="whole">{k('roundingWhole')}</option>
            </select>
          </label>
          <small className="ds-sub pt-wide">{k('quoteHint')}</small>
        </div>
      </div>

      {canEdit ? (
        <div className="pt-actions">
          <button type="button" className="btn-secondary" disabled={!dirty || busy} onClick={() => setF(toForm(saved))}>
            {t('crm.common.cancel')}
          </button>
          <button type="button" className="btn-primary" disabled={!dirty || busy || !formatOk || lowering} onClick={() => void save()}>
            {busy ? '…' : t('crm.common.save')}
          </button>
        </div>
      ) : null}
    </div>
  );
};

/**
 * Настройка CRM → Деньги → Налог и округление: те же значения, что в «Документах» (одна запись —
 * одно место хранения, тот же API). Сохраняется сразу.
 */
export const MoneyTaxPanel: React.FC<{ canEdit: boolean; esignEnabled: boolean }> = ({ canEdit, esignEnabled }) => {
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.settings.docs.${key}`, o) as string;
  const { showAlert } = useAlertModal();
  const [s, setS] = useState<EsignDocumentSettings | null>(null);
  const [tax, setTax] = useState('');
  useEffect(() => {
    fetchEsignDocumentSettings()
      .then((x) => {
        setS(x);
        setTax(x.defaultTaxPercent != null ? String(x.defaultTaxPercent) : '');
      })
      .catch((e) => showAlert(e?.message || k('loadError'), { variant: 'error' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!s) return <div className="cs-loading">…</div>;
  const save = async (patch: Partial<EsignDocumentSettings> | Record<string, unknown>) => {
    try {
      const next = await saveEsignDocumentSettings(patch as any);
      setS(next);
      setTax(next.defaultTaxPercent != null ? String(next.defaultTaxPercent) : '');
    } catch (e: any) {
      showAlert(e?.message || k('saveError'), { variant: 'error' });
      setTax(s.defaultTaxPercent != null ? String(s.defaultTaxPercent) : '');
    }
  };
  return (
    <div className="cs-dict">
      <p className="cs-stages-hint">{esignEnabled ? k('moneyHint') : k('moneyHintNoEsign')}</p>
      <div className="ds-card">
        <div className="ds-grid">
          <label className="pt-f">
            <span>{k('tax')}</span>
            <input
              className="cs-stage-name"
              inputMode="decimal"
              placeholder="—"
              value={tax}
              disabled={!canEdit}
              onChange={(e) => setTax(e.target.value)}
              onBlur={() => {
                const was = s.defaultTaxPercent != null ? String(s.defaultTaxPercent) : '';
                if (tax.trim() !== was) void save({ defaultTaxPercent: tax.trim() === '' ? null : tax.trim() });
              }}
            />
          </label>
          <label className="pt-f">
            <span>{k('rounding')}</span>
            <select className="cs-stage-out" value={s.totalRounding || ''} disabled={!canEdit} onChange={(e) => void save({ totalRounding: e.target.value || null })}>
              <option value="">{k('roundingCents')}</option>
              <option value="whole">{k('roundingWhole')}</option>
            </select>
          </label>
        </div>
      </div>
    </div>
  );
};
