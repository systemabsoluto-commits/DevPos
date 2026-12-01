/* CSV para el contador: una fila por orden y una por renglón vendido. */
import { dayKey, hhmm } from './util.js';

const cell = v => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
const row = a => a.map(cell).join(',');
const dollars = c => (c / 100).toFixed(2);

export function ordersCsv(orders) {
  const head = ['date', 'time', 'shift', 'order', 'customer', 'method', 'subtotal', 'discount', 'tax', 'total', 'tip', 'tax_rate', 'voided', 'void_reason'];
  return '﻿' + [row(head), ...orders.map(o => row([
    dayKey(o.createdAt), hhmm(o.createdAt), o.shiftId, o.number, o.customer, o.method,
    dollars(o.subtotal), dollars(o.discount), dollars(o.tax), dollars(o.total), dollars(o.tip), o.taxRate,
    o.voidedAt ? 'yes' : 'no', o.voidReason || ''
  ]))].join('\r\n') + '\r\n';
}

export function linesCsv(orders) {
  const head = ['date', 'shift', 'order', 'item', 'qty', 'unit_price', 'line_total', 'modifiers', 'note', 'voided'];
  const rows = [];
  orders.forEach(o => o.lines.forEach(l => {
    const unit = l.base + l.mods.reduce((a, m) => a + m.price, 0);
    rows.push(row([dayKey(o.createdAt), o.shiftId, o.number, l.name, l.qty, dollars(unit), dollars(unit * l.qty),
      l.mods.map(m => m.name).join(' | '), l.note, o.voidedAt ? 'yes' : 'no']));
  }));
  return '﻿' + [row(head), ...rows].join('\r\n') + '\r\n';
}
