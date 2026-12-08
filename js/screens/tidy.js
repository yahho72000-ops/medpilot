// 片付ける（0.16.0〜）：TODO の残りを1件ずつ大きく出して、済・明日へ・削除・とばすを押すだけ
// 忙しくてチェックできなかった日に、帰る前にまとめて整理する。並びは TODO の画面と同じ（入院 → 救急外来、カードの中は赤が上）
// 「1つ戻す」で前の1件に戻って、した操作も元に戻る。終わったら「おつかれさま！」と数

import { esc, ymd, addDays, diffDays } from '../util.js';
import { state, findPatient, savePatient } from '../store.js';
import * as M from '../model.js';
import * as K from '../meds.js';
import * as N from '../notify.js';
import { go, back, render } from '../router.js';
import * as ui from '../ui.js';
import { header, chip, nick } from './common.js';
import { afterChange } from '../actions.js';
import { todoGroups } from './todo.js';

// 今の片付け（画面を閉じても、開き直すまでは残る）
let T = null;

const keyOf = (it) => `${it.type}:${it.id || it.f || ''}`;
const whereText = (p) => (p.location === 'er' ? '救急外来' : `入院${M.hospitalDay(p)}日目${M.isMine(p) ? '' : '・担当外'}`);

// TODO の画面と同じ順で、今の残りを並べる（0.20.0〜 入院（担当）→ 入院（担当外）→ 救急外来）
export function tidyQueue(patients = state.patients) {
  const out = [];
  for (const g of todoGroups(patients)) for (const p of g.list) for (const it of M.redFirst(M.remainingItems(p))) out.push({ pid: p.id, key: keyOf(it) });
  return out;
}

// 今の1件（もう済んで残りから消えたものは飛ばす）
function currentItem() {
  while (T && T.i < T.queue.length) {
    const e = T.queue[T.i];
    const p = findPatient(e.pid);
    const it = p && (p.location === 'er' || p.location === 'inpatient') ? M.remainingItems(p).find((x) => keyOf(x) === e.key) : null;
    if (it) return { p, it };
    T.i++;
  }
  return null;
}

const snapOf = (p) => JSON.parse(JSON.stringify({ tasks: p.tasks || [], daily: p.daily || {}, lastICDate: p.lastICDate || null, icSnooze: p.icSnooze || null, meds: p.meds || [], devices: p.devices || [], cultures: p.cultures || [], outlook: p.outlook || null, transferStart: p.transferStart || null, dischargeAt: p.dischargeAt || null }));
function restoreSnap(p, s) { Object.assign(p, s); }

// ---- 1件ごとのボタン ----
const B = (v, label, cls = 'btn2') => `<button class="${cls}" data-act="tidyAct" data-v="${v}">${esc(label)}</button>`;
function buttonsFor(p, it) {
  const inp = p.location === 'inpatient';
  if (it.type === 'task') {
    const t = p.tasks.find((x) => x.id === it.id);
    const main = t && t.steps === 3 ? B('ordered', 'オーダー済') + B('done', '確認済', 'btn') : B('done', '済', 'btn');
    return main + (inp ? B('later', '明日へ') : '') + B('del', '削除', 'danger');
  }
  if (it.type === 'daily' && it.f === 'visit') return B('done', '済', 'btn');
  if (it.type === 'daily') {
    const none = it.f === 'xp' ? 'なし（撮らなかった）' : 'なし（採らなかった）';
    return M.dailyGet(p)[it.f] === 'yes'
      ? B('b:done', '確認済', 'btn') + B('b:none', none)
      : B('b:done', 'あり（確認済）', 'btn') + B('b:yes', 'あり（確認未）') + B('b:none', 'なし');
  }
  if (it.type === 'ic') return B('done', '今日した', 'btn') + B('later', '明日へ');
  if (it.type === 'device') return B('out', '今日抜去した', 'btn') + B('later', '明日へ（まだ入れておく）');
  if (it.type === 'culture') {
    const c = (p.cultures || []).find((x) => x.id === it.id);
    return (c && c.stage !== 'submitted' ? B('c:done', '確認済', 'btn') : '') + B('c:neg', '陰性') + B('later', '明日へ');
  }
  if (it.type === 'med') return B('end', '今日で終了', 'btn') + B('m:later', '明日へ（1日延ばす）');
  // 0.26.0〜 入力の確認。検査値の読み込みは患者のページから（ここでは「今日は入れない」だけ）
  if (it.type === 'entry' && it.f === 'discharge') return Object.entries(M.OUTLOOKS).map(([k, l]) => B(`o:${k}`, k === 'unknown' ? '退院 未定' : `退院 ${l}`)).join('') + B('t:today', '転院調整を今日始めた');
  if (it.type === 'entry' && it.f === 'lab') return B('l:skip', '今日は入れない');
  if (it.type === 'entry' && it.f === 'medfeed') return B('mf:same', '変わりなし', 'btn');
  return '';
}

// 押したボタンのとおりに変える。'done'（済・オーダー済など）／'later'／'del'、できなければ null
export async function applyTidy(p, it, v) {
  const tomorrow = addDays(ymd(), 1);
  if (it.type === 'task') {
    const t = p.tasks.find((x) => x.id === it.id);
    if (!t) return null;
    if (v === 'done' || v === 'ordered') {
      M.setState(t, v);
      if (v === 'done') {
        if (M.isIcTask(t)) p.lastICDate = ymd();
        await N.clearTaskTimer(t);
      }
      return 'done';
    }
    if (v === 'later') return M.postponeItem(p, it, tomorrow) ? 'later' : null;
    if (v === 'del') {
      await N.clearTaskTimer(t);
      p.tasks = p.tasks.filter((x) => x !== t);
      return 'del';
    }
    return null;
  }
  if (it.type === 'daily') {
    if (it.f === 'visit' && v === 'done') { M.dailySet(p, 'visit', 'done'); return 'done'; }
    if (M.DAILY_CHECKS[it.f] && v.startsWith('b:')) { M.dailySet(p, it.f, v.slice(2)); return 'done'; }
    return null;
  }
  if (it.type === 'ic') {
    if (v === 'done') { p.lastICDate = ymd(); return 'done'; }
    if (v === 'later') return M.postponeItem(p, it, tomorrow) ? 'later' : null;
    return null;
  }
  if (it.type === 'device') {
    const d = (p.devices || []).find((x) => x.id === it.id);
    if (!d) return null;
    if (v === 'out') { d.removedDate = ymd(); return 'done'; }
    if (v === 'later') return M.postponeItem(p, it, tomorrow) ? 'later' : null;
    return null;
  }
  if (it.type === 'culture') {
    const c = (p.cultures || []).find((x) => x.id === it.id);
    if (!c) return null;
    if (v === 'c:done') { K.setCultureStage(c, 'done'); return 'done'; }
    if (v === 'c:neg') { K.setCultureStage(c, 'negative'); return 'done'; }
    if (v === 'later') return M.postponeItem(p, it, tomorrow) ? 'later' : null;
    return null;
  }
  if (it.type === 'med') {
    const m = (p.meds || []).find((x) => x.id === it.id);
    if (!m) return null;
    if (v === 'end') { K.endMed(m, ymd()); return 'done'; }
    // 明日を最終日に（予定の日数を増やす。薬の「予定を延ばす」と同じ）
    if (v === 'm:later') { m.planDays = diffDays(tomorrow, m.start) + 1; return 'later'; }
    return null;
  }
  if (it.type === 'entry') {
    if (v.startsWith('o:')) { M.setOutlook(p, v.slice(2)); return 'done'; }
    if (v === 't:today') { M.setTransfer(p, ymd()); return 'done'; }
    if (v === 'l:skip') { M.entrySet(p, 'lab', 'skip'); return 'done'; }
    if (v === 'mf:same') { M.entrySet(p, 'medfeed', 'same'); return 'done'; }
    return null;
  }
  return null;
}

// ---- 終わったとき：数と、リストが全部終わった人（帰宅・入院などの次の流れ） ----
function endView() {
  const c = T.counts;
  const flows = [...T.flows].map((id) => findPatient(id)).filter((p) => p && M.progress(p));
  const parts = [['済', c.done], ['明日へ', c.later], ['削除', c.del], ['とばした', c.skip]].filter(([, n]) => n).map(([l, n]) => `${l} ${n}`).join('・');
  return `<div class="card done-card"><div class="done-title">おつかれさま！</div><div class="muted">${parts ? esc(parts) : '片付けるものはありませんでした'}</div></div>
    ${flows.length ? `<div class="card stack"><div class="muted small">リストが全部終わった人がいます。押すと次へ進めます（帰宅・入院・過去の一覧など）。</div>
      ${flows.map((p) => `<button class="btn2" data-act="tidyFlow" data-pid="${p.id}">${esc(p.code)}${p.bed ? `　${esc(p.bed)}` : ''}　${nick(p)}　›</button>`).join('')}</div>` : ''}
    <button class="btn" data-act="tidyFinish">TODO に戻る</button>
    ${T.hist.length ? '<button class="btn3" data-act="tidyBack">↶ 最後の1件に戻す</button>' : ''}`;
}

export const tidyScreen = {
  render() {
    if (!T) T = { queue: tidyQueue(), i: 0, hist: [], counts: { done: 0, later: 0, del: 0, skip: 0 }, flows: new Set() };
    const cur = currentItem();
    if (!cur) return `${header('片付ける', 'TODO')}<div class="tidy">${endView()}</div>`;
    const { p, it } = cur;
    const n = T.queue.length;
    const pct = Math.round((T.i / n) * 100);
    return `${header('片付ける', 'TODO')}
      <div class="tidy">
        <div class="tidy-top"><span class="muted">${T.i + 1} / ${n}</span>${T.hist.length ? '<button class="mini" data-act="tidyBack">↶ 1つ戻す</button>' : ''}</div>
        <div class="tidy-bar" aria-hidden="true"><span style="width:${pct}%"></span></div>
        <div class="card tidy-card st-${it.tone === 'r' ? 'r' : 'b'}">
          <div class="tidy-who"><span class="code">${esc(p.code)}</span><span class="muted">${p.bed ? `　${esc(p.bed)}` : ''}</span></div>
          <div class="tidy-name">${nick(p)}</div>
          <div class="muted small">${esc(whereText(p))}　<button class="mini" data-act="openPatient" data-id="${p.id}">患者のページ ›</button></div>
          <div class="tidy-item">${esc(it.label)}</div>
          <div class="tidy-state">${it.sub ? `<span class="muted small">${esc(it.sub)}　</span>` : ''}${chip(it.state, it.tone)}</div>
        </div>
        <div class="tidy-btns">${buttonsFor(p, it)}</div>
        <button class="btn3 tidy-skip" data-act="tidyAct" data-v="skip">とばす（あとで見る）</button>
      </div>`;
  },
  actions: {
    async tidyAct(ds) {
      const cur = currentItem();
      if (!cur) return;
      const { p, it } = cur;
      if (ds.v === 'skip') {
        T.hist.push({ i: T.i, pid: p.id, snap: null, kind: 'skip' });
        T.counts.skip++;
        T.i++;
        render();
        return;
      }
      const snap = snapOf(p);
      const kind = await applyTidy(p, it, ds.v);
      if (!kind) return;
      await savePatient(p);
      T.hist.push({ i: T.i, pid: p.id, snap, kind });
      T.counts[kind]++;
      if (M.progress(p)) T.flows.add(p.id);
      T.i++;
      render();
    },
    // 1つ戻す：前の1件に戻って、した操作も元に戻す
    async tidyBack() {
      const h = T && T.hist.pop();
      if (!h) return;
      const p = findPatient(h.pid);
      if (h.snap && p) {
        restoreSnap(p, h.snap);
        await savePatient(p);
        if (!M.progress(p)) T.flows.delete(p.id);
      }
      T.counts[h.kind] = Math.max(0, T.counts[h.kind] - 1);
      T.i = h.i;
      render();
    },
    async tidyFlow(ds) {
      const p = findPatient(ds.pid);
      if (!p) return;
      await afterChange(p);
    },
    tidyFinish() {
      T = null;
      back();
    },
  },
};

// TODO の画面の「片付ける」：いつも今の残りから始める
export const tidyActions = {
  tidyStart() {
    const q = tidyQueue();
    if (!q.length) { ui.toast('残りの TODO はありません'); return; }
    T = { queue: q, i: 0, hist: [], counts: { done: 0, later: 0, del: 0, skip: 0 }, flows: new Set() };
    go('tidy');
  },
};
