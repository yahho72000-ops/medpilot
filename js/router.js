// 画面の切り替え（戻るボタン用に、開いた画面を積み重ねて覚える）

import { state } from './store.js';

const registry = {};
let stack = [];
let lastKey = '';
// 描いたあとに呼ぶもの（下のナビなど）
const renderHooks = [];
export const onRender = (fn) => renderHooks.push(fn);

export function register(screens) {
  Object.assign(registry, screens);
}

export const current = () => stack[stack.length - 1];

// ロック中（PIN があって、まだ開けていない）は、ロック画面のほかは開かない（0.26.1〜）
// ロックの前から待っていた処理（貼り付けの許可待ちなど）が、あとから画面を変えてロックをすり抜けないように
export const lockedNow = () => !!(state.meta && state.meta.security && state.meta.security.pin) && !state.unlocked;

export function go(name, params = {}, opts = {}) {
  if (lockedNow() && name !== 'lock') return;
  // 患者ページから別の画面へ行ったら、戻ったときは 1 枚目（TODO）を出す
  const cur = current();
  if (cur && cur.params && 'page' in cur.params) delete cur.params.page;
  if (opts.reset) stack = [];
  if (opts.replace) stack.pop();
  stack.push({ name, params });
  render();
}

export function back(n = 1) {
  for (let i = 0; i < n && stack.length > 1; i++) stack.pop();
  render();
}

// 指定した画面まで戻る（なければその画面を開く）
export function backTo(name, params) {
  if (lockedNow()) return;
  const i = stack.map((s) => s.name).lastIndexOf(name);
  if (i >= 0) {
    stack = stack.slice(0, i + 1);
    if (params) stack[i].params = params;
    render();
  } else {
    go(name, params || {}, { replace: true });
  }
}

export const getStack = () => stack.slice();
export function setStack(s) {
  if (lockedNow()) return;
  stack = s.length ? s : [{ name: 'menu', params: {} }];
  render();
}

export function actionFor(name) {
  const cur = current();
  const scr = cur && registry[cur.name];
  return (scr && scr.actions && scr.actions[name]) || (registry._global && registry._global.actions[name]);
}

export function render() {
  const cur = current();
  if (!cur) return;
  const scr = registry[cur.name];
  const app = document.getElementById('app');
  const key = `${cur.name}:${JSON.stringify(cur.params)}:${stack.length}`;
  const keepScroll = key === lastKey;
  const y = window.scrollY;
  const banner = state.demo && cur.name !== 'lock' && cur.name !== 'setup'
    ? '<div class="demo-banner">デモモード（架空の患者です）</div>'
    : '';
  app.innerHTML = banner + scr.render(cur.params || {});
  if (scr.mount) scr.mount(app, cur.params || {});
  window.scrollTo(0, keepScroll ? y : 0);
  lastKey = key;
  for (const fn of renderHooks) {
    try { fn(cur); } catch (e) { console.warn(e); }
  }
}
