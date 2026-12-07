// THE frozen input ring layout (engine.input-ring-sample, seam 3 of INVARIANTS
// section 5). Everything that writes or reads the ring agrees on these constants
// and on nothing else: one packed device sample per input event batch and one
// intent frame per consumed tick. Pure module: no DOM, no THREE, no state.
//
// Versioning: the version word rides the ring header. A reader that meets a
// version it does not know must refuse the ring, never guess — an input bit
// misread is a controls scramble, the worst class of bug this game can ship.

export const INPUT_RING_LAYOUT_VERSION = 1;

// Sub-tick resolution of device sample timestamps. 1024 subticks per tick
// (60 Hz fixed clock) gives ~16 us resolution; the u32 timestamp wraps after
// ~828 days of continuous ticks, so wraparound is a non-event but consumers
// must diff with modular arithmetic anyway.
export const SUBTICKS_PER_TICK = 1024;

// ---- device verbs (the button bitfield) --------------------------------------
// Canonical bit order. The inert autopursuit verb is deliberately absent (it is
// deleted in the same change that lands the layout). Boolean verbs only:
// analog surfaces (axes, reelDelta, pointer) and integer hold depths ride their
// own fields, never a bit.
export const INPUT_VERBS = Object.freeze([
  'brake',                // 0
  'cruise',               // 1
  'tetherFire',           // 2
  'tetherCut',            // 3
  'chargeThrow',          // 4
  'chargeDetonate',       // 5
  'scanPulse',            // 6
  'deployBeacon',         // 7
  'deployShieldPylon',    // 8
  'cloakToggle',          // 9
  'throwArm',             // 10
  'throwTap',             // 11
  'travelBurn',           // 12
  'deployMassSeed',       // 13
  'deployWell',           // 14
  'deployRepulsor',       // 15
  'toggleClearingCone',   // 16
  'toggleSkimCollector',  // 17
  'gyreSnare',            // 18
  'siteBeam',             // 19
  'aimedMine',            // 20
  'contextWheel',         // 21
  'dropBomb',             // 22
  'swarmBombThrow',       // 23
  'boost',                // 24
  'fire',                 // 25
  'fireGroup',            // 26
  'autoFire',             // 27
  'aimIntentActive',      // 28
  'deployCountermeasure', // 29
  'tetherMode',           // 30
  // bit 31 reserved — sign bit stays clear so bitfield reads never go negative.
]);
export const INPUT_VERB_COUNT = INPUT_VERBS.length;
export const INPUT_VERB_BITS = Object.freeze(
  Object.fromEntries(INPUT_VERBS.map((name, bit) => [name, bit])),
);

// Hold-depth verbs: integer sim ticks beside the matching one-shot verb.
// The device sample carries press/release edges; the intent frame carries the
// cooked depth per hold verb as u8 (255 = saturated, deeper holds clamp).
export const INPUT_HOLD_VERBS = Object.freeze([
  'deployWell',
  'deployRepulsor',
  'deployMassSeed',
  'chargeThrow',
  'swarmBombThrow',
  'dropBomb',
]);
export const INPUT_HOLD_COUNT = INPUT_HOLD_VERBS.length;

// ---- device sample -----------------------------------------------------------
// One record per device input batch, written by the main lane's sampler.
// Stride in u32 words; the ring slot is exactly one stride.
export const DEVICE_SAMPLE = Object.freeze({
  SEQUENCE: 0,          // u32 monotonically increasing sample sequence number
  SUBTICK_TIME: 1,      // u32 timestamp in subticks (modular arithmetic only)
  BUTTONS: 2,           // u32 verb bitfield, currently-held level
  PRESS_EDGES: 3,       // u32 latched press edge bits since the previous sample
  RELEASE_EDGES: 4,     // u32 latched release edge bits since the previous sample
  DEVICE_ID: 5,         // u32 device id (0 keyboard/mouse, 1+ gamepad index)
  AXES_MOVE: 6,         // i16 moveX (lo) | i16 moveZ (hi), full-scale ±32767
  AXES_TURN_REEL: 7,    // i16 turnIntent (lo) | i16 reelDelta (hi)
  POINTER_X: 8,         // f32 pointer world x (viewed as u32 bits)
  POINTER_Z: 9,         // f32 pointer world z (viewed as u32 bits)
  RESERVED_A: 10,       // must be written 0
  RESERVED_B: 11,       // must be written 0
});
export const DEVICE_SAMPLE_WORDS = 12;
export const DEVICE_SAMPLE_BYTES = DEVICE_SAMPLE_WORDS * 4;

// ---- intent frame ------------------------------------------------------------
// One record per consumed tick: what the sim reads. Cooked by the worker from
// the drained device samples in sequence order.
export const INTENT_FRAME = Object.freeze({
  TICK: 0,              // u32 sim tick this frame applies to
  MOVE_X: 1,            // i16 stick x (lo) | i16 stick z (hi)
  AIM_X: 2,             // f32 aim world x (u32 bits)
  AIM_Z: 3,             // f32 aim world z (u32 bits)
  AIM_ANGLE: 4,         // i16 fixed-point radians * 4096 (lo) | u8 assist (hi-lo)
                        // hi word reserved
  VERB_LEVELS: 5,       // u32 verb bitfield held this tick
  VERB_PRESS: 6,        // u32 verb press edges latched for this tick
  VERB_RELEASE: 7,      // u32 verb release edges latched for this tick
  HOLDS_A: 8,           // u8 hold ticks x4: deployWell, deployRepulsor,
                        // deployMassSeed, chargeThrow
  HOLDS_B: 9,           // u8 hold ticks x2: swarmBombThrow, dropBomb (+2 spare)
  POINTER_X: 10,        // f32 cooked pointer world x
  POINTER_Z: 11,        // f32 cooked pointer world z
  FLAGS: 12,            // u32: bit0 pointer active, bit1 aim intent active
  RESERVED_A: 13,
  RESERVED_B: 14,
  RESERVED_C: 15,
});
export const INTENT_FRAME_WORDS = 16;
export const INTENT_FRAME_BYTES = INTENT_FRAME_WORDS * 4;

// ---- ring header -------------------------------------------------------------
export const INPUT_RING_HEADER = Object.freeze({
  VERSION: 0,           // u32 INPUT_RING_LAYOUT_VERSION
  CAPACITY: 1,          // u32 ring capacity in samples (power of two)
  HEAD: 2,              // u32 producer write cursor (monotonic, modular)
  TAIL: 3,              // u32 consumer read cursor (monotonic, modular)
  DROPPED: 4,           // u32 count of oldest non-edge samples dropped on overrun
});
export const INPUT_RING_HEADER_WORDS = 8;

export function inputVerbBit(name) {
  const bit = INPUT_VERB_BITS[name];
  return bit === undefined ? -1 : bit;
}

// Modular subtick difference: positive when b is after a, correct across one wrap.
export function subtickDiff(a, b) {
  return (b - a) | 0;
}

// ---- encode/decode -----------------------------------------------------------
// u32 view and f32 view must alias the same buffer (the ring is one
// SharedArrayBuffer; callers pass both views plus a word offset).

export function encodeDeviceSample(u32, f32, wordOffset, sample) {
  const o = wordOffset;
  u32[o + DEVICE_SAMPLE.SEQUENCE] = sample.sequence >>> 0;
  u32[o + DEVICE_SAMPLE.SUBTICK_TIME] = sample.subtickTime >>> 0;
  u32[o + DEVICE_SAMPLE.BUTTONS] = sample.buttons >>> 0;
  u32[o + DEVICE_SAMPLE.PRESS_EDGES] = sample.pressEdges >>> 0;
  u32[o + DEVICE_SAMPLE.RELEASE_EDGES] = sample.releaseEdges >>> 0;
  u32[o + DEVICE_SAMPLE.DEVICE_ID] = sample.deviceId >>> 0;
  u32[o + DEVICE_SAMPLE.AXES_MOVE] =
    ((sample.moveX & 0xffff) | ((sample.moveZ & 0xffff) << 16)) >>> 0;
  u32[o + DEVICE_SAMPLE.AXES_TURN_REEL] =
    ((sample.turnIntent & 0xffff) | ((sample.reelDelta & 0xffff) << 16)) >>> 0;
  f32[(o + DEVICE_SAMPLE.POINTER_X)] = sample.pointerX;
  f32[(o + DEVICE_SAMPLE.POINTER_Z)] = sample.pointerZ;
  u32[o + DEVICE_SAMPLE.RESERVED_A] = 0;
  u32[o + DEVICE_SAMPLE.RESERVED_B] = 0;
}

export function decodeDeviceSample(u32, f32, wordOffset, out = {}) {
  const o = wordOffset;
  out.sequence = u32[o + DEVICE_SAMPLE.SEQUENCE];
  out.subtickTime = u32[o + DEVICE_SAMPLE.SUBTICK_TIME];
  out.buttons = u32[o + DEVICE_SAMPLE.BUTTONS];
  out.pressEdges = u32[o + DEVICE_SAMPLE.PRESS_EDGES];
  out.releaseEdges = u32[o + DEVICE_SAMPLE.RELEASE_EDGES];
  out.deviceId = u32[o + DEVICE_SAMPLE.DEVICE_ID];
  const axesMove = u32[o + DEVICE_SAMPLE.AXES_MOVE];
  out.moveX = (axesMove << 16) >> 16;
  out.moveZ = (axesMove | 0) >> 16;
  const axesTurnReel = u32[o + DEVICE_SAMPLE.AXES_TURN_REEL];
  out.turnIntent = (axesTurnReel << 16) >> 16;
  out.reelDelta = (axesTurnReel | 0) >> 16;
  out.pointerX = f32[o + DEVICE_SAMPLE.POINTER_X];
  out.pointerZ = f32[o + DEVICE_SAMPLE.POINTER_Z];
  return out;
}

export function encodeIntentFrame(u32, f32, wordOffset, frame) {
  const o = wordOffset;
  u32[o + INTENT_FRAME.TICK] = frame.tick >>> 0;
  u32[o + INTENT_FRAME.MOVE_X] =
    ((frame.moveX & 0xffff) | ((frame.moveZ & 0xffff) << 16)) >>> 0;
  f32[o + INTENT_FRAME.AIM_X] = frame.aimX;
  f32[o + INTENT_FRAME.AIM_Z] = frame.aimZ;
  u32[o + INTENT_FRAME.AIM_ANGLE] =
    ((frame.aimAngleFixed & 0xffff) | (((frame.assistMode & 0xff) << 16) >>> 0)) >>> 0;
  u32[o + INTENT_FRAME.VERB_LEVELS] = frame.verbLevels >>> 0;
  u32[o + INTENT_FRAME.VERB_PRESS] = frame.verbPress >>> 0;
  u32[o + INTENT_FRAME.VERB_RELEASE] = frame.verbRelease >>> 0;
  let holdsA = 0;
  for (let i = 0; i < 4; i++) holdsA |= ((frame.holdTicks[i] & 0xff) << (i * 8)) >>> 0;
  let holdsB = 0;
  for (let i = 0; i < 2; i++) holdsB |= ((frame.holdTicks[4 + i] & 0xff) << (i * 8)) >>> 0;
  u32[o + INTENT_FRAME.HOLDS_A] = holdsA >>> 0;
  u32[o + INTENT_FRAME.HOLDS_B] = holdsB >>> 0;
  f32[o + INTENT_FRAME.POINTER_X] = frame.pointerX;
  f32[o + INTENT_FRAME.POINTER_Z] = frame.pointerZ;
  u32[o + INTENT_FRAME.FLAGS] = frame.flags >>> 0;
  u32[o + INTENT_FRAME.RESERVED_A] = 0;
  u32[o + INTENT_FRAME.RESERVED_B] = 0;
  u32[o + INTENT_FRAME.RESERVED_C] = 0;
}

export function decodeIntentFrame(u32, f32, wordOffset, out = {}) {
  const o = wordOffset;
  out.tick = u32[o + INTENT_FRAME.TICK];
  const move = u32[o + INTENT_FRAME.MOVE_X];
  out.moveX = (move << 16) >> 16;
  out.moveZ = (move | 0) >> 16;
  out.aimX = f32[o + INTENT_FRAME.AIM_X];
  out.aimZ = f32[o + INTENT_FRAME.AIM_Z];
  const aimAngle = u32[o + INTENT_FRAME.AIM_ANGLE];
  out.aimAngleFixed = (aimAngle << 16) >> 16;
  out.assistMode = (aimAngle >>> 16) & 0xff;
  out.verbLevels = u32[o + INTENT_FRAME.VERB_LEVELS];
  out.verbPress = u32[o + INTENT_FRAME.VERB_PRESS];
  out.verbRelease = u32[o + INTENT_FRAME.VERB_RELEASE];
  const holdsA = u32[o + INTENT_FRAME.HOLDS_A];
  const holdsB = u32[o + INTENT_FRAME.HOLDS_B];
  out.holdTicks = [
    holdsA & 0xff, (holdsA >>> 8) & 0xff, (holdsA >>> 16) & 0xff, (holdsA >>> 24) & 0xff,
    holdsB & 0xff, (holdsB >>> 8) & 0xff,
  ];
  out.pointerX = f32[o + INTENT_FRAME.POINTER_X];
  out.pointerZ = f32[o + INTENT_FRAME.POINTER_Z];
  out.flags = u32[o + INTENT_FRAME.FLAGS];
  return out;
}
