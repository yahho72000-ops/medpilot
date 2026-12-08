// 画面で共通の部品

import { esc, yen, mdw } from '../util.js';
import { catName, mainCats } from '../model.js';
import { icon } from '../ui.js';

export function hdr(title, back = 'back', right = '') {
  return `<header class="hdr">
    <button type="button" class="back" data-act="${back}">${icon('chevL')}<span>戻る</span></button>
    <div class="hdr-title">${esc(title)}</div>
    <div class="hdr-right">${right}</div>
  </header>`;
}

export function entryTitle(e) {
  if (e.store) return e.store;
  if (e.memo) return e.memo;
  return e.type === 'income' ? '臨時収入' : catName(e.cat);
}

export function entryRow(e, { date = true } = {}) {
  const income = e.type === 'income';
  const sub = income ? (e.source === 'adjust' || e.source === 'start' ? '残高合わせ' : '収入') : mainCats(e).map(catName).join('・');
  const n = Array.isArray(e.items) && e.items.length > 1 ? `・${e.items.length}品` : '';
  return `<button type="button" class="erow" data-act="openEntry" data-id="${esc(e.id)}">
    <span class="erow-main"><span class="erow-t">${esc(entryTitle(e))}</span><span class="erow-s">${date ? `${esc(mdw(e.date))}・` : ''}${esc(sub)}${n}</span></span>
    <span class="erow-amt ${income ? 'inc' : ''}">${income ? '+' : ''}${yen(e.amount)}</span>
  </button>`;
}

// カテゴリを選ぶボタンの並び
export function catGrid(list, selected, act = 'pickCat') {
  return `<div class="catgrid">${list
    .map((c) => `<button type="button" class="catpill ${c.id === selected ? 'on' : ''}" data-act="${act}" data-cat="${esc(c.id)}">${esc(c.name)}</button>`)
    .join('')}</div>`;
}
