/* Pantalla de venta: menú con fotos a la izquierda, orden en curso a la derecha.
   Si no hay turno abierto, primero pide el fondo de caja para abrirlo. */
import { S, t, ui, main, layer, render, toast, errText, openModal, closeModal, modalHtml, saveDraft, nextOrderNumber, logEvent, reloadShift } from '../app.js';
import { store } from '../store/index.js';
import { esc } from '../lib/util.js';
import { money, toCents, totals, lineUnit, centsToInput } from '../lib/money.js';
import { imgUrl } from '../data/seed.js';
import { askPin } from './pin.js';
import { openPay } from './pay.js';
import { openDrawer, hasPrinter } from '../printing.js';

let curCat = 'all';
let opening = false;

const initials = n => n.split(/\s+/).filter(w => w.length > 2 || /^[A-Z0-9]/.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase() || (n[0] || '?');
export const picHtml = (i, cls = '') => {
  const url = imgUrl(i.img);
  return url ? `<div class="pic photo ${cls}" style="background-image:url('${url}')"></div>` : `<div class="pic c${i.color || 1} ${cls}">${esc(initials(i.name))}</div>`;
};

function renderOpenShift() {
  main().innerHTML = `<section class="view"><div class="page"><div class="wrap" style="max-width:480px">
    <div class="panel form openshift">
      <h2>${t('openShift')}</h2>
      <p class="hint" style="margin:0">${t('openShiftHint')}</p>
      <label>${t('startCash')}<input class="field num big-input" id="startCash" inputmode="decimal" value="${centsToInput(S.settings.float)}" autocomplete="off"></label>
      <button type="button" class="btn primary" id="openShiftBtn" ${opening ? 'disabled' : ''}>${t('openShiftBtn')}</button>
    </div></div></div></section>`;
}

export const orderView = {
  render() {
    if (!S.shift) { renderOpenShift(); return; }
    const { cats, items: all } = S.catalog;
    if (curCat !== 'all' && !cats.some(c => c.id === curCat)) curCat = 'all';
    const items = all.filter(i => curCat === 'all' || i.cat === curCat);
    const tt = totals(S.cart, S.settings.tax, S.discount);
    main().innerHTML = `<section class="view order">
    <div class="menu">
      <div class="cats">${[{ id: 'all', name: t('all') }, ...cats].map(c => `<button type="button" class="chip" data-cat="${c.id}" aria-pressed="${curCat === c.id}">${esc(c.name)}</button>`).join('')}</div>
      <div class="grid">${items.map(i => `<button type="button" class="tile" data-item="${i.id}">${picHtml(i)}<div class="meta"><span class="nm">${esc(i.name)}</span>${i.price ? `<span class="pr num">${money(i.price)}</span>` : `<span class="noprice">${t('noPrice')}</span>`}${i.groupIds.length ? `<span class="hasmods">${i.groupIds.length} ${t('options')}</span>` : ''}</div></button>`).join('')}</div>
    </div>
    <aside class="ticket">
      <div class="thead"><h2>${t('ticket')} <span class="num">#${nextOrderNumber()}</span></h2>
        <input class="field" id="cust" placeholder="${t('customer')}" value="${esc(S.cust)}" autocomplete="off" maxlength="40">
        <div class="trow"><button type="button" class="btn sm" data-drawer>${t('drawerBtn')}</button>${S.settings.discOn ? `<button type="button" class="btn sm" data-disc ${S.cart.length ? '' : 'disabled'}>${t('discount')}</button>` : ''}</div></div>
      <div class="lines">${S.cart.length ? S.cart.map((l, ix) => `<div class="line">
          <div class="qty"><button type="button" data-dec="${ix}" aria-label="-">−</button><b class="num">${l.qty}</b><button type="button" data-inc="${ix}" aria-label="+">+</button></div>
          <button type="button" class="ldesc" data-edit="${ix}"><div class="nm">${esc(l.name)}</div>${l.mods.length ? `<div class="mods">${l.mods.map(m => esc(m.name) + (m.price ? ` (+${money(m.price)})` : '')).join(', ')}</div>` : ''}${l.note ? `<div class="note">“${esc(l.note)}”</div>` : ''}<div class="edit">${t('edit')}</div></button>
          <div class="lamt num">${money(lineUnit(l) * l.qty)}</div></div>`).join('') : `<div class="empty">${t('emptyT')}</div>`}</div>
      <div class="totals num"><div><span>${t('sub')}</span><span>${money(tt.sub)}</span></div>${tt.disc ? `<div class="disc"><span>${t('discount')}${S.discount.type === 'pct' ? ' (' + S.discount.value + '%)' : ''}</span><span>−${money(tt.disc)}</span></div>` : ''}<div><span>${t('tax')} (${S.settings.tax}%)</span><span>${money(tt.tax)}</span></div><div class="grand"><span>${t('total')}</span><span>${money(tt.total)}</span></div></div>
      <div class="tactions"><button type="button" class="btn" id="clearCart" ${S.cart.length ? '' : 'disabled'}>${t('clear')}</button><button type="button" class="btn primary" id="chargeBtn" ${S.cart.length ? '' : 'disabled'}>${t('charge')} ${S.cart.length ? money(tt.total) : ''}</button></div>
    </aside></section>`;
  },
  async click(e) {
    if (!S.shift) {
      if (e.target.closest('#openShiftBtn') && !opening) {
        opening = true; orderView.render();
        try {
          S.shift = await store.openShift(toCents(document.getElementById('startCash')?.value ?? S.settings.float));
          await reloadShift();
          toast(t('shiftOpened'));
        } catch (err) {
          toast(errText(err), 'error');
          if (err.code === 'SHIFT_ALREADY_OPEN') { const b = await store.bootstrap(); S.shift = b.openShift; await reloadShift(); }
        } finally { opening = false; render(); }
      }
      return;
    }
    const c = e.target.closest('[data-cat]'); if (c) { curCat = c.dataset.cat; orderView.render(); return; }
    const it = e.target.closest('[data-item]');
    if (it) {
      const item = S.catalog.items.find(i => i.id === it.dataset.item); if (!item) return;
      if (item.groupIds.some(id => S.catalog.groups.some(g => g.id === id))) openItem(item, null);
      else addLine({ itemId: item.id, name: item.name, qty: 1, base: item.price, mods: [], note: '' });
      return;
    }
    const inc = e.target.closest('[data-inc]'); if (inc) { S.cart[+inc.dataset.inc].qty++; changed(); return; }
    const dec = e.target.closest('[data-dec]');
    if (dec) { const ix = +dec.dataset.dec; S.cart[ix].qty--; if (S.cart[ix].qty < 1) S.cart.splice(ix, 1); if (!S.cart.length) S.discount = null; changed(); return; }
    const ed = e.target.closest('[data-edit]');
    if (ed) { const l = S.cart[+ed.dataset.edit]; const item = S.catalog.items.find(i => i.id === l.itemId); if (item) openItem(item, +ed.dataset.edit); else toast(t('itemGone')); return; }
    if (e.target.closest('[data-drawer]')) {
      askPin(async () => {
        logEvent('nosale');
        if (!hasPrinter()) { toast(t('drawerNoPrinter')); return; }
        try { await openDrawer(); toast(t('drawerOpened')); } catch (err) { toast(errText(err), 'error'); }
      });
      return;
    }
    if (e.target.closest('[data-disc]')) { askPin(openDisc); return; }
    if (e.target.closest('#clearCart')) { S.cart = []; S.cust = ''; S.discount = null; changed(); return; }
    if (e.target.closest('#chargeBtn')) { if (S.cart.length) openPay(); }
  },
  input(e) { if (e.target.id === 'cust') { S.cust = e.target.value; saveDraft(); } }
};

function changed() { saveDraft(); orderView.render(); }

function addLine(l) {
  const same = S.cart.find(x => x.itemId === l.itemId && !x.note && !l.note && x.base === l.base && JSON.stringify(x.mods) === JSON.stringify(l.mods));
  if (same) same.qty += l.qty; else S.cart.push(l);
  changed();
}

/* ---------- producto con modificadores ---------- */
function openItem(item, editIx) {
  const groups = item.groupIds.map(id => S.catalog.groups.find(g => g.id === id)).filter(Boolean);
  const existing = editIx != null ? S.cart[editIx] : null;
  const sel = {}; groups.forEach(g => { sel[g.id] = new Set(); });
  if (existing) existing.mods.forEach(m => { const g = groups.find(g => g.name === m.g); if (g) { const o = g.opts.find(o => o.name === m.name); if (o) sel[g.id].add(o.id); } });
  else groups.forEach(g => { if (g.req && !g.multi && g.opts[0]) sel[g.id].add(g.opts[0].id); });
  Object.assign(ui, { item, groups, sel, qty: existing ? existing.qty : 1, note: existing ? existing.note : '', editIx });
  openModal(itemModal);
}
const itemMods = () => { const out = []; ui.groups.forEach(g => g.opts.forEach(o => { if (ui.sel[g.id].has(o.id)) out.push({ g: g.name, name: o.name, price: o.price }); })); return out; };
const keepNote = () => { const n = document.getElementById('inote'); if (n) ui.note = n.value; };

const itemModal = {
  draw() {
    const { item, groups, sel } = ui; const mods = itemMods(); const unit = item.price + mods.reduce((a, m) => a + m.price, 0);
    const ok = groups.every(g => !g.req || sel[g.id].size > 0);
    layer().innerHTML = modalHtml({
      title: `${esc(item.name)} <span class="num" style="color:var(--warm)">${money(item.price)}</span>`, label: esc(item.name),
      body: groups.map(g => `<div class="grp"><h4>${esc(g.name)} · ${g.multi ? t('pickAny') : t('pickOne')} ${g.req ? `<span class="req">${t('required')}</span>` : ''}</h4>
        <div class="opts">${g.opts.map(o => `<button type="button" class="opt" data-g="${g.id}" data-o="${o.id}" aria-pressed="${sel[g.id].has(o.id)}"><span>${esc(o.name)}</span>${o.price ? `<small class="num">+${money(o.price)}</small>` : ''}</button>`).join('')}</div></div>`).join('') +
        `<div class="grp"><h4>${t('note')}</h4><input class="field" id="inote" placeholder="${t('notePh')}" value="${esc(ui.note)}" autocomplete="off" maxlength="80"></div>
        <div class="grp"><h4>${t('qty')}</h4><div class="stepper"><button type="button" id="qm">−</button><b class="num" id="qv">${ui.qty}</b><button type="button" id="qp">+</button></div></div>`,
      foot: `${ui.editIx != null ? `<button type="button" class="btn danger" id="irem">${t('remove')}</button>` : ''}<button type="button" class="btn primary" id="iok" ${ok ? '' : 'disabled'}>${ui.editIx != null ? t('update') : t('add')} · <span class="num">${money(unit * ui.qty)}</span></button>`
    });
  },
  click(e) {
    const o = e.target.closest('[data-o]');
    if (o) {
      const g = ui.groups.find(g => g.id === o.dataset.g); const s = ui.sel[g.id];
      if (g.multi) { s.has(o.dataset.o) ? s.delete(o.dataset.o) : s.add(o.dataset.o); }
      else if (s.has(o.dataset.o) && !g.req) s.clear(); else { s.clear(); s.add(o.dataset.o); }
      keepNote(); itemModal.draw(); return;
    }
    if (e.target.closest('#qm')) { ui.qty = Math.max(1, ui.qty - 1); keepNote(); itemModal.draw(); return; }
    if (e.target.closest('#qp')) { ui.qty = Math.min(99, ui.qty + 1); keepNote(); itemModal.draw(); return; }
    if (e.target.closest('#irem')) { S.cart.splice(ui.editIx, 1); if (!S.cart.length) S.discount = null; closeModal(); changed(); return; }
    if (e.target.closest('#iok')) {
      const l = { itemId: ui.item.id, name: ui.item.name, qty: ui.qty, base: ui.item.price, mods: itemMods(), note: document.getElementById('inote').value.trim() };
      const ix = ui.editIx;
      closeModal();
      if (ix != null) { S.cart[ix] = l; changed(); } else addLine(l);
    }
  },
  key(e) { if (e.key === 'Enter' && e.target.id === 'inote') { document.getElementById('iok')?.click(); return true; } return false; }
};

/* ---------- descuento ---------- */
function openDisc() {
  const d = S.discount;
  Object.assign(ui, { type: d ? d.type : 'pct', val: d ? String(d.type === 'pct' ? d.value : (d.value / 100).toFixed(2)) : '' });
  openModal(discModal);
}
const discModal = {
  draw() {
    const quick = ui.type === 'pct' ? [['10', '10%'], ['15', '15%'], ['20', '20%'], ['100', t('courtesy')]] : [['1', '$1'], ['2', '$2'], ['5', '$5'], ['10', '$10']];
    layer().innerHTML = modalHtml({
      title: t('discount'), cls: 'narrow', label: t('discount'),
      body: `<div class="opts" style="grid-template-columns:1fr 1fr"><button type="button" class="opt" data-dt="pct" aria-pressed="${ui.type === 'pct'}">${t('pctOff')}</button><button type="button" class="opt" data-dt="amt" aria-pressed="${ui.type === 'amt'}">${t('amtOff')}</button></div>
        <div class="quick">${quick.map(([v, l]) => `<button type="button" class="btn sm" data-dq="${v}">${l}</button>`).join('')}</div>
        <input class="field num" id="dval" inputmode="decimal" placeholder="${ui.type === 'pct' ? '%' : '0.00'}" value="${esc(ui.val)}" autocomplete="off">`,
      foot: `${S.discount ? `<button type="button" class="btn danger" id="dremove">${t('removeDisc')}</button>` : ''}<button type="button" class="btn" data-close>${t('cancel')}</button><button type="button" class="btn primary" id="dapply">${t('apply')}</button>`
    });
  },
  click(e) {
    const dt = e.target.closest('[data-dt]'); if (dt) { ui.type = dt.dataset.dt; ui.val = ''; discModal.draw(); return; }
    const dq = e.target.closest('[data-dq]'); if (dq) { ui.val = ui.type === 'pct' ? dq.dataset.dq : (+dq.dataset.dq).toFixed(2); discModal.draw(); return; }
    if (e.target.closest('#dremove')) { S.discount = null; closeModal(); changed(); return; }
    if (e.target.closest('#dapply')) {
      const v = ui.type === 'pct' ? Math.min(100, Math.max(0, parseFloat(ui.val) || 0)) : toCents(ui.val);
      S.discount = v > 0 ? { type: ui.type, value: v } : null;
      closeModal(); changed();
    }
  },
  input(e) { if (e.target.id === 'dval') ui.val = e.target.value; }
};
