// ロジックのテスト（tests.html を開くと実行）

import * as M from './model.js';
import { parseLabText, groupImport, matchItem, latestValues, defaultLabItems, ccrOf, ccrText } from './labs.js';
import { hashPin, verifyPin, createIdKeys, encryptId, openPrivate, decryptId, changePass, randomCode, CODE_CHARS, weakPin, weakPass, iterOk } from './crypto.js';
import { checkPin, checkPass, PIN_MAX, PASS_MAX } from './secure.js';
import { pinInApp, PIN_IN_APP } from './screens/lock.js';
import * as ui from './ui.js';
import { go, setStack, getStack, lockedNow } from './router.js';
import { dayKey, addDays, diffDays, ymd, norm, md } from './util.js';
import * as K from './meds.js';
import { buildMorning, buildRest, newTopic, timedWanted } from './notify.js';
import { toB64u, fromB64u, verifiedFlags } from './passkey.js';
import * as F from './nutrition.js';
import { handoffItems, dayStart } from './handoff.js';
import { makePayload, sealBackup, openBackup, cleanPayload } from './backup.js';
import * as S from './summary.js';
import { state, upgradeTemplates, upgradeTaskSets, lockDue, stillOpen, clockBack, clockJumpedBack, CLOCK_SLACK } from './store.js';
import { labPrompt } from './labs.js';
import * as O from './oxygen.js';
import * as Q from './quickline.js';
import { cmpVersion, unseenNotes, WHATS_NEW, APP_VERSION } from './version.js';
import { tidyQueue, applyTidy } from './screens/tidy.js';
import { todoGroups, todoView } from './screens/todo.js';
import { addLabel, setPickGroups, revealLeft, REVEAL_MS } from './actions.js';
import { checkBtn, taskRow, progHtml } from './screens/common.js';

const results = [];
const eq = (name, got, want) => results.push({ name, ok: JSON.stringify(got) === JSON.stringify(want), got, want });
const ok = (name, cond) => results.push({ name, ok: !!cond, got: cond, want: true });

// 時計を今日の昼12時に止めて fn を動かす（日付の区切り 6時 の影響を受けないように）
function withNoon(fn) {
  const Real = Date;
  const base = new Real();
  base.setHours(12, 0, 0, 0);
  const at = base.getTime();
  class Noon extends Real {
    constructor(...a) { if (a.length) super(...a); else super(at); }
    static now() { return at; }
  }
  globalThis.Date = Noon;
  try { return fn(); } finally { globalThis.Date = Real; }
}
// 待つもの（片付けるなど）があるとき。終わるまで昼12時のまま
async function withNoonAsync(fn) {
  const Real = Date;
  const base = new Real();
  base.setHours(12, 0, 0, 0);
  const at = base.getTime();
  class Noon extends Real {
    constructor(...a) { if (a.length) super(...a); else super(at); }
    static now() { return at; }
  }
  globalThis.Date = Noon;
  try { return await fn(); } finally { globalThis.Date = Real; }
}

async function run() {
  // 日付
  eq('dayKey 5:59 は前日', dayKey(new Date(2026, 10, 28, 5, 59)), '2026-11-27');
  eq('dayKey 6:00 は当日', dayKey(new Date(2026, 10, 28, 6, 0)), '2026-11-28');
  eq('addDays 月またぎ', addDays('2026-11-30', 1), '2026-12-01');
  eq('diffDays', diffDays('2026-12-01', '2026-11-27'), 4);
  eq('norm 半角カナ', norm('ﾍﾓｸﾞﾛﾋﾞﾝ'), 'ヘモグロビン');

  // タスクの段階
  const t3 = M.newTask({ label: '血液検査', steps: 3, kind: 'lab' });
  const seq = [];
  for (let i = 0; i < 4; i++) { M.setState(t3, M.nextState(t3)); seq.push(t3.state); }
  eq('3段階の順番', seq, ['ordered', 'done', 'done', 'done']);
  M.setState(t3, M.prevState(t3));
  eq('1つ戻す', t3.state, 'ordered');
  const t2 = M.newTask({ label: '家族IC', steps: 2, kind: 'ic' });
  M.setState(t2, M.nextState(t2));
  eq('2段階', t2.state, 'done');
  eq('コンサルトの表示', M.stateInfo({ ...M.newTask({ label: 'コンサルト', steps: 3, kind: 'consult' }), state: 'ordered' }).text, '返事待ち');
  eq('短い名前（かっこ）', M.shortLabel('画像（CT）'), 'CT');
  eq('短い名前（血液）', M.shortLabel('血液検査'), '血液');

  // 患者と終わり方
  const tpl = JSON.parse(JSON.stringify(M.DEFAULT_TEMPLATES));
  const p = M.newPatient({ code: 'AAAA', nickname: 'テスト', ageBand: '80', sex: 'F', location: 'er' }, tpl);
  eq('ER 基本リスト 5 件', p.tasks.length, 5);
  eq('最初の残り', M.openCount(p), 5);
  M.applyEnding(p, 'admit_er', tpl);
  eq('入院リスト 10 件追加', p.tasks.filter((t) => t.group === 'admit').length, 10);
  p.tasks.filter((t) => t.group === 'admit').forEach((t) => M.setState(t, 'done'));
  eq('入院手続きが終われば入院患者へ', M.progress(p), 'toInpatient');
  M.moveToInpatient(p);
  eq('入院日', p.admitDate, ymd());
  eq('入院1日目', M.hospitalDay(p), 1);

  const ad = M.newPatient({ code: 'GGGG', nickname: '即入院', ageBand: '70', sex: 'F', ward: 'ER', room: '3', location: 'er' }, tpl);
  M.setState(ad.tasks[0], 'ordered');
  M.admitNow(ad, tpl, { ward: '5E', room: '512', date: '2026-11-27' });
  eq('入院決定ですぐ入院患者へ', [ad.location, ad.admitDate, ad.bed], ['inpatient', '2026-11-27', '5E-512']);
  eq('入院の手続きが追加される', ad.tasks.filter((t) => t.group === 'admit' && M.isOpen(t)).length, 10);
  eq('ERの結果待ちは引き継ぐ', ad.tasks[0].state, 'ordered');
  eq('入院後は終わり方なし', [ad.ending, M.progress(ad)], [null, null]);

  const h = M.newPatient({ code: 'BBBB', nickname: '帰宅', ageBand: '40', sex: 'M', location: 'er' }, tpl);
  M.applyEnding(h, 'home', tpl);
  h.tasks.filter((t) => t.group === 'home').forEach((t) => M.setState(t, 'done'));
  eq('帰宅：残りがあればフォローへ', M.progress(h), 'toFollowup');
  M.moveToFollowup(h);
  eq('フォローの期限は3日後', h.tasks.filter(M.isOpen)[0].dueDate, addDays(ymd(), 3));
  h.tasks.forEach((t) => M.setState(t, 'done'));
  eq('フォローが終われば過去へ', M.progress(h), 'askPast');

  const o = M.newPatient({ code: 'CCCC', nickname: '他科', ageBand: '70', sex: 'M', location: 'er' }, tpl);
  M.applyEnding(o, 'admit_other', tpl, '脳外科');
  eq('他科入院はリストなし', o.tasks.length, 5);
  eq('他科入院の表示', M.endingLabel(o), '他科入院（脳外科）');
  o.tasks.forEach((t) => M.setState(t, 'none'));
  eq('他科入院：結果確認が終われば過去へ', M.progress(o), 'askPast');

  const dc = M.newPatient({ code: 'EEEE', nickname: '退院', ageBand: '70', sex: 'M', location: 'inpatient' }, tpl);
  dc.tasks.push(M.newTask({ label: '採血', group: 'inpatient', dueDate: addDays(ymd(), 3) }));
  M.applyEnding(dc, 'discharge', tpl);
  eq('退院：リストが残っていれば待つ', M.progress(dc), null);
  dc.tasks.filter((t) => t.group === 'discharge').forEach((t) => M.setState(t, 'done'));
  eq('退院：先の予定が残っていてもリストが済めば過去へ', M.progress(dc), 'askPast');

  // IC とデバイス
  const ip = M.newPatient({ code: 'DDDD', nickname: '入院', ageBand: '90', sex: 'M', location: 'inpatient', admitDate: addDays(ymd(), -7) }, tpl);
  ok('IC 7日で警告', M.icWarn(ip));
  ip.lastICDate = addDays(ymd(), -6);
  ok('IC 6日は警告なし', !M.icWarn(ip));
  const dev = { type: '尿カテ', insertedDate: addDays(ymd(), -13), removedDate: null };
  eq('留置14日目', M.deviceDay(dev), 14);
  ok('14日目で警告', M.deviceWarn(dev));
  eq('入院患者の残り（回診・採血 未確認・Xp 未確認・0.26.0〜 退院・転院・薬・栄養）', M.openCount(ip), 5);
  eq('採血は最初「未確認」', M.dailyGet(ip).blood, 'unknown');
  M.dailySet(ip, 'blood', 'none');
  eq('採血なしなら残り4（回診・Xp 未確認・退院・転院・薬・栄養）', M.openCount(ip), 4);
  M.dailySet(ip, 'blood', 'yes');
  eq('採血あり（確認未）は残る（採血の日なので 検査値を入れる も）', M.openCount(ip), 6);
  ip.tasks.push(M.newTask({ label: '採血', group: 'inpatient', dueDate: ymd() }));
  const ip2 = { ...ip, daily: {} };
  eq('今日の採血のタスクがあれば、確認の行は出さない（0.23.0〜）', M.dailyGet(ip2).blood, 'task');

  // タップで出す選択肢
  eq('3段階の選択肢', M.stateChoices(M.newTask({ label: 'x', steps: 3 })).map((x) => x[0]), ['todo', 'ordered', 'done', 'none']);
  eq('2段階の選択肢', M.stateChoices(M.newTask({ label: 'x', steps: 2 })).map((x) => x[0]), ['todo', 'done', 'none']);

  // 病棟と病室
  eq('病棟＋病室', M.bedLabel('5E', '512'), '5E-512');
  eq('病棟だけ', M.bedLabel('ER', ''), 'ER');
  eq('古い書き方を読む', M.parseBed('5e-12'), { ward: '5E', room: '12' });
  eq('読めない書き方', M.parseBed('5東-12'), { ward: '', room: '' });
  const wp = M.newPatient({ code: 'FFFF', nickname: 'x', ageBand: '50', sex: 'M', ward: '3W', room: '301', location: 'er' }, tpl);
  eq('登録時のベッド表示', wp.bed, '3W-301');

  // 検査値の読み取り
  const text = '```\nMEDPILOT-LAB v1\n日付|項目名|値|H/L\n2026-10-09|白血球数|113|H\n2026/10/9|ﾍﾓｸﾞﾛﾋﾞﾝ|9.7|L\n10/10|ｸﾚｱﾁﾆﾝ|0.56|\n2026-10-10|AST|73H\n2026-10-10|謎の項目|?|\nこれは説明文\n```';
  const { rows, skipped } = parseLabText(text, '2026-11-27');
  eq('読めた行数', rows.length, 5);
  eq('説明文は飛ばす', skipped.length, 1);
  eq('年なしの日付', rows[2].date, '2026-10-10');
  eq('値に付いた H', [rows[3].value, rows[3].flag], ['73', 'H']);
  const items = defaultLabItems();
  eq('半角カナの項目名', matchItem('ﾍﾓｸﾞﾛﾋﾞﾝ', items).abbr, 'Hb');
  eq('H-Neu', matchItem('H-Neu', items).abbr, 'Neut');
  eq('知らない項目', matchItem('謎の項目', items), null);
  const lp = { labs: [{ date: '2026-10-09', draw: 1, itemId: 'x', value: '1', flag: '' }] };
  const groups = groupImport(rows, items, lp);
  eq('日付ごとにまとめる', groups.map((g) => g.date), ['2026-10-09', '2026-10-10']);
  eq('同じ日は2回目', groups[0].draw, 2);
  const wbc = items.find((x) => x.abbr === 'WBC');
  const lp2 = { labs: [
    { date: '2026-10-09', draw: 1, itemId: wbc.id, value: '113', flag: 'H' },
    { date: '2026-10-10', draw: 1, itemId: wbc.id, value: '105', flag: 'H' },
    { date: '2026-10-10', draw: 2, itemId: wbc.id, value: '120', flag: 'H' },
  ] };
  const lv = latestValues(lp2, items);
  eq('最新値（2回目）と矢印', [lv[0].last.value, lv[0].prev.value, lv[0].arrow], ['120', '105', '↑']);

  // 薬：抗菌薬の通算（1日でもあいたら数え直す・重なりは1日）
  const D = (n) => addDays('2026-11-01', n);
  const mp = { meds: [] };
  const ctrx = K.newMed({ name: 'CTRX', cat: 'abx', start: D(0) });
  K.endMed(ctrx, D(4));
  mp.meds.push(ctrx);
  mp.meds.push(K.newMed({ name: 'MEPM', cat: 'abx', start: D(5) }));
  eq('切り替え（すき間なし）は通算', K.abxRun(mp, D(5)).days, 6);
  eq('通算の表示', K.abxText(mp, D(6)), '抗菌薬 通算7日目');
  mp.meds[1].start = D(6);
  eq('1日あいたら数え直す', K.abxRun(mp, D(6)).days, 1);
  mp.meds[1].start = D(4);
  eq('同じ日に切り替えは1日', K.abxRun(mp, D(5)).days, 6);
  const fin = { meds: [ctrx] };
  eq('終わった抗菌薬の表示', K.abxText(fin, D(10)), '抗菌薬 計5日（11/1〜11/5）');
  eq('抗菌薬以外は数えない', K.abxRun({ meds: [K.newMed({ name: 'NAD', cat: 'vaso', start: D(0) })] }, D(3)), null);
  const m7 = K.newMed({ name: 'CEZ', cat: 'abx', start: D(0), planDays: 7 });
  eq('開始日が1日目', K.medDay(m7, D(0)), 1);
  eq('予定日数の表示', K.medStatus(m7, D(2)).text, '3/7日目');
  eq('最終日', K.medFinal(m7, D(6)), 'final');
  eq('予定を過ぎた', K.medFinal(m7, D(7)), 'over');
  eq('最終日の前は出ない', K.medFinal(m7, D(5)), null);
  eq('終了日は最後に使った日', (() => { const x = K.newMed({ name: 'x', cat: 'abx', start: D(0) }); K.endMed(x, D(6)); return K.medStatus(x, D(9)).text; })(), '11/1〜11/7（7日間）');
  const nad = K.newMed({ name: 'NAD', cat: 'vaso', start: D(0), unit: 'γ', rate: 0.1, rateAt: Date.parse('2026-11-01T10:00:00') });
  nad.rates.push({ at: Date.parse('2026-11-02T10:00:00'), value: 0.25 });
  eq('今の流量', K.curRate(nad, Date.parse('2026-11-02T12:00:00')).value, 0.25);
  K.endMed(nad, D(2), Date.parse('2026-11-03T09:00:00'));
  eq('流量の薬を止めると 0 を記録', [nad.end, nad.rates[nad.rates.length - 1].value], [D(2), 0]);
  K.reopenMed(nad);
  eq('終了の取り消し', [nad.end, nad.rates.length], [null, 2]);
  eq('数字の表示', K.fmtNum(0.15000000001), '0.15');

  // γ などの計算（ユーザーの病院の組成）
  const fav = (name) => K.findFav(K.defaultFavMeds(), name);
  const mk = (name) => { const f = fav(name); return K.newMed({ name, cat: f.cat, unit: f.unit, conc: f, perDay: f.perDay }); };
  const gNad = mk('NAD');
  eq('NAD 5mg/50mL は 100µg/mL', K.concPerMl(gNad.conc, gNad.unit), 100);
  eq('NAD 3mL/h・50kg ＝ 0.1γ', K.fmtDose(gNad, K.doseFromMl(gNad, 3, 50)), '0.1');
  eq('γ は小数第2位まで', K.fmtDose(gNad, K.doseFromMl(gNad, 2.2, 62)), '0.06');
  eq('体重がなければ γ は出ない', K.doseFromMl(gNad, 3, null), null);
  eq('逆の計算：0.1γ・62kg', Math.round(K.mlFromDose(gNad, 0.1, 62) * 100) / 100, 3.72);
  eq('計算式', K.formulaText(gNad, 3, 50), '3mL/h × 100µg/mL ÷ 50kg ÷ 60 ＝ 0.1γ');
  const gDob = mk('DOB');
  eq('DOB 150mg/50mL・2mL/h・60kg', K.fmtDose(gDob, K.doseFromMl(gDob, 2, 60)), '1.67');
  const gAvp = mk('バソプレシン');
  eq('バソプレシン 1単位/mL', K.doseText(gAvp, K.doseFromMl(gAvp, 1.8, null)), '1.8単位/h');
  const gPro = mk('プロポフォール');
  eq('プロポフォール 400mg/40mL・6mL/h', K.doseText(gPro, K.doseFromMl(gPro, 6, null)), '60mg/h');
  const gMdz = mk('ミダゾラム');
  eq('ミダゾラム 50mg/50mL・3mL/h', K.doseText(gMdz, K.doseFromMl(gMdz, 3, null)), '3mg/h');
  const gDex = mk('デクスメデトミジン');
  eq('デクスメデトミジン 200µg/50mL・5mL/h', K.doseText(gDex, K.doseFromMl(gDex, 5, null)), '20µg/h');
  const gFen = mk('フェンタニル');
  eq('フェンタニル 0.5mg/10mL・1mL/h', K.doseText(gFen, K.doseFromMl(gFen, 1, null)), '50µg/h');
  const gNic = mk('ニカルジピン');
  eq('ニカルジピン 40mg/40mL・5mL/h', K.doseText(gNic, K.doseFromMl(gNic, 5, null)), '5mg/h');
  const gHep = mk('ヘパリン');
  eq('ヘパリン 1万U/50mL・2mL/h（1日量も）', K.doseText(gHep, K.doseFromMl(gHep, 2, null)), '400U/h（9600U/日）');
  const gIns = mk('インスリン');
  eq('インスリン 50U/50mL・2mL/h', K.doseText(gIns, K.doseFromMl(gIns, 2, null)), '2U/h');
  gNad.rates.push({ at: Date.now() - 3600000, ml: 3 });
  eq('今の量と mL/h', K.flowNow(gNad, 50), { dose: '0.1γ', ml: '3mL/h' });
  ok('体重なしは mL/h だけ', K.flowNow(gNad, null).needWeight && K.flowNow(gNad, null).dose === '3mL/h');
  K.endMed(gNad, ymd());
  eq('mL/h の薬を止めると 0mL/h', gNad.rates[gNad.rates.length - 1].ml, 0);
  const oldFavs = [{ name: 'NAD', cat: 'vaso', unit: 'γ' }, { name: 'CTRX', cat: 'abx', unit: '' }];
  ok('0.3.0 のよく使う薬に組成を足す', K.upgradeFavMeds(oldFavs) && oldFavs[0].amount === 5 && !!K.findFav(oldFavs, 'ニカルジピン') && !K.upgradeFavMeds(oldFavs));
  eq('メインプロブレム（#1）', M.mainProblem({ problems: ['敗血症性ショック', 'AKI'], disease: '敗血症' }), '#1 敗血症性ショック');
  eq('メインプロブレム（病名）', M.mainProblem({ problems: [], disease: '腹痛' }), '腹痛');

  // CCr（年代の真ん中と両端）
  const cItems = defaultLabItems();
  const creIt = cItems.find((x) => x.abbr === 'Cre');
  const cp = { ageBand: '80', sex: 'M', weight: 65, labs: [{ date: '2026-11-26', draw: 1, itemId: creIt.id, value: '1.30', flag: 'H' }, { date: '2026-11-27', draw: 1, itemId: creIt.id, value: '1.12', flag: 'H' }] };
  const cc = ccrOf(cp, cItems);
  eq('CCr 80代男性 65kg Cre 1.12（最新）', [cc.mid, cc.lo, cc.hi], [44, 41, 48]);
  eq('CCr の表示', ccrText(cc), 'CCr 約44（41〜48）mL/min');
  eq('女性は 0.85 倍', ccrOf({ ...cp, sex: 'F' }, cItems).mid, 38);
  eq('体重がなければ案内', ccrText(ccrOf({ ...cp, weight: null }, cItems)), 'CCr：体重を入れると出ます');
  eq('Cre がなければ出さない', ccrOf({ ...cp, labs: [] }, cItems), null);
  eq('10歳未満は出さない', ccrOf({ ...cp, ageBand: '0' }, cItems), null);
  eq('Cre 0.4 もそのまま', ccrOf({ ...cp, labs: [{ date: '2026-11-27', draw: 1, itemId: creIt.id, value: '0.4', flag: 'L' }] }, cItems).mid, 124);

  // 栄養
  const af = F.findFeedFav(F.defaultFavFeeds(), 'ペプタメン AF');
  eq('ペプタメン AF は 1.5kcal/mL', F.kcalPerMl(af), 1.5);
  const fc = F.newFeed({ ...af, mode: 'cont', ml: 40, at: Date.now() - 1000 });
  eq('持続 40mL/h は 24時間で 1440kcal', Math.round(F.kcalDay(fc, F.feedAt(fc))), 1440);
  eq('タンパク質（19g/200mL）', Math.round(F.proteinDay(fc, F.feedAt(fc)) * 10) / 10, 91.2);
  const mar = F.findFeedFav(F.defaultFavFeeds(), 'MA-R2.0');
  const fb = F.newFeed({ ...mar, mode: 'bolus', packs: 1, times: 3, at: Date.now() - 1000 });
  eq('単回 1パック × 3回 ＝ 1500kcal', F.kcalDay(fb, F.feedAt(fb)), 1500);
  eq('表示（パック × 回数）', F.changeText(fb, F.feedAt(fb)), '1パック × 3回');
  const np = { feeds: [fc, fb], weight: 60 };
  const tt = F.totals(np);
  eq('合計と kcal/kg', [Math.round(tt.kcal), Math.round(tt.kcalPerKg * 10) / 10], [2940, 49]);
  eq('タンパク質がわからない商品があれば出さない', tt.protein, null);
  eq('ペプチーノ 1.0kcal/mL・アイソカル 400kcal/267mL', [F.kcalPerMl(F.findFeedFav(F.defaultFavFeeds(), 'ペプチーノ')), F.findFeedFav(F.defaultFavFeeds(), 'アイソカル サポート Bag').packKcal], [1, 400]);
  const bf = F.findFeedFav(F.defaultFavFeeds(), 'ビーフリード');
  eq('ビーフリード 500mL 210kcal・アミノ酸 15g', [bf.route, bf.packMl, bf.packKcal, bf.protein], ['pn', 500, 210, 15]);
  F.endFeed(fc, ymd());
  eq('終了すると 0mL/h', fc.changes[fc.changes.length - 1].ml, 0);
  const op = { oral: [{ at: Date.parse(`${addDays(ymd(), -2)}T12:00:00`), npo: true }, { at: Date.parse(`${addDays(ymd(), -1)}T12:00:00`), npo: true }] };
  eq('絶食3日目', F.npoDay(op), 3);
  op.oral.push({ at: Date.now(), npo: false, form: '五分粥', diet: '糖尿病食' });
  eq('経口の表示', F.oralText(F.oralNow(op)), '五分粥 ・ 糖尿病食');
  F.setIntake(op, 5, '2026-11-27');
  eq('摂取量', F.intakeToday(op, '2026-11-27'), 5);
  ok('1枚目の栄養の1行', F.nutritionLine({ feeds: [F.newFeed({ ...af, mode: 'cont', ml: 40, start: addDays(ymd(), -1), at: Date.now() - 1000 })], oral: [] }).startsWith('経腸 ペプタメン AF 40mL/h'));

  // 申し送り（今日＝朝6時から）
  const now = Date.now();
  const st = dayStart(now);
  const hp = M.newPatient({ code: 'HOHO', nickname: 'x', ageBand: '70', sex: 'M', location: 'inpatient', admitDate: addDays(ymd(), -3) }, tpl);
  const ht = M.newTask({ label: '胸部CT', group: 'inpatient' });
  M.setState(ht, 'done');
  ht.doneAt = st + 1000;
  hp.tasks.push(ht);
  const hOld = M.newTask({ label: '昨日の採血', group: 'inpatient' });
  M.setState(hOld, 'done');
  hOld.doneAt = st - 1000;
  hp.tasks.push(hOld);
  hp.tasks.push(M.newTask({ label: '持参薬の確認', group: 'inpatient' }));
  const hNad = mk('NAD');
  hNad.start = addDays(ymd(), -2);
  hNad.rates.push({ at: st - 3600000, ml: 6 }, { at: st + 1000, ml: 3 });
  hp.meds.push(hNad);
  hp.weight = 50;
  hp.devices.push({ type: 'Aライン', insertedDate: addDays(ymd(), -5), removedDate: M.today() });
  hp.cultures.push(K.newCulture({ specimen: '尿', submitted: M.today() }));
  const ho = handoffItems(hp, [], now);
  ok('今日したこと：今日済んだタスクだけ', ho.done.includes('胸部CT 済') && !ho.done.some((x) => x.includes('昨日の採血')));
  ok('介入：流量の変更', ho.acts.includes('NAD 0.2γ → 0.1γ'));
  ok('介入：デバイス抜去と培養提出', ho.acts.includes('Aライン 抜去') && ho.acts.includes('尿培養 提出'));
  ok('申し送ること：残りのタスクと結果待ち', ho.todo.some((x) => x.startsWith('持参薬の確認')) && ho.todo.some((x) => x.startsWith('尿培養 結果待ち')));

  // 過去へ移すと続いている薬は終わる
  const pm = M.newPatient({ code: 'MMMM', nickname: 'x', ageBand: '70', sex: 'M', location: 'inpatient', admitDate: addDays(ymd(), -3) }, tpl);
  pm.meds.push(K.newMed({ name: 'MEPM', cat: 'abx', start: addDays(ymd(), -3) }));
  M.applyEnding(pm, 'transfer_dept', tpl);
  M.moveToPast(pm);
  eq('過去へ移すと薬は終了', pm.meds[0].end, ymd());

  // 培養
  const cu = K.newCulture({ specimen: '血液', submitted: '2026-11-01' });
  eq('血液培養は2セット・3日後に確認', [cu.sets, cu.due, K.cultureTitle(cu)], [2, '2026-11-04', '血液培養 2セット']);
  ok('確認日に今日のタスク', K.cultureDue(cu, '2026-11-04') && !K.cultureDue(cu, '2026-11-03'));
  K.deferCulture(cu, '2026-11-05');
  ok('先送り', !K.cultureDue(cu, '2026-11-04'));
  K.setCultureStage(cu, 'prelim', '2026-11-03');
  eq('途中報告で次は2日後', [cu.stage, cu.due], ['prelim', '2026-11-05']);
  K.setCultureStage(cu, 'sens', '2026-11-05');
  eq('感受性はその日に確認', cu.due, '2026-11-05');
  K.setCultureStage(cu, 'done', '2026-11-05');
  ok('確認済で終わり', !K.cultureOpen(cu) && cu.due === null);
  eq('尿培養はセット数なし', K.newCulture({ specimen: '尿' }).sets, null);

  // 帰宅：結果の出ていない培養はフォローへ
  const hc = M.newPatient({ code: 'HHHH', nickname: '帰宅', ageBand: '40', sex: 'M', location: 'er' }, tpl);
  hc.tasks.forEach((t) => M.setState(t, 'done'));
  hc.cultures.push(K.newCulture({ specimen: '尿' }));
  M.applyEnding(hc, 'home', tpl);
  hc.tasks.filter((t) => t.group === 'home').forEach((t) => M.setState(t, 'done'));
  eq('結果待ちの培養があればフォローへ', M.progress(hc), 'toFollowup');
  M.moveToFollowup(hc);
  eq('フォロー中は培養の結果を待つ', M.progress(hc), null);
  K.setCultureStage(hc.cultures[0], 'negative');
  eq('陰性ならフォロー終了', M.progress(hc), 'askPast');
  const due = M.newPatient({ code: 'IIII', nickname: 'x', ageBand: '50', sex: 'F', location: 'inpatient', admitDate: ymd() }, tpl);
  const before = M.openCount(due);
  due.cultures.push(K.newCulture({ specimen: '痰', submitted: addDays(ymd(), -3) }));
  eq('確認日の培養は残りに数える', M.openCount(due), before + 1);

  // 培養の報告書の読み取り
  const ctext = '```\nMEDPILOT-CULTURE v1\n検体|血液\nグラム|GNR\n菌|1|Escherichia coli|\n感受性|1|ABPC|>16|R\n感受性|1|CTRX|<=1|感性\n感受性|1|LVFX|2|中間\n菌|2|Enterococcus faecalis|少数\n感受性|2|ABPC|<=2|S\n説明です\n```';
  const cr = K.parseCultureText(ctext);
  eq('検体とグラム', [cr.specimen, cr.gram], ['血液', 'GNR']);
  eq('菌の数', cr.organisms.map((o) => o.name), ['Escherichia coli', 'Enterococcus faecalis']);
  eq('判定の言い換え', cr.organisms[0].sens.map((x) => x.sir), ['R', 'S', 'I']);
  eq('耐性の一覧', K.resistant(cr.organisms[0]), ['ABPC']);
  eq('陰性', K.parseCultureText('MEDPILOT-CULTURE v1\n検体|尿\n菌|0|陰性|').negative, true);

  // 入っていない項目
  ok('すぐ登録は未入力あり', M.missingInfo(M.newPatient({ code: 'JJJJ', nickname: '', location: 'er' }, tpl)));
  ok('全部入っていれば印なし', !M.missingInfo({ encId: { x: 1 }, nickname: 'a', ageBand: '50', sex: 'M' }));

  // 朝のまとめ（識別番号とタスク名だけ）
  const day = '2026-12-01';
  const mo = M.newPatient({ code: '7K3F', nickname: '秘密の名前', ageBand: '80', sex: 'F', ward: '5E', room: '512', disease: '肺炎', location: 'inpatient', admitDate: '2026-11-20' }, tpl);
  mo.tasks.push(M.newTask({ label: '胸部CT', group: 'inpatient', dueDate: day }));
  mo.tasks.push(M.newTask({ label: '明日の予定', group: 'inpatient', dueDate: addDays(day, 1) }));
  mo.cultures.push(K.newCulture({ specimen: '血液', submitted: '2026-11-28' }));
  mo.meds.push(K.newMed({ name: 'MEPM', cat: 'abx', start: '2026-11-25', planDays: 7 }));
  mo.devices.push({ type: 'CV', insertedDate: '2026-11-17', removedDate: null });
  const msg = buildMorning([mo], day);
  ok('回診の人数', msg.message.startsWith('回診 1人'));
  ok('今日の予定', msg.message.includes('・7K3F 胸部CT') && !msg.message.includes('明日の予定'));
  ok('培養の確認と抗菌薬の最終日', msg.message.includes('7K3F 血液培養 2セット 確認') && msg.message.includes('7K3F MEPM 最終日'));
  ok('IC 7日超とデバイス 14日超', msg.message.includes('IC 7日超：7K3F') && msg.message.includes('7K3F CV（15日目）'));
  ok('あだ名・ベッド・病名・年代は出さない', !/秘密|5E|512|肺炎|80代|女性/.test(msg.title + msg.message));
  ok('何もない日', buildMorning([], day).message.includes('今日の予定なし'));
  ok('受け取り先の名前', /^medpilot-[A-Za-z0-9]{22}$/.test(newTopic()));

  // 暗号
  const rec = await hashPin('123456');
  ok('PIN 正しい', await verifyPin('123456', rec));
  ok('PIN 違う', !(await verifyPin('654321', rec)));
  const keys = await createIdKeys('correct horse battery');
  const ct = await encryptId(keys, '47291056');
  const priv = await openPrivate(keys, 'correct horse battery');
  eq('ID を取り出せる', await decryptId(priv, ct), '47291056');
  let failed = false;
  try { await openPrivate(keys, 'wrong passphrase!!'); } catch (e) { failed = true; }
  ok('違う合言葉では開かない', failed);
  const keys2 = await changePass(keys, 'correct horse battery', 'new passphrase 123');
  eq('合言葉を変えても同じ ID', await decryptId(await openPrivate(keys2, 'new passphrase 123'), ct), '47291056');
  const c1 = await encryptId(keys, '47291056');
  ok('同じ ID でも毎回違う暗号文', c1 !== ct);
  const code = randomCode(new Set());
  ok('識別番号は4文字・紛らわしい文字なし', code.length === 4 && [...code].every((ch) => CODE_CHARS.includes(ch)));

  // バックアップ（合言葉で暗号化 → 戻す）
  const bkTopic = newTopic();
  const bkMeta = { security: { pin: { salt: 'x', hash: 'y' } }, settings: { theme: 'dark', demo: true, notify: { topic: bkTopic } }, templates: { er: [] }, labItems: [], idKeys: keys, favMeds: [], notifyQueue: [1], notifyState: { morning: { a: 1 } } };
  const bkPatients = [{ id: 'p1', code: 'ABCD', nickname: 'テスト', encId: 'enc', labs: [] }];
  const payload = makePayload(bkMeta, bkPatients, 1795700000000, '0.6.0');
  ok('PIN・通知の送り待ちは入れない', !payload.meta.security && !payload.meta.notifyQueue && !payload.meta.notifyState);
  ok('デモはオフで入れる・ID の鍵は入れる', payload.meta.settings.demo === false && !!payload.meta.idKeys && bkMeta.settings.demo === true);
  const sealed = await sealBackup(payload, 'correct horse battery');
  ok('ファイルの外から患者は見えない', !/ABCD|テスト|enc/.test(sealed) && JSON.parse(sealed).format === 'medpilot-backup');
  const back = await openBackup(sealed, 'correct horse battery');
  eq('同じ合言葉で戻せる', [back.patients[0].code, back.meta.settings.notify.topic, back.createdAt], ['ABCD', bkTopic, 1795700000000]);
  let bkErr = '';
  try { await openBackup(sealed, 'wrong passphrase!!'); } catch (e) { bkErr = e.message; }
  ok('違う合言葉では戻せない', /合言葉が違います/.test(bkErr));
  bkErr = '';
  try { await openBackup('{"hello":1}', 'x'); } catch (e) { bkErr = e.message; }
  ok('バックアップでないファイル', /バックアップファイルではありません/.test(bkErr));

  // まとめカルテ（病院の AI の答えを iPhone で読み取ったもの。読み間違い・画面のほかの文字つき）
  const favMeds = K.defaultFavMeds();
  const sumLines = [
    'Copilot に質問する',
    '【MedPilot まとめ】',
    '【プロフィール】',
    '年齢：82歳', '性別：女', '体重：45.5kg', '入院日：2O26/11/02', '主病名：誤嚥性肺炎', 'CODE：DNAR',
    '[プロブレム]', '#1 誤嚥性肺炎', '井2 心不全',
    '【経過】', '既往：高血圧、脳梗塞', 'アレルギー：なし', '#1 CTRX で開始、11/6 発熱続き', 'MEPM に変更。解熱傾向。', '#2 利尿薬で調整中。',
    '【薬】',
    '抗菌薬 セフトリアキソン 開始 2026/11/02 終了 2026/11/05',
    '抗菌薬 MEPM 開始 2026/11/06 予定 14日',
    '昇圧 ノルアドレナリン 開始 2026/11/03 量 0.05y',
    '鎮静 デクスメデトミジン 開始 2026/11/20 量 20µg/h',
    '【培養】',
    '2026/11/02 血液 2セット E. coli 耐性 ABPC LVFX',
    '2026/11/02 尿 陰性',
    '2026/11/24 喀痰 結果待ち',
    '【デバイス】', 'CV 挿入 2026/11/03', '尿道カテーテル 挿入 2026/11/02',
    '【栄養】', '経腸 ペプタメン AF 持続 40mL/h', '経口 嚥下食 2 糖尿病食',
    '【IC】', '最終IC 2026/11/20',
    '【予定】', '2026/11/30 CT 再検',
    '【おわり】',
    'メッセージを入力',
  ];
  const sumText = sumLines.join('\n');
  const sr = S.parseSummaryText(sumText, { today: '2026-11-27', favMeds });
  eq('まとめ：プロフィール', sr.profile, { ageBand: '80', sex: 'F', weight: 45.5, admitDate: '2026-11-02', disease: '誤嚥性肺炎', codeStatus: 'dnar' });
  eq('まとめ：プロブレム（井→#）', sr.problems, ['誤嚥性肺炎', '心不全']);
  eq('まとめ：経過（折り返しをつなぐ）', S.courseText(sr), '既往：高血圧、脳梗塞\nアレルギー：なし\n#1 CTRX で開始、11/6 発熱続きMEPM に変更。解熱傾向。\n#2 利尿薬で調整中。');
  eq('まとめ：薬の名前をそろえる', sr.meds.map((m) => m.name), ['CTRX', 'MEPM', 'NAD', 'デクスメデトミジン']);
  eq('まとめ：終了・予定・量（y→γ）', [sr.meds[0].end, sr.meds[1].planDays, sr.meds[2].dose, sr.meds[3].dose], ['2026-11-05', 14, { value: 0.05, unit: 'γ' }, { value: 20, unit: 'µg/h' }]);
  eq('まとめ：培養', sr.cultures.map((c) => `${c.specimen}|${c.sets}|${c.result}|${c.organisms.map((o) => `${o.name}:${o.resistant.join(',')}`).join('/')}`), ['血液|2|positive|E. coli:ABPC,LVFX', '尿|null|negative|', '痰|null|pending|']);
  eq('まとめ：デバイス・栄養・IC・予定', [sr.devices.map((d) => d.type), sr.feeds[0], sr.lastIC, sr.plans], [['CV', '尿カテ'], { route: 'en', mode: 'cont', ml: 40, name: 'ペプタメン AF' }, '2026-11-20', [{ date: '2026-11-30', label: 'CT 再検' }]]);
  eq('まとめ：経口を形態と治療食に', S.resolveOral(sr.oral, {}), { npo: false, form: '嚥下食2', diet: '糖尿病食' });
  ok('まとめ：最後まで読めた・画面のほかの文字は無視', sr.complete && !sr.skipped.length);
  // テンプレートの文まで読み取ってしまっても、見本の行は入らない
  const withTpl = S.parseSummaryText(`${S.summaryPrompt({})}\n${sumText}`, { today: '2026-11-27', favMeds });
  eq('まとめ：テンプレートの文があっても同じ', [withTpl.problems.length, withTpl.meds.length, withTpl.cultures.length, withTpl.plans.length, withTpl.skipped.length], [2, 4, 3, 1, 0]);
  // 2回に分けて貼った（重なりあり）
  const part1 = sumLines.slice(0, 21).join('\n');
  const part2 = sumLines.slice(16).join('\n');
  const twice = S.parseSummaryText(`${part1}\n${part2}`, { today: '2026-11-27', favMeds });
  eq('まとめ：重ねて貼っても1つずつ', [twice.problems.length, twice.course.length, twice.meds.length, twice.cultures.length, twice.complete, twice.skipped.length], [2, 2, 4, 3, true, 0]);
  const noEnd = S.parseSummaryText(sumLines.slice(0, 21).join('\n'), { today: '2026-11-27', favMeds });
  ok('まとめ：【おわり】がないと「まだ」', !noEnd.complete && noEnd.meds.length === 2);
  eq('まとめ：年のない日付は過去に', S.findDate('12/20 提出', '2026-11-27').date, '2025-12-20');
  eq('まとめ：予定の日付は先に', S.findDate('1/5 CT', '2026-11-27', 'future', true).date, '2027-01-05');

  // 登録してある患者に入れる
  const sNow = new Date(2026, 10, 27, 10, 0).getTime();
  const sMeta = { favMeds, favFeeds: F.defaultFavFeeds(), diet: { forms: F.DEFAULT_DIET_FORMS, types: F.DEFAULT_DIET_TYPES } };
  const sp = M.newPatient({ code: 'SUMM', location: 'inpatient', ageBand: '70', admitDate: '2026-11-02' }, tpl);
  sp.problems = ['誤嚥性肺炎'];
  const sItems = S.buildItems(sr, sp, sMeta, sNow);
  const age = sItems.find((it) => it.sec === 'profile' && /年代/.test(it.text));
  ok('まとめ：違う年代は最初はチェックなし（今の値を表示）', age && !age.on && age.note === '今：70代');
  ok('まとめ：同じプロブレムは「すでにあります」', sItems.find((it) => it.sec === 'problems' && it.text === '誤嚥性肺炎').dup);
  eq('まとめ：γ と µg/h を mL/h に直す', sItems.filter((it) => it.sec === 'meds').map((it) => it.note), ['', '', '1.4mL/h として入れます', '5mL/h として入れます']);
  const sPicked = new Set(sItems.filter((it) => it.on).map((it) => it.id));
  const sN = S.applyItems(sp, sItems, sPicked, { course: S.courseText(sr), now: sNow });
  ok('まとめ：入れた数', sN === sPicked.size + 1);
  eq('まとめ：入れたあとの患者', [sp.ageBand, sp.sex, sp.weight, sp.codeStatus, sp.problems, sp.lastICDate], ['70', 'F', 45.5, 'dnar', ['誤嚥性肺炎', '心不全'], '2026-11-20']);
  const sNad = sp.meds.find((m) => m.name === 'NAD');
  eq('まとめ：薬（終了・流量・組成）', [sp.meds.length, sp.meds[0].end, sNad.rates[0].ml, sNad.conc.amount, K.medDay(sp.meds[1], '2026-11-27')], [4, '2026-11-05', 1.4, 5, 22]);
  eq('まとめ：培養の段階', sp.cultures.map((c) => `${c.stage}|${c.due}`), ['done|null', 'negative|null', 'submitted|2026-11-27']);
  eq('まとめ：耐性は R として', K.resistant(sp.cultures[0].organisms[0]), ['ABPC', 'LVFX']);
  eq('まとめ：栄養・経口・予定', [Math.round(F.kcalDay(sp.feeds[0], F.feedAt(sp.feeds[0], sNow))), F.oralText(F.oralNow(sp)), sp.tasks.map((t) => `${t.dueDate}|${t.label}|${t.group}`)], [1440, '嚥下食2 ・ 糖尿病食', ['2026-11-30|CT 再検|inpatient']]);
  ok('まとめ：経過のまとめ', /^既往：高血圧/.test(sp.summaryText) && sp.summaryAt === sNow);
  const sHo = handoffItems(sp, [], sNow);
  ok('まとめ：読み込んだものは今日の申し送りの「介入」に出さない', !sHo.acts.length);
  const again = S.buildItems(sr, sp, sMeta, sNow).filter((it) => it.sec !== 'profile');
  ok('まとめ：2回目は全部「すでにあります」', again.every((it) => it.dup || !it.on));
  const unknownFeed = S.buildItems(S.parseSummaryText('【栄養】\n経腸 ラコール 持続 20mL/h', { today: '2026-11-27' }), sp, sMeta, sNow);
  ok('まとめ：よく使う栄養にないものは入れられない', unknownFeed.length === 1 && unknownFeed[0].off && !unknownFeed[0].apply);

  // 検査値・培養（病院の AI の形）
  const lt = '【MedPilot 検査】\n日付 2026/11/25 2026/11/26\nWBC 12.3H 10.1 H\nCRP 15.20H ー\nyGTP 4O 52H\n【おわり】';
  const lr = parseLabText(lt, '2026-11-27');
  eq('検査値（病院の AI の形）', lr.rows.map((r) => `${r.date}|${r.name}|${r.value}|${r.flag}`), ['2026-11-25|WBC|12.3|H', '2026-11-26|WBC|10.1|H', '2026-11-25|CRP|15.20|H', '2026-11-25|γGTP|40|', '2026-11-26|γGTP|52|H']);
  eq('検査値：テンプレートの文があっても同じ', parseLabText(`${labPrompt(defaultLabItems())}\n${lt}`, '2026-11-27').rows.length, 5);
  const ct2 = '【MedPilot 培養】\n検体：血液\nグラム：GNR\n菌1：Escherichia coli 菌量 3+\n感受性1：ABPC >16 R\n感受性1：CEZ <=2 5\n感受性1：LVFX 1\n【おわり】';
  const cr2 = K.parseCultureText(ct2);
  eq('培養（病院の AI の形）', [cr2.specimen, cr2.gram, cr2.organisms[0].name, cr2.organisms[0].amount, cr2.organisms[0].sens.map((x) => `${x.drug}|${x.mic}|${x.sir}`)], ['血液', 'GNR', 'Escherichia coli', '3+', ['ABPC|>16|R', 'CEZ|<=2|S', 'LVFX|1|']]);
  eq('培養：テンプレートの文があっても同じ', K.parseCultureText(`${K.CULTURE_PROMPT}\n${ct2}`).organisms.map((o) => o.sens.length), [3]);
  eq('培養 陰性（病院の AI の形）', K.parseCultureText('【MedPilot 培養】\n検体：尿\n菌：陰性\n【おわり】').negative, true);

  // 採血の予定日・何日かまとめて作るタスク（0.8.0）
  ok('血液検査・採血は採血の予定', M.isBloodName('血液検査') && M.isBloodName(' 採 血') && !M.isBloodName('血液培養') && !M.isBloodName('Xp'));
  const bk = dayKey();
  const bp = M.newPatient({ code: 'BLD1', location: 'inpatient' }, tpl);
  eq('予定がなければ今日の採血は未確認', M.dailyGet(bp).blood, 'unknown');
  M.setBloodDays(bp, [addDays(bk, 2), bk, addDays(bk, -1), addDays(bk, 2)], bk);
  eq('採血の日（過去は入れない・重なりなし）', bp.bloodDays, [bk, addDays(bk, 2)]);
  eq('今日を選ぶと今日の採血は「オーダー済」（0.23.0〜）', M.dailyGet(bp).blood, 'order');
  eq('予定の日は最初から「オーダー済」', M.dailyGet(bp, addDays(bk, 2)).blood, 'order');
  eq('予定でない日は未確認のまま', M.dailyGet(bp, addDays(bk, 1)).blood, 'unknown');
  M.setBloodDays(bp, [addDays(bk, 2)], bk);
  eq('今日を外すと未確認に戻す', M.dailyGet(bp).blood, 'unknown');
  M.dailySet(bp, 'blood', 'done');
  M.setBloodDays(bp, [bk, addDays(bk, 2)], bk);
  eq('確認済は変えない', M.dailyGet(bp).blood, 'done');
  const made = M.addDatedTasks(bp, { label: 'Xp', steps: 3, kind: M.taskKind('Xp'), dates: [addDays(bk, 3), addDays(bk, 1), addDays(bk, 3)] });
  eq('Xp は日ごとに「オーダー済」で作る', made.map((t) => `${t.dueDate}|${t.state}|${t.kind}|${t.group}`), [`${addDays(bk, 1)}|ordered|image|inpatient`, `${addDays(bk, 3)}|ordered|image|inpatient`]);
  M.addDatedTasks(bp, { label: '創部チェック', steps: 2, dates: [addDays(bk, 2)] });
  eq('予定は名前ごとに1行（採血も1行）', M.planGroups(bp, () => true, bk).map((g) => `${g.label}:${g.dates.map((x) => x.slice(5)).join(',')}`), [`Xp:${addDays(bk, 1).slice(5)},${addDays(bk, 3).slice(5)}`, `創部チェック:${addDays(bk, 2).slice(5)}`, `血液検査:${addDays(bk, 2).slice(5)}`]);
  const bAd = M.newPatient({ code: 'ADM1', location: 'er' }, tpl);
  M.admitNow(bAd, { admit: ['入院決定', '翌日以降の採血オーダー'] }, { ward: '5E', room: '501' });
  ok('入院の手続き：採血の日がなければ残る', bAd.tasks.find((t) => /採血/.test(t.label)).state === 'todo');
  M.setBloodDays(bAd, [addDays(bk, 1)], bk);
  ok('採血の日を選ぶと「翌日以降の採血オーダー」は済', M.markAdmitBlood(bAd) && bAd.tasks.find((t) => /採血/.test(t.label)).state === 'done');
  const bAd2 = M.newPatient({ code: 'ADM2', location: 'er' }, tpl);
  bAd2.bloodDays = [addDays(bk, 1)];
  M.admitNow(bAd2, { admit: ['翌日以降の採血オーダー'] }, { ward: '5E', room: '502' });
  ok('先に採血の日を選んでいれば、入院のときに済', bAd2.tasks.find((t) => t.group === 'admit').state === 'done');
  const bm = buildMorning([bp, { ...bAd, code: 'ADM1' }], addDays(bk, 2));
  ok('朝のまとめに今日の採血', /今日の採血：1人（BLD1）/.test(bm.message));
  const bh = handoffItems(bp, [], Date.now());
  ok('申し送り：3日以内の採血と Xp', bh.todo.some((x) => /血液検査$/.test(x)) && bh.todo.some((x) => /Xp$/.test(x)));

  // 0.8.1：病棟・入院の手続きの Xp
  ok('病棟に ICU・HCU2・HCU1', ['ICU', 'HCU2', 'HCU1'].every((w) => M.WARDS.includes(w)));
  ok('Xp の名前', M.isXpName('Xp') && M.isXpName('X線') && M.isXpName('ＸＰ') && !M.isXpName('CT'));
  const xa = M.newPatient({ code: 'XPA1', location: 'er' }, tpl);
  M.admitNow(xa, { admit: ['翌日以降の採血オーダー', '翌日以降のXpオーダー'] }, { ward: 'ICU', room: '3' });
  const xt = xa.tasks.find(M.isAdmitXp);
  ok('入院の手続きに Xp（採血とは別）', xt && xt.label === '翌日以降のXpオーダー' && !M.isAdmitXp(xa.tasks.find(M.isAdmitBlood)) && xt.state === 'todo');
  eq('ICU の病室', xa.bed, 'ICU-3');
  const xpMatch = (t) => M.isXpName(t.label);
  M.setTaskDates(xa, { label: 'Xp', dates: [addDays(bk, 1), addDays(bk, 3)], match: xpMatch }, bk);
  eq('Xp の日', M.xpDatesFrom(xa, bk), [addDays(bk, 1), addDays(bk, 3)]);
  ok('Xp はオーダー済で作る', xa.tasks.filter(xpMatch).every((t) => t.state === 'ordered' && t.steps === 3));
  const xRemoved = M.setTaskDates(xa, { label: 'Xp', dates: [addDays(bk, 3), addDays(bk, 4)], match: xpMatch }, bk);
  eq('Xp の日を選び直す', [M.xpDatesFrom(xa, bk), xRemoved.length], [[addDays(bk, 3), addDays(bk, 4)], 1]);
  ok('Xp の日を選ぶと手続きは済', M.markAdmitXp(xa) && xt.state === 'done');
  const xb = M.newPatient({ code: 'XPB1', location: 'er' }, tpl);
  M.addDatedTasks(xb, { label: 'Xp', steps: 3, kind: 'image', group: 'er', dates: [addDays(bk, 1)] });
  M.admitNow(xb, { admit: ['翌日以降のXpオーダー'] }, { ward: 'HCU1', room: '2' });
  ok('先に Xp の日があれば入院のときに済', xb.tasks.find(M.isAdmitXp).state === 'done');
  const tplOld = { admit: ['入院決定', '翌日以降の採血オーダー', 'リハビリオーダー'] };
  const setOld = {};
  ok('保存したひな形に Xp を1回だけ足す', upgradeTemplates(tplOld, setOld) && tplOld.admit[2] === '翌日以降のXpオーダー');
  tplOld.admit.splice(2, 1);
  ok('消したらもう足さない', !upgradeTemplates(tplOld, setOld) && !tplOld.admit.some((x) => /Xp/.test(x)));

  // 0.9.0：病棟の並び・「結果あり（確認待ち）」をなくす・残りTODO
  eq('病棟は ICU・HCU2・HCU1 がいちばん上', M.WARDS.slice(0, 4), ['ICU', 'HCU2', 'HCU1', '2E']);
  const old = M.newPatient({ code: 'OLD1', location: 'er' }, tpl);
  old.tasks[0].steps = 3;
  old.tasks[0].state = 'resulted';
  ok('古い「結果あり」はオーダー済に直す', M.migrateResulted(old) && old.tasks[0].state === 'ordered' && !M.migrateResulted(old));
  eq('古い「結果あり」も結果待ちとして表示', M.stateInfo({ steps: 3, kind: 'lab', state: 'resulted' }).text, '結果待ち');
  eq('3段階の棒は2つ', M.STEP_TOTAL({ steps: 3 }), 2);
  // 残りTODO（入院）
  const rp = M.newPatient({ code: 'RMN1', location: 'inpatient', admitDate: addDays(ymd(), -20) }, tpl);
  rp.tasks.push(M.newTask({ label: 'Xp', steps: 3, kind: 'image', group: 'inpatient' }));
  rp.tasks.push(M.newTask({ label: '嚥下評価', steps: 2, group: 'inpatient', dueDate: addDays(ymd(), -1) }));
  rp.tasks.push(M.newTask({ label: 'CT', steps: 3, group: 'inpatient', dueDate: addDays(ymd(), 2) }));
  rp.tasks.push(M.newTask({ label: '入院決定', steps: 2, kind: 'list', group: 'admit' }));
  const waitT = M.newTask({ label: '心エコー', steps: 3, group: 'inpatient' });
  waitT.state = 'ordered';
  rp.tasks.push(waitT);
  rp.devices = [{ id: 'dv1', type: 'CV', insertedDate: addDays(ymd(), -15), removedDate: null }, { id: 'dv2', type: '胃管', insertedDate: addDays(ymd(), -2), removedDate: null }];
  const rItems = M.remainingItems(rp);
  eq('残りTODO：回診・採血・手続き・未のタスク・IC・デバイス（結果待ちと明日以降は出さない）', rItems.map((x) => `${x.label}|${x.state}`), ['回診|未', '今日の採血|未確認', '入院決定|未', 'Xp|未', '嚥下評価|期限切れ', '家族IC|20日前', 'CV|留置16日目', '退院・転院|未入力', '薬・栄養|未']);
  M.dailySet(rp, 'visit', 'done');
  M.dailySet(rp, 'blood', 'yes');
  ok('採血「あり（確認未）」は残る・回診 済は消える', M.remainingItems(rp).some((x) => x.label === '今日の採血' && x.state === 'あり（確認未）') && !M.remainingItems(rp).some((x) => x.label === '回診'));
  M.dailySet(rp, 'blood', 'done');
  for (const t of rp.tasks) if (t.state === 'todo') M.setState(t, 'done');
  rp.lastICDate = ymd();
  rp.devices[0].removedDate = ymd();
  M.setOutlook(rp, 'nextweek');
  M.entrySet(rp, 'medfeed', 'same');
  M.entrySet(rp, 'lab', 'skip');
  eq('全部終われば 0', M.remainingCount([rp]), 0);
  // 残りTODO（救急外来）：ER の基本リストの未だけ
  const re = M.newPatient({ code: 'RMN2', location: 'er' }, tpl);
  M.setState(re.tasks[0], 'ordered');
  M.setState(re.tasks[1], 'none');
  eq('救急外来の残りTODO', M.remainingItems(re).map((x) => x.label), re.tasks.slice(2).map((t) => t.label));

  // ---- 0.10.0：担当・転棟・延ばす・酸素・何人も読み込む ----
  eq('ICU-3 を読む', M.parseBed('icu-3'), { ward: 'ICU', room: '3' });
  eq('HCU2 12 を読む', M.parseBed('HCU2 12'), { ward: 'HCU2', room: '12' });
  eq('病棟の名前をそろえる', [M.wardName('icu'), M.wardName('4e病棟'), M.wardName('5東')], ['ICU', '4E', '']);
  const wMine = M.newPatient({ code: 'MIN1', location: 'inpatient', ward: '4E', admitDate: addDays(dayKey(), -3) }, tpl);
  const wOther = M.newPatient({ code: 'OTH1', location: 'inpatient', ward: '4E', admitDate: addDays(ymd(), -2), mine: false }, tpl);
  ok('登録の担当・担当外（入っていない人は担当）', M.isMine(wMine) && !M.isMine(wOther) && M.isMine({ location: 'inpatient' }));
  ok('担当外は回診を残りTODOに出さない', M.remainingItems(wMine).some((x) => x.label === '回診') && !M.remainingItems(wOther).some((x) => x.label === '回診'));
  ok('担当外も採血は出す', M.remainingItems(wOther).some((x) => x.label === '今日の採血'));
  const bm2 = buildMorning([wMine, wOther], dayKey());
  ok('朝の通知：担当だけ数えて、担当外は人数だけ', bm2.message.includes('回診 1人（担当）') && bm2.message.includes('担当外 1人'));
  // 転棟
  eq('入院したときの病棟', M.wardLog(wMine), [{ ward: '4E', from: addDays(dayKey(), -3) }]);
  M.transferWard(wMine, { ward: 'ICU', room: '3', date: addDays(dayKey(), -1) });
  eq('転棟した', [wMine.ward, wMine.room, wMine.bed, M.wardLog(wMine).length], ['ICU', '3', 'ICU-3', 2]);
  M.transferWard(wMine, { ward: '4E', room: '12', date: dayKey() });
  eq('病棟の期間', M.wardPeriods(wMine).map((x) => `${x.ward}:${x.to ? 'x' : 'now'}`), ['4E:x', 'ICU:x', '4E:now']);
  eq('今日の転棟', M.transfersOn(wMine, dayKey()), [{ from: 'ICU', to: '4E' }]);
  ok('申し送りの介入に転棟', handoffItems(wMine, []).acts.includes('転棟 ICU → 4E'));
  M.editWardLog(wMine, 2, null);
  eq('転棟を消すと前の病棟に戻る', [wMine.ward, wMine.bed], ['ICU', 'ICU']);
  M.fixCurrentWard(wMine, 'HCU1', '5');
  eq('入力の直しは記録を足さない', [M.wardLog(wMine).length, M.wardLog(wMine)[1].ward, wMine.bed], [2, 'HCU1', 'HCU1-5']);
  eq('記録がない人は入院日から今の病棟', M.wardLog({ location: 'inpatient', ward: '5W', admitDate: '2026-11-01' }), [{ ward: '5W', from: '2026-11-01' }]);
  // 延ばす
  const zp = M.newPatient({ code: 'SNZ1', location: 'inpatient', ward: '4E', admitDate: addDays(ymd(), -20) }, tpl);
  zp.devices = [{ id: 'sd1', type: 'ドレーン', insertedDate: addDays(ymd(), -15), removedDate: null }];
  ok('延ばす前はアラーム', M.deviceWarn(zp.devices[0]) && M.icWarn(zp));
  zp.devices[0].warnFrom = addDays(ymd(), 3);
  M.snoozeIc(zp, addDays(ymd(), 2));
  ok('延ばすとアラームが止まる', !M.deviceWarn(zp.devices[0]) && M.deviceSnoozed(zp.devices[0]) && !M.icWarn(zp) && !M.remainingItems(zp).some((x) => x.type === 'device' || x.type === 'ic'));
  ok('延ばした日になるとまた出る', M.deviceWarnOn(zp.devices[0], addDays(ymd(), 3)) && M.icWarnOn(zp, addDays(ymd(), 2)));
  ok('朝の通知も延ばしたデバイスは出さない', !buildMorning([zp], ymd()).message.includes('ドレーン'));
  ok('申し送りには「◯まで延長」と出す', handoffItems(zp, []).todo.some((x) => x.startsWith('ドレーン 留置16日目') && x.includes('まで延長')));
  zp.lastICDate = addDays(ymd(), -8);
  ok('延ばしたあとに IC をしたら、延ばしは無効', M.icSnoozeUntil(zp) === null && M.icWarn(zp));
  // 酸素
  eq('酸素の書き方', [O.o2Text(O.newO2({ type: 'NC', flow: 2 })), O.o2Text(O.newO2({ type: 'HFNC', flow: 40, fio2: 50 })), O.o2Text(O.newO2({ type: 'vent', fio2: 30, peep: 5 })), O.o2Text(O.newO2({ type: 'RA', flow: 3 }))], ['鼻カニュラ 2L', 'HFNC 40L 50%', '人工呼吸器 FiO2 30% PEEP 5', '室内気']);
  eq('酸素を文から読む', ['鼻カニュラ 2L', 'HFNC 40L 50%', 'NPPV FiO2 40% PEEP 8', '室内気', 'リザーバーマスク 10L/分'].map((s) => O.o2Text(O.parseO2(s))), ['鼻カニュラ 2L', 'HFNC 40L 50%', 'NPPV FiO2 40% PEEP 8', '室内気', 'リザーバー 10L']);
  const xp = M.newPatient({ code: 'OXY1', location: 'inpatient', ward: 'ICU', admitDate: addDays(ymd(), -3) }, tpl);
  const oSt = dayStart();
  O.addO2(xp, O.newO2({ type: 'NC', flow: 2, at: oSt - 3600000 }));
  O.addO2(xp, O.newO2({ type: 'mask', flow: 5, at: oSt + 60000 }));
  ok('申し送りの介入に酸素の変化', handoffItems(xp, [], oSt + 120000).acts.includes('酸素 鼻カニュラ 2L → マスク 5L'));
  eq('今の酸素', O.o2Text(O.o2At(xp, oSt + 120000)), 'マスク 5L');
  // まとめカルテ：病棟・酸素・何人も
  const one = (n, age, sex, adm) => ['【MedPilot まとめ】', '【プロフィール】', `番号：${n}`, `年齢：${age}`, `性別：${sex}`, `入院日：${adm}`, '主病名：肺炎', '【プロブレム】', '#1 肺炎', '【病棟】', `${adm} ICU`, '2026/11/20 4E', '【酸素】', `${adm} リザーバー 10L`, '2026/11/21 鼻カニュラ 2L', '【おわり】'].join('\n');
  const mOpt = { today: '2026-11-29' };
  const ms = S.parseSummaryMulti(`ここは前置き\n${one(1, 82, '男', '2026/11/18')}\n\n${one(2, 65, '女', '2026/11/19')}`, mOpt);
  eq('何人分も：2人に分ける', ms.map((r) => [r.num, r.profile.ageBand, r.profile.sex, r.complete]), [[1, '80', 'M', true], [2, '60', 'F', true]]);
  eq('病棟と酸素を読む', [ms[0].wards, ms[0].o2.map((e) => O.o2Text(e))], [[{ ward: 'ICU', from: '2026-11-18' }, { ward: '4E', from: '2026-11-20' }], ['リザーバー 10L', '鼻カニュラ 2L']]);
  const cutR = S.parseSummaryMulti(`${one(1, 82, '男', '2026/11/18')}\n${one(2, 65, '女', '2026/11/19').split('\n').slice(0, 8).join('\n')}`, mOpt);
  ok('途中で切れた人がわかる', cutR.length === 2 && cutR[0].complete && !cutR[1].complete);
  eq('同じ番号を2回貼っても1人', S.parseSummaryMulti(`${one(1, 82, '男', '2026/11/18')}\n${one(1, 82, '男', '2026/11/18')}`, mOpt).length, 1);
  ok('1人用に何人分も入っていたら気づく', S.looksMulti(`${one(1, 82, '男', '2026/11/18')}\n${one(2, 65, '女', '2026/11/19')}`, mOpt) && !S.looksMulti(one(1, 82, '男', '2026/11/18'), mOpt));
  const pa = { id: 'A', admitDate: '2026-11-18', ageBand: '80', sex: 'M', disease: '肺炎', problems: [] };
  const pb = { id: 'B', admitDate: '2026-11-19', ageBand: '60', sex: 'F', disease: '', problems: [] };
  const pc = { id: 'C', admitDate: '2026-11-18', ageBand: '80', sex: 'F', disease: '', problems: [] };
  eq('更新：入院日・年代・性別で患者を選ぶ', S.matchPatients(ms, [pc, pb, pa]), ['A', 'B']);
  eq('更新：合う患者がいなければ選ばない', S.matchPatients(ms, [pc]), [null, null]);
  const tNow = new Date(2026, 10, 29, 10, 0).getTime();
  const sNew = M.newPatient({ code: '', location: 'inpatient', ward: '4E', admitDate: '2026-11-18' }, tpl);
  const its = S.buildItems(ms[0], sNew, {}, tNow);
  ok('病棟と酸素の項目ができる', its.some((x) => x.sec === 'wards') && its.some((x) => x.sec === 'o2'));
  const reg = M.newPatient({ code: 'NEW1', location: 'inpatient', ward: '5E', room: '7', admitDate: '2026-11-18' }, tpl);
  S.applyItems(reg, its, new Set(its.map((x) => x.id)), { fresh: true, now: tNow });
  eq('登録の画面で選んだ病棟が今の病棟', [reg.wardLog.map((e) => e.ward), reg.bed, reg.o2.length], [['ICU', '5E'], '5E-7', 2]);
  const upd = M.newPatient({ code: 'UPD1', location: 'inpatient', ward: 'ICU', room: '2', admitDate: '2026-11-18' }, tpl);
  const its2 = S.buildItems(ms[0], upd, {}, tNow);
  S.applyItems(upd, its2, new Set(its2.map((x) => x.id)), { now: tNow });
  eq('更新では読んだ病棟の流れになる', [upd.wardLog.map((e) => e.ward), upd.ward], [['ICU', '4E'], '4E']);
  ok('2回目は「すでにあります」', S.buildItems(ms[0], upd, {}, tNow).filter((x) => x.sec === 'wards' || x.sec === 'o2').every((x) => x.dup));
  // ---- 0.10.2：段階の自動・丸いチェック ----
  eq('段階を名前から（検査・画像・コンサルトは3、ほかは2）', ['Xp', 'CT', '血液検査', '心電図', '腹部エコー', 'コンサルト（整形）', '尿検査', '喀痰培養の提出', '持参薬確認', '嚥下評価'].map((s) => M.defaultSteps(s)), [3, 3, 3, 3, 3, 3, 3, 2, 2, 2]);
  eq('前に使った段階を優先', [M.defaultSteps('嚥下評価', { 嚥下評価: 3 }), M.defaultSteps('Xp', { Xp: 2 })], [3, 2]);
  const q3 = M.newTask({ label: 'CT', steps: 3 });
  const q2 = M.newTask({ label: '持参薬確認', steps: 2 });
  const qSeq = [M.quickNext(q3)];
  M.setState(q3, 'ordered'); qSeq.push(M.quickNext(q3));
  M.setState(q3, 'done'); qSeq.push(M.quickNext(q3));
  qSeq.push(M.quickNext(q2));
  M.setState(q2, 'done'); qSeq.push(M.quickNext(q2));
  M.setState(q2, 'none'); qSeq.push(M.quickNext(q2));
  eq('丸のチェック：未→次、済→1つ戻す、なし→未', qSeq, ['ordered', 'done', 'ordered', 'done', 'todo', 'todo']);
  ok('テンプレート：複数は番号つき、どちらも病棟・酸素',/番号：/.test(S.summaryPrompt({}, { multi: true })) && /【病棟】/.test(S.summaryPrompt({})) && /【酸素】/.test(S.summaryPrompt({})) && !/番号：/.test(S.summaryPrompt({})));

  // ---- 0.11.0：1行で入れる・まとめて足す・セット ----
  const QK = '2026-12-02'; // 水曜
  const qPats = [{ id: 'J', nickname: 'ジロー' }, { id: 'M', nickname: 'マツ' }, { id: 'K', nickname: 'けんじ' }];
  const qSets = [{ id: 'S1', name: '入院2日目' }];
  const QL = (text, extra = {}) => Q.parseQuickLine(text, { patients: qPats, sets: qSets, key: QK, ...extra });
  const qBrief = (text, extra) => QL(text, extra).entries.map((e) => [e.pids.join('+') || `?${e.name}`, e.label, e.dates]);
  eq('1行：基本と「、」で次の人', qBrief('ジロー 明日 採血、マツ CT'), [['J', '採血', ['2026-12-03']], ['M', 'CT', null]]);
  eq('1行：音声入力（「、」なし）でも区切る', qBrief('ジロー明日採血マツCT'), [['J', '採血', ['2026-12-03']], ['M', 'CT', null]]);
  eq('1行：何人にも（と）', qBrief('ジローとマツ 明日 採血'), [['J', '採血', ['2026-12-03']], ['M', '採血', ['2026-12-03']]]);
  eq('1行：何人にも（あだ名だけの所は次と同じ）', qBrief('ジロー、マツ 採血'), [['J', '採血', null], ['M', '採血', null]]);
  eq('1行：何個も（と・・）', qBrief('ジロー 採血とXp・心電図'), [['J', '採血', null], ['J', 'Xp', null], ['J', '心電図', null]]);
  eq('1行：スペースではタスクを分けない', qBrief('ジロー 喀痰培養 提出'), [['J', '喀痰培養 提出', null]]);
  eq('1行：「とろみ」の「と」は分けない', qBrief('ジロー とろみ確認'), [['J', 'とろみ確認', null]]);
  eq('1行：何日も（と）', qBrief('ジロー 12/3と12/5 採血'), [['J', '採血', ['2026-12-03', '2026-12-05']]]);
  eq('1行：明日から3日', qBrief('ジロー 明日から3日 採血'), [['J', '採血', ['2026-12-03', '2026-12-04', '2026-12-05']]]);
  eq('1行：月水金（水曜に書くと次の水曜）', qBrief('マツ 月水金 採血'), [['M', '採血', ['2026-12-04', '2026-12-07', '2026-12-09']]]);
  eq('1行：12/3〜12/5', qBrief('ジロー 12/3〜12/5 Xp'), [['J', 'Xp', ['2026-12-03', '2026-12-04', '2026-12-05']]]);
  eq('1行：同じ人で日を変える（あだ名のない区切りは前の人）', qBrief('ジロー 明日 採血、あさって Xp'), [['J', '採血', ['2026-12-03']], ['J', 'Xp', ['2026-12-04']]]);
  eq('1行：日付は次の人に引き継がない', qBrief('ジロー 明日 採血、マツ CT')[1][2], null);
  eq('1行：日付が後ろ', qBrief('ジロー 採血 明日'), [['J', '採血', ['2026-12-03']]]);
  eq('1行：日付が前（2つ）', qBrief('ジロー 明日 採血 あさって Xp'), [['J', '採血', ['2026-12-03']], ['J', 'Xp', ['2026-12-04']]]);
  eq('1行：日付が後ろ（2つ）', qBrief('ジロー 採血 明日 Xp あさって'), [['J', '採血', ['2026-12-03']], ['J', 'Xp', ['2026-12-04']]]);
  eq('1行：あだ名の書きゆれ（ひらがな・ー・半角）', [qBrief('じろ 採血')[0][0], qBrief('ｼﾞﾛｰ 採血')[0][0], qBrief('ケンジ CT')[0][0]], ['J', 'J', 'K']);
  eq('1行：曜日（今日が月曜なら来週）・来週の・3日後・1週間後', [Q.atomDate('月曜', '2026-11-30'), Q.atomDate('金曜', QK), Q.atomDate('来週の月曜', QK), Q.atomDate('来週の金曜', QK), Q.atomDate('3日後', QK), Q.atomDate('1週間後', QK), Q.atomDate('12月24日', QK), Q.atomDate('1/5', QK)], ['2026-12-07', '2026-12-04', '2026-12-07', '2026-12-11', '2026-12-05', '2026-12-09', '2026-12-24', '2027-01-05']);
  eq('1行：見つからない名前は「人を選ぶ」へ', qBrief('次郎 明日 採血'), [['?次郎', '採血', ['2026-12-03']]]);
  eq('1行：途中の知らない名前（1語 → 日付 → タスク）', qBrief('ジロー 採血、次郎 明日 CT'), [['J', '採血', null], ['?次郎', 'CT', ['2026-12-03']]]);
  eq('1行：選んだ人で入る', qBrief('次郎 明日 採血', { picks: { [Q.nameKey('次郎')]: 'J' } }), [['J', '採血', ['2026-12-03']]]);
  eq('1行：同じあだ名が2人', Q.parseQuickLine('マツ CT', { patients: [...qPats, { id: 'M2', nickname: 'まつ' }], key: QK }).entries[0].pids, ['M', 'M2']);
  ok('1行：過ぎた日・読めない日付は入れずに知らせる', (() => { const r = QL('ジロー 11/1 採血、マツ 12/40 CT'); return r.notes.length === 2 && r.entries.length === 1 && r.entries[0].dates === null; })());
  eq('1行：セットの名前', QL('ジロー 入院2日目、マツ 入院2日目セット').entries.map((e) => [e.pids[0], e.setId, e.blood]), [['J', 'S1', false], ['M', 'S1', false]]);
  eq('1行：「は」「を」「お願い」を取る', qBrief('ジローは明日採血をお願い'), [['J', '採血', ['2026-12-03']]]);
  eq('1行：「明日の採血」「ジローの CT」', [qBrief('ジロー 明日の採血'), qBrief('マツの CT')], [[['J', '採血', ['2026-12-03']]], [['M', 'CT', null]]]);
  eq('1行：日付だけの区切りは次の人へ', qBrief('明日、ジロー 採血'), [['J', '採血', ['2026-12-03']]]);
  eq('1行：英数字のあだ名は単語のときだけ', Q.parseQuickLine('マツ CT', { patients: [...qPats, { id: 'C', nickname: 'C' }], key: QK }).entries.map((e) => e.pids[0]), ['M']);
  ok('1行：タスクがないと知らせる', QL('ジロー 採血、マツ').notes.some((n) => /マツ/.test(n)));
  const qp = M.newPatient({ code: 'Q1', location: 'inpatient', ward: '4E', admitDate: QK }, M.DEFAULT_TEMPLATES);
  const a1 = M.addPlanItems(qp, [{ label: 'Xp', steps: 3, dates: null }], QK);
  const a2 = M.addPlanItems(qp, [{ label: 'Xp', steps: 3, dates: null }], QK);
  const a3 = M.addPlanItems(qp, [{ label: 'Xp', steps: 3, dates: ['2026-12-03', '2026-12-04'] }], QK);
  const xps = qp.tasks.filter((t) => t.label === 'Xp');
  eq('まとめて足す：同じ日の同じものは足さない・日付つきはオーダー済から', [a1.added, a2.skipped, a3.added, xps.map((t) => [t.dueDate, t.state])], [1, 1, 2, [[null, 'todo'], ['2026-12-03', 'ordered'], ['2026-12-04', 'ordered']]]);
  const b1 = M.addPlanItems(qp, [{ label: '採血', blood: true, dates: ['2026-12-03', '2026-12-04'] }], QK);
  const b2 = M.addPlanItems(qp, [{ label: '採血', blood: true, dates: ['2026-12-04'] }], QK);
  eq('まとめて足す：採血は予定日に', [b1.added, b2.skipped, qp.bloodDays], [2, 1, ['2026-12-03', '2026-12-04']]);
  const qe = M.newPatient({ code: 'Q2', location: 'er' }, M.DEFAULT_TEMPLATES);
  M.addPlanItems(qe, [{ label: '採血', steps: 3, blood: true, dates: null }], QK);
  eq('まとめて足す：救急外来は今日のタスク（採血もタスク）', qe.tasks.filter((t) => t.label === '採血').map((t) => [t.group, t.dueDate]), [['er', null]]);
  const set1 = { id: 'S1', name: '入院2日目', items: [{ label: '採血', offset: 0, steps: 3 }, { label: 'Xp', offset: 1, steps: 3 }] };
  eq('セット：今日なら「その日」は今日のタスク', M.expandSet(set1, null, QK).map((x) => [x.label, x.dates, x.blood]), [['採血', null, true], ['Xp', ['2026-12-03'], false]]);
  eq('セット：選んだ日を「その日」に', M.expandSet(set1, ['2026-12-05', '2026-12-08'], QK).map((x) => x.dates), [['2026-12-05', '2026-12-08'], ['2026-12-06', '2026-12-09']]);
  const fromTasks = M.setItemsFrom([{ label: 'Xp', steps: 3, date: null }, { label: '血液検査', steps: 3, date: '2026-12-03' }, { label: 'Xp', steps: 3, date: '2026-12-05' }, { label: 'Xp', steps: 3, date: null }], QK);
  eq('セット：今のタスクから（いちばん早い日がその日）', fromTasks, [{ label: 'Xp', offset: 0, steps: 3 }, { label: '血液検査', offset: 1, steps: 3 }, { label: 'Xp', offset: 3, steps: 3 }]);
  eq('セット：短い説明', M.setSummary({ items: fromTasks }), 'その日 Xp ／ 翌日 血液検査 ／ 3日後 Xp');
  ok('バックアップに TODO のセットも入る', !!makePayload({ settings: {}, taskSets: [set1] }, []).meta.taskSets);

  // ---- 0.12.0：まとめて延ばす・明日・残りのまとめ・Face ID ----
  // 0〜6時は「今日（6時区切り）」と日付がずれるので、このかたまりの間だけ時計を今日の昼12時にする
  withNoon(() => {
  const NK = dayKey();
  const N1 = addDays(NK, 1);
  const pz = M.newPatient({ code: 'Z1', location: 'inpatient', ward: '4E', admitDate: addDays(ymd(), -20) }, M.DEFAULT_TEMPLATES);
  M.addPlanItems(pz, [{ label: 'CT', steps: 3, dates: null }], NK);
  pz.devices = [{ id: 'd1', type: 'CV', insertedDate: addDays(ymd(), -20) }];
  pz.cultures = [{ id: 'c1', specimen: '血液', stage: 'submitted', submitted: addDays(ymd(), -3), due: ymd() }];
  pz.meds = [{ id: 'm1', name: 'CTRX', cat: 'abx', start: addDays(ymd(), -6), planDays: 7 }];
  eq('延ばす：残りTODO の中身', M.remainingItems(pz).map((x) => x.type), ['daily', 'daily', 'daily', 'task', 'culture', 'med', 'ic', 'device', 'entry', 'entry']);
  eq('延ばす：延ばせるのはタスク・培養・家族IC・デバイスだけ', M.postponable(pz).map((x) => x.type), ['task', 'culture', 'ic', 'device']);
  for (const it of M.postponable(pz)) M.postponeItem(pz, it, N1);
  eq('延ばす：延ばすと今日の残りから消える（回診・採血・Xp・抗菌薬・退院・転院・薬・栄養は残る）', M.remainingItems(pz).map((x) => x.type), ['daily', 'daily', 'daily', 'med', 'entry', 'entry']);
  eq('延ばす：延ばしたものは「明日」に出る', M.tomorrowItems(pz).map((x) => [x.type, x.label]), [['task', 'CT'], ['culture', '血液培養 確認'], ['ic', '家族IC'], ['device', 'CV']]);
  const pt = M.newPatient({ code: 'Z2', location: 'inpatient', ward: '4E', admitDate: addDays(ymd(), -6) }, M.DEFAULT_TEMPLATES);
  pt.bloodDays = [N1, addDays(NK, 2)];
  M.addPlanItems(pt, [{ label: 'Xp', steps: 3, dates: [N1, addDays(NK, 3)] }], NK);
  pt.devices = [{ id: 'd2', type: '尿カテ', insertedDate: addDays(ymd(), -12) }, { id: 'd3', type: 'Aライン', insertedDate: addDays(ymd(), -3) }];
  pt.meds = [{ id: 'm2', name: 'MEPM', cat: 'abx', start: addDays(ymd(), -5), planDays: 7 }];
  eq('明日：採血・日付つきタスク・抗菌薬の最終日・明日で7日の IC・明日で14日のデバイス', M.tomorrowItems(pt).map((x) => [x.type, x.label, x.state]), [['blood', '採血', '予定'], ['task', 'Xp', 'オーダー済'], ['med', 'MEPM 最終日', '7/7日目'], ['ic', '家族IC', '前回から7日'], ['device', '尿カテ', '留置14日目']]);
  eq('明日：今日もう出ているものは出さない', M.tomorrowItems(pz).some((x) => x.type === 'med'), false);
  eq('明日：数', M.tomorrowCount([pz, pt]), 9);
  const r1 = M.newPatient({ code: 'R1', location: 'inpatient', ward: '4E', admitDate: ymd() }, M.DEFAULT_TEMPLATES);
  M.addPlanItems(r1, [{ label: 'CT', steps: 3, dates: null }, { label: 'MRI', steps: 3, dates: null }], NK);
  M.setState(r1.tasks.find((t) => t.label === 'MRI'), 'ordered');
  const r2 = M.newPatient({ code: 'R2', location: 'inpatient', ward: '4E', admitDate: ymd(), mine: false }, M.DEFAULT_TEMPLATES);
  M.addPlanItems(r2, [{ label: 'Xp', steps: 3, dates: null }], NK);
  const er1 = M.newPatient({ code: 'E1', location: 'er' }, M.DEFAULT_TEMPLATES);
  eq('残りのまとめ：入院患者全員（担当外も）と結果待ち。救急外来は入れない', buildRest([r1, r2, er1], NK).message, '残り 6件（担当 4・担当外 2）\n・R1：回診・採血 未確認・Xp 未確認・CT\n\n担当外\n・R2：採血 未確認・Xp\n\n結果待ち（1）\n・R1：MRI');
  eq('残りのまとめ：全部終わっていれば「おつかれさま」', buildRest([er1], NK, '17:30'), { title: 'MedPilot 残りのまとめ 17:30', message: '残りの TODO はありません。おつかれさま！' });
  ok('時計：このかたまりの中は昼12時', new Date().getHours() === 12 && dayKey() === ymd());
  });
  const pkBytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
  eq('Face ID：鍵の id の書き方（行って戻る）', [...fromB64u(toB64u(pkBytes))], [...pkBytes]);
  const pkAd = new Uint8Array(37);
  pkAd[32] = 0x05;
  const pkAd2 = new Uint8Array(37);
  pkAd2[32] = 0x01;
  // ---- 0.12.1：退院・転院・死亡で、リストが途中でも一覧から外す ----
  withNoon(() => {
    const T0 = ymd();
    const pl = M.newPatient({ code: 'L1', location: 'inpatient', ward: '4E', admitDate: addDays(T0, -10) }, M.DEFAULT_TEMPLATES);
    M.addPlanItems(pl, [{ label: 'CT', steps: 3, dates: null }, { label: 'Xp', steps: 3, dates: [addDays(T0, 2)] }], dayKey());
    pl.meds = [{ id: 'm9', name: 'CTRX', cat: 'abx', start: addDays(T0, -3) }];
    M.applyEnding(pl, 'discharge', M.DEFAULT_TEMPLATES);
    pl.tasks.find((t) => t.label === '退院処方').state = 'done';
    eq('外す：退院・転院・死亡だけ（転科はリストがないので要らない）', ['discharge', 'transfer', 'death', 'transfer_dept'].map((type) => M.canLeaveList({ location: 'inpatient', ending: { type } })), [true, true, true, false]);
    const lp = M.leavePlan(pl);
    eq('外す：移すもの・なしにするもの・期限（7日後）', [lp.move.map((t) => t.label), lp.drop.map((t) => t.label), lp.due], [['退院サマリー', '紹介元への返書', '次回外来の予約', 'CT'], ['Xp'], addDays(T0, 7)]);
    M.leaveInpatientList(pl);
    eq('外す：帰宅後フォローへ・期限が入る・この先の予定はなし・薬はその日で終了', [pl.location, pl.homeDate, pl.tasks.filter((t) => t.group === 'followup' && M.isOpen(t)).map((t) => [t.label, t.dueDate === addDays(T0, 7)]), pl.tasks.find((t) => t.label === 'Xp').state, pl.meds[0].end], ['followup', T0, [['CT', true], ['退院サマリー', true], ['紹介元への返書', true], ['次回外来の予約', true]], 'none', T0]);
    eq('外す：フォローが全部済めば過去の一覧へ', (() => { for (const t of pl.tasks) if (M.isOpen(t)) t.state = 'done'; return M.progress(pl); })(), 'askPast');
  });
  // ---- 0.13.0：今日の進み具合（円形グラフ・色の帯） ----
  withNoon(() => {
    const K0 = dayKey();
    const g = M.newPatient({ code: 'G1', location: 'inpatient', ward: '4E', admitDate: ymd() }, M.DEFAULT_TEMPLATES);
    eq('進み具合：何もしていない日（回診・採血 未確認・Xp 未確認・退院・転院・薬・栄養＝未実施）', [M.todayProgress(g), M.statusOf(g)], [{ done: 0, over: 0, todo: 5, wait: 0, left: 5, total: 5 }, 'b']);
    M.dailySet(g, 'visit', 'done');
    M.dailySet(g, 'blood', 'yes');
    M.addPlanItems(g, [{ label: 'CT', steps: 3, dates: null }, { label: 'Xp', steps: 3, dates: null }], K0);
    const ct = g.tasks.find((t) => t.label === 'CT');
    M.setState(ct, 'ordered');
    const xp = g.tasks.find((t) => t.label === 'Xp');
    M.setState(xp, 'done');
    M.setOutlook(g, 'unknown');
    M.entrySet(g, 'medfeed', 'same', K0);
    M.entrySet(g, 'lab', 'skip', K0);
    eq('進み具合：済・結果待ち（オーダー済と採血 確認未）・未実施（今日決めた退院・転院と薬・栄養は済。検査値の「今日は入れない」は数えない）', M.todayProgress(g), { done: 4, over: 0, todo: 0, wait: 2, left: 1, total: 6 });
    eq('色の帯：やることがなく結果待ちだけなら黄', M.statusOf(g), 'a');
    M.addPlanItems(g, [{ label: '持参薬', steps: 2, dates: null }], K0);
    eq('色の帯：やることがあれば青（結果待ちより先）', M.statusOf(g), 'b');
    g.tasks.find((t) => t.label === '持参薬').dueDate = addDays(ymd(), -1);
    eq('色の帯：期限切れがあれば赤', [M.statusOf(g), M.todayProgress(g).over], ['r', 1]);
    for (const t of g.tasks) if (M.isOpen(t)) M.setState(t, 'done');
    M.dailySet(g, 'blood', 'done');
    eq('色の帯：今日の分が全部済めば緑', [M.statusOf(g), M.todayProgress(g).left], ['ok', 0]);
    const g2 = M.newPatient({ code: 'G2', location: 'inpatient', ward: '4E', admitDate: ymd(), mine: false }, M.DEFAULT_TEMPLATES);
    M.dailySet(g2, 'blood', 'none');
    M.dailySet(g2, 'xp', 'none');
    eq('色の帯：何もなければ灰（担当外は回診を数えない）', M.statusOf(g2), 'none');
    eq('円形グラフ：何人分かを足す', M.progressSum([g, g2]).total, M.todayProgress(g).total);
    eq('印の色：未は青・済は緑（期限切れだけ赤）', [M.stateInfo({ state: 'todo', steps: 2 }).tone, M.stateInfo({ state: 'done', steps: 2 }).tone, M.BLOOD.unknown.tone], ['b', 'ok', 'b']);
  });
  eq('Face ID：本人確認（UV）した答えだけ通す', [verifiedFlags(pkAd.buffer), verifiedFlags(pkAd2.buffer), verifiedFlags(new ArrayBuffer(10))], [true, false, false]);
  // ---- 0.15.0：赤を上に・全部済・今日済んだもの ----
  withNoon(() => {
    const K0 = dayKey();
    eq('並び：赤を上に（ほかは今までの順）', M.redFirst([{ label: 'a', tone: 'b' }, { label: 'b', tone: 'r' }, { label: 'c', tone: 'b' }, { label: 'd', tone: 'r' }]).map((x) => x.label), ['b', 'd', 'a', 'c']);
    const h = M.newPatient({ code: 'H1', location: 'inpatient', ward: '4E', admitDate: ymd() }, M.DEFAULT_TEMPLATES);
    for (const t of h.tasks) M.setState(t, 'done');
    M.addPlanItems(h, [{ label: 'CT', steps: 3, dates: null }, { label: '嚥下評価', steps: 2, dates: null }], K0);
    h.lastICDate = addDays(ymd(), -9);
    h.devices = [{ id: 'd1', type: '尿カテ', insertedDate: addDays(ymd(), -20) }];
    eq('全部済：できるものの数（回診・CT・嚥下評価・家族IC・薬・栄養。採血 未確認とデバイスと退院・転院は残す）', M.remainingItems(h).filter((it) => M.canMarkDone(h, it)).length, 5);
    const r = M.markAllDone(h, K0);
    eq('全部済：済にした数と残した数', r, { done: 5, left: 4 });
    eq('全部済：タスクは済（3段階は確認済）・回診 済・家族IC 今日・薬・栄養 変わりなし・採血・Xp（未確認）とデバイスと退院・転院は残る', [h.tasks.find((t) => t.label === 'CT').state, M.dailyGet(h).visit, h.lastICDate === ymd(), M.dailyGet(h).medfeed, M.remainingItems(h).map((it) => it.label)], ['done', 'done', true, 'same', ['今日の採血', '今日の Xp', '尿カテ', '退院・転院']]);
    M.dailySet(h, 'blood', 'yes');
    eq('全部済：採血 あり（確認未）は確認済に', [M.markAllDone(h, K0).done, M.dailyGet(h).blood], [1, 'done']);
    const done = M.doneTodayItems(h, K0).map((it) => it.label);
    eq('今日済んだもの：タスク・回診・採血・家族IC', ['CT', '嚥下評価', '回診', '今日の採血', '家族IC'].every((x) => done.includes(x)), true);
    eq('今日済んだもの：前の日に済ませたものは出ない', (() => { const t = h.tasks.find((x) => x.label === 'CT'); t.doneAt = Date.now() - 2 * 86400000; return M.doneTodayItems(h, K0).some((it) => it.label === 'CT'); })(), false);
  });
  // ---- 0.16.0：変わったこと・片付ける ----
  eq('版の大小', [cmpVersion('0.15.0', '0.16.0'), cmpVersion('0.16.0', '0.16.0'), cmpVersion('0.10.0', '0.9.9'), cmpVersion('1.0', '0.16.2')], [-1, 0, 1, 1]);
  eq('変わったこと：いちばん上が今の版', WHATS_NEW[0].v, APP_VERSION);
  eq('変わったこと：1つ前の版を見た人には今の版だけ・見たことがない人には新しい2つ・今の版を見た人には出さない', [unseenNotes(WHATS_NEW[1].v).map((n) => n.v), unseenNotes(undefined).map((n) => n.v), unseenNotes(APP_VERSION).length], [[WHATS_NEW[0].v], [WHATS_NEW[0].v, WHATS_NEW[1].v], 0]);
  await (async () => {
    const realNow = Date.now;
    const RealDate = Date;
    const now = new RealDate();
    const off = new RealDate(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0).getTime() - RealDate.now();
    // 昼12時の時計（withNoon と同じ。await をはさむので自分で戻す）
    globalThis.Date = class extends RealDate { constructor(...a) { if (a.length === 0) super(RealDate.now() + off); else super(...a); } static now() { return RealDate.now() + off; } };
    try {
      const K0 = dayKey();
      const a = M.newPatient({ code: 'TA', location: 'er' }, M.DEFAULT_TEMPLATES);
      const b = M.newPatient({ code: 'TB', location: 'inpatient', ward: '4E', admitDate: ymd() }, M.DEFAULT_TEMPLATES);
      M.addPlanItems(b, [{ label: 'CT', steps: 3, dates: null }, { label: '創部', steps: 2, dates: null }], K0);
      b.lastICDate = addDays(ymd(), -9);
      const q = tidyQueue([b, a]);
      eq('片付ける：入院が先（赤の家族IC が上）・救急外来はあと', [q[0].pid === b.id, q[0].key, q[q.length - 1].pid === a.id], [true, 'ic:', true]);
      const it = (p, key) => M.remainingItems(p).find((x) => `${x.type}:${x.id || x.f || ''}` === key);
      const ct = b.tasks.find((t) => t.label === 'CT');
      eq('片付ける：3段階はオーダー済にできる', [await applyTidy(b, it(b, `task:${ct.id}`), 'ordered'), ct.state], ['done', 'ordered']);
      const sb = b.tasks.find((t) => t.label === '創部');
      eq('片付ける：明日へ（期限が明日に）', [await applyTidy(b, it(b, `task:${sb.id}`), 'later'), sb.dueDate], ['later', addDays(ymd(), 1)]);
      eq('片付ける：採血 未確認 → なし', [await applyTidy(b, it(b, 'daily:blood'), 'b:none'), M.dailyGet(b).blood], ['done', 'none']);
      eq('片付ける：家族IC 今日した', [await applyTidy(b, it(b, 'ic:'), 'done'), b.lastICDate], ['done', ymd()]);
      const first = a.tasks.find((t) => M.isOpen(t));
      const n0 = a.tasks.length;
      eq('片付ける：削除', [await applyTidy(a, it(a, `task:${first.id}`), 'del'), a.tasks.length], ['del', n0 - 1]);
      eq('片付ける：知らないボタンでは何も変えない', await applyTidy(a, it(a, `task:${a.tasks.find((t) => M.isOpen(t)).id}`), 'nope'), null);
    } finally {
      globalThis.Date = RealDate;
      Date.now = realNow;
    }
  })();

  // ---- 0.17.0：時刻つきの TODO・救急外来のセット・1行で救急外来も ----
  {
    const T0 = new Date(2026, 11, 2, 14, 0, 0).getTime(); // 12/2（水）14:00
    const at = (d, h, m = 0) => new Date(2026, 11, d, h, m, 0).getTime();
    eq('時刻：何時（6時間前〜18時間後のうちのその時刻）', [M.timeAt({ h: 16, m: 0 }, null, T0), M.timeAt({ h: 10, m: 0 }, null, T0), M.timeAt({ h: 2, m: 0 }, null, T0), M.timeAt({ h: 7, m: 30 }, null, T0)], [at(2, 16), at(2, 10), at(3, 2), at(3, 7, 30)]);
    const N23 = at(2, 23);
    eq('時刻：夜勤中（23時）の「2時」は今夜・「10時」は明日の朝', [M.timeAt({ h: 2, m: 0 }, null, N23), M.timeAt({ h: 10, m: 0 }, null, N23)], [at(3, 2), at(3, 10)]);
    eq('時刻：◯分後・日付つき・◯分後と日付は一緒に使えない', [M.timeAt({ rel: 30 }, null, T0), M.timeAt({ h: 9, m: 0 }, '2026-12-05', T0), M.timeAt({ rel: 30 }, '2026-12-05', T0)], [T0 + 30 * 60000, at(5, 9), null]);
    eq('時刻：表示（今日・明日・ほかの日）', [M.timeText(at(2, 16), T0), M.timeText(at(3, 9, 5), T0), M.timeText(at(5, 9), T0)], ['16:00', '明日 9:05', '12/5 9:00']);
    const mv = M.newTask({ label: 'CT', steps: 3 });
    mv.dueAt = at(2, 16, 30);
    M.moveTaskDate(mv, '2026-12-04');
    eq('延ばす：時刻は同じまま新しい日へ', [mv.dueDate, mv.dueAt], ['2026-12-04', at(4, 16, 30)]);

    const qT = (text, extra) => QL(text, extra).entries.map((e) => [e.pids.join('+') || `?${e.name}`, e.label, e.dates, e.time]);
    eq('1行：時刻（16時・16時半・16:30・午後4時・夜9時）', ['ジロー 16時 血ガス', 'ジロー 16時半 血ガス', 'ジロー 16:30 血ガス', 'ジロー 午後4時 血ガス', 'ジロー 夜9時 血ガス'].map((s) => qT(s)[0][3]), [{ h: 16, m: 0 }, { h: 16, m: 30 }, { h: 16, m: 30 }, { h: 16, m: 0 }, { h: 21, m: 0 }]);
    eq('1行：◯分後・◯時間後・1時間半後', ['マツ 30分後 再評価', 'マツ 2時間後 再評価', 'マツ 1時間半後 再評価'].map((s) => qT(s)[0][3]), [{ rel: 30 }, { rel: 120 }, { rel: 90 }]);
    eq('1行：時刻が後ろ・日付と時刻', [qT('ジロー 血ガス 16時'), qT('マツ 明日 9時 CT')], [[['J', '血ガス', null, { h: 16, m: 0 }]], [['M', 'CT', ['2026-12-03'], { h: 9, m: 0 }]]]);
    eq('1行：時刻を2つ（後ろ）', qT('ジロー 採血 9時 CT 10時').map((x) => [x[1], x[3]]), [['採血', { h: 9, m: 0 }], ['CT', { h: 10, m: 0 }]]);
    eq('1行：「24時間蓄尿」は時刻にしない', qT('ジロー 24時間蓄尿'), [['J', '24時間蓄尿', null, null]]);
    ok('1行：◯分後と日付は一緒に使えない（時刻なしで入れて知らせる）', (() => { const r = QL('ジロー 明日 30分後 採血'); return r.entries.length === 1 && r.entries[0].time === null && r.notes.length === 1; })());
    eq('1行：時刻つきの採血は「今日の採血」ではなくタスク', [QL('ジロー 16時 採血').entries[0].blood, QL('ジロー 採血').entries[0].blood], [false, true]);

    const ePats = [...qPats, { id: 'E3', nickname: '', booth: '3' }, { id: 'E12', nickname: 'タロー', booth: '12' }];
    const EL = (text, extra = {}) => Q.parseQuickLine(text, { patients: ePats, key: QK, ...extra }).entries;
    eq('1行：ブース番号（3番・ブース3・ER3・ER-3・3番ブース）', ['3番 CT', 'ブース3 CT', 'ER3 CT', 'ER-3 CT', '3番ブース CT'].map((s) => EL(s).map((e) => [e.pids[0], e.label])), Array(5).fill([['E3', 'CT']]));
    eq('1行：ブース番号とあだ名を続けて', EL('3番 16時 CT、タロー 採血、12番 心電図').map((e) => [e.pids[0], e.label, e.time]), [['E3', 'CT', { h: 16, m: 0 }], ['E12', '採血', null], ['E12', '心電図', null]]);
    eq('1行：いないブース番号は「人を選ぶ」へ', EL('5番 CT').map((e) => [e.pids.length, e.name]), [[0, '5番']]);
    const eSets = [{ id: 'ES', name: '胸痛（見本）', where: 'er' }, { id: 'IS', name: '入院2日目' }];
    eq('1行：セットは「（見本）」を書かなくても・時刻は付けない', EL('3番 胸痛、ジロー 16時 入院2日目', { sets: eSets }).map((e) => [e.setId, e.time]), [['ES', null], ['IS', null]]);

    eq('セット：使う場所（前からのものは入院）', [M.setWhere({}), M.setWhere({ where: 'er' }), M.setsFor(eSets, 'er').map((s) => s.id), M.setsFor(eSets, 'in').map((s) => s.id)], ['in', 'er', ['ES'], ['IS']]);
    const smp = M.erSampleSets();
    ok('救急外来の見本：4つ・名前に「見本」・全部その日', smp.length === 4 && smp.every((s) => /見本/.test(s.name) && s.where === 'er' && s.items.length && s.items.every((it) => it.offset === 0)));
    const st = { upgrades: [] };
    const sl = [{ id: 'x', name: '入院2日目' }];
    eq('救急外来の見本は1回だけ足す（消した人にはもう足さない）', [upgradeTaskSets(sl, st), sl.length, upgradeTaskSets([sl[0]], st)], [true, 5, false]);

    const tp = M.newPatient({ code: 'T1', location: 'er' }, M.DEFAULT_TEMPLATES);
    const r1 = M.addPlanItems(tp, [{ label: '血液検査', steps: 3, dates: null, time: { h: 16, m: 0 } }, { label: '血ガス', steps: 2, dates: null, time: { rel: 30 } }], QK, T0);
    const bl = tp.tasks.filter((t) => t.label === '血液検査');
    const gas = tp.tasks.find((t) => t.label === '血ガス');
    eq('時刻つきで足す：同じ名前の「未」に時刻を付ける・新しいものは「未」', [r1.added, bl.length, bl[0].dueAt, gas.state, gas.dueAt], [2, 1, at(2, 16), 'todo', T0 + 30 * 60000]);
    const ip = M.newPatient({ code: 'T2', location: 'inpatient', ward: '4E', admitDate: QK }, M.DEFAULT_TEMPLATES);
    M.addPlanItems(ip, [{ label: 'CT', steps: 3, dates: ['2026-12-03'], time: { h: 9, m: 0 } }, { label: '採血', steps: 3, dates: null, time: { h: 16, m: 0 } }], QK, T0);
    const ct = ip.tasks.find((t) => t.label === 'CT');
    eq('時刻つきで足す：日付つきの3段階も「未」から・時刻つきの採血はタスク', [ct.state, ct.dueDate, ct.dueAt, ip.tasks.some((t) => t.label === '採血'), (ip.bloodDays || []).length], ['todo', '2026-12-03', at(3, 9), true, 0]);

    const rp = M.newPatient({ code: 'T3', location: 'er' }, M.DEFAULT_TEMPLATES);
    const lateT = M.newTask({ label: '再評価', steps: 2, group: 'er' });
    lateT.dueAt = Date.now() - 60000;
    const soonT = M.newTask({ label: '血ガス', steps: 2, group: 'er' });
    soonT.dueAt = Date.now() + 3600000;
    rp.tasks.push(soonT, lateT);
    const ri = M.redFirst(M.remainingItems(rp));
    const gi = ri.find((x) => x.label === '血ガス');
    eq('時刻：過ぎたら赤で上・まだなら時刻を出す', [ri[0].label, ri[0].tone, gi.tone, gi.state], ['再評価', 'r', 'b', M.timeText(soonT.dueAt)]);

    const wp = { code: 'W1', nickname: 'ジロー', location: 'er', tasks: [] };
    const w1 = M.newTask({ label: '血ガス', steps: 2 });
    w1.dueAt = T0 + 3600000;
    const w2 = M.newTask({ label: 'CT', steps: 3 });
    w2.dueAt = T0 + 3600000;
    w2.state = 'ordered';
    const w3 = M.newTask({ label: '再評価', steps: 2 });
    w3.dueAt = T0 - 600000;
    wp.tasks.push(w1, w2, w3);
    const ww = [...timedWanted([wp], T0, 30).values()];
    eq('時刻の通知：未だけ・2回目は30分後・過ぎた1回目は送らず2回目だけ', ww.map((x) => [x.message, x.at - T0]), [['W1 血ガス（15:00）', 3600000], ['W1 血ガス まだ済にしていません（15:00）', 5400000], ['W1 再評価 まだ済にしていません（13:50）', 1200000]]);
    ok('時刻の通知：識別番号とタスク名だけ（あだ名は出さない）', ww.every((x) => !/ジロー/.test(x.message) && !/ジロー/.test(x.title)));
    M.setState(w1, 'done');
    eq('時刻の通知：済にしたら出さない', [...timedWanted([wp], T0, 0).keys()].length, 0);
    eq('時刻の通知：時刻を変えたら別の通知（前の予約は取り消される）', (() => { M.setState(w1, 'todo'); const a = [...timedWanted([wp], T0, 0).keys()][0]; w1.dueAt += 1800000; const b = [...timedWanted([wp], T0, 0).keys()][0]; return a !== b; })(), true);
  }

  // ---- 0.18.0：全部済にする・＋30分・なしにも ✓ ----
  withNoon(() => {
    const K0 = dayKey();
    const e = M.newPatient({ code: 'AE', location: 'er' }, M.DEFAULT_TEMPLATES);
    e.tasks.find((t) => t.label === '画像').state = 'ordered';
    e.tasks.push(M.newTask({ label: 'CT', steps: 3, group: 'er', dueDate: addDays(ymd(), 2) }));
    const dry = M.markEverythingDone(e, K0, false);
    const unchanged = e.tasks.every((t) => t.state !== 'done');
    const r = M.markEverythingDone(e, K0);
    eq('全部済：今日の TODO のタスクは済・結果待ち（TODO に出ない）と家族IC と明日以降は残す・数えるだけでは変えない', [dry.done, unchanged, r.done, r.left, e.tasks.map((t) => [t.label, t.state])], [3, true, 3, 1, [['血液検査', 'done'], ['画像', 'ordered'], ['心電図', 'done'], ['コンサルト', 'done'], ['家族IC', 'todo'], ['CT', 'todo']]]);
    const ip = M.newPatient({ code: 'AI', location: 'inpatient', ward: '4E', admitDate: ymd() }, M.DEFAULT_TEMPLATES);
    ip.lastICDate = addDays(ymd(), -9);
    M.dailySet(ip, 'blood', 'yes', K0);
    ip.tasks.push(M.newTask({ label: '創部', steps: 2, group: 'inpatient' }));
    const ri = M.markEverythingDone(ip, K0);
    eq('全部済：回診・採血・Xp は済・薬・栄養は変わりなし、家族IC・退院・転院・検査値は残す（記録を変えない）', [ri.done, ri.left, M.dailyGet(ip, K0).visit, M.dailyGet(ip, K0).blood, M.dailyGet(ip, K0).xp, M.dailyGet(ip, K0).medfeed, ip.lastICDate], [5, 3, 'done', 'done', 'done', 'same', addDays(ymd(), -9)]);
    const op = M.newPatient({ code: 'AO', location: 'inpatient', ward: '4E', admitDate: ymd(), mine: false }, M.DEFAULT_TEMPLATES);
    const ro = M.markEverythingDone(op, K0);
    eq('全部済（0.21.0〜）：採血・Xp 未確認も確認済に・担当外の回診はさわらない', [ro.done, ro.left, M.dailyGet(op, K0).blood, M.dailyGet(op, K0).xp, M.dailyGet(op, K0).visit], [2, 0, 'done', 'done', 'todo']);
    const ep = M.newPatient({ code: 'AL', location: 'er' }, M.DEFAULT_TEMPLATES);
    const tl = M.newTask({ label: '再評価', steps: 2, group: 'er' });
    tl.dueAt = Date.now() - 60000;
    ep.tasks.push(tl);
    ok('＋30分：時刻を過ぎたタスクに印', M.remainingItems(ep, K0).find((x) => x.id === tl.id).timeLate === true);
  });
  ok('なしにも ✓（未には出さない）', checkBtn({ id: 'x' }, 'task', '', 'none').includes('✓') && !checkBtn({ id: 'x' }, 'task', '', '').includes('✓'));

  // ---- 0.19.0：あだ名を主役に・済んだ行は下へ・「未」の印をやめる・進み具合 ----
  {
    const wp = { id: 'w', code: 'MTD7', nickname: 'サクラ', bed: 'ER-3' };
    eq('だれか：あだ名 → 病室 → 識別番号の順', [M.whoName(wp), M.whoName({ ...wp, nickname: '' }), M.whoName({ code: 'MTD7', nickname: '', bed: '' })], ['サクラ', 'ER-3', 'MTD7']);
    const wh = M.whoHtml(wp);
    ok('だれか：あだ名が太く、病室と識別番号は小さく後ろに', wh.indexOf('サクラ') < wh.indexOf('ER-3') && wh.indexOf('ER-3') < wh.indexOf('MTD7') && /<b class="who-n">サクラ<\/b>/.test(wh));
    ok('だれか：あだ名がない人は病室が主役（識別番号は1回だけ）', /<b class="who-n">ER-6<\/b>/.test(M.whoHtml({ code: 'KRC3', nickname: '', bed: 'ER-6' })) && M.whoHtml({ code: 'KRC3', nickname: '', bed: '' }).split('KRC3').length === 2);
    ok('だれか：あだ名の記号はそのまま出さない', !M.whoHtml({ code: 'X', nickname: '<b>', bed: '' }).includes('<b>'));
    const ts = ['a', 'b', 'c', 'd'].map((l) => M.newTask({ label: l, steps: 3 }));
    ts[0].state = 'done';
    ts[1].state = 'ordered';
    ts[2].state = 'none';
    eq('並び：まだのもの（未・待ち）が上、済・なしは下（その中の順はそのまま）', M.openFirst(ts).map((t) => t.label), ['b', 'd', 'a', 'c']);
    const pp = { id: 'p1' };
    const todo = M.newTask({ label: '心電図', steps: 2, kind: 'free' });
    const done = { ...M.newTask({ label: 'CT', steps: 3 }), state: 'done' };
    ok('行：「未」の印と「自分で追加」は出さない', !/>未</.test(taskRow(pp, todo)) && !/自分で追加/.test(taskRow(pp, todo)));
    ok('行：済んだ行は薄く（fin）、印は「確認済」', /class="trow fin"/.test(taskRow(pp, done)) && />確認済</.test(taskRow(pp, done)) && !/class="trow fin"/.test(taskRow(pp, todo)));
    ok('行：見るだけの一覧（フォローの終わったもの）では「未」も出す', />未</.test(taskRow(pp, todo, { readonly: true })));
    eq('進み具合', [/残り 3／6/.test(progHtml(3, 6)), /全部済 6/.test(progHtml(0, 6)), progHtml(0, 0)], [true, true, '']);
  }

  // ---- 0.20.0：今日の Xp・TODO の見出し（入院が上）・追加ボタンの文字 ----
  withNoon(() => {
    const K0 = dayKey();
    const xp = M.newPatient({ code: 'XA', location: 'inpatient', ward: '4E', admitDate: ymd() }, M.DEFAULT_TEMPLATES);
    eq('今日の Xp：最初は「未確認」で、残りTODO に出る', [M.dailyGet(xp, K0).xp, M.remainingItems(xp, K0).map((it) => it.label)], ['unknown', ['回診', '今日の採血', '今日の Xp', '退院・転院', '薬・栄養']]);
    M.dailySet(xp, 'visit', 'done', K0);
    ok('今日の Xp：ほかを押しても、選ぶまでは記録に残さない', !('xp' in xp.daily[K0]) && M.dailyGet(xp, K0).xp === 'unknown');
    xp.tasks.push(M.newTask({ label: '胸部Xp', steps: 3, group: 'inpatient' }));
    eq('今日の Xp：Xp のタスクが今日あれば出さない（そのタスクで見る）', [M.dailyGet(xp, K0).xp, M.remainingItems(xp, K0).some((it) => it.f === 'xp')], ['task', false]);
    xp.tasks.pop();
    xp.tasks.push(M.newTask({ label: 'Xp', steps: 3, group: 'inpatient', dueDate: addDays(ymd(), 2) }));
    eq('今日の Xp：明日以降の Xp の予定だけなら、今日は確認を出す', M.dailyGet(xp, K0).xp, 'unknown');
    M.dailySet(xp, 'xp', 'yes', K0);
    eq('今日の Xp：あり（確認未）は待ち、全部済で確認済に（採血 未確認も）', [M.canMarkDone(xp, M.remainingItems(xp, K0).find((it) => it.f === 'xp'), K0), M.markEverythingDone(xp, K0).done, M.dailyGet(xp, K0).xp, M.dailyGet(xp, K0).blood], [true, 3, 'done', 'done']);
    eq('今日の Xp：済んだものに出る', M.doneTodayItems(xp, K0).filter((it) => it.f === 'xp').map((it) => it.state), ['あり（確認済）']);
    const xe = M.newPatient({ code: 'XE', location: 'er' }, M.DEFAULT_TEMPLATES);
    ok('今日の Xp：救急外来の人には出さない', !M.remainingItems(xe, K0).some((it) => it.type === 'daily'));

    const mk = (code, loc, mine) => M.newPatient({ code, location: loc, ward: '4E', admitDate: ymd(), mine }, M.DEFAULT_TEMPLATES);
    const gs = todoGroups([mk('E1', 'er'), mk('O1', 'inpatient', false), mk('M1', 'inpatient', true)]);
    eq('TODO の順：入院（担当）→ 入院（担当外）→ 救急外来', gs.map((g) => [g.title, g.list.map((p) => p.code)]), [['入院（担当）', ['M1']], ['入院（担当外）', ['O1']], ['救急外来', ['E1']]]);
    eq('TODO の順：担当外がいなければ「入院患者」', todoGroups([mk('M1', 'inpatient', true)])[0].title, '入院患者');
  });

  // ---- 0.21.0：見出しごとの「全部済」（今日の分だけ。採血・Xp も） ----
  withNoon(() => {
    const K0 = dayKey();
    eq('見出しの組：担当・担当外・救急外来の印', todoGroups([]).map((g) => g.key), ['mine', 'other', 'er']);
    const p = M.newPatient({ code: 'SD', location: 'inpatient', ward: '4E', admitDate: addDays(ymd(), -3) }, M.DEFAULT_TEMPLATES);
    const late = M.newTask({ label: '創部', steps: 2, group: 'inpatient', dueDate: addDays(ymd(), -1) });
    const fut = M.newTask({ label: '採血', steps: 3, group: 'inpatient', dueDate: addDays(ymd(), 2) });
    const wait = { ...M.newTask({ label: 'CT', steps: 3, group: 'inpatient' }), state: 'ordered' };
    p.tasks.push(late, fut, wait);
    M.markEverythingDone(p, K0);
    eq('全部済：期限切れは済・明日以降の採血と結果待ちはそのまま', [late.state, fut.state, wait.state], ['done', 'todo', 'ordered']);
    eq('全部済：済んだあとは今日の TODO に 退院・転院 と（採血ありにしたので）検査値を入れる だけ残る（家族IC などがなければ）', M.remainingItems(p, K0).map((it) => it.label), ['退院・転院', '検査値を入れる']);
    ok('全部済：済んだものに 採血・Xp が出る', ['今日の採血', '今日の Xp'].every((l) => M.doneTodayItems(p, K0).some((it) => it.label === l)));
    // 0.21.1：入院の担当TODO・担当外TODO、救急外来の残りTODO のいちばん上にも「全部済にする」
    const q = M.newPatient({ code: 'SQ', location: 'inpatient', ward: '4E', admitDate: ymd() }, M.DEFAULT_TEMPLATES);
    const h = todoView([q], () => '', { allDone: 'other' });
    ok('担当外TODO：いちばん上に「全部済にする」（担当外の組）', /data-act="bulkAllDone" data-g="other">全部済にする</.test(h) && h.indexOf('bulkAllDone') < h.indexOf('todo-card'));
    ok('全部済にするは、頼んだ画面だけ（ふつうは出さない）', !/bulkAllDone/.test(todoView([q], () => '')));
  });

  // ---- 0.22.0：開けたあと1時間はロックしない ----
  {
    const T = 1e12;
    const H = 3600000;
    const L = 5 * 60000;
    const at = (now, lastActive, until) => lockDue({ now, unlocked: true, lastActive, until, lockMs: L });
    eq('開いたまま：1時間の間は、さわらなくてもロックしない', [at(T + 30 * 60000, T, T + H), at(T + H - 1000, T, T + H)], [false, false]);
    eq('開いたまま：1時間たったら、さわらないまま5分でロック（使っている途中では止めない）', [at(T + H + 1000, T, T + H), at(T + H + 1000, T + H - 60000, T + H), at(T + H + 5 * 60000, T + H - 60000, T + H)], [true, false, true]);
    eq('開いたまま：なし（until 0）なら今までどおり5分', [at(T + 4 * 60000, T, 0), at(T + 6 * 60000, T, 0)], [false, true]);
    ok('開いたまま：ロック中は何もしない', lockDue({ now: T + 2 * H, unlocked: false, lastActive: T, until: 0, lockMs: L }) === false);
  }

  // ---- 0.23.0：前もってオーダーした採血は確認を出さない・家族IC を前の日で入れる ----
  withNoon(() => {
    const K0 = dayKey();
    const mk = (code) => M.newPatient({ code, location: 'inpatient', ward: '4E', admitDate: addDays(ymd(), -3) }, M.DEFAULT_TEMPLATES);
    const b1 = mk('B1');
    M.setBloodDays(b1, [K0, addDays(K0, 2)], K0);
    eq('採血：予定日（前もってオーダー）は「オーダー済」で、TODO に出さない', [M.dailyGet(b1, K0).blood, M.remainingItems(b1, K0).some((it) => it.f === 'blood')], ['order', false]);
    eq('採血：オーダー済は結果待ちに数える', M.todayProgress(b1, K0).wait, 1);
    M.dailySet(b1, 'visit', 'done', K0);
    ok('採血：ほかを押しても、自動の値は記録に残さない', !('blood' in b1.daily[K0]) && M.dailyGet(b1, K0).blood === 'order');
    M.dailySet(b1, 'blood', 'done', K0);
    eq('採血：オーダー済 → 確認済にできる（済んだものに出る）', [M.dailyGet(b1, K0).blood, M.doneTodayItems(b1, K0).some((it) => it.f === 'blood')], ['done', true]);
    const b2 = mk('B2');
    b2.bloodDays = [K0];
    b2.daily = { [K0]: { visit: 'todo', blood: 'yes' } };
    eq('採血：前の版の記録（あり（確認未））も、予定日ならオーダー済', M.dailyGet(b2, K0).blood, 'order');
    M.setBloodDays(b2, [], K0);
    eq('採血：今日を外すと未確認に戻る', M.dailyGet(b2, K0).blood, 'unknown');
    const b3 = mk('B3');
    M.dailySet(b3, 'blood', 'yes', K0);
    eq('採血：予定のない日に自分で選んだ「あり（確認未）」は TODO に残る', [M.dailyGet(b3, K0).blood, M.remainingItems(b3, K0).some((it) => it.f === 'blood')], ['yes', true]);
    // 救急外来でオーダーした血液検査（日付なし・朝6時より前）：入院した日は確認を出さない。次の日は出す
    const e1 = M.newPatient({ code: 'E1', location: 'er' }, M.DEFAULT_TEMPLATES);
    const lab = e1.tasks.find((t) => t.label === '血液検査');
    M.setState(lab, 'ordered');
    lab.createdAt = Date.now() - 8 * 3600000;
    M.admitNow(e1, { admit: [] }, { ward: '5E', room: '501' });
    eq('採血：救急外来でオーダーした血液検査があれば、入院した日は確認を出さない', [M.dailyGet(e1, K0).blood, M.remainingItems(e1, K0).some((it) => it.f === 'blood')], ['task', false]);
    eq('採血：次の日は確認を出す（結果待ちのままでも）', M.dailyGet(e1, addDays(K0, 1)).blood, 'unknown');
    M.setState(lab, 'none');
    eq('採血：救急外来で「なし」にしたものは数えない', M.dailyGet(e1, K0).blood, 'unknown');
    const x1 = mk('X1');
    const xt = M.newTask({ label: 'Xp', steps: 3, group: 'inpatient' });
    M.setState(xt, 'ordered');
    xt.createdAt = Date.now() - 2 * 86400000;
    x1.tasks.push(xt);
    eq('Xp：前の日の結果待ち（日付なし）が残っているだけなら、今日は確認を出す', M.dailyGet(x1, K0).xp, 'unknown');

    const i1 = mk('I1');
    i1.lastICDate = addDays(ymd(), -9);
    const icT = M.newTask({ label: '家族IC', group: 'inpatient' });
    const icPlan = M.newTask({ label: '家族IC', group: 'inpatient', dueDate: addDays(ymd(), 5) });
    const icu = M.newTask({ label: 'ICU転棟の相談', group: 'inpatient' });
    i1.tasks.push(icT, icPlan, icu);
    eq('家族IC のタスク：名前でも（ICU・ICD は入れない）', [M.isIcTask(icT), M.isIcTask({ label: '病状説明' }), M.isIcTask({ label: 'IC' }), M.isIcTask({ label: 'ＩＣ（妻）' }), M.isIcTask(icu), M.isIcTask({ label: 'ICD確認' })], [true, true, true, true, false, false]);
    eq('家族IC：明日以降の予定', M.icPlans(i1, K0).map((t) => t.dueDate), [addDays(ymd(), 5)]);
    eq('全部済：名前が家族IC のタスクも残す（記録が変わるので）', M.markEverythingDone(i1, K0, false), { done: 5, left: 3 });
    const y = addDays(ymd(), -1);
    const hit = M.recordIc(i1, y, [], K0);
    eq('家族IC を前の日（昨日）で入れる：前回の日・今日の IC のタスクは済・予定とほかはそのまま', [i1.lastICDate, M.icDays(i1), icT.state, icPlan.state, icu.state, hit.length], [y, 1, 'done', 'todo', 'todo', 1]);
    ok('家族IC：前の日で入れたら 7日超の警告は消える', !M.icWarn(i1));
    M.recordIc(i1, addDays(ymd(), -2), [icPlan], K0);
    eq('家族IC：日程を前にしてもうした予定も済にできる', [icPlan.state, i1.lastICDate], ['done', addDays(ymd(), -2)]);
  });
  eq('追加ボタン：名前がなければ「追加する」・今日・日付・時刻', [
    addLabel({ name: '' }),
    addLabel({ name: '血糖', today: true }),
    addLabel({ name: '血糖', dates: ['2026-12-03', '2026-12-05'], datesMode: true, today: true }),
    addLabel({ name: '血糖', dates: [], datesMode: true, today: true }),
    addLabel({ name: 'CT', dates: ['2026-12-03'], datesMode: true, time: { h: 9, m: 0 }, today: true }),
    addLabel({ name: '頭部CT', time: { rel: 30 } }),
    addLabel({ name: '頭部CT', time: { rel: 120 } }),
    addLabel({ name: '頭部CT', time: { h: 16, m: 5 } }),
    addLabel({ name: '頭部CT' }),
    addLabel({ name: '電話', date: '2026-12-05' }),
  ], ['追加する', '血糖を今日に追加', '血糖を 12/3・12/5 に追加', '日を選んでください', 'CTを 12/3 9:00 に追加', '頭部CTを30分後に追加', '頭部CTを2時間後に追加', '頭部CTを 16:05 に追加', '頭部CTを追加', '電話を 12/5 に追加']);
  ok('追加ボタン：長い名前は短く・日が多いときは「など◯日」', addLabel({ name: 'あいうえおかきくけこさしすせそ', today: true }).startsWith('あいうえおかきくけ…') && /12\/3 など5日/.test(addLabel({ name: 'Xp', dates: ['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'], datesMode: true })));

  // ---- 0.24.0：TODO のセットを作る画面（名前ごとに1行・1つの名前に何日でも）・足す前に選ぶ ----
  {
    const old = { items: [{ label: '血液検査', offset: 0, steps: 3 }, { label: 'Xp', offset: 0, steps: 3 }, { label: '血液検査', offset: 2, steps: 3 }, { label: '血液検査', offset: 1, steps: 3 }, { label: 'ﾘﾊﾋﾞﾘ依頼', offset: 0, steps: 2 }, { label: '  ', offset: 1, steps: 2 }] };
    eq('セット：名前ごとに1行（日は早い順・空の名前は入れない）', M.setRows(old), [
      { label: '血液検査', steps: 3, offsets: [0, 1, 2] },
      { label: 'Xp', steps: 3, offsets: [0] },
      { label: 'ﾘﾊﾋﾞﾘ依頼', steps: 2, offsets: [0] },
    ]);
    eq('セット：行から中身へ（1日1つ・同じ日は1つ・日がなければその日）', M.setFromRows([
      { label: '血液検査', steps: 3, offsets: [2, 1, 1] },
      { label: '嚥下評価', steps: 2, offsets: [] },
      { label: '', steps: 2, offsets: [0] },
    ]), [
      { label: '血液検査', offset: 1, steps: 3 },
      { label: '血液検査', offset: 2, steps: 3 },
      { label: '嚥下評価', offset: 0, steps: 2 },
    ]);
    const round = M.setFromRows(M.setRows(old));
    eq('セット：行にして戻しても中身は同じ（空の名前だけ消える）', round.length, 5);
    eq('セット：日の書き方', [M.offsetsText([2, 1]), M.offsetsText([]), M.offsetsText([0, 7, 14]), M.OFFSET_TEXT(3)], ['翌日・2日後', 'その日', 'その日・1週間後・2週間後', '3日後']);
    const twoDays = { id: 'S2', name: '入院2日目', where: 'in', items: M.setFromRows([{ label: '血液検査', steps: 3, offsets: [1, 2] }, { label: 'Xp', steps: 3, offsets: [0] }]) };
    const QK2 = '2026-12-08';
    eq('セット：明日・明後日の血液検査を1回で（今日使う）', M.expandSet(twoDays, null, QK2).map((x) => [x.label, x.dates]), [['血液検査', ['2026-12-09']], ['血液検査', ['2026-12-10']], ['Xp', null]]);
    eq('セット：カレンダーで選んだ日を「その日」に', M.expandSet(twoDays, ['2026-12-10'], QK2).map((x) => x.dates[0]), ['2026-12-11', '2026-12-12', '2026-12-10']);
    const g = setPickGroups(M.expandSet(twoDays, null, QK2));
    eq('足す前に選ぶ：名前ごとに1行（血液検査は2日で1行）', g.map((x) => [x.label, x.list.length]), [['血液検査', 2], ['Xp', 1]]);
    const p2 = M.newPatient({ location: 'inpatient', admitDate: QK2 });
    const r2 = M.addPlanItems(p2, M.expandSet(twoDays, null, QK2).filter((x) => x.label !== 'Xp'), QK2);
    eq('Xp を外して足す：血液検査の予定日だけ入る', [r2.added, (p2.bloodDays || []).slice().sort(), p2.tasks.filter((t) => t.label === 'Xp').length], [2, ['2026-12-09', '2026-12-10'], 0]);
  }

  // ---- 0.26.0：TODO に 退院・転院／検査値を入れる／薬・栄養 ----
  await withNoonAsync(async () => {
    const K0 = dayKey();
    const ent = (p) => M.remainingItems(p, K0).filter((it) => it.type === 'entry').map((it) => `${it.f}|${it.state}`);
    const a = M.newPatient({ code: 'EA', location: 'inpatient', ward: '4E', admitDate: addDays(ymd(), -3) }, M.DEFAULT_TEMPLATES);
    eq('入力の確認：採血の日でなければ 退院・転院 と 薬・栄養', ent(a), ['discharge|未入力', 'medfeed|未']);
    M.dailySet(a, 'blood', 'yes', K0);
    eq('入力の確認：採血「あり」の日は 検査値を入れる も', ent(a), ['discharge|未入力', 'lab|未', 'medfeed|未']);
    a.bloodDays = [addDays(K0, 1)];
    const b = M.newPatient({ code: 'EB', location: 'inpatient', ward: '4E', admitDate: addDays(ymd(), -3) }, M.DEFAULT_TEMPLATES);
    b.bloodDays = [K0];
    eq('入力の確認：採血「オーダー済」の日も 検査値を入れる', [M.dailyGet(b, K0).blood, M.isBloodDay(b, K0)], ['order', true]);
    M.dailySet(b, 'blood', 'none', K0);
    ok('入力の確認：採血「なし」にした日は出さない', !M.isBloodDay(b, K0));
    // 検査値：読み込んだら済・今日は入れない
    M.dailySet(b, 'blood', 'done', K0);
    b.labs = [{ id: 'l1', date: K0, draw: '', itemId: 'wbc', value: 8, importedAt: Date.now() }];
    eq('検査値：今日の日付の検査値を読み込めば済', M.entryChecks(b, K0).find((e) => e.f === 'lab'), { f: 'lab', label: '検査値を入れる', open: false, state: '読み込み済', tone: 'ok' });
    b.labs = [{ id: 'l2', date: addDays(K0, -1), draw: '', itemId: 'wbc', value: 8, importedAt: Date.now() }];
    ok('検査値：前の日の検査値でも、今日読み込めば済', M.labEnteredOn(b, K0));
    b.labs = [{ id: 'l3', date: addDays(K0, -1), draw: '', itemId: 'wbc', value: 8, importedAt: Date.now() - 2 * 86400000 }];
    ok('検査値：前に読み込んだだけなら未', !M.labEnteredOn(b, K0) && ent(b).includes('lab|未'));
    M.entrySet(b, 'lab', 'skip', K0);
    eq('検査値：今日は入れない → 残りから消え、済んだものに', [ent(b).some((x) => x.startsWith('lab')), M.doneTodayItems(b, K0).filter((it) => it.f === 'lab').map((it) => it.state)], [false, ['今日は入れない']]);
    eq('検査値：今日は入れない は回診などと別に残る（採血の記録は変えない）', M.dailyGet(b, K0).blood, 'done');
    // 薬・栄養
    M.entrySet(a, 'medfeed', 'same', K0);
    eq('薬・栄養：変わりなし → 済（済んだものに出る）', [ent(a).some((x) => x.startsWith('medfeed')), M.doneTodayItems(a, K0).filter((it) => it.f === 'medfeed').map((it) => it.state)], [false, ['変わりなし']]);
    M.entrySet(a, 'medfeed', 'changed', K0);
    eq('薬・栄養：直した も済', M.entryChecks(a, K0).find((e) => e.f === 'medfeed').state, '直した');
    M.entrySet(a, 'medfeed', null, K0);
    ok('薬・栄養：「未」に戻せる', ent(a).includes('medfeed|未'));
    ok('薬・栄養：次の日はまた出る', M.entryChecks(a, addDays(K0, 1)).find((e) => e.f === 'medfeed').open);
    M.dailySet(a, 'visit', 'done', K0);
    ok('薬・栄養：回診を押しても消えない（同じ日の記録に一緒に入る）', ent(a).includes('medfeed|未') && M.dailyGet(a, K0).visit === 'done');
    // 退院・転院：一度入れたら未に戻らない・いつも見込みを出す
    M.setOutlook(a, 'unknown');
    eq('退院・転院：未定 でも済', [ent(a).some((x) => x.startsWith('discharge')), M.dischargeText(a)], [false, '退院 未定']);
    M.setOutlook(a, 'nextweek');
    eq('退院・転院：見込みの書き方', M.dischargeText(a), '来週 退院の見込み');
    M.setTransfer(a, K0);
    eq('退院・転院：転院調整も並べて出す', M.dischargeText(a), `転院調整中（${md(K0)}〜）・来週 退院の見込み`);
    M.setTransfer(a, null);
    a.outlook = null;
    M.setTransfer(a, K0);
    M.setTransfer(a, null);
    eq('退院・転院：転院調整をやめても「未入力」に戻さない（見込みがなければ未定）', [M.dischargeSet(a), M.dischargeText(a)], [true, '退院 未定']);
    ok('退院・転院：次の日も済のまま', !M.entryChecks(a, addDays(K0, 1)).find((e) => e.f === 'discharge').open);
    ok('退院・転院：今日決めたら済んだものに出る', M.doneTodayItems(a, K0).some((it) => it.f === 'discharge'));
    a.dischargeAt = Date.now() - 2 * 86400000;
    ok('退院・転院：前の日に決めたものは済んだものに出さない', !M.doneTodayItems(a, K0).some((it) => it.f === 'discharge'));
    M.setOutlook(a, 'xx');
    eq('退院・転院：知らない見込みは入れない', a.outlook, 'unknown');
    // 担当外・終わり方・救急外来
    const o = M.newPatient({ code: 'EO', location: 'inpatient', ward: '4E', admitDate: ymd(), mine: false }, M.DEFAULT_TEMPLATES);
    M.dailySet(o, 'blood', 'yes', K0);
    eq('担当外：TODO には出さない（患者ページには 退院・転院 だけ）', [ent(o), M.entryChecks(o, K0).map((e) => e.f), M.openCount(o)], [[], ['discharge'], 2]);
    const e = M.newPatient({ code: 'EE', location: 'er' }, M.DEFAULT_TEMPLATES);
    eq('救急外来には出さない', M.entryChecks(e, K0), []);
    const z = M.newPatient({ code: 'EZ', location: 'inpatient', ward: '4E', admitDate: ymd() }, M.DEFAULT_TEMPLATES);
    z.ending = { type: 'discharge', at: K0 };
    eq('終わり方を選んだ人には出さない', M.entryChecks(z, K0), []);
    // 全部済・片付ける・通知
    const c = M.newPatient({ code: 'EC', location: 'inpatient', ward: '4E', admitDate: ymd() }, M.DEFAULT_TEMPLATES);
    M.dailySet(c, 'blood', 'yes', K0);
    eq('全部済：薬・栄養は変わりなしに、退院・転院と検査値は残す', [M.markEverythingDone(c, K0).left >= 2, M.dailyGet(c, K0).medfeed, ent(c)], [true, 'same', ['discharge|未入力', 'lab|未']]);
    const tq = M.remainingItems(c, K0).find((it) => it.f === 'discharge');
    eq('片付ける：退院・転院を選べる', [await applyTidy(c, tq, 'o:thisweek'), c.outlook], ['done', 'thisweek']);
    eq('片付ける：検査値は今日は入れない', [await applyTidy(c, M.remainingItems(c, K0).find((it) => it.f === 'lab'), 'l:skip'), ent(c)], ['done', []]);
    const d = M.newPatient({ code: 'ED', location: 'inpatient', ward: '4E', admitDate: ymd() }, M.DEFAULT_TEMPLATES);
    ok('残りのまとめ（通知）には入れない', !buildRest([d], K0).message.includes('薬・栄養') && !buildRest([d], K0).message.includes('退院'));
    eq('進み具合：薬・栄養の変わりなしは済に数える', (() => { const before = M.todayProgress(d, K0).done; M.entrySet(d, 'medfeed', 'same', K0); return M.todayProgress(d, K0).done - before; })(), 1);
    const html = checkBtn(d, 'medfeed');
    ok('丸いチェック：薬・栄養も quickCheck', html.includes('data-k="medfeed"'));
  });

  // ---- 0.26.1：セキュリティの穴をふさぐ ----
  {
    const T = 1e12;
    const H = 3600000;
    const L = 5 * 60000;
    // PIN：どの画面でも同じ数え方（10回で全部消す）
    const sec = { pin: await hashPin('482915'), pinFails: 0, passFails: 0 };
    let saved = 0;
    let wiped = 0;
    const locks = [];
    const env = { sec, save: async () => { saved++; }, wipeAll: async () => { wiped++; }, lock: (o) => { locks.push(o); } };
    const w1 = await checkPin('000000', env);
    eq('PIN：違えば数えて保存する', [w1.ok, w1.left, sec.pinFails, saved], [false, PIN_MAX - 1, 1, 1]);
    const r1 = await checkPin('482915', env);
    eq('PIN：合えば数を 0 に戻す', [r1.ok, sec.pinFails], [true, 0]);
    sec.pinFails = PIN_MAX - 1;
    const w2 = await checkPin('111111', env);
    eq('PIN：10回目で全部消す', [w2.ok, w2.wiped, wiped], [false, true, 1]);
    // 設定の中（PIN の変更・Face ID の登録）：前は数えていなかった。数えて、3回でロック
    sec.pinFails = 0;
    const a1 = await pinInApp('000000', env);
    const a2 = await pinInApp('000001', env);
    eq('設定の中の PIN：間違いを数えて、残りを言う', [a1.ok, a1.locked, /あと 2 回/.test(a1.msg), /あと 1 回/.test(a2.msg), sec.pinFails], [false, false, true, true, 2]);
    const a3 = await pinInApp('000002', env);
    eq('設定の中の PIN：3回でロックする（全部は消さない）', [a3.locked, locks.length, /3回間違えた/.test(locks[0].note), wiped, sec.pinFails], [true, 1, true, 1, PIN_IN_APP]);
    sec.pinFails = 0;
    eq('設定の中の PIN：合えば通す', (await pinInApp('482915', env)).ok, true);

    // 合言葉：どの画面でも同じ数え方（5回で ID を消す）。前は「合言葉を変える」が数えていなかった
    const psec = { passFails: 0 };
    let idsWiped = 0;
    const penv = { sec: psec, keys, save: async () => {}, wipeIds: async () => { idsWiped++; } };
    const p1 = await checkPass('wrong passphrase!!', penv);
    eq('合言葉：違えば数えて、残りを言う', [p1.ok, psec.passFails, /あと 4 回/.test(p1.msg)], [false, 1, true]);
    const p2 = await checkPass('correct horse battery', penv);
    eq('合言葉：合えば鍵を返して、数を 0 に戻す', [p2.ok, psec.passFails, await decryptId(p2.key, ct)], [true, 0, '47291056']);
    psec.passFails = PASS_MAX - 1;
    const p3 = await checkPass('wrong passphrase!!', penv);
    eq('合言葉：5回目で ID を消す', [p3.ok, p3.wiped, idsWiped], [false, true, 1]);
    psec.passFails = 0;
    const p4 = await checkPass('whatever passphrase', { ...penv, keys: null });
    eq('合言葉：まだ設定していないときは数えない', [p4.ok, p4.wiped, psec.passFails], [false, false, 0]);

    // 破られやすい PIN・合言葉（新しく決めるときだけ断る）
    eq('弱い PIN を見分ける', ['000000', '123456', '654321', '890123', '121212', '123123', '482915', '907351', '112233'].map(weakPin), [true, true, true, true, true, true, false, false, false]);
    eq('弱い合言葉を見分ける', [weakPass('aaaaaaaaaaaa') !== '', weakPass('09012345678') !== '', weakPass('０９０１２３４５６７８') !== '', weakPass('correct horse battery'), weakPass('あいことば12345')], [true, true, true, '', '']);

    // 時計を戻して「開いたまま」を延ばす抜け道
    const due = (now, lastActive, until, seenAt) => lockDue({ now, unlocked: true, lastActive, until, lockMs: L, seenAt });
    eq('時計：開いたままの時間の中でも、最後にさわった・見た時刻より前に戻っていたらロック', [due(T + 10 * 60000, T + 20 * 60000, T + H, 0), due(T + 10 * 60000, T, T + H, T + 30 * 60000), due(T + 31 * 60000, T, T + H, T + 30 * 60000)], [true, true, false]);
    eq('時計：1分までのずれは許す', [due(T + 30 * 60000 - 30000, T, T + H, T + 30 * 60000), clockBack(T - CLOCK_SLACK - 1, T), clockBack(T - CLOCK_SLACK, T), clockBack(T, 0)], [false, true, false, false]);
    eq('時計：動いている間、ふつうの時計だけ遅れたら戻されたとみる', [
      clockJumpedBack({ wall: T + 10000, wall0: T, mono: 10000, mono0: 0 }),
      clockJumpedBack({ wall: T - H, wall0: T, mono: 10000, mono0: 0 }),
      clockJumpedBack({ wall: T + 5000, wall0: T, mono: 120000, mono0: 0 }),
      clockJumpedBack({ wall: T + 8 * H, wall0: T, mono: 10000, mono0: 0 }),
    ], [false, true, true, false]);
    const keepMeta = state.meta;
    const keepUnlocked = state.unlocked;
    state.meta = { security: { pin: { salt: 'x', hash: 'y' }, openedAt: T, seenAt: T + 20 * 60000 }, settings: { stayMin: 60 } };
    eq('起動のとき：時計が戻っていたら開けない', [stillOpen(T + 25 * 60000), stillOpen(T + 5 * 60000), stillOpen(T + H + 1), stillOpen(T - 1000)], [true, false, false, false]);
    // ロック中は、待っていた処理があとから画面を変えられない
    state.unlocked = false;
    const stackBefore = getStack().length;
    go('menu');
    setStack([{ name: 'menu', params: {} }]);
    eq('ロック中は、ロック画面のほかは開かない', [lockedNow(), getStack().length], [true, stackBefore]);
    state.meta = keepMeta;
    state.unlocked = keepUnlocked;

    // ロックするとき：出ていたお知らせ（元に戻す）を消す。ロック中は小窓を出さない
    const tl = document.createElement('div');
    tl.id = 'toast-layer';
    const sl = document.createElement('div');
    sl.id = 'sheet-layer';
    document.body.append(tl, sl);
    let undone = 0;
    ui.toast('済にしました', () => { undone++; });
    const hadUndo = !!tl.querySelector('[data-act="toastUndo"]');
    ui.setLocked(true);
    const cleared = tl.innerHTML === '';
    ui.runToastUndo();
    ui.toast('あとから来たお知らせ', () => { undone++; });
    const noUndo = !tl.querySelector('[data-act="toastUndo"]');
    ui.runToastUndo();
    const ch = await ui.choose('確認', '', [{ v: 'yes', label: 'はい' }]);
    const cu = await ui.custom('<div>x</div>');
    ui.sheet('<div>y</div>');
    eq('ロックすると、お知らせと「元に戻す」を消す。ロック中は小窓を出さない', [hadUndo, cleared, noUndo, undone, ch, cu, sl.innerHTML], [true, true, true, 0, null, null, '']);
    ui.setLocked(false);
    ui.clearToast();
    tl.remove();
    sl.remove();

    // ID の表示：残りは「消える時刻」から数える
    eq('ID の表示：アプリを離れても、時計を戻しても延びない', [revealLeft(T + REVEAL_MS, T), revealLeft(T + REVEAL_MS, T + 29500), revealLeft(T + REVEAL_MS, T + REVEAL_MS), revealLeft(T + REVEAL_MS, T + 10 * 60000), revealLeft(T + REVEAL_MS, T - 60000)], [30, 1, 0, 0, 0]);

    // バックアップから戻すとき：中身を確かめる
    const okP = { v: 1, createdAt: T, meta: { idKeys: keys, settings: { notify: { topic: 'https://evil.example/x' } }, security: { pin: 'x' }, evil: 1, templates: { er: [] } }, patients: [{ id: 'a-1_B', code: 'ABCD' }] };
    const cp = cleanPayload(JSON.parse(JSON.stringify(okP)));
    eq('戻す：決めた名前の設定だけ入れる（PIN や知らないものは入れない）。変な受け取り先は空にする', [Object.keys(cp.meta).sort(), cp.meta.settings.notify.topic, cp.patients.length], [['idKeys', 'settings', 'templates'], '', 1]);
    const bad = (pl) => { try { cleanPayload(pl); return false; } catch (e) { return /読めませんでした/.test(e.message); } };
    eq('戻す：患者の番号に記号が混じったもの・形の違うものは入れない', [bad({ ...okP, patients: [{ id: '"><img src=x>' }] }), bad({ ...okP, patients: [null] }), bad({ ...okP, patients: [{ id: 5 }] }), bad({ ...okP, meta: { settings: {} } }), bad({ ...okP, patients: 'x' })], [true, true, true, true, true]);
    const boxed = JSON.parse(sealed);
    const tryOpen = async (box) => { try { await openBackup(JSON.stringify(box), 'correct horse battery'); return 'opened'; } catch (e) { return e.message; } };
    eq('戻す：鍵を作る回数が変なファイルは開かない', [iterOk(600000), iterOk(undefined), iterOk(1), iterOk(1e12), iterOk('600000'), /バックアップファイルではありません/.test(await tryOpen({ ...boxed, iter: 1e12 })), /バックアップファイルではありません/.test(await tryOpen({ ...boxed, iter: 1 }))], [true, true, false, false, false, true, true]);
  }

  const pass = results.filter((r) => r.ok).length;
  const lines = results.map((r) => `${r.ok ? 'OK ' : 'NG '} ${r.name}${r.ok ? '' : `\n     got:  ${JSON.stringify(r.got)}\n     want: ${JSON.stringify(r.want)}`}`);
  document.getElementById('out').textContent = `${pass} / ${results.length} 合格\n\n${lines.join('\n')}`;
}

run().catch((e) => {
  document.getElementById('out').textContent = `エラー: ${e.stack || e}`;
});
