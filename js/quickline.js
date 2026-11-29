// 1行で入れる（0.11.0〜）：「ジロー 明日 採血、マツ CT」を、人ごと・タスクごと・日ごとに分ける（画面に依存しない部分）
//
// ルール（画面の下にも例を出す）
// 1. 「あだ名 → 日付 → タスク」。日付がなければ今日。日付はタスクの後ろでもよい
// 2. 次の人へは「、」か改行。あだ名が出てきたところでも区切る（音声入力で「、」がなくても読める）
//    あだ名のない区切りは前の人の続き。日付は次の区切りに引き継がない
// 3. 「と」「・」でつなぐと、何人にも・何個も・何日にも

import { addDays, parseYmd, ymd } from './util.js';
import { isBloodName } from './model.js';

// あだ名の比べ方：ひらがな→カタカナ、「ー」とスペースは無視、全角半角・大文字小文字は同じ
const NAME_SKIP = /[\s　ー－―‐ｰ]/;
function kana(ch) {
  const c = ch.charCodeAt(0);
  return c >= 0x3041 && c <= 0x3096 ? String.fromCharCode(c + 0x60) : ch.toLowerCase();
}
export function nameKey(s) {
  let out = '';
  for (const ch of String(s || '').normalize('NFKC')) if (!NAME_SKIP.test(ch)) out += kana(ch);
  return out;
}

// ---- 日付の言葉 ----
const REL = { 今日: 0, 本日: 0, きょう: 0, 明日: 1, あした: 1, あす: 1, 明後日: 2, あさって: 2, 明々後日: 3, 明明後日: 3, しあさって: 3 };
const REL_RE = '明々後日|明明後日|しあさって|明後日|あさって|明日|あした|あす|今日|本日|きょう';
const WD = '日月火水木金土';
const ATOM = `(?:${REL_RE}|\\d{1,2}日後|\\d{1,2}週間?後|(?:来週の?|次の)?[月火水木金土日]曜日?|\\d{1,2}\\/\\d{1,2}|\\d{1,2}月\\d{1,2}日)`;
const MULTI = '[月火水木金土日](?:[・と]?[月火水木金土日]){1,6}(?:曜日?)?';
// 範囲（12/3〜12/5、明日から金曜まで）・日数（明日から3日）・曜日の並び（月水金）・1日
const DATE_RE = new RegExp(`(${ATOM})\\s*(?:〜|~|-|から)\\s*(${ATOM})(?:まで)?|(${ATOM})\\s*から\\s*(\\d{1,2})日間?|(${MULTI})|(${ATOM})`, 'g');
const MAX_DAYS = 31;

function weekday(key, ch, nextWeek) {
  const dow = parseYmd(key).getDay();
  const want = WD.indexOf(ch);
  if (nextWeek) {
    // 来週（月曜はじまり）のその曜日
    const toMon = (8 - dow) % 7 || 7;
    return addDays(key, toMon + ((want + 6) % 7));
  }
  // 次のその曜日（今日は入れない。今日なら「今日」と書く）
  return addDays(key, (want - dow + 7) % 7 || 7);
}
function monthDay(key, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const y = parseYmd(key).getFullYear();
  const mk = (yy) => { const t = new Date(yy, m - 1, d); return t.getMonth() === m - 1 ? ymd(t) : null; };
  const s = mk(y);
  if (!s) return null;
  // 2か月より前なら来年（12月に「1/5」と書いたとき）
  return s < addDays(key, -60) ? mk(y + 1) : s;
}
export function atomDate(a, key) {
  const s = String(a).trim();
  if (s in REL) return addDays(key, REL[s]);
  let m;
  if ((m = s.match(/^(\d{1,2})日後$/))) return addDays(key, Number(m[1]));
  if ((m = s.match(/^(\d{1,2})週間?後$/))) return addDays(key, 7 * Number(m[1]));
  if ((m = s.match(/^(来週の?|次の)?([月火水木金土日])曜日?$/))) return weekday(key, m[2], /^来週/.test(m[1] || ''));
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})$/) || s.match(/^(\d{1,2})月(\d{1,2})日$/))) return monthDay(key, Number(m[1]), Number(m[2]));
  return null;
}
function spanDays(a, b) {
  const out = [];
  for (let d = a; d <= b && out.length < MAX_DAYS; d = addDays(d, 1)) out.push(d);
  return out;
}
// 見つけた日付の言葉 → 日の一覧（読めなければ null）
function datesOf(m, key) {
  if (m[1]) {
    const a = atomDate(m[1], key);
    const b = atomDate(m[2], key);
    return a && b && b >= a ? spanDays(a, b) : null;
  }
  if (m[3]) {
    const a = atomDate(m[3], key);
    const n = Number(m[4]);
    return a && n >= 1 ? spanDays(a, addDays(a, Math.min(n, MAX_DAYS) - 1)) : null;
  }
  if (m[5]) {
    const chars = m[5].replace(/曜日?$/, '').replace(/[・と]/g, '');
    return [...new Set([...chars].map((c) => weekday(key, c, false)))].sort();
  }
  const d = atomDate(m[6], key);
  return d ? [d] : null;
}

// ---- 文字の掃除 ----
const SEP = /[、。,;\n\r]/;
const ONLY_JOIN = /^[\s　のはもをにがへとや・&+:：→ー]*$/;
function cleanText(raw) {
  let t = String(raw).replace(/^[\s　:：→]+|[\s　]+$/g, '');
  if (ONLY_JOIN.test(t)) return '';
  // 「明日の採血」「ジローの CT」の「の」、「明日に CT」の「に」は取る
  t = t.replace(/^[のに][\s　]*/, '').replace(/^[はもをがへと][\s　]+/, '');
  for (let i = 0; i < 3; i++) {
    t = t
      .replace(/[\s　]+$/, '')
      .replace(/(を)?(お願いします|お願い|おねがいします|おねがい|します|して|する|やる|入れて|入れる|いれて|いれる|追加)$/, '')
      .replace(/[をはのにもと]$/, '');
  }
  return t.trim();
}
// 「採血とXp」「採血・Xp」→ 2つ。「と」は前にも後ろにも文字があるときだけ区切る（「とろみ」は分けない）
function splitLabels(t) {
  const out = [];
  for (const part of t.split(/[・&+]/)) {
    let cur = '';
    const s = part.trim();
    for (let i = 0; i < s.length; i++) {
      if (s[i] === 'と' && cur.trim() && s.slice(i + 1).trim()) { out.push(cur); cur = ''; continue; }
      cur += s[i];
    }
    out.push(cur);
  }
  return out.map((x) => x.trim()).filter(Boolean);
}

// ---- 読み取り ----
// patients：[{ id, nickname }]、sets：[{ id, name }]、picks：{ あだ名の読み: 患者 id }（確認画面で選んだ人）
// 返す：{ entries: [{ name, nameKey, pids, label, dates, blood, setId }], notes: [文] }
//   pids：当たった人（0人＝見つからない、2人以上＝選んでもらう）。dates：null＝今日
export function parseQuickLine(text, { patients = [], sets = [], key, picks = {} } = {}) {
  const s = String(text || '').normalize('NFKC');
  const notes = [];
  // あだ名（長いものから）
  const byKey = new Map();
  for (const p of patients) {
    const k = nameKey(p.nickname);
    if (!k) continue;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(p.id);
  }
  const keys = [...byKey.keys()].sort((a, b) => b.length - a.length);
  // あだ名を探すための文字列（「ー」と空白を抜く）と、元の位置
  const ns = [];
  const at = [];
  for (let i = 0; i < s.length; i++) {
    if (NAME_SKIP.test(s[i])) continue;
    ns.push(kana(s[i]));
    at.push(i);
  }
  const flat = ns.join('');
  const isAsc = (c) => !!c && /[a-z0-9]/i.test(c);
  const spans = [];
  for (let k = 0; k < flat.length;) {
    let hit = null;
    for (const key2 of keys) {
      if (!flat.startsWith(key2, k)) continue;
      const a = at[k];
      let b = at[k + key2.length - 1] + 1;
      // あだ名の最後の「ー」も含める（「ジロー」の「ー」がタスクに残らないように）
      while (b < s.length && /[ーｰ－―‐]/.test(s[b])) b++;
      // 英数字だけのあだ名は、前後が英数字でないときだけ（「CT」の中の「C」を拾わない）
      if (/^[a-z0-9]+$/.test(key2) && (isAsc(s[a - 1]) || isAsc(s[b]))) continue;
      hit = { a, b, key: key2 };
      break;
    }
    if (hit) { spans.push(hit); k += hit.key.length; } else k++;
  }
  // 並び：name / sep / date / text
  const toks = [];
  const pushText = (str) => {
    let last = 0;
    for (const part of str.split(SEP).flatMap((x, i, arr) => (i < arr.length - 1 ? [x, null] : [x]))) {
      if (part === null) { toks.push({ t: 'sep' }); continue; }
      DATE_RE.lastIndex = 0;
      let m;
      last = 0;
      while ((m = DATE_RE.exec(part))) {
        if (m.index > last) toks.push({ t: 'text', raw: part.slice(last, m.index) });
        const dates = datesOf(m, key);
        if (dates) toks.push({ t: 'date', dates, raw: m[0] });
        else notes.push(`「${m[0].trim()}」は日付として読めませんでした`);
        last = m.index + m[0].length;
      }
      if (last < part.length) toks.push({ t: 'text', raw: part.slice(last) });
    }
  };
  let pos = 0;
  for (const sp of spans) {
    if (sp.a > pos) pushText(s.slice(pos, sp.a));
    toks.push({ t: 'name', key: sp.key, raw: s.slice(sp.a, sp.b) });
    pos = sp.b;
  }
  if (pos < s.length) pushText(s.slice(pos));

  // 区切り（clause）：あだ名の集まり＋日付・タスクの並び
  const clauses = [];
  let cur = { names: [], items: [] };
  const close = () => { if (cur.names.length || cur.items.length) clauses.push(cur); cur = { names: [], items: [] }; };
  for (const tk of toks) {
    if (tk.t === 'sep') { close(); continue; }
    if (tk.t === 'name') {
      if (cur.items.length) close();
      if (!cur.names.some((n) => n.key === tk.key)) cur.names.push({ key: tk.key, raw: tk.raw });
      continue;
    }
    if (tk.t === 'date') {
      const last = cur.items[cur.items.length - 1];
      if (last && last.t === 'date') last.dates = [...new Set([...last.dates, ...tk.dates])].sort();
      else cur.items.push({ t: 'date', dates: tk.dates, raw: tk.raw });
      continue;
    }
    const c = cleanText(tk.raw);
    if (c) cur.items.push({ t: 'text', raw: c });
  }
  close();

  const setBy = new Map(sets.map((x) => [nameKey(String(x.name).replace(/セット$/, '')), x.id]));
  const entries = [];
  let pending = [];
  let prev = null;
  let carry = null;
  for (const c of clauses) {
    let names = [...pending, ...c.names.filter((n) => !pending.some((x) => x.key === n.key))];
    if (!c.items.length) { pending = names; continue; }
    // 日付だけの区切り（「明日、ジロー 採血」）は、次の区切りの最初の日付にする
    if (!names.length && c.items.every((x) => x.t === 'date')) { carry = c.items[0]; continue; }
    pending = [];
    let items = carry && c.items[0].t !== 'date' ? [carry, ...c.items] : c.items;
    carry = null;
    // あだ名のない区切りでも「次郎 明日 CT」（1語 → 日付 → タスク）の形なら、最初の1語は知らないあだ名とみる
    const unknownFirst = !names.length && prev && items.length >= 3 && items[0].t === 'text' && !/[\s　]/.test(items[0].raw) && items[1].t === 'date' && items.slice(2).some((x) => x.t === 'text');
    if (unknownFirst) { names = [{ key: nameKey(items[0].raw), raw: items[0].raw }]; items = items.slice(1); }
    if (!names.length) {
      if (prev) names = prev;
      else {
        // いちばん最初にあだ名が見つからないとき：最初の言葉をあだ名とみなす（「次郎 明日 採血」）
        const first = items[0];
        if (first.t === 'text') {
          const w = first.raw.split(/[\s　]+/);
          if (w.length > 1) { names = [{ key: nameKey(w[0]), raw: w[0] }]; items = [{ t: 'text', raw: w.slice(1).join(' ') }, ...items.slice(1)]; }
          else if (items.length > 1) { names = [{ key: nameKey(first.raw), raw: first.raw }]; items = items.slice(1); }
        }
        if (!names.length) { notes.push(`「${items.filter((x) => x.t === 'text').map((x) => x.raw).join('・') || '日付'}」：だれのタスクか分かりません（あだ名を前に書いてください）`); continue; }
      }
    }
    prev = names;
    if (!items.some((x) => x.t === 'text')) { notes.push(`${names.map((n) => n.raw).join('・')}：何をするか書いてありません`); continue; }
    // 日付のかかり方：前に書いた日付がふつう。「採血 明日 Xp あさって」のように終わりが日付なら後ろの日付
    const after = items[0].t === 'text' && items[items.length - 1].t === 'date';
    items.forEach((it, i) => {
      if (it.t !== 'text') return;
      let d = null;
      const prevD = () => { for (let j = i - 1; j >= 0; j--) if (items[j].t === 'date') return items[j]; return null; };
      const nextD = () => { for (let j = i + 1; j < items.length; j++) if (items[j].t === 'date') return items[j]; return null; };
      d = after ? nextD() : prevD() || nextD();
      let dates = d ? d.dates.filter((x) => x >= key) : null;
      if (d && !dates.length) { notes.push(`「${d.raw.trim()}」は過ぎた日なので入れません`); return; }
      if (dates && dates.length === 1 && dates[0] === key) dates = null;
      for (const label of splitLabels(it.raw)) {
        if (/毎日|毎朝|隔日/.test(label)) { notes.push(`「${label}」：「毎日」などは読めません。「明日から7日」のように書いてください`); continue; }
        const setId = setBy.get(nameKey(label.replace(/セット$/, ''))) || null;
        for (const n of names) {
          const pick = picks[n.key];
          const pids = pick ? [pick] : byKey.get(n.key) || [];
          entries.push({ name: n.raw, nameKey: n.key, pids, label, dates, blood: !setId && isBloodName(label), setId });
        }
      }
    });
  }
  if (pending.length) notes.push(`${pending.map((n) => n.raw).join('・')}：何をするか書いてありません`);
  if (carry) notes.push(`「${carry.raw.trim()}」：何の日付か分かりません`);
  return { entries, notes };
}
