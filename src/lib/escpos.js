/* Codifica un documento de receipt.js a bytes ESC/POS (Epson y compatibles: Rongta RP331).
   codepage 'ascii' = quita acentos (siempre sale bien); 'cp850' = imprime acentos con la
   tabla PC850 (ESC t 2). Si en la prueba de impresión salen símbolos raros, usar 'ascii'. */

const ESC = 0x1b, GS = 0x1d, LF = 0x0a;

export const CMD = {
  init: [ESC, 0x40],
  alignLeft: [ESC, 0x61, 0], alignCenter: [ESC, 0x61, 1],
  boldOn: [ESC, 0x45, 1], boldOff: [ESC, 0x45, 0],
  sizeNormal: [GS, 0x21, 0x00], sizeDouble: [GS, 0x21, 0x11],
  codepage850: [ESC, 0x74, 2],
  /* Pulso al pin 2 del conector del cajón: 25*2 ms encendido, 250*2 ms apagado. */
  drawer: [ESC, 0x70, 0, 25, 250],
  /* Avanza 4 renglones y corte parcial. */
  cut: [GS, 0x56, 0x42, 4]
};

const CP850 = {
  'Ç': 0x80, 'ü': 0x81, 'é': 0x82, 'â': 0x83, 'ä': 0x84, 'à': 0x85, 'å': 0x86, 'ç': 0x87, 'ê': 0x88, 'ë': 0x89,
  'è': 0x8a, 'ï': 0x8b, 'î': 0x8c, 'ì': 0x8d, 'Ä': 0x8e, 'Å': 0x8f, 'É': 0x90, 'ô': 0x93, 'ö': 0x94, 'ò': 0x95,
  'û': 0x96, 'ù': 0x97, 'Ö': 0x99, 'Ü': 0x9a, '£': 0x9c, '×': 0x9e, 'á': 0xa0, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3,
  'ñ': 0xa4, 'Ñ': 0xa5, 'ª': 0xa6, 'º': 0xa7, '¿': 0xa8, '½': 0xab, '¼': 0xac, '¡': 0xad, 'Á': 0xb5, 'Â': 0xb6,
  'À': 0xb7, '¢': 0xbd, 'ã': 0xc6, 'Ã': 0xc7, 'Ê': 0xd2, 'Ë': 0xd3, 'È': 0xd4, 'Í': 0xd6, 'Î': 0xd7, 'Ï': 0xd8,
  'Ì': 0xde, 'Ó': 0xe0, 'Ô': 0xe2, 'Ò': 0xe3, 'õ': 0xe4, 'Õ': 0xe5, 'Ú': 0xe9, 'Û': 0xea, 'Ù': 0xeb, '°': 0xf8
};
const PUNCT = { '“': '"', '”': '"', '„': '"', '‘': "'", '’': "'", '–': '-', '—': '-', '−': '-', '…': '...', '•': '*', '·': '.', ' ': ' ', '€': 'EUR' };

export function encodeText(s, codepage = 'ascii') {
  const out = [];
  for (const ch of String(s)) {
    const p = PUNCT[ch];
    if (p) { for (const c of p) out.push(c.charCodeAt(0)); continue; }
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code < 0x7f) { out.push(code); continue; }
    if (codepage === 'cp850' && CP850[ch] != null) { out.push(CP850[ch]); continue; }
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (base && base.charCodeAt(0) < 0x7f && base.charCodeAt(0) >= 0x20) { for (const c of base) if (c.charCodeAt(0) < 0x7f) out.push(c.charCodeAt(0)); continue; }
    out.push(0x3f); /* ? */
  }
  return out;
}

/* opts: {codepage, drawer:boolean, cut:boolean} */
export function encodeDoc(doc, opts = {}) {
  const cp = opts.codepage || 'ascii';
  const b = [...CMD.init];
  if (cp === 'cp850') b.push(...CMD.codepage850);
  if (opts.drawer) b.push(...CMD.drawer);
  for (const l of doc) {
    if (l.center) b.push(...CMD.alignCenter);
    if (l.big) b.push(...CMD.sizeDouble);
    if (l.bold || l.big) b.push(...CMD.boldOn);
    b.push(...encodeText(l.text, cp), LF);
    if (l.bold || l.big) b.push(...CMD.boldOff);
    if (l.big) b.push(...CMD.sizeNormal);
    if (l.center) b.push(...CMD.alignLeft);
  }
  if (opts.cut !== false) b.push(...CMD.cut);
  return b;
}

export const drawerOnly = () => [...CMD.init, ...CMD.drawer];
