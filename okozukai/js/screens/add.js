// 記録する：レシート（ショートカット・貼り付け）・手で入れる・臨時収入・残高合わせ

import { state, putEntry, deleteEntry, saveLearned } from '../store.js';
import { PICKABLE, adjustEntry, catName } from '../model.js';
import { parseReceipt } from '../receipt.js';
import { guessCategory, storeCategory, learn } from '../categorize.js';
import { esc, yen, toInt, todayYmd, isYmd } from '../util.js';
import { openSheet, closeSheet, sheetEl, toast, ask, icon } from '../ui.js';
import { catGrid } from './common.js';
import { currentSummary } from './home.js';

export function render(params = {}) {
  const waiting = params.waiting;
  return `
  <header class="top"><div class="app-name">記録する</div></header>

  ${waiting ? `<button type="button" class="bigbtn primary" data-act="pasteReceipt">${icon('paste')}<span><b>読み取った文字を貼り付ける</b><span class="small">ショートカットで撮ったら、ここを押す</span></span></button>` : ''}

  <button type="button" class="bigbtn ${waiting ? '' : 'primary'}" data-act="runShortcut">${icon('camera')}<span><b>レシートを撮る</b><span class="small">ショートカットで撮影 → 文字をコピー</span></span></button>
  ${waiting ? '' : `<button type="button" class="bigbtn" data-act="pasteReceipt">${icon('paste')}<span><b>コピーした文字を貼り付ける</b><span class="small">写真アプリの文字認識でコピーしたときも</span></span></button>`}
  <button type="button" class="bigbtn" data-act="openManual">${icon('pen')}<span><b>手で入れる</b><span class="small">自販機・レシートなし・ざっくり金額だけ</span></span></button>

  <div class="grid2">
    <button type="button" class="bigbtn small-big" data-act="openIncome">${icon('coin')}<span><b>臨時収入</b></span></button>
    <button type="button" class="bigbtn small-big" data-act="openAdjust">${icon('scale')}<span><b>残高合わせ</b></span></button>
  </div>

  <div class="hint">レシートの撮り方は最初にショートカットを1つ作るだけです。<button type="button" class="linkbtn" data-act="goHelp">作り方を見る</button></div>`;
}

// ---- レシート ----

export function startDraftFromText(text) {
  const today = todayYmd();
  const r = parseReceipt(text, { today });
  if (!r.items.length && r.total == null) {
    toast('金額が読み取れませんでした。文字を確かめてください');
    pasteSheet(text);
    return;
  }
  let items = r.items.map((it) => ({ name: it.name, price: it.price, cat: guessCategory(it.name, r.store, state.learned) }));
  if (!items.length) items = [{ name: r.store || '（品目なし）', price: r.total, cat: storeCategory(r.store, state.learned) || 'other' }];
  state.draft = {
    id: null,
    store: r.store,
    date: r.date || today,
    items,
    total: r.total ?? items.reduce((s, x) => s + x.price, 0),
    warnings: r.warnings,
    taxExcluded: r.taxExcluded,
    raw: String(text).slice(0, 4000),
  };
  closeSheet();
  addActions.go('receipt');
}

function pasteSheet(text = '') {
  openSheet(`
    <div class="sheet-title">レシートの文字を貼り付け</div>
    <div class="muted small">下の枠を長押しして「ペースト」。読み取りたいレシートの文字だけにしてください。</div>
    <textarea id="f-raw" rows="9" placeholder="ここに貼り付け">${esc(text)}</textarea>
    <button type="button" class="btn" data-act="parsePasted">読み取る</button>
    <button type="button" class="btn2" data-act="closeSheet">やめる</button>`);
}

// ---- 手で入れる・臨時収入・残高合わせ ----

let form = null;

function manualSheet(e = null) {
  const today = todayYmd();
  const cat = e ? e.cat || e.items?.[0]?.cat || 'other' : state.lastCat;
  form = { kind: 'manual', id: e?.id || null, createdAt: e?.createdAt, cat, catTouched: !!e, source: e?.source || 'manual' };
  openSheet(`
    <div class="sheet-title">${e ? '支出を直す' : '手で入れる'}</div>
    <label class="field"><span class="lbl">金額</span><input id="f-amount" class="amount-in" type="text" inputmode="numeric" placeholder="0" value="${e ? e.amount : ''}" autocomplete="off"></label>
    <label class="field"><span class="lbl">メモ（店・品名など。なくてもOK）</span><input id="f-memo" type="text" maxlength="40" value="${esc(e?.memo || '')}" autocomplete="off"></label>
    <div class="field"><span class="lbl">カテゴリ</span><div id="f-cats">${catGrid(PICKABLE, cat, 'formCat')}</div></div>
    <label class="date-row"><span class="lbl">日付</span><input id="f-date" type="date" value="${esc(e?.date || today)}" max="${today}"></label>
    <div class="err" id="f-err"></div>
    <button type="button" class="btn sheet-save" data-act="saveManual">保存</button>
    ${e ? `<button type="button" class="danger" data-act="deleteEntry" data-id="${esc(e.id)}">この記録を消す</button>` : ''}`);
  const el = sheetEl();
  el.querySelector('#f-memo').addEventListener('input', (ev) => {
    if (form.catTouched) return;
    const g = guessCategory(ev.target.value, '', state.learned);
    if (g !== 'other' && g !== form.cat) {
      form.cat = g;
      el.querySelector('#f-cats').innerHTML = catGrid(PICKABLE, g, 'formCat');
    }
  });
  if (!e) el.querySelector('#f-amount').focus();
}

function incomeSheet(e = null) {
  const today = todayYmd();
  form = { kind: 'income', id: e?.id || null, createdAt: e?.createdAt, source: e?.source || 'manual' };
  openSheet(`
    <div class="sheet-title">${e ? '収入を直す' : '臨時収入'}</div>
    <div class="muted small">お小遣いとは別にもらったお金。この期間の予算に足されます。</div>
    <label class="field"><span class="lbl">金額</span><input id="f-amount" class="amount-in" type="text" inputmode="numeric" placeholder="0" value="${e ? e.amount : ''}" autocomplete="off"></label>
    <label class="field"><span class="lbl">メモ</span><input id="f-memo" type="text" maxlength="40" placeholder="臨時収入" value="${esc(e?.memo || '')}" autocomplete="off"></label>
    <label class="date-row"><span class="lbl">日付</span><input id="f-date" type="date" value="${esc(e?.date || today)}" max="${today}"></label>
    <div class="err" id="f-err"></div>
    <button type="button" class="btn sheet-save" data-act="saveIncome">保存</button>
    ${e ? `<button type="button" class="danger" data-act="deleteEntry" data-id="${esc(e.id)}">この記録を消す</button>` : ''}`);
  if (!e) sheetEl().querySelector('#f-amount').focus();
}

function adjustSheet() {
  const s = currentSummary();
  form = { kind: 'adjust', remaining: s.remaining };
  openSheet(`
    <div class="sheet-title">残高を合わせる</div>
    <div class="muted small">記録し忘れがあっても大丈夫。今の手持ちを入れると、差を「不明」の支出（多ければ収入）として記録して、アプリの残りを実際に合わせます。</div>
    <div class="row-between"><span class="muted">アプリの残り</span><b>${yen(s.remaining)}</b></div>
    <label class="field"><span class="lbl">今の手持ち（財布の現金＋電子マネーのお小遣い分）</span><input id="f-amount" class="amount-in" type="text" inputmode="numeric" placeholder="0" autocomplete="off"></label>
    <div class="adj-preview muted small" id="f-prev"></div>
    <div class="err" id="f-err"></div>
    <button type="button" class="btn sheet-save" data-act="saveAdjust">合わせる</button>`);
  const el = sheetEl();
  const inp = el.querySelector('#f-amount');
  inp.addEventListener('input', () => {
    const v = toInt(inp.value);
    const prev = el.querySelector('#f-prev');
    if (Number.isNaN(v)) prev.textContent = '';
    else {
      const d = s.remaining - v;
      prev.textContent = d > 0 ? `不明な支出 ${yen(d)} として記録します` : d < 0 ? `収入 ${yen(-d)} として記録します` : 'ぴったりです。記録することはありません';
    }
  });
  inp.focus();
}

const val = (id) => sheetEl()?.querySelector(id)?.value ?? '';
const setErr = (msg) => {
  const el = sheetEl()?.querySelector('#f-err');
  if (el) el.textContent = msg;
};

function readAmountDate() {
  const amount = toInt(val('#f-amount'));
  const date = val('#f-date');
  if (!Number.isInteger(amount) || amount <= 0) return setErr('金額を入れてください'), null;
  if (amount > 10_000_000) return setErr('金額が大きすぎます'), null;
  if (!isYmd(date)) return setErr('日付を入れてください'), null;
  return { amount, date };
}

async function saved(entry, before, msg) {
  closeSheet();
  addActions.rerender();
  toast(msg, {
    undo: async () => {
      if (before) await putEntry(before);
      else await deleteEntry(entry.id);
      addActions.rerender();
    },
  });
}

export const addActions = {
  // main.js が差し込む
  go: () => {},
  rerender: () => {},

  runShortcut() {
    const name = state.settings.shortcutName || 'おこづかいレシート';
    addActions.go('add', { waiting: true });
    location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(name)}`;
    setTimeout(() => {
      if (document.visibilityState === 'visible') toast('ショートカットが開かないときは「作り方を見る」から作ってください', { ms: 5000 });
    }, 2500);
  },
  async pasteReceipt() {
    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch {
      pasteSheet();
      return;
    }
    if (!text || !text.trim()) {
      toast('コピーした文字がありません');
      pasteSheet();
      return;
    }
    startDraftFromText(text);
  },
  parsePasted() {
    const t = val('#f-raw');
    if (!t.trim()) return;
    startDraftFromText(t);
  },

  openManual: () => manualSheet(),
  openIncome: () => incomeSheet(),
  openAdjust: () => adjustSheet(),
  editManual: (e) => manualSheet(e),
  editIncome: (e) => incomeSheet(e),

  formCat(ds) {
    form.cat = ds.cat;
    form.catTouched = true;
    sheetEl().querySelector('#f-cats').innerHTML = catGrid(PICKABLE, ds.cat, 'formCat');
  },

  async saveManual() {
    const r = readAmountDate();
    if (!r) return;
    const memo = val('#f-memo').trim();
    const before = form.id ? state.entries.find((x) => x.id === form.id) : null;
    const entry = await putEntry({
      id: form.id || undefined,
      createdAt: form.createdAt,
      type: 'expense',
      date: r.date,
      amount: r.amount,
      cat: form.cat,
      ...(memo ? { memo, items: [{ name: memo, price: r.amount, cat: form.cat }] } : {}),
      source: form.source,
    });
    state.lastCat = form.cat;
    if (memo) {
      state.learned = learn(state.learned, { items: [{ name: memo, cat: form.cat, price: r.amount }] });
      saveLearned();
    }
    saved(entry, before, `${catName(form.cat)} ${yen(r.amount)} を記録しました`);
  },

  async saveIncome() {
    const r = readAmountDate();
    if (!r) return;
    const memo = val('#f-memo').trim() || '臨時収入';
    const before = form.id ? state.entries.find((x) => x.id === form.id) : null;
    const entry = await putEntry({ id: form.id || undefined, createdAt: form.createdAt, type: 'income', date: r.date, amount: r.amount, memo, source: form.source });
    saved(entry, before, `収入 ${yen(r.amount)} を記録しました`);
  },

  async saveAdjust() {
    const v = toInt(val('#f-amount'));
    if (!Number.isInteger(v) || v < 0) return setErr('今の手持ちを入れてください');
    const e = adjustEntry(form.remaining, v, todayYmd());
    if (!e) {
      closeSheet();
      toast('ぴったりでした');
      return;
    }
    const entry = await putEntry(e);
    saved(entry, null, '残高を合わせました');
  },

  async deleteEntry(ds) {
    const e = state.entries.find((x) => x.id === ds.id);
    if (!e) return;
    closeSheet();
    const ok = await ask('この記録を消しますか？', { yes: '消す', danger: true });
    if (!ok) return;
    await deleteEntry(e.id);
    if (state.view.name === 'receipt') {
      state.draft = null;
      addActions.go('history');
    } else addActions.rerender();
    toast('消しました', {
      undo: async () => {
        await putEntry(e);
        addActions.rerender();
      },
    });
  },
};
