// はじめての設定（PIN・合言葉）、ロック画面、PIN の変更

import { esc, $ } from '../util.js';
import { state, saveMeta } from '../store.js';
import { go, back, render, getStack, setStack, current } from '../router.js';
import { hashPin, createIdKeys, weakPin, weakPass } from '../crypto.js';
import { checkPin, PIN_MAX } from '../secure.js';
import * as ui from '../ui.js';
import { scheduleMorning, flush } from '../notify.js';
import { passkeySupported, checkPasskey } from '../passkey.js';
import { isNeo } from './common.js';
import { logo } from '../icons.js';
import { maybeWhatsNew, markSeen } from '../version.js';

const PIN_LEN = 6;
let buf = '';
let firstPin = '';
let msg = '';
let busy = false;
let savedStack = null;

function keypad() {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];
  // 指が触れた瞬間に反応させる（data-down。クリックを待たない）
  return `<div class="keypad">${keys.map((k) => (k ? `<button class="key" data-down="key" data-k="${k}" aria-label="${k === '⌫' ? '1文字消す' : k}">${k}</button>` : '<span></span>')).join('')}</div>`;
}

function dots() {
  let s = '<div class="dots" aria-label="入力した桁数">';
  for (let i = 0; i < PIN_LEN; i++) s += `<span class="dot ${i < buf.length ? 'on' : ''}"></span>`;
  return s + '</div>';
}

// after：キーの下に足すもの（PIN を変えるときの「やめる」）
function pinPage(title, sub, extra = '', after = '') {
  const brand = isNeo() ? logo({ big: true }) : '<div class="brand big-brand">MedPilot</div>';
  return `<div class="pinpage">${brand}${extra}<div class="pin-title">${esc(title)}</div>${sub ? `<div class="muted small center">${esc(sub)}</div>` : ''}${dots()}<div class="err center">${esc(msg)}</div>${keypad()}${after}</div>`;
}

// ---- Face ID で開く（0.12.0〜） ----
const faceOn = () => !!(state.meta.security && state.meta.security.passkey && passkeySupported());
let autoTried = false;
let faceBusy = false; // 顔を読んでいる間も PIN は押せる（PIN の busy とは別）

async function tryFace(auto) {
  if (faceBusy || state.unlocked) return;
  faceBusy = true;
  let ok = false;
  let err = null;
  try {
    ok = await checkPasskey(state.meta.security.passkey.id);
  } catch (e) {
    err = e;
  }
  faceBusy = false;
  if (state.unlocked || current().name !== 'lock') return;
  if (ok) {
    state.meta.security.pinFails = 0;
    await saveMeta('security');
    msg = '';
    unlock();
    return;
  }
  // 自分でやめたとき・自動で出せなかったときは何も言わない
  if (auto || (err && err.name === 'NotAllowedError')) return;
  msg = 'Face ID で開けませんでした。PIN を入れてください';
  render();
}

// note：ロック画面に出すひとこと（設定の中で PIN を間違えてロックしたとき）
export function lock({ auto = true, note = '' } = {}) {
  if (!state.unlocked && getStack().length && getStack()[getStack().length - 1].name === 'lock') return;
  state.unlocked = false;
  // 開いたままの時間（0.22.0〜）は、ロックしたら終わり（「今すぐロック」のあとは、また PIN か Face ID）
  if (state.meta.security && state.meta.security.openedAt) {
    state.meta.security.openedAt = 0;
    saveMeta('security').catch(() => {});
  }
  autoTried = !auto;
  const st = getStack();
  savedStack = st.length && st[st.length - 1].name !== 'lock' && st[st.length - 1].name !== 'setup' ? st : savedStack;
  buf = '';
  msg = note;
  // 開いていた小窓と、出ていたお知らせ（「元に戻す」）を消す。ロック中は新しく出させない（0.26.1〜）
  ui.setLocked(true);
  go('lock', {}, { reset: true });
}

// fresh：PIN・Face ID で開けたとき。開けた時刻を覚えて、そこから1時間（設定）はロックしない（0.22.0〜）
function unlock({ fresh = true } = {}) {
  state.unlocked = true;
  state.lastActive = Date.now();
  ui.setLocked(false);
  if (fresh) {
    // seenAt：開いている間に最後に見た時刻（時計を戻されたかを見る。0.26.1〜）。開けたときに今の時刻から数え直す
    state.meta.security.openedAt = Date.now();
    state.meta.security.seenAt = Date.now();
    saveMeta('security').catch(() => {});
  }
  const s = savedStack;
  savedStack = null;
  setStack(s && s.length ? s : [{ name: 'menu', params: {} }]);
  // 通知：送れていなかったものを送り、朝のまとめを最新にする
  flush();
  scheduleMorning().catch(() => {});
  // 新しい版で初めて開いたときは「変わったこと」を1回だけ（0.16.0〜）
  setTimeout(() => { maybeWhatsNew().catch(() => {}); }, 300);
}

// 起動したとき、開けてから1時間以内なら PIN・Face ID なしでメニューを開く（時間は最初に開けたときから数える）
export function resumeOpen() {
  unlock({ fresh: false });
}

// ---- 設定の中で PIN を確かめる（PIN の変更・Face ID の登録。0.26.1〜） ----
// ロック画面と同じ数に数える。3回間違えたら、その場でロックする（開いたままの時間も終わる）。
// ここでは全部消すところまで行かない（開けられる人が、うっかりで全部消さないように）。続きはロック画面の決まり（合わせて10回）
export const PIN_IN_APP = 3;
// env はテスト用（保存・ロックを差し替える）。ふだんは渡さない
export async function pinInApp(pin, env = {}) {
  const sec = env.sec || state.meta.security;
  const r = await checkPin(pin, env);
  if (r.ok) return { ok: true, locked: false, msg: '' };
  if (r.wiped) return { ok: false, locked: true, msg: '' };
  const fails = sec.pinFails || 0;
  if (fails >= PIN_IN_APP) {
    (env.lock || lock)({ auto: false, note: `PIN を${PIN_IN_APP}回間違えたのでロックしました` });
    return { ok: false, locked: true, msg: '' };
  }
  return { ok: false, locked: false, msg: `PIN が違います（あと ${PIN_IN_APP - fails} 回間違えるとロックします）` };
}

// ---- ロック画面 ----
export const lockScreen = {
  render() {
    const fails = state.meta.security.pinFails || 0;
    const sub = fails ? `あと ${PIN_MAX - fails} 回間違えると、すべてのデータが消えます` : '';
    const face = faceOn() ? '<button class="btn faceid" data-act="faceUnlock">Face ID で開く</button>' : '';
    return pinPage(face ? 'または PIN を入力' : 'PIN を入力', sub, face);
  },
  // 開いたときに1回だけ、自動で顔を読む（iPhone が許さないときは、ボタンを押してもらう）
  mount() {
    if (!faceOn() || autoTried || document.visibilityState !== 'visible') return;
    autoTried = true;
    setTimeout(() => tryFace(true), 250);
  },
  actions: {
    faceUnlock() {
      return tryFace(false);
    },
    async key(ds) {
      if (busy) return;
      if (!press(ds.k)) return;
      busy = true;
      const pin = buf;
      buf = '';
      let r;
      // 数え方は secure.js の checkPin（10回間違えたら全部消す）
      try { r = await checkPin(pin); } finally { busy = false; }
      if (r.wiped) return;
      if (r.ok) {
        msg = '';
        unlock();
        return;
      }
      msg = 'PIN が違います';
      render();
    },
  },
};

// 画面全体を描き直さず、点とメッセージだけ変える（押した感じを速くする）
function updateDots() {
  const dots = document.querySelectorAll('.dots .dot');
  if (dots.length !== PIN_LEN) { render(); return; }
  dots.forEach((d, i) => d.classList.toggle('on', i < buf.length));
  const err = document.querySelector('.pinpage .err');
  if (err) err.textContent = msg;
}

// 1 文字入力。6 桁そろったら true
function press(k) {
  if (k === '⌫') buf = buf.slice(0, -1);
  else if (buf.length < PIN_LEN) buf += k;
  msg = '';
  updateDots();
  return buf.length >= PIN_LEN;
}

// ---- はじめての設定 / PIN の変更 ----
// step: welcome → pin1 → pin2 → pass → (menu)
// change: oldpin → pin1 → pin2
export const setupScreen = {
  render({ step = 'welcome', mode = 'setup' }) {
    if (step === 'welcome') {
      return `<div class="pinpage welcome"><div class="brand big-brand">MedPilot</div>
        <div class="card stack">
          <div class="bold">はじめに 2 つだけ設定します</div>
          <div>① <b>PIN（6桁）</b>：アプリを開くときに使います。10回間違えると、すべてのデータが消えます。</div>
          <div>② <b>合言葉（10文字以上）</b>：保存した患者 ID を見るときに使います。忘れると誰も ID を取り出せません。</div>
          <div class="muted small">データはこの iPhone の中だけに保存されます。</div>
        </div>
        <button class="btn" data-act="setupNext" data-to="pin1">はじめる</button></div>`;
    }
    // PIN を変えるとき（設定から）は、途中でやめられる（0.26.1〜。間違いを数えるようにしたので、出口を作る）
    const quit = mode === 'change' ? '<button class="btn3" data-act="cancelPin">やめる</button>' : '';
    if (step === 'oldpin') return pinPage('今の PIN を入力', '', '', quit);
    if (step === 'pin1') return pinPage(mode === 'change' ? '新しい PIN を入力' : 'PIN を決める（6桁）', '', '', quit);
    if (step === 'pin2') return pinPage('もう一度入力', '', '', quit);
    if (step === 'pass') {
      return `<div class="pinpage welcome"><div class="brand big-brand">MedPilot</div>
        <div class="pin-title">合言葉を決める</div>
        <div class="card stack">
          <label class="lbl" for="pass1">合言葉（10文字以上。数字だけは使えません）</label><input id="pass1" type="password" autocomplete="off" autocapitalize="off" spellcheck="false">
          <label class="lbl" for="pass2">もう一度</label><input id="pass2" type="password" autocomplete="off" autocapitalize="off" spellcheck="false">
          <div class="warn-a small">忘れると、保存した ID は誰も（作った人も）取り出せません。PIN とは別のものにしてください。</div>
          <div class="err" id="pass-err"></div>
        </div>
        <button class="btn" data-act="setupPass">設定する</button>
        <button class="btn3" data-act="skipPass">あとで設定する</button>
        ${mode === 'change' ? '' : '<div class="card stack"><div class="small">機種変更などで、前の iPhone のバックアップがあるときは、ここから戻せます（合言葉はバックアップのものになります）。</div><button class="btn2" data-act="restoreBackup">バックアップから戻す</button></div>'}</div>`;
    }
    return '';
  },
  actions: {
    setupNext(ds) {
      buf = '';
      msg = '';
      go('setup', { step: ds.to, mode: 'setup' }, { replace: true });
    },
    // PIN を変えるのをやめて、設定に戻る（PIN は変わらない）
    cancelPin() {
      if (busy || current().params.mode !== 'change') return;
      buf = '';
      firstPin = '';
      msg = '';
      back();
    },
    async key(ds) {
      if (busy) return;
      const { step, mode } = current().params;
      if (!press(ds.k)) return;
      const pin = buf;
      buf = '';
      if (step === 'oldpin') {
        busy = true;
        let r;
        // 0.26.1〜 ここでも間違いを数える（3回でロック）。前は数えていなかったので、何回でも試せた
        try { r = await pinInApp(pin); } finally { busy = false; }
        if (r.locked) return;
        if (!r.ok) { msg = r.msg; render(); return; }
        go('setup', { step: 'pin1', mode }, { replace: true });
        return;
      }
      if (step === 'pin1') {
        // 0.26.1〜 破られやすい PIN は断る（新しく決めるときだけ）
        if (weakPin(pin)) {
          msg = '同じ数字だけ・順番・くり返しの PIN は使えません';
          render();
          return;
        }
        firstPin = pin;
        go('setup', { step: 'pin2', mode }, { replace: true });
        return;
      }
      if (step === 'pin2') {
        if (pin !== firstPin) {
          firstPin = '';
          msg = '一致しませんでした。最初からやり直してください';
          go('setup', { step: 'pin1', mode }, { replace: true });
          return;
        }
        busy = true;
        state.meta.security.pin = await hashPin(pin);
        state.meta.security.pinFails = 0;
        await saveMeta('security');
        busy = false;
        firstPin = '';
        if (mode === 'change') {
          ui.toast('PIN を変えました');
          back();
          return;
        }
        state.unlocked = true;
        go('setup', { step: 'pass', mode }, { replace: true });
      }
    },
    async setupPass(ds, el) {
      const p1 = $('#pass1').value;
      const p2 = $('#pass2').value;
      const err = $('#pass-err');
      if (p1.length < 10) return void (err.textContent = '10文字以上にしてください');
      if (weakPass(p1)) return void (err.textContent = weakPass(p1));
      if (p1 !== p2) return void (err.textContent = '2回入れた合言葉が一致しません');
      el.disabled = true;
      err.textContent = '鍵を作っています（数秒かかります）…';
      try {
        state.meta.idKeys = await createIdKeys(p1);
        await saveMeta('idKeys');
      } catch (e) {
        el.disabled = false;
        err.textContent = `作れませんでした：${e.message}`;
        return;
      }
      finishSetup();
    },
    skipPass() {
      ui.toast('合言葉は設定からいつでも作れます。作るまでは ID を保存できません');
      finishSetup();
    },
  },
};

function finishSetup() {
  state.unlocked = true;
  state.lastActive = Date.now();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  markSeen().catch(() => {});
  go('menu', {}, { reset: true });
}
