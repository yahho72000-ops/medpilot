// はじまり：読み込み・画面の切り替え・ボタンの受け付け

import { state, load } from './store.js';
import { closeSheet, toast, icon } from './ui.js';
import * as home from './screens/home.js';
import * as add from './screens/add.js';
import * as receipt from './screens/receipt.js';
import * as history from './screens/history.js';
import * as settings from './screens/settings.js';

const SCREENS = {
  setup: { render: settings.renderSetup },
  home: { render: home.render, mount: home.mount },
  add: { render: add.render },
  receipt: { render: receipt.render, mount: receipt.mount },
  history: { render: history.render },
  settings: { render: settings.renderSettings },
  help: { render: settings.renderHelp },
};

// 下のナビ
const NAV = [
  ['home', 'ホーム', 'home'],
  ['add', '記録する', 'plus'],
  ['history', '履歴', 'list'],
  ['settings', '設定', 'gear'],
];
const NAV_OF = { home: 'home', add: 'add', history: 'history', settings: 'settings', help: 'settings' };

let backTo = null; // 「戻る」で帰る画面

function render() {
  const app = document.getElementById('app');
  let { name, params } = state.view;
  if (!state.settings && name !== 'setup') name = state.view.name = 'setup';
  const scr = SCREENS[name] || SCREENS.home;
  app.innerHTML = `<div class="screen">${scr.render(params || {})}</div>`;
  scr.mount?.(app.firstElementChild, params || {});
  renderNav(name);
}

function renderNav(name) {
  const bar = document.getElementById('tabbar');
  const show = !!state.settings && name !== 'setup' && name !== 'receipt';
  document.body.classList.toggle('has-nav', show);
  if (!show) {
    bar.innerHTML = '';
    return;
  }
  const at = NAV_OF[name];
  bar.innerHTML = NAV.map(
    ([k, label, ic]) =>
      `<button type="button" class="tb ${k === at ? 'on' : ''}" data-act="nav" data-v="${k}" ${k === at ? 'aria-current="page"' : ''}>${icon(ic)}<span class="tb-l">${label}</span></button>`,
  ).join('');
}

function go(name, params = {}) {
  if (name === 'help') backTo = { ...state.view };
  state.view = { name, params };
  closeSheet();
  render();
  window.scrollTo(0, 0);
}

function rerender() {
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
}

function applyTheme() {
  const t = state.settings?.theme || 'dark';
  document.documentElement.dataset.theme = t;
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0f0f10' : '#f5f5f7');
}

for (const m of [add.addActions, receipt.receiptActions, settings.settingsActions]) {
  m.go = go;
  m.rerender = rerender;
}
settings.settingsActions.applyTheme = applyTheme;

const actions = {
  ...add.addActions,
  ...receipt.receiptActions,
  ...settings.settingsActions,
  closeSheet,
  nav(ds) {
    if (state.view.name === ds.v && !state.view.params?.cat && !state.view.params?.offset && !state.view.params?.waiting) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    go(ds.v);
  },
  back() {
    go(backTo?.name || 'home', backTo?.params || {});
    backTo = null;
  },
  goHelp: () => go('help'),
  goAdd: () => go('add'),
  goHistory: () => go('history'),
  histMove(ds) {
    const offset = Math.min(0, (state.view.params?.offset || 0) + Number(ds.d));
    go('history', { offset, cat: state.view.params?.cat || null });
  },
  histCat(ds) {
    go('history', { offset: state.view.params?.offset || 0, cat: ds.cat || null });
  },
  catDetail(ds) {
    const offset = state.view.name === 'history' ? state.view.params?.offset || 0 : 0;
    go('history', { offset, cat: ds.cat });
  },
  openEntry(ds) {
    const e = state.entries.find((x) => x.id === ds.id);
    if (!e) return;
    if (e.type === 'income') add.addActions.editIncome(e);
    else if (e.source === 'receipt' || (e.items && e.items.length > 1)) {
      receipt.editReceipt(e);
      go('receipt');
    } else add.addActions.editManual(e);
  },
  toastUndo() {
    const f = toast.undo;
    toast.undo = null;
    document.getElementById('toast-layer').innerHTML = '';
    if (f) f();
  },
};

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const f = actions[el.dataset.act];
  if (!f) return;
  ev.preventDefault();
  Promise.resolve(f(el.dataset, el, ev)).catch((e) => {
    console.error(e);
    toast(e?.message ? `うまくいきませんでした：${e.message}` : 'うまくいきませんでした');
  });
});

// ショートカットから戻ってきたとき：「貼り付ける」を出しておく
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !state.settings) return;
  if (state.view.name === 'add' && state.view.params?.waiting) return;
  if (state.view.name === 'home') rerender(); // 日付が変わっていたときのため
});

matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

let lastW = window.innerWidth;
window.addEventListener('resize', () => {
  if (Math.abs(window.innerWidth - lastW) < 20) return;
  lastW = window.innerWidth;
  if (state.view.name === 'home' || state.view.name === 'history') rerender();
});

async function boot() {
  try {
    await load();
  } catch (e) {
    document.getElementById('app').innerHTML = `<div class="empty">データを開けませんでした。<br><span class="small">${String(e?.message || e)}</span></div>`;
    return;
  }
  applyTheme();
  state.view = { name: state.settings ? 'home' : 'setup', params: {} };
  render();
  navigator.storage?.persist?.().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}

boot();
