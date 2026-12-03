/* Textos de los mensajes de Telegram. r = summarize(...) del turno. */
import { money } from './money.js';
import { hhmm, dateTime } from './util.js';

const topLine = (r, n, tr) => r.top.length ? `${tr('top')}: ${r.top.slice(0, n).map(([name, q]) => `${name} (${q})`).join(', ')}` : '';

function body(r, tr) {
  return [
    `${tr('sales')}: ${money(r.total)} (${r.n} ${tr('orders').toLowerCase()})`,
    `💵 ${tr('cash')}: ${money(r.cash)}   💳 ${tr('card')}: ${money(r.card)}`,
    r.tips ? `${tr('tips')}: ${money(r.tips)}` : '',
    r.disc ? `${tr('discounts')}: -${money(r.disc)}` : '',
    `${tr('avg')}: ${money(r.avg)}`,
    `${tr('voidsN')}: ${r.voids}${r.voids ? ` (${money(r.voidTotal)})` : ''} · ${tr('noSale')}: ${r.nosale}`
  ].filter(Boolean);
}

export function hourlyText(r, shift, s, tr, now = Date.now()) {
  return [
    `🌮 ${s.name} — ${hhmm(now)}`,
    `${tr('shift')} #${shift.id} (${tr('opened').toLowerCase()} ${hhmm(shift.openedAt)})`,
    '',
    ...body(r, tr),
    '',
    topLine(r, 3, tr)
  ].filter((l, i, a) => l !== '' || (a[i - 1] !== '' && i > 0)).join('\n').trim();
}

export function closeText(r, shift, s, tr) {
  const diff = shift.countedCash - r.expectedCash;
  const cuadre = diff === 0 ? `✅ ${tr('exactCount')}` : `⚠️ ${diff > 0 ? tr('over') : tr('short')}: ${money(Math.abs(diff))}`;
  return [
    `🔒 ${tr('tgCloseTitle')} #${shift.id} — ${s.name}`,
    `${tr('opened')}: ${dateTime(shift.openedAt)}`,
    `${tr('closed')}: ${dateTime(shift.closedAt)}`,
    '',
    ...body(r, tr),
    `${tr('taxCol')}: ${money(r.tax)}`,
    '',
    `${tr('drawer')}: ${money(r.expectedCash)}`,
    `${tr('countedCash')}: ${money(shift.countedCash)}`,
    cuadre,
    '',
    topLine(r, 5, tr)
  ].filter((l, i, a) => l !== '' || (a[i - 1] !== '' && i > 0)).join('\n').trim();
}
