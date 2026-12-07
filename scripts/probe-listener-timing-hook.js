// LISTENER-TIMING page hook for scripts/probe-owner-baseline.mjs
//   (--page-hook=scripts/probe-listener-timing-hook.js). HITCH-HUNT-2, 2026-11-30.
// Measurement only. It names the owner of a long main-thread task the slow-apply ring can only
// see as a whole: which bus listener ran long, and inside the presentation owners (render, audio,
// ui, vfx, feel, HUDs, spaceBg) which method.
//
//   listeners  every bus listener registered at hook time is timed per call (the bus's own listener
//              Set is swapped for one whose forEach hands the dispatcher a timing wrapper; add/delete
//              still see the original function, so on/off keep working)
//   methods    every function on the named owners (own + prototype chain) is wrapped; calls >= 4 ms
//              are recorded with their nesting depth, so a 200 ms listener resolves to its method
//   frames     rAF deltas >= 50 ms with the mode, so a long frame can be lined up with the calls
//
// Rows ride the baseline recorder's drain into raw.ndjson as `listenerTiming`.
(() => {
  if (window.__lt) return 'already';
  const SF = window.SF;
  const bus = SF && SF.bus;
  const table = bus && bus._listeners;
  if (!table || typeof table.forEach !== 'function') return 'no-bus-table';
  const now = () => performance.now();
  const S = SF.state;
  const H = { rows: new Map(), slow: [], methods: [], frames: [], wrappedEvents: 0, wrappedMethods: 0 };
  window.__lt = H;
  const SLOW_LISTENER_MS = 4;
  const SLOW_METHOD_MS = 4;
  const label = (fn) => {
    let src = '';
    try { src = Function.prototype.toString.call(fn).replace(/\s+/g, ' ').slice(0, 160); } catch (_) { src = '?'; }
    return `${fn.name || '(anon)'} :: ${src}`;
  };
  let depth = 0;
  const wrappers = new WeakMap();
  const wrapListener = (event, fn) => {
    let byEvent = wrappers.get(fn);
    if (!byEvent) { byEvent = new Map(); wrappers.set(fn, byEvent); }
    let w = byEvent.get(event);
    if (w) return w;
    const key = `${event} | ${label(fn)}`;
    w = function timedListener(payload, ev) {
      const t0 = now();
      depth++;
      try { return fn.call(this, payload, ev); } finally {
        depth--;
        const ms = now() - t0;
        let r = H.rows.get(key);
        if (!r) { r = { event, key, calls: 0, totalMs: 0, maxMs: 0 }; H.rows.set(key, r); }
        r.calls++; r.totalMs += ms; if (ms > r.maxMs) r.maxMs = ms;
        if (ms >= SLOW_LISTENER_MS && H.slow.length < 4000) {
          H.slow.push({ t: +t0.toFixed(1), ms: +ms.toFixed(1), event, key, mode: S.mode, wave: S.run ? S.run.wave : null });
        }
      }
    };
    byEvent.set(event, w);
    return w;
  };
  class TimedSet extends Set {
    forEach(cb, thisArg) {
      const event = this.__ltEvent;
      return super.forEach((fn) => cb.call(thisArg, wrapListener(event, fn), fn, this));
    }
  }
  // The bus filters these hot combat events per listener by mode (listenerModes keyed by the
  // ORIGINAL function); a wrapper would miss that lookup and fire every listener in every mode.
  // They are left untouched so the hook never changes who hears what.
  const MODE_SCOPED = new Set(['physics:impact', 'projectile:hit', 'combat:damage', 'entity:killed',
    'entity:destroyed', 'entity:destroyedBatch', 'entity:spawned', 'entity:spawnedBatch', 'combat:fire']);
  const events = [];
  table.forEach((set, event) => {
    if (MODE_SCOPED.has(event)) return;
    if (!(set instanceof Set) || set instanceof TimedSet) return;
    const timed = new TimedSet(set);
    timed.__ltEvent = event;
    table.set(event, timed);
    events.push(event);
  });
  // Mark every swapped event's cached dispatch snapshot dirty so the next emit re-snapshots
  // through TimedSet.forEach.
  const noop = () => {};
  for (const event of events) { try { bus.on(event, noop)(); } catch (_) { /* best effort */ } }
  H.wrappedEvents = events.length;

  const wrapMethods = (owner, ownerName) => {
    if (!owner || typeof owner !== 'object') return;
    const seen = new Set();
    let proto = owner;
    while (proto && proto !== Object.prototype) {
      for (const name of Object.getOwnPropertyNames(proto)) {
        if (seen.has(name) || name === 'constructor') continue;
        seen.add(name);
        const d = Object.getOwnPropertyDescriptor(proto, name);
        if (!d || typeof d.value !== 'function' || d.get || d.set) continue;
        if (proto === owner && (!d.writable || !d.configurable)) continue;
        const orig = d.value;
        const tag = `${ownerName}.${name}`;
        const w = function timedMethod(...args) {
          const t0 = now();
          const myDepth = depth++;
          try { return orig.apply(this, args); } finally {
            depth--;
            const ms = now() - t0;
            if (ms >= SLOW_METHOD_MS && H.methods.length < 8000) {
              H.methods.push({ t: +t0.toFixed(1), ms: +ms.toFixed(1), m: tag, d: myDepth, mode: S.mode });
            }
          }
        };
        try {
          Object.defineProperty(owner, name, { value: w, writable: true, configurable: true, enumerable: false });
          H.wrappedMethods++;
        } catch (_) { /* frozen owner: skip */ }
      }
      proto = Object.getPrototypeOf(proto);
    }
  };
  const reg = SF.registry;
  for (const name of ['render', 'audio', 'ui', 'vfx', 'feel', 'survivalHud', 'swarmJuiceHud', 'crucibleFocus', 'sectorArrivalPlate']) {
    let sys = null;
    try { sys = reg && reg.get ? reg.get(name) : null; } catch (_) { sys = null; }
    wrapMethods(sys, name);
  }
  try { wrapMethods(S.render && S.render.spaceBg, 'spaceBg'); } catch (_) { /* optional */ }
  // Named three.js entry points only (identity checks elsewhere compare other prototype methods,
  // e.g. Material.prototype.onBeforeCompile, so the whole prototype is never wrapped).
  const wrapNamed = (owner, names, ownerName) => {
    if (!owner) return;
    for (const name of names) {
      const orig = owner[name];
      if (typeof orig !== 'function') continue;
      const tag = `${ownerName}.${name}`;
      const w = function timedNamed(...args) {
        const t0 = now();
        const myDepth = depth++;
        try { return orig.apply(this, args); } finally {
          depth--;
          const ms = now() - t0;
          if (ms >= SLOW_METHOD_MS && H.methods.length < 8000) H.methods.push({ t: +t0.toFixed(1), ms: +ms.toFixed(1), m: tag, d: myDepth, mode: S.mode });
        }
      };
      try { owner[name] = w; H.wrappedMethods++; } catch (_) { /* frozen: skip */ }
    }
  };
  try {
    const T = SF.THREE;
    if (T) {
      wrapNamed(T.Material && T.Material.prototype, ['dispose'], 'Material');
      wrapNamed(T.BufferGeometry && T.BufferGeometry.prototype, ['dispose'], 'BufferGeometry');
      wrapNamed(T.WebGLRenderTarget && T.WebGLRenderTarget.prototype, ['dispose'], 'RenderTarget');
      wrapNamed(T.Material && T.Material.prototype, ['setValues'], 'Material');
      wrapNamed(T.Object3D && T.Object3D.prototype, ['add', 'remove'], 'Object3D');
      wrapNamed(T.EventDispatcher && T.EventDispatcher.prototype, ['dispatchEvent'], 'EventDispatcher');
    }
    const gl = S.render && S.render.renderer;
    wrapNamed(gl, ['render', 'compile', 'setRenderTarget', 'initRenderTarget', 'initTexture'], 'gl');
  } catch (_) { /* optional */ }

  let last = 0;
  const loop = (t) => {
    if (last && t - last >= 50 && H.frames.length < 4000) {
      H.frames.push({ t: +last.toFixed(1), dt: +(t - last).toFixed(1), mode: S.mode, veil: S.render && S.render.loadSession?.veil?.holdsSim === true });
    }
    last = t;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  H.drain = () => {
    const top = [...H.rows.values()].filter((r) => r.maxMs >= 2).sort((a, b) => b.maxMs - a.maxMs).slice(0, 60)
      .map((r) => ({ event: r.event, key: r.key.slice(0, 220), calls: r.calls, totalMs: +r.totalMs.toFixed(1), maxMs: +r.maxMs.toFixed(1) }));
    return { slow: H.slow.splice(0), methods: H.methods.splice(0), frames: H.frames.splice(0), top };
  };
  const bl = window.__bl;
  if (bl && typeof bl.drain === 'function') {
    const inner = bl.drain;
    bl.drain = () => { const out = inner(); try { out.listenerTiming = H.drain(); } catch (err) { out.listenerTiming = { error: String(err) }; } return out; };
  }
  return `installed events=${H.wrappedEvents} methods=${H.wrappedMethods}`;
})()
