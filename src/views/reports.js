/* Reportes por turno: ventas, efectivo esperado en caja, anulaciones, cierre de turno (Z)
   y exportación a CSV para el contador. */
import { S, app, t, ui, main, layer, render, toast, errText, openModal, closeModal, modalHtml, reloadShift } from '../app.js';
import { store } from '../store/index.js';
import { esc, hhmm, dateTime, dayKey, dayStart } from '../lib/util.js';
import { money, toCents } from '../lib/money.js';
import { summarize, byDay } from '../lib/report.js';
import { shiftReportDoc, docHtml } from '../lib/receipt.js';
import { ordersCsv, linesCsv } from '../lib/csv.js';
import { askPin } from './pin.js';
import { queueClose } from '../telegram.js';
import { showSlips } from './pay.js';
import { printShiftReport, hasPrinter } from '../printing.js';

let selId = null;           /* turno que se está viendo (null = el abierto o el último) */
let shifts = [];
let data = null;            /* {shift, orders, events} del turno seleccionado */
let voidAsk = null;
let loading = false;
let mode = 'shift';          /* 'shift' = por turno, 'day' = por día (solo dueño) */
let dayOrders = [];
let expFrom = dayKey(Date.now() - 6 * 864e5), expTo = dayKey(Date.now());

async function load() {
  if (mode === 'day' && !app.ownerReports) mode = 'shift';  /* al salir de Reportes se vuelve a pedir el PIN */
  loading = true;
  if (mode === 'day') {
    try {
      const os = await store.ordersBetween(dayStart(expFrom), dayStart(expTo) + 864e5 + 3600e3 /* cambio de horario */);
      dayOrders = os.filter(o => { const k = dayKey(o.createdAt); return k >= expFrom && k <= expTo; });
    } catch (e) { toast(errText(e), 'error'); dayOrders = []; }
    loading = false;
    reportsView.draw();
    return;
  }
  try {
    shifts = await store.listShifts(60);
    if (selId == null || !shifts.some(s => s.id === selId)) selId = S.shift ? S.shift.id : shifts[0]?.id ?? null;
    data = selId != null ? await store.shiftData(selId) : null;
  } catch (e) { toast(errText(e), 'error'); data = null; }
  loading = false;
  reportsView.draw();
}

const isOpen = () => data?.shift && data.shift.closedAt == null;

export const reportsView = {
  render() { main().innerHTML = `<section class="view"><div class="page"><div class="wrap"><p class="hint">${t('loading')}</p></div></div></section>`; load(); },
  draw() {
    if (loading || app.view !== 'reports') return;
    const modes = `<div class="subtabs">${[['shift', t('byShift')], ['day', t('byDay')]].map(([k, l]) => `<button type="button" class="chip" data-mode="${k}" aria-pressed="${mode === k}">${l}</button>`).join('')}</div>`;
    if (mode === 'day') { drawDays(modes); return; }
    const sh = data?.shift;
    const head = `<div class="ph"><h2>${t('reports')}</h2>${modes}<div class="phactions">
      ${shifts.length ? `<select class="field" id="shiftSel" aria-label="${t('shift')}">${shifts.map(s => `<option value="${s.id}" ${s.id === selId ? 'selected' : ''}>${t('shift')} #${s.id} · ${dateTime(s.openedAt)}${s.closedAt == null ? ' · ' + t('openNow') : ''}</option>`).join('')}</select>` : ''}
      ${sh ? `<button type="button" class="btn warm" data-printrep>${isOpen() ? t('printX') : t('printZ')}</button>` : ''}
      ${isOpen() ? `<button type="button" class="btn danger" data-close-shift>${t('closeShift')}</button>` : ''}</div></div>`;
    const exp = `<div class="panel form exportp"><h3>${t('exportTitle')}</h3><div class="exprow">
      <label>${t('from')}<input type="date" class="field" id="expFrom" value="${expFrom}"></label>
      <label>${t('to')}<input type="date" class="field" id="expTo" value="${expTo}"></label>
      <button type="button" class="btn" data-export>${t('exportCsv')}</button></div><p class="hint" style="margin:0">${t('exportHint')}</p></div>`;
    if (!sh) { main().innerHTML = `<section class="view"><div class="page"><div class="wrap">${head}<p class="hint">${t('noShifts')}</p>${exp}</div></div></section>`; return; }

    const r = summarize(data.orders, data.events, sh.startCash);
    const os = data.orders.slice().sort((a, b) => b.createdAt - a.createdAt);
    const max = r.top[0] ? r.top[0][1] : 1;
    const diff = sh.closedAt != null && sh.countedCash != null ? sh.countedCash - r.expectedCash : null;
    main().innerHTML = `<section class="view"><div class="page"><div class="wrap">${head}
      <p class="hint shiftmeta">${t('opened')}: ${dateTime(sh.openedAt)}${sh.closedAt != null ? ' · ' + t('closed') + ': ' + dateTime(sh.closedAt) : ''} · ${t('startCash')}: ${money(sh.startCash)}</p>
      <div class="stats num">
        <div class="stat key"><small>${t('sales')}</small><b>${money(r.total)}</b></div>
        <div class="stat"><small>${t('cash')}</small><b>${money(r.cash)}</b></div>
        <div class="stat"><small>${t('card')}</small><b>${money(r.card)}</b></div>
        <div class="stat"><small>${t('orders')}</small><b>${r.n}</b></div>
        <div class="stat"><small>${t('avg')}</small><b>${money(r.avg)}</b></div>
        <div class="stat"><small>${t('taxCol')}</small><b>${money(r.tax)}</b></div>
        ${S.settings.tipsOn || r.tips ? `<div class="stat"><small>${t('tips')}</small><b>${money(r.tips)}</b></div>` : ''}${S.settings.discOn || r.disc ? `<div class="stat"><small>${t('discounts')}</small><b>${money(r.disc)}</b></div>` : ''}
        <div class="stat"><small>${t('noSale')}</small><b>${r.nosale}</b></div>
        <div class="stat"><small>${t('voidsN')}</small><b>${r.voids}</b></div>
        <div class="stat"><small>${t('drawer')}</small><b>${money(r.expectedCash)}</b><div class="hint">${t('drawerHint')}</div></div>
        ${diff != null ? `<div class="stat ${diff === 0 ? '' : 'warnstat'}"><small>${t('countedCash')}</small><b>${money(sh.countedCash)}</b><div class="hint">${diff === 0 ? t('exactCount') : (diff > 0 ? t('over') : t('short')) + ' ' + money(Math.abs(diff))}</div></div>` : ''}
      </div>
      <div class="split">
        <div class="panel"><h3>${t('top')}</h3>${r.top.length ? r.top.slice(0, 8).map(([n, q]) => `<div class="bar"><span>${esc(n)}</span><b class="num">${q}</b><div class="track"><div class="fill" style="width:${(q / max * 100).toFixed(1)}%"></div></div></div>`).join('') : `<p class="hint">${t('noOrders')}</p>`}</div>
        <div class="panel"><h3>${t('ordersList')}</h3>${os.length ? `<div class="tblwrap"><table class="num"><thead><tr><th>${t('num')}</th><th>${t('time')}</th><th>${t('name')}</th><th>${t('method')}</th><th style="text-align:right">${t('total')}</th><th></th></tr></thead><tbody>
          ${os.map(o => `<tr class="${o.voidedAt ? 'void' : ''}"><td>${o.number}</td><td>${hhmm(o.createdAt)}</td><td>${esc(o.customer || '—')}</td><td>${o.voidedAt ? `<span class="pill voided">${t('voided')}</span>` : `<span class="pill ${o.method}">${t(o.method)}</span>`}</td><td style="text-align:right">${money(o.total + o.tip)}</td>
            <td style="text-align:right"><button type="button" class="btn sm" data-see="${o.uuid}">${t('see')}</button> ${o.voidedAt || !isOpen() ? '' : `<button type="button" class="btn sm danger" data-void="${o.uuid}">${t('voidB')}</button>`}</td></tr>
            ${voidAsk === o.uuid ? `<tr><td colspan="6"><div class="confirm"><span>${t('voidQ')}</span>${['voidMistake', 'voidReturn', 'voidOther'].map(k => `<button type="button" class="btn sm danger" data-yesvoid="${o.uuid}" data-reason="${k}">${t(k)}</button>`).join('')}<button type="button" class="btn sm" data-novoid>${t('cancel')}</button></div></td></tr>` : ''}`).join('')}
        </tbody></table></div>` : `<p class="hint">${t('noOrders')}</p>`}</div>
      </div>${exp}</div></div></section>`;
  },
  click(e) {
    const md = e.target.closest('[data-mode]');
    if (md) {
      const go = () => { mode = md.dataset.mode; voidAsk = null; reportsView.render(); };
      if (md.dataset.mode === 'day' && !app.ownerReports) askPin(() => { app.ownerReports = true; go(); }); else go();
      return;
    }
    if (e.target.closest('[data-printrep]')) { showReport(); return; }
    if (e.target.closest('[data-close-shift]')) { askPin(openCloseShift); return; }
    const s = e.target.closest('[data-see]'); if (s) { const o = data.orders.find(o => o.uuid === s.dataset.see); if (o) showSlips(o, false); return; }
    const v = e.target.closest('[data-void]'); if (v) { voidAsk = v.dataset.void; reportsView.draw(); return; }
    if (e.target.closest('[data-novoid]')) { voidAsk = null; reportsView.draw(); return; }
    const y = e.target.closest('[data-yesvoid]');
    if (y) {
      const id = y.dataset.yesvoid, reason = t(y.dataset.reason);
      askPin(async () => {
        try { await store.voidOrder(id, reason); toast(t('voidDone')); } catch (err) { toast(errText(err), 'error'); }
        voidAsk = null; await reloadShift(); render();
      });
      return;
    }
    const rg = e.target.closest('[data-range]');
    if (rg) { expTo = dayKey(Date.now()); expFrom = dayKey(Date.now() - +rg.dataset.range * 864e5); reportsView.render(); return; }
    if (e.target.closest('[data-export]')) exportCsv();
  },
  change(e) {
    if (e.target.id === 'shiftSel') { selId = +e.target.value; voidAsk = null; reportsView.render(); }
    if (e.target.id === 'expFrom' || e.target.id === 'expTo') {
      if (e.target.id === 'expFrom') expFrom = e.target.value || expFrom; else expTo = e.target.value || expTo;
      if (mode === 'day' && expFrom <= expTo) reportsView.render();
    }
  }
};

async function exportCsv() {
  if (expFrom > expTo) { toast(t('badRange'), 'error'); return; }
  try {
    const orders = await store.ordersBetween(dayStart(expFrom), dayStart(expTo) + 864e5 + 3600e3 /* cambio de horario */);
    const inRange = orders.filter(o => { const k = dayKey(o.createdAt); return k >= expFrom && k <= expTo; });
    const tag = `${expFrom}_${expTo}`;
    const p1 = await store.saveExport(`ventas_${tag}.csv`, ordersCsv(inRange));
    const p2 = await store.saveExport(`productos_${tag}.csv`, linesCsv(inRange));
    toast(`${t('exported')} (${inRange.length}) ${store.kind === 'tauri' ? p1.replace(/[^\\/]+$/, '') : ''}`);
    void p2;
  } catch (err) { toast(errText(err), 'error'); }
}

/* Vista previa del reporte del turno (X si sigue abierto, Z si ya cerró) con opción de imprimir. */
function showReport() {
  const sh = data.shift;
  const r = summarize(data.orders, data.events, sh.startCash);
  const doc = shiftReportDoc(r, sh, S.settings, t);
  openModal({
    draw() {
      layer().innerHTML = modalHtml({
        title: sh.closedAt != null ? t('printZ') : t('printX'),
        body: `<div class="slip num slipcol">${docHtml(doc, esc)}</div>`,
        foot: `<button type="button" class="btn" data-close>${t('cancel')}</button>${hasPrinter() ? `<button type="button" class="btn primary" id="doPrint">${t('print')}</button>` : ''}`
      });
    },
    async click(e) {
      if (!e.target.closest('#doPrint')) return;
      try { await printShiftReport(r, sh); toast(t('printedOk')); closeModal(); } catch (err) { toast(errText(err), 'error'); }
    }
  });
}

/* ---------- cierre de turno ---------- */
function openCloseShift() {
  const r = summarize(data.orders, data.events, data.shift.startCash);
  Object.assign(ui, { r, counted: '', busy: false });
  openModal(closeModal_);
}
const closeModal_ = {
  draw(focus) {
    const { r } = ui; const counted = toCents(ui.counted); const diff = counted - r.expectedCash;
    layer().innerHTML = modalHtml({
      title: t('closeShift'), label: t('closeShift'),
      body: `<p class="hint" style="margin:0">${t('closeShiftHint')}</p>
        <div class="stats num twocol">
          <div class="stat"><small>${t('sales')}</small><b>${money(r.total)}</b></div>
          <div class="stat"><small>${t('drawer')}</small><b>${money(r.expectedCash)}</b></div></div>
        <div class="form"><label>${t('countedCash')}<input class="field num big-input" id="counted" inputmode="decimal" placeholder="0.00" value="${esc(ui.counted)}" autocomplete="off"></label></div>
        ${ui.counted !== '' ? `<div class="change ${diff === 0 ? 'ok' : 'warn'}"><span>${diff === 0 ? t('exactCount') : diff > 0 ? t('over') : t('short')}</span><b class="num">${money(Math.abs(diff))}</b></div>` : ''}`,
      foot: `<button type="button" class="btn" data-close>${t('cancel')}</button><button type="button" class="btn primary" id="doClose" ${ui.counted === '' || ui.busy ? 'disabled' : ''}>${ui.busy ? t('saving') : t('closeShiftBtn')}</button>`
    });
    if (focus) { const f = document.getElementById('counted'); if (f) { f.focus(); const n = f.value.length; f.setSelectionRange(n, n); } }
  },
  input(e) { if (e.target.id === 'counted') { ui.counted = e.target.value; closeModal_.draw(true); } },
  key(e) { if (e.key === 'Enter' && e.target.id === 'counted') { document.getElementById('doClose')?.click(); return true; } return false; },
  async click(e) {
    if (!e.target.closest('#doClose') || ui.busy || ui.counted === '') return;
    ui.busy = true; closeModal_.draw();
    const { r } = ui; const counted = toCents(ui.counted);
    let res;
    try {
      res = await store.closeShift(data.shift.id, counted, r.expectedCash, r, S.settings.backupDir);
    } catch (err) {
      toast(errText(err), 'error'); ui.busy = false; closeModal_.draw(); return;
    }
    const closed = res.shift;
    if (res.backupError) toast(t('backupFailed') + ' ' + res.backupError, 'error');
    else if (res.backup?.extraError) toast(t('backupExtraFailed') + ' ' + res.backup.extraError, 'error');
    S.shift = null; S.orders = []; S.events = [];
    selId = closed.id;
    closeModal();
    render();
    toast(t('shiftClosed'));
    if (hasPrinter()) printShiftReport(r, closed).catch(err => toast(errText(err), 'error'));
    queueClose(r, closed);
  }
};

/* ---------- ventas por día (vista del dueño) ---------- */
function drawDays(modes) {
  const rows = byDay(dayOrders, dayKey);
  const r = summarize(dayOrders);
  const max = r.top[0] ? r.top[0][1] : 1;
  const best = rows.reduce((b, x) => (!b || x.total > b.total ? x : b), null);
  const fmtDay = k => new Date(dayStart(k)).toLocaleDateString(S.settings.lang, { weekday: 'short', day: 'numeric', month: 'short' });
  const quick = [['today', 0], ['last7', 6], ['last30', 29]];
  main().innerHTML = `<section class="view"><div class="page"><div class="wrap">
    <div class="ph"><h2>${t('reports')}</h2>${modes}</div>
    <div class="panel exprow">
      <label class="form" style="display:grid;gap:4px">${t('from')}<input type="date" class="field" id="expFrom" value="${expFrom}"></label>
      <label class="form" style="display:grid;gap:4px">${t('to')}<input type="date" class="field" id="expTo" value="${expTo}"></label>
      <div class="subtabs">${quick.map(([k, n]) => `<button type="button" class="chip" data-range="${n}">${t(k)}</button>`).join('')}</div>
      <button type="button" class="btn" data-export>${t('exportCsv')}</button>
    </div>
    <div class="stats num">
      <div class="stat key"><small>${t('sales')}</small><b>${money(r.total)}</b></div>
      <div class="stat"><small>${t('cash')}</small><b>${money(r.cash)}</b></div>
      <div class="stat"><small>${t('card')}</small><b>${money(r.card)}</b></div>
      <div class="stat"><small>${t('orders')}</small><b>${r.n}</b></div>
      <div class="stat"><small>${t('avg')}</small><b>${money(r.avg)}</b></div>
      <div class="stat"><small>${t('taxCol')}</small><b>${money(r.tax)}</b></div>
      ${r.tips ? `<div class="stat"><small>${t('tips')}</small><b>${money(r.tips)}</b></div>` : ''}
      <div class="stat"><small>${t('dailyAvg')}</small><b>${money(rows.length ? Math.round(r.total / rows.length) : 0)}</b><div class="hint">${rows.length} ${t('daysWithSales')}</div></div>
      ${best ? `<div class="stat"><small>${t('bestDay')}</small><b>${money(best.total)}</b><div class="hint">${fmtDay(best.day)}</div></div>` : ''}
    </div>
    <div class="split">
      <div class="panel"><h3>${t('top')}</h3>${r.top.length ? r.top.slice(0, 10).map(([n, q]) => `<div class="bar"><span>${esc(n)}</span><b class="num">${q}</b><div class="track"><div class="fill" style="width:${(q / max * 100).toFixed(1)}%"></div></div></div>`).join('') : `<p class="hint">${t('noOrders')}</p>`}</div>
      <div class="panel"><h3>${t('salesByDay')}</h3>${rows.length ? `<div class="tblwrap"><table class="num"><thead><tr><th>${t('date')}</th><th style="text-align:right">${t('orders')}</th><th style="text-align:right">${t('cash')}</th><th style="text-align:right">${t('card')}</th><th style="text-align:right">${t('tax')}</th><th style="text-align:right">${t('sales')}</th></tr></thead><tbody>
        ${rows.map(d => `<tr><td>${fmtDay(d.day)}${d.voids ? ` <span class="pill voided">${d.voids} ${t('voided').toLowerCase()}</span>` : ''}</td><td style="text-align:right">${d.n}</td><td style="text-align:right">${money(d.cash)}</td><td style="text-align:right">${money(d.card)}</td><td style="text-align:right">${money(d.tax)}</td><td style="text-align:right"><b>${money(d.total)}</b></td></tr>`).join('')}
      </tbody><tfoot><tr><th>${t('total')}</th><th style="text-align:right">${r.n}</th><th style="text-align:right">${money(r.cash)}</th><th style="text-align:right">${money(r.card)}</th><th style="text-align:right">${money(r.tax)}</th><th style="text-align:right">${money(r.total)}</th></tr></tfoot></table></div>` : `<p class="hint">${t('noOrders')}</p>`}</div>
    </div></div></div></section>`;
}
