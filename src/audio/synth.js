// src/audio/synth.js — 100% Web Audio synthesis primitives for the audio system.
// No audio files, no three, no DOM. Pure node-graph helpers: a shared white-noise
// buffer, an ADSR envelope helper, biquad builders, and a recipe-driven one-shot/loop
// voice player feeding a voice pool. Consumed by src/audio/audioSystem.js.
//
// Recipe shape (from src/data/audioRecipes.js, RECIPES[]):
//   { id, category, type:'oscillator'|'noise_filtered'|'noise_burst'|'continuous_oscillator'|'layered',
//     baseFreq, freqMod?, freqSweep?[from,to], sweepTimeS?, noiseColor?, wave?,
//     gainEnvelope:{attack,sustain,release}, filterType?, filterFreq?, filterQ?,
//     lfoRate?, lfoDepth?, filterSweep?[from,to] over sweepTimeS (noise types),
//     pitchRange?[lo,hi], layers?[ids], gainMult?, filterFreqMult?,
//     distortionAmount?, distortionCurve?:'softclip'|'tanh', dopplerEnabled?,
//     subBass?{startFreq,endFreq,dur,gain}, transientClick?{gain}, sampleMult?, parts?[part] }
//
// A part is one more voice inside the same hit: a delayed knock, a run of ticks, a sub drop.
// It names its own type, pitch, filter and envelope, plus delayS, gain (relative to its recipe)
// and repeatCount/repeatIntervalS. It shares the recipe's pitch draw and inherits nothing else.
//
// Every gain applies once. A leaf's peak is the call's peak times the gainMult of each recipe
// from the root down to it. Sub-bass and click gains are relative to that leaf's envelope, so a
// voice keeps its shape at any level and a baked replay equals the live voice.

import { RECIPES } from '../data/audioRecipes.js';

const TWO_PI = Math.PI * 2;
const MAX_VOLLEY_LAYERS = 4;

// Default oscillator wave per recipe type / category (recipes don't always specify `wave`).
function waveFor(recipe) {
  if (recipe.wave) return recipe.wave;
  switch (recipe.category) {
    case 'weapon': return 'sawtooth';
    case 'ui': return 'sine';
    default: return 'sine';
  }
}

/** One shared 2s white-noise buffer, lazily built at the context sample rate. */
export function getNoiseBuffer(ctx, cache) {
  if (cache.noise && cache.noise.sampleRate === ctx.sampleRate) return cache.noise;
  const len = Math.max(1, Math.floor(ctx.sampleRate * 2));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const ch = buf.getChannelData(0);
  // Deterministic-ish white noise (cosmetic, Math.random allowed for VFX/audio).
  for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
  cache.noise = buf;
  return buf;
}

function makeNoiseSource(ctx, cache, loop) {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx, cache);
  src.loop = !!loop;
  return src;
}

/**
 * ADSR on a GainNode's gain param. Linear attack/decay, exponential release tail
 * (never to exactly 0 — avoids clicks). Returns { stopAt } — when the voice should
 * be torn down. For sustaining (loop) voices pass sustainHold=true; caller releases later.
 */
export function applyEnvelope(param, t0, peak, env, sustainHold) {
  const a = Math.max(0.001, env.attack || 0.005);
  const s = env.sustain == null ? 0 : env.sustain;
  const r = Math.max(0.01, env.release || 0.05);
  const d = Math.max(0.005, env.decay || 0.04);
  const decayTo = peak * (s > 0 ? s : 0.0001);
  param.cancelScheduledValues(t0);
  param.setValueAtTime(0.0001, t0);
  param.linearRampToValueAtTime(peak, t0 + a);
  // decay toward sustain (or toward release if no sustain)
  const dEnd = t0 + a + d;
  param.linearRampToValueAtTime(Math.max(0.0001, decayTo), dEnd);
  if (sustainHold) {
    // hold at sustain level; release handled later by releaseVoice()
    return { stopAt: Infinity, releaseDur: r, peak };
  }
  // transient: schedule exponential release after the decay
  const relStart = dEnd;
  param.exponentialRampToValueAtTime(0.0001, relStart + r);
  return { stopAt: relStart + r + 0.02, releaseDur: r, peak };
}

/** Release a held (sustaining) voice's gain to silence over the recipe release time. */
export function releaseEnvelope(param, t1, releaseDur) {
  const r = Math.max(0.01, releaseDur || 0.1);
  let cur = 0.0001;
  try { cur = Math.max(0.0001, param.value); } catch (_) { cur = 0.0001; }
  param.cancelScheduledValues(t1);
  param.setValueAtTime(cur, t1);
  param.exponentialRampToValueAtTime(0.0001, t1 + r);
  return t1 + r + 0.02;
}

function makeFilter(ctx, recipe, freqMult) {
  if (!recipe.filterType) return null;
  const f = ctx.createBiquadFilter();
  f.type = recipe.filterType;
  f.frequency.value = Math.max(20, (recipe.filterFreq || 1000) * (freqMult || 1));
  if (recipe.filterQ != null) f.Q.value = recipe.filterQ;
  return f;
}

export const DISTORTION_CURVE_SOFTCLIP = 'softclip';
export const DISTORTION_CURVE_TANH = 'tanh';

/**
 * Amounts are authored against a named curve. Untagged recipes keep the pre-QoL
 * cheap soft-clip so existing `distortionAmount` values do not silently remap.
 */
export function resolveDistortionCurve(kind) {
  return kind === DISTORTION_CURVE_TANH ? DISTORTION_CURVE_TANH : DISTORTION_CURVE_SOFTCLIP;
}

/** Pre-QoL cheap soft-clip: k = clamp(amount,0,1)*50, y = (1+k)x / (1+k|x|). */
export function sampleSoftclip(x, amount) {
  const k = Math.max(0, Math.min(1, amount)) * 50;
  return (1 + k) * x / (1 + k * Math.abs(x));
}

/** Analog tanh saturation: drive = 1 + clamp(amount,0,2)*4, peak-normalized. */
export function sampleTanhSaturation(x, amount) {
  const k = Math.max(0, Math.min(2, amount));
  const drive = 1 + k * 4;
  const norm = Math.tanh(drive);
  return Math.tanh(x * drive) / norm;
}

export function buildDistortionCurve(amount, curveKind) {
  const kind = resolveDistortionCurve(curveKind);
  const n = 1024;
  const curve = new Float32Array(n);
  const sample = kind === DISTORTION_CURVE_TANH ? sampleTanhSaturation : sampleSoftclip;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = sample(x, amount);
  }
  return curve;
}

function makeDistortion(ctx, amount, cache, curveKind) {
  const kind = resolveDistortionCurve(curveKind);
  const k = kind === DISTORTION_CURVE_TANH
    ? Math.max(0, Math.min(2, amount))
    : Math.max(0, Math.min(1, amount));
  const key = 'dist_' + kind + '_' + k.toFixed(2);
  if (cache[key]) {
    const ws = ctx.createWaveShaper();
    ws.curve = cache[key];
    ws.oversample = '2x';
    return ws;
  }
  const curve = buildDistortionCurve(amount, kind);
  cache[key] = curve;
  const ws = ctx.createWaveShaper();
  ws.curve = curve;
  ws.oversample = '2x';
  return ws;
}

function ensureRecipeById(caches) {
  if (caches.recipeById) return caches.recipeById;
  caches.recipeById = {};
  for (const r of RECIPES) caches.recipeById[r.id] = r;
  return caches.recipeById;
}

function randomInRange(range) {
  if (!range || range.length < 2) return 1;
  const lo = range[0], hi = range[1];
  return lo + Math.random() * (hi - lo);
}

function mergeLayerRecipe(parent, layer) {
  return {
    ...layer,
    gainEnvelope: parent.gainEnvelope || layer.gainEnvelope,
    subBass: parent.subBass || layer.subBass,
    transientClick: parent.transientClick || layer.transientClick,
    filterFreqMult: (parent.filterFreqMult || 1) * (layer.filterFreqMult || 1),
    filterType: parent.filterType || layer.filterType,
    filterFreq: parent.filterFreq != null ? parent.filterFreq : layer.filterFreq,
    filterQ: parent.filterQ != null ? parent.filterQ : layer.filterQ,
    distortionAmount: parent.distortionAmount != null ? parent.distortionAmount : layer.distortionAmount,
    distortionCurve: parent.distortionCurve || layer.distortionCurve,
    pitchRange: layer.pitchRange || parent.pitchRange,
    delayS: layer.delayS,
  };
}

export function pickRate(recipe, opts = {}) {
  // Doppler and other authored rates lock the voice. A random pitchRange on top of that
  // wobbles the sample away from the closing-speed shift.
  if (opts.lockRate) return opts.rate == null ? 1 : opts.rate;
  const base = opts.rate == null ? 1 : opts.rate;
  // An explicit non-unity rate overrides the recipe's pitchRange. A cue-container take is not
  // authored pitch, though: it rides along while the recipe's own per-play pitchRange still varies.
  if (base !== 1 && opts.rateIsVariation !== true) return base;
  if (recipe.pitchRange) return base * randomInRange(recipe.pitchRange);
  return base;
}

function buildRecipeVoice(ctx, recipe, dest, t0, rate, detune, peak, freqMult, caches) {
  const isLoop = recipe.type === 'continuous_oscillator' || recipe.type === 'continuous_noise';
  const env = recipe.gainEnvelope || { attack: 0.005, sustain: 0, release: 0.08 };
  const vGain = ctx.createGain();
  vGain.gain.value = 0.0001;
  const tail = applyEnvelope(vGain.gain, t0, peak, env, isLoop);

  const filter = makeFilter(ctx, recipe, freqMult);
  const dist = recipe.distortionAmount
    ? makeDistortion(ctx, recipe.distortionAmount, caches, recipe.distortionCurve)
    : null;

  // chain: sources -> (dist) -> (filter) -> vGain -> dest
  let chainIn = vGain;
  if (filter) { filter.connect(vGain); chainIn = filter; }
  if (dist) { dist.connect(chainIn); chainIn = dist; }
  vGain.connect(dest);

  const sources = [];
  const extra = [];
  const nodes = [vGain];
  if (filter) nodes.push(filter);
  if (dist) nodes.push(dist);

  function addOsc(freq, type) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = Math.max(1, freq);
    if (detune) o.detune.value = detune;
    o.connect(chainIn);
    sources.push(o);
    return o;
  }

  const t = recipe.type;
  if (t === 'oscillator' || t === 'continuous_oscillator') {
    const base = (recipe.baseFreq || 440) * rate;
    const o = addOsc(base, waveFor(recipe));
    // frequency sweep / glide
    if (recipe.freqSweep && recipe.sweepTimeS) {
      const from = recipe.freqSweep[0] * rate, to = recipe.freqSweep[1] * rate;
      o.frequency.setValueAtTime(Math.max(1, from), t0);
      o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t0 + recipe.sweepTimeS);
    }
    // vibrato / frequency LFO via a detune-driving oscillator
    if (recipe.lfoRate && recipe.lfoDepth) {
      const lfo = ctx.createOscillator();
      const lg = ctx.createGain();
      lfo.frequency.value = recipe.lfoRate;
      lg.gain.value = recipe.lfoDepth * base; // depth as fraction of base freq
      lfo.connect(lg); lg.connect(o.frequency);
      lfo.start(t0); extra.push(lfo, lg);
      nodes.push(lfo, lg);
    } else if (recipe.freqMod) {
      const lfo = ctx.createOscillator();
      const lg = ctx.createGain();
      lfo.frequency.value = 5.5;
      lg.gain.value = recipe.freqMod * base;
      lfo.connect(lg); lg.connect(o.frequency);
      lfo.start(t0); extra.push(lfo, lg);
      nodes.push(lfo, lg);
    }
  } else if (t === 'noise_burst' || t === 'noise_filtered' || t === 'continuous_noise') {
    const src = makeNoiseSource(ctx, caches, (t === 'noise_filtered' || t === 'continuous_noise') && isLoop);
    src.playbackRate.value = rate;
    src.connect(chainIn);
    sources.push(src);
    // One glide of the band across the whole breath: a body going past.
    if (filter && recipe.filterSweep && recipe.sweepTimeS) {
      const [from, to] = recipe.filterSweep.map((hz) => Math.max(20, hz * (freqMult || 1)));
      filter.frequency.setValueAtTime(from, t0);
      filter.frequency.exponentialRampToValueAtTime(to, t0 + recipe.sweepTimeS);
    }
    // sweeping bandpass/lowpass to give the noise motion when a filter is present
    if (filter && recipe.lfoRate && recipe.lfoDepth) {
      const lfo = ctx.createOscillator();
      const lg = ctx.createGain();
      lfo.frequency.value = recipe.lfoRate;
      lg.gain.value = (recipe.filterFreq || 800) * recipe.lfoDepth;
      lfo.connect(lg); lg.connect(filter.frequency);
      lfo.start(t0); extra.push(lfo, lg);
      nodes.push(lfo, lg);
    }
  }

  // Sub-bass pitch drop for physical weight (explosions, heavy cannons, kinetic impacts)
  if (recipe.subBass) {
    const sub = typeof recipe.subBass === 'object' ? recipe.subBass : {};
    const startF = (sub.startFreq || 140) * rate;
    const endF = (sub.endFreq || 30) * rate;
    const dur = Math.max(0.06, sub.dur || (env.attack || 0.005) + (env.decay || 0.04) + (env.release || 0.3));
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = sub.wave || 'sine';
    subOsc.frequency.setValueAtTime(Math.max(1, startF), t0);
    subOsc.frequency.exponentialRampToValueAtTime(Math.max(1, endF), t0 + dur);

    const subPeak = sub.gain || 0.85; // into vGain, which already carries the peak
    subGain.gain.setValueAtTime(0.0001, t0);
    subGain.gain.linearRampToValueAtTime(subPeak, t0 + Math.min(0.02, dur * 0.08));
    subGain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    subOsc.connect(subGain);
    subGain.connect(vGain);
    sources.push(subOsc);
    nodes.push(subOsc, subGain);
  }

  // Mechanical transient attack click (adds bite to kinetic cannons and impacts)
  if (recipe.transientClick) {
    const clickSrc = makeNoiseSource(ctx, caches, false);
    const clickGain = ctx.createGain();
    const clickFilter = ctx.createBiquadFilter();
    clickFilter.type = 'highpass';
    clickFilter.frequency.value = 1600;
    const clickPeak = typeof recipe.transientClick === 'object' ? recipe.transientClick.gain || 0.5 : 0.5;
    clickGain.gain.setValueAtTime(0.0001, t0);
    clickGain.gain.linearRampToValueAtTime(clickPeak, t0 + 0.002);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.015);
    clickSrc.connect(clickFilter);
    clickFilter.connect(clickGain);
    clickGain.connect(vGain);
    sources.push(clickSrc);
    nodes.push(clickSrc, clickFilter, clickGain);
  }

  // start all sources
  for (const s of sources) { try { s.start(t0); } catch (_) {} }

  return { nodes, sources, extra, gain: vGain, tail, loop: isLoop, filter };
}

/**
 * Build and start a voice from a recipe. Returns a Voice object:
 *   { nodes:[], gain, source(s), startedAt, loop, recipe, stopAt, release(t), stop(t), id }
 * `dest` is the node to connect into (a per-call gain that the system has already
 * panned/attenuated and wired to the sfx bus). `opts`: { rate, detune, peakGain }.
 */
export function playRecipe(ctx, recipe, dest, opts, caches) {
  opts = opts || {};
  caches = caches || {};
  ensureRecipeById(caches);
  const t0 = opts.startTime !== undefined ? opts.startTime : ctx.currentTime;
  const detune = opts.detune || 0;
  const basePeak = Math.max(0.0001, Math.min(1, opts.peakGain == null ? 1 : opts.peakGain));
  const peak = basePeak * (recipe.gainMult || 1);
  const isLoop = recipe.type === 'continuous_oscillator' || recipe.type === 'continuous_noise';

  // Master voice gain. Sub-voices (layers / repeats) each have their own envelope
  // and connect through this master so release/dispose work on the whole group.
  const vGain = ctx.createGain();
  vGain.gain.value = 1.0;
  vGain.connect(dest);

  const subVoices = [];
  const sources = [];
  const extra = [];
  const nodes = [vGain];

  const repeatCount = Math.max(0, Number(recipe.repeatCount) || 0);
  const repeatIntervalS = Math.max(0, Number(recipe.repeatIntervalS) || 0);

  function keep(sub) {
    subVoices.push(sub);
    sources.push(...sub.sources);
    extra.push(...sub.extra);
    nodes.push(...sub.nodes);
  }

  function addParts(host, startTime, gainMult, freqMult, rate) {
    for (const part of host.parts || []) {
      const reps = Math.max(0, Number(part.repeatCount) || 0);
      const every = Math.max(0, Number(part.repeatIntervalS) || 0);
      const partPeak = Math.max(0.0001, peak * gainMult * (part.gain == null ? 1 : part.gain));
      for (let n = 0; n <= reps; n++) {
        const at = startTime + Math.max(0, Number(part.delayS) || 0) + every * n;
        const sub = buildRecipeVoice(ctx, part, vGain, at, rate, detune, partPeak, freqMult, caches);
        // A held voice never reaches the master stop, so its one-shot parts end themselves.
        if (isLoop && sub.tail.stopAt !== Infinity) {
          for (const s of sub.sources) { try { s.stop(sub.tail.stopAt); } catch (_) {} }
        }
        keep(sub);
      }
    }
  }

  function addSubVoice(subRecipe, startTime, gainMult, freqMult, rateMult = 1) {
    const rate = pickRate(subRecipe, opts) * rateMult;
    const subPeak = Math.max(0.0001, peak * gainMult);
    keep(buildRecipeVoice(ctx, subRecipe, vGain, startTime, rate, detune, subPeak, freqMult, caches));
    addParts(subRecipe, startTime, gainMult, freqMult, rate);
  }

  // `gainMult` is the product of the layers below the root; the root's own is already in `peak`.
  function buildLayers(layerRecipe, gainMult, freqMult, startTime) {
    if (layerRecipe.type === 'layered') {
      for (const layerId of layerRecipe.layers || []) {
        const next = caches.recipeById[layerId];
        if (!next) continue;
        const merged = mergeLayerRecipe(layerRecipe, next);
        const layerDelay = Math.max(0, Number(next.delayS) || 0);
        buildLayers(merged, gainMult * (next.gainMult || 1), freqMult * (layerRecipe.filterFreqMult || 1), startTime + layerDelay);
      }
      if (layerRecipe.parts) addParts(layerRecipe, startTime, gainMult, freqMult, pickRate(layerRecipe, opts));
    } else {
      addSubVoice(layerRecipe, startTime, gainMult, freqMult);
    }
  }

  // Build the initial sound (may be a layered recipe).
  buildLayers(recipe, 1, 1, t0);

  // A ranked volley adds lower, slightly staggered transients inside one pooled voice.
  const volleyLayers = Math.min(MAX_VOLLEY_LAYERS, opts.volleyLayers || 0);
  for (let layer = 1; layer < volleyLayers; layer++) {
    addSubVoice(recipe, t0 + layer * 0.009, 1 - layer * 0.15, 1, 1 - layer * 0.12);
  }

  // Schedule additional repeats at fixed intervals, each with fresh pitch randomization.
  for (let n = 1; n <= repeatCount; n++) {
    buildLayers(recipe, 1, 1, t0 + repeatIntervalS * n);
  }

  // Overall voice lifetime is the longest sub-voice lifetime.
  let maxStopAt = 0;
  let maxReleaseDur = 0;
  for (const sub of subVoices) {
    if (sub.tail.stopAt === Infinity) { maxStopAt = Infinity; break; }
    maxStopAt = Math.max(maxStopAt, sub.tail.stopAt);
    maxReleaseDur = Math.max(maxReleaseDur, sub.tail.releaseDur);
  }

  const voice = {
    id: opts.id || 0,
    recipe, loop: isLoop,
    gain: vGain, sources, extra, nodes, subVoices,
    startedAt: t0,
    releaseDur: maxReleaseDur,
    stopAt: maxStopAt,
    _stopped: false,
    trackId: opts.trackId || null,
    callGain: peak,
    filter: subVoices[0] && subVoices[0].filter,
  };

  // For transient voices, schedule a hard stop a hair after the release tail.
  if (!isLoop && maxStopAt !== Infinity) {
    scheduleStop(voice, maxStopAt);
  }

  return voice;
}

function scheduleStop(voice, when) {
  for (const s of voice.sources) { try { s.stop(when); } catch (_) {} }
  for (const e of voice.extra) { if (e.stop) { try { e.stop(when); } catch (_) {} } }
}

/** Release a sustaining voice and schedule teardown. */
export function releaseVoice(ctx, voice) {
  if (voice._stopped) return;
  const t1 = ctx.currentTime;
  if (voice.subVoices && voice.subVoices.length) {
    let end = 0;
    for (const sub of voice.subVoices) {
      const subEnd = releaseEnvelope(sub.gain.gain, t1, sub.tail.releaseDur);
      scheduleStopSub(sub, subEnd);
      end = Math.max(end, subEnd);
    }
    voice.stopAt = end;
  } else {
    const end = releaseEnvelope(voice.gain.gain, t1, voice.releaseDur);
    voice.stopAt = end;
    scheduleStop(voice, end);
  }
  voice._stopped = true;
}

function scheduleStopSub(sub, when) {
  for (const s of sub.sources) { try { s.stop(when); } catch (_) {} }
  for (const e of sub.extra) { if (e.stop) { try { e.stop(when); } catch (_) {} } }
}

// ---- PCM bake support -----------------------------------------------------------
// The live-synth path mints 4-9 native nodes per play(); at the 12-voice cap under
// sustained fire that is tens of create/dispose cycles a second in the loudest moments.
// A transient recipe is a fixed graph whose only per-play variation — rate, detune,
// peak, pan, start time — is exactly what a BufferSource + gain re-applies, so the
// system renders each recipe once to a PCM buffer (offline render of the very same
// graph, at unit gain and rate 1 with pitchRange locked) and replays that instead.
// Continuous recipes never end and stay on the live-synth path.

/**
 * Upper-bound duration (seconds) and the release tail for a recipe's rendered voice,
 * or null when the recipe never ends (continuous types / loops — not bakeable).
 * Mirrors the stopAt math in applyEnvelope + the repeat scheduling in playRecipe.
 */
export function recipeBakeInfo(recipe, recipeById, _seen) {
  if (!recipe) return { seconds: 0.1, releaseS: 0.05 };
  const t = recipe.type;
  if (t === 'continuous_oscillator' || t === 'continuous_noise' || recipe.loop === true) return null;
  const seen = _seen || new Set();
  let seconds = 0;
  let releaseS = 0.05;
  if (t === 'layered') {
    for (const id of recipe.layers || []) {
      const leaf = recipeById && recipeById[id];
      if (!leaf || seen.has(id)) continue;
      seen.add(id);
      // mergeLayerRecipe: the parent's envelope wins over the leaf's.
      const merged = { ...leaf, gainEnvelope: recipe.gainEnvelope || leaf.gainEnvelope };
      const info = recipeBakeInfo(merged, recipeById, seen);
      if (!info) return null;
      const leafDelay = Math.max(0, Number(leaf.delayS) || 0);
      const total = info.seconds + leafDelay;
      if (total > seconds) seconds = total;
      if (info.releaseS > releaseS) releaseS = info.releaseS;
    }
    if (seconds === 0) seconds = 0.145; // unresolved layers: the silent master still ends
  } else {
    const env = recipe.gainEnvelope || { attack: 0.005, sustain: 0, release: 0.08 };
    const a = Math.max(0.001, env.attack || 0.005);
    const d = Math.max(0.005, env.decay || 0.04);
    const r = Math.max(0.01, env.release || 0.05);
    seconds = a + d + r + 0.02;
    releaseS = r;
  }
  for (const part of recipe.parts || []) {
    const info = recipeBakeInfo(part, recipeById, seen);
    if (!info) return null;
    seconds = Math.max(seconds, Math.max(0, Number(part.delayS) || 0) + info.seconds);
    releaseS = Math.max(releaseS, info.releaseS);
  }
  const reps = Math.max(0, Number(recipe.repeatCount) || 0)
    * Math.max(0, Number(recipe.repeatIntervalS) || 0);
  return { seconds: seconds + reps, releaseS };
}

/** Widest effective pitchRange across a recipe and its (envelope-merged) leaves. */
function widestPitchRange(recipe, recipeById, _seen) {
  if (!recipe) return null;
  let best = recipe.pitchRange || null;
  if (recipe.type === 'layered' && recipeById) {
    const seen = _seen || new Set();
    for (const id of recipe.layers || []) {
      if (seen.has(id)) continue;
      const leaf = recipeById[id];
      if (!leaf) continue;
      seen.add(id);
      // mergeLayerRecipe: leaf.pitchRange wins over the parent's.
      const merged = { ...leaf, pitchRange: leaf.pitchRange || recipe.pitchRange };
      const sub = widestPitchRange(merged, recipeById, seen);
      if (sub && (!best || (sub[1] - sub[0]) > (best[1] - best[0]))) best = sub;
    }
  }
  return best;
}

/**
 * The playbackRate a baked buffer needs to land the same pitch the synth path would
 * have produced this play. Identical to pickRate for non-layered recipes; layered
 * composites draw once from the widest leaf range (the synth draws per-leaf — the
 * difference is which partials wobble together, not the sounded pitch family).
 */
export function bakedVoiceRate(recipe, opts, recipeById) {
  opts = opts || {};
  if (opts.lockRate) return opts.rate == null ? 1 : opts.rate;
  const base = opts.rate == null ? 1 : opts.rate;
  if (base !== 1 && opts.rateIsVariation !== true) return base;
  const range = widestPitchRange(recipe, recipeById);
  if (range) return base * randomInRange(range);
  return base;
}

/**
 * Render a transient recipe's full synth graph once into a PCM buffer on an
 * OfflineAudioContext. rate is locked to 1 (playbackRate re-applies it per play),
 * detune 0 (src.detune re-applies it), peakGain 1 (the layer gain scales it) so the
 * buffer is the recipe's unit-gain, unit-rate waveform. Returns the
 * startRendering() promise — an AudioBuffer whose duration covers the whole tail.
 */
export function renderRecipeToBuffer(offlineCtx, recipe, caches) {
  playRecipe(offlineCtx, recipe, offlineCtx.destination, {
    peakGain: 1, rate: 1, lockRate: true, detune: 0, startTime: 0, id: 0,
  }, caches || {});
  return offlineCtx.startRendering();
}

/** Immediately tear down + disconnect a voice's nodes (called after stopAt passes). */
export function disposeVoice(voice) {
  try { voice.gain.disconnect(); } catch (_) {}
  for (const s of voice.sources) { try { s.disconnect(); } catch (_) {} }
  for (const e of voice.extra) { try { e.disconnect(); } catch (_) {} }
  if (voice.nodes) {
    for (const n of voice.nodes) { try { n.disconnect(); } catch (_) {} }
  }
  voice.sources.length = 0;
  voice.extra.length = 0;
}

export { TWO_PI };
