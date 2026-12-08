// 設定・最初の設定・ショートカットの作り方

import { state, saveSettings, putEntry, exportData, importData, wipe, saveLearned, DEFAULT_SHORTCUT } from '../store.js';
import { periodOf, nextPeriod, allowanceFor, summarize, adjustEntry } from '../model.js';
import { esc, yen, toInt, todayYmd, md } from '../util.js';
import { toast, ask } from '../ui.js';
import { hdr } from './common.js';
import { VERSION } from '../version.js';

const paydayOptions = (sel) =>
  [...Array(28)].map((_, i) => `<option value="${i + 1}" ${sel === i + 1 ? 'selected' : ''}>毎月 ${i + 1} 日</option>`).join('') +
  `<option value="31" ${sel >= 29 ? 'selected' : ''}>毎月 月末</option>`;

const seg = (name, items, sel) =>
  `<div class="seg" role="radiogroup">${items
    .map(([v, l]) => `<button type="button" role="radio" aria-checked="${v === sel}" class="${v === sel ? 'on' : ''}" data-act="setSeg" data-name="${name}" data-v="${v}">${esc(l)}</button>`)
    .join('')}</div>`;

// ---- 最初の設定 ----

let setupForm = { carryover: 'yes' };

export function renderSetup() {
  return `
  <div class="brand-hdr"><div class="brand">おこづかい帳</div><div class="muted small">レシートを撮るだけ。サボっても取り戻せる。</div></div>
  <section class="card stack">
    <label class="field"><span class="lbl">毎月のお小遣い</span><input id="s-amount" class="amount-in" type="text" inputmode="numeric" placeholder="30000" autocomplete="off"></label>
    <label class="field"><span class="lbl">もらう日</span><select id="s-payday">${paydayOptions(25)}</select></label>
    <label class="field"><span class="lbl">今の残り（財布の現金＋電子マネーのお小遣い分）</span><input id="s-now" class="amount-in" type="text" inputmode="numeric" placeholder="わからなければ空でOK" autocomplete="off"></label>
    <div class="field"><span class="lbl">余ったお金は</span>${seg('carryover', [['yes', '次の期間に繰り越す'], ['no', '繰り越さない']], setupForm.carryover)}</div>
    <div class="err" id="s-err"></div>
    <button type="button" class="btn" data-act="finishSetup">はじめる</button>
  </section>
  <div class="hint">データはこの iPhone の中にだけ保存されます。ネットには送りません。</div>`;
}

// ---- 設定 ----

export function renderSettings() {
  const st = state.settings;
  const today = todayYmd();
  const p = periodOf(today, st.payday);
  const nowAmt = allowanceFor(st, p);
  const nextAmt = allowanceFor(st, nextPeriod(p, st.payday));
  return `
  <header class="top"><div class="app-name">設定</div></header>

  <div class="sec"><span>お小遣い</span></div>
  <section class="card stack">
    <label class="field"><span class="lbl">毎月のお小遣い</span><input id="st-amount" class="amount-in" type="text" inputmode="numeric" value="${nextAmt}" autocomplete="off"></label>
    <div class="field"><span class="lbl">変えるときは、いつから？</span>${seg('from', [['now', `今の期間から（${md(p.start)}〜）`], ['next', '次の期間から']], settingsFrom)}</div>
    ${nowAmt !== nextAmt ? `<div class="muted small">今の期間は ${yen(nowAmt)}、次の期間から ${yen(nextAmt)} です。</div>` : ''}
    <label class="field"><span class="lbl">もらう日</span><select id="st-payday">${paydayOptions(st.payday)}</select></label>
    <div class="err" id="st-err"></div>
    <button type="button" class="btn3" data-act="saveAllowance">お小遣いの設定を保存</button>
    <div class="field"><span class="lbl">余ったお金は</span>${seg('carry', [['yes', '繰り越す'], ['no', '繰り越さない']], st.carryover ? 'yes' : 'no')}</div>
  </section>

  <div class="sec"><span>レシート</span></div>
  <section class="card stack">
    <label class="field"><span class="lbl">ショートカットの名前</span><input id="st-sc" type="text" value="${esc(st.shortcutName || DEFAULT_SHORTCUT)}" maxlength="40" autocomplete="off"></label>
    <div class="grid2"><button type="button" class="btn3" data-act="saveShortcut">名前を保存</button><button type="button" class="btn3" data-act="goHelp">作り方を見る</button></div>
  </section>

  <div class="sec"><span>見た目</span></div>
  ${seg('theme', [['dark', '黒'], ['light', '白'], ['auto', 'iPhone に合わせる']], st.theme || 'dark')}

  <div class="sec"><span>バックアップ</span></div>
  <section class="card stack">
    <div class="muted small">データはこの iPhone の中だけにあります。機種変更や、もしものときのために、ときどき書き出して「ファイル」アプリに保存しておくと安心です。${st.lastBackup ? `<br>前回：${esc(st.lastBackup)}` : ''}</div>
    <div class="grid2"><button type="button" class="btn3" data-act="exportBackup">書き出す</button><button type="button" class="btn3" data-act="importBackup">読み込む</button></div>
    <input id="st-file" type="file" accept="application/json,.json" class="hidden">
  </section>

  <div class="sec"><span>データ</span></div>
  <section class="card stack">
    <button type="button" class="btn2" data-act="forgetLearned">覚えたカテゴリを忘れる</button>
    <button type="button" class="danger" data-act="wipeAll">すべてのデータを消す</button>
  </section>
  <div class="center muted tiny">おこづかい帳 ${esc(VERSION)}</div>`;
}

let settingsFrom = 'now';

// ---- ショートカットの作り方 ----

export function renderHelp() {
  const name = state.settings?.shortcutName || DEFAULT_SHORTCUT;
  return `
  ${hdr('レシートの撮り方', 'back')}
  <section class="card stack">
    <div class="card-h"><span>はじめに1回だけ：ショートカットを作る</span></div>
    <div class="muted small">iPhone の中で文字を読み取ります。お金はかからず、ネットにも送りません。</div>
    <ol class="steps">
      <li>「ショートカット」アプリを開いて、右上の <b>＋</b></li>
      <li>「アクションを追加」で <b>写真を撮る</b> を検索して追加</li>
      <li>続けて <b>画像からテキストを抽出</b> を追加</li>
      <li>続けて <b>クリップボードにコピー</b> を追加</li>
      <li>上の名前を <b>${esc(name)}</b> にして「完了」</li>
    </ol>
    <div class="muted small">名前が違うと、このアプリから呼び出せません（名前は設定で変えられます）。</div>
  </section>
  <section class="card stack">
    <div class="card-h"><span>毎回の流れ</span></div>
    <ol class="steps">
      <li>このアプリの <b>レシート</b> を押す → カメラが開く</li>
      <li>レシートを撮る（文字がまっすぐ、全体が入るように）</li>
      <li>このアプリに戻って <b>読み取った文字を貼り付ける</b> → 「ペースト」</li>
      <li>品目とカテゴリを確かめて <b>保存</b></li>
    </ol>
    <div class="muted small">読み間違いやカテゴリを直すと、次からは同じ品目・同じ店でそのカテゴリを使います。</div>
  </section>
  <section class="card stack">
    <div class="card-h"><span>もっと楽にする（お好みで）</span></div>
    <ul class="steps">
      <li><b>背面タップ</b>：設定 → アクセシビリティ → タッチ → 背面タップ → ダブルタップ → 「${esc(name)}」。iPhone の背中を2回たたくだけで撮影できます。</li>
      <li><b>前に撮った写真</b>：写真アプリでレシートの写真を開き、右下の文字認識ボタン → 文字を長押し → すべてを選択 → コピー。このアプリで「コピーした文字を貼り付ける」。</li>
      <li><b>レシートがないとき</b>：「手で入れる」で金額だけ。メモに品名を書くと、カテゴリを覚えます。</li>
    </ul>
  </section>
  <section class="card stack">
    <div class="card-h"><span>数日サボったら</span></div>
    <div class="muted small">たまったレシートを1枚ずつ撮ればOK（日付はレシートから読みます）。レシートを捨ててしまったら、「記録する」→「残高を合わせる」で今の手持ちを入れれば、差を「不明」として記録して元どおりになります。</div>
  </section>`;
}

// ---- 動き ----

const v = (id) => document.getElementById(id)?.value ?? '';
const err = (id, msg) => {
  const el = document.getElementById(id);
  if (el) el.textContent = msg;
};

export const settingsActions = {
  go: () => {},
  rerender: () => {},
  applyTheme: () => {},

  setSeg(ds) {
    if (ds.name === 'carryover') setupForm.carryover = ds.v;
    else if (ds.name === 'from') settingsFrom = ds.v;
    else if (ds.name === 'carry') {
      state.settings.carryover = ds.v === 'yes';
      saveSettings();
      toast(ds.v === 'yes' ? '余りを繰り越します' : '余りは繰り越しません');
    } else if (ds.name === 'theme') {
      state.settings.theme = ds.v;
      saveSettings();
      settingsActions.applyTheme();
    }
    // 押したボタンだけ印を付けかえる（入力中の値を消さないように）
    const group = document.querySelector(`[data-name="${ds.name}"]`)?.parentElement;
    group?.querySelectorAll('button').forEach((b) => {
      const on = b.dataset.v === ds.v;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', on);
    });
  },

  async finishSetup() {
    const amount = toInt(v('s-amount'));
    if (!Number.isInteger(amount) || amount <= 0) return err('s-err', '毎月のお小遣いを入れてください');
    const payday = parseInt(v('s-payday'), 10);
    const nowRaw = v('s-now').trim();
    const now = nowRaw ? toInt(nowRaw) : null;
    if (nowRaw && (!Number.isInteger(now) || now < 0)) return err('s-err', '今の残りは数字で入れてください（わからなければ空でOK）');
    const today = todayYmd();
    const p = periodOf(today, payday);
    state.settings = {
      payday,
      carryover: setupForm.carryover === 'yes',
      startDate: today,
      allowanceHistory: [{ from: p.start, amount }],
      shortcutName: DEFAULT_SHORTCUT,
      theme: 'dark',
    };
    await saveSettings();
    if (now != null) {
      const s = summarize(state.entries, state.settings, p, today);
      const e = adjustEntry(s.remaining, now, p.start, now < s.remaining ? 'はじめる前に使った分' : 'はじめの残高合わせ', 'start');
      if (e) await putEntry(e);
    }
    settingsActions.go('home');
    toast('はじめましょう。まずはレシートを1枚どうぞ');
  },

  async saveAllowance() {
    const st = state.settings;
    const amount = toInt(v('st-amount'));
    if (!Number.isInteger(amount) || amount <= 0) return err('st-err', '金額を入れてください');
    const payday = parseInt(v('st-payday'), 10);
    const today = todayYmd();
    if (payday !== st.payday) {
      const ok = await ask('もらう日を変えますか？', { body: '期間の区切りが変わるので、これまでの期間の集計も新しい区切りで計算し直します。', yes: '変える' });
      if (!ok) return;
      st.payday = payday;
    }
    const p = periodOf(today, st.payday);
    const from = settingsFrom === 'next' ? nextPeriod(p, st.payday).start : p.start;
    const hist = (st.allowanceHistory || []).filter((h) => h.from < from);
    hist.push({ from, amount });
    if (!hist.some((h) => h.from <= p.start)) hist.unshift({ from: p.start, amount: allowanceFor(st, p) || amount });
    st.allowanceHistory = hist;
    await saveSettings();
    settingsActions.rerender();
    toast('保存しました');
  },

  async saveShortcut() {
    const name = v('st-sc').trim();
    if (!name) return;
    state.settings.shortcutName = name;
    await saveSettings();
    toast('保存しました');
  },

  async exportBackup() {
    const data = exportData();
    const name = `okozukai-${todayYmd()}.json`;
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const file = new File([blob], name, { type: 'application/json' });
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: 'おこづかい帳のバックアップ' });
      else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      }
    } catch (e) {
      if (e?.name === 'AbortError') return;
      toast('書き出せませんでした');
      return;
    }
    state.settings.lastBackup = new Date().toLocaleDateString('ja-JP');
    await saveSettings();
    settingsActions.rerender();
  },

  importBackup() {
    const inp = document.getElementById('st-file');
    inp.value = '';
    inp.onchange = async () => {
      const f = inp.files?.[0];
      inp.value = '';
      if (!f) return;
      let data;
      try {
        data = JSON.parse(await f.text());
      } catch {
        toast('ファイルが読めませんでした');
        return;
      }
      const ok = await ask('バックアップを読み込みますか？', { body: `今のデータは消えて、バックアップの中身（記録 ${Array.isArray(data?.entries) ? data.entries.length : '?'} 件）に入れ替わります。`, yes: '読み込む', danger: true });
      if (!ok) return;
      try {
        await importData(data);
      } catch (e) {
        toast(e.message || '読み込めませんでした');
        return;
      }
      settingsActions.applyTheme();
      settingsActions.go('home');
      toast('読み込みました');
    };
    inp.click();
  },

  async forgetLearned() {
    const ok = await ask('覚えたカテゴリを忘れますか？', { body: '品目や店ごとに覚えたカテゴリが消えて、最初の当て方に戻ります。記録は消えません。', yes: '忘れる' });
    if (!ok) return;
    state.learned = {};
    await saveLearned();
    toast('忘れました');
  },

  async wipeAll() {
    const ok = await ask('すべてのデータを消しますか？', { body: '記録・設定・覚えたカテゴリがすべて消えます。元に戻せません。', yes: 'すべて消す', danger: true });
    if (!ok) return;
    await wipe();
    setupForm = { carryover: 'yes' };
    settingsActions.go('setup');
  },
};
