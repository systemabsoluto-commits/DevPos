/* Editor del menú (protegido con PIN): productos, precios, modificadores y categorías. */
import { S, t, main, toast, saveCatalog } from '../app.js';
import { esc, uid, clone } from '../lib/util.js';
import { money, toCents, centsToInput } from '../lib/money.js';
import { picHtml } from './order.js';

let msub = 'items', editing = null, delAsk = null;

export const menuView = {
  render() {
    const C = S.catalog;
    const sub = [['items', t('products')], ['prices', t('prices')], ['groups', t('mods')], ['cats', t('cats')]];
    let body = '';
    if (msub === 'items') {
      const it = editing && editing.kind === 'item' ? editing.data : null;
      body = `<div class="split"><div class="panel"><div class="ph" style="margin-bottom:8px"><h3 style="margin:0">${t('products')}</h3><button type="button" class="btn sm warm" data-newitem>+ ${t('newItem')}</button></div>
        <div class="list">${C.items.map(i => `<div class="row">${picHtml(i)}<div class="grow"><b>${esc(i.name)}</b><span>${esc((C.cats.find(c => c.id === i.cat) || {}).name || '')} · ${i.price ? `<span class="num">${money(i.price)}</span>` : t('noPrice')}</span></div><button type="button" class="btn sm" data-edititem="${i.id}">${t('edit')}</button></div>`).join('')}</div></div>
        <div class="panel">${it ? itemForm(it) : `<p class="hint">${t('pickItemHint')}</p>`}</div></div>`;
    } else if (msub === 'prices') {
      body = `<div class="panel" style="max-width:640px"><p class="hint" style="margin-top:0">${t('pricesHint')}</p><div class="tblwrap"><table class="ptable"><tbody>${C.cats.map(c => {
        const its = C.items.filter(i => i.cat === c.id);
        return its.length ? `<tr><th colspan="2">${esc(c.name)}</th></tr>` + its.map(i => `<tr><td style="white-space:normal">${esc(i.name)}</td><td style="text-align:right"><input class="field num" data-price="${i.id}" inputmode="decimal" value="${centsToInput(i.price)}" placeholder="0.00" aria-label="${t('price')} ${esc(i.name)}"></td></tr>`).join('') : '';
      }).join('')}</tbody></table></div></div>`;
    } else if (msub === 'groups') {
      const g = editing && editing.kind === 'group' ? editing.data : null;
      body = `<div class="split"><div class="panel"><div class="ph" style="margin-bottom:8px"><h3 style="margin:0">${t('mods')}</h3><button type="button" class="btn sm warm" data-newgroup>+ ${t('newGroup')}</button></div>
        <div class="list">${C.groups.map(g => `<div class="row"><div class="grow"><b>${esc(g.name)}</b><span>${g.multi ? t('multi') : t('single')}${g.req ? ' · ' + t('isReq') : ''} · ${g.opts.map(o => esc(o.name)).join(', ')}</span></div><button type="button" class="btn sm" data-editgroup="${g.id}">${t('edit')}</button></div>`).join('')}</div></div>
        <div class="panel">${g ? groupForm(g) : `<p class="hint">${t('groupsHint')}</p>`}</div></div>`;
    } else {
      body = `<div class="panel" style="max-width:560px"><div class="list">${C.cats.map(c => `<div class="row"><input class="field" data-catname="${c.id}" value="${esc(c.name)}" aria-label="${t('catName')}"><span class="hint num" style="white-space:nowrap">${C.items.filter(i => i.cat === c.id).length} ${t('items')}</span>${delAsk === c.id ? `<button type="button" class="btn sm danger" data-delcatyes="${c.id}">${t('delQ')}</button>` : `<button type="button" class="btn sm danger" data-delcat="${c.id}" ${C.items.some(i => i.cat === c.id) ? 'disabled' : ''}>${t('delete')}</button>`}</div>`).join('')}</div>
        <div class="row"><input class="field" id="newcat" placeholder="${t('newCat')}"><button type="button" class="btn sm warm" data-addcat>+ ${t('add')}</button></div></div>`;
    }
    main().innerHTML = `<section class="view"><div class="page"><div class="wrap"><div class="ph"><h2>${t('menu')}</h2><div class="subtabs">${sub.map(([k, l]) => `<button type="button" class="chip" data-msub="${k}" aria-pressed="${msub === k}">${l}</button>`).join('')}</div></div>${body}</div></div></section>`;
  },
  async click(e) {
    const C = S.catalog;
    const r = () => menuView.render();
    const ms = e.target.closest('[data-msub]'); if (ms) { msub = ms.dataset.msub; editing = null; delAsk = null; r(); return; }
    if (e.target.closest('[data-newitem]')) { editing = { kind: 'item', data: { _new: true, id: uid(), name: '', price: 0, cat: (C.cats[0] || {}).id, img: '', color: 1 + Math.floor(Math.random() * 5), groupIds: [] } }; delAsk = null; r(); return; }
    const ei = e.target.closest('[data-edititem]'); if (ei) { editing = { kind: 'item', data: clone(C.items.find(i => i.id === ei.dataset.edititem)) }; delAsk = null; r(); return; }
    if (e.target.closest('[data-noimg]')) { readItemForm(); editing.data.img = ''; r(); return; }
    if (e.target.closest('[data-saveitem]')) {
      readItemForm(); const d = editing.data;
      if (!d.name.trim()) { document.getElementById('fname').focus(); return; }
      if (!d.cat) { toast(t('needCat'), 'error'); return; }
      d.name = d.name.trim();
      const isNew = d._new; delete d._new;
      if (isNew) C.items.push(d); else C.items[C.items.findIndex(i => i.id === d.id)] = d;
      editing = { kind: 'item', data: clone(d) };
      if (await saveCatalog()) toast(t('saved'));
      r(); return;
    }
    if (e.target.closest('[data-delitem]')) { delAsk = editing.data.id; readItemForm(); r(); return; }
    if (e.target.closest('[data-delitemyes]')) { C.items = C.items.filter(i => i.id !== editing.data.id); editing = null; delAsk = null; await saveCatalog(); r(); return; }
    if (e.target.closest('[data-newgroup]')) { editing = { kind: 'group', data: { _new: true, id: uid(), name: '', multi: false, req: false, opts: [{ id: uid(), name: '', price: 0 }] } }; delAsk = null; r(); return; }
    const eg = e.target.closest('[data-editgroup]'); if (eg) { editing = { kind: 'group', data: clone(C.groups.find(g => g.id === eg.dataset.editgroup)) }; delAsk = null; r(); return; }
    if (e.target.closest('[data-oadd]')) { readGroupForm(); editing.data.opts.push({ id: uid(), name: '', price: 0 }); r(); return; }
    const od = e.target.closest('[data-odel]'); if (od) { readGroupForm(); editing.data.opts.splice(+od.dataset.odel, 1); r(); return; }
    if (e.target.closest('[data-savegroup]')) {
      readGroupForm(); const d = editing.data;
      if (!d.name.trim()) { document.getElementById('gname').focus(); return; }
      d.name = d.name.trim();
      d.opts = d.opts.filter(o => o.name.trim()).map(o => ({ ...o, name: o.name.trim() }));
      if (!d.opts.length) { toast(t('needOption'), 'error'); return; }
      const isNew = d._new; delete d._new;
      if (isNew) C.groups.push(d); else C.groups[C.groups.findIndex(g => g.id === d.id)] = d;
      editing = { kind: 'group', data: clone(d) };
      if (await saveCatalog()) toast(t('saved'));
      r(); return;
    }
    if (e.target.closest('[data-delgroup]')) { readGroupForm(); delAsk = editing.data.id; r(); return; }
    if (e.target.closest('[data-delgroupyes]')) {
      const id = editing.data.id;
      C.groups = C.groups.filter(g => g.id !== id);
      C.items.forEach(i => { i.groupIds = i.groupIds.filter(x => x !== id); });
      editing = null; delAsk = null; await saveCatalog(); r(); return;
    }
    if (e.target.closest('[data-addcat]')) { const v = document.getElementById('newcat').value.trim(); if (v) { C.cats.push({ id: uid(), name: v }); await saveCatalog(); r(); } return; }
    const dc = e.target.closest('[data-delcat]'); if (dc) { delAsk = dc.dataset.delcat; r(); return; }
    const dy = e.target.closest('[data-delcatyes]'); if (dy) { C.cats = C.cats.filter(c => c.id !== dy.dataset.delcatyes); delAsk = null; await saveCatalog(); r(); }
  },
  async change(e) {
    const C = S.catalog;
    if (e.target.id === 'fimg') {
      const f = e.target.files[0]; if (!f) return;
      readItemForm();
      try { editing.data.img = await shrinkImage(f); } catch (err) { toast(t('imgFailed'), 'error'); }
      menuView.render(); return;
    }
    const pr = e.target.closest?.('[data-price]');
    if (pr) {
      const i = C.items.find(i => i.id === pr.dataset.price); if (!i) return;
      i.price = toCents(pr.value); pr.value = centsToInput(i.price);
      if (await saveCatalog()) toast(t('saved'));
      return;
    }
    const cn = e.target.closest?.('[data-catname]');
    if (cn) { const c = C.cats.find(c => c.id === cn.dataset.catname); if (c) { c.name = cn.value.trim() || c.name; cn.value = c.name; await saveCatalog(); } }
  }
};

function itemForm(i) {
  const C = S.catalog;
  return `<div class="form"><div class="ph"><h3 style="margin:0">${i._new ? t('newItem') : esc(i.name)}</h3></div>
    <div style="display:flex;gap:12px;align-items:center">${picHtml(i, 'thumb')}<div class="checks"><label style="cursor:pointer">${t('chooseImg')}<input type="file" accept="image/*" id="fimg" hidden></label>${i.img ? `<button type="button" class="btn sm" data-noimg>${t('quitImg')}</button>` : ''}</div></div>
    <label>${t('itemName')}<input class="field" id="fname" value="${esc(i.name)}" maxlength="40"></label>
    <div class="two"><label>${t('price')}<input class="field num" id="fprice" inputmode="decimal" value="${(i.price / 100).toFixed(2)}"></label>
    <label>${t('category')}<select class="field" id="fcat">${C.cats.map(c => `<option value="${c.id}" ${c.id === i.cat ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label></div>
    <div><div class="hint" style="margin-bottom:6px;font-weight:600">${t('groupsFor')}</div><div class="checks">${C.groups.map(g => `<label><input type="checkbox" data-gid="${g.id}" ${i.groupIds.includes(g.id) ? 'checked' : ''}> ${esc(g.name)}</label>`).join('')}</div></div>
    <div style="display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap">${i._new ? '<span></span>' : delAsk === i.id ? `<button type="button" class="btn danger" data-delitemyes>${t('delQ')}</button>` : `<button type="button" class="btn danger" data-delitem>${t('delete')}</button>`}<button type="button" class="btn primary" data-saveitem>${t('save')}</button></div></div>`;
}

function groupForm(g) {
  return `<div class="form"><label>${t('groupName')}<input class="field" id="gname" value="${esc(g.name)}" maxlength="40"></label>
    <div class="two"><label>${t('groupType')}<select class="field" id="gmulti"><option value="0" ${g.multi ? '' : 'selected'}>${t('single')}</option><option value="1" ${g.multi ? 'selected' : ''}>${t('multi')}</option></select></label>
    <label style="align-self:end;flex-direction:row;display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" id="greq" ${g.req ? 'checked' : ''}> ${t('isReq')}</label></div>
    <div class="optrow hint" style="font-weight:600"><span>${t('option')}</span><span>${t('extra')}</span><span></span></div>
    ${g.opts.map((o, ix) => `<div class="optrow"><input class="field" data-oname="${ix}" value="${esc(o.name)}" aria-label="${t('option')}" maxlength="40"><input class="field num" data-oprice="${ix}" inputmode="decimal" value="${(o.price / 100).toFixed(2)}" aria-label="${t('extra')}"><button type="button" class="btn sm danger" data-odel="${ix}" aria-label="${t('delete')}">×</button></div>`).join('')}
    <button type="button" class="btn sm" data-oadd style="justify-self:start">+ ${t('addOpt')}</button>
    <div style="display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap">${g._new ? '<span></span>' : delAsk === g.id ? `<button type="button" class="btn danger" data-delgroupyes>${t('delQ')}</button>` : `<button type="button" class="btn danger" data-delgroup>${t('delete')}</button>`}<button type="button" class="btn primary" data-savegroup>${t('save')}</button></div></div>`;
}

function readGroupForm() {
  const g = editing.data;
  g.name = document.getElementById('gname').value; g.multi = document.getElementById('gmulti').value === '1'; g.req = document.getElementById('greq').checked;
  g.opts.forEach((o, ix) => { o.name = document.querySelector(`[data-oname="${ix}"]`).value; o.price = toCents(document.querySelector(`[data-oprice="${ix}"]`).value); });
}
function readItemForm() {
  const i = editing.data;
  i.name = document.getElementById('fname').value; i.price = toCents(document.getElementById('fprice').value); i.cat = document.getElementById('fcat').value;
  i.groupIds = [...document.querySelectorAll('[data-gid]')].filter(x => x.checked).map(x => x.dataset.gid);
}

/* Las fotos se reducen a 480 px para que el menú no pese. */
function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = reject;
    r.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const c = document.createElement('canvas'); const s = Math.min(1, 480 / Math.max(img.width, img.height));
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.8));
      };
      img.src = r.result;
    };
    r.readAsDataURL(file);
  });
}
