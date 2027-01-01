import { isPlayerSaucer } from '../data/saucer.js';
import { isChaseFlight, usesSpatialGunAim } from '../core/flight/chaseFlight.js';
import { createInputEdgeBuffer, BUFFERED_FLIGHT_VERBS } from './inputEdgeBuffer.js';
import { projectSaucerControls } from '../core/flight/saucerControl.js';
import { createFlightActionLedger } from '../runtime/flightActionLedger.js';
import {
  DEFAULT_BINDINGS, SCHEME_BINDINGS, PILOT_BINDINGS, VERB_BINDINGS, activeScheme, binding, flightBindingTable, thumbButtonCode,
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
  bindFlightInput,
  CARRIED_CONFIRM_CODES,
  captureDisplayedLineIdentity,
  captureLineIdentity,
  rawViewportSize,
  modalInputActive,
  selectedWorldSiteTarget,
  uiOwnsFlightPad,
  viewportSize,
} from '../core/inputCapture.js';
// Input system: samples keyboard + mouse, projects the cursor to the world plane, and writes
// state.input each tick. TWO control schemes, picked by settings.gameplay.controlScheme
// ('pilot' default | 'classic'):
//
//   PILOT (default) — KEYBOARD FLIES, MOUSE FIGHTS. The mouse never steers the nose: it aims
//   weapons, picks targets and throws the Massline. W/↑ thrust, S/↓ brakes/reverses.
//   A/D and ←/→ always YAW the nose, thrust held or not, so a turn is one clean arc. They must
//   not become a strafe while W is held: that aimed the path about 45° off the hull, the nose
//   stayed cocked out of the vapor trail for as long as the key was down, and it only evened
//   out after the key came up. Holding the roll key (Space) hands A/D to the side jets: the nose
//   stays put and the ship slides. < and > slide directly. LMB fire.
//
//   CLASSIC — the 1.x scheme: ↑/W throttle, A/D yaw the nose (bank into turns), hold Space to slide,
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
  shapePadAxis,
  shapePadVector,
} from './gamepad.js';
import { createLaneTouchReducer } from './mobile/laneTouchReducer.js';
import { createMasslineInputGrammar } from './masslineInputGrammar.js';
import { wrapAngle } from '../core/rng.js';
import { frameInsetNdcRect } from '../core/frameInsets.js';
import { TRAVEL_DRIVE_STATES } from '../core/flight/propulsionKernel.js';
import { displayedFlightYaw, flightViewYaw, resolveSteeringView } from './racingSteer.js';
import { noteSwarmPilotAction, swarmPilotHasActed, swarmPilotIsActing } from './swarmSafety.js';
import { FLIGHT_CORE_KEYS, isSwarmControls } from '../data/swarmControls.js';
import { canResumeFlightHold, contextActionAllowed } from '../data/inputContexts.js';
import { armedOrdnanceCounts } from '../data/impulseChargeReadModel.js';
import {
  POWER_VERBS, bombUsesCharge, powerVerbFor, powerUsesReleasePreview, savedCodesForPower, setHeldPower,
} from './powerVerbs.js';
import { applyAimAssist, coneAimAssistTarget } from '../combat/aimAssist.js';
import { isSelectableHostile, selectableRows } from '../combat/targetSelect.js';
import { occupantGenerationOf } from '../core/entity.js';
import { queryLane } from '../core/entityQuery.js';
import { finiteOr } from '../core/math.js';

// Deterministic pure-flight gate shared with autoTargetAssist. Reads state and the lane's
// modal latch only; page visibility and window focus are page facts and stay on the page
// owner so they can never enter a deterministic simulation step.
export function inPureFlightForLock(state) {
  return !shouldNeutralizeFlightInput(state, modalInputActive());
}

// R17: S held above this forward speed (wu/s) is a brake; below it, S reverses.
const S_BRAKE_MIN_FORWARD_SPEED = 25;

// Both stick presets use the same yaw response for their chosen heading.
const HELM_SOFT_ANGLE = 0.55;
const HELM_DEADBAND = 0.012;
function stickTurn(error) {
  return Math.abs(error) < HELM_DEADBAND ? 0 : Math.max(-1, Math.min(1, error / HELM_SOFT_ANGLE));
}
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

/**
 * Advance the travel-drive latch one tick and publish `state.input.travelDrive` for the kernel.
 *
 * THE CARRIED-CAP ROUND TRIP IS THE WHOLE RAMP. The kernel is pure: it consumes `travelDrive.cap`,
 * advances it one step toward the ceiling, and republishes it at `result.telemetry.travelCap`
 * (kernel :324-325, :871). Nobody persists it in between — we read last tick's published value back
 * off the player's flight frame and hand it in again. `input` is first in UPDATE_ORDER and
 * `flightSlot` is later, so "last tick" is exactly right; dropping this feedback would leave the
 * cap pinned at its seed and the drive would do nothing at all.
 */
function stepTravelLatch(host, state, inp, dt) {

  const drive = host._travel || (host._travel = neutralTravelDrive());
  const step = Math.max(0, finiteOr(dt, 0));
  const pressed = host._travelEdge;
  const disrupted = travelDisrupted(state);
  const disruptionReason = travelDisruptionReason(state);
  const braking = travelBrakeBreaks(inp);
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
 * A/D yaws, strafe rides its own seats (the held roll key, < and >, or the wheel latches), S reverses,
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
  'breakRoll', 'boost', 'fire', 'autoFire', 'countermeasure', 'tether', 'reelIn', 'reelOut', 'contextWheel',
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
  'countermeasure', 'scoop', 'breakRoll',
]);

// Do not let held menu confirmations fire on the first flight tick. Steering stays live.
const BIRTH_CONFIRM_CODES = new Set(CARRIED_CONFIRM_CODES);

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
  'siteBeam', 'cloak', 'jettisonLot', 'deployShieldPylon', 'breakRoll',
  // gyreSnare is a held pad chord (LB+Y): a grip held across a dock or tab-hide must not
  // re-fire the beam the moment the pad publishes again.
  'gyreSnare', 'reelIn', 'reelOut',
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

// A move stick pushed this far sideways names the side of a pad roll.
const ROLL_STICK_SIDE = 0.35;
// A sight within about two degrees of the nose counts as dead ahead.
const ROLL_AHEAD_SINE = 0.035;
/** Holding the roll control this long turns the side keys from steering into sliding. */
export const SLIDE_HOLD_S = 0.15;
// The stick crossing its centre on the way to the other side is not a stick let go.
const STICK_BOOST_CENTRE_S = 0.15;
// Mouse-wheel winch: how long one notch runs the motor, and the most a fast roll can bank.
const REEL_NOTCH_S = 0.2;
const REEL_NOTCH_MAX_S = 0.6;
// FB-113: hold verbs a player may opt into press-to-toggle latches for. reelIn/reelOut are the
// dedicated winch keys. The Rope key is not here: it has no hold, every press toggles the line
// (owner ruling 2026-12-13), so a latch would only swallow every second press. Defaults are all
// off — accessibility.holdToToggle[verb] flips one on. A latch survives until the next press edge
// or a context change (dock, death, any screen/modal, lifecycle reset).
export const HOLD_TO_TOGGLE_ACTIONS = Object.freeze([
  'boost', 'brake', 'gyreSnare', 'reelIn', 'reelOut',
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
  if (latches) latches.boostAgain = false;
  if (edges) for (const verb of HOLD_TO_TOGGLE_ACTIONS) edges[verb] = false;
}
const KEY_EDGE_CAP = 64;
// Touch snapshots can include a whole tap between fixed steps. Preserve discrete action presses
// in the same bounded queue as keyboard edges; their final held levels alone cannot carry a tap.
const SAMPLED_TOUCH_PRESS_ACTIONS = new Set([...POWER_VERBS, 'fire', 'deployShieldPylon', 'scanPulse', 'telekinesis', 'countermeasure', 'cloak', 'cruise', 'travelBurn', 'deployBeacon', 'cycleBomb', 'jettisonLot']);

function flightEdgeQueue(host) {
  return host._keyEdgeQueue || (host._keyEdgeQueue = []);
}

function rejectFlightEdge(host, edge, reason) {
  host._flightActions?.reject(edge.actionSequence, host.state?.tick ?? 0, reason);
}

function clearFlightEdges(host, reason, keepTether = false) {
  const queue = host._keyEdgeQueue;
  if (!queue) return;
  let kept = 0;
  for (const edge of queue) {
    if (keepTether && edge.action === 'tether') queue[kept++] = edge;
    else rejectFlightEdge(host, edge, reason);
  }
  queue.length = kept;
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
    && !keys[code] && !BIRTH_CONFIRM_CODES.has(code) && code !== 'Tab' && code !== 'Backspace'
    && canResumeFlightHold(host.state, actionForCode(host.state, code));
  if (pressed && event.repeat === true && !repeatRearmsHeldKey) {
    if (!blocked && !swallowed[code]) host._kbmActivityPending = true;
    return false;
  }
  if (pressed && blocked) {
    swallowed[code] = true;
    keys[code] = false;
    return false;
  }
  if (swallowed[code]) {
    // A fresh flight press owns its release even if the old UI keyup was lost.
    // Discrete repeats already returned above, so they cannot clear this guard.
    delete swallowed[code];
    if (!pressed) {
      keys[code] = false;
      return false;
    }
  }
  const wasDown = !!keys[code];
  applyFlightKeyTransition(keys, transitionFlightKeyState(host.state, keys, {
    code, pressed, blocked: false,
  }));
  if (!pressed && !wasDown) return false;
  if (pressed) host._kbmActivityPending = true;
  if (pressed && host.state && binding(host.state, 'boost').includes(code)) host._boostTap = true; // a tap can end before the step that reads it
  if (pressed && code === 'Backspace' && telekinesisAimingOrOpening(host)) {
    host._tkRightHeld = false;
    host._tkLeftDown = false;
    pushTelekinesisEdge(host, 'cancel', true);
    return true;
  }
  // Tab and Shift-Tab lock even while a cast is open (the freeze is when you pick the ace); Backspace
  // in a cast is its cancel, handled above. Keep Tab/Backspace out of modals and non-flight screens.
  if (pressed && (code === 'Tab' || code === 'Backspace')) {
    if (shouldNeutralizeFlightInput(host.state, modalInputActive())) return false;
    pushSelectEdge(host, code === 'Backspace' ? 'clear' : (event.shiftKey === true ? 'shiftTab' : 'tab'), event);
    return true;
  }
  const action = actionForCode(host.state, code);
  if (!SAMPLED_EDGE_ACTIONS.has(action)) return true;
  if (!pressed && action !== 'tether' && action !== 'fire') return true;
  if (action === 'fire' && (host._m0 || host._heldExcept?.(host.state, action, code))) return true;
  const edge = { code, pressed, action, capturedAt: event.capturedAt };
  if (event.source === 'mouse') edge.source = 'mouse';
  const sampledPower = action === 'pull' || action === 'pin' || action === 'bomb';
  if (sampledPower && event.cursorWorld) {
    // Either queue may outlive the source sample. Keep only the cast coordinates.
    const { x, y, z } = event.cursorWorld;
    if (Number.isFinite(x) && Number.isFinite(z)) edge.cursorWorld = Number.isFinite(y) ? { x, y, z } : { x, z };
  } else if (event.cursorWorld && (action === 'tether' || action === 'fire')) {
    edge.cursorWorld = event.cursorWorld;
  }
  if (action === 'tether') {
    const downTimes = host._lineKeyDownTimes || (host._lineKeyDownTimes = Object.create(null));
    const timeStamp = event.timeStamp;
    if (pressed) {
      edge.attachment = event.tetherAttachment === undefined
        ? captureLineIdentity(host.state) : event.tetherAttachment;
      edge.pressWallMs = event.pressWallMs;
      downTimes[code] = { timeStamp, attachment: edge.attachment };
      const preview = event.tetherPreview;
      if (preview) {
        edge.tetherPreview = event.tetherPressPoint
          ? { ...preview, aim: { ...preview.aim, ...event.tetherPressPoint } } : preview;
      } else if (event.cursorWorld && Number.isFinite(event.cursorWorld.x) && Number.isFinite(event.cursorWorld.z)) {
        // An edge that carried only the presented ray + pick still reaches the solver with its
        // picked life; the solver validates that life's generation and range at admission.
        const c = event.cursorWorld;
        const aim = { x: c.x, z: c.z, active: true };
        if ('pickId' in c) { aim.pickId = c.pickId ?? null; aim.pickGeneration = c.pickGeneration ?? null; }
        if (Number.isFinite(c.pickDistance)) aim.pickDistance = c.pickDistance;
        edge.tetherPreview = { aim, selected: null };
      }
    } else {
      edge.attachment = downTimes[code]?.attachment;
      delete downTimes[code];
    }
  }
  // T15: a discrete verb pressed while flight input is momentarily neutralized (dock beat,
  // overlay transition) is buffered for a short window instead of dying silently — it replays
  // the first tick flight owns input again. The clock is simTime: deterministic, never wall.
  if (pressed && BUFFERED_FLIGHT_VERBS.includes(action) && host.state
      && !(action === 'tether' && host.state.input?.autopark === true)
      && shouldNeutralizeFlightInput(host.state, modalInputActive())) {
    const nowS = Number.isFinite(host.state.simTime) ? host.state.simTime : 0;
    if (!host._edgeBuffer) host._edgeBuffer = createInputEdgeBuffer();
    host._edgeBuffer.record(action, nowS, code, sampledPower ? edge.cursorWorld : null, edge);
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

function takeOldestTetherEdge(host, state) {
  const edge = takeSampledEdge(host, state, 'tether');
  if (!edge) return null;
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

function worldPointer(host) {
  return host._inputContext?.registry?.get?.('ui')?.worldObject;
}

function pointerNdc(host, x, y, out) {
  const rect = host.helpers?.raycastToPlane && worldPointer(host)?.pointerViewport?.();
  const { width, height, left = 0, top = 0 } = rect || viewportSize();
  out.x = width > 0 ? (x - left) / width * 2 - 1 : 0;
  out.y = height > 0 ? 1 - (y - top) / height * 2 : 0;
}

function centeredPointer() {
  const { width, height } = viewportSize();
  return { width, height, cx: width * 0.5, cy: height * 0.5 };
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

function recordAutoTargetStick(host, movementX, movementY) {
  const { width, height } = rawViewportSize();
  const mouse = host.state.settings?.controls?.mouse;
  const speed = normalizePadSensitivity(mouse?.sensitivity);
  return recordDynamicFlightStick(host, movementX * speed, movementY * (mouse?.invertY ? -speed : speed), width, height);
}

function publishAutoTargetStick(host, inp) {
  const { width, height } = rawViewportSize();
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

// Presentation-relative intent only: raw device axes and the propulsion owner stay untouched.
function stickWorldDirection(host, state, player, axes) {
  const out = host._stickWorld || (host._stickWorld = { x: 0, z: 0 });
  let yaw = displayedFlightYaw(state.camera);
  if (yaw == null) {
    if (resolveSteeringView(state) !== 'racing') {
      out.x = axes.x; out.z = axes.y;
      return out;
    }
    const projected = host.helpers?.screenToWorldDirection?.(axes, out);
    if (projected && Number.isFinite(projected.x) && Number.isFinite(projected.z)) return projected;
    yaw = Number.isFinite(player.rot) ? player.rot : 0;
  }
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
  applyFlightKeyEvent(host, {
    code: d.code,
    pressed: d.pressed === true,
    repeat: d.repeat === true,
    shiftKey: d.shiftKey === true,
    selectFrame: d.selectFrame,
    cursorWorld: d.cursorWorld,
    seen: d.seen,
    seenGenerations: d.seenGenerations,
    blocked: d.blocked === true,
    tetherAttachment: d.tetherAttachment,
    tetherPreview: d.tetherPreview,
    tetherPressPoint: d.tetherPressPoint,
    pressWallMs: d.pressWallMs,
    timeStamp: d.timeStamp,
    capturedAt: d.capturedAt,
  });
}

function copyAimHeight(to, from) {
  if (Number.isFinite(from?.y)) to.y = from.y;
  else if ('y' in to) delete to.y;
}

// Keep a stationary pilot's last deliberate point while the eye travels around
// the ship. Run here after device arbitration, for both local and worker input.
// Track the last sample separately because UI and lock-on may also read aimWorld.
function mouseAimDuringViewChange(host, state, player, fresh, pressed) {
  const mix = state.camera?.viewMix;
  const screen = host._screen;
  if (!Number.isFinite(mix) || !screen.active || state.input.autoFire) {
    host._viewAim = null;
    return fresh;
  }
  let sample = host._viewAim;
  if (!sample || sample.owner !== player || sample.generation !== player?.occupantGeneration) {
    if (!Number.isFinite(fresh?.x) || !Number.isFinite(fresh?.z)) return fresh;
    sample = host._viewAim = { owner: player, generation: player?.occupantGeneration, mix, x: fresh.x, z: fresh.z,
      sx: screen.x, sy: screen.y, held: false, released: false };
  }
  const moved = Math.hypot(screen.x - sample.sx, screen.y - sample.sy) > 3;
  if (pressed || moved) {
    sample.held = false;
    sample.released = mix > 0 && mix < 1;
  } else if (mix !== sample.mix && !sample.released) {
    sample.held = true;
  }
  sample.mix = mix;
  if (mix === 0 || mix === 1) sample.released = false;
  if (sample.held) {
    state.input.viewAimHeld = true;
    return sample;
  }
  if (Number.isFinite(fresh?.x) && Number.isFinite(fresh?.z)) {
    sample.x = fresh.x; sample.z = fresh.z;
    copyAimHeight(sample, fresh);
    sample.sx = screen.x; sample.sy = screen.y;
  }
  return fresh;
}

// Same contact as the worker's cursor projection. This only reads the submitted
// pixel. A near miss can still catch the Line, but cannot steer the gun.
function localGunSurface(host) {
  if (!host.helpers?.raycastToPlane || !host._tetherPointerOnCanvas || !host._screen?.active
      || host.state?.mode !== 'flight' || host.state.input?.autoFire || !usesSpatialGunAim(host.state)) return null;
  return worldPointer(host)?.pointerSurface?.(host._screen.x, host._screen.y);
}

function projectMouseAim(host) {
  // The worker reads the host projection. A local host still follows a moving camera between presses.
  return host.helpers?.raycastToPlane
    ? localGunSurface(host) || host.helpers.raycastToPlane(host._ndc, host._rayHit || (host._rayHit = { x: 0, z: 0 }))
    : host._laneCursorProjection;
}

function sampleMouseTetherPointer(host, state) {
  if (!host._screen.active || state.input?.autoFire) return null;
  if (shouldNeutralizeFlightInput(state, modalInputActive())) return null;
  // The pointer descriptor / cursor projection captured the presented ray and picked life on
  // the input edge. Consume that capture instead of re-picking against a newer view.
  const captured = host._laneTetherPointer;
  if (!host.helpers?.raycastToPlane && captured && captured.active === true
      && Number.isFinite(captured.x) && Number.isFinite(captured.z)) return captured;
  if (!host._tetherPointerOnCanvas || !host.helpers?.raycastToPlane) return null;
  const hit = host.helpers.raycastToPlane(host._ndc, host._tetherRayHit ||= { x: 0, z: 0 });
  if (!Number.isFinite(hit?.x) || !Number.isFinite(hit?.z)) return null;
  const { x: screenX, y: screenY } = host._screen;
  return { x: hit.x, z: hit.z, active: true, screenX, screenY };
}

function capturePointerWorldForHost(host, clientX, clientY, over = host._tetherPointerOnCanvas) {
  if (!over || host.state?.mode !== 'flight' || host.state.input?.autoFire
      || shouldNeutralizeFlightInput(host.state, modalInputActive())) return null;
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
  let x, y, z;
  if (typeof host.helpers?.raycastToPlane === 'function') {
    const ndc = host._captureNdc || (host._captureNdc = { x: 0, y: 0 });
    pointerNdc(host, clientX, clientY, ndc);
    const hit = host.helpers.raycastToPlane(ndc, host._captureHit || (host._captureHit = { x: 0, z: 0 }));
    if (Number.isFinite(hit?.x) && Number.isFinite(hit?.z)) { x = hit.x; y = hit.y; z = hit.z; }
  } else if (host._laneCursorProjection) {
    x = host._laneCursorProjection.x; z = host._laneCursorProjection.z;
    y = host._laneCursorProjection.y;
  }
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const world = { x, z, active: true };
  if (Number.isFinite(y)) world.y = y;
  const pick = worldPointer(host)?.pointerPick?.(clientX, clientY);
  if (pick) {
    world.pickId = pick.pickId ?? null;
    world.pickGeneration = pick.pickGeneration ?? null;
    if (Number.isFinite(pick.pickDistance)) world.pickDistance = pick.pickDistance;
  }
  return world;
}

function seatPointerWorld(host, d, world) {
  if (!world || !Number.isFinite(world.x) || !Number.isFinite(world.z)) return false;
  const hit = host._laneCursorProjection || (host._laneCursorProjection = { x: 0, z: 0 });
  hit.x = world.x; hit.z = world.z;
  copyAimHeight(hit, world);
  if (d.overFlightCanvas === false || d.neutralize === true || d.modalBlocked === true
      || host.state?.input?.autoFire) {
    host._laneTetherPointer = null;
    return true;
  }
  const pointer = { x: world.x, z: world.z, active: true,
    screenX: d.clientX, screenY: d.clientY };
  if ('pickId' in world) {
    pointer.pickId = world.pickId ?? null;
    pointer.pickGeneration = world.pickGeneration ?? null;
  }
  if (Number.isFinite(world.pickDistance)) pointer.pickDistance = world.pickDistance;
  host._laneTetherPointer = pointer;
  return true;
}

export function domPointerMoveEvent(host, d = {}) {
  if (!host || !Number.isFinite(d.clientX) || !Number.isFinite(d.clientY)) return;
  if (typeof d.overFlightCanvas === 'boolean') {
    host._tetherPointerOnCanvas = d.overFlightCanvas;
    if (!d.overFlightCanvas && !d.cursorWorld) host._laneTetherPointer = null;
  }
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
    const geometry = centeredPointer();
    host._screen.x = geometry.cx;
    host._screen.y = geometry.cy;
    host._screen.active = true;
    host._ndc.x = 0;
    host._ndc.y = 0;
  } else {
    host._screen.x = d.clientX;
    host._screen.y = d.clientY;
    host._screen.active = true;
    pointerNdc(host, d.clientX, d.clientY, host._ndc);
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
function telekinesisAimingOrOpening(host, edges = host._tkPending) {
  // Pause or Backspace can close the grip before the next slow step. Read the
  // last command that can open or close aim. A camera reseat only moves a corner.
  for (let i = (edges?.length || 0) - 1; i >= 0; i--) {
    const edge = edges[i];
    if (edge.kind === 'cancel') return false;
    if (edge.kind !== 'right' || !edge.pressed || edge.reseat) continue;
    const tk = host.state?.player?.telekinesis;
    if (tk?.phase === 'aim') return true;
    if (tk?.phase != null && tk.phase !== 'idle') return false;
    const now = host.state?.simTime;
    return !(Number.isFinite(tk?.readyAt) && Number.isFinite(now) && now < tk.readyAt);
  }
  return telekinesisAiming(host);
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
// 'clear', x, z, seen? }] (x, z = the pointer's world point). The targeting system reads it the same tick.
// Tab picks a hostile, Shift-Tab an object, Backspace and a leash break drop the lock.
const SELECT_EDGE_CAP = 16;

function pushSelectEdge(host, kind, opts = {}) {
  const pending = host._selPending || (host._selPending = []);
  if (pending.length >= SELECT_EDGE_CAP) return;
  const { selectFrame, cursorWorld, seen, seenGenerations } = opts;
  // Prefer the press-time displayed world point when supplied. Before the pointer has ever been
  // projected the cursor is unknown, not the world origin: the edge carries no point and Tab aims
  // its pick along the nose.
  let at = null;
  if (cursorWorld && Number.isFinite(cursorWorld.x) && Number.isFinite(cursorWorld.z)) {
    at = cursorWorld;
  } else {
    const lane = host._laneCursorProjection;
    const known = !!(host.helpers?.raycastToPlane && host._ndc && host._screen?.active === true)
      || !!(lane && Number.isFinite(lane.x) && Number.isFinite(lane.z));
    at = known ? telekinesisCursor(host) : null;
  }
  const edge = { kind, x: at ? at.x : null, z: at ? at.z : null };
  if (cursorWorld && 'pickId' in cursorWorld) {
    edge.pickId = cursorWorld.pickId ?? null;
    edge.pickGeneration = cursorWorld.pickGeneration ?? null;
  }
  if (kind === 'tab' && selectFrame) edge.selectFrame = selectFrame;
  if (Array.isArray(seen)) {
    edge.seen = seen;
    if (Array.isArray(seenGenerations)) edge.seenGenerations = seenGenerations;
  }
  pending.push(edge);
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
  stampSeenHostiles(host, state, out);
}

// Use the displayed pose and viewport. Prefer hulls clear of the HUD, but a hull just
// inside the frame still counts if the open area is empty. Both producers
// (the keyboard queue above, the pad cycle in _deviceSelect) are stamped; a pad flick (coneDeg)
// is a directional pick and needs no picture. No projector (a bare test host) leaves the edge
// unstamped, and the sim then counts every hostile as seen.
function stampSeenHostiles(host, state, edges) {
  if (!edges || !edges.length) return;
  let seen;
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i];
    if (!edge || edge.kind !== 'tab' || edge.coneDeg != null || edge.seen !== undefined) continue;
    if (seen === undefined) seen = seenHostileIds(host, state, edge.selectFrame, edge);
    if (!seen) return;
    edge.seen = seen.ids;
    edge.seenGenerations = seen.gens;
  }
}

function seenHostileIds(host, state, frame = frameInsetNdcRect(), pointer = null) {
  const project = host.helpers && host.helpers.worldToScreen;
  const player = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  if (typeof project !== 'function' || !player || !player.pos) return null;
  const at = host._seenAt || (host._seenAt = { x: 0, y: 0, z: 0 });
  const shot = host._seenShot || (host._seenShot = {});
  const { width, height } = rawViewportSize();
  const ids = [];
  const gens = [];
  const fringe = [];
  const fringeGens = [];
  const seenRows = queryLane(state, 'shipLike', host._seenShipScratch || (host._seenShipScratch = []), 'map');
  const swarm = selectableRows(state, player, pointer);
  for (const e of swarm.length ? [...seenRows, ...swarm] : seenRows) {
    if (state.entities?.get?.(e?.id) && state.entities.get(e.id) !== e) continue;
    if (!isSelectableHostile(state, player, e)) continue;
    at.x = e.pos.x; at.y = 0; at.z = e.pos.z;
    const s = project(at, shot);
    if (s?.onScreen !== true) continue;
    const x = Number.isFinite(s.ndcX) ? s.ndcX : 2 * s.x / width - 1;
    const y = Number.isFinite(s.ndcY) ? s.ndcY : 1 - 2 * s.y / height;
    const gen = occupantGenerationOf(e) ?? null;
    if (x < frame.left || x > frame.right || y < frame.bottom || y > frame.top) {
      fringe.push(e.id);
      fringeGens.push(gen);
    } else {
      ids.push(e.id);
      gens.push(gen);
    }
  }
  return ids.length ? { ids, gens } : { ids: fringe, gens: fringeGens };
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
  host._tkPadThrow = null;
  host._tkDevFirePrev = false;
  host._tkDevice = null;
  host._tkTouchEnd = null;
}

// A mouse edge that carries the world point under the pointer re-seats the lane cursor first, so the
// telekinesis box corners are where the pointer was at the press and the release.
function seatCursorWorld(host, d) {
  const c = d && d.cursorWorld;
  if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.z)) return;
  seatPointerWorld(host, d, c);
}

export function domMouseDownEvent(host, d = {}) {
  if (!host) return;
  if (d.offCanvas !== true && d.modalBlocked !== true) seatCursorWorld(host, d);
  domPointerMoveEvent(host, d);
  if (d.offCanvas === true || d.uiCommand === true || d.modalBlocked === true) {
    host._m0 = false; host._m1 = false; host._lineMouseDown = null;
    // A HUD press takes this drag away from flight. End its slow aim too,
    // since the button release will no longer have a matching press.
    if (host._tkRightHeld || host._tkLeftDown) abandonTelekinesisGesture(host);
    if (d.button === 0) host._launchMouseHold = true;
    return;
  }
  const thumb = thumbButtonCode(d.button);
  if (thumb) {
    if (!d.neutralize && !host._keys?.[thumb] && !shouldNeutralizeFlightInput(host.state, modalInputActive())) {
      applyFlightKeyEvent(host, { code: thumb, pressed: true, source: 'mouse', cursorWorld: d.cursorWorld,
        capturedAt: d.capturedAt, timeStamp: d.timeStamp });
    }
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
      if (!host._held?.(host.state, 'fire')) {
        // pointerPick ran during capture. Copy its reusable surface before the
        // next picture, without changing the original plane used by F.
        const surface = d.cursorWorld && localGunSurface(host);
        const cursorWorld = surface ? { x: surface.x, y: surface.y, z: surface.z, active: true } : d.cursorWorld;
        if (!appendFlightEdge(host, { action: 'fire', pressed: true, source: 'mouse', capturedAt: d.capturedAt,
          cursorWorld })) return;
      }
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

function cancelThumb(host, code) {
  if (!host._keys?.[code]) return;
  host._keys[code] = false;
  const action = actionForCode(host.state, code);
  if (action) discardDeviceFlightEdges(host, 'mouse', 'pointercancel', action);
  if (host._powerHolds?.[action] && !host._held?.(host.state, action)) delete host._powerHolds[action];
}

function cancelMouseGesture(host) {
  if (host._tkLeftDown || host._tkRightHeld) abandonTelekinesisGesture(host);
  if (host._m0) discardDeviceFlightEdges(host, 'mouse', 'pointercancel', 'fire');
  cancelThumb(host, 'Mouse4');
  cancelThumb(host, 'Mouse5');
  host._m0 = host._m1 = host._launchMouseHold = host._birthFenceMouse0 = false;
  host._tetherPointerOnCanvas = false;
}

export function domMouseUpEvent(host, d = {}) {
  if (!host) return;
  if (d.offCanvas !== true && d.modalBlocked !== true) seatCursorWorld(host, d);
  const thumb = thumbButtonCode(d.button);
  if (thumb) {
    if (d.modalBlocked || d.uiCommand || d.offCanvas || d.neutralize) {
      cancelThumb(host, thumb);
    } else {
      applyFlightKeyEvent(host, { code: thumb, pressed: false, source: 'mouse',
        capturedAt: d.capturedAt, timeStamp: d.timeStamp });
    }
    return;
  }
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

function heldKey(host, state, action, except) {
  const codes = host._sampleBindings?.[action] || binding(state, action);
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i];
    if (code !== except && host._keys[code]) return contextActionAllowed(state, action);
  }
  return false;
}

export const input = {
  name: 'input',
  init(ctx) {
    if (this._initialized) this.destroy();
    this._initialized = true;
    this._flightEdgeFault = null;
    this._flightActions = createFlightActionLedger();
    this._inputContext = ctx;
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this._bindInterruptControlRelease();
    this._keys = Object.create(null);
    this._ndc = { x: 0, y: 0 };
    this._laneCursorProjection = null;
    this._laneTetherPointer = null;
    this._tetherPointerOnCanvas = false;
    const { width: viewportW, height: viewportH } = rawViewportSize(0);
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
    this._viewAim = null;
    this._aimSticks = null;
    this._aimPointerX = null;
    this._pointerAimPending = false;
    this._inputActivitySeq = 0;
    this._lastInputWallMs = 0;

    this.gamepad = createGamepad(ctx);
    ctx.gamepad = this.gamepad;

    // Touch layer (P1-12): virtual dual-stick + buttons for touchscreens. Auto-detects on touch
    // devices; the overlay is built lazily. Merged below alongside gamepad so gameplay is unchanged.
    this.touch = ctx.createTouch ? ctx.createTouch(ctx) : createLaneTouchReducer();
    ctx.touch = this.touch;
    this.touch.autoDetect();

    this._disposeCapture = bindFlightInput({
      state: this.state, bus: this.bus,
      emit: descriptor => this.ingestLaneDomEvent(descriptor),
      sampleAim: () => capturePointerWorldForHost(this, this._screen.x, this._screen.y) || { active: false },
      captureWorld: (clientX, clientY, over) => capturePointerWorldForHost(this, clientX, clientY, over),
      onResize: () => this.touch.autoDetect(),
    });
    this._domAdapterAttached = !!this._disposeCapture;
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
          copyAimHeight(hit, d);
        } else if (this._laneCursorProjection) {
          // Keep the last planar bearing on a miss, but never a stale depth lock.
          delete this._laneCursorProjection.y;
        }
        this._laneTetherPointer = d.tetherPointer?.active === true ? d.tetherPointer : null;
        break;
      case 'pointermove':
      case 'mousemove':
        domPointerMoveEvent(this, d);
        break;
      case 'tetherPointerLeave':
        this._tetherPointerOnCanvas = false;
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
        this.releaseHeldControls(d.reason || 'window-blur');
        break;
      case 'chaseStick': {
        const mode = this.state.settings?.gameplay?.chaseTrackpad;
        if (d.cancel || (mode !== 'precision' && mode !== 'scroll')
            || !isChaseFlight(this.state) || shouldNeutralizeFlightInput(this.state, modalInputActive())) {
          this._chaseStick = null;
          break;
        }
        const stick = this._chaseStick ??= {};
        stick.turn = Number.isFinite(d.turn) ? Math.max(-1, Math.min(1, d.turn)) : 0;
        stick.pitch = Number.isFinite(d.pitch) ? Math.max(-1, Math.min(1, d.pitch)) : 0;
        // A lift can arrive in the same worker batch as the twist.
        if (mode === 'precision' && (d.roll === 1 || d.roll === -1)) stick.roll = d.roll;
        break;
      }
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
          if (pending.length < SELECT_EDGE_CAP) {
            const edge = { kind: 'pick', x: d.x, z: d.z };
            if ('pickId' in d) {
              edge.pickId = d.pickId ?? null;
              edge.pickGeneration = d.pickGeneration ?? null;
            }
            pending.push(edge);
          }
          break;
        }
        // A flick on the held body is not a throw (owner ruling 2026-12-13): the Rope tap lets go
        // and the body keeps its own momentum. Right-drag telekinesis (the box above) throws.
        break;
      }
      default:
        break;
    }
  },

  destroy() {
    this._releaseInterruptControlSubs();
    this._disposeCapture?.();
    this._disposeCapture = null;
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
  },

  // The rover flies the ship during autopark, but a Rope press still belongs to the pilot.
  _sampleRope(dt, state, gp, masslineGrammar) {
    const inp = state.input;
    const acts = inp.actions;
    const tetherActive = !!activePlayerLine(state);
    // A press belongs to the attachment present when it was sampled: a press made on a live line
    // lets it go and never re-latches, even if the line broke before this tick.
    let localTouchSequence = 0;
    const tetherEdge = takeOldestTetherEdge(this, state);
    const keyLineHeld = tetherEdge
      ? !tetherEdge.tap && (tetherEdge.pressed || (tetherEdge.source === 'touch'
        ? input._held.call(this, state, 'tether')
        : this._heldExcept(state, 'tether', tetherEdge.code)))
      : this._held(state, 'tether');
    const localTouchPress = !tetherEdge && keyLineHeld && this.touch?.actions?.tether?.held;
    if ((tetherEdge?.pressed || localTouchPress) && this._keyLineAtPress === undefined) {
      this._keyLineAtPress = localTouchPress ? captureDisplayedLineIdentity(state) : tetherEdge.attachment;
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
    if (!keyLineHeld && this._keyLineAtPress !== undefined) this._keyLineAtPress = undefined;
    // One alias releasing must not drop a second held seat while it is still down (the edge's own
    // code is excluded above). The legacy trackpad gesture also uses this held-state seam.
    const tetherHeld = keyLineHeld;
    const gpMassline = gp && gp.isConnected() && gp.actions.massline;
    // Dock is its own button (§22 E1). A stay on the rope even while the dock prompt is up.
    const sampledPadLine = gp?.takeLaneMasslineTransition?.();
    const gamepadLineAllowed = this._gamepadLifecycleActionAllowed('massline');
    const gpMasslineHeld = !!(gamepadLineAllowed && gpMassline
      && (gp.getLaneMasslineHeld?.() ?? gpMassline.held));
    if (gpMasslineHeld && this._padLineAtPress === undefined) {
      const attachment = sampledPadLine ? sampledPadLine.tetherAttachment : this._padLineSample;
      this._padLineAtPress = attachment === undefined ? captureDisplayedLineIdentity(state) : attachment;
    }
    let releasedPadLine;
    if (!gpMasslineHeld && this._padLineAtPress !== undefined) {
      releasedPadLine = this._padLineAtPress;
      this._padLineAtPress = undefined;
    }
    const padTransitions = gp?.laneActionTransitions?.();
    let padLineSequence = 0;
    if (padTransitions && this._flightActions) {
      for (const edge of padTransitions.edges) {
        const action = edge.action === 'massline' ? 'tether' : edge.action;
        if (!SAMPLED_EDGE_ACTIONS.has(action) || (inp.autopark === true && action !== 'tether')) continue;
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
    // The grammar answers only the press (owner ruling 2026-12-13), so the Rope has no hold latch.
    const masslineHeld = tetherHeld || gpMasslineHeld;
    const masslineSource = tetherHeld ? (tetherEdge?.source || 'keyboard')
      : (gpMasslineHeld ? 'gamepad' : null);
    const masslineCommand = masslineGrammar.step(dt, {
      attached: tetherActive, held: masslineHeld, tap: tetherEdge?.tap, source: masslineSource,
    });
    if (masslineCommand.latch && (this._keyLineAtPress || this._padLineAtPress)) masslineCommand.latch = false;
    // R17: no hidden modifier. The Line always picks what the cursor is on (the old Ctrl = nearest
    // switch is gone; acquisition's own fallback still helps a near miss).
    const nearestTetherMode = false;
    acts.massline = masslineCommand;
    acts.tetherFire = masslineCommand.latch;
    acts.tetherCut = masslineCommand.cut;
    const lineSequence = tetherEdge?.actionSequence || padLineSequence || localTouchSequence;
    const actionPhase = acts.tetherFire ? 'latch' : acts.tetherCut ? 'cut' : null;
    if (lineSequence && actionPhase) this._lineActionReceipt = {
      sequence: lineSequence, tick: state.tick, phase: actionPhase, context: this.getFlightActionContext(),
    };
    inp.tetherMode = masslineCommand.latch && nearestTetherMode ? 'nearest' : null;
    if (masslineCommand.latch && !nearestTetherMode) acts.tetherPreview = tetherEdge?.tetherPreview || null;
  },

  _clearKeyboardLineGesture() {
    this._keyLineAtPress = undefined;
    this._lineMouseDown = null;
    this._padLineSample = undefined;
    this._padLineAtPress = undefined;
    this._lineKeyDownTimes = null;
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
    if (d.phase === 'notch') return this._addReelNotch(action, d.steps);
    return appendFlightEdge(this, { action, pressed: true, source: 'wheel', sector: st && st.world && st.world.currentSectorId });
  },

  /** One mouse-wheel notch turns the winch for a moment. Rolling back the other way answers at once. */
  _addReelNotch(action, steps) {
    const dir = action === 'reelIn' ? -1 : action === 'reelOut' ? 1 : 0;
    if (!dir || !(steps > 0) || this.state?.player?.tether?.active !== true) return false;
    const left = this._reelNotchS * dir > 0 ? Math.abs(this._reelNotchS) : 0;
    this._reelNotchS = dir * Math.min(REEL_NOTCH_MAX_S, left + Math.min(4, steps) * REEL_NOTCH_S);
    return true;
  },

  _spendReelNotch(state, dt) {
    const left = this._reelNotchS || 0;
    if (!left || state.player?.tether?.active !== true) { this._reelNotchS = 0; return 0; }
    this._reelNotchS = Math.sign(left) * Math.max(0, Math.abs(left) - dt);
    return Math.sign(left);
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
    // Every restore (including a quick-load into the same slot) retires the outgoing helm.
    // Do it as restore starts, never at flight entry: a fresh W during loading must survive.
    const offRestore = bus.on('save:restoring', () => {
      // Sliced dispatch can deliver this after the restore already closed; the new
      // helm owns the committed input by then, and retiring it would zero live flight.
      const saveSys = this._inputContext?.registry?.get?.('save');
      if (saveSys && saveSys._restoring !== true) return;
      releaseHullControls('restore-custody');
    });
    const offMode = bus.on('mode:changed', () => { this._combatStickPilotRun = null; });
    // The main-thread pointer leash (src/ui/pointerLeash.js) stretched past its break distance.
    const offBreak = bus.on('ui:selectBreak', () => {
      if (this._initialized && !telekinesisAiming(this)) pushSelectEdge(this, 'break');
    });
    const offPause = bus.on('sim:pause', () => {
      // A modal can open and close between fixed ticks. Retire the old edges
      // here as well as in the modal update, without inventing a line release.
      clearFlightEdges(this, 'paused');
      this._selPending.length = 0;
      // Only held steering and the gyre's no-falling-edge contract survive a
      // pause. A fire key or a power held through a menu needs a new press.
      for (const code in this._keys) {
        if (!this._keys[code]) continue;
        const action = actionForCode(this.state, code);
        if (action !== 'gyreSnare' && (!canResumeFlightHold(this.state, action) || BIRTH_CONFIRM_CODES.has(code))) {
          this._keys[code] = false;
        }
      }
      // Boost can outlive its press: a toggle latch, a stick-click latch, or a tap no step has read.
      // The modal update drops all three, but the clock is usually stopped before it can run.
      // A key still down stays in `_keys` and resumes; the recorded edge keeps it from latching again.
      this._boostTap = false;
      this._stickBoost = null;
      if (this._holdToggleLatches) this._holdToggleLatches.boost = this._holdToggleLatches.boostAgain = false;
      if (this._holdToggleEdges) {
        this._holdToggleEdges.boost = this._held(this.state, 'boost') || !!this.touch?.actions?.boost?.held;
      }
      this._boostEdgeCarried = true;
      this._edgeBuffer?.clear();
      this.gamepad?.cancelLaneTransitions?.();
      // The chart may open and close entirely between simulation ticks. A trigger
      // used for zoom is still down on return, but its flight press never began.
      this._gamepadLifecycleQuarantine = freshGamepadLifecycleQuarantine({ continuous: true });
      this._padFlick = null;
      this._cancelPowerHolds(this.state);
      this._clearKeyboardLineGesture();
      abandonTelekinesisGesture(this);
      this._m0 = this._m1 = false;
      // The pause is a context boundary that can outlive any fixed step (timeScale 0 means the
      // input tick may not run again before the screen closes). Publish the neutral command now,
      // not at the next sampled tick: a held W/LMB captured on the frame before Escape must not
      // keep reading as thrust/fire on the paused picture, and a presentation consumer that
      // samples state.input during the pause must see the menu's truth. Held steering stays in
      // `_keys` so it resumes after the screen closes (ruling 2026-11-21); commands were cleared above.
      const committed = this.state && this.state.input;
      if (committed && this.state?.restoreInProgress !== true) {
        committed.moveX = 0;
        committed.moveZ = 0;
        committed.turnIntent = 0;
        delete committed.pitchIntent;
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
    if (typeof offRestore === 'function') offs.push(offRestore);
    if (typeof offMode === 'function') offs.push(offMode);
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
    this._chaseStick = null;
    this._reelNotchS = 0;
    this._boostTap = false;
    const keys = this._keys;
    this._edgeBuffer?.clear();
    if (_reason === 'input-context-changed' || _reason === 'restore-custody' || _reason === 'graphics-context-lost'
        || _reason === 'graphics-context-restored' || _reason === 'input-overflow' || _reason === 'new-game') {
      clearFlightEdges(this, _reason);
    } else dropUnreleasedHeldEdges(this, keys, _reason);
    this.gamepad?.cancelLaneTransitions?.();
    discardDeviceFlightEdges(this, 'mouse', _reason);
    discardSampledTouchPresses(this);
    // Match dropUnreleasedHeldEdges for selection: keep completed taps even
    // when a second press of the same key was interrupted before this tick.
    if (keys?.Tab) {
      const i = this._selPending.findLastIndex(edge => edge.kind === 'tab' || edge.kind === 'shiftTab');
      if (i >= 0) this._selPending.splice(i, 1);
    }
    if (keys?.Backspace) {
      const i = this._selPending.findLastIndex(edge => edge.kind === 'clear');
      if (i >= 0) this._selPending.splice(i, 1);
    }
    // Remember held fire before clearing the outgoing keys. Blur still allows repeat rearming.
    if (_reason === 'new-game' || _reason === 'input-context-changed' || _reason === 'restore-custody') {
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
    // Every touch device (the phone deck, its worker-lane reducer) owns its own clear: axes, held and
    // pulsed buttons, pending activity, and the deck's contacts and wheel.
    this.touch?._clearTouchState?.();
    // A power grip is a flight context: focus loss or a hidden page cancels it without firing.
    this._cancelPowerHolds(this.state);
    if (this._swallowedFlightKeys) this._swallowedFlightKeys = Object.create(null);
    if (keys) {
      for (const code in keys) {
        // Restore custody: continuous holds (thrust/boost/brake/steering) survive Continue
        // exactly; the capture lane only reports changes, so clearing them here would strand a
        // still-held key until its next physical re-press. Guns do not: the world behind the
        // loading screen is a new one, and the first shot in it takes a fresh press. The rope key
        // keeps its retire: its grammar re-derives the hold on the first tick.
        if (_reason === 'restore-custody' && !isBirthFencedCode(this.state, code)
          && canResumeFlightHold(this.state, actionForCode(this.state, code))) continue;
        keys[code] = false;
      }
    }
    this._clearKeyboardLineGesture();
    abandonTelekinesisGesture(this);
    // A completed throw or Tab may survive blur on this hull. No part of that
    // batch belongs to the next pilot, even if the room reuses its entity IDs.
    const newWorld = _reason === 'new-game' || _reason === 'restore-custody';
    if (newWorld || _reason === 'player-death' || _reason === 'player-respawn') {
      this._selPending.length = 0;
      this._tkPending.length = 0;
      if (newWorld) this._laneCursorProjection = null;
    }
    this._m0 = false;
    this._launchMouseHold = false;
    this._m1 = false;
    this._wheelLatches = Object.create(null);
    this._viewAim = null;
    if (this._screen) this._screen.active = false;
    this._tetherPointerOnCanvas = false;
    this._laneTetherPointer = null;
    const committedInput = this.state && this.state.input;
    if (committedInput && committedInput.pointerScreen) {
      committedInput.pointerScreen.active = false;
    }
    // Mid-restore the committed input already belongs to the incoming world (the
    // restore replaces the input slice wholesale); zeroing it would erase the first
    // post-load tick the restored slice just sampled.
    if (committedInput && this.state?.restoreInProgress !== true) {
      committedInput.moveX = 0;
      committedInput.moveZ = 0;
      committedInput.turnIntent = 0;
      delete committedInput.pitchIntent;
      // Break-roll fields are present only while live (like viewAimHeld): clearing drops them.
      delete committedInput.breakStickX;
      delete committedInput.breakLeft;
      delete committedInput.breakRight;
      committedInput.fire = false;
      if (committedInput.viewAimHeld) delete committedInput.viewAimHeld;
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
    this._stickBoost = null;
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
  _resolvePowerFire(state, gp, acts, edge) {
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
      const keyboardPress = edge(power);
      const padPress = this._padEdge(gp, power);
      const press = keyboardPress || padPress;
      const keyHeld = this._held(state, power);
      const padHeld = this._padHeld(gp, power);
      const held = keyHeld || padHeld;
      // Publish one sample for preview and firing. A transition gets a fresh
      // row so readers of the previous sample never see its values change.
      const prev = acts[power];
      if (prev?.held !== held || prev.pressed !== press) acts[power] = { held, pressed: press };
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
      const keyPress = press && !padPress;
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
    return !!(gp && gp.isConnected() && gp.actions[action]?.pressed
      && this._gamepadLifecycleActionAllowed(action) && contextActionAllowed(this.state, action));
  },

  /** Quarantine-gated pad action hold — same seam for level verbs (siteBeam). */
  _padHeld(gp, action) {
    return !!(gp && gp.isConnected() && gp.actions[action]?.held
      && this._gamepadLifecycleActionAllowed(action) && contextActionAllowed(this.state, action));
  },

  /** Tap to roll, hold to slide. Past the tap, the side jets take the turn keys (or the stick) and
   *  the nose stays where it points, so a pilot can circle a target with the gun on it. */
  _slideHeld(state, gp) {
    if (!this._held(state, 'breakRoll') && !this._padHeld(gp, 'breakRoll')) {
      this._slideSince = null;
      return false;
    }
    const now = state.simTime || 0;
    if (this._slideSince == null || this._slideSince > now) this._slideSince = now;
    return now - this._slideSince >= SLIDE_HOLD_S;
  },

  /** One press is one roll. The side is the turn key held (on a pad, the way the move stick is
   *  pushed), otherwise away from the sight; a sight dead ahead rolls left. Flight rolls on the
   *  rising edge of breakLeft / breakRight, so a press sets one of them for exactly this tick. */
  _sampleRoll(state, inp, p, keyPress, { padPress, stickX, left, right }) {
    let roll = 0;
    if (keyPress || padPress) {
      roll = keyPress
        ? (this._held(state, 'yawRight') ? 1 : 0) - (this._held(state, 'yawLeft') ? 1 : 0)
        : Math.abs(stickX) >= ROLL_STICK_SIDE ? Math.sign(stickX) : 0;
      if (!roll) roll = Math.sin((inp.aimAngle || 0) - (p?.rot || 0)) < -ROLL_AHEAD_SINE ? 1 : -1;
    }
    if (roll < 0 || (!roll && left)) inp.breakLeft = true; else delete inp.breakLeft;
    if (roll > 0 || (!roll && right)) inp.breakRight = true; else delete inp.breakRight;
  },

  /** Boost on the stick click latches: nobody can hold a thumbstick down and steer with it. It stays
   *  on until the stick rests at centre, the brake, or an empty tank, and every click is a press: one
   *  on a lit boost kicks again. Boost on any other pad button is an ordinary hold. */
  _padStickBoost(dt, gp, p, held, stop) {
    const latch = this._stickBoost || (this._stickBoost = { on: false, was: false, again: false, idleS: 0 });
    const clicked = held && gp.modifierHeld?.('l3') === true;
    const press = clicked && !latch.was;
    latch.was = clicked;
    if (press) {
      latch.again = latch.on;
      latch.on = true;
      latch.idleS = 0;
      if (latch.again && !stop) return false; // up for one step, so flight sees a new press
    }
    const fresh = press || latch.again;
    latch.again = false;
    if (!latch.on) return held && !clicked;
    const boost = p?.boost;
    const spent = !fresh && !!boost && boost.max > 0 && (boost._boostArmed === false
      || (p.data?.derived?.signature?.lockThrust === true && !(boost._burnT > 0) && boost._burnCdT > 0));
    const pushed = !!gp?.isConnected() && (!!gp.axes.leftX || !!gp.axes.leftY);
    latch.idleS = pushed || clicked ? 0 : latch.idleS + dt;
    if (stop || spent || !gp?.isConnected() || latch.idleS > STICK_BOOST_CENTRE_S) latch.on = false;
    return latch.on;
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
      // schedules the solo release, so releasing LB after the lock never opens a box.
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
   * Pad (LB) and touch (the Telekinesis key): one press opens a single 160 WU box at the aim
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
      this._tkPadThrow = this._tkDevice === 'gamepad' ? { x: p.pos.x, z: p.pos.z, dx: null, dz: null } : null;
    }
    if (!this._tkDevLeft) return;
    const touchDrag = this._tkDevice === 'touch';
    if (touchDrag && tpFire && !lifted) return;
    // The system throws along release minus press. A pad measures both from the ship at RT down, and a
    // resting right stick keeps its last direction, so flying with RT held is never a drag.
    const pad = touchDrag ? null : this._tkPadThrow;
    let dx, dz;
    if (pad && pad.dx != null && inp.aimFromIdleStick) {
      dx = pad.dx; dz = pad.dz;
    } else {
      // Touch axes are already projected by the deck. A steering finger
      // cannot redirect the release during a later sample.
      dx = touchDrag && lifted ? end.rightX : aim.x - p.pos.x;
      dz = touchDrag && lifted ? -end.rightY : aim.z - p.pos.z;
      const len = Math.hypot(dx, dz);
      if (len > 1e-6) { dx /= len; dz /= len; } else { dx = Math.cos(p.rot || 0); dz = Math.sin(p.rot || 0); }
      if (pad) { pad.dx = dx; pad.dz = dz; }
    }
    if (!touchDrag && gpFire) return;
    this._tkDevLeft = false;
    this._tkDevice = null;
    this._tkPadThrow = null;
    const from = pad || p.pos;
    edges.push({ kind: 'left', pressed: false,
      x: from.x + dx * TELEKINESIS_DEVICE_THROW_WU, z: from.z + dz * TELEKINESIS_DEVICE_THROW_WU });
  },

  _updateCountermeasureHold(held, inp, press = false) {
    if (press || (held && !this._cmHeld)) inp.deployCountermeasure = true;
    this._cmHeld = !!held;
  },

  // Keep the raw keyboard path separate from touch's merged hold wrappers.
  _held(state, action) { return heldKey(this, state, action); },
  _heldExcept(state, action, exceptCode) { return heldKey(this, state, action, exceptCode); },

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
          appendFlightEdge(this, { code: press.code || '', pressed: true, action: press.action, buffered: true,
            cursorWorld: press.cursorWorld, attachment: press.attachment, tetherPreview: press.tetherPreview });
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
    const uiCapturesPad = uiOwnsFlightPad(state, this._inputContext) || (sampledGamepad?._laneFrame?.captureMode === true
      && !shouldNeutralizeFlightInput(state, modalInputActive()));
    if (sampledGamepad) {
      if (sampledGamepad.tick(dt, state, this) === false) {
        faultFlightActions(this, 'Gamepad action capacity exceeded');
        throw this._flightEdgeFault;
      }
      if (sampledGamepad._laneFrame) state.input.gamepadHaptics = sampledGamepad.haptics;
      if (uiCapturesPad) {
        const quarantine = this._gamepadLifecycleQuarantine || (this._gamepadLifecycleQuarantine = freshGamepadLifecycleQuarantine());
        for (const action of GAMEPAD_LIFECYCLE_QUARANTINE_ACTIONS) quarantine[action] = true;
      } else this._refreshGamepadLifecycleQuarantine(sampledGamepad);
    }
    const gp = uiCapturesPad ? null : sampledGamepad;
    const tp = this.touch;
    if (tp) tp.tick(dt, state, this);
    this._sampleBindings = flightBindingTable(state);
    try {
      return this._sampleControls(dt, state, gp, tp, sampledGamepad, combatStickPilotRun, combatStickPilotWave);
    } finally {
      this._sampleBindings = null;
    }
  },

  _sampleControls(dt, state, gp, tp, sampledGamepad, combatStickPilotRun, combatStickPilotWave) {
    const inp = state.input;
    // Transient, input-owned provenance for consumers that need to distinguish deliberate
    // precision aim from continuously derived/stale aimWorld coordinates. Stamp every tick so
    // neutral input and modal/non-flight early returns cannot retain authority.
    inp.aimIntentActive = false;
    if (inp.viewAimHeld) delete inp.viewAimHeld;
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
      chargeThrowHoldTicks: 0, dropBombHoldTicks: 0,
    });
    acts.tetherPreview = null;
    acts.pullAimX = acts.pullAimZ = acts.pinAimX = acts.pinAimZ = acts.bombAimX = acts.bombAimZ = null;
    acts.pullAimY = acts.pinAimY = acts.bombAimY = null;
    const masslineGrammar = this._masslineGrammar || (this._masslineGrammar = createMasslineInputGrammar());
    const flightInputNeutralized = shouldNeutralizeFlightInput(state, modalInputActive());
    if (flightInputNeutralized) {
      this._chaseStick = null;
      this._viewAim = null;
      // Keep ordinary pad holds fenced for the whole non-flight interval. This covers direct
      // mode/modal transitions as well as the presentation runner's blur release, and leaves the
      // raw gamepad actions/axes untouched for UI ownership and reconnect detection.
      this._quarantineContinuousGamepadControls();
      const autopark = inp.autopark === true && state.mode === 'flight'
        && !state.ui?.screenStack?.length && !modalInputActive() && !state.render?.contextRecovery?.simPaused;
      if (!autopark) sampledGamepad?.cancelLaneTransitions?.();
      this._screen.active = false;
      if (inp.pointerScreen) inp.pointerScreen.active = false;
      // No flight input while docked/modal: zero thrust/turn/fire but keep aim so the reticle rests.
      inp.moveX = 0; inp.moveZ = 0; inp.turnIntent = 0;
      delete inp.pitchIntent;
      acts.directionalStick = false;
      delete inp.breakStickX; delete inp.breakLeft; delete inp.breakRight;
      inp.fire = false; inp.boost = false; inp.brake = false; inp.backing = 0; inp.flyHeading = null; inp.fireGroup = null;
      acts.brake = false; acts.cruise = false;
      this._reelNotchS = 0;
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
      acts.chargeThrowHoldTicks = 0; acts.dropBombHoldTicks = 0;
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
      acts.gyreSnare = !autopark && gyreHeldThroughModal;
      const masslineHeldThroughModal = this._held(state, 'tether')
        || !!(gp && gp.isConnected() && gp.actions.massline && gp.actions.massline.held);
      // Selection edges publish before neutralization; keep Tab/Shift-Tab out of modals, screens,
      // docked menus and autopark so overlays never cycle flight targets behind the player's back.
      if (Array.isArray(inp.selectEdges)) inp.selectEdges.length = 0;
      if (Array.isArray(this._selPending)) this._selPending.length = 0;
      if (autopark) {
        // Only the Rope can act under the autopark veil.
        inp.telekinesisEdges.length = 0;
        this._sampleRope(dt, state, gp, masslineGrammar);
      } else {
        acts.massline = masslineGrammar.reset(masslineHeldThroughModal);
        acts.tetherFire = false;
        acts.tetherCut = false;
        inp.tetherMode = null;
        this._clearKeyboardLineGesture();
      }
      discardCombatStick(this);
      abandonTelekinesisGesture(this);
      this._m0 = false; this._m1 = false;
      this._edgePrev = this._edgePrev || {};
      // A tap sampled in the same gap the screen opened must not wait in the queue and fire
      // on the way out. A key that stays down is already held, so it is not a new press later.
      clearFlightEdges(this, 'flight-unavailable', autopark);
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
      this._stickBoost = null;
      this._boostTap = false;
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
        htEdges.brake = this._held(state, 'brake') || (!isChaseFlight(state) && this._held(state, 'reverse'))
          || padHeld('brake') || tpHeld('brake');
        htEdges.gyreSnare = gyreHeldThroughModal;
        htEdges.massline = masslineHeldThroughModal;
        htEdges.reelIn = this._held(state, 'reelIn') || padHeld('reelIn');
        htEdges.reelOut = this._held(state, 'reelOut') || padHeld('reelOut');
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
    const chase = isChaseFlight(state);
    if (this._chaseStick && (!chase || state.player?.alive === false
        || !['precision', 'scroll'].includes(state.settings?.gameplay?.chaseTrackpad))) this._chaseStick = null;
    const stick = this._chaseStick;
    const pilot = chase || scheme === 'pilot';
    const up = this._held(state, 'forward');
    const down = this._held(state, 'reverse');
    const kbdBrakeHeld = this._held(state, 'brake');
    const boostTap = this._boostTap === true;
    const kbdBoostHeld = this._held(state, 'boost') || (boostTap && contextActionAllowed(state, 'boost'));
    this._boostTap = false;
    let kbdTurn = 0;
    let kbdMoveX = 0;
    let kbdLineOrbit = 0;
    let kbdDirectional = false;
    let pilotProjection = null;
    if (pilot) {
      // PILOT: A/D always yaws the nose, whether coasting, thrusting, or braking, until the roll
      // key is held (the slide below). W+A/D alone must not strafe — that parked the hull off its
      // trail for as long as the key was held.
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
      kbdDirectional = !!(up || down || pilotProjectionInput.yawLeft || pilotProjectionInput.yawRight
        || pilotProjectionInput.strafeLeft || pilotProjectionInput.strafeRight);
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
      kbdDirectional = !!(up || down || left || right || strafeLeft || strafeRight);
    }
    const sliding = this._slideHeld(state, gp);
    if (sliding) {
      kbdMoveX = Math.sign(kbdMoveX || kbdTurn);
      kbdTurn = 0;
      kbdLineOrbit = 0;
    }
    let kbdMoveZ = pilotProjection
      ? pilotProjection.moveZ
      : (up ? 1 : 0) - (down ? 1 : 0);
    let kbdBoost = pilotProjection ? pilotProjection.boost : kbdBoostHeld;
    const fireEdge = takeSampledEdge(this, state, 'fire');
    const kbdFire = fireEdge && fireEdge.source !== 'touch'
      ? fireEdge.pressed : (this._m0 || this._held(state, 'fire'));

    // --- gamepad merge (drive: left stick = yaw/throttle; twinstick: left = world-frame
    //     drive vector; right stick = aim, RT/LT/L3 fire/Rope/boost) ---
    const p = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    const padCfg = (state.settings && state.settings.controls && state.settings.controls.gamepad) || {};
    const screenDrive = !chase && padCfg.scheme !== 'drive';
    const linkedAim = padCfg.scheme === 'twinstick';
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
    // THE ROLL (FND-PLAY-BREAK-ROLL): the move stick's RAW sideways travel — the double-flick
    // gesture's axis. Hull-frame moveX (below) shrinks a flick at an angle to the hull, and the
    // aim-derived turnIntent must never read as a flick, so the gesture gets its own clean axis.
    let gpBreakStickX = 0;
    let gpBreakLeft = false;
    let gpBreakRight = false;
    if (gp && gp.isConnected()) {
      const leftStickAllowed = this._gamepadLifecycleActionAllowed('leftStick');
      const rightStickAllowed = this._gamepadLifecycleActionAllowed('rightStick');
      gpBreakLeft = this._gamepadLifecycleActionAllowed('breakLeft')
        && contextActionAllowed(state, 'breakLeft')
        && gp.actions.breakLeft && gp.actions.breakLeft.held;
      gpBreakRight = this._gamepadLifecycleActionAllowed('breakRight')
        && contextActionAllowed(state, 'breakRight')
        && gp.actions.breakRight && gp.actions.breakRight.held;
      if (leftStickAllowed && screenDrive && p && p.pos) {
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
        // Face the drive direction. The hull-frame components already include
        // the displayed camera rotation, so the sight never enters this turn.
        if (!linkedAim && (gpMoveX || gpMoveZ)) gpTurn = stickTurn(Math.atan2(gpMoveX, gpMoveZ));
        // Break gesture axis: the stick points on screen, so "sideways" means across the HULL.
        // A full flick within 60 degrees of abeam reads at full raw travel on the hull's side
        // (a 45-degree flick still crosses 0.9); a flick along the nose never reads.
        const worldMag = Math.hypot(wx, wz);
        const across = worldMag > 1e-6 ? gpMoveX / worldMag : 0;
        gpBreakStickX = Math.abs(across) >= 0.5
          ? Math.sign(across) * Math.min(1, Math.hypot(gp.axes.leftX || 0, gp.axes.leftY || 0))
          : 0;
      } else if (leftStickAllowed) {
        gpBreakStickX = gp.axes.leftX || 0;
        gpTurn = shapePadAxis(gp.axes.leftX, padCurve, padSensFly);
        gpMoveZ = shapePadAxis(-gp.axes.leftY, padCurve, padSensFly); // stick up = forward
        if (sliding) gpMoveX = gpTurn;
      }
      if (sliding) gpTurn = 0;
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
    let tpBreakStickX = 0;
    const touchActive = !!(tp && tp.isConnected());
    if (touchActive) {
      tpTurn = tp.axes.leftX;
      tpBreakStickX = tp.axes.leftX || 0;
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
    const kbdDrive = !!(saucerKeys || kbdDirectional || kbdTurn || kbdMoveX || kbdMoveZ || kbdBrakeHeld || kbdBoost);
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

    // The trackpad is one helm. A held direction takes both axes until
    // release, while boost, fire and a deliberate twist remain independent.
    const trackpad = stick && !(saucerKeys || kbdDirectional || kbdTurn || kbdMoveX || kbdMoveZ
      || gpTurn || gpMoveX || gpMoveZ || tpTurn || tpMoveX || tpMoveZ) ? stick : null;
    inp.turnIntent = kbdTurn || gpTurn || tpTurn || (!sliding && trackpad?.turn) || 0;
    inp.turnIntentFromAim = false;
    // Independent's turn follows a screen direction. It isn't a request
    // to wind the line. Read the winning axes so keyboard takeover clears it.
    acts.directionalStick = screenDrive && !linkedAim && !!(gpMoveX || gpMoveZ);
    // A stick or a thumb that points where to fly: that way, in the world. Shift kicks exactly there.
    const thumb = this._movementSource === 'touch' && (tpTurn || tpMoveZ) ? tp.axes.heading : null;
    inp.flyHeading = screenDrive && (gpMoveX || gpMoveZ) ? (p?.rot || 0) + Math.atan2(gpMoveX, gpMoveZ)
      : Number.isFinite(thumb) ? thumb : null;
    inp.moveX = kbdMoveX || gpMoveX || tpMoveX || (sliding && trackpad?.turn) || 0;
    // The roll's double flick: the owning device's raw sideways travel (move stick or touch thumb),
    // never the blended turnIntent, so autopilots, assists and aim-steering cannot roll the ship.
    // The keyboard never feeds it: Space is the whole gesture there. Present only while live, so
    // an idle record never carries it.
    const breakStickX = this._movementSource === 'gamepad' ? gpBreakStickX
      : this._movementSource === 'touch' ? tpBreakStickX : 0;
    if (breakStickX) inp.breakStickX = breakStickX; else delete inp.breakStickX;
    // Twin-stick keeps the authored drive vector under the brake — LB decomposes counter-
    // velocity below rather than forcing a flat reverse, and hard stick-down is a legit
    // drive direction, not the drive scheme's brake gesture.
    if (chase) {
      // Keep stick-down out of reverse, the S brake and the travel-burn cancel path.
      inp.pitchIntent = -(kbdMoveZ || gpMoveZ || tpMoveZ) || trackpad?.pitch || 0;
      inp.moveZ = 0;
    } else {
      delete inp.pitchIntent;
      inp.moveZ = kbdMoveZ || (gpBrake && !screenDrive ? -1 : gpMoveZ) || tpMoveZ;
    }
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
    const boostToggle = toggleLive('boost');
    const padBoost = this._padStickBoost(dt, gp, p, !!gpBoost, !!gpBrake || boostToggle);
    // A key down at the pause, let go and pressed again before this first step, is a new press.
    if (this._boostEdgeCarried && boostTap) holdEdges.boost = false;
    this._boostEdgeCarried = false;
    // Every press kicks, so the one that ends a latched boost is up for one step first: flight sees a new press.
    const boostAgain = holdLatches.boostAgain === true;
    const boostDown = !!(kbdBoost || (boostToggle ? gpBoost : padBoost) || tpBoost);
    holdLatches.boostAgain = boostToggle && boostDown && !holdEdges.boost && holdLatches.boost === true;
    const boostHeld = (applyHoldToggle(holdLatches, holdEdges, 'boost', boostDown, boostToggle) || boostAgain)
      && !holdLatches.boostAgain;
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
    // breaks the travel latch); once it is nearly stopped, S backs up.
    // Flight sees S and X both as the brake. `backing` is how hard S or stick-down is held, so Shift can tell them apart.
    inp.backing = !inp.brake && inp.moveZ < -0.1 ? -inp.moveZ : 0;
    if (inp.backing && p && p.vel) {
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
    if (chase || inp.autoFire || Object.prototype.hasOwnProperty.call(inp, 'manualFlightInput')) {
      inp.manualFlightInput = !!(inp.brake || kbdTurn || kbdMoveX || kbdMoveZ
        || gpTurn || gpMoveZ || gpMoveX || tpTurn || tpMoveX || tpMoveZ || stick?.turn || stick?.pitch || stick?.roll);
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
    if (!pointerAim || !this._screen.active) this._viewAim = null;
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
      const ay = shapedAim.y;
      // The mobile bridge already raycast its drag through the displayed camera.
      const world = !aimIsPad && tp?.mobile?.frame?.axes ? null
        : stickWorldDirection(this, state, p, shapedAim);
      const worldX = world ? world.x : ax, worldZ = world ? world.z : ay;
      const angle = Math.atan2(worldZ, worldX);
      // CONTROLLER-1: the reticle rides the stick, not a fixed peg — a half push drops the
      // crosshair close for dockside work, a full throw reaches out for a firing lead.
      const aimMag = Math.min(1, Math.hypot(ax, ay));
      const dist = PAD_AIM_MIN_DIST + (PAD_AIM_MAX_DIST - PAD_AIM_MIN_DIST) * aimMag;
      const previousStickAimAngle = Number.isFinite(this._aimAssistPrevAngle) ? this._aimAssistPrevAngle : null;
      inp.aimAngle = angle;
      aimWorld.x = p.pos.x + Math.cos(angle) * dist;
      aimWorld.z = p.pos.z + Math.sin(angle) * dist;
      delete aimWorld.y;
      if (aimIsPad) inp.tetherPointer = { x: aimWorld.x, z: aimWorld.z, active: true };
      inp.mouseNdc.x = ax;
      inp.mouseNdc.y = ay;
      // CONTROLLER-1 soft aim assist: one combat owner shapes the stick/touch
      // reticle toward the intercept point. It is magnetism, never a lock.
      if ((aimIsPad || tpAimActive)
        && (!aimIsPad || (screenDrive && padCfg.stickAimAssist !== false))) {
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
      // Free aim follows the drawn cursor. Only relative combat-stick motion has speed and inversion.
      const keepBearing = !pointerAim && this._aimSource && Number.isFinite(inp.aimAngle);
      // A newer cursor projection can arrive in the same worker batch as a press.
      // Only that first shot uses the press point. Held fire follows subsequent pictures.
      const pressedAt = fireEdge?.pressed && !inp.autoFire ? fireEdge.cursorWorld : null;
      const pressedWorldActive = !!(pressedAt && pressedAt.active !== false
        && Number.isFinite(pressedAt.x) && Number.isFinite(pressedAt.z));
      const fresh = pressedWorldActive ? pressedAt : (keepBearing ? aimWorld : projectMouseAim(this));
      const hit = pointerAim ? mouseAimDuringViewChange(this, state, p, fresh, fireEdge?.pressed
        || acts.tetherFire || !!inp.telekinesisEdges?.length) : fresh;
      const aimNdc = keepBearing ? inp.mouseNdc : this._ndc;
      const w = hit && Number.isFinite(hit.x) && Number.isFinite(hit.z) ? hit : { x: 0, z: 0 };
      aimWorld.x = w.x; aimWorld.z = w.z;
      copyAimHeight(aimWorld, w);
      if (p && p.pos) inp.aimAngle = Math.atan2(w.z - p.pos.z, w.x - p.pos.x);
      inp.mouseNdc.x = aimNdc.x; inp.mouseNdc.y = aimNdc.y;
      const pointerScreen = inp.pointerScreen || (inp.pointerScreen = { x: 0, y: 0, active: false });
      pointerScreen.x = this._screen.x;
      pointerScreen.y = this._screen.y;
      pointerScreen.active = this._screen.active;
      inp.aimIntentActive = (pointerAim && pointerScreen.active === true) || pressedWorldActive;
      if (pointerAim || (!touchActive && !gp?.isConnected())) {
        inp.tetherPointer = sampleMouseTetherPointer(this, state);
      }
      if (inp.autoFire && !keepBearing) publishAutoTargetStick(this, inp);
      else writeAutoTargetVector(inp);
    }
    this._deviceTelekinesis(state, gp, tp, p, inp, !!gpFire, !!tpFire);
    if (this._tkDevice) inp.fire = false;
    else if (inp.telekinesisEdges?.length) {
      // A fresh mouse press after a cancel or refused box still reaches the guns
      // this step. A held trigger or a throw release cannot manufacture a shot.
      inp.fire = fireEdge?.source === 'mouse' && fireEdge.pressed === true
        && !telekinesisAimingOrOpening(this, inp.telekinesisEdges);
    }
    inp.fireGroup = mineHeld ? 2 : (inp.fire ? 1 : null);
    // After the stick-aim block: the pad flick reads this tick's aimAngle, and the cycle edges
    // read the freshly aimed (assist-shaped) aimWorld. Nothing above reads selectEdges.
    this._deviceSelect(gp, inp, p);
    stampSeenHostiles(this, state, inp.selectEdges);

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
      const sample = takeSampledEdge(this, state, action);
      const sampled = sample?.pressed === true;
      // Keep simultaneous casts independent of each other and of continuous gun aim.
      if (sampled && sample.cursorWorld && !powerUsesReleasePreview(state, action)) {
        acts[`${action}AimX`] = sample.cursorWorld.x;
        if (Number.isFinite(sample.cursorWorld.y)) acts[`${action}AimY`] = sample.cursorWorld.y;
        acts[`${action}AimZ`] = sample.cursorWorld.z;
      }
      // Worker touch tap edges were captured at descriptor ingest. Keep their final
      // raw hold truthful without deriving another press (or replaying one after blur).
      const held = SAMPLED_TOUCH_PRESS_ACTIONS.has(action) && typeof tp?.applyLaneFrame === 'function'
        ? input._held.call(this, state, action) : this._held(state, action);
      const was = !!edges[action];
      edges[action] = held;
      // One press per update. A second press sampled in the same gap stays queued.
      return sampled || (held && !was);
    };
    this._sampleRoll(state, inp, p, edge('breakRoll'), {
      padPress: this._padEdge(gp, 'breakRoll'), stickX: gpBreakStickX,
      left: !!gpBreakLeft || stick?.roll === -1, right: !!gpBreakRight || stick?.roll === 1,
    });
    if (stick) stick.roll = 0;
    this._sampleRope(dt, state, gp, masslineGrammar);
    const reelInHeld = applyHoldToggle(holdLatches, holdEdges, 'reelIn',
      this._held(state, 'reelIn') || this._padHeld(gp, 'reelIn'), toggleLive('reelIn')) || wheelOn('reelIn');
    const reelOutHeld = applyHoldToggle(holdLatches, holdEdges, 'reelOut',
      this._held(state, 'reelOut') || this._padHeld(gp, 'reelOut'), toggleLive('reelOut')) || wheelOn('reelOut');
    // The Line key never reels: the dedicated reel keys (and the wheel) do.
    const wheelNotch = this._spendReelNotch(state, dt);
    const dedicatedLineLength = (reelOutHeld ? 1 : 0) - (reelInHeld ? 1 : 0) || wheelNotch;
    // Pull, Pin and Bomb may hold for an aimed release. Shove and Rig act on press.
    const fire = this._resolvePowerFire(state, gp, acts, edge);
    const hour = state.onboarding?.hour;
    if (hour && hour.beat !== 'beyond') {
      fire.pin = fire.pull = fire.bomb = fire.rig = false;
      if (hour.meals < 2) fire.shove = false;
    }
    // R17: the second press of 4 blows what the first press threw. Read at the moment the power
    // fires, from the same armed count the Bomb tile shows ("Detonate — press again").
    const bombDetonates = fire.bomb && armedOrdnanceCounts(state).total > 0;
    const bombThrowsCharge = fire.bomb && !bombDetonates && bombUsesCharge(state);
    acts.chargeThrow = bombThrowsCharge;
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
    acts.throwArm = false; // the Rope never arms a throw (owner ruling 2026-12-13); kept for the command shape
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
    // Positive reelDelta lengthens the authoritative line.
    acts.reelDelta = dedicatedLineLength;
    // The Massline key adds reel/orbit intent; it does not replace the flight controls. The same
    // forward/turn chord remains ordinary thrust and yaw, which lets the orbit detector observe
    // what the pilot is actually doing instead of manufacturing a second control mode.
    acts.brake = inp.brake;
    // Travel reads the same ordinary flight intent after the Massline adds its independent verbs.
    stepTravelLatch(this, state, inp, dt);

    // Both screen-relative schemes brake against velocity. Only Linked lets the sight steer.
    if (screenDrive && p && p.pos && gp && gp.isConnected()) {
      if (linkedAim && gpAimActive && Number.isFinite(inp.aimAngle)) {
        inp.turnIntent = stickTurn(wrapAngle(inp.aimAngle - (p.rot || 0)));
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
    inp.saucerViewYaw = null;
    if (isPlayerSaucer(p)) {
      Object.assign(inp, projectSaucerControls({
        viewYaw: flightViewYaw(state, p),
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

// selectedWorldSiteTarget moved to the capture leaf (src/core/inputCapture.js, re-exported
// above). initialMouseToolLane — a presentation-only read the input tick never consumed —
// moved to src/ui/pointerToolLane.js so the target panel and object-interaction chips answer
// the mouse-tool lane without evaluating this system.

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
