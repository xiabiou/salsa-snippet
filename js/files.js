// Local video file storage. Prefers the Origin Private File System (fast, large),
// falls back to IndexedDB blobs.
import * as db from './db.js';

async function opfsDir() {
  if (!navigator.storage?.getDirectory) return null;
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle('videos', { create: true });
  } catch { return null; }
}

export async function saveVideoFile(id, file) {
  const dir = await opfsDir();
  if (dir) {
    try {
      const fh = await dir.getFileHandle(id, { create: true });
      const w = await fh.createWritable();
      await w.write(file);
      await w.close();
      await db.del('blobs', id);
      return 'opfs';
    } catch (e) {
      console.warn('OPFS write failed, using IndexedDB', e);
      try { await dir.removeEntry(id); } catch {}
    }
  }
  await db.put('blobs', file, id);
  return 'idb';
}

export async function loadVideoFile(id) {
  const dir = await opfsDir();
  if (dir) {
    try {
      const f = await (await dir.getFileHandle(id)).getFile();
      if (f.size > 0) return f;
    } catch {}
  }
  return (await db.get('blobs', id)) || null;
}

export async function deleteVideoFile(id) {
  const dir = await opfsDir();
  if (dir) { try { await dir.removeEntry(id); } catch {} }
  await db.del('blobs', id);
}

export async function storageInfo() {
  const est = (await navigator.storage?.estimate?.()) || {};
  const persisted = (await navigator.storage?.persisted?.()) || false;
  return { usage: est.usage || 0, quota: est.quota || 0, persisted };
}

export async function requestPersist() {
  try { return (await navigator.storage?.persist?.()) || false; } catch { return false; }
}
