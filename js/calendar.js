// 何日でも選べるカレンダー（今日から4週間。選んである日がもっと先なら、そこまで広げる）
// single：1日だけ選ぶ（「延ばす」のとき）

import { md, addDays, parseYmd, diffDays, dayKey, $, $$ } from './util.js';

const WD = ['日', '月', '火', '水', '木', '金', '土'];

export function calSummaryText(dates) {
  return dates.length ? `選んだ日：${dates.length}日（${dates.map(md).join('・')}）` : 'まだ選んでいません';
}
const singleText = (d) => (d ? `選んだ日：${md(d)}` : '日を1つ選んでください');

export function calendarHtml(selected = [], { from = dayKey(), days = 28, single = false } = {}) {
  const sel = new Set(selected.filter((d) => d >= from));
  const last = [...sel].sort().pop();
  const span = last ? Math.max(days, diffDays(last, from) + 1) : days;
  const start = parseYmd(from);
  const todayKey = dayKey();
  const cells = WD.map((w, i) => `<span class="cal-head ${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${w}</span>`);
  for (let i = 0; i < start.getDay(); i++) cells.push('<span class="cal-pad"></span>');
  for (let i = 0; i < span; i++) {
    const d = addDays(from, i);
    const dt = parseYmd(d);
    const dow = dt.getDay();
    const label = i === 0 || dt.getDate() === 1 ? `${dt.getMonth() + 1}/${dt.getDate()}` : String(dt.getDate());
    const isToday = d === todayKey;
    const cls = ['cal-day', sel.has(d) ? 'on' : '', dow === 0 ? 'sun' : dow === 6 ? 'sat' : '', isToday ? 'today' : ''].filter(Boolean).join(' ');
    cells.push(`<button type="button" class="${cls}" data-act="calDay" data-d="${d}" aria-label="${md(d)}（${WD[dow]}）${isToday ? ' 今日' : ''}">${label}</button>`);
  }
  const sum = single ? singleText([...sel][0]) : calSummaryText([...sel].sort());
  return `<div class="cal" ${single ? 'data-single="1"' : ''}><div class="cal-grid">${cells.join('')}</div><div class="muted small" id="cal-sum">${sum}</div></div>`;
}

export const calSelected = () => $$('.cal-day.on').map((b) => b.dataset.d).sort();

export function toggleCalDay(el) {
  const cal = el.closest('.cal');
  const single = !!(cal && cal.dataset.single);
  if (single) for (const b of $$('.cal-day.on', cal)) if (b !== el) b.classList.toggle('on', false);
  el.classList.toggle('on');
  const s = $('#cal-sum');
  if (!s) return;
  const sel = calSelected();
  s.textContent = single ? singleText(sel[0]) : calSummaryText(sel);
}
