import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PublicPageLayout } from './PublicPageLayout';
import { CLAUDE_INTEGRATION_T } from './claudeIntegrationText';

const SERVER_URL = 'https://crm.lumiva.agency/v1/mcp';

const Card: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-6">
    <h2 className="mb-4 text-lg font-bold text-slate-900">{title}</h2>
    <div className="space-y-3 text-sm leading-relaxed text-slate-600">{children}</div>
  </section>
);

const Code: React.FC<{ children: string }> = ({ children }) => (
  <pre className="overflow-x-auto rounded-xl bg-slate-950 p-4 text-xs leading-relaxed text-slate-100">
    <code>{children}</code>
  </pre>
);

/** Инструкция по подключению к Claude — Documentation URL карточки в каталоге. */
export default function ClaudeIntegrationPage() {
  const { i18n } = useTranslation();
  const code = (i18n.language || 'ru').slice(0, 2);
  const tx = CLAUDE_INTEGRATION_T[code === 'en' || code === 'tr' || code === 'uk' ? code : 'ru'];

  return (
    <PublicPageLayout pageKey="claude" title={tx.title} subtitle={tx.subtitle}>
      <div className="grid gap-4">
        <Card title={tx.connectT}>
          <ol className="list-decimal space-y-2 pl-5">
            {tx.connect.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ol>
          <p className="font-semibold text-slate-800">{tx.urlLabel}</p>
          <Code>{SERVER_URL}</Code>
        </Card>

        <Card title={tx.domainT}>
          {tx.domain.map((x) => (
            <p key={x}>{x}</p>
          ))}
        </Card>

        <Card title={tx.codeT}>
          <p>{tx.codeHint}</p>
          <Code>{`claude mcp add --transport http lumiva ${SERVER_URL}`}</Code>
        </Card>

        <Card title={tx.examplesT}>
          <ul className="grid gap-4 sm:grid-cols-2">
            {tx.examples.map(([q, a]) => (
              <li key={q}>
                <p className="font-semibold text-slate-800">{q}</p>
                <p>{a}</p>
              </li>
            ))}
          </ul>
        </Card>

        <Card title={tx.accessT}>
          {[
            [tx.read, tx.readItems],
            [tx.write, tx.writeItems],
            [tx.never, tx.neverItems],
          ].map(([k, v]) => (
            <p key={k}>
              <span className="font-semibold text-slate-800">{k}:</span> {v}.
            </p>
          ))}
        </Card>

        <Card title={tx.safetyT}>
          <ul className="list-disc space-y-2 pl-5">
            {tx.safety.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </Card>

        <Card title={tx.helpT}>
          {tx.help.map(([q, a]) => (
            <div key={q}>
              <p className="font-semibold text-slate-800">{q}</p>
              <p>{a}</p>
            </div>
          ))}
          <p>
            {tx.support}:{' '}
            <a href="mailto:info@lumiva.agency" className="text-slate-800 underline underline-offset-2">
              info@lumiva.agency
            </a>
            {' · '}
            <Link to="/privacy" className="text-slate-800 underline underline-offset-2">
              {tx.privacy}
            </Link>
          </p>
        </Card>
      </div>
    </PublicPageLayout>
  );
}
