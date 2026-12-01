import { webStore } from './web.js';
import { tauriStore } from './tauri.js';

export const isTauri = typeof window !== 'undefined' && !!window.__TAURI_INTERNALS__;
export const store = isTauri ? tauriStore : webStore;
