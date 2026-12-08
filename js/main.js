// MedPilot の起動、画面の登録、タップ・長押しの受け付け、自動ロック

import { state, init, saveMeta, onPatientsChanged, lockMinutes, lockDue, openUntil, stillOpen, clockJumpedBack } from './store.js';
import { register, go, back, actionFor, current, getStack, onRender } from './router.js';
import * as ui from './ui.js';
import { patientActions, hideReveal } from './actions.js';
import { menuScreen } from './screens/menu.js';
import { erListScreen, erPatientScreen, registerScreen } from './screens/er.js';
import { inListScreen, inPatientScreen } from './screens/inpatient.js';
import { labImportScreen, labConfirmScreen } from './screens/lab.js';
import { followupScreen, pastScreen, pastViewScreen } from './screens/followup.js';
import { settingsScreen, tplEditScreen, labItemsScreen, notifySettingsScreen, favMedsScreen, nutriSettingsScreen, taskSetsScreen, applyLook } from './screens/settings.js';
import { setMakerScreen } from './screens/setmaker.js';
import { quickLineScreen } from './screens/quickline.js';
import { lockScreen, setupScreen, lock, resumeOpen } from './screens/lock.js';
import { graphScreen } from './screens/graph.js';
import { cultureImportScreen, cultureConfirmScreen } from './screens/culture.js';
import { summaryImportScreen, summaryConfirmScreen, summaryBulkScreen, summaryActions } from './screens/summary.js';
import { oxygenActions } from './oxygenUI.js';
import { clinicalActions } from './clinical.js';
import { nutritionActions } from './nutriUI.js';
import { backupActions } from './backup.js';
import { handoffScreen } from './screens/handoff.js';
import { changedSoon, changedNow, startNotify, flush } from './notify.js';
import { renderNav, navActions } from './nav.js';
import { todoAllScreen } from './screens/todo.js';
import { tidyScreen, tidyActions } from './screens/tidy.js';

// 自動ロックまでの時間（0.15.0〜 設定で 5・10・15 分から選ぶ）
const lockAfterMs = () => lockMinutes() * 60 * 1000;

register({
  _global: { actions: { ...ui.sheetActions, ...navActions, ...patientActions, ...clinicalActions, ...nutritionActions, ...backupActions, ...summaryActions, ...oxygenActions, ...tidyActions, lockNow: () => lock(), openGraph: (ds) => go('graph', { id: ds.pid }) } },
  menu: menuScreen,
  erList: erListScreen,
  erPatient: erPatientScreen,
  register: registerScreen,
  inList: inListScreen,
  inPatient: inPatientScreen,
  labImport: labImportScreen,
  labConfirm: labConfirmScreen,
  followup: followupScreen,
  past: pastScreen,
  pastView: pastViewScreen,
  settings: settingsScreen,
  tplEdit: tplEditScreen,
  labItems: labItemsScreen,
  notifySettings: notifySettingsScreen,
  favMeds: favMedsScreen,
  nutriSettings: nutriSettingsScreen,
  taskSets: taskSetsScreen,
  // 0.24.0〜 セットを作る・直す画面（{ id } で直す、{ new: 'in'|'er' } で作る）
  taskSetEdit: setMakerScreen,
  quickLine: quickLineScreen,
  todoAll: todoAllScreen,
  tidy: tidyScreen,
  graph: graphScreen,
  handoff: handoffScreen,
  cultureImport: cultureImportScreen,
  cultureConfirm: cultureConfirmScreen,
  summaryImport: summaryImportScreen,
  summaryConfirm: summaryConfirmScreen,
  summaryBulk: summaryBulkScreen,
  lock: lockScreen,
  setup: setupScreen,
});

// ---- タップと長押し ----
let lpTimer = null;
let lpFired = false;
let lpStart = null;

function run(name, el, ev) {
  const fn = actionFor(name);
  if (!fn) return;
  Promise.resolve()
    .then(() => fn(el.dataset, el, ev))
    .catch((err) => {
      console.error(err);
      ui.toast(`うまくいきませんでした：${err.message}`);
    });
}

// PIN のキーなど：指が触れた瞬間に反応する（data-down）
document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest('[data-down]');
  if (!el || el.disabled) return;
  e.preventDefault();
  run(el.dataset.down, el, e);
});
// ---- 左右スワイプ（患者ページの TODO｜詳細 の切り替え） ----
// touchstart の受け付けは、iPhone で押したときの色（:active）を出すのにも使う
let swipe = null;
document.addEventListener('touchstart', (e) => {
  swipe = null;
  if (e.touches.length !== 1 || ui.sheetOpen()) return;
  if (e.target.closest('input, textarea, select, .keypad, [data-noswipe]')) return;
  const t = e.touches[0];
  swipe = { x: t.clientX, y: t.clientY, at: Date.now() };
}, { passive: true });
document.addEventListener('touchend', (e) => {
  if (!swipe) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - swipe.x;
  const dy = t.clientY - swipe.y;
  const dt = Date.now() - swipe.at;
  swipe = null;
  // 横に 60px 以上、縦より十分に大きく、すばやく動かしたときだけ
  if (dt > 700 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
  const fn = actionFor(dx < 0 ? 'swipeNext' : 'swipePrev');
  Promise.resolve()
    .then(() => (fn ? fn({}, null, e) : false))
    // 右スワイプで、もう左にページ（タブ）がなければ 1 つ前の画面へ
    .then((moved) => { if (dx > 0 && !moved) swipeBack(); })
    .catch((err) => console.error(err));
}, { passive: true });

// スワイプでは戻らない画面（入力の途中で、うっかり戻ると入れたものが消える画面）
const NO_SWIPE_BACK = new Set(['menu', 'tidy', 'lock', 'setup', 'register', 'summaryImport', 'summaryConfirm', 'summaryBulk', 'labImport', 'labConfirm', 'cultureImport', 'cultureConfirm', 'tplEdit', 'taskSetEdit']);
function swipeBack() {
  const cur = current();
  if (!cur || NO_SWIPE_BACK.has(cur.name) || ui.sheetOpen()) return;
  if (getStack().length > 1) back();
  else go('menu', {}, { reset: true });
  // 左から少し動かして、戻ったことがわかるように（下に固定したボタンが動かないよう、中身だけ）
  const page = document.querySelector('.ppage');
  if (page) { page.classList.add('from-left'); return; }
  const app = document.getElementById('app');
  app.classList.remove('back-in');
  void app.offsetWidth;
  app.classList.add('back-in');
}

// 長押し（0.15.0〜 タスクと予定の行：「削除しますか？」）。0.5秒動かさずに押し続けたら
// 指を離したときの「タップ」は捨てる（離した直後 0.4 秒だけ。iPhone は長押しのあとタップが来ないこともあるので時間で切る）
let lpEl = null;
function lpCancel() {
  clearTimeout(lpTimer);
  lpTimer = null;
  if (lpEl) lpEl.classList.remove('lp-hold');
  lpEl = null;
}
document.addEventListener('pointerdown', (e) => {
  state.lastActive = Date.now();
  lpCancel();
  lpFired = false;
  const el = e.target.closest('[data-lp]');
  // 小窓が開いているときは、小窓の中のもの（0.18.0〜 名前のボタン）だけ。丸いチェックと「＋30分」は長押しにしない
  if (!el || (ui.sheetOpen() && !el.closest('#sheet-layer')) || e.target.closest('.tck, .tplus')) return;
  lpStart = { x: e.clientX, y: e.clientY };
  lpEl = el;
  el.classList.add('lp-hold');
  lpTimer = setTimeout(() => {
    lpTimer = null;
    lpFired = true;
    el.classList.remove('lp-hold');
    lpEl = null;
    run(el.dataset.lp, el, e);
  }, 500);
});
document.addEventListener('pointermove', (e) => {
  if (lpTimer && lpStart && (Math.abs(e.clientX - lpStart.x) > 10 || Math.abs(e.clientY - lpStart.y) > 10)) lpCancel();
});
for (const t of ['pointerup', 'pointercancel']) {
  document.addEventListener(t, () => {
    lpCancel();
    if (lpFired) setTimeout(() => { lpFired = false; }, 400);
  });
}
document.addEventListener('contextmenu', (e) => {
  if (e.target.closest('[data-lp]')) e.preventDefault();
});
document.addEventListener('click', (e) => {
  if (lpFired) {
    lpFired = false;
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  const el = e.target.closest('[data-act]');
  if (!el) return;
  if (el.dataset.act === 'sheetBackdrop' && e.target !== el) return;
  if (el.disabled) return;
  e.preventDefault();
  run(el.dataset.act, el, e);
}, true);
// 病室の欄は数字だけ（最大4桁）
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t && t.id && /-room$/.test(t.id)) {
    const v = t.value.normalize('NFKC').replace(/\D/g, '').slice(0, 4);
    if (v !== t.value) t.value = v;
  }
});
document.addEventListener('keydown', (e) => {
  state.lastActive = Date.now();
  if (e.key === 'Enter' && e.target.id === 'sheet-input' && e.target.tagName === 'INPUT') {
    e.preventDefault();
    run('sheetOk', e.target, e);
  }
  if (e.key === 'Enter' && e.target.id === 'pass-input') {
    e.preventDefault();
    const btn = document.querySelector('[data-act="revealGo"]');
    if (btn) run('revealGo', btn, e);
  }
});

// ---- 自動ロックと、切り替え時に画面を隠す ----
// 0.22.0〜 開けてから1時間（設定で変えられる）はロックしない
// 0.26.1〜 iPhone の時計を戻されたら、開いたままの時間の中でもロックする（store.js の clockBack・clockJumpedBack）
let tick = { wall: Date.now(), mono: performance.now() };
function needLock() {
  const now = { wall: Date.now(), mono: performance.now() };
  const jumped = clockJumpedBack({ wall: now.wall, wall0: tick.wall, mono: now.mono, mono0: tick.mono });
  tick = now;
  if (!state.unlocked) return false;
  const sec = state.meta.security || {};
  return jumped || lockDue({ now: now.wall, unlocked: true, lastActive: state.lastActive, until: openUntil(), lockMs: lockAfterMs(), seenAt: sec.seenAt || 0 });
}
// 開いている間、最後に見た時刻を覚えておく（1分ごと。アプリを離れるときは必ず）
let seenSavedAt = 0;
function rememberSeen(force = false) {
  const sec = state.meta.security;
  if (!state.unlocked || !sec || !sec.pin) return;
  const now = Date.now();
  if (!force && Math.abs(now - seenSavedAt) < 60000) return;
  seenSavedAt = now;
  sec.seenAt = Math.max(sec.seenAt || 0, now);
  saveMeta('security').catch(() => {});
}
// 開いたまま決めた時間さわらなかったときは、Face ID を自動では出さない（戻ってきてボタンを押す）
setInterval(() => {
  if (needLock()) lock({ auto: false });
  else rememberSeen();
}, 10000);
// アプリを離れるとき：画面を隠す・出している ID を消す（0.26.1〜。戻ったときに ID が出たままにならないように）
function leaving() {
  document.body.classList.add('private');
  hideReveal();
  rememberSeen(true);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    leaving();
    changedNow();
  } else {
    if (needLock()) lock();
    document.body.classList.remove('private');
    flush();
  }
});
window.addEventListener('pagehide', leaving);
window.addEventListener('pageshow', () => {
  if (needLock()) lock();
  document.body.classList.remove('private');
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyLook());

// ---- オフラインで動くための仕組み（Service Worker） ----
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  if (local && !new URLSearchParams(location.search).has('sw')) return;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded) return;
    reloaded = true;
    location.reload();
  });
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
}

// ---- 起動 ----
async function boot() {
  try {
    await init();
  } catch (e) {
    const box = document.createElement('div');
    box.className = 'empty';
    box.textContent = `データベースを開けませんでした：${e.message}`;
    document.getElementById('app').replaceChildren(box);
    return;
  }
  applyLook();
  // 患者のデータが変わったら、朝のまとめを作り直す（数秒まとめてから）
  onPatientsChanged(changedSoon);
  // 下のナビ（新しい見た目のとき）：画面を描くたびに出し直す。患者のデータが変わったら TODO の数も
  onRender(renderNav);
  onPatientsChanged(() => renderNav());
  startNotify();
  if (!state.meta.security.pin) go('setup', { step: 'welcome' }, { reset: true });
  // 開けてから1時間以内なら、iPhone がアプリを終わらせていても PIN・Face ID なしで開く（0.22.0〜）
  else if (stillOpen()) resumeOpen();
  else {
    // 開いたままの時間は、ここで終わり（時間が過ぎた・時計が戻されていた）。あとで時計を合わせ直しても、PIN か Face ID がいる
    if (state.meta.security.openedAt) {
      state.meta.security.openedAt = 0;
      saveMeta('security').catch(() => {});
    }
    ui.setLocked(true);
    go('lock', {}, { reset: true });
  }
  registerSW();
}

// ほかのページの中（枠）では動かさない（0.26.1〜）。上に別の絵を重ねて、だまして押させる手口を防ぐ
const framed = (() => { try { return window.top !== window.self; } catch (e) { return true; } })();
if (framed) document.getElementById('app').textContent = 'MedPilot は、ほかのページの中では開けません。';
else boot();

// 開発中の確認用（手元のサーバーで開いたときだけ）
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.__medpilot = { state, current };
