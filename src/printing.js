/* Impresión: arma los tickets, los codifica a ESC/POS y los manda a la impresora configurada.
   Una venta ya guardada nunca se pierde por un error de impresión: solo se avisa y se registra. */
import { S, t, logEvent } from './app.js';
import { store } from './store/index.js';
import { receiptDoc, kitchenDoc, shiftReportDoc, testDoc } from './lib/receipt.js';
import { encodeDoc, drawerOnly } from './lib/escpos.js';

export function printerTarget() {
  const p = S.settings.printer;
  if (p.mode === 'system' && p.name) return { mode: 'system', name: p.name };
  if (p.mode === 'network' && p.host) return { mode: 'network', host: p.host, port: +p.port || 9100 };
  return null;
}
export const hasPrinter = () => !!printerTarget();

function noPrinter() { const e = new Error('NO_PRINTER'); e.code = 'NO_PRINTER'; return e; }

async function send(bytes, what) {
  const target = printerTarget();
  if (!target) throw noPrinter();
  try {
    await store.printRaw(target, bytes);
  } catch (e) {
    logEvent('print_error', { what, error: String(e?.message || e) });
    throw e;
  }
}

/* Cada documento sale con su propio corte; el cajón se abre al principio del primero. */
export async function printDocs(docs, { drawer = false, what = 'doc' } = {}) {
  const cp = S.settings.printer.codepage;
  const bytes = docs.length
    ? docs.flatMap((d, i) => encodeDoc(d, { codepage: cp, drawer: drawer && i === 0 }))
    : (drawer ? drawerOnly() : []);
  if (!bytes.length) return;
  await send(bytes, what);
}

/* Lo que se imprime al cobrar. Devuelve false si no había nada que imprimir. */
export async function printSale(order) {
  const docs = [];
  if (S.settings.printReceipt) docs.push(receiptDoc(order, S.settings, t));
  if (S.settings.printKitchen) docs.push(kitchenDoc(order, S.settings, t));
  const drawer = order.method === 'cash' && S.settings.drawerOnCash;
  if (!docs.length && !drawer) return false;
  if (!hasPrinter()) return false;
  await printDocs(docs, { drawer, what: 'sale#' + order.number });
  return true;
}

export const printReceipt = o => printDocs([receiptDoc(o, S.settings, t)], { what: 'receipt#' + o.number });
export const printKitchen = o => printDocs([kitchenDoc({ ...o, reprint: true }, S.settings, t)], { what: 'kitchen#' + o.number });
export const printShiftReport = (r, shift) => printDocs([shiftReportDoc(r, shift, S.settings, t)], { what: 'shift#' + shift.id });
export const printTest = () => printDocs([testDoc(S.settings, t)], { what: 'test' });
export const openDrawer = () => printDocs([], { drawer: true, what: 'drawer' });
