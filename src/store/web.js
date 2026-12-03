/* Almacenamiento en el navegador (localStorage). Solo para desarrollo y demos en la Mac:
   la versión de Windows usa SQLite (store/tauri.js). Imita las mismas reglas que el lado
   de Rust: un solo turno abierto, número de orden por turno, órdenes idempotentes por uuid. */

const KEY = 'devpos.web.v1';
const now = () => Date.now();

function read() {
  try { const raw = localStorage.getItem(KEY); if (raw) return JSON.parse(raw); } catch (e) { /* vacío */ }
  return { kv: {}, shifts: [], orders: [], events: [], seq: { shift: 0, event: 0 } };
}
function write(db) { localStorage.setItem(KEY, JSON.stringify(db)); }
function tx(fn) { const db = read(); const r = fn(db); write(db); return r; }
const fail = code => { const e = new Error(code); e.code = code; throw e; };
const openShiftOf = db => db.shifts.find(s => s.closedAt == null) || null;

async function tg(token, method, body) {
  if (!token || !token.includes(':')) fail('TG_BAD_TOKEN');
  let res;
  try {
    /* Formulario simple (sin JSON) para que el navegador no haga la verificación CORS previa. */
    res = await fetch(`https://api.telegram.org/bot${token.trim()}/${method}`, { method: 'POST', body: new URLSearchParams(Object.entries(body).map(([k, v]) => [k, String(v)])) });
  } catch (e) { fail('TG_OFFLINE'); }
  const v = await res.json().catch(() => ({}));
  if (!v.ok) fail(res.status === 401 || res.status === 404 ? 'TG_BAD_TOKEN' : /chat not found|blocked/.test(v.description || '') ? 'TG_NO_CHAT' : 'TG_FAILED');
  return v.result;
}

export const webStore = {
  kind: 'web',
  async bootstrap() {
    const db = read();
    const shift = openShiftOf(db);
    return { kv: db.kv, openShift: shift };
  },
  async kvSet(key, value) { tx(db => { db.kv[key] = value; }); },
  async openShift(startCash) {
    return tx(db => {
      if (openShiftOf(db)) fail('SHIFT_ALREADY_OPEN');
      const s = { id: ++db.seq.shift, openedAt: now(), closedAt: null, startCash, countedCash: null, expectedCash: null, summary: null };
      db.shifts.push(s);
      return s;
    });
  },
  async closeShift(shiftId, countedCash, expectedCash, summary) {
    const shift = tx(db => {
      const s = db.shifts.find(x => x.id === shiftId);
      if (!s || s.closedAt != null) fail('SHIFT_CLOSED');
      Object.assign(s, { closedAt: now(), countedCash, expectedCash, summary });
      return s;
    });
    return { shift, backup: null };
  },
  async createOrder(o) {
    return tx(db => {
      const dup = db.orders.find(x => x.uuid === o.uuid);
      if (dup) return dup;
      const s = db.shifts.find(x => x.id === o.shiftId);
      if (!s || s.closedAt != null) fail('SHIFT_CLOSED');
      if (!o.lines.length) fail('EMPTY_ORDER');
      const number = db.orders.filter(x => x.shiftId === o.shiftId).reduce((m, x) => Math.max(m, x.number), 0) + 1;
      const saved = { ...o, number, createdAt: now(), voidedAt: null, voidReason: null };
      db.orders.push(saved);
      return saved;
    });
  },
  async voidOrder(uuid, reason) {
    return tx(db => {
      const o = db.orders.find(x => x.uuid === uuid);
      if (!o) fail('NOT_FOUND');
      const s = db.shifts.find(x => x.id === o.shiftId);
      if (!s || s.closedAt != null) fail('SHIFT_CLOSED');
      if (!o.voidedAt) {
        Object.assign(o, { voidedAt: now(), voidReason: reason });
        db.events.push({ id: ++db.seq.event, shiftId: o.shiftId, ts: now(), type: 'void', data: { uuid, number: o.number, reason } });
      }
      return o;
    });
  },
  async addEvent(type, data) {
    tx(db => { const s = openShiftOf(db); db.events.push({ id: ++db.seq.event, shiftId: s ? s.id : null, ts: now(), type, data: data ?? null }); });
  },
  async shiftData(shiftId) {
    const db = read();
    return {
      shift: db.shifts.find(s => s.id === shiftId) || null,
      orders: db.orders.filter(o => o.shiftId === shiftId),
      events: db.events.filter(e => e.shiftId === shiftId)
    };
  },
  async listShifts(limit) { return read().shifts.slice().sort((a, b) => b.id - a.id).slice(0, limit); },
  async ordersBetween(from, to) { return read().orders.filter(o => o.createdAt >= from && o.createdAt < to); },
  async backup() { return { path: null, extraPath: null, extraError: null }; },
  async lastBackup() { return null; },
  async listPrinters() { return []; },
  async printRaw() { fail('NO_PRINTER_IN_BROWSER'); },
  /* En el navegador se llama directo a la API de Telegram (solo para probar). */
  async telegramSend(token, chatId, text) { await tg(token, 'sendMessage', { chat_id: chatId, text, disable_web_page_preview: true }); },
  async telegramFindChat(token) {
    const ups = await tg(token, 'getUpdates', { limit: 100 });
    for (const u of ups.slice().reverse()) {
      const c = (u.message || u.edited_message || u.channel_post || u.my_chat_member || {}).chat;
      if (c) return { id: String(c.id), name: c.title || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.username || '' };
    }
    return null;
  },
  async saveExport(name, content) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return name;
  },
  async getAutostart() { return false; },
  async setAutostart() { fail('ONLY_ON_WINDOWS'); },
  async setFullscreen(on) {
    try { if (on) await document.documentElement.requestFullscreen(); else if (document.fullscreenElement) await document.exitFullscreen(); } catch (e) { /* el navegador puede negarlo */ }
  },
  async quit() { window.close(); },
  async onCloseRequested() { /* el navegador no lo soporta */ },
  async dataDir() { return 'localStorage'; }
};
