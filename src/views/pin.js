/* PIN del dueño. Después de 5 intentos fallidos se bloquea 30 segundos. */
import { S, t, ui, openModal, closeModal, modalIs, modalHtml, layer, logEvent } from '../app.js';

let fails = 0, lockedUntil = 0;

export function askPin(cb) {
  Object.assign(ui, { pin: '', err: '' });
  const m = {
    draw() {
      const left = Math.ceil((lockedUntil - Date.now()) / 1000);
      const err = left > 0 ? t('pinLocked').replace('{s}', left) : ui.err;
      layer().innerHTML = modalHtml({
        title: t('pinTitle'), cls: 'pinmodal', label: t('pinTitle'),
        body: `<div class="pinbox"><div class="dots">${[0, 1, 2, 3].map(i => `<i class="${i < ui.pin.length ? 'on' : ''}"></i>`).join('')}</div><div class="pinerr">${err}</div>
          <div class="pad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].map(k => `<button type="button" data-k="${k}" ${left > 0 ? 'disabled' : ''}>${k}</button>`).join('')}</div></div>`
      });
      if (left > 0) setTimeout(() => { if (modalIs(m)) m.draw(); }, 1000);
    },
    click(e) { const k = e.target.closest('[data-k]'); if (k) key(k.dataset.k); },
    key(e) {
      if (/^[0-9]$/.test(e.key)) { key(e.key); return true; }
      if (e.key === 'Backspace') { key('⌫'); return true; }
      return false;
    }
  };
  function key(k) {
    if (Date.now() < lockedUntil) return;
    if (k === 'C') ui.pin = ''; else if (k === '⌫') ui.pin = ui.pin.slice(0, -1); else if (ui.pin.length < 4) ui.pin += k;
    ui.err = '';
    if (ui.pin.length === 4) {
      if (ui.pin === String(S.settings.pin)) { fails = 0; closeModal(); cb(); return; }
      fails++; ui.pin = ''; ui.err = t('pinBad');
      if (fails >= 5) { lockedUntil = Date.now() + 30000; fails = 0; logEvent('pin_locked'); }
    }
    m.draw();
  }
  openModal(m);
}
