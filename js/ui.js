// Shared UI helpers: escaping, formatting, icons, toast, bottom sheets.

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function fmt(t, centis = true) {
  if (!Number.isFinite(t) || Math.abs(t) < 0.005) t = 0;
  const neg = t < 0; t = Math.abs(t);
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  const str = centis
    ? `${m}:${(Math.floor(s * 100) / 100).toFixed(2).padStart(5, '0')}`
    : `${m}:${String(Math.floor(s)).padStart(2, '0')}`;
  return (neg ? '-' : '') + str;
}

export const fmtLen = len => (len < 60 ? `${len.toFixed(1)} s` : fmt(len, false));

export function fmtBytes(b) {
  if (!b) return '0 MB';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(b) / Math.log(1024)));
  return `${(b / 1024 ** i).toFixed(i > 1 ? 1 : 0)} ${u[i]}`;
}

export function parseTags(str) {
  const seen = new Set();
  return String(str || '').split(',').map(t => t.trim()).filter(t => {
    const k = t.toLowerCase();
    if (!t || seen.has(k)) return false;
    seen.add(k); return true;
  });
}

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

const P = {
  play: '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/>',
  stepBack: '<path d="M6 5v14"/><path d="M19 5 9 12l10 7z" fill="currentColor"/>',
  stepFwd: '<path d="M18 5v14"/><path d="M5 5l10 7-10 7z" fill="currentColor"/>',
  restart: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 3v6h6"/>',
  loop: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
  mirror: '<path d="M12 3v18" stroke-dasharray="2 2.5"/><path d="M9 7 3 17h6z"/><path d="M15 7l6 10h-6z"/>',
  fullscreen: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  volume: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  mute: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M17 9l5 6M22 9l-5 6"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  more: '<circle cx="12" cy="5" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="19" r="1.6" fill="currentColor"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.1 8.1 20 20M8.1 15.9 20 4"/>',
  range: '<path d="M4 4v16M20 4v16M8 12h8M8 12l3-3M8 12l3 3M16 12l-3-3M16 12l-3 3"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  cloud: '<path d="M7 18a5 5 0 0 1-.6-10A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z"/>',
};

export function icon(name, size = 24) {
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
}

let toastTimer;
export function toast(msg, ms = 2400) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

export function openSheet(html) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-backdrop';
  wrap.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('open'));
  let resolve;
  const done = new Promise(r => (resolve = r));
  let closed = false;
  const close = val => {
    if (closed) return;
    closed = true;
    wrap.classList.remove('open');
    setTimeout(() => wrap.remove(), 220);
    resolve(val);
  };
  wrap.addEventListener('click', e => {
    if (e.target === wrap) return close(null);
    const b = e.target.closest('[data-close]');
    if (b) close(b.dataset.close || null);
  });
  return { el: wrap.querySelector('.sheet'), close, done };
}

export async function confirmSheet(title, msg, okLabel = 'Delete', danger = true) {
  const s = openSheet(`<h3>${esc(title)}</h3><p class="muted">${esc(msg)}</p>
    <div class="sheet-actions"><button class="btn ghost" data-close="">Cancel</button>
    <button class="btn ${danger ? 'danger' : 'primary'}" data-close="ok">${esc(okLabel)}</button></div>`);
  return (await s.done) === 'ok';
}

export function menuSheet(title, items) {
  const s = openSheet(`<h3>${esc(title)}</h3><div class="menu">${items.map(it =>
    `<button class="menu-item ${it.danger ? 'danger-text' : ''}" data-close="${esc(it.id)}">${icon(it.icon, 20)}<span>${esc(it.label)}</span></button>`).join('')}</div>`);
  return s.done;
}

// Form for snippet / video details. Resolves with values or null.
export function detailsSheet({ heading, title = '', tags = [], notes = '', sourceUrl = '', showSource = false, allTags = [], saveLabel = 'Save' }) {
  const s = openSheet(`<h3>${esc(heading)}</h3>
    <form class="form">
      <label>Name<input name="title" value="${esc(title)}" autocomplete="off" required></label>
      <label>Tags <span class="muted small">(comma separated)</span><input name="tags" value="${esc(tags.join(', '))}" autocomplete="off" placeholder="e.g. cross body lead, turn, shine"></label>
      ${allTags.length ? `<div class="chips suggest">${allTags.map(t => `<button type="button" class="chip" data-tag="${esc(t)}">+ ${esc(t)}</button>`).join('')}</div>` : ''}
      <label>Notes<textarea name="notes" rows="3" placeholder="Counts, lead hints, what to watch…">${esc(notes)}</textarea></label>
      ${showSource ? `<label>Original link <span class="muted small">(Instagram, YouTube…)</span><input name="sourceUrl" type="url" value="${esc(sourceUrl)}" placeholder="https://"></label>` : ''}
      <div class="sheet-actions"><button type="button" class="btn ghost" data-close="">Cancel</button><button class="btn primary" type="submit">${esc(saveLabel)}</button></div>
    </form>`);
  const form = s.el.querySelector('form');
  s.el.querySelectorAll('[data-tag]').forEach(b => b.addEventListener('click', () => {
    const cur = parseTags(form.tags.value);
    if (!cur.some(t => t.toLowerCase() === b.dataset.tag.toLowerCase())) cur.push(b.dataset.tag);
    form.tags.value = cur.join(', ');
  }));
  form.addEventListener('submit', e => {
    e.preventDefault();
    s.close({
      title: form.title.value.trim() || 'Untitled',
      tags: parseTags(form.tags.value),
      notes: form.notes.value.trim(),
      ...(showSource ? { sourceUrl: form.sourceUrl.value.trim() } : {}),
    });
  });
  setTimeout(() => { if (!title) form.title.focus(); }, 250);
  return s.done;
}

export const prefs = {
  get(k, d) { try { const v = localStorage.getItem('salsa:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('salsa:' + k, JSON.stringify(v)); } catch {} },
};
