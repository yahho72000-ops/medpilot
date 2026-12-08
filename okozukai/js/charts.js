// グラフ
// ・予算メーター（使った割合と、今日が期間のどこか）
// ・カテゴリ別の横棒（多い順・1色）
// ・使ったお金の累計の線と、予算ペースの線（指でなぞると、その日の数字）

import { esc, yen, yenShort, md, mdw, clamp } from './util.js';
import { catName } from './model.js';
import { icon } from './ui.js';

const STATUS = {
  good: { label: 'ペースどおり', ic: 'check' },
  warn: { label: 'ペース速め', ic: 'alert' },
  over: { label: '予算オーバー', ic: 'x' },
};

// ---- 予算メーター ----
export function meterHtml(s) {
  const used = s.budget > 0 ? clamp(s.spent / s.budget, 0, 1) : s.spent > 0 ? 1 : 0;
  const pctUsed = Math.round(Math.min(s.spentFrac, 9.99) * 100);
  const pctTime = Math.round(s.elapsedFrac * 100);
  const st = STATUS[s.status];
  const label = `予算の${pctUsed}%を使いました${s.current ? `。期間の${pctTime}%が過ぎています` : ''}`;
  return `
    <div class="meter st-${s.status}" role="img" aria-label="${esc(label)}">
      <div class="meter-fill" style="width:${(used * 100).toFixed(1)}%"></div>
      ${s.current ? `<div class="meter-today" style="left:${(s.elapsedFrac * 100).toFixed(1)}%"></div>` : ''}
    </div>
    <div class="meter-legend">
      <span>使った <b>${yen(s.spent)}</b>（${pctUsed}%）</span>
      ${s.current ? `<span class="muted"><span class="today-key"></span>今日 ${pctTime}%</span>` : ''}
    </div>
    ${s.current || s.status === 'over' ? `<div class="status st-${s.status}">${icon(st.ic, 'ic st-ic')}<span>${st.label}</span></div>` : ''}`;
}

// ---- カテゴリ別 ----
export function catBarsHtml(byCat, startSpent = 0) {
  const rows = byCat.filter((x) => x.amount > 0);
  const note = startSpent > 0 ? `<div class="muted tiny">ほかに、使い始める前に使った分 ${yen(startSpent)}</div>` : '';
  if (!rows.length) return `<div class="muted small">まだ支出はありません</div>${note}`;
  const max = rows[0].amount;
  const total = rows.reduce((s, x) => s + x.amount, 0);
  return `<div class="catbars">${rows
    .map((x) => {
      const share = Math.round((x.amount / total) * 100);
      return `<button type="button" class="catrow" data-act="catDetail" data-cat="${esc(x.id)}" aria-label="${esc(catName(x.id))} ${yen(x.amount)}（${share}%）">
        <span class="catname">${esc(catName(x.id))}</span>
        <span class="catbar-area"><span class="catbar" style="--w:${(x.amount / max).toFixed(4)}"></span><span class="catamt">${yen(x.amount)}</span></span>
      </button>`;
    })
    .join('')}</div>${note}`;
}

// ---- 累計の線 ----

function niceStep(max, count = 4) {
  const raw = max / count;
  const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= raw) return m * p;
  return 10 * p;
}

// 置く場所（el）の幅に合わせて描く。s は summarize の結果
export function drawCumulative(el, s) {
  const W = Math.max(260, Math.floor(el.clientWidth));
  const H = 190;
  const m = { l: 44, r: 14, t: 22, b: 26 };
  const pw = W - m.l - m.r;
  const ph = H - m.t - m.b;
  const days = s.period.days;
  const pts = [{ j: 0, cum: 0 }, ...s.daily.map((d, i) => ({ j: i + 1, cum: d.cum, d }))];
  const top = Math.max(s.budget, ...pts.map((p) => p.cum), 1000);
  const step = niceStep(top);
  const ymax = Math.ceil(top / step) * step;
  const x = (j) => m.l + (pw * j) / days;
  const y = (v) => m.t + ph - (ph * Math.max(0, v)) / ymax;

  let g = '';
  for (let v = 0; v <= ymax + 1e-6; v += step) {
    g += `<line class="${v === 0 ? 'axis' : 'grid'}" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/>`;
    g += `<text class="tick" x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${esc(yenShort(v))}</text>`;
  }
  g += `<text class="tick" x="${m.l}" y="${H - 6}" text-anchor="start">${esc(md(s.period.start))}</text>`;
  g += `<text class="tick" x="${W - m.r}" y="${H - 6}" text-anchor="end">${esc(md(s.period.end))}</text>`;

  // 予算ペース（予算を日数で割った、まっすぐな線）
  if (s.budget > 0) {
    g += `<line class="pace" x1="${x(0)}" y1="${y(0)}" x2="${x(days)}" y2="${y(s.budget)}"/>`;
    g += `<text class="pace-l" x="${x(days)}" y="${y(s.budget) - 7}" text-anchor="end">予算 ${esc(yen(s.budget))}</text>`;
  }

  if (pts.length > 1) {
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.j).toFixed(1)},${y(p.cum).toFixed(1)}`).join('');
    const last = pts[pts.length - 1];
    g += `<path class="area" d="${line}L${x(last.j).toFixed(1)},${y(0)}L${x(0)},${y(0)}Z"/>`;
    g += `<path class="line" d="${line}"/>`;
    g += `<circle class="dot" cx="${x(last.j)}" cy="${y(last.cum)}" r="4"/>`;
    const nearRight = x(last.j) > W - m.r - 70;
    g += `<text class="end-l" x="${x(last.j) + (nearRight ? -8 : 8)}" y="${y(last.cum) + (y(last.cum) < m.t + 14 ? 16 : -8)}" text-anchor="${nearRight ? 'end' : 'start'}">${esc(yen(last.cum))}</text>`;
  }
  g += `<line class="cross hidden" y1="${m.t}" y2="${m.t + ph}"/><circle class="cross-dot hidden" r="4"/>`;
  g += `<rect class="hit" x="${m.l}" y="0" width="${pw}" height="${H}" fill="transparent"/>`;

  el.innerHTML = `<svg class="cum" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" tabindex="0" role="img" aria-label="使ったお金の累計と予算ペース。指でなぞると日ごとの数字が出ます">${g}</svg><div class="tip hidden" role="status"></div>`;
  bindCrosshair(el, s, { x, y, pts, W, m });
}

function bindCrosshair(el, s, { x, y, pts, W }) {
  const svg = el.querySelector('svg');
  const cross = svg.querySelector('.cross');
  const dot = svg.querySelector('.cross-dot');
  const tip = el.querySelector('.tip');
  if (pts.length < 2) return;
  let cur = -1;

  const show = (k) => {
    k = clamp(k, 1, pts.length - 1);
    cur = k;
    const p = pts[k];
    const px = x(p.j);
    cross.setAttribute('x1', px);
    cross.setAttribute('x2', px);
    dot.setAttribute('cx', px);
    dot.setAttribute('cy', y(p.cum));
    cross.classList.remove('hidden');
    dot.classList.remove('hidden');
    // 中身は textContent で入れる
    tip.replaceChildren();
    const head = document.createElement('div');
    head.className = 'tip-h';
    head.textContent = `${mdw(p.d.date)}まで`;
    tip.append(head);
    const row = (key, value, label) => {
      const r = document.createElement('div');
      r.className = 'tip-r';
      const k1 = document.createElement('span');
      k1.className = `key ${key}`;
      const v = document.createElement('b');
      v.textContent = value;
      const l = document.createElement('span');
      l.className = 'muted';
      l.textContent = label;
      r.append(k1, v, l);
      tip.append(r);
    };
    row('k-line', yen(p.cum), '使った累計');
    if (s.budget > 0) row('k-pace', yen(Math.round((s.budget * p.j) / s.period.days)), '予算ペース');
    row('k-none', yen(p.d.day), 'この日');
    tip.classList.remove('hidden');
    const tw = tip.offsetWidth;
    const scale = el.clientWidth / W;
    tip.style.left = `${clamp(px * scale - tw / 2, 0, el.clientWidth - tw)}px`;
  };
  const hide = () => {
    cur = -1;
    cross.classList.add('hidden');
    dot.classList.add('hidden');
    tip.classList.add('hidden');
  };
  const fromEvent = (ev) => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    let best = 1;
    for (let k = 1; k < pts.length; k++) if (Math.abs(x(pts[k].j) - px) < Math.abs(x(pts[best].j) - px)) best = k;
    return best;
  };
  svg.addEventListener('pointerdown', (ev) => show(fromEvent(ev)));
  svg.addEventListener('pointermove', (ev) => {
    if (ev.pointerType === 'mouse' || ev.buttons) show(fromEvent(ev));
  });
  svg.addEventListener('pointerleave', (ev) => {
    if (ev.pointerType === 'mouse') hide();
  });
  svg.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowRight') show(cur < 0 ? pts.length - 1 : cur + 1);
    else if (ev.key === 'ArrowLeft') show(cur < 0 ? pts.length - 1 : cur - 1);
    else if (ev.key === 'Escape') hide();
    else return;
    ev.preventDefault();
  });
  svg.addEventListener('blur', hide);
  document.addEventListener('pointerdown', function out(ev) {
    if (!document.body.contains(el)) {
      document.removeEventListener('pointerdown', out);
      return;
    }
    if (!el.contains(ev.target)) hide();
  });
}

// 表で見る（グラフと同じ数字）
export function cumulativeTable(s) {
  if (!s.daily.length) return '';
  const rows = s.daily
    .filter((d) => d.day !== 0)
    .map((d) => `<tr><td>${esc(mdw(d.date))}</td><td class="num">${yen(d.day)}</td><td class="num">${yen(d.cum)}</td></tr>`)
    .join('');
  return `<details class="tbl"><summary>表で見る</summary>
    <table><thead><tr><th>日付</th><th class="num">その日</th><th class="num">累計</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="3" class="muted">まだ支出はありません</td></tr>'}</tbody></table></details>`;
}
