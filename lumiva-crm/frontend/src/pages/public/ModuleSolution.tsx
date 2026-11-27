// Общий шаблон для страниц решений, добавленных 2026-11-16 (PMS, отзывы, медиакиты, документы, поддержка, SMM).
// Собран из тех же блоков, что и остальные решения (solutionKit / solutionExtras), визуал — анимированный
// список событий на демо-данных (ListVis). Все тексты — в *SolutionText.ts, только проверенные по коду факты.
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AiSection, CardsSection, CtaBox, DemoNote, FaqSection, ModRow, Problem, SolutionHero, SolutionShell, StepsSection,
  useInView, useTick, type SolCard, type SolItem, type SolQA,
} from './solutionKit';
import { SolMore, type SolKey } from './solutionExtras';

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'mute';
export type VisT = { h: string; tag?: string; rows: Array<[string, string, string, Tone]>; foot?: string };

export type ModuleText = {
  crumbs: [string, string];
  kicker: string;
  t1: string;
  t2: string;
  sub: string;
  tryFree: string;
  demo: string;
  demoNote: string;
  stats: Array<{ v: string; l: string }>;
  hero: VisT;
  prob: { k: string; t: string; d: string };
  rows: Array<{ k: string; t: string; lede: string; items: SolItem[]; vis: VisT }>;
  cards: { k: string; t: string; d?: string; items: SolCard[] };
  steps: { k: string; t: string; d?: string; n: string; items: Array<{ t: string; d: string }> };
  ai?: { role: string; k: string; name: string; job: string; text: string; list: string[]; hire: string; hireHref?: string };
  faq: { k: string; t: string; note: string; write: string; groups: Array<{ g: string; items: SolQA[] }> };
  more: { k: string; t: string };
  cta: { k: string; t: string };
};

/** Список событий: строки появляются по одной, последняя подсвечена; затем цикл повторяется. */
function ListVis({ v, note, hero }: { v: VisT; note: string; hero?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const on = useInView(ref);
  const tick = useTick(on, 1400);
  const n = v.rows.length;
  const k = tick % (n + 3);
  const shown = Math.min(n, k + 1);
  return (
    <div className={hero ? 'ms-hero' : 'fv'} ref={ref}>
      <div className="fv-h">
        <b>{v.h}</b>
        {v.tag && (
          <span className="ms-live">
            <i />
            {v.tag}
          </span>
        )}
      </div>
      <div className="ms-list">
        {v.rows.map(([t, m, chip, tone], i) => (
          <div key={t + i} className={'ms-row' + (i < shown ? ' in' : '') + (i === shown - 1 && k < n ? ' cur' : '')}>
            <span className="ms-tx">
              <b>{t}</b>
              <em>{m}</em>
            </span>
            {chip && <span className={'ms-chip ' + tone}>{chip}</span>}
          </div>
        ))}
      </div>
      {v.foot && <div className="ms-foot">{v.foot}</div>}
      <DemoNote>{note}</DemoNote>
    </div>
  );
}

export default function ModuleSolution({ k, T, url, byRequest = false }: { k: SolKey; T: Record<'ru' | 'en' | 'tr', ModuleText> & Partial<Record<'uk', ModuleText>>; url: string; byRequest?: boolean }) {
  const { i18n } = useTranslation();
  const code = (i18n.language || 'ru').slice(0, 2);
  const tx = (code === 'uk' && T.uk) || T[code === 'en' || code === 'tr' ? code : 'ru'];
  return (
    <SolutionShell activeKey={k}>
      <SolutionHero
        byRequest={byRequest}
        crumbs={tx.crumbs}
        kicker={tx.kicker}
        t1={tx.t1}
        t2={tx.t2}
        sub={tx.sub}
        tryFree={tx.tryFree}
        demo={tx.demo}
        demoNote={tx.demoNote}
        url={url}
        tplIndex={0}
        dashTitle=""
        stats={tx.stats}
        visual={<ListVis v={tx.hero} note={tx.demoNote} hero />}
      />
      <Problem {...tx.prob} />
      {tx.rows.map((r, i) => (
        <div key={r.k} style={i ? { marginTop: 30 } : undefined}>
          <ModRow rev={i % 2 === 1} k={r.k} t={r.t} lede={r.lede} items={r.items}>
            <ListVis v={r.vis} note={tx.demoNote} />
          </ModRow>
        </div>
      ))}
      <CardsSection {...tx.cards} />
      <StepsSection {...tx.steps} />
      {tx.ai && <AiSection {...tx.ai} />}
      <FaqSection {...tx.faq} />
      <SolMore active={k} k={tx.more.k} t={tx.more.t} />
      <CtaBox k={tx.cta.k} t={tx.cta.t} demo={tx.demo} tryFree={tx.tryFree} byRequest={byRequest} />
    </SolutionShell>
  );
}
