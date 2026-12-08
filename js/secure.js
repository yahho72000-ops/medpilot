// PIN と合言葉を確かめる（0.26.1〜）
// どの画面で確かめても、ここを通して同じ数え方にする。
// 数えない入口が1つでもあると、そこから何回でも試せてしまう（0.26.0 までは 設定の「合言葉を変える」
// 「Face ID の登録」「PIN の変更」が数えていなかった）。
// ・PIN：10回間違えたら全部消す（設定の中では、3回間違えたらその場でロックする → screens/lock.js の pinInApp）
// ・合言葉：5回間違えたら、保存した ID を全部消す

import { state, saveMeta, wipeAll, wipeIds } from './store.js';
import { verifyPin, openPrivate } from './crypto.js';
import { cancelEverything } from './notify.js';

export const PIN_MAX = 10;
export const PASS_MAX = 5;

// env はテスト用（保存や消去を差し替える）。ふだんは渡さない
export async function checkPin(pin, env = {}) {
  const sec = env.sec || state.meta.security;
  const save = env.save || (() => saveMeta('security'));
  const wipe = env.wipeAll || (async () => { await cancelEverything(); await wipeAll(); });
  if (await verifyPin(pin, sec.pin)) {
    if (sec.pinFails) {
      sec.pinFails = 0;
      await save();
    }
    return { ok: true, wiped: false, left: PIN_MAX };
  }
  // 先に数えて保存してから、結果を返す
  sec.pinFails = (sec.pinFails || 0) + 1;
  await save();
  if (sec.pinFails >= PIN_MAX) {
    await wipe();
    return { ok: false, wiped: true, left: 0 };
  }
  return { ok: false, wiped: false, left: PIN_MAX - sec.pinFails };
}

// 合っていれば key（ID を取り出す鍵）。違えば数えて、5回目で ID を全部消す（wiped）
export async function checkPass(pass, env = {}) {
  const sec = env.sec || state.meta.security;
  const keys = 'keys' in env ? env.keys : state.meta.idKeys;
  const save = env.save || (() => saveMeta('security'));
  const wipe = env.wipeIds || wipeIds;
  // 合言葉（鍵）がまだないときは、確かめようがないので数えない
  if (!keys) return { ok: false, key: null, wiped: false, msg: '合言葉が設定されていません' };
  let key = null;
  try {
    key = await openPrivate(keys, pass);
  } catch (e) {
    key = null;
  }
  if (key) {
    if (sec.passFails) {
      sec.passFails = 0;
      await save();
    }
    return { ok: true, key, wiped: false, msg: '' };
  }
  sec.passFails = (sec.passFails || 0) + 1;
  await save();
  if (sec.passFails >= PASS_MAX) {
    await wipe();
    return { ok: false, key: null, wiped: true, msg: `合言葉を${PASS_MAX}回間違えたため、保存した ID をすべて消しました` };
  }
  return { ok: false, key: null, wiped: false, msg: `合言葉が違います（あと ${PASS_MAX - sec.passFails} 回間違えると ID がすべて消えます）` };
}
