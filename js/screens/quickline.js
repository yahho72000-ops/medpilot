// 1行で入れる（0.11.0〜）：書いた文から、入院患者それぞれに TODO を入れる
// 0.17.0〜 救急外来の人も（あだ名かブース番号）。時刻も書ける（その時刻に通知）
// 書いた文はこの画面の間だけ覚えておく（保存しない）

import { esc, md, mdw, dayKey, $ } from '../util.js';
import { state, findPatient } from '../store.js';
import * as M from '../model.js';
import { back, render } from '../router.js';
import { header } from './common.js';
import * as ui from '../ui.js';
import { parseQuickLine, setKey } from '../quickline.js';
import { applyPlans, taskSets } from '../actions.js';

const draft = () => state.quickDraft || (state.quickDraft = { text: '', picks: {}, steps: {} });
// 入れられる人：救急外来 → 入院患者
const targets = () => [...M.sortEr(state.patients.filter((p) => p.location === 'er')), ...M.sortInpatients(state.patients.filter((p) => p.location === 'inpatient'), state.meta.settings.inpatientSort || 'days')];
const boothOf = (p) => (p.location === 'er' ? p.room || M.parseBed(p.bed).room || '' : '');
const stepsMemo = () => (state.meta.history && state.meta.history.taskSteps) || {};
const nk = (s) => String(s || '').normalize('NFKC').trim();

// 読んだ結果 → 患者ごとの足すもの・見つからない人・注意
function buildPlan() {
  const d = draft();
  const key = dayKey();
  const sets = taskSets();
  const now = Date.now();
  const people = targets().map((p) => ({ id: p.id, nickname: p.nickname, booth: boothOf(p) }));
  const { entries, notes } = parseQuickLine(d.text, { patients: people, sets, key, picks: d.picks });
  const byP = new Map();
  const missing = new Map();
  for (const e of entries) {
    const p = e.pids.length === 1 ? findPatient(e.pids[0]) : null;
    if (!p || (p.location !== 'inpatient' && p.location !== 'er')) {
      if (!missing.has(e.nameKey)) missing.set(e.nameKey, { name: e.name, key: e.nameKey, many: e.pids.length > 1, cands: e.pids, what: [] });
      missing.get(e.nameKey).what.push(e.label);
      continue;
    }
    if (!byP.has(p.id)) byP.set(p.id, { p, items: [] });
    // セットは、その人の場所（救急外来・入院）のものだけ。ほかの場所のセットの名前は、ふつうのタスクとして入れる
    const where = M.whereOf(p);
    const set = e.setKey ? sets.find((x) => setKey(x.name) === e.setKey && M.setWhere(x) === where) : null;
    if (set) {
      for (const it of M.expandSet(set, e.dates, key)) byP.get(p.id).items.push({ ...it, setName: set.name });
    } else {
      const over = d.steps[nk(e.label)];
      const blood = e.blood && p.location === 'inpatient';
      byP.get(p.id).items.push({ label: e.label, steps: over || M.defaultSteps(e.label, stepsMemo()), dates: e.dates, blood, time: e.time || null });
    }
  }
  // 同じものがもうあるか（入れる前に、写しで試す）
  for (const g of byP.values()) {
    const copy = JSON.parse(JSON.stringify(g.p));
    for (const it of g.items) {
      it.dup = M.addPlanItems(copy, [it], key, now).added === 0;
      if (it.time) it.ats = (it.dates || [null]).map((dd) => M.timeAt(it.time, dd, now));
    }
  }
  return { pairs: [...byP.values()], missing: [...missing.values()], notes };
}

// いつ：時刻つきは「16:00」「明日 9:00」、過ぎた時刻は「（過ぎています）」
function whenText(it) {
  if (it.time && it.ats) {
    const now = Date.now();
    return it.ats.filter(Boolean).map((at) => `${M.timeText(at, now)}${at <= now ? '（過ぎています）' : ''}`).join('・');
  }
  const dates = it.dates;
  return !dates ? '今日' : dates.length === 1 ? mdw(dates[0]) : dates.map(md).join('・');
}

function previewHtml(plan) {
  if (!draft().text.trim()) return '';
  const cards = plan.pairs.map(({ p, items }) => `<div class="card ql-card">
      <div class="ql-who"><span class="code">${esc(p.code)}</span>${p.bed ? `　${esc(p.bed)}` : ''}　<b>${esc(p.nickname)}</b></div>
      ${items.map((it) => `<div class="ql-item ${it.dup ? 'dup' : ''}">
        <span class="ql-label">${esc(it.label)}${it.setName ? `<span class="muted tiny">（${esc(it.setName)}）</span>` : ''}</span>
        <span class="ql-when">${esc(whenText(it))}</span>
        ${it.dup ? '<span class="muted tiny">同じものがあるので入れません</span>'
          : it.blood ? '<span class="muted tiny">今日の採血の予定</span>'
          : it.setName ? `<span class="muted tiny">${it.steps === 3 ? 'オーダー → 確認' : '未 → 済'}</span>`
          : `<button class="mini" data-act="qlSteps" data-k="${esc(nk(it.label))}" data-n="${it.steps === 3 ? 2 : 3}">${it.steps === 3 ? 'オーダー → 確認' : '未 → 済'}</button>`}
      </div>`).join('')}
    </div>`).join('');
  const miss = plan.missing.map((m) => `<div class="card ql-card bad">
      <div class="row-between"><span>「${esc(m.name)}」：${m.many ? '同じあだ名の人が何人かいます' : '見つかりません'}</span><button class="mini" data-act="qlPick" data-k="${esc(m.key)}">人を選ぶ</button></div>
      <div class="muted small">${esc(m.what.join('・'))}</div>
    </div>`).join('');
  const notes = plan.notes.map((n) => `<div class="warn-a small">${esc(n)}</div>`).join('');
  const none = !cards && !miss ? '<div class="muted small">まだ読み取れていません。下の書き方を見てください。</div>' : '';
  return `${cards}${miss}${notes}${none}${plan.missing.length && cards ? '<div class="muted small">見つからない人の分は入りません（「人を選ぶ」で選べます）。</div>' : ''}`;
}

const countOf = (plan) => plan.pairs.reduce((n, g) => n + g.items.filter((it) => !it.dup).length, 0);

function refresh() {
  const plan = buildPlan();
  const out = $('#ql-out');
  if (out) out.innerHTML = previewHtml(plan);
  const go = $('#ql-go');
  if (go) {
    const n = countOf(plan);
    go.textContent = n ? `全部入れる（${n}件）` : '全部入れる';
    go.disabled = !n;
  }
}

const RULES = `<div class="card ql-rules small">
  <div class="bold">書き方</div>
  <div><b>1.</b> あだ名 → 日付 → タスク。日付がなければ今日<br><code>ジロー 明日 採血</code>　<code>ジロー 採血 明日</code> も読めます<br>救急外来の人はブース番号でも：<code>3番 CT</code>　<code>ブース3 CT</code></div>
  <div><b>2.</b> 次の人へは「、」。あだ名を書くだけでも次の人へ<br><code>ジロー 明日 採血、マツ CT</code><br><code>ジロー明日採血マツCT</code>（音声入力で「、」がなくても）<br>同じ人で日を変える：<code>ジロー 明日 採血、あさって Xp</code><br><span class="muted">日付は次の人に引き継ぎません（上の例のマツの CT は今日）</span></div>
  <div><b>3.</b> 「と」「・」でつなぐ<br>何人にも：<code>ジローとマツ 明日 採血</code>　<code>ジロー・マツ 採血</code><br>何個も：<code>ジロー 採血とXp</code>（スペースでは分けません）<br>何日も：<code>ジロー 12/3と12/5 採血</code></div>
  <div class="bold">日付の言葉</div>
  <div>今日・明日・あさって・しあさって・3日後・1週間後・月曜（次の月曜。今日は入りません）・来週の月曜・12/3・12月3日</div>
  <div>何日も：<code>明日から3日</code>（明日・あさって・しあさって）　<code>月水金</code>　<code>12/3〜12/5</code>　<code>12/3と12/5</code></div>
  <div class="bold">時刻（その時刻に通知）</div>
  <div><code>ジロー 16時 血ガス</code>　<code>3番 30分後 再評価</code>　<code>マツ 明日 9時 CT</code><br>16時・16時半・16:30・午後4時・夜9時・30分後・2時間後。日付がなければ近いほうのその時刻（夜中の「2時」は今夜）</div>
  <div>セット：<code>ジロー 入院2日目</code>　<code>3番 胸痛</code>（セットの名前を書く。「（見本）」は書かなくても）</div>
  <div class="muted">「採血」「血液検査」は、入院患者ではその日の「今日の採血 あり」になります（時刻を付けたらタスク）。あだ名はタスクの名前に入らないので、通知に出るのは識別番号とタスク名だけです。</div>
</div>`;

export const quickLineScreen = {
  render() {
    const d = draft();
    if (!targets().length) return `${header('1行で入れる', 'メニュー')}<div class="muted">救急外来・入院患者に患者がいません。</div>`;
    return `${header('1行で入れる', 'メニュー')}
      <div class="muted small">救急外来と入院患者に TODO を入れます。あだ名（救急外来はブース番号でも）から患者を探します。キーボードのマイク（音声入力）でも入れられます。</div>
      <textarea id="ql-text" class="ql-text" rows="3" placeholder="例：ジロー 明日 採血、3番 16時 CT" autocomplete="off" autocapitalize="off" spellcheck="false">${esc(d.text)}</textarea>
      <div id="ql-out" class="stack"></div>
      ${RULES}
      <div class="bottom-space"></div>
      <div class="fixed-bottom grid2 two-btn"><button class="btn2 solid" data-act="qlClear">消す</button><button class="btn" id="ql-go" data-act="qlApply" disabled>全部入れる</button></div>`;
  },
  mount() {
    const ta = $('#ql-text');
    if (!ta) return;
    let timer = null;
    ta.addEventListener('input', () => {
      draft().text = ta.value;
      clearTimeout(timer);
      timer = setTimeout(refresh, 150);
    });
    refresh();
    if (!draft().text) setTimeout(() => ta.focus(), 50);
  },
  actions: {
    qlSteps(ds) {
      draft().steps[ds.k] = Number(ds.n);
      refresh();
    },
    async qlPick(ds) {
      const plan = buildPlan();
      const m = plan.missing.find((x) => x.key === ds.k);
      const cands = m && m.many ? m.cands.map(findPatient).filter(Boolean) : targets();
      const v = await ui.choose(`「${m ? m.name : ''}」はだれ？`, m ? esc(m.what.join('・')) : '', cands.map((p) => ({ v: p.id, label: `${p.code}　${p.bed || ''}　${p.nickname || 'あだ名なし'}`, tone: 'btn2' })));
      if (!v) return;
      draft().picks[ds.k] = v;
      refresh();
    },
    qlClear() {
      state.quickDraft = null;
      render();
    },
    async qlApply() {
      const plan = buildPlan();
      const pairs = plan.pairs.map(({ p, items }) => ({ p, items: items.filter((it) => !it.dup) })).filter((g) => g.items.length);
      if (!pairs.length) return ui.toast('入れるものがありません');
      const left = plan.missing.length;
      state.quickDraft = null;
      back();
      await applyPlans(pairs, (x) => `${x.people}人に入れました${left ? `（見つからない人の分 ${left}人は入れていません）` : ''}`);
    },
  },
};
