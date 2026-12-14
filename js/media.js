// Video probing and frame capture helpers.

function loadMeta(src) {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'metadata';
    const timer = setTimeout(() => fail(new Error('Timed out reading video')), 15000);
    const done = () => { clearTimeout(timer); };
    const fail = e => { done(); v.removeAttribute('src'); v.load(); reject(e); };
    v.addEventListener('error', () => fail(new Error('This video format cannot be played on this device')));
    v.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(v.duration)) { done(); resolve(v); return; }
      // Some recordings (e.g. WebM) report Infinity until we seek to the end.
      v.addEventListener('durationchange', function h() {
        if (Number.isFinite(v.duration)) { v.removeEventListener('durationchange', h); done(); v.currentTime = 0; resolve(v); }
      });
      v.currentTime = 1e9;
    });
    v.src = src;
  });
}

export async function probe(src) {
  const v = await loadMeta(src);
  const info = { duration: v.duration, width: v.videoWidth, height: v.videoHeight };
  v.removeAttribute('src'); v.load();
  return info;
}

export function captureFrame(src, t, maxW = 480) {
  return new Promise(resolve => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    let finished = false;
    const fin = b => {
      if (finished) return;
      finished = true;
      v.removeAttribute('src'); v.load();
      resolve(b);
    };
    v.addEventListener('loadeddata', () => {
      const d = Number.isFinite(v.duration) ? v.duration : t + 1;
      v.currentTime = Math.min(Math.max(0, t), Math.max(0, d - 0.05));
    }, { once: true });
    v.addEventListener('seeked', () => {
      try {
        const r = Math.min(1, maxW / (v.videoWidth || maxW));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(v.videoWidth * r));
        c.height = Math.max(1, Math.round(v.videoHeight * r));
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        c.toBlob(b => fin(b), 'image/jpeg', 0.8);
      } catch { fin(null); }
    }, { once: true });
    v.addEventListener('error', () => fin(null));
    setTimeout(() => fin(null), 10000);
    v.src = src;
  });
}
