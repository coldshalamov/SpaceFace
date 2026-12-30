import { entityIndexMarked } from '../core/entityIndexRead.js';
// Lookup and copy used by both the fixed-step hint triggers and the HUD.
import { getPromptDevice } from '../ui/bindings.js';
import { controlPrompt } from '../ui/controlPrompts.js';

export const FIRST_USE_LINE = Object.freeze({
  firstCombat: 'Return fire.',
  firstShieldDrop: 'Break contact.',
  // The shield visibly regrows; the hull does not. The first bite that reaches the hull
  // names the survival rule once — plate stays hurt until a repair berth welds it.
  firstHullBite: 'Shields come back. Hull needs a weld at dock.',
  firstOwnedGoods: 'Someone owns that lot. Lift it in sight, you\'re wanted.',
  // X-01: the salvage bay loop already pays; the first fill and the first cash-in say so once.
  firstSalvageBay: 'Salvage is in the bay. Dock to cash it.',
  firstSalvageCashIn: 'Bay’s empty. You got paid.',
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
  firstWanted: 'Wanted. Get clear of the search or stay out of sight till it blows over.',
  firstFrontier: 'The rim keeps no records. Chart it yourself.',
  firstHub: "You’re docked. What needs fixing?",
  firstDrill: 'Bore beside useful seams. Keep the faces.',
  firstOutfit: 'Fit new gear at Shipworks.',
  firstTech: 'Research done. The new gear is on the shelf.',
  firstAutomation: 'Drone out. It works the field while you fly.',
  firstClaim: 'Ground’s yours. Build your yard here.',
  firstCraft: 'Job queued. The works finish it while you fly.',
  get masslineThrow() {
    const device = getPromptDevice();
    const key = controlPrompt('tether', device);
    return key ? `Press ${key} again to let go.` : 'Rope again — let go.';
  },
  masslineHitchhiking: 'Ride, then cut.',
  masslineSelfSling: 'Cut to sling.',
  masslineJettisonImpulse: 'Dump aft to push.',
  // TEACH-03 — the cadence winch is taught by the first swing that could actually pump,
  // not by a straight tow that would lie about the gesture.
  get masslineCadenceWinch() {
    return getPromptDevice() === 'kbm' ? 'Roll the wheel to reel in — under BOOST it pumps.'
      : 'Swing carries — reel under BOOST to pump.';
  },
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
  firstWellDrop: 'Pull’s on. Mind the loose rock.',
  firstRepulsorDrop: 'Shove’s out. Watch where they land.',
  firstConeOn: 'Plow on. The lane ahead is yours.',
});

export function tutorialHintsOn(state) {
  return state?.settings?.gameplay?.tutorialHints !== false;
}

/**
 * The one way to spend a once-per-save lesson on the HUD's teaching lane. With hints off it says
 * nothing and leaves the lesson unspent, so it can still be taught if the pilot turns them on.
 */
export function teachOnce(state, bus, verbId, text, entityId = null) {
  if (!state?.player || typeof bus?.emit !== 'function' || !tutorialHintsOn(state)) return false;
  const hints = state.player.hints || (state.player.hints = {});
  if (hints[verbId]) return false;
  hints[verbId] = true;
  bus.emit('hud:firstUse', { verbId, text, entityId: entityId ?? null });
  return true;
}

export function firstUseLine(verbId) {
  return FIRST_USE_LINE[verbId] || '';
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
