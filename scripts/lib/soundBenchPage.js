// scripts/lib/soundBenchPage.js — the in-page half of scripts/sound-bench.mjs.
//
// It runs the game's own audio system (src/audio/audioSystem.js: synth, sample layers, voice pools,
// buses, convolver, limiter, the band, Elementary engine voice) on an OfflineAudioContext.
// Nothing here synthesizes a sound. The page's clocks and timers are virtual (installVirtualClock
// in sound-bench.mjs) and advance only with the render position, so ducks, hushes, voice windows and
// the music look-ahead behave as they would in play.

import { audio, AUDIO_RECIPE_BY_ID } from '../../src/audio/audioSystem.js';
import { createSampleRuntime, resolveSampleBinding, SAMPLE_MANIFEST } from '../../src/audio/sampleLibrary.js';
import { recipeBakeInfo, releaseVoice } from '../../src/audio/synth.js';
import { createGameState } from '../../src/core/gameState.js';
import { createBus } from '../../src/core/eventBus.js';
import { PLACE_SCORES } from '../../src/data/scoreSheet.js';
import { musicScene, SCENES } from './soundBenchScenes.js';

const RATE = 48000;
const STEP_FRAMES = 768; // six render quanta: one 16 ms game frame
const STEP_S = STEP_FRAMES / RATE;
const clock = window.__sfClock;
const wait = (ms) => new Promise((done) => clock.native.setTimeout(done, ms));

let shared = null;
let elementaryStatus = 'untried';

/** Decode every designed sample once. AudioBuffers move freely between contexts. */
export async function loadSamples() {
  const runtime = createSampleRuntime({ byteBudget: 1024 ** 3, maxInFlight: 4 });
  runtime.setContext(new OfflineAudioContext(1, 128, RATE));
  const ids = [...SAMPLE_MANIFEST.keys()];
  for (const id of ids) runtime.acquire(id);
  for (let i = 0; i < 600; i++) {
    if (runtime.stats.residentCount + runtime.stats.failedCount >= ids.length) break;
    await wait(100);
  }
  const missing = ids.filter((id) => !runtime.acquire(id));
  shared = {
    setContext() {}, prefetchTier() {}, dispose() {},
    acquire: (id) => runtime.acquire(id),
    stats: runtime.stats,
  };
  return { loaded: ids.length - missing.length, missing };
}

/** A game state and bus in flight, with the real audio system wired to them. */
function mount(off, { music, engine }) {
  const state = createGameState(47);
  state.mode = 'flight';
  if (!music) state.settings.audio.music = 0;
  const bus = createBus();
  window.AudioContext = function SoundBenchContext() { return off; };
  window.webkitAudioContext = window.AudioContext;
  audio.init({ state, bus, helpers: {} });
  audio.rt._samples = shared;
  // The baked replay is the same graph rendered at unit gain; baking finishes on real time, so it
  // would make two runs differ. Every cue takes the live synth path.
  audio.rt._bakeDisabled = true;
  if (!engine) {
    // The engine and rope beds are not part of a solo sound, and each mount costs a worklet thread
    // that the renderer keeps: mounted 600 times over, the page ran to gigabytes.
    audio.rt._elemFailed = true;
    audio.rt._elemWarned = true;
  }
  return { state, bus };
}

function patchContext(off) {
  const native = { suspend: off.suspend.bind(off), resume: off.resume.bind(off) };
  const addEventListener = off.addEventListener.bind(off);
  Object.defineProperties(off, {
    // The audio system only plays on a running context; an offline one never reports that.
    state: { configurable: true, get: () => 'running' },
    resume: { configurable: true, value: () => Promise.resolve() },
    suspend: { configurable: true, value: () => Promise.resolve() },
    close: { configurable: true, value: () => Promise.resolve() },
    // The bench's own suspend/resume must not look like a device coming and going.
    addEventListener: {
      configurable: true,
      value: (type, ...rest) => (type === 'statechange' ? undefined : addEventListener(type, ...rest)),
    },
  });
  return native;
}

async function awaitElementary() {
  for (let i = 0; i < 300; i++) {
    const rt = audio.rt;
    if (rt._elemNode) return 'mounted';
    if (rt._elemFailed) return 'failed';
    await wait(20);
  }
  return 'timed out';
}

/** The worker draws the band's instruments in real time; a render starts with all of them in hand. */
async function awaitBand(place) {
  const { band } = audio.rt;
  if (!band) return;
  if (place) band.rehearse(place, PLACE_SCORES[place].mode, PLACE_SCORES[place].tonic);
  for (let i = 0; i < 1500 && !band.ready; i++) { band.tick(); await wait(20); }
  if (!band.ready) throw new Error('the band never finished drawing its instruments');
}

/**
 * Render one job. `plan` = { seconds, music, prepare(env), events: [{at, run(env)}], step(env) }.
 * Returns the two float channels and a cue sheet of every play() the live code made.
 */
async function renderPlan(plan) {
  const off = new OfflineAudioContext(2, Math.ceil(plan.seconds * RATE), RATE);
  const native = patchContext(off);
  const cues = [];
  const score = [];
  const errors = [];
  const ownPlay = Object.prototype.hasOwnProperty.call(audio, 'play') ? audio.play : null;
  const livePlay = audio.play;
  audio.play = function benchPlay(recipeId, opts) {
    // The band's own strokes never come through here: only the effects do.
    if (plan.musicOnly) return null;
    const voice = livePlay.call(this, recipeId, opts);
    cues.push({ at: Math.round(off.currentTime * 1000) / 1000, id: recipeId, heard: !!voice });
    return voice;
  };
  try {
    const { state, bus } = mount(off, plan);
    const env = { audio, state, bus, ctx: off, cues, data: {} };
    audio._ensureContext();
    if (!audio.rt.ctx) throw new Error('the audio system refused to build its graph (muted?)');
    if (plan.musicOnly) {
      // Keep the actual place director and threat readers running, solo the score and its stings.
      audio.rt.ambientBus.disconnect();
      audio.rt.engineBus.disconnect();
    } else if (plan.solo && audio.rt.bandBed) {
      // The place's ambient bed would sit under every solo sound.
      audio.rt.bandBed.destroy();
      audio.rt.bandBed = null;
    }
    // The engine and the rope are Elementary worklet voices. Wait for the mount so no run is
    // missing them by timing.
    elementaryStatus = plan.engine ? await awaitElementary() : 'off';
    if (plan.music) await awaitBand(plan.place);
    const base = clock.now();
    const events = [...(plan.events || [])].sort((a, b) => a.at - b.at);
    let next = 0;
    plan.prepare?.(env);
    const frame = () => {
      const t = off.currentTime;
      clock.advance(base + t * 1000);
      state.tick = Math.round(t * 60);
      state.simTime = t;
      try {
        while (next < events.length && events[next].at <= t + 1e-9) events[next++].run(env);
        plan.step?.(env, t);
        if (plan.frames !== false) audio.update(STEP_S, clock.now());
        if (plan.music && audio.rt.band) {
          const band = audio.rt.band;
          const { mode, haul, slam } = band.facts;
          const recordings = band.recordings;
          const last = score.at(-1);
          if (!last || last.mode !== mode || last.haul !== haul || last.slam !== slam
              || last.recordings.status !== recordings.status || last.recordings.spinHz !== recordings.spinHz) {
            score.push({ at: +t.toFixed(3), mode, haul, slam, bar: band.bar, recordings, parts: { ...band.target } });
            if (recordings.status === 'fallback') errors.push(recordings.error);
          }
        }
      } catch (error) {
        if (errors.length < 8) errors.push(String(error && error.stack || error).slice(0, 600));
      }
    };
    frame();
    for (let k = 1; k * STEP_FRAMES < off.length; k++) {
      native.suspend(k * STEP_S).then(async () => {
        frame();
        // File I/O uses real time. Hold the offline clock while a newly selected pack decodes.
        if (plan.music && audio.rt.band?.recordings.status === 'loading') await audio.rt.band.recordingsReady;
        // Worklet messages (the engine voice) travel between threads; give them a turn.
        if (plan.settle) await wait(0);
        native.resume();
      });
    }
    const buffer = await off.startRendering();
    return { channels: [buffer.getChannelData(0), buffer.getChannelData(1)], cues, errors, score };
  } finally {
    if (ownPlay) audio.play = ownPlay; else delete audio.play;
    try { audio.destroy(); } catch (error) { errors.push(String(error)); }
    clock.flush();
  }
}

function recipePlan(id) {
  const recipe = AUDIO_RECIPE_BY_ID[id];
  if (!recipe) return null;
  const info = recipeBakeInfo(recipe, AUDIO_RECIPE_BY_ID);
  const loop = !info || String(recipe.type).startsWith('continuous') || recipe.loop === true;
  const binding = resolveSampleBinding(id);
  const sample = binding && binding.share > 0 ? SAMPLE_MANIFEST.get(binding.sampleId) : null;
  const HOLD_S = 2;
  const body = loop
    ? HOLD_S + Math.max(0.1, recipe.gainEnvelope?.release || 0.3)
    : Math.max(info.seconds, sample ? sample.seconds / (binding.rate || 1) : 0);
  const out = { loop, refused: false, sample: sample ? binding.sampleId : null, sampleMissing: false };
  let voice = null;
  const events = [{
    at: 0.048,
    run: (env) => {
      voice = env.audio.play(id);
      out.refused = !voice;
      out.sampleMissing = !!sample && !shared.acquire(binding.sampleId);
    },
  }];
  if (loop) events.push({ at: 0.048 + HOLD_S, run: (env) => { if (voice) releaseVoice(env.ctx, voice); } });
  return { plan: { seconds: Math.min(14, body + 1.4), music: false, solo: true, events }, out };
}

/** One place's music alone, through the events the game sends for it. Effects are off. */
function musicPlan(id, seconds) {
  const place = id.replace(/^music_/, '');
  if (!Object.hasOwn(PLACE_SCORES, place)) return null;
  const built = musicScene(place);
  return {
    out: { loop: false, refused: false, about: built.about, bpm: PLACE_SCORES[place].bpm },
    plan: { music: true, musicOnly: true, solo: true, frames: false, place, ...built, seconds: seconds || built.seconds },
  };
}

function scenePlan(id) {
  const scene = SCENES[id];
  if (!scene) return null;
  const built = scene();
  return {
    out: { loop: false, refused: false, about: built.about },
    plan: { music: true, engine: true, settle: true, ...built },
  };
}

const toBase64 = (floats) => new Promise((done, fail) => {
  const reader = new FileReader();
  reader.onload = () => done(String(reader.result).split(',')[1]);
  reader.onerror = () => fail(reader.error);
  reader.readAsDataURL(new Blob([floats]));
});

/** Entry point for the Node side. */
export async function render({ id, kind, seed, musicSeconds }) {
  clock.seed(seed);
  const job = kind === 'music' ? musicPlan(id, musicSeconds) : kind === 'scene' ? scenePlan(id) : recipePlan(id);
  if (!job) return { error: `unknown ${kind} ${id}` };
  const result = await renderPlan(job.plan);
  return {
    ...job.out,
    elementary: elementaryStatus,
    score: result.score,
    cues: result.cues,
    errors: result.errors,
    channels: await Promise.all(result.channels.map(toBase64)),
    sampleRate: RATE,
  };
}

window.soundBench = { loadSamples, render };
