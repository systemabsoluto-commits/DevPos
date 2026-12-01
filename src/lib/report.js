/* Resumen de un turno (o de cualquier lista de órdenes). Lo usan la pantalla de
   reportes, el cierre de turno (Z) y el ticket impreso, así que todos cuadran. */

export function summarize(orders, events = [], startCash = 0) {
  const live = orders.filter(o => !o.voidedAt);
  const sum = f => live.reduce((a, o) => a + f(o), 0);
  const cash = sum(o => o.method === 'cash' ? o.total : 0);
  const card = sum(o => o.method === 'card' ? o.total : 0);
  const cashTips = sum(o => o.method === 'cash' ? o.tip : 0);
  const cardTips = sum(o => o.method === 'card' ? o.tip : 0);
  const counts = {};
  live.forEach(o => o.lines.forEach(l => { counts[l.name] = (counts[l.name] || 0) + l.qty; }));
  const total = cash + card;
  return {
    n: live.length,
    voids: orders.length - live.length,
    voidTotal: orders.filter(o => o.voidedAt).reduce((a, o) => a + o.total, 0),
    total, cash, card,
    cntCash: live.filter(o => o.method === 'cash').length,
    cntCard: live.filter(o => o.method === 'card').length,
    sub: sum(o => o.subtotal),
    tax: sum(o => o.tax),
    disc: sum(o => o.discount),
    tips: cashTips + cardTips, cashTips, cardTips,
    avg: live.length ? Math.round(total / live.length) : 0,
    nosale: events.filter(e => e.type === 'nosale').length,
    startCash,
    expectedCash: startCash + cash + cashTips,
    top: Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  };
}

/* Ventas agrupadas por día (fecha local), del más reciente al más antiguo. */
export function byDay(orders, keyOf) {
  const groups = {};
  orders.forEach(o => { const k = keyOf(o.createdAt); (groups[k] = groups[k] || []).push(o); });
  return Object.keys(groups).sort().reverse().map(day => ({ day, ...summarize(groups[day]) }));
}
