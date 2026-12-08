// お小遣いの計算（画面に関係しない部分）
//
// ・「期間」＝ お小遣いをもらう日から、次にもらう日の前の日まで
// ・予算 ＝ その期間のお小遣い ＋ 臨時収入 ＋ 前の期間からの繰り越し（設定でオン／オフ）
// ・記録は 3 種類：支出（expense）・臨時収入（income）。残高合わせは支出「不明」か収入として入る

import { addDays, diffDays, parseYmd, ymd } from './util.js';

export const CATS = [
  { id: 'food', name: '食事', note: 'ランチ・弁当・外食' },
  { id: 'drink', name: '飲み物・カフェ', note: 'コーヒー・お茶・ジュース' },
  { id: 'snack', name: 'おやつ', note: 'お菓子・アイス・甘いもの' },
  { id: 'alcohol', name: '飲み会・お酒', note: '' },
  { id: 'hobby', name: '趣味・遊び', note: 'ゲーム・映画・課金' },
  { id: 'study', name: '本・勉強', note: '本・雑誌・文房具' },
  { id: 'daily', name: '日用品', note: '薬・電池・消耗品' },
  { id: 'fashion', name: '服・美容', note: '服・靴・散髪' },
  { id: 'transport', name: '交通', note: 'タクシー・駐車場' },
  { id: 'other', name: 'その他', note: '' },
  { id: 'unknown', name: '不明', note: '残高合わせで出た差' },
];
const CAT_MAP = new Map(CATS.map((c) => [c.id, c]));
export const catName = (id) => (CAT_MAP.get(id) || CAT_MAP.get('other')).name;
export const isCat = (id) => CAT_MAP.has(id);
// 選ぶときに出すもの（「不明」は残高合わせ専用なので出さない）
export const PICKABLE = CATS.filter((c) => c.id !== 'unknown');

// ---- 期間 ----

// その月の「もらう日」（29 以上は月末）
function payDate(y, m, payday) {
  if (payday >= 29) return new Date(y, m + 1, 0);
  return new Date(y, m, payday);
}

export function periodOf(dateStr, payday) {
  const d = parseYmd(dateStr);
  let s = payDate(d.getFullYear(), d.getMonth(), payday);
  if (d < s) s = payDate(d.getFullYear(), d.getMonth() - 1, payday);
  const next = payDate(s.getFullYear(), s.getMonth() + 1, payday);
  const start = ymd(s);
  const end = addDays(ymd(next), -1);
  return { start, end, days: diffDays(start, end) + 1 };
}

export const nextPeriod = (p, payday) => periodOf(addDays(p.end, 1), payday);
export const prevPeriod = (p, payday) => periodOf(addDays(p.start, -1), payday);
export const inPeriod = (dateStr, p) => dateStr >= p.start && dateStr <= p.end;

// その期間のお小遣い（金額を変えたときは、変えた日より後の期間から新しい額）
export function allowanceFor(settings, p) {
  const hist = [...(settings.allowanceHistory || [])].sort((a, b) => (a.from < b.from ? -1 : 1));
  if (!hist.length) return 0;
  let amt = hist[0].amount;
  for (const h of hist) if (h.from <= p.start) amt = h.amount;
  return amt;
}

// ---- 記録 ----

// 支出をカテゴリごとに分ける（品目があれば品目ごと）
export function catBreakdown(e) {
  if (e.type !== 'expense') return [];
  if (Array.isArray(e.items) && e.items.length) {
    const m = new Map();
    for (const it of e.items) m.set(it.cat, (m.get(it.cat) || 0) + it.price);
    return [...m].map(([cat, amount]) => ({ cat, amount }));
  }
  return [{ cat: e.cat || 'other', amount: e.amount }];
}

// その記録の主なカテゴリ（一覧の表示用）
export function mainCats(e) {
  return catBreakdown(e)
    .filter((x) => x.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .map((x) => x.cat);
}

const sumBy = (arr, f) => arr.reduce((s, x) => s + f(x), 0);

function periodTotals(entries, p) {
  const es = entries.filter((e) => inPeriod(e.date, p));
  return {
    es,
    spent: sumBy(es.filter((e) => e.type === 'expense'), (e) => e.amount),
    income: sumBy(es.filter((e) => e.type === 'income'), (e) => e.amount),
  };
}

// 前の期間からの繰り越し（使い始めた期間から順に足していく）
export function carryInto(entries, settings, p) {
  if (!settings.carryover || !settings.startDate) return 0;
  let q = periodOf(settings.startDate, settings.payday);
  let carry = 0;
  let guard = 0;
  while (q.start < p.start && guard++ < 600) {
    const t = periodTotals(entries, q);
    carry += allowanceFor(settings, q) + t.income - t.spent;
    q = nextPeriod(q, settings.payday);
  }
  return carry;
}

// 期間のまとめ（ホーム・振り返りで使う）
export function summarize(entries, settings, p, today) {
  const { es, spent, income } = periodTotals(entries, p);
  const allowance = allowanceFor(settings, p);
  const carry = carryInto(entries, settings, p);
  const budget = allowance + carry + income;
  const remaining = budget - spent;

  // 使い始める前に使った分（最初の設定で入れたもの）は、何に使ったかわからないのでカテゴリ別には出さない
  const startSpent = sumBy(es.filter((e) => e.type === 'expense' && e.source === 'start'), (e) => e.amount);
  const cat = new Map();
  for (const e of es) {
    if (e.source === 'start') continue;
    for (const x of catBreakdown(e)) cat.set(x.cat, (cat.get(x.cat) || 0) + x.amount);
  }
  const byCat = [...cat]
    .map(([id, amount]) => ({ id, amount }))
    .filter((x) => x.amount !== 0)
    .sort((a, b) => b.amount - a.amount);

  // 日ごと（今の期間は今日まで）
  const current = today >= p.start && today <= p.end;
  const lastDay = current ? today : today < p.start ? null : p.end;
  const daily = [];
  if (lastDay) {
    let cum = 0;
    for (let d = p.start; d <= lastDay; d = addDays(d, 1)) {
      const day = sumBy(es.filter((e) => e.type === 'expense' && e.date === d), (e) => e.amount);
      cum += day;
      daily.push({ date: d, day, cum });
    }
  }

  const elapsedDays = current ? diffDays(p.start, today) + 1 : lastDay ? p.days : 0;
  const daysLeft = current ? diffDays(today, p.end) + 1 : 0; // 今日をふくむ
  const elapsedFrac = elapsedDays / p.days;
  const spentFrac = budget > 0 ? spent / budget : spent > 0 ? Infinity : 0;
  let status = 'good';
  if (remaining < 0) status = 'over';
  else if (current && spentFrac > elapsedFrac + 0.1) status = 'warn';

  return {
    period: p, current, allowance, carry, income, spent, budget, remaining,
    byCat, startSpent, daily, elapsedDays, daysLeft, elapsedFrac, spentFrac, status,
    perDay: current && daysLeft > 0 ? Math.floor(Math.max(0, remaining) / daysLeft) : 0,
    entries: es,
  };
}

// よく買ったもの（品目名ごと：回数と合計）
export function topItems(entries, p, n = 10) {
  const m = new Map();
  for (const e of entries) {
    if (e.type !== 'expense' || !inPeriod(e.date, p) || !Array.isArray(e.items)) continue;
    for (const it of e.items) {
      const key = itemKey(it.name);
      if (!key || FILLER.has(key)) continue;
      const r = m.get(key) || { name: it.name, cat: it.cat, count: 0, total: 0 };
      r.count += 1;
      r.total += it.price;
      m.set(key, r);
    }
  }
  return [...m.values()].filter((r) => r.total > 0).sort((a, b) => b.total - a.total || b.count - a.count).slice(0, n);
}

const FILLER = new Set(['読めなかった分', '（名前なし）', '(名前なし)']);

// 品目名を比べるための形（全角半角・空白・大文字小文字をそろえる）
export const itemKey = (name) => String(name || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();

// 残高合わせ：アプリの残りと、実際の手持ちの差を記録にする
// 戻り値：入れる記録（差がなければ null）
export function adjustEntry(remaining, actual, date, memo = '残高合わせ', source = 'adjust') {
  const diff = remaining - actual;
  if (diff === 0) return null;
  if (diff > 0) return { type: 'expense', date, amount: diff, cat: 'unknown', memo, source };
  return { type: 'income', date, amount: -diff, memo, source };
}

// 記録の形を確かめる（バックアップの読み込み・保存の前）
export function validEntry(e) {
  if (!e || typeof e !== 'object') return false;
  if (e.type !== 'expense' && e.type !== 'income') return false;
  if (typeof e.id !== 'string' || !e.id) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return false;
  if (!Number.isInteger(e.amount) || Math.abs(e.amount) > 10_000_000) return false;
  if (e.items !== undefined) {
    if (!Array.isArray(e.items) || e.items.length > 300) return false;
    for (const it of e.items) {
      if (!it || typeof it.name !== 'string' || !Number.isInteger(it.price) || !isCat(it.cat)) return false;
    }
  }
  if (e.cat !== undefined && !isCat(e.cat)) return false;
  return true;
}
