// 計算とレシート読み取りのテスト： node tests/run.mjs

import assert from 'node:assert/strict';
import { periodOf, summarize, allowanceFor, adjustEntry, topItems, validEntry, catBreakdown } from '../js/model.js';
import { parseReceipt, splitPrice, findDate } from '../js/receipt.js';
import { guessCategory, learn } from '../js/categorize.js';
import { toInt, yen, yenShort } from '../js/util.js';

let pass = 0;
let fail = 0;
function test(name, fn) {
  try {
    fn();
    pass++;
  } catch (e) {
    fail++;
    console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`);
  }
}

// ---- 道具 ----
test('toInt', () => {
  assert.equal(toInt('１，２３４円'), 1234);
  assert.equal(toInt('¥980'), 980);
  assert.ok(Number.isNaN(toInt('abc')));
});
test('yen', () => {
  assert.equal(yen(1234), '¥1,234');
  assert.equal(yen(-500), '−¥500');
  assert.equal(yenShort(20000), '2万');
  assert.equal(yenShort(15000), '1.5万');
  assert.equal(yenShort(5000), '5,000');
});

// ---- 期間 ----
test('25日にもらう', () => {
  assert.deepEqual(periodOf('2026-12-08', 25), { start: '2026-11-25', end: '2026-12-24', days: 30 });
  assert.deepEqual(periodOf('2026-12-25', 25), { start: '2026-12-25', end: '2027-01-24', days: 31 });
  assert.deepEqual(periodOf('2026-12-24', 25), { start: '2026-11-25', end: '2026-12-24', days: 30 });
});
test('月末にもらう', () => {
  assert.deepEqual(periodOf('2026-12-08', 31), { start: '2026-11-30', end: '2026-12-30', days: 31 });
  assert.deepEqual(periodOf('2026-12-31', 31), { start: '2026-12-31', end: '2027-01-30', days: 31 });
  assert.deepEqual(periodOf('2027-02-15', 31), { start: '2027-01-31', end: '2027-02-27', days: 28 });
  assert.deepEqual(periodOf('2027-02-28', 31), { start: '2027-02-28', end: '2027-03-30', days: 31 });
});
test('1日にもらう', () => {
  assert.deepEqual(periodOf('2026-12-08', 1), { start: '2026-12-01', end: '2026-12-31', days: 31 });
});

// ---- まとめ ----
const settings = {
  payday: 25,
  carryover: true,
  startDate: '2026-11-25',
  allowanceHistory: [{ from: '2026-11-25', amount: 30000 }],
};
const entries = [
  { id: 'a', type: 'expense', date: '2026-11-26', amount: 1000, cat: 'food' },
  { id: 'b', type: 'income', date: '2026-12-01', amount: 5000, memo: '臨時収入' },
  {
    id: 'c', type: 'expense', date: '2026-12-08', amount: 500,
    items: [{ name: 'コーヒー', price: 300, cat: 'drink' }, { name: 'チョコ', price: 200, cat: 'snack' }],
  },
  { id: 'd', type: 'expense', date: '2026-12-26', amount: 700, cat: 'hobby' },
];

test('今の期間のまとめ', () => {
  const p = periodOf('2026-12-08', 25);
  const s = summarize(entries, settings, p, '2026-12-08');
  assert.equal(s.allowance, 30000);
  assert.equal(s.carry, 0);
  assert.equal(s.income, 5000);
  assert.equal(s.spent, 1500);
  assert.equal(s.budget, 35000);
  assert.equal(s.remaining, 33500);
  assert.deepEqual(s.byCat.map((x) => [x.id, x.amount]), [['food', 1000], ['drink', 300], ['snack', 200]]);
  assert.equal(s.daysLeft, 17);
  assert.equal(s.perDay, Math.floor(33500 / 17));
  assert.equal(s.elapsedDays, 14);
  assert.equal(s.daily.length, 14);
  assert.equal(s.daily.at(-1).cum, 1500);
  assert.equal(s.status, 'good');
});
test('繰り越し', () => {
  const p = periodOf('2026-12-26', 25);
  const s = summarize(entries, settings, p, '2026-12-26');
  assert.equal(s.carry, 33500);
  assert.equal(s.budget, 63500);
  assert.equal(s.remaining, 62800);
  const s2 = summarize(entries, { ...settings, carryover: false }, p, '2026-12-26');
  assert.equal(s2.carry, 0);
  assert.equal(s2.remaining, 29300);
});
test('使い始める前の分はカテゴリ別に出さない', () => {
  const p = periodOf('2026-12-08', 25);
  const es = [...entries, { id: 's', type: 'expense', date: '2026-11-25', amount: 9000, cat: 'unknown', memo: 'はじめる前に使った分', source: 'start' }];
  const s = summarize(es, settings, p, '2026-12-08');
  assert.equal(s.spent, 10500);
  assert.equal(s.startSpent, 9000);
  assert.ok(!s.byCat.some((x) => x.id === 'unknown'));
  assert.equal(s.daily[0].cum, 9000);
});
test('使いすぎの判定', () => {
  const p = periodOf('2026-11-26', 25);
  const many = [{ id: 'x', type: 'expense', date: '2026-11-26', amount: 20000, cat: 'hobby' }];
  assert.equal(summarize(many, settings, p, '2026-11-27').status, 'warn');
  const over = [{ id: 'x', type: 'expense', date: '2026-11-26', amount: 31000, cat: 'hobby' }];
  assert.equal(summarize(over, settings, p, '2026-11-27').status, 'over');
});
test('お小遣いの額を途中で変える', () => {
  const st = { ...settings, allowanceHistory: [{ from: '2026-11-25', amount: 30000 }, { from: '2026-12-25', amount: 35000 }] };
  assert.equal(allowanceFor(st, periodOf('2026-12-08', 25)), 30000);
  assert.equal(allowanceFor(st, periodOf('2026-12-30', 25)), 35000);
});
test('残高合わせ', () => {
  assert.deepEqual(adjustEntry(10000, 8000, '2026-12-08'), { type: 'expense', date: '2026-12-08', amount: 2000, cat: 'unknown', memo: '残高合わせ', source: 'adjust' });
  assert.equal(adjustEntry(10000, 12000, '2026-12-08').type, 'income');
  assert.equal(adjustEntry(10000, 12000, '2026-12-08').amount, 2000);
  assert.equal(adjustEntry(5, 5, '2026-12-08'), null);
});
test('よく買ったもの', () => {
  const p = periodOf('2026-12-08', 25);
  const es = [
    { id: '1', type: 'expense', date: '2026-12-01', amount: 300, items: [{ name: 'コーヒー', price: 300, cat: 'drink' }] },
    { id: '2', type: 'expense', date: '2026-12-02', amount: 450, items: [{ name: 'ｺｰﾋｰ', price: 300, cat: 'drink' }, { name: 'パン', price: 150, cat: 'food' }] },
  ];
  const t = topItems(es, p);
  assert.equal(t[0].count, 2);
  assert.equal(t[0].total, 600);
});
test('記録の形のチェック', () => {
  assert.ok(validEntry(entries[2]));
  assert.ok(!validEntry({ ...entries[0], amount: 1.5 }));
  assert.ok(!validEntry({ ...entries[0], cat: 'xxx' }));
  assert.ok(!validEntry({ ...entries[0], type: 'oops' }));
});
test('カテゴリの内訳', () => {
  assert.deepEqual(catBreakdown(entries[0]), [{ cat: 'food', amount: 1000 }]);
  assert.equal(catBreakdown(entries[1]).length, 0);
});

// ---- レシート ----
test('金額の切り出し', () => {
  assert.deepEqual(splitPrice('おにぎり 紅しゃけ ¥160軽'), { name: 'おにぎり 紅しゃけ', price: 160, marked: true });
  assert.deepEqual(splitPrice('¥1,280'), { name: '', price: 1280, marked: true });
  assert.deepEqual(splitPrice('値引 -30'), { name: '値引', price: -30, marked: false });
  assert.deepEqual(splitPrice('¥31)'), { name: '', price: 31, marked: true });
  assert.equal(splitPrice('2026/12/08 12:34'), null);
  assert.equal(splitPrice('2'), null);
});
test('日付', () => {
  assert.equal(findDate(['2026年12月08日(火) 12:34'], '2026-12-08'), '2026-12-08');
  assert.equal(findDate(['26/12/07 19:05'], '2026-12-08'), '2026-12-07');
  assert.equal(findDate(['令和8年12月1日'], '2026-12-08'), '2026-12-01');
  assert.equal(findDate(['2027年1月1日'], '2026-12-08'), null);
});

const A = `セブン-イレブン
渋谷道玄坂店
東京都渋谷区道玄坂1-2-3
電話:03-1234-5678
2026年12月08日(火) 12:34
領収書
おにぎり 紅しゃけ ¥148軽
サントリー 天然水 ¥100軽
ブラックサンダー ¥40軽
小計(税抜8%) ¥288
消費税等(8%) ¥23
合計 ¥311
(税率8%対象 ¥311)
nanaco支払 ¥311
お釣り ¥0
上記正に領収いたしました
※印は軽減税率対象商品です`;

test('レシートA：1行に品名と金額・税抜き', () => {
  const r = parseReceipt(A, { today: '2026-12-08' });
  assert.equal(r.store, 'セブン-イレブン 渋谷道玄坂店');
  assert.equal(r.date, '2026-12-08');
  assert.equal(r.total, 311);
  assert.equal(r.taxExcluded, true);
  assert.deepEqual(r.items.map((x) => x.name), ['おにぎり 紅しゃけ', 'サントリー 天然水', 'ブラックサンダー']);
  assert.equal(r.items.reduce((s, x) => s + x.price, 0), 311);
  assert.deepEqual(r.warnings, []);
});

const B = `ローソン 新宿西口店
2026/12/07(月) 19:05
からあげクン レギュラー
L 午後の紅茶 ミルクティー
合計
(内消費税等
交通系IC
¥260
¥162
¥422
¥31)
¥422`;

test('レシートB：品名と金額が別々の列', () => {
  const r = parseReceipt(B, { today: '2026-12-08' });
  assert.equal(r.store, 'ローソン 新宿西口店');
  assert.equal(r.date, '2026-12-07');
  assert.equal(r.total, 422);
  assert.deepEqual(r.items, [{ name: 'からあげクン レギュラー', price: 260 }, { name: 'L 午後の紅茶 ミルクティー', price: 162 }]);
  assert.deepEqual(r.warnings, []);
});

const C = `スーパーマルエツ
2026年12月6日
牛乳 1000ml 238*
2コ X 単98
もやし 196*
値引 -30
レジ袋 3
合計 ¥407
お預り ¥1,000
お釣 ¥593`;

test('レシートC：数量の行・値引き', () => {
  const r = parseReceipt(C, { today: '2026-12-08' });
  assert.equal(r.store, 'スーパーマルエツ');
  assert.equal(r.total, 407);
  assert.deepEqual(r.items, [{ name: '牛乳 1000ml', price: 238 }, { name: 'もやし', price: 166 }, { name: 'レジ袋', price: 3 }]);
});

const D = `スターバックス コーヒー 渋谷店
2026/12/05 08:12
ドリップコーヒー Short 350円
スコーン 290円
合計 640円
お預り 1,000円
お釣り 360円`;

test('レシートD：円で終わる', () => {
  const r = parseReceipt(D, { today: '2026-12-08' });
  assert.equal(r.store, 'スターバックス コーヒー 渋谷店');
  assert.equal(r.total, 640);
  assert.deepEqual(r.items.map((x) => x.price), [350, 290]);
});

const E = `ファミリーマート
新宿三丁目店
東京都新宿区新宿3-1-1
TEL 03-0000-0000
領収書
2026年12月3日(水) 08:01
レジ1 責No.001
ファミチキ
ブレンドコーヒーM
※印は軽減税率対象商品
合計
(8%対象
(10%対象
交通系IC支払
¥200※
¥180
¥380
¥200)
¥180)
¥380`;

test('レシートE：列が分かれて、数がずれる', () => {
  const r = parseReceipt(E, { today: '2026-12-08' });
  assert.equal(r.store, 'ファミリーマート');
  assert.equal(r.date, '2026-12-03');
  assert.equal(r.total, 380);
  assert.deepEqual(r.items, [{ name: 'ファミチキ', price: 200 }, { name: 'ブレンドコーヒーM', price: 180 }]);
});

test('レシート：合計だけ読めたとき', () => {
  const r = parseReceipt('ドトール\n合計 ¥450', { today: '2026-12-08' });
  assert.equal(r.total, 450);
  assert.equal(r.items.length, 0);
});
test('レシート：合計が合わないと注意', () => {
  const r = parseReceipt('なにか店\nパン ¥150\n合計 ¥400', { today: '2026-12-08' });
  assert.equal(r.total, 400);
  assert.equal(r.warnings.length, 1);
});
test('レシート：空', () => {
  const r = parseReceipt('', {});
  assert.equal(r.items.length, 0);
  assert.equal(r.total, null);
});

// ---- カテゴリ ----
test('カテゴリを当てる', () => {
  assert.equal(guessCategory('サントリー 天然水', 'セブン-イレブン'), 'drink');
  assert.equal(guessCategory('おにぎり 紅しゃけ', ''), 'food');
  assert.equal(guessCategory('ブラックサンダー', ''), 'snack');
  assert.equal(guessCategory('からあげクン レギュラー', 'ローソン'), 'food');
  assert.equal(guessCategory('L 午後の紅茶 ミルクティー', ''), 'drink');
  assert.equal(guessCategory('スコーン', 'スターバックス コーヒー'), 'drink');
  assert.equal(guessCategory('メロンパン', ''), 'food');
  assert.equal(guessCategory('パンツ', ''), 'fashion');
  assert.equal(guessCategory('生ビール', '鳥貴族'), 'alcohol');
  assert.equal(guessCategory('謎の品', ''), 'other');
});
test('直したカテゴリを覚える', () => {
  const l = learn({}, { store: 'セブン-イレブン', items: [{ name: 'ﾌﾞﾗｯｸｻﾝﾀﾞｰ', price: 40, cat: 'food' }] });
  assert.equal(guessCategory('ブラックサンダー', '', l), 'food');
  assert.equal(guessCategory('謎の品', 'セブン-イレブン', l), 'food');
});

console.log(`\n${pass} 件 OK${fail ? ` / ${fail} 件 NG` : ''}`);
process.exit(fail ? 1 : 0);
