// 画面で共通に使う部品（見出し、チップ、患者カード、タスクの行など）

import { esc, mdw, md } from '../util.js';
import { state } from '../store.js';
import * as M from '../model.js';
import { latestValues, ccrOf, ccrText } from '../labs.js';
import { nutritionLine } from '../nutrition.js';
import { o2Line } from '../oxygenUI.js';
import { icon } from '../icons.js';

export function header(title, backLabel, right = '') {
  const back = backLabel
    ? `<button class="back" data-act="back">‹ ${esc(backLabel)}</button>`
    : '<span class="back"></span>';
  return `<div class="hdr">${back}<div class="hdr-title">${esc(title)}</div><div class="hdr-right">${right}</div></div>`;
}

export const chip = (text, tone, cls = '') => `<span class="chip ${tone} ${cls}">${esc(text)}</span>`;

export const nick = (p) => (p.nickname ? esc(p.nickname) : '<span class="muted">あだ名なし</span>');

// だれか（0.19.0〜）：あだ名が主役、識別番号は小さく（ユーザー：識別番号は覚えていない）
// あだ名がなければ病室・ブース、それもなければ識別番号。通知に出るのは今までどおり識別番号なので、小さく残す
// （中身は model.js。actions.js からも使うので）
export const whoName = M.whoName;
export const whoHtml = M.whoHtml;

export function demo(p) {
  const who = [M.ageLabel(p.ageBand), M.SEX[p.sex]].filter(Boolean).join(' ');
  return [who, p.disease].filter(Boolean).join(' ・ ');
}

export function codeText(p) {
  return `CODE ${M.CODE_STATUS[p.codeStatus] || '未確認'}`;
}

export function codeBadge(p, clickable = true) {
  const tone = !p.codeStatus || p.codeStatus === 'unknown' ? 'a' : 'o';
  const attrs = clickable ? `data-act="editCode" data-pid="${p.id}"` : '';
  return `<button class="chip big ${tone}" ${attrs}>${esc(codeText(p))}</button>`;
}

export function nameLine(p) {
  return whoHtml(p);
}

// 担当・担当外の印（入院患者）。clickable なら「☑ 担当」のチェックボックス（タップで切り替え）
export function mineChip(p, clickable = false) {
  const mine = M.isMine(p);
  if (clickable) {
    return `<button class="mine-ck ${mine ? 'on' : ''}" data-act="toggleMine" data-pid="${p.id}" role="checkbox" aria-checked="${mine}" aria-label="担当（タップで切り替え）"><span class="box">${mine ? '✓' : ''}</span>担当</button>`;
  }
  return `<span class="chip ${mine ? 'mine' : 'other'}">${mine ? '担当' : '担当外'}</span>`;
}

// 入っていない項目（ID・あだ名・年代・性別）があるときの印
export function missingChip(p, clickable = false) {
  if (!M.missingInfo(p)) return '';
  return clickable
    ? `<button class="chip r bold" data-act="editPatient" data-pid="${p.id}">未入力</button>`
    : chip('未入力', 'a', 'bold');
}

// 患者ページの切り替え（TODO｜詳細）。左右スワイプでも切り替わる
export function pageTabs(page) {
  return `<div class="seg ptabs" role="tablist">${[[1, 'TODO'], [2, '詳細']].map(([n, l]) => `<button class="${page === n ? 'on' : ''}" role="tab" aria-selected="${page === n}" data-act="setPage" data-v="${n}">${l}</button>`).join('')}</div>`;
}

// 1枚目のプロフィール：年代・性別・入院日数（来院日）・体重・メインプロブレム・警告
export function profileCard(p) {
  const who = [M.ageLabel(p.ageBand), M.SEX[p.sex]].filter(Boolean).join(' ');
  const when = p.location === 'inpatient' ? `入院${M.hospitalDay(p)}日目（${md(p.admitDate)}〜）` : `${md(p.visitDate)} 来院`;
  const wt = p.weight ? `${p.weight}kg` : '';
  const line = [who, when, wt].filter(Boolean).join(' ・ ');
  const main = M.mainProblem(p);
  const warns = [];
  if (M.icWarn(p)) warns.push(chip(`家族IC ${M.icDays(p)}日前`, 'r', 'bold'));
  for (const dv of M.activeDevices(p).filter(M.deviceWarn)) warns.push(chip(`${dv.type} ${M.deviceDay(dv)}日目`, 'r', 'bold'));
  const mine = p.location === 'inpatient' ? mineChip(p, true) : '';
  if (isNeo()) {
    // 新しい見た目（0.14.0〜）：上に識別番号・ベッドのラベル・入院日数、大きくあだ名、年代など、主病名と CODE。左に色の帯
    const day = p.location === 'inpatient' ? `入院${M.hospitalDay(p)}日目` : `${md(p.visitDate)} 来院`;
    const sub = [who, p.location === 'inpatient' ? `${md(p.admitDate)}〜` : '', wt].filter(Boolean).join(' ・ ');
    return `<div class="card pcard neo-pcard st-${M.statusOf(p)}">
      <div class="pt-top"><span class="pt-code">${esc(p.code)}</span>${p.bed ? `<span class="bedtag">${esc(p.bed)}</span>` : ''}<span class="pt-day-r">${esc(day)}</span></div>
      <div class="pt-mid"><span class="pt-name big">${nick(p)}</span>${mine}${missingChip(p, true)}</div>
      ${sub ? `<div class="muted small">${esc(sub)}</div>` : ''}
      <div class="row-between pcard-main"><div class="mainprob">${main ? esc(main) : '<span class="muted small">主病名なし</span>'}</div>${codeBadge(p, true)}</div>
      ${ccrLine(p)}
      ${o2Line(p)}
      ${nutritionLine(p) ? `<div class="small">栄養：${esc(nutritionLine(p))}</div>` : ''}
      ${warns.length ? `<div class="chips-row">${warns.join('')}</div>` : ''}
      <div class="tools"><button class="mini" data-act="revealId" data-pid="${p.id}">ID を表示</button><button class="mini" data-act="editPatient" data-pid="${p.id}">編集</button></div>
    </div>`;
  }
  return `<div class="card pcard">
    <div class="row-between"><div class="row-gap"><span class="pcode">${esc(p.code)}</span>${mine}${missingChip(p, true)}</div>${codeBadge(p, true)}</div>
    <div class="row-between"><div class="pname">${nick(p)}${p.bed ? `　<span class="muted">${esc(p.bed)}</span>` : ''}</div><div class="tools"><button class="mini" data-act="revealId" data-pid="${p.id}">ID</button><button class="mini" data-act="editPatient" data-pid="${p.id}">編集</button></div></div>
    <div class="muted">${esc(line)}</div>
    ${main ? `<div class="mainprob">${esc(main)}</div>` : ''}
    ${ccrLine(p)}
    ${o2Line(p)}
    ${nutritionLine(p) ? `<div class="small">栄養：${esc(nutritionLine(p))}</div>` : ''}
    ${warns.length ? `<div class="chips-row">${warns.join('')}</div>` : ''}
  </div>`;
}

// CCr の1行（Cre の値と日付つき）
export function ccrLine(p, { detail = false } = {}) {
  const c = ccrOf(p, state.meta.labItems);
  if (!c) return '';
  const src = `Cre ${c.cre} ・ ${md(c.date)}`;
  if (c.missing) return `<div class="small muted">${esc(ccrText(c))}（${esc(src)}）</div>`;
  const how = detail ? `<div class="muted tiny">Cockcroft-Gault：${c.age}歳（年代の真ん中。幅は年代の両端）・${c.weight}kg・${M.SEX[p.sex]}・Cre そのままで計算</div>` : '';
  return `<div class="small ccr"><b>${esc(ccrText(c))}</b><span class="muted">（${esc(src)}）</span></div>${how}`;
}

// 2枚目の上に出す小さな見出し（だれのページか）
export function miniHead(p) {
  return `<div class="minihead">${whoHtml(p)}</div>`;
}

// 患者ページの一番上のカード
export function patientCard(p, subLine, { readonly = false } = {}) {
  const tools = readonly
    ? `<button class="mini" data-act="revealId" data-pid="${p.id}">ID</button>`
    : `<button class="mini" data-act="revealId" data-pid="${p.id}">ID</button><button class="mini" data-act="editPatient" data-pid="${p.id}">編集</button>`;
  return `<div class="card pcard">
    <div class="row-between"><div class="row-gap"><span class="pcode">${esc(p.code)}</span>${readonly ? '' : missingChip(p, true)}</div>${codeBadge(p, !readonly)}</div>
    <div class="row-between"><div class="pname">${p.nickname ? esc(p.nickname) : '<span class="muted">あだ名なし</span>'}${p.bed ? `　<span class="muted">${esc(p.bed)}</span>` : ''}</div><div class="tools">${tools}</div></div>
    <div class="muted">${esc(subLine)}</div>
  </div>`;
}

function bars(t) {
  if (t.steps !== 3 || t.state === 'none') return '';
  const n = M.stepCount(t);
  const tone = t.state === 'done' ? 'g' : 'a';
  let s = '<div class="bars">';
  for (let i = 0; i < M.STEP_TOTAL(t); i++) s += `<span class="bar ${i < n ? tone : ''}"></span>`;
  return s + '</div>';
}

const clock = (ms) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };

// 行の左の丸いチェック（0.10.2〜）。押すと1タップで済・次の段階へ（quickCheck）
// look：'' 未／'mid' 待ち（オーダー済など）／'on' 済／'none' なし（0.18.0〜 なしも ✓。終わったものとして見せる）
export function checkBtn(p, k, attrs = '', look = '') {
  const fin = look === 'on' || look === 'none';
  return `<button class="tck ${look}" data-act="quickCheck" data-k="${k}" data-pid="${p.id}" ${attrs} aria-label="${look === 'on' ? '済（押すと戻す）' : look === 'none' ? 'なし（押すと戻す）' : 'チェック'}">${fin ? '✓' : ''}</button>`;
}
export const taskLook = (t) => (t.state === 'done' ? 'on' : t.state === 'none' ? 'none' : t.state === 'todo' ? '' : 'mid');

export function taskRow(p, t, { readonly = false } = {}) {
  const s = M.stateInfo(t);
  const timer = !readonly && t.timer && t.timer.at > Date.now() && M.isOpen(t) ? `<span class="timer small">　通知 ${clock(t.timer.at)}</span>` : '';
  // 時刻つき（0.17.0〜）：時刻を過ぎたら赤
  const time = M.hasTime(t) ? `<span class="ttime small${M.timeLate(t) ? ' late' : ''}">　${esc(M.timeText(t.dueAt))}</span>` : '';
  const extra = time + timer;
  const due = t.dueDate ? `<span class="muted small">　${mdw(t.dueDate)}</span>` : '';
  // 0.19.0〜「未」の印は出さない（左の丸が空なら未）。済・なしの行は薄く（fin）
  const st = t.state === 'todo' && !readonly ? '' : chip(s.text, s.tone);
  const fin = M.isOpen(t) || readonly ? '' : ' fin';
  // 長押しで「削除しますか？」（0.15.0〜）
  const attrs = readonly ? '' : `data-act="tapTask" data-pid="${p.id}" data-tid="${t.id}" data-lp="lpDelete"`;
  const ck = readonly ? '' : checkBtn(p, 'task', `data-tid="${t.id}"`, taskLook(t));
  // 時刻を過ぎたら「＋30分」（0.18.0〜）
  const plus = !readonly && M.timeLate(t) ? `<button class="mini tplus" data-act="plus30" data-pid="${p.id}" data-tid="${t.id}">＋30分</button>` : '';
  return `<div class="trow${fin}" ${attrs}>${ck}<div class="tlabel">${esc(t.label)}${due}${extra}</div>${plus}<div class="tstate">${st}${bars(t)}</div></div>`;
}

// 見出しの右に出す進み具合（0.19.0〜）：「残り 3／6」。全部終わったら「全部済 6」
export const progHtml = (left, total) => (total ? `<span class="sec-prog${left ? '' : ' done'}">${left ? `残り ${left}／${total}` : `全部済 ${total}`}</span>` : '');

export function taskChip(t) {
  if (M.hasTime(t)) return chip(`${M.shortLabel(t.label)} ${M.clockOf(t.dueAt)}`, M.timeLate(t) ? 'r' : M.stateInfo(t).tone);
  return chip(`${M.shortLabel(t.label)} ${M.shortState(t)}`, M.stateInfo(t).tone);
}

export function remainChip(p) {
  const n = M.openCount(p);
  return n ? chip(`残り${n}`, M.remainTone(p), 'bold') : chip('完了', 'g');
}

export function labGrid(p) {
  const list = latestValues(p, state.meta.labItems);
  if (!list.length) return '<div class="muted small">まだ記録がありません</div>';
  const lastDate = list.reduce((m, x) => (x.last.date > m ? x.last.date : m), '');
  const cells = list
    .map(({ item, last, prev, arrow }) => {
      const tone = last.flag === 'H' ? 'hi' : last.flag === 'L' ? 'lo' : '';
      const old = last.date !== lastDate ? `<div class="muted tiny">${md(last.date)}</div>` : '';
      return `<button class="lcell" data-act="labHistory" data-pid="${p.id}" data-item="${item.id}">
        <div class="muted small">${esc(item.abbr)}</div>
        <div class="lval ${tone}">${esc(last.value)}<span class="lflag">${esc(last.flag)}</span></div>
        <div class="muted small">${prev ? `${arrow} 前回 ${esc(prev.value)}` : '　'}</div>${old}
      </button>`;
    })
    .join('');
  return `<div class="muted small right">${md(lastDate)} の値（タップで経過）</div><div class="lgrid">${cells}</div>${ccrLine(p, { detail: true })}`;
}

// todoPage（0.25.0〜 TODO のページの「家族IC・デバイス」）：今あるものだけ。抜去したものは「▶ 抜去したもの」にたたむ
export function devicesBlock(p, { readonly = false, todoPage = false } = {}) {
  const devs = (p.devices || []).slice().sort((a, b) => (a.removedDate ? 1 : 0) - (b.removedDate ? 1 : 0) || (a.insertedDate < b.insertedDate ? -1 : 1));
  if (todoPage) {
    const now = devs.filter((d) => !d.removedDate);
    const gone = devs.filter((d) => d.removedDate);
    const nowHtml = now.length ? devicesBlock({ ...p, devices: now }) : '<div class="kv"><span>デバイス</span><span class="muted">なし</span></div>';
    return nowHtml + (gone.length ? `<details class="rev"><summary>抜去したもの（${gone.length}）</summary>${devicesBlock({ ...p, devices: gone })}</details>` : '');
  }
  const rows = devs
    .map((d) => {
      const day = M.deviceDay(d);
      if (d.removedDate) {
        return `<div class="kv muted" ${readonly ? '' : `data-act="lpDevice" data-pid="${p.id}" data-did="${d.id}"`}><span>${esc(d.type)}</span><span>${md(d.insertedDate)}〜${md(d.removedDate)}（${day}日間）</span></div>`;
      }
      const warn = M.deviceWarn(d);
      const snoozed = M.deviceSnoozed(d) ? `（${md(d.warnFrom)}まで延長）` : '';
      return `<div class="kv" ${readonly ? '' : `data-act="lpDevice" data-pid="${p.id}" data-did="${d.id}"`}><span>${esc(d.type)}</span><span>${warn ? chip(`留置${day}日目`, 'r', 'bold') : `<span class="muted">留置${day}日目${snoozed}</span>`}${readonly ? '' : `<button class="mini" data-act="removeDevice" data-pid="${p.id}" data-did="${d.id}">抜去</button>`}</span></div>`;
    })
    .join('');
  return rows || '<div class="muted small">なし</div>';
}

// 見出し。新しい見た目では、決まった見出しに線のアイコンを付ける（0.14.0〜）
const SEC_ICON = [
  [/^今日のタスク|^タスク/, 'todo'], [/^入院の手続き|の準備|^死亡時/, 'clipboard'], [/^Problem List/, 'list'], [/^経過/, 'note'],
  [/検査値|検査・説明/, 'flask'], [/^薬/, 'pill'], [/^培養/, 'germ'], [/^デバイス/, 'tube'], [/^栄養/, 'meal'], [/^酸素/, 'lungs'],
  [/^プロフィール/, 'person'], [/^病棟/, 'building'], [/^家族IC/, 'chat'], [/^終わり方|^退院/, 'history'], [/^ほかに入れられる/, 'plus'],
];
export const sec = (title, right = '') => {
  const hit = isNeo() ? SEC_ICON.find(([re]) => re.test(title)) : null;
  return `<div class="sec">${hit ? `<span class="sec-t">${icon(hit[1])}${esc(title)}</span>` : `<span>${esc(title)}</span>`}${right}</div>`;
};

export function emptyState(text) {
  return `<div class="empty">${esc(text)}</div>`;
}

// 新しい見た目（Crimson Black・Clinical Navy）か。クラシック（前の見た目）なら false（0.13.0〜）
export const isNeo = () => ((state.meta && state.meta.settings) || {}).design !== 'classic';
