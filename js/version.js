// アプリの版と「変わったこと」（0.16.0〜）
// 新しい版で初めて開いたとき（ロックを開けたあと）に1回だけ小窓で出す。設定のいちばん下からも見られる
// 更新するとき：APP_VERSION を上げ、WHATS_NEW のいちばん上に足す（sw.js の VERSION も）

import { esc } from './util.js';
import { state, saveMeta } from './store.js';
import * as ui from './ui.js';

export const APP_VERSION = '0.24.1';

// 新しい順。items は短く（1行ずつ）
export const WHATS_NEW = [
  {
    v: '0.24.1',
    items: [
      'タスクを足す小窓のセットのボタンを長押しすると、そのセットを消せます（すぐ出る「元に戻す」で戻せます）',
      '「TODO のセット」の一覧でも、カードを長押しすると削除できます',
    ],
  },
  {
    v: '0.24.0',
    items: [
      'ホームに「TODO のセット」。自分でセットを作れます（名前を押して、いつかを選ぶだけ）',
      '1つの名前を何日にも入れられます（例：血液検査を翌日・2日後）',
      'タスクを足す小窓のいちばん上にセット。押すと中身が出るので、いらないものを外して足します',
    ],
  },
  {
    v: '0.23.0',
    items: [
      '前もってオーダーした採血の日は「今日の採血」を TODO に出しません（患者のページに「オーダー済」）',
      '救急外来でオーダーした血液検査がある人も、入院した日は採血の確認を出しません',
      '家族IC を「前の日にした」で入れられます（昨日・おととい・カレンダー）。IC の予定を前にしてもうしたときも',
    ],
  },
  {
    v: '0.22.0',
    items: [
      'Face ID か PIN で開けたら、1時間は開いたまま（アプリを閉じても、画面を消しても）',
      '時間は 設定 → セキュリティ →「開けたあと開いたまま」で、なし・30分・1時間から選べます',
      '「今すぐロック」を押せば、すぐにロックします',
    ],
  },
  {
    v: '0.21.1',
    items: [
      '入院患者の「担当TODO」「担当外TODO」、救急外来の「残りTODO」のいちばん上にも「全部済にする」',
    ],
  },
  {
    v: '0.21.0',
    items: [
      'TODO 画面の見出しごと（入院の担当・担当外・救急外来）に「全部済」ボタン',
      '全部済は今日の分だけ。今日の採血・今日の Xp も、未確認のままでも確認済にします（明日以降の予定はそのまま）',
      '家族IC・抗菌薬・培養・デバイスは記録が変わるので残します。押したあと「元に戻す」で戻せます',
    ],
  },
  {
    v: '0.20.0',
    items: [
      '入院患者に「今日の Xp」の確認を毎日出します（採血と同じ。Xp のタスクが今日ある人には出しません）',
      'TODO 画面を見出しで区切りました。順は 入院（担当）→ 入院（担当外）→ 救急外来',
      '「追加する」ボタンに中身が出ます（例：「血糖を 12/3・12/5 に追加」）',
      '入院患者の一覧：「登録」は右上の小さなボタンに。上の道具を1行にして、患者が多く見えます',
    ],
  },
  {
    v: '0.19.0',
    items: [
      'あだ名を主役に：TODO・一覧・ページの題で、あだ名を太く、識別番号は小さく',
      '済んだ行は薄くして下へ。見出しに「残り 3／6」。右の「未」の印はやめました（時刻・未確認などだけ出ます）',
      'タスクを足す小窓をすっきり：説明は「？ 使い方」に。名前を入れてキーボードの「完了」でも追加',
      '「元に戻す」のお知らせが、小窓のボタンに重ならないようにしました',
    ],
  },
  {
    v: '0.18.0',
    items: [
      'TODO 画面に「全部済にする」：休みの日・忙しかった日に、全員分を1回で（家族IC・抗菌薬などは残します）',
      'タスクを足す小窓の名前のボタンは、押すと名前が入るだけに。日付・時刻を選んで「追加する」。長押しでボタンを消せます',
      '時刻を過ぎた TODO に「＋30分」。「なし」にしたものにも ✓ が付きます',
    ],
  },
  {
    v: '0.17.0',
    items: [
      'TODO に時刻を付けられます（30分後・1時間後・2時間後・何時）。その時刻に通知、過ぎたら赤',
      '救急外来でも TODO のセット（「＋ タスクを追加」と「すぐ登録」）。見本を4つ入れました（名前に「見本」）',
      '「1行で入れる」で救急外来の人も（あだ名かブース番号「3番」）。「16時」「30分後」も書けます',
    ],
  },
  {
    v: '0.16.0',
    items: [
      'TODO 画面の「片付ける」：残りを1件ずつ大きく出して、済・明日へ・削除・とばすを押すだけ',
      '新しい版で初めて開いたとき、この「変わったこと」を1回だけ出します（設定のいちばん下からも見られます）',
    ],
  },
  {
    v: '0.15.0',
    items: [
      'タスクの行を長押しすると「削除しますか？」（予定の行も）',
      'タスクを足す小窓の「整理」で、いらない名前のボタンを消せます',
      'TODO のカードに「全部済」、カードの中は赤（期限切れ・警告）が上',
      'TODO のいちばん下に「▶ 今日済んだもの」（押すと開く・戻せる）',
      '自動ロックを 5・10・15 分から選べます（設定 → セキュリティ）',
    ],
  },
];

// 版の大小（'0.15.0' と '0.16.0' など）
export function cmpVersion(a, b) {
  const x = String(a || '0').split('.').map(Number);
  const y = String(b || '0').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0) ? -1 : 1;
  }
  return 0;
}

// まだ見ていない版の「変わったこと」（新しい順・多くても2つ）。seen が空なら新しい2つ
export function unseenNotes(seen) {
  return WHATS_NEW.filter((n) => !seen || cmpVersion(n.v, seen) > 0).slice(0, 2);
}

function notesHtml(notes) {
  return notes.map((n) => `<div class="wn-v">${esc(n.v)}</div><ul class="wn-list">${n.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`).join('');
}

export function showNotes(notes, title = '新しくなりました') {
  return ui.custom(`<div class="sheet-title">${esc(title)}</div>
    ${notesHtml(notes)}
    <button class="btn" data-act="sheetChoose" data-v="ok">OK</button>`);
}

// ロックを開けたあとに呼ぶ。まだ見ていなければ1回だけ出して、見たことを覚える
export async function maybeWhatsNew() {
  const s = state.meta.settings;
  if (!s || s.seenVersion === APP_VERSION) return;
  const notes = unseenNotes(s.seenVersion);
  s.seenVersion = APP_VERSION;
  await saveMeta('settings');
  if (notes.length) await showNotes(notes);
}

// はじめて使う人（初期設定のあと）には出さない
export async function markSeen() {
  state.meta.settings.seenVersion = APP_VERSION;
  await saveMeta('settings');
}
