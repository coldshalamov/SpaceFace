import { entityIndexMarked } from '../core/entityIndexRead.js';
// Lookup and copy used by both the fixed-step hint triggers and the HUD.
import { getPromptDevice } from '../ui/bindings.js';
import { controlPrompt } from '../ui/controlPrompts.js';

export const FIRST_USE_LINE = Object.freeze({
  firstCombat: 'Return fire.',
  firstShieldDrop: 'Break contact.',
  // The shield visibly regrows; the hull does not. The first bite that reaches the hull
  // names the survival rule once — plate stays hurt until a repair berth welds it.
  firstHullBite: 'The shield grows back. Hull does not — a dock repairs it.',
  firstOwnedGoods: 'Someone owns that lot. Lift it in sight, you\'re wanted.',
  // X-01: the salvage bay loop already pays; the first fill and the first cash-in say so once.
  firstSalvageBay: 'Salvage is in the bay. Dock to cash it.',
  firstSalvageCashIn: 'Bay paid out. Fight, fill, dock.',
  // One full verb line each, with the live control where there is one to press.
  get firstStation() {
    const device = getPromptDevice();
    if (device === 'touch') return 'In range. Tap Dock to trade and refit.';
    const key = controlPrompt('dock', device);
    return key ? `In range. Press ${key} to dock.` : 'In range. Dock to trade and refit.';
  },
  get firstGate() {
    const device = getPromptDevice();
    if (device === 'touch') return 'Tap Map and plot a jump through the gate.';
    const key = controlPrompt('chart', device);
    return key ? `Press ${key} and plot a jump through the gate.` : 'Open the map and plot a jump through the gate.';
  },
  firstCargoFull: 'The hold is full. Sell the load at a dock.',
  // SEED-ST-12 — the mark itself, not TEACH-10's surrender line.
  firstWanted: 'WANTED. It clears over time outside the search, or with distance.',
  firstFrontier: 'The rim keeps no records. Chart it yourself.',
  firstHub: "Pick a service above. Undock when you're ready.",
  firstDrill: 'Bore beside useful seams. Keep the faces.',
  firstOutfit: 'Modules change the ship. Fit them at the shipworks.',
  firstTech: 'Research done. The new gear is on the shelf.',
  firstAutomation: 'Drone out. It works the field while you fly.',
  firstClaim: 'Claim filed. Build your yard on it.',
  firstCraft: 'Job queued. The works finish it while you fly.',
  get masslineThrow() {
    const device = getPromptDevice();
    const key = controlPrompt('tether', device);
    return key ? `Press ${key} again to let go.` : 'Press the Rope key again to let go.';
  },
  masslineHitchhiking: 'Ride, then cut.',
  masslineSelfSling: 'Cut to sling.',
  masslineJettisonImpulse: 'Dump aft to push.',
  // TEACH-03 — the cadence winch is taught by the first swing that could actually pump,
  // not by a straight tow that would lie about the gesture.
  masslineCadenceWinch: 'Swing carries — reel under BOOST to pump.',
  // TEACH-05 — the mass seed's first deploy names the warning-then-collapse rule it lives
  // by; the lesson belongs at the deploy, never at the collapse.
  massSeedDeploy: 'Pin planted — swing on it with the Line. It slips before it breaks.',
  masslineCloak: 'Coast to stay hidden.',
  // FB-013 — the four silent heads announce themselves once, on the head's first defining
  // event (tractor capture, coupler lock, sweep cut, whip snap). Same ≤12-word drill budget.
  masslineTractor: 'Line holds. Pull it in.',
  masslineCoupler: 'Coupler locked. You tow as one hull.',
  masslineSweep: 'Blade across their line.',
  masslineWhip: 'Let the stretch go.',
  bombPropulsion: 'Drop aft, then detonate.',
  firstBombDrop: 'Bomb away. Clear the blast.',
  firstWellDrop: 'Pull is out. Everything near drags together.',
  firstRepulsorDrop: 'Shove is out. Everything near just got pushed.',
  firstConeOn: 'Plow on. The lane ahead is yours.',
});

export function firstUseLine(verbId) {
  return FIRST_USE_LINE[verbId] || '';
}

// Rescue-opening verb lines (PQ-163.00). The rescue rail teaches its three verbs by doing, one
// line each, through the single tutorial voice — never as text walls and never as mentor dialogue.
// Copy lives here (presentation owner); the rail in src/onboarding/rescueOpening.js owns order,
// gating, and completion. Each line names ONE verb and stays on the ≤12-word drill budget.
export const RESCUE_BEAT_LINES = Object.freeze({
  swing: 'Swing the rock through the wreck.',
  shove: 'Put the scout into the asteroid.',
  grab: 'Grab the pod. Run for the beacon.',
});

export function rescueBeatLine(verbId) {
  return RESCUE_BEAT_LINES[verbId] || '';
}

// Range pointer copy (PQ-163.01 — "The Range is the door"). After the first latch, onboarding points
// at the Range (F4). SWING, DO NOT PULL is the first drill rung. Under the ≤12-word budget.
export const RANGE_POINTER_LINE = 'Range (F4)';

export function rangePointerLine() {
  return RANGE_POINTER_LINE;
}

// Verb-shelf lines (FB-002 / FB-116). The verbs with no staged beat still get spoken — once each,
// in the player's own device vocabulary, on the moment the verb matters. Copy lives here; trigger
// specs live in src/onboarding/verbSpeech.js; systems/onboarding.js owns the moments. Each line
// embeds the LIVE binding label (keyboard code, pad chord, or nothing on touch) so a rebind can
// never strand the words. ≤12-word drill budget, binding excluded.
export const SHELF_VERB_LINES = Object.freeze({
  travelBurn: 'Your burn holds the speed',
  chargeThrow: 'A charge is racked',
  cloak: 'The shroud is fitted',
  deployBeacon: 'The beacon marks the spot',
  toggleSkimCollector: 'The scoop harvests a band',
  jettisonLot: 'The lot goes out the back',
});

export function shelfVerbLine(verbId, bindingLabel) {
  const what = SHELF_VERB_LINES[verbId];
  if (!what) return '';
  const key = String(bindingLabel || '').trim();
  // A binding that is itself punctuation (Period → '.') must not print a double full stop.
  if (!key) return `${what}.`;
  return /[.!?]$/.test(key) ? `${what} — ${key}` : `${what} — ${key}.`;
}

export function firstUseAttachKind(verbId) {
  const key = String(verbId || '');
  if (key === 'firstStation' || key === 'firstHub' || key === 'firstGate') return 'station';
  if (key === 'firstOwnedGoods') return 'rock';
  if (key === 'firstDrill') return 'rock';
  if (key.startsWith('massline') || key === 'firstCombat') return 'latch';
  return 'player';
}

export function resolveFirstUseEntityId(state, payload = {}) {
  if (!payload || typeof payload !== 'object') return null;
  if (payload.entityId != null) return payload.entityId;
  // Live combat:damage is { targetId: player, attackerId: foe }. Prefer the foe.
  if (payload.attackerId != null) return payload.attackerId;
  if (payload.sourceId != null) return payload.sourceId;
  if (payload.targetId != null) return payload.targetId;
  if (payload.asteroidId != null) return payload.asteroidId;
  if (payload.gateId != null) return payload.gateId;
  const stationId = payload.stationId;
  if (!stationId || !state) return null;
  const index = state.entityIndex;
  if (entityIndexMarked(index)) {
    const indexed = index.byStationId && index.byStationId.get(stationId);
    if (indexed && indexed.alive !== false) return indexed.id;
    const stations = index.stations;
    if (Array.isArray(stations)) {
      for (const entity of stations) {
        if (entity && entity.alive !== false && entity.data && entity.data.stationId === stationId) {
          return entity.id;
        }
      }
    }
    return null;
  }
  for (const entity of state.entityList || []) {
    if (entity && entity.alive !== false && entity.data && entity.data.stationId === stationId) {
      return entity.id;
    }
  }
  return null;
}
