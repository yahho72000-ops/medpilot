// 酸素：種類と量の記録（入院患者だけ）。画面に依存しない部分
// p.o2 = [{ id, at, type, flow, fio2, peep }]（at は変えた時刻。古い順）

import { uuid } from './util.js';

// level：強さ（経過グラフの色の濃さ）。fields：入れる数字
export const O2_TYPES = {
  RA: { label: '室内気', short: '室内気', level: 0, fields: [] },
  NC: { label: '鼻カニュラ', short: 'NC', level: 1, fields: ['flow'] },
  mask: { label: 'マスク', short: 'マスク', level: 2, fields: ['flow'] },
  res: { label: 'リザーバー', short: 'リザ', level: 3, fields: ['flow'] },
  HFNC: { label: 'HFNC', short: 'HFNC', level: 4, fields: ['flow', 'fio2'] },
  NPPV: { label: 'NPPV', short: 'NPPV', level: 5, fields: ['fio2', 'peep'] },
  vent: { label: '人工呼吸器', short: '人工呼吸', level: 6, fields: ['fio2', 'peep'] },
};
export const O2_FIELDS = { flow: 'L/分', fio2: 'FiO2（%）', peep: 'PEEP' };

const n = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const f1 = (v) => String(Math.round(Number(v) * 10) / 10);

// 数字の部分（「2L」「40L 50%」「FiO2 40% PEEP 8」）
export function o2Amount(e) {
  if (!e) return '';
  const t = O2_TYPES[e.type];
  if (!t) return '';
  const parts = [];
  for (const k of t.fields) {
    const v = n(e[k]);
    if (v === null) continue;
    if (k === 'flow') parts.push(`${f1(v)}L`);
    if (k === 'fio2') parts.push(e.type === 'HFNC' ? `${f1(v)}%` : `FiO2 ${f1(v)}%`);
    if (k === 'peep') parts.push(`PEEP ${f1(v)}`);
  }
  return parts.join(' ');
}
export function o2Text(e, { short = false } = {}) {
  if (!e) return '';
  const t = O2_TYPES[e.type];
  if (!t) return '';
  const name = short ? t.short : t.label;
  const a = o2Amount(e);
  return a ? `${name} ${a}` : name;
}

export const o2List = (p) => (p.o2 || []).slice().sort((a, b) => a.at - b.at);
// その時刻の酸素（記録がなければ null）
export function o2At(p, at = Date.now()) {
  let cur = null;
  for (const e of o2List(p)) if (e.at <= at) cur = e;
  return cur;
}

export function newO2({ type, flow = null, fio2 = null, peep = null, at = Date.now() }) {
  const t = O2_TYPES[type] || O2_TYPES.RA;
  const e = { id: uuid(), at, type: O2_TYPES[type] ? type : 'RA', flow: null, fio2: null, peep: null };
  if (t.fields.includes('flow')) e.flow = n(flow);
  if (t.fields.includes('fio2')) e.fio2 = n(fio2);
  if (t.fields.includes('peep')) e.peep = n(peep);
  return e;
}
export function addO2(p, e) {
  p.o2 = [...(p.o2 || []), e].sort((a, b) => a.at - b.at);
  return e;
}
export const sameO2 = (a, b) => !!a && !!b && a.type === b.type && o2Amount(a) === o2Amount(b);

// 文から種類と量を読む（まとめカルテの【酸素】の行。「鼻カニュラ 2L」「HFNC 40L 50%」「人工呼吸器 FiO2 40% PEEP 8」）
const TYPE_WORDS = [
  [/^(室内気|RA|room ?air|ルームエアー?|酸素なし|酸素off|off)/i, 'RA'],
  [/^(鼻カニュ[ーレ]?ラ?|経鼻カニュ[ーレ]?ラ?|カニュ[ーレ]?ラ|NC|nasal)/i, 'NC'],
  [/^(リザーバー?(マスク)?|リザ|reservoir)/i, 'res'],
  [/^(HFNC|ハイフロー|high ?flow|ネーザルハイフロー|NHF|HFO)/i, 'HFNC'],
  [/^(NPPV|NIV|BiPAP|CPAP)/i, 'NPPV'],
  [/^(人工呼吸器?|人工呼吸管理|ベンチレーター|ventilator|vent|挿管|MV)/i, 'vent'],
  [/^(マスク|酸素マスク|シンプルマスク|ベンチュリー?(マスク)?|mask)/i, 'mask'],
];
export function parseO2(text) {
  const s = String(text || '').normalize('NFKC').trim();
  let type = null;
  let rest = s;
  for (const [re, k] of TYPE_WORDS) {
    const m = s.match(re);
    if (m) { type = k; rest = s.slice(m[0].length); break; }
  }
  if (!type) return null;
  const fio2 = rest.match(/(?:FiO2|FIO2|Fio2)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*%?/i) || rest.match(/(\d+(?:\.\d+)?)\s*%/);
  const peep = rest.match(/PEEP\s*[:：]?\s*(\d+(?:\.\d+)?)/i);
  const flow = rest.match(/(\d+(?:\.\d+)?)\s*(?:L|ℓ|l\b|リットル)/i);
  return newO2({ type, flow: flow ? flow[1] : null, fio2: fio2 ? fio2[1] : null, peep: peep ? peep[1] : null, at: 0 });
}
