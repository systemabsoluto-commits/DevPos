import '@fontsource/figtree/400.css';
import '@fontsource/figtree/500.css';
import '@fontsource/figtree/600.css';
import '@fontsource/figtree/700.css';
import '@fontsource/bricolage-grotesque/600.css';
import '@fontsource/bricolage-grotesque/800.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/600.css';
import './styles.css';

import { S, app, t, render, toast, registerView, wireEvents, reloadShift, logEvent, $ } from './app.js';
import { store } from './store/index.js';
import { seedCatalog, defaultSettings } from './data/seed.js';
import { top } from './views/top.js';
import { orderView } from './views/order.js';
import { reportsView } from './views/reports.js';
import { menuView } from './views/menu.js';
import { settingsView } from './views/settings.js';
import { askPin } from './views/pin.js';
import { startTelegram } from './telegram.js';

function mergeSettings(saved) {
  const d = defaultSettings();
  const s = { ...d, ...(saved || {}) };
  s.printer = { ...d.printer, ...(saved?.printer || {}) };
  s.telegram = { ...d.telegram, ...(saved?.telegram || {}) };
  return s;
}

/* Valida la forma del menú guardado; si está dañado se usa el de ejemplo en lugar de fallar. */
function validCatalog(c) {
  return c && Array.isArray(c.cats) && Array.isArray(c.groups) && Array.isArray(c.items)
    && c.items.every(i => i && typeof i.id === 'string' && typeof i.name === 'string' && Number.isInteger(i.price) && Array.isArray(i.groupIds));
}

async function boot() {
  const b = await store.bootstrap();
  const kv = b.kv || {};
  S.settings = mergeSettings(kv.settings);
  if (validCatalog(kv.catalog)) S.catalog = kv.catalog;
  else {
    S.catalog = seedCatalog();
    await store.kvSet('catalog', S.catalog);
  }
  if (!kv.settings) await store.kvSet('settings', S.settings);
  const draft = kv.draft;
  if (draft && Array.isArray(draft.cart)) { S.cart = draft.cart; S.cust = draft.cust || ''; S.discount = draft.discount || null; }
  S.shift = b.openShift || null;
  await reloadShift();

  registerView('_top', top);
  registerView('order', orderView);
  registerView('reports', reportsView);
  registerView('menu', menuView);
  registerView('settings', settingsView);
  top.wire();
  wireEvents();
  render();

  if (S.settings.kiosk) store.setFullscreen(true).catch(() => {});
  startTelegram(kv.tgState);
  /* En Windows la ventana no se cierra sin el PIN del dueño (evita cerrar el POS por accidente). */
  store.onCloseRequested(() => askPin(() => store.quit()));
}

window.addEventListener('error', e => { toast(t('errGeneric') + ' ' + (e.message || ''), 'error'); logEvent('js_error', { message: String(e.message), at: `${e.filename}:${e.lineno}` }); });
window.addEventListener('unhandledrejection', e => { const m = String(e.reason?.message || e.reason); toast(t('errGeneric') + ' ' + m, 'error'); logEvent('js_error', { message: m }); });

boot().catch(err => {
  console.error(err);
  $('main').innerHTML = `<div class="fatal"><h2>No se pudo iniciar el POS</h2><p>${String(err?.message || err).replace(/[<>&]/g, '')}</p><p>Cierre y vuelva a abrir el programa. Si el problema sigue, llame a soporte.</p><button type="button" class="btn primary" onclick="location.reload()">Reintentar</button></div>`;
});

void app;
