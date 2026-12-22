// Moved whole out of audioSystem.js (FND-STRUCT-SPLIT-AUDIO): mining handlers/passes.
// Zero behaviour change — bodies are verbatim with the host passed in as `host`
// (this -> host); audioSystem keeps one-line delegating methods and the subscribe
// table below is what those delegations call.

import { MINE_BUS_PEAK, MINE_BED_FADE_IN_S, MINE_BED_PEAK, mineGrindLayers, MINE_HEAT_CRITICAL, MINE_HEAT_RELIEF, drillGrindMix, DRILL_GRIND_LOOP_ID, MINE_GRIND_PEAK, MINE_GRIND_LAYERS, MINE_BED_FADE_OUT_S } from './audioSystem.js';
import { getNoiseBuffer } from './synth.js';

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

export function updateMine(host, dt, now) {
    const rt = host.rt;
    if (!rt) return;
    const intent = host._refreshMineIntent();
    const ctx = rt.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = now == null ? ctx.currentTime : now;

    if (!intent.bedActive) {
      if (rt._mineBed || rt._mineGrind) host._stopMine(t);
      host._gcMineVoices(t);
      return;
    }

    host._ensureMineBed(t);
    host._ensureMineGrind();

    const duck = rt._mineArbiter ? rt._mineArbiter.ambienceDuck(host._wallClockMs()) : { bed: 1, grind: 1 };

    // --- mine bus envelope: the enter fade (<= 600 ms) and the live duck ---
    const busTarget = MINE_BUS_PEAK * intent.bedDuck;
    const bed = rt._mineBed;
    if (bed && !bed.faded) {
      bed.faded = true;
      try {
        rt._mineBus.gain.cancelScheduledValues(t);
        rt._mineBus.gain.setValueAtTime(0.0001, t);
        rt._mineBus.gain.linearRampToValueAtTime(Math.max(0.0001, busTarget), t + MINE_BED_FADE_IN_S);
        rt._mineBus.gain._mineLast = Math.max(0.0001, busTarget);
      } catch (_) {}
    } else if (rt._mineBus) {
      host._mineParam(rt._mineBus.gain, Math.max(0.0001, busTarget), t, 0.12);
    }
    if (rt._mineBedGain) {
      host._mineParam(rt._mineBedGain.gain, Math.max(0.0001, MINE_BED_PEAK * duck.bed), t, 0.09);
    }

    // --- distant settling creaks ---
    if (bed && t >= bed.creakAt) {
      host._mineCreak(t);
      bed.creakAt = t + 5.5 + host._mineRand() * 8.5;
    }

    // --- three-layer grind, crossfaded by the target cell's material ---
    const d = host.state && host.state.drill;
    const avatar = d && d.avatar;
    const target = avatar && avatar.drillTarget;
    const tile = target && d.field && d.field[target.col] && d.field[target.col][target.row];
    const gopts = rt._mineGrindOpts || (rt._mineGrindOpts = {});
    gopts.boring = !!(d && d.active && avatar && avatar.isDrilling && !avatar.drillBlocked);
    gopts.bore = tile && tile.maxHp > 0 ? 1 - (Number(tile.hp) || 0) / tile.maxHp : 0;
    gopts.heat = clamp((Number(d && d.drillTemp) || 0) / 100, 0, 1);
    gopts.energy = clamp((Number(d && d.drillEnergy) || 0) / 100, 0, 1);
    const mix = mineGrindLayers(tile, gopts, rt._mineGrindMix);
    rt._mineGrindMix = mix;
    host._applyMineGrind(mix, duck.grind, t);

    // --- derived heat edges: the whine on the way up, the relief hiss on the vent ---
    host._updateMineHeat(d);
    host._gcMineVoices(t);
  }

export function ensureMineBed(host, t) {
    const rt = host.rt, ctx = rt.ctx;
    if (rt._mineBed || !ctx || !rt._mineBedGain) return;
    // Low interior room tone: two detuned sub voices through a heavy lowpass, plus a slow band of
    // moving air. Muffled and close — you are inside a rock, not in a hangar.
    const roomA = ctx.createOscillator();
    roomA.type = 'triangle';
    roomA.frequency.value = 41;
    const roomB = ctx.createOscillator();
    roomB.type = 'sine';
    roomB.frequency.value = 61.5;
    const roomLp = ctx.createBiquadFilter();
    roomLp.type = 'lowpass';
    roomLp.frequency.value = 168;
    roomLp.Q.value = 0.8;
    const roomGain = ctx.createGain();
    roomGain.gain.value = 0.5;
    roomA.connect(roomLp); roomB.connect(roomLp);
    roomLp.connect(roomGain); roomGain.connect(rt._mineBedGain);

    const airSrc = ctx.createBufferSource();
    airSrc.buffer = getNoiseBuffer(ctx, rt._caches);
    airSrc.loop = true;
    airSrc.playbackRate.value = 0.62;
    const airLp = ctx.createBiquadFilter();
    airLp.type = 'lowpass';
    airLp.frequency.value = 296;
    airLp.Q.value = 0.4;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.20;
    airSrc.connect(airLp); airLp.connect(airGain); airGain.connect(rt._mineBedGain);

    try { roomA.start(t); roomB.start(t); airSrc.start(t); } catch (_) {}
    let seed = 0x9e3779b9;
    const rockId = String((host.state && host.state.drill && host.state.drill.asteroidId) || 'rock');
    for (let i = 0; i < rockId.length; i++) seed = ((seed * 31) + rockId.charCodeAt(i)) >>> 0;
    rt._mineBed = {
      nodes: [roomA, roomB, airSrc, roomLp, roomGain, airLp, airGain],
      sources: [roomA, roomB, airSrc],
      creakAt: t + 2.4,
      rngState: seed || 1,
      faded: false,
    };
    try {
      rt._mineBedGain.gain.cancelScheduledValues(t);
      rt._mineBedGain.gain.setValueAtTime(0.0001, t);
      rt._mineBedGain.gain.linearRampToValueAtTime(MINE_BED_PEAK, t + MINE_BED_FADE_IN_S);
    } catch (_) {}
  }

export function mineCreak(host, t) {
    const rt = host.rt, ctx = rt.ctx;
    if (!ctx || !rt._mineBedGain) return;
    const dur = 0.7 + host._mineRand() * 0.8;
    const top = 190 + host._mineRand() * 90;
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx, rt._caches);
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 7.5;
    const g = ctx.createGain();
    try {
      bp.frequency.setValueAtTime(top, t);
      bp.frequency.exponentialRampToValueAtTime(Math.max(60, top * 0.62), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.09, t + dur * 0.28);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    } catch (_) {}
    src.connect(bp); bp.connect(g); g.connect(rt._mineBedGain);
    try { src.start(t); src.stop(t + dur + 0.05); } catch (_) {}
    rt._mineVoices.push({ nodes: [src, bp, g], stopAt: t + dur + 0.15 });
  }

export function ensureMineGrind(host) {
    const rt = host.rt, ctx = rt.ctx;
    if (rt._mineGrind || !ctx || !rt._mineGrindGain) return;
    const layer = (build) => {
      const g = ctx.createGain();
      g.gain.value = 0.0001;
      g.connect(rt._mineGrindGain);
      return build(g);
    };
    const noiseSrc = (rate) => {
      const s = ctx.createBufferSource();
      s.buffer = getNoiseBuffer(ctx, rt._caches);
      s.loop = true;
      s.playbackRate.value = rate;
      return s;
    };
    // matrix — soft regolith: granular mid noise over a light rumble.
    const matrix = layer((g) => {
      const n = noiseSrc(1);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 760; bp.Q.value = 0.75;
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 72;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 190;
      const og = ctx.createGain(); og.gain.value = 0.35;
      n.connect(bp); bp.connect(g); o.connect(lp); lp.connect(og); og.connect(g);
      return { gain: g, sources: [n, o], rateNodes: [n], filter: bp, nodes: [n, bp, o, lp, og, g] };
    });
    // basalt — dense stone: heavy low churn, the mid scooped out.
    const basalt = layer((g) => {
      const n = noiseSrc(0.72);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 360; lp.Q.value = 1.1;
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 46;
      const olp = ctx.createBiquadFilter(); olp.type = 'lowpass'; olp.frequency.value = 130;
      const og = ctx.createGain(); og.gain.value = 0.42;
      n.connect(lp); lp.connect(g); o.connect(olp); olp.connect(og); og.connect(g);
      return { gain: g, sources: [n, o], rateNodes: [n], filter: lp, nodes: [n, lp, o, olp, og, g] };
    });
    // locked / exotic — the bit skating: bright metallic ring, no bite.
    const locked = layer((g) => {
      const n = noiseSrc(1.35);
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1750; hp.Q.value = 0.7;
      const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 322;
      const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 478;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2100; bp.Q.value = 5.5;
      const og = ctx.createGain(); og.gain.value = 0.22;
      n.connect(hp); hp.connect(g);
      o1.connect(bp); o2.connect(bp); bp.connect(og); og.connect(g);
      return { gain: g, sources: [n, o1, o2], rateNodes: [n], filter: hp, nodes: [n, hp, o1, o2, bp, og, g] };
    });
    const t = ctx.currentTime;
    for (const l of [matrix, basalt, locked]) for (const s of l.sources) { try { s.start(t); } catch (_) {} }
    rt._mineGrind = { matrix, basalt, locked };
    try {
      rt._mineGrindGain.gain.cancelScheduledValues(t);
      rt._mineGrindGain.gain.setValueAtTime(MINE_GRIND_PEAK, t);
    } catch (_) {}
  }

export function applyMineGrind(host, mix, grindDuck, t) {
    const rt = host.rt;
    const grind = rt._mineGrind;
    if (!grind) return;
    const duck = grindDuck == null ? 1 : grindDuck;
    for (const name of MINE_GRIND_LAYERS) {
      const l = grind[name];
      if (!l) continue;
      const target = mix.active ? Math.max(0.0001, mix.gain * mix.weights[name] * duck) : 0.0001;
      host._mineParam(l.gain.gain, target, t, 0.055);
      if (l.filter) host._mineParam(l.filter.frequency, mix.filterHz, t, 0.05);
      for (const s of l.rateNodes || []) {
        if (!s.playbackRate) continue;
        host._mineParam(s.playbackRate, mix.rate, t, 0.06);
      }
    }
  }

export function updateMineHeat(host, d) {
    const rt = host.rt;
    if (!d) { rt._mineHeatCritical = false; return; }
    const temp = Number(d.drillTemp) || 0;
    if (!rt._mineHeatCritical && (temp >= MINE_HEAT_CRITICAL || d.overheated)) {
      rt._mineHeatCritical = true;
      host._onMineCue('heatCritical', { temp });
    } else if (rt._mineHeatCritical && !d.overheated && temp <= MINE_HEAT_RELIEF) {
      rt._mineHeatCritical = false;
      host._onMineCue('ventRelief', { temp });
    }
  }

export function gcMineVoices(host, now) {
    const rt = host.rt;
    const list = rt._mineVoices;
    if (!list || list.length === 0) return;
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (v.stopAt > now) { list[w++] = v; continue; }
      for (const n of v.nodes) { try { n.disconnect(); } catch (_) {} }
    }
    list.length = w;
  }

export function stopMine(host, t) {
    const rt = host.rt, ctx = rt.ctx;
    if (!ctx) { host._teardownMine(); return; }
    const at = t == null ? ctx.currentTime : t;
    if (rt._mineBus) {
      try {
        rt._mineBus.gain.cancelScheduledValues(at);
        rt._mineBus.gain.setValueAtTime(Math.max(0.0001, rt._mineBus.gain.value), at);
        rt._mineBus.gain.exponentialRampToValueAtTime(0.0001, at + MINE_BED_FADE_OUT_S);
      } catch (_) {}
    }
    const bed = rt._mineBed;
    const grind = rt._mineGrind;
    // Forget the cached param targets while the layer nodes are still reachable, so a re-entered
    // mine re-asserts its whole mix instead of skipping writes that "already match".
    host._forgetMineParamCache();
    rt._mineBed = null;
    rt._mineGrind = null;
    const stopAt = at + MINE_BED_FADE_OUT_S + 0.05;
    const collect = [];
    if (bed) { for (const s of bed.sources) { try { s.stop(stopAt); } catch (_) {} } collect.push(...bed.nodes); }
    if (grind) {
      for (const name of MINE_GRIND_LAYERS) {
        const l = grind[name];
        if (!l) continue;
        for (const s of l.sources) { try { s.stop(stopAt); } catch (_) {} }
        collect.push(...l.nodes);
      }
    }
    if (collect.length) rt._mineVoices.push({ nodes: collect, stopAt: stopAt + 0.1 });
    host._resetMineRuntime();
  }

export function forgetMineParamCache(host) {
    const rt = host.rt;
    if (!rt) return;
    const forget = (n) => { if (n && n.gain) delete n.gain._mineLast; };
    forget(rt._mineBus); forget(rt._mineBedGain); forget(rt._mineGrindGain); forget(rt._mineCueGain);
    if (rt._mineGrind) {
      for (const name of MINE_GRIND_LAYERS) {
        const l = rt._mineGrind[name];
        if (!l) continue;
        forget(l.gain);
        if (l.filter && l.filter.frequency) delete l.filter.frequency._mineLast;
        for (const s of l.rateNodes || []) { if (s.playbackRate) delete s.playbackRate._mineLast; }
      }
    }
  }

export function updateDrillGrind(host) {
    const rt = host.rt;
    const mix = drillGrindMix(host.state && host.state.drill, rt._drillGrindMix);
    // PQ-130.08: inside the mine the three-layer grind bed (`_updateMine`) owns this voice. This
    // single-recipe loop stands down there so the two can never stack. It stays the grind for any
    // future non-mine deep-drill session.
    if (mix.active && typeof host._mineOwnsEar === 'function' && host._mineOwnsEar()) mix.active = false;
    // The pause menu must be quiet — the bed stands down while paused and re-derives on resume.
    if (rt._paused) mix.active = false;
    rt._wantDrillGrind = mix.active;

    if (!mix.active) {
      const current = rt.loops.drillGrind;
      if (current) {
        host._endLoopVoice(current);
        delete rt.loops.drillGrind;
      }
      return;
    }

    const ctx = rt.ctx;
    if (!ctx || ctx.state !== 'running') return;
    let voice = rt.loops.drillGrind;
    if (!voice) {
      voice = host._startLoopVoice(DRILL_GRIND_LOOP_ID, null, 0.4);
      if (!voice) return;
      voice.role = 'ambient';
      voice.busName = 'ambient';
      rt.loops.drillGrind = voice;
    }

    const now = ctx.currentTime;
    host._setParam(voice.gain.gain, mix.gain, now, 0.045);
    if (voice.filter) {
      host._setParam(voice.filter.frequency, mix.filterHz, now, 0.04);
    }
    for (const source of voice.sources || []) {
      if (!source.playbackRate) continue;
      host._setParam(source.playbackRate, mix.rate, now, 0.05);
    }
  }

export const mineUpdates = {
  _updateMine: updateMine,
  _ensureMineBed: ensureMineBed,
  _mineCreak: mineCreak,
  _ensureMineGrind: ensureMineGrind,
  _applyMineGrind: applyMineGrind,
  _updateMineHeat: updateMineHeat,
  _gcMineVoices: gcMineVoices,
  _stopMine: stopMine,
  _forgetMineParamCache: forgetMineParamCache,
  _updateDrillGrind: updateDrillGrind,
};
