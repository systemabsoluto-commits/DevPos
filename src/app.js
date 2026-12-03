/* Estado de la app, textos, avisos, ventanas emergentes y guardado. Las vistas viven en views/. */
import { T } from './i18n.js';
import { store } from './store/index.js';
import { debounce } from './lib/util.js';

export const S = {
  settings: null,
  catalog: null,
  cart: [], cust: '', discount: null,
  shift: null,      /* turno abierto o null */
  orders: [],       /* órdenes del turno abierto */
  events: []        /* eventos del turno abierto (cajón sin venta, anulaciones…) */
};
export const app = { view: 'order', unlocked: false };
export const ui = {};

export const t = k => (T[S.settings?.lang] || T.es)[k] ?? T.es[k] ?? k;
export const dict = () => T[S.settings?.lang] || T.es;

export const $ = id => document.getElementById(id);
export const main = () => $('main');
export const layer = () => $('layer');

export function toast(msg, kind = '') {
  const d = document.createElement('div');
  d.className = 'toast ' + kind;
  d.textContent = msg;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), kind === 'error' ? 4500 : 1800);
}

/* Mensaje entendible para un error que viene de Rust ("CODIGO: detalle") o del navegador. */
export function errText(e) {
  const code = e?.code || '';
  const known = {
    SHIFT_CLOSED: 'errShiftClosed', SHIFT_ALREADY_OPEN: 'errShiftOpen', NO_PRINTER: 'errNoPrinter',
    NO_PRINTER_IN_BROWSER: 'errBrowserPrint', PRINTER_NOT_FOUND: 'errPrinterNotFound', PRINTER_OFFLINE: 'errPrinterOffline',
    PRINT_FAILED: 'errPrintFailed', INVALID_ORDER: 'errInvalidOrder', ONLY_ON_WINDOWS: 'errOnlyWindows',
    TG_BAD_TOKEN: 'errTgBadToken', TG_NO_CHAT: 'errTgNoChat', TG_OFFLINE: 'errTgOffline', TG_FAILED: 'errTgFailed'
  };
  const base = known[code] ? t(known[code]) : t('errGeneric');
  const detail = String(e?.message || e || '').replace(/^[A-Z_]+:\s*/, '');
  return detail && detail !== code ? `${base} (${detail})` : base;
}

/* ---------- vistas y ventanas ---------- */
const views = {};
export const registerView = (name, mod) => { views[name] = mod; };
export const currentView = () => views[app.view];

export function render() {
  views._top.render();
  views[app.view].render();
}

let modal = null;
export const modalOpen = () => !!modal;
export const modalIs = m => modal === m;

/* m = {draw(), click?(e), input?(e), change?(e), key?(e), dismissable?} */
export function openModal(m) {
  modal = m;
  m.draw();
}
export function redrawModal() { if (modal) modal.draw(); }
export function closeModal() {
  modal = null;
  layer().innerHTML = '';
  for (const k of Object.keys(ui)) delete ui[k];
}
export function modalHtml({ title, body, foot = '', cls = '', label }) {
  return `<div class="scrim" data-close><div class="modal ${cls}" role="dialog" aria-modal="true" aria-label="${label || ''}">
    <div class="mhead"><h3>${title}</h3><button type="button" class="x" data-close aria-label="${t('cancel')}">×</button></div>
    <div class="mbody">${body}</div>${foot ? `<div class="mfoot">${foot}</div>` : ''}</div></div>`;
}

export function wireEvents() {
  const m = main(), l = layer();
  m.addEventListener('click', e => currentView().click?.(e));
  m.addEventListener('input', e => currentView().input?.(e));
  m.addEventListener('change', e => currentView().change?.(e));
  l.addEventListener('click', e => {
    if (!modal) return;
    const onScrim = e.target.classList.contains('scrim');
    if ((onScrim && modal.dismissable !== false) || e.target.closest('button[data-close]')) {
      const onClose = modal.onClose; closeModal(); onClose?.(); return;
    }
    modal.click?.(e);
  });
  l.addEventListener('input', e => modal?.input?.(e));
  l.addEventListener('change', e => modal?.change?.(e));
  document.addEventListener('keydown', e => {
    if (modal?.key?.(e)) return;
    if (e.key === 'Escape' && modal && modal.dismissable !== false) { const onClose = modal.onClose; closeModal(); onClose?.(); }
  });
}

/* ---------- guardado ---------- */
export async function persist(key, value) {
  try { await store.kvSet(key, value); return true; } catch (e) { toast(t('saveFailed') + ' ' + errText(e), 'error'); return false; }
}
export const saveSettings = () => persist('settings', S.settings);
export const saveCatalog = () => persist('catalog', S.catalog);
/* La orden en curso se guarda para no perderla si se cierra o se va la luz. */
export const saveDraft = debounce(() => persist('draft', { cart: S.cart, cust: S.cust, discount: S.discount }), 400);

export async function reloadShift() {
  if (!S.shift) { S.orders = []; S.events = []; return; }
  const d = await store.shiftData(S.shift.id);
  if (!d.shift || d.shift.closedAt != null) { S.shift = null; S.orders = []; S.events = []; return; }
  S.shift = d.shift; S.orders = d.orders; S.events = d.events;
}

export const nextOrderNumber = () => S.orders.reduce((m, o) => Math.max(m, o.number), 0) + 1;

export async function logEvent(type, data) {
  try { await store.addEvent(type, data); if (S.shift) S.events.push({ type, data, ts: Date.now(), shiftId: S.shift.id }); } catch (e) { /* el registro nunca debe frenar la venta */ }
}
