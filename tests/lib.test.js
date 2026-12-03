import { describe, it, expect } from 'vitest';
import { money, toCents, totals, tipAmount, quickCash, roundCents } from '../src/lib/money.js';
import { wrap, lr, W, WB, receiptDoc, kitchenDoc, shiftReportDoc, testDoc } from '../src/lib/receipt.js';
import { encodeText, encodeDoc, CMD } from '../src/lib/escpos.js';
import { summarize } from '../src/lib/report.js';
import { ordersCsv, linesCsv } from '../src/lib/csv.js';

const tr = k => k;
const settings = { name: 'Los 2 Tapatios', footer: 'Gracias por su visita', headerLines: '' };
const line = (name, qty, base, mods = [], note = '') => ({ itemId: 'x', name, qty, base, mods, note });
const order = (o = {}) => ({
  uuid: 'u1', number: 7, shiftId: 1, createdAt: new Date(2026, 11, 1, 13, 5).getTime(), customer: 'Ana', method: 'cash',
  lines: [line('Burrito', 2, 1200, [{ g: 'Carne', name: 'Asada', price: 0 }, { g: 'Extra', name: 'Queso', price: 150 }]), line('Jarritos', 1, 300)],
  subtotal: 3000, discount: 0, tax: 287, tip: 0, total: 3287, tendered: 4000, change: 713, taxRate: 9.583,
  voidedAt: null, voidReason: null, ...o
});

describe('money', () => {
  it('formats cents', () => {
    expect(money(0)).toBe('$0.00');
    expect(money(123456)).toBe('$1234.56');
    expect(money(-50)).toBe('-$0.50');
  });
  it('parses user input safely', () => {
    expect(toCents('12.5')).toBe(1250);
    expect(toCents('$1,234.56')).toBe(123456);
    expect(toCents('1.005')).toBe(101);
    expect(toCents('abc')).toBe(0);
    expect(toCents('-5')).toBe(500);
    expect(toCents('')).toBe(0);
  });
  it('rounds half up despite float error', () => {
    expect(roundCents(100.49999999999999)).toBe(101);
    expect(roundCents(95.83)).toBe(96);
  });
  it('computes totals with Ponca City tax', () => {
    const tt = totals([line('A', 2, 1200, [{ price: 150 }]), line('B', 1, 300)], 9.583);
    expect(tt).toEqual({ sub: 3000, disc: 0, tax: 287, total: 3287 });
  });
  it('applies discounts before tax and never below zero', () => {
    expect(totals([line('A', 1, 1000)], 10, { type: 'pct', value: 10 })).toEqual({ sub: 1000, disc: 100, tax: 90, total: 990 });
    expect(totals([line('A', 1, 1000)], 10, { type: 'amt', value: 5000 })).toEqual({ sub: 1000, disc: 1000, tax: 0, total: 0 });
    expect(totals([line('A', 1, 1000)], 10, { type: 'pct', value: 250 }).disc).toBe(1000);
  });
  it('computes tips on the pre-tax amount', () => {
    const tt = { sub: 2000, disc: 0, tax: 192, total: 2192 };
    expect(tipAmount(tt, 'none')).toBe(0);
    expect(tipAmount(tt, '15')).toBe(300);
    expect(tipAmount(tt, 'custom', '2.50')).toBe(250);
  });
  it('suggests distinct cash amounts', () => {
    const q = quickCash(1287);
    expect(q[0]).toBe(1287);
    expect(new Set(q).size).toBe(4);
    expect(q.every(v => v >= 1287)).toBe(true);
  });
});

describe('receipt layout', () => {
  it('wraps words and hard-splits long ones', () => {
    expect(wrap('uno dos tres', 7)).toEqual(['uno dos', 'tres']);
    expect(wrap('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
  });
  it('keeps every line within 48 columns', () => {
    const long = order({ customer: 'Un nombre de cliente muy pero muy largo', lines: [line('Family Pack (25 tacos + 4 drinks) con extra de todo', 1, 9999)] });
    const docs = [receiptDoc(long, settings, tr), kitchenDoc(long, settings, tr), testDoc(settings, tr),
      shiftReportDoc(summarize([long]), { id: 3, openedAt: Date.now(), closedAt: Date.now(), startCash: 10000, countedCash: 12000 }, settings, tr)];
    docs.flat().forEach(l => expect(l.text.length).toBeLessThanOrEqual(l.big ? WB : W));
  });
  it('right-aligns amounts', () => {
    const [s] = lr('Total', '$10.00');
    expect(s.length).toBe(W);
    expect(s.endsWith('$10.00')).toBe(true);
  });
  it('shows change on cash receipts and marks voids', () => {
    const text = receiptDoc(order({ voidedAt: 1 }), settings, tr).map(l => l.text).join('\n');
    expect(text).toContain('$7.13');
    expect(text).toContain('VOIDED');
  });
  it('puts notes on the kitchen ticket', () => {
    const o = order({ lines: [line('Taco', 3, 300, [], 'sin cebolla')] });
    expect(kitchenDoc(o, settings, tr).map(l => l.text).join('\n')).toContain('** sin cebolla **');
  });
});

describe('escpos', () => {
  it('strips accents in ascii mode and maps them in cp850', () => {
    expect(encodeText('Año', 'ascii')).toEqual([0x41, 0x6e, 0x6f]);
    expect(encodeText('Año', 'cp850')).toEqual([0x41, 0xa4, 0x6f]);
    expect(encodeText('¿€', 'ascii')).toEqual([0x3f, 0x45, 0x55, 0x52]);
    expect(encodeText('漢', 'cp850')).toEqual([0x3f]);
  });
  it('starts with init, opens drawer when asked and ends with a cut', () => {
    const b = encodeDoc([{ text: 'Hi' }], { drawer: true });
    expect(b.slice(0, 2)).toEqual(CMD.init);
    expect(b.slice(2, 7)).toEqual(CMD.drawer);
    expect(b.slice(-4)).toEqual(CMD.cut);
    expect(encodeDoc([{ text: 'Hi' }]).includes(0x70)).toBe(false);
  });
  it('produces only bytes', () => {
    encodeDoc(receiptDoc(order(), settings, tr), { codepage: 'cp850' }).forEach(x => {
      expect(Number.isInteger(x) && x >= 0 && x <= 255).toBe(true);
    });
  });
});

describe('shift summary', () => {
  it('excludes voids and computes expected cash', () => {
    const os = [order(), order({ uuid: 'u2', method: 'card', total: 1000, tip: 200, lines: [line('Taco', 1, 1000)] }), order({ uuid: 'u3', voidedAt: 5, total: 999 })];
    const r = summarize(os, [{ type: 'nosale' }, { type: 'void' }], 10000);
    expect(r.n).toBe(2);
    expect(r.voids).toBe(1);
    expect(r.cash).toBe(3287);
    expect(r.card).toBe(1000);
    expect(r.cardTips).toBe(200);
    expect(r.nosale).toBe(1);
    expect(r.expectedCash).toBe(13287);
    expect(r.top[0]).toEqual(['Burrito', 2]);
  });
});

describe('csv', () => {
  it('quotes fields and writes one row per order', () => {
    const csv = ordersCsv([order({ customer: 'Pérez, "Juan"' })]);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('"Pérez, ""Juan"""');
    expect(csv.trim().split('\r\n')).toHaveLength(2);
    expect(linesCsv([order()]).trim().split('\r\n')).toHaveLength(3);
  });
});

describe('daily summary', async () => {
  const { byDay } = await import('../src/lib/report.js');
  const { dayKey } = await import('../src/lib/util.js');
  it('groups by day, newest first, without voids', () => {
    const d1 = new Date(2026, 10, 30, 23, 50).getTime(), d2 = new Date(2026, 11, 1, 0, 10).getTime();
    const rows = byDay([order({ createdAt: d1 }), order({ uuid: 'b', createdAt: d2 }), order({ uuid: 'c', createdAt: d2, voidedAt: 1 })],
      dayKey);
    expect(rows.map(r => r.day)).toEqual(['2026-12-01', '2026-11-30']);
    expect(rows[0].n).toBe(1);
    expect(rows[0].voids).toBe(1);
    expect(rows[1].total).toBe(3287);
  });
});

describe('telegram messages', async () => {
  const { hourlyText, closeText } = await import('../src/lib/telegram.js');
  const os = [order(), order({ uuid: 'u2', method: 'card', total: 1000, tip: 200, lines: [line('Taco', 1, 1000)] }), order({ uuid: 'u3', voidedAt: 5, total: 999 })];
  const r = summarize(os, [{ type: 'nosale' }], 10000);
  const shift = { id: 12, openedAt: new Date(2026, 11, 1, 11, 2).getTime(), closedAt: new Date(2026, 11, 1, 21, 0).getTime(), startCash: 10000, countedCash: 13187 };
  it('hourly summary has totals, split and best sellers, no blank lines in the middle', () => {
    const txt = hourlyText(r, shift, settings, tr, new Date(2026, 11, 1, 15, 0).getTime());
    expect(txt).toContain('#12');
    expect(txt).toContain('$42.87');
    expect(txt).toContain('$32.87');
    expect(txt).toContain('Burrito (2)');
    expect(txt).not.toMatch(/\n\n\n/);
  });
  it('close summary flags a short drawer', () => {
    const txt = closeText(r, shift, settings, tr);
    expect(txt).toContain('$132.87');
    expect(txt).toContain('⚠️ short: $1.00');
    expect(closeText(r, { ...shift, countedCash: r.expectedCash }, settings, tr)).toContain('✅ exactCount');
  });
});
