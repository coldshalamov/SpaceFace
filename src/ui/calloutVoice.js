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
import { CENTRE_PRIORITY_BASE, CHANNEL_PRIORITY } from './voiceArbiter.js';
import { isSwarmGlass, swarmOpenerId } from './swarmGlass.js';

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
  resetCalloutVoice();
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
  return claimVoice(key, CENTRE_PRIORITY_BASE + (Number.isFinite(priority) ? priority : 0), ttlMs);
}

export function voiceFloorIsDanger() {
  return floor.priority >= CHANNEL_PRIORITY.alert && nowMs() < floor.untilS * 1000;
}

export function releaseVoice(key) {
  if (liveKey !== key) return;
  liveUntilMs = 0; livePri = 0; liveKey = '';
  if (floor.priority === CHANNEL_PRIORITY.tutorial) floor.untilS = 0;
  boundBus?.emit?.('voice:centre', { key, priority: 0, ttlS: 0 });
}

export function claimVoice(key, absPri, ttlMs) {
  if (!boundState) return true;
  const now = nowMs();
  if (!unseenOpener && floor.priority > absPri && (now / 1000) < floor.untilS) return false;
  if (now < liveUntilMs && liveKey !== key && absPri < livePri) return false;
  const ttl = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : 0;
  // A lesson is checked every frame. Refresh its lease only when it needs more time.
  if (liveKey === key && livePri === absPri && now < liveUntilMs && liveUntilMs - now >= ttl * .5) return true;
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

/** The radio keys open when a line takes the strip, or its outcome stinger plays. Nothing reads it aloud. */
export function playCommsLine({ bus, state }, line, replaying) {
  if (line.stinger && !replaying) {
    bus.emit('audio:cue', {
      id: line.stinger === 'complete' ? 'sfx_mission_complete' : 'deny',
      hero: true,
      duck: true,
      importance: 0.9,
      captionOwned: true,
    });
  } else if (state.settings?.audio?.voice !== 0) bus.emit('audio:cue', { id: 'sfx_squelch_story', captionOwned: true });
}
