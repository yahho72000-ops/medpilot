// アプリの状態と保存

import { openDB, getAll, get, put, del, replaceAll } from './db.js';
import { validEntry, isCat } from './model.js';
import { uid } from './util.js';

export const DEFAULT_SHORTCUT = 'おこづかいレシート';

export const state = {
  db: null,
  settings: null, // 初めて開いたときは null（最初の設定の画面へ）
  learned: {},
  entries: [],
  view: { name: 'home', params: {} },
  draft: null, // レシートの確認中の内容
  lastCat: 'food', // 手で入れるときに最初に選んでおくカテゴリ
};

export async function load() {
  state.db = await openDB();
  const [settings, learned, entries] = await Promise.all([
    get(state.db, 'meta', 'settings'),
    get(state.db, 'meta', 'learned'),
    getAll(state.db, 'entries'),
  ]);
  state.settings = settings ? { shortcutName: DEFAULT_SHORTCUT, theme: 'dark', ...settings } : null;
  state.learned = learned && typeof learned === 'object' ? learned : {};
  state.entries = (entries || []).filter(validEntry);
}

export async function saveSettings() {
  await put(state.db, 'meta', state.settings, 'settings');
}

export async function saveLearned() {
  await put(state.db, 'meta', state.learned, 'learned');
}

export async function putEntry(e) {
  const entry = { ...e, id: e.id || uid(), updatedAt: Date.now() };
  if (!entry.createdAt) entry.createdAt = entry.updatedAt;
  if (!validEntry(entry)) throw new Error('記録の形がおかしいので保存できませんでした');
  await put(state.db, 'entries', entry);
  const i = state.entries.findIndex((x) => x.id === entry.id);
  if (i >= 0) state.entries[i] = entry;
  else state.entries.push(entry);
  return entry;
}

export async function deleteEntry(id) {
  await del(state.db, 'entries', id);
  state.entries = state.entries.filter((x) => x.id !== id);
}

// ---- バックアップ ----

export function exportData() {
  return {
    app: 'okozukai',
    format: 1,
    exportedAt: new Date().toISOString(),
    settings: state.settings,
    learned: state.learned,
    entries: state.entries,
  };
}

export function checkBackup(data) {
  if (!data || data.app !== 'okozukai' || data.format !== 1) return 'おこづかい帳のバックアップではないようです';
  const s = data.settings;
  if (!s || !Number.isInteger(s.payday) || s.payday < 1 || s.payday > 31) return '設定が読めません';
  if (!Array.isArray(s.allowanceHistory) || !s.allowanceHistory.every((h) => Number.isInteger(h.amount) && /^\d{4}-\d{2}-\d{2}$/.test(h.from))) return 'お小遣いの額が読めません';
  if (!Array.isArray(data.entries) || !data.entries.every(validEntry)) return '記録の中に読めないものがあります';
  if (data.learned && (typeof data.learned !== 'object' || !Object.values(data.learned).every(isCat))) return '覚えたカテゴリが読めません';
  return '';
}

export async function importData(data) {
  const err = checkBackup(data);
  if (err) throw new Error(err);
  const settings = { shortcutName: DEFAULT_SHORTCUT, theme: 'dark', ...data.settings };
  const learned = data.learned || {};
  await replaceAll(state.db, { entries: data.entries, meta: { settings, learned } });
  state.settings = settings;
  state.learned = learned;
  state.entries = [...data.entries];
}

export async function wipe() {
  await replaceAll(state.db, { entries: [], meta: {} });
  state.settings = null;
  state.learned = {};
  state.entries = [];
}
