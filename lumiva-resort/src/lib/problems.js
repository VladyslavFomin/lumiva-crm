/** Почему номер нельзя забронировать на эти даты — словами для гостя */
export function problemText(p) {
  if (!p) return 'На эти даты цены нет. Выберите другие даты.';
  switch (p.code) {
    case 'too_many_guests': return 'Не подходит по числу гостей.';
    case 'no_occupancy': return 'Такой состав гостей в этот номер не размещается. Попробуйте другой номер.';
    case 'sold_out': case 'blocked': return 'На эти даты номера заняты. Выберите другие даты.';
    case 'min_stay': return `На эти даты — от ${p.value} ${p.value === 1 ? 'ночи' : 'ночей'}.`;
    case 'max_stay': return `На эти даты — не дольше ${p.value} ночей.`;
    case 'closed_arrival': return 'В этот день нет заезда. Сдвиньте дату заезда.';
    case 'closed_departure': return 'В этот день нет выезда. Сдвиньте дату выезда.';
    case 'release': return 'До заезда слишком мало времени. Позвоните нам или выберите дату позже.';
    default: return 'На эти даты онлайн-продажа закрыта. Выберите другие даты.';
  }
}
