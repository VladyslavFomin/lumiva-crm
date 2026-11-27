import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import PageSEO from '../components/PageSEO'
import { useLangPath } from '../hooks/useLangPath'
import { LEGAL_COPY, type LegalSection } from '../content/legal'
import type { Lang } from '../i18n'
import { openCookieSettings } from '../lib/cookieConsent'

export type LegalDocumentKind = 'privacy' | 'terms' | 'cookies'

const PATHS: Record<LegalDocumentKind, string> = {
  privacy: '/privacy-policy',
  terms: '/terms-of-service',
  cookies: '/cookie-policy',
}

function getLanguage(language: string): Lang {
  if (language.startsWith('ru')) return 'ru'
  if (language.startsWith('tr')) return 'tr'
  if (language.startsWith('uk')) return 'uk'
  return 'en'
}

function LegalSectionContent({ section, index }: { section: LegalSection; index: number }) {
  return (
    <article className="policy-block" key={section.title}>
      <span className="policy-num">{String(index + 1).padStart(2, '0')}</span>
      <h2>{section.title}</h2>
      {section.paragraphs?.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
      {section.bullets && (
        <ul className="policy-list">
          {section.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}
        </ul>
      )}
    </article>
  )
}

export function LegalDocumentPage({ kind }: { kind: LegalDocumentKind }) {
  const { t, i18n } = useTranslation()
  const { p } = useLangPath()
  const language = getLanguage(i18n.language || 'en')
  const localized = LEGAL_COPY[language]
  const page = localized[kind]
  const alternateKinds = (['privacy', 'terms', 'cookies'] as const).filter((item) => item !== kind)
  const linkLabel = {
    privacy: t('footer.privacy'),
    terms: t('footer.terms'),
    cookies: t('footer.cookies'),
  }
  const settingsLabel = language === 'ru'
    ? 'Настройки cookie'
    : language === 'tr'
      ? 'Çerez ayarları'
      : language === 'uk'
        ? 'Налаштування cookie'
        : 'Cookie settings'

  return (
    <>
      <PageSEO
        title={page.title}
        description={page.description}
        path={p(PATHS[kind])}
        jsonLd={{
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: page.title,
          description: page.description,
          dateModified: '2026-11-03',
          publisher: {
            '@type': 'Organization',
            name: localized.operator,
            url: 'https://lumiva.agency/',
            email: localized.email,
          },
        }}
      />
      <header className="page-hero policy-hero">
        <div className="wrap">
          <div className="crumbs">
            <Link to={p('/')}>{t('crumbs.home')}</Link>
            <span className="sep">/</span>
            <span>{page.title}</span>
          </div>
          <div className="page-hero-grid">
            <div>
              <div className="page-eyebrow">Lumiva Agency · Legal information</div>
              <h1 className="page-title">{page.title}</h1>
              <p>{page.updated}</p>
            </div>
            <aside className="page-hero-side policy-summary">
              <p>{page.intro}</p>
              <div className="policy-facts">
                <div>
                  <span>{language === 'ru' ? 'Оператор' : language === 'tr' ? 'İşletme' : language === 'uk' ? 'Оператор' : 'Operator'}</span>
                  <strong>{localized.operator}</strong>
                </div>
                <div>
                  <span>{language === 'ru' ? 'Сайт' : language === 'tr' ? 'Web sitesi' : language === 'uk' ? 'Сайт' : 'Website'}</span>
                  <strong>lumiva.agency</strong>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </header>

      <main className="policy-page">
        <section className="policy-section">
          <div className="wrap policy-layout policy-layout--solo">
            <div className="policy-content">
              {page.sections.map((section, index) => (
                <LegalSectionContent key={section.title} section={section} index={index} />
              ))}

              {kind === 'cookies' && (
                <div className="policy-contact-panel">
                  <div>
                    <span>{language === 'ru' ? 'Выбор cookie' : language === 'tr' ? 'Çerez tercihi' : language === 'uk' ? 'Вибір cookie' : 'Cookie choice'}</span>
                    <button type="button" className="cookie-settings-link" onClick={openCookieSettings}>
                      {settingsLabel}
                    </button>
                  </div>
                </div>
              )}

              <div className="policy-contact-panel">
                <div>
                  <span>{language === 'ru' ? 'Контакт' : language === 'tr' ? 'İletişim' : language === 'uk' ? 'Контакт' : 'Contact'}</span>
                  <a href={`mailto:${localized.email}`}>{localized.email}</a>
                </div>
                <div>
                  <span>{language === 'ru' ? 'Телефон' : language === 'tr' ? 'Telefon' : language === 'uk' ? 'Телефон' : 'Phone'}</span>
                  <a href="tel:+905075782039">{localized.phone}</a>
                </div>
                <div>
                  <span>{language === 'ru' ? 'Местонахождение' : language === 'tr' ? 'Konum' : language === 'uk' ? 'Місцезнаходження' : 'Location'}</span>
                  <span>{localized.location}</span>
                </div>
              </div>

              <nav className="legal-related-links" aria-label="Related legal pages">
                {alternateKinds.map((related) => (
                  <Link key={related} to={p(PATHS[related])} className="btn btn-ghost">
                    {linkLabel[related]}
                    <span className="arrow">↗</span>
                  </Link>
                ))}
                {kind !== 'cookies' && (
                  <button type="button" className="btn btn-ghost" onClick={openCookieSettings}>
                    {settingsLabel}
                  </button>
                )}
              </nav>
            </div>
          </div>
        </section>
      </main>
    </>
  )
}
