// iPhone の中のデータベース（IndexedDB）
// meta：設定・覚えたカテゴリ ／ entries：記録

const DB_NAME = 'okozukai';
const DB_VERSION = 1;

export function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      if (!db.objectStoreNames.contains('entries')) db.createObjectStore('entries', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function request(db, store, mode, make) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = make(tx.objectStore(store));
    let result;
    if (req) req.onsuccess = () => { result = req.result; };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const get = (db, store, key) => request(db, store, 'readonly', (s) => s.get(key));
export const getAll = (db, store) => request(db, store, 'readonly', (s) => s.getAll());
export const put = (db, store, value, key) =>
  request(db, store, 'readwrite', (s) => (key === undefined ? s.put(value) : s.put(value, key)));
export const del = (db, store, key) => request(db, store, 'readwrite', (s) => s.delete(key));

// まとめて入れ替える（途中で失敗したら何も変わらない）
export function replaceAll(db, { entries, meta }) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['entries', 'meta'], 'readwrite');
    const es = tx.objectStore('entries');
    es.clear();
    for (const e of entries) es.put(e);
    const ms = tx.objectStore('meta');
    ms.clear();
    for (const [k, v] of Object.entries(meta)) ms.put(v, k);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
