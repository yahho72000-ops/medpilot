// 下のナビ（0.14.0〜・新しい見た目のときだけ）：ホーム｜救急｜入院｜申し送り｜TODO
// 入力の途中の画面（登録・読み込み・1行で入れる など）では出さない。TODO には残りの数

import { state } from './store.js';
import * as M from './model.js';
import { icon } from './icons.js';
import { isNeo } from './screens/common.js';
import { go, setStack, current } from './router.js';

// [ナビの名前, 開く画面, 表示, アイコン]
const NAV = [
  ['home', 'menu', 'ホーム', 'home'],
  ['er', 'erList', '救急', 'ambulance'],
  ['in', 'inList', '入院', 'bed'],
  ['ho', 'handoff', '申し送り', 'handoff'],
  ['todo', 'todoAll', 'TODO', 'todo'],
];
// ナビを出す画面
const SHOW = new Set(['menu', 'erList', 'erPatient', 'inList', 'inPatient', 'followup', 'past', 'pastView', 'handoff', 'todoAll', 'settings', 'graph']);
// いまどのナビにいるか
const SECTION = { menu: 'home', erList: 'er', erPatient: 'er', inList: 'in', inPatient: 'in', handoff: 'ho', todoAll: 'todo' };

export const todoLeft = () => M.remainingCount(state.patients.filter((p) => p.location === 'er' || p.location === 'inpatient'));

export function renderNav(cur = current()) {
  const bar = document.getElementById('tabbar');
  if (!bar) return;
  const show = isNeo() && state.unlocked && !!cur && SHOW.has(cur.name);
  document.body.classList.toggle('has-nav', show);
  if (!show) { bar.innerHTML = ''; return; }
  const n = todoLeft();
  const at = SECTION[cur.name] || '';
  bar.innerHTML = NAV.map(([k, , label, ic]) => {
    const badge = k === 'todo' && n ? `<span class="tb-badge">${n > 99 ? '99+' : n}</span>` : '';
    return `<button class="tb ${k === at ? 'on' : ''}" data-act="navGo" data-v="${k}" aria-label="${label}${badge ? `（残り ${n}）` : ''}"><span class="tb-ic">${icon(ic)}${badge}</span><span class="tb-l">${label}</span></button>`;
  }).join('');
}

export const navActions = {
  // ナビから開いた画面は「メニュー → その画面」にする（‹ メニュー・右スワイプで戻れるように）
  navGo(ds) {
    const item = NAV.find(([k]) => k === ds.v);
    if (!item) return;
    const cur = current();
    if (cur && cur.name === item[1]) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    if (item[0] === 'home') go('menu', {}, { reset: true });
    else setStack([{ name: 'menu', params: {} }, { name: item[1], params: item[1] === 'handoff' ? { tab: 'er' } : {} }]);
  },
};
