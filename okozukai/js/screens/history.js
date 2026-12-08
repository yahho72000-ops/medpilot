// 履歴・振り返り：期間ごとの記録・カテゴリ別・よく買ったもの

import { state } from '../store.js';
import { periodOf, prevPeriod, nextPeriod, summarize, topItems, catName, catBreakdown } from '../model.js';
import { esc, yen, md, mdw, todayYmd } from '../util.js';
import { catBarsHtml } from '../charts.js';
import { icon } from '../ui.js';
import { entryRow, entryTitle } from './common.js';

function periodAt(offset) {
  let p = periodOf(todayYmd(), state.settings.payday);
  for (let i = 0; i < -offset; i++) p = prevPeriod(p, state.settings.payday);
  for (let i = 0; i < offset; i++) p = nextPeriod(p, state.settings.payday);
  return p;
}

const byDateDesc = (a, b) => (a.date === b.date ? (b.createdAt || 0) - (a.createdAt || 0) : a.date < b.date ? 1 : -1);

function grouped(entries) {
  const days = new Map();
  for (const e of [...entries].sort(byDateDesc)) {
    if (!days.has(e.date)) days.set(e.date, []);
    days.get(e.date).push(e);
  }
  return [...days]
    .map(([d, es]) => {
      const out = es.filter((e) => e.type === 'expense').reduce((s, e) => s + e.amount, 0);
      return `<div class="day"><div class="day-h"><span>${esc(mdw(d))}</span><span class="muted">${out ? yen(out) : ''}</span></div>
        <div class="list">${es.map((e) => entryRow(e, { date: false })).join('')}</div></div>`;
    })
    .join('');
}

// カテゴリでしぼったとき：品目ごとに出す
function catRows(entries, cat) {
  const rows = [];
  for (const e of [...entries].sort(byDateDesc)) {
    if (e.type !== 'expense') continue;
    if (Array.isArray(e.items) && e.items.length) {
      for (const it of e.items) if (it.cat === cat) rows.push({ e, name: it.name, price: it.price });
    } else if (catBreakdown(e).some((x) => x.cat === cat)) rows.push({ e, name: entryTitle(e), price: e.amount });
  }
  if (!rows.length) return '<div class="empty small">この期間にはありません</div>';
  return `<div class="list">${rows
    .map(
      (r) => `<button type="button" class="erow" data-act="openEntry" data-id="${esc(r.e.id)}">
      <span class="erow-main"><span class="erow-t">${esc(r.name)}</span><span class="erow-s">${esc(mdw(r.e.date))}${r.e.store ? `・${esc(r.e.store)}` : ''}</span></span>
      <span class="erow-amt">${yen(r.price)}</span></button>`,
    )
    .join('')}</div>`;
}

export function render(params = {}) {
  const offset = params.offset || 0;
  const cat = params.cat || null;
  const p = periodAt(offset);
  const s = summarize(state.entries, state.settings, p, todayYmd());
  const top = topItems(state.entries, p, 8);
  const catTotal = cat ? (s.byCat.find((x) => x.id === cat)?.amount || 0) : 0;

  return `
  <header class="top"><div class="app-name">履歴</div></header>
  <div class="pnav">
    <button type="button" class="iconbtn" data-act="histMove" data-d="-1" aria-label="前の期間">${icon('chevL')}</button>
    <div class="pnav-t"><b>${esc(md(p.start))}〜${esc(md(p.end))}</b>${offset === 0 ? '<span class="muted small">今の期間</span>' : ''}</div>
    <button type="button" class="iconbtn" data-act="histMove" data-d="1" aria-label="次の期間" ${offset >= 0 ? 'disabled' : ''}>${icon('chevR')}</button>
  </div>

  <section class="card">
    <div class="kpis">
      <div><div class="lbl">使った</div><div class="kpi">${yen(s.spent)}</div></div>
      <div><div class="lbl">予算</div><div class="kpi">${yen(s.budget)}</div></div>
      <div><div class="lbl">${s.current ? '残り' : '余り'}</div><div class="kpi ${s.remaining < 0 ? 'neg' : ''}">${yen(s.remaining)}</div></div>
    </div>
  </section>

  ${cat
    ? `<div class="filter"><span><b>${esc(catName(cat))}</b> だけ・${yen(catTotal)}</span><button type="button" class="mini" data-act="histCat" data-cat="">${icon('x')}<span>しぼりこみをやめる</span></button></div>
       ${catRows(s.entries, cat)}`
    : `
  <section class="card">
    <div class="card-h"><span>カテゴリ別</span><span class="muted tiny">押すと中身</span></div>
    ${catBarsHtml(s.byCat, s.startSpent)}
  </section>

  ${top.length ? `<section class="card">
    <div class="card-h"><span>よく買ったもの</span><span class="muted tiny">金額の多い順</span></div>
    <table class="toptbl"><tbody>${top
      .map((t) => `<tr><td>${esc(t.name)}<div class="muted tiny">${esc(catName(t.cat))}</div></td><td class="num muted">${t.count}回</td><td class="num">${yen(t.total)}</td></tr>`)
      .join('')}</tbody></table>
  </section>` : ''}

  <div class="sec"><span>記録（${s.entries.length}）</span></div>
  ${s.entries.length ? grouped(s.entries) : '<div class="empty small">この期間の記録はありません</div>'}`}`;
}
