// 一覧の「残りTODO」ページ（入院患者は担当・担当外に分ける、救急外来は1つ）。患者ごとに、今やることだけを並べる
// 左の丸を押すと1タップで済・次の段階へ。行をタップすると、患者ページと同じ選択肢がその場で出る。
// カードの「＋」で、患者ページを開かずにタスクを足せる。全部終わったら「おつかれさま！」

import { esc, mdw, addDays, dayKey } from '../util.js';
import { state, saveMeta } from '../store.js';
import * as M from '../model.js';
import { render, current } from '../router.js';
import { chip, nick, checkBtn, header } from './common.js';

// tabs：[[view, 表示], ...]。最初が「患者」
export function listTabs(view, tabs) {
  const cur = tabs.some(([v]) => v === view) ? view : tabs[0][0];
  return `<div class="seg ptabs" role="tablist">${tabs.map(([v, l]) => `<button class="${v === cur ? 'on' : ''}" role="tab" aria-selected="${v === cur}" data-act="listView" data-v="${v}">${esc(l)}</button>`).join('')}</div>`;
}

// 開いたときのタブ：前に見ていたタブ（0.10.2〜）。params.view に入れておく（スワイプの位置と合わせるため）
export function initialView(name, params, order) {
  const saved = (state.meta.settings.lastView || {})[name];
  const v = order.includes(params.view) ? params.view : order.includes(saved) ? saved : order[0];
  params.view = v;
  return v;
}

const ACT = {
  task: (it) => `data-act="tapTask" data-tid="${it.id}"`,
  daily: (it) => `data-act="tapDaily" data-f="${it.f}"`,
  culture: (it) => `data-act="tapCulture" data-cid="${it.id}"`,
  med: (it) => `data-act="tapMed" data-mid="${it.id}"`,
  ic: () => 'data-act="todoIc"',
  device: (it) => `data-act="todoDevice" data-did="${it.id}"`,
};

function itemCheck(p, it) {
  if (it.type === 'task') return checkBtn(p, 'task', `data-tid="${it.id}"`);
  if (it.type === 'daily') return checkBtn(p, it.f, '', it.f === 'blood' && M.dailyGet(p).blood === 'yes' ? 'mid' : '');
  if (it.type === 'culture') return checkBtn(p, 'culture', `data-cid="${it.id}"`);
  if (it.type === 'med') return checkBtn(p, 'med', `data-mid="${it.id}"`);
  if (it.type === 'device') return checkBtn(p, 'device', `data-did="${it.id}"`);
  return checkBtn(p, it.type);
}

function itemRow(p, it) {
  return `<div class="trow" ${ACT[it.type](it)} data-pid="${p.id}">${itemCheck(p, it)}<div class="tlabel">${esc(it.label)}${it.sub ? `<span class="muted small">　${esc(it.sub)}</span>` : ''}</div><div class="tstate">${chip(it.state, it.tone)}</div></div>`;
}

// postpone：入院の担当TODO・担当外TODO だけ、いちばん下に「まとめて延ばす」（0.12.0〜）
export function todoView(list, sub = (p) => '', { doneText = '残りの TODO はありません。', note = '', postpone = '' } = {}) {
  const cards = list.map((p) => ({ p, items: M.remainingItems(p) })).filter((x) => x.items.length);
  if (!cards.length) {
    return `<div class="card done-card"><div class="done-title">おつかれさま！</div><div class="muted">${esc(doneText)}</div></div>`;
  }
  const canPostpone = postpone && cards.some(({ p }) => M.postponable(p).length);
  return `${cards.map(({ p, items }) => `<div class="card todo-card st-${M.statusOf(p)}">
      <div class="todo-top"><button class="todo-head" data-act="openPatient" data-id="${p.id}"><span class="code">${esc(p.code)}</span><span class="muted">${p.bed ? `　${esc(p.bed)}` : ''}　${nick(p)}</span><span class="muted small todo-sub">${esc(sub(p))}　›</span></button><button class="mini todo-add" data-act="addTask" data-pid="${p.id}" aria-label="${esc(p.code)} にタスクを足す">＋</button></div>
      <div class="tlist">${items.map((it) => itemRow(p, it)).join('')}</div>
    </div>`).join('')}
    ${canPostpone ? `<button class="btn2" data-act="bulkSnooze" data-scope="${postpone}">まとめて延ばす（今日やらなくていいもの）</button>` : ''}
    <div class="muted small center">左の丸で済。結果待ち（オーダー済）と明日以降の予定は出しません${note ? `<br>${esc(note)}` : ''}</div>`;
}

// ---- 今日｜明日（0.12.0〜・入院の担当TODO・担当外TODO） ----
export function dayToggle(day, tomorrowN) {
  return `<div class="seg dayseg"><button class="${day === 'today' ? 'on' : ''}" data-act="todoDay" data-v="today">今日</button><button class="${day === 'tomorrow' ? 'on' : ''}" data-act="todoDay" data-v="tomorrow">明日 ${mdw(addDays(dayKey(), 1))}${tomorrowN ? `　${tomorrowN}` : ''}</button></div>`;
}

// 明日の予定：見るだけ。行を押すと患者ページへ
export function tomorrowView(list, sub = (p) => '') {
  const cards = list.map((p) => ({ p, items: M.tomorrowItems(p) })).filter((x) => x.items.length);
  if (!cards.length) return '<div class="card done-card"><div class="muted">明日あらたに出る予定はありません。</div></div>';
  return `${cards.map(({ p, items }) => `<div class="card todo-card">
      <button class="todo-head" data-act="openPatient" data-id="${p.id}"><span class="code">${esc(p.code)}</span><span class="muted">${p.bed ? `　${esc(p.bed)}` : ''}　${nick(p)}</span><span class="muted small todo-sub">${esc(sub(p))}　›</span></button>
      <div class="tlist">${items.map((it) => `<button class="trow tm-row" data-act="openPatient" data-id="${p.id}"><span class="tm-dot" aria-hidden="true"></span><div class="tlabel">${esc(it.label)}${it.sub ? `<span class="muted small">　${esc(it.sub)}</span>` : ''}</div><div class="tstate">${chip(it.state, it.tone)}</div></button>`).join('')}</div>
    </div>`).join('')}
    <div class="muted small center">明日あらたに TODO に出るものです（見るだけ。押すと患者ページへ）。回診は全員なので出しません</div>`;
}

// 「患者」と「残りTODO」を切り替える（右から／左から少し動かす）。見ていたタブは覚えておく
export function switchView(v, order = ['list', 'todo']) {
  const cur = current();
  const was = order.includes(cur.params.view) ? cur.params.view : order[0];
  if (was === v || !order.includes(v)) return false;
  cur.params.view = v;
  state.meta.settings.lastView = { ...(state.meta.settings.lastView || {}), [cur.name]: v };
  saveMeta('settings');
  render();
  const el = document.querySelector('.ppage');
  if (el) el.classList.add(order.indexOf(v) > order.indexOf(was) ? 'from-right' : 'from-left');
  return true;
}

// 右スワイプでいちばん左のタブにいるときは false（main.js がメニューへ戻す）
export function viewActionsFor(order) {
  const at = () => { const v = current().params.view; return Math.max(0, order.indexOf(v)); };
  return {
    listView(ds) { switchView(ds.v, order); },
    swipeNext() { const i = at(); return i < order.length - 1 ? switchView(order[i + 1], order) : false; },
    swipePrev() { const i = at(); return i > 0 ? switchView(order[i - 1], order) : false; },
  };
}
export const viewActions = viewActionsFor(['list', 'todo']);

// ---- TODO の画面（0.14.0〜・下のナビの「TODO」）：救急外来と入院患者（担当・担当外）の残りを全部同じように並べる ----
// 今日｜明日（明日は入院患者だけ）。いちばん下に「まとめて延ばす」（入院患者のものだけ延ばせる）
const whereText = (p) => (p.location === 'er' ? '救急外来' : `入院${M.hospitalDay(p)}日目${M.isMine(p) ? '' : '・担当外'}`);
export const todoAllScreen = {
  render(params = {}) {
    const day = params.day === 'tomorrow' ? 'tomorrow' : 'today';
    const er = M.sortEr(state.patients.filter((p) => p.location === 'er'));
    const inp = M.sortInpatients(state.patients.filter((p) => p.location === 'inpatient'), state.meta.settings.inpatientSort || 'days');
    const all = [...er, ...inp];
    const n = M.remainingCount(all);
    const body = day === 'tomorrow'
      ? `${tomorrowView(inp, whereText)}<div class="muted small center">明日の予定は入院患者だけです</div>`
      : todoView(all, whereText, { doneText: '救急外来・入院患者とも、残りの TODO はありません。', postpone: inp.length ? 'all' : '' });
    return `${header(`TODO　残り ${n}`, 'メニュー')}
      ${dayToggle(day, M.tomorrowCount(inp))}
      <div class="ppage">${body}</div>`;
  },
  actions: {
    todoDay(ds) {
      current().params.day = ds.v === 'tomorrow' ? 'tomorrow' : 'today';
      render();
    },
  },
};
