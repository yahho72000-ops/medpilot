// 設定・ひな形の編集・検査項目

import { esc, uuid, $ } from '../util.js';
import { state, saveMeta, setDemo, clearDemo, wipeAll, lockMinutes, LOCK_CHOICES, stayMinutes, stayText, STAY_CHOICES } from '../store.js';
import * as M from '../model.js';
import { go, render, current } from '../router.js';
import { header, sec, isNeo } from './common.js';
import { icon } from '../icons.js';
import { TEMPLATES } from './summary.js';
import { changePass, createIdKeys, verifyPin } from '../crypto.js';
import { platformAvailable, createPasskey, randomB64u } from '../passkey.js';
import { seedDemo } from '../demo.js';
import * as ui from '../ui.js';
import * as N from '../notify.js';
import * as K from '../meds.js';
import * as F from '../nutrition.js';
import { backupDays } from '../backup.js';
import { TASK_NAME_NOTE } from '../actions.js';

export { APP_VERSION } from '../version.js';
import { APP_VERSION, WHATS_NEW, showNotes } from '../version.js';

const seg = (act, cur, opts, key = '') =>
  `<div class="seg">${opts.map(([v, l]) => `<button class="${v === cur ? 'on' : ''}" data-act="${act}" data-v="${v}"${key ? ` data-k="${key}"` : ''}>${l}</button>`).join('')}</div>`;

// デザインの見本（小さな画面）。見本の色はテーマに関係なく、そのデザインの黒の色
const PREVIEW = {
  crimson: { bg: '#0B0B0D', card: '#1C1D21', tab: '#30262B', acc: '#EF535D', tx: '#F1F5F9' },
  navy: { bg: '#0B111B', card: '#172334', tab: '#24364C', acc: '#60A5FA', tx: '#F1F5F9' },
  classic: { bg: '#0f0f10', card: '#1c1c1e', tab: '#1c1c1e', acc: '#e5484d', tx: '#f2f2f2' },
};
function designPreviews(cur) {
  const now = DESIGNS[cur] ? cur : 'crimson';
  return `<div class="dprevs">${Object.entries(PREVIEW).map(([k, c]) => `<button class="dprev ${k === now ? 'on' : ''}" data-act="setDesign" data-v="${k}" style="--pbg:${c.bg};--pcard:${c.card};--ptab:${c.tab};--pacc:${c.acc};--ptx:${c.tx}">
      <span class="dprev-scr"><span class="dprev-logo">MedPilot${k === 'classic' ? '' : '<i></i>'}</span>${k === 'classic' ? '' : '<span class="dprev-dash"><span></span><span class="dprev-ring"></span></span>'}<span class="dprev-tabs"><i></i><i></i><i></i></span><span class="dprev-card"></span><span class="dprev-card"></span></span>
      <span class="dprev-name">${k === 'classic' ? 'クラシック' : esc(DESIGNS[k])}</span>
    </button>`).join('')}</div>`;
}

// 見た目（0.13.0〜）：デザイン（Crimson Black／Clinical Navy／クラシック）× 背景（黒・白・自動）
export const DESIGNS = { crimson: 'Crimson Black', navy: 'Clinical Navy', classic: 'クラシック（前の見た目）' };
const BAR_COLOR = {
  crimson: { dark: '#0B0B0D', light: '#F4F4F6' },
  navy: { dark: '#0B111B', light: '#F2F5F9' },
  classic: { dark: '#0f0f10', light: '#f5f5f7' },
};
export function applyLook() {
  const s = state.meta.settings;
  const html = document.documentElement;
  const design = DESIGNS[s.design] ? s.design : 'crimson';
  html.dataset.theme = s.theme || 'dark';
  html.dataset.font = s.font || 'm';
  html.dataset.design = design;
  html.classList.toggle('neo', design !== 'classic');
  html.classList.toggle('mono-menu', s.menuColor === 'mono');
  html.classList.toggle('no-sbar', s.statusBar === false);
  const dark = s.theme === 'dark' || (s.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', BAR_COLOR[design][dark ? 'dark' : 'light']);
}

export const settingsScreen = {
  render() {
    const s = state.meta.settings;
    const neo = isNeo();
    // 行：新しい見た目では、左に色つきの四角のアイコン（iPhone の設定アプリのように）
    const row = (act, label, right = '›', data = '', ic = null) => (neo && ic
      ? `<button class="kv btnrow srow" data-act="${act}" ${data}><span class="srow-l"><span class="rowic" style="--ic:${ic[1]}">${icon(ic[0])}</span><span>${label}</span></span><span class="muted">${right}</span></button>`
      : `<button class="kv btnrow" data-act="${act}" ${data}><span>${label}</span><span class="muted">${right}</span></button>`);
    const C = { gray: '#8E8E93', green: '#30B35A', orange: '#F09A1A', red: '#E5484D', teal: '#1FA8BF', indigo: '#5E5CE6', blue: '#2F7FE0', purple: '#A15FE0', mint: '#0FA3B1', brown: '#A2845E' };
    // 設定の見出しはアイコンなし（行にアイコンがあるので）
    const sec0 = (t) => `<div class="sec"><span>${esc(t)}</span></div>`;
    const parts = {
      look: `${sec0('表示')}`,
      security: `${sec0('セキュリティ')}
      <div class="card kvlist">
        ${row('changePin', 'PIN を変える', '›', '', ['lock', C.gray])}
        ${row('faceIdSetting', 'Face ID で開く', state.meta.security.passkey ? 'オン ›' : 'オフ ›', '', ['face', C.green])}
        ${row('changePassphrase', state.meta.idKeys ? '合言葉を変える' : '合言葉を設定する', '›', '', ['key', C.orange])}
        ${row('stayOpen', '開けたあと開いたまま', `${stayText(stayMinutes())} ›`, '', ['face', C.purple])}
        ${row('lockTime', '自動ロック', `${lockMinutes()}分 ›`, '', ['history', C.indigo])}
        ${row('lockNow', '今すぐロック', '›', '', ['lock', C.blue])}
      </div>`,
      backup: `${sec0('バックアップ')}
      <div class="card stack">
        ${neo ? `<div class="srow-l"><span class="rowic" style="--ic:${C.teal}">${icon('backup')}</span><span>${backupDays() === null ? '<span class="warn-a">まだバックアップしていません</span>' : `最後のバックアップ：${backupDays() === 0 ? '今日' : `${backupDays()}日前`}`}</span></div>` : ''}
        <div class="muted small">データはこの iPhone の中だけにあります。合言葉で暗号化したファイルに書き出して、「ファイル」→「この iPhone 内」に保存しておくと、アイコンを消してしまったときや機種変更のときに戻せます。</div>
        ${neo ? '' : `<div>${backupDays() === null ? '<span class="warn-a">まだバックアップしていません</span>' : `最後のバックアップ：${backupDays() === 0 ? '今日' : `${backupDays()}日前`}`}</div>`}
        <button class="btn" data-act="exportBackup">バックアップを書き出す</button>
        <button class="btn3" data-act="restoreBackup">バックアップから戻す</button>
        <div class="muted tiny">戻すと、今のデータは全部置き換わります。戻すには、バックアップを作ったときの合言葉が必要です。</div>
      </div>`,
      notify: `${sec0('通知')}
      <div class="card kvlist">
        ${row('goNotify', '通知（ntfy）', s.notify.topic ? (s.notify.on ? 'オン ›' : 'オフ ›') : '未設定 ›', '', ['bell', C.red])}
      </div>`,
      meds: `${sec0(neo ? '薬・栄養' : '薬')}
      <div class="card kvlist">${row('goFavMeds', 'よく使う薬（種類・組成・単位）', '›', '', ['pill', C.teal])}${row('goNutri', '栄養（商品・食事の形態・治療食）', '›', '', ['meal', C.orange])}</div>`,
      tpl: `${sec0(neo ? 'ひな形・TODO のセット' : 'ひな形')}
      <div class="card kvlist">${Object.entries(M.TEMPLATE_NAMES).map(([k, l]) => row('editTpl', l, '›', `data-k="${k}"`, ['clipboard', C.indigo])).join('')}${row('goTaskSets', 'TODO のセット（救急外来・入院）', `${(state.meta.taskSets || []).length}個 ›`, '', ['todo', C.mint])}</div>`,
      labs: `${sec0('検査値')}
      <div class="card kvlist">
        ${row('goLabItems', '検査項目（略称・単位・カルテでの名前）', '›', '', ['flask', C.blue])}
      </div>`,
      ai: `${sec0('病院の AI のテンプレート')}
      <div class="card kvlist">
        <div class="muted small">病院の AI に一度登録して使います。中に患者さんの情報は入っていません。よく使う薬・栄養・検査項目を変えたら、登録し直すと確実です。</div>
        ${Object.entries(TEMPLATES).map(([k, t]) => row('showTemplate', `${t.title}（${t.tag}）`, '›', `data-k="${k}"`, ['note', C.purple])).join('')}
      </div>`,
      demo: `${sec0('デモモード')}
      <div class="card stack">
        <div class="muted small">架空の患者で操作を試せます。本物のデータとは完全に分かれています。</div>
        ${seg('setDemoMode', s.demo ? 'on' : 'off', [['off', 'オフ'], ['on', 'オン']])}
        ${s.demo ? '<button class="btn3" data-act="resetDemo">デモの患者を作り直す</button>' : ''}
      </div>`,
      data: `${sec0('データ')}
      <div class="card stack">
        <div class="muted small">データはこの iPhone の中だけに保存されています。ホーム画面のアイコンを削除するとデータも消えます。</div>
        <button class="danger" data-act="wipeEverything">すべてのデータを消す</button>
      </div>`,
    };
    // 新しい見た目では、よく使うもの（通知・バックアップ）を上に
    const order = neo ? ['notify', 'backup', 'security', 'meds', 'tpl', 'labs', 'ai', 'demo', 'data'] : ['security', 'backup', 'notify', 'meds', 'tpl', 'labs', 'ai', 'demo', 'data'];
    return `${header('設定', 'メニュー')}
      ${parts.look}
      <div class="card stack">
        <div class="lbl">デザイン</div>${designPreviews(s.design)}
        <div class="lbl">背景</div>${seg('setTheme', s.theme, [['dark', '黒'], ['light', '白'], ['auto', '自動']])}
        <div class="lbl">文字の大きさ</div>${seg('setFont', s.font, [['s', '小'], ['m', '中'], ['l', '大']])}
        ${s.design === 'classic' ? '<div class="muted small">下の細かい設定は、Crimson Black と Clinical Navy のときに使えます。</div>' : `
        <div class="lbl">患者カード（入院患者の一覧）</div>${seg('setLook', s.cardStyle || 'std', [['std', '標準'], ['compact', 'コンパクト'], ['detail', '詳細']], 'cardStyle')}
        <div class="muted tiny">${esc({ std: '標準：ベッド・あだ名・年代・病名・CODE と、残りの印', compact: 'コンパクト：2行。たくさんの人を一度に見る', detail: '詳細：標準に、今日の TODO の進み具合のバーと結果待ち・回診を足す' }[s.cardStyle || 'std'])}</div>
        <div class="lbl">ホームのメニュー</div>${seg('setLook', s.menuColor || 'color', [['color', 'カラー（色分け）'], ['mono', 'モノクロ（テーマの色）']], 'menuColor')}
        <div class="lbl">ホームの円形グラフ（今日の TODO）</div>${seg('setLook', s.ring === false ? 'off' : 'on', [['on', '出す'], ['off', '出さない']], 'ring')}
        <div class="lbl">患者カードの左の色の帯</div>${seg('setLook', s.statusBar === false ? 'off' : 'on', [['on', '出す'], ['off', '出さない']], 'statusBar')}
        <div class="muted tiny">色の帯：赤＝期限切れ・警告 ／ 青＝やることあり ／ 黄＝結果待ちだけ ／ 緑＝今日の分が完了 ／ 灰＝なし</div>`}
      </div>
      ${order.map((k) => parts[k]).join('')}
      <button class="linkish muted small center wn-open" data-act="showWhatsNew">MedPilot ${APP_VERSION}　変わったこと ›</button>`;
  },
  actions: {
    async setTheme(ds) { state.meta.settings.theme = ds.v; await saveMeta('settings'); applyLook(); render(); },
    async setFont(ds) { state.meta.settings.font = ds.v; await saveMeta('settings'); applyLook(); render(); },
    async setDesign(ds) { if (!DESIGNS[ds.v]) return; state.meta.settings.design = ds.v; await saveMeta('settings'); applyLook(); render(); },
    // 患者カード・メニューの色・円形グラフ・色の帯（data-k が設定の名前）
    async setLook(ds) {
      const s = state.meta.settings;
      if (ds.k === 'cardStyle') s.cardStyle = ds.v;
      else if (ds.k === 'menuColor') s.menuColor = ds.v;
      else if (ds.k === 'ring') s.ring = ds.v === 'on';
      else if (ds.k === 'statusBar') s.statusBar = ds.v === 'on';
      else return;
      await saveMeta('settings');
      applyLook();
      render();
    },
    changePin() { go('setup', { step: 'oldpin', mode: 'change' }); },
    // いちばん下の版の行：変わったこと（新しい2つ）をもう一度見る（0.16.0〜）
    showWhatsNew() { showNotes(WHATS_NEW.slice(0, 2), '変わったこと'); },
    // 開けたあと開いたままにする時間（0.22.0〜・はじめは1時間）
    async stayOpen() {
      const cur = stayMinutes();
      const v = await ui.choose('開けたあと開いたまま', 'Face ID か PIN で開けてから、この時間は PIN も Face ID もいりません（アプリを閉じても、iPhone の画面を消しても）。<br>そのあとは「自動ロック」の時間さわらないとロックします。「今すぐロック」でいつでもロックできます。', STAY_CHOICES.slice().reverse().map((n) => ({ v: String(n), label: stayText(n), tone: n === cur ? 'btn' : 'btn2' })));
      if (v === null || v === undefined || v === '') return;
      state.meta.settings.stayMin = Number(v);
      await saveMeta('settings');
      render();
      ui.toast(`開けたあと開いたまま：${stayText(Number(v))}`);
    },
    // 自動ロックまでの時間（0.15.0〜）
    async lockTime() {
      const cur = lockMinutes();
      const v = await ui.choose('自動ロック', 'さわらないまま、この時間がたつとロックします。短いほど安全です。', LOCK_CHOICES.map((n) => ({ v: String(n), label: `${n}分`, tone: n === cur ? 'btn' : 'btn2' })));
      if (!v) return;
      state.meta.settings.lockMin = Number(v);
      await saveMeta('settings');
      render();
      ui.toast(`自動ロック：${v}分`);
    },
    // ---- Face ID で開く（0.12.0〜） ----
    async faceIdSetting() {
      const sec = state.meta.security;
      if (sec.passkey) {
        const v = await ui.choose('Face ID で開くのをやめますか？', 'PIN だけで開くようになります。iPhone の「パスワード」アプリに MedPilot の鍵が残りますが、消しても消さなくても大丈夫です。', [{ v: 'off', label: 'やめる', tone: 'danger' }]);
        if (v !== 'off') return;
        sec.passkey = null;
        await saveMeta('security');
        render();
        return ui.toast('Face ID で開くのをやめました');
      }
      if (!(await platformAvailable())) {
        return ui.choose('Face ID が使えません', 'この画面（ブラウザ）からは Face ID を使えませんでした。iPhone の 設定 →「Face ID とパスコード」で Face ID がオンになっているか確かめてください。', []);
      }
      const go1 = await ui.choose('Face ID で開くようにしますか？', `<div class="stack small">
          <div>・顔で開けないときは、<b>iPhone のパスコードでも開けます</b>（iPhone の決まりで止められません）。iPhone のパスコードを知っている人は MedPilot も開けます。</div>
          <div>・PIN もそのまま使えます。PIN を10回間違えたら全部消えるのも今のままです（顔の失敗は数えません）。</div>
          <div>・顔で開くための鍵（パスキー）が iPhone の「パスワード」に入ります。iCloud キーチェーンを使っていると iCloud にも入りますが、名前は「MedPilot」だけで、患者の情報は入りません。</div>
        </div>`, [{ v: 'go', label: '次へ（PIN を入れる）', tone: 'btn' }]);
      if (go1 !== 'go') return;
      const pin = await ui.custom(`<div class="sheet-title">今の PIN を入れてください</div>
        <input id="fid-pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" aria-label="PIN">
        <div class="err" id="fid-err"></div>
        <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="fidPinOk">次へ</button></div>`);
      if (!pin) return;
      if (!(await verifyPin(pin, sec.pin))) return ui.toast('PIN が違います');
      sec.passkeyUser = sec.passkeyUser || randomB64u(16);
      await saveMeta('security');
      // iPhone は「押した直後」でないと Face ID の画面を出さないので、もう1回押してもらう
      const r = await ui.custom(`<div class="sheet-title">Face ID を登録する</div>
        <div class="muted small">下のボタンを押すと、iPhone の画面が出ます。「続ける」を押して、顔を読ませてください。</div>
        <div class="err" id="fid-err"></div>
        <button class="btn" data-act="fidCreate">Face ID を登録する</button>
        <button class="btn3" data-act="sheetCancel">やめる</button>`);
      if (!r || !r.id) return;
      sec.passkey = { id: r.id, at: Date.now() };
      await saveMeta('security');
      render();
      ui.toast('Face ID で開けるようにしました。「今すぐロック」で試せます');
    },
    fidPinOk() {
      const v = ($('#fid-pin') || {}).value || '';
      if (!/^\d{6}$/.test(v)) { $('#fid-err').textContent = '6桁の数字を入れてください'; return; }
      ui.resolveSheet(v);
    },
    fidCreate(ds, el) {
      if (el) el.disabled = true;
      return createPasskey(state.meta.security.passkeyUser)
        .then((id) => ui.resolveSheet({ id }))
        .catch((e) => {
          if (el) el.disabled = false;
          const err = $('#fid-err');
          if (err) err.textContent = e && e.name === 'NotAllowedError' ? '登録しませんでした（やめた・時間切れ）。もう一度押せます。' : `登録できませんでした：${(e && e.message) || e}`;
        });
    },
    async changePassphrase() {
      const has = !!state.meta.idKeys;
      const r = await ui.custom(`<div class="sheet-title">${has ? '合言葉を変える' : '合言葉を設定する'}</div>
        ${has ? '<label class="lbl" for="pp-old">今の合言葉</label><input id="pp-old" type="password" autocomplete="off">' : ''}
        <label class="lbl" for="pp-new">新しい合言葉（10文字以上）</label><input id="pp-new" type="password" autocomplete="off">
        <label class="lbl" for="pp-new2">もう一度</label><input id="pp-new2" type="password" autocomplete="off">
        <div class="warn-a small">忘れると、保存した ID は誰も取り出せなくなります。</div>
        <div class="err" id="pp-err"></div>
        <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="passOk">決定</button></div>`);
      if (r) ui.toast(has ? '合言葉を変えました' : '合言葉を設定しました');
    },
    async passOk() {
      const err = $('#pp-err');
      const nw = $('#pp-new').value;
      if (nw.length < 10) return void (err.textContent = '10文字以上にしてください');
      if (nw !== $('#pp-new2').value) return void (err.textContent = '2回入れた合言葉が一致しません');
      err.textContent = '処理しています…';
      try {
        if (state.meta.idKeys) {
          state.meta.idKeys = await changePass(state.meta.idKeys, $('#pp-old').value, nw);
        } else {
          state.meta.idKeys = await createIdKeys(nw);
        }
      } catch (e) {
        err.textContent = '今の合言葉が違います';
        return;
      }
      await saveMeta('idKeys');
      ui.resolveSheet(true);
    },
    editTpl(ds) { go('tplEdit', { k: ds.k }); },
    goTaskSets() { go('taskSets'); },
    goLabItems() { go('labItems'); },
    goNotify() { go('notifySettings'); },
    goFavMeds() { go('favMeds'); },
    goNutri() { go('nutriSettings'); },
    async setDemoMode(ds) {
      const on = ds.v === 'on';
      if (on === !!state.meta.settings.demo) return;
      await setDemo(on);
      if (on && !state.patients.length) await seedDemo();
      ui.toast(on ? 'デモモードにしました（架空の患者）' : 'デモモードを終えました');
      go('menu', {}, { reset: true });
    },
    async resetDemo() {
      const ok = await ui.choose('デモの患者を作り直しますか？', 'デモで入れた内容は消えます。', [{ v: 'yes', label: '作り直す', tone: 'btn' }]);
      if (ok !== 'yes') return;
      await clearDemo();
      await seedDemo();
      ui.toast('作り直しました');
      render();
    },
    async wipeEverything() {
      const t = await ui.promptText({ title: 'すべてのデータを消す', label: '確認のため「削除」と入力してください。元に戻せません。' });
      if (t !== '削除') return;
      await N.cancelEverything();
      await wipeAll();
    },
  },
};

// ---- ひな形の編集 ----
export const tplEditScreen = {
  render({ k }) {
    const list = state.meta.templates[k] || [];
    const isEr = k === 'er';
    const rows = list
      .map((x, i) => {
        const label = isEr ? x.label : x;
        const steps = isEr
          ? `<div class="seg mini-seg">${[2, 3].map((n) => `<button class="${x.steps === n ? 'on' : ''}" data-act="tplSteps" data-i="${i}" data-n="${n}">${n}段階</button>`).join('')}</div>`
          : '';
        return `<div class="tpl-row"><span class="tpl-label">${esc(label)}</span>${steps}
          <button class="mini" data-act="tplUp" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="上へ">▲</button>
          <button class="mini" data-act="tplRename" data-i="${i}">名前</button>
          <button class="mini danger-tx" data-act="tplDel" data-i="${i}">削除</button></div>`;
      })
      .join('');
    return `${header(M.TEMPLATE_NAMES[k], '設定')}
      <div class="muted small">ここで変えた内容は、これから追加する患者に使われます。</div>
      <div class="card tpl-list">${rows || '<div class="muted small">項目がありません</div>'}</div>
      <button class="btn2" data-act="tplAdd">＋ 項目を追加</button>
      <button class="btn3" data-act="tplReset">最初の状態に戻す</button>`;
  },
  actions: {
    async tplSteps(ds) { const k = cur(); state.meta.templates[k][ds.i].steps = Number(ds.n); await saveTpl(); },
    async tplUp(ds) {
      const a = state.meta.templates[cur()];
      const i = Number(ds.i);
      [a[i - 1], a[i]] = [a[i], a[i - 1]];
      await saveTpl();
    },
    async tplRename(ds) {
      const k = cur();
      const a = state.meta.templates[k];
      const i = Number(ds.i);
      const old = k === 'er' ? a[i].label : a[i];
      const t = await ui.promptText({ title: '名前を変える', value: old });
      if (!t) return;
      if (k === 'er') a[i].label = t; else a[i] = t;
      await saveTpl();
    },
    async tplDel(ds) {
      const a = state.meta.templates[cur()];
      a.splice(Number(ds.i), 1);
      await saveTpl();
    },
    async tplAdd() {
      const k = cur();
      const t = await ui.promptText({ title: '項目を追加', placeholder: '例：尿検査' });
      if (!t) return;
      if (k === 'er') state.meta.templates.er.push({ label: t, kind: 'free', steps: 3 });
      else state.meta.templates[k].push(t);
      await saveTpl();
    },
    async tplReset() {
      const k = cur();
      const ok = await ui.choose('最初の状態に戻しますか？', '', [{ v: 'yes', label: '戻す', tone: 'btn' }]);
      if (ok !== 'yes') return;
      state.meta.templates[k] = JSON.parse(JSON.stringify(M.DEFAULT_TEMPLATES[k]));
      await saveTpl();
    },
  },
};

const cur = () => current().params.k;
async function saveTpl() { await saveMeta('templates'); render(); }

// ---- TODO のセット（0.11.0〜。入院患者のタスクを何個かまとめて足す） ----
const SET_OFFSETS = [0, 1, 2, 3, 4, 5, 6, 7, 10, 14];
const sets = () => state.meta.taskSets || (state.meta.taskSets = []);
const setOf = (id) => sets().find((x) => x.id === id);
async function saveSets() { await saveMeta('taskSets'); render(); }
async function askOffset(label, cur = 0) {
  const v = await ui.choose(`${label}：いつ？`, '「その日」＝セットを使った日（今日、またはカレンダーで選んだ日）', SET_OFFSETS.map((n) => ({ v: String(n), label: M.OFFSET_TEXT(n), tone: n === cur ? 'btn' : 'btn2' })));
  return v === null ? null : Number(v);
}

// 0.17.0〜 救急外来のセット（中身は全部「その日」）と入院患者のセットに分ける
const SET_WHERE = { er: '救急外来', in: '入院患者' };
export const taskSetsScreen = {
  render() {
    const list = sets();
    const card = (x, first) => `<div class="card set-card">
        <div class="row-between"><b>${esc(x.name)}</b><span class="nowrap">
          <button class="mini" data-act="setUp" data-id="${esc(x.id)}" ${first ? 'disabled' : ''} aria-label="上へ">▲</button>
          <button class="mini" data-act="setEdit" data-id="${esc(x.id)}">直す</button>
          <button class="mini danger-tx" data-act="setDel" data-id="${esc(x.id)}">削除</button></span></div>
        <div class="muted small">${esc(M.setWhere(x) === 'er' ? x.items.map((it) => it.label).join('・') || '中身がありません' : M.setSummary(x) || '中身がありません')}</div>
      </div>`;
    const part = (w, note) => {
      const own = M.setsFor(list, w);
      return `${sec(`${SET_WHERE[w]}のセット`)}
        <div class="muted small">${note}</div>
        ${own.map((x, i) => card(x, i === 0)).join('') || '<div class="card"><div class="muted small">まだありません</div></div>'}
        <button class="btn2" data-act="setNew" data-w="${w}">＋ ${SET_WHERE[w]}のセットを作る</button>`;
    };
    return `${header('TODO のセット', '設定')}
      <div class="muted small">何個かのタスクを、ボタン1つで足せます。1行で入れるでも、セットの名前を書けば入ります（「3番 胸痛」「ジロー 入院2日目」。「（見本）」は書かなくても）。</div>
      ${part('er', 'タスクを足す画面とすぐ登録の色の付いたボタン・まとめてTODO で使えます。中身は全部その日に入ります。「（見本）」は見本なので、名前も中身も自由に直してください。')}
      ${part('in', 'タスクを足す画面の色の付いたボタン・まとめてTODO で使えます。患者ページの「今のタスクをセットにする」からも作れます。')}`;
  },
  actions: {
    setEdit(ds) { go('taskSetEdit', { id: ds.id }); },
    // 同じ場所（救急外来・入院）のセットの中で、1つ上と入れ替える
    async setUp(ds) {
      const a = sets();
      const i = a.findIndex((x) => x.id === ds.id);
      if (i < 0) return;
      const w = M.setWhere(a[i]);
      let j = i - 1;
      while (j >= 0 && M.setWhere(a[j]) !== w) j--;
      if (j < 0) return;
      [a[j], a[i]] = [a[i], a[j]];
      await saveSets();
    },
    async setDel(ds) {
      const x = setOf(ds.id);
      if (!x) return;
      const ok = await ui.choose(`セット「${x.name}」を削除しますか？`, '患者に足したタスクは消えません。', [{ v: 'yes', label: '削除する', tone: 'danger' }]);
      if (ok !== 'yes') return;
      const before = sets().slice();
      state.meta.taskSets = sets().filter((s) => s !== x);
      await saveSets();
      ui.toast('削除しました', async () => { state.meta.taskSets = before; await saveSets(); });
    },
    async setNew(ds) {
      const where = ds.w === 'er' ? 'er' : 'in';
      const name = await ui.promptText({ title: `${SET_WHERE[where]}のセットを作る`, label: 'セットの名前', placeholder: where === 'er' ? '例：胸痛、腹痛' : '例：入院2日目、術後' });
      if (!name) return;
      if (sets().some((x) => x.name.normalize('NFKC').trim() === name.normalize('NFKC'))) return ui.toast('同じ名前のセットがあります');
      const x = { id: uuid(), name, where, items: [] };
      sets().push(x);
      await saveMeta('taskSets');
      go('taskSetEdit', { id: x.id });
    },
  },
};

export const taskSetEditScreen = {
  render({ id }) {
    const x = setOf(id);
    if (!x) return `${header('TODO のセット', 'セット')}<div class="muted">このセットはありません</div>`;
    // 救急外来のセット（0.17.0〜）は日をずらさない（全部その日）。採血もふつうのタスク
    const er = M.setWhere(x) === 'er';
    const rows = (x.items || []).map((it, i) => {
      const blood = !er && M.isBloodName(it.label);
      return `<div class="tpl-row set-row"><span class="tpl-label">${esc(it.label)}</span>
        ${er ? '' : `<button class="mini" data-act="setItemOff" data-i="${i}">${M.OFFSET_TEXT(it.offset)}</button>`}
        ${blood ? '<span class="muted tiny">今日の採血</span>' : `<button class="mini" data-act="setItemSteps" data-i="${i}">${it.steps === 3 ? '3段階' : '2段階'}</button>`}
        <button class="mini danger-tx" data-act="setItemDel" data-i="${i}">削除</button></div>`;
    }).join('');
    return `${header(`セット：${x.name}`, 'セット')}
      <div class="card kvlist"><button class="kv btnrow" data-act="setRename"><span>名前</span><span class="muted">${esc(x.name)} ›</span></button><div class="kv"><span>使うところ</span><span class="muted">${er ? '救急外来' : '入院患者'}</span></div></div>
      <div class="card tpl-list">${rows || '<div class="muted small">タスクがありません。下の「＋ タスクを足す」から入れてください。</div>'}</div>
      <button class="btn2" data-act="setItemAdd">＋ タスクを足す</button>
      <div class="muted small">${er
        ? '救急外来のセットは、全部その日のタスクになります。同じ名前のタスクがもうあれば足しません（ひな形の「血液検査」など）。2段階＝未 → 済、3段階＝オーダー → 確認。'
        : '「その日」＝セットを使った日（今日、またはカレンダーで選んだ日）。「翌日」「3日後」は、その日から数えます。2段階＝未 → 済、3段階＝オーダー → 確認。採血・血液検査は「今日の採血」の予定日になります。'}</div>`;
  },
  actions: {
    async setRename() {
      const x = setOf(current().params.id);
      const t = await ui.promptText({ title: '名前を変える', value: x.name });
      if (!t || t === x.name) return;
      if (sets().some((s) => s !== x && s.name.normalize('NFKC').trim() === t.normalize('NFKC'))) return ui.toast('同じ名前のセットがあります');
      x.name = t;
      await saveSets();
    },
    async setItemAdd() {
      const x = setOf(current().params.id);
      const sug = ['血液検査', 'Xp', ...(state.meta.history.tasks || []).filter((s) => s !== 'Xp' && !M.isBloodName(s))];
      const label = await ui.promptText({ title: 'タスクを足す', label: 'タスクの名前', placeholder: '例：Xp、心電図', suggestions: sug, note: TASK_NAME_NOTE });
      if (!label) return;
      const off = M.setWhere(x) === 'er' ? 0 : await askOffset(label, 0);
      x.items = [...(x.items || []), { label, offset: off === null ? 0 : off, steps: M.defaultSteps(label, (state.meta.history && state.meta.history.taskSteps) || {}) }];
      await saveSets();
    },
    async setItemOff(ds) {
      const x = setOf(current().params.id);
      const it = x.items[Number(ds.i)];
      const off = await askOffset(it.label, it.offset || 0);
      if (off === null) return;
      it.offset = off;
      await saveSets();
    },
    async setItemSteps(ds) {
      const x = setOf(current().params.id);
      const it = x.items[Number(ds.i)];
      it.steps = it.steps === 3 ? 2 : 3;
      await saveSets();
    },
    async setItemDel(ds) {
      const x = setOf(current().params.id);
      x.items.splice(Number(ds.i), 1);
      await saveSets();
    },
  },
};

// ---- 検査項目 ----
export const labItemsScreen = {
  render() {
    const items = [...state.meta.labItems].sort((a, b) => a.order - b.order);
    const rows = items
      .map((it) => `<button class="kv btnrow" data-act="editItem" data-id="${it.id}"><span><span class="bold">${esc(it.abbr)}</span><span class="muted small">　${esc(it.unit)}</span></span><span class="muted small ell">${esc(it.aliases.join('、'))}</span></button>`)
      .join('');
    return `${header('検査項目', '設定')}
      <div class="muted small">AI の答えの「項目名」がカルテでの名前と一致すると、略称に振り分けます。</div>
      <div class="card kvlist">${rows}</div>
      <button class="btn2" data-act="addItem">＋ 項目を追加</button>`;
  },
  actions: {
    async editItem(ds) {
      const it = state.meta.labItems.find((x) => x.id === ds.id);
      const r = await itemSheet(it);
      if (!r) return;
      if (r === '__delete') {
        state.meta.labItems = state.meta.labItems.filter((x) => x !== it);
      } else Object.assign(it, r);
      await saveMeta('labItems');
      render();
    },
    async addItem() {
      const r = await itemSheet(null);
      if (!r || r === '__delete') return;
      state.meta.labItems.push({ id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()), order: state.meta.labItems.length, ...r });
      await saveMeta('labItems');
      render();
    },
    itemOk() {
      const abbr = $('#it-abbr').value.trim();
      if (!abbr) return;
      ui.resolveSheet({
        abbr,
        unit: $('#it-unit').value.trim(),
        aliases: $('#it-alias').value.split(/[,、，]/).map((s) => s.trim()).filter(Boolean),
      });
    },
  },
};

function itemSheet(it) {
  return ui.custom(`<div class="sheet-title">${it ? '検査項目を編集' : '検査項目を追加'}</div>
    <label class="lbl" for="it-abbr">略称</label><input id="it-abbr" type="text" value="${esc(it ? it.abbr : '')}" autocomplete="off">
    <label class="lbl" for="it-unit">単位</label><input id="it-unit" type="text" value="${esc(it ? it.unit : '')}" autocomplete="off">
    <label class="lbl" for="it-alias">カルテでの名前（「、」で区切る）</label><input id="it-alias" type="text" value="${esc(it ? it.aliases.join('、') : '')}" autocomplete="off">
    <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="itemOk">保存</button></div>
    ${it ? '<button class="danger" data-act="sheetChoose" data-v="__delete">この項目を削除（記録した値は表示されなくなります）</button>' : ''}`);
}

// ---- 通知の設定 ----
const MIN_OPTS = [[0, 'なし'], [30, '30分'], [60, '60分'], [90, '90分']];

export const notifySettingsScreen = {
  render() {
    const n = state.meta.settings.notify;
    const topicBox = n.topic
      ? `<div class="card stack">
          <div class="lbl">受け取り先（トピック名）</div>
          <div class="mono box topic">${esc(n.topic)}</div>
          <div class="grid2"><button class="btn2" data-act="copyTopic">コピー</button><button class="btn" data-act="testNotify">テスト通知を送る</button></div>
          <div class="muted small">iPhone の ntfy アプリで購読してください：<br>① 上の「コピー」を押す<br>② ntfy アプリを開いて「＋」を押す<br>③ トピック名に貼り付けて「購読」（サーバーは ntfy.sh のまま）</div>
          <button class="btn3" data-act="remakeTopic">受け取り先を作り直す</button>
        </div>`
      : `<div class="card stack"><div class="muted small">まず、このアプリ専用の受け取り先を作ります。推測されにくいランダムな名前になります。</div><button class="btn" data-act="makeTopic">受け取り先を作る</button></div>`;
    const timers = Object.entries(N.TIMER_KINDS)
      .map(([k, label]) => `<div class="lbl">${esc(label)}</div><div class="seg">${MIN_OPTS.map(([m, l]) => `<button class="${Number(n.timers[k] || 0) === m ? 'on' : ''}" data-act="setTimerDef" data-k="${k}" data-v="${m}">${l}</button>`).join('')}</div>`)
      .join('');
    const pend = N.pendingCount();
    return `${header('通知', '設定')}
      <div class="card stack">
        <div class="muted small">MedPilot から外に出るのは通知だけです。中身は識別番号・タスク名・薬やデバイスの名前・検体だけで、あだ名・ベッド・年代・性別・病名・ID は出しません。</div>
        <div class="warn-a small">${esc(TASK_NAME_NOTE)}</div>
      </div>
      ${sec('受け取り先')}${topicBox}
      ${sec('通知')}
      <div class="card stack">${seg('setNotifyOn', n.on ? 'on' : 'off', [['on', 'オン'], ['off', 'オフ']])}
        ${state.demo ? '<div class="warn-a small">デモモードの間は通知を送りません。</div>' : ''}</div>
      ${sec('朝のまとめ')}
      <div class="card stack">
        ${seg('setMorning', n.morning ? 'on' : 'off', [['on', '送る'], ['off', '送らない']])}
        <label class="lbl" for="nt-time">時刻</label><input id="nt-time" type="time" value="${esc(n.morningTime)}">
        <div class="muted small">回診の人数・今日の予定・IC 7日超・デバイス 14日超をお知らせします。アプリで何か変えるたびに中身を新しくします。予約できるのは3日先までなので、3日以上アプリを開かないと止まります。</div>
      </div>
      ${sec('残りのまとめ')}
      <div class="card stack">
        ${seg('setRest', n.rest ? 'on' : 'off', [['on', '送る'], ['off', '送らない']])}
        <label class="lbl" for="nt-rest">時刻</label><input id="nt-rest" type="time" value="${esc(n.restTime || '15:00')}">
        <div class="muted small">入院患者全員（担当・担当外）の残りTODO と、結果待ち（オーダー済）のものを識別番号ごとにお知らせします。全部終わっていれば「おつかれさま！」と届きます。その日（朝6時より後）に MedPilot を開いた日だけ届きます。</div>
      </div>
      ${sec('タイマー（オーダー済・依頼済にしたとき）')}
      <div class="card stack">${timers}
        <div class="lbl">まだ確認していなければ、もう一度</div>${seg('setAgain', String(n.again || 0), [['0', 'しない'], ['30', '30分後']])}
        <div class="muted small">その場で時間を変えたり、やめたりもできます。確認済にすると通知は取り消されます。</div>
      </div>
      ${pend ? `${sec('送れていない通知')}<div class="card stack"><div class="muted small">${pend}件。電波が戻ったら自動で送ります。</div><button class="btn2" data-act="flushNow">今すぐ送る</button></div>` : ''}`;
  },
  mount() {
    const t = document.getElementById('nt-time');
    if (t) t.addEventListener('change', async () => {
      if (!/^\d{2}:\d{2}$/.test(t.value)) return;
      state.meta.settings.notify.morningTime = t.value;
      await saveNotify();
      ui.toast(`朝のまとめ：${t.value}`);
    });
    const r = document.getElementById('nt-rest');
    if (r) r.addEventListener('change', async () => {
      if (!/^\d{2}:\d{2}$/.test(r.value)) return;
      state.meta.settings.notify.restTime = r.value;
      await saveNotify();
      ui.toast(`残りのまとめ：${r.value}`);
    });
  },
  actions: {
    async makeTopic() {
      state.meta.settings.notify.topic = N.newTopic();
      await saveNotify();
      render();
      ui.toast('受け取り先を作りました。ntfy アプリで購読してください');
    },
    async remakeTopic() {
      const ok = await ui.choose('受け取り先を作り直しますか？', '今の受け取り先への予約は取り消します。ntfy アプリで新しい受け取り先を購読し直す必要があります。', [{ v: 'yes', label: '作り直す', tone: 'btn' }]);
      if (ok !== 'yes') return;
      await N.cancelEverything();
      state.meta.settings.notify.topic = N.newTopic();
      await saveNotify();
      render();
    },
    async copyTopic() {
      try { await navigator.clipboard.writeText(state.meta.settings.notify.topic); ui.toast('コピーしました'); } catch (e) { ui.toast('長押しで選んでコピーしてください'); }
    },
    async testNotify() {
      try {
        await N.sendTest();
        ui.toast('送りました。iPhone に届いたか確かめてください');
      } catch (e) {
        ui.toast(`送れませんでした。電波を確かめてください（${e.message}）`);
      }
    },
    async setNotifyOn(ds) {
      state.meta.settings.notify.on = ds.v === 'on';
      if (ds.v !== 'on') await N.cancelAllMorning();
      await saveNotify();
      render();
    },
    async setMorning(ds) {
      state.meta.settings.notify.morning = ds.v === 'on';
      await saveNotify();
      render();
    },
    async setRest(ds) {
      state.meta.settings.notify.rest = ds.v === 'on';
      await saveNotify();
      render();
    },
    async setTimerDef(ds) {
      state.meta.settings.notify.timers[ds.k] = Number(ds.v);
      await saveMeta('settings');
      render();
    },
    async setAgain(ds) {
      state.meta.settings.notify.again = Number(ds.v);
      await saveMeta('settings');
      render();
    },
    async flushNow() {
      await N.flush();
      render();
      ui.toast(N.pendingCount() ? 'まだ送れませんでした' : '送りました');
    },
  },
};

async function saveNotify() {
  await saveMeta('settings');
  await N.scheduleMorning();
}

// ---- よく使う薬 ----
export const favMedsScreen = {
  render() {
    const favs = state.meta.favMeds || [];
    const rows = Object.entries(K.MED_CATS)
      .map(([cat, c]) => {
        const list = favs.map((f, i) => ({ f, i })).filter(({ f }) => f.cat === cat);
        if (!list.length) return '';
        return `${sec(c.label)}<div class="card kvlist">${list.map(({ f, i }) => `<button class="kv btnrow" data-act="editFav" data-i="${i}"><span><span class="mdot" style="background:${c.color}"></span>${esc(f.name)}</span><span class="muted small">${esc([f.amount ? `${K.fmtNum(f.amount)}${f.amountUnit}／${K.fmtNum(f.volume)}mL` : '', f.unit].filter(Boolean).join('　'))} ›</span></button>`).join('')}</div>`;
      })
      .join('');
    return `${header('よく使う薬', '設定')}
      <div class="muted small">薬を追加するときに、ここから選べます。新しい名前の薬を入れると自動でここに増えます。流量の薬は、ここの組成で mL/h から γ などを計算します。</div>
      ${rows || '<div class="muted small">まだありません</div>'}
      <button class="btn2" data-act="addFav">＋ 薬を追加</button>
      <button class="btn3" data-act="resetFav">最初の状態に戻す</button>`;
  },
  actions: {
    async editFav(ds) {
      const favs = state.meta.favMeds;
      const f = favs[Number(ds.i)];
      const r = await favSheet(f);
      if (!r) return;
      if (r === '__delete') favs.splice(Number(ds.i), 1);
      else Object.assign(f, r);
      await saveMeta('favMeds');
      render();
    },
    async addFav() {
      const r = await favSheet(null);
      if (!r || r === '__delete') return;
      state.meta.favMeds.push(r);
      await saveMeta('favMeds');
      render();
    },
    favOk() {
      const name = $('#fv-name').value.trim();
      const err = $('#fv-err');
      if (!name) return void (err.textContent = '名前を入れてください');
      const on = $('.seg[data-pick="fcat"] .on');
      const cat = on ? on.dataset.v : 'other';
      const out = { name, cat, unit: '' };
      if (K.MED_CATS[cat].flow) {
        const n = (v) => { const t = String(v).normalize('NFKC').trim(); return t && Number.isFinite(Number(t)) && Number(t) > 0 ? Number(t) : null; };
        const amount = n($('#fv-amt').value);
        const volume = n($('#fv-vol').value);
        if (!amount || !volume) return void (err.textContent = '組成（薬の量と全量 mL）を数字で入れてください');
        Object.assign(out, { unit: $('#fv-unit').value, amount, amountUnit: $('#fv-amtu').value, volume });
        if (K.concPerMl(out, out.unit) === null) return void (err.textContent = '量の単位と表示の単位が合いません（例：mg → γ・mg/h、U → U/h）');
        if ($('#fv-perday').checked) out.perDay = true;
      }
      ui.resolveSheet(out);
    },
    async resetFav() {
      const ok = await ui.choose('最初の状態に戻しますか？', '自分で足した薬は消えます（患者の記録は消えません）。', [{ v: 'yes', label: '戻す', tone: 'btn' }]);
      if (ok !== 'yes') return;
      state.meta.favMeds = K.defaultFavMeds();
      await saveMeta('favMeds');
      render();
    },
  },
};

function favSheet(f) {
  const cats = Object.entries(K.MED_CATS).map(([k, c]) => `<button class="${(f ? f.cat : 'abx') === k ? 'on' : ''}" data-act="pick" data-v="${k}">${c.label}</button>`).join('');
  const pr = ui.custom(`<div class="sheet-title">${f ? 'よく使う薬を編集' : 'よく使う薬を追加'}</div>
    <label class="lbl" for="fv-name">名前</label><input id="fv-name" type="text" value="${esc(f ? f.name : '')}" autocomplete="off">
    <div class="lbl">種類</div><div class="seg" data-pick="fcat">${cats}</div>
    <div id="fv-unit-box" class="stack ${f && K.MED_CATS[f.cat] && K.MED_CATS[f.cat].flow ? '' : 'hidden'}">
      <div class="lbl">組成（薬の量／全量）</div>
      <div class="conc-grid"><input id="fv-amt" type="text" inputmode="decimal" autocomplete="off" value="${esc(f && f.amount ? K.fmtNum(f.amount) : '')}" placeholder="薬の量" aria-label="薬の量"><select id="fv-amtu" aria-label="量の単位">${['mg', 'µg', 'U', '単位'].map((u) => `<option ${f && f.amountUnit === u ? 'selected' : ''}>${u}</option>`).join('')}</select><span class="muted">／</span><input id="fv-vol" type="text" inputmode="decimal" autocomplete="off" value="${esc(f && f.volume ? K.fmtNum(f.volume) : '')}" placeholder="全量" aria-label="全量"><span class="muted">mL</span></div>
      <label class="lbl" for="fv-unit">表示の単位</label><select id="fv-unit">${['γ', 'mg/h', 'µg/h', 'U/h', '単位/h'].map((u) => `<option ${f && f.unit === u ? 'selected' : ''}>${u}</option>`).join('')}</select>
      <label class="row-gap small"><input id="fv-perday" type="checkbox" ${f && f.perDay ? 'checked' : ''}> 1日量（/日）も出す（ヘパリンなど）</label>
      <div class="warn-a small">組成を変えると、これから追加する薬に使われます（今使っている薬の計算は変わりません）。</div>
    </div>
    <div class="err" id="fv-err"></div>
    <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="favOk">保存</button></div>
    ${f ? '<button class="danger" data-act="sheetChoose" data-v="__delete">よく使う薬から外す</button>' : ''}`);
  $('.seg[data-pick="fcat"]').addEventListener('picked', (e) => {
    const flow = !!K.MED_CATS[e.detail.value].flow;
    $('#fv-unit-box').classList.toggle('hidden', !flow);
    if (flow && !(f && f.unit)) $('#fv-unit').value = K.MED_CATS[e.detail.value].unit;
  });
  return pr;
}

// ---- 栄養の設定（商品・食事の形態・治療食） ----
const r1 = (v) => Math.round(Number(v) * 10) / 10;

export const nutriSettingsScreen = {
  render() {
    const favs = state.meta.favFeeds || [];
    const diet = state.meta.diet || { forms: [], types: [] };
    const feedRows = Object.entries(F.ROUTES).map(([route, r]) => {
      const list = favs.map((f, i) => ({ f, i })).filter(({ f }) => f.route === route);
      return `${sec(r.label)}<div class="card kvlist">${list.map(({ f, i }) => `<button class="kv btnrow" data-act="editFeedFav" data-i="${i}"><span><span class="mdot" style="background:${r.color}"></span>${esc(f.name)}</span><span class="muted small">${r1(f.packMl)}mL ・ ${r1(f.packKcal)}kcal${f.protein !== null && f.protein !== undefined ? ` ・ ${r1(f.protein)}g` : ' ・ タンパク質 未'} ›</span></button>`).join('') || '<div class="muted small">まだありません</div>'}</div>
        <button class="btn3" data-act="addFeedFav" data-route="${route}">＋ ${r.label}の商品を追加</button>`;
    }).join('');
    const listEdit = (key, title, items) => `${sec(title)}<div class="card kvlist">${items.map((x, i) => `<div class="kv"><span>${esc(x)}</span><span>${i > 0 ? `<button class="mini" data-act="dietUp" data-k="${key}" data-i="${i}" aria-label="上へ">▲</button>` : ''}<button class="mini danger-tx" data-act="dietDel" data-k="${key}" data-i="${i}">削除</button></span></div>`).join('')}</div>
      <button class="btn3" data-act="dietAdd" data-k="${key}">＋ ${title}を追加</button>`;
    return `${header('栄養の設定', '設定')}
      <div class="muted small">商品は1パック（1袋）あたりの量・熱量・タンパク質（点滴はアミノ酸）です。タンパク質を入れた商品だけ、1日のタンパク質を計算します。</div>
      ${feedRows}
      ${listEdit('forms', '食事の形態', diet.forms)}
      ${listEdit('types', '治療食', diet.types)}`;
  },
  actions: {
    async editFeedFav(ds) {
      const favs = state.meta.favFeeds;
      const f = favs[Number(ds.i)];
      const r = await feedFavSheet(f, f.route);
      if (!r) return;
      if (r === '__delete') favs.splice(Number(ds.i), 1); else Object.assign(f, r);
      await saveMeta('favFeeds');
      render();
    },
    async addFeedFav(ds) {
      const r = await feedFavSheet(null, ds.route);
      if (!r || r === '__delete') return;
      state.meta.favFeeds.push(r);
      await saveMeta('favFeeds');
      render();
    },
    feedFavOk(ds) {
      const n = (id) => { const t = $(id).value.normalize('NFKC').trim(); return t && Number.isFinite(Number(t)) ? Number(t) : null; };
      const name = $('#ff-name').value.trim();
      const packMl = n('#ff-ml');
      const packKcal = n('#ff-kcal');
      if (!name || !(packMl > 0) || !(packKcal > 0)) return void ($('#ff-err').textContent = '名前・量（mL）・熱量（kcal）を入れてください');
      ui.resolveSheet({ name, route: ds.route, packMl, packKcal, protein: n('#ff-pro') });
    },
    async dietAdd(ds) {
      const t = await ui.promptText({ title: ds.k === 'forms' ? '食事の形態を追加' : '治療食を追加', placeholder: ds.k === 'forms' ? '例：全粥' : '例：心臓食' });
      if (!t) return;
      state.meta.diet[ds.k].push(t);
      await saveMeta('diet');
      render();
    },
    async dietDel(ds) {
      state.meta.diet[ds.k].splice(Number(ds.i), 1);
      await saveMeta('diet');
      render();
    },
    async dietUp(ds) {
      const a = state.meta.diet[ds.k];
      const i = Number(ds.i);
      [a[i - 1], a[i]] = [a[i], a[i - 1]];
      await saveMeta('diet');
      render();
    },
  },
};

function feedFavSheet(f, route) {
  const r = F.ROUTES[route];
  return ui.custom(`<div class="sheet-title">${f ? `${esc(r.label)}の商品を編集` : `${esc(r.label)}の商品を追加`}</div>
    <label class="lbl" for="ff-name">名前</label><input id="ff-name" type="text" value="${esc(f ? f.name : '')}" autocomplete="off">
    <div class="lbl">1${r.unit}あたり</div>
    <div class="spec-grid"><input id="ff-ml" type="text" inputmode="decimal" value="${esc(f ? r1(f.packMl) : '')}" placeholder="量" aria-label="量 mL"><span class="muted">mL</span><input id="ff-kcal" type="text" inputmode="decimal" value="${esc(f ? r1(f.packKcal) : '')}" placeholder="熱量" aria-label="熱量 kcal"><span class="muted">kcal</span></div>
    <div class="spec-grid"><input id="ff-pro" type="text" inputmode="decimal" value="${esc(f && f.protein !== null && f.protein !== undefined ? r1(f.protein) : '')}" placeholder="${route === 'pn' ? 'アミノ酸（なくても可）' : 'タンパク質（なくても可）'}" aria-label="タンパク質 g"><span class="muted">g</span></div>
    <div class="err" id="ff-err"></div>
    <div class="grid2"><button class="btn3" data-act="sheetCancel">やめる</button><button class="btn" data-act="feedFavOk" data-route="${route}">保存</button></div>
    ${f ? '<button class="danger" data-act="sheetChoose" data-v="__delete">よく使う栄養から外す</button>' : ''}`);
}
