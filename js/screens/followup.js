// フォロー・過去の一覧

import { esc, md, mdw, norm, $$ } from '../util.js';
import { state, findPatient } from '../store.js';
import * as M from '../model.js';
import { header, chip, demo, codeText, patientCard, taskRow, labGrid, devicesBlock, sec, emptyState, missingChip, nick, isNeo, checkBtn, taskLook } from './common.js';
import { medsBlock, culturesBlock } from '../clinical.js';
import { nutritionBlock } from '../nutriUI.js';
import * as K from '../meds.js';

const firstDue = (p) => Math.min(
  ...p.tasks.filter(M.isOpen).map((t) => Date.parse(t.dueDate || '9999-12-31')),
  ...K.openCultures(p).map((c) => Date.parse(c.due || '9999-12-31')),
  Date.parse('9999-12-31'),
);

function cultureDueChip(c) {
  const today = M.today();
  if (!c.due) return '';
  if (c.due < today) return chip(`期限切れ ${md(c.due)}`, 'r', 'bold');
  if (c.due === today) return chip('期限 今日', 'b', 'bold');
  return chip(`期限 ${mdw(c.due)}`, 'a');
}

function dueChip(t) {
  if (!M.isOpen(t)) return '';
  const today = M.today();
  if (!t.dueDate) return '';
  if (t.dueDate < today) return chip(`期限切れ ${md(t.dueDate)}`, 'r', 'bold');
  if (t.dueDate === today) return chip('期限 今日', 'b', 'bold');
  return chip(`期限 ${mdw(t.dueDate)}`, 'a');
}

// フォローのカードの左の色（0.14.1〜）：赤＝期限切れ、青＝今日まで（期限なしも）、黄＝期限はまだ先・結果待ちだけ、緑＝全部済
function folStatus(p) {
  const today = M.today();
  const open = p.tasks.filter(M.isOpen);
  const cult = K.openCultures(p);
  if (open.some((t) => t.dueDate && t.dueDate < today) || cult.some((c) => c.due && c.due < today)) return 'r';
  if (open.some((t) => t.state === 'todo' && (!t.dueDate || t.dueDate <= today)) || cult.some((c) => c.due && c.due <= today)) return 'b';
  if (open.length || cult.length) return 'a';
  return 'ok';
}

export const followupScreen = {
  render() {
    const list = state.patients
      .filter((p) => p.location === 'followup')
      .sort((a, b) => firstDue(a) - firstDue(b));
    const cards = list
      .map((p) => {
        const neo = isNeo();
        const tasks = p.tasks
          .filter((t) => t.group === 'followup' || M.isOpen(t))
          .map((t) => {
            const s = M.stateInfo(t);
            // 新しい見た目（0.14.1〜）：左の丸で1タップで済（TODO と同じ）
            return `<div class="trow" data-act="tapTask" data-pid="${p.id}" data-tid="${t.id}" data-lp="lpDelete">${neo ? checkBtn(p, 'task', `data-tid="${t.id}"`, taskLook(t)) : ''}<div class="tlabel">${esc(t.label)}</div><div class="tstate row-gap">${dueChip(t)}${chip(s.text, s.tone)}</div></div>`;
          })
          .join('');
        const cultures = (p.cultures || [])
          .filter((c) => K.cultureOpen(c) || (c.doneAt && c.doneAt >= (p.homeDate || '')))
          .map((c) => {
            const s = K.cultureStatus(c);
            const res = K.cultureResultLine(c);
            return `<div class="trow" data-act="tapCulture" data-pid="${p.id}" data-cid="${c.id}">${neo ? checkBtn(p, 'culture', `data-cid="${c.id}"`, K.cultureOpen(c) ? '' : 'on') : ''}<div class="tlabel">${esc(K.cultureTitle(c))} 結果確認${res ? `<div class="muted small">${esc(res)}</div>` : ''}</div><div class="tstate row-gap">${K.cultureOpen(c) ? cultureDueChip(c) : ''}${chip(K.CULTURE_STAGES[c.stage].short, s.tone === 'r' ? 'a' : s.tone)}</div></div>`;
          })
          .join('');
        if (neo) {
          const left = `${md(p.homeDate)} ${p.ending && p.ending.from === 'inpatient' ? M.endingLabel(p) : '帰宅'}`;
          return `<div class="card fol-card st-${folStatus(p)}">
            <div class="pt-top"><span class="pt-code">${esc(p.code)}</span><span class="bedtag">${esc(left)}</span><button class="mini pt-day-r" data-act="revealId" data-pid="${p.id}">ID を表示</button></div>
            <div class="pt-mid"><span class="pt-name">${nick(p)}</span>${missingChip(p)}</div>
            ${demo(p) ? `<div class="muted small">${esc(demo(p))}</div>` : ''}
            <div class="tlist">${cultures}${tasks}</div>
            <div class="grid2"><button class="btn2" data-act="addTask" data-pid="${p.id}">＋ タスク</button><button class="btn3" data-act="endFollow" data-pid="${p.id}">フォローを終える</button></div>
          </div>`;
        }
        return `<div class="card">
          <div class="row-between"><div class="nameline"><span class="code">${esc(p.code)}</span><span class="muted">　${nick(p)}</span>${missingChip(p)}</div><button class="mini" data-act="revealId" data-pid="${p.id}">IDを表示</button></div>
          <div class="muted small">${esc([demo(p), `${md(p.homeDate)} ${p.ending && p.ending.from === 'inpatient' ? M.endingLabel(p) : '帰宅'}`].filter(Boolean).join(' ・ '))}</div>
          <div class="tlist">${cultures}${tasks}</div>
          <div class="grid2"><button class="btn2" data-act="addTask" data-pid="${p.id}">＋ タスク</button><button class="btn3" data-act="endFollow" data-pid="${p.id}">フォローを終える</button></div>
        </div>`;
      })
      .join('');
    return `${header(`フォロー　${list.length}人`, 'メニュー')}
      ${cards || emptyState('フォローの患者はいません')}
      <div class="muted small">${isNeo() ? '左の丸で済。行をタップすると、状態・期限・名前を選んで変えられます。長押しで削除。左の色：赤＝期限切れ・青＝今日まで・黄＝期限はまだ先' : 'タップすると、状態・期限・名前を選んで変えられます'}</div>
      <button class="btn2" data-act="idLookup">識別番号から ID を調べる</button>`;
  },
};

export const pastScreen = {
  render() {
    const list = state.patients
      .filter((p) => p.location === 'past')
      .sort((a, b) => ((a.endedAt || '') < (b.endedAt || '') ? 1 : -1));
    const rows = list
      .map((p) => {
        const label = M.endingLabel(p) || '';
        const key = norm(`${p.code} ${p.nickname} ${p.disease} ${p.endedAt} ${p.visitDate} ${p.admitDate || ''} ${label}`);
        return `<button class="lrow" data-act="openPatient" data-id="${p.id}" data-key="${esc(key)}">
          <div class="row-between"><div class="nameline"><span class="code">${esc(p.code)}</span><span class="muted">　${nick(p)}</span></div><div class="muted small">${md(p.endedAt)}</div></div>
          <div class="muted small">${esc(demo(p))}${label ? ` ・ ${esc(label)}` : ''}</div>
        </button>`;
      })
      .join('');
    return `${header(`過去の一覧　${list.length}人`, 'メニュー')}
      <input id="past-q" type="search" placeholder="識別番号・あだ名・病名・日付（例 2026-11）で探す" autocomplete="off">
      <div class="lrows" id="past-list">${rows || emptyState('過去の患者はいません')}</div>
      <button class="btn2" data-act="idLookup">識別番号から ID を調べる</button>`;
  },
  mount() {
    const q = document.getElementById('past-q');
    q.addEventListener('input', () => {
      const k = norm(q.value);
      for (const el of $$('#past-list [data-key]')) el.classList.toggle('hidden', !!k && !el.dataset.key.includes(k));
    });
  },
};

export const pastViewScreen = {
  render({ id }) {
    const p = findPatient(id);
    if (!p) return `${header('過去の患者', '過去の一覧')}${emptyState('見つかりません')}`;
    const period = p.admitDate ? `入院 ${md(p.admitDate)}〜${md(p.endedAt)}` : `${md(p.visitDate)} 来院`;
    const tasks = p.tasks.map((t) => taskRow(p, t, { readonly: true })).join('');
    const notes = (p.notes || []).slice().sort((a, b) => (a.date < b.date ? 1 : -1))
      .map((n) => `<div class="note"><span class="muted note-date">${md(n.date)}</span><span class="note-text">${esc(n.text)}</span></div>`).join('');
    const probs = (p.problems || []).map((x, i) => `<div class="prob">#${i + 1}　${esc(x)}</div>`).join('');
    return `${header('過去の患者', '過去の一覧')}
      ${patientCard(p, [demo(p), period].filter(Boolean).join(' ・ '), { readonly: true })}
      ${M.endingLabel(p) ? `<div class="card"><span class="tag">${esc(M.endingLabel(p))}</span><span class="muted small">　${md(p.endedAt)} に終了 ・ ${esc(codeText(p))}</span></div>` : ''}
      ${probs ? `${sec('Problem List')}<div class="card plist">${probs}</div>` : ''}
      ${sec('検査値')}${labGrid(p)}
      <button class="btn2" data-act="openGraph" data-pid="${p.id}">経過グラフ</button>
      ${(p.meds || []).length ? `${sec('薬')}<div class="card kvlist">${medsBlock(p, { readonly: true })}</div>` : ''}
      ${(p.cultures || []).length ? `${sec('培養')}<div class="card clist">${culturesBlock(p, { readonly: true })}</div>` : ''}
      ${(p.feeds || []).length || (p.oral || []).length ? `${sec('栄養')}<div class="card kvlist">${nutritionBlock(p, { readonly: true })}</div>` : ''}
      ${(p.devices || []).length ? `${sec('デバイス')}<div class="card kvlist">${devicesBlock(p, { readonly: true })}</div>` : ''}
      ${notes ? `${sec('経過メモ')}<div class="notes">${notes}</div>` : ''}
      ${tasks ? `${sec('タスク')}<div class="tlist">${tasks}</div>` : ''}
      <button class="danger" data-act="deletePast" data-pid="${p.id}">この記録を削除</button>`;
  },
};
