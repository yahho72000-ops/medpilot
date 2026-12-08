// データの読み書きとアプリ全体の状態

import { openDB, get, getAll, put, del, deleteDB } from './db.js';
import { DEFAULT_TEMPLATES, migrateResulted, erSampleSets } from './model.js';
import { defaultLabItems } from './labs.js';
import { defaultFavMeds, upgradeFavMeds } from './meds.js';
import { defaultFavFeeds, DEFAULT_DIET_FORMS, DEFAULT_DIET_TYPES } from './nutrition.js';

export const MAIN_DB = 'medpilot';
export const DEMO_DB = 'medpilot-demo';

export const state = {
  mainDb: null,
  dataDb: null,
  demo: false,
  unlocked: false,
  lastActive: Date.now(),
  meta: {},
  patients: [],
  labDraft: null,
  summaryDraft: null,
};

// 通知（ntfy）の設定。timers はタイマーの最初の時間（分、0 はなし）
export const DEFAULT_NOTIFY = {
  on: true,
  topic: '',
  morning: true,
  morningTime: '06:00',
  rest: true,
  restTime: '15:00',
  timers: { lab: 60, image: 30, ecg: 0, consult: 60, free: 0 },
  again: 30,
};
// design：見た目（0.13.0〜。crimson＝Crimson Black・navy＝Clinical Navy・classic＝前の見た目）。cardStyle：std・compact・detail
const DEFAULT_SETTINGS = { theme: 'dark', font: 'm', design: 'crimson', cardStyle: 'std', menuColor: 'color', ring: true, statusBar: true, inpatientSort: 'days', demo: false, graphItems: ['WBC', 'CRP'] };
// 自動ロックまでの時間（分）。0.15.0〜 設定で選ぶ
export const LOCK_CHOICES = [5, 10, 15];
export const lockMinutes = () => (LOCK_CHOICES.includes(state.meta.settings && state.meta.settings.lockMin) ? state.meta.settings.lockMin : 5);
// 開けたあと、ロックしない時間（0.22.0〜・分。0＝なし。はじめは 60）
// ユーザー：「１回フェイスIDで開けたら1時間は再ログイン不要にしてほしい」。PIN で開けたときも同じ
// アプリを閉じても（iPhone がアプリを終わらせても）、開けた時刻（security.openedAt）から数える。「今すぐロック」で終わる
export const STAY_CHOICES = [0, 30, 60];
export const stayMinutes = () => (STAY_CHOICES.includes(state.meta.settings && state.meta.settings.stayMin) ? state.meta.settings.stayMin : 60);
export const stayText = (n) => (n === 0 ? 'なし' : n === 60 ? '1時間' : `${n}分`);
export function openUntil() {
  const t = state.meta.security && state.meta.security.openedAt;
  return t && stayMinutes() ? t + stayMinutes() * 60000 : 0;
}
// ---- iPhone の時計を戻して「開いたまま」を延ばす抜け道をふさぐ（0.26.1〜） ----
// 開いている間に「最後に見た時刻」を覚えておき（security.seenAt。1分ごとと、アプリを離れるとき）、
// 今の時刻がそれより前なら、時計が戻されたとみてロックする。自動の時刻合わせの小さなずれ（1分まで）は許す。
// ふさぎきれない所：最後に使った時刻より後で、開いたままの時間の中に戻されると、残っていた時間ぶんは開く
// （Web アプリには、アプリを閉じている間も進む「戻せない時計」がないため）。延ばし直しはできない。
export const CLOCK_SLACK = 60000;
export const clockBack = (now, seen, slack = CLOCK_SLACK) => !!seen && now < seen - slack;
// 動いている間の見張り：戻せない時計（performance.now）より、ふつうの時計の進みが 1 分以上少なければ、戻された
export const clockJumpedBack = ({ wall, wall0, mono, mono0, slack = CLOCK_SLACK }) => (wall - wall0) < (mono - mono0) - slack;

// ロックするか：開けてから決めた時間はロックしない。そのあとは、さわらないまま lockMs たったらロック
// 時計が戻っていたら（最後にさわった時刻・最後に見た時刻より前）、開いたままの時間の中でもロックする
export function lockDue({ now, unlocked, lastActive, until = 0, lockMs, seenAt = 0 }) {
  if (!unlocked) return false;
  if (clockBack(now, Math.max(lastActive || 0, seenAt || 0))) return true;
  if (now < until) return false;
  return now - lastActive > lockMs;
}
// 起動したときに、まだ開いたままでよいか（開けた時刻が今より後なのはおかしいので開けない。時計が戻っていても開けない）
export const stillOpen = (now = Date.now()) => {
  const sec = state.meta.security;
  const t = sec && sec.openedAt;
  return !!t && t <= now && now < openUntil() && !clockBack(now, sec.seenAt || 0);
};
const META_KEYS = ['security', 'settings', 'templates', 'labItems', 'history', 'idKeys', 'favMeds', 'notifyQueue', 'notifyState', 'favFeeds', 'diet', 'backupInfo', 'taskSets'];

const clone = (x) => JSON.parse(JSON.stringify(x));

// 保存してあるひな形に、あとから増えた項目を1回だけ足す（消した人にはもう足さない）
export function upgradeTemplates(tpl, settings) {
  const done = settings.upgrades || (settings.upgrades = []);
  let changed = false;
  if (!done.includes('admitXp')) {
    const list = tpl.admit || (tpl.admit = []);
    if (!list.some((x) => /Xp|X線|レントゲン/.test(x))) {
      const i = list.findIndex((x) => /採血/.test(x));
      list.splice(i >= 0 ? i + 1 : list.length, 0, '翌日以降のXpオーダー');
    }
    done.push('admitXp');
    changed = true;
  }
  return changed;
}

// 救急外来のセットの見本（0.17.0〜）を1回だけ足す（消した人にはもう足さない）
export function upgradeTaskSets(sets, settings) {
  const done = settings.upgrades || (settings.upgrades = []);
  if (done.includes('erSets')) return false;
  const names = new Set(sets.map((s) => String(s.name).normalize('NFKC').trim()));
  for (const s of erSampleSets()) if (!names.has(s.name.normalize('NFKC'))) sets.push(s);
  done.push('erSets');
  return true;
}

export async function init() {
  state.mainDb = await openDB(MAIN_DB);
  for (const k of META_KEYS) state.meta[k] = await get(state.mainDb, 'meta', k);
  state.meta.settings = { ...DEFAULT_SETTINGS, ...(state.meta.settings || {}) };
  const n = state.meta.settings.notify || {};
  state.meta.settings.notify = { ...DEFAULT_NOTIFY, ...n, timers: { ...DEFAULT_NOTIFY.timers, ...(n.timers || {}) } };
  if (!state.meta.templates) state.meta.templates = clone(DEFAULT_TEMPLATES);
  else if (upgradeTemplates(state.meta.templates, state.meta.settings)) { await saveMeta('templates'); await saveMeta('settings'); }
  if (!state.meta.labItems) {
    // 検査項目は ID で検査値とつながるので、最初に作ったものをすぐ保存する
    state.meta.labItems = defaultLabItems();
    await saveMeta('labItems');
  }
  if (!state.meta.history) state.meta.history = { diseases: [], tasks: [] };
  if (!state.meta.security) state.meta.security = { pin: null, pinFails: 0, passFails: 0 };
  if (!state.meta.favMeds) state.meta.favMeds = defaultFavMeds();
  else if (upgradeFavMeds(state.meta.favMeds)) await saveMeta('favMeds');
  if (!state.meta.favFeeds) state.meta.favFeeds = defaultFavFeeds();
  if (!state.meta.diet) state.meta.diet = { forms: [...DEFAULT_DIET_FORMS], types: [...DEFAULT_DIET_TYPES] };
  if (!state.meta.backupInfo) state.meta.backupInfo = { lastAt: null };
  if (!Array.isArray(state.meta.taskSets)) state.meta.taskSets = [];
  if (upgradeTaskSets(state.meta.taskSets, state.meta.settings)) { await saveMeta('taskSets'); await saveMeta('settings'); }
  if (!state.meta.notifyQueue) state.meta.notifyQueue = [];
  if (!state.meta.notifyState) state.meta.notifyState = { morning: {} };
  await openData(!!state.meta.settings.demo);
}

// 患者のデータが変わったときに呼ぶ（朝のまとめの作り直しに使う）
const changeHooks = [];
export const onPatientsChanged = (fn) => changeHooks.push(fn);
function changed() {
  for (const fn of changeHooks) {
    try { fn(); } catch (e) { console.warn(e); }
  }
}

async function openData(demo) {
  if (state.dataDb && state.dataDb !== state.mainDb) state.dataDb.close();
  state.demo = demo;
  state.dataDb = demo ? await openDB(DEMO_DB) : state.mainDb;
  state.patients = await getAll(state.dataDb, 'patients');
  // 0.9.0：「結果あり（確認待ち）」をなくしたので、残っていたものはオーダー済に直して保存
  for (const p of state.patients) if (migrateResulted(p)) await put(state.dataDb, 'patients', p);
}

export async function saveMeta(key) {
  await put(state.mainDb, 'meta', state.meta[key], key);
}

export async function setDemo(on) {
  state.meta.settings.demo = !!on;
  await saveMeta('settings');
  await openData(!!on);
  changed();
}

export async function clearDemo() {
  const db = await openDB(DEMO_DB);
  const all = await getAll(db, 'patients');
  for (const p of all) await del(db, 'patients', p.id);
  db.close();
  if (state.demo) state.patients = [];
}

export const findPatient = (id) => state.patients.find((p) => p.id === id);

export async function savePatient(p) {
  p.updatedAt = Date.now();
  if (!state.patients.includes(p)) state.patients.push(p);
  await put(state.dataDb, 'patients', p);
  changed();
}

export async function removePatient(p) {
  state.patients = state.patients.filter((x) => x.id !== p.id);
  await del(state.dataDb, 'patients', p.id);
  changed();
}

export function existingCodes() {
  return new Set(state.patients.map((p) => p.code));
}

// 入力したものを次から候補に出す
export async function remember(kind, text) {
  const t = String(text || '').trim();
  if (!t) return;
  const h = state.meta.history;
  h[kind] = [t, ...(h[kind] || []).filter((x) => x !== t)].slice(0, 30);
  await saveMeta('history');
}

// 合言葉を 5 回続けて間違えたとき：保存した ID をすべて消す（本番・デモとも）
export async function wipeIds() {
  for (const name of [MAIN_DB, DEMO_DB]) {
    const db = name === MAIN_DB ? state.mainDb : await openDB(DEMO_DB);
    const all = await getAll(db, 'patients');
    for (const p of all) {
      if (p.encId) {
        p.encId = null;
        await put(db, 'patients', p);
      }
    }
    if (name !== MAIN_DB && db !== state.dataDb) db.close();
  }
  for (const p of state.patients) p.encId = null;
  state.meta.idKeys = null;
  await saveMeta('idKeys');
  state.meta.security.passFails = 0;
  await saveMeta('security');
}

// PIN を 10 回間違えたとき、または設定から：すべてのデータを消す
export async function wipeAll() {
  try { if (state.dataDb && state.dataDb !== state.mainDb) state.dataDb.close(); } catch (e) { /* noop */ }
  try { state.mainDb && state.mainDb.close(); } catch (e) { /* noop */ }
  await deleteDB(DEMO_DB);
  await deleteDB(MAIN_DB);
  try { localStorage.clear(); sessionStorage.clear(); } catch (e) { /* noop */ }
  location.reload();
}
