import { Link } from 'react-router-dom';
import { css } from '../lib/css.js';

export const SERIF = "'Cormorant Garamond',Georgia,serif";
const TINTS = [['#d6ccb8', '#6b6457'], ['#cfc4ae', '#5d574c'], ['#c9bea7', '#4f4a40'], ['#d1c7b2', '#5d574c']];

/** Фото из CRM; пока его нет — спокойная заливка с подписью */
export function Photo({ url, label, tint = 0, style = '', dark = false, children, className }) {
  const [bg, fg] = dark ? ['#163f34', 'rgba(255,255,255,.5)'] : TINTS[tint % TINTS.length];
  return (
    <div className={className} style={css(`position:relative;overflow:hidden;background:${bg};color:${fg};display:flex;align-items:center;justify-content:center;text-align:center;font-size:13px;${style}`)}>
      {url ? <img src={url} alt={label} loading="lazy" style={css('position:absolute;inset:0;width:100%;height:100%;object-fit:cover')} /> : <span aria-hidden="true">{label}</span>}
      {children}
    </div>
  );
}
export const Kicker = ({ children, light, style = '' }) => <div style={css(`font-size:12px;letter-spacing:.28em;text-transform:uppercase;color:${light ? '#e6d3ac' : '#8a6a3a'};${style}`)}>{children}</div>;
export const Title = ({ as: T = 'h2', size = 42, weight = 500, children, style = '', ...p }) => <T {...p} style={css(`margin:0;font-family:${SERIF};font-weight:${weight};font-size:${size}px;line-height:1.08;color:#0e3b30;overflow-wrap:break-word;${style}`)}>{children}</T>;
export const Small = ({ children, style = '' }) => <div style={css(`font-size:12.5px;color:#4f5a54;line-height:1.55;${style}`)}>{children}</div>;
export const Cap = ({ children, style = '' }) => <div style={css(`font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#6b6457;${style}`)}>{children}</div>;

const BTN = 'display:inline-flex;align-items:center;justify-content:center;gap:10px;text-decoration:none;text-align:center;font:700 13px Manrope,sans-serif;letter-spacing:.14em;text-transform:uppercase;cursor:pointer;box-sizing:border-box;';
const LOOK = {
  main: 'height:52px;padding:0 26px;border:0;background:#0e3b30;color:#fff;',
  line: 'height:52px;padding:0 24px;border:1px solid #0e3b30;background:none;color:#0e3b30;',
  gold: 'height:52px;padding:0 26px;border:0;background:#e6d3ac;color:#0a2a22;',
  goldLine: 'height:52px;padding:0 24px;border:1px solid #e6d3ac;background:none;color:#e6d3ac;',
  whiteLine: 'height:52px;padding:0 24px;border:1px solid rgba(255,255,255,.6);background:transparent;color:#fff;',
};
export function Btn({ to, href, look = 'main', small, style = '', children, ...p }) {
  const s = css(`${BTN}${LOOK[look]}${small ? 'height:44px;padding:0 16px;font-size:12px;letter-spacing:.12em;' : ''}${p.disabled ? 'opacity:.45;cursor:default;' : ''}${style}`);
  if (to) return <Link to={to} style={s}>{children}</Link>;
  if (href) return <a href={href} target="_blank" rel="noopener noreferrer" style={s}>{children}</a>;
  return <button type="button" {...p} style={s}>{children}</button>;
}
export const More = ({ to, children }) => <Link to={to} style={css('font-size:13px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;text-decoration:none;border-bottom:1px solid #0e3b30;padding-bottom:4px')}>{children}</Link>;
export const Chip = ({ on, children, style = '', ...p }) => <button type="button" aria-pressed={on} {...p} style={css(`height:42px;padding:0 16px;border:1px solid ${on ? '#0e3b30' : '#d8cfbd'};background:${on ? '#0e3b30' : 'transparent'};color:${on ? '#fff' : '#0e3b30'};font:700 13px Manrope,sans-serif;cursor:pointer;${style}`)}>{children}</button>;

export function Stepper({ value, onChange, min = 0, max = 99, less, more, size = 44 }) {
  const b = (d, off, label, t) => <button type="button" onClick={() => onChange(value + d)} disabled={off} aria-label={label} style={css(`width:${size}px;height:${size}px;border:1px solid #c9bfa9;background:#fff;font-size:18px;color:${off ? '#b9b1a0' : '#0e3b30'};cursor:${off ? 'default' : 'pointer'};padding:0`)}>{t}</button>;
  return (
    <div style={css('display:flex;align-items:center;gap:12px')}>
      {b(-1, value <= min, less, '−')}
      <span aria-live="polite" style={css(`font-family:${SERIF};font-size:26px;min-width:20px;text-align:center`)}>{value}</span>
      {b(1, value >= max, more, '+')}
    </div>
  );
}
const INPUT = 'width:100%;height:48px;box-sizing:border-box;border:1px solid #c9bfa9;border-radius:0;background:#fff;padding:0 12px;font:500 15px Manrope,sans-serif;color:#1d2622';
/** Подпись + поле. as="select" | "textarea" */
export function Field({ label, as: T = 'input', style = '', onValue, children, hint, ...p }) {
  return (
    <label style={css(`display:flex;flex-direction:column;gap:6px;font-size:13px;color:#4f5a54;min-width:0;${style}`)}>
      <span>{label}{p.required ? ' *' : ''}</span>
      <T {...p} onChange={(e) => onValue(e.target.value)} style={css(T === 'textarea' ? `${INPUT};height:auto;min-height:90px;padding:10px 12px;resize:vertical` : INPUT)}>{children}</T>
      {hint && <span style={css('font-size:12px')}>{hint}</span>}
    </label>
  );
}
const NOTE = { ok: '#e2efe7;color:#175c3d', warn: '#f6ecd9;color:#7a4a09', bad: '#fbe9e4;color:#9a2a12', plain: '#f4efe5;color:#2b3530' };
export const Note = ({ kind = 'plain', children, style = '' }) => <div className="st" role={kind === 'bad' ? 'alert' : 'status'} style={css(`padding:12px 14px;font-size:13.5px;line-height:1.55;background:${NOTE[kind]};${style}`)}>{children}</div>;
export const Tag = ({ kind = 'ok', children }) => <span style={css(`font-size:12px;font-weight:700;letter-spacing:.06em;padding:4px 10px;white-space:nowrap;background:${NOTE[kind]}`)}>{children}</span>;
export const Row = ({ label, children, last }) => <div style={css(`display:flex;justify-content:space-between;gap:16px;padding:10px 0;border-top:1px solid #efe9de;font-size:14px;${last ? 'border-bottom:1px solid #efe9de' : ''}`)}><span style={css('color:#6b6457')}>{label}</span><span style={css('text-align:right')}>{children}</span></div>;
export const Loading = ({ text = 'Загружаем…' }) => <div role="status" style={css('padding:56px 0;text-align:center;font-size:15px;color:#4f5a54')}>{text}</div>;
export const Failed = ({ error, retry }) => <div role="alert" style={css('padding:40px 24px;background:#fff;text-align:center;font-size:15px;color:#4f5a54')}><p style={css('margin:0')}>{error.message}</p>{retry && <Btn look="line" small onClick={retry} style="margin-top:16px">Повторить</Btn>}</div>;
export const Empty = ({ children }) => <div style={css('padding:40px 24px;background:#fff;text-align:center;color:#4f5a54;font-size:15px;line-height:1.6')}>{children}</div>;
