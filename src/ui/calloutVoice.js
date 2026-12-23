// One callout voice (design/game/20_THE_FIRST_HOUR.md, rule 2: danger > verb > objective > callout
// > receipts). The Swarm announcer (swarmJuiceHud) and the stunt/first-beat lane (stuntCallout)
// both speak in the centre of the screen; they take turns through this claim so at most one
// callout is up at a time.
//
// The claim is arbitrated ONCE, by the voice arbiter, on the sim clock. This module is the
// presentation half: swarmJuiceHud binds it to the bus + state (bindCalloutVoice), it keeps the
// last `voice:floor` the arbiter reported, refuses a claim the floor outranks, and sends a
// granted claim back as `voice:centre` so worker-side lines (barks, toasts) queue behind the
// centre word instead of drawing over it. Unbound (single-module headless tests) every claim is
// granted and nothing is emitted. The opener of a Swarm round holds the arbiter's floor for six
// seconds and is never drawn (swarmGlass.js), so it refuses nobody.
import { CENTRE_PRIORITY_BASE } from './voiceArbiter.js';
import { isSwarmGlass, swarmOpenerId } from './swarmGlass.js';
import { fader } from '../audio/outputMix.js';
import { defaultSettings } from '../core/defaultSettings.js';

// Where each slider sits on a fresh profile: `fader` reads that position as full level.
const SLIDER_NORMAL = Object.freeze(defaultSettings().audio);
// How far the world and the music bow under a spoken line (a radio squawk's own duck is shallower).
const SPOKEN_DUCK_GAIN = 0.35;

/**
 * Utterance volume for a spoken line. The device voice is outside the Web Audio graph, so it has no
 * bus: this is the comms bus's slider law (master, Effects, Comms), and 1 is all there is. Voice
 * comes off after that cap, so it still turns a line down when the other sliders are turned up.
 */
export function spokenLineVolume(settings = {}) {
  const path = fader(settings.master, SLIDER_NORMAL.master, 1)
    * fader(settings.sfx, SLIDER_NORMAL.sfx)
    * fader(settings.comms, SLIDER_NORMAL.comms);
  return Math.min(1, path) * fader(settings.voice, SLIDER_NORMAL.voice);
}

let boundBus = null;
let boundState = null;
let floorUnsub = null;
let floor = { priority: 0, untilS: 0 };   // last voice:floor from the arbiter (sim seconds)
let unseenOpener = false;                 // the line holding that floor is a Swarm round's opener
let liveUntilMs = 0;                      // sim-clock deadline of the live centre claim
let livePri = 0;                          // absolute arbiter priority of the live claim
let liveKey = '';

function nowMs() {
  const t = boundState && boundState.simTime;
  return Number.isFinite(t) ? t * 1000 : 0;
}

/** Bind the centre lane to the shared bus + state. A second bind replaces the first. */
export function bindCalloutVoice({ bus, state } = {}) {
  unbindCalloutVoice();
  boundBus = bus || null;
  boundState = state || null;
  floor = { priority: 0, untilS: 0 };
  if (boundBus && typeof boundBus.on === 'function') {
    const offSurface = boundBus.on('voice:surface', (p) => {
      unseenOpener = swarmOpenerId(p?.id) && isSwarmGlass(boundState);
    });
    const offFloor = boundBus.on('voice:floor', (p) => {
      const priority = Number(p && p.priority);
      const untilS = Number(p && p.untilS);
      floor = {
        priority: Number.isFinite(priority) ? priority : 0,
        untilS: Number.isFinite(untilS) ? untilS : 0,
      };
    });
    floorUnsub = () => { offSurface?.(); offFloor?.(); };
  }
}

export function unbindCalloutVoice() {
  if (floorUnsub) {
    try { floorUnsub(); } catch { /* a dead bus is already gone */ }
    floorUnsub = null;
  }
  boundBus = null;
  boundState = null;
  floor = { priority: 0, untilS: 0 };
  unseenOpener = false;
}

/**
 * Ask to speak. Returns true when the line may draw: the arbiter floor does not outrank it, and
 * either nothing is live, the same key repeats (merges in place), or its priority is at least
 * the live claim's. A granted claim goes to the arbiter as `voice:centre` on the sim clock.
 */
export function claimCalloutVoice(key, priority, ttlMs) {
  if (!boundState) return true;
  const absPri = CENTRE_PRIORITY_BASE + (Number.isFinite(priority) ? priority : 0);
  const now = nowMs();
  if (!unseenOpener && floor.priority > absPri && (now / 1000) < floor.untilS) return false;
  if (now < liveUntilMs && liveKey !== key && absPri < livePri) return false;
  const ttl = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : 0;
  liveKey = key; livePri = absPri; liveUntilMs = now + ttl;
  if (boundBus && typeof boundBus.emit === 'function') {
    boundBus.emit('voice:centre', { key, priority: absPri, ttlS: ttl / 1000 });
  }
  return true;
}

export function resetCalloutVoice() {
  liveUntilMs = 0; livePri = 0; liveKey = '';
  floor = { priority: 0, untilS: 0 };
}

/** True while a centre callout holds the voice (so a world chip can step aside for that moment). */
export function calloutVoiceLive() {
  return !!boundState && nowMs() < liveUntilMs;
}

/** Hero grade: a first-beat / verified-relay claim (call priority 3+) — the centre beats that
 * quiet chatter steps aside for entirely, as opposed to a pri-1 narrator line. */
export const HERO_CENTRE_PRIORITY = CENTRE_PRIORITY_BASE + 3;

/** True while a hero-grade centre beat holds the voice (live priority >= BASE+3). */
export function heroCalloutVoiceLive() {
  return !!boundState && nowMs() < liveUntilMs && livePri >= HERO_CENTRE_PRIORITY;
}

/** Play a line when its strip takes the seat. The card also works with sound off. */
export function playCommsLine({ bus, state, registry }, line, replaying) {
  if (line.stinger && !replaying) {
    bus.emit('audio:cue', {
      id: line.stinger === 'complete' ? 'sfx_mission_complete' : 'deny',
      hero: true,
      duck: true,
      importance: 0.9,
      captionOwned: true,
    });
  }

  const settings = state.settings?.audio;
  const audio = registry?.get?.('audio');
  if (settings?.muted !== false || state.render?.focusLossMuted || audio?._isMuted?.()) return () => {};
  const volume = spokenLineVolume(settings);
  if (volume === 0) return () => {};

  const synth = globalThis.speechSynthesis;
  const Utterance = globalThis.SpeechSynthesisUtterance;
  const voice = synth?.getVoices().find((entry) => entry.localService
    && entry.lang.toLowerCase().startsWith('en'));
  if (!voice || !Utterance) {
    if (!line.stinger || replaying) bus.emit('audio:cue', { id: 'sfx_squelch_story', captionOwned: true });
    return () => {};
  }

  const speech = new Utterance(line.text);
  speech.voice = voice;
  speech.volume = volume;
  speech.rate = 1.25;
  let finished = false;
  // The spoken line itself holds the comms duck for its own length: a stinger's duck runs
  // under a second against a line held at least 2.5 s, so without this the words ride the
  // full mix. Released when the utterance ends or when the caller cancels it (skip/replay).
  const duckSeconds = Math.max(2.5, line.holdSec || 0, String(line.text || '').length * 0.05) + 0.45;
  const duck = audio?._commsDuck?.(duckSeconds, SPOKEN_DUCK_GAIN) || null;
  let duckReleased = false;
  const releaseDuck = () => {
    if (duckReleased) return;
    duckReleased = true;
    if (duck) audio?._commsDuckRelease?.(duck);
  };
  speech.onend = speech.onerror = () => { finished = true; releaseDuck(); };
  synth.speak(speech);
  return () => { releaseDuck(); if (!finished) synth.cancel(); };
}
