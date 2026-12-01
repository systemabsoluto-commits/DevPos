/* Prueba de carga de los cálculos: miles de órdenes aleatorias (modificadores, descuentos,
   propinas, anulaciones) y todos los reportes deben dar exactamente lo mismo al centavo. */
import { describe, it, expect } from 'vitest';
import { totals, tipAmount, money, lineUnit } from '../src/lib/money.js';
import { summarize, byDay } from '../src/lib/report.js';
import { shiftReportDoc, receiptDoc, kitchenDoc, W, WB } from '../src/lib/receipt.js';
import { encodeDoc } from '../src/lib/escpos.js';
import { ordersCsv, linesCsv } from '../src/lib/csv.js';
import { dayKey } from '../src/lib/util.js';

let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const tr = k => k;
const settings = { name: 'Los 2 Tapatios', footer: 'Gracias por su visita', headerLines: '' };
const N = 5000;

/* Igual que confirmPay() en views/pay.js. */
function makeOrder(i, createdAt) {
  const lines = Array.from({ length: pick(1, 6) }, () => ({
    itemId: 'i' + pick(1, 30), name: 'Producto ' + pick(1, 30), qty: pick(1, 4), base: pick(0, 40) * 25,
    mods: Array.from({ length: pick(0, 2) }, () => ({ g: 'Extra', name: 'Queso', price: pick(0, 3) * 50 })), note: pick(0, 5) ? '' : 'sin cebolla'
  }));
  const disc = pick(0, 9) === 0 ? (pick(0, 1) ? { type: 'pct', value: pick(5, 100) } : { type: 'amt', value: pick(1, 20) * 100 }) : null;
  const tt = totals(lines, 9.583, disc);
  const tipSel = ['none', 'none', '10', '15', '20', 'custom'][pick(0, 5)];
  const tip = tipAmount(tt, tipSel, String(pick(0, 9)));
  const method = pick(0, 2) ? 'cash' : 'card';
  const due = tt.total + tip;
  const tendered = method === 'cash' ? Math.ceil(due / 500) * 500 : due;
  return {
    uuid: 'u' + i, number: i + 1, shiftId: 1, createdAt, customer: '', method, lines,
    subtotal: tt.sub, discount: tt.disc, tax: tt.tax, tip, total: tt.total, tendered, change: tendered - due,
    taxRate: 9.583, voidedAt: i % 31 === 0 ? createdAt + 1 : null, voidReason: null
  };
}

const start = new Date(2026, 10, 1, 11, 0).getTime();
/* 5000 órdenes repartidas en ~25 días, incluyendo ventas pasada la medianoche. */
const orders = Array.from({ length: N }, (_, i) => makeOrder(i, start + i * 7 * 60e3));

describe(`carga: ${N} órdenes`, () => {
  it('cada orden cumple las mismas reglas que valida la base de datos (Rust)', () => {
    for (const o of orders) {
      const sub = o.lines.reduce((a, l) => a + l.qty * lineUnit(l), 0);
      expect(sub).toBe(o.subtotal);
      expect(o.discount).toBeGreaterThanOrEqual(0);
      expect(o.discount).toBeLessThanOrEqual(o.subtotal);
      expect(o.total).toBe(o.subtotal - o.discount + o.tax);
      expect(o.tendered - o.total - o.tip).toBe(o.change);
      expect(o.change).toBeGreaterThanOrEqual(0);
      [o.subtotal, o.discount, o.tax, o.tip, o.total].forEach(v => expect(Number.isInteger(v)).toBe(true));
    }
  });

  it('reporte por turno = suma directa de las órdenes', () => {
    const live = orders.filter(o => !o.voidedAt);
    const r = summarize(orders, [], 10000);
    const sum = f => live.reduce((a, o) => a + f(o), 0);
    expect(r.n).toBe(live.length);
    expect(r.voids).toBe(orders.length - live.length);
    expect(r.total).toBe(sum(o => o.total));
    expect(r.cash + r.card).toBe(r.total);
    expect(r.cash).toBe(sum(o => (o.method === 'cash' ? o.total : 0)));
    expect(r.tax).toBe(sum(o => o.tax));
    expect(r.tips).toBe(sum(o => o.tip));
    expect(r.disc).toBe(sum(o => o.discount));
    expect(r.expectedCash).toBe(10000 + r.cash + r.cashTips);
    expect(r.top.reduce((a, [, q]) => a + q, 0)).toBe(live.reduce((a, o) => a + o.lines.reduce((b, l) => b + l.qty, 0), 0));
  });

  it('reporte por día suma lo mismo que el rango completo', () => {
    const days = byDay(orders, dayKey);
    const r = summarize(orders);
    expect(days.length).toBeGreaterThan(20);
    for (const k of ['total', 'cash', 'card', 'tax', 'tips', 'n', 'voids']) {
      expect(days.reduce((a, d) => a + d[k], 0)).toBe(r[k]);
    }
  });

  it('el CSV para el contador suma lo mismo que el reporte', () => {
    const csv = ordersCsv(orders).replace(/^﻿/, '').trim().split('\r\n');
    const head = csv[0].split(',');
    const rows = csv.slice(1).map(l => Object.fromEntries(l.split(',').map((v, i) => [head[i], v])));
    expect(rows).toHaveLength(N);
    const live = rows.filter(r => r.voided === 'no');
    const cents = k => live.reduce((a, r) => a + Math.round(parseFloat(r[k]) * 100), 0);
    const r = summarize(orders);
    expect(cents('total')).toBe(r.total);
    expect(cents('tax')).toBe(r.tax);
    expect(cents('tip')).toBe(r.tips);
    expect(linesCsv(orders).trim().split('\r\n').length - 1).toBe(orders.reduce((a, o) => a + o.lines.length, 0));
  });

  it('el ticket de cierre (Z) imprime los mismos totales', () => {
    const r = summarize(orders, [], 10000);
    const text = shiftReportDoc(r, { id: 1, openedAt: start, closedAt: start + 1, startCash: 10000, countedCash: r.expectedCash }, settings, tr).map(l => l.text).join('\n');
    expect(text).toContain(money(r.total));
    expect(text).toContain(money(r.cash));
    expect(text).toContain(money(r.card));
    expect(text).toContain(money(r.tax));
    expect(text).toContain(money(r.expectedCash));
  });

  it('todos los tickets caben en 80 mm y se codifican rápido', () => {
    const t0 = performance.now();
    let bytes = 0;
    for (const o of orders) {
      for (const d of [receiptDoc(o, settings, tr), kitchenDoc(o, settings, tr)]) {
        d.forEach(l => expect(l.text.length).toBeLessThanOrEqual(l.big ? WB : W));
        bytes += encodeDoc(d, { codepage: 'cp850', drawer: o.method === 'cash' }).length;
      }
    }
    const ms = performance.now() - t0;
    console.log(`CARGA JS: ${N * 2} tickets, ${bytes} bytes ESC/POS en ${ms.toFixed(0)} ms (${(ms / N).toFixed(2)} ms por venta)`);
    expect(ms / N).toBeLessThan(20);
  });

  it('el reporte de 5000 órdenes se calcula en poco tiempo', () => {
    const t0 = performance.now();
    summarize(orders); byDay(orders, dayKey);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});
