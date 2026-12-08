// 入院患者：一覧・患者ページ

import { esc, md, mdw, ymd, dayKey } from '../util.js';
import { state, findPatient, savePatient, saveMeta } from '../store.js';
import * as M from '../model.js';
import { go, render, current } from '../router.js';
import { header, chip, demo, codeText, patientCard, taskRow, taskChip, labGrid, devicesBlock, sec, emptyState, missingChip, nick, pageTabs, profileCard, miniHead, mineChip, checkBtn, isNeo, whoHtml, whoName, progHtml } from './common.js';
import { icon } from '../icons.js';
import { o2Block } from '../oxygenUI.js';
import * as ui from '../ui.js';
import { medsBlock, culturesBlock, clinicalTodayRows, cultureChip } from '../clinical.js';
import { nutritionBlock, memoRow } from '../nutriUI.js';
import { summaryBlock, summaryButton } from './summary.js';
import { listTabs, todoView, viewActionsFor, initialView, dayToggle, tomorrowView } from './todo.js';
import { canMakeSet } from '../actions.js';

function rowChips(p) {
  const out = [];
  const d = M.dailyGet(p);
  if (d.visit === 'todo' && M.isMine(p)) out.push(chip('回診 未', 'b'));
  for (const f of M.CHECK_FIELDS) if (M.bloodOpen(d[f])) out.push(chip(M.DAILY_CHECKS[f].table[d[f]].short, M.DAILY_CHECKS[f].table[d[f]].tone));
  const open = M.openTasks(p);
  const admitOpen = open.filter((t) => t.group === 'admit').length;
  if (admitOpen) out.push(chip(`入院手続き 残り${admitOpen}`, 'b'));
  for (const t of open.filter((x) => x.group !== 'admit')) out.push(taskChip(t));
  if (M.icWarn(p)) out.push(chip(`家族IC ${M.icDays(p)}日前`, 'r', 'bold'));
  for (const dv of M.activeDevices(p).filter(M.deviceWarn)) out.push(chip(`${dv.type} ${M.deviceDay(dv)}日目`, 'r', 'bold'));
  out.push(cultureChip(p));
  if (p.transferStart) out.push(chip(`転院調整中（${md(p.transferStart)}〜）`, 'g'));
  return out.join('');
}

// ページを切り替える（右から／左から少し動かす）。動いたら true（1枚目で右スワイプなら false → 前の画面へ）
export function setPage(n) {
  const cur = current();
  const was = Number(cur.params.page) === 2 ? 2 : 1;
  if (was === n) return false;
  cur.params.page = n;
  render();
  const el = document.querySelector('.ppage');
  if (el) el.classList.add(n > was ? 'from-right' : 'from-left');
  return true;
}

// ---- 新しい見た目の患者カード（0.13.0〜）：左に色の帯、右上に「残り」、標準・コンパクト・詳細 ----
const SORT_SHORT = { days: '入院日数', tasks: 'タスク数', bed: 'ベッド', manual: '手で並べる' };
function codeMark(p) {
  if (p.codeStatus === 'dnar' || p.codeStatus === 'partial') return chip(M.CODE_STATUS[p.codeStatus], 'o', 'bold');
  if (!p.codeStatus || p.codeStatus === 'unknown') return chip('CODE 未確認', 'a');
  return '<span class="tiny">CODE Full</span>';
}
function ptCard(p, move) {
  const style = ['std', 'compact', 'detail'].includes(state.meta.settings.cardStyle) ? state.meta.settings.cardStyle : 'std';
  const st = M.statusOf(p);
  const pr = M.todayProgress(p);
  const leftMark = pr.left ? `<span class="pt-left"><b>${pr.left}</b><small>残り</small></span>`
    : st === 'ok' ? `<span class="pt-left">${icon('check')}</span>` : '';
  const tags = `${M.isMine(p) ? '' : mineChip(p)}${p.ending ? `<span class="tag">${esc(M.endingLabel(p))}</span>` : ''}${missingChip(p)}`;
  const who = [M.ageLabel(p.ageBand), M.SEX[p.sex]].filter(Boolean).join(' ');
  const main = M.mainProblem(p);
  const chips = rowChips(p);
  if (style === 'compact') {
    return `<div class="ptwrap"><button class="ptcard compact st-${st}" data-act="openPatient" data-id="${p.id}">
        <span class="pt-top"><span class="pt-code">${esc(p.code)}</span>${p.bed ? `<span class="bedtag">${esc(p.bed)}</span>` : ''}<span class="pt-name">${nick(p)}</span>${tags}${leftMark}</span>
        ${chips ? `<span class="pt-chips">${chips}</span>` : ''}
      </button>${move}</div>`;
  }
  const prog = style === 'detail' && pr.total
    ? `<span class="pt-prog"><span>TODO <b>${pr.done}/${pr.total}</b> 完了</span><span class="pbar"><i style="width:${Math.round((pr.done / pr.total) * 100)}%"></i></span>${pr.wait ? `<span>結果待ち <b>${pr.wait}</b></span>` : ''}<span>回診 <b>${M.dailyGet(p).visit === 'done' ? '済' : M.isMine(p) ? '未' : '—'}</b></span></span>`
    : '';
  return `<div class="ptwrap"><button class="ptcard st-${st}" data-act="openPatient" data-id="${p.id}">
      <span class="pt-top"><span class="pt-code">${esc(p.code)}</span>${p.bed ? `<span class="bedtag">${esc(p.bed)}</span>` : ''}<span class="pt-day">入院${M.hospitalDay(p)}日目</span>${leftMark}</span>
      <span class="pt-mid"><span class="pt-name">${nick(p)}</span>${tags}</span>
      <span class="pt-sub">${who ? `<span>${esc(who)}</span>` : ''}${main ? `<span class="main">${esc(main)}</span>` : ''}${codeMark(p)}</span>
      ${chips ? `<span class="pt-chips">${chips}</span>` : ''}
      ${prog}
    </button>${move}</div>`;
}

// ---- 一覧 ----
const IN_VIEWS = ['list', 'todo', 'other'];
const FILTERS = { all: '全員', mine: '担当', other: '担当外' };
const allInpatients = () => state.patients.filter((p) => p.location === 'inpatient');
const byFilter = (list, f) => (f === 'mine' ? list.filter(M.isMine) : f === 'other' ? list.filter((p) => !M.isMine(p)) : list);

export const inListScreen = {
  render(params = {}) {
    const mode = state.meta.settings.inpatientSort || 'days';
    const filter = FILTERS[state.meta.settings.inFilter] ? state.meta.settings.inFilter : 'all';
    const all = allInpatients();
    const mine = all.filter(M.isMine);
    const others = all.filter((p) => !M.isMine(p));
    const list = M.sortInpatients(byFilter(all, filter), mode);
    const sorts = Object.entries(M.IN_SORTS)
      .map(([k, l]) => `<button class="pill ${k === mode ? 'on' : ''}" data-act="inSort" data-v="${k}">${l}</button>`)
      .join('');
    const counts = { all: all.length, mine: mine.length, other: others.length };
    const filters = `<div class="seg filt">${Object.entries(FILTERS).map(([k, l]) => `<button class="${k === filter ? 'on' : ''}" data-act="inFilter" data-v="${k}">${l} ${counts[k]}</button>`).join('')}</div>`;
    const neo = isNeo();
    const rows = list
      .map((p, i) => {
        const tag = (p.ending ? `<span class="tag">${esc(M.endingLabel(p))}</span>` : '') + (M.isMine(p) ? '' : mineChip(p));
        const move = mode === 'manual'
          ? `<div class="move"><button class="mini" data-act="moveUp" data-pid="${p.id}" ${i === 0 ? 'disabled' : ''} aria-label="上へ">▲</button><button class="mini" data-act="moveDown" data-pid="${p.id}" ${i === list.length - 1 ? 'disabled' : ''} aria-label="下へ">▼</button></div>`
          : '';
        if (neo) return ptCard(p, move);
        return `<div class="lrow-wrap"><button class="lrow" data-act="openPatient" data-id="${p.id}">
            <div class="row-between"><div class="nameline">${whoHtml(p)}</div><div class="muted small">入院${M.hospitalDay(p)}日目</div></div>
            <div class="row-gap wrap">${missingChip(p)}${tag}<span class="muted small">${esc([demo(p), codeText(p)].filter(Boolean).join(' ・ '))}</span></div>
            <div class="chips-row">${rowChips(p)}</div>
          </button>${move}</div>`;
      })
      .join('');
    const view = all.length ? initialView('inList', params, IN_VIEWS) : 'list';
    const sub = (p) => `入院${M.hospitalDay(p)}日目`;
    const tabs = [['list', '患者'], ['todo', `担当TODO ${M.remainingCount(mine)}`], ['other', `担当外TODO ${M.remainingCount(others)}`]];
    let body;
    // 担当TODO・担当外TODO の上に「今日｜明日」（0.12.0〜）。開き直すといつも今日
    const day = params.day === 'tomorrow' ? 'tomorrow' : 'today';
    if (view === 'todo' || view === 'other') {
      const who = M.sortInpatients(view === 'todo' ? mine : others, mode);
      const toggle = dayToggle(day, M.tomorrowCount(who));
      if (day === 'tomorrow') body = `${toggle}${tomorrowView(who, sub)}`;
      else if (view === 'todo') body = `${toggle}${todoView(who, sub, { doneText: '担当の残りの TODO はありません。', postpone: 'mine', allDone: 'mine' })}`;
      else body = `${toggle}${todoView(who, sub, { doneText: '担当外の残りの TODO はありません。', note: '担当外の人の回診は、ここには出しません（患者ページでは押せます）', postpone: 'other', allDone: 'other' })}`;
    } else if (neo) {
      // 操作の欄（絞り込み・並べ方・まとめての操作）と患者カードを分ける
      body = `${all.length ? `<div class="ctrl">
          <div class="ctrl-row">${filters}<button class="sortbtn" data-act="inSortPick" aria-label="並べ方">${icon('sort')}<span>${esc(SORT_SHORT[mode] || '')}</span></button></div>
          <div class="grid3 bulk-btns"><button class="btn3" data-act="pickMine">${icon('users')}担当を選ぶ</button><button class="btn3" data-act="bulkTodo" data-where="in">${icon('listPlus')}まとめてTODO</button><button class="btn3" data-act="bulkVisit">${icon('checks')}回診まとめて済</button></div>
        </div>` : ''}
        <div class="ptlist">${rows || emptyState(all.length ? `${FILTERS[filter]}の患者はいません` : '入院患者はいません')}</div>`;
    } else body = `${all.length ? `${filters}<div class="grid3 bulk-btns"><button class="btn3" data-act="pickMine">担当を選ぶ</button><button class="btn3" data-act="bulkTodo" data-where="in">まとめてTODO</button><button class="btn3" data-act="bulkVisit">回診まとめて済</button></div>` : ''}<div class="chips-row">${sorts}</div>
      <div class="lrows">${rows || emptyState(all.length ? `${FILTERS[filter]}の患者はいません` : '入院患者はいません')}</div>`;
    // 0.20.0〜 登録は右上の小さな「＋ 登録」に（下にいつも重なっていた大きなボタンをやめて、患者が多く見えるように）
    // 患者がまだいないときだけ、まん中に大きなボタンを出す
    const addBtn = '<button class="mini hdr-add" data-act="goRegister" data-to="in" aria-label="入院患者を登録・読み込む">＋ 登録</button>';
    return `${header(`入院患者　${all.length}人`, 'メニュー', addBtn)}
      ${all.length ? listTabs(view, tabs) : ''}
      <div class="ppage">${body}</div>
      ${all.length ? '' : '<button class="btn" data-act="goRegister" data-to="in">＋ 入院患者を登録・読み込む</button>'}`;
  },
  actions: {
    ...viewActionsFor(IN_VIEWS),
    todoDay(ds) {
      current().params.day = ds.v === 'tomorrow' ? 'tomorrow' : 'today';
      render();
    },
    // 並べ方を選ぶ（新しい見た目では1つのボタンに畳んである）
    async inSortPick() {
      const mode = state.meta.settings.inpatientSort || 'days';
      const v = await ui.choose('並べ方', '', Object.entries(M.IN_SORTS).map(([k, l]) => ({ v: k, label: `${k === mode ? '✓ ' : ''}${l}`, tone: k === mode ? 'btn' : 'btn2' })));
      if (!v || v === mode) return;
      await inListScreen.actions.inSort({ v });
    },
    async inFilter(ds) {
      state.meta.settings.inFilter = ds.v;
      await saveMeta('settings');
      render();
    },
    // 担当をまとめて直す：全員のチェックボックス（チェック＝担当）
    async pickMine() {
      const list = M.sortInpatients(allInpatients(), state.meta.settings.inpatientSort || 'days');
      const rows = list.map((p) => `<label class="ck-row"><input type="checkbox" data-mine-id="${p.id}" ${M.isMine(p) ? 'checked' : ''}><span class="ck-body"><span>${whoHtml(p)}</span><span class="muted small">${esc([demo(p), `入院${M.hospitalDay(p)}日目`].filter(Boolean).join(' ・ '))}</span></span></label>`).join('');
      const picked = await ui.custom(`<div class="sheet-title">担当を選ぶ</div>
        <div class="muted small">チェックが付いている人が担当、外した人が担当外です。</div>
        <div class="ck-list mine-list">${rows}</div>
        <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="pickMineOk">決める</button></div>`);
      if (!picked) return;
      const before = list.map((p) => [p, M.isMine(p)]);
      let n = 0;
      for (const [p, was] of before) {
        const now = picked.has(p.id);
        if (now === was) continue;
        p.mine = now;
        await savePatient(p);
        n++;
      }
      render();
      if (!n) return ui.toast('変わったところはありません');
      const mineN = list.filter(M.isMine).length;
      ui.toast(`担当 ${mineN}人・担当外 ${list.length - mineN}人にしました`, async () => {
        for (const [p, was] of before) if (M.isMine(p) !== was) { p.mine = was; await savePatient(p); }
        render();
      });
    },
    pickMineOk() {
      ui.resolveSheet(new Set([...document.querySelectorAll('input[data-mine-id]')].filter((x) => x.checked).map((x) => x.dataset.mineId)));
    },
    async inSort(ds) {
      if (ds.v === 'manual') {
        // 今の並びを手動の並びの出発点にする
        const cur = M.sortInpatients(state.patients.filter((p) => p.location === 'inpatient'), state.meta.settings.inpatientSort);
        let i = 0;
        for (const p of cur) { p.manualOrder = i++; await savePatient(p); }
      }
      state.meta.settings.inpatientSort = ds.v;
      await saveMeta('settings');
      render();
    },
    async moveUp(ds) { await move(ds.pid, -1); },
    async moveDown(ds) { await move(ds.pid, 1); },
    async goRegister(ds) {
      const opts = [
        { v: 'plain', label: 'ふつうに登録', tone: 'btn' },
        { v: 'summary', label: 'まとめカルテから登録（1人）', tone: 'btn2' },
        { v: 'multiNew', label: 'まとめカルテから何人も登録', tone: 'btn2' },
      ];
      if (allInpatients().length) opts.push({ v: 'multiUpdate', label: 'まとめカルテで何人も更新（今いる患者）', tone: 'btn2' });
      const v = await ui.choose('入院患者を登録・読み込む', '', opts);
      if (v === 'plain') go('register', { to: ds.to });
      if (v === 'summary') {
        if (state.summaryDraft && state.summaryDraft.key !== 'new') state.summaryDraft = null;
        go('summaryImport', { id: '' });
      }
      if (v === 'multiNew' || v === 'multiUpdate') {
        // 前の読み込みの続きでなければ、残っている下書きは消す
        if (!state.summaryDraft || state.summaryDraft.key !== v) { state.summaryDraft = null; state.bulkDraft = null; }
        go('summaryImport', { id: '', mode: v });
      }
    },
  },
};

// 手で並べる：見えている並び（絞り込みの中）で、となりと入れ替える
async function move(pid, dir) {
  const full = M.sortInpatients(allInpatients(), 'manual');
  for (let k = 0; k < full.length; k++) {
    if (full[k].manualOrder !== k) { full[k].manualOrder = k; await savePatient(full[k]); }
  }
  const list = byFilter(full, state.meta.settings.inFilter || 'all');
  const i = list.findIndex((p) => p.id === pid);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  const a = list[i];
  const b = list[j];
  [a.manualOrder, b.manualOrder] = [b.manualOrder, a.manualOrder];
  await savePatient(a);
  await savePatient(b);
  render();
}

// ---- 患者ページ ----
// 2枚目：病棟の流れ（古い順。タップで直せる）
function wardBlock(p) {
  const ps = M.wardPeriods(p);
  if (!ps.length) return '<div class="muted small">病棟が入っていません（上の「編集」から入れられます）</div>';
  return ps.map((x, i) => `<div class="kv" data-act="tapWardPeriod" data-pid="${p.id}" data-i="${i}"><span>${x.to ? esc(x.ward) : `<b>${esc(p.bed || x.ward)}</b>`}</span><span class="${x.to ? 'muted' : ''}">${md(x.from)}〜${x.to ? md(x.to) : '（今）'}</span></div>`).join('');
}

// 家族IC の行（0.25.0〜 TODO のページの「家族IC・デバイス」に。前は詳細の「家族IC・退院・転院」）
function icRow(p, icText) {
  const snooze = M.icOver(p) && M.icSnoozeUntil(p) ? `（${md(M.icSnoozeUntil(p))}まで延長）` : '';
  return `<div class="kv kv-ic"><span>家族IC</span><span>${M.icWarn(p) ? chip(icText, 'r', 'bold') : `<span class="muted">${esc(icText)}${snooze}</span>`}<span class="ic-btns">${M.icOver(p) ? `<button class="mini" data-act="icSnooze" data-pid="${p.id}">延ばす</button>` : ''}<button class="mini" data-act="icPast" data-pid="${p.id}">前の日にした</button><button class="mini" data-act="icToday" data-pid="${p.id}">今日した</button></span></span></div>`;
}
// 退院見込み・転院調整（詳細の「退院・転院」。いつも出す）
function dischargeRows(p) {
  return `<div class="kv" data-act="setOutlook" data-pid="${p.id}"><span>退院見込み</span><span class="muted">${esc(M.OUTLOOKS[p.outlook] || '未設定')} ›</span></div>
    <div class="kv" data-act="setTransfer" data-pid="${p.id}"><span>転院調整</span><span class="muted">${p.transferStart ? `開始 ${mdw(p.transferStart)}` : 'まだ'} ›</span></div>`;
}

// 回診・今日の採血の行。0.19.0〜 済んだ行（fin）は薄くして下へ回すので、まだの行と分けて返す。「未」の印は出さない
// 0.20.0〜 今日の Xp も（Xp のタスクが今日あるときは出さない。そのタスクで見るので）
function dailyRows(p) {
  const d = M.dailyGet(p);
  const visitFin = d.visit === 'done';
  const rows = [
    [visitFin, `<div class="trow${visitFin ? ' fin' : ''}" data-act="tapDaily" data-f="visit" data-pid="${p.id}">${checkBtn(p, 'visit', '', visitFin ? 'on' : '')}<div class="tlabel">回診</div><div class="tstate">${visitFin ? chip('済', 'ok') : ''}</div></div>`],
  ];
  for (const f of M.CHECK_FIELDS) {
    const c = M.DAILY_CHECKS[f];
    const v = d[f];
    if (!c.table[v]) continue;
    const fin = v === 'done' || v === 'none';
    const look = v === 'done' ? 'on' : v === 'yes' || v === 'order' ? 'mid' : v === 'none' ? 'none' : '';
    rows.push([fin, `<div class="trow${fin ? ' fin' : ''}" data-act="tapDaily" data-f="${f}" data-pid="${p.id}">${checkBtn(p, f, '', look)}<div class="tlabel">${c.label}</div><div class="tstate">${chip(c.table[v].text, c.table[v].tone)}</div></div>`]);
  }
  return { open: rows.filter(([fin]) => !fin).map(([, h]) => h), fin: rows.filter(([fin]) => fin).map(([, h]) => h), count: rows.length };
}
const rowCount = (html) => (html.match(/class="trow/g) || []).length;

// 0.26.0〜 入力の確認の行（退院・転院／検査値を入れる／薬・栄養）。退院・転院は済でも、いつも見込みを出す
export function entryRows(p) {
  const rows = M.entryChecks(p).map((e) => {
    const look = e.open ? '' : e.tone === 'ok' ? 'on' : 'none';
    const sub = e.open && e.sub ? `<span class="muted small">　${esc(e.sub)}</span>` : '';
    const st = e.open && e.state === '未' ? '' : chip(e.state, e.f === 'discharge' && !e.open ? 'ok' : e.tone);
    return [!e.open, `<div class="trow${e.open ? '' : ' fin'}${e.f === 'discharge' && !e.open ? ' keep' : ''}" data-act="tapEntry" data-f="${e.f}" data-pid="${p.id}">${checkBtn(p, e.f, '', look)}<div class="tlabel">${esc(e.label)}${sub}</div><div class="tstate">${st}</div></div>`];
  });
  return { open: rows.filter(([fin]) => !fin).map(([, h]) => h), fin: rows.filter(([fin]) => fin).map(([, h]) => h), count: rows.length };
}

export const inPatientScreen = {
  render(params) {
    const { id } = params;
    const p = findPatient(id);
    if (!p || p.location !== 'inpatient') return `${header('患者', '入院患者')}${emptyState('この患者は入院患者にいません')}`;
    const todayKey = dayKey();
    // 済んだものは、入院後に追加したタスクだけ「今日」の間は見えるようにする
    const doneToday = (t) => !M.isOpen(t) && t.group === 'inpatient' && t.doneAt && dayKey(new Date(t.doneAt)) === todayKey;
    const listGroup = p.ending && (M.IN_ENDINGS[p.ending.type] || {}).list;
    const todayTasks = p.tasks.filter((t) => t.group !== listGroup && t.group !== 'admit' && ((M.isOpen(t) && M.isDueNow(t)) || doneToday(t)));
    const plans = M.planGroups(p, (t) => t.group !== listGroup && t.group !== 'admit');
    const listTasks = listGroup ? p.tasks.filter((t) => t.group === listGroup) : [];
    // 入院の手続き：まだ残っている間だけ表示する
    const admitTasks = p.tasks.filter((t) => t.group === 'admit');
    const admitOpen = admitTasks.filter(M.isOpen).length;
    const icd = M.icDays(p);
    const icText = p.lastICDate ? `前回 ${mdw(p.lastICDate)}（${icd}日前）` : `まだ（入院から${icd}日）`;
    const problems = (p.problems || [])
      .map((x, i) => `<div class="prob" data-act="lpProblem" data-pid="${p.id}" data-i="${i}">#${i + 1}　${esc(x)}</div>`)
      .join('');
    const notes = (p.notes || [])
      .slice()
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.at - a.at))
      .map((n) => `<div class="note" data-act="lpNote" data-pid="${p.id}" data-nid="${n.id}"><span class="muted note-date">${md(n.date)}</span><span class="note-text">${esc(n.text)}</span></div>`)
      .join('');
    const endingBox = p.ending
      ? `<div class="card ending"><div class="row-between"><div><span class="tag">${esc(M.endingLabel(p))}</span><span class="muted small">　${md(p.ending.at)}</span></div><button class="mini" data-act="cancelEnding" data-pid="${p.id}">取り消す</button></div>${M.canLeaveList(p) ? `<button class="btn2" data-act="leaveList" data-pid="${p.id}">一覧から外す（残りはフォローへ）</button>` : ''}</div>`
      : '';
    const page = Number(params.page) === 2 ? 2 : 1;
    if (page === 1) {
      // 0.19.0〜 まだのものを上、済・なしは薄くして下へ。見出しの右に「残り 3／6」
      const daily = dailyRows(p);
      const entry = entryRows(p);
      const clin = clinicalTodayRows(p);
      const rows = (list) => M.openFirst(list).map((t) => taskRow(p, t)).join('');
      const todayOpen = daily.open.length + entry.open.length + rowCount(clin) + todayTasks.filter(M.isOpen).length;
      const todayAll = daily.count + entry.count + rowCount(clin) + todayTasks.length;
      return `${header(whoName(p), '入院患者')}
      ${pageTabs(1)}
      <div class="ppage">
      ${profileCard(p)}
      ${memoRow(p)}
      ${endingBox}
      ${listTasks.length ? `${sec(M.GROUP_TITLES[listGroup], progHtml(listTasks.filter(M.isOpen).length, listTasks.length))}<div class="tlist">${rows(listTasks)}</div>` : ''}
      ${admitOpen ? `${sec('入院の手続き', progHtml(admitOpen, admitTasks.length))}<div class="tlist">${rows(admitTasks)}</div>` : ''}
      ${sec('今日のタスク（朝6時にリセット）', progHtml(todayOpen, todayAll))}
      <div class="tlist">${daily.open.join('')}${entry.open.join('')}${clin}${rows(todayTasks.filter(M.isOpen))}${daily.fin.join('')}${rows(todayTasks.filter((t) => !M.isOpen(t)))}${entry.fin.join('')}</div>
      ${plans.length ? `<div class="future">${plans.map((g) => `<div class="frow" data-act="tapPlanGroup" data-lp="lpPlan" data-pid="${p.id}" data-k="${esc(g.key)}" ${g.blood ? 'data-blood="1"' : ''}>予定　${esc(g.label)}　${g.dates.map((d) => (g.dates.length === 1 ? mdw(d) : md(d))).join('・')}</div>`).join('')}</div>` : ''}
      <button class="btn2" data-act="addTask" data-pid="${p.id}">＋ タスク</button>
      ${canMakeSet(p) ? `<div class="right-row"><button class="mini" data-act="makeSet" data-pid="${p.id}">今のタスクをセットにする</button></div>` : ''}
      ${sec('家族IC・デバイス', `<button class="mini" data-act="addDevice" data-pid="${p.id}">＋ デバイス</button>`)}
      <div class="card kvlist">${icRow(p, icText)}${devicesBlock(p, { todoPage: true })}</div>
      ${p.ending ? '' : `<button class="btn3" data-act="inEnd" data-pid="${p.id}">終わり方を選ぶ（退院・転院・転科・死亡）</button>`}
      <div class="muted small center">左右にスワイプで「詳細」へ</div>
      </div>`;
    }
    // 0.25.0〜 よく使う欄（経過・検査値・薬・栄養・病棟・Problem List・退院・転院）はいつも上に。
    // 酸素・培養・経過のまとめは中身があるときだけ出し、空なら下の「ほかに入れられるもの」の「＋」に。家族IC・デバイスは TODO のページへ
    const more = [];
    if (!p.summaryText) more.push(['経過のまとめ', 'editSummary']);
    const hasO2 = (p.o2 || []).length > 0;
    if (!hasO2) more.push(['酸素', 'addO2']);
    const hasCult = (p.cultures || []).length > 0;
    if (!hasCult) more.push(['培養', 'addCulture']);
    return `${header(whoName(p), '入院患者')}
      ${pageTabs(2)}
      <div class="ppage">
      ${miniHead(p)}
      ${summaryButton(p)}
      ${sec('経過メモ', `<button class="mini" data-act="addNote" data-pid="${p.id}">＋ 書く</button>`)}
      <div class="notes">${notes || '<div class="muted small">まだありません</div>'}</div>
      ${p.summaryText ? summaryBlock(p) : ''}
      ${sec('最新の検査値')}
      ${labGrid(p)}
      <div class="grid2"><button class="btn2" data-act="openLabImport" data-pid="${p.id}">検査値を読み込む</button><button class="btn2" data-act="openGraph" data-pid="${p.id}">経過グラフ</button></div>
      ${sec('薬', `<button class="mini" data-act="addMed" data-pid="${p.id}">＋ 追加</button>`)}
      <div class="card kvlist">${medsBlock(p)}</div>
      ${sec('栄養')}
      <div class="card kvlist">${nutritionBlock(p)}</div>
      ${sec('病棟', `<button class="mini" data-act="doTransfer" data-pid="${p.id}">転棟する</button>`)}
      <div class="card kvlist">${wardBlock(p)}</div>
      ${sec('Problem List', `<button class="mini" data-act="addProblem" data-pid="${p.id}">＋ 追加</button>`)}
      <div class="card plist">${problems || '<div class="muted small">まだありません</div>'}</div>
      ${sec('退院・転院')}
      <div class="card kvlist">${dischargeRows(p)}</div>
      ${hasO2 ? `${sec('酸素', `<button class="mini" data-act="addO2" data-pid="${p.id}">変更</button>`)}<div class="card kvlist">${o2Block(p)}</div>` : ''}
      ${hasCult ? `${sec('培養', `<button class="mini" data-act="addCulture" data-pid="${p.id}">＋ 追加</button>`)}<div class="card clist">${culturesBlock(p)}</div>` : ''}
      ${more.length ? `${sec('ほかに入れられるもの')}<div class="chips-row">${more.map(([l, a]) => `<button class="pill" data-act="${a}" data-pid="${p.id}">＋ ${l}</button>`).join('')}</div>` : ''}
      <div class="muted small center">家族IC・デバイスは「TODO」のページにあります</div>
      </div>`;
  },
  actions: {
    setPage(ds) { setPage(Number(ds.v)); },
    swipeNext() { return setPage(2); },
    swipePrev() { return setPage(1); },
    // 家族IC の「今日した」「前の日」は actions.js（0.23.0〜 IC のタスクも済に）
    // 0.26.0〜 退院見込み・転院調整は TODO の「退院・転院」の行と同じ（一度入れたら「未入力」に戻さない。「未定」がある）
    async setOutlook(ds) {
      const p = findPatient(ds.pid);
      const v = await ui.choose('退院見込み', '', Object.entries(M.OUTLOOKS).map(([k, l]) => ({ v: k, label: l, tone: k === p.outlook ? 'btn' : 'btn2' })));
      if (!v) return;
      M.setOutlook(p, v);
      await savePatient(p);
      render();
    },
    async setTransfer(ds) {
      const p = findPatient(ds.pid);
      const opts = p.transferStart
        ? [{ v: 'date', label: '開始日を変える' }, { v: 'clear', label: '転院調整をやめた', tone: 'btn3' }]
        : [{ v: 'today', label: '今日開始にする', tone: 'btn' }, { v: 'date', label: '日付を選んで開始' }];
      const v = await ui.choose('転院調整', p.transferStart ? `開始 ${mdw(p.transferStart)}` : 'まだ始めていません', opts);
      if (!v) return;
      if (v === 'today') M.setTransfer(p, ymd());
      if (v === 'clear') M.setTransfer(p, null);
      if (v === 'date') {
        const d = await ui.custom(`<div class="sheet-title">転院調整の開始日</div><input id="sheet-date" type="date" value="${p.transferStart || ymd()}"><div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="dateOk">決定</button></div>`);
        if (!d) return;
        M.setTransfer(p, d);
      }
      await savePatient(p);
      render();
    },
    async addProblem(ds) {
      const p = findPatient(ds.pid);
      const t = await ui.promptText({ title: 'Problem List に追加', placeholder: '例：誤嚥性肺炎' });
      if (!t) return;
      p.problems = [...(p.problems || []), t];
      await savePatient(p);
      render();
    },
    async lpProblem(ds) {
      const p = findPatient(ds.pid);
      const i = Number(ds.i);
      const v = await ui.choose(`#${i + 1}　${p.problems[i]}`, '', [
        { v: 'edit', label: '書き直す' },
        ...(i > 0 ? [{ v: 'up', label: '上へ' }] : []),
        { v: 'del', label: '削除する', tone: 'danger' },
      ]);
      if (!v) return;
      if (v === 'edit') {
        const t = await ui.promptText({ title: '書き直す', value: p.problems[i] });
        if (!t) return;
        p.problems[i] = t;
      }
      if (v === 'up') [p.problems[i - 1], p.problems[i]] = [p.problems[i], p.problems[i - 1]];
      if (v === 'del') p.problems.splice(i, 1);
      await savePatient(p);
      render();
    },
    async addNote(ds) {
      const p = findPatient(ds.pid);
      const t = await ui.promptText({ title: `経過メモ（${md(ymd())}）`, multiline: true, placeholder: '例：解熱。食事5割摂取。' });
      if (!t) return;
      p.notes = [...(p.notes || []), { id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()), date: ymd(), at: Date.now(), text: t }];
      await savePatient(p);
      render();
    },
    async lpNote(ds) {
      const p = findPatient(ds.pid);
      const n = (p.notes || []).find((x) => x.id === ds.nid);
      if (!n) return;
      const v = await ui.choose(`${md(n.date)} のメモ`, esc(n.text), [{ v: 'edit', label: '書き直す' }, { v: 'del', label: '削除する', tone: 'danger' }]);
      if (!v) return;
      if (v === 'edit') {
        const t = await ui.promptText({ title: '書き直す', value: n.text, multiline: true });
        if (!t) return;
        n.text = t;
      }
      if (v === 'del') p.notes = p.notes.filter((x) => x !== n);
      await savePatient(p);
      render();
    },
  },
};
