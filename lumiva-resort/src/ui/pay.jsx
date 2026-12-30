import { useState } from 'react';
import { css } from '../lib/css.js';
import { post } from '../lib/api.js';
import { money } from '../lib/format.js';
import { Btn, Note } from './base.jsx';

/** Оплата идёт на странице платёжного провайдера отеля: данные карты этот сайт не видит */
export function PayButtons({ booking, dark }) {
  const [state, setState] = useState({});
  const m = booking.money;
  if (!m.payOnline) return null;
  const pay = (mode) => { setState({ busy: true }); post('guest/pay', { mode }).then((r) => { window.location.href = r.url; }).catch((e) => setState({ error: e.message })); };
  return (
    <div style={css('margin-top:16px')}>
      <div style={css(`display:flex;gap:10px;flex-wrap:wrap;${dark ? 'justify-content:center' : ''}`)}>
        {m.prepaymentLeft > 0 && m.prepaymentLeft < m.balance && <Btn look={dark ? 'gold' : 'main'} disabled={state.busy} onClick={() => pay('deposit')}>Предоплата {money(m.prepaymentLeft, booking.currency)}</Btn>}
        <Btn look={dark ? 'goldLine' : 'line'} disabled={state.busy} onClick={() => pay('full')}>Оплатить всё {money(m.balance, booking.currency)}</Btn>
      </div>
      {state.error && <Note kind="bad" style="margin-top:12px">{state.error}</Note>}
    </div>
  );
}
