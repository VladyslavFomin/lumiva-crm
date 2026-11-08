const CONSENT_STORAGE_KEY = 'lumiva_cookie_consent_v2'
const OPEN_SETTINGS_EVENT = 'lumiva:open-cookie-settings'
const GOOGLE_TAG_ID = 'G-PY7330Q8X2'
const YANDEX_METRIKA_ID = 109183320

type ConsentChoice = 'accepted' | 'rejected' | null
type MetrikaQueue = ((...args: unknown[]) => void) & {
  a?: unknown[][]
  l?: number
}

declare global {
  interface Window {
    dataLayer?: unknown[][]
    gtag?: (...args: unknown[]) => void
    ym?: (...args: unknown[]) => void
    ['ga-disable-G-PY7330Q8X2']?: boolean
  }
}

let memoryChoice: ConsentChoice = null
let analyticsInitialized = false

export function getCookieConsent(): ConsentChoice {
  if (memoryChoice) return memoryChoice
  if (typeof window === 'undefined') return null

  try {
    const stored = window.localStorage.getItem(CONSENT_STORAGE_KEY)
    if (stored === 'accepted' || stored === 'rejected') {
      memoryChoice = stored
      return stored
    }
  } catch {
    return null
  }

  return null
}

export function setCookieConsent(choice: Exclude<ConsentChoice, null>) {
  memoryChoice = choice
  if (typeof window === 'undefined') return

  try {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, choice)
  } catch {
    // Keep the choice for this page session when browser storage is unavailable.
  }
}

export function hasAnalyticsConsent() {
  return getCookieConsent() === 'accepted'
}

export function initializeAnalytics() {
  if (typeof window === 'undefined' || !hasAnalyticsConsent() || analyticsInitialized) return

  analyticsInitialized = true
  window['ga-disable-G-PY7330Q8X2'] = false
  window.dataLayer = window.dataLayer || []
  const gtag = (...args: unknown[]) => window.dataLayer?.push(args)
  window.gtag = gtag
  gtag('js', new Date())
  gtag('config', GOOGLE_TAG_ID)

  if (!document.getElementById('lumiva-google-analytics')) {
    const googleScript = document.createElement('script')
    googleScript.id = 'lumiva-google-analytics'
    googleScript.async = true
    googleScript.src = `https://www.googletagmanager.com/gtag/js?id=${GOOGLE_TAG_ID}`
    document.head.appendChild(googleScript)
  }

  const metrika = ((...args: unknown[]) => {
    metrika.a?.push(args)
  }) as MetrikaQueue
  metrika.a = []
  metrika.l = Date.now()
  window.ym = metrika
  metrika(YANDEX_METRIKA_ID, 'init', {
    ssr: true,
    webvisor: true,
    clickmap: true,
    ecommerce: 'dataLayer',
    referrer: document.referrer,
    url: window.location.href,
    accurateTrackBounce: true,
    trackLinks: true,
  })

  if (!document.getElementById('lumiva-yandex-metrika')) {
    const yandexScript = document.createElement('script')
    yandexScript.id = 'lumiva-yandex-metrika'
    yandexScript.async = true
    yandexScript.src = 'https://mc.yandex.ru/metrika/tag.js'
    document.head.appendChild(yandexScript)
  }
}

export function disableAnalytics() {
  if (typeof window === 'undefined') return

  window['ga-disable-G-PY7330Q8X2'] = true
  window.ym = undefined
  analyticsInitialized = false

  const analyticsCookies = document.cookie
    .split(';')
    .map((cookie) => cookie.trim().split('=')[0])
    .filter((name) => /^(_ga|_gid|_gat|_ym_)/.test(name))

  analyticsCookies.forEach((name) => {
    document.cookie = `${name}=; Max-Age=0; path=/; SameSite=Lax`
  })
}

export function trackPageView(url: string, title: string) {
  if (!hasAnalyticsConsent()) return

  if (typeof window.gtag === 'function') {
    window.gtag('config', GOOGLE_TAG_ID, {
      page_path: url,
      page_location: window.location.href,
      page_title: title,
    })
  }

  if (typeof window.ym === 'function') {
    window.ym(YANDEX_METRIKA_ID, 'hit', window.location.href)
  }
}

export function openCookieSettings() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(OPEN_SETTINGS_EVENT))
  }
}

export const COOKIE_SETTINGS_EVENT = OPEN_SETTINGS_EVENT
