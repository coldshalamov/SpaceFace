import { isPlayerSaucer } from '../data/saucer.js';
import { createInputEdgeBuffer, BUFFERED_FLIGHT_VERBS } from './inputEdgeBuffer.js';
import { projectSaucerControls } from '../core/flight/saucerControl.js';
import { createFlightActionLedger } from '../runtime/flightActionLedger.js';
import {
  DEFAULT_BINDINGS, SCHEME_BINDINGS, PILOT_BINDINGS, VERB_BINDINGS, activeScheme, binding,
  resolveActionCodes, resolveActionLabel, formatBindingCode, MOUSE_ACTION_LABELS, DEFAULTS,
} from '../data/inputBindingLabels.js';
import { isUiCommandTarget, shouldNeutralizeFlightInput } from '../data/inputCapturePredicates.js';
import { telekinesisOwned, TELEKINESIS_REFERENCE_AREA_WU2 } from '../data/telekinesis.js';

const TELEKINESIS_REFERENCE_EDGE_WU = Math.sqrt(TELEKINESIS_REFERENCE_AREA_WU2);
// Pad and touch throw by a point this far along the aim: any drag past the tap edge reads as a direction.
const TELEKINESIS_DEVICE_THROW_WU = 120;
// The DOM/input capture seam lives in the core leaf so the presenting realm (simLaneMain's
// title-thread capture, the HUD's line reads) never evaluates the input system. The reducer
// below consumes the same leaf, so the lane wire contract and the live tick share one owner;
// the input system imports what it needs from it.
import {
  actionForCode,
  activePlayerLine,
  bindFlightPointerSurface,
  captureDisplayedLineIdentity,
  captureLineIdentity,
  eventCaptureWallMs,
  flightKeyDownDescriptor,
  flightMouseUpDescriptor,
  flightKeyUpDescriptor,
  flightMouseDownDescriptor,
  flightPointerDescriptor,
  isTouchPointer,
  laneViewportOverride,
  modalInputActive,
  selectedWorldSiteTarget,
  viewportSize,
} from '../core/inputCapture.js';
import { requestInstantTick } from '../core/clock.js';
// Input system: samples keyboard + mouse, projects the cursor to the world plane, and writes
// state.input each tick. TWO control schemes, picked by settings.gameplay.controlScheme
// ('pilot' default | 'classic'):
//
//   PILOT (default) — KEYBOARD FLIES, MOUSE FIGHTS. The mouse never steers the nose: it aims
//   weapons, picks targets and throws the Massline. W/↑ thrust, S/↓ brakes/reverses.
//   A/D and ←/→ always YAW the nose, thrust held or not, so a turn is one clean arc. They must
//   not become a strafe while W is held: that aimed the path about 45° off the hull, the nose
//   stayed cocked out of the vapor trail for as long as the key was down, and it only evened
//   out after the key came up. Q/E is the strafe in every state. LMB fire.
//
//   CLASSIC — the 1.x scheme: ↑/W throttle, A/D yaw the nose (bank into turns), Q/E strafe,
//   mouse aims weapons independently, LMB fires. The arrow cluster keeps the same flight split:
//   bare ←/→ yaw, W/↑ + ←/→ strafe.
//
//   There is no pointer-steering scheme. The old Helm Assist (nose chases the cursor) was
//   deleted at the owner's direction (2026-12-11); a stored 'helm-assist' value resolves to
//   Pilot in activeScheme, so the cursor can never take the nose again.
//
//   ALL schemes: G mining beam (group 2) · Shift boost/dash · X full stop ·
//   F Massline (tap to latch or release, hold for line control) · C scanner pulse.
//   New verbs land on state.input.actions.* as edge-triggered flags (the LOCKED input contract in
//   BUILD_PLAN_2_0 §0) — consumer systems (tetherGameplay, impulseCharges, scanner, cruise) read
//   them; input never calls those systems directly.
// Flight/combat keys are owned here; UI-owned global keys are handled in src/ui/input.js.
// NOTE: NPC ships NEVER read state.input — they write e.data.intent directly (ai.js), so this
// control remap does not affect them.
//
// REBINDING (V2 §12): flight actions are resolved through a bindings map keyed by action id. The
// defaults below are mirrored as `settings.controls.bindings` on first run; the Settings/Controls
// tab captures a new key per action and persists it. Input reads state.settings.controls.bindings
// (falling back to DEFAULT_BINDINGS) so changes take effect immediately, no restart needed.

// Action -> default KeyboardEvent.code. A binding may map to MULTIPLE codes (e.g. throttle uses
// both KeyW and ArrowUp) so WASD-and-arrows both work out of the box. The settings layer stores an
// array per action; the UI lets the player set a primary + keeps the arrow-cluster as a secondary
// for movement so arrow-key players aren't stranded.
import { projectDynamicFlightStick, recordDynamicFlightStick, resetDynamicFlightStick } from './dynamicFlightStick.js';
import {
  createGamepad,
  normalizePadCurve,
  normalizePadSensitivity,
  sampleGamepadFrame,
  shapePadAxis,
  shapePadVector,
} from './gamepad.js';
import { createLaneTouchReducer } from './mobile/laneTouchReducer.js';
import { createMasslineInputGrammar, MASSLINE_HOLD_S } from './masslineInputGrammar.js';
import { wrapAngle } from '../core/rng.js';
import { massline2Flag, travelFlag } from '../data/featureFlags.js';
import { TRAVEL_DRIVE_STATES } from '../core/flight/propulsionKernel.js';
import { isThrowArmPayload, releaseAssistMode } from './masslineThrow.js';
import { resolveSteeringView } from './racingSteer.js';
import { noteSwarmPilotAction, swarmPilotHasActed, swarmPilotIsActing } from './swarmSafety.js';
import { FLIGHT_CORE_KEYS, isSwarmControls } from '../data/swarmControls.js';
import { contextActionAllowed, contextStockBindings } from '../data/inputContexts.js';
import { armedOrdnanceCounts } from '../data/impulseChargeReadModel.js';
import {
  POWER_VERBS, bombUsesCharge, powerVerbFor, powerUsesReleasePreview, savedCodesForPower, setHeldPower,
} from './powerVerbs.js';
import { applyAimAssist, coneAimAssistTarget } from '../combat/aimAssist.js';

// R17: S held above this forward speed (wu/s) is a brake; below it, S reverses.
const S_BRAKE_MIN_FORWARD_SPEED = 25;

// Pad twin-stick aim steering (below): turnIntent saturates at ±1 beyond this much
// nose-to-aim error (rad), so the ship's own yaw controller (rate caps, banking, class
// tuning) shapes the actual turn. The mouse pointer never steers the nose.
const HELM_SOFT_ANGLE = 0.55;
const HELM_DEADBAND = 0.012;   // rad — below this the nose is "on" the aim; stops micro-jitter
const BRAKE_SOFT_SPEED = 24;   // wu/s — counter-thrust ramps down below this for a smooth settle

// CONTROLLER-1 pad aim: the reticle rides stick deflection between these distances (wu), and
// the soft assist eases the crosshair toward a hostile inside the cone — an aim aid, not a lock.
const PAD_AIM_MIN_DIST = 110;
const PAD_AIM_MAX_DIST = 380;


// ---- Travel Burn latch (atlas D5 / W1-5) ------------------------------------------------------
// The kernel is PURE and only ever shapes the governor cap; the state machine, its timers and its
// bindings live here with the input owner (propulsionKernel.js:22-24). `TRAVEL_DRIVE_STATES` is
// imported rather than redeclared so there is exactly one spelling of the axis in the tree.
//
// Spool is a deliberate commitment window, not a loading bar: engaging costs you ~1.6 s during
// which you are still fully manoeuvrable but not yet gaining cap, so committing to a burn in a
// hot sector is a real decision. Cooldown is the price of breaking it.
const TRAVEL_SPOOL_S = 1.6;
const TRAVEL_COOLDOWN_S = 3;
// Below this the pilot is not really "braking" — it keeps a feathered retro-touch from dropping a
// long haul, while a deliberate brake still breaks the latch instantly.
const TRAVEL_BRAKE_BREAK_EPS = 0.08;

function neutralTravelDrive() {
  return {
    // --- kernel-facing contract (propulsionKernel.js normalizeTravelDrive). Extra keys below are
    // ignored by the kernel, so HUD/diagnostic fields can share this one published address.
    state: 'off',
    cap: 0,          // carried ramp state: the kernel advances it, we feed it straight back
    rampMult: 1,     // lane infrastructure (D8) multiplies this; nothing does yet
    // --- latch-owned timers and provenance (never read by the kernel)
    spoolT: 0,
    cooldownT: 0,
    engagedT: 0,
    breakReason: null,
  };
}

/**
 * True when the pilot is actively braking hard enough to break the latch.
 *
 * D5's feel rule is an ASYMMETRY and it is the whole point of the feature: **braking breaks the
 * latch, steering does not.** So this reads the brake actuator and reverse throttle ONLY — it must
 * never consult `turnIntent` or `moveX`. A pilot correcting course, carving, or spinning the nose
 * mid-burn keeps the burn; a pilot who reaches for the brake has decided to stop travelling.
 */
function travelBrakeBreaks(inp) {
  if (!inp) return false;
  if (inp.brake) return true;
  return finiteOr(inp.moveZ, 0) < -TRAVEL_BRAKE_BREAK_EPS;
}

/**
 * Interdiction seam (D5: "Damage or lane disruption forces Cooldown — that is the interdiction
 * hook"). Wired now, triggered by nothing yet: D8's lane prototype and the damage path are the
 * intended writers. Both a level flag and a one-shot request are honoured so a future disruptor
 * can either hold the drive down or knock it out once.
 */
function travelDisrupted(state) {
  const p = state && state.player;
  if (!p) return false;
  const drive = p.travelDrive;
  if (drive && (drive.disrupted === true || drive.disruptRequest === true)) return true;
  return false;
}

function travelDisruptionReason(state) {
  const p = state && state.player;
  const drive = p && p.travelDrive;
  if (!drive) return null;
  if (drive.disruptRequest === true) return drive.disruptReason || 'disrupted';
  if (drive.disrupted === true) return 'disrupted';
  return null;
}

function clearTravelDisruptRequest(state) {
  const drive = state && state.player && state.player.travelDrive;
  if (drive && drive.disruptRequest === true) {
    drive.disruptRequest = false;
    drive.disruptReason = null;
  }
}

function finiteOr(v, fallback) { return Number.isFinite(v) ? v : fallback; }

/**
 * Advance the travel-drive latch one tick and publish `state.input.travelDrive` for the kernel.
 *
 * THE CARRIED-CAP ROUND TRIP IS THE WHOLE RAMP. The kernel is pure: it consumes `travelDrive.cap`,
 * advances it one step toward the ceiling, and republishes it at `result.telemetry.travelCap`
 * (kernel :324-325, :871). Nobody persists it in between — we read last tick's published value back
 * off the player's flight frame and hand it in again. `input` is first in UPDATE_ORDER and
 * `flightSlot` is later, so "last tick" is exactly right; dropping this feedback would leave the
 * cap pinned at its seed and the drive would do nothing at all.
 *
 * Everything here is gated on `travelFlag('travelBurn')` read at CALL TIME. Under node the flag is
 * false, so not one key is written and the sim goldens cannot see this system.
 */
function stepTravelLatch(host, state, inp, dt, lineOwnsAxis = false) {
  if (!travelFlag('travelBurn')) {
    // Flag off: leave no trace at all, and drop any latch state a flag flip mid-session left behind.
    if (inp.travelDrive) delete inp.travelDrive;
    host._travel = null;
    return;
  }

  const drive = host._travel || (host._travel = neutralTravelDrive());
  const step = Math.max(0, finiteOr(dt, 0));
  const pressed = host._travelEdge;
  const disrupted = travelDisrupted(state);
  const disruptionReason = travelDisruptionReason(state);
  // Line control spends reverse on the rope. That axis is not a decision to drop the burn.
  // A dedicated brake button still breaks it, because the caller leaves lineOwnsAxis false then.
  const braking = lineOwnsAxis ? false : travelBrakeBreaks(inp);
  // Forward the LEVEL flag on the published block, not just the one-shot latch transition: the
  // kernel's normalizeTravelDrive consumes `disrupted` to hold the ramp down AND (D8) to treat
  // the dead beacon as the environmental force that spends overspeed toward the falling ceiling.
  drive.disrupted = disrupted;

  // Feed the kernel's published ramp back in. Reading the frame the kernel actually wrote (rather
  // than re-deriving a ramp here) keeps ONE owner of the ramp maths — the kernel.
  const player = state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
  const frame = player && player._flightFrame;
  if (frame && Number.isFinite(frame.travelCap)) drive.cap = Math.max(0, frame.travelCap);
  if (frame && Number.isFinite(frame.travelCeiling)) drive.ceiling = frame.travelCeiling;

  const toCooldown = (reason) => {
    drive.state = 'cooldown';
    drive.cooldownT = 0;
    drive.engagedT = 0;
    drive.spoolT = 0;
    drive.breakReason = reason;
  };

  switch (drive.state) {
    case 'off':
      if (disrupted) { toCooldown(disruptionReason || 'disrupted'); break; }
      if (pressed) { drive.state = 'spooling'; drive.spoolT = 0; drive.breakReason = null; }
      break;

    case 'spooling':
      // Disruption and braking both kill a spool. A second press is a CANCEL, not a disengage:
      // nothing was earned yet, so it costs no cooldown — the punishment is for breaking a burn.
      if (disrupted) { toCooldown(disruptionReason || 'disrupted'); break; }
      if (braking) { toCooldown('brake'); break; }
      if (pressed) { drive.state = 'off'; drive.spoolT = 0; drive.breakReason = 'cancelled'; break; }
      drive.spoolT += step;
      if (drive.spoolT >= TRAVEL_SPOOL_S) {
        drive.state = 'engaged';
        drive.spoolT = TRAVEL_SPOOL_S;
        drive.engagedT = 0;
        drive.breakReason = null;
      }
      break;

    case 'engaged':
      if (disrupted) { toCooldown(disruptionReason || 'disrupted'); break; }
      if (braking) { toCooldown('brake'); break; }
      if (pressed) { toCooldown('pilot'); break; }
      drive.engagedT += step;
      break;

    case 'cooldown':
    default:
      drive.cooldownT += step;
      // A live disruption holds the drive down rather than letting the timer run out under it.
      if (disrupted) drive.cooldownT = 0;
      else if (drive.cooldownT >= TRAVEL_COOLDOWN_S) {
        drive.state = 'off';
        drive.cooldownT = 0;
        // The break reason PERSISTS while the disengaged cap record decays: the kernel spends
        // overspeed toward the falling ceiling only for a world-caused break (D8 disruption), and
        // it must still know that after the ship has coasted clear of the dead segment. A pilot
        // reason ('pilot'/'brake') keeps the settle-to-rest coast. The next press overwrites it.
      }
      break;
  }

  clearTravelDisruptRequest(state);
  if (!TRAVEL_DRIVE_STATES.includes(drive.state)) drive.state = 'off';

  // One published address, kernel-shaped. Extra keys are ignored by normalizeTravelDrive and are
  // what the HUD reads, so the latch has a single source of truth.
  inp.travelDrive = drive;
}

// Verb keys shared by both schemes (GDD 2.0 physics verbs + sensors).
//
// THE NUMBER ROW IS THE FIVE POWERS (owner 2026-10-22, src/systems/powerVerbs.js). Eight
// overlapping verbs (Charge, Blast, Seed, Well, Repel, Cone, Skim, Bomb) became five, one job
// each: 1 PULL · 2 SHOVE · 3 PIN · 4 BOMB · 5 RIG. The rank on the HUD (powerRail.js / the ORRERY
// Cluster's ordnance crescent) reads the same five in the same order, so the shelf is one hotbar.
// G18-02: the digits are the only power seats — the old letter aliases moved to the wheel, and
// the Line has its own key outside the power row.
//
// The old verb names are still the internal action flags the owners consume; input turns each
// power press into them below. They are also lookup aliases (see binding()), so every surface
// that asks for an old name's key reads the power's key.
//
// Prompt answers still win the row while a decision is live: contactHail/promptDeck/wingmanRadial
// capture and swallow their digits on document capture, and flight input is neutralized under
// modals (`modalInputActive`) — the same slot-claim contract the rail was designed around.



/**
 * Pure Pilot keyboard projection after rebind resolution.
 *
 * The live input tick and deterministic public-control harness share this one semantic owner:
 * A/D always yaws, strafe rides its own seats (rebound keys or the wheel latches), S reverses,
 * and the dedicated brake stops. A/D must not strafe under
 * thrust. Vectoring would then aim the path at nose + atan2(strafe, throttle), the hull would
 * sit out of its trail while the key was held, and the lead bound would not see it.
 */
export function projectPilotFlightControls({
  forward = false,
  reverse = false,
  brakeHeld = false,
  yawLeft = false,
  yawRight = false,
  strafeLeft = false,
  strafeRight = false,
  boost = false,
} = {}, out = null) {
  const side = (yawRight ? 1 : 0) - (yawLeft ? 1 : 0);
  const explicit = (strafeRight ? 1 : 0) - (strafeLeft ? 1 : 0);
  const projected = out && typeof out === 'object' ? out : {};
  projected.moveX = explicit;
  projected.moveZ = (forward ? 1 : 0) - (reverse ? 1 : 0);
  projected.turnIntent = side;
  projected.lineOrbit = side;
  projected.boost = boost === true;
  projected.brake = brakeHeld === true;
  return projected;
}



/** Flight actions the default route teaches. Interface keys live in `src/ui/bindings.js`. */
export const TAUGHT_FLIGHT_ACTIONS = Object.freeze([
  'forward', 'reverse', 'brake', 'yawLeft', 'yawRight', 'strafeLeft', 'strafeRight',
  'boost', 'fire', 'autoFire', 'countermeasure', 'tether', 'reelIn', 'reelOut', 'contextWheel',
  'pull', 'shove', 'pin', 'bomb', 'rig', 'cycleBomb',
  'siteBeam', 'scanPulse', 'cruise', 'deployShieldPylon',
]);

/**
 * Live bound KeyboardEvent.code list for a flight action.
 * Player rebinds win, then the active scheme, then classic defaults.
 */

// The key-code fallback table, eventCode() and actionForCode() moved to the capture leaf
// (src/core/inputCapture.js) — the descriptor builders and this reducer share that one owner.

const OPPOSING_ACTIONS = new Map([
  ['forward', 'reverse'],
  ['reverse', 'forward'],
  ['yawRight', 'yawLeft'],
  ['yawLeft', 'yawRight'],
  ['strafeRight', 'strafeLeft'],
  ['strafeLeft', 'strafeRight'],
]);

function clearActionCodes(state, keys, action, exceptCode) {
  for (const code of binding(state, action)) {
    if (code !== exceptCode) keys[code] = false;
  }
}

function legacySteeringArrowHeld(state, keys, code, yawAction, strafeAction) {
  if (!keys[code]) return false;
  const custom = state.settings?.controls?.bindings;
  // These schemes share the same directional fallback at different throttle settings. An
  // explicit remap to a different action takes over that physical key across scheme changes.
  for (const action in custom) {
    if (!Object.hasOwn(custom, action) || action === yawAction || action === strafeAction) continue;
    const codes = custom[action];
    if (Array.isArray(codes) ? codes.includes(code) : codes === code) return false;
  }
  return true;
}

/**
 * Deterministic keyboard event transition shared by the DOM listener and fixed-tick harnesses.
 * Ordinary opposing axes retain last-input-wins; a player saucer keeps both for cancellation.
 * Dedicated actions such as
 * brake do not need an impossible simultaneous-axis state.
 */
export function transitionFlightKeyState(
  state,
  currentKeys = {},
  {
    code = '',
    pressed = false,
    blocked = false,
  } = {},
) {
  const nextKeys = Object.assign(Object.create(null), currentKeys);
  if (typeof code !== 'string' || code.length === 0) return nextKeys;
  if (blocked || pressed !== true) {
    nextKeys[code] = false;
    return nextKeys;
  }
  const action = actionForCode(state, code);
  const opposingAction = action && OPPOSING_ACTIONS.get(action);
  // A disc averages physically held directions. Conventional ships retain last-input-wins.
  const saucer = isPlayerSaucer(state?.entities?.get?.(state?.playerId));
  if (opposingAction && !saucer) {
    clearActionCodes(state, nextKeys, opposingAction, code);
  }
  nextKeys[code] = true;
  return nextKeys;
}

function applyFlightKeyTransition(keys, nextKeys) {
  for (const code of Object.keys(nextKeys)) keys[code] = nextKeys[code];
}

// Verbs that must not collapse into the key map. Movement stays on the map itself.
const SAMPLED_EDGE_ACTIONS = new Set([
  'tether', 'fire', 'pull', 'shove', 'pin', 'bomb', 'rig', 'scanPulse', 'cruise', 'deployBeacon',
  'cycleBomb', 'cloak', 'travelBurn', 'jettisonLot', 'deployShieldPylon', 'autoFire',
  'countermeasure', 'scoop',
]);

// Do not let held menu confirmations fire on the first flight tick. Steering stays live.
const BIRTH_CONFIRM_CODES = new Set(['Enter', 'NumpadEnter', 'Space']);

function isBirthFencedCode(state, code) {
  return BIRTH_CONFIRM_CODES.has(code) || actionForCode(state, code) === 'fire';
}

function birthFenceKeys(host) {
  return host._birthFenceKeys || (host._birthFenceKeys = Object.create(null));
}

// Pad verbs that must re-prove a deliberate press after a lifecycle reset (blur, dock, resume).
// The first connected sample must be neutral before a held button can re-arm an edge verb — a
// chord physically held across a dock or a tab-hide must not fire the moment the pad publishes
// again. The bomb bay verbs always read this gate; adding them here repairs a silent no-op.
// Continuous pad controls use the same fence. Their raw gamepad samples remain truthful, but a
// held trigger, shoulder or stick must not become flight authority again until a connected neutral
// sample proves the physical control was released. The modal/mode fence reapplies this set while
// flight is unavailable, so a press made inside a screen cannot arm the next flight tick.
const GAMEPAD_LIFECYCLE_CONTINUOUS_ACTIONS = Object.freeze([
  'fire', 'mine', 'boost', 'brake', 'leftStick', 'rightStick',
]);

const GAMEPAD_LIFECYCLE_QUARANTINE_ACTIONS = Object.freeze([
  'massline', 'countermeasure', 'travelBurn', 'autoTarget', 'shove',
  'bomb', 'cycleBomb',
  'scanPulse', 'cruise', 'deployBeacon', 'pin', 'pull', 'rig',
  'siteBeam', 'cloak', 'jettisonLot', 'deployShieldPylon',
  // gyreSnare is a held pad chord (RB+Y): a grip held across a dock or tab-hide must not
  // re-fire the beam the moment the pad publishes again.
  'gyreSnare',
  ...GAMEPAD_LIFECYCLE_CONTINUOUS_ACTIONS,
]);

function freshGamepadLifecycleQuarantine({ continuous = false } = {}) {
  // A plain object, not Object.create(null): the lifecycle suites deep-compare this map against
  // an object literal, and the keys are a fixed internal table, never player-supplied names.
  const q = {};
  for (const action of GAMEPAD_LIFECYCLE_QUARANTINE_ACTIONS) {
    q[action] = continuous || !GAMEPAD_LIFECYCLE_CONTINUOUS_ACTIONS.includes(action);
  }
  return q;
}

// FB-113: hold verbs a player may opt into press-to-toggle latches for. `massline` is the
// tether/Massline hold; reelIn/reelOut are the dedicated winch keys. Defaults are all off —
// accessibility.holdToToggle[verb] flips one on. A latch survives until the next press edge or
// a context change (dock, death, any screen/modal, lifecycle reset).
export const HOLD_TO_TOGGLE_ACTIONS = Object.freeze([
  'boost', 'brake', 'gyreSnare', 'massline', 'reelIn', 'reelOut',
]);

function holdToToggleEnabled(state) {
  const map = state && state.settings && state.settings.accessibility
    && state.settings.accessibility.holdToToggle;
  return (verb) => !!(map && map[verb] === true);
}

/**
 * FB-113: merge a physical hold with its opt-in latch. `held` is the merged physical sample this
 * tick; `prev` tracks the previous physical sample so a fresh press edge flips the latch; `latch`
 * owns the toggled state. A verb not enabled never latches (returns the physical value).
 */
function applyHoldToggle(latches, edges, verb, held, enabled) {
  const prev = !!edges[verb];
  edges[verb] = !!held;
  if (!enabled) {
    latches[verb] = false;
    return !!held;
  }
  if (held && !prev) latches[verb] = !latches[verb];
  return !!held || latches[verb] === true;
}

function resetHoldToggleLatches(latches, edges) {
  if (latches) for (const verb of HOLD_TO_TOGGLE_ACTIONS) latches[verb] = false;
  if (edges) for (const verb of HOLD_TO_TOGGLE_ACTIONS) edges[verb] = false;
}
const KEY_EDGE_CAP = 64;
// Touch snapshots can include a whole tap between fixed steps. Preserve discrete action presses
// in the same bounded queue as keyboard edges; their final held levels alone cannot carry a tap.
const SAMPLED_TOUCH_PRESS_ACTIONS = new Set([...POWER_VERBS, 'fire', 'deployShieldPylon', 'scanPulse', 'telekinesis']);

function flightEdgeQueue(host) {
  return host._keyEdgeQueue || (host._keyEdgeQueue = []);
}

function rejectFlightEdge(host, edge, reason) {
  host._flightActions?.reject(edge.actionSequence, host.state?.tick ?? 0, reason);
}

function clearFlightEdges(host, reason) {
  if (!host._keyEdgeQueue) return;
  for (const edge of host._keyEdgeQueue) rejectFlightEdge(host, edge, reason);
  host._keyEdgeQueue.length = 0;
}

function issueFlightEdge(host, edge) {
  const targetId = edge.attachment?.targetId ?? edge.tetherPreview?.selected?.targetId ?? null;
  const targetGeneration = edge.attachment?.targetGeneration
    ?? edge.tetherPreview?.selected?.occupantGeneration ?? null;
  return host._flightActions?.issue({
    action: edge.action, pressed: edge.pressed, source: edge.source || 'keyboard',
    capturedAt: edge.capturedAt ?? null, targetId, targetGeneration,
  });
}

function faultFlightActions(host, message) {
  host._flightEdgeFault = new RangeError(message);
  host.releaseHeldControls?.('input-overflow');
}

function appendFlightEdge(host, edge, overflow = 'fault') {
  if (host._flightEdgeFault) return false;
  const queue = flightEdgeQueue(host);
  edge.actionSequence = issueFlightEdge(host, edge);
  if (queue.length === KEY_EDGE_CAP || edge.actionSequence === 0) {
    rejectFlightEdge(host, edge, 'input-overflow');
    // A burst of sampled touch taps is a queue, not an input fault: the first 64 play,
    // the extra taps in that batch are rejected, and a fresh tap after the drain still works.
    // Keyboard, gamepad, wheel and mouse callers still fault so a lost press is surfaced,
    // and a ledger that cannot reserve any sequence (0) faults on every source.
    if (overflow !== 'drop' || edge.actionSequence === 0) {
      faultFlightActions(host, `Flight action capacity exceeded at ${edge.action}`);
    }
    return false;
  }
  queue.push(edge);
  return true;
}

/**
 * One keyboard transition in the order it was sampled. Repeat packets and a press that
 * started under a modal, text field, or button are not flight edges.
 */
export function applyFlightKeyEvent(host, event = {}) {
  if (!host || !host._keys || host._flightEdgeFault) return false;
  const code = event.code;
  if (typeof code !== 'string' || code.length === 0) return false;
  const keys = host._keys;
  const pressed = event.pressed === true;
  const blocked = event.blocked === true;
  // Launch-birth fence: a release consumes the fence; a repeat while fenced is still the
  // outgoing hold and must not re-arm (continuous verbs included). A non-repeat press while
  // fenced can only follow a lost keyup, so it is a genuine new press and clears the fence.
  const fence = birthFenceKeys(host);
  if (!pressed) {
    if (fence[code]) delete fence[code];
  } else if (fence[code]) {
    if (event.repeat === true) return false;
    delete fence[code];
  }
  const swallowed = host._swallowedFlightKeys || (host._swallowedFlightKeys = Object.create(null));
  // A held movement key can resume after blur. Discrete actions need a new press to
  // sample the current input context and displayed target or attachment.
  const repeatRearmsHeldKey = pressed && event.repeat === true && !blocked
    && !keys[code] && !SAMPLED_EDGE_ACTIONS.has(actionForCode(host.state, code));
  if (pressed && event.repeat === true && !repeatRearmsHeldKey) {
    if (!blocked && !swallowed[code]) host._kbmActivityPending = true;
    return false;
  }
  if (pressed && blocked) {
    swallowed[code] = true;
    keys[code] = false;
    return false;
  }
  if (!pressed && swallowed[code]) {
    delete swallowed[code];
    keys[code] = false;
    return false;
  }
  if (repeatRearmsHeldKey) delete swallowed[code];
  const wasDown = !!keys[code];
  applyFlightKeyTransition(keys, transitionFlightKeyState(host.state, keys, {
    code, pressed, blocked: false,
  }));
  if (!pressed && !wasDown) return false;
  if (pressed) host._kbmActivityPending = true;
  if (pressed && code === 'Backspace' && telekinesisPhase(host) === 'aim') {
    host._tkRightHeld = false;
    host._tkLeftDown = false;
    pushTelekinesisEdge(host, 'cancel', true);
    return true;
  }
  // Tab and Shift-Tab lock even while a cast is open (the freeze is when you pick the ace); Backspace
  // in a cast is its cancel, handled above.
  if (pressed && (code === 'Tab' || code === 'Backspace')) {
    pushSelectEdge(host, code === 'Backspace' ? 'clear' : (event.shiftKey === true ? 'shiftTab' : 'tab'));
    return true;
  }
  const action = actionForCode(host.state, code);
  if (!SAMPLED_EDGE_ACTIONS.has(action)) return true;
  if (!pressed && action !== 'tether' && action !== 'fire') return true;
  if (action === 'fire' && (host._m0 || host._heldExcept?.(host.state, action, code))) return true;
  const edge = { code, pressed, action, capturedAt: event.capturedAt };
  if (action === 'tether') {
    const downTimes = host._lineKeyDownTimes || (host._lineKeyDownTimes = Object.create(null));
    const timeStamp = event.timeStamp;
    if (pressed) {
      edge.attachment = event.tetherAttachment === undefined
        ? captureLineIdentity(host.state) : event.tetherAttachment;
      edge.pressWallMs = event.pressWallMs;
      downTimes[code] = { timeStamp, attachment: edge.attachment };
      if (event.tetherPreview) edge.tetherPreview = event.tetherPreview;
    } else {
      const down = downTimes[code];
      if (Number.isFinite(down?.timeStamp) && Number.isFinite(timeStamp) && timeStamp >= down.timeStamp) {
        edge.pressS = (timeStamp - down.timeStamp) / 1000;
      }
      edge.attachment = down?.attachment;
      delete downTimes[code];
    }
  }
  // T15: a discrete verb pressed while flight input is momentarily neutralized (dock beat,
  // overlay transition) is buffered for a short window instead of dying silently — it replays
  // the first tick flight owns input again. The clock is simTime: deterministic, never wall.
  if (pressed && BUFFERED_FLIGHT_VERBS.includes(action) && host.state
      && shouldNeutralizeFlightInput(host.state, modalInputActive())) {
    const nowS = Number.isFinite(host.state.simTime) ? host.state.simTime : 0;
    if (!host._edgeBuffer) host._edgeBuffer = createInputEdgeBuffer();
    host._edgeBuffer.record(action, nowS, code);
    return true;
  }
  return appendFlightEdge(host, edge);
}

// Touch power and pylon presses share the bounded sampled queue with keys. A worker can drain
// both the tap and its neutral frame before stepping; the final hold alone loses that tap.
function discardDeviceFlightEdges(host, source, reason, action = null) {
  const queue = host._keyEdgeQueue;
  if (queue) for (let i = queue.length - 1; i >= 0; i--) {
    const edge = queue[i];
    if (edge.source === source && (action == null || edge.action === action)) {
      rejectFlightEdge(host, edge, reason);
      queue.splice(i, 1);
    }
  }
}

function discardSampledTouchPresses(host, action = null) {
  discardDeviceFlightEdges(host, 'touch', 'touch-canceled', action);
}

function discardStaleTouchEdges(host, state) {
  const queue = host._keyEdgeQueue;
  if (!queue?.length) return;
  for (let i = queue.length - 1; i >= 0; i--) {
    const edge = queue[i];
    if (edge.source === 'touch' && edge.sector !== state.world?.currentSectorId) {
      rejectFlightEdge(host, edge, 'sector-changed');
      queue.splice(i, 1);
    }
  }
}

// A sampled release must outrank a newer raw hold until its tick has run.
function takeSampledEdge(host, state, action) {
  const queue = host._keyEdgeQueue;
  if (!queue?.length) return null;
  for (let i = 0; i < queue.length; i++) {
    const edge = queue[i];
    if (edge.action !== action) continue;
    queue.splice(i, 1);
    host._flightActions?.take(edge.actionSequence, state.tick);
    return edge;
  }
  return null;
}

function takeSampledPress(host, state, action) {
  return takeSampledEdge(host, state, action)?.pressed === true;
}

// Row 493: another press of this power is still waiting in the sampled queue, so the press taken
// this update was let go before it (the queue records presses only; see _resolvePowerFire).
function queuedPowerPress(host, power) {
  const queue = host._keyEdgeQueue;
  if (!queue || queue.length === 0) return false;
  for (let i = 0; i < queue.length; i += 1) {
    const queued = queue[i];
    if (queued && queued.pressed && queued.action === power) return true;
  }
  return false;
}

function takeOldestTetherEdge(host, state, allowThrowTap) {
  const edge = takeSampledEdge(host, state, 'tether');
  if (!edge) return null;
  const queue = host._keyEdgeQueue;
  // A complete tap over a throwable must reach this tick even in slow time. A latch,
  // anchor, hold or other seat still needs its own ordered transition.
  if (allowThrowTap && edge.pressed && edge.attachment && edge.source !== 'touch'
    && !host._held(state, 'tether') && isCurrentAttachment(edge.attachment, state.player.tether, state)) {
    const next = queue.findIndex((e) => e.action === 'tether');
    const up = queue[next];
    if (up && !up.pressed && up.code === edge.code && up.pressS < MASSLINE_HOLD_S - 1e-10
      && canAimAttachedThrow(state)) {
      queue.splice(next, 1);
      host._flightActions?.take(up.actionSequence, state.tick);
      edge.tap = true;
      edge.pressS = up.pressS;
      edge.actionSequence = up.actionSequence;
    }
  }
  return edge;
}

// Focus loss releases keys that are still down. Drop only the unmatched press for those
// keys so the hold cannot latch after the window is gone. A tap that already released
// stays queued and still reaches the next sim step.
function dropUnreleasedHeldEdges(host, keys, reason) {
  const queue = host._keyEdgeQueue;
  if (!queue || queue.length === 0 || !keys) return;
  const lastPress = Object.create(null);
  for (let i = 0; i < queue.length; i += 1) {
    const edge = queue[i];
    if (!edge || typeof edge.code !== 'string') continue;
    lastPress[edge.code] = edge.pressed ? i : -1;
  }
  const drop = [];
  for (const code in keys) {
    if (!keys[code]) continue;
    const index = lastPress[code];
    if (index >= 0) drop.push(index);
  }
  if (drop.length === 0) return;
  const skip = new Set(drop);
  let write = 0;
  for (let i = 0; i < queue.length; i += 1) {
    if (skip.has(i)) {
      rejectFlightEdge(host, queue[i], reason);
      continue;
    }
    queue[write] = queue[i];
    write += 1;
  }
  queue.length = write;
}


// --- sim-lane overrides ------------------------------------------------------
// The lane viewport/modal latch moved to the capture leaf (src/core/inputCapture.js): the
// worker lane host seeds it there, and this reducer reads the same module instance, so both
// lanes reduce identical inputs. The leaf's per-realm state is what lets the title thread
// capture against the live DOM while the worker reduces against the shipped fold.

function syncPointerScreen(state, x, y) {
  if (!state || !state.input || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const pointerScreen = state.input.pointerScreen || (state.input.pointerScreen = { x: 0, y: 0, active: false });
  pointerScreen.x = x;
  pointerScreen.y = y;
  pointerScreen.active = true;
}

function centeredPointer() {
  const { width, height } = viewportSize();
  return {
    width,
    height,
    cx: width * 0.5,
    cy: height * 0.5,
  };
}

function neutralAutoTargetVector() {
  return { active: false, screenX: 0, screenY: 0, worldX: 0, worldZ: 0, magnitude: 0 };
}


function writeAutoTargetVector(
  inp,
  worldX = 0,
  worldZ = 0,
  active = false,
  screenX = worldX,
  screenY = worldZ,
  magnitudeOverride = null,
) {
  const vector = inp.autoTargetVector && typeof inp.autoTargetVector === 'object'
    ? inp.autoTargetVector
    : (inp.autoTargetVector = neutralAutoTargetVector());
  const x = Number.isFinite(worldX) ? worldX : 0;
  const z = Number.isFinite(worldZ) ? worldZ : 0;
  const magnitude = active
    ? Math.min(1, Number.isFinite(magnitudeOverride) ? magnitudeOverride : Math.hypot(x, z))
    : 0;
  vector.active = magnitude > 0.001;
  vector.screenX = Number.isFinite(screenX) ? Math.max(-1, Math.min(1, screenX)) : 0;
  vector.screenY = Number.isFinite(screenY) ? Math.max(-1, Math.min(1, screenY)) : 0;
  vector.worldX = vector.active ? x : 0;
  vector.worldZ = vector.active ? z : 0;
  vector.magnitude = vector.active ? magnitude : 0;
  return vector;
}

// A map, a pause, or a focus loss used to keep the G-mode knob where the pilot left it.
// The next flight tick then republished that shove as thrust. Discard the knob and the
// vector it already published. The mode itself stays; only a fresh packet steers again.
function discardCombatStick(host) {
  host._combatStickPilotRun = null;
  const { width, height } = centeredPointer();
  resetDynamicFlightStick(host, width, height);
  const inp = host && host.state && host.state.input;
  if (inp) writeAutoTargetVector(inp);
}

function stickViewport() {
  // Pass a collapsed window through as itself. viewportSize() floors at 1px for the pointer,
  // which would turn a minimize into a real radius and keep commanding thrust.
  const laneViewport = laneViewportOverride();
  if (laneViewport) return { width: laneViewport.width, height: laneViewport.height };
  const width = typeof innerWidth === 'number' ? innerWidth : 1;
  const height = typeof innerHeight === 'number' ? innerHeight : 1;
  return { width, height };
}

function recordAutoTargetStick(host, movementX, movementY) {
  const { width, height } = stickViewport();
  return recordDynamicFlightStick(host, movementX, movementY, width, height);
}

function publishAutoTargetStick(host, inp) {
  const { width, height } = stickViewport();
  const vector = projectDynamicFlightStick(host, width, height);
  return writeAutoTargetVector(
    inp,
    vector.worldX,
    vector.worldZ,
    vector.active,
    vector.screenX,
    vector.screenY,
    vector.magnitude,
  );
}

/** Deterministic ms clock from simTime (gameplay paths). N2. */
function simClockMs(state) {
  const t = state && Number.isFinite(state.simTime) ? state.simTime : 0;
  return t * 1000;
}

// Presentation-relative intent only: raw device axes and the propulsion owner stay untouched.
function stickWorldDirection(host, state, player, axes) {
  const out = host._stickWorld || (host._stickWorld = { x: 0, z: 0 });
  out.x = axes.x; out.z = axes.y;
  if (resolveSteeringView(state) !== 'racing') return out;
  const projected = host.helpers?.screenToWorldDirection?.(axes, out);
  if (projected && Number.isFinite(projected.x) && Number.isFinite(projected.z)) return projected;
  // Input-only hosts have no rendered camera; the stern convention follows the hull.
  const yaw = Number.isFinite(player.rot) ? player.rot : 0;
  out.x = Math.cos(yaw) * axes.y - Math.sin(yaw) * axes.x;
  out.z = Math.sin(yaw) * axes.y + Math.cos(yaw) * axes.x;
  return out;
}

// --- normalized DOM-event reducers -------------------------------------------
// One DOM event, one descriptor, one reducer — shared by the real DOM adapter
// (descriptors built from live events on the presenting lane) and the sim-lane
// path (descriptors shipped to the sim's realm via ingestLaneDomEvent). Field
// names are the wire contract. `uiCommand`/`offCanvas`/`neutralize` are computed
// on the realm that owns the DOM — the sim realm replays them verbatim.
// The descriptor builders, the line-identity reads and the pointer-surface binding live in
// the capture leaf (src/core/inputCapture.js) — one owner for the lane wire contract, imported
// at the top of this file and re-exported for the input system's existing readers.

export function domKeyEvent(host, d = {}) {
  if (d.repeat !== true) requestInstantTick(); // a key edge is read on the next frame while time is almost frozen
  applyFlightKeyEvent(host, {
    code: d.code,
    pressed: d.pressed === true,
    repeat: d.repeat === true,
    shiftKey: d.shiftKey === true,
    blocked: d.blocked === true,
    tetherAttachment: d.tetherAttachment,
    tetherPreview: d.tetherPreview,
    pressWallMs: d.pressWallMs,
    timeStamp: d.timeStamp,
    capturedAt: d.capturedAt,
  });
}

function projectMouseAim(host, state) {
  const mouse = state.settings?.controls?.mouse || {};
  const sens = normalizePadSensitivity(mouse.sensitivity);
  const ndc = host._aimNdc || (host._aimNdc = { x: 0, y: 0 });
  ndc.x = host._ndc.x * sens;
  ndc.y = host._ndc.y * sens * (mouse.invertY ? -1 : 1);
  return host.helpers?.raycastToPlane
    ? host.helpers.raycastToPlane(ndc, host._rayHit || (host._rayHit = { x: 0, z: 0 }))
    : host._laneCursorProjection;
}

function sampleMouseTetherPointer(host, state) {
  if (!host._screen.active || state.input?.autoFire) return null;
  if (!host.helpers?.raycastToPlane) return host._laneTetherPointer;
  if (!host._tetherPointerOnCanvas) return null;
  const hit = host.helpers.raycastToPlane(host._ndc, host._tetherRayHit ||= { x: 0, z: 0 });
  return Number.isFinite(hit?.x) && Number.isFinite(hit?.z)
    ? { x: hit.x, z: hit.z, active: true, screenX: host._screen.x, screenY: host._screen.y } : null;
}

export function domPointerMoveEvent(host, d = {}) {
  if (!host || !Number.isFinite(d.clientX) || !Number.isFinite(d.clientY)) return;
  if (typeof d.overFlightCanvas === 'boolean') host._tetherPointerOnCanvas = d.overFlightCanvas;
  const geometry = centeredPointer();
  if (host.state && host.state.input && host.state.input.autoFire) {
    if (d.neutralize === true || d.uiCommand === true) return;
    // Dynamic combat-stick input records from the mousemove stream ONLY. Browsers
    // dispatch a compatibility mousemove for every pointermove, so accepting both
    // would double the stick displacement whenever pointer lock is absent.
    if (d.type === 'pointermove') return;
    const movementX = Number.isFinite(d.movementX) ? d.movementX : 0;
    const movementY = Number.isFinite(d.movementY) ? d.movementY : 0;
    if (movementX === 0 && movementY === 0) return;
    const accepted = recordAutoTargetStick(host, movementX, movementY);
    if (accepted && !swarmPilotHasActed(host.state)
      && !shouldNeutralizeFlightInput(host.state, modalInputActive())) {
      // Remember the device edge, not the persistent knob or the assist's later axes.
      // Admission waits for input sampling and must still belong to this run/wave.
      host._combatStickPilotRun = host.state.run;
      host._combatStickPilotWave = host.state.run.wave;
    }
    host._screen.x = geometry.cx;
    host._screen.y = geometry.cy;
    host._screen.active = true;
    host._ndc.x = 0;
    host._ndc.y = 0;
  } else {
    host._screen.x = d.clientX;
    host._screen.y = d.clientY;
    host._screen.active = true;
    host._ndc.x = (host._screen.x / geometry.width) * 2 - 1;
    host._ndc.y = -(host._screen.y / geometry.height) * 2 + 1;
  }
  syncPointerScreen(host.state, host._screen.x, host._screen.y);
  // Ignore a duplicate compatibility move and accumulate sub-pixel travel. A click
  // still claims the pointer at rest. A locked mouse reports relative motion only.
  if (!d.uiCommand && !d.neutralize && (d.type === 'mousedown' || host.state?.input?.autoFire
    || host._aimPointerX == null || Math.abs(d.clientX - host._aimPointerX) + Math.abs(d.clientY - host._aimPointerY) >= 3)) {
    host._aimPointerX = d.clientX;
    host._aimPointerY = d.clientY;
    host._kbmActivityPending = host._pointerAimPending = true;
  }
}

// --- telekinesis edges (right mouse) ------------------------------------------------------------
// Right mouse is telekinesis, not the Line (the Line is F, pad LT, the touch key). The DOM events
// become ordered `{ kind, pressed, x, z }` edges (x, z = the world cursor at that edge). They wait
// in a host-side buffer and the input system publishes them as `state.input.telekinesisEdges` at
// the top of its tick, resetting the array first, so the telekinesis system reads them the same
// tick. Kinds: 'right' (box drag), 'left' (direction drag while aiming), 'cancel' (Backspace).
const TELEKINESIS_EDGE_CAP = 32;

function telekinesisPhase(host) {
  return host.state?.player?.telekinesis?.phase ?? null;
}

/** True only while the sim says a cast is open: a refused right press (recharge) leaves the guns alone. */
function telekinesisAiming(host) {
  return telekinesisPhase(host) === 'aim';
}

/**
 * True when the cast is open or about to open on the step these edges ride: a right press still in
 * the unpublished buffer, with the power ready, opens aim before the telekinesis system reads the
 * left edge that follows it on the same step (it reads the list in order). At the 0.03x crawl one sim
 * step spans about half a second of wall time, so a quick box-then-arrow lands both drags on one
 * step; read only from the published phase, that left press went to the guns and the cast never
 * threw (lane 1, 12-07: one box, slowed time, the rock never moved).
 */
function telekinesisAimingOrOpening(host) {
  if (telekinesisAiming(host)) return true;
  const pending = host._tkPending;
  if (!pending || !pending.some((edge) => edge.kind === 'right' && edge.pressed)) return false;
  if (telekinesisPhase(host) !== 'idle' && telekinesisPhase(host) != null) return false;
  const tk = host.state?.player?.telekinesis;
  const now = host.state?.simTime;
  return !(tk && Number.isFinite(tk.readyAt) && Number.isFinite(now) && now < tk.readyAt);
}

function telekinesisCursor(host) {
  // The combat stick (autoFire) pins the pointer ndc to the screen centre, so a right drag would be
  // zero-size; the lane's own cursor projection stays the real cursor in that mode.
  const pinned = host.state?.input?.autoFire === true && host._laneCursorProjection;
  const hit = !pinned && host.helpers?.raycastToPlane && host._ndc
    ? host.helpers.raycastToPlane(host._ndc, host._tkRayHit || (host._tkRayHit = { x: 0, z: 0 }))
    : null;
  const at = hit && Number.isFinite(hit.x) && Number.isFinite(hit.z) ? hit : host._laneCursorProjection;
  return at && Number.isFinite(at.x) && Number.isFinite(at.z) ? at : { x: 0, z: 0 };
}

function pushTelekinesisEdge(host, kind, pressed) {
  const pending = host._tkPending || (host._tkPending = []);
  if (pending.length >= TELEKINESIS_EDGE_CAP) return;
  const at = kind === 'cancel' ? { x: 0, z: 0 } : telekinesisCursor(host);
  pending.push({ kind, pressed, x: at.x, z: at.z });
  if (kind === 'cancel') requestInstantTick();
}

/** Publish this tick's edges (called first thing in update): the array is reset, then refilled. */
function publishTelekinesisEdges(host, state) {
  const inp = state && state.input;
  if (!inp) return;
  const out = Array.isArray(inp.telekinesisEdges) ? inp.telekinesisEdges : (inp.telekinesisEdges = []);
  out.length = 0;
  const pending = host._tkPending;
  if (pending && pending.length) {
    for (let i = 0; i < pending.length; i++) out.push(pending[i]);
    pending.length = 0;
  }
}

// --- selection edges (Tab, Shift-Tab, Backspace, the leash break) --------------------------------
// One ordered list per tick, `state.input.selectEdges` = [{ kind: 'tab' | 'shiftTab' | 'break' |
// 'clear', x, z }] (x, z = the pointer's world point). The targeting system reads it the same tick.
// Tab picks a hostile, Shift-Tab an object, Backspace and a leash break drop the lock. Nothing here
// runs while a telekinesis cast is open: its own keys and drags own the pointer then.
const SELECT_EDGE_CAP = 16;

function pushSelectEdge(host, kind) {
  const pending = host._selPending || (host._selPending = []);
  if (pending.length >= SELECT_EDGE_CAP) return;
  const at = telekinesisCursor(host);
  pending.push({ kind, x: at.x, z: at.z });
}

function publishSelectEdges(host, state) {
  const inp = state && state.input;
  if (!inp) return;
  const out = Array.isArray(inp.selectEdges) ? inp.selectEdges : (inp.selectEdges = []);
  out.length = 0;
  const pending = host._selPending;
  if (pending && pending.length) {
    for (let i = 0; i < pending.length; i++) out.push(pending[i]);
    pending.length = 0;
  }
}

/** A blur, pause or screen over an open cast ends it: the sim sees a cancel, nothing fires. */
function abandonTelekinesisGesture(host) {
  // A cast still queued behind an unpublished right press counts too: without the cancel it
  // would open aim (and slow time) on the first tick after focus returns, its release lost.
  // The cancel rides after any queued edges, so a release already delivered before the blur
  // keeps its deliberate throw and an interrupted drag ends without firing.
  if (telekinesisAimingOrOpening(host)) pushTelekinesisEdge(host, 'cancel', true);
  host._tkRightHeld = false;
  host._tkLeftDown = false;
  // Pad/touch throw drags are the same gesture: a stale held-fire memory would swallow the
  // first fresh press after refocus (or replay a stale arrow release into a later cast).
  host._tkDevLeft = false;
  host._tkDevFirePrev = false;
  host._tkDevice = null;
  host._tkTouchEnd = null;
}

// A mouse edge that carries the world point under the pointer re-seats the lane cursor first, so the
// telekinesis box corners are where the pointer was at the press and the release.
function seatCursorWorld(host, d) {
  const c = d && d.cursorWorld;
  if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.z)) return;
  const hit = host._laneCursorProjection || (host._laneCursorProjection = { x: 0, z: 0 });
  hit.x = c.x; hit.z = c.z;
}

export function domMouseDownEvent(host, d = {}) {
  if (!host) return;
  seatCursorWorld(host, d);
  domPointerMoveEvent(host, d);
  requestInstantTick(); // a press is a verb edge: read on the next frame while time is almost frozen
  if (d.offCanvas === true || (!host._canvas && d.uiCommand === true)) {
    host._m0 = false; host._m1 = false; host._lineMouseDown = null;
    host._tkRightHeld = false; host._tkLeftDown = false;
    if (d.button === 0) host._launchMouseHold = true;
    return;
  }
  if (d.button === 0 && host._birthFenceMouse0) {
    // Still the launch hold from the outgoing context: no level, no edge, until release.
    host._m0 = false;
    host._kbmActivityPending = true;
    return;
  }
  if (d.button === 0 && shouldNeutralizeFlightInput(host.state, modalInputActive())) {
    // A press taken while flight is not admitted belongs to the outgoing context: record
    // the physical hold for the birth fence instead of arming fire before reveal.
    host._launchMouseHold = true;
    host._m0 = false;
    host._kbmActivityPending = true;
    return;
  }
  if (d.button === 0) {
    if (!host._m0 && !host._tkLeftDown && d.neutralize !== true && d.uiCommand !== true) {
      if (telekinesisAimingOrOpening(host)) {
        // Guns do not fire while aiming: the left button is the throw direction.
        host._tkLeftDown = true;
        pushTelekinesisEdge(host, 'left', true);
        host._kbmActivityPending = true;
        return;
      }
      if (!host._held?.(host.state, 'fire')
        && !appendFlightEdge(host, { action: 'fire', pressed: true, source: 'mouse', capturedAt: d.capturedAt })) return;
    }
    host._m0 = true;
  }
  if (d.button === 1) host._m1 = true;
  if (d.button === 2 && !host._tkRightHeld && d.neutralize !== true && d.uiCommand !== true
      && telekinesisOwned(host.state)) {
    host._tkRightHeld = true;
    pushTelekinesisEdge(host, 'right', true);
    const pn = host._tkPressNdc || (host._tkPressNdc = { x: 0, y: 0 });
    pn.x = host._ndc ? host._ndc.x : 0; pn.y = host._ndc ? host._ndc.y : 0;
    host._tkPressNdcSet = !!host._ndc;
  }
  host._kbmActivityPending = true;
}

// A telekinesis box is the rectangle drawn on screen, and the camera moves under a held drag (the entry
// zoom kiss, the chase follow). The press corner was a world point taken when the button went down; at
// the release it is taken again from where the pointer pressed on screen, with the camera as drawn now.
// A second right-press edge inside an open cast only moves the sim's drag corner.
function reseatTelekinesisPress(host, d) {
  if (!telekinesisAimingOrOpening(host)) return;
  let at = d && d.pressWorld;
  if (!at && host._tkPressNdcSet && host.helpers?.raycastToPlane) {
    at = host.helpers.raycastToPlane(host._tkPressNdc, host._tkPressRayHit || (host._tkPressRayHit = { x: 0, z: 0 }));
  }
  if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.z)) return;
  const pending = host._tkPending || (host._tkPending = []);
  if (pending.length >= TELEKINESIS_EDGE_CAP) return;
  pending.push({ kind: 'right', pressed: true, reseat: true, x: at.x, z: at.z });
}

function cancelMouseGesture(host) {
  if (host._tkLeftDown || host._tkRightHeld) abandonTelekinesisGesture(host);
  if (host._m0) discardDeviceFlightEdges(host, 'mouse', 'pointercancel', 'fire');
  host._m0 = host._m1 = host._launchMouseHold = host._birthFenceMouse0 = false;
  host._tetherPointerOnCanvas = false;
}

export function domMouseUpEvent(host, d = {}) {
  if (!host) return;
  seatCursorWorld(host, d);
  requestInstantTick();
  if (d.button === 0) {
    if (host._tkLeftDown) {
      host._tkLeftDown = false;
      pushTelekinesisEdge(host, 'left', false);
    }
    if (host._m0 && !host._held?.(host.state, 'fire')) {
      appendFlightEdge(host, { action: 'fire', pressed: false, source: 'mouse', capturedAt: d.capturedAt });
    }
    host._m0 = false;
    host._birthFenceMouse0 = false;
    host._launchMouseHold = false;
  }
  if (d.button === 1) host._m1 = false;
  if (d.button === 2 && host._tkRightHeld) {
    host._tkRightHeld = false;
    reseatTelekinesisPress(host, d);
    pushTelekinesisEdge(host, 'right', false);
  }
}

function isCurrentAttachment(line, tether, state) {
  if (!line || !tether?.active || line.targetId !== tether.targetId || line.attachmentId !== tether.attachmentId) return false;
  const attachment = state.combat?.attachments?.byId?.[line.attachmentId];
  const sourceId = attachment?.ownerId ?? tether.sourceId ?? state.playerId;
  const sourceGeneration = state.entities?.get?.(sourceId)?.occupantGeneration;
  const targetGeneration = state.entities?.get?.(line.targetId)?.occupantGeneration;
  return (line.sourceGeneration == null || (line.sourceId === sourceId && line.sourceGeneration === sourceGeneration
    && line.sourceGeneration === (attachment?.ownerGeneration ?? sourceGeneration)))
    && (line.targetGeneration == null || (line.targetGeneration === targetGeneration
      && line.targetGeneration === (attachment?.targetGeneration ?? targetGeneration)));
}

export const input = {
  name: 'input',
  init(ctx) {
    if (this._initialized || this._domAdapterAttached
      || (Array.isArray(this._domBindings) && this._domBindings.length > 0)) {
      this.destroy();
    }
    this._initialized = true;
    this._flightEdgeFault = null;
    this._flightActions = createFlightActionLedger();
    this._inputContext = ctx;
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this._bindInterruptControlRelease();
    this._domBindings = [];
    const keys = (this._keys = Object.create(null));
    this._ndc = { x: 0, y: 0 };
    this._laneCursorProjection = null;
    this._laneTetherPointer = null;
    this._tetherPointerOnCanvas = false;
    const initViewport = laneViewportOverride() || null;
    const viewportW = initViewport ? initViewport.width
      : (typeof innerWidth === 'number' ? innerWidth : 0);
    const viewportH = initViewport ? initViewport.height
      : (typeof innerHeight === 'number' ? innerHeight : 0);
    this._screen = { x: Math.floor(viewportW * 0.5), y: Math.floor(viewportH * 0.5), active: false };
    resetDynamicFlightStick(this, Math.max(1, viewportW), Math.max(1, viewportH));
    this._combatStickPilotRun = null;
    this._birthFenceKeys = Object.create(null);
    this._birthFenceMouse0 = false;
    this._launchMouseHold = false;
    this._m0 = false; this._m1 = false;
    this._tkRightHeld = false; this._tkLeftDown = false; this._tkPending = []; this._selPending = [];
    this._cmHeld = false;
    this._gamepadLifecycleQuarantine = freshGamepadLifecycleQuarantine();
    this._holdToggleLatches = Object.create(null);
    this._holdToggleEdges = Object.create(null);
    // G18-02 context-wheel latches: slice choices that read as "held" verbs until chosen again or
    // the flight context drops them (dock, modal, death — same contract as hold-to-toggle).
    this._wheelLatches = Object.create(null);
    this._touchPressQuarantine = Object.create(null);
    this._masslineGrammar = createMasslineInputGrammar();
    // F4/G9: device arbitration uses deterministic (tick, sequence) activity stamps shared
    // across keyboard/gamepad/touch — never performance.now()/Date.now(). Sequence reflects
    // actual event order within a tick (not device-type priority).
    this._lastKbmTick = -1;
    this._lastKbmSeq = -1;
    this._kbmActivityPending = false;
    this._aimSource = null;
    this._aimSticks = null;
    this._aimPointerX = null;
    this._pointerAimPending = false;
    this._inputActivitySeq = 0;
    this._lastInputWallMs = 0;
    this._canvas = (typeof document !== 'undefined') ? document.getElementById('gl-canvas') : null;

    this.gamepad = createGamepad(ctx);
    ctx.gamepad = this.gamepad;

    // Touch layer (P1-12): virtual dual-stick + buttons for touchscreens. Auto-detects on touch
    // devices; the overlay is built lazily. Merged below alongside gamepad so gameplay is unchanged.
    this.touch = ctx.createTouch ? ctx.createTouch(ctx) : createLaneTouchReducer();
    ctx.touch = this.touch;
    this.touch.autoDetect();

    // H3: DOM adapter is browser-only. Deterministic grammar/key state initializes without window.
    // Node hosts (lab production-manifest path) keep pure reducer state; tape driver writes keys.
    if (typeof window === 'undefined' || !window || typeof window.addEventListener !== 'function') {
      this._domAdapterAttached = false;
      return;
    }
    this._domAdapterAttached = true;
    this._attachDomInputAdapter(keys);
  },

  sampleLocalGamepadFrame(captureMode) {
    const gp = this.gamepad;
    if (!gp || typeof globalThis.navigator?.getGamepads !== 'function') return;
    const state = this.state;
    if (captureMode || !(state.timeScale > 0) || state.ui?.cargoPanelOpen || state.ui?.docked
        || state.render?.loadSession?.veil?.holdsSim || shouldNeutralizeFlightInput(state, modalInputActive())) {
      // Menus still poll their native pad for navigation and remapping while flight is fenced.
      gp.clearLaneFrame();
      gp.captureMode = captureMode;
      return;
    }
    const frame = sampleGamepadFrame(false, { nativeHaptics: true });
    if (gp.applyLaneFrame(frame, () => captureDisplayedLineIdentity(state)) === false) {
      faultFlightActions(this, 'Gamepad input sample capacity exceeded');
    }
  },

  /**
   * simLane=worker: apply one DOM-event descriptor shipped from the main lane.
   * The descriptor is built by the same normalized functions the main adapter uses,
   * so the reducer evolves identically on whichever realm hosts the sim.
   */
  ingestLaneDomEvent(d) {
    if (!d || typeof d !== 'object') return;
    switch (d.type) {
      case 'keydown':
      case 'keyup':
        domKeyEvent(this, d);
        break;
      case 'cursorProjection':
        if (Number.isFinite(d.x) && Number.isFinite(d.z)) {
          const hit = this._laneCursorProjection || (this._laneCursorProjection = { x: 0, z: 0 });
          hit.x = d.x; hit.z = d.z;
        }
        this._laneTetherPointer = d.tetherPointer?.active === true ? d.tetherPointer : null;
        break;
      case 'pointermove':
      case 'mousemove':
        domPointerMoveEvent(this, d);
        break;
      case 'tetherPointerLeave':
        if (d.cancelMouse) cancelMouseGesture(this);
        this._laneTetherPointer = null;
        break;
      case 'mousedown':
        domMouseDownEvent(this, d);
        break;
      case 'mouseup':
        domMouseUpEvent(this, d);
        break;
      case 'blur':
        this.releaseHeldControls('window-blur');
        break;
      case 'drillTick': {
        // The drill screen's per-frame held-state — its clock is the screen's
        // rAF, so frames ride the descriptor batch and apply in wire order.
        const laneCtx = this._inputContext;
        const drill = laneCtx && laneCtx.registry && typeof laneCtx.registry.get === 'function'
          ? laneCtx.registry.get('drill') : null;
        if (drill && typeof drill.tickInput === 'function') drill.tickInput(d.held, d.dt, d.opts);
        break;
      }
      case 'drillCall': {
        const laneCtx = this._inputContext;
        const drill = laneCtx && laneCtx.registry && typeof laneCtx.registry.get === 'function'
          ? laneCtx.registry.get('drill') : null;
        if (!drill) break;
        if (d.op === 'begin' && typeof drill.begin === 'function') {
          const result = drill.begin(d.asteroidId, d.options);
          if (result === false && d.options?.requestId != null) {
            laneCtx.bus?.emit('drill:beginRejected', { requestId: d.options.requestId, asteroidId: d.asteroidId });
          }
        }
        else if (d.op === 'pulseScan' && typeof drill.pulseScan === 'function') drill.pulseScan();
        else if (d.op === 'end' && typeof drill.end === 'function') drill.end(d.opts);
        else if (d.op === 'armCharge' && typeof drill.armCharge === 'function') drill.armCharge();
        else if (d.op === 'disarmCharge' && typeof drill.disarmCharge === 'function') drill.disarmCharge();
        else if (d.op === 'setChargeAim' && typeof drill.setChargeAim === 'function') drill.setChargeAim(d.col, d.row);
        else if (d.op === 'cycleChargePayload' && typeof drill.cycleChargePayload === 'function') drill.cycleChargePayload();
        else if (d.op === 'plantCharge' && typeof drill.plantCharge === 'function') drill.plantCharge();
        break;
      }
      case 'wheelVerb':
        // Context-wheel slice choice shipped from the UI realm — same application as a
        // direct applyWheelVerb call on the main lane.
        this.applyWheelVerb(d);
        break;
      case 'gamepadFrame':
        this._padLineSample = d.tetherAttachment;
        if (this.gamepad && typeof this.gamepad.applyLaneFrame === 'function') {
          if (this.gamepad.applyLaneFrame(d.frame, d.tetherAttachment) === false) {
            faultFlightActions(this, 'Gamepad input sample capacity exceeded');
          }
        }
        if (this.state && this.state.input) {
          this.state.input.promptDevice = d.promptDevice === 'gamepad' || d.promptDevice === 'touch'
            ? d.promptDevice : 'kbm';
        }
        break;
      case 'touchFrame': {
        // The mobile deck runs on the main realm (DOM detector + view + model);
        // its resolved frame lands here — the lane touch reducer applies axes,
        // actions and cancelled-role resets into the sim-owned touch surface.
        if (this.touch && typeof this.touch.applyLaneFrame === 'function') {
          const wasHeld = Object.create(null);
          for (const action of SAMPLED_TOUCH_PRESS_ACTIONS) wasHeld[action] = !!this.touch.actions?.[action]?.held;
          const tetherWasHeld = !!this.touch.actions?.tether?.held;
          this.touch.applyLaneFrame(d.frame, this);
          // A neutral snapshot can follow a release before slow time owes a tick.
          // Save the terminal contact, including its final aim, until it is consumed.
          if (!d.frame?.active || d.frame.cancelledRoles?.includes('fire')) this._tkTouchEnd = 'cancel';
          else if (d.frame.fireReleased) this._tkTouchEnd = d.frame.axes;
          const tetherHeld = !!this.touch.actions?.tether?.held;
          const quarantine = this._touchPressQuarantine || (this._touchPressQuarantine = Object.create(null));
          if (d.frame?.active === false) discardSampledTouchPresses(this);
          for (const action of SAMPLED_TOUCH_PRESS_ACTIONS) {
            const held = !!this.touch.actions?.[action]?.held;
            if (d.frame?.cancelledRoles?.includes?.(action)) {
              discardSampledTouchPresses(this, action);
              quarantine[action] = held;
            } else if (d.frame?.active === false || !held) {
              if (action === 'fire' && wasHeld[action] && !quarantine[action] && d.frame?.active) {
                appendFlightEdge(this, { action, pressed: false, source: 'touch',
                  sector: this.state.world?.currentSectorId, capturedAt: d.capturedAt }, 'drop');
              }
              quarantine[action] = false;
            } else if (!wasHeld[action] && !quarantine[action]) {
              appendFlightEdge(this, { action, pressed: true, source: 'touch',
                sector: this.state.world?.currentSectorId, capturedAt: d.capturedAt }, 'drop');
            }
          }
          if (d.frame?.active === false || d.frame?.cancelledRoles?.includes?.('tether')) {
            discardSampledTouchPresses(this, 'tether');
          } else if (tetherWasHeld !== tetherHeld) {
            // The worker may apply several complete touch snapshots before one
            // fixed step. Keep both edges of a quick tap for the Line grammar.
            appendFlightEdge(this, { action: 'tether', pressed: tetherHeld, source: 'touch',
              attachment: d.tetherAttachment === undefined ? captureLineIdentity(this.state) : d.tetherAttachment,
              ...(tetherHeld && { tetherPreview: { aim: d.frame.linePointer || { active: false } } }),
              sector: this.state.world?.currentSectorId, capturedAt: d.capturedAt }, 'drop');
          }
          if (d.frame?.active === false || d.frame?.cancelledRoles?.includes?.('stick')) {
            this._touchThrow = null;
          }
        }
        break;
      }
      case 'touchThrow': {
        if (d.box) {
          // Reserve both edges together. A half-enqueued box would leave time slowed.
          const { x0, z0, x1, z1 } = d.box;
          if (![x0, z0, x1, z1].every(Number.isFinite) || !telekinesisOwned(this.state)) break;
          const pending = this._tkPending || (this._tkPending = []);
          if (pending.length + 2 > TELEKINESIS_EDGE_CAP) break;
          pending.push({ kind: 'right', pressed: true, x: x0, z: z0 },
            { kind: 'right', pressed: false, x: x1, z: z1 });
          break;
        }
        if (d.select === true && Number.isFinite(d.x) && Number.isFinite(d.z)) {
          const pending = this._selPending || (this._selPending = []);
          if (pending.length < SELECT_EDGE_CAP) pending.push({ kind: 'pick', x: d.x, z: d.z });
          break;
        }
        if (!Number.isFinite(d.x) || !Number.isFinite(d.z) || d.targetId == null) break;
        const length = Math.hypot(d.x, d.z);
        if (length > 0.001 && length < 2) {
          this._touchThrow = { targetId: d.targetId, attachmentId: d.attachmentId,
            strength: Number.isFinite(d.strength) ? Math.max(.35, Math.min(1, d.strength)) : undefined,
            tetherAttachment: d.tetherAttachment,
            sector: this.state.world?.currentSectorId, x: d.x / length, z: d.z / length };
        }
        break;
      }
      case 'resize':
        if (this.touch && typeof this.touch.autoDetect === 'function') this.touch.autoDetect();
        break;
      default:
        break;
    }
  },

  /**
   * Browser-only: wire keyboard/pointer/gamepad listeners. Must not run under Node.
   * @param {Record<string, boolean>} keys
   */
  _attachDomInputAdapter(keys) {
    const windowTarget = typeof window !== 'undefined' ? window : null;
    const bindings = (this._domBindings = []);
    const listen = (target, type, listener, options) => {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(type, listener, options);
      bindings.push({ target, type, listener, options });
    };

    // Re-evaluate on resize (phone rotate / tablet dock) unless the player set an explicit choice.
    listen(windowTarget, 'resize', () => this.touch.autoDetect());

    listen(windowTarget, 'keydown', (e) => domKeyEvent(this, flightKeyDownDescriptor(this.state, e,
      () => sampleMouseTetherPointer(this, this.state) || { active: false })));
    // Physical releases must reach the owner even when a modal consumes the event below
    // window. Otherwise frozen menu ticks preserve a held thrust/fire command on resume.
    listen(windowTarget, 'keyup', (e) => {
      domKeyEvent(this, flightKeyUpDescriptor(e));
    }, { capture: true });
    listen(windowTarget, 'blur', () => this.releaseHeldControls('window-blur'));
    const pointerDescriptor = (e) => flightPointerDescriptor(e, this._canvas, this.state);
    const handlePointerMove = (e) => {
      if (!isTouchPointer(e)) domPointerMoveEvent(this, pointerDescriptor(e));
    };
    // Capture pointer truth before overlays can consume the event. Electron focus/activation can
    // otherwise leave the software cursor at its fallback center until a later unhandled move.
    listen(windowTarget, 'mousemove', handlePointerMove, { capture: true });
    listen(windowTarget, 'pointermove', handlePointerMove, { capture: true });
    this._disposePointerSurface = bindFlightPointerSurface({
      bus: this.bus,
      canvas: this._canvas,
      windowTarget,
      onMouseDown: (e, canvas) => domMouseDownEvent(this, flightMouseDownDescriptor(e, canvas, pointerDescriptor(e), this.state)),
      onPointerLeave: () => { this._tetherPointerOnCanvas = false; },
      onMouseCancel: () => cancelMouseGesture(this),
      onCanvasChanged: (canvas) => {
        this._canvas = canvas;
        this._tetherPointerOnCanvas = false;
      },
      suppressContextMenu: true,
    });
    listen(windowTarget, 'mouseup', (e) => {
      if (!isTouchPointer(e)) domMouseUpEvent(this, { ...flightMouseUpDescriptor(e), capturedAt: eventCaptureWallMs(e) });
    }, { capture: true });
    listen(windowTarget, 'pointercancel', (e) => {
      if (!isTouchPointer(e)) this.releaseHeldControls('pointercancel');
    });
    const pointerLockTarget = typeof document !== 'undefined' ? document : null;
    listen(pointerLockTarget, 'visibilitychange', () => {
      if (pointerLockTarget.visibilityState === 'hidden') this.releaseHeldControls('visibility-hidden');
    });
    listen(pointerLockTarget, 'pointerlockchange', () => {
      if (!pointerLockTarget || !pointerLockTarget.pointerLockElement) {
        this.releaseHeldControls('pointerlock-released');
      }
    });
  },

  destroy() {
    this._releaseInterruptControlSubs();
    this._disposePointerSurface?.();
    this._disposePointerSurface = null;
    const bindings = this._domBindings;
    if (Array.isArray(bindings)) {
      for (const { target, type, listener, options } of bindings) {
        try {
          target.removeEventListener(type, listener, options);
        } catch (_) {
          // A host may remove its DOM surface before registry teardown; remaining bindings still
          // need to be forgotten so a later init cannot retain stale callbacks.
        }
      }
      bindings.length = 0;
    }

    this.releaseHeldControls('destroy');
    // A tap already released before teardown is preserved by the lifecycle release path so a
    // focus blur cannot eat an input between fixed ticks. Destroy has no old-owner tick left to
    // consume it, so never carry that pending edge into a later init of this input instance.
    clearFlightEdges(this, 'destroy');
    const touch = this.touch;
    if (touch && typeof touch.setEnabled === 'function') {
      try { touch.setEnabled(false); } catch (_) {}
    }

    const context = this._inputContext;
    if (context && context.gamepad === this.gamepad) context.gamepad = null;
    if (context && context.touch === this.touch) context.touch = null;
    this._domAdapterAttached = false;
    this._initialized = false;
    this._inputContext = null;
    this.state = null;
    this.bus = null;
    this.helpers = null;
    if (this.gamepad && typeof this.gamepad.destroy === 'function') {
      try { this.gamepad.destroy(); } catch (_) {}
    }
    this.gamepad = null;
    this.touch = null;
    this._canvas = null;
  },

  _clearKeyboardLineGesture() {
    this._keyThrowLineAtPress = undefined;
    this._keyReelLine = undefined;
    this._keyLatchIssued = false;
    this._linePressSource = null;
    this._lineMouseDown = null;
    this._padLineSample = undefined;
    this._padLineAtPress = undefined;
    this._padReelLine = undefined;
    this._padLinePressWallMs = null;
    this._padLinePressSimTime = null;
    this._padLatchIssued = false;
    this._linePressSimTime = null;
    this._lineKeyDownTimes = null;
    this._throwTapGuard = false;
    // A tow interrupted here must not leave its hold-throw armed for the next gesture.
    this._holdThrowReady = false;
    this._padHoldThrowReady = false;
  },

  /**
   * G18-02 context wheel — a slice choice lands here from the UI (direct call on the main lane,
   * `wheelVerb` domEvent on the worker lane). 'tap' slices queue one sampled press through the
   * same edge path a bound key would take; 'toggle' slices flip an input-owned latch that the
   * held-verb reads below merge as "held". The context allowlist gates both, so a wheel slice
   * can never reach a verb its context refuses.
   */
  applyWheelVerb(d = {}) {
    const action = typeof d.action === 'string' ? d.action : '';
    if (!action) return false;
    const st = this.state;
    const allowed = action === 'aimedMine'
      ? !isSwarmControls(st)
      : contextActionAllowed(st, action);
    if (!allowed) return false;
    if (d.phase === 'toggle') {
      const latches = this._wheelLatches || (this._wheelLatches = Object.create(null));
      if (latches[action]) delete latches[action];
      else latches[action] = true;
      return true;
    }
    return appendFlightEdge(this, { action, pressed: true, source: 'wheel', sector: st && st.world && st.world.currentSectorId });
  },

  /** Live wheel-latch read for the UI's ON lamps — context-gated the same as the tick merge. */
  wheelLatchOn(action) {
    const st = this.state;
    if (!(this._wheelLatches && this._wheelLatches[action])) return false;
    return action === 'aimedMine' ? !isSwarmControls(st) : contextActionAllowed(st, action);
  },

  // Death and the recovery berth retire the old hull's held controls, sampled taps, and burn.
  // Focus loss still preserves completed taps on the same hull.
  _bindInterruptControlRelease() {
    this._releaseInterruptControlSubs();
    const bus = this.bus;
    if (!bus || typeof bus.on !== 'function') return;
    const offs = [];
    const releaseHullControls = (reason) => {
      if (!this._initialized) return;
      clearFlightEdges(this, reason);
      this._travel = null;
      const inp = this.state?.input;
      if (inp?.travelDrive) delete inp.travelDrive;
      this.releaseHeldControls(reason);
    };
    const offDeath = bus.on('player:death', () => releaseHullControls('player-death'));
    const offRespawn = bus.on('player:respawn', () => releaseHullControls('player-respawn'));
    const offMode = bus.on('mode:changed', () => { this._combatStickPilotRun = null; });
    const offRebound = bus.on('tether:rebound', (receipt) => {
      if (receipt.previousOwnerId !== receipt.ownerId || receipt.ownerId !== this.state?.playerId) return;
      const attachment = this.state.combat?.attachments?.byId?.[receipt.attachmentId];
      if (attachment?.state !== 'active' || attachment.targetId !== receipt.targetId) return;
      const followRebound = (line) => (
        line?.attachmentId === receipt.attachmentId && line.sourceId === receipt.ownerId
        && line.sourceGeneration === attachment.ownerGeneration && line.targetId === receipt.previousTargetId
          ? { ...line, targetId: attachment.targetId, targetGeneration: attachment.targetGeneration }
          : line
      );
      this._keyReelLine = followRebound(this._keyReelLine);
      this._padReelLine = followRebound(this._padReelLine);
    });
    // The main-thread pointer leash (src/ui/pointerLeash.js) stretched past its break distance.
    const offBreak = bus.on('ui:selectBreak', () => {
      if (this._initialized && !telekinesisAiming(this)) pushSelectEdge(this, 'break');
    });
    const offPause = bus.on('sim:pause', () => {
      // A modal can open and close between fixed ticks. Retire the old edges
      // here as well as in the modal update, without inventing a line release.
      clearFlightEdges(this, 'paused');
      this._edgeBuffer?.clear();
      this.gamepad?.cancelLaneTransitions?.();
      // The chart may open and close entirely between simulation ticks. A trigger
      // used for zoom is still down on return, but its flight press never began.
      this._gamepadLifecycleQuarantine = freshGamepadLifecycleQuarantine({ continuous: true });
      this._padFlick = null;
      this._touchThrow = null;
      this._cancelPowerHolds(this.state);
      this._clearKeyboardLineGesture();
      abandonTelekinesisGesture(this);
      this._m0 = this._m1 = false;
      // The pause is a context boundary that can outlive any fixed step (timeScale 0 means the
      // input tick may not run again before the screen closes). Publish the neutral command now,
      // not at the next sampled tick: a held W/LMB captured on the frame before Escape must not
      // keep reading as thrust/fire on the paused picture, and a presentation consumer that
      // samples state.input during the pause must see the menu's truth. `_keys` stays honest so
      // a still-held key resumes after the screen closes (ruling 2026-11-21).
      const committed = this.state && this.state.input;
      if (committed) {
        committed.moveX = 0;
        committed.moveZ = 0;
        committed.turnIntent = 0;
        committed.fire = false;
        committed.boost = false;
        committed.brake = false;
      }
      const gp = this.gamepad;
      const lineHeld = this._held(this.state, 'tether')
        || !!(gp?.isConnected() && gp.actions.massline?.held);
      this._masslineGrammar?.reset(lineHeld);
      this._edgePrev = this._edgePrev || {};
      for (const action of SAMPLED_EDGE_ACTIONS) {
        if (action !== 'tether') this._edgePrev[action] = this._held(this.state, action);
      }
    });
    if (typeof offDeath === 'function') offs.push(offDeath);
    if (typeof offRespawn === 'function') offs.push(offRespawn);
    if (typeof offMode === 'function') offs.push(offMode);
    if (typeof offRebound === 'function') offs.push(offRebound);
    if (typeof offPause === 'function') offs.push(offPause);
    if (typeof offBreak === 'function') offs.push(offBreak);
    this._interruptControlOffs = offs;
  },

  _releaseInterruptControlSubs() {
    const offs = this._interruptControlOffs;
    this._interruptControlOffs = null;
    if (!offs) return;
    for (const off of offs) {
      try { off(); } catch (_) { /* teardown must not strand the next init */ }
    }
  },

  // Lifecycle transitions clear raw device ownership here, before the next authoritative input tick.
  // Pointer activity is also cleared from committed input so it cannot revive without a new event;
  // other committed commands remain intact for the coherent restore snapshot.
  newGame() {
    this.releaseHeldControls('new-game');
  },

  releaseHeldControls(_reason = 'lifecycle') {
    const keys = this._keys;
    this._edgeBuffer?.clear();
    if (_reason === 'input-context-changed' || _reason === 'graphics-context-lost'
        || _reason === 'graphics-context-restored' || _reason === 'input-overflow' || _reason === 'new-game') {
      clearFlightEdges(this, _reason);
    } else dropUnreleasedHeldEdges(this, keys, _reason);
    this.gamepad?.cancelLaneTransitions?.();
    discardDeviceFlightEdges(this, 'mouse', _reason);
    discardSampledTouchPresses(this);
    this._touchThrow = null;
    // Remember held fire before clearing the outgoing keys. Blur still allows repeat rearming.
    if (_reason === 'new-game' || _reason === 'input-context-changed') {
      const fence = birthFenceKeys(this);
      const swallowed = this._swallowedFlightKeys;
      if (swallowed) for (const code in swallowed) {
        if (swallowed[code] && isBirthFencedCode(this.state, code)) fence[code] = true;
      }
      if (keys) for (const code in keys) {
        if (keys[code] && isBirthFencedCode(this.state, code)) fence[code] = true;
      }
      if (this._m0 === true || this._launchMouseHold === true) this._birthFenceMouse0 = true;
    }
    // Only a real neutral touch descriptor re-arms the worker deck after interruption.
    const touchQuarantine = this._touchPressQuarantine || (this._touchPressQuarantine = Object.create(null));
    for (const action of SAMPLED_TOUCH_PRESS_ACTIONS) touchQuarantine[action] ||= !!this.touch?.actions?.[action]?.held;
    this.touch?._clearTouchState?.();
    // A power grip is a flight context: focus loss or a hidden page cancels it without firing.
    this._cancelPowerHolds(this.state);
    if (this._swallowedFlightKeys) this._swallowedFlightKeys = Object.create(null);
    if (keys) {
      for (const code in keys) keys[code] = false;
    }
    this._clearKeyboardLineGesture();
    abandonTelekinesisGesture(this);
    this._m0 = false;
    this._launchMouseHold = false;
    this._m1 = false;
    this._wheelLatches = Object.create(null);
    if (this._screen) this._screen.active = false;
    this._tetherPointerOnCanvas = false;
    this._laneTetherPointer = null;
    const committedInput = this.state && this.state.input;
    if (committedInput && committedInput.pointerScreen) {
      committedInput.pointerScreen.active = false;
    }
    if (committedInput) {
      committedInput.moveX = 0;
      committedInput.moveZ = 0;
      committedInput.turnIntent = 0;
      committedInput.fire = false;
      committedInput.tetherPointer = null;
      committedInput.boost = false;
      committedInput.brake = false;
    }
    // Focus loss, death, and a hidden page. The knob is not a key, so clearing the
    // buttons used to leave the shove in place for the tick flight resumed.
    discardCombatStick(this);
    if (committedInput
      && Object.prototype.hasOwnProperty.call(committedInput, 'aimIntentActive')) {
      committedInput.aimIntentActive = false;
    }
    this._kbmActivityPending = this._pointerAimPending = false;
    this._aimSticks = null;
    this._travelEdge = false;
    this._cmHeld = false;
    // Keyboard transitions remain event-owned after restore. Only polled gamepad actions need a
    // connected neutral sample before a hold can become authoritative again.
    this._gamepadLifecycleQuarantine = freshGamepadLifecycleQuarantine({ continuous: true });
    resetHoldToggleLatches(this._holdToggleLatches, this._holdToggleEdges);
    if (this._edgePrev) {
      for (const action in this._edgePrev) this._edgePrev[action] = false;
    }
    const grammar = this._masslineGrammar;
    const actions = committedInput && committedInput.actions;
    if (grammar && actions && actions.massline === grammar.command
      && typeof grammar.snapshot === 'function') {
      actions.massline = grammar.snapshot();
    }
    if (grammar && typeof grammar.reset === 'function') grammar.reset();
    if (this.gamepad && typeof this.gamepad._resetState === 'function') {
      this.gamepad._resetState();
    }
    const touch = this.touch;
    if (touch) {
      touch.axes.leftX = 0;
      touch.axes.leftY = 0;
      touch.axes.rightX = 0;
      touch.axes.rightY = 0;
      touch._sticks = {};
      touch._btnHeld = {};
      touch._btnPulse = {};
      touch._activityPending = false;
      for (const action in touch.actions) {
        touch.actions[action] = { held: false, pressed: false, released: false, value: 0 };
      }
      if (touch._overlay && typeof touch._overlay.querySelectorAll === 'function') {
        for (const button of touch._overlay.querySelectorAll('.sf-touch-btn.held')) {
          button.classList.remove('held');
        }
        for (const knob of touch._overlay.querySelectorAll('.sf-touch-knob')) {
          knob.style.transform = '';
        }
      }
    }
  },

  _refreshGamepadLifecycleQuarantine(gamepad) {
    const quarantine = this._gamepadLifecycleQuarantine;
    if (!quarantine || !gamepad || typeof gamepad.isConnected !== 'function'
      || !gamepad.isConnected()) return;
    for (const action of GAMEPAD_LIFECYCLE_QUARANTINE_ACTIONS) {
      if (action === 'leftStick' || action === 'rightStick') continue;
      const sample = gamepad.actions && gamepad.actions[action];
      if (quarantine[action] && sample && sample.held === false) quarantine[action] = false;
    }
    const axes = gamepad.axes;
    const axisNeutral = (value) => Number.isFinite(value) && Math.abs(value) <= 0.001;
    if (quarantine.leftStick && axes
      && axisNeutral(axes.leftX) && axisNeutral(axes.leftY)) {
      quarantine.leftStick = false;
    }
    if (quarantine.rightStick && axes
      && axisNeutral(axes.rightX) && axisNeutral(axes.rightY)) {
      quarantine.rightStick = false;
    }
  },

  _quarantineContinuousGamepadControls() {
    const quarantine = this._gamepadLifecycleQuarantine;
    if (!quarantine) return;
    for (const action of GAMEPAD_LIFECYCLE_CONTINUOUS_ACTIONS) quarantine[action] = true;
  },

  _gamepadLifecycleActionAllowed(action) {
    const quarantine = this._gamepadLifecycleQuarantine;
    return !quarantine || quarantine[action] !== true;
  },

  // Resolve each power's interaction. Aimed grips live here, input-owned and
  // never on state; the preview reads the newest live grip through powerVerbs.heldPower(state).
  _resolvePowerFire(state, gp, presses) {
    const fire = this._powerFire || (this._powerFire = { pull: false, shove: false, pin: false, bomb: false, rig: false });
    const holds = this._powerHolds || (this._powerHolds = Object.create(null));
    // OVH-01c2 conjurer_deep_cast — the measured hold of the grip a release fires, in integer
    // sim ticks. It rides the recorded command beside the action it deepens (see the act writes
    // below), never a presentation seam, so replays and the worker lane read the same depth.
    const holdTicks = this._powerHoldTicks || (this._powerHoldTicks = { pull: 0, shove: 0, pin: 0, bomb: 0, rig: 0 });
    const sector = state.world ? state.world.currentSectorId : null;
    let newest = null;
    let newestPower = null;
    for (const power of POWER_VERBS) {
      fire[power] = false;
      holdTicks[power] = 0;
      const press = presses[power] === true;
      const keyHeld = this._held(state, power);
      const padHeld = this._padHeld(gp, power);
      const held = keyHeld || padHeld;
      let hold = holds[power];
      // The context moved under the grip — a new sector, a pad grip fenced on resume (its fenced button
      // reads as not held), or a pad that vanished with the button down (no release will ever come, and
      // the pilot did not let go). Cancel; the eventual release must not fire.
      if (hold && (hold.sector !== sector
        || (hold.pad && !keyHeld && (!this._gamepadLifecycleActionAllowed(power) || !(gp && gp.isConnected()))))) {
        delete holds[power];
        hold = null;
      }
      if (!powerUsesReleasePreview(state, power)) { fire[power] = press; delete holds[power]; continue; }
      // The sampled queue (applyFlightKeyEvent) keeps presses, not releases, and a catch-up runs
      // several updates against the final key state. So a key press that lands on an open grip,
      // or that has another press of the same power still queued behind it, was let go before
      // that next press: one press then counts as one use however the updates were spaced
      // (NXB-003). Pad edges are read fresh each update, so a repeated pad edge is the same press.
      const keyPress = press && !this._padEdge(gp, power);
      let pressNow = press;
      if (pressNow && hold) {
        if (!keyPress) {
          pressNow = false;
        } else {
          fire[power] = true; // the open grip was released in between: use it
          this._powerGripSeq = (this._powerGripSeq || 0) + 1;
          hold = holds[power] = { since: state.simTime, sector, pad: false, order: this._powerGripSeq };
          if (held && !queuedPowerPress(this, power) && (!newest || hold.order > newest.order)) {
            newest = hold;
            newestPower = power;
          }
          continue;
        }
      }
      // A whole tap between updates (or a press already let go behind a queued one) fires now.
      if (pressNow && !hold && (!held || (keyPress && queuedPowerPress(this, power)))) { fire[power] = true; continue; }
      if (pressNow && !hold) {
        this._powerGripSeq = (this._powerGripSeq || 0) + 1;
        hold = holds[power] = { since: state.simTime, sector, pad: padHeld && !keyHeld, order: this._powerGripSeq };
      }
      if (hold && !held) { // let go: use it
        fire[power] = true;
        holdTicks[power] = Math.max(0, Math.round((state.simTime - hold.since) * 60));
        delete holds[power];
        continue;
      }
      if (hold) {
        if (padHeld && !keyHeld) hold.pad = true;
        if (!newest || hold.order > newest.order) { newest = hold; newestPower = power; }
      }
    }
    setHeldPower(state, newestPower);
    fire.holdTicks = holdTicks;
    return fire;
  },

  /** Drop every power grip without firing it (screen, focus loss, death, dock). */
  _cancelPowerHolds(state) {
    const holds = this._powerHolds;
    if (holds) for (const power in holds) delete holds[power];
    if (state) setHeldPower(state, null);
  },

  /** Quarantine-gated pad action edge — FB-003 chord verbs merge through the same seam as stock. */
  _padEdge(gp, action) {
    return !!(gp && gp.isConnected() && contextActionAllowed(this.state, action)
      && this._gamepadLifecycleActionAllowed(action)
      && gp.actions[action] && gp.actions[action].pressed);
  },

  /** Quarantine-gated pad action hold — same seam for level verbs (siteBeam). */
  _padHeld(gp, action) {
    return !!(gp && gp.isConnected() && contextActionAllowed(this.state, action)
      && this._gamepadLifecycleActionAllowed(action)
      && gp.actions[action] && gp.actions[action].held);
  },

  /** Pad pair: LB+R3 picks a hostile (Tab), LB+L3 picks an object (Shift-Tab). Same edges as the keys.
   *  While LB is held, a fast right-stick flick (below 0.3 within the last 7 ticks, now past 0.7)
   *  is a directional Tab: a cone pick at the stick aim point (player + aim direction x 300 WU),
   *  and the flick spends LB in the pad reducer so letting go afterwards never fires the Plow.
   *  LB+B with a lock held clears it (the same 'clear' edge Backspace writes) instead of pinging
   *  the scanner; with no lock the press stays the scanner ping. The clear also lands while a
   *  Telekinesis cast is aiming (the cast keeps Tab and flick picks). Runs after the stick-aim
   *  block so `inp.aimAngle` is this tick's. Flick tracking updates even under a cast so no stale
   *  crossing fires when the cast ends; sim ticks only, never wall time. */
  _deviceSelect(gp, inp, p) {
    const st = this.state;
    const tick = st && Number.isFinite(st.tick) ? st.tick | 0 : 0;
    const flick = this._padFlick || (this._padFlick = { lastLowTick: -1000, prevMag: 0 });
    let flicked = false;
    if (gp && typeof gp.isConnected === 'function' && gp.isConnected() && gp.axes) {
      const mag = Math.hypot(gp.axes.rightX || 0, gp.axes.rightY || 0);
      if (mag < 0.3) flick.lastLowTick = tick;
      const lbHeld = typeof gp.modifierHeld === 'function'
        ? gp.modifierHeld('l1')
        : !!(gp.actions && gp.actions.rig && gp.actions.rig.held);
      flicked = lbHeld && this._gamepadLifecycleActionAllowed('rightStick')
        && gp.captureMode !== true && mag > 0.7 && flick.prevMag <= 0.7
        && tick - flick.lastLowTick <= 7;
      flick.prevMag = mag;
    } else {
      flick.prevMag = 0;
    }
    // Resolve the LB+B clear-or-scan chord once, here: the clear edge this method writes and
    // the scanner ping gate below both read this decision, so they cannot disagree — under a
    // cast the clear lands and the ping stays quiet, never a silent swallow of the press.
    const scanClears = this._padScanClearsLock(gp);
    this._padScanClears = scanClears;
    const aim = inp ? inp.aimWorld : null;
    const aimOk = !!aim && Number.isFinite(aim.x) && Number.isFinite(aim.z);
    if (telekinesisAiming(this)) {
      if (scanClears && inp) {
        const edges = inp.selectEdges || (inp.selectEdges = []);
        edges.push({ kind: 'clear', x: aimOk ? aim.x : 0, z: aimOk ? aim.z : 0 });
      }
      return;
    }
    if (!aimOk) return;
    const edges = inp.selectEdges || (inp.selectEdges = []);
    if (this._padEdge(gp, 'cycleTarget')) edges.push({ kind: 'tab', x: aim.x, z: aim.z });
    if (this._padEdge(gp, 'cycleObject')) edges.push({ kind: 'shiftTab', x: aim.x, z: aim.z });
    if (flicked && p && p.pos && Number.isFinite(inp.aimAngle)) {
      edges.push({
        kind: 'tab',
        x: p.pos.x + Math.cos(inp.aimAngle) * 300,
        z: p.pos.z + Math.sin(inp.aimAngle) * 300,
        coneDeg: 40,
      });
      // The flick spent LB the way a button chord does: mark it in the pad reducer that
      // schedules the solo release, so releasing LB after the lock never toggles the Plow.
      if (gp && typeof gp.spendModifier === 'function') gp.spendModifier('l1');
    }
    if (scanClears) edges.push({ kind: 'clear', x: aim.x, z: aim.z });
  },

  /** LB+B (the scanPulse chord) with a lock held: the press clears the lock, never pings.
   *  Resolved once per tick by _deviceSelect; the ping gate reads that stored decision. */
  _padScanClearsLock(gp) {
    const targetId = this.state && this.state.player ? this.state.player.targetId : null;
    return targetId != null && this._padEdge(gp, 'scanPulse');
  },

  /**
   * Pad (LB+X) and touch (the Telekinesis key): one press opens a single 160 WU box at the aim
   * reticle, the fire button (RT / the touch fire key) throws along the aim, a second press cancels.
   * They publish the same ordered edges as the mouse, so the telekinesis system has one input path.
   */
  _deviceTelekinesis(state, gp, tp, p, inp, gpFire, tpFire) {
    const edges = inp.telekinesisEdges;
    const local = !tp?.applyLaneFrame && tp?.mobile?.frame;
    const end = this._tkTouchEnd || (local?.cancelledRoles?.has('fire') ? 'cancel' : local?.fireReleased && tp.axes);
    this._tkTouchEnd = null;
    const firePressed = (gpFire || tpFire) && !this._tkDevFirePrev;
    this._tkDevFirePrev = gpFire || tpFire;
    const touchPress = takeSampledPress(this, state, 'telekinesis')
      || !!(tp?.isConnected() && tp.actions.telekinesis?.pressed);
    if (!telekinesisOwned(state) || !p?.pos) { this._tkDevLeft = false; this._tkDevice = null; return; }
    const aiming = telekinesisAiming(this);
    const padPress = this._padEdge(gp, 'telekinesis');
    const lost = this._tkDevice === 'touch' ? end === 'cancel' || !tp?.isConnected()
      : this._tkDevice === 'gamepad' && (!gp?.isConnected() || gp.deviceLostThisFrame);
    if (aiming && (padPress || touchPress || lost)) {
      edges.push({ kind: 'cancel', pressed: true, x: 0, z: 0 });
      this._tkDevLeft = false;
      this._tkDevice = null;
      return;
    }
    const aim = inp.aimWorld;
    if (!aiming) {
      this._tkDevLeft = false;
      this._tkDevice = null;
      if (!(padPress || (touchPress && end !== 'cancel')) || !Number.isFinite(aim?.x) || !Number.isFinite(aim.z)) return;
      this._tkDevice = padPress ? 'gamepad' : 'touch';
      const h = TELEKINESIS_REFERENCE_EDGE_WU / 2;
      edges.push({ kind: 'right', pressed: true, x: aim.x - h, z: aim.z - h });
      edges.push({ kind: 'right', pressed: false, x: aim.x + h, z: aim.z + h });
    }
    const lifted = end && end !== 'cancel';
    if (!this._tkDevLeft && (firePressed || lifted)) {
      this._tkDevLeft = true;
      this._tkDevice = tpFire || lifted ? 'touch' : 'gamepad';
      edges.push({ kind: 'left', pressed: true, x: p.pos.x, z: p.pos.z });
    }
    const touchDrag = this._tkDevice === 'touch';
    if (!this._tkDevLeft || (touchDrag ? tpFire && !lifted : gpFire)) return;
    this._tkDevLeft = false;
    this._tkDevice = null;
    // Touch axes are already projected by the deck. A steering finger (or a pad)
    // cannot redirect the release during a later sample.
    let dx = touchDrag && lifted ? end.rightX : aim.x - p.pos.x;
    let dz = touchDrag && lifted ? -end.rightY : aim.z - p.pos.z;
    let len = Math.hypot(dx, dz);
    if (!(len > 1e-6)) { dx = Math.cos(p.rot || 0); dz = Math.sin(p.rot || 0); len = 1; }
    edges.push({ kind: 'left', pressed: false,
      x: p.pos.x + dx / len * TELEKINESIS_DEVICE_THROW_WU, z: p.pos.z + dz / len * TELEKINESIS_DEVICE_THROW_WU });
  },

  _updateCountermeasureHold(held, inp, press = false) {
    if (press || (held && !this._cmHeld)) inp.deployCountermeasure = true;
    this._cmHeld = !!held;
  },

  // True if any of the bound codes for `action` is currently held. The CONTEXT gate lives here
  // (the tick), never in `binding()` — see the label comment on `binding`.
  _held(state, action) {
    if (!contextActionAllowed(state, action)) return false;
    const k = this._keys;
    for (const code of binding(state, action)) if (k[code]) return true;
    return false;
  },

  _heldExcept(state, action, exceptCode) {
    if (!contextActionAllowed(state, action)) return false;
    const k = this._keys;
    for (const code of binding(state, action)) if (code !== exceptCode && k[code]) return true;
    return false;
  },

  /**
   * G9: bump the shared activity sequence and return the new stamp for this device event.
   * Sequence is process-global on the input host so keyboard/gamepad/touch share order.
   */
  _bumpActivityStamp(state) {
    const tick = state && Number.isFinite(state.tick) ? (state.tick | 0) : 0;
    this._inputActivitySeq = (this._inputActivitySeq | 0) + 1;
    if (state && state.input) state.input._activitySeq = this._inputActivitySeq;
    // P7 input-to-photon telemetry: the wall stamp is measurement-only. It lives on the
    // system instance and travels to the runner through publishInputCommand's stamp arg —
    // never inside state.input, which is serialized and hashed (a wall-clock field would
    // break save/load hash continuity). Device arbitration stays on the deterministic
    // (tick, seq) pair, and no gameplay path may read this stamp.
    this._lastInputWallMs = (typeof performance !== 'undefined'
      && typeof performance.now === 'function') ? performance.now() : 0;
    return { tick, seq: this._inputActivitySeq };
  },

  // P7: the stamp the simulation runner copies onto the completed-tick record so the
  // presentation side can measure input-command -> first-presented-frame latency.
  inputActivityStamp() {
    return { seq: this._inputActivitySeq | 0, wallMs: this._lastInputWallMs || 0 };
  },

  currentLineActionReceipt() { return this._lineActionReceipt ?? null; },
  getFlightActionContext() { return this._flightActions?.context ?? 0; },
  commitFlightActions(tick) { return this._flightActions?.commit(tick) ?? 0; },
  takeFlightActionReceipts() { return this._flightActions?.pull() ?? null; },
  peekFlightActionReceipts() { return this._flightActions?.peek() ?? null; },
  acknowledgeFlightActions(sequence) { this._flightActions?.acknowledge(sequence); },
  setFlightActionContext(context, reason = 'input-context-changed') {
    this._flightActions?.reset(context, this.state?.tick ?? 0, reason);
  },

  update(dt, state) {
    if (this._flightEdgeFault) throw this._flightEdgeFault;
    // Drop retired touch targets once before any verb reads this tick's queue.
    discardStaleTouchEdges(this, state);
    publishTelekinesisEdges(this, state);
    publishSelectEdges(this, state);
    this._padScanClears = false; // resolved fresh by _deviceSelect later this same tick
    // T15: drain or retire buffered edge-verbs. Docked, dead, or a fresh sector clears the
    // buffer outright — a press must never leap across a scene change.
    if (!this._edgeBuffer) this._edgeBuffer = createInputEdgeBuffer();
    {
      const player = state.entities && typeof state.entities.get === 'function'
        ? state.entities.get(state.playerId) : null;
      const sectorId = state.world && state.world.currentSectorId;
      const dockedOrDead = (state.ui && state.ui.docked) || (player && player.alive === false);
      const sectorChanged = this._edgeBufferSector !== undefined && sectorId !== this._edgeBufferSector;
      this._edgeBufferSector = sectorId;
      // Close the outgoing flight once, including queued edges, pad and touch.
      const docked = state.ui?.docked === true;
      if (docked && !this._wasDocked) this.releaseHeldControls('input-context-changed');
      this._wasDocked = docked;
      if (dockedOrDead || sectorChanged) {
        this._edgeBuffer.clear();
      } else if (this._edgeBuffer.size() && !shouldNeutralizeFlightInput(state, modalInputActive())) {
        const nowS = Number.isFinite(state.simTime) ? state.simTime : 0;
        // verbs already queued as live edges this tick must not double-fire
        const activeSet = new Set();
        const queue = this._keyEdgeQueue;
        if (Array.isArray(queue)) for (const e of queue) { if (e && e.action) activeSet.add(e.action); }
        const due = this._edgeBuffer.consumeDue(nowS, activeSet);
        for (const press of due) {
          appendFlightEdge(this, { code: press.code || '', pressed: true, action: press.action, buffered: true });
        }
      }
    }
    this._lineActionReceipt = null;
    const combatStickPilotRun = this._combatStickPilotRun;
    const combatStickPilotWave = this._combatStickPilotWave;
    this._combatStickPilotRun = null;
    // F4/G9: stamp kbm activity with (tick, sequence) when DOM events fired this interval.
    if (this._kbmActivityPending) {
      const stamp = this._bumpActivityStamp(state);
      this._lastKbmTick = stamp.tick;
      this._lastKbmSeq = stamp.seq;
      this._kbmActivityPending = false;
    }
    const sampledGamepad = this.gamepad;
    const cargoCapturesPad = state.ui?.cargoPanelOpen === true || (sampledGamepad?._laneFrame?.captureMode === true
      && !shouldNeutralizeFlightInput(state, modalInputActive()));
    if (sampledGamepad) {
      if (sampledGamepad.tick(dt, state, this) === false) {
        faultFlightActions(this, 'Gamepad action capacity exceeded');
        throw this._flightEdgeFault;
      }
      if (sampledGamepad._laneFrame) state.input.gamepadHaptics = sampledGamepad.haptics;
      if (cargoCapturesPad) {
        const quarantine = this._gamepadLifecycleQuarantine || (this._gamepadLifecycleQuarantine = freshGamepadLifecycleQuarantine());
        for (const action of GAMEPAD_LIFECYCLE_QUARANTINE_ACTIONS) quarantine[action] = true;
      } else this._refreshGamepadLifecycleQuarantine(sampledGamepad);
    }
    const gp = cargoCapturesPad ? null : sampledGamepad;
    const tp = this.touch;
    if (tp) tp.tick(dt, state, this);

    const inp = state.input;
    // Transient, input-owned provenance for consumers that need to distinguish deliberate
    // precision aim from continuously derived/stale aimWorld coordinates. Stamp every tick so
    // neutral input and modal/non-flight early returns cannot retain authority.
    inp.aimIntentActive = false;
    inp.tetherPointer = null;
    const autoTargetPointer = !!inp.autoFire;
    if (autoTargetPointer !== !!this._autoTargetPointerMode) {
      this._autoTargetPointerMode = autoTargetPointer;
      const geometry = centeredPointer();
      this._screen.x = geometry.cx;
      this._screen.y = geometry.cy;
      this._screen.active = autoTargetPointer;
      this._ndc.x = 0;
      this._ndc.y = 0;
      const geometryForStick = centeredPointer();
      resetDynamicFlightStick(this, geometryForStick.width, geometryForStick.height);
      syncPointerScreen(state, this._screen.x, this._screen.y);
      inp.pointerScreen.active = autoTargetPointer;
      writeAutoTargetVector(inp);
    }
    // The LOCKED input contract (BUILD_PLAN_2_0 §0): consumer systems read these each tick.
    const acts = inp.actions || (inp.actions = {
      brake: false, cruise: false, tetherFire: false, tetherCut: false, reelDelta: 0, autoTargetToggle: false,
      chargeThrow: false, chargeDetonate: false, scanPulse: false, autopursuit: false, deployBeacon: false,
      cloakToggle: false, throwArm: false, travelBurn: false, deployMassSeed: false,
      deployWell: false, deployRepulsor: false, toggleClearingCone: false, toggleSkimCollector: false,
      siteBeam: false, aimedMine: false, dropBomb: false, cycleBomb: false, jettisonLot: false,
      jettisonLotAll: false, gyreSnare: false, deployShieldPylon: false,
      // The five powers' read surface ({ held, pressed } once sampled; null = untouched).
      pull: null, shove: null, pin: null, bomb: null, rig: null,
      // OVH-01c2 — the deep-cast hold measured at the release fire, in sim ticks (0 = tap).
      deployWellHoldTicks: 0, deployRepulsorHoldTicks: 0, deployMassSeedHoldTicks: 0,
      chargeThrowHoldTicks: 0, swarmBombThrowHoldTicks: 0, dropBombHoldTicks: 0,
    });
    acts.tetherPreview = null;
    const masslineGrammar = this._masslineGrammar || (this._masslineGrammar = createMasslineInputGrammar());
    const touchThrow = this._touchThrow;
    this._touchThrow = null;
    if (acts.touchThrow) delete acts.touchThrow;
    if (acts.throwTap) delete acts.throwTap;
    if (acts.throwLaunch) delete acts.throwLaunch;
    const flightInputNeutralized = shouldNeutralizeFlightInput(state, modalInputActive());
    if (flightInputNeutralized) {
      // Keep ordinary pad holds fenced for the whole non-flight interval. This covers direct
      // mode/modal transitions as well as the presentation runner's blur release, and leaves the
      // raw gamepad actions/axes untouched for UI ownership and reconnect detection.
      this._quarantineContinuousGamepadControls();
      sampledGamepad?.cancelLaneTransitions?.();
      this._screen.active = false;
      if (inp.pointerScreen) inp.pointerScreen.active = false;
      // No flight input while docked/modal: zero thrust/turn/fire but keep aim so the reticle rests.
      inp.moveX = 0; inp.moveZ = 0; inp.turnIntent = 0;
      inp.fire = false; inp.boost = false; inp.brake = false; inp.fireGroup = null;
      acts.brake = false; acts.cruise = false; acts.tetherFire = false; acts.tetherCut = false;
      acts.reelDelta = 0; acts.chargeThrow = false; acts.chargeDetonate = false; acts.scanPulse = false; acts.autopursuit = false;
      acts.deployBeacon = false;
      acts.deployShieldPylon = false;
      if (tp?.actions?.deployShieldPylon?.held) this._touchPylonQuarantined = true;
      acts.cloakToggle = false; acts.throwArm = false; acts.travelBurn = false;
      acts.siteBeam = false; acts.aimedMine = false;
      acts.autoTargetToggle = false;
      acts.contextWheel = false;
      acts.deployMassSeed = false;
      acts.deployWell = false; acts.deployRepulsor = false; acts.toggleClearingCone = false;
      acts.toggleSkimCollector = false;
      acts.dropBomb = false; acts.cycleBomb = false; acts.jettisonLot = false; acts.jettisonLotAll = false;
      acts.deployWellHoldTicks = 0; acts.deployRepulsorHoldTicks = 0; acts.deployMassSeedHoldTicks = 0;
      acts.chargeThrowHoldTicks = 0; acts.swarmBombThrowHoldTicks = 0; acts.dropBombHoldTicks = 0;
      // A screen, dock or death over a power grip cancels it: the key-up afterwards fires nothing.
      this._cancelPowerHolds(state);
      // The power read slots neutralize with the rest of the contract — a key still physically
      // held through the modal must not keep a stale {held:true} on the other side.
      acts.pull = acts.shove = acts.pin = acts.bomb = acts.rig = null;
      // The gyre verb rides the same modal-preservation contract as massline: a screen
      // opening must NOT synthesize a falling edge — zeroing it here would bowl the clump
      // out from under a held key (and re-fire the beam on close). The lash stays held
      // through the overlay exactly like the tether does.
      const gyreHeldThroughModal = this._held(state, 'gyreSnare')
        || !!(gp && gp.isConnected() && gp.actions.gyreSnare && gp.actions.gyreSnare.held);
      acts.gyreSnare = gyreHeldThroughModal;
      const masslineHeldThroughModal = this._held(state, 'tether')
        || !!(gp && gp.isConnected() && gp.actions.massline && gp.actions.massline.held);
      acts.massline = masslineGrammar.reset(masslineHeldThroughModal);
      inp.tetherMode = null;
      discardCombatStick(this);
      this._clearKeyboardLineGesture();
      abandonTelekinesisGesture(this);
      this._m0 = false; this._m1 = false;
      this._edgePrev = this._edgePrev || {};
      // A tap sampled in the same gap the screen opened must not wait in the queue and fire
      // on the way out. A key that stays down is already held, so it is not a new press later.
      clearFlightEdges(this, 'flight-unavailable');
      for (const action of SAMPLED_EDGE_ACTIONS) {
        if (action === 'tether') continue;
        this._edgePrev[action] = this._held(state, action);
      }
      // Docking or opening a menu drops the travel drive, exactly like pursuit: you cannot be
      // hand-flying a burn from a station screen. Reset outright rather than into cooldown — the
      // pilot did not break the latch, the game mode changed underneath it.
      this._travelEdge = false;
      if (this._travel) this._travel = neutralTravelDrive();
      if (inp.travelDrive) inp.travelDrive = this._travel || undefined;
      // FB-113: a hold-to-toggle latch is a flight context, not a player preference — leaving
      // flight (dock, death, any screen or modal) drops every latch outright. The pilot did not
      // release it; the context did. The G18-02 wheel latches answer to the same contract.
      resetHoldToggleLatches(this._holdToggleLatches, this._holdToggleEdges);
      this._wheelLatches = Object.create(null);
      // A key still physically held through the context change is held, not a fresh press —
      // the same convention _edgePrev follows two lines up. Pin the toggle edges to the live
      // physical sample so a held-through-dock key cannot re-latch itself on the way back.
      const htEdges = this._holdToggleEdges;
      if (htEdges) {
        const padHeld = (action) => !!(gp && gp.isConnected()
          && gp.actions && gp.actions[action] && gp.actions[action].held);
        const tpHeld = (action) => !!(tp && tp.actions && tp.actions[action] && tp.actions[action].held);
        htEdges.boost = this._held(state, 'boost') || padHeld('boost') || tpHeld('boost');
        htEdges.brake = this._held(state, 'brake') || this._held(state, 'reverse')
          || padHeld('brake') || tpHeld('brake');
        htEdges.gyreSnare = gyreHeldThroughModal;
        htEdges.massline = masslineHeldThroughModal;
        htEdges.reelIn = this._held(state, 'reelIn');
        htEdges.reelOut = this._held(state, 'reelOut');
      }
      return;
    }

    // G18-02 context wheel: a chosen latch slice reads as "held" on the verbs below. The raw
    // device samples stay untouched — the latch is an alternative held, never a press edge.
    const wheelOn = (a) => {
      if (!(this._wheelLatches && this._wheelLatches[a])) return false;
      return a === 'aimedMine' ? !isSwarmControls(state) : contextActionAllowed(state, a);
    };
    // --- direction: yaw the nose + throttle forward/reverse along the nose (rebindable) ---
    const scheme = activeScheme(state);
    const pilot = scheme === 'pilot';
    const up = this._held(state, 'forward');
    const down = this._held(state, 'reverse');
    const kbdBrakeHeld = this._held(state, 'brake');
    const kbdBoostHeld = this._held(state, 'boost');
    let kbdTurn = 0;
    let kbdMoveX = 0;
    let kbdLineOrbit = 0;
    let pilotProjection = null;
    if (pilot) {
      // PILOT: A/D always yaws the nose, whether coasting, thrusting, or braking.
      // Q/E is the only strafe. W+A/D must not strafe — that parked the hull off its trail
      // for as long as the key was held.
      const pilotProjectionInput = this._pilotProjectionInput
        || (this._pilotProjectionInput = {});
      pilotProjectionInput.forward = up;
      pilotProjectionInput.reverse = down;
      pilotProjectionInput.brakeHeld = kbdBrakeHeld;
      pilotProjectionInput.yawLeft = this._held(state, 'yawLeft');
      pilotProjectionInput.yawRight = this._held(state, 'yawRight');
      pilotProjectionInput.strafeLeft = this._held(state, 'strafeLeft') || wheelOn('strafeLeft');
      pilotProjectionInput.strafeRight = this._held(state, 'strafeRight') || wheelOn('strafeRight');
      pilotProjectionInput.boost = kbdBoostHeld;
      pilotProjection = projectPilotFlightControls(
        pilotProjectionInput,
        this._pilotProjection || (this._pilotProjection = {}),
      );
      kbdLineOrbit = pilotProjection.lineOrbit;
      kbdMoveX = pilotProjection.moveX;
      kbdTurn = pilotProjection.turnIntent;
    } else {
      const arrowLeftHeld = legacySteeringArrowHeld(state, this._keys, 'ArrowLeft', 'yawLeft', 'strafeLeft');
      const arrowRightHeld = legacySteeringArrowHeld(state, this._keys, 'ArrowRight', 'yawRight', 'strafeRight');
      const arrowYaw = !up;
      const arrowStrafe = up;
      const right = this._heldExcept(state, 'yawRight', 'ArrowRight') || (arrowYaw && arrowRightHeld);
      const left = this._heldExcept(state, 'yawLeft', 'ArrowLeft') || (arrowYaw && arrowLeftHeld);
      const strafeRight = (this._held(state, 'strafeRight') || (arrowStrafe && arrowRightHeld)) || wheelOn('strafeRight');
      const strafeLeft = (this._held(state, 'strafeLeft') || (arrowStrafe && arrowLeftHeld)) || wheelOn('strafeLeft');
      const arrowTurn = arrowYaw
        ? ((arrowRightHeld ? 1 : 0) - (arrowLeftHeld ? 1 : 0))
        : 0;
      kbdTurn = arrowTurn || ((right ? 1 : 0) - (left ? 1 : 0));
      kbdLineOrbit = kbdTurn;
      kbdMoveX = (strafeRight ? 1 : 0) - (strafeLeft ? 1 : 0);
    }
    let kbdMoveZ = pilotProjection
      ? pilotProjection.moveZ
      : (up ? 1 : 0) - (down ? 1 : 0);
    let kbdBoost = pilotProjection ? pilotProjection.boost : kbdBoostHeld;
    const fireEdge = takeSampledEdge(this, state, 'fire');
    const kbdFire = fireEdge && fireEdge.source !== 'touch'
      ? fireEdge.pressed : (this._m0 || this._held(state, 'fire'));

    // --- gamepad merge (drive: left stick = yaw/throttle; twinstick: left = world-frame
    //     drive vector; right stick = aim, RT/LT/RB fire/mine/boost) ---
    const p = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    // PQ-164.04 / CONTROLLER-1: pad flight scheme is its own axis — 'twinstick' is the
    // shipping default (left stick drives in screen space, right stick aims and steers
    // the nose); 'drive' keeps the legacy wheel map (left stick yaw + throttle).
    const padCfg = (state.settings && state.settings.controls && state.settings.controls.gamepad) || {};
    const padScheme = padCfg.scheme === 'drive' ? 'drive' : 'twinstick';
    // FB-004: response shaping applies to derived intents only — gp.axes keep the raw deadzoned
    // truth. 'linear' with sensitivity 1 reproduces the shipped numbers exactly.
    const padCurve = normalizePadCurve(padCfg.curve);
    const padSensFly = normalizePadSensitivity(padCfg.sensitivityFly);
    const padSensAim = normalizePadSensitivity(padCfg.sensitivityAim);
    let gpTurn = 0;
    let gpMoveX = 0;
    let gpMoveZ = 0;
    let gpBoost = false;
    let gpFire = false;
    let gpMine = false;
    let gpBrake = false;
    let gpCountermeasure = false;
    let gpAimActive = false;
    if (gp && gp.isConnected()) {
      const leftStickAllowed = this._gamepadLifecycleActionAllowed('leftStick');
      const rightStickAllowed = this._gamepadLifecycleActionAllowed('rightStick');
      if (leftStickAllowed && padScheme === 'twinstick' && p && p.pos) {
        // The stick points where the ship pushes on screen — decomposed into the hull's
        // forward/strafe axes the same way a brake-to-stop decomposes a brake vector. The curve
        // reshapes the magnitude so the pushed direction survives untouched.
        const fly = shapePadVector(gp.axes.leftX, -gp.axes.leftY, padCurve, padSensFly);
        const world = stickWorldDirection(this, state, p, fly);
        const wx = world.x;
        const wz = world.z;
        const cf = Math.cos(p.rot || 0);
        const sf = Math.sin(p.rot || 0);
        gpMoveZ = wx * cf + wz * sf;
        gpMoveX = wx * -sf + wz * cf;
      } else if (leftStickAllowed) {
        gpTurn = shapePadAxis(gp.axes.leftX, padCurve, padSensFly);
        gpMoveZ = shapePadAxis(-gp.axes.leftY, padCurve, padSensFly); // stick up = forward
      }
      gpBoost = this._gamepadLifecycleActionAllowed('boost')
        && gp.actions.boost && gp.actions.boost.held;
      gpFire = this._gamepadLifecycleActionAllowed('fire')
        && gp.actions.fire && (gp.actions.fire.held || gp.actions.fire.pressed);
      gpMine = this._gamepadLifecycleActionAllowed('mine')
        && gp.actions.mine && gp.actions.mine.held;
      gpBrake = this._gamepadLifecycleActionAllowed('brake')
        && gp.actions.brake && gp.actions.brake.held;
      gpCountermeasure = this._gamepadLifecycleActionAllowed('countermeasure')
        && gp.actions.countermeasure && gp.actions.countermeasure.held;
      gpAimActive = rightStickAllowed
        && (Math.abs(gp.axes.rightX) > 0.001 || Math.abs(gp.axes.rightY) > 0.001);
    }

    // --- touch merge (P1-12): virtual dual-stick. Left stick = yaw/throttle (same as gamepad),
    //     right stick = aim, on-screen buttons = fire/mine/boost. Touch writes movement only
    //     while it owns the helm. An idle contact does not take it. ---
    let tpTurn = 0, tpMoveZ = 0, tpMoveX = 0;
    let tpBoost = false, tpFire = false, tpMine = false;
    let tpAimActive = false;
    const touchActive = !!(tp && tp.isConnected());
    if (touchActive) {
      tpTurn = tp.axes.leftX;
      tpMoveZ = -tp.axes.leftY;
      tpBoost = tp.actions.boost && tp.actions.boost.held;
      tpFire = tp.actions.fire && tp.actions.fire.held;
      tpMine = tp.actions.mine && tp.actions.mine.held;
      tpAimActive = Math.abs(tp.axes.rightX) > 0.001 || Math.abs(tp.axes.rightY) > 0.001;
    }

    // Movement, buttons and aim are independent. Holding a stick still, pressing
    // F or firing a trigger must never re-claim aim after another device moved.
    const padMoved = movedAimStick(this, 'pad', gpAimActive && gp.axes);
    const touchMoved = movedAimStick(this, 'touch', tpAimActive && tp.axes);
    if (this._pointerAimPending) this._aimSource = 'pointer';
    else if (touchMoved && (!padMoved ||
      activityStampMoreRecent(tp.lastActiveTick, tp.lastActiveSeq, gp.lastActiveTick, gp.lastActiveSeq))) {
      this._aimSource = 'touch';
    } else if (padMoved) this._aimSource = 'gamepad';
    else if (this._aimSource === 'gamepad' && !gp?.isConnected()) this._aimSource = tpAimActive ? 'touch' : null;
    else if (this._aimSource === 'touch' && !touchActive) this._aimSource = gpAimActive ? 'gamepad' : null;
    this._pointerAimPending = false;
    const pointerAim = this._aimSource === 'pointer' || (!this._aimSource && this._screen.active);
    gpAimActive = gpAimActive && this._aimSource === 'gamepad';
    tpAimActive = tpAimActive && this._aimSource === 'touch';

    // Even opposing keys claim keyboard control: cancelling all four means STOP, not
    // fall back to a previously active joystick whose last sample is still nonzero.
    const saucerKeys = isPlayerSaucer(p) && (up || down
      || this._held(state, 'yawLeft') || this._held(state, 'yawRight')
      || this._held(state, 'strafeLeft') || this._held(state, 'strafeRight')
      || wheelOn('strafeLeft') || wheelOn('strafeRight'));
    const kbdDrive = !!(saucerKeys || kbdTurn || kbdMoveX || kbdMoveZ || kbdBrakeHeld || kbdBoost);
    resolveMovementOwner(this, { kbdDrive, gp, tp });
    let keyboardBrake = !!kbdBrakeHeld;
    // Ownership gates the drive vector only (turn/move axes). Boost and brake are modifiers,
    // not drive authority — like fire and mine they merge from whichever device holds them,
    // owner or not. Gating them by owner made a boot-claimed pad's boost unreachable whenever
    // a stale source (e.g. keyboard) was latched.
    if (this._movementSource === 'gamepad' || this._movementSource === 'touch') {
      kbdTurn = 0; kbdMoveX = 0; kbdMoveZ = 0;
      kbdLineOrbit = 0;
    }
    if (this._movementSource !== 'gamepad') {
      gpTurn = 0; gpMoveX = 0; gpMoveZ = 0;
    }
    if (this._movementSource !== 'touch') {
      tpTurn = 0; tpMoveZ = 0; tpMoveX = 0;
    }

    inp.turnIntent = kbdTurn || gpTurn || tpTurn;
    inp.turnIntentFromAim = false;
    inp.moveX = kbdMoveX || gpMoveX || tpMoveX;
    // Twin-stick keeps the authored drive vector under the brake — LB decomposes counter-
    // velocity below rather than forcing a flat reverse, and hard stick-down is a legit
    // drive direction, not the drive scheme's brake gesture.
    inp.moveZ = kbdMoveZ || (gpBrake && padScheme !== 'twinstick' ? -1 : gpMoveZ) || tpMoveZ;
    // FB-113: opt-in press-to-toggle latches for the hold verbs. The raw samples above are
    // untouched — the latch only adds an alternative "held" after a fresh press edge, until the
    // next press or a context change (the neutralize branch drops every latch outright).
    const toggleFor = holdToToggleEnabled(state);
    const holdLatches = this._holdToggleLatches || (this._holdToggleLatches = Object.create(null));
    const holdEdges = this._holdToggleEdges || (this._holdToggleEdges = Object.create(null));
    // FB-113: death is a context change even in the frames before the death screen mounts —
    // a dead pilot's latch is off the table and a still-held key reads as held, never as a
    // fresh toggle edge. applyHoldToggle(disabled) both clears the latch and records the
    // physical sample, which is exactly the suppression a dead ship needs.
    const holdToggleDead = !!(state.player && state.player.alive === false);
    const toggleLive = (verb) => toggleFor(verb) && !holdToggleDead;
    const boostHeld = applyHoldToggle(holdLatches, holdEdges, 'boost',
      kbdBoost || gpBoost || tpBoost, toggleLive('boost'));
    // VERB-33: the jettison modifier reads the raw physical boost hold, never the
    // hold-to-toggle latch — a player cruising on a toggled boost must not turn an
    // ordinary jettison tap into a full-hold dump.
    const boostHeldRaw = !!(kbdBoost || gpBoost || tpBoost);
    const brakeHeld = applyHoldToggle(holdLatches, holdEdges, 'brake',
      keyboardBrake || gpBrake, toggleLive('brake')) || wheelOn('brake');
    inp.boost = boostHeld;
    inp.brake = brakeHeld;
    // R17 / capture-bot finding: the obvious key slows the ship. Holding S (reverse) while the
    // ship is still moving forward brakes with the full brake law (which also drops cruise and
    // breaks the travel latch); once it is nearly stopped, S backs up. Not while the Line is held:
    // there hold + S pays the line out.
    if (!inp.brake && inp.moveZ < -0.1 && p && p.vel && !this._held(state, 'tether')) {
      const fwd = p.vel.x * Math.cos(p.rot || 0) + p.vel.z * Math.sin(p.rot || 0);
      if (fwd > S_BRAKE_MIN_FORWARD_SPEED) { inp.brake = true; inp.moveZ = 0; }
    }
    // Pad and touch reach telekinesis through the same edges the mouse makes; while a cast is open
    // the fire button throws instead of shooting.
    const touchFire = fireEdge?.source === 'touch' ? fireEdge.pressed : tpFire;
    inp.fire = !telekinesisAiming(this) && !!(kbdFire || gpFire || touchFire);
    // Explicit device input interrupts G-stick steering without switching off gun targeting.
    // Do not infer this from the auto pilot's axes one system later: those include reverse
    // components while turning and used to silently press the player's brake.
    if (inp.autoFire || Object.prototype.hasOwnProperty.call(inp, 'manualFlightInput')) {
      inp.manualFlightInput = !!(inp.brake || kbdTurn || kbdMoveX || kbdMoveZ
        || gpTurn || gpMoveZ || gpMoveX || tpTurn || tpMoveX || tpMoveZ);
    }
    // The keyboard Line and mining have separate bindings. The pad and wheel keep their
    // selected-site routing, and touch can aim ordinary mining.
    const swarmLive = isSwarmControls(state);
    const selectedSite = selectedWorldSiteTarget(state);
    const contextualSiteBeam = (this._held(state, 'siteBeam') || wheelOn('siteBeam')) && !!selectedSite;
    // FB-003/CONTROLLER-1: the pad's dedicated site-beam channel is the mine seat (D-pad left)
    // or a remapped siteBeam; LT still doubles while a site is selected. Both claim the
    // selected-site lane, never ordinary rock mining.
    const gamepadSiteBeam = (gpMine || this._padHeld(gp, 'siteBeam')) && !!selectedSite;
    const siteBeamHeld = !!(contextualSiteBeam || gamepadSiteBeam);
    const anyMineHeld = !swarmLive && !!(gpMine || tpMine || wheelOn('aimedMine') || this._held(state, 'mine'));
    // Wheel and pad mining are cursor-aimed even when a World Site remains selected. Only the
    // explicit site-beam routes claim the selected-site lane; preserving this provenance prevents
    // a stale site selection from stealing ordinary rock mining.
    const aimedMineHeld = anyMineHeld && !siteBeamHeld;
    const mineHeld = siteBeamHeld || aimedMineHeld;
    acts.siteBeam = siteBeamHeld;
    acts.aimedMine = aimedMineHeld;
    const tether = state.player?.tether;
    const activeLine = activePlayerLine(state);
    const tetherActive = !!activeLine;
    // A press belongs to the attachment present when it was sampled. The press that latches
    // a body can reel it, and must be released before a new tap can throw it.
    let localTouchSequence = 0;
    const throwMode = releaseAssistMode(state);
    const tetherEdge = takeOldestTetherEdge(this, state, throwMode !== 'arm' && !toggleLive('massline')
      && !holdEdges.massline && !gp?.actions?.massline?.held && !this.touch?.actions?.tether?.held);
    const keyLineHeld = tetherEdge
      ? !tetherEdge.tap && (tetherEdge.pressed || (tetherEdge.source === 'touch'
        ? input._held.call(this, state, 'tether')
        : this._heldExcept(state, 'tether', tetherEdge.code)))
      : this._held(state, 'tether');
    const localTouchPress = !tetherEdge && keyLineHeld && this.touch?.actions?.tether?.held;
    if ((tetherEdge?.pressed || localTouchPress) && this._keyThrowLineAtPress === undefined) {
      const line = localTouchPress ? captureDisplayedLineIdentity(state) : tetherEdge.attachment;
      this._keyThrowLineAtPress = line;
      this._keyReelLine = line;
      this._linePressSource = localTouchPress ? 'touch' : tetherEdge.source;
      this._linePressSimTime = state.simTime || 0;
      if (localTouchPress) {
        // A held touch with no queued edge is still a real Rope press. Mint its action here so the
        // denial it may provoke carries the receipt the TOO FAR words are gated on.
        const sequence = issueFlightEdge(this, { action: 'tether', pressed: true, source: 'touch' });
        if (!sequence) {
          faultFlightActions(this, 'Flight action receipt capacity exceeded');
          throw this._flightEdgeFault;
        }
        this._flightActions?.take(sequence, state.tick);
        localTouchSequence = sequence;
      }
    }
    if (this._keyLatchIssued) {
      // The press that latches the body is the press that reels it. The worker attaches a tick or
      // more after the press, so keep looking for the new attachment until it exists (or the key is
      // let go); capturing once, empty, left a held Line stuck at "latched" and never towing.
      const line = captureLineIdentity(state);
      this._keyReelLine = line;
      if (line) this._keyLatchIssued = false;
    }
    let releasedKeyLine;
    const keyReelLine = this._keyReelLine;
    const keyPressSource = this._linePressSource;
    if (!keyLineHeld && this._keyThrowLineAtPress !== undefined) {
      releasedKeyLine = this._keyThrowLineAtPress;
      this._keyThrowLineAtPress = undefined;
      this._keyLatchIssued = false;
      this._keyReelLine = undefined;
      this._linePressSource = null;
      this._linePressSimTime = null;
    }
    const throwInput = keyLineHeld && keyPressSource !== 'touch'
      && isCurrentAttachment(this._keyThrowLineAtPress, tether, state)
      && canAimAttachedThrow(state);
    // Explicit Arm mode still waits for a solution while held. A completed tap queued between
    // worker ticks has no physical hold to authorize that mode.
    const throwArmHeld = throwMode === 'arm' && throwInput
      && input._held.call(this, state, 'tether');
    if (throwArmHeld) this._throwTapGuard = true;

    // Countermeasure deploy (P1-7): edge-triggered flag consumed by systems/countermeasures.js.
    // We set a flag (not deploy directly) so the countermeasures system owns the cooldown/equip
    // logic + AI auto-deploy in one place. A wheel tap rides the same sampled queue as a key.
    // Drain the physical press even while held. Otherwise the release would
    // fire the unconsumed press a second time.
    const counterPress = takeSampledPress(this, state, 'countermeasure');
    this._updateCountermeasureHold(this._held(state, 'countermeasure') || gpCountermeasure, inp,
      counterPress || this._padEdge(gp, 'countermeasure'));

    const touchLinePoint = tp?.isConnected?.() ? tp.mobile?.frame?.linePointer : null;
    inp.tetherPointer = !pointerAim && touchLinePoint ? touchLinePoint : null;
    const aimAxes = tpAimActive ? tp.axes : (gpAimActive ? gp.axes : null);
    const aimWorld = inp.aimWorld || (inp.aimWorld = { x: 0, z: 0 });
    if (aimAxes && !pointerAim && p && p.pos) {
      inp.aimIntentActive = true;
      // Stick aim puts the reticle along the stick's direction. The Line takes its own sample
      // before the gun reticle gets magnetism or lead.
      // Minted only here so headless/mouse input objects keep their shape.
      inp.aimFromStick = true;
      if (inp.aimFromIdleStick) delete inp.aimFromIdleStick;
      // Right-stick / right-touch aim is independent of the ship nose, like the mouse.
      // FB-004: pad aim rides the shared response curve + aim sensitivity (touch keeps its own
      // scale); the raw gp.axes stay untouched either way.
      const aimIsPad = !!(gp && gp.isConnected() && aimAxes === gp.axes);
      const shapedAim = aimIsPad
        ? shapePadVector(aimAxes.rightX, -aimAxes.rightY, padCurve, padSensAim)
        : { x: aimAxes.rightX, y: -aimAxes.rightY };
      const ax = shapedAim.x;
      const ay = shapedAim.y; // positive is screen-up; overhead keeps its legacy +Z mapping
      const world = stickWorldDirection(this, state, p, shapedAim);
      const worldX = world.x, worldZ = world.z;
      const angle = Math.atan2(worldZ, worldX);
      // CONTROLLER-1: the reticle rides the stick, not a fixed peg — a half push drops the
      // crosshair close for dockside work, a full throw reaches out for a firing lead.
      const aimMag = Math.min(1, Math.hypot(ax, ay));
      const dist = PAD_AIM_MIN_DIST + (PAD_AIM_MAX_DIST - PAD_AIM_MIN_DIST) * aimMag;
      const previousStickAimAngle = Number.isFinite(this._aimAssistPrevAngle) ? this._aimAssistPrevAngle : null;
      inp.aimAngle = angle;
      aimWorld.x = p.pos.x + Math.cos(angle) * dist;
      aimWorld.z = p.pos.z + Math.sin(angle) * dist;
      if (aimIsPad) inp.tetherPointer = { x: aimWorld.x, z: aimWorld.z, active: true };
      inp.mouseNdc.x = ax;
      inp.mouseNdc.y = ay;
      // CONTROLLER-1 soft aim assist: one combat owner shapes the stick/touch
      // reticle toward the intercept point. It is magnetism, never a lock.
      if ((aimIsPad || tpAimActive)
        && (!aimIsPad || (padScheme === 'twinstick' && padCfg.stickAimAssist !== false))) {
        const assistTarget = coneAimAssistTarget(state, p, angle);
        const assisted = assistTarget && applyAimAssist({
          state,
          player: p,
          target: assistTarget,
          device: aimIsPad ? 'pad' : 'touch',
          aimWorld,
          previousAngle: previousStickAimAngle,
        });
        if (assisted) {
          aimWorld.x = assisted.x;
          aimWorld.z = assisted.z;
          inp.aimAngle = assisted.angle;
          inp.aimAssistTargetId = assisted.targetId;
        } else if (inp.aimAssistTargetId != null) delete inp.aimAssistTargetId;
      } else if (inp.aimAssistTargetId != null) delete inp.aimAssistTargetId;
      this._aimAssistPrevAngle = inp.aimAngle;
      const controllerStickAim = inp.autoFire && gpAimActive && !tpAimActive && !pointerAim;
      writeAutoTargetVector(inp, worldX, worldZ, controllerStickAim, ax, ay);
    } else {
      this._aimAssistPrevAngle = null;
      if (inp.aimFromStick) delete inp.aimFromStick;
      if (inp.aimAssistTargetId != null) delete inp.aimAssistTargetId;
      // A pad or touch pilot whose aim stick is idle has no cursor to point with, so their guns keep
      // leading the selected hostile (combat/autoTargetMode reads this flag). Minted only when true
      // so mouse-only and headless input objects keep their shape.
      if (!pointerAim && ((gp && gp.isConnected()) || touchActive)) inp.aimFromIdleStick = true;
      else if (inp.aimFromIdleStick) delete inp.aimFromIdleStick;
      // Mouse aim is INDEPENDENT of the nose: weapons gimbal toward the cursor (Phase 2).
      // FB-004: the raw _ndc stays the device truth; sensitivity and Y inversion apply to the
      // derived aim channel only (amplified or flipped NDC still raycasts — the aim just points
      // further out or mirrored across the horizon).
      const keepBearing = !pointerAim && this._aimSource && Number.isFinite(inp.aimAngle);
      const hit = keepBearing ? aimWorld : projectMouseAim(this, state);
      const aimNdc = keepBearing ? inp.mouseNdc : this._aimNdc;
      const w = hit && Number.isFinite(hit.x) && Number.isFinite(hit.z) ? hit : { x: 0, z: 0 };
      aimWorld.x = w.x; aimWorld.z = w.z;
      if (p && p.pos) inp.aimAngle = Math.atan2(w.z - p.pos.z, w.x - p.pos.x);
      inp.mouseNdc.x = aimNdc.x; inp.mouseNdc.y = aimNdc.y;
      const pointerScreen = inp.pointerScreen || (inp.pointerScreen = { x: 0, y: 0, active: false });
      pointerScreen.x = this._screen.x;
      pointerScreen.y = this._screen.y;
      pointerScreen.active = this._screen.active;
      inp.aimIntentActive = pointerAim && pointerScreen.active === true;
      if (pointerAim || (!touchActive && !gp?.isConnected())) {
        inp.tetherPointer = sampleMouseTetherPointer(this, state);
      }
      if (inp.autoFire && !keepBearing) publishAutoTargetStick(this, inp);
      else writeAutoTargetVector(inp);
    }
    this._deviceTelekinesis(state, gp, tp, p, inp, !!gpFire, !!tpFire);
    if (this._tkDevice || inp.telekinesisEdges?.length) inp.fire = false;
    inp.fireGroup = (mineHeld && !throwInput) ? 2 : (inp.fire ? 1 : null);
    // After the stick-aim block: the pad flick reads this tick's aimAngle, and the cycle edges
    // read the freshly aimed (assist-shaped) aimWorld. Nothing above reads selectEdges.
    this._deviceSelect(gp, inp, p);

    // Middle-click has no flight authority (the hull burst's old middle-click trigger is gone; the
    // upgrade rides the boost). G auto-target is owned by autoTargetAssist.

    // D-pad up is unused by ordinary flight and remains UI navigation while a screen is open.
    // In flight it requests the same explicit auto-target toggle as G; the next registered owner
    // consumes this edge. Holding the right stick is the only controller combat-stick authority.
    acts.autoTargetToggle = !!(gp && gp.isConnected()
      && this._gamepadLifecycleActionAllowed('autoTarget')
      && gp.actions.autoTarget && gp.actions.autoTarget.pressed)
      || takeSampledPress(this, state, 'autoFire');

    // G18-02: the context wheel is a LEVEL verb — held while Q (or the pad/touch seat) is down.
    // The UI opens on the rising edge, aims while it's held, and chooses on release.
    acts.contextWheel = !!(this._held(state, 'contextWheel')
      || this._padHeld(gp, 'contextWheel')
      || (tp && tp.isConnected() && tp.actions.contextWheel && tp.actions.contextWheel.held));
    // The wheel component reads the live latch set for its ON lamps.
    inp.wheelLatches = this._wheelLatches;

    // --- LOCKED input contract (BUILD_PLAN_2_0 §0): edge-triggered verb flags ---
    const edges = this._edgePrev || (this._edgePrev = {});
    const edge = (action) => {
      const sampled = takeSampledPress(this, state, action);
      // Worker touch tap edges were captured at descriptor ingest. Keep their final
      // raw hold truthful without deriving another press (or replaying one after blur).
      const held = SAMPLED_TOUCH_PRESS_ACTIONS.has(action) && typeof tp?.applyLaneFrame === 'function'
        ? input._held.call(this, state, action) : this._held(state, action);
      const was = !!edges[action];
      edges[action] = held;
      // One press per update. A second press sampled in the same gap stays queued.
      return sampled || (held && !was);
    };
    // One alias releasing must not drop a second held seat while it is still down (the edge's own
    // code is excluded above). The legacy trackpad gesture also uses this held-state seam.
    const tetherHeld = keyLineHeld;
    const gpMassline = gp && gp.isConnected() && gp.actions.massline;
    // Dock is its own button (§22 E1). A stay on the rope even while the dock prompt is up.
    const sampledPadLine = gp?.takeLaneMasslineTransition?.();
    const gamepadLineAllowed = this._gamepadLifecycleActionAllowed('massline');
    const gpMasslineHeld = !!(gamepadLineAllowed && gpMassline
      && (gp.getLaneMasslineHeld?.() ?? gpMassline.held));
    const padMasslinePhysicallyHeld = gpMassline?.held && !gp.hasPendingLaneMasslineRelease?.();
    if (gpMasslineHeld && this._padLineAtPress === undefined) {
      const attachment = sampledPadLine ? sampledPadLine.tetherAttachment : this._padLineSample;
      this._padLineAtPress = attachment === undefined ? captureDisplayedLineIdentity(state) : attachment;
      this._padReelLine = this._padLineAtPress;
      this._padLinePressWallMs = sampledPadLine?.sampledAtMs ?? null;
      this._padLinePressSimTime = state.simTime || 0;
    }
    if (this._padLatchIssued) {
      // Same as the key: the worker attaches a tick or more after the press, so keep looking until the
      // new attachment exists (or the button is let go); one empty capture left a held LT stuck at latched.
      const line = captureLineIdentity(state);
      this._padReelLine = line;
      if (line) this._padLatchIssued = false;
    }
    let releasedPadLine;
    const padReelLine = this._padReelLine;
    let padPressS;
    if (!gpMasslineHeld && this._padLineAtPress !== undefined) {
      releasedPadLine = this._padLineAtPress;
      if (sampledPadLine?.pressed === false && Number.isFinite(sampledPadLine.sampledAtMs)
          && Number.isFinite(this._padLinePressWallMs)) {
        padPressS = Math.max(0, sampledPadLine.sampledAtMs - this._padLinePressWallMs) / 1000;
      }
      this._padLineAtPress = undefined;
      this._padLatchIssued = false;
      this._padReelLine = undefined;
      this._padLinePressWallMs = null;
      this._padLinePressSimTime = null;
    }
    const padTransitions = gp?.laneActionTransitions?.();
    let padLineSequence = 0;
    if (padTransitions && this._flightActions) {
      for (const edge of padTransitions.edges) {
        const action = edge.action === 'massline' ? 'tether' : edge.action;
        if (!SAMPLED_EDGE_ACTIONS.has(action)) continue;
        const sequence = issueFlightEdge(this, { action, pressed: edge.pressed, source: 'gamepad',
          capturedAt: padTransitions.sampledAtMs,
          attachment: edge.pressed ? padTransitions.tetherAttachment : releasedPadLine });
        if (sequence === 0) {
          faultFlightActions(this, 'Flight action receipt capacity exceeded');
          throw this._flightEdgeFault;
        }
        if (this._gamepadLifecycleActionAllowed(edge.action)) {
          this._flightActions.take(sequence, state.tick);
          if (action === 'tether') padLineSequence = sequence;
        } else this._flightActions.reject(sequence, state.tick, 'input-context-changed');
      }
    }
    // FB-113: the Massline hold is itself a toggleable verb — press once to stay on the line,
    // press again to come off. The grammar still sees honest held/release edges on the merged
    // value, so tap-to-cut physics never changes for players who leave the toggle off.
    const masslineWasHeld = !!(holdEdges.massline || holdLatches.massline);
    const masslineToggle = toggleLive('massline');
    const masslineHeld = applyHoldToggle(holdLatches, holdEdges, 'massline',
      tetherHeld || gpMasslineHeld, masslineToggle);
    const reelInHeld = applyHoldToggle(holdLatches, holdEdges, 'reelIn',
      this._held(state, 'reelIn'), toggleLive('reelIn')) || wheelOn('reelIn');
    const reelOutHeld = applyHoldToggle(holdLatches, holdEdges, 'reelOut',
      this._held(state, 'reelOut'), toggleLive('reelOut')) || wheelOn('reelOut');
    const dedicatedLineLength = (reelOutHeld ? 1 : 0) - (reelInHeld ? 1 : 0);
    // R17: holding the Line reels in. Hold it and press S (reverse) to pay out instead. W stays
    // ordinary full thrust while you hold — the old W/S hijack to 25 % thrust is gone.
    const rawLineLength = dedicatedLineLength || (inp.moveZ < -0.1 ? 1 : -1);
    // In twin-stick, strafe is the orbit direction analog of the drive scheme's yaw stick.
    const rawOrbitDirection = kbdLineOrbit || gpTurn || gpMoveX || tpTurn;
    const masslineSource = tetherHeld ? (tetherEdge?.source || 'keyboard')
      : (gpMasslineHeld ? 'gamepad' : (masslineHeld ? 'latch' : null));
    const holdSource = (masslineWasHeld && masslineGrammar.command.source) || masslineSource;
    const wasToggledPadReel = masslineToggle && holdSource === 'gamepad' && masslineGrammar.command.lineControl;
    let holdElapsedS;
    if (holdSource === 'gamepad' && Number.isFinite(this._padLinePressSimTime)) {
      // Unchanged pad samples are coalesced. Age a live press on sim time so a
      // replay matches; never age a tap whose release is already in the queue.
      holdElapsedS = padMasslinePhysicallyHeld
        ? Math.max(0, (state.simTime || 0) - this._padLinePressSimTime) : 0;
    } else if ((holdSource === 'keyboard' || holdSource === 'mouse') && Number.isFinite(this._linePressSimTime)) {
      holdElapsedS = this._held(state, 'tether')
        ? Math.max(0, (state.simTime || 0) - this._linePressSimTime) : 0;
    }
    const masslineCommand = masslineGrammar.step(dt, {
        attached: tetherActive,
        held: masslineHeld, tap: tetherEdge?.tap,
        lineLength: rawLineLength,
        orbitDirection: rawOrbitDirection,
        pump: inp.boost,
        source: masslineSource,
        silentRelease: !masslineHeld && masslineGrammar.command.source === 'gamepad'
          && (!!gp?.deviceLostThisFrame || cargoCapturesPad),
        pressS: tetherEdge?.pressS ?? padPressS,
        holdElapsedS,
        holdEligible: (this._keyReelLine === undefined || isCurrentAttachment(this._keyReelLine, activeLine, state))
          && (this._padReelLine === undefined || isCurrentAttachment(this._padReelLine, activeLine, state)),
      });
    if (!tetherHeld) {
      // Snap and Off release only after a short F tap. Waiting for the key-up lets the same
      // press reel and orbit once it becomes a hold, even with a throwable on the line.
      if (masslineCommand.cut && releasedKeyLine !== undefined) {
        const currentLine = isCurrentAttachment(releasedKeyLine, activeLine, state);
        const throwable = currentLine && keyPressSource !== 'touch' && activeLine === tether && canAimAttachedThrow(state);
        if (throwable && throwMode !== 'arm') acts.throwTap = true;
        if (!currentLine || throwable || this._throwTapGuard) masslineCommand.cut = false;
      } else if (masslineCommand.cut && this._throwTapGuard) {
        masslineCommand.cut = false;
      }
      this._throwTapGuard = false;
    }
    // Hold the Line to tow and swing the body; letting go throws it (owner 2026-12-07). The throw
    // is the one existing path: the same throwTap a short tap raises, aimed by the lock or pointer.
    if (releasedKeyLine !== undefined && !tetherHeld) {
      if (this._holdThrowReady && isCurrentAttachment(keyReelLine, activeLine, state)
        && !acts.throwTap && throwMode !== 'arm' && keyPressSource !== 'touch'
        && activeLine === tether && canAimAttachedThrow(state)) { acts.throwTap = true; acts.throwLaunch = true; }
      this._holdThrowReady = false;
    } else if (keyLineHeld && masslineCommand.lineControl && keyPressSource !== 'touch'
      && activeLine === tether && canAimAttachedThrow(state)) {
      this._holdThrowReady = true;
    } else if (!keyLineHeld) {
      this._holdThrowReady = false;
    }
    if (masslineCommand.cut && releasedPadLine !== undefined) {
      const currentLine = isCurrentAttachment(releasedPadLine, activeLine, state);
      const throwable = currentLine && activeLine === tether && canAimAttachedThrow(state);
      // The quick press that switches off a latched reel ends that existing hold.
      if (throwable && !wasToggledPadReel && throwMode !== 'arm') acts.throwTap = true;
      if (!currentLine || throwable) masslineCommand.cut = false;
    }
    // Same verb on the pad: hold the Line button (LT) to tow and reel, let go to throw the body at
    // the lock, exactly the keyboard hold-F rule above. A toggled reel (no physical hold) never throws.
    // A captured, quarantined, lost or disconnected pad is not a release (the grammar's silentRelease rule): never throw then.
    const padSilent = !!gp?.deviceLostThisFrame || cargoCapturesPad || !gamepadLineAllowed || !(gp?.isConnected?.());
    if (releasedPadLine !== undefined && !gpMasslineHeld) {
      if (this._padHoldThrowReady && isCurrentAttachment(padReelLine, activeLine, state)
        && !padSilent && !acts.throwTap && !wasToggledPadReel && throwMode !== 'arm'
        && activeLine === tether && canAimAttachedThrow(state)) { acts.throwTap = true; acts.throwLaunch = true; }
      this._padHoldThrowReady = false;
    } else if (gpMasslineHeld && masslineCommand.lineControl && activeLine === tether && canAimAttachedThrow(state)) {
      this._padHoldThrowReady = true;
    } else if (!gpMasslineHeld) {
      this._padHoldThrowReady = false;
    }
    if (masslineCommand.latch && (this._keyThrowLineAtPress || this._padLineAtPress)) masslineCommand.latch = false;
    if (masslineCommand.latch && this._keyThrowLineAtPress === null) this._keyLatchIssued = true;
    if (masslineCommand.latch && this._padLineAtPress === null) this._padLatchIssued = true;
    // R17: no hidden modifier. The Line always picks what the cursor is on (the old Ctrl = nearest
    // switch is gone; acquisition's own fallback still helps a near miss).
    const nearestTetherMode = false;
    acts.massline = masslineCommand;
    acts.tetherFire = masslineCommand.latch;
    acts.tetherCut = masslineCommand.cut;
    const lineSequence = tetherEdge?.actionSequence || padLineSequence || localTouchSequence;
    const actionPhase = acts.throwTap ? 'throw' : acts.tetherFire ? 'latch' : acts.tetherCut ? 'cut' : null;
    if (lineSequence && actionPhase) this._lineActionReceipt = {
      sequence: lineSequence, tick: state.tick, phase: actionPhase, context: this.getFlightActionContext(),
    };
    inp.tetherMode = masslineCommand.latch && nearestTetherMode ? 'nearest' : null;
    if (masslineCommand.latch && !nearestTetherMode) acts.tetherPreview = tetherEdge?.tetherPreview || null;
    // FB-003: every verb below also listens on its pad binding (stock chords or a player remap)
    // through the same quarantine gate the stock pad verbs already used. `_padEdge`/`_padHeld`
    // read gp.actions.<name>, which the chord layer resolves before this merge runs.
    // THE FIVE POWERS (owner 2026-10-22, powerVerbs.js). Each power press becomes the internal
    // flags the owners already consume, so fields/massSeed/bombs/impulseCharges/planetRuntime are
    // unchanged:
    //   PULL  → deployWell
    //   SHOVE → deployRepulsor (a pulse; it detonates nothing by key rule — R17)
    //   PIN   → deployMassSeed
    //   BOMB  → with your own ordnance armed out there: chargeDetonate (every armed charge, drift
    //           bomb and sticky plant goes off — "press 4 again to blow it"). Otherwise chargeThrow
    //           while an impulse charge is aboard (unless the ordnance cycle chose a drift bomb),
    //           else dropBomb. Swarm call-ins live on the wheel's Call-in slice, not on 4 (R17).
    //   RIG   → toggleClearingCone: the Plow, always (R17: no silent flip to the skim scoop)
    const pullEdge = edge('pull') || this._padEdge(gp, 'pull');
    const shoveEdge = edge('shove') || this._padEdge(gp, 'shove');
    const pinEdge = edge('pin') || this._padEdge(gp, 'pin');
    const bombEdge = edge('bomb') || this._padEdge(gp, 'bomb');
    const rigEdge = edge('rig') || this._padEdge(gp, 'rig');
    // Row 546: the merged hold lands on each power's own action slot so the held-key preview
    // (data/powerPreview.powerHeld) and the first-ten-minute situations can see which power the
    // pilot is gripping. The internal flags below stay the fire contract; these are the read
    // surface only — { held, pressed }, same shape a touch/pad action publishes.
    acts.pull = { held: this._held(state, 'pull') || this._padHeld(gp, 'pull'), pressed: pullEdge };
    acts.shove = { held: this._held(state, 'shove') || this._padHeld(gp, 'shove'), pressed: shoveEdge };
    acts.pin = { held: this._held(state, 'pin') || this._padHeld(gp, 'pin'), pressed: pinEdge };
    acts.bomb = { held: this._held(state, 'bomb') || this._padHeld(gp, 'bomb'), pressed: bombEdge };
    acts.rig = { held: this._held(state, 'rig') || this._padHeld(gp, 'rig'), pressed: rigEdge };
    // Pull, Pin and Bomb can hold to preview then release to use, or use on press per the saved
    // aiming preference. Shove is a reaction pulse; Rig toggles a persistent tool. Both answer
    // the press immediately, with no use on release and no repeat while held. A screen, focus
    // loss, sector change or fenced pad cancels aimed grips without firing. Bomb's charge-or-bomb
    // choice and Rig's cone-or-scoop target are read at the moment the power fires.
    const fire = this._resolvePowerFire(state, gp, { pull: pullEdge, shove: shoveEdge, pin: pinEdge, bomb: bombEdge, rig: rigEdge });
    // R17: the second press of 4 blows what the first press threw. Read at the moment the power
    // fires, from the same armed count the Bomb tile shows ("Detonate — press again").
    const bombDetonates = fire.bomb && armedOrdnanceCounts(state).total > 0;
    const bombThrowsCharge = fire.bomb && !bombDetonates && bombUsesCharge(state);
    acts.chargeThrow = bombThrowsCharge;
    acts.swarmBombThrow = false;
    acts.dropBomb = fire.bomb && !bombDetonates && !bombThrowsCharge;
    acts.chargeDetonate = bombDetonates;
    // The LB+B decision was resolved once in _deviceSelect (reset at the top of update):
    // a clearing press never pings, a press with no lock held always does.
    acts.scanPulse = edge('scanPulse')
      || (this._padEdge(gp, 'scanPulse') && !this._padScanClears);
    acts.cruise = edge('cruise') || this._padEdge(gp, 'cruise');
    acts.autopursuit = false;
    acts.deployBeacon = edge('deployBeacon') || this._padEdge(gp, 'deployBeacon');
    acts.deployShieldPylon = edge('deployShieldPylon') || this._padEdge(gp, 'deployShieldPylon');
    acts.deployMassSeed = fire.pin;
    acts.deployWell = fire.pull;
    acts.deployRepulsor = fire.shove;
    // OVH-01c2 conjurer_deep_cast — the measured hold rides the one-shot command itself (integer
    // sim ticks beside the action it deepens), so the recorded snapshot, the worker lane and
    // replays all carry the depth the live sim reads. 0 on a press-mode fire, a whole tap between
    // updates, or any tick the action is not raised: a tap stays ×1.
    const holdTicks = fire.holdTicks;
    acts.deployWellHoldTicks = fire.pull ? holdTicks.pull : 0;
    acts.deployRepulsorHoldTicks = fire.shove ? holdTicks.shove : 0;
    acts.deployMassSeedHoldTicks = fire.pin ? holdTicks.pin : 0;
    acts.chargeThrowHoldTicks = bombThrowsCharge ? holdTicks.bomb : 0;
    acts.swarmBombThrowHoldTicks = acts.swarmBombThrow ? holdTicks.bomb : 0;
    acts.dropBombHoldTicks = acts.dropBomb ? holdTicks.bomb : 0;
    // R17: 5 is the Plow, always. The skim scoop has no key of its own on the power bar; a scoop
    // the planet runtime left running is turned off by the same press so it can never run unseen.
    acts.toggleClearingCone = fire.rig;
    acts.toggleSkimCollector = edge('scoop') || this._padEdge(gp, 'scoop')
      || (fire.rig && state.planet?.player?.collectorOn === true);
    // Ordnance cycle (Comma / pad dLeft) behind the same lifecycle gate as travelBurn. The bombs
    // system owns the selection, including the charge choice the BOMB power reads above.
    acts.cycleBomb = edge('cycleBomb') || !!(gp && gp.isConnected()
      && this._gamepadLifecycleActionAllowed('cycleBomb')
      && gp.actions.cycleBomb && gp.actions.cycleBomb.pressed);
    // S5: Q fires a stocked call-in — the Swarm-only verb; inert everywhere else.
    acts.callIn = edge('callIn') || this._padEdge(gp, 'callIn');
    // Massline Wave M2 verbs: cloakToggle is an edge; the pad arms from its physical hold.
    // A queued tap cannot arm. FB-003: RB+D-pad-down is the pad cloak edge.
    acts.cloakToggle = edge('cloak') || this._padEdge(gp, 'cloak');
    acts.throwArm = throwArmHeld || (throwMode === 'arm' && gpMasslineHeld && padMasslinePhysicallyHeld
      && (!masslineToggle || holdLatches.massline === true)
      && isCurrentAttachment(this._padLineAtPress, tether, state) && canAimAttachedThrow(state));
    if (touchThrow && tether?.active && touchThrow.targetId === tether.targetId
      && (touchThrow.tetherAttachment === undefined || isCurrentAttachment(touchThrow.tetherAttachment, tether, state))
      && touchThrow.attachmentId === tether.attachmentId
      && touchThrow.sector === state.world?.currentSectorId
      && canAimAttachedThrow(state)) {
      acts.touchThrow = touchThrow;
    }
    // The Gyre Snare is a LEVEL verb like bulletTime/massline: hold to run the beam and hold the
    // clump; the falling edge is the bowl. Opt-in press-to-toggle latch rides the same FB-113 path.
    acts.gyreSnare = applyHoldToggle(holdLatches, holdEdges, 'gyreSnare',
      this._held(state, 'gyreSnare') || this._padHeld(gp, 'gyreSnare'), toggleLive('gyreSnare'))
      || wheelOn('gyreSnare');
    // Travel Burn latch (D5/W1-5). Edge-triggered toggle; the state machine below owns what a
    // press MEANS in each state (arm a spool, cancel a spool, disengage a burn). The pad press
    // asks the SAME context allowance as the key: a healthy fight cannot arm the long burn, and
    // a pilot under the low-hull line can flee on either device.
    const travelPressed = edge('travelBurn') || !!(gp && gp.isConnected()
      && contextActionAllowed(state, 'travelBurn')
      && this._gamepadLifecycleActionAllowed('travelBurn')
      && gp.actions.travelBurn && gp.actions.travelBurn.pressed);
    this._travelEdge = travelPressed;
    acts.travelBurn = travelPressed;
    // VERB-33: the same key stays a one-unit tap; the boost grip held through the edge
    // (Shift on the keyboard, the pad's boost button) dumps the whole selected lot.
    // Chording through the bound codes means a rebinding of either verb moves the chord too.
    const jettisonEdge = edge('jettisonLot') || this._padEdge(gp, 'jettisonLot');
    acts.jettisonLot = jettisonEdge && !boostHeldRaw;
    acts.jettisonLotAll = jettisonEdge && boostHeldRaw;
    // Positive reelDelta lengthens the authoritative line; line-control uses ship-local axes.
    acts.reelDelta = masslineCommand.lineControl ? masslineCommand.lineLength : dedicatedLineLength;
    // R17: while you hold the Line, S pays out instead of reversing (so the two never fight);
    // W is untouched full thrust.
    let lineOwnsTravelAxis = false;
    if (masslineCommand.lineControl && inp.moveZ < 0) {
      inp.moveZ = 0;
      if (!(kbdBrakeHeld || gpBrake)) lineOwnsTravelAxis = true;
    }
    // The Massline key adds reel/orbit intent; it does not replace the flight controls. The same
    // forward/turn chord remains ordinary thrust and yaw, which lets the orbit detector observe
    // what the pilot is actually doing instead of manufacturing a second control mode.
    acts.brake = inp.brake;
    // Travel reads the same ordinary flight intent after the Massline adds its independent verbs.
    stepTravelLatch(this, state, inp, dt, lineOwnsTravelAxis);

    // --- Twin-stick steering (PQ-164.04): in the pad's twin-stick scheme the right stick is
    // facing too — the nose chases the aim at the soft-band gain so forward thrust and
    // visuals follow the fight, while the left stick's world-frame drive vector (already
    // written into moveX/moveZ above) keeps translation free. The brake decomposes
    // counter-velocity through the same ship axes stepTranslation uses. Pad only: the
    // pointerAim gate below keeps a mouse hand from ever being steered by this block.
    if (padScheme === 'twinstick' && p && p.pos && gp && gp.isConnected()) {
      if (gpAimActive && !tpAimActive && !pointerAim && Number.isFinite(inp.aimAngle)) {
        const err = wrapAngle(inp.aimAngle - (p.rot || 0));
        inp.turnIntent = Math.abs(err) < HELM_DEADBAND
          ? 0
          : Math.max(-1, Math.min(1, err / HELM_SOFT_ANGLE));
        inp.turnIntentFromAim = true;
      }
      if (inp.brake && p.vel) {
        const speed = Math.hypot(p.vel.x, p.vel.z);
        if (speed > 0.5) {
          const nx = -p.vel.x / speed, nz = -p.vel.z / speed;
          const cf = Math.cos(p.rot), sf = Math.sin(p.rot);
          const k = Math.min(1, Math.max(0.4, speed / BRAKE_SOFT_SPEED));
          inp.moveZ = (nx * cf + nz * sf) * k;
          inp.moveX = (nx * -sf + nz * cf) * k;
        } else {
          inp.moveZ = 0; inp.moveX = 0;
        }
      }
    }
    if (isPlayerSaucer(p)) {
      Object.assign(inp, projectSaucerControls({
        keys: this._keys, source: this._movementSource,
        left: this._held(state, 'yawLeft') || this._held(state, 'strafeLeft') || wheelOn('strafeLeft'),
        right: this._held(state, 'yawRight') || this._held(state, 'strafeRight') || wheelOn('strafeRight'),
        up, down, pad: gp?.axes, touch: tp?.axes,
        // Down is translation on a saucer, NEVER the ordinary reverse-brake shortcut.
        brake: brakeHeld,
      }));
      inp.turnIntentFromAim = false;
      inp.lineOrbit = 0;
    }
    // Capture deliberate verbs before their later consumers clear the one-shot edges.
    // This observes the finalized input contract without changing axes or actions.
    const run = state.run;
    // manualFlightInput interrupts G steering, so a sampled pointer act has its own admission.
    // Wallet commits replace run objects; the issued retire token preserves run identity.
    const combatStickPilotAct = !!(combatStickPilotRun && inp.autoFire && pointerAim
      && inp.autoTargetVector?.active && run?.phase === 'active' && run.wave === combatStickPilotWave
      && (run === combatStickPilotRun || (Number.isSafeInteger(combatStickPilotRun.retireToken)
        && run.retireToken === combatStickPilotRun.retireToken)));
    if (swarmPilotIsActing(state) || combatStickPilotAct) noteSwarmPilotAction(state);
  },
};

function entityLabel(e) {
  return (e && (e.name || (e.data && e.data.name))) || (e && e.type) || 'target';
}

// selectedWorldSiteTarget moved to the capture leaf (src/core/inputCapture.js, re-exported
// above). initialMouseToolLane — a presentation-only read the input tick never consumed —
// moved to src/ui/pointerToolLane.js so the target panel and object-interaction chips answer
// the mouse-tool lane without evaluating this system. The throw-arm composition below is the
// input tick's own verb arbitration and stays; the UI leaf reads the same two owning read
// models (massline2Flag, masslineThrow.isThrowArmPayload), the same composition the massline
// HUD and target panel already inline.

function canAimAttachedThrow(state) {
  return massline2Flag('throw') && isThrowArmPayload(state);
}

// Compare against the last deliberate stick position. The pad adapter has already
// applied its dead zone. Resting noise cannot take aim from another hand.
function movedAimStick(host, key, axes) {
  const memory = host._aimSticks || (host._aimSticks = {});
  const last = memory[key] || (memory[key] = { x: 0, y: 0 });
  if (!axes) { last.x = last.y = 0; return false; }
  const dx = axes.rightX - last.x, dy = axes.rightY - last.y;
  if (dx * dx + dy * dy < 0.05 * 0.05) return false;
  last.x = axes.rightX; last.y = axes.rightY;
  return true;
}

/**
 * Pointer motion over a control does not become helm activity. A flight-surface
 * pointer still marks the keyboard/mouse device so aim can follow it.
 */
export function noteFlightPointer(host, target) {
  if (!host) return false;
  if (isUiCommandTarget(target)) return false;
  host._kbmActivityPending = true;
  host._pointerAimPending = true;
  return true;
}

function touchHelmEdge(host, tp) {
  if (!tp || typeof tp.isConnected !== 'function' || !tp.isConnected()) {
    host._touchStickArmed = false;
    host._touchStickOut = false;
    return false;
  }
  const out = Math.hypot(tp.axes.leftX || 0, tp.axes.leftY || 0) > 0.001
    || Math.hypot(tp.axes.rightX || 0, tp.axes.rightY || 0) > 0.001;
  let edge = false;
  if (host._touchStickArmed && out && !host._touchStickOut) edge = true;
  // Boost/brake are helm-independent modifiers (like fire and mine): a solo press merges
  // without needing ownership, and pressing one while another device drives must not steal
  // the helm out from under its drive vector. Only a stick edge takes the helm.
  host._touchStickOut = out;
  host._touchStickArmed = true;
  return edge;
}

// A stick cross or an acquire gesture is the pad's helm claim, but a deliberate press on a
// pad-owned movement verb is one too — the same rule touch uses ("boost is a movement
// action, so it can take it"). Fire, mine and the UI verbs stay independent of the helm:
// they read the pad regardless of who is steering, so their edges never claim it.
function gamepadHelmEdge(gp) {
  if (!gp || typeof gp.isConnected !== 'function' || !gp.isConnected()) return false;
  if (gp.helmGestureEdge) return true;
  const actions = gp.actions || {};
  const boost = actions.boost;
  const brake = actions.brake;
  return !!(boost && boost.pressed) || !!(brake && brake.pressed);
}

export function resolveMovementOwner(host, {
  kbdDrive, gp, tp, pointerHelmEdge = false, pointerOwnsHelm = false,
}) {
  let source = host._movementSource || null;
  if (source === 'gamepad' && !(gp && typeof gp.isConnected === 'function' && gp.isConnected())) {
    source = null;
  }
  if (source === 'touch' && !(tp && typeof tp.isConnected === 'function' && tp.isConnected())) {
    source = null;
  }
  const gpEdge = gamepadHelmEdge(gp);
  const tpEdge = touchHelmEdge(host, tp);
  const kbdEdge = !!(kbdDrive && !host._kbdDrivePrev);
  const gpStick = !!(gp && typeof gp.isConnected === 'function' && gp.isConnected()
    && (Math.abs(gp.axes.leftX) > 0.001 || Math.abs(gp.axes.leftY) > 0.001));
  const tpStick = !!(tp && typeof tp.isConnected === 'function' && tp.isConnected()
    && Math.hypot(tp.axes.leftX || 0, tp.axes.leftY || 0) > 0.001);
  let next = source;
  // Ruling (owner, 2026-11-21; lane audit C2): while any keyboard movement key is held the
  // keyboard keeps the helm. A pad — or any HID device the browser reports as one, drifting or
  // quiet — takes it only on a deliberate press or stick cross with no movement key held. Before
  // this, a pad edge mid-hold zeroed the held W/A for the rest of the hold ("the game locks up
  // when I hold two keys"), since the keyboard only reclaims the helm on a fresh press.
  if (kbdDrive) next = 'keyboard';
  else if (gpEdge) next = 'gamepad';
  else if (tpEdge) next = 'touch';
  else if (kbdEdge || pointerHelmEdge) next = 'keyboard';
  // The keys just let go while a stick is already held out: that stick is the pilot's hand now.
  else if (host._kbdDrivePrev && next === 'keyboard' && gpStick) next = 'gamepad';
  else if (host._kbdDrivePrev && next === 'keyboard' && tpStick) next = 'touch';
  else if (next == null) {
    if (kbdDrive || pointerOwnsHelm) next = 'keyboard';
    else if (gpStick) next = 'gamepad';
    else if (tpStick) next = 'touch';
  }
  if (next !== (host._movementSource || null)) {
    host.movementSourceChanges = (host.movementSourceChanges | 0) + 1;
  }
  host._movementSource = next;
  host.movementSource = next;
  host._kbdDrivePrev = !!kbdDrive;
}

export function activityStampMoreRecent(tickA, seqA, tickB, seqB) {
  const ta = Number.isFinite(tickA) ? tickA : -1;
  const tb = Number.isFinite(tickB) ? tickB : -1;
  if (ta !== tb) return ta > tb;
  const sa = Number.isFinite(seqA) ? seqA : -1;
  const sb = Number.isFinite(seqB) ? seqB : -1;
  return sa > sb;
}
