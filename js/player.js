// Practice player: precise looping of a range, frame stepping, smooth scrubbing,
// speed control, mirror, pinch-zoom, pause-before-repetition with countdown.
import { icon, fmt, prefs } from './ui.js';

const SPEEDS = [0.25, 0.5, 0.75, 1];
const GAPS = [0, 2, 3, 5, 8];
const COMMON_FPS = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 90, 120];
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);

let audioCtx;
function beep(freq = 880, dur = 0.09) {
  if (!prefs.get('beep', true)) return;
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = freq; o.type = 'sine';
    g.gain.setValueAtTime(0.0001, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.35, audioCtx.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + dur + 0.02);
  } catch {}
}

export class Player {
  /**
   * opts: { src, mode: 'edit'|'practice', start, end, fps, fpsKnown, speed, mirror,
   *         onRangeChange(start,end), onLoop(reps), onFps(fps), onPrefs({speed,mirror}), onError(msg) }
   */
  constructor(root, opts) {
    this.root = root;
    this.o = opts;
    this.mode = opts.mode;
    this.start = opts.start ?? null;
    this.end = opts.end ?? null;
    this.fps = opts.fps || 30;
    this.fpsKnown = !!opts.fpsKnown;
    this.fpsSamples = [];
    this.speed = opts.speed || 1;
    this.mirror = !!opts.mirror;
    this.loop = true;
    this.gap = prefs.get('gap', 0);
    this.adjust = this.mode === 'edit';
    this.zoom = 1; this.panX = 0; this.panY = 0;
    this.target = null; this.pending = null; this.seeking = false;
    this.reps = 0;
    this.counting = false;
    this.dead = false;
    this.render();
    this.bind();
    this.v.muted = prefs.get('muted', false);
    this.v.preservesPitch = prefs.get('preservePitch', true);
    this.v.src = opts.src;
    this.requestWakeLock();
  }

  // ---------- geometry ----------
  duration() { return Number.isFinite(this.v.duration) ? this.v.duration : (this.o.duration || 0); }
  loopStart() { return this.start ?? 0; }
  loopEnd() { return this.end ?? this.duration(); }
  view() {
    const d = this.duration();
    if (this.mode === 'edit') return [0, d];
    if (!this.adjust) return [this.start, this.end];
    const pad = Math.max(2, (this.end - this.start) * 0.6);
    return [Math.max(0, this.start - pad), Math.min(d, this.end + pad)];
  }
  now() { return this.target ?? this.v.currentTime; }
  frameDur() { return 1 / this.fps; }

  // ---------- markup ----------
  render() {
    const practice = this.mode === 'practice';
    this.root.innerHTML = `
    <div class="player mode-${this.mode}">
      <div class="stage">
        <video playsinline preload="auto" disablepictureinpicture></video>
        <div class="countdown" hidden></div>
        <div class="badges"><span class="badge b-speed"></span><span class="badge b-rep" hidden></span></div>
        <button class="zoom-reset" hidden>Reset zoom</button>
        <div class="stage-msg" hidden></div>
      </div>
      <div class="panel">
        <div class="timeline"><div class="track">
          <div class="sel"></div><div class="head"></div>
          <div class="handle h-in" aria-label="Start"></div><div class="handle h-out" aria-label="End"></div>
        </div></div>
        <div class="times"><span class="t-cur"></span><span class="t-frame"></span><span class="t-len"></span></div>
        <div class="jog" title="Drag left/right to scrub"><div class="jog-ticks"></div><span>◀ drag to scrub ▶</span></div>
        <div class="row main-ctrls">
          <button class="ctl c-restart" title="Back to start (Home)">${icon('restart')}</button>
          <button class="ctl c-back" title="Previous frame (←)">${icon('stepBack')}</button>
          <button class="ctl big c-play" title="Play / pause (Space)">${icon('play', 34)}</button>
          <button class="ctl c-fwd" title="Next frame (→)">${icon('stepFwd')}</button>
          <button class="ctl c-loop on" title="Loop (L)">${icon('loop')}</button>
        </div>
        <div class="row speed-row">
          ${SPEEDS.map(s => `<button class="chip sp" data-s="${s}">${s === 1 ? '1×' : s}</button>`).join('')}
          <span class="sp-fine"><button class="chip sp-dn" title="Slower ([)">−</button><span class="sp-val"></span><button class="chip sp-up" title="Faster (])">+</button></span>
        </div>
        <div class="row tog-row">
          <button class="tog c-mirror" title="Mirror (M)">${icon('mirror', 20)}<span>Mirror</span></button>
          <button class="tog c-gap" title="Pause before each repetition">${icon('timer', 20)}<span class="gap-l"></span></button>
          <button class="tog c-mute" title="Sound">${icon('volume', 20)}<span>Sound</span></button>
          ${practice ? `<button class="tog c-adjust" title="Adjust start / end">${icon('range', 20)}<span>Adjust</span></button>` : ''}
          <button class="tog c-full" title="Fullscreen (F)">${icon('fullscreen', 20)}<span>Full</span></button>
        </div>
        <div class="range-ed" ${practice ? 'hidden' : ''}>
          <div class="re-col">
            <button class="btn sm mark-in">Set start here</button>
            <div class="nudge"><button class="chip" data-n="in:-1">−1f</button><button class="re-val re-in" title="Jump to start">–</button><button class="chip" data-n="in:1">+1f</button></div>
          </div>
          <div class="re-col">
            <button class="btn sm mark-out">Set end here</button>
            <div class="nudge"><button class="chip" data-n="out:-1">−1f</button><button class="re-val re-out" title="Jump to end">–</button><button class="chip" data-n="out:1">+1f</button></div>
          </div>
        </div>
      </div>
    </div>`;
    const q = s => this.root.querySelector(s);
    this.el = q('.player');
    this.v = q('video');
    this.stage = q('.stage');
    this.track = q('.track');
    this.els = {
      sel: q('.sel'), head: q('.head'), hin: q('.h-in'), hout: q('.h-out'),
      cur: q('.t-cur'), frame: q('.t-frame'), len: q('.t-len'),
      play: q('.c-play'), loop: q('.c-loop'), mirror: q('.c-mirror'), gap: q('.c-gap'), gapL: q('.gap-l'), mute: q('.c-mute'),
      adjust: q('.c-adjust'), spVal: q('.sp-val'), bSpeed: q('.b-speed'), bRep: q('.b-rep'),
      countdown: q('.countdown'), zoomReset: q('.zoom-reset'), msg: q('.stage-msg'),
      rangeEd: q('.range-ed'), reIn: q('.re-in'), reOut: q('.re-out'), jogTicks: q('.jog-ticks'), jog: q('.jog'),
    };
    this.updateSpeedUI(); this.updateToggles(); this.applyTransform();
  }

  // ---------- events ----------
  bind() {
    const v = this.v, E = this.els;
    v.addEventListener('loadedmetadata', () => {
      v.playbackRate = v.defaultPlaybackRate = this.speed;
      if (this.mode === 'practice') this.seekTo(this.start);
      else this.seekTo(this.start ?? 0);
      this.updateRangeUI();
    });
    v.addEventListener('error', () => this.showMsg('Cannot play this video on this device.'));
    v.addEventListener('seeking', () => { this.lastMT = null; });
    v.addEventListener('seeked', () => this.onSeeked());
    v.addEventListener('play', () => this.updatePlayIcon());
    v.addEventListener('pause', () => this.updatePlayIcon());
    v.addEventListener('ended', () => { if (this.mode === 'edit' && this.end == null) this.reachEnd(); });

    const on = (el, ev, fn) => el && el.addEventListener(ev, fn);
    on(E.play, 'click', () => this.toggle());
    on(this.root.querySelector('.c-restart'), 'click', () => { this.cancelCountdown(); this.seekTo(this.loopStart()); });
    this.holdRepeat(this.root.querySelector('.c-back'), () => this.step(-1));
    this.holdRepeat(this.root.querySelector('.c-fwd'), () => this.step(1));
    on(E.loop, 'click', () => { this.loop = !this.loop; this.updateToggles(); });
    on(E.mirror, 'click', () => this.setMirror(!this.mirror));
    on(E.gap, 'click', () => {
      this.gap = GAPS[(GAPS.indexOf(this.gap) + 1) % GAPS.length];
      prefs.set('gap', this.gap); this.updateToggles();
    });
    on(E.mute, 'click', () => { v.muted = !v.muted; prefs.set('muted', v.muted); this.updateToggles(); });
    on(E.adjust, 'click', () => this.setAdjust(!this.adjust));
    on(this.root.querySelector('.c-full'), 'click', () => this.toggleFullscreen());
    this.root.querySelectorAll('.sp').forEach(b => on(b, 'click', () => this.setSpeed(+b.dataset.s)));
    on(this.root.querySelector('.sp-dn'), 'click', () => this.setSpeed(this.speed - 0.05));
    on(this.root.querySelector('.sp-up'), 'click', () => this.setSpeed(this.speed + 0.05));
    on(E.zoomReset, 'click', () => { this.zoom = 1; this.panX = this.panY = 0; this.applyTransform(); });

    // range editing
    on(this.root.querySelector('.mark-in'), 'click', () => this.setRange(this.snap(this.now()), this.end));
    on(this.root.querySelector('.mark-out'), 'click', () => this.setRange(this.start, this.snap(this.now())));
    on(E.reIn, 'click', () => this.start != null && this.seekTo(this.start));
    on(E.reOut, 'click', () => this.end != null && this.seekTo(this.end - this.frameDur() / 2));
    this.root.querySelectorAll('[data-n]').forEach(b => this.holdRepeat(b, () => {
      const [which, d] = b.dataset.n.split(':');
      const f = this.frameDur() * +d;
      if (which === 'in' && this.start != null) { this.setRange(this.start + f, this.end); this.seekTo(this.start); }
      if (which === 'out' && this.end != null) { this.setRange(this.start, this.end + f); this.seekTo(this.end - this.frameDur() / 2); }
    }));

    this.bindTimeline();
    this.bindJog();
    this.bindStage();

    this.onKey = e => this.key(e);
    window.addEventListener('keydown', this.onKey);
    this.onVis = () => { if (document.visibilityState === 'visible') this.requestWakeLock(); else this.pause(); };
    document.addEventListener('visibilitychange', this.onVis);

    this.onFsChange = () => this.el.classList.toggle('is-full', document.fullscreenElement === this.el);
    document.addEventListener('fullscreenchange', this.onFsChange);

    const tick = () => { if (this.dead) return; this.tick(); this.raf = requestAnimationFrame(tick); };
    this.raf = requestAnimationFrame(tick);
    this.watchFrames();
  }

  holdRepeat(btn, fn) {
    if (!btn) return;
    let t1, t2;
    const stop = () => { clearTimeout(t1); clearInterval(t2); };
    btn.addEventListener('pointerdown', e => {
      e.preventDefault();
      fn();
      t1 = setTimeout(() => { t2 = setInterval(fn, 90); }, 380);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => btn.addEventListener(ev, stop));
    btn.addEventListener('click', e => e.preventDefault());
  }

  bindTimeline() {
    const posToTime = x => {
      const r = this.track.getBoundingClientRect();
      const [a, b] = this.view();
      return a + clamp((x - r.left) / r.width, 0, 1) * (b - a);
    };
    let drag = null, wasPlaying = false;
    this.track.addEventListener('pointerdown', e => {
      e.preventDefault();
      try { this.track.setPointerCapture(e.pointerId); } catch {}
      const h = e.target.closest('.handle');
      drag = h ? (h.classList.contains('h-in') ? 'in' : 'out') : 'head';
      wasPlaying = !this.v.paused; this.pause();
      move(e);
    });
    const move = e => {
      if (!drag) return;
      const t = posToTime(e.clientX);
      if (drag === 'head') this.seekTo(t);
      else if (drag === 'in') { this.setRange(this.snap(t), this.end); this.seekTo(this.start); }
      else { this.setRange(this.start, this.snap(t)); this.seekTo(this.end - this.frameDur() / 2); }
    };
    this.track.addEventListener('pointermove', move);
    const up = () => { if (!drag) return; const d = drag; drag = null; if (wasPlaying && d === 'head') this.play(); };
    this.track.addEventListener('pointerup', up);
    this.track.addEventListener('pointercancel', up);
  }

  bindJog() {
    const jog = this.els.jog;
    let lastX = null, jt = 0, offset = 0, wasPlaying = false;
    jog.addEventListener('pointerdown', e => {
      e.preventDefault();
      try { jog.setPointerCapture(e.pointerId); } catch {}
      lastX = e.clientX; jt = this.now();
      wasPlaying = !this.v.paused; this.pause();
      jog.classList.add('active');
    });
    jog.addEventListener('pointermove', e => {
      if (lastX == null) return;
      const dx = e.clientX - lastX; lastX = e.clientX;
      const [a, b] = this.view();
      jt += dx * ((b - a) / (jog.clientWidth * 2.5));
      jt = clamp(jt, a, b);
      this.seekTo(jt);
      offset += dx;
      this.els.jogTicks.style.backgroundPositionX = `${offset}px`;
    });
    const up = () => { if (lastX == null) return; lastX = null; jog.classList.remove('active'); if (wasPlaying) this.play(); };
    jog.addEventListener('pointerup', up);
    jog.addEventListener('pointercancel', up);
  }

  bindStage() {
    const st = this.stage;
    const pts = new Map();
    let g = null; // gesture state
    const center = () => { const r = st.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; };
    st.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      try { st.setPointerCapture(e.pointerId); } catch {}
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) {
        g = { type: 'tap', x0: e.clientX, y0: e.clientY, t0: performance.now(), lastX: e.clientX, lastY: e.clientY, jt: this.now(), wasPlaying: !this.v.paused };
      } else if (pts.size === 2) {
        const [p1, p2] = [...pts.values()];
        const c = center();
        g = { type: 'pinch', d0: Math.hypot(p1.x - p2.x, p1.y - p2.y) || 1, z0: this.zoom,
          mx0: (p1.x + p2.x) / 2 - c.x, my0: (p1.y + p2.y) / 2 - c.y, px0: this.panX, py0: this.panY };
      }
    });
    st.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId) || !g) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (g.type === 'pinch' && pts.size >= 2) {
        const [p1, p2] = [...pts.values()];
        const c = center();
        const z = clamp(g.z0 * Math.hypot(p1.x - p2.x, p1.y - p2.y) / g.d0, 1, 5);
        const mx = (p1.x + p2.x) / 2 - c.x, my = (p1.y + p2.y) / 2 - c.y;
        this.zoom = z;
        this.panX = mx - (g.mx0 - g.px0) * (z / g.z0);
        this.panY = my - (g.my0 - g.py0) * (z / g.z0);
        this.applyTransform();
        return;
      }
      const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
      if (g.type === 'tap' && Math.hypot(dx, dy) > 10) {
        g.type = this.zoom > 1.01 ? 'pan' : (Math.abs(dx) > Math.abs(dy) ? 'scrub' : 'none');
        if (g.type === 'scrub') this.pause();
      }
      if (g.type === 'pan') {
        this.panX += e.clientX - g.lastX; this.panY += e.clientY - g.lastY;
        this.applyTransform();
      } else if (g.type === 'scrub') {
        const [a, b] = this.view();
        g.jt = clamp(g.jt + (e.clientX - g.lastX) * ((b - a) / (st.clientWidth * 1.5)), a, b);
        this.seekTo(g.jt);
      }
      g.lastX = e.clientX; g.lastY = e.clientY;
    });
    const up = e => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (!g) return;
      if (g.type === 'tap' && pts.size === 0 && performance.now() - g.t0 < 350) this.toggle();
      if (g.type === 'scrub' && pts.size === 0 && g.wasPlaying) this.play();
      if (pts.size === 0) g = null;
      else if (g.type === 'pinch') g = { type: 'none' };
    };
    st.addEventListener('pointerup', up);
    st.addEventListener('pointercancel', up);
  }

  key(e) {
    if (e.target?.closest?.('input, textarea, select, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.querySelector('.sheet-backdrop')) return;
    const k = e.key;
    const handled = () => e.preventDefault();
    if (k === ' ' || k === 'k') { this.toggle(); handled(); }
    else if (k === 'ArrowLeft') { e.shiftKey ? this.seekTo(this.now() - 1) : this.step(-1); handled(); }
    else if (k === 'ArrowRight') { e.shiftKey ? this.seekTo(this.now() + 1) : this.step(1); handled(); }
    else if (k === ',') { this.step(-1); handled(); }
    else if (k === '.') { this.step(1); handled(); }
    else if (k === '[') this.setSpeed(this.speed - 0.05);
    else if (k === ']') this.setSpeed(this.speed + 0.05);
    else if (k === 'Home') { this.seekTo(this.loopStart()); handled(); }
    else if (k === 'm') this.setMirror(!this.mirror);
    else if (k === 'l') { this.loop = !this.loop; this.updateToggles(); }
    else if (k === 'f') this.toggleFullscreen();
    else if (k === 'i' && this.adjust) this.setRange(this.snap(this.now()), this.end);
    else if (k === 'o' && this.adjust) this.setRange(this.start, this.snap(this.now()));
  }

  // ---------- transport ----------
  toggle() { if (this.counting || !this.v.paused) this.pause(); else this.play(); }

  play() {
    const t = this.now(), s = this.loopStart(), e = this.loopEnd();
    const atEnd = t >= e - this.frameDur() * 0.6;
    if (t < s - 0.001 || atEnd) this.seekTo(s);
    const fromStart = atEnd || Math.abs(this.now() - s) < this.frameDur() * 1.5;
    if (this.gap > 0 && fromStart) this.countdown(this.gap).then(ok => ok && this.v.play().catch(() => {}));
    else this.v.play().catch(() => {});
  }

  pause() { this.cancelCountdown(); if (!this.v.paused) this.v.pause(); }

  reachEnd() {
    this.v.pause();
    this.reps++;
    this.els.bRep.hidden = false;
    this.els.bRep.textContent = `Rep ${this.reps}`;
    this.o.onLoop?.(this.reps);
    if (!this.loop) { this.seekTo(this.loopEnd() - this.frameDur() / 2); return; }
    this.seekTo(this.loopStart());
    if (this.gap > 0) this.countdown(this.gap).then(ok => ok && this.v.play().catch(() => {}));
    else this.v.play().catch(() => {});
  }

  countdown(sec) {
    this.cancelCountdown();
    this.counting = true;
    this.updatePlayIcon();
    const el = this.els.countdown;
    el.hidden = false;
    let n = sec;
    return new Promise(resolve => {
      this.cdResolve = resolve;
      const show = () => {
        el.textContent = n;
        el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
        if (n <= 3) beep(n === 1 ? 660 : 520);
      };
      show();
      this.cdTimer = setInterval(() => {
        n--;
        if (n <= 0) { this.endCountdown(); beep(990, 0.14); resolve(true); }
        else show();
      }, 1000);
    });
  }
  endCountdown() { clearInterval(this.cdTimer); this.counting = false; this.els.countdown.hidden = true; this.cdResolve = null; this.updatePlayIcon(); }
  cancelCountdown() { if (!this.counting) return; const r = this.cdResolve; this.endCountdown(); r?.(false); }

  step(dir) {
    this.pause();
    const fps = this.fps;
    const k = Math.floor(this.now() * fps + 1e-3);
    this.seekTo((k + dir + 0.5) / fps);
  }

  snap(t) {
    // Snap to a frame boundary so start/end line up exactly with frames.
    return Math.round(t * this.fps) / this.fps;
  }

  // Coalescing seek: only one seek in flight; always jumps to the latest requested time.
  seekTo(t) {
    const d = this.duration();
    t = clamp(t, 0, Math.max(0, d - 0.001));
    this.target = t;
    this.pending = t;
    if (!this.seeking) this.flushSeek();
    this.paint(t);
  }
  flushSeek() {
    if (this.pending == null) return;
    this.seeking = true;
    const t = this.pending; this.pending = null;
    this.v.currentTime = t;
    clearTimeout(this.seekTimer);
    this.seekTimer = setTimeout(() => this.onSeeked(), 700);
  }
  onSeeked() {
    clearTimeout(this.seekTimer);
    this.seeking = false;
    if (this.pending != null) this.flushSeek();
    else this.target = null;
  }

  setSpeed(s) {
    s = Math.round(clamp(s, 0.1, 2) * 100) / 100;
    this.speed = s;
    this.v.playbackRate = this.v.defaultPlaybackRate = s;
    this.updateSpeedUI();
    this.o.onPrefs?.({ speed: s, mirror: this.mirror });
  }
  setMirror(m) {
    this.mirror = m;
    this.applyTransform(); this.updateToggles();
    this.o.onPrefs?.({ speed: this.speed, mirror: m });
  }
  setAdjust(a) {
    this.adjust = a;
    this.els.rangeEd.hidden = !a;
    this.updateToggles(); this.updateRangeUI();
  }

  setRange(s, e) {
    const d = this.duration(), min = Math.max(this.frameDur() * 2, 0.1);
    if (s != null) s = clamp(s, 0, d);
    if (e != null) e = clamp(e, 0, d);
    if (s != null && e != null && e - s < min) {
      if (e !== this.end) e = Math.min(d, s + min); else s = Math.max(0, e - min);
    }
    this.start = s; this.end = e;
    this.updateRangeUI();
    this.o.onRangeChange?.(s, e);
  }

  // ---------- frame-rate detection ----------
  watchFrames() {
    if (!this.v.requestVideoFrameCallback) return;
    const cb = (now, meta) => {
      if (this.dead) return;
      if (!this.fpsKnown && this.lastMT != null && !this.v.paused && !this.seeking) {
        const d = meta.mediaTime - this.lastMT;
        if (d > 0.004 && d < 0.2) this.fpsSamples.push(d);
        if (this.fpsSamples.length >= 40) this.computeFps();
      }
      this.lastMT = meta.mediaTime;
      this.v.requestVideoFrameCallback(cb);
    };
    this.v.requestVideoFrameCallback(cb);
  }
  computeFps() {
    const s = this.fpsSamples.sort((a, b) => a - b);
    const d = s[Math.floor(s.length * 0.2)];
    let fps = 1 / d;
    const near = COMMON_FPS.find(f => Math.abs(f - fps) / f < 0.04);
    fps = near || Math.round(fps);
    this.fpsKnown = true;
    this.fpsSamples = [];
    if (Math.abs(fps - this.fps) > 0.01) { this.fps = fps; this.o.onFps?.(fps); }
  }

  // ---------- rendering ----------
  tick() {
    if (!this.v.paused && !this.counting && this.v.readyState >= 2) {
      const t = this.v.currentTime;
      if (this.end != null && t >= this.end - this.frameDur() * 0.5) this.reachEnd();
      else if (this.start != null && t < this.start - 0.25 && this.mode === 'practice') this.seekTo(this.start);
    }
    this.paint(this.now());
  }

  paint(t) {
    const [a, b] = this.view();
    const span = Math.max(b - a, 0.001);
    const pct = x => `${clamp((x - a) / span, 0, 1) * 100}%`;
    this.els.head.style.left = pct(t);
    const E = this.els;
    const practice = this.mode === 'practice';
    const base = practice ? this.start : 0;
    const len = practice ? this.end - this.start : this.duration();
    const rel = t - base;
    const totalF = Math.max(1, Math.round(len * this.fps));
    const f = clamp(Math.floor(rel * this.fps + 1e-3) + 1, 1, totalF);
    const s1 = fmt(rel), s2 = `frame ${f} / ${totalF}`, s3 = fmt(len);
    if (s1 !== this._s1) { E.cur.textContent = s1; this._s1 = s1; }
    if (s2 !== this._s2) { E.frame.textContent = s2; this._s2 = s2; }
    if (s3 !== this._s3) { E.len.textContent = s3; this._s3 = s3; }
  }

  updateRangeUI() {
    const [a, b] = this.view();
    const span = Math.max(b - a, 0.001);
    const pct = x => `${clamp((x - a) / span, 0, 1) * 100}%`;
    const E = this.els;
    const s = this.start, e = this.end;
    const showHandles = this.adjust;
    E.hin.hidden = !(showHandles && s != null);
    E.hout.hidden = !(showHandles && e != null);
    if (s != null) E.hin.style.left = pct(s);
    if (e != null) E.hout.style.left = pct(e);
    const ss = s ?? (e != null ? 0 : null), ee = e ?? (s != null ? this.duration() : null);
    E.sel.hidden = ss == null;
    if (ss != null) { E.sel.style.left = pct(ss); E.sel.style.width = `calc(${pct(ee)} - ${pct(ss)})`; }
    E.reIn.textContent = s != null ? fmt(s) : '–';
    E.reOut.textContent = e != null ? fmt(e) : '–';
    this.paint(this.now());
  }

  updatePlayIcon() {
    const playing = !this.v.paused || this.counting;
    this.els.play.innerHTML = icon(playing ? 'pause' : 'play', 34);
    this.el.classList.toggle('playing', playing);
  }

  updateSpeedUI() {
    const s = this.speed;
    this.els.spVal.textContent = `${s.toFixed(2)}×`;
    this.els.bSpeed.textContent = `${s}×`;
    this.els.bSpeed.classList.toggle('dim', s === 1);
    this.root.querySelectorAll('.sp').forEach(b => b.classList.toggle('on', +b.dataset.s === s));
  }

  updateToggles() {
    const E = this.els;
    E.loop.classList.toggle('on', this.loop);
    E.mirror.classList.toggle('on', this.mirror);
    E.gap.classList.toggle('on', this.gap > 0);
    E.gapL.textContent = this.gap > 0 ? `Pause ${this.gap}s` : 'No pause';
    E.mute.classList.toggle('on', !this.v.muted);
    E.mute.innerHTML = `${icon(this.v.muted ? 'mute' : 'volume', 20)}<span>${this.v.muted ? 'Muted' : 'Sound'}</span>`;
    E.adjust?.classList.toggle('on', this.adjust);
  }

  applyTransform() {
    const r = this.stage.getBoundingClientRect();
    const maxX = ((this.zoom - 1) * r.width) / 2, maxY = ((this.zoom - 1) * r.height) / 2;
    this.panX = clamp(this.panX, -maxX, maxX);
    this.panY = clamp(this.panY, -maxY, maxY);
    this.v.style.transform = `translate(${this.panX}px, ${this.panY}px) scale(${this.zoom}) scaleX(${this.mirror ? -1 : 1})`;
    this.els.zoomReset.hidden = this.zoom <= 1.01;
  }

  showMsg(m) { this.els.msg.hidden = false; this.els.msg.textContent = m; this.o.onError?.(m); }

  async toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await this.el.requestFullscreen({ navigationUI: 'hide' });
    } catch {}
  }

  async requestWakeLock() {
    try {
      if ('wakeLock' in navigator && document.visibilityState === 'visible' && !this.dead) {
        this.wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch {}
  }

  destroy() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.cancelCountdown();
    clearTimeout(this.seekTimer);
    window.removeEventListener('keydown', this.onKey);
    document.removeEventListener('visibilitychange', this.onVis);
    document.removeEventListener('fullscreenchange', this.onFsChange);
    if (document.fullscreenElement === this.el) document.exitFullscreen().catch(() => {});
    try { this.wakeLock?.release(); } catch {}
    this.v.pause();
    this.v.removeAttribute('src');
    this.v.load();
  }
}
