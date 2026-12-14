// Tiny IndexedDB wrapper. Stores:
//   videos   – one record per source video (metadata only)
//   snippets – bookmarked sequences inside a video (index: videoId)
//   thumbs   – JPEG thumbnail blobs keyed by video/snippet id
//   blobs    – fallback storage for video files when OPFS is unavailable
const DB_NAME = 'salsa-snippets';
const VERSION = 1;
let dbPromise;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const r = indexedDB.open(DB_NAME, VERSION);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('videos')) d.createObjectStore('videos', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('snippets')) {
          d.createObjectStore('snippets', { keyPath: 'id' }).createIndex('videoId', 'videoId');
        }
        if (!d.objectStoreNames.contains('thumbs')) d.createObjectStore('thumbs');
        if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs');
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  return dbPromise;
}

async function run(store, mode, fn) {
  const d = await open();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    let out;
    const r = fn(t.objectStore(store));
    if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const get = (s, k) => run(s, 'readonly', st => st.get(k));
export const getAll = s => run(s, 'readonly', st => st.getAll());
export const put = (s, v, k) => run(s, 'readwrite', st => (k === undefined ? st.put(v) : st.put(v, k)));
export const del = (s, k) => run(s, 'readwrite', st => st.delete(k));
export const byIndex = (s, i, v) => run(s, 'readonly', st => st.index(i).getAll(v));
