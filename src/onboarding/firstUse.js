import { entityIndexMarked } from '../core/entityIndexRead.js';
// Lookup and copy used by both the fixed-step hint triggers and the HUD.
import { getPromptDevice } from '../ui/bindings.js';
import { controlPrompt } from '../ui/controlPrompts.js';
import { verbBindingLabel } from './verbSpeech.js';

// A row that names a control is a function of the live controls (see liveControls below).
export const FIRST_USE_LINE = Object.freeze({
  firstCombat: 'Return fire.',
  firstShieldDrop: ({ key }) => (key('boost') ? `Shields are down. Hold ${key('boost')} and get clear.`
    : 'Shields are down. Get clear.'),
  // The shield visibly regrows; the hull does not. The first bite that reaches the hull
  // names the survival rule once — plate stays hurt until a repair berth welds it.
  firstHullBite: 'Shields come back. Hull needs a weld at dock.',
  firstOwnedGoods: 'Someone owns that lot. Lift it in sight, you\'re wanted.',
  // X-01: the salvage bay loop already pays; the first fill and the first cash-in say so once.
  firstSalvageBay: 'Salvage is in the bay. Dock to cash it.',
  firstSalvageCashIn: 'Bay’s empty. You got paid.',
  // One full verb line each, with the live control where there is one to press.
  firstStation: ({ device, key }) => {
    if (device === 'touch') return 'In range. Tap Dock to trade and refit.';
    return key('dock') ? `In range. Press ${key('dock')} to dock.` : 'In range. Dock to trade and refit.';
  },
  firstGate: ({ press }) => (press('chart') ? `${press('chart')} and plot a jump through the gate.`
    : 'Open the map and plot a jump through the gate.'),
  firstCargoFull: 'The hold is full. Sell the load at a dock.',
  // SEED-ST-12 — the mark itself, not TEACH-10's surrender line.
  firstWanted: 'Wanted. Get clear of the search or stay out of sight till it blows over.',
  firstFrontier: 'The rim keeps no records. Chart it yourself.',
  firstHub: 'You’re docked. Jobs has paid work. Market trades cargo.',
  firstDrill: 'Dig beside the ore, not through it. Machines work the rock you leave.',
  firstOutfit: 'Fit new gear in the Shipyard.',
  firstTech: 'Research done. The new gear is on the shelf.',
  firstAutomation: 'Drone out. It works the field while you fly.',
  firstClaim: 'Ground’s yours. Build your yard here.',
  firstCraft: 'Job queued. The works finish it while you fly.',
  masslineThrow: ({ press }) => (press('tether') ? `${press('tether')} again to let go.` : 'Rope again — let go.'),
  masslineHitchhiking: ({ press }) => (press('tether') ? `Let it tow you. ${press('tether')} to let go and keep the speed.`
    : 'Let it tow you. Let go and keep the speed.'),
  // Spoken just after the pilot did it, so it says how to do it again on purpose.
  masslineSelfSling: ({ press }) => (press('tether') ? `${press('tether')} mid-swing to let go and keep the speed.`
    : 'Let go mid-swing and you keep the speed.'),
  masslineJettisonImpulse: 'Dumped cargo kicks you forward. Jettison again to outrun a chase.',
  // TEACH-03 — the cadence winch is taught by the first swing that could actually pump,
  // not by a straight tow that would lie about the gesture.
  masslineCadenceWinch: ({ device }) => (device === 'kbm' ? 'Roll the wheel to reel in — under BOOST it pumps.'
    : 'Swing carries — reel under BOOST to pump.'),
  // TEACH-05 — the mass seed's first deploy names the warning-then-collapse rule it lives
  // by; the lesson belongs at the deploy, never at the collapse.
  massSeedDeploy: 'Pin planted — swing on it with the Line. It slips before it breaks.',
  masslineCloak: 'Coast to stay hidden.',
  // FB-013 — the four silent heads announce themselves once, on the head's first defining
  // event (tractor capture, coupler lock, sweep cut, whip snap). Same ≤12-word drill budget.
  masslineTractor: ({ device, key }) => {
    if (device === 'kbm') return 'Line holds. Roll the wheel to pull it in.';
    if (device === 'touch') return 'Line holds. Hold Rope and slide up to pull it in.';
    return key('reelIn') ? `Line holds. Hold ${key('reelIn')} to pull it in.` : 'Line holds. Pull it in.';
  },
  masslineCoupler: 'Coupler locked. You tow as one hull.',
  masslineSweep: 'Line cut. Sweep your tight rope across theirs to cut more.',
  masslineWhip: 'Stretch the rope, then let go. The snap throws harder.',
  bombPropulsion: ({ device, press }) => {
    const blow = device === 'touch' ? 'Tap Bomb' : press('chargeDetonate');
    return blow ? `Charge is behind you. ${blow} to blow it and ride the push.` : 'Charge is behind you. Detonate it and ride the push.';
  },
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

// The hints are written in the simulation worker, where the UI's own prompt device and bindings
// are never set. The state carries both, so a pad or a rebound key is named correctly there.
function liveControls(state) {
  const device = state?.input?.promptDevice || getPromptDevice();
  const key = (action) => {
    // Dock and the chart are fixed keys the binding tables do not hold; touch buttons have names.
    if (!state || device === 'touch' || (device === 'kbm' && (action === 'dock' || action === 'chart'))) {
      return controlPrompt(action, device, state);
    }
    return verbBindingLabel(state, device === 'gamepad' && action === 'chart' ? 'map' : action, device, { keyboardFallback: false });
  };
  const press = (action) => {
    const label = key(action);
    return label && `${device === 'touch' ? 'Tap' : 'Press'} ${label}`;
  };
  return { device, key, press };
}

export function firstUseLine(verbId, state = null) {
  const row = FIRST_USE_LINE[verbId];
  return typeof row === 'function' ? row(liveControls(state)) : row || '';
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
  travelBurn: 'Clear run ahead. Hold this speed',
  chargeThrow: 'Hostile close. Throw a charge',
  cloak: 'Shroud fitted. Cloak when you are hunted',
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
