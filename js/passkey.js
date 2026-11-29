// Face ID で開く（0.12.0〜）：iPhone のパスキー（WebAuthn）で「本人か」を確かめるだけ
// PIN と同じく、データを暗号にする鍵ではない（開けてよいかの確認だけ）。
// 顔で開けないときは iPhone のパスコードでも開ける（iPhone の決まりで、Web アプリからは止められない）。
// 鍵（パスキー）には患者の情報は入らない。名前は「MedPilot」だけ。

export function toB64u(buf) {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function fromB64u(s) {
  const t = String(s).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export const randomB64u = (n = 16) => toB64u(crypto.getRandomValues(new Uint8Array(n)));

export const passkeySupported = () => typeof window !== 'undefined' && !!window.PublicKeyCredential && !!(navigator.credentials && navigator.credentials.create);

export async function platformAvailable() {
  if (!passkeySupported()) return false;
  try {
    return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch (e) {
    return false;
  }
}

// 認証データの旗：UP（その場にいる）＝1、UV（顔・パスコードで本人確認した）＝4
export const verifiedFlags = (authData) => {
  const a = new Uint8Array(authData || []);
  return a.length > 32 && (a[32] & 0x05) === 0x05;
};

// 登録する（ボタンを押した直後に呼ぶ。iPhone は押した直後でないと出さない）。鍵の id を返す
export async function createPasskey(userId) {
  const cred = await navigator.credentials.create({
    publicKey: {
      rp: { name: 'MedPilot' },
      user: { id: fromB64u(userId), name: 'MedPilot', displayName: 'MedPilot' },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred', requireResidentKey: false },
      attestation: 'none',
      timeout: 60000,
    },
  });
  if (!cred || !cred.rawId) throw new Error('登録できませんでした');
  return toB64u(cred.rawId);
}

// 顔（またはパスコード）で確かめる。本人なら true
export async function checkPasskey(id) {
  const cred = await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{ type: 'public-key', id: fromB64u(id), transports: ['internal'] }],
      userVerification: 'required',
      timeout: 60000,
    },
  });
  if (!cred || toB64u(cred.rawId) !== id) return false;
  return verifiedFlags(cred.response && cred.response.authenticatorData);
}
