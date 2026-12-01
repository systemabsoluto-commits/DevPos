/* Tickets como "documento": una lista de renglones {text, big, bold, center}.
   El mismo documento se dibuja en pantalla (vista previa) y se codifica a ESC/POS,
   así lo que ves es lo que imprime la Rongta. 80 mm = 48 columnas (24 en letra doble). */
import { money, lineUnit } from './money.js';
import { dateTime, hhmm } from './util.js';

export const W = 48;
export const WB = 24;

export function wrap(s, w) {
  const out = [];
  let cur = '';
  String(s).split(/\s+/).filter(Boolean).forEach(word => {
    while (word.length > w) {
      if (cur) { out.push(cur); cur = ''; }
      out.push(word.slice(0, w)); word = word.slice(w);
    }
    if (!word) return;
    if (!cur) cur = word;
    else if (cur.length + 1 + word.length <= w) cur += ' ' + word;
    else { out.push(cur); cur = word; }
  });
  if (cur) out.push(cur);
  return out.length ? out : [''];
}

/* Texto a la izquierda y monto a la derecha; si no cabe, el texto se parte en varios renglones. */
export function lr(left, right, w = W) {
  left = String(left); right = String(right);
  if (left.length + right.length + 1 <= w) return [left + ' '.repeat(w - left.length - right.length) + right];
  const parts = wrap(left, Math.max(8, w - right.length - 1));
  const first = parts[0];
  return [first + ' '.repeat(Math.max(1, w - first.length - right.length)) + right, ...parts.slice(1)];
}

const rule = (c, w = W) => c.repeat(w);
const L = (text, o = {}) => ({ text, ...o });
const many = (arr, o) => arr.map(t => L(t, o));

export function receiptDoc(o, s, tr) {
  const d = [];
  wrap(s.name.toUpperCase(), WB).forEach(x => d.push(L(x, { big: true, center: true })));
  (s.headerLines || '').split('\n').map(x => x.trim()).filter(Boolean).forEach(x => d.push(L(x, { center: true })));
  d.push(L(dateTime(o.createdAt), { center: true }), L(rule('-')));
  d.push(...many(lr(tr('orderNo') + ' #' + o.number, o.customer || ''), { bold: true }), L(rule('-')));
  o.lines.forEach(l => {
    d.push(...many(lr(l.qty + ' ' + l.name, money(lineUnit(l) * l.qty))));
    l.mods.forEach(m => d.push(...many(wrap(m.name + (m.price ? ' +' + money(m.price) : ''), W - 3).map(x => '   ' + x))));
  });
  d.push(L(rule('-')), ...many(lr(tr('sub'), money(o.subtotal))));
  if (o.discount) d.push(...many(lr(tr('discount'), '-' + money(o.discount))));
  d.push(...many(lr(tr('tax') + ' ' + o.taxRate + '%', money(o.tax))));
  d.push(...many(lr(tr('total').toUpperCase(), money(o.total)), { bold: true }));
  if (o.tip) d.push(...many(lr(tr('tip'), money(o.tip))), ...many(lr(tr('totalPaid').toUpperCase(), money(o.total + o.tip)), { bold: true }));
  d.push(L(rule('-')));
  if (o.method === 'cash') d.push(...many(lr(tr('cash'), money(o.tendered))), ...many(lr(tr('changeDue'), money(o.change))));
  else d.push(...many(lr(tr('card'), money(o.total + o.tip))));
  if (o.voidedAt) d.push(L(''), L('*** ' + tr('voided').toUpperCase() + ' ***', { big: true, center: true }));
  d.push(L(''), L(tr('thanks'), { center: true }));
  if (s.footer) wrap(s.footer, W).forEach(x => d.push(L(x, { center: true })));
  return d;
}

export function kitchenDoc(o, s, tr) {
  const d = [];
  d.push(...many(wrap('#' + o.number + (o.customer ? '  ' + o.customer.toUpperCase() : ''), WB), { big: true }));
  d.push(L(hhmm(o.createdAt) + (o.reprint ? '   ** ' + tr('reprint').toUpperCase() + ' **' : '')), L(rule('=')));
  o.lines.forEach(l => {
    d.push(...many(wrap(l.qty + ' x ' + l.name, WB), { big: true }));
    l.mods.forEach(m => d.push(...many(wrap('- ' + m.name, W - 3).map(x => '   ' + x))));
    if (l.note) d.push(...many(wrap('** ' + l.note + ' **', W - 3).map(x => '   ' + x), { bold: true }));
    d.push(L(rule('-')));
  });
  return d;
}

/* r = summarize(...). shift = {id, openedAt, closedAt, startCash, countedCash}. */
export function shiftReportDoc(r, shift, s, tr) {
  const d = [];
  const closed = shift.closedAt != null;
  d.push(L(s.name.toUpperCase(), { big: true, center: true }));
  d.push(L(closed ? tr('zTitle') : tr('xTitle'), { bold: true, center: true }));
  d.push(L(tr('shift') + ' #' + shift.id, { center: true }));
  d.push(...many(lr(tr('opened'), dateTime(shift.openedAt))));
  if (closed) d.push(...many(lr(tr('closed'), dateTime(shift.closedAt))));
  d.push(...many(lr(tr('printedAt'), dateTime(Date.now()))), L(rule('=')));
  d.push(...many(lr(tr('orders'), String(r.n))), ...many(lr(tr('voided'), r.voids + (r.voids ? ' (' + money(r.voidTotal) + ')' : ''))), L(rule('-')));
  d.push(...many(lr(tr('cash') + ' (' + r.cntCash + ')', money(r.cash))), ...many(lr(tr('card') + ' (' + r.cntCard + ')', money(r.card))));
  d.push(...many(lr(tr('taxCol'), money(r.tax))));
  if (r.disc) d.push(...many(lr(tr('discounts'), '-' + money(r.disc))));
  if (r.tips) d.push(...many(lr(tr('tips') + ' (' + tr('cash') + ')', money(r.cashTips))), ...many(lr(tr('tips') + ' (' + tr('card') + ')', money(r.cardTips))));
  d.push(...many(lr(tr('noSale'), String(r.nosale))), L(rule('-')));
  d.push(...many(lr(tr('sales').toUpperCase(), money(r.total)), { bold: true }), ...many(lr(tr('avg'), money(r.avg))), L(rule('=')));
  d.push(...many(lr(tr('startCash'), money(r.startCash))), ...many(lr('+ ' + tr('cash'), money(r.cash))));
  if (r.cashTips) d.push(...many(lr('+ ' + tr('tips') + ' (' + tr('cash') + ')', money(r.cashTips))));
  d.push(...many(lr(tr('drawer'), money(r.expectedCash)), { bold: true }));
  if (closed && shift.countedCash != null) {
    const diff = shift.countedCash - r.expectedCash;
    d.push(...many(lr(tr('countedCash'), money(shift.countedCash))));
    d.push(...many(lr(diff === 0 ? tr('exactCount') : diff > 0 ? tr('over') : tr('short'), money(Math.abs(diff))), { bold: true }));
  }
  d.push(L(rule('=')), L(tr('soldItems')), L(rule('-')));
  r.top.forEach(([n, q]) => d.push(...many(lr(n, String(q)))));
  if (!closed) d.push(L(''), L(tr('countedLine')));
  d.push(L(''), L(tr('signature')));
  return d;
}

export function testDoc(s, tr) {
  return [
    L(s.name.toUpperCase(), { big: true, center: true }),
    L(tr('testPrint').toUpperCase(), { bold: true, center: true }),
    L(rule('-')),
    L('0123456789'.repeat(5).slice(0, W)),
    ...many(lr('ABC', '$12.34')),
    L('Español: áéíóú ñ Ñ ¿¡ ü'),
    L(tr('bigText'), { big: true }),
    L(rule('-')),
    L(dateTime(Date.now()), { center: true })
  ];
}

/* Vista previa HTML del mismo documento. */
export function docHtml(doc, escFn) {
  return doc.map(l => {
    const pad = l.center ? ' '.repeat(Math.max(0, Math.floor(((l.big ? WB : W) - l.text.length) / 2))) : '';
    const t = escFn(pad + l.text);
    return l.big ? `<span class="big">${t}</span>` : l.bold ? `<b>${t}</b>` : t;
  }).join('\n');
}
