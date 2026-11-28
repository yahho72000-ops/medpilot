// まとめカルテの読み込み（病院の AI の答えを iPhone に文字でコピーして貼る）と確認
// 1人分（新しく登録・今いる患者に入れる）と、何人分も（まとめて登録・まとめて更新）
// あわせて：病院の AI のテンプレート（まとめ・まとめ複数・検査値・培養）の表示とコピー、2枚目の「経過のまとめ」欄

import { esc, md, ymd, $, $$ } from '../util.js';
import { state, findPatient, savePatient, existingCodes, remember } from '../store.js';
import { back, go, render, backTo } from '../router.js';
import { header, emptyState, sec, chip } from './common.js';
import * as S from '../summary.js';
import * as M from '../model.js';
import * as K from '../meds.js';
import { labPrompt } from '../labs.js';
import * as ui from '../ui.js';
import { afterChange, TASK_NAME_NOTE, wardRoomFields, mineSeg } from '../actions.js';
import { encryptId, randomCode } from '../crypto.js';

const MULTI = { multiNew: 'まとめて登録', multiUpdate: 'まとめて更新' };
const keyOf = (id, mode) => (MULTI[mode] ? mode : id || 'new');
const draftFor = (id, mode) => (state.summaryDraft && state.summaryDraft.key === keyOf(id, mode) ? state.summaryDraft : null);
const step = (n, title, body) => `<div class="card step"><div class="step-hd"><span class="num">${n}</span><span class="step-title">${title}</span></div>${body}</div>`;
const parseOpts = () => ({ favMeds: state.meta.favMeds });

// ---- 病院の AI のテンプレート ----
export const TEMPLATES = {
  summary: { title: 'まとめカルテ（1人）', tag: 'MedPilot まとめ', text: () => S.summaryPrompt(state.meta) },
  summaryMulti: { title: 'まとめカルテ（何人も）', tag: 'MedPilot まとめ 複数', mark: 'MedPilot まとめ', many: true, text: () => S.summaryPrompt(state.meta, { multi: true }) },
  lab: { title: '検査値', tag: 'MedPilot 検査', text: () => labPrompt(state.meta.labItems) },
  culture: { title: '培養', tag: 'MedPilot 培養', text: () => K.CULTURE_PROMPT },
};

// 読み込みの画面の 1・2 番目（病院の AI → iPhone に持ってくる）
export function hospitalSteps(kind, what) {
  const t = TEMPLATES[kind];
  const mark = t.mark || t.tag;
  const range = t.many ? `最初の【${esc(mark)}】から最後の【おわり】まで` : `【${esc(mark)}】から【おわり】まで`;
  return `${step(1, '病院の AI でテンプレートを使う', `<div>病院の AI でテンプレート「${esc(t.tag)}」を選び、その下に${esc(what)}の文章を貼って送ります。</div><button class="btn2" data-act="showTemplate" data-k="${kind}">テンプレートの文を見る・コピー</button>`)}
    ${step(2, 'AI の答えを iPhone に持ってくる', `<div>答えの部分（${range}）を、<b>文字のままコピー</b>して iPhone に持ってきます。写真の読み取りより間違いがなく、いちばん確実です。</div>
      <div class="warn-a small">テンプレートの文やカルテの部分までは入れないでください。</div>
      <div class="muted small">持ってくるのに使ったメールやチャットに残った文は、取り込んだあと消しておくと安心です。</div>
      <details class="rev"><summary>文字で持ってこられないとき（カメラで読み取る）</summary>
        <div class="small">iPhone のカメラを PC の画面に向けて、右下の文字のマーク（テキスト認識表示）を押し、答えの部分を選んで「コピー」。写真は撮らなくて大丈夫です。</div>
        <div class="warn-a small">読み取りは小数点を落とすことがあります。PC の画面の文字を大きくしてから（Ctrl を押しながら ＋）読み取り、確認画面で数字を必ず見比べてください。</div>
      </details>`)}`;
}

// 貼り足す（今の文の最後に足す）
export async function pasteAppend(sel) {
  const ta = $(sel);
  try {
    const t = await navigator.clipboard.readText();
    if (!t) return void ui.toast('コピーした文がありません');
    ta.value = ta.value.trim() ? `${ta.value.replace(/\s*$/, '')}\n${t}` : t;
    ta.dispatchEvent(new Event('input'));
    ui.toast('貼り足しました');
  } catch (e) {
    ui.toast('自動で貼り付けできませんでした。枠の最後を長押しして「ペースト」してください');
  }
}

// ---- 読み込み ----
function profileLine(pf) {
  return [
    pf.ageBand ? M.ageLabel(pf.ageBand) : '',
    pf.sex ? M.SEX[pf.sex] : '',
    pf.weight ? `${K.fmtNum(pf.weight)}kg` : '',
    pf.admitDate ? `入院 ${md(pf.admitDate)}` : '',
    pf.disease || '',
    pf.codeStatus ? M.CODE_STATUS[pf.codeStatus] : '',
  ].filter(Boolean).join(' ・ ');
}
const personLabel = (r, i) => (r.num !== null && r.num !== undefined ? `番号 ${r.num}` : `${i + 1}人目`);

function statusHtml(text, mode) {
  if (!text.trim()) return '';
  if (MULTI[mode]) {
    const rs = S.parseSummaryMulti(text, parseOpts());
    if (!rs.length) return '<div class="small warn-a">まだ1人分も読めていません（【MedPilot まとめ】から貼ってください）</div>';
    const rows = rs.map((r, i) => `<div class="small">${esc(personLabel(r, i))}：${esc(profileLine(r.profile) || '—')}　${r.complete ? '<span class="muted">【おわり】あり</span>' : '<span class="warn-a">【おわり】がありません（途中で切れています）</span>'}</div>`).join('');
    return `<div class="small"><b>${rs.length}人分</b> 見つかりました</div>${rows}`;
  }
  const r = S.parseSummaryText(text, parseOpts());
  const found = r.found.map((k) => S.FOUND_LABELS[k]).join('・');
  const many = S.looksMulti(text, parseOpts()) ? '<div class="small warn-a">何人分も入っているようです。何人もまとめて読むときは、入院患者の「＋ 登録・読み込む」→「まとめカルテから何人も登録」から読んでください。</div>' : '';
  return `<div class="small">読めた見出し：${found ? esc(found) : '<span class="warn-a">まだありません</span>'}</div>
    <div class="small ${r.complete ? 'muted' : 'warn-a'}">【おわり】：${r.complete ? 'あり（最後まで読めています）' : 'まだ読めていません（続きがあれば貼り足してください）'}</div>${many}`;
}

export const summaryImportScreen = {
  render({ id = '', mode = '' }) {
    const multi = !!MULTI[mode];
    const p = id ? findPatient(id) : null;
    if (id && !p) return `${header('まとめカルテ', '戻る')}${emptyState('患者が見つかりません')}`;
    const d = draftFor(id, mode);
    const text = d ? d.text : '';
    const intro = multi
      ? `<div class="card small">${mode === 'multiNew' ? '何人分ものまとめカルテから、入院患者をまとめて登録します。' : '何人分ものまとめカルテを、今いる入院患者にまとめて入れます（どの患者かは次の画面で選べます）。'}<div class="muted">1回に5人くらいまでが安全です（AI の答えが長いと途中で切れることがあります）。</div></div>`
      : p ? '' : '<div class="card muted small">まとめカルテから、入院患者を新しく登録します。</div>';
    return `${header(multi ? MULTI[mode] : 'まとめカルテの読み込み', p ? p.code : '入院患者')}
      ${intro}
      ${hospitalSteps(multi ? 'summaryMulti' : 'summary', multi ? '何人分かのまとめカルテ' : 'まとめカルテ')}
      ${step(3, 'ここに貼る', `<div class="muted small">答えが長いときは、何回かに分けて貼り足せます（重なっても大丈夫です）。</div>
        <textarea id="sm-text" class="mono" rows="10" placeholder="【MedPilot まとめ】&#10;【プロフィール】&#10;${multi ? '番号：1&#10;' : ''}年齢：82&#10;…&#10;【おわり】">${esc(text)}</textarea>
        <div class="grid2"><button class="btn2" data-act="smPaste">クリップボードから貼り足す</button><button class="btn3" data-act="smClear">全部消す</button></div>
        <div id="sm-status" class="stack">${statusHtml(text, mode)}</div>
        <div class="err" id="sm-err"></div>`)}
      <button class="btn" data-act="smParse" data-pid="${id}" data-mode="${mode}">読み込んで確認へ</button>`;
  },
  mount(app, { id = '', mode = '' }) {
    const ta = $('#sm-text');
    let timer = null;
    ta.addEventListener('input', () => {
      state.summaryDraft = { key: keyOf(id, mode), text: ta.value };
      clearTimeout(timer);
      timer = setTimeout(() => { const el = $('#sm-status'); if (el) el.innerHTML = statusHtml(ta.value, mode); }, 300);
    });
  },
  actions: {
    smPaste() { return pasteAppend('#sm-text'); },
    smClear() {
      const ta = $('#sm-text');
      const before = ta.value;
      if (!before) return;
      ta.value = '';
      ta.dispatchEvent(new Event('input'));
      ui.toast('消しました', () => { const t = $('#sm-text'); if (t) { t.value = before; t.dispatchEvent(new Event('input')); } });
    },
    smParse(ds) {
      const id = ds.pid || '';
      const mode = ds.mode || '';
      const text = $('#sm-text').value;
      if (MULTI[mode]) {
        const rs = S.parseSummaryMulti(text, parseOpts());
        if (!rs.length) return void ($('#sm-err').textContent = '読み取れる人がいませんでした。【MedPilot まとめ】から【おわり】までを貼ってください。');
        state.summaryDraft = { key: mode, text };
        state.bulkDraft = makeBulk(mode, rs, state.bulkDraft);
        go('summaryBulk', { mode });
        return;
      }
      const r = S.parseSummaryText(text, parseOpts());
      if (!r.count) {
        $('#sm-err').textContent = '読み取れる行がありませんでした。【MedPilot まとめ】から【おわり】までを貼ってください。';
        return;
      }
      const p = id ? findPatient(id) : M.newPatient({ code: '', location: 'inpatient', ...r.profile, ward: lastWard(r) }, state.meta.templates);
      const items = S.buildItems(r, p, state.meta);
      state.summaryDraft = { key: keyOf(id), text, result: r, items, course: S.courseText(r) };
      go('summaryConfirm', { id });
    },
  },
};

const lastWard = (r) => (r.wards && r.wards.length ? r.wards[r.wards.length - 1].ward : '');

// ---- 何人分も：下ごしらえ ----
const inpatients = () => state.patients.filter((p) => p.location === 'inpatient');

function itemsFor(person, mode) {
  if (mode === 'multiNew') return S.buildItems(person.r, M.newPatient({ code: '', location: 'inpatient', ...person.r.profile, ward: person.ward || lastWard(person.r) }, state.meta.templates), state.meta);
  const p = person.target ? findPatient(person.target) : null;
  return p ? S.buildItems(person.r, p, state.meta) : [];
}

// prev：貼り足して読み直したとき、前に入れたあだ名・病棟・担当などを（同じ番号の人に）引き継ぐ
function makeBulk(mode, rs, prev = null) {
  const match = mode === 'multiUpdate' ? S.matchPatients(rs, inpatients()) : [];
  const old = prev && prev.mode === mode ? prev.people : [];
  const people = rs.map((r, i) => {
    const o = old.find((x) => r.num !== null && x.r.num === r.num) || (r.num === null ? old[i] : null);
    const person = { r, course: S.courseText(r), courseOn: true, nickname: '', ward: lastWard(r), room: '', mine: null, encId: null, target: match[i] || '', auto: !!match[i], skip: false, items: [] };
    if (o) Object.assign(person, { nickname: o.nickname, ward: o.ward || person.ward, room: o.room, mine: o.mine, encId: o.encId, skip: o.skip, ...(o.target ? { target: o.target, auto: o.auto } : {}) });
    person.items = itemsFor(person, mode);
    return person;
  });
  return { mode, people };
}

const onCount = (person) => person.items.filter((it) => it.on).length + (person.course && person.courseOn ? 1 : 0);

// ---- 何人分も：一覧の画面 ----
function newCard(person, i) {
  const r = person.r;
  return `<div class="card stack bulk-card ${person.skip ? 'skip' : ''}" id="bc-${i}">
    <div class="row-between"><b>${esc(personLabel(r, i))}</b>${r.complete ? '' : chip('途中で切れています', 'r', 'bold')}</div>
    <div class="small">${esc(profileLine(r.profile) || 'プロフィールが読めませんでした')}</div>
    ${r.problems[0] ? `<div class="muted small">#1 ${esc(r.problems[0])}</div>` : ''}
    <label class="lbl" for="bn-${i}">あだ名</label><input id="bn-${i}" type="text" data-bf="nickname" data-bi="${i}" value="${esc(person.nickname)}" autocomplete="off" placeholder="本名を連想させない名前に">
    <div class="lbl">病棟・病室</div>${wardRoomFields(`b${i}`, person.ward, person.room)}
    <div class="lbl">担当</div>${mineSeg(person.mine, `bm${i}`)}
    <div class="grid2"><button class="btn2" data-act="bulkId" data-bi="${i}" id="bid-${i}">${person.encId ? 'ID 入力済（入れ直す）' : 'ID を入れる（あとでも可）'}</button><button class="btn2" data-act="bulkItems" data-bi="${i}">中身を見る（${onCount(person)}件）</button></div>
    <label class="ck-row"><input type="checkbox" data-bskip="${i}" ${person.skip ? 'checked' : ''}><span class="ck-body"><span>この人は登録しない</span></span></label>
  </div>`;
}

function updateCard(person, i) {
  const r = person.r;
  const list = M.sortInpatients(inpatients(), 'bed');
  const opt = (p) => `<option value="${p.id}" ${p.id === person.target ? 'selected' : ''}>${esc([p.code, p.bed, p.nickname, p.admitDate ? `入院${md(p.admitDate)}` : '', M.ageLabel(p.ageBand), M.SEX[p.sex]].filter(Boolean).join(' '))}</option>`;
  const note = person.target
    ? (person.auto ? '<div class="muted small">入院日・年代・性別が合う患者を選んでおきました。違っていれば選び直してください。</div>' : '')
    : '<div class="warn-a small">どの患者かを選んでください。</div>';
  return `<div class="card stack bulk-card ${person.skip ? 'skip' : ''}" id="bc-${i}">
    <div class="row-between"><b>${esc(personLabel(r, i))}</b>${r.complete ? '' : chip('途中で切れています', 'r', 'bold')}</div>
    <div class="small">${esc(profileLine(r.profile) || 'プロフィールが読めませんでした')}</div>
    ${r.problems[0] ? `<div class="muted small">#1 ${esc(r.problems[0])}</div>` : ''}
    <label class="lbl" for="bt-${i}">どの患者に入れる？</label>
    <select id="bt-${i}" data-bt="${i}"><option value="">選ぶ</option>${list.map(opt).join('')}</select>
    ${note}
    <button class="btn2" data-act="bulkItems" data-bi="${i}" ${person.target ? '' : 'disabled'}>中身を見る（${onCount(person)}件）</button>
    <label class="ck-row"><input type="checkbox" data-bskip="${i}" ${person.skip ? 'checked' : ''}><span class="ck-body"><span>この人は入れない</span></span></label>
  </div>`;
}

const goCount = (b) => b.people.filter((x) => !x.skip && (b.mode === 'multiNew' || x.target)).length;
const goLabel = (b) => (b.mode === 'multiNew' ? `${goCount(b)}人を入院患者に登録` : `${goCount(b)}人に入れる`);

export const summaryBulkScreen = {
  render({ mode }) {
    const b = state.bulkDraft;
    if (!b || b.mode !== mode) return `${header('まとめカルテ', '戻る')}${emptyState('読み込んだ内容がありません')}`;
    const isNew = mode === 'multiNew';
    const cut = b.people.some((x) => !x.r.complete);
    return `${header(MULTI[mode], '戻る')}
      <div class="card stack small">
        <div><b>${b.people.length}人分</b>を読み取りました。${isNew ? '1人ずつ、あだ名・病棟・病室と、担当か担当外かを入れてください。ID はあとからでも入れられます。' : '1人ずつ、どの患者の答えかを確かめてください。'}</div>
        <div class="muted">中身（薬・培養など）は全部入れる設定です。「中身を見る」で外せます。AI と読み取りは間違えることがあるので、数字と日付は見比べてください。</div>
        ${cut ? '<div class="warn-a">途中で切れている人がいます。続きを貼り足すか、その人は「登録しない」にしてください。</div>' : ''}
      </div>
      ${b.people.map((x, i) => (isNew ? newCard(x, i) : updateCard(x, i))).join('')}
      <div class="err" id="bulk-err"></div>
      <div class="grid2"><button class="btn2" data-act="back">戻って貼り足す</button><button class="btn" data-act="bulkSave" id="bulk-go">${esc(goLabel(b))}</button></div>`;
  },
  mount() {
    const b = state.bulkDraft;
    if (!b) return;
    const refresh = () => { const g = $('#bulk-go'); if (g) g.textContent = goLabel(b); };
    b.people.forEach((person, i) => {
      const nick = $(`#bn-${i}`);
      if (nick) nick.addEventListener('input', () => { person.nickname = nick.value; });
      const ward = $(`#b${i}-ward`);
      if (ward) ward.addEventListener('change', () => { person.ward = ward.value; });
      const room = $(`#b${i}-room`);
      if (room) room.addEventListener('input', () => { room.value = room.value.normalize('NFKC').replace(/\D/g, '').slice(0, 4); person.room = room.value; });
      const seg = $(`.seg[data-pick="bm${i}"]`);
      if (seg) seg.addEventListener('picked', (e) => { person.mine = e.detail.value === 'mine'; });
      const tgt = $(`#bt-${i}`);
      if (tgt) tgt.addEventListener('change', () => { person.target = tgt.value; person.auto = false; person.items = itemsFor(person, b.mode); render(); });
    });
    for (const ck of $$('input[data-bskip]')) {
      ck.addEventListener('change', () => {
        const person = b.people[Number(ck.dataset.bskip)];
        person.skip = ck.checked;
        const card = $(`#bc-${ck.dataset.bskip}`);
        if (card) card.classList.toggle('skip', ck.checked);
        refresh();
      });
    }
  },
  actions: {
    bulkItems(ds) { go('summaryConfirm', { bulk: Number(ds.bi) }); },
    async bulkId(ds) {
      const b = state.bulkDraft;
      const person = b && b.people[Number(ds.bi)];
      if (!person) return;
      if (!state.meta.idKeys) return ui.toast('合言葉が設定されていません。ID はあとで「編集」から入れてください');
      const id = await ui.custom(`<div class="sheet-title">${esc(personLabel(person.r, Number(ds.bi)))} の患者ID</div>
        <label class="lbl" for="i-id1">患者ID（8桁）</label><input id="i-id1" type="password" inputmode="numeric" autocomplete="off" maxlength="8" class="idinput">
        <label class="lbl" for="i-id2">もう一度入力</label><input id="i-id2" type="password" inputmode="numeric" autocomplete="off" maxlength="8" class="idinput">
        <div class="muted small">IDは暗号化して保存します。見るときは合言葉が必要です。</div>
        <div class="err" id="i-err"></div>
        <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="idOk">決める</button></div>`);
      if (!id) return;
      person.encId = await encryptId(state.meta.idKeys, id);
      const btn = $(`#bid-${ds.bi}`);
      if (btn) btn.textContent = 'ID 入力済（入れ直す）';
      ui.toast('ID を入れました（登録するときに保存します）');
    },
    async bulkSave(ds, el) {
      const b = state.bulkDraft;
      if (!b) return;
      const err = $('#bulk-err');
      const go2 = b.people.map((x, i) => ({ x, i })).filter(({ x }) => !x.skip);
      if (b.mode === 'multiNew') {
        const miss = go2.find(({ x }) => x.mine === null);
        if (miss) {
          err.textContent = `${personLabel(miss.x.r, miss.i)}：担当か担当外かを選んでください`;
          const c = $(`#bc-${miss.i}`);
          if (c) c.scrollIntoView({ block: 'center' });
          return;
        }
      } else {
        const ids = go2.filter(({ x }) => x.target).map(({ x }) => x.target);
        if (new Set(ids).size !== ids.length) return void (err.textContent = '同じ患者が2回選ばれています。選び直してください');
      }
      if (!go2.length) return void (err.textContent = b.mode === 'multiNew' ? '登録する人がいません' : '入れる人がいません');
      el.disabled = true;
      let people = 0;
      let total = 0;
      try {
        for (const { x } of go2) {
          const picked = new Set(x.items.filter((it) => it.on).map((it) => it.id));
          const course = x.course && x.courseOn ? x.course : null;
          if (b.mode === 'multiNew') {
            const pf = x.r.profile;
            const p = M.newPatient({
              code: randomCode(existingCodes()),
              encId: x.encId,
              nickname: x.nickname.trim(),
              ageBand: pf.ageBand,
              sex: pf.sex,
              ward: x.ward,
              room: x.room,
              disease: pf.disease || '',
              codeStatus: pf.codeStatus || 'unknown',
              weight: pf.weight || null,
              location: 'inpatient',
              admitDate: pf.admitDate || ymd(),
              mine: x.mine,
            }, state.meta.templates);
            await savePatient(p);
            await remember('diseases', p.disease);
            total += S.applyItems(p, x.items, picked, { course, fresh: true });
            await savePatient(p);
            people++;
          } else {
            const p = x.target ? findPatient(x.target) : null;
            if (!p) continue;
            total += S.applyItems(p, x.items, picked, { course });
            await savePatient(p);
            people++;
          }
        }
      } catch (e) {
        el.disabled = false;
        err.textContent = `途中でうまくいきませんでした：${e.message}`;
        return;
      }
      state.bulkDraft = null;
      state.summaryDraft = null;
      ui.toast(b.mode === 'multiNew' ? `${people}人を登録しました（まとめカルテから ${total}件）` : `${people}人に まとめカルテから ${total}件 入れました`);
      backTo('inList', { view: 'list' });
    },
  },
};

// ---- 確認（1人分。何人分のときは、その中の1人の中身） ----
const ckRow = (it) => `<label class="ck-row ${it.off ? 'off' : ''}"><input type="checkbox" data-iid="${it.id}" ${it.on ? 'checked' : ''} ${it.off ? 'disabled' : ''}><span class="ck-body"><span>${esc(it.text)}</span>${it.note ? `<span class="muted small">${esc(it.note)}</span>` : ''}</span></label>`;

function bulkPerson(bulk) {
  const b = state.bulkDraft;
  if (!b || bulk === undefined || bulk === null || bulk === '') return null;
  return b.people[Number(bulk)] || null;
}

export const summaryConfirmScreen = {
  render({ id = '', bulk }) {
    const person = bulkPerson(bulk);
    const isBulk = !!person;
    const d = isBulk ? { items: person.items, result: person.r, course: person.course } : draftFor(id);
    const p = isBulk ? (person.target ? findPatient(person.target) : null) : id ? findPatient(id) : null;
    if (!d || !d.items || (!isBulk && id && !p)) return `${header('まとめカルテの確認', '戻る')}${emptyState('読み込んだ内容がありません')}`;
    const r = d.result;
    const isNew = isBulk ? state.bulkDraft.mode === 'multiNew' : !id;
    const bySec = (s) => d.items.filter((it) => it.sec === s);
    const block = (s, extra = '') => {
      const list = bySec(s);
      if (!list.length) return '';
      return `${sec(S.SECTION_TITLES[s])}${extra}<div class="card ck-list">${list.map(ckRow).join('')}</div>`;
    };
    const courseOn = isBulk ? person.courseOn !== false : true;
    const course = d.course
      ? `${sec('経過のまとめ')}<div class="card stack">
          <label class="ck-row"><input type="checkbox" id="sm-course-on" ${courseOn ? 'checked' : ''}><span class="ck-body"><span>2枚目の「経過のまとめ」に入れる</span>${p && p.summaryText ? '<span class="muted small">今のまとめは置き換わります</span>' : ''}</span></label>
          <textarea id="sm-course" rows="10">${esc(d.course)}</textarea>
          <div class="muted small">ここで直せます。</div></div>`
      : '';
    const skipped = r.skipped.length
      ? `<details class="card rev"><summary>読めなかった行（${r.skipped.length}）</summary><div class="mono small">${esc(r.skipped.slice(0, 40).join('\n'))}</div></details>`
      : '';
    const lead = isBulk
      ? `${esc(personLabel(r, Number(bulk)))}${p ? `（${esc(p.code)} ${esc(p.nickname)}）` : ''}の中身です。入れないものはチェックを外して、「決める」で一覧に戻ります。`
      : `読み取った内容です。入れないものはチェックを外してください。${isNew ? '次の画面で、あだ名・病棟・病室・ID を入れて登録します。' : '保存するまで、何も変わりません。'}`;
    const buttons = isBulk
      ? `<button class="btn" data-act="smBulkPick" data-bi="${bulk}">決める（一覧に戻る）</button>`
      : `<div class="grid2"><button class="btn2" data-act="back">戻って貼り足す</button>${isNew ? '<button class="btn" data-act="smNext">次へ：登録する</button>' : `<button class="btn" data-act="smSave" data-pid="${p.id}">保存する</button>`}</div>`;
    return `${header('まとめカルテの確認', isBulk ? '一覧' : p ? p.code : '戻る')}
      <div class="card stack small">
        <div>${lead}</div>
        <div class="muted">AI と iPhone の読み取りは間違えることがあります。数字と日付はカルテと見比べてください。</div>
        ${r.complete ? '' : '<div class="warn-a">最後の【おわり】が読めていません。続きがあるときは「戻って貼り足す」から足してください。</div>'}
      </div>
      ${isNew ? `${sec('プロフィール')}<div class="card small">${esc(profileLine(r.profile)) || '<span class="muted">読み取れませんでした</span>'}<div class="muted small">${isBulk ? '登録するときに入れます。' : '登録の画面に入れておきます（直せます）。'}</div></div>` : block('profile')}
      ${block('problems')}
      ${course}
      ${block('wards')}
      ${block('o2')}
      ${block('meds')}
      ${block('cultures')}
      ${block('devices')}
      ${block('nutrition')}
      ${block('ic')}
      ${block('plans', `<div class="warn-a small">${esc(TASK_NAME_NOTE)}</div>`)}
      ${skipped}
      ${buttons}`;
  },
  actions: {
    async smSave(ds) {
      const d = draftFor(ds.pid);
      const p = findPatient(ds.pid);
      if (!d || !p) return;
      const { picked, course } = readPicks();
      const n = S.applyItems(p, d.items, picked, { course });
      await savePatient(p);
      state.summaryDraft = null;
      ui.toast(n ? `まとめカルテから ${n}件 入れました` : '入れるものがありませんでした');
      back(2);
      await afterChange(p);
    },
    smNext() {
      const d = draftFor('');
      if (!d) return;
      Object.assign(d, readPicks());
      go('register', { to: 'in', summary: 1 });
    },
    smBulkPick(ds) {
      const person = bulkPerson(ds.bi);
      if (!person) return back();
      const { picked } = readPicks();
      for (const it of person.items) if (it.apply) it.on = picked.has(it.id);
      const on = $('#sm-course-on');
      if (on) { person.courseOn = on.checked; person.course = $('#sm-course').value; }
      back();
    },
  },
};

function readPicks() {
  const picked = new Set($$('input[data-iid]').filter((x) => x.checked).map((x) => x.dataset.iid));
  const on = $('#sm-course-on');
  const course = on && on.checked ? $('#sm-course').value : null;
  return { picked, course };
}

// 登録の画面から：読み込んだものを新しい患者に入れる（入れた数を返す）
export function applyDraftToNew(p) {
  const d = draftFor('');
  if (!d || !d.items || !d.picked) return 0;
  const n = S.applyItems(p, d.items, d.picked, { course: d.course === undefined ? null : d.course, fresh: true });
  state.summaryDraft = null;
  return n;
}
export const draftProfile = () => { const d = draftFor(''); return d && d.result ? d.result.profile : null; };
export const draftWard = () => { const d = draftFor(''); return d && d.result ? lastWard(d.result) : ''; };

// ---- 2枚目の「経過のまとめ」欄 ----
export function summaryBlock(p) {
  const body = p.summaryText
    ? `<div class="sum-text">${esc(p.summaryText)}</div>${p.summaryAt ? `<div class="muted tiny">${md(ymd(new Date(p.summaryAt)))} 更新</div>` : ''}`
    : '<div class="muted small">まだありません（上の「まとめカルテを読み込む」から入れられます）</div>';
  return `${sec('経過のまとめ', `<button class="mini" data-act="editSummary" data-pid="${p.id}">${p.summaryText ? '書き直す' : '＋ 書く'}</button>`)}<div class="card">${body}</div>`;
}
export const summaryButton = (p) => `<button class="btn2" data-act="openSummaryImport" data-pid="${p.id}">まとめカルテを読み込む</button>`;

export const summaryActions = {
  openSummaryImport(ds) { go('summaryImport', { id: ds.pid }); },
  async editSummary(ds) {
    const p = findPatient(ds.pid);
    if (!p) return;
    const v = await ui.custom(`<div class="sheet-title">経過のまとめ</div>
      <textarea id="sum-edit" rows="12">${esc(p.summaryText || '')}</textarea>
      <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="summaryOk">決定</button></div>`);
    if (v === null || v === undefined) return;
    const before = { t: p.summaryText, at: p.summaryAt };
    p.summaryText = v;
    p.summaryAt = v ? Date.now() : null;
    await savePatient(p);
    render();
    if (!v && before.t) ui.toast('経過のまとめを消しました', async () => { p.summaryText = before.t; p.summaryAt = before.at; await savePatient(p); render(); });
  },
  summaryOk() { ui.resolveSheet($('#sum-edit').value.trim()); },
  showTemplate(ds) {
    const t = TEMPLATES[ds.k];
    if (!t) return;
    ui.sheet(`<div class="sheet-title">病院の AI のテンプレート（${esc(t.title)}）</div>
      <div class="muted small">病院の AI に「${esc(t.tag)}」という名前でテンプレートとして一度登録してください。中に患者さんの情報は入っていません。</div>
      <textarea class="mono" rows="14" readonly data-autofocus="no">${esc(t.text())}</textarea>
      <div class="grid2"><button class="btn3" data-act="sheetCancel">閉じる</button><button class="btn" data-act="copyTemplate" data-k="${ds.k}">コピー</button></div>`);
  },
  async copyTemplate(ds) {
    const t = TEMPLATES[ds.k];
    try { await navigator.clipboard.writeText(t.text()); ui.toast('コピーしました'); } catch (e) { ui.toast('自動でコピーできませんでした。文を長押しで選んでコピーしてください'); }
  },
};
