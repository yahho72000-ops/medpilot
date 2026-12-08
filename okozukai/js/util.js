// 小さな道具（日付・お金の表示・文字の安全な表示）

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const fmt = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 0 });

// ¥1,234（マイナスは −¥1,234）
export const yen = (n) => (n < 0 ? `−¥${fmt.format(-Math.round(n))}` : `¥${fmt.format(Math.round(n))}`);
// 符号つき（+¥1,234／−¥1,234）
export const yenSigned = (n) => (n > 0 ? `+${yen(n)}` : yen(n));
// 軸の目盛り用：1万以上は「1万」「1.5万」
export const yenShort = (n) => {
  if (Math.abs(n) >= 10000) {
    const v = n / 10000;
    return `${Number.isInteger(v) ? v : v.toFixed(1)}万`;
  }
  return fmt.format(n);
};

// 数字の文字（全角・カンマ・¥・円 混じり）を整数に。読めなければ NaN
export function toInt(s) {
  const t = String(s ?? '').normalize('NFKC').replace(/[,\s¥\\円]/g, '').replace(/^[−–ー]/, '-');
  if (!/^-?\d+$/.test(t)) return NaN;
  return parseInt(t, 10);
}

export const pad2 = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
export function parseYmd(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export const isYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && ymd(parseYmd(s)) === s;
export function addDays(s, n) {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
}
// b − a（日数）
export const diffDays = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 86400000);
export const todayYmd = () => ymd(new Date());

const WD = '日月火水木金土';
export const md = (s) => {
  const d = parseYmd(s);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};
export const mdw = (s) => `${md(s)}（${WD[parseYmd(s).getDay()]}）`;
export const ymdJa = (s) => {
  const d = parseYmd(s);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
};

export function uid() {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
