/* Cobro y tickets. La venta se guarda primero (transacción en SQLite) y después se imprime;
   si la impresora falla, la venta ya está registrada y se puede reimprimir. */
import { S, t, ui, layer, render, toast, errText, openModal, closeModal, modalIs, modalHtml, saveDraft, reloadShift } from '../app.js';
import { store } from '../store/index.js';
import { esc, uuid } from '../lib/util.js';
import { money, toCents, totals, tipAmount, quickCash } from '../lib/money.js';
import { receiptDoc, kitchenDoc, docHtml } from '../lib/receipt.js';
import { printSale, printReceipt, printKitchen, hasPrinter } from '../printing.js';

const icoCard = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19M6 15h4"/></svg>';
const icoCash = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="6" width="19" height="12" rx="1.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9v6M18 9v6"/></svg>';

export function openPay() {
  /* El uuid se fija al abrir el cobro: si se toca "Confirmar" dos veces, la orden no se duplica. */
  Object.assign(ui, { method: null, tendered: '', tip: 'none', tipCustom: '', busy: false, uuid: uuid() });
  openModal(payModal);
}

function amounts() {
  const tt = totals(S.cart, S.settings.tax, S.discount);
  const tip = S.settings.tipsOn ? tipAmount(tt, ui.tip, ui.tipCustom) : 0;
  return { tt, tip, due: tt.total + tip };
}

const payModal = {
  draw(focusId) {
    const { tt, tip, due } = amounts();
    const tend = toCents(ui.tendered); const diff = tend - due;
    const can = !ui.busy && (ui.method === 'card' || (ui.method === 'cash' && ui.tendered !== '' && diff >= 0));
    const tipOpts = [['none', t('noTip')], ['10', '10%'], ['15', '15%'], ['20', '20%'], ['custom', t('other')]];
    layer().innerHTML = modalHtml({
      title: t('pay'), label: t('pay'),
      body: `<div class="paytotal num"><small>${t('total')}</small>${money(due)}${tip ? `<div class="hint paysplit">${money(tt.total)} + ${t('tip')} ${money(tip)}</div>` : ''}</div>
        ${S.settings.tipsOn ? `<div class="grp"><h4>${t('tip')}</h4><div class="tiprow">${tipOpts.map(([k, l]) => `<button type="button" class="opt" data-tip="${k}" aria-pressed="${ui.tip === k}">${l}</button>`).join('')}</div>${ui.tip === 'custom' ? `<input class="field num" id="tipc" inputmode="decimal" placeholder="0.00" value="${esc(ui.tipCustom)}" style="margin-top:8px" autocomplete="off">` : ''}</div>` : ''}
        <div><div class="hint" style="margin-bottom:8px">${t('howPay')}</div>
        <div class="methods"><button type="button" class="method" data-m="card" aria-pressed="${ui.method === 'card'}">${icoCard}${t('card')}</button><button type="button" class="method" data-m="cash" aria-pressed="${ui.method === 'cash'}">${icoCash}${t('cash')}</button></div></div>
        ${ui.method === 'card' ? `<p class="notice">${t('cardHint')}</p>` : ''}
        ${ui.method === 'cash' ? `<div class="form"><label>${t('received')}<input class="field num" id="tend" inputmode="decimal" placeholder="0.00" value="${esc(ui.tendered)}" autocomplete="off"></label>
          <div class="quick">${quickCash(due).map((v, i) => `<button type="button" class="btn sm num" data-q="${v}">${i === 0 ? t('exact') : money(v)}</button>`).join('')}</div>
          <div class="change ${diff >= 0 && ui.tendered !== '' ? 'ok' : ''}"><span>${diff < 0 && ui.tendered !== '' ? t('missing') : t('changeDue')}</span><b class="num">${ui.tendered === '' ? '—' : money(Math.abs(diff))}</b></div></div>` : ''}`,
      foot: `<button type="button" class="btn" data-close>${t('cancel')}</button><button type="button" class="btn primary" id="payok" ${can ? '' : 'disabled'}>${ui.busy ? t('saving') : t('confirm')}</button>`
    });
    if (focusId) { const f = document.getElementById(focusId); if (f) { f.focus(); const n = f.value.length; f.setSelectionRange(n, n); } }
  },
  click(e) {
    if (ui.busy) return;
    const m = e.target.closest('[data-m]'); if (m) { ui.method = m.dataset.m; payModal.draw(ui.method === 'cash' ? 'tend' : null); return; }
    const tp = e.target.closest('[data-tip]'); if (tp) { ui.tip = tp.dataset.tip; payModal.draw(ui.tip === 'custom' ? 'tipc' : null); return; }
    const q = e.target.closest('[data-q]'); if (q) { ui.tendered = (q.dataset.q / 100).toFixed(2); payModal.draw(); return; }
    if (e.target.closest('#payok')) confirmPay();
  },
  input(e) {
    if (e.target.id !== 'tend' && e.target.id !== 'tipc') return;
    const id = e.target.id; const pos = e.target.selectionStart;
    if (id === 'tend') ui.tendered = e.target.value; else ui.tipCustom = e.target.value;
    payModal.draw();
    const f = document.getElementById(id); if (f) { f.focus(); f.setSelectionRange(pos, pos); }
  },
  key(e) { if (e.key === 'Enter' && (e.target.id === 'tend' || e.target.id === 'tipc')) { document.getElementById('payok')?.click(); return true; } return false; }
};

async function confirmPay() {
  const { tt, tip, due } = amounts();
  const tendered = ui.method === 'cash' ? toCents(ui.tendered) : due;
  if (ui.method === 'cash' && tendered < due) return;
  const order = {
    uuid: ui.uuid, shiftId: S.shift.id, customer: S.cust.trim(), method: ui.method,
    lines: S.cart.map(l => ({ itemId: l.itemId, name: l.name, qty: l.qty, base: l.base, mods: l.mods.map(m => ({ g: m.g, name: m.name, price: m.price })), note: l.note || '' })),
    subtotal: tt.sub, discount: tt.disc, tax: tt.tax, tip, total: tt.total,
    tendered, change: tendered - due, taxRate: S.settings.tax, discountInfo: S.discount
  };
  ui.busy = true; payModal.draw();
  let saved;
  try {
    saved = await store.createOrder(order);
  } catch (err) {
    ui.busy = false;
    toast(errText(err), 'error');
    if (err.code === 'SHIFT_CLOSED') { closeModal(); await reloadShift(); render(); return; }
    if (modalIs(payModal)) payModal.draw();
    return;
  }
  if (!S.orders.some(o => o.uuid === saved.uuid)) S.orders.push(saved);
  S.cart = []; S.cust = ''; S.discount = null;
  saveDraft.flush();
  render();
  showSlips(saved, true);
  toast(t('orderAdded'));
  runPrint(saved);
}

async function runPrint(order) {
  ui.printState = hasPrinter() ? 'printing' : 'none'; ui.printErr = '';
  if (modalIs(slipsModal) && ui.order?.uuid === order.uuid) slipsModal.draw();
  if (!hasPrinter()) return;
  try { await printSale(order); ui2(order, 'done'); } catch (err) { ui2(order, 'error', errText(err)); }
}
function ui2(order, state, err = '') {
  if (!modalIs(slipsModal) || ui.order?.uuid !== order.uuid) { if (state === 'error') toast(err, 'error'); return; }
  ui.printState = state; ui.printErr = err; slipsModal.draw();
}

/* ---------- tickets (después de cobrar o desde reportes) ---------- */
export function showSlips(order, fresh) {
  for (const k of Object.keys(ui)) delete ui[k];
  Object.assign(ui, { order, fresh, printState: fresh ? (hasPrinter() ? 'printing' : 'none') : '', printErr: '' });
  openModal(slipsModal);
}

const slipsModal = {
  draw() {
    const o = ui.order;
    const st = {
      printing: `<p class="pstatus">${t('printing')}</p>`,
      done: `<p class="pstatus ok">${t('printedOk')}</p>`,
      error: `<p class="pstatus err">${esc(ui.printErr)} <button type="button" class="btn sm" id="retryPrint">${t('retry')}</button></p>`,
      none: `<p class="notice">${t('noPrinterNote')}</p>`
    }[ui.printState] || '';
    layer().innerHTML = modalHtml({
      title: `${t('done')} #${o.number}${ui.fresh ? ' · ' + (o.method === 'cash' ? t('paidCash') : t('paidCard')) : ''}${o.voidedAt ? ` <span class="pill voided">${t('voided')}</span>` : ''}`, cls: 'wide',
      body: `${ui.fresh && o.method === 'cash' ? `<div class="change ok bigchange"><span>${t('changeDue')}</span><b class="num">${money(o.change)}</b></div>` : ''}
        ${st}
        <div class="slips"><div><div class="slipcap">${t('receipt')}</div><div class="slip num">${docHtml(receiptDoc(o, S.settings, t), esc)}</div></div><div><div class="slipcap">${t('kitchen')}</div><div class="slip">${docHtml(kitchenDoc(o, S.settings, t), esc)}</div></div></div>`,
      foot: `${hasPrinter() ? `<button type="button" class="btn" id="rpReceipt">${t('reprintReceipt')}</button><button type="button" class="btn" id="rpKitchen">${t('reprintKitchen')}</button>` : ''}<button type="button" class="btn primary" data-close>${ui.fresh ? t('newOrder') : 'OK'}</button>`
    });
  },
  async click(e) {
    const o = ui.order;
    if (e.target.closest('#retryPrint')) { runPrint(o); return; }
    const which = e.target.closest('#rpReceipt') ? printReceipt : e.target.closest('#rpKitchen') ? printKitchen : null;
    if (!which) return;
    try { await which(o); toast(t('printedOk')); } catch (err) { toast(errText(err), 'error'); }
  }
};
