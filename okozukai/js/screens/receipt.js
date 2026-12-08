// レシートの確認：読み取った店・日付・品目・カテゴリを直して保存

import { state, putEntry, deleteEntry, saveLearned } from '../store.js';
import { PICKABLE, catName } from '../model.js';
import { learn, guessCategory } from '../categorize.js';
import { esc, yen, toInt, todayYmd, isYmd } from '../util.js';
import { openSheet, closeSheet, toast, ask, icon } from '../ui.js';
import { hdr, catGrid } from './common.js';

const sumItems = (d) => d.items.reduce((s, x) => s + (Number.isInteger(x.price) ? x.price : 0), 0);

function totalsHtml(d) {
  const sum = sumItems(d);
  const diff = (d.total ?? sum) - sum;
  let note = '';
  if (diff > 0) {
    note = `<div class="alert"><div class="alert-title">品目の合計が ${yen(diff)} 少ないです</div>
      <div class="alert-text">読めなかった品目があるかもしれません。</div>
      <button type="button" class="btn3" data-act="addDiff">差の ${yen(diff)} を「その他」で足す</button></div>`;
  } else if (diff < 0) {
    note = `<div class="alert"><div class="alert-title">品目の合計が ${yen(-diff)} 多いです</div>
      <div class="alert-text">金額の読み間違いがないか確かめてください。このまま保存すると品目の合計（${yen(sum)}）で記録します。</div></div>`;
  }
  return `
    <div class="row-between"><span class="muted">品目の合計</span><b>${yen(sum)}</b></div>
    <label class="row-between"><span class="muted">レシートの合計</span><input class="total-in" type="text" inputmode="numeric" data-df="total" value="${d.total ?? ''}" aria-label="レシートの合計"></label>
    ${note}`;
}

function itemRow(it, i) {
  return `<div class="item">
    <input class="item-name" type="text" data-df="name" data-di="${i}" value="${esc(it.name)}" maxlength="40" aria-label="品名">
    <input class="item-price" type="text" inputmode="numeric" data-df="price" data-di="${i}" value="${Number.isInteger(it.price) ? it.price : ''}" aria-label="金額">
    <button type="button" class="catchip c-${esc(it.cat)}" data-act="itemCat" data-i="${i}">${esc(catName(it.cat))}</button>
    <button type="button" class="iconbtn" data-act="itemDel" data-i="${i}" aria-label="この品目を消す">${icon('x')}</button>
  </div>`;
}

export function render() {
  const d = state.draft;
  if (!d) return `${hdr('レシートの確認', 'goAdd')}<div class="empty">読み取った内容がありません</div>`;
  const sum = sumItems(d);
  return `
  ${hdr(d.id ? '記録を直す' : 'レシートの確認', 'cancelDraft')}
  <section class="card">
    <label class="field"><span class="lbl">お店</span><input type="text" data-df="store" value="${esc(d.store)}" maxlength="40" placeholder="（わからなければ空でOK）"></label>
    <label class="field"><span class="lbl">日付</span><input type="date" data-df="date" value="${esc(d.date)}" max="${todayYmd()}"></label>
  </section>
  ${d.taxExcluded ? '<div class="hint">税抜きの金額だったので、合計（税込）に合わせて割り振りました。</div>' : ''}
  ${(d.warnings || []).filter((w) => !w.startsWith('品目の合計')).map((w) => `<div class="hint">${esc(w)}</div>`).join('')}

  <div class="sec"><span>品目（${d.items.length}）</span><button type="button" class="linkbtn" data-act="allCat">まとめてカテゴリ</button></div>
  <div class="items">${d.items.map(itemRow).join('')}</div>
  <button type="button" class="btn2" data-act="itemAdd">＋ 品目を足す</button>

  <section class="card totals" id="totals">${totalsHtml(d)}</section>

  ${d.raw ? `<details class="tbl"><summary>読み取った文字</summary><pre class="mono">${esc(d.raw)}</pre></details>` : ''}
  ${d.id ? `<button type="button" class="danger" data-act="deleteEntry" data-id="${esc(d.id)}">この記録を消す</button>` : ''}
  <div class="bottom-space"></div>
  <button type="button" class="btn fixed-bottom" id="save-draft" data-act="saveDraft">この内容で保存（${yen(sum)}）</button>`;
}

// 打っている途中は画面を描き直さない（キーボードが閉じないように）。合計だけ更新
export function mount(root) {
  root.addEventListener('input', (ev) => {
    const t = ev.target;
    const d = state.draft;
    if (!d || !t.dataset.df) return;
    const f = t.dataset.df;
    if (f === 'store') d.store = t.value;
    else if (f === 'date') d.date = t.value;
    else if (f === 'total') {
      const v = toInt(t.value);
      d.total = Number.isInteger(v) ? v : null;
    } else if (f === 'name' || f === 'price') {
      const it = d.items[+t.dataset.di];
      if (!it) return;
      if (f === 'name') it.name = t.value;
      else {
        const v = toInt(t.value);
        it.price = Number.isInteger(v) ? v : null;
      }
    }
    if (f !== 'store' && f !== 'date' && f !== 'name') refreshTotals(root, f === 'total');
  });
  // 品名を打ち終えたら、まだ直していないカテゴリを当て直す
  root.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t.dataset.df !== 'name') return;
    const it = state.draft?.items[+t.dataset.di];
    if (!it || it.catTouched) return;
    const g = guessCategory(it.name, state.draft.store, state.learned);
    if (g !== it.cat) {
      it.cat = g;
      const chip = t.parentElement.querySelector('.catchip');
      chip.textContent = catName(g);
      chip.className = `catchip c-${g}`;
    }
  });
}

function refreshTotals(root, keepTotalFocus) {
  const d = state.draft;
  const box = root.querySelector('#totals');
  if (keepTotalFocus) {
    // 合計を打っている途中：入力欄はそのままにして、下のお知らせだけ入れ替える
    const tmp = document.createElement('div');
    tmp.innerHTML = totalsHtml(d);
    const oldAlert = box.querySelector('.alert');
    const newAlert = tmp.querySelector('.alert');
    if (oldAlert) oldAlert.remove();
    if (newAlert) box.append(newAlert);
    box.querySelector('b').textContent = yen(sumItems(d));
  } else box.innerHTML = totalsHtml(d);
  root.querySelector('#save-draft').textContent = `この内容で保存（${yen(sumItems(d))}）`;
}

let pickFor = null; // カテゴリを選んでいる品目（'all' はまとめて）

function catSheet(title, selected) {
  openSheet(`<div class="sheet-title">${esc(title)}</div>${catGrid(PICKABLE, selected, 'setItemCat')}
    <button type="button" class="btn2" data-act="closeSheet">やめる</button>`);
}

export const receiptActions = {
  go: () => {},
  rerender: () => {},

  itemCat(ds) {
    const it = state.draft.items[+ds.i];
    if (!it) return;
    pickFor = +ds.i;
    catSheet(`「${it.name}」のカテゴリ`, it.cat);
  },
  allCat() {
    pickFor = 'all';
    catSheet('すべての品目のカテゴリ', '');
  },
  setItemCat(ds) {
    const d = state.draft;
    if (pickFor === 'all') d.items.forEach((it) => Object.assign(it, { cat: ds.cat, catTouched: true }));
    else if (d.items[pickFor]) Object.assign(d.items[pickFor], { cat: ds.cat, catTouched: true });
    closeSheet();
    receiptActions.rerender();
  },
  itemDel(ds) {
    state.draft.items.splice(+ds.i, 1);
    receiptActions.rerender();
  },
  itemAdd() {
    state.draft.items.push({ name: '', price: null, cat: 'other' });
    receiptActions.rerender();
    const names = document.querySelectorAll('.item-name');
    names[names.length - 1]?.focus();
  },
  addDiff() {
    const d = state.draft;
    const diff = (d.total ?? 0) - sumItems(d);
    if (diff > 0) d.items.push({ name: '読めなかった分', price: diff, cat: 'other' });
    receiptActions.rerender();
  },

  async cancelDraft() {
    const d = state.draft;
    if (d && !d.id) {
      const ok = await ask('この読み取りを捨てますか？', { yes: '捨てる', danger: true, no: '続ける' });
      if (!ok) return;
    }
    const back = d?.id ? 'history' : 'add';
    state.draft = null;
    receiptActions.go(back);
  },

  async saveDraft() {
    const d = state.draft;
    if (!d) return;
    if (!isYmd(d.date)) return toast('日付を入れてください');
    if (d.items.some((it) => !Number.isInteger(it.price))) return toast('金額が空の品目があります');
    const items = d.items.map((it) => ({ name: (it.name || '').trim() || '（名前なし）', price: it.price, cat: it.cat }));
    const amount = items.reduce((s, x) => s + x.price, 0);
    if (!items.length || amount <= 0) return toast('金額が 0 円です');
    const store = (d.store || '').trim();
    const before = d.id ? state.entries.find((x) => x.id === d.id) : null;
    const entry = await putEntry({
      id: d.id || undefined,
      createdAt: before?.createdAt,
      type: 'expense',
      date: d.date,
      amount,
      ...(store ? { store } : {}),
      items,
      source: 'receipt',
    });
    state.learned = learn(state.learned, { store, items });
    saveLearned();
    state.draft = null;
    receiptActions.go(before ? 'history' : 'home');
    toast(`${yen(amount)} を記録しました`, {
      undo: async () => {
        if (before) await putEntry(before);
        else await deleteEntry(entry.id);
        receiptActions.rerender();
      },
    });
  },
};

// 記録を開いて直す
export function editReceipt(e) {
  state.draft = {
    id: e.id,
    store: e.store || '',
    date: e.date,
    items: (e.items || [{ name: e.memo || catName(e.cat), price: e.amount, cat: e.cat || 'other' }]).map((it) => ({ ...it, catTouched: true })),
    total: e.amount,
    warnings: [],
    raw: '',
  };
}

