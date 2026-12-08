// TODO のセットを作る・直す画面（0.24.0〜）
// ユーザーの答え：B と C をあわせた形。下の名前のボタンを押すと「いつ？」と聞いて、上の一覧に入る。
// 1つの名前に何日でも入れられる（例：血液検査を翌日・2日後）。一覧の「翌日・2日後 ▾」を押すと日を変えられる。
// 救急外来のセットは日を分けないので、名前を押すとそのまま入る。
// 作りかけは state.setDraft（保存するまで本物のセットは変えない）

import { esc, uuid, $, $$ } from '../util.js';
import { state, saveMeta } from '../store.js';
import * as M from '../model.js';
import { back, render, current, getStack } from '../router.js';
import { header } from './common.js';
import * as ui from '../ui.js';
import { TASK_NAME_NOTE } from '../actions.js';

const sets = () => state.meta.taskSets || (state.meta.taskSets = []);
const setOf = (id) => sets().find((x) => x.id === id);
const same = (s) => String(s || '').normalize('NFKC').trim();
const stepsMemo = () => (state.meta.history && state.meta.history.taskSteps) || {};
const snap = (d) => JSON.stringify({ name: d.name, where: d.where, rows: d.rows });

// 画面の params：{ id }（直す）か { new: 'in'|'er' }（作る）
function draft() {
  const params = current().params || {};
  const key = params.id ? `id:${params.id}` : `new:${params.new === 'er' ? 'er' : 'in'}`;
  if (state.setDraft && state.setDraft.key === key) return state.setDraft;
  const x = params.id ? setOf(params.id) : null;
  const d = x
    ? { key, id: x.id, name: x.name, where: M.setWhere(x), rows: M.setRows(x) }
    : { key, id: null, name: '', where: params.new === 'er' ? 'er' : 'in', rows: [] };
  d.orig = snap(d);
  state.setDraft = d;
  return d;
}

const bloodRow = (d, r) => d.where === 'in' && M.isBloodName(r.label);
const stepsText = (d, r) => (bloodRow(d, r) ? '今日の採血' : r.steps === 3 ? 'オーダー → 確認' : '未 → 済');
const findRow = (d, label) => d.rows.findIndex((r) => same(r.label) === same(label));

// 下の名前のボタン：血液検査・Xp ＋ 入れている名前 ＋ 前に足した名前 ＋ ほかのセットの名前
function paletteNames(d) {
  const base = d.where === 'er' ? ['血液検査', '心電図', '胸部Xp'] : ['血液検査', 'Xp'];
  const hist = (state.meta.history && state.meta.history.tasks) || [];
  const fromSets = sets().flatMap((s) => (s.items || []).map((x) => x.label));
  const out = [];
  const seen = new Set();
  for (const n of [...base, ...d.rows.map((r) => r.label), ...hist, ...fromSets]) {
    const k = same(n);
    if (!k || seen.has(k)) continue;
    // 入院では採血の名前は「血液検査」1つで足りる（どれも今日の採血の予定になる）
    if (d.where === 'in' && M.isBloodName(n) && k !== '血液検査') continue;
    seen.add(k);
    out.push(n);
  }
  return out.slice(0, 18);
}

// 「いつ？」の小窓：何日でも選べる。選んだ日の配列か null
function whenSheet(label, offs) {
  const on = new Set(offs && offs.length ? offs : [0]);
  const pr = ui.custom(`<div class="sheet-title">${esc(label)}：いつ？</div>
    <div class="muted small">何日でも選べます（もう一度押すと外れます）。「その日」＝セットを使った日です。</div>
    <div class="when-grid">${M.SET_OFFSETS.map((n) => `<button class="pill when-b${on.has(n) ? ' on' : ''}" data-act="smWhenPick" data-v="${n}">${M.OFFSET_TEXT(n)}</button>`).join('')}</div>
    <div class="when-now" id="smw-now"></div>
    <div class="err" id="smw-err"></div>
    <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="smWhenOk">決める</button></div>`);
  whenLabel();
  return pr;
}
const whenPicked = () => $$('.when-b.on').map((b) => Number(b.dataset.v)).sort((a, b) => a - b);
// 選んだ日を1行で（ボタンの文字は「決める」のまま。日が多くても折れないように）
function whenLabel() {
  const b = $('#smw-now');
  if (!b) return;
  const v = whenPicked();
  b.innerHTML = v.length ? `選んだ日：<b>${esc(M.offsetsText(v))}</b>` : '日を選んでください';
}

// 戻るとき：変えていたら聞く
async function leave() {
  const d = draft();
  if (snap(d) !== d.orig) {
    const v = await ui.choose('保存しないで戻りますか？', '作りかけの中身は消えます。', [{ v: 'leave', label: '保存しないで戻る', tone: 'danger' }]);
    if (v !== 'leave') return;
  }
  state.setDraft = null;
  back();
}

async function addName(label) {
  const d = draft();
  const i = findRow(d, label);
  if (d.where === 'er') {
    if (i >= 0) return ui.toast(`${label}はもう入っています（消すときは ×）`);
    d.rows.push({ label, steps: M.defaultSteps(label, stepsMemo()), offsets: [0] });
    return render();
  }
  const offs = await whenSheet(label, i >= 0 ? d.rows[i].offsets : [0]);
  if (!offs) return;
  if (i >= 0) d.rows[i].offsets = offs;
  else d.rows.push({ label, steps: M.defaultSteps(label, stepsMemo()), offsets: offs });
  render();
}

function backLabel() {
  const st = getStack();
  const prev = st[st.length - 2];
  if (!prev) return 'ホーム';
  return prev.name === 'menu' ? 'ホーム' : prev.name === 'taskSets' ? 'セット' : prev.name === 'settings' ? '設定' : '戻る';
}

export const setMakerScreen = {
  render() {
    const d = draft();
    const inp = d.where === 'in';
    const rows = d.rows.map((r, i) => `<div class="sm-row">
        <button class="sm-name" data-act="smSteps" data-i="${i}"><span class="sm-l">${esc(r.label)}</span><span class="sm-s">${esc(stepsText(d, r))}</span></button>
        ${inp ? `<button class="mini sm-when" data-act="smWhen" data-i="${i}">${esc(M.offsetsText(r.offsets))} ▾</button>` : ''}
        <button class="mini sm-del" data-act="smDel" data-i="${i}" aria-label="${esc(r.label)}を消す">×</button>
      </div>`).join('');
    const names = paletteNames(d);
    const inSet = new Set(d.rows.map((r) => same(r.label)));
    return `${header(d.id ? 'セットを直す' : 'セットを作る', backLabel())}
      <input id="sm-name" type="text" autocomplete="off" enterkeyhint="done" value="${esc(d.name)}" placeholder="セットの名前（例：入院2日目、術後、胸痛）" aria-label="セットの名前" data-autofocus="no">
      <div class="lbl">使うところ</div>
      <div class="seg"><button class="${inp ? 'on' : ''}" data-act="smWhere" data-v="in">入院患者</button><button class="${inp ? '' : 'on'}" data-act="smWhere" data-v="er">救急外来</button></div>
      <div class="lbl">中身${d.rows.length ? `（${d.rows.length}個）` : ''}${inp ? '　「翌日 ▾」などを押すと日を変えられます' : '　全部その日に入ります'}</div>
      <div class="card sm-list">${rows || '<div class="muted small sm-empty">下の名前のボタンを押すと、ここに入ります。</div>'}</div>
      <div class="muted small">${inp
        ? '「その日」＝セットを使った日（今日、またはタスクの小窓のカレンダーで選んだ日）。血液検査は、その日の「今日の採血」の予定になります。左の名前を押すと、段階（未 → 済／オーダー → 確認）を変えられます。'
        : '救急外来のセットは、全部その日のタスクになります。同じ名前のタスクがもうあれば足しません。左の名前を押すと、段階（未 → 済／オーダー → 確認）を変えられます。'}</div>
      ${d.id ? '<button class="btn3 danger-tx" data-act="smDelSet">このセットを削除</button>' : ''}
      <div class="sm-spacer"></div>
      <div class="sm-panel">
        <div class="lbl">${inp ? '名前を押すと「いつ？」と聞きます' : '名前を押すと入ります'}</div>
        <div class="chips-row">${names.map((n) => `<button class="pill${inSet.has(same(n)) ? ' set on' : ''}" data-act="smAdd" data-v="${esc(n)}">${esc(n)}</button>`).join('')}<button class="pill pill-edit" data-act="smNewName">＋ 新しい名前</button></div>
        <div class="err" id="sm-err"></div>
        <div class="grid2"><button class="btn3" data-act="smCancel">やめる</button><button class="btn" data-act="smSave">保存する</button></div>
      </div>`;
  },
  mount(app) {
    const d = draft();
    const inp = $('#sm-name', app);
    if (inp) {
      inp.addEventListener('input', () => { d.name = inp.value; const e = $('#sm-err'); if (e) e.textContent = ''; });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); inp.blur(); } });
    }
    // 下に固定の板のぶん、いちばん下をあける
    const panel = $('.sm-panel', app);
    const sp = $('.sm-spacer', app);
    if (panel && sp) sp.style.height = `${panel.offsetHeight}px`;
  },
  actions: {
    back: () => leave(),
    smCancel: () => leave(),
    smAdd(ds) { return addName(ds.v); },
    async smNewName() {
      const label = await ui.promptText({ title: '新しい名前', label: 'タスクの名前', placeholder: '例：心電図、嚥下評価', note: TASK_NAME_NOTE });
      if (!label) return;
      await addName(label);
    },
    async smWhen(ds) {
      const d = draft();
      const r = d.rows[Number(ds.i)];
      if (!r) return;
      const offs = await whenSheet(r.label, r.offsets);
      if (!offs) return;
      r.offsets = offs;
      render();
    },
    smWhenPick(ds, el) {
      el.classList.toggle('on');
      const e = $('#smw-err');
      if (e) e.textContent = '';
      whenLabel();
    },
    smWhenOk() {
      const v = whenPicked();
      if (!v.length) return void ($('#smw-err').textContent = '日を1つ以上選んでください');
      ui.resolveSheet(v);
    },
    async smSteps(ds) {
      const d = draft();
      const r = d.rows[Number(ds.i)];
      if (!r) return;
      if (bloodRow(d, r)) return ui.toast('血液検査は、その日の「今日の採血」の予定になります（段階はありません）');
      const v = await ui.choose(`${r.label}：段階`, '', [
        { v: '2', label: '未 → 済', tone: r.steps === 3 ? 'btn2' : 'btn' },
        { v: '3', label: 'オーダー → 確認', tone: r.steps === 3 ? 'btn' : 'btn2' },
      ]);
      if (!v) return;
      r.steps = Number(v);
      render();
    },
    smDel(ds) {
      const d = draft();
      const i = Number(ds.i);
      const r = d.rows[i];
      if (!r) return;
      d.rows.splice(i, 1);
      render();
      ui.toast(`${r.label}を外しました`, () => { d.rows.splice(Math.min(i, d.rows.length), 0, r); render(); });
    },
    async smWhere(ds) {
      const d = draft();
      if (ds.v === d.where) return;
      if (ds.v === 'er' && d.rows.some((r) => r.offsets.some((n) => n))) {
        const v = await ui.choose('救急外来のセットにしますか？', '救急外来のセットは、全部「その日」に入ります。翌日などの日は外れます。', [{ v: 'ok', label: '救急外来にする', tone: 'btn' }]);
        if (v !== 'ok') return;
      }
      d.where = ds.v === 'er' ? 'er' : 'in';
      if (d.where === 'er') for (const r of d.rows) r.offsets = [0];
      render();
    },
    async smSave() {
      const d = draft();
      const err = (t) => { const e = $('#sm-err'); if (e) e.textContent = t; };
      const name = same(d.name);
      if (!name) { err('セットの名前を入れてください（いちばん上）'); const n = $('#sm-name'); if (n) n.focus(); return; }
      if (sets().some((x) => x.id !== d.id && same(x.name) === name)) return err('同じ名前のセットがあります');
      if (!d.rows.length) return err('中身を1つ以上入れてください');
      const rows = d.where === 'er' ? d.rows.map((r) => ({ ...r, offsets: [0] })) : d.rows;
      const items = M.setFromRows(rows);
      const x = d.id ? setOf(d.id) : null;
      if (x) Object.assign(x, { name, where: d.where, items });
      else sets().push({ id: uuid(), name, where: d.where, items });
      await saveMeta('taskSets');
      state.setDraft = null;
      back();
      ui.toast(`セット「${name}」を保存しました（${rows.length}個）。タスクを足す小窓のいちばん上から使えます`);
    },
    async smDelSet() {
      const d = draft();
      const x = setOf(d.id);
      if (!x) return;
      const ok = await ui.choose(`セット「${x.name}」を削除しますか？`, '患者に足したタスクは消えません。', [{ v: 'yes', label: '削除する', tone: 'danger' }]);
      if (ok !== 'yes') return;
      const before = sets().slice();
      state.meta.taskSets = sets().filter((s) => s !== x);
      await saveMeta('taskSets');
      state.setDraft = null;
      back();
      ui.toast('削除しました', async () => { state.meta.taskSets = before; await saveMeta('taskSets'); render(); });
    },
  },
};
