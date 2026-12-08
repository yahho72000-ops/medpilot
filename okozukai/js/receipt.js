// レシートの文字から、店・日付・品目・合計を取り出す
//
// 文字は iPhone の「テキスト認識表示（画像からテキストを抽出）」で読んだもの。
// 読み方は 2 通りある：
//  ・1 行に「品名 ¥160」と並ぶ
//  ・左の列（品名）と右の列（金額）が別々の行になる → 上から順に組み合わせる
// 読み間違いは確認の画面で直す前提なので、ここでは「だいたい合う」を目指す。

const MAX_PRICE = 1_000_000;

export function normalizeLines(text) {
  return String(text || '')
    .normalize('NFKC')
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.replace(/\t+/g, ' ').replace(/ {2,}/g, ' ').trim())
    .filter((l) => l && !/^[-=_*.・~\s]+$/.test(l));
}

// ---- 1 行の見分け ----

const RE = {
  date: /(20\d{2})\s*[年/.\-]\s*(\d{1,2})\s*[月/.\-]\s*(\d{1,2})|(?:令和|R)\s*\d{1,2}\s*[年/.\-]\s*\d{1,2}\s*[月/.\-]\s*\d{1,2}/,
  time: /\d{1,2}:\d{2}/,
  tel: /(TEL|Tel|tel|電話|☎|℡|0\d{1,4}-\d{1,4}-\d{3,4})/,
  address: /(都|道|府|県).{0,12}(市|区|町|村)|丁目|番地/,
  head: /(領収|レシート|いらっしゃい|登録番号|事業者番号|株式会社|有限会社)/,
  total: /(合計|総計|お買上計|お買上げ計|ご請求|お会計|税込計)/,
  notTotal: /(小計|点数|対象|合計点)/,
  subtotal: /小計/,
  tax: /(消費税|外税|内税|税額|税等)/,
  discount: /(値引|割引|引き|クーポン|OFF|off)/,
  qty: /(@\s*\d|単価|単\s*\d|\d+\s*(コ|個|点|本|枚|ヶ)\s*[xX×*]|[xX×]\s*\d+\s*(コ|個|点)?\s*$)/,
  noise: /(預|釣|つり|現金|対象|課税|ポイント|残高|支払|払い|クレジット|Tカード|ポイントカード|電子マネー|交通系|Suica|PASMO|ICOCA|nanaco|WAON|Edy|QUICPay|PayPay|d払|au ?PAY|楽天ペイ|メルペイ|iD|登録番号|事業者|担当|責|レジ(?!袋)|伝票|取引|端末|承認|会員|No\.|NO\.|番号|点数|お買上|返品|交換|発行|URL|http|www)/,
  note: /(ありがとう|いらっしゃい|ご来店|です|ます|ください|下さい|印は|※印|は軽減)/,
};

const hasLetter = (s) => /[A-Za-z぀-ヿ㐀-鿿]/.test(s);
const isHeaderish = (l) => RE.date.test(l) || RE.tel.test(l) || RE.address.test(l) || RE.head.test(l) || /^\d{1,2}:\d{2}/.test(l);

// 行の終わりの金額を切り出す → { name, price, marked } / 金額がなければ null
export function splitPrice(line) {
  const s = line.replace(/[)\]]+$/, '').trim();
  const m = s.match(/^(.*?)([-−▲△]?)\s*([¥\\])?\s*(\d{1,3}(?:,\d{3})+|\d+)\s*(円)?\s*((?:\(軽\)|\(外\)|\(内\)|\(非\)|軽|※|\*|外|内|非|税|T|8%|10%|\s)*)$/);
  if (!m) return null;
  const [, rawName, neg, yenMark, num, en, marks] = m;
  const value = parseInt(num.replace(/,/g, ''), 10);
  if (!Number.isFinite(value) || value > MAX_PRICE || num.replace(/,/g, '').length > 7) return null;
  const name = rawName.replace(/^[(\[]+/, '').trim();
  const marked = !!(yenMark || en || marks.trim());
  if (name && /[:：]$/.test(name)) return null; // 時刻（12:34）
  if (!name && !marked && num.length < 2) return null; // 「2」だけの行は数量のことが多い
  return { name, price: neg ? -value : value, marked };
}

function kindOf(line) {
  if (RE.qty.test(line)) return 'qty';
  if (RE.total.test(line) && !RE.notTotal.test(line)) return 'total';
  if (RE.subtotal.test(line)) return 'subtotal';
  if (RE.tax.test(line)) return /内/.test(line) ? 'taxIn' : 'tax';
  if (RE.discount.test(line)) return 'discount';
  if (RE.noise.test(line)) return 'noise';
  return 'item';
}

export function cleanName(name) {
  let s = String(name || '')
    .replace(/\b\d{8,13}\b/g, ' ') // JAN コード
    .replace(/^\s*\d{1,4}\s+/, '') // 先頭の番号
    .replace(/^[*※\s]+/, '')
    .replace(/^\(?軽\)?\s+/, '')
    .replace(/\s*[xX×]\s*1$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (s.length > 40) s = s.slice(0, 40);
  return s || '（名前なし）';
}

// ---- 日付 ----

export function findDate(lines, today) {
  const ok = (y, m, d) => {
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    const s = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (today) {
      const t = new Date(`${today}T00:00:00`);
      if (dt - t > 86400000) return null; // 未来すぎる
      if (t - dt > 3 * 366 * 86400000) return null; // 古すぎる
    }
    return s;
  };
  for (const l of lines) {
    let m = l.match(/(20\d{2})\s*[年/.\-]\s*(\d{1,2})\s*[月/.\-]\s*(\d{1,2})/);
    if (m) {
      const r = ok(+m[1], +m[2], +m[3]);
      if (r) return r;
    }
    m = l.match(/(?:令和|R)\s*(\d{1,2})\s*[年/.\-]\s*(\d{1,2})\s*[月/.\-]\s*(\d{1,2})/);
    if (m) {
      const r = ok(2018 + +m[1], +m[2], +m[3]);
      if (r) return r;
    }
    m = l.match(/(?:^|[^\d])(\d{2})[/.](\d{1,2})[/.](\d{1,2})(?!\d)/);
    if (m && +m[1] >= 20 && +m[1] <= 40) {
      const r = ok(2000 + +m[1], +m[2], +m[3]);
      if (r) return r;
    }
  }
  return null;
}

// ---- 店の名前 ----

const STORE_HINT = /(店|堂|屋|マート|ストア|STORE|Store|SHOP|Shop|カフェ|CAFE|Cafe|COFFEE|Coffee|薬局|ドラッグ|書店|BOOKS|Books|セブン|ローソン|LAWSON|ファミリーマート|FamilyMart|ミニストップ|デイリーヤマザキ|NewDays|ニューデイズ|セイコーマート)/;

export function findStore(lines) {
  const cand = [];
  for (let i = 0; i < Math.min(lines.length, 8); i++) {
    const l = lines[i];
    if (isHeaderish(l) || RE.note.test(l) || RE.noise.test(l)) continue;
    if (splitPrice(l) && /\d{2,}$/.test(l.replace(/[)\]\s]+$/, ''))) continue;
    if (!hasLetter(l) || l.replace(/\s/g, '').length < 2) continue;
    cand.push(i);
  }
  if (!cand.length) return { name: '', idx: -1 };
  const i = cand.find((k) => STORE_HINT.test(lines[k])) ?? cand[0];
  let name = lines[i];
  const next = lines[i + 1];
  if (next && cand.includes(i + 1) && /店$/.test(next) && next.length <= 20 && !/店$/.test(name)) name = `${name} ${next}`;
  return { name: name.slice(0, 40), idx: next && name.endsWith(next) ? i + 1 : i };
}

// ---- 列が分かれたときの組み合わせ ----

// 品名の列（labels）と金額の列（prices）を、ずらし方を変えて試し、合計が合うものを選ぶ
function pairUp(labels, prices) {
  const L = labels.length;
  const P = prices.length;
  const tries = [];
  if (L >= P) for (let o = 0; o <= L - P; o++) tries.push({ lo: o, po: 0, n: P });
  else for (let o = 0; o <= P - L; o++) tries.push({ lo: 0, po: o, n: L });
  let best = null;
  for (const t of tries) {
    const pairs = [];
    for (let k = 0; k < t.n; k++) pairs.push({ ...labels[t.lo + k], price: prices[t.po + k].price });
    let score = 0;
    let sum = 0;
    for (const p of pairs) {
      if (p.kind === 'item') sum += p.price;
      if (p.kind === 'total') {
        if (p.price === sum) score += 3;
        if (pairs.every((q) => q.kind !== 'item' || q.price <= p.price)) score += 1;
        break;
      }
    }
    if (!best || score > best.score) best = { score, pairs };
  }
  return best ? best.pairs : [];
}

// ---- 全体 ----

export function parseReceipt(text, { today } = {}) {
  const lines = normalizeLines(text);
  const out = { store: '', date: null, items: [], total: null, taxExcluded: false, warnings: [] };
  if (!lines.length) return out;

  out.date = findDate(lines, today);
  const store = findStore(lines);
  out.store = store.name;

  // 本文が始まる場所：最初の金額より前にある「見出しっぽい行」のあと
  let firstPrice = lines.findIndex((l, i) => i > store.idx && !isHeaderish(l) && splitPrice(l));
  if (firstPrice < 0) firstPrice = lines.length;
  let bodyStart = store.idx + 1;
  for (let i = 0; i < firstPrice; i++) if (isHeaderish(lines[i])) bodyStart = Math.max(bodyStart, i + 1);

  const seq = [];
  const labels = [];
  const prices = [];
  for (let i = bodyStart; i < lines.length; i++) {
    const l = lines[i];
    if (RE.date.test(l) || RE.tel.test(l) || /^\d{1,2}:\d{2}/.test(l)) continue;
    if (RE.note.test(l)) continue;
    const kind = kindOf(l);
    const sp = splitPrice(l);
    if (sp && sp.name && hasLetter(sp.name)) {
      if (kind === 'qty') {
        // 「もやし」の次の行に「2コ X 単98 196」：前の品名にこの金額をつける
        const last = labels[labels.length - 1];
        if (last && last.idx === i - 1 && last.kind === 'item') {
          labels.pop();
          seq.push({ idx: last.idx, kind: 'item', name: last.name, price: sp.price });
        }
        continue;
      }
      seq.push({ idx: i, kind, name: sp.name, price: sp.price });
    } else if (sp && !sp.name) {
      prices.push({ idx: i, price: sp.price });
    } else {
      if (kind === 'qty') continue;
      if (kind === 'noise' && /\d/.test(l)) continue; // 「レジ#2 責No.12」など、それだけで完結する行
      if (!hasLetter(l)) continue;
      labels.push({ idx: i, kind, name: l });
    }
  }
  if (prices.length) {
    if (labels.length !== prices.length) out.warnings.push('品名と金額の数が合わないので、組み合わせがずれているかもしれません');
    for (const p of pairUp(labels, prices)) seq.push(p);
  }
  seq.sort((a, b) => a.idx - b.idx);

  const totals = [];
  const subtotals = [];
  const taxEx = [];
  for (const r of seq) {
    if (r.kind === 'item') {
      if (r.price < 0 && out.items.length) out.items[out.items.length - 1].price += r.price;
      else if (r.price >= 0) out.items.push({ name: cleanName(r.name), price: r.price });
    } else if (r.kind === 'discount') {
      if (out.items.length) out.items[out.items.length - 1].price -= Math.abs(r.price);
    } else if (r.kind === 'total') totals.push(r.price);
    else if (r.kind === 'subtotal') subtotals.push(r.price);
    else if (r.kind === 'tax') taxEx.push(r.price);
  }

  const sum = out.items.reduce((s, x) => s + x.price, 0);
  const near = (a, b) => Math.abs(a - b) <= 1;
  out.total =
    totals.find((t) => t === sum) ??
    totals.find((t) => taxEx.some((x) => near(sum + x, t))) ??
    totals[0] ??
    (subtotals.length ? subtotals[0] + (taxEx[0] || 0) : null);
  if (out.total == null && out.items.length) out.total = sum;

  if (out.total != null && out.items.length && sum !== out.total) {
    if (sum > 0 && taxEx.some((x) => near(sum + x, out.total))) {
      distribute(out.items, out.total);
      out.taxExcluded = true;
    } else {
      out.warnings.push('品目の合計とレシートの合計が合いません');
    }
  }
  return out;
}

// 税抜きの品目を、合計（税込）に合わせて割り振る（端数は一番高い品目で調整）
export function distribute(items, total) {
  const sum = items.reduce((s, x) => s + x.price, 0);
  if (sum <= 0) return items;
  for (const it of items) it.price = Math.round((it.price * total) / sum);
  const diff = total - items.reduce((s, x) => s + x.price, 0);
  if (diff) {
    const top = items.reduce((a, b) => (b.price > a.price ? b : a));
    top.price += diff;
  }
  return items;
}
