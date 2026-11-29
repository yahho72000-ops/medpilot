// 線のアイコン（0.13.0〜・新しい見た目で使う）。線の太さ・大きさは CSS の .ic でそろえる
// どれもこのアプリのために描いた簡単な形（外のアイコン集は使っていない）

const P = {
  ambulance: '<path d="M3 7h11v9H3z"/><path d="M14 10h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/><path d="M8.5 9.5v4M6.5 11.5h4"/>',
  bed: '<path d="M3 18V6"/><path d="M3 14h18v4"/><path d="M21 14v-1.5A3.5 3.5 0 0 0 17.5 9H11v5"/><circle cx="7" cy="11" r="2"/>',
  clipboard: '<rect x="5" y="4.5" width="14" height="16.5" rx="2.5"/><path d="M9 4.5V3h6v1.5"/><path d="m9 13 2 2 4-4"/>',
  handoff: '<path d="M4 8h14l-3.5-3.5"/><path d="M20 16H6l3.5 3.5"/>',
  history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4.5v4h4"/><path d="M12 8v4.5l3 2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="6.5"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3.5 19c0-3.2 2.5-5 5.5-5s5.5 1.8 5.5 5"/><path d="M16 5.3a3 3 0 0 1 0 5.4M17.5 14.2c1.9.6 3 2.2 3 4.8"/>',
  listPlus: '<path d="M4 6h11M4 12h11M4 18h7"/><path d="M18 14.5v6M15 17.5h6"/>',
  checks: '<path d="m2.5 12.5 4 4 8-8.5"/><path d="m11 16.5 1 1 9-9.5"/>',
  sort: '<path d="M7 4v16M3.5 16.5 7 20l3.5-3.5"/><path d="M17 20V4M13.5 7.5 17 4l3.5 3.5"/>',
  alert: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.2v.3"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  backup: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M4 17v2.5h16V17"/>',
};

export function icon(name, cls = '') {
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${P[name] || ''}</svg>`;
}

// ロゴのプラス：丸い端の「＋」（赤十字の印とは違う形。白地に赤い十字だけを置く使い方はしない）
export const logoPlus = (cls = '') => `<svg class="logo-plus ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.5v15M4.5 12h15" fill="none" stroke="currentColor" stroke-width="5.2" stroke-linecap="round"/></svg>`;

// MedPilot ＋ ／ YOUR MEDICAL COPILOT
export function logo({ date = '', big = false } = {}) {
  return `<div class="logo ${big ? 'big' : ''}"><div class="logo-row"><span class="logo-word">MedPilot</span>${logoPlus()}</div><div class="logo-tag">YOUR MEDICAL COPILOT</div>${date ? `<div class="logo-date">${date}</div>` : ''}</div>`;
}
