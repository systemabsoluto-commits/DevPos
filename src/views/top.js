import { S, app, t, $, render, saveSettings } from '../app.js';
import { askPin } from './pin.js';
import { hhmm } from '../lib/util.js';

export const top = {
  render() {
    $('bizName').textContent = S.settings.name;
    $('shiftTag').innerHTML = S.shift
      ? `<span class="dot on"></span>${t('shift')} #${S.shift.id} · ${hhmm(S.shift.openedAt)}`
      : `<span class="dot"></span>${t('noShift')}`;
    const tabs = [['order', t('order')], ['reports', t('reports')], ['menu', t('menu')], ['settings', t('settings')]];
    $('tabs').innerHTML = tabs.map(([k, l]) => `<button type="button" class="tab" role="tab" data-view="${k}" aria-selected="${app.view === k}">${l}</button>`).join('');
    document.querySelectorAll('#lang button').forEach(b => b.setAttribute('aria-pressed', b.dataset.lang === S.settings.lang));
    document.documentElement.lang = S.settings.lang;
  },
  wire() {
    $('tabs').addEventListener('click', e => {
      const b = e.target.closest('[data-view]'); if (!b) return;
      const v = b.dataset.view;
      if ((v === 'menu' || v === 'settings') && !app.unlocked) { askPin(() => { app.unlocked = true; app.view = v; render(); }); return; }
      if (v === 'order' || v === 'reports') app.unlocked = false;
      app.ownerReports = false;
      app.view = v; render();
    });
    $('lang').addEventListener('click', e => {
      const b = e.target.closest('[data-lang]');
      if (b) { S.settings.lang = b.dataset.lang; saveSettings(); render(); }
    });
  }
};
