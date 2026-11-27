/**
 * Реквизиты продавца Lumiva CRM — ОДНО место для Terms / Privacy / Refund / подвала сайта.
 * Сервис продаёт украинский ФОП (с 2026-11-22; Paddle — Merchant of Record для международных
 * оплат). Тексты страниц берут значения через i18n-интерполяцию {{seller}}, {{sellerDetails}}.
 */
export const LEGAL_ENTITY = {
  /** ПІБ ФОП точно как в ЄДР (используется в ru/uk-текстах) */
  fullNameUk: 'Фомін Владислав Сергійович',
  /** То же латиницей, как в загранпаспорте (en/tr-тексты) */
  fullNameLatin: 'Vladyslav Fomin',
  /** Город регистрации ФОП */
  city: { ru: '', en: '', tr: '', uk: '' },
  /** Номер записи / код в ЄДР — показываем, если заполнен */
  registryNumber: '',
  email: 'info@lumiva.agency',
};

export function legalVars(lang: string): { seller: string; sellerDetails: string; email: string } {
  const L = LEGAL_ENTITY;
  const lng = lang === 'ru' || lang === 'tr' || lang === 'uk' ? lang : 'en';
  const city = L.city[lng];
  const seller =
    lng === 'uk'
      ? `ФОП ${L.fullNameUk} (Україна)`
      : lng === 'ru'
      ? `ФЛП ${L.fullNameUk} (Украина)`
      : lng === 'tr'
        ? `${L.fullNameLatin}, şahıs girişimcisi (FOP), Ukrayna`
        : `${L.fullNameLatin}, sole proprietor (FOP), Ukraine`;
  const parts: string[] = [seller];
  if (city) parts.push(city);
  if (L.registryNumber) {
    parts.push(lng === 'uk' ? `запис в ЄДР № ${L.registryNumber}` : lng === 'ru' ? `запись в ЕГР № ${L.registryNumber}` : lng === 'tr' ? `Ukrayna ticaret sicil no. ${L.registryNumber}` : `Ukrainian State Register no. ${L.registryNumber}`);
  }
  parts.push(`e-mail: ${L.email}`);
  return { seller, sellerDetails: parts.join(' · '), email: L.email };
}
