import { BINDINGS, missionLogPadRoute, gamepadGlyphForAction, getGamepadPromptRevision, getPromptDevice } from './bindings.js';
import { TARGET_KEY_HOSTILE, TARGET_KEY_OBJECT } from './targetKeys.js';
import { formatBindingCode, resolveActionCodes, resolveActionLabel, MOUSE_ACTION_LABELS } from '../data/inputBindingLabels.js';
import { isChaseFlight } from '../core/flight/chaseFlight.js';

function defaultPromptState(scheme) {
  return {
    settings: {
      gameplay: { controlScheme: scheme || 'pilot' },
      controls: { bindings: null },
    },
  };
}

function promptKey(state, action) {
  if (action === 'boost') {
    const codes = resolveActionCodes(state, action);
    if (codes.length && codes.every((c) => String(c).startsWith('Shift'))) return 'Shift';
  }
  return resolveActionLabel(state, action, { arrows: 'word' });
}

function firstKey(state, action) {
  const code = resolveActionCodes(state, action)[0];
  return code ? formatBindingCode(code, { arrows: 'word' }) : '';
}

function pairKeys(state, leftAction, rightAction) {
  return `${firstKey(state, leftAction)} ${firstKey(state, rightAction)}`.trim();
}

function schemeOf(state) {
  const s = state && state.settings && state.settings.gameplay && state.settings.gameplay.controlScheme;
  return (s === 'classic' || s === 'pilot') ? s : 'pilot';
}

// R17: "No prompt may ever print a blank or the word 'unbound' — an unbound verb's hint simply
// does not show." A list segment or a sentence that begins with an empty key is dropped.
function dropUnboundHints(text) {
  if (typeof text !== 'string') return text;
  // A sentence whose key resolved empty begins with whitespace. Strip those sentences before the
  // bullet split: a leading blank key must not throw away the rest of the line.
  let out = text.replace(/(^|[.:] )\s+[^.•]*\.\s?/g, '$1');
  const segs = out.split('  •  ').filter((seg) => seg.trim() && !/^\s/.test(seg) && !/\bunbound\b/i.test(seg));
  out = segs.join('  •  ').trim();
  return out;
}

function buildKbmPrompts(state, helm) {
  const built = buildKbmPromptsRaw(state, helm);
  const out = {};
  for (const [k, v] of Object.entries(built)) out[k] = dropUnboundHints(v);
  return out;
}

function buildKbmPromptsRaw(state, helm) {
  const scheme = schemeOf(state);
  const forward = promptKey(state, 'forward');
  const forwardFirst = firstKey(state, 'forward');
  const forwardSecond = formatBindingCode(resolveActionCodes(state, 'forward')[1], { arrows: 'word' });
  const reverse = promptKey(state, 'reverse');
  const brake = promptKey(state, 'brake');
  const yaw = pairKeys(state, 'yawLeft', 'yawRight');
  const strafe = pairKeys(state, 'strafeLeft', 'strafeRight');
  const fire = promptKey(state, 'fire') || MOUSE_ACTION_LABELS.fire;
  const mine = promptKey(state, 'mine') || 'G';
  const tether = promptKey(state, 'tether');
  const shove = promptKey(state, 'shove');
  const boost = promptKey(state, 'boost');
  const roll = promptKey(state, 'breakRoll');
  const autoFire = promptKey(state, 'autoFire');
  const counter = promptKey(state, 'countermeasure');
  const bomb = promptKey(state, 'bomb');
  const bombCycle = promptKey(state, 'cycleBomb');
  const seed = promptKey(state, 'pin');
  const beam = promptKey(state, 'siteBeam');
  const maps = `${BINDINGS.localmap.label} local map  •  ${BINDINGS.starmap.label} star map  •  ${BINDINGS.missionLog.label} log  •  ${BINDINGS.codex.label} codex  •  ${BINDINGS.cargo.label} cargo  •  ${BINDINGS.comms.label} comms`;
  const mapChart = `${BINDINGS.localmap.label} map  •  ${BINDINGS.starmap.label} chart`;

  const classic = {
    flight: `${helm || `${forward} thrust  •  ${brake} or ${reverse} brake  •  ${yaw} steer  •  Mouse aim`}  •  Hold ${fire} to fire  •  ${tether} Rope: tap to latch, tap again to let go  •  ${shove} shove  •  ${seed} pin  •  ${mine} select · hold to use  •  ${beam} site beam  •  ${roll} roll  •  ${boost} boost  •  ${counter} countermeasure  •  Tab cycle targets  •  ${maps}`,
    mining: `${mine} select · hold to mine  •  ${beam} site beam  •  Release to cool  •  Fly through cargo drift  •  ${tether} rope, then ${BINDINGS.drill.label} enter asteroid  •  Tab next signal`,
    combat: `Hold ${fire} to fire  •  ${tether} Rope: tap to latch, tap again to let go  •  ${shove} shove  •  Mouse aim at target  •  Tab cycle targets  •  ${counter} countermeasure  •  ${bomb} bomb, again to detonate  •  ${bombCycle} cycle bombs  •  ${autoFire} auto-target  •  ${roll} roll to dodge`,
    station: `${BINDINGS.dock.label} dock  •  Hub: arrows change tabs  •  Enter/Space act  •  ${BINDINGS.dock.label} undocks`,
    gate: `${BINDINGS.starmap.label} open Star Map  •  Select destination  •  Jump to travel between systems`,
    tutorialFlight: `Follow the GOAL arrow to the bad reading; red means brake. ${forwardSecond ? `${forwardFirst} / ${forwardSecond}` : forwardFirst} thrusts, ${yaw} steer, and the mouse aims.`,
    tutorialMine: `The Hitch is armed: ${fire} fires the Pulse Laser S. Hold ${mine} on the marked rock to mine the mass reading, then collect the drift.`,
    tutorialDock: `Follow the cyan station arrow. Press ${BINDINGS.dock.label} at the dock prompt. Bring the 47-A sample back before someone edits it out.`,
    firstFlight: `${forwardFirst} thrusts. ${yaw} steer. Mouse aims.`,
    firstCombat: `Hold ${fire} to fire. ${tether} Rope: tap to latch, tap again to let go. ${shove} shove. ${autoFire} toggles auto-target.`,
    firstStation: `Review Departure Check before ${BINDINGS.dock.label} or Escape undocks.`,
    firstGate: `Open the Star Map (${BINDINGS.starmap.label}). Plot a gate route.`,
  };

  if (scheme === 'pilot') {
    return {
      ...classic,
      flight: `${helm || `${forwardFirst} thrust  •  ${brake} or ${reverse} brake  •  ${yaw} turn  •  Mouse aim`}  •  Hold ${fire} to fire  •  ${mine} select · hold to use  •  ${autoFire} auto-target  •  Right mouse: telekinesis  •  ${tether} Rope: tap to latch, tap again to let go  •  ${shove} shove  •  ${seed} pin  •  ${roll} roll  •  ${boost} boost  •  Tab cycle targets  •  ${mapChart}`,
      combat: `${autoFire} auto-target (guns track lock)  •  Right mouse: telekinesis  •  ${tether} Rope: tap to latch, tap again to let go  •  ${shove} shove  •  Hold ${fire} to fire  •  ${bomb} bomb, again to detonate  •  ${bombCycle} cycle bombs  •  ${roll} roll to dodge`,
      tutorialFlight: `Follow the GOAL arrow; red means brake. ${forwardFirst} thrusts; ${brake} or ${reverse} brakes; ${yaw.replace(' ', '/')} turns; mouse aims; ${tether} Rope: tap to latch, tap again to let go.`,
      firstFlight: `${forwardFirst} thrusts. ${brake} or ${reverse} brakes to a stop. ${yaw} turn. Mouse aims.`,
      firstCombat: `Hold ${fire} to fire. ${tether} Rope: tap to latch, tap again to let go. ${shove} shove. ${autoFire} toggles auto-target.`,
    };
  }
  return classic;
}

function padGlyph(action) {
  return gamepadGlyphForAction(action) || '';
}

function buildPadPrompts(helm) {
  const fire = padGlyph('fire');
  const heldFire = fire && `Hold ${fire} to fire`;
  const target = padGlyph('cycleTarget');
  return Object.freeze(Object.fromEntries(Object.entries({
  flight: `${helm || 'Left stick fly  •  Right stick aim'}  •  ${heldFire}  •  ${padGlyph('mine')} mine / selected Site beam  •  ${padGlyph('breakRoll')} roll  •  ${padGlyph('boost')} boost  •  ${helm ? '' : `${padGlyph('brake')} brake  •  `}${padGlyph('shove')} shove  •  ${padGlyph('countermeasure')} countermeasure  •  ${padGlyph('massline')} Rope: tap to latch, tap again to let go  •  ${padGlyph('dock')} dock when prompted  •  ${padGlyph('cycleTarget')} target  •  LB + flick right stick lock enemy  •  LB + B release lock  •  ${padGlyph('map')} star map  •  ${missionLogPadRoute()}`,
  mining: `${padGlyph('mine')} hold to mine  •  Release to cool  •  Fly through cargo drift  •  ${padGlyph('cycleTarget')} next signal`,
  combat: `${heldFire}  •  Right stick aim at target  •  ${padGlyph('cycleTarget')} cycle targets  •  LB + flick right stick lock enemy  •  LB + B release lock  •  ${padGlyph('countermeasure')} countermeasure  •  ${padGlyph('bomb')} bomb, again to detonate  •  ${padGlyph('cycleBomb')} cycle bombs  •  ${padGlyph('breakRoll')} roll to dodge  •  ${padGlyph('pause')} pause`,
  station: `${padGlyph('dock')} dock when prompted  •  Hub: ${padGlyph('tabPrev')}/${padGlyph('tabNext')} tabs  •  D-pad/left stick focus  •  ${padGlyph('accept')} act  •  ${padGlyph('cancel')} leave once aboard`,
  gate: `${padGlyph('map')} open Star Map  •  Select destination  •  Jump to travel between systems`,
  tutorialFlight: 'Follow the GOAL arrow to the bad reading; red means brake. Left stick flies and right stick aims.',
  tutorialMine: `The Hitch is armed: ${padGlyph('fire')} fires the Pulse Laser S. Hold ${padGlyph('mine')} on the marked rock to mine the mass reading, then collect the drift.`,
  tutorialDock: `Follow the cyan station arrow. Press ${padGlyph('dock')} at the dock prompt. Bring the 47-A sample back before someone edits it out.`,
  firstFlight: 'Left stick flies. Right stick aims.',
  firstCombat: [heldFire && `${heldFire}.`, target && `${target} cycles targets.`].filter(Boolean).join(' ') || 'Right stick aims.',
  firstStation: `Review Departure Check before ${padGlyph('dock')} undocks.`,
  firstGate: `Open the Star Map with ${padGlyph('map')}. Plot a gate route.`,
  }).map(([key, line]) => [key, dropUnboundHints(line)])));
}

function buildTouchPrompts(stick, aim) {
  const flightActions = `Hold the ${aim} side to fire, drag to aim  •  Rope key: tap to rope, tap again to let go, hold and slide up to reel in  •  Boost key  •  Dock key when a station is in range  •  Pause  •  More: maps and missions`;
  const prompts = Object.freeze({
    flight: (stick === 'left' ? 'Left' : 'Right') + ' side: drag to fly  •  ' + flightActions,
    mining: `Drag the ${aim} side to aim at a rock and hold to fire  •  Fly through the cargo drift  •  Rope key ropes a rock to tow it`,
    combat: `Hold the ${aim} side to fire, drag to aim  •  Rope key: tap to rope, tap again to let go  •  Tap Bomb again to detonate  •  Flick the ${stick} side sideways twice to dodge`,
    station: 'Dock key docks near stations  •  Hub: tap tabs/actions  •  Tap Undock when ready',
    gate: 'More → Star map opens the chart  •  Select destination  •  Jump to travel between systems',
    tutorialFlight: `Follow the GOAL arrow to the bad reading; red means brake. Drag the ${stick} side to fly and the ${aim} side to aim.`,
    tutorialMine: `The Hitch is armed: Hold your thumb on the ${aim} side to shoot the Pulse Laser S at the marked rock and break out the mass reading, then collect the drift.`,
    tutorialDock: 'Follow the cyan station arrow. Tap the Dock key when the station prompt appears. Bring the 47-A sample back before someone edits it out.',
    firstFlight: `Drag the ${stick} side to fly. Drag the ${aim} side to aim.`,
    firstCombat: `Hold the ${aim} side to fire. Drag to aim.`,
    firstStation: 'Review Departure Check, then tap Undock.',
    firstGate: 'Tap More, then Star map. Plot a gate route.',
  });
  return { stick, aim, flightActions, prompts };
}
const standardTouch = buildTouchPrompts('left', 'right');
const leftyTouch = buildTouchPrompts('right', 'left');

// Active kbm scheme — uiRoot keeps this current from settings (boot + settings:changed).
let _kbmScheme = 'pilot';
let _promptState = null;

export function setPromptScheme(scheme) {
  _kbmScheme = (scheme === 'classic' || scheme === 'pilot') ? scheme : 'pilot';
}

/** Live bindings pointer so a remap re-labels every prompt without a restart. */
export function setPromptBindings(state) {
  _promptState = state || null;
}

// The kbm table reads input.js bindings — build it on first access, not at module top level:
// a systems→UI import cycle can evaluate this file while input.js is still initializing.
let _CONTROL_KBM = null;
function controlKbm() {
  if (!_CONTROL_KBM) _CONTROL_KBM = Object.freeze(buildKbmPrompts(defaultPromptState('classic')));
  return _CONTROL_KBM;
}

let padRevision = -1, padPrompts;
export const CONTROL_PROMPTS = Object.freeze({
  get kbm() { return controlKbm(); },
  get gamepad() {
    const revision = getGamepadPromptRevision();
    if (revision !== padRevision) {
      padPrompts = buildPadPrompts();
      padRevision = revision;
    }
    return padPrompts;
  },
  touch: standardTouch.prompts,
});

// Presence is not activity. The UI router already arbitrates accepted device
// gestures and pushes the live map and face-button family to bindings.js.
export const currentPromptModality = getPromptDevice;

const TOUCH_ACTION = Object.freeze({
  telekinesis: 'Telekinesis', tether: 'Rope', cycleTarget: 'Tap enemy', cycleObject: 'Tap object',
  throw: 'Drag Fire', fire: 'Fire', boost: 'Boost', brake: 'Hold stick centered',
  chart: 'Map', pause: 'Pause', dock: 'Dock',
});
const FIXED_KEY = Object.freeze({
  cycleTarget: TARGET_KEY_HOSTILE, cycleObject: TARGET_KEY_OBJECT,
  throw: 'LMB drag', pause: 'Esc',
});

function actionKey(state, action, device) {
  if (device === 'touch') return TOUCH_ACTION[action] || 'TAP';
  if (device === 'gamepad') return padGlyph(action === 'throw' ? 'fire' : action === 'chart' ? 'map' : action);
  if (action === 'chart' || action === 'dock') {
    return formatBindingCode(BINDINGS[action === 'chart' ? 'localmap' : 'dock'].code);
  }
  return FIXED_KEY[action] || resolveActionLabel(state, action, { arrows: 'word' }) || '';
}

/** The wave table writes its round lines for keys ("Tab a Lancer"); a pad or a finger picks. */
export function pickWords(text, device = getPromptDevice()) {
  if (!text || (device !== 'touch' && device !== 'gamepad')) return text;
  return String(text).replace(/\bTab to lead\b/g, 'Pick one to lead').replace(/\bTab (?=a |the |it\b)/g, 'Pick ');
}

/** Shared by the first cast lesson and the flight bar's tip and activation caption. */
export function telekinesisPrompt(state, device = getPromptDevice()) {
  if (device === 'touch') return 'Tap Telekinesis to box targets. Drag Fire and lift to throw them.';
  if (device !== 'gamepad') return 'Time almost stops. RIGHT-drag a box over what you want to throw. LEFT-drag the way it goes, and let go.';
  const box = controlPrompt('telekinesis', device, state);
  const fire = controlPrompt('fire', device, state);
  if (!box) return 'Time almost stops. Box targets, then aim and throw.';
  return `Time almost stops. Press ${box} to box targets, then ${fire ? fire + ' to throw along your aim' : 'aim and throw'}.`;
}

/**
 * Mouse cast controls.
 */
export const TELEKINESIS_STAGE_PROMPTS = Object.freeze({
  enemies: 'Right-drag around enemies',
  drawing: 'Release to grab',
  holding: 'Left-drag to aim',
  aiming: 'Release to throw',
});

// Pad and touch close the box on a single action (input._deviceTelekinesis).
export function telekinesisStagePrompt(stage, device = getPromptDevice(), state = null) {
  if (device === 'kbm') return TELEKINESIS_STAGE_PROMPTS[stage] || null;
  if (stage === 'enemies' || stage === 'drawing') return telekinesisPrompt(state, device);
  if (device === 'touch') return stage === 'aiming' ? 'Lift to throw' : 'Drag Fire to aim';
  const fire = controlPrompt('fire', device, state);
  if (!fire) return telekinesisPrompt(state, device);
  return stage === 'aiming' ? `Release ${fire} to throw` : `Hold ${fire} and aim`;
}

/**
 * The live telekinesis stage read from the sim's own record (`state.player.telekinesis`):
 * out of aim is the not-yet-used prompt; in aim with no closed box is drawing; a closed box
 * held is holding; the throw vector started is aiming. Thrown/used is the caller's retirement,
 * not a stage.
 */
export function telekinesisStage(state) {
  const tk = state && state.player ? state.player.telekinesis : null;
  if (!tk || tk.phase !== 'aim') return 'enemies';
  if (tk.vectorFrom) return 'aiming';
  return Array.isArray(tk.boxes) && tk.boxes.length ? 'holding' : 'drawing';
}

function touchLayout(state) {
  return state?.settings?.controls?.touch?.layout === 'lefty' ? leftyTouch : standardTouch;
}

// The visor has room for a brief reminder when Chase first appears.
export function chaseIntro(state, device = getPromptDevice()) {
  if (device === 'touch' || device === 'gamepad') {
    const pad = device === 'gamepad';
    const { stick, aim } = touchLayout(state);
    const turn = pad ? 'Left stick turns' : `Drag ${stick} side to turn`;
    const brake = pad ? padGlyph('brake') : 'Back';
    const target = pad ? 'Right stick aims' : `Aim on the ${aim}`;
    return [turn, 'Push to dive, pull to climb', brake && `${brake} brakes`, target].filter(Boolean).join(' · ');
  }
  const banks = ['yawLeft', 'yawRight'].map(action => firstKey(state, action)).filter(Boolean);
  const parts = banks.length ? [`${banks.join('/')} bank to turn`] : [];
  for (const [action, verb] of [['forward', 'dive'], ['reverse', 'climb'], ['brake', 'brake']]) {
    const key = firstKey(state, action);
    if (key) parts.push(`${key} ${verb}`);
  }
  return [...parts, 'Mouse aims'].join(' · ');
}

function chaseHelm(state, device, tutorial, touch) {
  const lead = tutorial ? 'GOAL arrow: red means brake. ' : '';
  if (device === 'gamepad' || device === 'touch') {
    const pad = device === 'gamepad';
    const brake = pad ? padGlyph('brake') : 'Back';
    const start = pad ? 'Move left stick' : 'Drag on the ' + touch.stick;
    return lead + `${start} to cruise. Push to dive, pull to climb.`
      + (brake ? ` Hold ${brake} to brake.` : '') + (pad ? ' Right stick aims.' : ` Aim on the ${touch.aim}.`);
  }
  const words = ['Steer to start cruising.'];
  const dive = firstKey(state, 'forward'), climb = firstKey(state, 'reverse');
  const left = firstKey(state, 'yawLeft'), right = firstKey(state, 'yawRight');
  const brake = firstKey(state, 'brake');
  if (dive) words.push(`${dive} dives.`);
  if (climb) words.push(`${climb} climbs.`);
  if (left && right) words.push(`${left}/${right} bank.`);
  if (brake) words.push(`${brake} brakes.`);
  return lead + words.join(' ') + ' Mouse aims.';
}

export function controlPrompt(key, modality = getPromptDevice(), state = null) {
  if (key === 'rope') key = 'tether';
  if (Object.hasOwn(TOUCH_ACTION, key)) {
    return actionKey(state || _promptState || defaultPromptState(_kbmScheme), key, modality);
  }
  const live = state || _promptState;
  const touch = touchLayout(live);
  if (live && (key === 'tutorialFlight' || key === 'firstFlight' || key === 'flight') && isChaseFlight(live)) {
    const helm = chaseHelm(live, modality, key === 'tutorialFlight', touch);
    if (key !== 'flight') return helm;
    if (modality === 'touch') return helm + '  •  ' + touch.flightActions;
    return modality === 'gamepad' ? buildPadPrompts(helm).flight : buildKbmPrompts(live, helm).flight;
  }
  if (modality === 'gamepad') return CONTROL_PROMPTS.gamepad[key] || CONTROL_PROMPTS.kbm[key] || '';
  if (modality === 'kbm' || !CONTROL_PROMPTS[modality]) {
    const live = state || _promptState || defaultPromptState(_kbmScheme);
    const built = buildKbmPrompts(live);
    if (built[key]) return built[key];
  }
  const prompts = modality === 'touch' ? touch.prompts : CONTROL_PROMPTS[modality] || CONTROL_PROMPTS.kbm;
  return prompts[key] || CONTROL_PROMPTS.kbm[key] || '';
}

/**
 * The one verb chip (20_THE_FIRST_HOUR rule 2): "<live key> · VERB", e.g. `F · ROPE`. The key is the
 * player's current binding for the action (rebinds, gamepad glyph or touch included), never a
 * hardcoded name. Falls back to the bare verb when no key can be named.
 */
/** The key half of verbChip, so a tracker cap and the aim chip name the same control. */
export function verbChipKey(state, action) {
  return actionKey(state || _promptState || defaultPromptState(_kbmScheme), action, getPromptDevice());
}
export function verbChip(state, action, verb) {
  const key = getPromptDevice() === 'touch' ? 'TAP' : verbChipKey(state, action);
  return key ? `${key} · ${verb}` : verb;
}
