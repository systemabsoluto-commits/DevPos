/* Menú real de Los 2 Tapatios (los precios los pone el dueño en Menú > Precios). */
import { uid } from '../lib/util.js';

const files = import.meta.glob('../assets/menu/*.webp', { eager: true, query: '?url', import: 'default' });
const MENU_IMGS = Object.fromEntries(Object.entries(files).map(([p, url]) => [p.match(/(\d+)\.webp$/)[1], url]));

/* Las fotos del menú se guardan como "menu:NN"; las que sube el dueño, como data URL. */
export const imgUrl = img => (img && img.startsWith('menu:') ? MENU_IMGS[img.slice(5)] || '' : img || '');

const NAMES = {
  1: '5 Tacos', 2: 'Tacos Plate', 3: 'Torta', 4: 'Burrito', 5: 'Burrito Plate', 6: 'Macho Burrito', 7: 'Burrito California',
  8: 'Quesadilla', 9: 'Quesadilla Plate', 10: 'Quesabirrias', 11: 'Birria Plate', 12: 'Sopes', 13: 'Flautas', 14: 'Flautas Plate',
  15: 'Tostada de Ceviche', 16: 'Tostada de Carne', 17: 'Mulitas', 18: 'Nachos', 19: 'Asada Fries', 20: 'Cheeseburger',
  21: '2 Tapatios Burger', 22: 'Pollo Asado', 23: 'Carne Asada', 24: 'Carnitas Plate', 25: 'Botana de Carnitas', 26: 'Family Pack'
};

export function seedCatalog() {
  const g = (name, multi, req, opts) => ({ id: uid(), name, multi, req, opts: opts.map(n => ({ id: uid(), name: n, price: 0 })) });
  const meats = ['Asada', 'Pollo', 'Pastor', 'Carnitas', 'Birria', 'Tripa', 'Lengua', 'Buche', 'Cabeza', 'Barbacoa'];
  const gMeat = g('Carne / Meat', false, true, meats);
  const gMix = g('Carnes (puede elegir varias)', true, true, meats);
  const gSin = g('Sin…', true, false, ['Sin cebolla', 'Sin cilantro', 'Sin salsa', 'Sin verdura']);
  const gSoda = g('Refresco', false, true, ['Coke', 'Fanta']);
  const gAgua = g('Sabor', false, true, ['Horchata', 'Jamaica']);
  const cats = ['Tacos', 'Burritos', 'Tortas & Burgers', 'Quesadillas', 'Platos', 'Antojitos', 'Bebidas', 'Family Pack'].map(n => ({ id: uid(), name: n }));
  const [cT, cB, cTB, cQ, cP, cA, cD, cF] = cats;
  const it = (n, cat, name, groups, color) => ({
    id: uid(), cat: cat.id, name: NAMES[n] || name, price: 0,
    img: NAMES[n] ? 'menu:' + String(n).padStart(2, '0') : '', color: color || 1, groupIds: groups.map(x => x.id)
  });
  const M = [gMeat, gSin];
  const items = [
    it(1, cT, '', M), it(2, cT, '', M),
    it(4, cB, '', M), it(5, cB, '', M), it(6, cB, '', M), it(7, cB, '', M),
    it(3, cTB, '', M), it(20, cTB, '', [gSin]), it(21, cTB, '', [gSin]),
    it(8, cQ, '', [gMeat]), it(9, cQ, '', [gMeat]), it(10, cQ, '', []), it(17, cQ, '', [gMeat]),
    it(11, cP, '', []), it(14, cP, '', []), it(22, cP, '', []), it(23, cP, '', []), it(24, cP, '', []),
    it(12, cA, '', M), it(13, cA, '', []), it(15, cA, '', []), it(16, cA, '', [gMeat]), it(18, cA, '', [gMeat]), it(19, cA, '', []), it(25, cA, '', []),
    it(0, cD, 'Jarritos', [], 2), it(0, cD, 'Can Soda', [], 4), it(0, cD, 'Coke / Fanta (botella)', [gSoda], 3), it(0, cD, 'Water Bottle', [], 4), it(0, cD, 'Aguas Frescas', [gAgua], 5),
    it(26, cF, '', [gMix])
  ];
  return { cats, groups: [gMeat, gMix, gSin, gSoda, gAgua], items };
}

export const defaultSettings = () => ({
  lang: 'es', name: 'Los 2 Tapatios', tax: 9.583, float: 10000, footer: 'Gracias por su visita', headerLines: '',
  pin: '1234', tipsOn: false, discOn: false,
  printer: { mode: 'none', name: '', host: '', port: 9100, codepage: 'ascii' },
  printReceipt: true, printKitchen: true, drawerOnCash: true,
  kiosk: false, backupDir: '',
  telegram: { enabled: false, token: '', chatId: '', chatName: '', hourly: true, onClose: true }
});
