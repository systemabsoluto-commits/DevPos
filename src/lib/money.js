/* Todo el dinero se maneja en centavos enteros para evitar errores de redondeo. */

/* Redondeo "half-up" tolerante a errores de punto flotante (1.005*100 = 100.4999…). */
export const roundCents = x => Math.round(parseFloat(Number(x).toPrecision(12)));

export const money = c => {
  const v = roundCents(c);
  return (v < 0 ? '-' : '') + '$' + (Math.abs(v) / 100).toFixed(2);
};

/* Texto escrito por el usuario ("12.5", "$1,234.56") -> centavos, nunca negativo. */
export const toCents = v => {
  const n = parseFloat(String(v ?? '').replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return roundCents(n * 100);
};

export const centsToInput = c => (c ? (c / 100).toFixed(2) : '');

export const lineUnit = l => l.base + l.mods.reduce((a, m) => a + m.price, 0);

/* disc: {type:'pct'|'amt', value} — pct en %, amt en centavos. rate en % (9.583). */
export function totals(lines, rate, disc) {
  const sub = lines.reduce((a, l) => a + l.qty * lineUnit(l), 0);
  let d = 0;
  if (disc) d = disc.type === 'pct' ? roundCents(sub * Math.min(100, Math.max(0, disc.value)) / 100) : Math.min(sub, Math.max(0, disc.value));
  const tax = roundCents((sub - d) * (rate || 0) / 100);
  return { sub, disc: d, tax, total: sub - d + tax };
}

/* tip: 'none' | '10' | '15' | '20' | 'custom'. La propina se calcula antes de tax. */
export function tipAmount(tt, tip, custom) {
  if (!tip || tip === 'none') return 0;
  if (tip === 'custom') return toCents(custom);
  return roundCents((tt.sub - tt.disc) * (+tip) / 100);
}

/* Botones rápidos de efectivo: exacto y los siguientes billetes redondos. */
export function quickCash(due) {
  const q = [due, Math.ceil(due / 1000) * 1000, Math.ceil(due / 2000) * 2000, Math.max(5000, Math.ceil(due / 5000) * 5000), Math.ceil(due / 10000) * 10000]
    .filter((v, i, a) => v > 0 && a.indexOf(v) === i);
  while (q.length < 4) q.push(q[q.length - 1] + 2000);
  return q.slice(0, 4);
}
