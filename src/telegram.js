/* Resúmenes al celular del dueño por Telegram.
   - Cada hora en punto, mientras haya turno abierto y haya algo nuevo que contar.
   - Al cerrar el turno: el mensaje va a una cola guardada en la base y se reintenta
     hasta que sale, aunque no haya internet o se apague la computadora. */
import { S, t, persist, logEvent } from './app.js';
import { store } from './store/index.js';
import { summarize } from './lib/report.js';
import { hourlyText, closeText } from './lib/telegram.js';
import { dayKey } from './lib/util.js';

const RETRY_MS = 5 * 60e3;
let st = { lastHourKey: null, lastSig: null, outbox: [] };
let busy = false, lastFail = 0;
export const tgStatus = { lastOk: null, lastError: '' };

export const tgReady = () => { const g = S.settings.telegram; return !!(g.enabled && g.token && g.chatId); };
const save = () => persist('tgState', st);
const hourKey = d => dayKey(d) + ' ' + new Date(d).getHours();

export async function tgSendNow(text) {
  const g = S.settings.telegram;
  try {
    await store.telegramSend(g.token, g.chatId, text);
    tgStatus.lastOk = Date.now(); tgStatus.lastError = '';
  } catch (e) {
    tgStatus.lastError = String(e?.message || e);
    throw e;
  }
}

async function flush() {
  while (st.outbox.length) {
    await tgSendNow(st.outbox[0].text);
    st.outbox.shift();
    await save();
  }
}

/* Encola el resumen del cierre (siempre, aunque falle el envío inmediato). */
export async function queueClose(r, shift) {
  if (!tgReady() || !S.settings.telegram.onClose) return;
  st.outbox.push({ text: closeText(r, shift, S.settings, t), at: Date.now() });
  st.outbox = st.outbox.slice(-20);
  st.lastSig = null;
  await save();
  tick(true);
}

async function hourly(now) {
  const key = hourKey(now);
  if (!S.shift || !S.settings.telegram.hourly || key === st.lastHourKey) return;
  const r = summarize(S.orders, S.events, S.shift.startCash);
  const sig = `${S.shift.id}:${S.orders.length}:${r.total}:${r.voids}:${r.nosale}`;
  /* Sin ventas todavía, o nada nuevo desde el último resumen: no se manda nada. */
  if ((r.n === 0 && r.voids === 0) || sig === st.lastSig) { st.lastHourKey = key; await save(); return; }
  await tgSendNow(hourlyText(r, S.shift, S.settings, t, now));
  st.lastHourKey = key; st.lastSig = sig;
  await save();
}

export async function tick(force = false) {
  if (!tgReady() || busy) return;
  const now = Date.now();
  if (!force && lastFail && now - lastFail < RETRY_MS) return;
  busy = true;
  try {
    await flush();
    await hourly(now);
    lastFail = 0;
  } catch (e) {
    if (!lastFail) logEvent('telegram_error', { error: String(e?.message || e) });
    lastFail = now;
  } finally { busy = false; }
}

export function startTelegram(saved) {
  if (saved && typeof saved === 'object') st = { lastHourKey: saved.lastHourKey ?? null, lastSig: saved.lastSig ?? null, outbox: Array.isArray(saved.outbox) ? saved.outbox : [] };
  setTimeout(() => tick(), 15e3);
  setInterval(() => tick(), 60e3);
}

export const pendingCount = () => st.outbox.length;
