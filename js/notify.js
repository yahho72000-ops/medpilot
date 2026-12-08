// 通知（ntfy）：タスクのタイマーと朝のまとめ
// MedPilot から外に出る唯一のもの。中身は識別番号・タスク名・薬やデバイスの名前・検体だけ
// （あだ名・ベッド・年代・性別・病名・ID は出さない）

import { state, saveMeta } from './store.js';
import { ymd, addDays, parseYmd, diffDays, mdw, dayKey } from './util.js';
import * as M from './model.js';
import { cultureOpen, cultureTitle, medFinal, medDay } from './meds.js';

export const SERVER = 'https://ntfy.sh';
const cfg = () => state.meta.settings.notify;

// 受け取り先（topic）：推測されにくいランダムな名前
export function newTopic() {
  const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = crypto.getRandomValues(new Uint8Array(22));
  return `medpilot-${[...b].map((x) => chars[x % chars.length]).join('')}`;
}

export const canNotify = () => !!(cfg().on && cfg().topic && !state.demo);

// ---- 送る（電波がないときは覚えておいて、あとで送り直す） ----
let flushing = false;

async function saveQueue() {
  await saveMeta('notifyQueue');
}

function enqueue(op) {
  const q = state.meta.notifyQueue;
  // 同じ通知への古い指示は捨てる（新しいものだけ送る）
  state.meta.notifyQueue = q.filter((x) => !(x.seq === op.seq && x.topic === op.topic));
  state.meta.notifyQueue.push(op);
}

export async function publish({ seq, at = 0, title, message, priority = 3 }) {
  if (!canNotify()) return;
  enqueue({ kind: 'pub', topic: cfg().topic, seq, at, title, message, priority });
  await saveQueue();
  flush();
}

export async function cancel(seq, topic = cfg().topic) {
  if (!topic) return;
  enqueue({ kind: 'del', topic, seq });
  await saveQueue();
  flush();
}

async function send(op) {
  if (op.kind === 'del') {
    const r = await fetch(`${SERVER}/${encodeURIComponent(op.topic)}/${encodeURIComponent(op.seq)}`, { method: 'DELETE', cache: 'no-store', referrerPolicy: 'no-referrer' });
    return r.status;
  }
  const body = { topic: op.topic, title: op.title, message: op.message, priority: op.priority, sequence_id: op.seq };
  if (op.at && op.at > Date.now() + 20000) body.delay = String(Math.floor(op.at / 1000));
  const r = await fetch(`${SERVER}/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  });
  return r.status;
}

export async function flush() {
  if (flushing || !state.mainDb || !Array.isArray(state.meta.notifyQueue) || !state.meta.notifyQueue.length) return;
  flushing = true;
  try {
    while (state.meta.notifyQueue.length) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) break;
      const op = state.meta.notifyQueue[0];
      // 時間が過ぎた予約はやめる
      if (op.kind === 'pub' && op.at && op.at < Date.now() - 60000) {
        state.meta.notifyQueue = state.meta.notifyQueue.filter((x) => x !== op);
        continue;
      }
      let status;
      try {
        status = await send(op);
      } catch (e) {
        break; // 電波がない・つながらない → あとで
      }
      if (status === 429 || status >= 500) break; // 混んでいる → あとで
      // 送れた（または送っても意味のない指示）。送っているあいだに同じ通知への新しい指示が入ると、
      // 送ったものは列から外れているので、先頭ではなく「送ったもの」だけを外す（0.17.0 で直した）
      state.meta.notifyQueue = state.meta.notifyQueue.filter((x) => x !== op);
    }
  } finally {
    flushing = false;
    await saveQueue();
  }
}

export const pendingCount = () => (state.meta.notifyQueue || []).length;

// すぐ届くテスト通知
export async function sendTest() {
  const op = { kind: 'pub', topic: cfg().topic, seq: `test-${Date.now()}`, at: 0, title: 'MedPilot テスト', message: '通知のテストです。届いていれば設定は完了です。', priority: 3 };
  const status = await send(op);
  if (status >= 400) throw new Error(`送れませんでした（${status}）`);
}

// ---- タスクのタイマー ----
export const TIMER_KINDS = { lab: '血液検査', image: '画像', ecg: '心電図', consult: 'コンサルト', free: 'そのほか（自由タスクなど）' };
export const timerKind = (t) => (['lab', 'image', 'ecg', 'consult'].includes(t.kind) ? t.kind : 'free');
export const defaultTimer = (t) => Number(cfg().timers[timerKind(t)] || 0);

const seqOf = (t) => `t-${t.id}`;

export async function setTaskTimer(p, t, minutes) {
  await clearTaskTimer(t);
  if (!minutes || !canNotify()) return false;
  const at = Date.now() + minutes * 60000;
  t.timer = { at, min: minutes };
  const what = t.kind === 'consult' ? '返事を確認' : '結果を確認';
  await publish({ seq: seqOf(t), at, title: 'MedPilot タイマー', message: `${p.code} ${t.label} ${what}（${minutes}分たちました）`, priority: 4 });
  const again = Number(cfg().again || 0);
  if (again) {
    await publish({ seq: `${seqOf(t)}-2`, at: at + again * 60000, title: 'MedPilot タイマー（2回目）', message: `${p.code} ${t.label} まだ確認していません`, priority: 4 });
  }
  return true;
}

export async function clearTaskTimer(t) {
  if (!t.timer) return;
  const topic = cfg().topic;
  t.timer = null;
  if (!topic) return;
  await cancel(seqOf(t), topic);
  await cancel(`${seqOf(t)}-2`, topic);
}

export async function clearPatientTimers(p) {
  for (const t of p.tasks || []) if (t.timer) await clearTaskTimer(t);
}

// ---- 朝のまとめ ----
function icDaysOn(p, day) {
  const base = p.lastICDate || p.admitDate;
  return base ? diffDays(day, base) : null;
}

export function buildMorning(patients, day) {
  // 入院患者は担当の人だけ数える（担当外は最後に人数だけ）
  const live = patients.filter((p) => p.location !== 'past' && !(p.location === 'inpatient' && !M.isMine(p)));
  const inp = live.filter((p) => p.location === 'inpatient');
  const others = patients.filter((p) => p.location === 'inpatient' && !M.isMine(p)).length;
  const plan = [];
  for (const p of live) {
    for (const t of p.tasks || []) {
      if (!M.isOpen(t) || !t.dueDate || t.dueDate > day) continue;
      plan.push(`${p.code} ${t.label}${t.dueDate < day ? '（期限切れ）' : ''}`);
    }
    for (const c of p.cultures || []) {
      if (!cultureOpen(c) || !c.due || c.due > day) continue;
      plan.push(`${p.code} ${cultureTitle(c)} 確認${c.due < day ? '（日にちを過ぎています）' : ''}`);
    }
    for (const m of p.meds || []) {
      const f = medFinal(m, day);
      if (f === 'final') plan.push(`${p.code} ${m.name} 最終日`);
      if (f === 'over') plan.push(`${p.code} ${m.name} 予定日数を過ぎています（${medDay(m, day)}/${m.planDays}日目）`);
    }
  }
  // 延ばしたアラームは、その日までは出さない
  const ic = inp.filter((p) => M.icWarnOn(p, day)).map((p) => p.code);
  const dev = [];
  for (const p of inp) {
    for (const d of p.devices || []) {
      if (M.deviceWarnOn(d, day)) dev.push(`${p.code} ${d.type}（${M.deviceDay(d, day)}日目）`);
    }
  }
  const lines = [`回診 ${inp.length}人${others ? '（担当）' : ''}`];
  const blood = inp.filter((p) => (p.bloodDays || []).includes(day)).map((p) => p.code);
  if (blood.length) lines.push(`今日の採血：${blood.length}人（${blood.join('・')}）`);
  if (plan.length) lines.push('', `今日の予定（${plan.length}）`, ...plan.map((x) => `・${x}`));
  else lines.push('', '今日の予定なし');
  if (ic.length) lines.push('', `IC 7日超：${ic.join('、')}`);
  if (dev.length) lines.push('', `デバイス 14日超：${dev.join('、')}`);
  if (others) lines.push('', `担当外 ${others}人`);
  let message = lines.join('\n');
  // ntfy の上限（4KB）に収める
  const enc = new TextEncoder();
  while (enc.encode(message).length > 3800 && lines.length > 3) {
    lines.splice(lines.length - 2, 1);
    message = `${lines.join('\n')}\n…（続きは MedPilot で）`;
  }
  return { title: `MedPilot 朝のまとめ ${mdw(day)}`, message };
}

// ---- 残りのまとめ（0.12.0〜）：決めた時刻（最初は15時）に、入院患者全員の残りTODO と結果待ち ----
// 中身は識別番号・タスク名・薬やデバイスの名前・検体だけ（朝のまとめと同じ）
function restLabel(it) {
  if (it.type === 'daily' && it.f === 'visit') return '回診';
  if (it.type === 'daily' && it.f === 'blood') return it.state === M.BLOOD.unknown.text ? '採血 未確認' : '採血 確認';
  if (it.type === 'daily' && it.f === 'xp') return it.state === M.XP.unknown.text ? 'Xp 未確認' : 'Xp 確認';
  if (it.type === 'device') return `${it.label} ${it.state}`;
  if (it.type === 'task' && it.state === '期限切れ') return `${it.label}（期限切れ）`;
  return it.label;
}
const waitingTasks = (p, day) => (p.tasks || []).filter((t) => (t.state === 'ordered' || t.state === 'resulted') && (!t.dueDate || t.dueDate <= day));

export function buildRest(patients, day, time = '15:00') {
  const sort = (state.meta.settings && state.meta.settings.inpatientSort) || 'days';
  const inp = M.sortInpatients(patients.filter((p) => p.location === 'inpatient'), sort);
  const lineOf = (p, labels) => `・${p.code}：${labels.join('・')}`;
  // 0.26.0〜 入力の確認（退院・転院・検査値・薬・栄養）は毎日全員に出るので、通知には入れない
  const rest = (list) => list.map((p) => [p, M.remainingItems(p, day).filter((it) => it.type !== 'entry').map(restLabel)]).filter(([, l]) => l.length);
  const mine = rest(inp.filter(M.isMine));
  const other = rest(inp.filter((p) => !M.isMine(p)));
  const wait = inp.map((p) => [p, waitingTasks(p, day).map((t) => t.label)]).filter(([, l]) => l.length);
  const count = (rows) => rows.reduce((n, [, l]) => n + l.length, 0);
  const nMine = count(mine);
  const nOther = count(other);
  const lines = [];
  if (!nMine && !nOther) lines.push(wait.length ? '残りの TODO はありません。' : '残りの TODO はありません。おつかれさま！');
  else {
    lines.push(`残り ${nMine + nOther}件${nOther ? `（担当 ${nMine}・担当外 ${nOther}）` : ''}`);
    if (mine.length) lines.push(...mine.map(([p, l]) => lineOf(p, l)));
    if (other.length) lines.push('', '担当外', ...other.map(([p, l]) => lineOf(p, l)));
  }
  if (wait.length) lines.push('', `結果待ち（${count(wait)}）`, ...wait.map(([p, l]) => lineOf(p, l)));
  let message = lines.join('\n');
  const enc = new TextEncoder();
  while (enc.encode(message).length > 3800 && lines.length > 3) {
    lines.splice(lines.length - 2, 1);
    message = `${lines.join('\n')}\n…（続きは MedPilot で）`;
  }
  return { title: `MedPilot 残りのまとめ ${time}`, message };
}

// ---- 時刻つきの TODO（0.17.0〜）：その時刻に通知。済にしないままなら、2回目（設定の「2回目」の分あと） ----
// 予約は朝のまとめと同じ仕組み（ほしいものを並べて、増えたら送る・なくなったら取り消す）。済・削除・時刻の変更は自動で取り消される
// ntfy の予約は3日先までなので、それより先のものは、近づいてから MedPilot を開いたときに予約する
// seq に時刻を入れる（時刻を変えたら別の通知になり、前の予約は取り消される）
export function timedWanted(patients, now = Date.now(), again = 0) {
  const out = new Map();
  const ok = (at) => at > now + 60000 && at <= now + 3 * 86400000 - 600000;
  for (const p of patients) {
    if (p.location === 'past') continue;
    for (const t of p.tasks || []) {
      if (!M.hasTime(t)) continue;
      const seq = `w-${t.id}-${Math.floor(t.dueAt / 60000).toString(36)}`;
      const clock = M.clockOf(t.dueAt);
      if (ok(t.dueAt)) out.set(seq, { at: t.dueAt, title: 'MedPilot 時刻', message: `${p.code} ${t.label}（${clock}）`, priority: 4 });
      const at2 = t.dueAt + again * 60000;
      if (again > 0 && ok(at2)) out.set(`${seq}-2`, { at: at2, title: 'MedPilot 時刻（2回目）', message: `${p.code} ${t.label} まだ済にしていません（${clock}）`, priority: 4 });
    }
  }
  return out;
}

// 3日先までの朝のまとめを予約する。中身が変わったものだけ送り直す
// 残りのまとめは、その日（朝6時より後）に MedPilot を開いた日だけ、その日の分を予約する
// 0.17.0〜 時刻つきの TODO の通知もここで予約する
export async function scheduleMorning(now = Date.now()) {
  if (state.demo || !cfg().topic) return;
  const c = cfg();
  const sent = state.meta.notifyState.morning || (state.meta.notifyState.morning = {});
  const wanted = new Map();
  if (c.on) for (const [seq, msg] of timedWanted(state.patients, now, Number(c.again || 0))) wanted.set(seq, msg);
  if (c.on && c.morning) {
    const [hh, mm] = String(c.morningTime || '06:00').split(':').map(Number);
    for (let i = 0; i <= 3; i++) {
      const day = addDays(ymd(new Date(now)), i);
      const dt = parseYmd(day);
      dt.setHours(hh || 0, mm || 0, 0, 0);
      const at = dt.getTime();
      if (at <= now + 60000 || at > now + 3 * 86400000 - 600000) continue;
      wanted.set(`m-${day.replace(/-/g, '')}`, { at, ...buildMorning(state.patients, day) });
    }
  }
  const day = dayKey(new Date(now));
  if (c.on && c.rest && day === ymd(new Date(now))) {
    const time = /^\d{2}:\d{2}$/.test(c.restTime || '') ? c.restTime : '15:00';
    const [hh, mm] = time.split(':').map(Number);
    const dt = parseYmd(day);
    dt.setHours(hh, mm, 0, 0);
    const at = dt.getTime();
    if (at > now + 60000) wanted.set(`r-${day.replace(/-/g, '')}`, { at, ...buildRest(state.patients, day, time) });
  }
  let dirty = false;
  for (const [seq, msg] of wanted) {
    const key = JSON.stringify(msg);
    if (sent[seq] && sent[seq].key === key) continue;
    await publish({ seq, at: msg.at, title: msg.title, message: msg.message, priority: msg.priority || 3 });
    sent[seq] = { key, at: msg.at };
    dirty = true;
  }
  for (const seq of Object.keys(sent)) {
    if (wanted.has(seq)) continue;
    // まだ届いていない予約だけ取り消す（届いたもの・届く直前のものは消さない）
    if (sent[seq].at > now + 90000) await cancel(seq);
    delete sent[seq];
    dirty = true;
  }
  if (dirty) await saveMeta('notifyState');
}

// 朝のまとめの予約をすべて取り消す（受け取り先を作り直すとき・データを消すとき）
export async function cancelAllMorning() {
  const sent = state.meta.notifyState.morning || {};
  for (const seq of Object.keys(sent)) {
    if (sent[seq].at > Date.now()) await cancel(seq);
    delete sent[seq];
  }
  await saveMeta('notifyState');
}

// 予約しているものをできるだけ取り消してから（すべて消す前に）
export async function cancelEverything(timeoutMs = 2500) {
  const work = (async () => {
    if (!cfg().topic) return;
    for (const p of state.patients) await clearPatientTimers(p);
    await cancelAllMorning();
    await flush();
  })();
  await Promise.race([work, new Promise((r) => setTimeout(r, timeoutMs))]);
}

// ---- 動かし方 ----
let debounce = null;
export function changedSoon() {
  clearTimeout(debounce);
  debounce = setTimeout(() => {
    debounce = null;
    scheduleMorning().catch((e) => console.warn('ntfy', e));
  }, 4000);
}

// アプリを閉じる（裏に回る）ときは、待たずにすぐ送る
export function changedNow() {
  if (!debounce) return;
  clearTimeout(debounce);
  debounce = null;
  scheduleMorning().catch((e) => console.warn('ntfy', e));
}

export function startNotify() {
  window.addEventListener('online', () => flush());
  setInterval(() => {
    if (state.unlocked) scheduleMorning().catch(() => {});
    flush();
  }, 10 * 60 * 1000);
}
