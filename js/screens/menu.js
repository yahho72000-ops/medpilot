// メニュー（アプリを開いて最初の画面）

import { esc, todayJa } from '../util.js';
import { state } from '../store.js';
import * as M from '../model.js';
import { go } from '../router.js';
import { backupDays } from '../backup.js';
import { isNeo } from './common.js';
import { icon, logo } from '../icons.js';

function counts() {
  const ps = state.patients;
  const inp = ps.filter((p) => p.location === 'inpatient');
  const fol = ps.filter((p) => p.location === 'followup');
  const today = M.today();
  const er = ps.filter((p) => p.location === 'er');
  return {
    er: er.length,
    inp: inp.length,
    erLeft: M.remainingCount(er),
    inMine: M.remainingCount(inp.filter(M.isMine)),
    inOther: M.remainingCount(inp.filter((p) => !M.isMine(p))),
    inOtherN: inp.filter((p) => !M.isMine(p)).length,
    fol: fol.length,
    past: ps.filter((p) => p.location === 'past').length,
    ic: inp.filter(M.icWarn).length,
    dev: inp.reduce((n, p) => n + M.activeDevices(p).filter(M.deviceWarn).length, 0),
    due: fol.reduce((n, p) => n + p.tasks.filter((t) => M.isOpen(t) && t.dueDate && t.dueDate <= today).length, 0),
  };
}

const standalone = () => window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;

// ---- 新しい見た目のホーム（0.13.0〜）：ロゴ → 今日の TODO（円形グラフ）→ 1行で入れる → お知らせ → メニュー ----
const RING_C = 276.46; // 2π × 44
function ringHtml(s) {
  if (!s.total) return `<div class="ring"><svg viewBox="0 0 104 104"><circle class="ring-bg" cx="52" cy="52" r="44"/></svg><div class="ring-c muted">—</div></div>`;
  const pct = Math.round((s.done / s.total) * 100);
  const fg = s.done ? `<circle class="ring-fg" cx="52" cy="52" r="44" style="stroke-dashoffset:${(RING_C * (1 - s.done / s.total)).toFixed(2)}"/>` : '';
  const center = s.done === s.total ? icon('check') : `${pct}<small style="font-size:.8rem;font-weight:700">%</small>`;
  return `<div class="ring" aria-label="完了 ${pct}%"><svg viewBox="0 0 104 104"><circle class="ring-bg" cx="52" cy="52" r="44"/>${fg}</svg><div class="ring-c">${center}</div></div>`;
}

function dashHtml() {
  const mine = state.patients.filter((p) => p.location === 'inpatient' && M.isMine(p));
  const s = M.progressSum(mine);
  const left = s.total - s.done;
  const main = !s.total
    ? `<div class="dash-num">0</div><div class="dash-empty">今日の TODO はありません</div>`
    : `<div class="dash-num">${s.done}<small>/ ${s.total} 完了</small></div><div class="dash-left ${left ? 'some' : ''}">${left ? `残り ${left}件` : 'おつかれさま！'}</div>`;
  const stat = (cls, n, label) => `<div class="dstat ${cls} ${n ? '' : 'zero'}"><b>${n}</b><span>${label}</span></div>`;
  return `<button class="dash" data-act="goInTodo">
      <div class="dash-main"><div><div class="dash-title">本日の TODO（担当の入院患者）</div>${main}</div>${ringHtml(s)}</div>
      <div class="dash-stats">${stat('r', s.over, '期限超過・警告')}${stat('a', s.wait, '結果待ち')}${stat('b', s.todo, '未実施')}</div>
    </button>`;
}

function neoHome(c, backupBox, install) {
  const s = state.meta.settings;
  const alerts = [];
  if (c.ic) alerts.push(`家族IC 7日超 ${c.ic}人`);
  if (c.dev) alerts.push(`デバイス 14日超 ${c.dev}件`);
  if (c.due) alerts.push(`フォロー期限 ${c.due}件`);
  const alertBox = alerts.length ? `<div class="nalert">${icon('alert')}<span>${esc(alerts.join(' ・ '))}</span></div>` : '';
  const quick = c.inp || c.er
    ? `<button class="qcard" data-act="goQuickLine">${icon('pen')}<span class="qcard-t"><b>1行で TODO を入れる</b><small>例：ジロー 明日 採血、3番 16時 CT</small></span><span class="qplus">${icon('plus')}</span></button>`
    : '';
  // 0.24.0〜 TODO のセット（作る・直す）。患者がいなくても出す
  const setCard = `<button class="qcard qcard-set" data-act="goTaskSets">${icon('todo')}<span class="qcard-t"><b>TODO のセット</b><small>作る・直す（今 ${(state.meta.taskSets || []).length}個）</small></span><span class="qplus">${icon('plus')}</span></button>`;
  const left = (n, people) => (people ? `<span class="${n ? 'left' : 'done'}">${n ? `残り ${n}` : 'おつかれさま！'}</span>` : '');
  const inSub = !c.inp ? '' : !c.inOtherN ? left(c.inMine, c.inp)
    : `<span class="${c.inMine ? 'left' : 'done'}">担当 ${c.inMine ? `残り ${c.inMine}` : 'おつかれさま！'}</span><span>担当外 ${c.inOther ? `残り ${c.inOther}` : 'なし'}</span>`;
  const tile = (act, cls, ic, label, num, sub = '') => `<button class="btile ${cls}" data-act="${act}">
      <span class="btile-head">${icon(ic)}<span class="btile-label">${label}</span></span>
      ${num === null ? '' : `<span class="btile-num">${num}<small>人</small></span>`}
      <span class="btile-sub">${sub}</span>
    </button>`;
  return `<div class="home-hdr">${logo({ date: todayJa() })}<button class="lockbtn" data-act="lockNow" aria-label="ロックする">${icon('lock')}</button></div>
    ${s.ring === false ? '' : dashHtml()}
    ${quick}${setCard}${alertBox}${install}
    <div class="bento">
      ${tile('goEr', 'c-er', 'ambulance', '救急外来', c.er, left(c.erLeft, c.er))}
      ${tile('goIn', 'c-in', 'bed', '入院患者', c.inp, inSub)}
      ${tile('goFollow', 'c-fol', 'clipboard', 'フォロー', c.fol, c.due ? `<span class="left">期限 ${c.due}件</span>` : '')}
      ${tile('goHandoff', 'c-ho', 'handoff', '申し送り', c.er + c.inp)}
      ${tile('goPast', 'c-past', 'history', '過去の一覧', c.past)}
      ${tile('goSettings', 'c-set', 'gear', '設定', null, '外観・PIN・通知・ひな形')}
    </div>
    ${backupBox}`;
}

export const menuScreen = {
  render() {
    const c = counts();
    if (isNeo()) {
      const bd = backupDays();
      const hasData = !state.demo && state.patients.length > 0;
      const backupBox = bd === null
        ? (hasData ? `<button class="nalert soft" data-act="goBackup">${icon('backup')}<span>まだバックアップしていません</span>${icon('chevron', 'chev')}</button>` : '')
        : bd >= 7
          ? `<button class="nalert soft" data-act="goBackup">${icon('backup')}<span>最後のバックアップ：${bd}日前</span>${icon('chevron', 'chev')}</button>`
          : `<div class="muted small center">最後のバックアップ：${bd === 0 ? '今日' : `${bd}日前`}</div>`;
      const install = standalone() ? '' : '<div class="hint">ホーム画面に追加すると、アプリとして使えます（Safari の共有ボタン →「ホーム画面に追加」）。</div>';
      return neoHome(c, backupBox, install);
    }
    const alerts = [];
    if (c.ic) alerts.push(`家族IC 7日超 ${c.ic}人`);
    if (c.dev) alerts.push(`デバイス 14日超 ${c.dev}件`);
    if (c.due) alerts.push(`フォロー期限 ${c.due}件`);
    const alertBox = alerts.length
      ? `<div class="alert"><div class="alert-title">要注意 ${c.ic + c.dev + c.due}件</div><div class="alert-text">${esc(alerts.join(' ・ '))}</div></div>`
      : '';
    // バックアップ：7日たったら（またはまだなら）赤で知らせる
    const bd = backupDays();
    const hasData = !state.demo && state.patients.length > 0;
    const backupBox = bd === null
      ? (hasData ? '<button class="alert alert-btn" data-act="goBackup"><div class="alert-title">まだバックアップしていません</div><div class="alert-text">設定 → バックアップ から書き出せます</div></button>' : '')
      : bd >= 7
        ? `<button class="alert alert-btn" data-act="goBackup"><div class="alert-title">最後のバックアップ：${bd}日前</div><div class="alert-text">設定 → バックアップ から書き出せます</div></button>`
        : `<div class="muted small">最後のバックアップ：${bd === 0 ? '今日' : `${bd}日前`}</div>`;
    const install = standalone()
      ? ''
      : '<div class="hint">ホーム画面に追加すると、アプリとして使えます（Safari の共有ボタン →「ホーム画面に追加」）。</div>';
    const tile = (act, label, num, unit, note = '', sub = '') => `<button class="tile" ${act ? `data-act="${act}"` : 'disabled'}>
        <span class="tile-label">${label}</span>
        ${num !== null ? `<span class="tile-num">${num}<span class="tile-unit">${unit}</span></span>` : `<span class="muted small">${note}</span>`}
        ${sub}
      </button>`;
    // 残りの TODO の数（全部終わったら「おつかれさま！」）
    const left = (n, people) => (people ? `<span class="tile-sub ${n ? 'left' : 'done'}">${n ? `残り ${n}` : 'おつかれさま！'}</span>` : '');
    // 入院患者：担当外の人がいれば、担当と担当外を分けて出す
    const inSub = !c.inp ? '' : !c.inOtherN ? left(c.inMine, c.inp)
      : `<span class="tile-subs"><span class="tile-sub ${c.inMine ? 'left' : 'done'}">担当 ${c.inMine ? `残り ${c.inMine}` : 'おつかれさま！'}</span><span class="tile-sub ${c.inOther ? 'left2' : 'done'}">担当外 ${c.inOther ? `残り ${c.inOther}` : 'なし'}</span></span>`;
    // 1行で入れる（救急外来か入院患者がいるときだけ）
    const quick = c.inp || c.er
      ? `<button class="ql-entry" data-act="goQuickLine"><span class="ql-entry-t">✎ 1行で TODO を入れる</span><span class="muted small">例：ジロー 明日 採血、3番 16時 CT</span></button>`
      : '';
    const setEntry = `<button class="ql-entry" data-act="goTaskSets"><span class="ql-entry-t">☰ TODO のセット</span><span class="muted small">作る・直す（今 ${(state.meta.taskSets || []).length}個）</span></button>`;
    return `<div class="brand-hdr"><div class="brand">MedPilot</div><div class="muted">${todayJa()}</div></div>
      ${quick}${setEntry}${alertBox}${install}
      <div class="tiles">
        ${tile('goEr', '救急外来', c.er, '人', '', left(c.erLeft, c.er))}
        ${tile('goIn', '入院患者', c.inp, '人', '', inSub)}
        ${tile('goFollow', 'フォロー', c.fol, '人')}
        ${tile('goHandoff', '申し送り', c.er + c.inp, '人')}
        ${tile('goPast', '過去の一覧', c.past, '人')}
        ${tile('goSettings', '設定', null, '', '色・PIN・ひな形')}
      </div>
      ${backupBox}
      <div class="center"><button class="btn2 wide-auto" data-act="lockNow">ロックする</button></div>`;
  },
  actions: {
    goEr() { go('erList'); },
    goIn() { go('inList'); },
    goInTodo() { go('todoAll'); },
    goFollow() { go('followup'); },
    goPast() { go('past'); },
    goHandoff() { go('handoff', { tab: 'er' }); },
    goSettings() { go('settings'); },
    goBackup() { go('settings'); },
    goTaskSets() { go('taskSets'); },
  },
};
