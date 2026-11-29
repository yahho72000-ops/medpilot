// 一覧の「残りTODO」ページ（入院患者は担当・担当外に分ける、救急外来は1つ）。患者ごとに、今やることだけを並べる
// 項目をタップすると、患者ページと同じ選択肢がその場で出る。全部終わったら「おつかれさま！」

import { esc } from '../util.js';
import * as M from '../model.js';
import { render, current } from '../router.js';
import { chip, nick } from './common.js';

// tabs：[[view, 表示], ...]。最初が「患者」
export function listTabs(view, tabs) {
  const cur = tabs.some(([v]) => v === view) ? view : tabs[0][0];
  return `<div class="seg ptabs" role="tablist">${tabs.map(([v, l]) => `<button class="${v === cur ? 'on' : ''}" role="tab" aria-selected="${v === cur}" data-act="listView" data-v="${v}">${esc(l)}</button>`).join('')}</div>`;
}

const ACT = {
  task: (it) => `data-act="tapTask" data-tid="${it.id}"`,
  daily: (it) => `data-act="tapDaily" data-f="${it.f}"`,
  culture: (it) => `data-act="tapCulture" data-cid="${it.id}"`,
  med: (it) => `data-act="tapMed" data-mid="${it.id}"`,
  ic: () => 'data-act="todoIc"',
  device: (it) => `data-act="todoDevice" data-did="${it.id}"`,
};

function itemRow(p, it) {
  return `<div class="trow" ${ACT[it.type](it)} data-pid="${p.id}"><div class="tlabel">${esc(it.label)}${it.sub ? `<span class="muted small">　${esc(it.sub)}</span>` : ''}</div><div class="tstate">${chip(it.state, it.tone)}</div></div>`;
}

export function todoView(list, sub = (p) => '', { doneText = '残りの TODO はありません。', note = '' } = {}) {
  const cards = list.map((p) => ({ p, items: M.remainingItems(p) })).filter((x) => x.items.length);
  if (!cards.length) {
    return `<div class="card done-card"><div class="done-title">おつかれさま！</div><div class="muted">${esc(doneText)}</div></div>`;
  }
  return `${cards.map(({ p, items }) => `<div class="card todo-card">
      <button class="todo-head" data-act="openPatient" data-id="${p.id}"><span class="code">${esc(p.code)}</span><span class="muted">${p.bed ? `　${esc(p.bed)}` : ''}　${nick(p)}</span><span class="muted small todo-sub">${esc(sub(p))}　›</span></button>
      <div class="tlist">${items.map((it) => itemRow(p, it)).join('')}</div>
    </div>`).join('')}
    <div class="muted small center">結果待ち（オーダー済）と明日以降の予定は出しません${note ? `<br>${esc(note)}` : ''}</div>`;
}

// 「患者」と「残りTODO」を切り替える（右から／左から少し動かす）
export function switchView(v, order = ['list', 'todo']) {
  const cur = current();
  const was = order.includes(cur.params.view) ? cur.params.view : order[0];
  if (was === v || !order.includes(v)) return false;
  cur.params.view = v;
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
