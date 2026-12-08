// 患者とタスクの決まりごと（画面に依存しない部分）

import { uuid, ymd, dayKey, diffDays, addDays, parseYmd, md, esc } from './util.js';
import { openCultures, clinicalCount, endOpenMeds, todayClinical, cultureTitle, medFinalLabel, cultureOpen, cultureDue, medFinal, endMed } from './meds.js';
import { endOpenFeeds } from './nutrition.js';

// ---- ひな形（設定で編集できる。ここは最初の値） ----
export const DEFAULT_TEMPLATES = {
  er: [
    { label: '血液検査', kind: 'lab', steps: 3 },
    { label: '画像', kind: 'image', steps: 3 },
    { label: '心電図', kind: 'ecg', steps: 3 },
    { label: 'コンサルト', kind: 'consult', steps: 3 },
    { label: '家族IC', kind: 'ic', steps: 2 },
  ],
  admit: ['入院決定', '診療計画書', '翌日以降の採血オーダー', '翌日以降のXpオーダー', 'リハビリオーダー', '持参薬確認', '食事オーダー', '安静度', 'CODEの確認', '紹介元への返書'],
  home: ['処方', '次回受診の案内', '紹介状'],
  transfer: ['紹介状', '画像CD', '転院先への連絡', '搬送の手配'],
  death: ['死亡診断書'],
  discharge: ['退院サマリー', '紹介元への返書', '退院処方', '次回外来の予約'],
};

export const TEMPLATE_NAMES = {
  er: '救急外来の基本リスト',
  admit: '入院（救急科）のリスト',
  home: '帰宅のリスト',
  transfer: '転院のリスト',
  death: '死亡のリスト',
  discharge: '退院のリスト',
};

export const ER_ENDINGS = {
  home: { label: '帰宅', list: 'home' },
  admit_er: { label: '入院（救急科）', list: 'admit' },
  admit_other: { label: '入院（他科）', list: null },
  transfer: { label: '転院', list: 'transfer' },
  death: { label: '死亡', list: 'death' },
};

export const IN_ENDINGS = {
  discharge: { label: '退院', list: 'discharge' },
  transfer: { label: '転院', list: 'transfer' },
  transfer_dept: { label: '転科', list: null },
  death: { label: '死亡', list: 'death' },
};

export const GROUP_TITLES = {
  admit: '入院の手続き',
  home: '帰宅の準備',
  transfer: '転院の準備',
  death: '死亡時の手続き',
  discharge: '退院の準備',
};

export const DEVICE_TYPES = ['CV', 'Aライン', '尿カテ', '胃管', 'ドレーン', '挿管チューブ'];

// 病棟（選択肢）と病室（数字）
export const WARDS = ['ICU', 'HCU2', 'HCU1', '2E', '2W', '3E', '3W', '4E', '4W', '5E', '5W', '6E', '6W', '7W', 'ER'];
export function bedLabel(ward, room) {
  if (!ward) return room || '';
  return room ? `${ward}-${room}` : ward;
}
const WARD_RE = new RegExp(`^(${[...WARDS].sort((a, b) => b.length - a.length).join('|')})[-\\s]?(\\d*)$`);
export function parseBed(bed) {
  const m = String(bed || '').normalize('NFKC').toUpperCase().match(WARD_RE);
  return m ? { ward: m[1], room: m[2] } : { ward: '', room: '' };
}
// 病棟の名前をそろえる（「icu」「4e病棟」→「ICU」「4E」）。わからなければ ''
export function wardName(s) {
  const t = String(s || '').normalize('NFKC').toUpperCase().replace(/\s/g, '').replace(/病棟$/, '');
  return WARDS.includes(t) ? t : '';
}

// ---- 担当（入院患者だけ。入っていない人は担当として扱う） ----
export const isMine = (p) => p.mine !== false;

// だれか（0.19.0〜）：あだ名が主役、識別番号は小さく。あだ名がなければ病室・ブース、それもなければ識別番号
// 画面の中だけ。通知に出すのは今までどおり識別番号（あだ名は外に出さない）
export const whoName = (p) => p.nickname || p.bed || p.code;
export function whoHtml(p) {
  const main = whoName(p);
  const rest = [p.nickname ? p.bed : '', main === p.code ? '' : p.code].filter(Boolean);
  return `<b class="who-n">${esc(main)}</b>${rest.length ? `<span class="who-s">${rest.map(esc).join('　')}</span>` : ''}`;
}
export const MINE_LABEL = (p) => (isMine(p) ? '担当' : '担当外');

// ---- 病棟の流れ（転棟） ----
// p.wardLog = [{ ward, from }]（from はその病棟に移った日。古い順）。部屋だけの移動は残さない
// まだ記録がない人は「入院日から今の病棟」とする
export function wardLog(p) {
  if (Array.isArray(p.wardLog) && p.wardLog.length) return p.wardLog;
  const ward = p.ward || parseBed(p.bed).ward;
  if (!ward || ward === 'ER' || !p.admitDate) return [];
  return [{ ward, from: p.admitDate }];
}
function tidyLog(log) {
  const out = [];
  for (const e of [...log].filter((x) => x.ward && x.from).sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))) {
    const last = out[out.length - 1];
    if (last && last.from === e.from) { last.ward = e.ward; continue; }
    if (last && last.ward === e.ward) continue;
    out.push({ ward: e.ward, from: e.from });
  }
  return out;
}
// 今の病棟・病室を p.ward / p.room / p.bed に合わせる
function syncWard(p, room) {
  const log = p.wardLog || [];
  const last = log[log.length - 1];
  if (!last) return;
  if (last.ward !== p.ward) p.room = room !== undefined ? room : '';
  else if (room !== undefined) p.room = room;
  p.ward = last.ward;
  p.bed = bedLabel(p.ward, p.room);
}
// 転棟する（date の日に ward へ）
export function transferWard(p, { ward, room = '', date = today() }) {
  p.wardLog = tidyLog([...wardLog(p), { ward, from: date }]);
  syncWard(p, room);
}
// まとめカルテから：病棟の流れを置き換える。keepCurrent なら今の病棟（登録の画面で選んだもの）を最後の病棟にする
export function setWardLog(p, log, { keepCurrent = false } = {}) {
  let out = tidyLog(log.map((e) => ({ ward: e.ward, from: e.from })));
  if (!out.length) return;
  const last = out[out.length - 1];
  if (keepCurrent && p.ward && p.ward !== 'ER' && last.ward !== p.ward) {
    last.ward = p.ward;
    out = tidyLog(out);
    p.wardLog = out;
    return;
  }
  p.wardLog = out;
  syncWard(p);
}
// 病棟の流れを直す（i 番目の病棟・日付を変える／消す）
export function editWardLog(p, i, change) {
  const log = wardLog(p).map((e) => ({ ...e }));
  if (!log[i]) return;
  if (change === null) log.splice(i, 1);
  else Object.assign(log[i], change);
  p.wardLog = tidyLog(log);
  syncWard(p);
}
// 入力の直し：今の病棟の名前だけ変える（転棟の記録は足さない）
export function fixCurrentWard(p, ward, room = '') {
  if (Array.isArray(p.wardLog) && p.wardLog.length) {
    p.wardLog = tidyLog(p.wardLog.map((e, i, a) => (i === a.length - 1 ? { ...e, ward } : e)));
  }
  p.ward = ward;
  p.room = room;
  p.bed = bedLabel(ward, room);
}
// 期間の一覧：[{ ward, from, to }]（to は次の病棟に移った日。今の病棟は null）
export function wardPeriods(p) {
  const log = wardLog(p);
  return log.map((e, i) => ({ ward: e.ward, from: e.from, to: log[i + 1] ? log[i + 1].from : null }));
}
// その日に転棟したもの [{ from: 前の病棟, to: 新しい病棟 }]
export function transfersOn(p, day) {
  const log = wardLog(p);
  const out = [];
  for (let i = 1; i < log.length; i++) if (log[i].from === day) out.push({ from: log[i - 1].ward, to: log[i].ward });
  return out;
}

// 今日の採血（4つの状態）
export const BLOOD = {
  unknown: { text: '未確認', short: '採血 未確認', tone: 'b' },
  none: { text: 'なし', short: '採血 なし', tone: 'g' },
  yes: { text: 'あり（確認未）', short: '採血 確認未', tone: 'a' },
  done: { text: 'あり（確認済）', short: '採血 確認済', tone: 'ok' },
  // 0.23.0〜 前もってオーダーしてある日（採血の予定日）は自動で「オーダー済」。TODO には出さない（ユーザー：「元々オーダーしてる血液検査がある時は血液検査確認いらない」）
  order: { text: 'オーダー済', short: '採血 オーダー済', tone: 'a' },
};
export const bloodOpen = (v) => v === 'unknown' || v === 'yes';
// 今日の Xp（0.20.0〜）：採血と同じ4つの状態。予定を入れ忘れていても気づけるように、毎日「未確認」から
// Xp のタスクが今日あるときは 'task'（そのタスクで見るので、確認の行は出さない）
export const XP = {
  unknown: { text: '未確認', short: 'Xp 未確認', tone: 'b' },
  none: { text: 'なし', short: 'Xp なし', tone: 'g' },
  yes: { text: 'あり（確認未）', short: 'Xp 確認未', tone: 'a' },
  done: { text: 'あり（確認済）', short: 'Xp 確認済', tone: 'ok' },
};
// 毎日の確認（回診のほか）：f → 名前と状態の表
export const DAILY_CHECKS = { blood: { label: '今日の採血', table: BLOOD }, xp: { label: '今日の Xp', table: XP } };
export const CHECK_FIELDS = ['blood', 'xp'];
export const DEVICE_WARN_DAYS = 14;
export const IC_WARN_DAYS = 7;

export const OUTLOOKS = { thisweek: '今週', nextweek: '来週', over2w: '2週以上', unknown: '未定' };

export const CODE_STATUS = { full: 'Full', dnar: 'DNAR', partial: '一部制限', unknown: '未確認' };

export const AGE_BANDS = ['0', '10', '20', '30', '40', '50', '60', '70', '80', '90', '100'];
export function ageLabel(b) {
  if (b === '0') return '10歳未満';
  if (b === '100') return '100歳以上';
  return b ? `${b}代` : '';
}
export const ageButton = (b) => (b === '0' ? '0〜9' : b === '100' ? '100〜' : `${b}代`);
export const SEX = { M: '男性', F: '女性' };

// ---- タスク ----
export function newTask({ label, steps = 2, kind = 'free', group = 'er', dueDate = null }) {
  return { id: uuid(), label, steps: steps === 3 ? 3 : 2, kind, group, state: 'todo', dueDate, createdAt: Date.now(), doneAt: null };
}

// 3段階：未 → オーダー済（結果待ち）→ 確認済（0.9.0 で「結果あり（確認待ち）」はなくした。古い 'resulted' はオーダー済として扱う）
const ORDER = { 3: ['todo', 'ordered', 'done'], 2: ['todo', 'done'] };
export const STEP_TOTAL = (t) => (ORDER[t.steps] || ORDER[2]).length - 1;
const stateOf = (t) => (t.state === 'resulted' ? 'ordered' : t.state);

export function nextState(t) {
  if (t.state === 'none') return 'todo';
  const o = ORDER[t.steps] || ORDER[2];
  const i = o.indexOf(stateOf(t));
  return i >= 0 && i < o.length - 1 ? o[i + 1] : t.state;
}

export function prevState(t) {
  if (t.state === 'none') return 'todo';
  const o = ORDER[t.steps] || ORDER[2];
  const i = o.indexOf(stateOf(t));
  return i > 0 ? o[i - 1] : t.state;
}

export function setState(t, s) {
  t.state = s;
  t.doneAt = s === 'done' || s === 'none' ? Date.now() : null;
}

export const isOpen = (t) => t.state !== 'done' && t.state !== 'none';
// 行の並び（0.19.0〜・患者ページ）：まだのもの（未・待ち）を上、済・なしを下。その中の順はそのまま
export const openFirst = (tasks) => [...tasks.filter(isOpen), ...tasks.filter((t) => !isOpen(t))];

// タップしたときに出す選択肢
export function stateChoices(t) {
  const consult = t.kind === 'consult';
  if (t.steps === 3) {
    return [
      ['todo', '未'],
      ['ordered', consult ? '依頼済（返事待ち）' : 'オーダー済（結果待ち）'],
      ['done', '確認済'],
      ['none', 'なし'],
    ];
  }
  return [['todo', '未'], ['done', '済'], ['none', 'なし']];
}

// 長い表示（患者ページ用）。tone: r=まだ, a=待ち, g=済・なし
export function stateInfo(t) {
  const consult = t.kind === 'consult';
  switch (t.state) {
    case 'none': return { text: 'なし', tone: 'g' };
    case 'done': return { text: t.steps === 3 ? '確認済' : '済', tone: 'ok' };
    case 'ordered':
    case 'resulted': return { text: consult ? '返事待ち' : '結果待ち', tone: 'a' };
    default: return { text: '未', tone: 'b' };
  }
}

// 短い表示（一覧のチップ用）
export function shortState(t) {
  switch (t.state) {
    case 'none': return 'なし';
    case 'done': return '済';
    case 'ordered':
    case 'resulted': return t.kind === 'consult' ? '返事待ち' : '結果待ち';
    default: return '未';
  }
}

const SHORT_LABEL = { 血液検査: '血液', コンサルト: 'コンサル' };
export function shortLabel(label) {
  const m = String(label).match(/^(.+?)[（(](.+)[）)]$/);
  if (m) return m[2];
  return SHORT_LABEL[label] || label;
}

export const stepCount = (t) => {
  const o = ORDER[t.steps] || ORDER[2];
  return t.state === 'none' ? 0 : Math.max(0, o.indexOf(stateOf(t)));
};

// 古い「結果あり（確認待ち）」をオーダー済に直す（変えたら true）
export function migrateResulted(p) {
  let changed = false;
  for (const t of p.tasks || []) if (t.state === 'resulted') { t.state = 'ordered'; changed = true; }
  return changed;
}

// ---- 患者 ----
export function newPatient(fields, templates) {
  const inpatient = fields.location === 'inpatient';
  return {
    id: uuid(),
    code: fields.code,
    encId: fields.encId || null,
    nickname: fields.nickname || '',
    ageBand: fields.ageBand || '',
    sex: fields.sex || '',
    ward: fields.ward || '',
    room: fields.room || '',
    mine: inpatient ? fields.mine !== false : true,
    wardLog: inpatient && fields.ward && fields.ward !== 'ER' ? [{ ward: fields.ward, from: fields.admitDate || ymd() }] : [],
    o2: [],
    bed: bedLabel(fields.ward, fields.room) || fields.bed || '',
    disease: fields.disease || '',
    weight: Number(fields.weight) > 0 ? Number(fields.weight) : null,
    codeStatus: fields.codeStatus || 'unknown',
    location: inpatient ? 'inpatient' : 'er',
    visitDate: ymd(),
    admitDate: inpatient ? fields.admitDate || ymd() : null,
    tasks: inpatient ? [] : templates.er.map((x) => newTask({ label: x.label, steps: x.steps, kind: x.kind, group: 'er' })),
    labs: [],
    notes: [],
    problems: [],
    devices: [],
    meds: [],
    cultures: [],
    feeds: [],
    oral: [],
    intake: {},
    handoffMemo: '',
    summaryText: '',
    summaryAt: null,
    bloodDays: [],
    daily: {},
    lastICDate: null,
    outlook: null,
    transferStart: null,
    ending: null,
    registeredAt: Date.now(),
    updatedAt: Date.now(),
    manualOrder: Date.now(),
    createdBy: 'me',
  };
}

export const today = () => ymd();

// 今日やるべきタスク（予定日が未来のものは除く）
export const isDueNow = (t) => !t.dueDate || t.dueDate <= today();
export const openTasks = (p) => p.tasks.filter((t) => isOpen(t) && isDueNow(t));
export const futureTasks = (p) =>
  p.tasks.filter((t) => isOpen(t) && t.dueDate && t.dueDate > today()).sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1));

// 毎日のチェック（回診・今日の採血・今日の Xp）
// 今日の Xp（0.20.0〜）：Xp のタスク（「胸部Xp」なども）がその日にあれば 'task'、なければ「未確認」。自分で選んだあとはそのまま
// 今日の採血（0.23.0〜 Xp と同じ考え）：採血・血液検査のタスクがその日にあれば 'task'（確認の行は出さない）、
// 採血の予定日（p.bloodDays・前もってオーダー）なら「オーダー済」（TODO に出さない）、どちらもなければ「未確認」
// その日のタスクか：日付つきはその日。日付なしは、未（TODO に出ている）・その日に作った・その日に済んだ・入院した日の救急外来のもの
const onDay = (ms, key) => !!ms && dayKey(new Date(ms)) === key;
export const taskOnDay = (p, t, key = dayKey()) => t.group !== 'admit' && t.state !== 'none' && (t.dueDate ? t.dueDate === key
  : t.state === 'todo' || onDay(t.createdAt, key) || onDay(t.doneAt, key) || (t.group === 'er' && p.admitDate === key));
const xpWord = (s) => /Xp|XP|X線|レントゲン/.test(String(s || '').normalize('NFKC'));
const bloodWord = (s) => /採血|血液検査/.test(String(s || '').normalize('NFKC'));
export const xpTaskOn = (p, key = dayKey()) => (p.tasks || []).some((t) => xpWord(t.label) && taskOnDay(p, t, key));
export const bloodTaskOn = (p, key = dayKey()) => (p.tasks || []).some((t) => bloodWord(t.label) && taskOnDay(p, t, key));
export const bloodAuto = (p, key = dayKey()) => (bloodTaskOn(p, key) ? 'task' : (p.bloodDays || []).includes(key) ? 'order' : 'unknown');
// 記録（自分で選んだもの）と自動の値から、今日の採血を決める。オーダーのある日は「なし」「確認済」だけ記録を使う
function bloodOf(stored, auto) {
  if (auto !== 'unknown') return stored === 'none' || stored === 'done' ? stored : auto;
  return stored === 'none' || stored === 'yes' || stored === 'done' ? stored : 'unknown';
}
export function dailyGet(p, key = dayKey()) {
  const d = (p.daily && p.daily[key]) || {};
  return { ...d, visit: d.visit || 'todo', blood: bloodOf(d.blood, bloodAuto(p, key)), xp: d.xp || (xpTaskOn(p, key) ? 'task' : 'unknown') };
}

// ---- 採血の予定日・何日かまとめて作るタスク（0.8.0〜） ----
export const isBloodName = (s) => ['血液検査', '採血'].includes(String(s || '').normalize('NFKC').replace(/\s/g, ''));
export const bloodDaysFrom = (p, key = dayKey()) => (p.bloodDays || []).filter((d) => d >= key).sort();

// 採血の予定日を決め直す（今日より前は30日分だけ残す）。予定日の今日の採血は自動で「オーダー済」（0.23.0〜）
// 今日を足したら「なし」の記録を消す。今日を外したら「あり（確認未）」「オーダー済」の記録を消す（未確認に戻る）
export function setBloodDays(p, dates, key = dayKey()) {
  const was = (p.bloodDays || []).includes(key);
  const past = (p.bloodDays || []).filter((d) => d < key && d >= addDays(key, -30));
  const next = [...new Set(dates.filter((d) => d >= key))].sort();
  p.bloodDays = [...past, ...next];
  const rec = p.daily && p.daily[key];
  if (!rec) return;
  if (next.includes(key) && !was && rec.blood === 'none') delete rec.blood;
  else if (!next.includes(key) && was && (rec.blood === 'yes' || rec.blood === 'order')) delete rec.blood;
}

// 入院の手続きの「翌日以降の採血オーダー」を済にする（採血の日を選んだとき）
export const isAdmitBlood = (t) => t.group === 'admit' && /採血/.test(t.label);
export function markAdmitBlood(p) {
  const t = (p.tasks || []).find((x) => isAdmitBlood(x) && isOpen(x));
  if (t) setState(t, 'done');
  return !!t;
}

// Xp（0.8.1〜）：入院の手続きの「翌日以降のXpオーダー」から日を選ぶと、日ごとに「Xp」のタスク（オーダー済）を作る
export const XP_LABEL = 'Xp';
export const isXpName = (s) => /^(Xp|XP|X線|レントゲン)/.test(String(s || '').normalize('NFKC').trim());
export const isAdmitXp = (t) => t.group === 'admit' && !/採血/.test(t.label) && /Xp|XP|X線|レントゲン/.test(String(t.label).normalize('NFKC'));
export const xpDatesFrom = (p, key = dayKey()) => [...new Set((p.tasks || []).filter((t) => t.group !== 'admit' && isXpName(t.label) && isOpen(t) && t.dueDate && t.dueDate >= key).map((t) => t.dueDate))].sort();
export function markAdmitXp(p) {
  const t = (p.tasks || []).find((x) => isAdmitXp(x) && isOpen(x));
  if (t) setState(t, 'done');
  return !!t;
}

// 同じ名前の日付つきタスクの日を決め直す（外した日の分は消す・足した日の分は作る）。消したタスクを返す
export function setTaskDates(p, { label, steps = 3, kind = 'image', group = 'inpatient', dates = [], match }, key = dayKey()) {
  const same = match || ((t) => t.label === label);
  const hit = (t) => t.group !== 'admit' && same(t) && isOpen(t) && t.dueDate && t.dueDate >= key;
  const cur = new Set(p.tasks.filter(hit).map((t) => t.dueDate));
  const keep = new Set(dates);
  const removed = p.tasks.filter((t) => hit(t) && !keep.has(t.dueDate));
  p.tasks = p.tasks.filter((t) => !removed.includes(t));
  addDatedTasks(p, { label, steps, kind, group, dates: dates.filter((d) => d >= key && !cur.has(d)) });
  return removed;
}

// 日付つきのタスクを何日分か作る。3段階のものは「オーダー済（結果待ち）」から始める
export function addDatedTasks(p, { label, steps = 2, kind = 'free', group = 'inpatient', dates = [] }) {
  const made = [];
  for (const d of [...new Set(dates)].sort()) {
    const t = newTask({ label, steps, kind, group, dueDate: d });
    if (t.steps === 3) t.state = 'ordered';
    p.tasks.push(t);
    made.push(t);
  }
  return made;
}
export const taskKind = (label) => (/^(Xp|X線|レントゲン|CT|MRI|エコー)/i.test(String(label).normalize('NFKC').trim()) ? 'image' : 'free');

// 段階を名前から自動で決める（0.10.2〜）：前にその名前で使った段階、なければ検査・画像・コンサルトは3段階
export function defaultSteps(label, remembered = {}) {
  const name = String(label || '').normalize('NFKC').trim();
  if (remembered[name] === 2 || remembered[name] === 3) return remembered[name];
  if (/提出|説明|IC|返書|確認$/.test(name)) return 2;
  return /(Xp|XP|X線|レントゲン|CT|MRI|エコー|心電図|ECG|採血|血液検査|コンサル)|検査$/i.test(name) ? 3 : 2;
}

// ---- 時刻つきの TODO（0.17.0〜） ----
// t.dueAt：その時刻（ms）。「未」のあいだだけ時刻を出して、その時刻に通知する（オーダー済・済・なしになったら出さない）
export const hasTime = (t) => !!(t && t.dueAt) && t.state === 'todo';
export const timeLate = (t, now = Date.now()) => hasTime(t) && t.dueAt <= now;
export const clockOf = (ms) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
// 表示：今日なら「16:00」、明日なら「明日 9:00」、ほかは「12/5 9:00」
export function timeText(ms, now = Date.now()) {
  const d = ymd(new Date(ms));
  const t0 = ymd(new Date(now));
  if (d === t0) return clockOf(ms);
  if (d === addDays(t0, 1)) return `明日 ${clockOf(ms)}`;
  return `${md(d)} ${clockOf(ms)}`;
}
// 時刻の指定 → その時刻（ms）。spec：{ h, m }（何時何分）か { rel: 分 }（◯分後）。day：日付を書いたとき（YYYY-MM-DD）
// 日付なしの「何時」は、今から6時間前〜18時間後のうちのその時刻（夜勤中の「2時」は今夜、16時を少し過ぎて「16時」なら今日の16時）
export function timeAt(spec, day = null, now = Date.now()) {
  if (!spec) return null;
  if (spec.rel != null) return day || !(Number(spec.rel) > 0) ? null : now + Math.round(Number(spec.rel)) * 60000;
  const h = Number(spec.h);
  const m = Number(spec.m) || 0;
  if (!(h >= 0 && h <= 24 && m >= 0 && m < 60)) return null;
  const d = day ? parseYmd(day) : new Date(now);
  d.setHours(h, m, 0, 0);
  let at = d.getTime();
  if (day) return at;
  while (at < now - 6 * 3600000) at += 86400000;
  while (at >= now + 18 * 3600000) at -= 86400000;
  return at;
}
// タスクの日付を変える。時刻があれば、同じ時刻のまま新しい日へ（日付を外したら、近いほうのその時刻）
export function moveTaskDate(t, date) {
  if (t.dueAt) {
    const o = new Date(t.dueAt);
    t.dueAt = timeAt({ h: o.getHours(), m: o.getMinutes() }, date || null);
  }
  t.dueDate = date || null;
}

// 丸いチェックを押したときの次の状態：未 → 次の段階、済 → 1つ戻す、なし → 未
export function quickNext(t) {
  if (t.state === 'done') return t.steps === 3 ? 'ordered' : 'todo';
  if (t.state === 'none') return 'todo';
  return nextState(t);
}

// ---- まとめて足す（0.11.0〜：まとめてTODO・1行で入れる・TODO のセット） ----
// items：[{ label, steps, dates: null か ['YYYY-MM-DD', …], blood, time }]
// dates が null なら今日のタスク（日付なし）。日付つきは3段階なら「オーダー済」から（カレンダーと同じ）
// 同じ日に同じ名前のタスク（未・待ち）がもうあれば足さない。採血（入院患者）は「今日の採血」の予定日にする
// time（0.17.0〜、{ h, m } か { rel }）：時刻つきは「未」から。同じ日に同じ名前の「未」があれば、それに時刻を付ける（採血も時刻つきならタスク）
const sameName = (s) => String(s || '').normalize('NFKC').trim();
export function addPlanItems(p, items, key = dayKey(), now = Date.now()) {
  const r = { added: 0, skipped: 0 };
  const group = p.location === 'inpatient' ? 'inpatient' : p.location === 'followup' ? 'followup' : 'er';
  const inp = p.location === 'inpatient';
  for (const it of items) {
    const name = sameName(it.label);
    if (!name) continue;
    const dates = it.dates ? [...new Set(it.dates)].filter((d) => d >= key).sort() : null;
    if (dates && !dates.length) continue;
    if (it.time) {
      const steps = it.steps === 3 ? 3 : 2;
      for (const d of dates || [null]) {
        const at = timeAt(it.time, d, now);
        if (!at) { r.skipped++; continue; }
        const todo = p.tasks.find((t) => sameName(t.label) === name && t.state === 'todo' && t.group !== 'admit'
          && (d ? t.dueDate === d || (d === key && !t.dueDate) : !t.dueDate || t.dueDate <= key));
        if (todo) {
          if (todo.dueAt === at) { r.skipped++; continue; }
          todo.dueAt = at;
        } else {
          const t = newTask({ label: it.label, steps, kind: taskKind(it.label), group, dueDate: d });
          t.dueAt = at;
          p.tasks.push(t);
        }
        r.added++;
      }
      continue;
    }
    if (it.blood && inp) {
      const days = dates || [key];
      const cur = bloodDaysFrom(p, key);
      const fresh = days.filter((d) => !cur.includes(d));
      r.skipped += days.length - fresh.length;
      if (fresh.length) {
        setBloodDays(p, [...cur, ...fresh], key);
        markAdmitBlood(p);
        r.added += fresh.length;
      }
      continue;
    }
    const same = (t) => sameName(t.label) === name && isOpen(t) && t.group !== 'admit';
    const steps = it.steps === 3 ? 3 : 2;
    const kind = taskKind(it.label);
    if (!dates) {
      if (p.tasks.some((t) => same(t) && (!t.dueDate || t.dueDate <= key))) r.skipped++;
      else { p.tasks.push(newTask({ label: it.label, steps, kind, group })); r.added++; }
      continue;
    }
    for (const d of dates) {
      if (p.tasks.some((t) => same(t) && (t.dueDate === d || (d === key && !t.dueDate)))) { r.skipped++; continue; }
      addDatedTasks(p, { label: it.label, steps, kind, group, dates: [d] });
      r.added++;
    }
    if (inp && isXpName(it.label)) markAdmitXp(p);
  }
  return r;
}

// TODO のセット：set = { id, name, items: [{ label, offset（0＝その日・1＝翌日…）, steps }] }
// bases：「その日」にする日（カレンダーで選んだ日。何日でも）。null なら今日（その日の分は今日のタスク）
export function expandSet(set, bases = null, key = dayKey()) {
  const out = [];
  for (const x of (set && set.items) || []) {
    if (!sameName(x.label)) continue;
    const off = Math.max(0, Number(x.offset) || 0);
    const dates = bases && bases.length ? bases.map((b) => addDays(b, off)) : off ? [addDays(key, off)] : null;
    out.push({ label: x.label, steps: x.steps === 3 ? 3 : 2, dates, blood: isBloodName(x.label) });
  }
  return out;
}
export const OFFSET_TEXT = (n) => (!n ? 'その日' : n === 1 ? '翌日' : n === 7 ? '1週間後' : n === 14 ? '2週間後' : `${n}日後`);
// セットの中で選べる日（「その日」から何日後か）
export const SET_OFFSETS = [0, 1, 2, 3, 4, 5, 6, 7, 10, 14];
// 0.24.0〜 セットを作る画面は名前ごとに1行（1つの名前に何日でも。例：血液検査を翌日・2日後）
// set.items は今までどおり1日1つ（{ label, offset, steps }）。行 → [{ label, steps, offsets: [1, 2] }]
export function setRows(set) {
  const out = [];
  const by = new Map();
  for (const x of (set && set.items) || []) {
    const k = sameName(x.label);
    if (!k) continue;
    const off = Math.max(0, Number(x.offset) || 0);
    let r = by.get(k);
    if (!r) { r = { label: x.label, steps: x.steps === 3 ? 3 : 2, offsets: [] }; by.set(k, r); out.push(r); }
    if (!r.offsets.includes(off)) r.offsets.push(off);
  }
  for (const r of out) r.offsets.sort((a, b) => a - b);
  return out;
}
// 行 → set.items（日が早い順。日がなければ「その日」）
export function setFromRows(rows) {
  const items = [];
  for (const r of rows || []) {
    if (!sameName(r.label)) continue;
    const offs = [...new Set((r.offsets && r.offsets.length ? r.offsets : [0]).map((n) => Math.max(0, Number(n) || 0)))].sort((a, b) => a - b);
    for (const offset of offs) items.push({ label: r.label, offset, steps: r.steps === 3 ? 3 : 2 });
  }
  return items;
}
// 「翌日・2日後」
export const offsetsText = (offs) => (offs && offs.length ? [...new Set(offs)].sort((a, b) => a - b).map(OFFSET_TEXT).join('・') : 'その日');
// セットの使い先（0.17.0〜）：'er'＝救急外来（中身は全部「その日」）、'in'＝入院患者（前からのセットは入院）
export const setWhere = (s) => (s && s.where === 'er' ? 'er' : 'in');
export const setsFor = (sets, where) => (sets || []).filter((s) => setWhere(s) === where);
export const whereOf = (p) => (p && p.location === 'inpatient' ? 'in' : 'er');
// 救急外来のセットの見本（0.17.0 で1回だけ足す。中身は見本なので、使う人が直す前提）
export const ER_SAMPLE_SETS = [
  { name: '胸痛（見本）', items: [['心電図', 3], ['血液検査', 3], ['胸部Xp', 3], ['トロポニン再検', 3], ['心エコー', 3]] },
  { name: '腹痛（見本）', items: [['血液検査', 3], ['尿検査', 3], ['腹部エコー', 3], ['腹部CT', 3]] },
  { name: '発熱（見本）', items: [['血液検査', 3], ['血液培養2セット', 2], ['尿検査', 3], ['尿培養', 2], ['胸部Xp', 3]] },
  { name: '意識障害（見本）', items: [['血糖', 2], ['血液ガス', 2], ['血液検査', 3], ['頭部CT', 3], ['心電図', 3]] },
];
export const erSampleSets = () => ER_SAMPLE_SETS.map((s) => ({ id: uuid(), name: s.name, where: 'er', items: s.items.map(([label, steps]) => ({ label, offset: 0, steps })) }));
// セットの中身を短く（例：その日 採血・Xp ／ 翌日 採血）
export function setSummary(set) {
  const by = new Map();
  for (const x of (set && set.items) || []) {
    const off = Math.max(0, Number(x.offset) || 0);
    if (!by.has(off)) by.set(off, []);
    by.get(off).push(x.label);
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([n, ls]) => `${OFFSET_TEXT(n)} ${ls.join('・')}`).join(' ／ ');
}
// 患者のタスクからセットの中身を作る：いちばん早い日を「その日」にして、ほかはその何日後か
// list：[{ label, steps, date }]（date が null なら今日）
export function setItemsFrom(list, key = dayKey()) {
  const rows = list.map((x) => ({ ...x, date: x.date || key }));
  if (!rows.length) return [];
  const base = rows.reduce((m, x) => (x.date < m ? x.date : m), rows[0].date);
  const seen = new Set();
  const out = [];
  for (const x of rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    const offset = Math.max(0, diffDays(x.date, base));
    const k = `${sameName(x.label)}#${offset}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ label: x.label, offset, steps: x.steps === 3 ? 3 : 2 });
  }
  return out;
}

// 1枚目の「予定」：同じ名前の予定をまとめて1行に（採血の予定日も1行）
export function planGroups(p, keep = () => true, key = dayKey()) {
  const groups = new Map();
  for (const t of futureTasks(p).filter(keep)) {
    const k = String(t.label).normalize('NFKC').trim();
    if (!groups.has(k)) groups.set(k, { key: k, label: t.label, dates: [], tasks: [] });
    const g = groups.get(k);
    g.tasks.push(t);
    if (!g.dates.includes(t.dueDate)) g.dates.push(t.dueDate);
  }
  const out = [...groups.values()];
  const blood = (p.bloodDays || []).filter((d) => d > key).sort();
  if (blood.length && p.location === 'inpatient') out.push({ key: '__blood', label: '血液検査', dates: blood, tasks: [], blood: true });
  return out.sort((a, b) => (a.dates[0] < b.dates[0] ? -1 : a.dates[0] > b.dates[0] ? 1 : 0));
}

export function dailySet(p, field, value, key = dayKey()) {
  p.daily = p.daily || {};
  const old = p.daily[key] || {};
  const rec = { ...dailyGet(p, key), [field]: value };
  // 今日の Xp・今日の採血（0.23.0〜）は、自分で選んだときだけ残す（選ぶ前は、タスク・採血の予定日があるかどうかで毎回決める）
  if (field !== 'xp' && !old.xp) delete rec.xp;
  if (field !== 'blood') { if (old.blood) rec.blood = old.blood; else delete rec.blood; }
  p.daily[key] = rec;
  // 古い記録は 14 日分だけ残す
  const keys = Object.keys(p.daily).sort();
  while (keys.length > 14) delete p.daily[keys.shift()];
}

// メインプロブレム：Problem List の #1、なければ登録した病名
export function mainProblem(p) {
  const first = (p.problems || [])[0];
  if (first) return `#1 ${first}`;
  return p.disease || '';
}

// 入っていない項目（ID・あだ名・年代・性別）があるか
export const missingInfo = (p) => !p.encId || !p.nickname || !p.ageBand || !p.sex;

export function openCount(p) {
  let n = openTasks(p).length;
  if (p.location !== 'past') n += clinicalCount(p);
  if (p.location === 'inpatient') {
    const d = dailyGet(p);
    if (d.visit === 'todo' && isMine(p)) n++;
    for (const f of CHECK_FIELDS) if (bloodOpen(d[f])) n++;
    if (isMine(p)) n += entryChecks(p).filter((e) => e.open).length;
  }
  return n;
}

// 一覧の「残り」チップの色：未があれば赤、待ちだけなら黄
export function remainTone(p) {
  const open = openTasks(p);
  if (p.location === 'inpatient') {
    const d = dailyGet(p);
    if ((d.visit === 'todo' && isMine(p)) || d.blood === 'unknown' || d.xp === 'unknown') return 'b';
  }
  if (open.some((t) => t.state === 'todo')) return 'b';
  if (p.location !== 'past' && clinicalCount(p)) return 'b';
  return openCount(p) ? 'a' : 'g';
}

export const hospitalDay = (p) => (p.admitDate ? diffDays(today(), p.admitDate) + 1 : null);

export function icDays(p, day = today()) {
  const base = p.lastICDate || p.admitDate;
  return base ? diffDays(day, base) : null;
}
// 延ばした家族IC のアラーム：延ばしたあとに IC をしたら（前回の日が変わったら）無効
export const icSnoozeUntil = (p) => (p.icSnooze && p.icSnooze.base === (p.lastICDate || null) ? p.icSnooze.until : null);
export const icOver = (p, day = today()) => p.location === 'inpatient' && !p.ending && icDays(p, day) !== null && icDays(p, day) >= IC_WARN_DAYS;
export const icWarnOn = (p, day = today()) => icOver(p, day) && !(icSnoozeUntil(p) && day < icSnoozeUntil(p));
export const icWarn = (p) => icWarnOn(p);
export function snoozeIc(p, until) {
  p.icSnooze = { until, base: p.lastICDate || null };
}
// 家族IC のタスク（0.23.0〜 名前でも：「家族IC」「IC」「病状説明」「ムンテラ」。ICU などは入れない）
export const isIcTask = (t) => !!t && (t.kind === 'ic' || /(^|家族|病状)IC(?![A-Za-z])|病状説明|ムンテラ/.test(String(t.label || '').normalize('NFKC')));
// 明日以降の IC の予定（まだのもの）
export const icPlans = (p, key = dayKey()) => (p.tasks || []).filter((t) => isIcTask(t) && isOpen(t) && t.dueDate && t.dueDate > key);
// 家族IC をした日を入れる（0.23.0〜 前の日も。ユーザー：「IC日程を前にした時に事後で入力できるようにして欲しい」）
// 前回の IC の日を date に。IC のタスクのうち今日までのもの（日付なしも）と、plans で渡した予定を済にする。済にしたタスクを返す
export function recordIc(p, date, plans = [], key = dayKey()) {
  p.lastICDate = date;
  const hit = (p.tasks || []).filter((t) => isIcTask(t) && isOpen(t) && (!t.dueDate || t.dueDate <= key || plans.includes(t)));
  for (const t of hit) setState(t, 'done');
  return hit;
}

export const deviceDay = (d, day = today()) => diffDays(d.removedDate || day, d.insertedDate) + 1;
export const deviceOver = (d, day = today()) => !d.removedDate && deviceDay(d, day) >= DEVICE_WARN_DAYS;
// 延ばしたデバイスのアラーム（d.warnFrom の日からまた出す）
export const deviceSnoozed = (d, day = today()) => deviceOver(d, day) && !!d.warnFrom && day < d.warnFrom;
export const deviceWarnOn = (d, day = today()) => deviceOver(d, day) && !deviceSnoozed(d, day);
export const deviceWarn = (d) => deviceWarnOn(d);
export const activeDevices = (p) => (p.devices || []).filter((d) => !d.removedDate);

// 延ばす日の選択肢（今日から 1・3・7 日後）
export const SNOOZE_DAYS = [1, 3, 7];

// ---- 残っている TODO（0.9.0〜・一覧の「残りTODO」とメニューの数） ----
// 今やることだけ：未のタスク（期限切れも）・回診 未・今日の採血（未確認・あり確認未）・培養の確認・抗菌薬の最終日・
// 家族IC 7日超・デバイス 14日超。結果待ち（オーダー済）と明日以降の予定は入れない
// ---- 入力の確認（0.26.0〜・入院患者）：退院・転院／検査値を入れる／薬・栄養 ----
// ユーザー：「退院、転院もtodoリストにあげたい（1度済みにしたらもう未にならないように、転帰が常に記載されてる状態）」
// 「検査値が手間・クスリ栄養を入れるのが手間・todoで上がるようにしといてもらったら毎日入力できるかも」。答えは全部おすすめ：
// 退院・転院は担当の人だけ TODO に出す（見込みか転院調整を入れたら済。未定も済）。検査値は採血の日だけ（読み込んだら済）。
// 薬・栄養は毎日1行「変わりない？」（変わりなし／直した）。終わり方を選んだ人には出さない
export const ENTRY_FIELDS = ['discharge', 'lab', 'medfeed'];
export const dischargeSet = (p) => !!(p.outlook || p.transferStart);
export function dischargeText(p) {
  const parts = [];
  if (p.transferStart) parts.push(`転院調整中（${md(p.transferStart)}〜）`);
  if (p.outlook) parts.push(p.outlook === 'unknown' ? '退院 未定' : `${OUTLOOKS[p.outlook]} 退院の見込み`);
  return parts.join('・') || '未入力';
}
// 採血の日：今日の採血が あり・確認済・オーダー済、または採血のタスクがある日
export const isBloodDay = (p, key = dayKey()) => ['yes', 'done', 'order', 'task'].includes(dailyGet(p, key).blood);
// その日に検査値を入れた（検査の日付がその日か、その日に読み込んだ）
export const labEnteredOn = (p, key = dayKey()) => (p.labs || []).some((l) => l.date === key || (l.importedAt && dayKey(new Date(l.importedAt)) === key));
// 今の状態を並べる：{ f, label, sub, open, state, tone }。担当外の人は退院・転院だけ（患者ページに出す。TODO には出さない）
export function entryChecks(p, key = dayKey()) {
  if (p.location !== 'inpatient' || p.ending) return [];
  const out = [];
  const L = { discharge: '退院・転院', lab: '検査値を入れる', medfeed: '薬・栄養' };
  out.push(dischargeSet(p)
    ? { f: 'discharge', label: L.discharge, open: false, state: dischargeText(p), tone: 'ok' }
    : { f: 'discharge', label: L.discharge, open: true, state: '未入力', tone: 'b' });
  if (!isMine(p)) return out;
  const d = dailyGet(p, key);
  if (isBloodDay(p, key)) {
    if (labEnteredOn(p, key)) out.push({ f: 'lab', label: L.lab, open: false, state: '読み込み済', tone: 'ok' });
    else if (d.lab === 'skip') out.push({ f: 'lab', label: L.lab, open: false, state: '今日は入れない', tone: 'g' });
    else out.push({ f: 'lab', label: L.lab, sub: '採血の日', open: true, state: '未', tone: 'b' });
  }
  if (d.medfeed === 'same' || d.medfeed === 'changed') out.push({ f: 'medfeed', label: L.medfeed, open: false, state: d.medfeed === 'same' ? '変わりなし' : '直した', tone: 'ok' });
  else out.push({ f: 'medfeed', label: L.medfeed, sub: '変わりない？', open: true, state: '未', tone: 'b' });
  return out;
}
// 毎日の記録（lab・medfeed）を変える。null で消す（未に戻す）
export function entrySet(p, f, value, key = dayKey()) {
  p.daily = p.daily || {};
  const rec = { ...(p.daily[key] || {}) };
  if (value == null) delete rec[f];
  else rec[f] = value;
  p.daily[key] = rec;
}
// 退院見込み・転院調整を入れる。一度入れたら「未入力」には戻さない（転院調整をやめたら、見込みがなければ「未定」にする）
export function setOutlook(p, v) {
  if (!OUTLOOKS[v]) return;
  if (!dischargeSet(p) || p.outlook !== v) p.dischargeAt = Date.now();
  p.outlook = v;
}
export function setTransfer(p, date) {
  if (date) {
    if (!dischargeSet(p) || p.transferStart !== date) p.dischargeAt = Date.now();
    p.transferStart = date;
    return;
  }
  p.transferStart = null;
  if (!p.outlook) p.outlook = 'unknown';
}

export function remainingItems(p, key = dayKey()) {
  const out = [];
  if (p.location === 'inpatient') {
    const d = dailyGet(p, key);
    // 担当外の人は毎日は見ないので、回診は出さない（患者ページでは押せる）
    if (d.visit === 'todo' && isMine(p)) out.push({ type: 'daily', f: 'visit', label: '回診', state: '未', tone: 'b' });
    for (const f of CHECK_FIELDS) {
      const c = DAILY_CHECKS[f];
      if (bloodOpen(d[f])) out.push({ type: 'daily', f, label: c.label, state: c.table[d[f]].text, tone: c.table[d[f]].tone });
    }
  }
  const rank = (t) => (t.group === 'admit' ? 0 : GROUP_TITLES[t.group] ? 1 : 2);
  // 時刻つき（0.17.0〜）は時刻の早い順に前へ。時刻を過ぎたら赤（TODO のカードでは赤が上）
  const tasks = (p.tasks || []).filter((t) => t.state === 'todo' && isDueNow(t)).sort((a, b) => rank(a) - rank(b) || (a.dueAt || Infinity) - (b.dueAt || Infinity));
  const now = Date.now();
  for (const t of tasks) {
    const sub = t.group === 'admit' ? '入院の手続き' : GROUP_TITLES[t.group] || '';
    const late = t.dueDate && t.dueDate < today();
    const tl = t.dueAt ? timeText(t.dueAt, now) : '';
    const tLate = timeLate(t, now);
    out.push({ type: 'task', id: t.id, label: t.label, sub, state: late ? '期限切れ' : tl || '未', tone: late || tLate ? 'r' : 'b', timeLate: tLate });
  }
  const c = todayClinical(p);
  for (const x of c.cultures) out.push({ type: 'culture', id: x.id, label: `${cultureTitle(x)} 確認`, state: x.due < today() ? '確認日超え' : '確認', tone: x.due < today() ? 'r' : 'b' });
  for (const m of c.meds) out.push({ type: 'med', id: m.id, label: medFinalLabel(m), state: '確認', tone: medFinal(m) === 'over' ? 'r' : 'b' });
  if (icWarn(p)) out.push({ type: 'ic', label: '家族IC', state: `${icDays(p)}日前`, tone: 'r' });
  if (p.location === 'inpatient') for (const dv of activeDevices(p).filter(deviceWarn)) out.push({ type: 'device', id: dv.id, label: dv.type, state: `留置${deviceDay(dv)}日目`, tone: 'r' });
  // 0.26.0〜 入力の確認（担当の人だけ）
  if (isMine(p)) for (const e of entryChecks(p, key)) if (e.open) out.push({ type: 'entry', f: e.f, label: e.label, sub: e.sub || '', state: e.state, tone: e.tone });
  return out;
}
export const remainingCount = (patients) => patients.reduce((n, p) => n + remainingItems(p).length, 0);

// TODO のカードの中の並び（0.15.0〜）：赤（期限切れ・警告）を上に。ほかは今までの順のまま
export const redFirst = (items) => items.map((it, i) => [it, i]).sort((a, b) => (a[0].tone === 'r' ? 0 : 1) - (b[0].tone === 'r' ? 0 : 1) || a[1] - b[1]).map(([it]) => it);

// ---- 全部済（0.15.0〜・TODO の患者カードのボタン） ----
// 今日の残りのうち、1タップで済にできるものを全部済にする。{ done, left } を返す
// タスク → 済（3段階は確認済）、回診 → 済、採血 あり（確認未）→ 確認済、家族IC → 今日した、抗菌薬の最終日 → 今日で終了
// 残すもの：採血 未確認・培養・デバイス・予定日数を過ぎた抗菌薬（1つに決められないので、選んでもらう）
export const canMarkDone = (p, it, key = dayKey()) => it.type === 'task' || it.type === 'ic'
  || (it.type === 'entry' && it.f === 'medfeed')
  || (it.type === 'daily' && (it.f === 'visit' || dailyGet(p, key)[it.f] === 'yes'))
  || (it.type === 'med' && (p.meds || []).some((m) => m.id === it.id && medFinal(m) === 'final'));
export function markAllDone(p, key = dayKey()) {
  let done = 0;
  let left = 0;
  for (const it of remainingItems(p, key)) {
    if (!canMarkDone(p, it, key)) { left++; continue; }
    if (it.type === 'task') {
      const t = (p.tasks || []).find((x) => x.id === it.id);
      if (!t) continue;
      setState(t, 'done');
      if (isIcTask(t)) p.lastICDate = ymd();
      done++;
    } else if (it.type === 'daily' && it.f === 'visit') {
      dailySet(p, 'visit', 'done', key);
      done++;
    } else if (it.type === 'daily') {
      dailySet(p, it.f, 'done', key);
      done++;
    } else if (it.type === 'ic') {
      p.lastICDate = ymd();
      done++;
    } else if (it.type === 'entry') {
      entrySet(p, it.f, 'same', key);
      done++;
    } else if (it.type === 'med') {
      endMed((p.meds || []).find((x) => x.id === it.id), ymd());
      done++;
    }
  }
  return { done, left };
}

// ---- 全部済にする（0.18.0〜・TODO の画面。休みの日・忙しかった日に） ----
// 0.21.0〜 見出し（入院（担当）・入院（担当外）・救急外来）ごとにも押せる。今日の TODO に出ているものだけ：
// タスク（期限切れも）→ 済（3段階は確認済）、回診（担当）→ 済、今日の採血・今日の Xp → 確認済（未確認も。ユーザー：「血液検査とかX線とかもすべて」）
// 残すもの：記録が変わるもの（家族IC・抗菌薬・培養・デバイス）。明日以降の予定と結果待ち（TODO に出ていない）はそのまま
// { done, left } を返す。apply=false なら数えるだけ
export function markEverythingDone(p, key = dayKey(), apply = true) {
  let done = 0;
  let left = 0;
  for (const it of remainingItems(p, key)) {
    const t = it.type === 'task' ? (p.tasks || []).find((x) => x.id === it.id) : null;
    if (t && !isIcTask(t)) {
      if (apply) setState(t, 'done');
      done++;
    } else if (it.type === 'daily') {
      if (apply) dailySet(p, it.f, 'done', key);
      done++;
    } else if (it.type === 'entry' && it.f === 'medfeed') {
      // 0.26.0〜 薬・栄養は「変わりなし」に。退院・転院と検査値は残す（記録が変わるので）
      if (apply) entrySet(p, 'medfeed', 'same', key);
      done++;
    } else left++;
  }
  return { done, left };
}

// ---- 今日済んだもの（0.15.0〜・TODO の画面のいちばん下。畳んで出す） ----
// 朝6時から済ませたもの：タスク（済・なし）・回診・採血（確認済・なし）・家族IC・培養の確認・抗菌薬の終了・デバイスの抜去
export function doneTodayItems(p, key = dayKey()) {
  const isToday = (ms) => !!ms && dayKey(new Date(ms)) === key;
  const out = [];
  let icTask = false;
  for (const t of p.tasks || []) {
    if ((t.state === 'done' || t.state === 'none') && isToday(t.doneAt)) {
      if (isIcTask(t) && t.state === 'done') icTask = true;
      out.push({ type: 'task', id: t.id, label: t.label, state: stateInfo(t).text, tone: t.state === 'done' ? 'ok' : 'g', at: t.doneAt });
    }
  }
  if (p.location === 'inpatient') {
    const d = dailyGet(p, key);
    if (d.visit === 'done') out.push({ type: 'daily', f: 'visit', label: '回診', state: '済', tone: 'ok' });
    for (const f of CHECK_FIELDS) {
      const c = DAILY_CHECKS[f];
      if (d[f] === 'done' || d[f] === 'none') out.push({ type: 'daily', f, label: c.label, state: c.table[d[f]].text, tone: d[f] === 'done' ? 'ok' : 'g' });
    }
    // 0.26.0〜 入力の確認：今日入れたもの（退院・転院は今日決めたときだけ）
    for (const e of entryChecks(p, key)) {
      if (e.open || (e.f === 'discharge' && !isToday(p.dischargeAt))) continue;
      out.push({ type: 'entry', f: e.f, label: e.label, state: e.state, tone: e.tone });
    }
  }
  if (!icTask && p.lastICDate && p.lastICDate >= key) out.push({ type: 'ic', label: '家族IC', state: '今日した', tone: 'ok' });
  for (const c of p.cultures || []) if (!cultureOpen(c) && c.doneAt && c.doneAt >= key) out.push({ type: 'culture', id: c.id, label: `${cultureTitle(c)} 確認`, state: c.stage === 'negative' ? '陰性' : '済', tone: 'ok' });
  for (const m of p.meds || []) if (m.end && m.end >= key && m.end <= today()) out.push({ type: 'med', id: m.id, label: `${m.name} 終了`, state: '済', tone: 'ok' });
  for (const d of p.devices || []) if (d.removedDate && d.removedDate >= key && d.removedDate <= today()) out.push({ type: 'device', id: d.id, label: `${d.type} 抜去`, state: '済', tone: 'ok' });
  return out;
}

// ---- まとめて延ばす（0.12.0〜）：残りTODO のうち、延ばせるもの ----
// 回診・今日の採血は毎日のもの、抗菌薬の最終日は延ばすと予定日数が変わるので入れない
export const POSTPONE_TYPES = ['task', 'ic', 'device', 'culture'];
export const postponable = (p, key = dayKey()) => remainingItems(p, key).filter((it) => POSTPONE_TYPES.includes(it.type));

// 1つを until（YYYY-MM-DD）に延ばす。延ばせたら true
export function postponeItem(p, it, until) {
  if (it.type === 'task') {
    const t = (p.tasks || []).find((x) => x.id === it.id);
    if (!t) return false;
    moveTaskDate(t, until);
    return true;
  }
  if (it.type === 'ic') { snoozeIc(p, until); return true; }
  if (it.type === 'device') {
    const d = (p.devices || []).find((x) => x.id === it.id);
    if (!d) return false;
    d.warnFrom = until;
    return true;
  }
  if (it.type === 'culture') {
    const c = (p.cultures || []).find((x) => x.id === it.id);
    if (!c) return false;
    c.due = until;
    return true;
  }
  return false;
}

// ---- 明日の予定（0.12.0〜・残りTODO の「明日」）：明日あらたに TODO に出るもの。見るだけ ----
// 採血の予定・日付つきのタスク（延ばしたものも）・培養の確認日・抗菌薬の最終日・明日で14日のデバイス・明日で7日の家族IC
export function tomorrowItems(p, key = dayKey()) {
  const t1 = addDays(key, 1);
  const out = [];
  if (p.location === 'inpatient' && (p.bloodDays || []).includes(t1)) out.push({ type: 'blood', label: '採血', state: '予定', tone: 'a' });
  for (const t of p.tasks || []) {
    if (!isOpen(t) || t.dueDate !== t1 || isDueNow(t)) continue;
    const sub = t.group === 'admit' ? '入院の手続き' : GROUP_TITLES[t.group] || '';
    const ordered = t.state === 'ordered' || t.state === 'resulted';
    out.push({ type: 'task', id: t.id, label: t.label, sub, state: ordered ? 'オーダー済' : hasTime(t) ? clockOf(t.dueAt) : '未', tone: ordered ? 'a' : 'b' });
  }
  for (const c of p.cultures || []) {
    if (cultureOpen(c) && c.due === t1 && !cultureDue(c)) out.push({ type: 'culture', id: c.id, label: `${cultureTitle(c)} 確認`, state: '確認', tone: 'b' });
  }
  for (const m of p.meds || []) {
    if (medFinal(m, t1) === 'final' && !medFinal(m)) out.push({ type: 'med', id: m.id, label: `${m.name} 最終日`, state: `${m.planDays}/${m.planDays}日目`, tone: 'b' });
  }
  if (icWarnOn(p, t1) && !icWarn(p)) out.push({ type: 'ic', label: '家族IC', state: `前回から${icDays(p, t1)}日`, tone: 'r' });
  if (p.location === 'inpatient') {
    for (const d of activeDevices(p)) {
      if (deviceWarnOn(d, t1) && !deviceWarn(d)) out.push({ type: 'device', id: d.id, label: d.type, state: `留置${deviceDay(d, t1)}日目`, tone: 'r' });
    }
  }
  return out;
}
export const tomorrowCount = (patients, key = dayKey()) => patients.reduce((n, p) => n + tomorrowItems(p, key).length, 0);

// ---- 今日の進み具合（0.13.0〜・ホームの円形グラフと患者カードの色の帯） ----
// done：今日済ませたもの（タスク・回診・採血の確認・培養の確認・家族IC）
// over：期限切れ・警告（赤）、todo：まだ（青）、wait：結果待ち（オーダー済で今日までのもの・採血 あり（確認未）・採血 オーダー済）
export function todayProgress(p, key = dayKey()) {
  const items = remainingItems(p, key);
  const isToday = (ms) => !!ms && dayKey(new Date(ms)) === key;
  let orderBlood = 0;
  let done = (p.tasks || []).filter((t) => t.state === 'done' && isToday(t.doneAt)).length;
  if (p.location === 'inpatient') {
    const d = dailyGet(p, key);
    if (d.visit === 'done' && isMine(p)) done++;
    for (const f of CHECK_FIELDS) if (d[f] === 'done') done++;
    if (d.blood === 'order') orderBlood = 1;
    // 0.26.0〜 入力の確認（担当）：検査値を読み込んだ・薬・栄養を見た・今日退院・転院を決めた
    if (isMine(p)) done += entryChecks(p, key).filter((e) => !e.open && e.tone === 'ok' && (e.f !== 'discharge' || isToday(p.dischargeAt))).length;
  }
  done += (p.cultures || []).filter((c) => !cultureOpen(c) && c.doneAt && c.doneAt >= key).length;
  if (p.lastICDate && p.lastICDate >= key && !(p.tasks || []).some((t) => isIcTask(t) && t.state === 'done' && isToday(t.doneAt))) done++;
  const ordered = (p.tasks || []).filter((t) => (t.state === 'ordered' || t.state === 'resulted') && isDueNow(t)).length;
  const over = items.filter((it) => it.tone === 'r').length;
  const waitItems = items.filter((it) => it.tone === 'a').length;
  const todo = items.length - over - waitItems;
  const wait = ordered + waitItems + orderBlood;
  return { done, over, todo, wait, left: items.length, total: done + over + todo + wait };
}

// 患者カードの左の色の帯：赤（期限切れ・警告）→ 青（やることあり）→ 黄（結果待ちだけ）→ 緑（今日の分が完了）→ 灰（なし）
export function statusOf(p, key = dayKey()) {
  const pr = todayProgress(p, key);
  if (pr.over) return 'r';
  if (pr.todo) return 'b';
  if (pr.wait) return 'a';
  if (pr.done) return 'ok';
  return 'none';
}

// ホームの円形グラフ：何人分かを足す
export function progressSum(patients, key = dayKey()) {
  const s = { done: 0, over: 0, todo: 0, wait: 0, left: 0, total: 0 };
  for (const p of patients) {
    const pr = todayProgress(p, key);
    for (const k of Object.keys(s)) s[k] += pr[k];
  }
  return s;
}

// ---- 終わり方 ----
export function endingLabel(p) {
  if (!p.ending) return '';
  const e = ER_ENDINGS[p.ending.type] || IN_ENDINGS[p.ending.type];
  if (!e) return '';
  if (p.ending.type === 'admit_other' && p.ending.dept) return `他科入院（${p.ending.dept}）`;
  return e.label;
}

export function applyEnding(p, type, templates, dept = '') {
  const table = p.location === 'inpatient' ? IN_ENDINGS : ER_ENDINGS;
  const e = table[type];
  p.ending = { type, at: today(), dept: dept || '', from: p.location };
  if (e.list) {
    for (const label of templates[e.list] || []) p.tasks.push(newTask({ label, steps: 2, kind: 'list', group: e.list }));
  }
}

export function cancelEnding(p) {
  if (!p.ending) return;
  const e = ER_ENDINGS[p.ending.type] || IN_ENDINGS[p.ending.type];
  if (e && e.list) p.tasks = p.tasks.filter((t) => t.group !== e.list || !(t.kind === 'list'));
  p.ending = null;
}

function listDone(p, type) {
  const e = ER_ENDINGS[type] || IN_ENDINGS[type];
  if (!e || !e.list) return true;
  return !p.tasks.some((x) => x.group === e.list && isOpen(x));
}

// タスクが動いたあとに次に何をするか
//   'toInpatient' 入院患者の画面へ / 'toFollowup' フォローへ / 'askPast' 過去の一覧へ（残すか聞く）
export function progress(p) {
  const allOpen = p.tasks.filter(isOpen);
  if (p.location === 'er' && p.ending) {
    const t = p.ending.type;
    if (t === 'admit_er') {
      const list = p.tasks.filter((x) => x.group === 'admit');
      if (list.length && !list.some(isOpen)) return 'toInpatient';
      return null;
    }
    if (t === 'home') {
      const list = p.tasks.filter((x) => x.group === 'home');
      if (list.some(isOpen)) return null;
      // 結果の出ていない培養もフォローへ
      return allOpen.length || openCultures(p).length ? 'toFollowup' : 'askPast';
    }
    // 他科入院は結果確認がすべて終わるまで待つ
    if (t === 'admit_other') return allOpen.length ? null : 'askPast';
    // 転院・死亡は、そのリストが終われば終わり
    return listDone(p, t) ? 'askPast' : null;
  }
  if (p.location === 'inpatient' && p.ending) {
    if (p.ending.type === 'transfer_dept') return 'askPast';
    return listDone(p, p.ending.type) ? 'askPast' : null;
  }
  if (p.location === 'followup') return allOpen.length || openCultures(p).length ? null : 'askPast';
  return null;
}

// フォローに移すもの（タスク＋結果の出ていない培養）の数
export const followupCount = (p) => p.tasks.filter(isOpen).length + openCultures(p).length;

// 救急外来から救急科に入院：その場で病棟・病室・入院日を入れて、すぐ入院患者へ
// 入院の手続きのリストは入院患者のページに出す
export function admitNow(p, templates, { ward, room, date, mine = true }) {
  p.ward = ward || '';
  p.room = room || '';
  p.bed = bedLabel(p.ward, p.room);
  for (const label of templates.admit || []) p.tasks.push(newTask({ label, steps: 2, kind: 'list', group: 'admit' }));
  p.location = 'inpatient';
  p.admitDate = date || today();
  p.mine = mine !== false;
  p.wardLog = p.ward && p.ward !== 'ER' ? [{ ward: p.ward, from: p.admitDate }] : [];
  p.ending = null;
  // 先に採血・Xp の日を選んであれば「翌日以降の採血オーダー」「翌日以降のXpオーダー」は済
  if (bloodDaysFrom(p).length) markAdmitBlood(p);
  if (xpDatesFrom(p).length) markAdmitXp(p);
}

export function moveToInpatient(p, mine = true) {
  p.location = 'inpatient';
  p.admitDate = p.ending ? p.ending.at : today();
  p.ending = null;
  p.mine = mine !== false;
  p.wardLog = p.ward && p.ward !== 'ER' ? [{ ward: p.ward, from: p.admitDate }] : [];
}

export function moveToFollowup(p, defaultDays = 3) {
  p.location = 'followup';
  p.homeDate = today();
  endOpenMeds(p, p.homeDate);
  endOpenFeeds(p, p.homeDate);
  for (const t of p.tasks) {
    if (isOpen(t)) {
      t.group = 'followup';
      if (!t.dueDate) {
        const d = new Date();
        d.setDate(d.getDate() + defaultDays);
        t.dueDate = ymd(d);
      }
    }
  }
}

// ---- 退院・転院・死亡（入院）：終わり方のリストが途中でも、入院患者の一覧から外す（0.12.1〜） ----
// 済んでいないものはフォローへ（期限は終わり方の日から7日後）。この先の予定（明日以降の日付つき）は「なし」に
export const LEAVE_ENDINGS = ['discharge', 'transfer', 'death'];
export const LEAVE_DUE_DAYS = 7;
export const canLeaveList = (p) => p.location === 'inpatient' && !!p.ending && LEAVE_ENDINGS.includes(p.ending.type);

export function leavePlan(p, days = LEAVE_DUE_DAYS) {
  const base = (p.ending && p.ending.at) || today();
  const list = p.ending ? (IN_ENDINGS[p.ending.type] || {}).list : null;
  const open = (p.tasks || []).filter(isOpen);
  const drop = open.filter((t) => t.group !== list && t.dueDate && t.dueDate > today());
  // 終わり方のリスト（退院サマリーなど）を先に
  const move = open.filter((t) => !drop.includes(t)).sort((a, b) => (a.group === list ? 0 : 1) - (b.group === list ? 0 : 1));
  return { move, drop, cultures: openCultures(p).length, due: addDays(base, days), base };
}

export function leaveInpatientList(p, days = LEAVE_DUE_DAYS) {
  const { move, drop, due, base } = leavePlan(p, days);
  for (const t of drop) setState(t, 'none');
  for (const t of move) {
    t.group = 'followup';
    if (!t.dueDate) t.dueDate = due;
  }
  p.location = 'followup';
  p.homeDate = base;
  endOpenMeds(p, base);
  endOpenFeeds(p, base);
}

export function moveToPast(p) {
  p.endedFrom = p.endedFrom || (p.ending ? p.ending.from : p.location);
  // 続いている薬は、その日（終わり方を選んだ日）で終了にする
  endOpenMeds(p, p.ending && p.ending.at ? p.ending.at : today());
  endOpenFeeds(p, p.ending && p.ending.at ? p.ending.at : today());
  p.location = 'past';
  p.endedAt = today();
}

// ---- 並び順 ----
export function sortEr(list) {
  return [...list].sort((a, b) => openCount(b) - openCount(a) || a.registeredAt - b.registeredAt);
}

export const IN_SORTS = { days: '入院日数の短い順', tasks: 'タスクが多い順', bed: 'ベッド順', manual: '手で並べる' };

export function sortInpatients(list, mode) {
  const arr = [...list];
  const coll = new Intl.Collator('ja', { numeric: true });
  if (mode === 'tasks') return arr.sort((a, b) => openCount(b) - openCount(a) || (a.admitDate < b.admitDate ? 1 : -1));
  if (mode === 'bed') return arr.sort((a, b) => coll.compare(a.bed || '', b.bed || ''));
  if (mode === 'manual') return arr.sort((a, b) => (a.manualOrder || 0) - (b.manualOrder || 0));
  return arr.sort((a, b) => (a.admitDate < b.admitDate ? 1 : a.admitDate > b.admitDate ? -1 : a.registeredAt - b.registeredAt));
}
