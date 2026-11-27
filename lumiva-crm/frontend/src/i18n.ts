import i18n from "i18next";
import { initReactI18next } from "react-i18next";

const STORAGE_KEY = "lumiva_lang";
type Lang = "ru" | "en" | "tr" | "uk";
const LANGS_ALL: Lang[] = ["ru", "en", "tr", "uk"];

/**
 * Язык при загрузке: ?lang=xx в адресе (ссылка вида crm.lumiva.agency/?lang=uk — запоминается),
 * иначе сохранённый выбор, иначе украинский для браузеров с украинским языком, иначе русский.
 */
function detectInitialLang(): Lang {
  if (typeof window === "undefined") return "ru";
  try {
    const q = new URLSearchParams(window.location.search).get("lang") as Lang | null;
    if (q && LANGS_ALL.includes(q)) {
      localStorage.setItem(STORAGE_KEY, q);
      return q;
    }
  } catch {
    /* нет доступа к URL/хранилищу */
  }
  const saved = localStorage.getItem(STORAGE_KEY) as Lang | null;
  if (saved && LANGS_ALL.includes(saved)) return saved;
  const nav = (navigator.languages?.[0] || navigator.language || "").toLowerCase();
  if (nav.startsWith("uk")) return "uk";
  return "ru";
}
const initialLang: Lang = detectInitialLang();

/**
 * Переводы грузятся отдельными файлами и только нужные: раньше все три языка (~3 МБ) были
 * вшиты в основной бандл и разбирались при каждой загрузке сайта. Цепочка запасных языков
 * та же, что в fallbackLng: tr → en → ru, en → ru.
 */
const loaders: Record<Lang, () => Promise<{ default: Record<string, unknown> }>> = {
  ru: () => import("./locales/ru/translation.json"),
  en: () => import("./locales/en/translation.json"),
  tr: () => import("./locales/tr/translation.json"),
  uk: () => import("./locales/uk/translation.json"),
};
/**
 * uk (2026-11-23): переведена публичная часть сайта (landing, publicPages); внутренние разделы CRM пока
 * берутся из русского — переводятся следующим этапом (md/uk_translation_plan.md).
 */
const CHAIN: Record<Lang, Lang[]> = { ru: ["ru"], en: ["en", "ru"], tr: ["tr", "en", "ru"], uk: ["uk", "ru"] };

i18n.use(initReactI18next).init({
  resources: {},
  partialBundledLanguages: true,
  lng: initialLang,
  /** tr: prefer English for missing keys, then Russian; en: then Russian */
  fallbackLng: {
    tr: ["en", "ru"],
    en: ["ru"],
    uk: ["ru"],
    ru: [],
    default: ["ru"],
  },
  interpolation: {
    escapeValue: false,
  },
});

/** <html lang> следует за языком интерфейса — для поисковиков и экранных дикторов. */
i18n.on("languageChanged", (lng) => {
  if (typeof document !== "undefined") document.documentElement.lang = (lng || "ru").slice(0, 2);
});

/** Догрузить язык и его запасные языки (однократно). */
export async function ensureLanguageLoaded(lang: Lang): Promise<void> {
  await Promise.all(
    CHAIN[lang].map(async (l) => {
      if (i18n.hasResourceBundle(l, "translation")) return;
      const mod = await loaders[l]();
      i18n.addResourceBundle(l, "translation", mod.default, true, true);
    }),
  );
}

/** Отрисовка приложения ждёт этот промис, чтобы не показать ключи вместо текста. */
export const i18nReady: Promise<void> = ensureLanguageLoaded(initialLang)
  .then(() => {
    // addResourceBundle после init — переподтверждаем язык, чтобы подписчики перечитали тексты.
    return i18n.changeLanguage(initialLang).then(() => undefined);
  })
  .catch((e) => {
    console.error("Cannot load translations", e);
  });

export const setAppLanguage = async (lang: Lang) => {
  await ensureLanguageLoaded(lang).catch(() => {});
  await i18n.changeLanguage(lang);
  if (typeof window !== "undefined") {
    localStorage.setItem(STORAGE_KEY, lang);
  }
};

export default i18n;
