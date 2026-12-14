import * as db from './db.js';
import { saveVideoFile, loadVideoFile, deleteVideoFile, storageInfo, requestPersist } from './files.js';
import { probe, captureFrame } from './media.js';
import { Player } from './player.js';
import { esc, fmt, fmtLen, fmtBytes, uid, icon, toast, openSheet, confirmSheet, menuSheet, detailsSheet, prefs } from './ui.js';

const APP_VERSION = '1.0.0';
const app = document.getElementById('app');
const STATUS = {
  new: { label: 'To learn', cls: 'st-new' },
  learning: { label: 'Practicing', cls: 'st-learning' },
  got: { label: 'Got it', cls: 'st-got' },
};

// ---------------------------------------------------------------- data helpers
async function allData() {
  const [videos, snippets] = await Promise.all([db.getAll('videos'), db.getAll('snippets')]);
  const vmap = new Map(videos.map(v => [v.id, v]));
  return { videos, snippets, vmap };
}

function allTagsOf(videos, snippets) {
  const m = new Map();
  for (const x of [...snippets, ...videos]) for (const t of x.tags || []) {
    const k = t.toLowerCase();
    m.set(k, { tag: m.get(k)?.tag || t, n: (m.get(k)?.n || 0) + 1 });
  }
  return [...m.values()].sort((a, b) => b.n - a.n).map(x => x.tag);
}

const thumbCache = new Map();
async function thumbUrl(id) {
  if (thumbCache.has(id)) return thumbCache.get(id);
  const b = await db.get('thumbs', id);
  const u = b ? URL.createObjectURL(b) : null;
  thumbCache.set(id, u);
  return u;
}
function dropThumb(id) {
  const u = thumbCache.get(id);
  if (u) URL.revokeObjectURL(u);
  thumbCache.delete(id);
}
async function fillThumbs(root) {
  for (const el of root.querySelectorAll('[data-thumb]')) {
    const u = (await thumbUrl(el.dataset.thumb)) || (el.dataset.fallback ? await thumbUrl(el.dataset.fallback) : null);
    if (u) el.style.backgroundImage = `url("${u}")`;
  }
}

function pickFiles({ multiple = false } = {}) {
  const input = document.getElementById('filePick');
  input.multiple = multiple;
  input.value = '';
  return new Promise(resolve => {
    const onChange = () => { cleanup(); resolve([...input.files]); };
    const onCancel = () => { cleanup(); resolve([]); };
    const cleanup = () => { input.removeEventListener('change', onChange); input.removeEventListener('cancel', onCancel); };
    input.addEventListener('change', onChange);
    input.addEventListener('cancel', onCancel);
    input.click();
  });
}

const stripExt = n => String(n || 'Video').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' ').trim();

async function attachFile(video, file) {
  const url = URL.createObjectURL(file);
  try {
    const meta = await probe(url);
    const where = await saveVideoFile(video.id, file);
    if (!(await db.get('thumbs', video.id))) {
      const tb = await captureFrame(url, Math.min(1, meta.duration / 3));
      if (tb) { await db.put('thumbs', tb, video.id); dropThumb(video.id); }
    }
    Object.assign(video, {
      fileName: file.name, size: file.size, type: file.type, duration: meta.duration,
      width: meta.width, height: meta.height, hasLocal: true, storage: where, updatedAt: Date.now(),
    });
    await db.put('videos', video);
    return video;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function importFiles(files, extra = {}) {
  const ids = [];
  if (!files.length) return ids;
  if (!prefs.get('persistAsked', false)) { prefs.set('persistAsked', true); requestPersist(); }
  let i = 0;
  for (const file of files) {
    i++;
    toast(files.length > 1 ? `Importing ${i}/${files.length}…` : 'Importing video…', 0);
    const video = {
      id: uid(), title: extra.title && files.length === 1 ? extra.title : stripExt(file.name),
      tags: [], notes: '', sourceUrl: extra.sourceUrl || '', fps: null, createdAt: Date.now(), hasLocal: false,
    };
    try {
      await attachFile(video, file);
      ids.push(video.id);
    } catch (e) {
      console.error(e);
      toast(`Could not import ${file.name}: ${e.message}`, 5000);
      await deleteVideoFile(video.id);
      await db.del('thumbs', video.id);
      continue;
    }
  }
  if (ids.length) toast(ids.length > 1 ? `${ids.length} videos added` : 'Video added — now mark your snippets');
  return ids;
}

async function addVideoFlow() {
  const files = await pickFiles({ multiple: true });
  const ids = await importFiles(files);
  if (ids.length === 1) location.hash = `#/video/${ids[0]}`;
  else if (ids.length) { libState.tab = 'videos'; route(); }
}

async function deleteVideo(v) {
  const snips = await db.byIndex('snippets', 'videoId', v.id);
  for (const s of snips) { await db.del('snippets', s.id); await db.del('thumbs', s.id); dropThumb(s.id); }
  await deleteVideoFile(v.id);
  await db.del('thumbs', v.id); dropThumb(v.id);
  await db.del('videos', v.id);
}

// ---------------------------------------------------------------- router
let navToken = 0;
let cleanup = null;
const routes = [
  [/^#?\/?(\?.*)?$/, renderLibrary],
  [/^#\/video\/([^/?]+)$/, renderVideo],
  [/^#\/snippet\/([^/?]+)$/, renderSnippet],
  [/^#\/settings$/, renderSettings],
];

async function route() {
  const tok = ++navToken;
  try { cleanup?.(); } catch {}
  cleanup = null;
  const h = location.hash || '#/';
  for (const [re, fn] of routes) {
    const m = h.match(re);
    if (m) {
      const alive = () => tok === navToken;
      const c = await fn(alive, ...m.slice(1).map(x => (x ? decodeURIComponent(x) : x)));
      if (alive()) cleanup = c || null; else c?.();
      return;
    }
  }
  location.hash = '#/';
}
window.addEventListener('hashchange', route);

function topbar({ title, back, actions = '' }) {
  return `<header class="topbar">
    ${back ? `<a class="iconbtn" href="${back}" aria-label="Back">${icon('back')}</a>` : `<div class="brand">${icon('film', 22)}</div>`}
    <h1 class="tb-title">${esc(title)}</h1>
    <div class="tb-actions">${actions}</div>
  </header>`;
}

// ---------------------------------------------------------------- library
const libState = { tab: 'snippets', q: '', tag: null, status: null };

async function renderLibrary(alive) {
  const { videos, snippets, vmap } = await allData();
  if (!alive()) return;
  const tags = allTagsOf(videos, snippets);
  const q = libState.q.toLowerCase();

  const matchQ = (...fields) => !q || fields.some(f => String(f || '').toLowerCase().includes(q));
  const hasTag = x => !libState.tag || (x.tags || []).some(t => t.toLowerCase() === libState.tag.toLowerCase());

  let list = '';
  if (libState.tab === 'snippets') {
    const items = snippets
      .filter(s => { const v = vmap.get(s.videoId); return matchQ(s.title, s.notes, (s.tags || []).join(' '), v?.title); })
      .filter(s => hasTag(s) || hasTag(vmap.get(s.videoId) || {}))
      .filter(s => !libState.status || (s.status || 'new') === libState.status)
      .sort((a, b) => (b.lastPracticed || b.createdAt) - (a.lastPracticed || a.createdAt));
    list = items.length ? items.map(s => snippetCard(s, vmap.get(s.videoId))).join('') : emptyState(snippets.length === 0);
  } else {
    const counts = new Map();
    snippets.forEach(s => counts.set(s.videoId, (counts.get(s.videoId) || 0) + 1));
    const items = videos
      .filter(v => matchQ(v.title, v.notes, (v.tags || []).join(' '), v.sourceUrl))
      .filter(hasTag)
      .sort((a, b) => b.createdAt - a.createdAt);
    list = items.length ? items.map(v => videoCard(v, counts.get(v.id) || 0)).join('') : emptyState(videos.length === 0);
  }

  app.innerHTML = `
    ${topbar({ title: 'Salsa Snippets', actions: `<a class="iconbtn" href="#/settings" aria-label="Settings">${icon('gear')}</a>` })}
    <main class="page lib">
      <div class="seg">
        <button class="seg-b ${libState.tab === 'snippets' ? 'on' : ''}" data-tab="snippets">Snippets <span class="cnt">${snippets.length}</span></button>
        <button class="seg-b ${libState.tab === 'videos' ? 'on' : ''}" data-tab="videos">Videos <span class="cnt">${videos.length}</span></button>
      </div>
      <label class="search">${icon('search', 18)}<input type="search" placeholder="Search names, notes, tags…" value="${esc(libState.q)}"></label>
      <div class="chips filters">
        ${libState.tab === 'snippets' ? Object.entries(STATUS).map(([k, s]) => `<button class="chip ${s.cls} ${libState.status === k ? 'on' : ''}" data-status="${k}">${s.label}</button>`).join('') : ''}
        ${tags.map(t => `<button class="chip ${libState.tag && libState.tag.toLowerCase() === t.toLowerCase() ? 'on' : ''}" data-tag="${esc(t)}">#${esc(t)}</button>`).join('')}
      </div>
      <div class="list">${list}</div>
    </main>
    <button class="fab" aria-label="Add video">${icon('plus', 28)}<span>Add video</span></button>`;

  fillThumbs(app);
  app.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { libState.tab = b.dataset.tab; route(); }));
  app.querySelectorAll('[data-status]').forEach(b => b.addEventListener('click', () => { libState.status = libState.status === b.dataset.status ? null : b.dataset.status; route(); }));
  app.querySelectorAll('.filters [data-tag]').forEach(b => b.addEventListener('click', () => { libState.tag = libState.tag === b.dataset.tag ? null : b.dataset.tag; route(); }));
  const search = app.querySelector('.search input');
  let st;
  search.addEventListener('input', () => {
    clearTimeout(st);
    st = setTimeout(async () => {
      libState.q = search.value;
      const pos = search.selectionStart;
      await route();
      const s2 = app.querySelector('.search input');
      s2?.focus(); s2?.setSelectionRange(pos, pos);
    }, 250);
  });
  app.querySelector('.fab').addEventListener('click', addVideoFlow);
  app.querySelector('[data-empty-add]')?.addEventListener('click', addVideoFlow);
}

function emptyState(nothingYet) {
  if (!nothingYet) return `<p class="empty muted">Nothing matches your filters.</p>`;
  return `<div class="empty-hero">
    <div class="eh-ic">${icon('scissors', 40)}</div>
    <h2>Build your figure library</h2>
    <ol>
      <li>Save the dance video to Google Drive or your gallery.</li>
      <li>Tap <b>Add video</b> and pick it (Drive shows up in the picker), or share it to this app.</li>
      <li>Mark the start and end of each sequence you want to learn.</li>
      <li>Practice: loop it, slow it down, step frame by frame, mirror it.</li>
    </ol>
    <button class="btn primary" data-empty-add>${icon('plus', 20)} Add your first video</button>
  </div>`;
}

function statusChip(s) { const st = STATUS[s.status || 'new']; return `<span class="chip mini ${st.cls}">${st.label}</span>`; }
function tagChips(tags) { return (tags || []).slice(0, 4).map(t => `<span class="chip mini">#${esc(t)}</span>`).join(''); }

function snippetCard(s, v) {
  return `<a class="card" href="#/snippet/${s.id}">
    <div class="thumb" data-thumb="${s.id}" data-fallback="${s.videoId}"><span class="dur">${fmtLen(s.end - s.start)}</span></div>
    <div class="card-body">
      <div class="card-title">${esc(s.title)}</div>
      <div class="card-sub">${esc(v?.title || 'Unknown video')}${v && !v.hasLocal ? ' · <span class="warn">not on device</span>' : ''}</div>
      <div class="chips">${statusChip(s)}${s.reps ? `<span class="chip mini">${s.reps} reps</span>` : ''}${tagChips(s.tags)}</div>
    </div></a>`;
}

function videoCard(v, n) {
  return `<a class="card" href="#/video/${v.id}">
    <div class="thumb" data-thumb="${v.id}">${v.duration ? `<span class="dur">${fmt(v.duration, false)}</span>` : ''}</div>
    <div class="card-body">
      <div class="card-title">${esc(v.title)}</div>
      <div class="card-sub">${n} snippet${n === 1 ? '' : 's'}${v.hasLocal ? (v.size ? ` · ${fmtBytes(v.size)}` : '') : ' · <span class="warn">video file not on device</span>'}</div>
      <div class="chips">${tagChips(v.tags)}</div>
    </div></a>`;
}

// ---------------------------------------------------------------- video page (mark snippets)
async function renderVideo(alive, id) {
  const v = await db.get('videos', id);
  if (!alive()) return;
  if (!v) { location.hash = '#/'; return; }
  const [file, snippets, all] = await Promise.all([v.hasLocal ? loadVideoFile(id) : null, db.byIndex('snippets', 'videoId', id), allData()]);
  if (!alive()) return;
  if (v.hasLocal && !file) { v.hasLocal = false; await db.put('videos', v); }
  snippets.sort((a, b) => a.start - b.start);

  app.innerHTML = `
    ${topbar({ title: v.title, back: '#/', actions: `<button class="iconbtn" data-more aria-label="More">${icon('more')}</button>` })}
    <main class="page video-page">
      <div class="player-host"></div>
      ${file ? `<div class="save-bar"><span class="muted small sb-hint">Mark a start and an end, then save.</span><button class="btn primary save-snip" disabled>${icon('scissors', 18)} Save snippet</button></div>` : ''}
      <section>
        <h2 class="sec-h">Snippets in this video <span class="cnt">${snippets.length}</span></h2>
        <div class="list">${snippets.length ? snippets.map(s => `
          <div class="card row-card">
            <a class="thumb sm" data-thumb="${s.id}" data-fallback="${v.id}" href="#/snippet/${s.id}"><span class="dur">${fmtLen(s.end - s.start)}</span></a>
            <a class="card-body" href="#/snippet/${s.id}">
              <div class="card-title">${esc(s.title)}</div>
              <div class="card-sub">${fmt(s.start)} → ${fmt(s.end)}</div>
              <div class="chips">${statusChip(s)}${tagChips(s.tags)}</div>
            </a>
            ${file ? `<button class="iconbtn preview" data-id="${s.id}" title="Preview here">${icon('play', 20)}</button>` : ''}
          </div>`).join('') : '<p class="muted small">None yet.</p>'}</div>
      </section>
      <section class="details">
        <h2 class="sec-h">Details</h2>
        ${v.sourceUrl && file ? `<a class="btn ghost" href="${esc(v.sourceUrl)}" target="_blank" rel="noopener">${icon('link', 18)} Open original</a>` : ''}
        ${v.notes ? `<p class="notes">${esc(v.notes)}</p>` : ''}
        <div class="chips">${(v.tags || []).map(t => `<span class="chip mini">#${esc(t)}</span>`).join('')}</div>
        <p class="muted small">${v.fileName ? esc(v.fileName) + ' · ' : ''}${v.size ? fmtBytes(v.size) + ' · ' : ''}${v.width ? `${v.width}×${v.height} · ` : ''}${v.fps ? `${v.fps} fps` : 'fps detected on play'}</p>
      </section>
    </main>`;
  fillThumbs(app);

  let player = null, objUrl = null;
  const host = app.querySelector('.player-host');
  if (file) {
    objUrl = URL.createObjectURL(file);
    const saveBtn = app.querySelector('.save-snip');
    const hint = app.querySelector('.sb-hint');
    player = new Player(host, {
      src: objUrl, mode: 'edit', fps: v.fps, fpsKnown: !!v.fps, duration: v.duration,
      onRangeChange: (s, e) => {
        const ok = s != null && e != null;
        saveBtn.disabled = !ok;
        hint.textContent = ok ? `Snippet ${fmtLen(e - s)}` : s != null ? 'Now set the end.' : e != null ? 'Now set the start.' : 'Mark a start and an end, then save.';
      },
      onFps: async fps => { v.fps = fps; await db.put('videos', v); },
    });
    saveBtn.addEventListener('click', async () => {
      const { start, end } = player;
      if (start == null || end == null) return;
      player.pause();
      const res = await detailsSheet({
        heading: 'Save snippet', title: `Figure ${snippets.length + 1}`,
        allTags: allTagsOf(all.videos, all.snippets), saveLabel: 'Save snippet',
      });
      if (!res) return;
      const s = { id: uid(), videoId: v.id, start, end, ...res, status: 'new', reps: 0, speed: 0.5, mirror: false, createdAt: Date.now() };
      await db.put('snippets', s);
      const tb = await captureFrame(objUrl, start + Math.min(0.2, (end - start) / 2));
      if (tb) await db.put('thumbs', tb, s.id);
      toast('Snippet saved');
      route();
    });
    app.querySelectorAll('.preview').forEach(b => b.addEventListener('click', () => {
      const s = snippets.find(x => x.id === b.dataset.id);
      player.setRange(s.start, s.end);
      player.seekTo(s.start);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
  } else {
    host.innerHTML = `<div class="missing">
      <div class="eh-ic">${icon('cloud', 36)}</div>
      <p><b>The video file isn't on this device.</b><br><span class="muted">${v.fileName ? `Pick <i>${esc(v.fileName)}</i> again from Google Drive or your gallery.` : 'Pick the video from Google Drive or your gallery.'}</span></p>
      <button class="btn primary relink">${icon('upload', 18)} Choose video file</button>
      ${v.sourceUrl ? `<a class="btn ghost" href="${esc(v.sourceUrl)}" target="_blank" rel="noopener">${icon('link', 18)} Open original link</a>` : ''}
    </div>`;
    host.querySelector('.relink').addEventListener('click', () => relink(v));
  }

  app.querySelector('[data-more]').addEventListener('click', async () => {
    const choice = await menuSheet(v.title, [
      { id: 'edit', icon: 'edit', label: 'Edit name, tags, notes, link' },
      v.hasLocal ? { id: 'free', icon: 'cloud', label: 'Remove video file from phone (keep snippets)' } : { id: 'relink', icon: 'upload', label: 'Choose video file' },
      { id: 'delete', icon: 'trash', label: 'Delete video and its snippets', danger: true },
    ]);
    if (choice === 'edit') {
      const res = await detailsSheet({ heading: 'Video details', ...v, showSource: true, allTags: allTagsOf(all.videos, all.snippets) });
      if (res) { Object.assign(v, res, { updatedAt: Date.now() }); await db.put('videos', v); route(); }
    } else if (choice === 'free') {
      if (await confirmSheet('Remove file from phone?', 'Snippets and notes stay. You can re-attach the file from Google Drive any time.', 'Remove file', false)) {
        await deleteVideoFile(v.id); v.hasLocal = false; await db.put('videos', v); toast('File removed from phone'); route();
      }
    } else if (choice === 'relink') relink(v);
    else if (choice === 'delete') {
      if (await confirmSheet('Delete video?', `This deletes "${v.title}" and its ${snippets.length} snippet(s) from the app. Your copy in Google Drive is not touched.`)) {
        await deleteVideo(v); toast('Deleted'); location.hash = '#/';
      }
    }
  });

  return () => { player?.destroy(); if (objUrl) URL.revokeObjectURL(objUrl); };
}

async function relink(v) {
  const [file] = await pickFiles();
  if (!file) return;
  if (v.size && file.size !== v.size && !(await confirmSheet('Different file?', `This file (${fmtBytes(file.size)}) doesn't match the original (${fmtBytes(v.size)}). Snippet times may not line up. Use it anyway?`, 'Use it', false))) return;
  toast('Loading video…', 0);
  try { await attachFile(v, file); toast('Video attached'); route(); }
  catch (e) { toast(`Could not use this file: ${e.message}`, 5000); }
}

// ---------------------------------------------------------------- snippet page (practice)
async function renderSnippet(alive, id) {
  const s = await db.get('snippets', id);
  if (!alive()) return;
  if (!s) { location.hash = '#/'; return; }
  const v = await db.get('videos', s.videoId);
  const file = v?.hasLocal ? await loadVideoFile(v.id) : null;
  const siblings = v ? (await db.byIndex('snippets', 'videoId', v.id)).sort((a, b) => a.start - b.start) : [s];
  const all = await allData();
  if (!alive()) return;

  const idx = siblings.findIndex(x => x.id === s.id);
  const prev = siblings[idx - 1], next = siblings[idx + 1];

  app.innerHTML = `
    ${topbar({ title: s.title, back: '#/', actions: `<button class="iconbtn" data-more aria-label="More">${icon('more')}</button>` })}
    <main class="page snippet-page">
      <div class="player-host"></div>
      <div class="range-save" hidden><span class="muted small">Range changed</span><button class="btn sm ghost rs-undo">Undo</button><button class="btn sm primary rs-save">Save new range</button></div>
      <section class="snip-info">
        <div class="status-seg">${Object.entries(STATUS).map(([k, st]) => `<button class="chip ${st.cls} ${(s.status || 'new') === k ? 'on' : ''}" data-st="${k}">${st.label}</button>`).join('')}</div>
        <div class="chips">${(s.tags || []).map(t => `<span class="chip mini">#${esc(t)}</span>`).join('')}<span class="chip mini reps-chip">${s.reps || 0} reps total</span></div>
        <label class="notes-label">Notes<textarea class="notes-ta" rows="3" placeholder="Counts, leader/follower hints, what to watch…">${esc(s.notes || '')}</textarea></label>
        <div class="nav-snips">
          ${prev ? `<a class="btn ghost sm" href="#/snippet/${prev.id}">← ${esc(prev.title)}</a>` : '<span></span>'}
          ${next ? `<a class="btn ghost sm" href="#/snippet/${next.id}">${esc(next.title)} →</a>` : '<span></span>'}
        </div>
        <p class="muted small">From <a href="#/video/${v?.id}">${esc(v?.title || 'unknown video')}</a> · ${fmt(s.start)} → ${fmt(s.end)}
        ${v?.sourceUrl ? ` · <a href="${esc(v.sourceUrl)}" target="_blank" rel="noopener">original</a>` : ''}</p>
      </section>
    </main>`;

  const host = app.querySelector('.player-host');
  let player = null, objUrl = null, cleanupExtra = null;
  if (file) {
    objUrl = URL.createObjectURL(file);
    const saveBar = app.querySelector('.range-save');
    let saveTimer;
    const persist = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => db.put('snippets', s), 400); };
    player = new Player(host, {
      src: objUrl, mode: 'practice', start: s.start, end: s.end, duration: v.duration,
      fps: v.fps, fpsKnown: !!v.fps, speed: s.speed || 0.5, mirror: !!s.mirror,
      onPrefs: p => { s.speed = p.speed; s.mirror = p.mirror; persist(); },
      onLoop: () => {
        s.reps = (s.reps || 0) + 1; s.lastPracticed = Date.now();
        if ((s.status || 'new') === 'new') { s.status = 'learning'; syncStatus(); }
        app.querySelector('.reps-chip').textContent = `${s.reps} reps total`;
        persist();
      },
      onRangeChange: (a, b) => {
        saveBar.hidden = Math.abs(a - s.start) < 1e-4 && Math.abs(b - s.end) < 1e-4;
      },
      onFps: async fps => { v.fps = fps; await db.put('videos', v); },
    });
    app.querySelector('.rs-undo').addEventListener('click', () => { player.setRange(s.start, s.end); player.seekTo(s.start); });
    app.querySelector('.rs-save').addEventListener('click', async () => {
      s.start = player.start; s.end = player.end; await db.put('snippets', s);
      const tb = await captureFrame(objUrl, s.start + Math.min(0.2, (s.end - s.start) / 2));
      if (tb) { await db.put('thumbs', tb, s.id); dropThumb(s.id); }
      saveBar.hidden = true; player.setAdjust(false); toast('Range saved');
    });
    const ta = app.querySelector('.notes-ta');
    ta.addEventListener('input', () => { s.notes = ta.value; persist(); });
    cleanupExtra = () => { clearTimeout(saveTimer); db.put('snippets', s); };
  } else {
    host.innerHTML = `<div class="missing">
      <div class="eh-ic">${icon('cloud', 36)}</div>
      <p><b>The video for this snippet isn't on this device.</b><br><span class="muted">Re-attach it from Google Drive or your gallery.</span></p>
      ${v ? '<button class="btn primary relink">' + icon('upload', 18) + ' Choose video file</button>' : ''}
    </div>`;
    host.querySelector('.relink')?.addEventListener('click', () => relink(v));
    const ta = app.querySelector('.notes-ta');
    ta.addEventListener('change', () => { s.notes = ta.value; db.put('snippets', s); });
  }

  function syncStatus() {
    app.querySelectorAll('[data-st]').forEach(b => b.classList.toggle('on', b.dataset.st === (s.status || 'new')));
  }
  app.querySelectorAll('[data-st]').forEach(b => b.addEventListener('click', async () => {
    s.status = b.dataset.st; syncStatus(); await db.put('snippets', s);
  }));

  app.querySelector('[data-more]').addEventListener('click', async () => {
    const choice = await menuSheet(s.title, [
      { id: 'edit', icon: 'edit', label: 'Edit name, tags, notes' },
      ...(player ? [{ id: 'range', icon: 'range', label: 'Adjust start / end' }] : []),
      { id: 'video', icon: 'film', label: 'Open full video' },
      { id: 'delete', icon: 'trash', label: 'Delete snippet', danger: true },
    ]);
    if (choice === 'edit') {
      const res = await detailsSheet({ heading: 'Snippet details', ...s, allTags: allTagsOf(all.videos, all.snippets) });
      if (res) { Object.assign(s, res); await db.put('snippets', s); route(); }
    } else if (choice === 'range') player.setAdjust(true);
    else if (choice === 'video') location.hash = `#/video/${s.videoId}`;
    else if (choice === 'delete') {
      if (await confirmSheet('Delete snippet?', `"${s.title}" will be removed. The video stays in your library.`)) {
        await db.del('snippets', s.id); await db.del('thumbs', s.id); dropThumb(s.id);
        toast('Snippet deleted'); location.hash = '#/';
      }
    }
  });

  return () => { cleanupExtra?.(); player?.destroy(); if (objUrl) URL.revokeObjectURL(objUrl); };
}

// ---------------------------------------------------------------- settings
async function renderSettings(alive) {
  const [info, data] = await Promise.all([storageInfo(), allData()]);
  if (!alive()) return;
  const localCount = data.videos.filter(v => v.hasLocal).length;
  const localBytes = data.videos.filter(v => v.hasLocal).reduce((a, v) => a + (v.size || 0), 0);
  app.innerHTML = `
    ${topbar({ title: 'Settings', back: '#/' })}
    <main class="page settings">
      <section class="panel-card">
        <h2 class="sec-h">Library</h2>
        <p>${data.videos.length} videos · ${data.snippets.length} snippets</p>
        <p class="muted small">${localCount} video files on this phone (${fmtBytes(localBytes)}). Storage used ${fmtBytes(info.usage)} of ${fmtBytes(info.quota)} available to the app.</p>
        <p class="small">${info.persisted ? '✅ Storage is protected — Android won\'t clear it when space runs low.' : '⚠️ Storage not yet protected.'}</p>
        ${info.persisted ? '' : '<button class="btn ghost persist">Protect my library storage</button>'}
      </section>
      <section class="panel-card">
        <h2 class="sec-h">Backup</h2>
        <p class="muted small">The backup holds all snippets, notes, tags and thumbnails (not the video files — those live in your Google Drive). Save it to Drive now and then. After restoring, re-attach videos with “Choose video file”.</p>
        <div class="btn-row">
          <button class="btn primary export">${icon('download', 18)} Export backup</button>
          <button class="btn ghost import">${icon('upload', 18)} Restore backup</button>
        </div>
      </section>
      <section class="panel-card">
        <h2 class="sec-h">Practice</h2>
        <label class="switch"><input type="checkbox" class="pf-beep" ${prefs.get('beep', true) ? 'checked' : ''}><span>Beep during the countdown before each repetition</span></label>
        <label class="switch"><input type="checkbox" class="pf-pitch" ${prefs.get('preservePitch', true) ? 'checked' : ''}><span>Keep music pitch when slowed down</span></label>
      </section>
      <section class="panel-card help">
        <h2 class="sec-h">Tips</h2>
        <ul class="small">
          <li><b>Instagram reels:</b> save the reel to your phone or Google Drive (Instagram's own save/download or a downloader), then <i>Add video</i>. You can also share an Instagram link to this app to keep it as a "to download" reminder.</li>
          <li><b>On the video:</b> tap = play/pause, drag sideways = scrub, pinch = zoom on the feet, drag when zoomed = move.</li>
          <li><b>Frame buttons:</b> hold them to step continuously.</li>
          <li><b>Pause before rep</b> gives you time to get back into position — with a countdown beep.</li>
          <li><b>Mirror</b> flips the video so it matches what you see in the studio mirror.</li>
          <li>Turn the phone sideways or tap <i>Full</i> for a big picture with controls on the side.</li>
        </ul>
        <p class="muted small">Salsa Snippets ${APP_VERSION} · all data stays on this phone.</p>
      </section>
    </main>`;
  app.querySelector('.persist')?.addEventListener('click', async () => {
    const ok = await requestPersist();
    toast(ok ? 'Storage protected' : 'Android declined — installing the app to the home screen usually helps');
    route();
  });
  app.querySelector('.pf-beep').addEventListener('change', e => prefs.set('beep', e.target.checked));
  app.querySelector('.pf-pitch').addEventListener('change', e => prefs.set('preservePitch', e.target.checked));
  app.querySelector('.export').addEventListener('click', exportBackup);
  app.querySelector('.import').addEventListener('click', importBackup);
}

const blobToDataUrl = b => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
async function dataUrlToBlob(u) { return (await fetch(u)).blob(); }

async function exportBackup() {
  const { videos, snippets } = await allData();
  const thumbs = {};
  for (const x of [...videos, ...snippets]) {
    const b = await db.get('thumbs', x.id);
    if (b) thumbs[x.id] = await blobToDataUrl(b);
  }
  const json = JSON.stringify({ app: 'salsa-snippets', version: 1, exportedAt: new Date().toISOString(), videos, snippets, thumbs });
  const name = `salsa-snippets-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast(`Saved ${name} to Downloads — move it to Google Drive to keep it safe`, 5000);
}

async function importBackup() {
  const input = document.getElementById('backupPick');
  input.value = '';
  const file = await new Promise(r => { input.onchange = () => r(input.files[0]); input.click(); });
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'salsa-snippets') throw new Error('Not a Salsa Snippets backup');
    if (!(await confirmSheet('Restore backup?', `${data.videos.length} videos and ${data.snippets.length} snippets. Entries with the same ID are overwritten; nothing else is deleted.`, 'Restore', false))) return;
    for (const v of data.videos) {
      const existing = await db.get('videos', v.id);
      const hasFile = existing?.hasLocal && (await loadVideoFile(v.id));
      await db.put('videos', { ...v, hasLocal: !!hasFile });
    }
    for (const s of data.snippets) await db.put('snippets', s);
    for (const [id, u] of Object.entries(data.thumbs || {})) { await db.put('thumbs', await dataUrlToBlob(u), id); dropThumb(id); }
    toast('Backup restored');
    location.hash = '#/';
    route();
  } catch (e) {
    toast(`Restore failed: ${e.message}`, 5000);
  }
}

// ---------------------------------------------------------------- share target inbox
async function handleShareInbox() {
  const params = new URLSearchParams(location.search);
  if (!params.has('share')) return;
  history.replaceState(null, '', location.pathname + (location.hash || '#/'));
  if (!('caches' in window)) return;
  const cache = await caches.open('share-inbox');
  const metaRes = await cache.match(new URL('__share/meta', location.href).href);
  if (!metaRes) return;
  const meta = await metaRes.json();
  const files = [];
  for (let i = 0; i < meta.count; i++) {
    const r = await cache.match(new URL(`__share/${i}`, location.href).href);
    if (r) {
      const b = await r.blob();
      files.push(new File([b], decodeURIComponent(r.headers.get('x-file-name') || `shared-${i}.mp4`), { type: b.type || 'video/mp4' }));
    }
  }
  for (const k of await cache.keys()) await cache.delete(k);
  const link = meta.url || (String(meta.text || '').match(/https?:\/\/\S+/) || [])[0] || '';
  if (files.length) {
    const ids = await importFiles(files, { sourceUrl: link, title: meta.title });
    if (ids.length === 1) location.hash = `#/video/${ids[0]}`;
  } else if (link) {
    const host = (() => { try { return new URL(link).hostname.replace(/^www\./, ''); } catch { return 'link'; } })();
    const v = {
      id: uid(), title: meta.title || (host.includes('instagram') ? 'Instagram video' : `Video from ${host}`),
      tags: [], notes: meta.text && meta.text !== link ? meta.text : '', sourceUrl: link, fps: null, createdAt: Date.now(), hasLocal: false,
    };
    await db.put('videos', v);
    toast('Link saved — attach the video file when you have it', 4000);
    location.hash = `#/video/${v.id}`;
  }
}

// ---------------------------------------------------------------- boot
async function boot() {
  if ('serviceWorker' in navigator && !['localhost', '127.0.0.1'].includes(location.hostname)) {
    navigator.serviceWorker.register('sw.js').catch(e => console.warn('SW registration failed', e));
  }
  try { await handleShareInbox(); } catch (e) { console.error(e); }
  route();
}
boot();

// Debug/test hook (harmless in production).
window.__salsa = { importFiles, db };
