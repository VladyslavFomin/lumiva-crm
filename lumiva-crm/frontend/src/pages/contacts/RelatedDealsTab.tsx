// src/pages/contacts/RelatedDealsTab.tsx — вкладка «Сделки» в карточках компании и контакта:
// сделки клиента по воронкам, этап и его смысл (выиграна/проиграна/в работе), суммы по валютам.
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { fetchProjectStatuses, type ProjectStatusDefinition } from '../../api/project-statuses';
import type { Project } from '../projects/projectTypes';
import { useDealPipelines } from '../projects/useDealPipelines';
import { Card, Metrics } from './CrmFormShared';
import { cl, money, Ic, LIC, Own, sumByCurrency, fmtByCurrency, fmtRecordDate } from './CrmListShared';

type Outcome = 'won' | 'lost' | null;
const PILL: Record<string, string> = { won: 'ok', lost: 'bad', open: 'wait' };

export const RelatedDealsTab: React.FC<{ deals: Project[]; newDealQuery?: string }> = ({ deals, newDealQuery }) => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { pipelines, nameOf, statusKindOf } = useDealPipelines(true);
  const [stagesByKind, setStagesByKind] = useState<Record<string, ProjectStatusDefinition[]>>({});
  const dateLoc = i18n.language?.startsWith('tr') ? 'tr-TR' : i18n.language?.startsWith('en') ? 'en-US' : 'ru-RU';

  // этапы воронок, в которых есть сделки клиента
  const kinds = useMemo(() => [...new Set(deals.map((d) => statusKindOf(d.pipelineId ?? null)))], [deals, statusKindOf]);
  useEffect(() => {
    let alive = true;
    Promise.all(kinds.map((k) => fetchProjectStatuses(k).then((s) => [k, s] as const).catch(() => [k, []] as const))).then((rows) => {
      if (alive) setStagesByKind(Object.fromEntries(rows));
    });
    return () => {
      alive = false;
    };
  }, [kinds.join(',')]);

  const outcomeOf = (d: Project): Outcome => (stagesByKind[statusKindOf(d.pipelineId ?? null)] || []).find((s) => s.value === d.status)?.outcome ?? null;
  const open = deals.filter((d) => outcomeOf(d) === null);
  const won = deals.filter((d) => outcomeOf(d) === 'won');
  const lost = deals.filter((d) => outcomeOf(d) === 'lost');
  const sums = (list: Project[]) => fmtByCurrency(sumByCurrency(list, (p) => p.amount, (p) => p.currency)) || '—';
  const k = (key: string, o?: Record<string, unknown>) => t(`crm.deals.related.${key}`, o) as string;
  const multi = pipelines.length > 1;

  return (
    <>
      <Metrics
        items={[
          [k('total'), deals.length, k('openCount', { count: open.length })],
          [k('open'), sums(open), k('dealsCount', { count: open.length })],
          [k('won'), sums(won), k('dealsCount', { count: won.length })],
          [k('lost'), sums(lost), k('dealsCount', { count: lost.length })],
        ]}
      />
      <Card
        icon={LIC.users}
        title={k('title')}
        sub={k('sub')}
        right={
          <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate(`/deals/new${newDealQuery || ''}`)}>
            <Ic d={LIC.plus} size={13} />
            {k('new')}
          </button>
        }
      >
        {deals.length === 0 ? (
          <div className="cf-empty">
            <div className="t">{k('emptyTitle')}</div>
            <div className="d">{k('emptyDesc')}</div>
          </div>
        ) : (
          <table className="cf-tbl">
            <thead>
              <tr>
                <th>{k('colDeal')}</th>
                {multi ? <th>{k('colPipeline')}</th> : null}
                <th>{k('colStage')}</th>
                <th className="r">{k('colAmount')}</th>
                <th>{k('colOwner')}</th>
                <th>{k('colUpdated')}</th>
              </tr>
            </thead>
            <tbody>
              {deals.map((d) => {
                const o = outcomeOf(d);
                return (
                  <tr key={d.id} onClick={() => navigate(`/deals/${d.id}`)} style={{ cursor: 'pointer' }}>
                    <td>
                      <div className="nm">{d.name}</div>
                      <div className="sub cf-mono">{d.id.slice(0, 8)}</div>
                    </td>
                    {multi ? <td>{nameOf(pipelines.find((p) => (p.id ?? null) === (d.pipelineId ?? null)))}</td> : null}
                    <td>
                      <span className={cl('cl-pill', PILL[o ?? 'open'])} title={k(`outcome.${o ?? 'open'}`)}>
                        <span className="dot" />
                        {d.status}
                      </span>
                    </td>
                    <td className="r">
                      <span className="cf-sum">
                        {money(d.amount)} {d.currency}
                      </span>
                    </td>
                    <td>
                      <Own name={d.owner} />
                    </td>
                    <td>
                      <span className="cf-mono">{fmtRecordDate(d.updatedAt, dateLoc)}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
};
