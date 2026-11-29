// The existing ORRERY face, with a small worker-owned progress layer. The cinematic is untouched.
import { createLoadingProgressModel } from '../loadingProgressModel.js';
import { createBootRingWorker } from './bootRingWorker.js';
import { insignia } from './insignia.js';
const mounted = new WeakMap();
const NS = 'http://www.w3.org/2000/svg';
const noop = () => {};
const EMPTY = { set: noop, mark: noop, report: noop, start: noop, stop: noop, finish: noop,
  destroy: noop, subscribe: () => noop, snapshot: () => ({ shown: 0 }), ready: Promise.resolve(false) };
const clock = () => globalThis.performance?.now?.() ?? Date.now();
function element(doc, name, attrs) {
  const el = doc.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}
function point(r, degrees) {
  const a = degrees * Math.PI / 180;
  return [88 + r * Math.sin(a), 88 - r * Math.cos(a)];
}

/** One instance is shared by the lightweight entry and the full loading presenter. */
export function mountBootRing(document, overlay) {
  if (!overlay || typeof document?.createElementNS !== 'function') return EMPTY;
  if (mounted.has(overlay)) return mounted.get(overlay);
  const row = overlay.querySelector?.('.boot-progress-row');
  if (!row || typeof document.createElement !== 'function') return EMPTY;
  overlay.classList.add('boot-overlay--orrery');
  row.removeAttribute('aria-hidden');
  const host = document.defaultView || globalThis;
  const scheduleNet = typeof host.setTimeout === 'function' ? host.setTimeout.bind(host) : setTimeout;
  const clearNet = typeof host.clearTimeout === 'function' ? host.clearTimeout.bind(host) : clearTimeout;
  const model = createLoadingProgressModel();
  const listeners = new Set(), marked = new Set();
  const shell = document.createElement('div');
  shell.className = 'boot-instrument';
  shell.setAttribute('role', 'progressbar');
  shell.setAttribute('aria-label', 'Startup progress, estimated within each loading stage');
  shell.setAttribute('aria-valuemin', '0'); shell.setAttribute('aria-valuemax', '100');
  const svg = element(document, 'svg', { class: 'boot-ring', viewBox: '0 0 176 208', 'aria-hidden': 'true' });
  const emblem = document.createElement('img');
  emblem.className = 'boot-ring__emblem boot-ring__emblem-layer';
  emblem.alt = ''; emblem.setAttribute('aria-hidden', 'true');
  try { emblem.src = new URL('assets/ui/emblem/orrery-emblem.svg', document.baseURI).href; } catch { /* probes */ }
  // The bezel is one instrument with the emblem face: cut by the same hand, from the same centre
  // (design/frontend/ORRERY.md §5). A graduation band closed by two rings, every eighth cut long, and
  // the four cardinal cuts given over to sight bubbles. It replaces four unrelated rings — ticks, two
  // sets of arcs, diamonds — that were placed by eye and never quite met the face they framed.
  const bezel = insignia(88, 88), majors = [], minors = [];
  for (let i = 0; i < 96; i++) {
    if (i % 24 === 0) continue; // the cardinal sight takes this cut's place
    const a = i * 3.75, long = i % 8 === 0;
    (long ? majors : minors).push(bezel.path([bezel.at(long ? 70.5 : 74.5, a), bezel.at(79, a)]));
  }
  const grad = element(document, 'g', { class: 'boot-ring__grad' });
  grad.append(element(document, 'path', { d: minors.join(' '), 'stroke-width': '.5' }),
    element(document, 'path', { d: majors.join(' '), 'stroke-width': '.9' }));
  const rim = element(document, 'g', { class: 'boot-ring__bezel' });
  rim.append(element(document, 'circle', { cx: 88, cy: 88, r: 82.5, 'stroke-width': '1.3' }),
    element(document, 'circle', { cx: 88, cy: 88, r: 70.5, 'stroke-width': '.9' }));
  for (let i = 0; i < 4; i++) {
    const [x, y] = bezel.at(74.8, i * 90);
    rim.append(element(document, 'circle', { cx: x.toFixed(2), cy: y.toFixed(2), r: 2.5 }));
  }
  const track = element(document, 'circle', { cx: 88, cy: 88, r: 60, class: 'boot-ring__track' });
  const live = element(document, 'g', { class: 'boot-ring__fallback' });
  const attrs = { cx: 88, cy: 88, r: 60, pathLength: 1, transform: 'rotate(-90 88 88)', 'stroke-dasharray': '0 1' };
  const bloom = element(document, 'circle', { ...attrs, class: 'boot-ring__bloom' });
  const fill = element(document, 'circle', { ...attrs, class: 'boot-ring__fill' });
  const marks = element(document, 'g', { class: 'boot-ring__marks' });
  const head = element(document, 'circle', { r: 2.2, cx: 88, cy: 24, class: 'boot-ring__head' });
  const percent = element(document, 'text', { x: 88, y: 198, class: 'boot-ring__percent', 'text-anchor': 'middle' });
  percent.textContent = '0%';
  live.append(bloom, fill, marks, head, percent);
  svg.append(grad, rim, track, live);
  const canvas = document.createElement('canvas');
  canvas.className = 'boot-ring-layer'; canvas.setAttribute('aria-hidden', 'true');
  shell.append(emblem, svg, canvas); row.insertBefore(shell, row.firstChild);
  let worker = null, workerReady = false, running = false, disposed = false;
  let frame = null, netTimer = null, lastRafPaint = -Infinity;
  let lastNotify = -Infinity, lastAria = -Infinity, lastPaint = -1, lastSample = null;
  let epoch = 0;
  let stage = { id: 'boot-modules', progress: 0, ceiling: .14 };
  let resolveReady;
  const ready = new Promise((resolve) => { resolveReady = resolve; });
  let motionQuery = null, contrastQuery = null, observer = null, motion = null;
  try { motionQuery = host.matchMedia?.('(prefers-reduced-motion: reduce)');
    contrastQuery = host.matchMedia?.('(forced-colors: active)'); } catch { /* optional */ }
  const readMotion = () => !!(motionQuery?.matches || document.documentElement?.classList?.contains('sf-reduce-motion'));
  const updateMotion = () => {
    const next = readMotion(); if (next === motion) return;
    motion = next; model.setReduced(motion); worker?.post({ type: 'motion', reduced: motion });
  };
  function fallback() {
    workerReady = false; shell.classList.remove('boot-instrument--worker');
    // Never touch the transferred canvas context; SVG is an independent, already-painted fallback.
    worker?.destroy(); worker = null; lastPaint = -1; paint(clock()); resolveReady(false);
  }
  function paint(t) {
    const f = model.tick(t);
    if (!workerReady && Math.abs(f - lastPaint) > .00005) {
      lastPaint = f;
      const dash = `${f.toFixed(5)} 1`;
      fill.setAttribute('stroke-dasharray', dash); bloom.setAttribute('stroke-dasharray', dash);
      bloom.style.opacity = String(.25 + .75 * f * f);
      const [x, y] = point(64, f * 360);
      head.setAttribute('cx', x.toFixed(3)); head.setAttribute('cy', y.toFixed(3));
      percent.textContent = model.format();
    }
    if (t - lastAria >= 500) {
      lastAria = t;
      const value = Math.floor(f * 1000) / 10;
      shell.setAttribute('aria-valuenow', String(value));
      shell.setAttribute('aria-valuetext', `${model.format()} — ${stage.label || 'Loading'}`);
    }
    if (t - lastNotify >= 100) {
      lastNotify = t;
      for (const listener of listeners) { try { listener(f, model.format()); } catch { /* decoration */ } }
    }
  }
  function loop(t) {
    frame = null;
    if (disposed || !running || document.hidden) return;
    lastRafPaint = t;
    paint(t);
    // Forward the vsync beat: the worker paints in-step with presentation instead
    // of free-running on its own timer, so the needle sweeps without visible hops.
    if (workerReady) worker?.post({ type: 'frame' });
    frame = host.requestAnimationFrame?.(loop) ?? null;
  }
  // Timer net for the main-thread fallback paint: rAF alone can stall on an occluded
  // window (or be absent entirely) while the loading shell is still the visible
  // picture — and then the SVG ring only moved when a stage reported, reading as
  // frozen behind a long gate. paint() is idempotent (dash/aria/notify guards inside
  // collapse a timer tick that lands right after a vsync one), so this only moves the
  // needle when vsync is not delivering.
  function netTick() {
    netTimer = null;
    if (disposed || !running || document.hidden) return;
    if (clock() - lastRafPaint >= 120) paint(clock());
    if (netTimer === null && !disposed && running) netTimer = scheduleNet(netTick, 100);
  }
  function pauseClock() {
    if (frame !== null) host.cancelAnimationFrame?.(frame);
    frame = null;
    if (netTimer !== null) clearNet(netTimer);
    netTimer = null;
    worker?.post({ type: 'pause' });
  }
  function startClock() {
    if (disposed || !running || document.hidden) return;
    worker?.post({ type: 'resume' });
    if (frame === null && host.requestAnimationFrame) frame = host.requestAnimationFrame(loop);
    if (netTimer === null) { lastRafPaint = clock(); netTimer = scheduleNet(netTick, 100); }
  }
  function mark(value, forward = true) {
    const key = Math.round(Math.max(0, Math.min(.997, Number(value) || 0)) * 200);
    if (!key || marked.has(key)) return;
    marked.add(key);
    if (forward) worker?.post({ type: 'mark', value });
    const a = key / 200 * 360;
    marks.append(element(document, 'path', { d: `M${point(57, a).join(' ')}L${point(69, a).join(' ')}` }));
  }
  const visibility = () => { if (document.hidden) pauseClock(); else startClock(); };
  const contrastChanged = () => { if (contrastQuery?.matches) fallback(); };
  const api = {
    mounted: true,
    ready,
    report(next = {}, { reset = false } = {}) {
      if (disposed) return;
      if (reset) { epoch++; marked.clear(); marks.replaceChildren(); lastPaint = -1; lastSample = null; }
      stage = next; model.report(next, clock(), reset); updateMotion(); mark(next.progress, false);
      worker?.post({ type: 'stage', stage: next, reset, epoch });
      if (!running || document.hidden) worker?.post({ type: 'pause' });
      if (!host.requestAnimationFrame) model.adopt(Number(next.progress) || 0);
      paint(clock());
    },
    set(value) { model.adopt(Number(value)); worker?.post({ type: 'set', value }); paint(clock()); }, // legacy hooks
    mark,
    finish() { model.finish(); worker?.post({ type: 'finish' }); },
    start() { if (!disposed) { running = true; updateMotion(); startClock(); } },
    stop() { running = false; pauseClock(); },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    snapshot() { return { ...model.snapshot(), workerReady, running, workerSample: lastSample }; },
    destroy() {
      if (disposed) return; api.stop(); disposed = true;
      worker?.destroy(); worker = null; resolveReady(false); listeners.clear();
      document.removeEventListener?.('visibilitychange', visibility);
      motionQuery?.removeEventListener?.('change', updateMotion);
      contrastQuery?.removeEventListener?.('change', contrastChanged);
      observer?.disconnect(); shell.remove(); mounted.delete(overlay);
    },
  };
  mounted.set(overlay, api);
  updateMotion(); model.report(stage, clock()); paint(clock());
  if (!contrastQuery?.matches) {
    let fontUrl;
    try { fontUrl = new URL('styles/fonts/archivo-var-latin-standard-normal.woff2', document.baseURI).href; } catch { /* probes */ }
    worker = createBootRingWorker(canvas, { stage, reduced: motion, fontUrl,
      onReady() {
        if (disposed) return;
        workerReady = true; shell.classList.add('boot-instrument--worker'); resolveReady(true);
        if (!running || document.hidden) worker?.post({ type: 'pause' });
      },
      onSample(sample) { if (sample.epoch !== epoch) return; lastSample = sample; model.adopt(sample.shown); },
      onFailure: fallback,
    });
  }
  if (!worker) resolveReady(false);
  document.addEventListener?.('visibilitychange', visibility);
  motionQuery?.addEventListener?.('change', updateMotion);
  contrastQuery?.addEventListener?.('change', contrastChanged);
  if (typeof host.MutationObserver === 'function' && document.documentElement) {
    observer = new host.MutationObserver(updateMotion);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  }
  return api;
}
