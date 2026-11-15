/**
 * Настройки → «Настройка CRM»: по каждой сущности (лиды, сделки, проекты) — карточка (какие блоки
 * видны, бюджет проектов), статусы/этапы со смыслом «выигрыш/проигрыш», причины проигрыша, метки,
 * правила обязательности; плюс валюты компании. Всё сохраняется сразу. Менять может владелец или
 * сотрудник с правом «Менять настройки компании» (canEdit). Ссылка на подраздел: ?tab=structure&ent=lead&sub=statuses.
 */
import { DealPipelinesPanel } from './DealPipelinesPanel';
import { SalesChannelsPage } from '../sales/SalesChannelsPage';
import { ProductCategoriesPage } from '../products/ProductCategoriesPage';
import { MediaFormTab } from '../media/MediaFormTab';
import '../media/media.css';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import {
  CurrenciesPanel,
  LeadStatusesPanel,
  LeadTagsPanel,
  LeadSourcesPanel,
  LinksPanel,
  LostReasonsPanel,
  ProjectStatusesPanel,
  ProjectTagsPanel,
  RulesPanel,
  SaleStatusesPanel,
  TaskDictionariesPanel,
} from './CrmDictionariesPanels';
import { LeadIntakePanel } from './LeadIntakePanel';
import { useAlertModal } from '../../contexts/AlertModalContext';
import { ProjectTemplatesPanel } from './ProjectTemplatesPanel';
import { DocumentSettingsPanel, MoneyTaxPanel } from './DocumentSettingsPanel';
import {
  DEAL_BLOCKS,
  DEFAULT_CRM_LAYOUT,
  fetchCrmLayout,
  LEAD_BLOCKS,
  PROJECT_BLOCKS,
  saveCrmLayout,
  type CrmLayout,
} from '../../api/crmLayout';
import { setCrmLayoutCache } from '../../hooks/useCrmLayout';
import { useTenantComponents } from '../../hooks/useTenantComponents';
import { blockAvailable, entityAvailable } from '../../hooks/crmBlockAvailability';
import './crm-structure.css';

type Entity = 'lead' | 'project' | 'deal';
type NavId = Entity | 'sale' | 'docs' | 'money' | 'links' | 'media';
type Sub = 'card' | 'statuses' | 'lostReasons' | 'rules' | 'tags' | 'sources' | 'intake' | 'tasks' | 'templates' | 'docs' | 'currencies' | 'tax' | 'links' | 'channels' | 'categories' | 'mediaForm';
const SUBS: Record<NavId, Sub[]> = {
  lead: ['card', 'statuses', 'lostReasons', 'tags', 'sources', 'intake', 'rules'],
  deal: ['card', 'statuses', 'templates', 'rules'],
  project: ['card', 'statuses', 'tags', 'tasks', 'templates'],
  sale: ['statuses', 'channels', 'categories'],
  docs: ['docs'],
  money: ['currencies', 'tax'],
  links: ['links'],
  media: ['mediaForm'],
};

const P = {
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0',
  coin: 'M12 3v18M17 7H9.5a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H6',
  building: 'M4 21V5l8-2v18M12 9h8v12M8 8h.01M8 12h.01M8 16h.01M16 13h.01M16 17h.01',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9a7 7 0 0 1 14 0M17 3.5a4 4 0 0 1 0 7.5M22 20a7 7 0 0 0-4-6.3',
  folder: 'M3 6h6l2 2h10v11H3z',
  handshake: 'M3 12l4-4 5 3 5-3 4 4-9 7z',
  cart: 'M3 4h2l2.4 11h11L21 8H7M10 20h.01M17 20h.01',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  sliders: 'M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6',
  tag: 'M3 12V4h8l10 10-8 8z M7 8h.01',
  note: 'M5 4h10l4 4v12H5zM15 4v4h4M8 12h8M8 16h6',
  chat: 'M4 5h16v11H8l-4 4z',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2',
  comment: 'M21 12a8 8 0 0 1-12 7L4 20l1.5-4A8 8 0 1 1 21 12Z',
  clock: 'M12 7v5l3 3M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  spark: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z',
  check: 'M4 12l5 5L20 6',
  meet: 'M4 7h11v10H4zM15 10l5-3v10l-5-3',
  link: 'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1',
  file: 'M6 3h9l4 4v14H6zM14 3v5h5',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  bars: 'M5 20V10M12 20V4M19 20v-7',
  utm: 'M4 4h16v16H4zM9 9h6v6H9z',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6',
  plus: 'M12 5v14M5 12h14',
};
const Ic: React.FC<{ d: string; s?: number }> = ({ d, s = 15 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

const BLOCK_ICON: Record<string, string> = {
  contact: P.user, amount: P.coin, company: P.building, contacts: P.users, projects: P.folder, deals: P.handshake,
  sales: P.cart, bookings: P.calendar, customFields: P.sliders, utm: P.utm, notes: P.note, chat: P.chat, calls: P.phone,
  comments: P.comment, history: P.clock, ai: P.spark, tasks: P.check, meetings: P.meet, budget: P.coin, progress: P.bars,
  links: P.link, tags: P.tag, files: P.file, media: P.image, watchers: P.eye,
};

/** Группы блоков по сущностям (порядок — как в карточке). */
const GROUPS: Record<Entity, Array<{ key: string; blocks: string[] }>> = {
  lead: [
    { key: 'main', blocks: ['contact', 'amount', 'customFields', 'utm', 'notes'] },
    { key: 'links', blocks: ['company', 'contacts', 'projects', 'deals', 'sales', 'bookings'] },
    { key: 'comms', blocks: ['chat', 'calls', 'comments', 'history'] },
    { key: 'work', blocks: ['ai', 'tasks', 'meetings'] },
  ],
  project: [
    { key: 'main', blocks: ['progress', 'tags', 'customFields', 'notes'] },
    { key: 'links', blocks: ['links', 'watchers'] },
    { key: 'work', blocks: ['tasks', 'files', 'media', 'comments', 'history'] },
  ],
  deal: [
    { key: 'main', blocks: ['progress', 'tags', 'customFields', 'notes'] },
    { key: 'links', blocks: ['links', 'watchers'] },
    { key: 'work', blocks: ['tasks', 'files', 'media', 'comments', 'history'] },
  ],
};

export const CrmStructureTab: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const isOwner = canEdit; // ниже — прежние проверки карточки: менять может владелец или право company_settings
  const [searchParams, setSearchParams] = useSearchParams();
  const { t } = useTranslation();
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.settings.structure.${key}`, o) as string;
  const { showAlert } = useAlertModal();
  const { isEnabled, loaded: compLoaded } = useTenantComponents();
  const [layout, setLayout] = useState<CrmLayout>(DEFAULT_CRM_LAYOUT);
  const [loaded, setLoaded] = useState(false);
  const reqEnt = searchParams.get('ent') as NavId | null;
  const [nav, setNavState] = useState<NavId>(reqEnt && reqEnt in SUBS ? reqEnt : 'lead');
  const reqSub = searchParams.get('sub') as Sub | null;
  const [sub, setSubState] = useState<Sub>(reqSub && SUBS[nav].includes(reqSub) ? reqSub : SUBS[nav][0]);
  const isAux = (n: NavId) => n === 'money' || n === 'links' || n === 'sale' || n === 'docs' || n === 'media';
  const entity: Entity = isAux(nav) ? 'lead' : (nav as Entity);
  const syncUrl = (n: NavId, sb: Sub) => {
    const next = new URLSearchParams(searchParams);
    next.set('ent', n);
    next.set('sub', sb);
    setSearchParams(next, { replace: true });
  };
  const setEntity = (n: NavId) => {
    setNavState(n);
    setSubState(SUBS[n][0]);
    syncUrl(n, SUBS[n][0]);
  };
  const setSub = (sb: Sub) => {
    setSubState(sb);
    syncUrl(nav, sb);
  };
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    fetchCrmLayout()
      .then((l) => setLayout(l))
      .catch((e) => showAlert(e?.message || k('loadError'), { variant: 'error' }))
      .finally(() => setLoaded(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // показываем только то, что включено у компании в pl1: модуль выключен — нет ни вкладки, ни тумблера
  const avail = (e: Entity, b: string) => blockAvailable(e, b, isEnabled);
  const keysOf = (e: Entity): string[] =>
    [...(e === 'lead' ? LEAD_BLOCKS : e === 'project' ? PROJECT_BLOCKS : DEAL_BLOCKS)].filter((b) => avail(e, b));
  const countOn = (e: Entity) => keysOf(e).filter((b) => (layout[e] as Record<string, boolean>)[b] !== false).length;

  const toggle = async (e: Entity, block: string, on: boolean) => {
    if (!isOwner) return;
    const prev = layout;
    const next = { ...layout, [e]: { ...(layout[e] as Record<string, boolean>), [block]: on } } as CrmLayout;
    setLayout(next);
    try {
      const saved = await saveCrmLayout({ [e]: { [block]: on } } as any);
      setLayout(saved);
      setCrmLayoutCache(saved);
      setSavedAt(Date.now());
    } catch (err: any) {
      setLayout(prev);
      showAlert(err?.message || k('saveError'), { variant: 'error' });
    }
  };

  const entities = (
    [
      { id: 'lead', icon: P.user },
      { id: 'deal', icon: P.handshake },
      { id: 'project', icon: P.folder },
    ] as Array<{ id: Entity; icon: string }>
  ).filter((x) => entityAvailable(x.id, isEnabled));

  // выбранную сущность выключили в pl1 — переключаемся на первую доступную
  useEffect(() => {
    if (!compLoaded || nav === 'sale' || nav === 'docs' || nav === 'media') {
      if (compLoaded && ((nav === 'sale' && !isEnabled('sales')) || (nav === 'docs' && !isEnabled('esign')) || (nav === 'media' && !isEnabled('media')))) setEntity(entities[0]?.id ?? 'money');
      return;
    }
    if (!entities.length || isAux(nav)) return;
    if (!entities.some((x) => x.id === entity)) setEntity(entities[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compLoaded, entities.map((x) => x.id).join(',')]);

  if (!compLoaded || !loaded) return <div className="cs-loading">…</div>;
  if (!entities.length) return <div className="cs-note">{k('noEntities')}</div>;

  // подразделы, зависящие от модулей: категории товаров — только при модуле «Товары»
  const visibleSubs = SUBS[nav].filter((x) => x !== 'categories' || isEnabled('products'));
  const cur = layout[entity] as Record<string, boolean>;
  const budgetOn = layout.project.budget !== false;

  return (
    <div className="cs-wrap">
      <aside className="cs-nav">
        {entities.map((x) => (
          <button key={x.id} type="button" className={`cs-ent${nav === x.id ? ' on' : ''}`} onClick={() => setEntity(x.id)}>
            <span className="cs-ent-ic">
              <Ic d={x.icon} s={17} />
            </span>
            <span className="cs-ent-tx">
              <b>{k(`entity.${x.id}`)}</b>
              <small>{loaded ? k('blocksOn', { on: countOn(x.id), total: keysOf(x.id).length }) : '…'}</small>
            </span>
          </button>
        ))}
        {isEnabled('sales') ? (
          <button type="button" className={`cs-ent${nav === 'sale' ? ' on' : ''}`} onClick={() => setEntity('sale')}>
            <span className="cs-ent-ic">
              <Ic d={P.cart} s={17} />
            </span>
            <span className="cs-ent-tx">
              <b>{k('entity.sale')}</b>
              <small>{k('saleNav')}</small>
            </span>
          </button>
        ) : null}
        {isEnabled('esign') ? (
          <button type="button" className={`cs-ent${nav === 'docs' ? ' on' : ''}`} onClick={() => setEntity('docs')}>
            <span className="cs-ent-ic">
              <Ic d={P.file} s={17} />
            </span>
            <span className="cs-ent-tx">
              <b>{k('entity.docs')}</b>
              <small>{k('docsNav')}</small>
            </span>
          </button>
        ) : null}
        {isEnabled('media') ? (
          <button type="button" className={`cs-ent${nav === 'media' ? ' on' : ''}`} onClick={() => setEntity('media')}>
            <span className="cs-ent-ic">
              <Ic d={P.image} s={17} />
            </span>
            <span className="cs-ent-tx">
              <b>{k('entity.media')}</b>
              <small>{k('mediaNav')}</small>
            </span>
          </button>
        ) : null}
        <button type="button" className={`cs-ent${nav === 'money' ? ' on' : ''}`} onClick={() => setEntity('money')}>
          <span className="cs-ent-ic">
            <Ic d={P.coin} s={17} />
          </span>
          <span className="cs-ent-tx">
            <b>{k('entity.money')}</b>
            <small>{k('moneyNav')}</small>
          </span>
        </button>
        <button type="button" className={`cs-ent${nav === 'links' ? ' on' : ''}`} onClick={() => setEntity('links')}>
          <span className="cs-ent-ic">
            <Ic d={P.link} s={17} />
          </span>
          <span className="cs-ent-tx">
            <b>{k('entity.links')}</b>
            <small>{k('linksNav')}</small>
          </span>
        </button>
        {!isAux(nav) ? <p className="cs-nav-hint">{k('navHint')}</p> : null}
        {savedAt ? <div className="cs-saved" key={savedAt}><Ic d={P.check} s={13} /> {k('saved')}</div> : null}
      </aside>

      <section className="cs-main">
        <div className="cs-main-hd">
          <div>
            <div className="cs-kicker">{k('kicker')}</div>
            <h2>{k(`title.${nav}`)}</h2>
            <p>{k(`subtitle.${nav}.${sub}`)}</p>
          </div>
        </div>

        {visibleSubs.length > 1 ? (
          <div className="cs-subtabs" role="tablist">
            {visibleSubs.map((x) => (
              <button key={x} type="button" role="tab" aria-selected={sub === x} className={`cs-subtab${sub === x ? ' on' : ''}`} onClick={() => setSub(x)}>
                {k(`subtab.${nav}.${x}`)}
              </button>
            ))}
          </div>
        ) : null}

        {nav === 'lead' && sub === 'statuses' ? <LeadStatusesPanel canEdit={canEdit} /> : null}
        {nav === 'lead' && sub === 'lostReasons' ? <LostReasonsPanel canEdit={canEdit} /> : null}
        {(nav === 'lead' || nav === 'deal') && sub === 'rules' ? <RulesPanel entity={nav} canEdit={canEdit} /> : null}
        {nav === 'project' && sub === 'statuses' ? <ProjectStatusesPanel kind="project" canEdit={canEdit} /> : null}
        {nav === 'deal' && sub === 'statuses' ? <DealPipelinesPanel canEdit={canEdit} /> : null}
        {nav === 'project' && sub === 'tags' ? <ProjectTagsPanel canEdit={canEdit} /> : null}
        {nav === 'project' && sub === 'tasks' ? <TaskDictionariesPanel canEdit={canEdit} /> : null}
        {nav === 'lead' && sub === 'tags' ? <LeadTagsPanel canEdit={canEdit} /> : null}
        {nav === 'lead' && sub === 'sources' ? <LeadSourcesPanel canEdit={canEdit} /> : null}
        {nav === 'lead' && sub === 'intake' ? <LeadIntakePanel canEdit={canEdit} /> : null}
        {(nav === 'project' || nav === 'deal') && sub === 'templates' ? <ProjectTemplatesPanel kind={nav} canEdit={canEdit} /> : null}
        {nav === 'sale' && sub === 'statuses' ? <SaleStatusesPanel canEdit={canEdit} /> : null}
        {/* те же экраны, что в модулях (один код, один API); менять — по правам модуля */}
        {nav === 'sale' && sub === 'channels' ? <div className="cs-module"><SalesChannelsPage embedded /></div> : null}
        {nav === 'sale' && sub === 'categories' ? <div className="cs-module"><ProductCategoriesPage embedded /></div> : null}
        {nav === 'media' ? <div className="cs-module mf-scope"><MediaFormTab /></div> : null}
        {nav === 'docs' ? <DocumentSettingsPanel canEdit={canEdit} /> : null}
        {nav === 'money' && sub === 'currencies' ? <CurrenciesPanel canEdit={canEdit} /> : null}
        {nav === 'money' && sub === 'tax' ? <MoneyTaxPanel canEdit={canEdit} esignEnabled={isEnabled('esign')} /> : null}
        {nav === 'links' ? <LinksPanel canEdit={canEdit} isEnabled={isEnabled} /> : null}

        {!isAux(nav) && sub === 'card' ? (
        <>

        {entity === 'project' ? (
          <div className={`cs-budget${budgetOn ? ' on' : ''}`}>
            <span className="cs-budget-ic">
              <Ic d={P.coin} s={18} />
            </span>
            <div className="cs-budget-tx">
              <b>{k('budget.title')}</b>
              <span>{budgetOn ? k('budget.on') : k('budget.off')}</span>
            </div>
            <Switch on={budgetOn} disabled={!isOwner} onChange={(v) => void toggle('project', 'budget', v)} label={k('budget.title')} />
          </div>
        ) : null}

        <div className="cs-cols">
          <div className="cs-groups">
            {GROUPS[entity]
              .map((g) => ({ ...g, blocks: g.blocks.filter((b) => avail(entity, b)) }))
              .filter((g) => g.blocks.length > 0)
              .map((g) => (
              <div key={g.key} className="cs-group">
                <div className="cs-group-hd">{k(`group.${g.key}`)}</div>
                {g.blocks.map((b) => {
                  const on = cur[b] !== false;
                  return (
                    <div key={b} className={`cs-row${on ? '' : ' off'}`}>
                      <span className="cs-row-ic">
                        <Ic d={BLOCK_ICON[b] || P.note} />
                      </span>
                      <span className="cs-row-tx">
                        <b>{k(`block.${entity}.${b}`)}</b>
                        <small>{k(`blockHint.${entity}.${b}`)}</small>
                      </span>
                      <Switch on={on} disabled={!isOwner} onChange={(v) => void toggle(entity, b, v)} label={k(`block.${entity}.${b}`)} />
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          <CardPreview entity={entity} layout={layout} k={k} avail={avail} />
        </div>
        </>
        ) : null}
      </section>
    </div>
  );
};

const Switch: React.FC<{ on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }> = ({ on, onChange, disabled, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    disabled={disabled}
    className={`cs-switch${on ? ' on' : ''}`}
    onClick={() => onChange(!on)}
  >
    <i />
  </button>
);

/** Схема карточки: что увидит команда (выключенное просто исчезает). */
const CardPreview: React.FC<{
  entity: Entity;
  layout: CrmLayout;
  k: (key: string, o?: Record<string, unknown>) => string;
  avail: (e: Entity, b: string) => boolean;
}> = ({ entity, layout, k, avail }) => {
  const on = (b: string) => (layout[entity] as Record<string, boolean>)[b] !== false && avail(entity, b);
  const leadLinks = ['company', 'contacts', 'projects', 'deals', 'sales', 'bookings'].filter(on);
  const Chip = ({ b }: { b: string }) => (
    <span className="cs-pv-chip">
      <Ic d={BLOCK_ICON[b] || P.note} s={11} />
      {k(`block.${entity}.${b}`)}
    </span>
  );
  return (
    <div className="cs-pv" aria-hidden>
      <div className="cs-pv-kicker">{k('preview')}</div>
      <div className="cs-pv-card">
        <div className="cs-pv-head">
          <span className="cs-pv-av" />
          <span className="cs-pv-lines">
            <i style={{ width: '62%' }} />
            <i style={{ width: '38%' }} />
          </span>
          <span className="cs-pv-status" />
        </div>
        {entity === 'lead' ? (
          <div className="cs-pv-grid">
            <div className="cs-pv-col">
              {['contact', 'amount'].filter(on).map((b) => <Chip key={b} b={b} />)}
              {leadLinks.length ? (
                <div className="cs-pv-box">
                  {leadLinks.map((b) => (
                    <Chip key={b} b={b} />
                  ))}
                </div>
              ) : null}
              {['customFields', 'utm', 'notes'].filter(on).map((b) => <Chip key={b} b={b} />)}
            </div>
            <div className="cs-pv-col wide">
              <div className="cs-pv-tabs">
                {['chat', 'calls', 'comments', 'history'].filter(on).map((b) => (
                  <span key={b}>{k(`block.lead.${b}`)}</span>
                ))}
              </div>
              <div className="cs-pv-area" />
            </div>
            <div className="cs-pv-col">
              {['ai', 'tasks', 'meetings'].filter(on).map((b) => <Chip key={b} b={b} />)}
            </div>
          </div>
        ) : (
          <>
            <div className="cs-pv-strip">
              {entity === 'deal' || layout.project.budget !== false ? (
                <span className="cs-pv-metric strong">
                  <small>{k(entity === 'deal' ? 'pv.amount' : 'pv.budget')}</small>
                  <i className="cs-pv-sk" />
                </span>
              ) : null}
              {on('progress') ? (
                <span className="cs-pv-metric">
                  <small>{k('pv.progress')}</small>
                  <i className="cs-pv-sk" />
                </span>
              ) : null}
              {entity === 'deal' ? (
                <span className="cs-pv-metric">
                  <small>{k('pv.stage')}</small>
                  <i className="cs-pv-sk" />
                </span>
              ) : null}
            </div>
            <div className="cs-pv-tabs">
              <span>{k('pv.props')}</span>
              {['tasks', 'media', 'comments', 'history'].filter(on).map((b) => (
                <span key={b}>{k(`block.${entity}.${b}`)}</span>
              ))}
            </div>
            <div className="cs-pv-box">
              {['links', 'tags', 'customFields', 'notes', 'files', 'watchers'].filter(on).map((b) => (
                <Chip key={b} b={b} />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
