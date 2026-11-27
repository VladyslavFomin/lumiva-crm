import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './en.json'
import ru from './ru.json'
import tr from './tr.json'
import uk from './uk.json'

export type Lang = 'en' | 'ru' | 'tr' | 'uk'
export const LANGS: Lang[] = ['en', 'ru', 'tr', 'uk']

export function detectLangFromPath(path: string): Lang {
  if (path.startsWith('/ru')) return 'ru'
  if (path.startsWith('/tr')) return 'tr'
  if (path === '/uk' || path.startsWith('/uk/')) return 'uk'
  return 'en'
}

const initialLang: Lang =
  typeof window !== 'undefined'
    ? detectLangFromPath(window.location.pathname)
    : 'en'

i18next.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    ru: { translation: ru },
    tr: { translation: tr },
    uk: { translation: uk },
  },
  lng: initialLang,
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
})

export default i18next
