/* Puente a los comandos de Rust (src-tauri/src/lib.rs). Los datos viven en SQLite. */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

/* Rust devuelve errores como texto "CODIGO: detalle"; aquí se convierten en Error con .code. */
async function call(cmd, args) {
  try { return await invoke(cmd, args); } catch (err) {
    const msg = typeof err === 'string' ? err : err?.message || String(err);
    const e = new Error(msg);
    e.code = msg.split(':')[0].trim();
    throw e;
  }
}

export const tauriStore = {
  kind: 'tauri',
  bootstrap: () => call('bootstrap'),
  kvSet: (key, value) => call('kv_set', { key, value: JSON.stringify(value) }),
  openShift: startCash => call('open_shift', { startCash }),
  closeShift: (shiftId, countedCash, expectedCash, summary, extraBackupDir) =>
    call('close_shift', { shiftId, countedCash, expectedCash, summary, extraBackupDir: extraBackupDir || null }),
  createOrder: order => call('create_order', { order }),
  voidOrder: (uuid, reason) => call('void_order', { uuid, reason }),
  addEvent: (type, data) => call('add_event', { kind: type, data: data ?? null }),
  shiftData: shiftId => call('shift_data', { shiftId }),
  listShifts: limit => call('list_shifts', { limit }),
  ordersBetween: (from, to) => call('orders_between', { from, to }),
  backup: extraBackupDir => call('backup_now', { extraBackupDir: extraBackupDir || null }),
  lastBackup: () => call('last_backup'),
  listPrinters: () => call('list_printers'),
  printRaw: (target, bytes) => call('print_raw', { target, bytes }),
  telegramSend: (token, chatId, text) => call('telegram_send', { token, chatId, text }),
  telegramFindChat: token => call('telegram_find_chat', { token }),
  saveExport: (name, content) => call('save_export', { name, content }),
  getAutostart: () => call('get_autostart'),
  setAutostart: on => call('set_autostart', { on }),
  setFullscreen: on => call('set_fullscreen', { on }),
  quit: () => call('quit_app'),
  onCloseRequested: cb => listen('close-requested', () => cb()),
  dataDir: () => call('data_dir')
};
