/* Ajustes (protegido con PIN): negocio, opciones de cobro, impresora, respaldos y sistema. */
import { S, t, ui, main, layer, render, toast, errText, openModal, modalHtml, saveSettings, saveCatalog } from '../app.js';
import { store, isTauri } from '../store/index.js';
import { esc, dateTime } from '../lib/util.js';
import { toCents, centsToInput } from '../lib/money.js';
import { testDoc, docHtml } from '../lib/receipt.js';
import { seedCatalog } from '../data/seed.js';
import { askPin } from './pin.js';
import { printTest, openDrawer, hasPrinter } from '../printing.js';
import { tgStatus, tgSendNow, tick, pendingCount } from '../telegram.js';

let resetAsk = false;
let printers = null;        /* lista de impresoras de Windows (se carga al entrar) */
let lastBackup = null, autostart = null, dataDir = '';

async function loadSystemInfo() {
  const [p, b, a, d] = await Promise.allSettled([store.listPrinters(), store.lastBackup(), store.getAutostart(), store.dataDir()]);
  printers = p.status === 'fulfilled' ? p.value : [];
  lastBackup = b.status === 'fulfilled' ? b.value : null;
  autostart = a.status === 'fulfilled' ? a.value : null;
  dataDir = d.status === 'fulfilled' ? d.value : '';
  if (document.getElementById('settingsView')) settingsView.render(true);
}

export const settingsView = {
  render(skipLoad) {
    if (!skipLoad) loadSystemInfo();
    const s = S.settings, p = s.printer;
    const printerOpts = (printers || []).map(x => `<option value="${esc(x.name)}" ${x.name === p.name ? 'selected' : ''}>${esc(x.name)}${x.isDefault ? ' ★' : ''}</option>`).join('');
    const missing = p.name && printers && !printers.some(x => x.name === p.name) ? `<option value="${esc(p.name)}" selected>${esc(p.name)} (${t('notFound')})</option>` : '';
    main().innerHTML = `<section class="view" id="settingsView"><div class="page"><div class="wrap" style="max-width:680px">
    <div class="ph"><h2>${t('settings')}</h2></div>

    <div class="panel form">
      <h3>${t('business')}</h3>
      <label>${t('biz')}<input class="field" id="sname" value="${esc(s.name)}" maxlength="40"></label>
      <label>${t('headerLines')}<textarea class="field" id="shead" rows="2" maxlength="200" placeholder="${t('headerPh')}">${esc(s.headerLines)}</textarea></label>
      <div class="two"><label>${t('taxRate')}<input class="field num" id="stax" inputmode="decimal" value="${s.tax}"></label>
      <label>${t('float')}<input class="field num" id="sfloat" inputmode="decimal" value="${centsToInput(s.float)}"></label></div>
      <label>${t('footer')}<input class="field" id="sfoot" value="${esc(s.footer)}" maxlength="96"></label>
      <p class="hint" style="margin:0">${t('taxNote')}</p>
      <button type="button" class="btn primary" id="ssave" style="justify-self:start">${t('save')}</button>
    </div>

    <div class="panel form">
      <h3>${t('checkout')}</h3>
      <label class="toggle"><span><b>${t('tipsOpt')}</b><span class="hint">${t('tipsDesc')}</span></span><input type="checkbox" data-flag="tipsOn" ${s.tipsOn ? 'checked' : ''}></label>
      <label class="toggle"><span><b>${t('discOpt')}</b><span class="hint">${t('discDesc')}</span></span><input type="checkbox" data-flag="discOn" ${s.discOn ? 'checked' : ''}></label>
      <label>${t('newPin')}<input class="field num" id="spin" inputmode="numeric" maxlength="4" value="" placeholder="••••" style="max-width:160px" autocomplete="off"></label>
      <button type="button" class="btn" id="spinsave" style="justify-self:start">${t('savePin')}</button>
    </div>

    <div class="panel form">
      <h3>${t('printerTitle')}</h3>
      ${isTauri ? '' : `<p class="notice">${t('browserPrintNote')}</p>`}
      <label>${t('printerMode')}<select class="field" id="pmode">
        <option value="none" ${p.mode === 'none' ? 'selected' : ''}>${t('pmNone')}</option>
        <option value="system" ${p.mode === 'system' ? 'selected' : ''}>${t('pmSystem')}</option>
        <option value="network" ${p.mode === 'network' ? 'selected' : ''}>${t('pmNetwork')}</option></select></label>
      ${p.mode === 'system' ? `<div class="two"><label>${t('printerName')}<select class="field" id="pname"><option value="">—</option>${missing}${printerOpts}</select></label>
        <button type="button" class="btn sm" id="prefresh" style="align-self:end">${t('refresh')}</button></div>
        ${printers && !printers.length ? `<p class="hint" style="margin:0">${t('noPrintersFound')}</p>` : ''}` : ''}
      ${p.mode === 'network' ? `<div class="two"><label>${t('printerHost')}<input class="field" id="phost" value="${esc(p.host)}" placeholder="192.168.1.50"></label>
        <label>${t('printerPort')}<input class="field num" id="pport" inputmode="numeric" value="${esc(p.port)}"></label></div>` : ''}
      <label>${t('codepage')}<select class="field" id="pcp"><option value="ascii" ${p.codepage === 'ascii' ? 'selected' : ''}>${t('cpAscii')}</option><option value="cp850" ${p.codepage === 'cp850' ? 'selected' : ''}>${t('cpLatin')}</option></select></label>
      <label class="toggle"><span><b>${t('optReceipt')}</b></span><input type="checkbox" data-flag="printReceipt" ${s.printReceipt ? 'checked' : ''}></label>
      <label class="toggle"><span><b>${t('optKitchen')}</b></span><input type="checkbox" data-flag="printKitchen" ${s.printKitchen ? 'checked' : ''}></label>
      <label class="toggle"><span><b>${t('optDrawer')}</b><span class="hint">${t('optDrawerDesc')}</span></span><input type="checkbox" data-flag="drawerOnCash" ${s.drawerOnCash ? 'checked' : ''}></label>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn" id="stest">${t('testPrint')}</button><button type="button" class="btn" id="sdrawer" ${hasPrinter() ? '' : 'disabled'}>${t('drawerTest')}</button></div>
      <p class="hint" style="margin:0">${t('printerHelp')}</p>
    </div>

    <div class="panel form">
      <h3>${t('backupTitle')}</h3>
      <p class="hint" style="margin:0">${t('backupHint')}</p>
      <label>${t('backupDir')}<input class="field" id="sbdir" value="${esc(s.backupDir)}" placeholder="E:\\DevPos-respaldos"></label>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn" id="sbdirsave">${t('save')}</button><button type="button" class="btn warm" id="sbackup" ${isTauri ? '' : 'disabled'}>${t('backupNow')}</button></div>
      <p class="hint" style="margin:0">${t('lastBackup')}: ${lastBackup ? dateTime(lastBackup.modifiedAt) : '—'}${dataDir ? `<br>${t('dataFolder')}: <code>${esc(dataDir)}</code>` : ''}</p>
    </div>

    ${telegramPanel(s.telegram)}

    <div class="panel form">
      <h3>${t('systemTitle')}</h3>
      <label class="toggle"><span><b>${t('kioskOpt')}</b><span class="hint">${t('kioskDesc')}</span></span><input type="checkbox" id="skiosk" ${s.kiosk ? 'checked' : ''}></label>
      <label class="toggle"><span><b>${t('autostartOpt')}</b><span class="hint">${t('autostartDesc')}</span></span><input type="checkbox" id="sauto" ${autostart ? 'checked' : ''} ${isTauri ? '' : 'disabled'}></label>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${resetAsk ? `<div class="confirm"><span>${t('resetQ')}</span><button type="button" class="btn sm danger" id="sresetyes">OK</button><button type="button" class="btn sm" id="sresetno">${t('cancel')}</button></div>` : `<button type="button" class="btn" id="sreset">${t('resetAll')}</button>`}
        ${isTauri ? `<button type="button" class="btn danger" id="squit">${t('quitApp')}</button>` : ''}
      </div>
      <p class="hint" style="margin:0">DevPos v${__APP_VERSION__}</p>
    </div>
    </div></div></section>`;
  },
  async click(e) {
    const s = S.settings;
    if (e.target.closest('#ssave')) {
      s.name = document.getElementById('sname').value.trim() || s.name;
      s.headerLines = document.getElementById('shead').value;
      const tax = parseFloat(document.getElementById('stax').value);
      if (!(tax >= 0 && tax <= 30)) { toast(t('badTax'), 'error'); return; }
      s.tax = tax;
      s.float = toCents(document.getElementById('sfloat').value);
      s.footer = document.getElementById('sfoot').value;
      if (await saveSettings()) toast(t('saved'));
      render(); return;
    }
    if (e.target.closest('#spinsave')) {
      const v = document.getElementById('spin').value.trim();
      if (!/^\d{4}$/.test(v)) { toast(t('pinInvalid'), 'error'); return; }
      s.pin = v; if (await saveSettings()) toast(t('saved'));
      document.getElementById('spin').value = ''; return;
    }
    if (e.target.closest('#prefresh')) { printers = null; loadSystemInfo(); return; }
    if (e.target.closest('#stest')) { showTest(); return; }
    if (e.target.closest('#sdrawer')) { try { await openDrawer(); toast(t('drawerOpened')); } catch (err) { toast(errText(err), 'error'); } return; }
    if (e.target.closest('#sbdirsave')) { s.backupDir = document.getElementById('sbdir').value.trim(); if (await saveSettings()) toast(t('saved')); return; }
    if (e.target.closest('#sbackup')) {
      try {
        const r = await store.backup(s.backupDir);
        toast(r.extraError ? t('backupExtraFailed') + ' ' + r.extraError : t('backupDone'), r.extraError ? 'error' : '');
        lastBackup = await store.lastBackup(); settingsView.render(true);
      } catch (err) { toast(errText(err), 'error'); }
      return;
    }
    if (e.target.closest('#sreset')) { resetAsk = true; settingsView.render(true); return; }
    if (e.target.closest('#sresetno')) { resetAsk = false; settingsView.render(true); return; }
    if (e.target.closest('#sresetyes')) { S.catalog = seedCatalog(); resetAsk = false; if (await saveCatalog()) toast(t('saved')); settingsView.render(true); return; }
    if (e.target.closest('#squit')) { askPin(() => store.quit()); return; }
    if (e.target.closest('#tgsave')) {
      const v = document.getElementById('tgtoken').value.trim();
      if (v && v !== s.telegram.token) { s.telegram.token = v; s.telegram.chatId = ''; s.telegram.chatName = ''; }
      if (await saveSettings()) toast(t('saved'));
      settingsView.render(true); return;
    }
    if (e.target.closest('#tgconnect')) {
      const v = document.getElementById('tgtoken').value.trim();
      if (v) s.telegram.token = v;
      try {
        const chat = await store.telegramFindChat(s.telegram.token);
        if (!chat) { toast(t('tgNoChatYet'), 'error'); await saveSettings(); settingsView.render(true); return; }
        Object.assign(s.telegram, { chatId: chat.id, chatName: chat.name, enabled: true });
        await saveSettings();
        toast(t('tgConnected') + ' ' + chat.name);
      } catch (err) { toast(errText(err), 'error'); }
      settingsView.render(true); return;
    }
    if (e.target.closest('#tgtest')) {
      try { await tgSendNow(t('tgTestText').replace('{name}', s.name)); toast(t('tgSent')); } catch (err) { toast(errText(err), 'error'); }
      settingsView.render(true); return;
    }
    if (e.target.closest('#tgunlink')) {
      Object.assign(s.telegram, { enabled: false, chatId: '', chatName: '' });
      if (await saveSettings()) toast(t('saved'));
      settingsView.render(true);
    }
  },
  async change(e) {
    const s = S.settings, p = s.printer;
    const tg = e.target.dataset?.tg;
    if (tg) { s.telegram[tg] = e.target.checked; if (await saveSettings()) toast(t('saved')); if (tg === 'enabled' && e.target.checked) tick(true); return; }
    const flag = e.target.dataset?.flag;
    if (flag) { s[flag] = e.target.checked; if (await saveSettings()) toast(t('saved')); return; }
    if (e.target.id === 'pmode') { p.mode = e.target.value; await saveSettings(); settingsView.render(true); return; }
    if (e.target.id === 'pname') { p.name = e.target.value; if (await saveSettings()) toast(t('saved')); settingsView.render(true); return; }
    if (e.target.id === 'phost') { p.host = e.target.value.trim(); if (await saveSettings()) toast(t('saved')); settingsView.render(true); return; }
    if (e.target.id === 'pport') { p.port = parseInt(e.target.value, 10) || 9100; if (await saveSettings()) toast(t('saved')); return; }
    if (e.target.id === 'pcp') { p.codepage = e.target.value; if (await saveSettings()) toast(t('saved')); return; }
    if (e.target.id === 'skiosk') {
      s.kiosk = e.target.checked; await saveSettings();
      try { await store.setFullscreen(s.kiosk); } catch (err) { toast(errText(err), 'error'); }
      return;
    }
    if (e.target.id === 'sauto') {
      try { await store.setAutostart(e.target.checked); autostart = e.target.checked; toast(t('saved')); } catch (err) { e.target.checked = !e.target.checked; toast(errText(err), 'error'); }
    }
  }
};

/* Vista previa de la hoja de prueba, y si hay impresora, la imprime. */
function showTest() {
  const doc = testDoc(S.settings, t);
  ui.testResult = hasPrinter() ? t('printing') : '';
  const m = {
    draw() {
      layer().innerHTML = modalHtml({
        title: t('testPrint'),
        body: `${hasPrinter() ? `<p class="pstatus">${esc(ui.testResult)}</p>` : `<p class="notice">${t('noPrinterNote')}</p>`}<div class="slip num slipcol">${docHtml(doc, esc)}</div>
          <p class="hint" style="margin:0">${t('testHelp')}</p>`,
        foot: `<button type="button" class="btn primary" data-close>OK</button>`
      });
    }
  };
  openModal(m);
  if (hasPrinter()) printTest().then(() => { ui.testResult = t('printedOk'); m.draw(); }, err => { ui.testResult = errText(err); m.draw(); });
}

function telegramPanel(g) {
  const linked = !!g.chatId;
  const pend = pendingCount();
  return `<div class="panel form">
      <h3>${t('tgTitle')}</h3>
      <p class="hint" style="margin:0">${t('tgHint')}</p>
      <ol class="steps">
        <li>${t('tgStep1')}</li>
        <li>${t('tgStep2')}</li>
        <li>${t('tgStep3')}</li>
        <li>${t('tgStep4')}</li>
      </ol>
      <label>${t('tgToken')}<input class="field" id="tgtoken" type="password" value="${esc(g.token)}" placeholder="123456789:AAH…" autocomplete="off" spellcheck="false"></label>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn" id="tgsave">${t('save')}</button>
        <button type="button" class="btn warm" id="tgconnect" ${g.token ? '' : 'disabled'}>${t('tgConnect')}</button>
        ${linked ? `<button type="button" class="btn" id="tgtest">${t('tgTest')}</button><button type="button" class="btn danger" id="tgunlink">${t('tgUnlink')}</button>` : ''}
      </div>
      ${linked ? `<p class="pstatus ok">${t('tgLinkedTo')} ${esc(g.chatName || g.chatId)}</p>` : `<p class="hint" style="margin:0">${t('tgNotLinked')}</p>`}
      ${linked ? `
      <label class="toggle"><span><b>${t('tgEnabled')}</b></span><input type="checkbox" data-tg="enabled" ${g.enabled ? 'checked' : ''}></label>
      <label class="toggle"><span><b>${t('tgHourly')}</b><span class="hint">${t('tgHourlyDesc')}</span></span><input type="checkbox" data-tg="hourly" ${g.hourly ? 'checked' : ''}></label>
      <label class="toggle"><span><b>${t('tgOnClose')}</b><span class="hint">${t('tgOnCloseDesc')}</span></span><input type="checkbox" data-tg="onClose" ${g.onClose ? 'checked' : ''}></label>
      <p class="hint" style="margin:0">${t('tgLastOk')}: ${tgStatus.lastOk ? dateTime(tgStatus.lastOk) : '—'}${pend ? ` · ${t('tgPending')}: ${pend}` : ''}${tgStatus.lastError ? `<br><span style="color:var(--danger)">${esc(tgStatus.lastError)}</span>` : ''}</p>` : ''}
    </div>`;
}
