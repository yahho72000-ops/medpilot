// 酸素：患者ページの欄（1枚目の1行・2枚目の記録）と、変更の小窓

import { esc, ymd, md, mdw, $, $$ } from './util.js';
import { findPatient, savePatient } from './store.js';
import * as ui from './ui.js';
import { render } from './router.js';
import * as O from './oxygen.js';

const hhmm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const atOf = (date, time) => new Date(`${date}T${time || '00:00'}`).getTime();
const P = (ds) => findPatient(ds.pid);

// 1枚目のカードの1行
export function o2Line(p) {
  if (p.location !== 'inpatient') return '';
  const e = O.o2At(p);
  if (!e) return '';
  return `<div class="small">酸素：<b>${esc(O.o2Text(e))}</b><span class="muted">（${md(ymd(new Date(e.at)))}〜）</span></div>`;
}

// 2枚目：今の酸素と、変えた記録（新しい順）
export function o2Block(p) {
  const list = O.o2List(p).reverse();
  if (!list.length) return '<div class="muted small">まだ記録がありません（「変更」から入れます）</div>';
  const row = (e, i) => `<div class="kv" data-act="tapO2" data-pid="${p.id}" data-oid="${e.id}"><span>${i === 0 ? '<span class="chip a">今</span> ' : ''}${esc(O.o2Text(e))}</span><span class="muted">${mdw(ymd(new Date(e.at)))} ${hhmm(e.at)}</span></div>`;
  const head = list.slice(0, 6).map(row).join('');
  const more = list.length > 6 ? `<details class="rev"><summary>前の記録（${list.length - 6}件）</summary>${list.slice(6).map((e, i) => row(e, i + 6)).join('')}</details>` : '';
  return head + more;
}

const CHIPS = {
  NC: { flow: [1, 2, 3, 4, 5] },
  mask: { flow: [5, 6, 7, 8, 10] },
  res: { flow: [10, 12, 15] },
  HFNC: { flow: [30, 40, 50, 60], fio2: [30, 40, 50, 60, 80, 100] },
  NPPV: { fio2: [30, 40, 50, 60, 80, 100], peep: [5, 8, 10] },
  vent: { fio2: [30, 40, 50, 60, 80, 100], peep: [5, 8, 10, 12] },
};

function fieldHtml(k, e) {
  const v = e && e[k] !== null && e[k] !== undefined ? String(e[k]) : '';
  return `<div class="o2-f" data-f="${k}"><label class="lbl" for="o2-${k}">${esc(O.O2_FIELDS[k])}</label><input id="o2-${k}" type="text" inputmode="decimal" value="${esc(v)}" autocomplete="off"><div class="chips-row" id="o2-chips-${k}"></div></div>`;
}

function showFields(type) {
  const t = O.O2_TYPES[type] || O.O2_TYPES.RA;
  for (const el of $$('.o2-f')) {
    const k = el.dataset.f;
    el.classList.toggle('hidden', !t.fields.includes(k));
    const box = $(`#o2-chips-${k}`);
    if (box) box.innerHTML = ((CHIPS[type] || {})[k] || []).map((v) => `<button class="pill" data-act="o2Chip" data-f="${k}" data-v="${v}">${v}</button>`).join('');
  }
}

function o2Sheet(p, e = null) {
  const cur = O.o2At(p);
  const type = e ? e.type : cur ? cur.type : 'NC';
  const at = e ? e.at : Date.now();
  const seg = Object.entries(O.O2_TYPES).map(([k, t]) => `<button class="${k === type ? 'on' : ''}" data-act="pick" data-v="${k}">${esc(t.label)}</button>`).join('');
  const pr = ui.custom(`<div class="sheet-title">${e ? '酸素の記録を直す' : '酸素を変更'}</div>
    ${!e && cur ? `<div class="muted small">今：${esc(O.o2Text(cur))}</div>` : ''}
    <div class="seg wrap4" data-pick="o2type">${seg}</div>
    <div class="o2-fields">${fieldHtml('flow', e)}${fieldHtml('fio2', e)}${fieldHtml('peep', e)}</div>
    <div class="lbl">変えた日時</div>
    <div class="grid2"><input id="o2-date" type="date" value="${ymd(new Date(at))}"><input id="o2-time" type="time" value="${hhmm(at)}"></div>
    <div class="err" id="o2-err"></div>
    <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="o2Ok">${e ? '保存' : '記録する'}</button></div>
    ${e ? '<button class="danger" data-act="sheetChoose" data-v="__delete">この記録を消す</button>' : ''}`);
  showFields(type);
  $('.seg[data-pick="o2type"]').addEventListener('picked', (ev) => showFields(ev.detail.value));
  return pr;
}

export const oxygenActions = {
  async addO2(ds) {
    const p = P(ds);
    if (!p) return;
    const r = await o2Sheet(p);
    if (!r) return;
    const cur = O.o2At(p, r.at);
    const e = O.newO2(r);
    if (cur && O.sameO2(cur, e)) return ui.toast(`今と同じです（${O.o2Text(cur)}）`);
    O.addO2(p, e);
    await savePatient(p);
    render();
    ui.toast(`酸素：${cur ? `${O.o2Text(cur)} → ` : ''}${O.o2Text(e)}`, async () => { p.o2 = (p.o2 || []).filter((x) => x !== e); await savePatient(p); render(); });
  },
  async tapO2(ds) {
    const p = P(ds);
    const e = p && (p.o2 || []).find((x) => x.id === ds.oid);
    if (!e) return;
    const r = await o2Sheet(p, e);
    if (!r) return;
    const before = (p.o2 || []).slice();
    if (r === '__delete') {
      p.o2 = before.filter((x) => x !== e);
    } else {
      const n = O.newO2(r);
      p.o2 = [...before.filter((x) => x !== e), { ...n, id: e.id }].sort((a, b) => a.at - b.at);
    }
    await savePatient(p);
    render();
    ui.toast(r === '__delete' ? '酸素の記録を消しました' : '酸素の記録を直しました', async () => { p.o2 = before; await savePatient(p); render(); });
  },
  o2Chip(ds) {
    const el = $(`#o2-${ds.f}`);
    if (el) el.value = ds.v;
  },
  o2Ok() {
    const on = $('.seg[data-pick="o2type"] .on');
    const type = on ? on.dataset.v : 'RA';
    const t = O.O2_TYPES[type];
    const err = $('#o2-err');
    const out = { type };
    const LIMIT = { flow: [0, 80], fio2: [21, 100], peep: [0, 30] };
    for (const k of t.fields) {
      const raw = $(`#o2-${k}`).value.normalize('NFKC').trim();
      if (!raw) { out[k] = null; continue; }
      const v = Number(raw);
      if (!(v >= LIMIT[k][0] && v <= LIMIT[k][1])) return void (err.textContent = `${O.O2_FIELDS[k]} は ${LIMIT[k][0]}〜${LIMIT[k][1]} の数字で入れてください`);
      out[k] = v;
    }
    if (t.fields.includes('flow') && out.flow === null && type !== 'HFNC') return void (err.textContent = '流量（L/分）を入れてください');
    const date = $('#o2-date').value || ymd();
    out.at = atOf(date, $('#o2-time').value);
    if (out.at > Date.now() + 5 * 60000) return void (err.textContent = '先の時刻は入れられません');
    ui.resolveSheet(out);
  },
};
