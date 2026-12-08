// 下から出る小窓・お知らせ・アイコン

import { esc } from './util.js';

let sheetClose = null;

export function openSheet(html, { onClose } = {}) {
  const layer = document.getElementById('sheet-layer');
  layer.innerHTML = `<div class="sheet-bg" data-act="closeSheet"></div><div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  document.body.classList.add('has-sheet');
  sheetClose = onClose || null;
  return layer.querySelector('.sheet');
}

export function closeSheet() {
  const layer = document.getElementById('sheet-layer');
  if (!layer.innerHTML) return;
  layer.innerHTML = '';
  document.body.classList.remove('has-sheet');
  const f = sheetClose;
  sheetClose = null;
  if (f) f();
}

export const sheetEl = () => document.querySelector('#sheet-layer .sheet');

let toastTimer = null;
export function toast(msg, { undo, ms = 3200 } = {}) {
  const layer = document.getElementById('toast-layer');
  clearTimeout(toastTimer);
  layer.innerHTML = `<div class="toast"><span>${esc(msg)}</span>${undo ? '<button type="button" data-act="toastUndo">元に戻す</button>' : ''}</div>`;
  toast.undo = undo || null;
  toastTimer = setTimeout(() => {
    layer.innerHTML = '';
    toast.undo = null;
  }, undo ? 6000 : ms);
}

// はい／いいえ を聞く（Promise で答えが返る）
export function ask(title, { body = '', yes = 'はい', no = 'やめる', danger = false } = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const done = (v) => {
      if (answered) return;
      answered = true;
      resolve(v);
    };
    const el = openSheet(
      `<div class="sheet-title">${esc(title)}</div>
      ${body ? `<div class="muted small">${esc(body)}</div>` : ''}
      <button type="button" class="${danger ? 'danger' : 'btn'}" data-ask="1">${esc(yes)}</button>
      <button type="button" class="btn2" data-ask="0">${esc(no)}</button>`,
      { onClose: () => done(false) },
    );
    el.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-ask]');
      if (!b) return;
      const v = b.dataset.ask === '1';
      done(v);
      closeSheet();
    });
  });
}

const P = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  plus: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
  paste: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M8.5 7.5 12 12l3.5-4.5M12 12v5M9 12.5h6M9 15h6"/>',
  scale: '<path d="M12 4v16M5 20h14M6 8h12M6 8l-3 6a3 3 0 0 0 6 0zM18 8l-3 6a3 3 0 0 0 6 0z"/>',
  check: '<path d="M5 12.5 10 17l9-10"/>',
  alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17v.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  chevL: '<path d="M15 5l-7 7 7 7"/>',
  chevR: '<path d="M9 5l7 7-7 7"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
};

export const icon = (name, cls = 'ic') =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
