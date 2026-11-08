import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MainLayout } from '../../../layout/MainLayout';
import { PageHelpButton } from '../../../components/help/PageHelpButton';
import { useAlertModal } from '../../../contexts/AlertModalContext';
import { DateInput } from '../../../components/ui/DateInput';
import { DateRangePicker, toIsoDate, type DateRangePreset } from '../../../components/ui/DateRangePicker';
import { HotelsSubnav } from '../HotelsSubnav';
import { Ic, HTL_ICON } from '../HotelIcons';
import { hotelErrorText } from '../ReservationLifecycle';
import { fmtDate } from '../partners/partnerUtils';
import { fetchHotels, type Hotel } from '../../../api/hotels';
import { api } from '../../../api/client';
import {
  STOCK_CATEGORIES,
  STOCK_UNITS,
  WAREHOUSE_KINDS,
  WRITEOFF_REASONS,
  cancelDoc,
  countSheet,
  fetchAiCost,
  fetchBalances,
  fetchDocs,
  fetchFoodCost,
  fetchMoves,
  fetchOrders,
  fetchRecipes,
  fetchStockItems,
  fetchStockSettings,
  fetchStockSummary,
  fetchSuppliers,
  fetchWarehouses,
  orderAction,
  postDoc,
  receiveOrder,
  rejectOrder,
  saveDoc,
  saveOrder,
  saveRecipe,
  saveStockItem,
  saveStockSettings,
  saveSupplier,
  saveWarehouse,
  setMinQty,
  type AiCostReport,
  type FoodCostReport,
  type PurchaseOrder,
  type RecipeRow,
  type StockBalance,
  type StockDoc,
  type StockItem,
  type StockMove,
  type StockSettings,
  type StockSummary,
  type StockSupplier,
  type Warehouse,
} from '../../../api/hotelStock';
import '../hotels-design.css';
import '../tour-operators/tour-operators.css';
import './stock.css';

type Tab = 'balances' | 'orders' | 'docs' | 'recipes' | 'reports' | 'catalog';
const TABS: Tab[] = ['balances', 'orders', 'docs', 'recipes', 'reports', 'catalog'];

const useK = () => {
  const { t, i18n } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.hotels.stock.${key}`, o);
  const lang = i18n.language?.startsWith('tr') ? 'tr-TR' : i18n.language?.startsWith('en') ? 'en-US' : 'ru-RU';
  const n = (v: number | null | undefined, d = 2) => (v === null || v === undefined ? '—' : v.toLocaleString(lang, { minimumFractionDigits: 0, maximumFractionDigits: d }));
  const money = (v: number | null | undefined, cur = 'EUR') => (v === null || v === undefined ? '—' : `${v.toLocaleString(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`);
  return { t, k, lang, n, money };
};

/** Общие справочники страницы — грузятся один раз, вкладки берут отсюда */
interface Refs {
  hotels: Hotel[];
  items: StockItem[];
  warehouses: Warehouse[];
  suppliers: StockSupplier[];
  outlets: Array<{ id: string; name: string; hotelId: string }>;
  settings: StockSettings | null;
  reload: () => void;
}

const Dialog: React.FC<{ title: string; onClose: () => void; foot: React.ReactNode; children: React.ReactNode; wide?: boolean }> = ({ title, onClose, foot, children, wide }) => {
  const { t } = useTranslation();
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [onClose]);
  return createPortal(
    <div className="px-scope">
      <div className="lv-backdrop bk-modal-back" onClick={onClose} />
      <div className={`bk-modal${wide ? ' to-wide' : ' narrow'}`} role="dialog" aria-modal="true">
        <div className="bk-modal-head">
          <h3>{title}</h3>
          <button type="button" onClick={onClose} aria-label={t('crm.hotels.common.cancel')}><Ic d={HTL_ICON.x} size={16} /></button>
        </div>
        <div className="bk-modal-body">{children}</div>
        <div className="bk-modal-foot">{foot}</div>
      </div>
    </div>,
    document.body,
  );
};

const useRun = () => {
  const { t, k } = useK();
  const { showAlert } = useAlertModal();
  const [busy, setBusy] = useState(false);
  const run = async <T,>(p: () => Promise<T>, ok?: string): Promise<T | null> => {
    setBusy(true);
    try {
      const r = await p();
      if (ok) showAlert(ok, { variant: 'success' });
      return r;
    } catch (e) {
      showAlert(hotelErrorText(t, e, k('error')), { variant: 'error' });
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
};

/** Склад и закупки F&B: остатки, заказы поставщикам, перемещения / списания / инвентаризация, рецептуры, отчёты */
export const HotelStockPage: React.FC = () => {
  const { k, money } = useK();
  const [sp, setSp] = useSearchParams();
  const tab = (TABS.includes(sp.get('tab') as Tab) ? sp.get('tab') : 'balances') as Tab;
  const [refs, setRefs] = useState<Omit<Refs, 'reload'> | null>(null);
  const [summary, setSummary] = useState<StockSummary | null>(null);
  const [newOrder, setNewOrder] = useState(false);
  const [version, setVersion] = useState(0);
  const load = useCallback(() => {
    void Promise.all([
      fetchHotels(),
      fetchStockItems(),
      fetchWarehouses(),
      fetchSuppliers(),
      fetchStockSettings(),
      fetchStockSummary(),
    ]).then(async ([hotels, items, warehouses, suppliers, settings, sum]) => {
      const outlets = (await Promise.all(hotels.map((h) => api.get<{ outlets: Array<{ id: string; name: string }> }>('/hotels/pos/outlets', { params: { hotelId: h.id } }).then((r) => r.outlets.map((o) => ({ ...o, hotelId: h.id }))).catch(() => [])))).flat();
      setRefs({ hotels, items, warehouses, suppliers, outlets, settings });
      setSummary(sum);
    }).catch(() => setRefs({ hotels: [], items: [], warehouses: [], suppliers: [], outlets: [], settings: null }));
  }, []);
  useEffect(() => { load(); }, [load, version]);
  const reload = () => setVersion((v) => v + 1);
  const R: Refs | null = refs ? { ...refs, reload } : null;
  const totalValue = (summary?.warehouses || []).reduce((s, w) => s + w.value, 0);
  const lowCount = (summary?.warehouses || []).reduce((s, w) => s + w.low, 0);
  const currency = refs?.warehouses[0]?.currency || 'EUR';

  return (
    <MainLayout>
      <PageHelpButton topic="hotels" />
      <div className="px-scope">
        <HotelsSubnav active="stock" />
        <div className="htl-hero">
          <div>
            <div className="kicker"><span className="dot" />{k('kicker')}</div>
            <h1>{k('title')}</h1>
            <p className="sub">{k('subtitle')}</p>
          </div>
          <div className="htl-hero-r">
            <button type="button" className="btn btn-primary" disabled={!refs?.warehouses.length} onClick={() => setNewOrder(true)}><Ic d={HTL_ICON.plus} size={13} />{k('newOrder')}</button>
          </div>
        </div>
        {refs && (
          <div className="htl-kpis">
            <div className="htl-kpi"><div className="l">{k('kpi.value')}</div><div className="v">{money(totalValue, currency)}</div><div className="d">{k('kpi.valueHint', { count: refs.warehouses.filter((w) => w.active).length })}</div></div>
            <div className="htl-kpi"><div className="l">{k('kpi.low')}</div><div className="v">{lowCount}</div><div className="d">{k('kpi.lowHint')}</div></div>
            <div className="htl-kpi"><div className="l">{k('kpi.pending')}</div><div className="v">{summary?.pendingOrders ?? 0}</div><div className="d">{refs.settings?.approvalMode === 'manager' ? k('kpi.pendingManager') : k('kpi.pendingBuyer')}</div></div>
            <div className="htl-kpi"><div className="l">{k('kpi.items')}</div><div className="v">{refs.items.filter((i) => i.active).length}</div><div className="d">{k('kpi.itemsHint')}</div></div>
          </div>
        )}
        <div className="htl-toolbar">
          <div className="bk-savedviews" style={{ flex: 'none' }}>
            {TABS.map((x) => <div key={x} className={`bk-sv-tab${tab === x ? ' active' : ''}`} onClick={() => setSp({ tab: x }, { replace: true })}>{k(`tab.${x}`)}</div>)}
          </div>
        </div>
        {!R ? (
          <div className="htl-rack-skel">{[0, 1].map((i) => <div key={i} />)}</div>
        ) : !R.warehouses.length && tab !== 'catalog' ? (
          <div className="htl-empty">
            <h4>{k('emptyTitle')}</h4>
            <p>{k('emptyText')}</p>
            <button type="button" className="btn btn-primary" onClick={() => setSp({ tab: 'catalog' })}>{k('emptyAction')}</button>
          </div>
        ) : tab === 'balances' ? <BalancesTab refs={R} />
          : tab === 'orders' ? <OrdersTab refs={R} version={version} />
          : tab === 'docs' ? <DocsTab refs={R} />
          : tab === 'recipes' ? <RecipesTab refs={R} />
          : tab === 'reports' ? <ReportsTab refs={R} />
          : <CatalogTab refs={R} />}
      </div>
      {newOrder && R && <OrderSheet refs={R} order={null} onClose={() => setNewOrder(false)} onSaved={() => { setNewOrder(false); setSp({ tab: 'orders' }); reload(); }} />}
    </MainLayout>
  );
};

const whName = (refs: Refs, id: string | null | undefined) => refs.warehouses.find((w) => w.id === id)?.name || '—';
const itemOf = (refs: Refs, id: string) => refs.items.find((i) => i.id === id);

/* ============================== Остатки ============================== */

const BalancesTab: React.FC<{ refs: Refs }> = ({ refs }) => {
  const { k, n, money, t } = useK();
  const [wh, setWh] = useState<string>('');
  const [low, setLow] = useState(false);
  const [rows, setRows] = useState<StockBalance[] | null>(null);
  const [journal, setJournal] = useState<StockBalance | null>(null);
  const { run } = useRun();
  const load = useCallback(() => { void fetchBalances({ warehouseId: wh || undefined, low }).then(setRows).catch(() => setRows([])); }, [wh, low]);
  useEffect(() => { setRows(null); load(); }, [load]);
  return (
    <>
      <div className="to-filters">
        <div className="to-chips">
          <button type="button" className={!wh ? 'on' : ''} onClick={() => setWh('')}>{k('allWarehouses')}</button>
          {refs.warehouses.filter((w) => w.active).map((w) => <button key={w.id} type="button" className={wh === w.id ? 'on' : ''} onClick={() => setWh(w.id)}>{w.name}</button>)}
        </div>
        <label className="rtp-check" style={{ marginLeft: 'auto' }}><input type="checkbox" checked={low} onChange={(e) => setLow(e.target.checked)} />{k('lowOnly')}</label>
      </div>
      {!rows ? <div className="htl-rack-skel">{[0, 1].map((i) => <div key={i} />)}</div> : !rows.length ? (
        <div className="htl-empty"><h4>{low ? k('noLow') : k('noBalances')}</h4><p>{k('noBalancesHint')}</p></div>
      ) : (
        <div className="bk-table-wrap">
          <table className="bk-table lv-stagger">
            <thead><tr><th>{k('col.item')}</th><th>{k('col.warehouse')}</th><th className="num">{k('col.qty')}</th><th className="num">{k('col.avgCost')}</th><th className="num">{k('col.value')}</th><th className="num">{k('col.min')}</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.low ? 'st-low' : ''}>
                  <td><b>{r.itemName}</b><div className="htl-sub">{t(`crm.hotels.stock.cat.${r.category}`)}{r.sku ? ` · ${r.sku}` : ''}</div></td>
                  <td>{r.warehouseName}</td>
                  <td className={`num mono${r.qty < 0 ? ' to-neg' : ''}`}>{n(r.qty, 3)} {k(`unit.${r.unit}`)}</td>
                  <td className="num mono">{money(r.avgCost, r.currency)}</td>
                  <td className="num mono">{money(r.value, r.currency)}</td>
                  <td className="num">
                    <input
                      className="st-min"
                      key={`${r.id}-${r.minQty}`}
                      defaultValue={r.minQty ?? ''}
                      inputMode="decimal"
                      placeholder="—"
                      onBlur={(e) => {
                        const v = e.target.value.trim().replace(',', '.');
                        if (v !== String(r.minQty ?? '')) void run(() => setMinQty({ warehouseId: r.warehouseId, itemId: r.itemId, minQty: v === '' ? null : v })).then(load);
                      }}
                    />
                  </td>
                  <td>{r.low && <span className="to-state s-needs_decision">{k('lowBadge')}</span>} <button type="button" className="btn btn-sm" onClick={() => setJournal(r)}>{k('journal')}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {journal && <JournalSheet balance={journal} onClose={() => setJournal(null)} />}
    </>
  );
};

const JournalSheet: React.FC<{ balance: StockBalance; onClose: () => void }> = ({ balance, onClose }) => {
  const { t, k, n, money, lang } = useK();
  const [rows, setRows] = useState<StockMove[] | null>(null);
  useEffect(() => { void fetchMoves({ warehouseId: balance.warehouseId, itemId: balance.itemId }).then((r) => setRows(r.rows)).catch(() => setRows([])); }, [balance]);
  return createPortal(
    <div className="px-scope">
      <div className="lv-backdrop htl-sheet-back" onClick={onClose} />
      <div className="lv-sheet-right htl-sheet" role="dialog" aria-modal="true">
        <div className="htl-sheet-head">
          <div><h3>{balance.itemName}</h3><div className="htl-sub" style={{ marginTop: 4 }}>{balance.warehouseName} · {n(balance.qty, 3)} {k(`unit.${balance.unit}`)} · {money(balance.avgCost, balance.currency)}</div></div>
          <button onClick={onClose} aria-label={t('crm.hotels.common.cancel')}><Ic d={HTL_ICON.x} size={16} /></button>
        </div>
        <div className="htl-sheet-body">
          {!rows ? <div className="htl-rack-skel small">{[0, 1, 2].map((i) => <div key={i} />)}</div> : !rows.length ? <div className="htl-hint">{k('noMoves')}</div> : (
            <div className="bk-table-wrap">
              <table className="bk-table">
                <thead><tr><th>{k('col.date')}</th><th>{k('col.move')}</th><th className="num">{k('col.qty')}</th><th className="num">{k('col.cost')}</th><th className="num">{k('col.after')}</th></tr></thead>
                <tbody>
                  {rows.map((m) => (
                    <tr key={m.id}>
                      <td className="mono">{fmtDate(m.businessDate, lang)}</td>
                      <td>{k(`move.${m.type}`)}{m.included ? <span className="htl-sub"> · AI</span> : null}{m.note && <div className="htl-sub">{m.note}</div>}</td>
                      <td className={`num mono${m.qty < 0 ? ' to-neg' : ''}`}>{m.qty > 0 ? '+' : ''}{n(m.qty, 3)}</td>
                      <td className="num mono">{n(m.unitCost, 4)}</td>
                      <td className="num mono">{n(m.balanceAfter, 3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};

/* ============================== Заказы поставщикам ============================== */

const ORDER_STATES = ['open', 'draft', 'pending', 'approved', 'partial', 'received', 'cancelled'] as const;

const OrdersTab: React.FC<{ refs: Refs; version: number }> = ({ refs, version }) => {
  const { k, money, lang } = useK();
  const { showPrompt, showConfirm } = useAlertModal();
  const [state, setState] = useState<(typeof ORDER_STATES)[number]>('open');
  const [rows, setRows] = useState<PurchaseOrder[] | null>(null);
  const [edit, setEdit] = useState<PurchaseOrder | null>(null);
  const [receive, setReceive] = useState<PurchaseOrder | null>(null);
  const { busy, run } = useRun();
  const load = useCallback(() => { void fetchOrders({ status: state === 'open' ? 'draft,pending,approved,partial' : state }).then(setRows).catch(() => setRows([])); }, [state]);
  useEffect(() => { setRows(null); load(); }, [load, version]);
  const act = async (o: PurchaseOrder, a: 'submit' | 'approve' | 'cancel' | 'reject') => {
    if (a === 'reject') {
      const why = await showPrompt({ title: k('reject'), label: k('rejectReason'), confirmLabel: k('reject') });
      if (!why?.trim()) return;
      await run(() => rejectOrder(o.id, why.trim()), k('rejected'));
    } else {
      if (a === 'cancel' && !(await showConfirm(k('cancelOrderConfirm', { n: o.number }), { title: k('cancelOrder'), confirmLabel: k('cancelOrder'), danger: true }))) return;
      await run(() => orderAction(o.id, a), k(`done.${a}`));
    }
    load();
    refs.reload();
  };
  return (
    <>
      <div className="to-filters">
        <div className="to-chips">{ORDER_STATES.map((s) => <button key={s} type="button" className={state === s ? 'on' : ''} onClick={() => setState(s)}>{k(`po.${s}`)}</button>)}</div>
        <span className="htl-sub" style={{ marginLeft: 'auto' }}>{refs.settings?.approvalMode === 'manager' ? k('approvalManager') : k('approvalBuyer')}</span>
      </div>
      {!rows ? <div className="htl-rack-skel">{[0, 1].map((i) => <div key={i} />)}</div> : !rows.length ? (
        <div className="htl-empty"><h4>{k('noOrders')}</h4><p>{k('noOrdersHint')}</p></div>
      ) : (
        <div className="bk-table-wrap">
          <table className="bk-table lv-stagger">
            <thead><tr><th>№</th><th>{k('col.date')}</th><th>{k('col.warehouse')}</th><th>{k('col.supplier')}</th><th className="num">{k('col.lines')}</th><th className="num">{k('col.total')}</th><th>{k('col.status')}</th><th /></tr></thead>
            <tbody>
              {rows.map((o) => {
                const got = o.lines.reduce((s, l) => s + Math.min(l.receivedQty, l.qty), 0), all = o.lines.reduce((s, l) => s + l.qty, 0);
                return (
                  <tr key={o.id}>
                    <td className="mono">{o.number}</td>
                    <td className="mono">{fmtDate(o.createdAt.slice(0, 10), lang)}{o.expectedDate && <div className="htl-sub">{k('expected', { date: fmtDate(o.expectedDate, lang) })}</div>}</td>
                    <td>{whName(refs, o.warehouseId)}</td>
                    <td>{refs.suppliers.find((s) => s.id === o.supplierId)?.name || '—'}</td>
                    <td className="num mono">{o.lines.length}{o.status === 'partial' && <div className="htl-sub">{k('receivedPct', { pct: Math.round((got / all) * 100) })}</div>}</td>
                    <td className="num mono">{money(Number(o.total), o.currency)}</td>
                    <td><span className={`to-state st-po-${o.status}`}>{k(`po.${o.status}`)}</span>{o.rejectReason && o.status === 'draft' && <div className="to-reasons"><span>{k('rejectedWhy', { reason: o.rejectReason })}</span></div>}</td>
                    <td className="st-actions">
                      {o.status === 'draft' && <><button type="button" className="btn btn-sm" onClick={() => setEdit(o)}>{k('edit')}</button><button type="button" className="btn btn-sm" disabled={busy} onClick={() => act(o, 'submit')}>{k('submit')}</button></>}
                      {o.status === 'pending' && <><button type="button" className="btn btn-sm" disabled={busy} onClick={() => act(o, 'approve')}>{k('approve')}</button><button type="button" className="btn btn-sm" disabled={busy} onClick={() => act(o, 'reject')}>{k('reject')}</button></>}
                      {(o.status === 'approved' || o.status === 'partial') && <button type="button" className="btn btn-sm" onClick={() => setReceive(o)}>{k('receive')}</button>}
                      {['draft', 'pending', 'approved'].includes(o.status) && <button type="button" className="btn-icon btn-icon-danger" aria-label={k('cancelOrder')} disabled={busy} onClick={() => act(o, 'cancel')}><Ic d={HTL_ICON.x} size={13} /></button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {edit && <OrderSheet refs={refs} order={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); refs.reload(); }} />}
      {receive && <ReceiveDialog refs={refs} order={receive} onClose={() => setReceive(null)} onDone={() => { setReceive(null); load(); refs.reload(); }} />}
    </>
  );
};

interface EditLine { itemId: string; qty: string; unitPrice: string; id?: string }

const LinesEditor: React.FC<{ refs: Refs; lines: EditLine[]; onChange: (l: EditLine[]) => void; price?: boolean; qtyLabel?: string }> = ({ refs, lines, onChange, price, qtyLabel }) => {
  const { k } = useK();
  const set = (i: number, patch: Partial<EditLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const used = new Set(lines.map((l) => l.itemId));
  return (
    <div className="st-lines">
      {lines.map((l, i) => {
        const it = itemOf(refs, l.itemId);
        return (
          <div key={i} className={`st-line${price ? '' : ' np'}`}>
            <select value={l.itemId} onChange={(e) => set(i, { itemId: e.target.value })}>
              <option value="">{k('pickItem')}</option>
              {refs.items.filter((x) => x.active && (x.id === l.itemId || !used.has(x.id))).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <label><input inputMode="decimal" value={l.qty} placeholder={qtyLabel || k('col.qty')} onChange={(e) => set(i, { qty: e.target.value })} /><span>{it ? k(`unit.${it.unit}`) : ''}</span></label>
            {price && <label><input inputMode="decimal" value={l.unitPrice} placeholder={k('col.price')} onChange={(e) => set(i, { unitPrice: e.target.value })} /><span>/{it ? k(`unit.${it.unit}`) : ''}</span></label>}
            <button type="button" className="btn-icon btn-icon-danger" aria-label={k('removeLine')} onClick={() => onChange(lines.filter((_, j) => j !== i))}><Ic d={HTL_ICON.x} size={13} /></button>
          </div>
        );
      })}
      <button type="button" className="btn btn-sm" onClick={() => onChange([...lines, { itemId: '', qty: '', unitPrice: '' }])}><Ic d={HTL_ICON.plus} size={12} />{k('addLine')}</button>
    </div>
  );
};

const toNum = (s: string) => Number(String(s).replace(',', '.'));

const OrderSheet: React.FC<{ refs: Refs; order: PurchaseOrder | null; onClose: () => void; onSaved: () => void }> = ({ refs, order, onClose, onSaved }) => {
  const { t, k, money } = useK();
  const { busy, run } = useRun();
  const [warehouseId, setWarehouseId] = useState(order?.warehouseId || refs.warehouses.find((w) => w.active)?.id || '');
  const [supplierId, setSupplierId] = useState(order?.supplierId || '');
  const [expectedDate, setExpectedDate] = useState(order?.expectedDate || '');
  const [note, setNote] = useState(order?.note || '');
  const [lines, setLines] = useState<EditLine[]>(order ? order.lines.map((l) => ({ id: l.id, itemId: l.itemId, qty: String(l.qty), unitPrice: String(l.unitPrice) })) : [{ itemId: '', qty: '', unitPrice: '' }]);
  const valid = !!warehouseId && lines.length > 0 && lines.every((l) => l.itemId && toNum(l.qty) > 0 && toNum(l.unitPrice || '0') >= 0);
  const total = lines.reduce((s, l) => s + (toNum(l.qty) || 0) * (toNum(l.unitPrice) || 0), 0);
  const cur = refs.warehouses.find((w) => w.id === warehouseId)?.currency || 'EUR';
  const save = async (submit: boolean) => {
    const dto = { warehouseId, supplierId: supplierId || null, expectedDate: expectedDate || null, note, lines: lines.map((l) => ({ id: l.id, itemId: l.itemId, qty: l.qty, unitPrice: l.unitPrice || '0' })) };
    const saved = await run(() => saveOrder(dto, order?.id));
    if (!saved) return;
    if (submit) await run(() => orderAction(saved.id, 'submit'), k('done.submit'));
    onSaved();
  };
  return createPortal(
    <div className="px-scope">
      <div className="lv-backdrop htl-sheet-back" onClick={onClose} />
      <div className="lv-sheet-right htl-sheet" role="dialog" aria-modal="true">
        <div className="htl-sheet-head">
          <div><h3>{order ? k('orderTitle', { n: order.number }) : k('newOrder')}</h3><div className="htl-sub" style={{ marginTop: 4 }}>{refs.settings?.approvalMode === 'manager' ? k('approvalManager') : k('approvalBuyer')}</div></div>
          <button onClick={onClose} aria-label={t('crm.hotels.common.cancel')}><Ic d={HTL_ICON.x} size={16} /></button>
        </div>
        <div className="htl-sheet-body">
          <div className="htl-form" style={{ gridTemplateColumns: 'repeat(2, minmax(0,1fr))' }}>
            <div className="htl-f"><label>{k('col.warehouse')} *</label>
              <select value={warehouseId} disabled={!!order} onChange={(e) => setWarehouseId(e.target.value)}>{refs.warehouses.filter((w) => w.active).map((w) => <option key={w.id} value={w.id}>{w.name} · {w.currency}</option>)}</select>
            </div>
            <div className="htl-f"><label>{k('col.supplier')}</label>
              <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}><option value="">—</option>{refs.suppliers.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            </div>
            <div className="htl-f"><label>{k('expectedLbl')}</label><DateInput value={expectedDate} onChange={(v) => setExpectedDate(v || '')} /></div>
            <div className="htl-f"><label>{k('note')}</label><input value={note} onChange={(e) => setNote(e.target.value)} /></div>
          </div>
          <h4 className="to-h4">{k('orderLines')}</h4>
          {!refs.items.length ? <div className="htl-hint">{k('noItemsYet')}</div> : <LinesEditor refs={refs} lines={lines} onChange={setLines} price />}
          <div className="st-total">{k('col.total')}: <b>{money(total, cur)}</b></div>
        </div>
        <div className="htl-sheet-foot">
          <button type="button" className="btn" disabled={!valid || busy} onClick={() => save(false)}>{k('saveDraft')}</button>
          <button type="button" className="btn btn-primary" disabled={!valid || busy} onClick={() => save(true)}>{refs.settings?.approvalMode === 'manager' ? k('saveSubmitManager') : k('saveSubmitBuyer')}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

const ReceiveDialog: React.FC<{ refs: Refs; order: PurchaseOrder; onClose: () => void; onDone: () => void }> = ({ refs, order, onClose, onDone }) => {
  const { t, k, n } = useK();
  const { busy, run } = useRun();
  const [vals, setVals] = useState<Record<string, { qty: string; price: string }>>(() => Object.fromEntries(order.lines.map((l) => [l.id, { qty: String(Math.max(0, Math.round((l.qty - l.receivedQty) * 1000) / 1000)), price: String(l.unitPrice) }])));
  const [date, setDate] = useState('');
  const go = async () => {
    const lines = order.lines.map((l) => ({ lineId: l.id, qty: vals[l.id]?.qty || '0', unitPrice: vals[l.id]?.price })).filter((l) => toNum(l.qty) > 0);
    if (await run(() => receiveOrder(order.id, { lines, date: date || undefined }), k('received'))) onDone();
  };
  return (
    <Dialog wide title={k('receiveTitle', { n: order.number })} onClose={onClose} foot={<><button type="button" className="btn" onClick={onClose}>{t('crm.hotels.common.cancel')}</button><button type="button" className="btn btn-primary" disabled={busy} onClick={go}>{k('receive')}</button></>}>
      <div className="htl-hint" style={{ marginBottom: 10 }}>{k('receiveHint', { wh: whName(refs, order.warehouseId) })}</div>
      <div className="bk-table-wrap">
        <table className="bk-table">
          <thead><tr><th>{k('col.item')}</th><th className="num">{k('ordered')}</th><th className="num">{k('already')}</th><th className="num">{k('nowQty')}</th><th className="num">{k('invoicePrice')}</th></tr></thead>
          <tbody>
            {order.lines.map((l) => {
              const it = itemOf(refs, l.itemId);
              return (
                <tr key={l.id}>
                  <td>{it?.name || '—'}</td>
                  <td className="num mono">{n(l.qty, 3)} {it ? k(`unit.${it.unit}`) : ''}</td>
                  <td className="num mono">{n(l.receivedQty, 3)}</td>
                  <td className="num"><input className="st-min" inputMode="decimal" value={vals[l.id]?.qty || ''} onChange={(e) => setVals({ ...vals, [l.id]: { ...vals[l.id], qty: e.target.value } })} /></td>
                  <td className="num"><input className="st-min" inputMode="decimal" value={vals[l.id]?.price || ''} onChange={(e) => setVals({ ...vals, [l.id]: { ...vals[l.id], price: e.target.value } })} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="htl-form" style={{ gridTemplateColumns: '220px', marginTop: 12 }}><div className="htl-f"><label>{k('receiveDate')}</label><DateInput value={date} onChange={(v) => setDate(v || '')} /></div></div>
    </Dialog>
  );
};

/* ============================== Документы ============================== */

const DocsTab: React.FC<{ refs: Refs }> = ({ refs }) => {
  const { k, money, lang } = useK();
  const [type, setType] = useState<'' | 'transfer' | 'writeoff' | 'count'>('');
  const [rows, setRows] = useState<StockDoc[] | null>(null);
  const [open, setOpen] = useState<StockDoc | { type: StockDoc['type'] } | null>(null);
  const [countFor, setCountFor] = useState(false);
  const { busy, run } = useRun();
  const load = useCallback(() => { void fetchDocs(type ? { type } : {}).then(setRows).catch(() => setRows([])); }, [type]);
  useEffect(() => { setRows(null); load(); }, [load]);
  return (
    <>
      <div className="to-filters">
        <div className="to-chips">{(['', 'transfer', 'writeoff', 'count'] as const).map((x) => <button key={x} type="button" className={type === x ? 'on' : ''} onClick={() => setType(x)}>{k(`docType.${x || 'all'}`)}</button>)}</div>
        <div className="st-actions" style={{ marginLeft: 'auto' }}>
          <button type="button" className="btn btn-sm" onClick={() => setOpen({ type: 'transfer' })}><Ic d={HTL_ICON.plus} size={12} />{k('newTransfer')}</button>
          <button type="button" className="btn btn-sm" onClick={() => setOpen({ type: 'writeoff' })}><Ic d={HTL_ICON.plus} size={12} />{k('newWriteoff')}</button>
          <button type="button" className="btn btn-sm" onClick={() => setCountFor(true)}><Ic d={HTL_ICON.plus} size={12} />{k('newCount')}</button>
        </div>
      </div>
      {!rows ? <div className="htl-rack-skel">{[0, 1].map((i) => <div key={i} />)}</div> : !rows.length ? (
        <div className="htl-empty"><h4>{k('noDocs')}</h4><p>{k('noDocsHint')}</p></div>
      ) : (
        <div className="bk-table-wrap">
          <table className="bk-table lv-stagger">
            <thead><tr><th>№</th><th>{k('col.type')}</th><th>{k('col.date')}</th><th>{k('col.warehouse')}</th><th className="num">{k('col.lines')}</th><th className="num">{k('col.amount')}</th><th>{k('col.status')}</th></tr></thead>
            <tbody>
              {rows.map((d) => {
                const cur = refs.warehouses.find((w) => w.id === d.warehouseId)?.currency || 'EUR';
                return (
                  <tr key={d.id} className="link" onClick={() => setOpen(d)}>
                    <td className="mono">{d.number}</td>
                    <td>{k(`docType.${d.type}`)}{d.reason && <div className="htl-sub">{k(`reason.${d.reason}`)}</div>}</td>
                    <td className="mono">{fmtDate(d.businessDate, lang)}</td>
                    <td>{whName(refs, d.warehouseId)}{d.toWarehouseId && <> → {whName(refs, d.toWarehouseId)}</>}</td>
                    <td className="num mono">{d.lines.length}</td>
                    <td className={`num mono${Number(d.amount) < 0 ? ' to-neg' : ''}`}>{d.status === 'posted' ? money(Number(d.amount), cur) : '—'}</td>
                    <td><span className={`to-state st-doc-${d.status}`}>{k(`docStatus.${d.status}`)}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {open && <DocSheet refs={refs} doc={'id' in open ? open : null} type={open.type} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); load(); refs.reload(); }} />}
      {countFor && (
        <PickWarehouseDialog
          refs={refs}
          title={k('newCount')}
          hint={k('countHint')}
          busy={busy}
          onClose={() => setCountFor(false)}
          onPick={async (wid) => {
            const d = await run(() => countSheet(wid));
            setCountFor(false);
            if (d) { load(); setOpen(d); }
          }}
        />
      )}
    </>
  );
};

const PickWarehouseDialog: React.FC<{ refs: Refs; title: string; hint: string; busy: boolean; onClose: () => void; onPick: (id: string) => void }> = ({ refs, title, hint, busy, onClose, onPick }) => {
  const { t } = useK();
  const [wid, setWid] = useState(refs.warehouses.find((w) => w.active)?.id || '');
  return (
    <Dialog title={title} onClose={onClose} foot={<><button type="button" className="btn" onClick={onClose}>{t('crm.hotels.common.cancel')}</button><button type="button" className="btn btn-primary" disabled={!wid || busy} onClick={() => onPick(wid)}>{t('crm.hotels.stock.create')}</button></>}>
      <div className="htl-hint" style={{ marginBottom: 10 }}>{hint}</div>
      <select className="htl-select" style={{ width: '100%' }} value={wid} onChange={(e) => setWid(e.target.value)}>{refs.warehouses.filter((w) => w.active).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
    </Dialog>
  );
};

const DocSheet: React.FC<{ refs: Refs; doc: StockDoc | null; type: StockDoc['type']; onClose: () => void; onSaved: () => void }> = ({ refs, doc, type, onClose, onSaved }) => {
  const { t, k, n, lang } = useK();
  const { showConfirm } = useAlertModal();
  const { busy, run } = useRun();
  const draft = !doc || doc.status === 'draft';
  const active = refs.warehouses.filter((w) => w.active);
  const [warehouseId, setWarehouseId] = useState(doc?.warehouseId || active[0]?.id || '');
  const [toWarehouseId, setTo] = useState(doc?.toWarehouseId || active.find((w) => w.id !== (doc?.warehouseId || active[0]?.id))?.id || '');
  const [reason, setReason] = useState(doc?.reason || 'spoilage');
  const [note, setNote] = useState(doc?.note || '');
  const [lines, setLines] = useState<EditLine[]>(doc ? doc.lines.map((l) => ({ itemId: l.itemId, qty: String(type === 'count' ? l.countedQty ?? 0 : l.qty), unitPrice: l.unitCost !== undefined && l.unitCost !== null ? String(l.unitCost) : '' })) : [{ itemId: '', qty: '', unitPrice: '' }]);
  const valid = !!warehouseId && lines.length > 0 && lines.every((l) => l.itemId && (type === 'count' ? toNum(l.qty || '0') >= 0 && l.qty !== '' : toNum(l.qty) > 0)) && (type !== 'transfer' || (!!toWarehouseId && toWarehouseId !== warehouseId));
  const dto = () => ({
    type,
    warehouseId,
    ...(type === 'transfer' ? { toWarehouseId } : {}),
    ...(type === 'writeoff' ? { reason } : {}),
    note,
    lines: lines.map((l) => (type === 'count' ? { itemId: l.itemId, countedQty: l.qty, ...(l.unitPrice ? { unitCost: l.unitPrice } : {}) } : { itemId: l.itemId, qty: l.qty })),
  });
  const save = async (post: boolean) => {
    const saved = await run(() => saveDoc(dto(), doc?.id));
    if (!saved) return;
    if (post) {
      if (!(await showConfirm(k('postConfirm'), { title: k('post'), confirmLabel: k('post') }))) return onSaved();
      await run(() => postDoc(saved.id), k('posted'));
    }
    onSaved();
  };
  return createPortal(
    <div className="px-scope">
      <div className="lv-backdrop htl-sheet-back" onClick={onClose} />
      <div className="lv-sheet-right htl-sheet" role="dialog" aria-modal="true">
        <div className="htl-sheet-head">
          <div><h3>{doc ? k('docTitle', { type: k(`docType.${type}`), n: doc.number }) : k(`new.${type}`)}</h3><div className="htl-sub" style={{ marginTop: 4 }}>{k(`docHint.${type}`)}</div></div>
          <button onClick={onClose} aria-label={t('crm.hotels.common.cancel')}><Ic d={HTL_ICON.x} size={16} /></button>
        </div>
        <div className="htl-sheet-body">
          <div className="htl-form" style={{ gridTemplateColumns: 'repeat(2, minmax(0,1fr))' }}>
            <div className="htl-f"><label>{type === 'transfer' ? k('fromWarehouse') : k('col.warehouse')}</label>
              <select value={warehouseId} disabled={!!doc} onChange={(e) => setWarehouseId(e.target.value)}>{active.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
            </div>
            {type === 'transfer' && <div className="htl-f"><label>{k('toWarehouse')}</label><select value={toWarehouseId} disabled={!draft} onChange={(e) => setTo(e.target.value)}>{active.filter((w) => w.id !== warehouseId).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></div>}
            {type === 'writeoff' && <div className="htl-f"><label>{k('reasonLbl')}</label><select value={reason} disabled={!draft} onChange={(e) => setReason(e.target.value)}>{WRITEOFF_REASONS.map((r) => <option key={r} value={r}>{k(`reason.${r}`)}</option>)}</select></div>}
            <div className="htl-f" style={{ gridColumn: type === 'count' ? 'span 1' : 'span 2' }}><label>{k('note')}</label><input value={note} disabled={!draft} onChange={(e) => setNote(e.target.value)} /></div>
          </div>
          <h4 className="to-h4">{type === 'count' ? k('countLines') : k('docLines')}</h4>
          {draft ? (
            <LinesEditor refs={refs} lines={lines} onChange={setLines} price={type === 'count'} qtyLabel={type === 'count' ? k('counted') : undefined} />
          ) : (
            <div className="bk-table-wrap">
              <table className="bk-table">
                <thead><tr><th>{k('col.item')}</th>{type === 'count' && <><th className="num">{k('system')}</th><th className="num">{k('counted')}</th></>}<th className="num">{type === 'count' ? k('diff') : k('col.qty')}</th></tr></thead>
                <tbody>
                  {doc!.lines.map((l) => {
                    const it = itemOf(refs, l.itemId);
                    return (
                      <tr key={l.itemId}>
                        <td>{it?.name || '—'}</td>
                        {type === 'count' && <><td className="num mono">{n(l.systemQty ?? 0, 3)}</td><td className="num mono">{n(l.countedQty ?? 0, 3)}</td></>}
                        <td className={`num mono${l.qty < 0 ? ' to-neg' : ''}`}>{type === 'count' && l.qty > 0 ? '+' : ''}{n(l.qty, 3)} {it ? k(`unit.${it.unit}`) : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {type === 'count' && draft && <div className="htl-hint" style={{ marginTop: 8 }}>{k('countPriceHint')}</div>}
          {doc?.postedAt && <div className="htl-hint" style={{ marginTop: 10 }}>{k('postedAt', { at: new Date(doc.postedAt).toLocaleString(lang) })}</div>}
        </div>
        {draft && (
          <div className="htl-sheet-foot">
            {doc && <button type="button" className="btn btn-ghost" disabled={busy} onClick={async () => { if (await run(() => cancelDoc(doc.id), k('docCancelled'))) onSaved(); }}>{k('cancelDoc')}</button>}
            <button type="button" className="btn" disabled={!valid || busy} onClick={() => save(false)}>{k('saveDraft')}</button>
            <button type="button" className="btn btn-primary" disabled={!valid || busy} onClick={() => save(true)}>{k('post')}</button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};

/* ============================== Рецептуры ============================== */

const useHotel = (refs: Refs) => {
  // по умолчанию — отель, где есть точки продаж (или свой склад): у остальных рецептур и фудкоста нет
  const [hotelId, setHotelId] = useState(
    () => refs.hotels.find((h) => refs.outlets.some((o) => o.hotelId === h.id))?.id || refs.hotels.find((h) => refs.warehouses.some((w) => w.hotelId === h.id))?.id || refs.hotels[0]?.id || '',
  );
  const picker = refs.hotels.length > 1 ? (
    <select className="htl-select" value={hotelId} onChange={(e) => setHotelId(e.target.value)}>{refs.hotels.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
  ) : null;
  return { hotelId, picker };
};

const RecipesTab: React.FC<{ refs: Refs }> = ({ refs }) => {
  const { k, money } = useK();
  const { hotelId, picker } = useHotel(refs);
  const [rows, setRows] = useState<RecipeRow[] | null>(null);
  const [edit, setEdit] = useState<RecipeRow | null>(null);
  const [onlyMissing, setOnlyMissing] = useState(false);
  const cur = refs.hotels.find((h) => h.id === hotelId)?.currency || 'EUR';
  const load = useCallback(() => { if (hotelId) void fetchRecipes(hotelId).then(setRows).catch(() => setRows([])); }, [hotelId]);
  useEffect(() => { setRows(null); load(); }, [load]);
  const shown = (rows || []).filter((r) => !onlyMissing || !r.recipe);
  return (
    <>
      <div className="to-filters">
        {picker}
        <label className="rtp-check"><input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} />{k('withoutRecipe')}</label>
        <span className="htl-sub" style={{ marginLeft: 'auto' }}>{rows ? k('recipeCoverage', { done: rows.filter((r) => r.recipe).length, total: rows.length }) : ''}</span>
      </div>
      {!rows ? <div className="htl-rack-skel">{[0, 1].map((i) => <div key={i} />)}</div> : !rows.length ? (
        <div className="htl-empty"><h4>{k('noPosItems')}</h4><p>{k('noPosItemsHint')}</p></div>
      ) : (
        <div className="bk-table-wrap">
          <table className="bk-table lv-stagger">
            <thead><tr><th>{k('col.posItem')}</th><th>{k('col.outlet')}</th><th className="num">{k('col.price')}</th><th>{k('col.recipe')}</th><th className="num">{k('col.portionCost')}</th><th className="num">{k('col.costPct')}</th><th>{k('col.writeoffFrom')}</th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.extraServiceId} className="link" onClick={() => setEdit(r)}>
                  <td><b>{r.name}</b>{r.aiIncluded && <span className="htl-sub"> · AI</span>}</td>
                  <td>{r.outletName || '—'}</td>
                  <td className="num mono">{money(r.price, cur)}</td>
                  <td>{r.recipe ? <span className="htl-sub">{r.recipe.lines.map((l) => { const it = itemOf(refs, l.itemId); return `${it?.name || '?'} ${l.qty} ${it ? k(`unit.${it.unit}`) : ''}`; }).join(' · ')}</span> : <span className="to-state s-needs_mapping">{k('noRecipe')}</span>}</td>
                  <td className="num mono">{money(r.portionCost, cur)}</td>
                  <td className={`num mono${r.costPct !== null && r.costPct > 35 ? ' to-neg' : ''}`}>{r.costPct !== null ? `${r.costPct}%` : '—'}</td>
                  <td>{r.warehouseName || <span className="to-neg">{k('noWarehouse')}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edit && <RecipeDialog refs={refs} row={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load(); }} />}
    </>
  );
};

const RecipeDialog: React.FC<{ refs: Refs; row: RecipeRow; onClose: () => void; onDone: () => void }> = ({ refs, row, onClose, onDone }) => {
  const { t, k } = useK();
  const { busy, run } = useRun();
  const [lines, setLines] = useState<EditLine[]>(row.recipe ? row.recipe.lines.map((l) => ({ itemId: l.itemId, qty: String(l.qty), unitPrice: '' })) : [{ itemId: '', qty: '', unitPrice: '' }]);
  const valid = lines.every((l) => (l.itemId && toNum(l.qty) > 0) || (!l.itemId && !l.qty));
  const go = async () => {
    if (await run(() => saveRecipe(row.extraServiceId, { lines: lines.filter((l) => l.itemId).map((l) => ({ itemId: l.itemId, qty: l.qty })) }), k('recipeSaved'))) onDone();
  };
  return (
    <Dialog title={k('recipeTitle', { name: row.name })} onClose={onClose} foot={<><button type="button" className="btn" onClick={onClose}>{t('crm.hotels.common.cancel')}</button><button type="button" className="btn btn-primary" disabled={!valid || busy} onClick={go}>{k('save')}</button></>}>
      <div className="htl-hint" style={{ marginBottom: 10 }}>{k('recipeHint', { wh: row.warehouseName || k('noWarehouse') })}</div>
      {!refs.items.length ? <div className="htl-hint">{k('noItemsYet')}</div> : <LinesEditor refs={refs} lines={lines} onChange={setLines} qtyLabel={k('perPortion')} />}
    </Dialog>
  );
};

/* ============================== Отчёты ============================== */

const ReportsTab: React.FC<{ refs: Refs }> = ({ refs }) => {
  const { t, k, money } = useK();
  const { hotelId, picker } = useHotel(refs);
  const presets = useMemo<DateRangePreset[]>(() => {
    const now = new Date();
    const d = (y: number, m: number, day: number) => new Date(y, m, day);
    return [
      { id: '7', label: k('period.7'), range: { from: d(now.getFullYear(), now.getMonth(), now.getDate() - 6), to: now } },
      { id: 'month', label: k('period.month'), range: { from: d(now.getFullYear(), now.getMonth(), 1), to: now } },
      { id: 'prev', label: k('period.prev'), range: { from: d(now.getFullYear(), now.getMonth() - 1, 1), to: d(now.getFullYear(), now.getMonth(), 0) } },
      { id: '30', label: k('period.30'), range: { from: d(now.getFullYear(), now.getMonth(), now.getDate() - 29), to: now } },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);
  const [period, setPeriod] = useState<{ from: Date; to: Date; presetId: string | null }>(() => ({ ...(presets[1].range as { from: Date; to: Date }), presetId: 'month' }));
  const [fc, setFc] = useState<FoodCostReport | null>(null);
  const [ai, setAi] = useState<AiCostReport | null>(null);
  const cur = refs.hotels.find((h) => h.id === hotelId)?.currency || 'EUR';
  useEffect(() => {
    if (!hotelId) return;
    setFc(null);
    setAi(null);
    const f = toIsoDate(period.from), to = toIsoDate(period.to);
    void fetchFoodCost(hotelId, f, to).then(setFc).catch(() => setFc({ outlets: [], total: { sales: 0, cost: 0, costPct: null }, items: [] }));
    void fetchAiCost(hotelId, f, to).then(setAi).catch(() => setAi(null));
  }, [hotelId, period]);
  return (
    <>
      <div className="to-filters">
        {picker}
        <DateRangePicker value={{ from: period.from, to: period.to }} presetId={period.presetId} presets={presets} onChange={(v) => v.from && v.to && setPeriod({ from: v.from, to: v.to, presetId: v.presetId })} />
      </div>
      {!fc ? <div className="htl-rack-skel">{[0, 1].map((i) => <div key={i} />)}</div> : (
        <>
          <div className="htl-kpis">
            <div className="htl-kpi"><div className="l">{k('rep.sales')}</div><div className="v">{money(fc.total.sales, cur)}</div><div className="d">{k('rep.salesHint')}</div></div>
            <div className="htl-kpi"><div className="l">{k('rep.cost')}</div><div className="v">{money(fc.total.cost, cur)}</div><div className="d">{fc.total.costPct !== null ? k('rep.costPct', { pct: fc.total.costPct }) : '—'}</div></div>
            <div className="htl-kpi"><div className="l">{k('rep.ai')}</div><div className="v">{ai?.aiPerGuestNight !== null && ai?.aiPerGuestNight !== undefined ? money(ai.aiPerGuestNight, cur) : '—'}</div><div className="d">{ai ? k('rep.aiHint', { cost: money(ai.aiCost, cur), nights: ai.aiGuestNights }) : '—'}</div></div>
            <div className="htl-kpi"><div className="l">{k('rep.perGn')}</div><div className="v">{ai?.perGuestNight !== null && ai?.perGuestNight !== undefined ? money(ai.perGuestNight, cur) : '—'}</div><div className="d">{ai ? k('rep.perGnHint', { nights: ai.guestNights }) : '—'}</div></div>
          </div>
          <h4 className="to-h4">{k('rep.byOutlet')}</h4>
          {!fc.outlets.length ? <div className="htl-empty"><h4>{k('rep.noOutlets')}</h4></div> : (
            <div className="bk-table-wrap">
              <table className="bk-table">
                <thead><tr><th>{k('col.outlet')}</th><th className="num">{k('rep.sales')}</th><th className="num">{k('rep.paid')}</th><th className="num">{k('rep.cost')}</th><th className="num">{k('col.costPct')}</th><th className="num">{k('rep.coverage')}</th></tr></thead>
                <tbody>
                  {fc.outlets.map((o) => (
                    <tr key={o.outletId}>
                      <td><b>{o.name}</b></td>
                      <td className="num mono">{money(o.sales, cur)}</td>
                      <td className="num mono">{money(o.paid, cur)}</td>
                      <td className="num mono">{money(o.cost, cur)}{o.includedCost > 0 && <div className="htl-sub">{k('rep.aiPart', { v: money(o.includedCost, cur) })}</div>}</td>
                      <td className="num mono">{o.costPct !== null ? `${o.costPct}%` : '—'}</td>
                      <td className={`num mono${o.lines && o.covered < o.lines ? ' to-neg' : ''}`}>{o.lines ? `${Math.round((o.covered / o.lines) * 100)}%` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="htl-hint" style={{ margin: '8px 0 0' }}>{k('rep.coverageHint')}</div>
          {fc.items.length > 0 && (
            <>
              <h4 className="to-h4">{k('rep.byItem')}</h4>
              <div className="bk-table-wrap">
                <table className="bk-table">
                  <thead><tr><th>{k('col.posItem')}</th><th className="num">{k('rep.sold')}</th><th className="num">{k('rep.sales')}</th><th className="num">{k('rep.cost')}</th><th className="num">{k('col.costPct')}</th></tr></thead>
                  <tbody>
                    {fc.items.map((i) => (
                      <tr key={i.extraServiceId}><td>{i.name}</td><td className="num mono">{i.qty}</td><td className="num mono">{money(i.sales, cur)}</td><td className="num mono">{i.cost === null ? <span className="htl-sub">{k('noRecipe')}</span> : money(i.cost, cur)}</td><td className="num mono">{i.costPct !== null ? `${i.costPct}%` : '—'}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </>
  );
};

/* ============================== Справочник ============================== */

const CatalogTab: React.FC<{ refs: Refs }> = ({ refs }) => {
  const { k } = useK();
  const [sub, setSub] = useState<'items' | 'warehouses' | 'suppliers' | 'approval'>(refs.warehouses.length ? 'items' : 'warehouses');
  return (
    <>
      <div className="htl-seg" style={{ marginBottom: 14 }}>
        {(['items', 'warehouses', 'suppliers', 'approval'] as const).map((s) => <button key={s} type="button" className={sub === s ? 'on' : ''} onClick={() => setSub(s)}>{k(`cat_tab.${s}`)}</button>)}
      </div>
      {sub === 'items' ? <ItemsCatalog refs={refs} /> : sub === 'warehouses' ? <WarehousesCatalog refs={refs} /> : sub === 'suppliers' ? <SuppliersCatalog refs={refs} /> : <ApprovalSettings refs={refs} />}
    </>
  );
};

const ItemsCatalog: React.FC<{ refs: Refs }> = ({ refs }) => {
  const { t, k } = useK();
  const { busy, run } = useRun();
  const [edit, setEdit] = useState<Partial<StockItem> | null>(null);
  const [q, setQ] = useState('');
  const shown = refs.items.filter((i) => !q.trim() || i.name.toLowerCase().includes(q.trim().toLowerCase()) || (i.sku || '').toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <div className="to-filters">
        <input className="to-search" style={{ marginLeft: 0 }} placeholder={k('searchItem')} value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="btn btn-sm" style={{ marginLeft: 'auto' }} onClick={() => setEdit({ unit: 'pcs', category: 'food', active: true })}><Ic d={HTL_ICON.plus} size={12} />{k('addItem')}</button>
      </div>
      {!refs.items.length ? <div className="htl-empty"><h4>{k('noItems')}</h4><p>{k('noItemsHint')}</p></div> : (
        <div className="bk-table-wrap">
          <table className="bk-table">
            <thead><tr><th>{k('col.item')}</th><th>SKU</th><th>{k('col.unit')}</th><th>{k('col.category')}</th><th>{k('col.status')}</th></tr></thead>
            <tbody>{shown.map((i) => <tr key={i.id} className="link" onClick={() => setEdit(i)}><td><b>{i.name}</b></td><td className="mono">{i.sku || '—'}</td><td>{k(`unit.${i.unit}`)}</td><td>{k(`cat.${i.category}`)}</td><td>{i.active ? k('on') : <span className="htl-sub">{k('off')}</span>}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      {edit && (
        <Dialog title={edit.id ? k('editItem') : k('addItem')} onClose={() => setEdit(null)} foot={<><button type="button" className="btn" onClick={() => setEdit(null)}>{t('crm.hotels.common.cancel')}</button><button type="button" className="btn btn-primary" disabled={!edit.name?.trim() || busy} onClick={async () => { if (await run(() => saveStockItem(edit, edit.id), k('saved'))) { setEdit(null); refs.reload(); } }}>{k('save')}</button></>}>
          <div className="htl-form" style={{ gridTemplateColumns: 'repeat(2, minmax(0,1fr))' }}>
            <div className="htl-f" style={{ gridColumn: 'span 2' }}><label>{k('col.item')} *</label><input value={edit.name || ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></div>
            <div className="htl-f"><label>{k('col.unit')}</label><select value={edit.unit} onChange={(e) => setEdit({ ...edit, unit: e.target.value })}>{STOCK_UNITS.map((u) => <option key={u} value={u}>{k(`unit.${u}`)}</option>)}</select></div>
            <div className="htl-f"><label>{k('col.category')}</label><select value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>{STOCK_CATEGORIES.map((c) => <option key={c} value={c}>{k(`cat.${c}`)}</option>)}</select></div>
            <div className="htl-f"><label>SKU</label><input value={edit.sku || ''} onChange={(e) => setEdit({ ...edit, sku: e.target.value })} /></div>
            <label className="rtp-check" style={{ alignSelf: 'end' }}><input type="checkbox" checked={edit.active !== false} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} />{k('on')}</label>
          </div>
          {edit.id && edit.unit !== refs.items.find((i) => i.id === edit.id)?.unit && <div className="pe-box warn" style={{ marginTop: 10 }}>{k('unitChangeWarn')}</div>}
        </Dialog>
      )}
    </>
  );
};

const WarehousesCatalog: React.FC<{ refs: Refs }> = ({ refs }) => {
  const { t, k } = useK();
  const { busy, run } = useRun();
  const [edit, setEdit] = useState<Partial<Warehouse> | null>(null);
  const hotelName = (id: string | null) => refs.hotels.find((h) => h.id === id)?.name || k('network');
  return (
    <>
      <div className="to-filters">
        <span className="htl-sub">{k('warehousesHint')}</span>
        <button type="button" className="btn btn-sm" style={{ marginLeft: 'auto' }} onClick={() => setEdit({ kind: 'main', hotelId: refs.hotels[0]?.id || null, active: true })}><Ic d={HTL_ICON.plus} size={12} />{k('addWarehouse')}</button>
      </div>
      {!refs.warehouses.length ? <div className="htl-empty"><h4>{k('noWarehouses')}</h4><p>{k('noWarehousesHint')}</p></div> : (
        <div className="bk-table-wrap">
          <table className="bk-table">
            <thead><tr><th>{k('col.warehouse')}</th><th>{k('col.kind')}</th><th>{k('col.hotel')}</th><th>{k('col.outlet')}</th><th>{k('col.currency')}</th><th>{k('col.status')}</th></tr></thead>
            <tbody>{refs.warehouses.map((w) => <tr key={w.id} className="link" onClick={() => setEdit(w)}><td><b>{w.name}</b></td><td>{k(`kind.${w.kind}`)}</td><td>{hotelName(w.hotelId)}</td><td>{refs.outlets.find((o) => o.id === w.outletId)?.name || '—'}</td><td className="mono">{w.currency}</td><td>{w.active ? k('on') : <span className="htl-sub">{k('off')}</span>}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      {edit && (
        <Dialog title={edit.id ? k('editWarehouse') : k('addWarehouse')} onClose={() => setEdit(null)} foot={<><button type="button" className="btn" onClick={() => setEdit(null)}>{t('crm.hotels.common.cancel')}</button><button type="button" className="btn btn-primary" disabled={!edit.name?.trim() || busy || (!edit.id && edit.kind !== 'central' && !edit.hotelId) || (!edit.id && (edit.kind === 'outlet' || edit.kind === 'minibar') && !edit.outletId)} onClick={async () => { if (await run(() => saveWarehouse(edit, edit.id), k('saved'))) { setEdit(null); refs.reload(); } }}>{k('save')}</button></>}>
          <div className="htl-form" style={{ gridTemplateColumns: 'repeat(2, minmax(0,1fr))' }}>
            <div className="htl-f" style={{ gridColumn: 'span 2' }}><label>{k('col.warehouse')} *</label><input value={edit.name || ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></div>
            <div className="htl-f"><label>{k('col.kind')}</label><select value={edit.kind} disabled={!!edit.id} onChange={(e) => setEdit({ ...edit, kind: e.target.value as Warehouse['kind'], outletId: null, hotelId: e.target.value === 'central' ? null : edit.hotelId || refs.hotels[0]?.id || null })}>{WAREHOUSE_KINDS.map((x) => <option key={x} value={x}>{k(`kind.${x}`)}</option>)}</select></div>
            {edit.kind === 'central' ? (
              <div className="htl-f"><label>{k('col.currency')}</label><input value={edit.currency || 'EUR'} disabled={!!edit.id} maxLength={3} onChange={(e) => setEdit({ ...edit, currency: e.target.value.toUpperCase() })} /></div>
            ) : (
              <div className="htl-f"><label>{k('col.hotel')}</label><select value={edit.hotelId || ''} disabled={!!edit.id} onChange={(e) => setEdit({ ...edit, hotelId: e.target.value, outletId: null })}>{refs.hotels.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></div>
            )}
            {(edit.kind === 'outlet' || edit.kind === 'minibar') && (
              <div className="htl-f" style={{ gridColumn: 'span 2' }}><label>{k('col.outlet')} *</label>
                <select value={edit.outletId || ''} disabled={!!edit.id} onChange={(e) => setEdit({ ...edit, outletId: e.target.value })}><option value="">—</option>{refs.outlets.filter((o) => o.hotelId === edit.hotelId).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
              </div>
            )}
            {edit.id && <label className="rtp-check"><input type="checkbox" checked={edit.active !== false} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} />{k('on')}</label>}
          </div>
          <div className="htl-hint" style={{ marginTop: 10 }}>{k(`kindHint.${edit.kind}`)}</div>
        </Dialog>
      )}
    </>
  );
};

const SuppliersCatalog: React.FC<{ refs: Refs }> = ({ refs }) => {
  const { t, k } = useK();
  const { busy, run } = useRun();
  const [edit, setEdit] = useState<Partial<StockSupplier> | null>(null);
  return (
    <>
      <div className="to-filters"><button type="button" className="btn btn-sm" style={{ marginLeft: 'auto' }} onClick={() => setEdit({ active: true })}><Ic d={HTL_ICON.plus} size={12} />{k('addSupplier')}</button></div>
      {!refs.suppliers.length ? <div className="htl-empty"><h4>{k('noSuppliers')}</h4><p>{k('noSuppliersHint')}</p></div> : (
        <div className="bk-table-wrap">
          <table className="bk-table">
            <thead><tr><th>{k('col.supplier')}</th><th>{k('taxId')}</th><th>{k('contact')}</th><th>{k('phone')}</th><th>E-mail</th></tr></thead>
            <tbody>{refs.suppliers.map((s) => <tr key={s.id} className="link" onClick={() => setEdit(s)}><td><b>{s.name}</b>{!s.active && <span className="htl-sub"> · {k('off')}</span>}</td><td className="mono">{s.taxId || '—'}</td><td>{s.contact || '—'}</td><td>{s.phone || '—'}</td><td>{s.email || '—'}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      {edit && (
        <Dialog title={edit.id ? k('editSupplier') : k('addSupplier')} onClose={() => setEdit(null)} foot={<><button type="button" className="btn" onClick={() => setEdit(null)}>{t('crm.hotels.common.cancel')}</button><button type="button" className="btn btn-primary" disabled={!edit.name?.trim() || busy} onClick={async () => { if (await run(() => saveSupplier(edit, edit.id), k('saved'))) { setEdit(null); refs.reload(); } }}>{k('save')}</button></>}>
          <div className="htl-form" style={{ gridTemplateColumns: 'repeat(2, minmax(0,1fr))' }}>
            <div className="htl-f" style={{ gridColumn: 'span 2' }}><label>{k('col.supplier')} *</label><input value={edit.name || ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></div>
            <div className="htl-f"><label>{k('taxId')}</label><input value={edit.taxId || ''} onChange={(e) => setEdit({ ...edit, taxId: e.target.value })} /></div>
            <div className="htl-f"><label>{k('contact')}</label><input value={edit.contact || ''} onChange={(e) => setEdit({ ...edit, contact: e.target.value })} /></div>
            <div className="htl-f"><label>{k('phone')}</label><input value={edit.phone || ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></div>
            <div className="htl-f"><label>E-mail</label><input value={edit.email || ''} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></div>
            {edit.id && <label className="rtp-check"><input type="checkbox" checked={edit.active !== false} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} />{k('on')}</label>}
          </div>
        </Dialog>
      )}
    </>
  );
};

const ApprovalSettings: React.FC<{ refs: Refs }> = ({ refs }) => {
  const { k } = useK();
  const { busy, run } = useRun();
  const [mode, setMode] = useState(refs.settings?.approvalMode || 'buyer');
  return (
    <div className="htl-panel" style={{ maxWidth: 'none' }}>
      <h3 className="htl-h3">{k('approvalTitle')}</h3>
      <p className="htl-sub" style={{ margin: '-4px 0 12px' }}>{k('approvalText')}</p>
      <div className="to-providers" style={{ gridTemplateColumns: 'repeat(2, minmax(0,1fr))' }}>
        {(['buyer', 'manager'] as const).map((m) => (
          <button key={m} type="button" className={mode === m ? 'on' : ''} onClick={() => setMode(m)}><b>{k(`approval.${m}`)}</b><span>{k(`approvalHint.${m}`)}</span></button>
        ))}
      </div>
      <div className="htl-panel-foot">
        <button type="button" className="btn btn-primary" disabled={busy || mode === refs.settings?.approvalMode} onClick={async () => { if (await run(() => saveStockSettings({ approvalMode: mode }), k('saved'))) refs.reload(); }}>{k('save')}</button>
      </div>
    </div>
  );
};

export default HotelStockPage;
