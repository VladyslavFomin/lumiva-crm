import type { i18n as I18n } from 'i18next';
import type { TFunction } from 'i18next';
import { saleStatusesSnapshot } from '../../hooks/useCrmDictionary';

/**
 * Название статуса продажи: своё название компании (Настройки → «Настройка CRM» → Продажи),
 * иначе перевод по умолчанию; неизвестные коды (Woo и т.п.) — «Другое».
 * Компонент, который это вызывает, должен сам вызвать useSaleStatuses(), чтобы перерисоваться после загрузки.
 */
export function translateSaleStatus(
  _t: TFunction,
  _i18n: I18n,
  status: string | null | undefined,
): string {
  return saleStatusesSnapshot().label(status);
}
