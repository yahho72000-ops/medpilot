// 患者まわりの共通の操作（どの画面からでも使う）

import { esc, ymd, addDays, md, mdw, dayKey, uuid, $, $$ } from './util.js';
import { calendarHtml, calSelected, toggleCalDay } from './calendar.js';
import { state, findPatient, savePatient, removePatient, saveMeta, remember } from './store.js';
import * as M from './model.js';
import * as ui from './ui.js';
import { go, back, backTo, render, current, actionFor } from './router.js';
import * as K from './meds.js';
import { decryptId, encryptId } from './crypto.js';
import { checkPass } from './secure.js';
import { historyOf } from './labs.js';
import * as N from './notify.js';

// タスク名は通知に出るので、名前やベッド番号を書かないよう注意を出す
export const TASK_NAME_NOTE = 'タスク名は通知に出ます。名前・ベッド番号は書かないでください。';

const P = (ds) => findPatient(ds.pid);

// 病棟（選択）＋病室（数字）の入力欄
export function wardRoomFields(prefix, ward = '', room = '') {
  const opts = ['<option value="">選ぶ</option>', ...M.WARDS.map((w) => `<option value="${w}" ${w === ward ? 'selected' : ''}>${w}</option>`)].join('');
  return `<div class="ward-room"><select id="${prefix}-ward" aria-label="病棟">${opts}</select><input id="${prefix}-room" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="4" value="${esc(room)}" placeholder="病室（数字）" aria-label="病室" autocomplete="off"></div>`;
}
const T = (p, ds) => p && p.tasks.find((t) => t.id === ds.tid);

function listScreenFor(p) {
  if (p.location === 'inpatient') return 'inList';
  if (p.location === 'followup') return 'followup';
  if (p.location === 'past') return 'past';
  return 'erList';
}

function patientScreenFor(p) {
  if (p.location === 'inpatient') return 'inPatient';
  if (p.location === 'past') return 'pastView';
  if (p.location === 'followup') return 'followup';
  return 'erPatient';
}

export function openPatient(p, opts) {
  const s = patientScreenFor(p);
  go(s, s === 'followup' ? {} : { id: p.id }, opts);
}

// 終わったときに「過去の一覧に残すか」を聞く
async function askPast(p, title) {
  const v = await ui.choose(title, '過去の一覧に残しますか？', [
    { v: 'keep', label: '残す', tone: 'btn' },
    { v: 'del', label: '残さない（削除する）', tone: 'danger' },
    { v: 'later', label: 'まだ終わらない', tone: 'btn2' },
  ]);
  if (!v || v === 'later') return false;
  const listScreen = listScreenFor(p);
  await N.clearPatientTimers(p);
  if (v === 'del') {
    await removePatient(p);
    ui.toast('削除しました');
  } else {
    M.moveToPast(p);
    await savePatient(p);
    ui.toast('過去の一覧に移しました');
  }
  backTo(listScreen);
  return true;
}

// タスクが動いたあとの流れ
export async function afterChange(p) {
  const r = M.progress(p);
  if (!r) return false;
  if (r === 'toInpatient') {
    const v = await ui.choose('入院の手続きがすべて終わりました', '入院患者の画面に移しますか？', [
      { v: 'go', label: '入院患者に移す', tone: 'btn' },
      { v: 'later', label: 'まだ', tone: 'btn2' },
    ]);
    if (v !== 'go') return false;
    const mine = await ui.choose('担当ですか？', '入院患者の一覧とTODOを「担当」「担当外」に分けて出します。', [
      { v: 'mine', label: '担当', tone: 'btn' },
      { v: 'other', label: '担当外', tone: 'btn2' },
    ]);
    if (!mine) return false;
    M.moveToInpatient(p, mine === 'mine');
    await savePatient(p);
    ui.toast(p.ward === 'ER' || !p.ward ? '入院患者に移しました。「編集」から病棟と病室を入れてください' : '入院患者に移しました');
    go('inPatient', { id: p.id }, { replace: true });
    return true;
  }
  if (r === 'toFollowup') {
    const n = M.followupCount(p);
    const v = await ui.choose('帰宅の準備が終わりました', `終わっていないタスクや結果待ちの培養（${n}件）をフォローに移しますか？`, [
      { v: 'go', label: 'フォローに移す', tone: 'btn' },
      { v: 'later', label: 'まだ', tone: 'btn2' },
    ]);
    if (v !== 'go') return false;
    M.moveToFollowup(p);
    await savePatient(p);
    ui.toast('フォローに移しました（期限は3日後。変えられます）');
    go('followup', {}, { replace: true });
    return true;
  }
  if (r === 'askPast') {
    const title = p.location === 'followup' ? 'フォローがすべて終わりました' : 'タスクがすべて終わりました';
    return askPast(p, title);
  }
  return false;
}

async function editDate(initial) {
  return ui.custom(`<div class="sheet-title">日付を選ぶ</div>
    <input id="sheet-date" type="date" value="${esc(initial || ymd())}">
    <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="dateOk">決定</button></div>`);
}

// ---- 段階（未→済／オーダー→確認）：名前から自動で選ぶ。自分で押したら、その小窓ではそのまま ----
const stepsMemo = () => (state.meta.history && state.meta.history.taskSteps) || {};
const stepsSeg = (n = 2) => `<div class="seg" data-pick="steps"><button class="${n === 2 ? 'on' : ''}" data-act="pick" data-v="2">未 → 済</button><button class="${n === 3 ? 'on' : ''}" data-act="pick" data-v="3">オーダー → 確認</button></div>`;
// 0.19.0〜 段階は自動なので、たたんで出す（今の段階だけ見える。押すと開いて変えられる）
const stepsFold = (id = '') => `<details class="fold"${id ? ` id="${id}"` : ''}><summary><span>段階</span><span class="fold-v" id="steps-now">未 → 済</span><span class="tiny">自動</span></summary>${stepsSeg(2)}</details>`;
function showSteps() {
  const on = $('.seg[data-pick="steps"] .on');
  const now = $('#steps-now');
  if (on && now) now.textContent = on.textContent;
}
// 小窓のいちばん下の「？ 使い方」（0.19.0〜 説明はここにたたむ）
const helpFold = (lines) => `<details class="fold help"><summary>？ 使い方</summary><div class="muted small stack-s">${lines.filter(Boolean).map((l) => `<div>・${l}</div>`).join('')}</div></details>`;
const TASK_NAME_SHORT = '名前・ベッド番号は書かないでください（タスク名は通知に出ます）';
// 名前の欄で Enter（完了・改行）を押したら「追加する」（日本語の変換の確定では足さない）
function watchEnter() {
  const inp = $('#sheet-input');
  if (!inp) return;
  inp.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    const b = $('.sheet [data-act="taskOk"], .sheet [data-act="taskOkMulti"]');
    if (b) b.click();
  });
}
function setStepsFor(name) {
  const seg = $('.seg[data-pick="steps"]');
  if (!seg || seg.dataset.manual) return;
  const n = String(M.defaultSteps(name, stepsMemo()));
  seg.querySelectorAll('[data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === n));
  showSteps();
}
function readSteps(name) {
  const seg = $('.seg[data-pick="steps"]');
  if (seg && seg.dataset.manual) { const on = seg.querySelector('.on'); if (on) return Number(on.dataset.v); }
  return M.defaultSteps(name, stepsMemo());
}
function watchSteps() {
  const seg = $('.seg[data-pick="steps"]');
  if (seg) seg.addEventListener('picked', () => { seg.dataset.manual = '1'; showSteps(); });
  const inp = $('#sheet-input');
  if (inp) inp.addEventListener('input', () => setStepsFor(inp.value));
  watchEnter();
}
// 足したタスクの名前と段階を覚える（次から候補のボタンと、段階の自動に使う）
async function rememberTask(label, steps) {
  const h = state.meta.history;
  h.taskSteps = { ...(h.taskSteps || {}), [String(label).normalize('NFKC').trim()]: steps };
  await remember('tasks', label);
}

// 前に入れた名前のボタン（0.15.0〜「整理」を押すと × が出て、押したボタンを消せる。名前を入れ直せばまた出る）
// 0.18.0〜 長押しでも消せる（元に戻すあり）。押すと名前が入るだけ（日付・時刻を選んで「追加する」）
const nameBtn = (act, s) => `<button class="pill" data-act="${act}" data-v="${esc(s)}" data-name="1" data-lp="nameDel">${esc(s)}<span class="x" aria-hidden="true">×</span></button>`;
const NAMES_EDIT = '<button class="pill pill-edit" data-act="namesEdit">整理</button>';
const NAMES_HINT = '<div class="names-hint warn-a small">消したいボタンを押してください。名前を入れ直せば、また出ます。</div>';
const NAMES_NOTE = '名前のボタンを押すと名前が入ります（長押しでボタンを消せます）。';
// 名前のボタンを押したとき：名前を入れて、段階を合わせる（すぐには足さない）
function pickName(name, el) {
  const inp = $('#sheet-input');
  if (!inp) return;
  inp.value = name;
  setStepsFor(name);
  if ($('#ts-blood')) updateTaskSheet();
  $$('.chips-row .pill[data-name], .chips-row .pill[data-preset]').forEach((b) => b.classList.toggle('on', b === el));
  const err = $('#sheet-err');
  if (err) err.textContent = '';
  updateAddLabel();
}
async function removeName(name, el) {
  const h = state.meta.history;
  h.tasks = (h.tasks || []).filter((x) => x !== name);
  if (h.taskSteps) delete h.taskSteps[String(name).normalize('NFKC').trim()];
  await saveMeta('history');
  const row = el.closest('.chips-row');
  el.remove();
  if (row && !row.querySelector('.pill[data-name]')) {
    row.classList.remove('editing');
    const b = row.querySelector('.pill-edit');
    if (b) b.remove();
  }
}
// 長押しで消す（0.18.0〜）：すぐ消して、お知らせの「元に戻す」で戻せる
async function deleteNameBtn(name, el) {
  const h = state.meta.history;
  const before = { tasks: (h.tasks || []).slice(), steps: { ...(h.taskSteps || {}) } };
  const parent = el.parentNode;
  const next = el.nextSibling;
  el.classList.remove('on');
  await removeName(name, el);
  ui.toast(`「${name}」のボタンを消しました`, async () => {
    h.tasks = before.tasks;
    h.taskSteps = before.steps;
    await saveMeta('history');
    if (parent && parent.isConnected) parent.insertBefore(el, next && next.parentNode === parent ? next : parent.querySelector('.pill-edit'));
  });
}

// ---- 時刻（0.17.0〜）：なし・30分後・1時間後・2時間後・時刻（何時何分） ----
const TIME_OPTS = [['none', 'なし'], ['30', '30分後'], ['60', '1時間後'], ['120', '2時間後'], ['clock', '時刻']];
const nextHour = () => { const d = new Date(Date.now() + 3600000); return `${String(d.getHours()).padStart(2, '0')}:00`; };
function timeRow() {
  return `<div class="lbl">時刻（その時刻に通知）</div>
    <div class="seg seg-time" data-pick="time">${TIME_OPTS.map(([v, l]) => `<button class="${v === 'none' ? 'on' : ''}" data-act="pick" data-v="${v}">${l}</button>`).join('')}</div>
    <input id="sheet-time" type="time" class="hidden" value="">`;
}
const TIME_HELP = () => `時刻を付けると TODO に時刻が出て、その時刻に通知します。${N.canNotify() ? '' : '通知は 設定 → 通知 で受け取り先を作ると届きます。'}`;
function watchTime() {
  const seg = $('.seg[data-pick="time"]');
  if (!seg) return;
  seg.addEventListener('picked', (e) => {
    const inp = $('#sheet-time');
    if (!inp) return;
    inp.classList.toggle('hidden', e.detail.value !== 'clock');
    if (e.detail.value === 'clock' && !inp.value) inp.value = nextHour();
    if ($('#ts-blood')) updateTaskSheet();
  });
}
// 小窓で選んだ時刻 → { rel } か { h, m }。なしは null
function readTime() {
  const on = $('.seg[data-pick="time"] .on');
  const v = on ? on.dataset.v : 'none';
  if (v === 'none') return null;
  if (v === 'clock') {
    const m = (($('#sheet-time') || {}).value || '').match(/^(\d{1,2}):(\d{2})/);
    return m ? { h: Number(m[1]), m: Number(m[2]) } : null;
  }
  return { rel: Number(v) };
}
const timeDesc = (spec, dates) => (dates && dates.length ? `${dates.map(md).join('・')} ${spec.h}:${String(spec.m).padStart(2, '0')}` : M.timeText(M.timeAt(spec)));

// 「追加する」ボタンに、何をいつ入れるかを出す（0.20.0〜）：「血糖を 12/3・12/5 に追加」「頭部CTを30分後に追加」
// カレンダーを開くと名前の欄が上に流れて見えなくなるので、押す前にボタンで確かめられるように
// 名前の部分と、うしろ（「を今日に追加」）に分けて返す。名前がないときは name が空
export function addParts({ name = '', dates = null, datesMode = false, date = '', time = null, today = false } = {}) {
  const n = String(name).trim();
  if (!n) return { name: '', rest: '追加する' };
  if (datesMode && !(dates && dates.length)) return { name: '', rest: '日を選んでください' };
  const day = dates && dates.length ? (dates.length <= 3 ? dates.map(md).join('・') : `${md(dates[0])} など${dates.length}日`) : date ? md(date) : '';
  if (time && time.rel) return { name: n, rest: `を${time.rel % 60 ? `${time.rel}分` : `${time.rel / 60}時間`}後に追加` };
  const clockText = time ? `${time.h}:${String(time.m).padStart(2, '0')}` : '';
  if (day) return { name: n, rest: `を ${day}${clockText ? ` ${clockText}` : ''} に追加` };
  if (clockText) return { name: n, rest: `を ${clockText} に追加` };
  return { name: n, rest: today ? 'を今日に追加' : 'を追加' };
}
export function addLabel(o = {}) {
  const { name, rest } = addParts(o);
  return `${name.length > 10 ? `${name.slice(0, 9)}…` : name}${rest}`;
}
function updateAddLabel() {
  const btn = $('.sheet [data-act="taskOk"], .sheet [data-act="taskOkMulti"]');
  const inp = $('#sheet-input');
  if (!btn || !inp) return;
  const when = $('.seg[data-pick="when"] .on');
  const datesMode = !!when && when.dataset.v === 'dates';
  const dateEl = $('#sheet-date');
  const { name, rest } = addParts({ name: inp.value, dates: datesMode ? calSelected() : null, datesMode, date: dateEl ? dateEl.value : '', time: readTime(), today: !!when });
  // 長い名前は名前のほうを縮める（「いつ」は切らない）
  btn.innerHTML = name ? `<span class="al-n">${esc(name)}</span><span class="al-w">${esc(rest)}</span>` : esc(rest);
}
// 小窓の中で何か変わるたびに、ボタンの文字を作り直す
function watchAddLabel() {
  const sh = $('.sheet');
  if (!sh) return;
  for (const ev of ['input', 'change', 'picked']) sh.addEventListener(ev, () => updateAddLabel());
}

// 0.24.0〜 小窓のいちばん上の「セット」の段（0個でも「＋ セットを作る」を出す）。その下が名前のボタン
// 0.24.1〜 セットのボタンは長押しで消せる（元に戻すあり）
function setSection(where, sets, hasNames) {
  const btns = sets.map((x) => `<button class="pill set" data-act="taskSet" data-v="${esc(x.id)}" data-lp="setLpDel">${esc(x.name)}</button>`).join('');
  return `<div class="lbl sheet-sec">セット（押すと中身を選んで足す・長押しで消す）</div>
    <div class="chips-row">${btns}<button class="pill pill-edit pill-newset" data-act="newSetFromSheet" data-w="${where}">＋ セットを作る</button></div>
    ${hasNames ? '<div class="lbl sheet-sec">ひとつずつ（押すと名前が入る）</div>' : ''}`;
}
const SET_HELP = 'セットを押すと中身が出ます。いらないもののチェックを外して足します。セットは「＋ セットを作る」かホームの「TODO のセット」で作れます。セットのボタンを長押しすると、そのセットを消せます（すぐ出る「元に戻す」で戻せます）。';

// 0.24.1〜 セットのボタンを長押しで消す：すぐ消して、お知らせの「元に戻す」で戻せる（名前のボタンと同じ）
async function deleteSetBtn(id, el) {
  const list = state.meta.taskSets || [];
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) return;
  const x = list[i];
  const parent = el.parentNode;
  const next = el.nextSibling;
  state.meta.taskSets = list.filter((s) => s !== x);
  await saveMeta('taskSets');
  el.remove();
  ui.toast(`セット「${x.name}」を消しました`, async () => {
    const now = state.meta.taskSets || [];
    if (now.some((s) => s.id === x.id)) return;
    now.splice(Math.min(i, now.length), 0, x);
    state.meta.taskSets = now;
    await saveMeta('taskSets');
    if (parent && parent.isConnected) parent.insertBefore(el, next && next.parentNode === parent ? next : parent.querySelector('.pill-newset'));
  });
}

// 救急外来・フォローのタスクの小窓。sets：救急外来のセット（0.17.0〜）。setWhere：セットの段を出す場所（'er'。フォローは出さない）
async function taskSheet(p, { title = 'タスクを追加', withDate = false, defaultDate = '', sets = [], setWhere = null } = {}) {
  const setNames = new Set(sets.map((x) => x.name));
  const sug = (state.meta.history.tasks || []).filter((s) => !setNames.has(s));
  // 0.19.0〜 説明は「？ 使い方」にたたむ。段階もたたむ（自動）。名前の欄で Enter を押しても追加
  const html = `<div class="sheet-title">${esc(title)}</div>
    <input id="sheet-input" type="text" autocomplete="off" enterkeyhint="done" aria-label="タスクの名前" placeholder="タスクの名前（例：喀痰培養の提出）">
    <div class="warn-a tiny">${TASK_NAME_SHORT}</div>
    ${setWhere ? setSection(setWhere, sets, sug.length > 0) : ''}
    ${sug.length ? `<div class="chips-row">${sug.slice(0, 12).map((s) => nameBtn('taskQuick', s)).join('')}${NAMES_EDIT}</div>${NAMES_HINT}` : ''}
    ${stepsFold()}
    ${timeRow()}
    ${withDate ? `<label class="lbl" for="sheet-date">日付（予定・期限）</label><input id="sheet-date" type="date" value="${esc(defaultDate)}">` : ''}
    ${helpFold([sug.length ? NAMES_NOTE : '', setWhere ? SET_HELP : '', '段階は名前から自動で決まります（検査・画像・コンサルトは「オーダー → 確認」）。「段階」を押すと変えられます。', TIME_HELP()])}
    <div class="err" id="sheet-err"></div>
    <div class="grid2 add-row"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="taskOk">追加する</button></div>`;
  const pr = ui.custom(html);
  watchSteps();
  watchTime();
  watchAddLabel();
  $('#sheet-input').addEventListener('input', () => $$('.chips-row .pill.on').forEach((b) => b.classList.remove('on')));
  return pr;
}

// 入院患者のタスクの小窓：名前（血液検査・Xp はボタン）・段階・日付（今日／カレンダーで何日でも）
const PRESETS = ['血液検査', 'Xp'];
// where：'er'（救急外来）／'in'（入院患者）。なしなら全部
export const taskSets = (where) => (where ? M.setsFor(state.meta.taskSets, where) : state.meta.taskSets || []);
const findSet = (id) => taskSets().find((x) => x.id === id);
function taskSheetMulti({ title = 'タスクを追加' } = {}) {
  const inSets = taskSets('in');
  const setNames = new Set(taskSets().map((x) => x.name));
  const sug = (state.meta.history.tasks || []).filter((s) => !PRESETS.includes(s) && !M.isBloodName(s) && !setNames.has(s)).slice(0, 10);
  const chips = PRESETS.map((s) => `<button class="pill" data-act="taskPreset" data-v="${esc(s)}" data-preset="1">${esc(s)}</button>`).join('') + sug.map((s) => nameBtn('taskPreset', s)).join('');
  // 0.19.0〜 説明は「？ 使い方」にたたむ。段階もたたむ（自動）。名前の欄で Enter を押しても追加
  // 0.24.0〜 いちばん上に「セット」の段（ユーザー：ここにセットを出したい・自分で作りたい）
  const pr = ui.custom(`<div class="sheet-title">${esc(title)}</div>
    <input id="sheet-input" type="text" autocomplete="off" enterkeyhint="done" aria-label="タスクの名前" placeholder="タスクの名前（例：Xp、喀痰培養の提出）">
    <div class="warn-a tiny">${TASK_NAME_SHORT}</div>
    ${setSection('in', inSets, true)}
    <div class="chips-row">${chips}${sug.length ? NAMES_EDIT : ''}</div>${NAMES_HINT}
    <div id="ts-blood" class="card small hidden">選んだ日の「今日の採血」が「あり（確認未）」になります（タスクにはなりません）。</div>
    ${stepsFold('ts-steps')}
    <div class="lbl">日付</div>
    <div class="seg" data-pick="when"><button class="on" data-act="pick" data-v="today">今日</button><button data-act="pick" data-v="dates">日付を選ぶ（何日でも）</button></div>
    <div id="ts-cal" class="hidden">${calendarHtml([])}</div>
    ${timeRow()}
    ${helpFold([NAMES_NOTE, `${SET_HELP}日付を選んでからセットを押すと、その日を「その日」にして足します。`, '段階は名前から自動で決まります（検査・画像・コンサルトは「オーダー → 確認」）。「段階」を押すと変えられます。', '「オーダー → 確認」のものを日付つきで入れると、「オーダー済（結果待ち）」から始まります（時刻を付けたものは「未」から）。', TIME_HELP()])}
    <div class="err" id="sheet-err"></div>
    <div class="grid2 add-row"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="taskOkMulti">追加する</button></div>`);
  $('#sheet-input').addEventListener('input', updateTaskSheet);
  watchSteps();
  watchTime();
  watchAddLabel();
  $('.seg[data-pick="when"]').addEventListener('picked', (e) => {
    $('#ts-cal').classList.toggle('hidden', e.detail.value !== 'dates');
  });
  // 名前を書きかえたら、選んでいた名前のボタンの色を消す
  $('#sheet-input').addEventListener('input', () => $$('.chips-row .pill.on').forEach((b) => { if (!b.classList.contains('set')) b.classList.remove('on'); }));
  return pr;
}

// ---- まとめて足す（まとめてTODO・1行で入れる・セット）：元に戻すは1回で全員分 ----
const snapPlan = (p) => JSON.parse(JSON.stringify({ tasks: p.tasks, bloodDays: p.bloodDays || [], daily: p.daily || {} }));
function restorePlan(p, s) { p.tasks = s.tasks; p.bloodDays = s.bloodDays; p.daily = s.daily; }

// 小窓の答え → 足すもの
function itemsFor(r) {
  if (r.set) return M.expandSet(findSet(r.set), r.dates, dayKey());
  return [{ label: r.label, steps: r.steps, dates: r.dates || null, blood: !!r.blood && !r.time, time: r.time || null }];
}

// pairs：[{ p, items }]。足した数を返す（toast は msg(結果) で作る）
export async function applyPlans(pairs, msg) {
  const key = dayKey();
  const snaps = pairs.map(({ p }) => [p, snapPlan(p)]);
  const res = { added: 0, skipped: 0, people: 0, samePeople: 0 };
  for (const { p, items } of pairs) {
    const r = M.addPlanItems(p, items, key);
    res.added += r.added;
    res.skipped += r.skipped;
    if (r.added) res.people++;
    else if (r.skipped) res.samePeople++;
    if (r.added) await savePatient(p);
  }
  const seen = new Set();
  for (const { items, fromSet } of pairs) {
    if (fromSet) continue;
    for (const it of items) if (!it.blood && !it.setName && !seen.has(it.label)) { seen.add(it.label); await rememberTask(it.label, it.steps); }
  }
  render();
  const undo = res.added ? async () => { for (const [p, s] of snaps) { restorePlan(p, s); await savePatient(p); } render(); } : undefined;
  ui.toast(msg(res), undo);
  return res;
}

// 0.24.0〜 セットを押したら、中身にチェックを付けて出す。いらないものを外してから足す（ユーザーの答え 6b）
// 名前ごとに1行（血液検査を翌日・2日後 なら1行）。選んだものの items か null
export function setPickGroups(items) {
  const groups = [];
  const by = new Map();
  for (const it of items) {
    const k = String(it.label).normalize('NFKC').trim();
    if (!by.has(k)) { const g = { label: it.label, list: [] }; by.set(k, g); groups.push(g); }
    by.get(k).list.push(it);
  }
  return groups;
}
const setWhenText = (g) => [...new Set(g.list.flatMap((it) => (it.dates && it.dates.length ? it.dates : [''])))].sort().map((d) => (d ? mdw(d) : '今日')).join('・');
async function pickSetItems(set, items, people) {
  const inp = M.setWhere(set) === 'in';
  const groups = setPickGroups(items);
  const rows = groups.map((g, i) => `<label class="ck-row"><input type="checkbox" data-si="${i}" checked><span class="ck-body"><span>${esc(g.label)}</span><span class="muted small">${inp && g.list[0].blood ? '採血の予定：' : ''}${esc(setWhenText(g))}</span></span></label>`).join('');
  const pr = ui.custom(`<div class="sheet-title">セット「${esc(set.name)}」</div>
    <div class="muted small">足すものにチェックが付いています。いらないものは外してください${people > 1 ? `（${people}人に足します）` : ''}。</div>
    <div class="ck-list mine-list">${rows}</div>
    <div class="err" id="si-err"></div>
    <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="setPickOk" id="si-ok">${groups.length}個を足す</button></div>`);
  const sh = $('.sheet');
  if (sh) sh.addEventListener('change', () => {
    const n = $$('input[data-si]').filter((x) => x.checked).length;
    const b = $('#si-ok');
    if (b) b.textContent = n ? `${n}個を足す` : '1つも選んでいません';
    const e = $('#si-err');
    if (e) e.textContent = '';
  });
  const picked = await pr;
  if (!picked) return null;
  return picked.flatMap((i) => (groups[i] ? groups[i].list : []));
}

// 同じもの（1つのタスクかセット）を何人にも
async function addPlanTo(ps, r) {
  let items = itemsFor(r);
  if (!items.length) return ui.toast('このセットには中身がありません（ホームの「TODO のセット」で直せます）');
  if (r.set) {
    items = await pickSetItems(findSet(r.set) || { name: 'セット' }, items, ps.length);
    if (!items) return;
  }
  const name = r.set ? `「${(findSet(r.set) || {}).name || 'セット'}」` : r.label;
  const when = r.time ? timeDesc(r.time, r.dates) : r.dates ? r.dates.map(md).join('・') : '今日';
  await applyPlans(ps.map((p) => ({ p, items, fromSet: !!r.set })), (x) => {
    if (!x.added) return `${name}：同じものがもうあるので、足していません`;
    if (ps.length === 1) return r.set ? `${name}を足しました${x.skipped ? '（同じものは足していません）' : ''}` : `${name}を足しました（${when}）`;
    return `${name}：${x.people}人に足しました${x.samePeople ? `（${x.samePeople}人は同じものがあったので足していません）` : ''}`;
  });
}

// 患者をチェックで選ぶ小窓。groups：[{ head, list }]、buttons：[['mine','担当を全員'], …]。選んだ id の Set か null
export function pickPatients({ title, note = '', groups, buttons = [], okLabel = '決める', sub = () => '' }) {
  const row = (p) => `<label class="ck-row"><input type="checkbox" data-pk-id="${p.id}" data-mine="${M.isMine(p) ? 1 : 0}"><span class="ck-body"><span>${M.whoHtml(p)}</span><span class="muted small">${esc(sub(p))}</span></span></label>`;
  const body = groups.filter((g) => g.list.length).map((g) => `${g.head ? `<div class="ck-head">${esc(g.head)}</div>` : ''}${g.list.map(row).join('')}`).join('');
  return ui.custom(`<div class="sheet-title">${esc(title)}</div>
    ${note ? `<div class="muted small">${esc(note)}</div>` : ''}
    ${buttons.length ? `<div class="chips-row">${buttons.map(([v, l]) => `<button class="pill" data-act="pkSet" data-v="${v}">${esc(l)}</button>`).join('')}</div>` : ''}
    <div class="ck-list mine-list">${body}</div>
    <div class="err" id="pk-err"></div>
    <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="pkOk">${esc(okLabel)}</button></div>`);
}

// 今のタスクからセットを作る小窓の候補：今日のタスク（済んだものも今日の分は）と予定、採血の予定日
function setCandidates(p) {
  const key = dayKey();
  const out = [];
  for (const t of p.tasks) {
    if (t.group === 'admit' || t.group === 'er' || M.isBloodName(t.label)) continue;
    const doneToday = !M.isOpen(t) && t.state !== 'none' && t.doneAt && dayKey(new Date(t.doneAt)) === key;
    if (!M.isOpen(t) && !doneToday) continue;
    // 期限切れ・日付なしは今日として扱う
    out.push({ label: t.label, steps: t.steps, date: t.dueDate && t.dueDate > key ? t.dueDate : null });
  }
  for (const d of M.bloodDaysFrom(p, key)) out.push({ label: '血液検査', steps: 3, date: d === key ? null : d });
  const seen = new Set();
  return out.filter((x) => { const k = `${x.label.normalize('NFKC').trim()}#${x.date || ''}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => ((a.date || '') < (b.date || '') ? -1 : (a.date || '') > (b.date || '') ? 1 : 0));
}
export const canMakeSet = (p) => setCandidates(p).length >= 2;
function updateTaskSheet() {
  // 時刻を付けた採血は、今日の採血の予定ではなくタスクになる（0.17.0〜）
  const time = readTime();
  const blood = M.isBloodName($('#sheet-input').value) && !time;
  $('#ts-blood').classList.toggle('hidden', !blood);
  $('#ts-steps').classList.toggle('hidden', blood);
}

// 日を選び直す小窓（予定の行・採血の日・入院の手続きの採血から）
function datesSheet(title, selected, { note = '', extra = [] } = {}) {
  return ui.custom(`<div class="sheet-title">${esc(title)}</div>
    ${note ? `<div class="muted small">${esc(note)}</div>` : ''}
    ${calendarHtml(selected)}
    <div class="muted small">外した日の予定は消えます。</div>
    <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="datesOk">決める</button></div>
    ${extra.map(([v, l, tone = 'btn3']) => `<button class="${tone}" data-act="sheetChoose" data-v="${v}">${esc(l)}</button>`).join('')}`);
}

// タスクの状態を変える（選択肢からも、丸いチェックからも）。タイマー・家族IC の日・元に戻す・次の流れ
async function applyTaskState(p, t, s) {
  const before = { state: t.state, doneAt: t.doneAt, ic: p.lastICDate };
  M.setState(t, s);
  if (M.isIcTask(t) && s === 'done') p.lastICDate = ymd();
  // タイマー：オーダー済（依頼済）で予約、確認済・なし・未で取り消す
  let timerMin = 0;
  if (s === 'ordered' && t.steps === 3) {
    timerMin = N.defaultTimer(t);
    if (timerMin) await N.setTaskTimer(p, t, timerMin);
    else await N.clearTaskTimer(t);
  } else if (s === 'done' || s === 'none' || s === 'todo') {
    await N.clearTaskTimer(t);
  }
  await savePatient(p);
  render();
  if (M.progress(p)) {
    await afterChange(p);
    return;
  }
  if (s === 'ordered' && t.steps === 3 && N.canNotify()) {
    const msg = t.timer ? `${t.label}：${timerMin}分後に通知します` : `${t.label}：${M.stateInfo(t).text}`;
    ui.toast(msg, () => changeTimer(p, t), t.timer ? '変更' : 'タイマー');
    return;
  }
  ui.toast(`${t.label}：${M.stateInfo(t).text}`, async () => {
    t.state = before.state;
    t.doneAt = before.doneAt;
    p.lastICDate = before.ic;
    await N.clearTaskTimer(t);
    await savePatient(p);
    render();
  });
}

// ---- 消す（0.15.0〜）：確認してから消す。消したあとは「元に戻す」 ----
async function askDeleteTask(p, t) {
  const ok = await ui.choose('このタスクを削除しますか？', esc(t.label), [{ v: 'yes', label: '削除する', tone: 'danger' }]);
  if (ok !== 'yes') return;
  const before = p.tasks.slice();
  await N.clearTaskTimer(t);
  p.tasks = p.tasks.filter((x) => x !== t);
  await savePatient(p);
  render();
  ui.toast(`${t.label} を削除しました`, async () => { p.tasks = before; await savePatient(p); render(); });
  if (M.progress(p)) await afterChange(p);
}

// 「予定」の行（明日以降）をまとめて消す。ds.k＝名前、ds.blood＝採血の予定
const planTasks = (p, k) => M.futureTasks(p).filter((t) => t.group !== 'admit' && String(t.label).normalize('NFKC').trim() === k);
async function askDeletePlan(p, ds, { ask = true } = {}) {
  const key = dayKey();
  const blood = !!ds.blood;
  const tasks = blood ? [] : planTasks(p, ds.k);
  const dates = blood ? (p.bloodDays || []).filter((d) => d > key).sort() : [...new Set(tasks.map((t) => t.dueDate))].sort();
  if (!dates.length) return;
  const label = blood ? '血液検査' : tasks[0].label;
  if (ask) {
    const ok = await ui.choose('この予定を削除しますか？', `${esc(label)}　${dates.map(md).join('・')}`, [{ v: 'yes', label: '削除する', tone: 'danger' }]);
    if (ok !== 'yes') return;
  }
  const before = snapPlan(p);
  if (blood) M.setBloodDays(p, (p.bloodDays || []).includes(key) ? [key] : [], key);
  else {
    for (const t of tasks) if (t.timer) await N.clearTaskTimer(t);
    p.tasks = p.tasks.filter((t) => !tasks.includes(t));
  }
  await savePatient(p);
  render();
  ui.toast(`${label} の予定を削除しました`, async () => { restorePlan(p, before); await savePatient(p); render(); });
}

// ---- 全部済（0.15.0〜・TODO の患者カード）：1タップで済にできるものを全部済にする ----
// 決めきれないもの（採血 未確認・培養・デバイス・予定超えの抗菌薬）は残す。元に戻すは1回で全部
async function allDoneFor(p) {
  const before = JSON.parse(JSON.stringify({ tasks: p.tasks, daily: p.daily || {}, ic: p.lastICDate || null, meds: p.meds || [] }));
  const timers = p.tasks.filter((t) => t.timer);
  const r = M.markAllDone(p, dayKey());
  if (!r.done) {
    ui.toast(r.left ? 'ここにあるものは、1つずつ選んでください（採血 未確認・培養など）' : '残りはありません');
    return;
  }
  for (const t of timers) if (!M.isOpen(t)) await N.clearTaskTimer(t);
  await savePatient(p);
  render();
  ui.toast(`${M.whoName(p)}：${r.done}件を済にしました${r.left ? `（${r.left}件は選んでください）` : ''}`, async () => {
    p.tasks = before.tasks;
    p.daily = before.daily;
    p.lastICDate = before.ic;
    p.meds = before.meds;
    await savePatient(p);
    render();
  });
  if (M.progress(p)) await afterChange(p);
}

// ---- 延ばす（アラーム・期限を別の日に回す） ----
// 1・3・7日後、またはカレンダーで1日を選ぶ。選んだ日（YYYY-MM-DD）か null
export async function snoozeSheet(title, sub = '選んだ日に、また TODO に出ます') {
  const base = ymd();
  const opts = M.SNOOZE_DAYS.map((n, i) => ({ v: addDays(base, n), label: `${n}日延ばす（${mdw(addDays(base, n))}）`, tone: i === 0 ? 'btn' : 'btn2' }));
  opts.push({ v: '__cal', label: 'カレンダーで日を選ぶ', tone: 'btn3' });
  const v = await ui.choose(`${title}：延ばす`, esc(sub), opts);
  if (!v) return null;
  if (v !== '__cal') return v;
  const d = await ui.custom(`<div class="sheet-title">${esc(title)}：いつに延ばす？</div>
    <div class="muted small">${esc(sub)}</div>
    ${calendarHtml([], { from: addDays(base, 1), days: 35, single: true })}
    <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="datesOk">決める</button></div>`);
  return d && d.length ? d[0] : null;
}

async function snoozeIcFor(p) {
  const d = await snoozeSheet('家族IC', '選んだ日に、また「家族IC」のアラームが出ます');
  if (!d) return;
  const before = p.icSnooze || null;
  M.snoozeIc(p, d);
  await savePatient(p);
  render();
  ui.toast(`家族IC：${md(d)} まで延ばしました`, async () => { p.icSnooze = before; await savePatient(p); render(); });
}

// ---- 家族IC をした日（0.23.0〜 前の日も入れられる） ----
// 今日・昨日・おととい、またはカレンダー（4週間前から今日まで）で1日を選ぶ。選んだ日（YYYY-MM-DD）か null
async function icDaySheet(p, { withToday = true } = {}) {
  const base = ymd();
  const opts = withToday ? [{ v: base, label: `今日　${mdw(base)}`, tone: 'btn' }] : [];
  [['昨日', 1], ['おととい', 2]].forEach(([w, n], i) => opts.push({ v: addDays(base, -n), label: `${w}　${mdw(addDays(base, -n))}`, tone: !withToday && i === 0 ? 'btn' : 'btn2' }));
  opts.push({ v: '__cal', label: 'カレンダーで日を選ぶ', tone: 'btn3' });
  const now = p.lastICDate ? `今の記録：前回 ${mdw(p.lastICDate)}` : '今の記録：まだ';
  const v = await ui.choose('家族IC をした日', esc(now), opts);
  if (!v) return null;
  if (v !== '__cal') return v;
  const d = await ui.custom(`<div class="sheet-title">家族IC をした日</div>
    <div class="muted small">${esc(now)}</div>
    ${calendarHtml([], { from: addDays(base, -27), days: 28, single: true })}
    <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="datesOk">決める</button></div>`);
  return d && d.length ? d[0] : null;
}
async function icPastFor(p) {
  const d = await icDaySheet(p, { withToday: false });
  if (d) await recordIcFor(p, d);
}
// 家族IC をした：前回の日を変えて、IC のタスク（今日まで・日付なし）を済に。plans：済にする明日以降の予定
// plans を渡さないときは、明日以降の IC の予定があれば「済にするか」を聞く（日程を前にしてもうした、など）
export async function recordIcFor(p, date, plans = null) {
  let pl = plans || [];
  if (!plans) {
    const future = M.icPlans(p);
    if (future.length) {
      const what = future.map((t) => `${t.label} ${mdw(t.dueDate)}`).join('・');
      const v = await ui.choose('予定の家族IC は？', `${esc(what)} の予定があります`, [
        { v: 'done', label: '済にする（もうした）', tone: 'btn' },
        { v: 'keep', label: '予定はそのまま残す', tone: 'btn2' },
      ]);
      if (!v) return;
      if (v === 'done') pl = future;
    }
  }
  const before = { ic: p.lastICDate || null, tasks: p.tasks.map((t) => [t, t.state, t.doneAt]) };
  const hit = M.recordIc(p, date, pl);
  for (const t of hit) if (t.timer) await N.clearTaskTimer(t);
  await savePatient(p);
  render();
  ui.toast(`家族IC：${date === ymd() ? '今日' : mdw(date)}にしました${hit.length ? `（タスク ${hit.length}件を済に）` : ''}`, async () => {
    p.lastICDate = before.ic;
    for (const [t, s, at] of before.tasks) { t.state = s; t.doneAt = at; }
    await savePatient(p);
    render();
  });
  if (hit.length && M.progress(p)) await afterChange(p);
}

async function snoozeDeviceFor(p, d) {
  const until = await snoozeSheet(d.type, `選んだ日に、また「${d.type}」のアラームが出ます`);
  if (!until) return;
  const before = d.warnFrom || null;
  d.warnFrom = until;
  await savePatient(p);
  render();
  ui.toast(`${d.type}：${md(until)} まで延ばしました`, async () => { d.warnFrom = before; await savePatient(p); render(); });
}

// ---- 担当・担当外（入院患者） ----
export function mineSeg(val = null, id = 'mine') {
  return `<div class="seg" data-pick="${id}"><button class="${val === true ? 'on' : ''}" data-act="pick" data-v="mine">担当</button><button class="${val === false ? 'on' : ''}" data-act="pick" data-v="other">担当外</button></div>`;
}
export function readMine(id = 'mine', root = document) {
  const b = root.querySelector(`.seg[data-pick="${id}"] .on`);
  return b ? b.dataset.v === 'mine' : null;
}

// ---- 転棟の小窓 ----
function transferSheet(p) {
  return ui.custom(`<div class="sheet-title">転棟する</div>
    <div class="muted small">今：${esc(p.bed || p.ward || '病棟なし')}</div>
    <div class="lbl">新しい病棟・病室</div>${wardRoomFields('t', '', '')}
    <label class="lbl" for="t-date">転棟した日</label><input id="t-date" type="date" value="${ymd()}">
    <div class="muted small">部屋だけ変わったときは「編集」から直してください（記録には残しません）。</div>
    <div class="err" id="t-err"></div>
    <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="transferOk" data-pid="${p.id}">転棟する</button></div>`);
}

async function addInpatientTask(p) {
  const r = await taskSheetMulti();
  if (!r) return;
  // セット・時刻つき（0.17.0〜）は、まとめて足すのと同じ（時刻つきの採血はタスクにする）
  if (r.set || r.time) return addPlanTo([p], r);
  if (r.blood) {
    const key = dayKey();
    const dates = r.dates || [key];
    const before = { days: [...(p.bloodDays || [])], daily: JSON.parse(JSON.stringify(p.daily || {})), tasks: p.tasks.map((t) => ({ t, state: t.state, doneAt: t.doneAt })) };
    M.setBloodDays(p, [...M.bloodDaysFrom(p, key), ...dates], key);
    const admit = M.markAdmitBlood(p);
    await savePatient(p);
    render();
    ui.toast(`血液検査：${dates.map(md).join('・')}${admit ? '（入院の手続きも済）' : ''}`, async () => {
      p.bloodDays = before.days;
      p.daily = before.daily;
      for (const x of before.tasks) { x.t.state = x.state; x.t.doneAt = x.doneAt; }
      await savePatient(p);
      render();
    });
    if (admit && M.progress(p)) await afterChange(p);
    return;
  }
  const kind = M.taskKind(r.label);
  let added = null;
  if (r.dates) M.addDatedTasks(p, { label: r.label, steps: r.steps, kind, group: 'inpatient', dates: r.dates });
  else { added = M.newTask({ label: r.label, steps: r.steps, kind, group: 'inpatient' }); p.tasks.push(added); }
  // Xp の日を選んだら、入院の手続きの「翌日以降のXpオーダー」も済
  const admitXp = !!r.dates && M.isXpName(r.label) && M.markAdmitXp(p);
  await rememberTask(r.label, r.steps);
  await savePatient(p);
  render();
  if (r.dates) ui.toast(`${r.label}：${r.dates.map(md).join('・')}${admitXp ? '（入院の手続きも済）' : ''}`);
  else ui.toast(`${r.label}を足しました（今日）`, async () => { p.tasks = p.tasks.filter((x) => x !== added); await savePatient(p); render(); });
  if (admitXp && M.progress(p)) await afterChange(p);
}

// 採血の日を選び直す。admitTask があれば（入院の手続きの採血）、日を選ぶとその手続きは済
async function editBloodDays(p, admitTask = null) {
  const key = dayKey();
  const future = (p.bloodDays || []).some((d) => d > key);
  const extra = admitTask ? [['__done', '日を選ばずに済にする'], ['__more', 'ほかの操作（名前・削除など）']] : future ? [['__delete', '採血の予定（明日以降）を削除する', 'danger']] : [];
  const v = await datesSheet(admitTask ? admitTask.label : '血液検査の日', M.bloodDaysFrom(p, key), { note: '選んだ日の「今日の採血」は「オーダー済」になり、TODO には出しません。', extra });
  if (v === null || v === undefined) return 'cancel';
  if (v === '__more') return 'more';
  if (v === '__delete') { await askDeletePlan(p, { blood: '1' }); return 'done'; }
  const before = { days: [...(p.bloodDays || [])], daily: JSON.parse(JSON.stringify(p.daily || {})), admit: admitTask ? [admitTask.state, admitTask.doneAt] : null };
  if (v === '__done') M.setState(admitTask, 'done');
  else {
    M.setBloodDays(p, v, key);
    if (v.length) { if (admitTask) M.setState(admitTask, 'done'); else M.markAdmitBlood(p); }
  }
  await savePatient(p);
  render();
  const msg = v === '__done' ? `${admitTask.label}：済` : v.length ? `血液検査：${v.map(md).join('・')}` : '血液検査の予定を消しました';
  ui.toast(msg, async () => {
    p.bloodDays = before.days;
    p.daily = before.daily;
    if (admitTask) { admitTask.state = before.admit[0]; admitTask.doneAt = before.admit[1]; }
    await savePatient(p);
    render();
  });
  if (M.progress(p)) await afterChange(p);
  return 'done';
}

// Xp の日を選び直す（入院の手続きの「翌日以降のXpオーダー」から）。日を選ぶとその手続きは済
async function editXpDays(p, admitTask) {
  const key = dayKey();
  const v = await datesSheet(admitTask.label, M.xpDatesFrom(p, key), {
    note: '選んだ日ごとに「Xp」のタスクを「オーダー済（結果待ち）」で作ります。',
    extra: [['__done', '日を選ばずに済にする'], ['__more', 'ほかの操作（名前・削除など）']],
  });
  if (v === null || v === undefined) return 'cancel';
  if (v === '__more') return 'more';
  const before = { tasks: p.tasks.slice(), admit: [admitTask.state, admitTask.doneAt] };
  if (v === '__done') M.setState(admitTask, 'done');
  else {
    const removed = M.setTaskDates(p, { label: M.XP_LABEL, steps: 3, kind: 'image', group: 'inpatient', dates: v, match: (t) => M.isXpName(t.label) }, key);
    for (const t of removed) if (t.timer) await N.clearTaskTimer(t);
    if (v.length) M.setState(admitTask, 'done');
  }
  await savePatient(p);
  render();
  const msg = v === '__done' ? `${admitTask.label}：済` : v.length ? `Xp：${v.map(md).join('・')}` : 'Xp の予定を消しました';
  ui.toast(msg, async () => {
    p.tasks = before.tasks;
    admitTask.state = before.admit[0];
    admitTask.doneAt = before.admit[1];
    await savePatient(p);
    render();
  });
  if (M.progress(p)) await afterChange(p);
  return 'done';
}

function groupFor(p) {
  if (p.location === 'followup') return 'followup';
  if (p.location === 'inpatient') return 'inpatient';
  return 'er';
}

// ---- ID を表示（郵便ポスト方式） ----
let revealTimer = null;
let revealBusy = false;
// ID を出しておく時間。残りは「消える時刻」から数える（0.26.1〜。前は1秒ごとに数を減らしていたので、
// アプリを裏に回すと数が止まり、戻ったときにまだ ID が出ていた）
export const REVEAL_MS = 30000;
// 残りの秒数。過ぎていれば 0。時計が戻って残りが 30 秒より長くなったときも 0（消す）
export function revealLeft(until, now = Date.now()) {
  const ms = until - now;
  return ms > 0 && ms <= REVEAL_MS ? Math.ceil(ms / 1000) : 0;
}
// 出している ID を消す（アプリを離れるとき・ロックするとき）
export function hideReveal() {
  if (revealTimer) ui.closeSheet();
}

export async function showIdSheet(p) {
  if (!p.encId) {
    const v = await ui.choose(`${p.code} の ID は入っていません`, '今入れますか？', [{ v: 'now', label: '今入れる', tone: 'btn' }]);
    if (v === 'now') await idSheet(p);
    return;
  }
  if (!state.meta.idKeys) {
    ui.toast('合言葉が設定されていません（設定から設定できます）');
    return;
  }
  ui.sheet(`<div class="sheet-title">${esc(p.code)}　${esc(p.nickname)} の ID</div>
    <label class="lbl" for="pass-input">合言葉を入れると ID を表示します</label>
    <div class="row-gap"><input id="pass-input" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"><button class="btn small-btn" data-act="revealGo" data-pid="${p.id}">表示</button></div>
    <div class="err" id="reveal-err"></div>
    <div id="reveal-out"></div>
    <div class="muted tiny">合言葉を5回続けて間違えると、保存した ID はすべて消えます。</div>
    <button class="btn3" data-act="sheetCancel">閉じる</button>`, {
    onClose: () => { clearInterval(revealTimer); revealTimer = null; },
  });
}

const clock = (ms) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };

// 回診・今日の採血・今日の Xp の「元に戻す」。今日の Xp は、選ぶ前（自動で決まる状態）に戻すときは記録ごと消す
const xpStored = (p) => !!(p.daily && p.daily[dayKey()] && p.daily[dayKey()].xp);
function restoreDaily(p, f, cur, stored) {
  const r = p.daily && p.daily[dayKey()];
  if (f === 'xp' && !stored) {
    if (r) delete r.xp;
  } else if (f === 'blood' && ['unknown', 'order', 'task'].includes(cur)) {
    // 採血（0.23.0〜）：自動で決まる値に戻すときは、記録を消す
    if (r) delete r.blood;
  } else M.dailySet(p, f, cur);
}

// ---- 退院・転院（0.26.0〜 TODO の行から）：見込み4つと転院調整を1つの小窓で。一度入れたら「未入力」には戻さない ----
async function pickDischarge(p) {
  const was = { outlook: p.outlook || null, transferStart: p.transferStart || null, dischargeAt: p.dischargeAt || null };
  const opts = Object.entries(M.OUTLOOKS).map(([k, l]) => ({ v: `o:${k}`, label: k === 'unknown' ? '退院 未定' : `退院の見込み ${l}`, tone: k === p.outlook ? 'btn' : 'btn2' }));
  if (p.transferStart) opts.push({ v: 't:date', label: '転院調整の開始日を変える', tone: 'btn2' }, { v: 't:clear', label: '転院調整をやめた', tone: 'btn3' });
  else opts.push({ v: 't:today', label: '転院調整を今日始めた', tone: 'btn2' }, { v: 't:date', label: '転院調整を始めた日を選ぶ', tone: 'btn2' });
  const v = await ui.choose('退院・転院', M.dischargeSet(p) ? `今：${M.dischargeText(p)}` : 'まだ入っていません', opts);
  if (!v) return;
  if (v.startsWith('o:')) M.setOutlook(p, v.slice(2));
  else if (v === 't:today') M.setTransfer(p, ymd());
  else if (v === 't:clear') M.setTransfer(p, null);
  else if (v === 't:date') {
    const d = await ui.custom(`<div class="sheet-title">転院調整を始めた日</div><input id="sheet-date" type="date" value="${p.transferStart || ymd()}"><div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="dateOk">決定</button></div>`);
    if (!d) return;
    M.setTransfer(p, d);
  }
  await savePatient(p);
  render();
  ui.toast(`退院・転院：${M.dischargeText(p)}`, async () => { Object.assign(p, was); await savePatient(p); render(); });
}

// 患者の「詳細」（2枚目）の 薬・栄養 の欄を開く（0.26.0〜 薬・栄養の「変わった」から）
function openDetail(p, secName) {
  const cur = current();
  if (cur && cur.name === 'inPatient' && cur.params.id === p.id) {
    cur.params.page = 2;
    render();
  } else go('inPatient', { id: p.id, page: 2 });
  requestAnimationFrame(() => {
    const s = $$('.sec').find((x) => x.textContent.trim().startsWith(secName));
    if (s) s.scrollIntoView({ block: 'start' });
  });
}

// タイマーの時間を選び直す
async function changeTimer(p, t) {
  if (!N.canNotify()) {
    ui.toast('通知の受け取り先が設定されていません（設定 → 通知）');
    return;
  }
  const cur = t.timer && t.timer.at > Date.now() ? t.timer.min : 0;
  const v = await ui.choose(`${t.label}：タイマー`, t.timer && t.timer.at > Date.now() ? `今：${clock(t.timer.at)} に通知` : '今：なし', [30, 60, 90, 0].map((m) => ({ v: String(m), label: m ? `${m}分後` : 'なし（通知しない）', tone: m === cur ? 'btn' : 'btn2' })));
  if (v === null) return;
  const min = Number(v);
  if (min) await N.setTaskTimer(p, t, min); else await N.clearTaskTimer(t);
  await savePatient(p);
  render();
  ui.toast(min ? `${min}分後（${clock(t.timer.at)}）に通知します` : 'タイマーをやめました');
}

// 時刻を付ける・変える・外す（0.17.0〜・「未」のタスク）。明日以降のタスクは何時かを選ぶだけ
async function changeTime(p, t) {
  const future = t.dueDate && t.dueDate > ymd();
  const opts = future ? [] : [[30, '30分後'], [60, '1時間後'], [120, '2時間後']].map(([m, l]) => ({ v: `r:${m}`, label: l, tone: 'btn2' }));
  opts.push({ v: 'clock', label: '時刻を選ぶ', tone: future ? 'btn' : 'btn2' });
  if (t.dueAt) opts.push({ v: 'off', label: '時刻を外す', tone: 'btn3' });
  const v = await ui.choose(`${t.label}：時刻`, t.dueAt ? `今：${esc(M.timeText(t.dueAt))}` : 'その時刻に通知します（未のあいだだけ）', opts);
  if (!v) return;
  let at = null;
  if (v.startsWith('r:')) at = M.timeAt({ rel: Number(v.slice(2)) });
  else if (v === 'clock') {
    const cur = t.dueAt ? new Date(t.dueAt) : null;
    const val = cur ? `${String(cur.getHours()).padStart(2, '0')}:${String(cur.getMinutes()).padStart(2, '0')}` : nextHour();
    const s = await ui.custom(`<div class="sheet-title">${esc(t.label)}：何時？</div>
      <input id="sheet-time" type="time" value="${val}">
      <div class="muted small">${future ? `${esc(mdw(t.dueDate))} のこの時刻` : '日付を書かないときは、近いほうのこの時刻（夜中の「2時」は今夜）'}</div>
      <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="timeOk">決める</button></div>`);
    const m = String(s || '').match(/^(\d{1,2}):(\d{2})/);
    if (!m) return;
    at = M.timeAt({ h: Number(m[1]), m: Number(m[2]) }, future ? t.dueDate : null);
  }
  const before = t.dueAt || null;
  t.dueAt = at;
  await savePatient(p);
  render();
  ui.toast(at ? `${t.label}：${M.timeText(at)}${N.canNotify() ? ' に通知します' : ''}` : `${t.label}：時刻を外しました`, async () => { t.dueAt = before; await savePatient(p); render(); });
}

// 終わり方を選ぶ前に、ID が入っていなければ聞く。false なら中止
async function askIdIfMissing(p) {
  if (p.encId) return true;
  const v = await ui.choose('ID が入っていません', 'フォローや過去の一覧でカルテから探すときに ID が必要です。今入れますか？', [
    { v: 'now', label: '今入れる', tone: 'btn' },
    { v: 'later', label: 'あとで（このまま進む）', tone: 'btn2' },
  ]);
  if (!v) return false;
  if (v === 'later') return true;
  const ok = await idSheet(p);
  return ok !== null;
}

// ID だけを入れる小窓
export async function idSheet(p) {
  if (!state.meta.idKeys) {
    ui.toast('合言葉が設定されていません。設定から合言葉を作ってください');
    return null;
  }
  const r = await ui.custom(`<div class="sheet-title">${esc(p.code)} の患者ID</div>
    <label class="lbl" for="i-id1">患者ID（8桁）</label><input id="i-id1" type="password" inputmode="numeric" autocomplete="off" maxlength="8" class="idinput">
    <label class="lbl" for="i-id2">もう一度入力</label><input id="i-id2" type="password" inputmode="numeric" autocomplete="off" maxlength="8" class="idinput">
    <div class="muted small">IDは暗号化して保存します。見るときは合言葉が必要です。</div>
    <div class="err" id="i-err"></div>
    <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="idOk">保存</button></div>`);
  if (!r) return null;
  p.encId = await encryptId(state.meta.idKeys, r);
  await savePatient(p);
  render();
  ui.toast('ID を保存しました');
  return true;
}

export const patientActions = {
  back() { back(); },

  idOk() {
    const a = $('#i-id1').value.normalize('NFKC').trim();
    const b = $('#i-id2').value.normalize('NFKC').trim();
    const err = $('#i-err');
    if (!/^\d{8}$/.test(a)) return void (err.textContent = '患者IDは8桁の数字で入れてください');
    if (a !== b) return void (err.textContent = '2回入れたIDが一致しません');
    $('#i-id1').value = '';
    $('#i-id2').value = '';
    ui.resolveSheet(a);
  },

  async enterId(ds) {
    const p = P(ds);
    if (p) await idSheet(p);
  },

  openPatient(ds) {
    const p = findPatient(ds.id || ds.pid);
    if (p) openPatient(p);
  },

  // タップすると選択肢が出て、状態を選ぶ
  async tapTask(ds) {
    const p = P(ds);
    const t = T(p, ds);
    if (!t) return;
    // 入院の手続きの「翌日以降の採血オーダー」：採血の日を選ぶカレンダーを開く
    if (M.isAdmitBlood(t) && M.isOpen(t) && p.location === 'inpatient') {
      const r = await editBloodDays(p, t);
      if (r !== 'more') return;
    }
    // 「翌日以降のXpオーダー」：Xp の日を選ぶカレンダーを開く
    if (M.isAdmitXp(t) && M.isOpen(t) && p.location === 'inpatient') {
      const r = await editXpDays(p, t);
      if (r !== 'more') return;
    }
    const states = M.stateChoices(t).map(([k, l]) => ({ v: `s:${k}`, label: l, tone: k === t.state ? 'btn' : 'btn2' }));
    const more = [];
    // 家族IC のタスク（0.23.0〜）：前の日にしたことを、あとから入れる
    if (M.isIcTask(t) && M.isOpen(t)) more.push({ v: 'icPast', label: '済（前の日にした・日を選ぶ）', tone: 'btn2' });
    if (t.steps === 3 && t.state === 'ordered' && N.canNotify()) more.push({ v: 'timer', label: t.timer && t.timer.at > Date.now() ? `タイマーを変える（${clock(t.timer.at)} に通知）` : 'タイマーを付ける', tone: 'btn3' });
    if (t.state === 'todo' && t.group !== 'admit') more.push({ v: 'time', label: M.hasTime(t) ? `時刻を変える（${M.timeText(t.dueAt)}）` : '時刻を付ける（その時刻に通知）', tone: 'btn3' });
    if (p.location !== 'er' && M.isOpen(t) && M.isDueNow(t)) more.push({ v: 'snooze', label: '延ばす（別の日に回す）', tone: 'btn2' });
    more.push({ v: 'rename', label: '名前を変える', tone: 'btn3' });
    if (p.location !== 'er' || t.dueDate) more.push({ v: 'date', label: t.dueDate ? `日付を変える（${md(t.dueDate)}）` : '日付を付ける', tone: 'btn3' });
    more.push({ v: 'delete', label: '削除する', tone: 'danger' });
    const v = await ui.choose(t.label, `今：${M.stateInfo(t).text}`, [...states, ...more]);
    if (!v) return;
    if (v.startsWith('s:')) {
      const s = v.slice(2);
      if (s === t.state) return;
      await applyTaskState(p, t, s);
      return;
    }
    if (v === 'icPast') {
      const d = await icDaySheet(p, { withToday: false });
      if (d) await recordIcFor(p, d, [t]);
      return;
    }
    if (v === 'timer') {
      await changeTimer(p, t);
      return;
    }
    if (v === 'time') {
      await changeTime(p, t);
      return;
    }
    if (v === 'snooze') {
      const d = await snoozeSheet(t.label, '選んだ日の TODO に回ります（それまでは「予定」に出ます）');
      if (!d) return;
      const before = { date: t.dueDate, at: t.dueAt || null };
      M.moveTaskDate(t, d);
      await savePatient(p);
      render();
      ui.toast(`${t.label}：${md(d)} に延ばしました`, async () => { t.dueDate = before.date; t.dueAt = before.at; await savePatient(p); render(); });
      return;
    }
    if (v === 'rename') {
      const name = await ui.promptText({ title: '名前を変える', value: t.label, note: TASK_NAME_NOTE });
      if (!name) return;
      t.label = name;
    }
    if (v === 'date') {
      const d = await editDate(t.dueDate);
      if (d === null) return;
      M.moveTaskDate(t, d || null);
    }
    if (v === 'delete') return askDeleteTask(p, t);
    await savePatient(p);
    render();
  },

  // 長押し（0.15.0〜）：タスクの行 →「削除しますか？」
  async lpDelete(ds) {
    const p = P(ds);
    const t = T(p, ds);
    if (t) await askDeleteTask(p, t);
  },
  // 長押し：「予定」の行 →「この予定を消しますか？」
  async lpPlan(ds) {
    const p = P(ds);
    if (p) await askDeletePlan(p, ds);
  },
  // TODO の患者カードの「全部済」（0.15.0〜）
  async allDone(ds) {
    const p = P(ds);
    if (p) await allDoneFor(p);
  },
  // 時刻を過ぎた行の「＋30分」（0.18.0〜）：今から30分後にする（その時刻に通知）
  async plus30(ds) {
    const p = P(ds);
    const t = T(p, ds);
    if (!t) return;
    const before = t.dueAt || null;
    t.dueAt = Math.ceil((Date.now() + 30 * 60000) / 60000) * 60000;
    await savePatient(p);
    render();
    ui.toast(`${t.label}：${M.clockOf(t.dueAt)}${N.canNotify() ? ' に通知します' : ' にしました'}`, async () => { t.dueAt = before; await savePatient(p); render(); });
  },
  // TODO の画面の「全部済にする」（0.18.0〜・全員）と、見出しの「全部済」（0.21.0〜・data-g = mine｜other｜er）
  // 今日の TODO に出ているものだけ（採血・Xp も確認済に）。家族IC・抗菌薬・培養・デバイスは残す
  async bulkAllDone(ds) {
    const key = dayKey();
    const inp = state.patients.filter((p) => p.location === 'inpatient');
    const other = inp.filter((p) => !M.isMine(p));
    const sets = {
      mine: [other.length ? '入院（担当）' : '入院患者', inp.filter(M.isMine)],
      other: ['入院（担当外）', other],
      er: ['救急外来', state.patients.filter((p) => p.location === 'er')],
    };
    const [name, list] = sets[ds.g] || ['全員', state.patients.filter((p) => p.location === 'er' || p.location === 'inpatient')];
    const n = list.reduce((s, p) => s + M.markEverythingDone(p, key, false).done, 0);
    if (!n) return ui.toast('済にできるものはありません');
    const v = await ui.choose(`${name}の TODO を全部済にしますか？`, '今日の TODO に出ているもの（タスク・回診・今日の採血・今日の Xp）を済に、薬・栄養は「変わりなし」にします。<br>明日以降の予定はそのまま。家族IC・抗菌薬・培養・デバイス・退院・転院・検査値は残します（記録が変わるので）。<br>あとで「元に戻す」で戻せます。', [{ v: 'ok', label: `済にする（${n}件）`, tone: 'btn' }]);
    if (!v) return;
    const left = list.reduce((s, p) => s + M.markEverythingDone(p, key, false).left, 0);
    const ps = list.filter((p) => M.markEverythingDone(p, key, false).done > 0);
    const snaps = ps.map((p) => [p, JSON.parse(JSON.stringify({ tasks: p.tasks, daily: p.daily || {} }))]);
    let done = 0;
    for (const p of ps) {
      const timers = p.tasks.filter((t) => t.timer);
      done += M.markEverythingDone(p, key).done;
      for (const t of timers) if (!M.isOpen(t)) await N.clearTaskTimer(t);
      await savePatient(p);
    }
    render();
    ui.toast(`${name}：${done}件を済にしました${left ? `（家族IC・退院・転院・検査値など ${left}件は残しました）` : ''}`, async () => {
      for (const [p, s] of snaps) { p.tasks = s.tasks; p.daily = s.daily; await savePatient(p); }
      render();
    });
  },
  // TODO のいちばん下の「今日済んだもの」を開く・畳む（開いているかは覚えておく）
  async doneToggle() {
    const s = state.meta.settings;
    s.doneOpen = !s.doneOpen;
    await saveMeta('settings');
    render();
  },
  // タスクを足す小窓の「整理」：名前のボタンに × を出す／やめる（0.15.0〜）
  namesEdit(ds, el) {
    const row = el.closest('.chips-row');
    if (!row) return;
    const on = row.classList.toggle('editing');
    el.textContent = on ? '終わる' : '整理';
  },

  async addSame(ds) {
    const p = P(ds);
    const tpl = state.meta.templates.er;
    const kind = await ui.choose('同じ種類を追加', 'どの種類を増やしますか？', tpl.map((x, i) => ({ v: String(i), label: x.label })));
    if (kind === null) return;
    const base = tpl[Number(kind)];
    const name = await ui.promptText({ title: `${base.label}を追加`, label: '名前（例：CT、MRI、整形外科）', placeholder: '何の検査・どこへのコンサルトか', note: TASK_NAME_NOTE });
    if (name === null) return;
    const label = name ? `${base.label}（${name}）` : base.label;
    p.tasks.push(M.newTask({ label, steps: base.steps, kind: base.kind, group: 'er' }));
    await savePatient(p);
    render();
  },

  async addTask(ds) {
    const p = P(ds);
    if (p.location === 'inpatient') return addInpatientTask(p);
    const er = p.location === 'er';
    const withDate = !er;
    const def = p.location === 'followup' ? addDays(ymd(), 3) : '';
    const r = await taskSheet(p, { withDate, defaultDate: def, title: 'タスクを追加', sets: er ? taskSets('er') : [], setWhere: er ? 'er' : null });
    if (!r) return;
    if (r.set) return addPlanTo([p], r);
    // 時刻つき（0.17.0〜）：同じ名前の「未」があれば、それに時刻を付ける（◯分後は今日）
    if (r.time) {
      const dates = r.time.rel == null && r.dueDate && r.dueDate > ymd() ? [r.dueDate] : null;
      return addPlanTo([p], { label: r.label, steps: r.steps, dates, time: r.time });
    }
    const t = M.newTask({ label: r.label, steps: r.steps, kind: 'free', group: groupFor(p), dueDate: r.dueDate || (p.location === 'followup' ? def : null) });
    p.tasks.push(t);
    await rememberTask(r.label, r.steps);
    await savePatient(p);
    render();
    ui.toast(`${r.label}を足しました`, async () => { p.tasks = p.tasks.filter((x) => x !== t); await savePatient(p); render(); });
  },

  // 名前のボタン（救急外来・フォローの小窓）：0.18.0〜 名前が入るだけ（時刻などを選んで「追加する」）
  taskQuick(ds, el) {
    if (el && el.closest('.chips-row.editing')) return removeName(ds.v, el);
    pickName(ds.v, el);
  },
  // 名前のボタンの長押し（0.18.0〜）：ボタンを消す
  nameDel(ds, el) {
    return deleteNameBtn(ds.v, el);
  },

  taskOk() {
    const label = ($('#sheet-input').value || '').trim();
    if (!label) {
      $('#sheet-err').textContent = '名前を入れてください';
      return;
    }
    const on = $('.seg[data-pick="steps"] .on');
    const dateEl = $('#sheet-date');
    ui.resolveSheet({ label, steps: on ? Number(on.dataset.v) : 2, dueDate: dateEl ? dateEl.value : '', time: readTime() });
  },

  dateOk() {
    ui.resolveSheet($('#sheet-date').value || '');
  },
  timeOk() {
    ui.resolveSheet($('#sheet-time').value || '');
  },

  // ---- 回診・今日の採血（患者ページと残りTODOのページから） ----
  // 0.20.0〜 今日の Xp も同じ（f = 'xp'）
  async tapDaily(ds) {
    const p = P(ds);
    const d = M.dailyGet(p);
    const isVisit = ds.f === 'visit';
    const check = M.DAILY_CHECKS[ds.f];
    const name = isVisit ? '回診' : check.label;
    const cur = d[ds.f];
    // 採血（0.23.0〜）：前もってオーダーしてある日は「オーダー済・確認済・なし」だけ。ほかの日は「オーダー済」を出さない
    const keys = ds.f !== 'blood' ? null : cur === 'order' ? ['order', 'done', 'none'] : ['unknown', 'none', 'yes', 'done'];
    const opts = isVisit
      ? [['todo', '未'], ['done', '済']]
      : (keys || Object.keys(check.table)).map((k) => [k, check.table[k].text]);
    const stored = xpStored(p);
    const v = await ui.choose(name, '', opts.map(([k, l]) => ({ v: k, label: l, tone: k === cur ? 'btn' : 'btn2' })));
    if (!v || v === cur) return;
    M.dailySet(p, ds.f, v);
    await savePatient(p);
    render();
    ui.toast(`${name}：${opts.find(([k]) => k === v)[1]}`, async () => { restoreDaily(p, ds.f, cur, stored); await savePatient(p); render(); });
  },

  // ---- 入力の確認（0.26.0〜）：退院・転院／検査値を入れる／薬・栄養（患者ページと TODO の画面から） ----
  async tapEntry(ds) {
    const p = P(ds);
    if (!p) return;
    if (ds.f === 'discharge') return pickDischarge(p);
    const key = dayKey();
    const d = M.dailyGet(p, key);
    if (ds.f === 'lab') {
      const entered = M.labEnteredOn(p, key);
      const opts = [{ v: 'import', label: '検査値を読み込む', tone: 'btn' }];
      if (!entered) opts.push(d.lab === 'skip' ? { v: 'back', label: '「未」に戻す', tone: 'btn3' } : { v: 'skip', label: '今日は入れない', tone: 'btn2' });
      const v = await ui.choose('検査値を入れる', entered ? '今日の検査値は読み込み済です' : '今日は採血の日です', opts);
      if (v === 'import') return go('labImport', { id: p.id });
      if (v === 'skip' || v === 'back') {
        M.entrySet(p, 'lab', v === 'skip' ? 'skip' : null, key);
        await savePatient(p);
        render();
        ui.toast(v === 'skip' ? '検査値：今日は入れない' : '検査値：未', async () => { M.entrySet(p, 'lab', d.lab || null, key); await savePatient(p); render(); });
      }
      return;
    }
    if (ds.f === 'medfeed') {
      const cur = d.medfeed || null;
      const opts = [
        { v: 'same', label: '変わりなし', tone: cur === 'same' ? 'btn' : 'btn2' },
        { v: 'med', label: '変わった：薬を直す', tone: 'btn2' },
        { v: 'feed', label: '変わった：栄養を直す', tone: 'btn2' },
      ];
      if (cur) opts.push({ v: 'back', label: '「未」に戻す', tone: 'btn3' });
      const v = await ui.choose('薬・栄養', '今日、変わったところはありますか？', opts);
      if (!v) return;
      if (v === 'med' || v === 'feed') {
        M.entrySet(p, 'medfeed', 'changed', key);
        await savePatient(p);
        return openDetail(p, v === 'med' ? '薬' : '栄養');
      }
      if (v === 'same' && cur === 'same') return;
      M.entrySet(p, 'medfeed', v === 'same' ? 'same' : null, key);
      await savePatient(p);
      render();
      ui.toast(v === 'same' ? '薬・栄養：変わりなし' : '薬・栄養：未', async () => { M.entrySet(p, 'medfeed', cur, key); await savePatient(p); render(); });
    }
  },

  // ---- 丸いチェック（0.10.2〜）：1タップで済・次の段階へ（元に戻すあり） ----
  // 1つに決められないもの（採血 未確認・培養・デバイス・予定超えの抗菌薬・入院の手続きの採血/Xp）は、いつもの選択肢を出す
  async quickCheck(ds) {
    const p = P(ds);
    if (!p) return;
    const k = ds.k;
    if (k === 'task') {
      const t = T(p, ds);
      if (!t) return;
      if ((M.isAdmitBlood(t) || M.isAdmitXp(t)) && M.isOpen(t) && p.location === 'inpatient') return patientActions.tapTask(ds);
      return applyTaskState(p, t, M.quickNext(t));
    }
    if (k === 'visit' || M.DAILY_CHECKS[k]) {
      const cur = M.dailyGet(p)[k];
      const stored = xpStored(p);
      let next = null;
      if (k === 'visit') next = cur === 'done' ? 'todo' : 'done';
      else if (cur === 'yes' || cur === 'order') next = 'done';
      else if (cur === 'done') next = 'yes';
      if (!next) return patientActions.tapDaily({ ...ds, f: k });
      M.dailySet(p, k, next);
      await savePatient(p);
      render();
      const text = k === 'visit' ? `回診：${next === 'done' ? '済' : '未'}` : `${M.DAILY_CHECKS[k].label}：${M.DAILY_CHECKS[k].table[next].text}`;
      ui.toast(text, async () => { restoreDaily(p, k, cur, stored); await savePatient(p); render(); });
      return;
    }
    if (k === 'ic') return recordIcFor(p, ymd());
    // 0.26.0〜 薬・栄養は1タップで「変わりなし」⇔「未」。退院・転院と検査値は選んでもらう
    if (k === 'medfeed') {
      const cur = M.dailyGet(p).medfeed || null;
      const next = cur ? null : 'same';
      M.entrySet(p, 'medfeed', next);
      await savePatient(p);
      render();
      ui.toast(`薬・栄養：${next ? '変わりなし' : '未'}`, async () => { M.entrySet(p, 'medfeed', cur); await savePatient(p); render(); });
      return;
    }
    if (M.ENTRY_FIELDS.includes(k)) return patientActions.tapEntry({ ...ds, f: k });
    if (k === 'med') {
      const m = (p.meds || []).find((x) => x.id === ds.mid);
      if (m && K.medFinal(m) === 'final') {
        K.endMed(m, ymd());
        await savePatient(p);
        render();
        ui.toast(`${m.name}：今日で終了にしました`, async () => { K.reopenMed(m); await savePatient(p); render(); });
        return;
      }
    }
    const other = { med: 'tapMed', culture: 'tapCulture', device: 'todoDevice' }[k];
    const fn = other && actionFor(other);
    if (fn) await fn(ds);
  },

  // ---- 残りTODOのページの家族IC・デバイス ----
  async todoIc(ds) {
    const p = P(ds);
    const v = await ui.choose('家族IC', `前回から ${M.icDays(p)}日たっています`, [
      { v: 'today', label: '今日した', tone: 'btn' },
      { v: 'past', label: '前の日にした（日を選ぶ）', tone: 'btn2' },
      { v: 'snooze', label: '延ばす（アラームを止める）', tone: 'btn2' },
      { v: 'open', label: '患者のページを開く', tone: 'btn2' },
    ]);
    if (v === 'open') return openPatient(p);
    if (v === 'snooze') return snoozeIcFor(p);
    if (v === 'past') return icPastFor(p);
    if (v === 'today') await recordIcFor(p, ymd());
  },
  // 2枚目の家族IC の「前の日」（0.23.0〜）
  async icPast(ds) {
    const p = P(ds);
    if (p) await icPastFor(p);
  },
  async icToday(ds) {
    const p = P(ds);
    if (p) await recordIcFor(p, ymd());
  },
  async todoDevice(ds) {
    const p = P(ds);
    const d = (p.devices || []).find((x) => x.id === ds.did);
    if (!d) return;
    const v = await ui.choose(d.type, `留置${M.deviceDay(d)}日目`, [
      { v: 'out', label: '今日抜去した', tone: 'btn' },
      { v: 'snooze', label: '延ばす（まだ入れておく）', tone: 'btn2' },
      { v: 'open', label: '患者のページを開く', tone: 'btn2' },
    ]);
    if (v === 'open') return openPatient(p);
    if (v === 'snooze') return snoozeDeviceFor(p, d);
    if (v !== 'out') return;
    d.removedDate = ymd();
    await savePatient(p);
    render();
    ui.toast(`${d.type}を抜去にしました`, async () => { d.removedDate = null; await savePatient(p); render(); });
  },

  // ---- 入院患者のタスク（何日でも）・採血の日 ----
  // 名前のボタン（入院患者の小窓）：0.18.0〜 いつも名前が入るだけ（日付・時刻を選んで「追加する」。ユーザーの希望）
  taskPreset(ds, el) {
    if (el && el.closest('.chips-row.editing')) return removeName(ds.v, el);
    pickName(ds.v, el);
  },
  taskOkMulti() {
    const label = ($('#sheet-input').value || '').trim();
    if (!label) return void ($('#sheet-err').textContent = '名前を入れてください');
    const when = $('.seg[data-pick="when"] .on');
    const dates = when && when.dataset.v === 'dates' ? calSelected() : null;
    if (dates && !dates.length) return void ($('#sheet-err').textContent = '日を選んでください');
    const time = readTime();
    if (dates && time && time.rel) return void ($('#sheet-err').textContent = '日付を選んだときは、時刻は「時刻」で何時かを選んでください');
    const on = $('.seg[data-pick="steps"] .on');
    ui.resolveSheet({ label, steps: on ? Number(on.dataset.v) : 2, dates, blood: M.isBloodName(label), time });
  },
  // セットのボタン：「今日」ならすぐ足す。「日付を選ぶ」なら、選んだ日を「その日」にする
  taskSet(ds) {
    const when = $('.seg[data-pick="when"] .on');
    if (!when || when.dataset.v === 'today') return void ui.resolveSheet({ set: ds.v, dates: null });
    const dates = calSelected();
    if (!dates.length) return void ($('#sheet-err').textContent = '先にカレンダーで「その日」にする日を選んでから、セットを押してください');
    ui.resolveSheet({ set: ds.v, dates });
  },
  // 0.24.0〜 セットの中身を選ぶ小窓の「足す」
  setPickOk() {
    const v = $$('input[data-si]').filter((x) => x.checked).map((x) => Number(x.dataset.si));
    if (!v.length) return void ($('#si-err').textContent = '1つ以上チェックしてください');
    ui.resolveSheet(v);
  },
  // 0.24.1〜 小窓のセットのボタンの長押し：そのセットを消す（元に戻すあり）
  setLpDel(ds, el) {
    return deleteSetBtn(ds.v, el);
  },
  // 0.24.0〜 小窓の「＋ セットを作る」：小窓を閉じて、セットを作る画面へ
  newSetFromSheet(ds) {
    ui.resolveSheet(null);
    go('taskSetEdit', { new: ds.w === 'er' ? 'er' : 'in' });
  },
  calDay(ds, el) { toggleCalDay(el); updateAddLabel(); },
  datesOk() { ui.resolveSheet(calSelected()); },

  // ---- 患者を選ぶ小窓（まとめてTODO・回診をまとめて済） ----
  pkSet(ds) {
    for (const x of $$('input[data-pk-id]')) x.checked = ds.v === 'all' ? true : ds.v === 'mine' ? x.dataset.mine === '1' : false;
  },
  pkOk() {
    const ids = new Set($$('input[data-pk-id]').filter((x) => x.checked).map((x) => x.dataset.pkId));
    if (!ids.size) return void ($('#pk-err').textContent = '1人以上選んでください');
    ui.resolveSheet(ids);
  },

  // ---- まとめてTODO（入院患者・救急外来）：人を選ぶ → タスク → みんなに足す ----
  async bulkTodo(ds) {
    const inp = ds.where !== 'er';
    const list = inp
      ? M.sortInpatients(state.patients.filter((p) => p.location === 'inpatient'), state.meta.settings.inpatientSort || 'days')
      : M.sortEr(state.patients.filter((p) => p.location === 'er'));
    if (!list.length) return;
    const ids = await pickPatients({
      title: 'まとめてTODO：だれに足す？',
      note: 'チェックした人みんなに、同じタスクを足します。',
      groups: [{ list }],
      buttons: inp ? [['mine', '担当を全員'], ['all', '全員'], ['none', '全部外す']] : [['all', '全員'], ['none', '全部外す']],
      okLabel: '次へ',
      sub: (p) => (inp ? [M.isMine(p) ? '' : '担当外', `入院${M.hospitalDay(p)}日目`] : [`${md(p.visitDate)} 来院`]).filter(Boolean).join(' ・ '),
    });
    if (!ids) return;
    const ps = list.filter((p) => ids.has(p.id));
    const title = `${ps.length}人に足す：タスク`;
    if (inp) {
      const r = await taskSheetMulti({ title });
      if (r) await addPlanTo(ps, r);
      return;
    }
    const r = await taskSheet(null, { title, sets: taskSets('er'), setWhere: 'er' });
    if (!r) return;
    if (r.set) await addPlanTo(ps, r);
    else await addPlanTo(ps, { label: r.label, steps: r.steps, dates: null, blood: false, time: r.time || null });
  },

  // ---- 回診をまとめて済（入院患者）：回った人にチェック ----
  async bulkVisit() {
    const all = M.sortInpatients(state.patients.filter((p) => p.location === 'inpatient'), state.meta.settings.inpatientSort || 'days');
    const notYet = (p) => M.dailyGet(p).visit !== 'done';
    const mine = all.filter((p) => M.isMine(p) && notYet(p));
    const other = all.filter((p) => !M.isMine(p) && notYet(p));
    if (!mine.length && !other.length) return ui.toast('回診がまだの人はいません');
    const ids = await pickPatients({
      title: '回診をまとめて済',
      note: '回った人にチェックを入れて「済にする」を押してください。',
      groups: [{ head: `担当（まだ ${mine.length}人）`, list: mine }, { head: `担当外（まだ ${other.length}人）`, list: other }],
      buttons: mine.length ? [['mine', '担当を全員'], ['none', '全部外す']] : [],
      okLabel: '済にする',
      sub: (p) => `入院${M.hospitalDay(p)}日目`,
    });
    if (!ids) return;
    const ps = all.filter((p) => ids.has(p.id));
    const before = ps.map((p) => [p, M.dailyGet(p).visit]);
    for (const p of ps) { M.dailySet(p, 'visit', 'done'); await savePatient(p); }
    render();
    ui.toast(`回診：${ps.length}人を済にしました`, async () => {
      for (const [p, v] of before) { M.dailySet(p, 'visit', v); await savePatient(p); }
      render();
    });
  },

  // ---- まとめて延ばす（0.12.0〜・入院の担当TODO／担当外TODO のいちばん下） ----
  // チェックしたもの → 延ばす日（1・3・7日後かカレンダー）。元に戻すは1回で全部
  async bulkSnooze(ds) {
    const all = M.sortInpatients(state.patients.filter((p) => p.location === 'inpatient'), state.meta.settings.inpatientSort || 'days');
    const who = all.filter((p) => (ds.scope === 'all' ? true : ds.scope === 'other' ? !M.isMine(p) : M.isMine(p)));
    const groups = who.map((p) => ({ p, items: M.postponable(p) })).filter((g) => g.items.length);
    if (!groups.length) return ui.toast('延ばせるものがありません');
    const body = groups.map(({ p, items }, gi) => `<div class="ck-head">${M.whoHtml(p)}</div>
      ${items.map((it, i) => `<label class="ck-row"><input type="checkbox" data-sz="${gi}:${i}"><span class="ck-body"><span>${esc(it.label)}${it.sub ? `<span class="muted small">　${esc(it.sub)}</span>` : ''}</span><span class="muted small">${esc(it.state)}</span></span></label>`).join('')}`).join('');
    const picked = await ui.custom(`<div class="sheet-title">まとめて延ばす</div>
      <div class="muted small">今日やらなくていいものにチェックを入れて「次へ」を押してください。回診・今日の採血・抗菌薬の最終日は、ここでは延ばせません。</div>
      <div class="chips-row"><button class="pill" data-act="szAll" data-v="all">全部</button><button class="pill" data-act="szAll" data-v="none">全部外す</button></div>
      <div class="ck-list mine-list">${body}</div>
      <div class="err" id="sz-err"></div>
      <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="szOk">次へ</button></div>`);
    if (!picked) return;
    const chosen = picked.map((k) => { const [gi, i] = k.split(':').map(Number); return { p: groups[gi].p, it: groups[gi].items[i] }; });
    const until = await snoozeSheet(`${chosen.length}件`, '選んだ日の TODO に回ります（それまでは「予定」や「明日」に出ます）');
    if (!until) return;
    const ps = [...new Set(chosen.map((x) => x.p))];
    const snaps = ps.map((p) => [p, JSON.parse(JSON.stringify({ tasks: p.tasks || [], icSnooze: p.icSnooze || null, devices: p.devices || [], cultures: p.cultures || [] }))]);
    let n = 0;
    for (const { p, it } of chosen) if (M.postponeItem(p, it, until)) n++;
    for (const p of ps) await savePatient(p);
    render();
    ui.toast(`${n}件を ${mdw(until)} に延ばしました`, async () => {
      for (const [p, s] of snaps) { p.tasks = s.tasks; p.icSnooze = s.icSnooze; p.devices = s.devices; p.cultures = s.cultures; await savePatient(p); }
      render();
    });
  },
  szAll(ds) {
    for (const x of $$('input[data-sz]')) x.checked = ds.v === 'all';
  },
  szOk() {
    const v = $$('input[data-sz]').filter((x) => x.checked).map((x) => x.dataset.sz);
    if (!v.length) { $('#sz-err').textContent = '1つ以上選んでください'; return; }
    ui.resolveSheet(v);
  },

  // ---- 今のタスクをセットにする（入院患者のページから） ----
  async makeSet(ds) {
    const p = P(ds);
    const cands = setCandidates(p);
    if (!cands.length) return ui.toast('セットにできるタスクがありません（今日と予定のタスクから作ります）');
    const key = dayKey();
    const rows = cands.map((x, i) => `<label class="ck-row"><input type="checkbox" data-ms-i="${i}" checked><span class="ck-body"><span>${esc(x.label)}</span><span class="muted small">${x.date ? mdw(x.date) : `今日（${md(key)}）`}</span></span></label>`).join('');
    const r = await ui.custom(`<div class="sheet-title">今のタスクをセットにする</div>
      <label class="lbl" for="ms-name">セットの名前</label>
      <input id="ms-name" type="text" autocomplete="off" placeholder="例：入院2日目、術後">
      <div class="muted small">チェックしたものを1つのセットにします。いちばん早い日を「その日」にして、ほかは「翌日」「3日後」のようにします。あとでホームの「TODO のセット」で直せます。</div>
      <div class="ck-list mine-list">${rows}</div>
      <div class="err" id="ms-err"></div>
      <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="makeSetOk">作る</button></div>`);
    if (!r) return;
    const set = { id: uuid(), name: r.name, where: 'in', items: M.setItemsFrom(r.idx.map((i) => cands[i]), key) };
    state.meta.taskSets = [...taskSets(), set];
    await saveMeta('taskSets');
    render();
    ui.toast(`セット「${set.name}」を作りました（${set.items.length}個）`, () => go('taskSetEdit', { id: set.id }), '中身を見る');
  },
  makeSetOk() {
    const name = ($('#ms-name').value || '').trim();
    const err = $('#ms-err');
    if (!name) return void (err.textContent = 'セットの名前を入れてください');
    if (taskSets().some((x) => x.name.normalize('NFKC').trim() === name.normalize('NFKC'))) return void (err.textContent = '同じ名前のセットがあります');
    const idx = $$('input[data-ms-i]').filter((x) => x.checked).map((x) => Number(x.dataset.msI));
    if (!idx.length) return void (err.textContent = '1つ以上チェックしてください');
    ui.resolveSheet({ name, idx });
  },

  goQuickLine() { go('quickLine'); },

  // 1枚目の「予定」の行：日を選び直す
  async tapPlanGroup(ds) {
    const p = P(ds);
    if (ds.blood) { await editBloodDays(p); return; }
    const key = dayKey();
    const same = (t) => String(t.label).normalize('NFKC').trim() === ds.k && M.isOpen(t) && t.dueDate && t.dueDate >= key && t.group !== 'admit';
    const tasks = p.tasks.filter(same);
    if (!tasks.length) return;
    const first = tasks[0];
    const cur = [...new Set(tasks.map((t) => t.dueDate))].sort();
    // 家族IC の予定（0.23.0〜）：日程を前にしてもうしたときは「もうした」で、した日を入れる
    const ic = M.isIcTask(first);
    const extra = [...(ic ? [['__icDone', 'もうした（した日を選ぶ）', 'btn2']] : []), ['__rename', '名前を変える'], ['__delete', 'この予定を削除する', 'danger']];
    const v = await datesSheet(first.label, cur, { note: first.steps === 3 ? '足した日は「オーダー済（結果待ち）」から始まります。' : '', extra });
    if (v === null || v === undefined) return;
    if (v === '__icDone') {
      const d = await icDaySheet(p);
      if (d) await recordIcFor(p, d, tasks);
      return;
    }
    if (v === '__delete') { await askDeletePlan(p, ds); return; }
    if (v === '__rename') {
      const name = await ui.promptText({ title: '名前を変える', value: first.label, note: TASK_NAME_NOTE });
      if (!name) return;
      for (const t of tasks) t.label = name;
      await savePatient(p);
      render();
      return;
    }
    const before = p.tasks.slice();
    const keep = new Set(v);
    p.tasks = p.tasks.filter((t) => !(same(t) && !keep.has(t.dueDate)));
    M.addDatedTasks(p, { label: first.label, steps: first.steps, kind: first.kind, group: first.group, dates: v.filter((d) => !cur.includes(d)) });
    for (const t of before) if (!p.tasks.includes(t) && t.timer) await N.clearTaskTimer(t);
    await savePatient(p);
    render();
    ui.toast(v.length ? `${first.label}：${v.map(md).join('・')}` : `${first.label} の予定を消しました`, async () => { p.tasks = before; await savePatient(p); render(); });
  },

  // 同じグループのボタンの中で 1 つを選ぶ（再描画しない）
  pick(ds, el) {
    const g = el.closest('[data-pick]');
    if (!g) return;
    g.querySelectorAll('[data-v]').forEach((b) => b.classList.toggle('on', b === el));
    g.dispatchEvent(new CustomEvent('picked', { bubbles: true, detail: { group: g.dataset.pick, value: ds.v } }));
  },

  async editCode(ds) {
    const p = P(ds);
    const v = await ui.choose('CODE', '', Object.entries(M.CODE_STATUS).map(([k, l]) => ({ v: k, label: l, tone: k === p.codeStatus ? 'btn' : 'btn2' })));
    if (!v) return;
    p.codeStatus = v;
    await savePatient(p);
    render();
  },

  async editPatient(ds) {
    const p = P(ds);
    const ages = M.AGE_BANDS.map((b) => `<button class="${b === p.ageBand ? 'on' : ''}" data-act="pick" data-v="${b}">${M.ageButton(b)}</button>`).join('');
    const r = await ui.custom(`<div class="sheet-title">${esc(p.code)} を編集</div>
      <label class="lbl" for="e-id1">${p.encId ? '患者ID（保存済み。入れ直すときだけ入力）' : '患者ID（8桁・まだ入っていません）'}</label>
      <input id="e-id1" type="password" inputmode="numeric" autocomplete="off" maxlength="8" class="idinput" data-autofocus="no">
      <label class="lbl" for="e-id2">もう一度入力</label>
      <input id="e-id2" type="password" inputmode="numeric" autocomplete="off" maxlength="8" class="idinput">
      <label class="lbl" for="e-nick">あだ名</label><input id="e-nick" type="text" value="${esc(p.nickname)}" autocomplete="off">
      <div class="lbl">年代</div><div class="seg wrap6" data-pick="age">${ages}</div>
      <div class="lbl">性別</div><div class="seg" data-pick="sex"><button class="${p.sex === 'M' ? 'on' : ''}" data-act="pick" data-v="M">男性</button><button class="${p.sex === 'F' ? 'on' : ''}" data-act="pick" data-v="F">女性</button></div>
      <div class="lbl">病棟・病室</div>${wardRoomFields('e', p.ward || M.parseBed(p.bed).ward, p.room || M.parseBed(p.bed).room)}
      ${p.location === 'inpatient' ? `<div class="lbl">担当</div>${mineSeg(M.isMine(p), 'e-mine')}` : ''}
      <label class="lbl" for="e-dx">病名</label><input id="e-dx" type="text" value="${esc(p.disease)}" autocomplete="off">
      <label class="lbl" for="e-wt">体重（kg）　γ の計算に使います</label><input id="e-wt" type="text" inputmode="decimal" value="${esc(p.weight ? String(p.weight) : '')}" autocomplete="off" placeholder="例：62">
      ${p.admitDate ? `<label class="lbl" for="e-adm">入院日</label><input id="e-adm" type="date" value="${esc(p.admitDate)}">` : ''}
      <div class="err" id="e-err"></div>
      <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="editOk">保存</button></div>
      <button class="danger" data-act="sheetChoose" data-v="__delete">この患者を削除</button>`, { });
    if (!r) return;
    if (r === '__delete') {
      const ok = await ui.choose('この患者を削除しますか？', `${esc(p.code)} ${esc(p.nickname)}。元に戻せません。`, [{ v: 'yes', label: '削除する', tone: 'danger' }]);
      if (ok !== 'yes') return;
      const ls = listScreenFor(p);
      await N.clearPatientTimers(p);
      await removePatient(p);
      ui.toast('削除しました');
      backTo(ls);
      return;
    }
    const newId = r.__id;
    delete r.__id;
    // 入院患者の病棟が変わったとき：転棟か、入力の直しか
    const oldWard = p.ward || M.parseBed(p.bed).ward;
    let how = null;
    if (p.location === 'inpatient' && r.ward && r.ward !== 'ER' && oldWard && oldWard !== r.ward && M.wardLog(p).length) {
      how = await ui.choose('病棟が変わります', `${esc(oldWard)} → ${esc(r.ward)}`, [
        { v: 'today', label: '転棟した（今日）', tone: 'btn' },
        { v: 'date', label: '転棟した（日付を選ぶ）', tone: 'btn2' },
        { v: 'fix', label: '入力の直し（転棟ではない）', tone: 'btn2' },
      ]);
      if (!how) return;
    }
    let date = ymd();
    if (how === 'date') {
      date = await editDate(ymd());
      if (!date) return;
      if (p.admitDate && date < p.admitDate) return ui.toast('転棟の日は入院日より後にしてください');
    }
    if (newId) p.encId = await encryptId(state.meta.idKeys, newId);
    const { ward, room, bed, ...rest } = r;
    Object.assign(p, rest);
    if (how === 'today' || how === 'date') M.transferWard(p, { ward, room, date });
    else if (how === 'fix' || (ward && ward !== 'ER' && p.location === 'inpatient' && Array.isArray(p.wardLog) && p.wardLog.length)) M.fixCurrentWard(p, ward, room);
    else Object.assign(p, { ward, room, bed });
    await remember('diseases', p.disease);
    await savePatient(p);
    render();
    if (how === 'today' || how === 'date') ui.toast(`転棟：${oldWard} → ${ward}（${md(date)}）`);
  },

  editOk() {
    const val = (id) => ($(id) ? $(id).value.trim() : undefined);
    const err = $('#e-err');
    const id1 = val('#e-id1').normalize('NFKC');
    const id2 = val('#e-id2').normalize('NFKC');
    if (id1 || id2) {
      if (!/^\d{8}$/.test(id1)) return void (err.textContent = '患者IDは8桁の数字で入れてください');
      if (id1 !== id2) return void (err.textContent = '2回入れたIDが一致しません');
      if (!state.meta.idKeys) return void (err.textContent = '合言葉が設定されていません。設定から合言葉を作ってください');
    }
    const nick = val('#e-nick');
    const age = $('.seg[data-pick="age"] .on');
    const sex = $('.seg[data-pick="sex"] .on');
    const ward = $('#e-ward').value;
    const room = $('#e-room').value.trim();
    const wt = val('#e-wt').normalize('NFKC');
    if (wt && !(Number(wt) > 0 && Number(wt) < 400)) return void (err.textContent = '体重は数字（kg）で入れてください');
    const out = { nickname: nick, ward, room, bed: M.bedLabel(ward, room), disease: val('#e-dx'), weight: wt ? Number(wt) : null };
    if (age) out.ageBand = age.dataset.v;
    if (sex) out.sex = sex.dataset.v;
    if ($('#e-adm') && $('#e-adm').value) out.admitDate = $('#e-adm').value;
    const mine = readMine('e-mine');
    if (mine !== null) out.mine = mine;
    if (id1) out.__id = id1;
    $('#e-id1').value = '';
    $('#e-id2').value = '';
    ui.resolveSheet(out);
  },

  async labHistory(ds) {
    const p = P(ds);
    const it = state.meta.labItems.find((x) => x.id === ds.item);
    if (!p || !it) return;
    const rows = historyOf(p, it.id)
      .map((l) => `<div class="kv"><span>${mdw(l.date)}${l.draw > 1 ? `　${l.draw}回目` : ''}</span><span class="${l.flag === 'H' ? 'hi' : l.flag === 'L' ? 'lo' : ''}">${esc(l.value)} ${esc(l.flag)}</span></div>`)
      .join('');
    ui.sheet(`<div class="sheet-title">${esc(it.abbr)}${it.unit ? `<span class="muted small">　${esc(it.unit)}</span>` : ''}</div><div class="list">${rows}</div>
      <button class="btn3" data-act="sheetCancel">閉じる</button>`);
  },

  openLabImport(ds) {
    go('labImport', { id: ds.pid });
  },

  // ---- デバイス ----
  async addDevice(ds) {
    const p = P(ds);
    const r = await ui.custom(`<div class="sheet-title">デバイスを追加</div>
      <div class="seg wrap3" data-pick="dev">${M.DEVICE_TYPES.map((d, i) => `<button class="${i === 0 ? 'on' : ''}" data-act="pick" data-v="${esc(d)}">${esc(d)}</button>`).join('')}</div>
      <label class="lbl" for="sheet-date">入れた日</label><input id="sheet-date" type="date" value="${ymd()}">
      <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="deviceOk">追加する</button></div>`);
    if (!r) return;
    p.devices = p.devices || [];
    p.devices.push({ id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()), type: r.type, insertedDate: r.date, removedDate: null });
    await savePatient(p);
    render();
  },

  deviceOk() {
    const on = $('.seg[data-pick="dev"] .on');
    ui.resolveSheet({ type: on ? on.dataset.v : M.DEVICE_TYPES[0], date: $('#sheet-date').value || ymd() });
  },

  async removeDevice(ds) {
    const p = P(ds);
    const d = (p.devices || []).find((x) => x.id === ds.did);
    if (!d) return;
    const prev = d.removedDate;
    d.removedDate = ymd();
    await savePatient(p);
    render();
    ui.toast(`${d.type}を抜去にしました`, async () => {
      d.removedDate = prev;
      await savePatient(p);
      render();
    });
  },

  async lpDevice(ds) {
    const p = P(ds);
    const d = (p.devices || []).find((x) => x.id === ds.did);
    if (!d) return;
    const opts = [];
    if (M.deviceOver(d)) opts.push({ v: 'snooze', label: M.deviceSnoozed(d) ? `延ばす（今 ${md(d.warnFrom)} まで）` : '延ばす（まだ入れておく）', tone: 'btn' });
    opts.push({ v: 'in', label: `入れた日を変える（${md(d.insertedDate)}）` });
    if (d.removedDate) opts.push({ v: 'out', label: `抜いた日を変える（${md(d.removedDate)}）` }, { v: 'undo', label: '抜去を取り消す' });
    opts.push({ v: 'del', label: '削除する', tone: 'danger' });
    const v = await ui.choose(d.type, d.removedDate ? '' : `留置${M.deviceDay(d)}日目`, opts);
    if (!v) return;
    if (v === 'snooze') return snoozeDeviceFor(p, d);
    if (v === 'in' || v === 'out') {
      const nd = await editDate(v === 'in' ? d.insertedDate : d.removedDate);
      if (!nd) return;
      if (v === 'in') d.insertedDate = nd; else d.removedDate = nd;
    }
    if (v === 'undo') d.removedDate = null;
    if (v === 'del') p.devices = p.devices.filter((x) => x !== d);
    await savePatient(p);
    render();
  },

  // ---- 終わり方 ----
  async erEnd(ds) {
    const p = P(ds);
    const e = M.ER_ENDINGS[ds.type];
    if (!(await askIdIfMissing(p))) return;
    if (ds.type === 'admit_er') {
      const n = (state.meta.templates.admit || []).length;
      const r = await ui.custom(`<div class="sheet-title">入院（救急科）</div>
        <div class="muted small">すぐに入院患者の画面に移ります。入院の手続き（${n}項目）は、入院患者のページに出ます。</div>
        <div class="lbl">病棟・病室</div>${wardRoomFields('a', '', '')}
        <div class="lbl">担当</div>${mineSeg(null, 'a-mine')}
        <label class="lbl" for="a-date">入院日</label><input id="a-date" type="date" value="${ymd()}">
        <div class="err" id="a-err"></div>
        <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="admitOk">入院にする</button></div>`);
      if (!r) return;
      const snap = JSON.parse(JSON.stringify(p));
      M.admitNow(p, state.meta.templates, r);
      await savePatient(p);
      go('inPatient', { id: p.id }, { replace: true });
      ui.toast(`入院患者に移しました（${p.bed}）`, async () => {
        for (const k of Object.keys(p)) delete p[k];
        Object.assign(p, snap);
        await savePatient(p);
        go('erPatient', { id: p.id }, { replace: true });
      });
      return;
    }
    let dept = '';
    if (ds.type === 'admit_other') {
      dept = await ui.promptText({ title: '他科に入院', label: '入院する科（空欄でも可）', placeholder: '例：脳外科' });
      if (dept === null) return;
    } else {
      const ok = await ui.choose(`${e.label}にしますか？`, e.list ? `「${M.GROUP_TITLES[e.list]}」のリストを追加します。` : '', [{ v: 'yes', label: `${e.label}にする`, tone: 'btn' }]);
      if (ok !== 'yes') return;
    }
    M.applyEnding(p, ds.type, state.meta.templates, dept);
    await savePatient(p);
    render();
    await afterChange(p);
  },

  admitOk() {
    const ward = $('#a-ward').value;
    if (!ward) {
      $('#a-err').textContent = '病棟を選んでください';
      return;
    }
    const mine = readMine('a-mine');
    if (mine === null) {
      $('#a-err').textContent = '担当か担当外かを選んでください';
      return;
    }
    ui.resolveSheet({ ward, room: $('#a-room').value.normalize('NFKC').replace(/\D/g, '').slice(0, 4), date: $('#a-date').value || ymd(), mine });
  },

  // ---- 担当・担当外（1枚目のカードの印をタップ） ----
  async toggleMine(ds) {
    const p = P(ds);
    const before = M.isMine(p);
    p.mine = !before;
    await savePatient(p);
    render();
    ui.toast(`${M.whoName(p)}：${M.MINE_LABEL(p)}にしました`, async () => { p.mine = before; await savePatient(p); render(); });
  },

  // ---- 家族IC：延ばす（2枚目） ----
  async icSnooze(ds) {
    const p = P(ds);
    if (p) await snoozeIcFor(p);
  },

  // ---- 転棟・病棟の流れ（2枚目） ----
  async doTransfer(ds) {
    const p = P(ds);
    const r = await transferSheet(p);
    if (!r) return;
    const before = { log: p.wardLog ? p.wardLog.map((e) => ({ ...e })) : null, ward: p.ward, room: p.room, bed: p.bed };
    const from = p.ward;
    M.transferWard(p, r);
    await savePatient(p);
    render();
    ui.toast(`転棟：${from || '—'} → ${r.ward}（${md(r.date)}）`, async () => { Object.assign(p, { wardLog: before.log, ward: before.ward, room: before.room, bed: before.bed }); await savePatient(p); render(); });
  },
  transferOk(ds) {
    const p = P(ds);
    const ward = $('#t-ward').value;
    const err = $('#t-err');
    const date = $('#t-date').value || ymd();
    if (!ward || ward === 'ER') return void (err.textContent = '新しい病棟を選んでください');
    if (ward === p.ward) return void (err.textContent = '今と同じ病棟です（部屋だけ変わるときは「編集」から）');
    if (p.admitDate && date < p.admitDate) return void (err.textContent = '転棟の日は入院日より後にしてください');
    if (date > ymd()) return void (err.textContent = '転棟の日は今日までにしてください');
    ui.resolveSheet({ ward, room: $('#t-room').value.normalize('NFKC').replace(/\D/g, '').slice(0, 4), date });
  },
  async tapWardPeriod(ds) {
    const p = P(ds);
    const i = Number(ds.i);
    const log = M.wardLog(p);
    const e = log[i];
    if (!e) return;
    const opts = [{ v: 'ward', label: `病棟を変える（今 ${e.ward}）` }, { v: 'date', label: `${i === 0 ? '入った日' : '移った日'}を変える（${md(e.from)}）` }];
    if (log.length > 1) opts.push({ v: 'del', label: 'この転棟を消す', tone: 'danger' });
    const v = await ui.choose(`病棟：${e.ward}`, `${md(e.from)}〜`, opts);
    if (!v) return;
    const before = { log: p.wardLog ? p.wardLog.map((x) => ({ ...x })) : null, ward: p.ward, room: p.room, bed: p.bed };
    if (v === 'ward') {
      const w = await ui.choose('病棟を選ぶ', '', M.WARDS.filter((x) => x !== 'ER').map((x) => ({ v: x, label: x, tone: x === e.ward ? 'btn' : 'btn2' })));
      if (!w || w === e.ward) return;
      M.editWardLog(p, i, { ward: w });
    }
    if (v === 'date') {
      const d = await editDate(e.from);
      if (!d) return;
      if (d > ymd()) return ui.toast('今日までの日にしてください');
      M.editWardLog(p, i, { from: d });
    }
    if (v === 'del') M.editWardLog(p, i, null);
    await savePatient(p);
    render();
    ui.toast('病棟の流れを直しました', async () => { Object.assign(p, { wardLog: before.log, ward: before.ward, room: before.room, bed: before.bed }); await savePatient(p); render(); });
  },

  async inEnd(ds) {
    const p = P(ds);
    if (!(await askIdIfMissing(p))) return;
    const v = await ui.choose('終わり方を選ぶ', '', Object.entries(M.IN_ENDINGS).map(([k, e]) => ({ v: k, label: e.label })));
    if (!v) return;
    M.applyEnding(p, v, state.meta.templates);
    await savePatient(p);
    render();
    await afterChange(p);
  },

  // 退院・転院・死亡：リストが途中でも入院患者の一覧から外す（0.12.1〜）。済んでいないものはフォローへ
  async leaveList(ds) {
    const p = P(ds);
    if (!p || !M.canLeaveList(p)) return;
    const plan = M.leavePlan(p);
    const label = M.endingLabel(p);
    if (!plan.move.length && !plan.cultures) {
      await askPast(p, `${label}：済んでいないものはありません`);
      return;
    }
    const names = plan.move.map((t) => t.label);
    const what = `${names.slice(0, 4).join('・')}${names.length > 4 ? ` ほか${names.length - 4}件` : ''}${plan.cultures ? `${names.length ? '・' : ''}結果待ちの培養 ${plan.cultures}件` : ''}`;
    const v = await ui.choose('入院患者の一覧から外しますか？', `<div class="stack small">
        <div>まだ済んでいないもの（${esc(what)}）は「フォロー」に移します。期限は${esc(label)}の日から${M.LEAVE_DUE_DAYS}日後（${esc(mdw(plan.due))}）で、その朝のまとめ通知に出ます。</div>
        ${plan.drop.length ? `<div>この先の予定（${esc(plan.drop.map((t) => `${t.label} ${md(t.dueDate)}`).slice(0, 3).join('・'))}${plan.drop.length > 3 ? ' など' : ''}）は「なし」にします。</div>` : ''}
      </div>`, [{ v: 'go', label: '外す（フォローへ）', tone: 'btn' }]);
    if (v !== 'go') return;
    const snap = JSON.parse(JSON.stringify(p));
    for (const t of plan.drop) await N.clearTaskTimer(t);
    M.leaveInpatientList(p);
    await savePatient(p);
    backTo('inList');
    ui.toast(`入院患者の一覧から外しました（${M.followupCount(p)}件をフォローへ）`, async () => {
      for (const k of Object.keys(p)) delete p[k];
      Object.assign(p, snap);
      await savePatient(p);
      render();
    });
  },

  async cancelEnding(ds) {
    const p = P(ds);
    const ok = await ui.choose('終わり方を取り消しますか？', '追加したリストのうち、まだ済んでいないものは消えます。', [{ v: 'yes', label: '取り消す', tone: 'btn' }]);
    if (ok !== 'yes') return;
    M.cancelEnding(p);
    await savePatient(p);
    render();
  },

  async homeDone(ds) {
    const p = P(ds);
    const n = M.followupCount(p);
    if (!n) {
      await askPast(p, '帰宅しました');
      return;
    }
    const v = await ui.choose('帰宅の処理を終える', `終わっていないタスクや結果待ちの培養（${n}件）をフォローに移します。`, [{ v: 'go', label: 'フォローに移す', tone: 'btn' }]);
    if (v !== 'go') return;
    M.moveToFollowup(p);
    await savePatient(p);
    ui.toast('フォローに移しました（期限は3日後。変えられます）');
    go('followup', {}, { replace: true });
  },

  async endFollow(ds) {
    const p = P(ds);
    await askPast(p, 'フォローを終える');
  },

  async deletePast(ds) {
    const p = P(ds);
    const ok = await ui.choose('この記録を削除しますか？', `${esc(p.code)} ${esc(p.nickname)}。元に戻せません。`, [{ v: 'yes', label: '削除する', tone: 'danger' }]);
    if (ok !== 'yes') return;
    await removePatient(p);
    ui.toast('削除しました');
    backTo('past');
  },

  // ---- ID ----
  revealId(ds) {
    const p = P(ds);
    if (p) showIdSheet(p);
  },

  async revealGo(ds) {
    const p = P(ds);
    const inp = $('#pass-input');
    const err = $('#reveal-err');
    const out = $('#reveal-out');
    if (!inp || !p) return;
    const pass = inp.value;
    if (!pass) { err.textContent = '合言葉を入れてください'; return; }
    // 確かめている間の2度押しで、間違いを2回に数えない
    if (revealBusy) return;
    revealBusy = true;
    err.textContent = '確認しています…';
    let r;
    // 数え方は secure.js の checkPass（5回間違えたら ID を全部消す）
    try { r = await checkPass(pass); } finally { revealBusy = false; }
    inp.value = '';
    if (!r.ok) {
      if (r.wiped) {
        ui.closeSheet();
        ui.toast(r.msg);
        render();
        return;
      }
      err.textContent = r.msg;
      return;
    }
    // 合言葉は合っているのに取り出せないとき（別の合言葉のころに入れた ID など）は、間違いに数えない（0.26.1〜）
    let id;
    try {
      id = await decryptId(r.key, p.encId);
    } catch (e) {
      err.textContent = 'この ID は取り出せませんでした（今の合言葉で入れたものではありません）。「編集」から入れ直してください';
      return;
    }
    // 待っている間に小窓が閉じていたら（ロックなど）、出さない
    if (!out.isConnected) return;
    err.textContent = '';
    const until = Date.now() + REVEAL_MS;
    out.innerHTML = `<div class="idbox"><div class="muted small">ID</div><div class="idnum">${esc(id.slice(0, 4))} ${esc(id.slice(4))}</div></div><div class="warn-a right" id="reveal-timer">あと ${revealLeft(until)} 秒で消えます</div>`;
    clearInterval(revealTimer);
    revealTimer = setInterval(() => {
      const left = revealLeft(until);
      const tm = $('#reveal-timer');
      if (left <= 0 || !tm) {
        clearInterval(revealTimer);
        revealTimer = null;
        if (tm) ui.closeSheet();
        return;
      }
      tm.textContent = `あと ${left} 秒で消えます`;
    }, 1000);
  },

  async idLookup() {
    const code = await ui.promptText({ title: '識別番号から ID を調べる', label: '識別番号（4文字）', placeholder: '例：7K3F' });
    if (!code) return;
    const c = code.normalize('NFKC').toUpperCase().replace(/\s/g, '');
    const p = state.patients.find((x) => x.code === c);
    if (!p) {
      ui.toast(`${c} の患者は見つかりません`);
      return;
    }
    showIdSheet(p);
  },
};

export { listScreenFor, patientScreenFor, current };
