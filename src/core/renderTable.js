// The render table: one shared, latest-wins ring of the last 8 sim ticks' body poses.
//
// TARGET.md sections 3-4 (Track A, step A1). The simulation writes every body's render row into the
// next of eight tick slots after each fixed step and publishes it under a seqlock. The main thread
// reads whatever is newest, or the two slots that bracket the moment it draws. Nobody acknowledges
// anything: the writer never waits on a reader, a slow reader just sees later ticks. That is the
// property the owner's freeze bug lacked (replies piling up behind an ACK window).
//
// This module never touches the DOM or Three.js and imports nothing; both realms load it.
//
// Layout (one SharedArrayBuffer, or a plain ArrayBuffer when not cross-origin isolated / in-page):
//   Int32 header [magic, version, capacity, slotCount=8, seq, sealedPublish, epoch, rowsOverflowed,
//                 beamDrops, tetherDrops, projectileDrops, completedSteps]
//   then slotCount slots, each Float64:
//     slot header (tick, time, exclusive ring cursor, publication, journal, lifecycle, the last
//     required durable sequence, and the exact player heartbeat),
//     `capacity` body rows of RENDER_ROW_STRIDE f64 - see RENDER_ROW. The first sixteen
//     cells are also the compact, non-shared pose transfer layout. The rest supply
//     flags, scale, vitals, engine state, team and appearance,
//     then the combat groups, written in the same seqlock window as the poses so a rope, a beam and
//       a bolt are always drawn from the same tick as the ships they connect:
//       beams       BEAM_CAPACITY x RENDER_BEAM_STRIDE        (combatBeamFrames fillCombatBeamRows)
//       tether      TETHER_CAPACITY x RENDER_TETHER_STRIDE    (combatLineFrames fillCommittedLine)
//       projectiles PROJECTILE_CAPACITY x RENDER_PROJECTILE_STRIDE (projectileDrawFrames writer)
//     Essential overflow (a partial roster, a dropped beam/tether group, or projectiles past the
//     cap) HOLDS the accepted frame: the slot is stamped invalid and never released as newest, the
//     drop is counted, and the writer's saved maxima size a private expansion candidate. A sealed
//     restore picture is exempt (it names the player first). Readers keep showing the last good
//     adjacent pair until the candidate rebuilds completely and is activated.
//   `publish`, `epoch` and `membership` extend the brief's four slot fields: publish is the slot's
//   identity (the reader caches copies by it and proves them untorn against seq), epoch keeps a
//   bracket from spanning a run reset, and membership lets readers share one id->row index between
//   ticks whose roster did not change.
//
// Seqlock: seq is even when idle and odd while a slot is being written. Publish k (1-based, mod
// 2^31) writes slot k % slotCount and leaves seq = 2k. A reader that saw seq1 (newest completed
// publish p = seq1 >>> 1) and copied slot q is untorn iff, at the recheck, the writer has not yet
// begun publish q + slotCount: ((seq2 + 1) >>> 1) - q < slotCount (mod 2^31). The writer's
// in-progress slot is therefore never bracketed, and a reader lapped by a stalled main thread
// retries a bounded number of times and then keeps its previous result (counted, never silent).
//
// The live pose roster follows journal order. An incomplete slot is never evidence
// of death. Unjournaled fixtures retain the insertion order of state.entities.
//
// A non-isolated realm uses the same writer and transfers only the populated
// part of each new slot. When credit skips ticks, the transfer fills the gaps
// in the same four-tick window the shared reader uses.

export const RENDER_TABLE_MAGIC = 0x52544232; // 'RTB2'
export const RENDER_TABLE_VERSION = 10;
export const RENDER_TABLE_SLOTS = 8;
const HISTORY_TICKS = 4;
// Doors open with a few hundred actors. The live overflow handshake grows rows
// and each combat group independently. Keep the reader's four previous ticks
// safe while the worker publishes the next group of steps.
export const RENDER_TABLE_DEFAULT_CAPACITY = 1024;
export const RENDER_ROW_STRIDE = 49;
// Combat groups. Strides equal COMBAT_DRAW_BEAM / COMBAT_DRAW_ATTACHMENT / COMBAT_DRAW_ROW STRIDE in
// runtime/combatDrawPacket.js (a test pins that); this module imports nothing so both realms load it.
export const RENDER_BEAM_STRIDE = 12;
export const RENDER_TETHER_STRIDE = 29;
export const RENDER_PROJECTILE_STRIDE = 25;
export const RENDER_BEAM_CAPACITY = 64;
export const RENDER_TETHER_CAPACITY = 2;
export const RENDER_PROJECTILE_CAPACITY = 1024;
/** Group overflow bits (slot header cell 11). */
export const RENDER_GROUP_OVERFLOW = Object.freeze({ BEAMS: 1, TETHER: 2, PROJECTILES: 4 });
/** Row field offsets (f64 index within a row). */
export const RENDER_POSE_ROW = Object.freeze({
  ID: 0, GENERATION: 1, OCCUPANT: 2, X: 3, Y: 4, Z: 5, ROT: 6, BANK: 7, PITCH: 8, VX: 9, VZ: 10, ANG: 11,
  QX: 12, QY: 13, QZ: 14, QW: 15,
});
export const RENDER_ROW = Object.freeze({
  ...RENDER_POSE_ROW, FLAGS: 16, SCALE: 17, HULL: 18, SHIELD: 19,
  THROTTLE: 20, BOOST: 21, REVERSE: 22, TEAM: 23, ARCHETYPE: 24,
  HULL_VALUE: 25, HULL_MAX: 26, SHIELD_VALUE: 27, SHIELD_MAX: 28,
  RADIUS: 29, VY: 30, BIRTH_TICK: 31, VISUAL_KEY: 32, APPEARANCE_REVISION: 33,
  VISUAL_FLAGS: 34, OWNER_ID: 35,
  CAP: 36, CAP_MAX: 37, FUEL: 38, FUEL_MAX: 39, HEAT: 40, HEAT_MAX: 41,
  MASS: 42, TTL: 43, BOOST_ENERGY: 44, BOOST_MAX: 45, BODY_MASS: 46,
  REMOTE_THROTTLE: 47, VITALS: 48,
});
// The external picture adapter uses a different row layout. Both are read by
// the same actor view, with the same identity and interpolation rules.
const ACTOR_ROW = Object.freeze({
  ...RENDER_ROW, STRIDE: RENDER_ROW_STRIDE, BIRTH_GENERATION: RENDER_ROW.OCCUPANT,
  HULL: RENDER_ROW.HULL_VALUE, SHIELD: RENDER_ROW.SHIELD_VALUE,
  FLAGS: RENDER_ROW.VISUAL_FLAGS, ANGULAR_VELOCITY: RENDER_ROW.ANG,
});
export const RENDER_PLAYER_FIELDS = Object.freeze([
  'hull', 'hullMax', 'shield', 'shieldMax', 'cap', 'capMax', 'fuel', 'fuelMax',
  'heat', 'heatMax', 'boostEnergy', 'boostMax',
]);

/**
 * Row flag bits. CLOAKED and FREE_ATTITUDE sit on the same bits as the fence snapshot flags
 * (SNAPSHOT_FLAG.CLOAKED = 1<<3, instanceLayer FREE_ATTITUDE_FLAG = 1<<5) so a later feed can pass
 * them through unchanged.
 */
export const RENDER_FLAG = Object.freeze({
  ALIVE: 1 << 0,
  DOCKED: 1 << 1,
  DYING: 1 << 2,
  CLOAKED: 1 << 3,
  SLEEPING: 1 << 4,
  FREE_ATTITUDE: 1 << 5,
  FIXED: 1 << 6, COLLIDES: 1 << 7, PLAYER: 1 << 8, NO_INTERPOLATION: 1 << 9,
  CLASSIFIED: 1 << 10, PINNED_EXACT: 1 << 11,
});

// A zero dial is meaningful, whereas an absent dial must not invent a hull
// or a shield for a prop. Each life has a presence mask for optional fields.
const PRESENT = Object.freeze({
  HULL_VALUE: 1 << 0, HULL_MAX: 1 << 1, SHIELD_VALUE: 1 << 2, SHIELD_MAX: 1 << 3,
  RADIUS: 1 << 4, TEAM: 1 << 5, CAP: 1 << 6, CAP_MAX: 1 << 7,
  FUEL: 1 << 8, FUEL_MAX: 1 << 9, HEAT: 1 << 10, HEAT_MAX: 1 << 11,
  MASS: 1 << 12, TTL: 1 << 13, BOOST_ENERGY: 1 << 14, BOOST_MAX: 1 << 15,
  COLLIDES: 1 << 16, PLAYER: 1 << 17, SLEEPING: 1 << 18, REMOTE: 1 << 19,
});

export function applyRenderVitals(row, rows, o) {
  if (!row || row.id !== rows[o] || row.alive === false
      || (row.occupantGeneration ?? 0) !== rows[o + RENDER_ROW.OCCUPANT]) return false;
  const mask = rows[o + RENDER_ROW.VITALS];
  const flags = rows[o + RENDER_ROW.FLAGS];
  if (mask & PRESENT.HULL_VALUE) row.hull = rows[o + RENDER_ROW.HULL_VALUE];
  if (mask & PRESENT.HULL_MAX) row.hullMax = rows[o + RENDER_ROW.HULL_MAX];
  if (mask & PRESENT.SHIELD_VALUE) row.shield = rows[o + RENDER_ROW.SHIELD_VALUE];
  if (mask & PRESENT.SHIELD_MAX) row.shieldMax = rows[o + RENDER_ROW.SHIELD_MAX];
  if (mask & PRESENT.RADIUS) row.radius = rows[o + RENDER_ROW.RADIUS];
  if (mask & PRESENT.TEAM) row.team = rows[o + RENDER_ROW.TEAM];
  if (mask & PRESENT.CAP) row.cap = rows[o + RENDER_ROW.CAP];
  if (mask & PRESENT.CAP_MAX) row.capMax = rows[o + RENDER_ROW.CAP_MAX];
  if (mask & PRESENT.FUEL) row.fuel = rows[o + RENDER_ROW.FUEL];
  if (mask & PRESENT.FUEL_MAX) row.fuelMax = rows[o + RENDER_ROW.FUEL_MAX];
  if (mask & PRESENT.HEAT) row.heat = rows[o + RENDER_ROW.HEAT];
  if (mask & PRESENT.HEAT_MAX) row.heatMax = rows[o + RENDER_ROW.HEAT_MAX];
  if (mask & PRESENT.MASS) row.mass = rows[o + RENDER_ROW.MASS];
  if (mask & PRESENT.TTL) row.ttl = rows[o + RENDER_ROW.TTL];
  if (mask & (PRESENT.BOOST_ENERGY | PRESENT.BOOST_MAX)) {
    const boost = row.boost ??= {};
    if (mask & PRESENT.BOOST_ENERGY) row.boostEnergy = boost.energy = rows[o + RENDER_ROW.BOOST_ENERGY];
    if (mask & PRESENT.BOOST_MAX) row.boostMax = boost.max = rows[o + RENDER_ROW.BOOST_MAX];
  }
  if (mask & PRESENT.REMOTE) {
    const throttle = rows[o + RENDER_ROW.REMOTE_THROTTLE];
    row.remoteEngineThrottle = throttle < 0 ? null : throttle;
  }
  if (mask & PRESENT.COLLIDES) row.collides = !!(flags & RENDER_FLAG.COLLIDES);
  if (mask & PRESENT.PLAYER) row.isPlayer = !!(flags & RENDER_FLAG.PLAYER);
  if (mask & PRESENT.SLEEPING) row.physicsSleeping = !!(flags & RENDER_FLAG.SLEEPING);
  row.workerPinnedExact = flags & RENDER_FLAG.CLASSIFIED ? !!(flags & RENDER_FLAG.PINNED_EXACT) : undefined;
  row.fixedBody = !!(flags & RENDER_FLAG.FIXED);
  row.bodyMassT = rows[o + RENDER_ROW.BODY_MASS];
  row.alive = !!(flags & RENDER_FLAG.ALIVE);
  return true;
}

// Int32 header cells.
const H_MAGIC = 0;
const H_VERSION = 1;
const H_CAPACITY = 2;
const H_SLOTS = 3;
const H_SEQ = 4;
const H_NEWEST = 5;
const H_EPOCH = 6;
const H_OVERFLOWED = 7;
const H_BEAM_DROPS = 8;
const H_TETHER_DROPS = 9;
const H_PROJECTILE_DROPS = 10;
// Worker completion ordinal, independent of save ticks and roster writes.
const H_PUBLISHED = 11;
// Per-descriptor group capacities, so an expansion candidate can be sized to the
// observed maxima (rows, beams, tether, projectiles) before it is activated.
const H_BEAM_CAPACITY = 12;
const H_TETHER_CAPACITY = 13;
const H_PROJECTILE_CAPACITY = 14;
const HEADER_INTS = 16;
export const RENDER_HEADER_BYTES = HEADER_INTS * 4;
const HEADER_BYTES = RENDER_HEADER_BYTES;
// Float64 slot header cells.
const S_TICK = 0;
const S_SIM_TIME = 1;
// Exclusive ring cursor after this slot's turn. Zero is a real cursor (initial or wrapped).
const S_RING_SEQ = 2;
const S_ROW_COUNT = 3;
const S_PUBLISH = 4;
const S_EPOCH = 5;
const S_MEMBERSHIP = 6;
const S_BEAM_COUNT = 8;
const S_TETHER_COUNT = 9;
const S_PROJECTILE_COUNT = 10;
const S_GROUP_OVERFLOW = 11;
const S_JOURNAL_END = 7;
const S_LIFECYCLE = 12;
const S_COMMAND = 13;
const S_STEPS = 14;
const S_REPLY = 15;
// The last durable sequence that must have applied (its 'post' record consumed, which proves
// the contiguous ring+spill prefix through that turn applied) before this slot may be fed.
// Replaces the old retained-durable count in the same word: a sequence, not a count, so a
// delayed spill or durable cannot let a newer slot overtake the turn that carries its
// destruction/award. 0 = nothing required yet (stream start, or a replacement incarnation
// whose publisher has not assigned a durable sequence).
const S_REQUIRED_DURABLE = 16;
const S_PLAYER_ID = 17;
const S_PLAYER_OCCUPANT = 18;
const S_OVERFLOW = 19;
const S_TRUNCATED = 20;
const S_WRITE_ERRORS = 21;
const S_PLAYER_BASE = 22;
const S_COMBAT = S_PLAYER_BASE + RENDER_PLAYER_FIELDS.length;
const COMBAT_FIELDS = [
  'epoch', 'sequence', 'admissionGeneration', 'gameplayCommit', 'physicsCommit',
  'resolvedInputSequence', 'outcomeSequence', 'timeOrigin', 'monotonicMs',
];
const S_OUTCOME = S_COMBAT + COMBAT_FIELDS.indexOf('outcomeSequence');
const S_RECIPE_KEY = S_COMBAT + COMBAT_FIELDS.length;
const S_RECIPE_LENGTH = S_RECIPE_KEY + 1;
const S_ACQUISITION_LENGTH = S_RECIPE_LENGTH + 1;
const S_ACQUISITION_REV = S_ACQUISITION_LENGTH + 1;
const S_ACQUISITION_SRC = S_ACQUISITION_REV + 1;
const S_TRANSFER_PREVIOUS = S_ACQUISITION_SRC + 1;
const S_RATE = S_TRANSFER_PREVIOUS + 1;
const S_DEADLINE_MS = S_RATE + 1;
const S_BYTES = S_DEADLINE_MS + 1;
const BLOB_BYTES = 4096;
const SLOT_HEADER_F64 = S_BYTES + BLOB_BYTES * 2 / 8;

// Shared slots reserve both blobs for random access. Private transfers pack
// just their live prefixes, each aligned so rows can still copy in one set.
// A negative link -(next + 1) distinguishes these from fixed-header packets.
function packedHeaderSize(data, base) {
  return data[base + S_COMBAT] > 0
    ? S_BYTES + Math.ceil(data[base + S_RECIPE_LENGTH] / 8) + Math.ceil(data[base + S_ACQUISITION_LENGTH] / 8)
    : S_BYTES;
}

const BEAMS_F64 = RENDER_BEAM_CAPACITY * RENDER_BEAM_STRIDE;
const TETHER_F64 = RENDER_TETHER_CAPACITY * RENDER_TETHER_STRIDE;
const PROJECTILES_F64 = RENDER_PROJECTILE_CAPACITY * RENDER_PROJECTILE_STRIDE;
const GROUPS_F64 = BEAMS_F64 + TETHER_F64 + PROJECTILES_F64;

const PUBLISH_MASK = 0x7fffffff;
export const RENDER_PUBLISH_MASK = PUBLISH_MASK;
const COPY_MISSING = 0;
const COPY_CACHED = 1;
const COPY_FRESH = 2;
const READ_ATTEMPTS = 4;
const INT32_MAX = 0x7fffffff;

function resolveGroupCaps(source) {
  const pick = (value, fallback) => Number.isSafeInteger(value) && value > 0 ? value : fallback;
  return {
    beamCapacity: pick(source?.beamCapacity, RENDER_BEAM_CAPACITY),
    tetherCapacity: pick(source?.tetherCapacity, RENDER_TETHER_CAPACITY),
    projectileCapacity: pick(source?.projectileCapacity, RENDER_PROJECTILE_CAPACITY),
  };
}

function groupsF64Of(caps) {
  return {
    beams: caps.beamCapacity * RENDER_BEAM_STRIDE,
    tether: caps.tetherCapacity * RENDER_TETHER_STRIDE,
    projectiles: caps.projectileCapacity * RENDER_PROJECTILE_STRIDE,
  };
}

function slotStrideF64(capacity, caps = null) {
  const groups = caps ? groupsF64Of(caps) : null;
  const groupCells = groups ? groups.beams + groups.tether + groups.projectiles : GROUPS_F64;
  return SLOT_HEADER_F64 + capacity * RENDER_ROW_STRIDE + groupCells;
}

export function renderTableByteLength(capacity = RENDER_TABLE_DEFAULT_CAPACITY, slotCount = RENDER_TABLE_SLOTS, caps = null) {
  return HEADER_BYTES + slotCount * slotStrideF64(capacity, caps ? resolveGroupCaps(caps) : null) * 8;
}

const sabAvailable = () => typeof SharedArrayBuffer === 'function'
  && (typeof globalThis === 'undefined' || globalThis.crossOriginIsolated !== false);

/**
 * Mint a render table. `shared: true` asks for a SharedArrayBuffer (falls back to a plain buffer when
 * the realm is not cross-origin isolated); `shared: false` always uses a plain buffer (in-page sim).
 * Returns the descriptor both ends bind: { buffer, capacity, slotCount, shared }.
 */
export function createRenderTable({
  capacity = RENDER_TABLE_DEFAULT_CAPACITY, shared = true, transfer = false,
  beamCapacity = RENDER_BEAM_CAPACITY, tetherCapacity = RENDER_TETHER_CAPACITY,
  projectileCapacity = RENDER_PROJECTILE_CAPACITY,
} = {}) {
  if (!Number.isSafeInteger(capacity) || capacity < 1) throw new RangeError('render table capacity must be a positive integer');
  for (const [name, value] of [['beamCapacity', beamCapacity], ['tetherCapacity', tetherCapacity], ['projectileCapacity', projectileCapacity]]) {
    if (!Number.isSafeInteger(value) || value < 1) throw new RangeError(`render table ${name} must be a positive integer`);
  }
  const caps = { beamCapacity, tetherCapacity, projectileCapacity };
  const useShared = !transfer && shared && sabAvailable();
  const slotCount = transfer ? HISTORY_TICKS : RENDER_TABLE_SLOTS;
  const bytes = renderTableByteLength(capacity, slotCount, caps);
  const buffer = useShared ? new SharedArrayBuffer(bytes) : new ArrayBuffer(bytes);
  const header = new Int32Array(buffer, 0, HEADER_INTS);
  header[H_MAGIC] = RENDER_TABLE_MAGIC;
  header[H_VERSION] = RENDER_TABLE_VERSION;
  header[H_CAPACITY] = capacity;
  header[H_SLOTS] = slotCount;
  header[H_SEQ] = 0;
  header[H_NEWEST] = 0;
  header[H_EPOCH] = 1;
  header[H_OVERFLOWED] = 0;
  header[H_BEAM_CAPACITY] = beamCapacity;
  header[H_TETHER_CAPACITY] = tetherCapacity;
  header[H_PROJECTILE_CAPACITY] = projectileCapacity;
  const slots = new Float64Array(buffer, HEADER_BYTES);
  const stride = slotStrideF64(capacity, caps);
  for (let s = 0; s < slotCount; s++) slots[s * stride + S_PUBLISH] = -1; // never written
  return { buffer, capacity, slotCount, shared: useShared, transfer, beamCapacity, tetherCapacity, projectileCapacity };
}

/** Bind views over a descriptor or raw buffer; null when the format does not match. */
function bindTable(descriptorOrBuffer) {
  const buffer = descriptorOrBuffer && (descriptorOrBuffer.buffer || descriptorOrBuffer);
  const isBuffer = buffer instanceof ArrayBuffer
    || (typeof SharedArrayBuffer === 'function' && buffer instanceof SharedArrayBuffer);
  if (!isBuffer || buffer.byteLength < HEADER_BYTES) return null;
  const header = new Int32Array(buffer, 0, HEADER_INTS);
  if (header[H_MAGIC] !== RENDER_TABLE_MAGIC || header[H_VERSION] !== RENDER_TABLE_VERSION) return null;
  const capacity = header[H_CAPACITY];
  const slotCount = header[H_SLOTS];
  if (!(capacity > 0) || !(slotCount > 1)) return null;
  const caps = resolveGroupCaps({
    beamCapacity: header[H_BEAM_CAPACITY],
    tetherCapacity: header[H_TETHER_CAPACITY],
    projectileCapacity: header[H_PROJECTILE_CAPACITY],
  });
  if (buffer.byteLength !== renderTableByteLength(capacity, slotCount, caps)) return null;
  const groups = groupsF64Of(caps);
  return {
    buffer,
    header,
    slots: new Float64Array(buffer, HEADER_BYTES),
    capacity,
    slotCount,
    stride: slotStrideF64(capacity, caps),
    beamCapacity: caps.beamCapacity,
    tetherCapacity: caps.tetherCapacity,
    projectileCapacity: caps.projectileCapacity,
    beamsF64: groups.beams,
    tetherF64: groups.tether,
    projectilesF64: groups.projectiles,
    groupsF64: groups.beams + groups.tether + groups.projectiles,
  };
}

const finiteOr = (value, fallback = 0) => (Number.isFinite(value) ? value : fallback);

/** Cloak state exactly as systems/cloak.js cloakRuntimeFor + `active` reads it (no import: both realms). */
function defaultIsCloaked(state, e) {
  const runtime = e.id === state.playerId
    ? (state.massline2 && state.massline2.cloak)
    : (e.data && e.data.cloak && typeof e.data.cloak === 'object' ? e.data.cloak : null);
  return !!(runtime && runtime.active === true);
}

/** Dying exactly as combat/lifecycle.js readDying decides it (pure read of state.dyingHullRuntime). */
function defaultIsDying(state, e) {
  if (e.alive === false || e.type !== 'wreck') return false;
  const runtime = state.dyingHullRuntime;
  const byId = runtime && runtime.byWreckId;
  const rec = byId ? byId[e.id] : null;
  if (!rec || rec.ruptured === true) return false;
  const killedAt = e.data && e.data.killedAt;
  if (killedAt !== rec.killedAt) return false;
  const markerId = e.data && e.data.markerId;
  if (rec.markerId != null && markerId != null && markerId !== rec.markerId) return false;
  const now = Number.isFinite(state.simTime) ? state.simTime : (Number.isFinite(state.tick) ? state.tick / 60 : 0);
  return now < rec.ruptureAt;
}

/**
 * Worker (or in-page sim) writer. `writeTick(state, tick, simTime, deadlineMs)` is read-only of sim
 * state and never waits on a reader.
 * options:
 *   include(e) -> boolean        rows only for bodies this returns true for (default: every id > 0)
 *   generationOf(e) -> int       life token (default e.occupantGeneration; 0 = unstamped)
 *   archetypeOf(state, e) -> int archetype id for column ARCHETYPE (default 0 = unnamed); asked
 *     every tick (the live resolver caches per entity), and a change against the previous row bumps
 *     membership like a roster change, so a feed pairing rows by membership never carries a stale
 *     look across a visual change.
 *   isCloaked(state, e), isDying(state, e)   flag predicates (defaults mirror cloak.js / lifecycle.js)
 *   groups { beams, tether, projectiles }   the combat group fillers, each the same function the
 *     committed combat frame calls (fillCombatBeamRows, fillCommittedLine, a projectile draw
 *     writer); they write straight into this slot's group memory inside the seqlock window.
 * Supplying the live journal to writeTick binds its roster, generation and
 * retirement watermark to the same seqlock as the combat groups.
 *
 * A writer that binds a table someone already wrote (worker restart or recovery, a new run that mints
 * a fresh writer without reset()) starts a new epoch on its first tick: its roster membership counter
 * restarts at 0, and reusing the old epoch would hand readers the old roster's id->row index.
 */
export function createRenderTableWriter(descriptor, options = {}) {
  const table = bindTable(descriptor);
  if (!table) throw new TypeError('createRenderTableWriter: not a render table');
  const { header, slots, capacity, slotCount, stride } = table;
  const include = typeof options.include === 'function' ? options.include : null;
  const generationOf = typeof options.generationOf === 'function' ? options.generationOf : null;
  const archetypeOf = typeof options.archetypeOf === 'function' ? options.archetypeOf : null;
  const isCloaked = typeof options.isCloaked === 'function' ? options.isCloaked : defaultIsCloaked;
  const isDying = typeof options.isDying === 'function' ? options.isDying : defaultIsDying;
  const groupFill = options.groups && typeof options.groups === 'object' ? options.groups : null;
  const actors = options.actors;
  let pendingTransfer = -1;
  let lastTransferred = -1;
  const groupViews = [];
  for (let s = 0; s < slotCount; s++) {
    const at = s * stride + SLOT_HEADER_F64 + capacity * RENDER_ROW_STRIDE;
    const offset = HEADER_BYTES + (s * stride + S_BYTES) * 8;
    groupViews.push({
      recipe: new Uint8Array(table.buffer, offset, BLOB_BYTES),
      acquisition: new Uint8Array(table.buffer, offset + BLOB_BYTES, BLOB_BYTES),
      beams: { beams: slots.subarray(at, at + table.beamsF64), beamCapacity: table.beamCapacity },
      tether: {
        attachments: slots.subarray(at + table.beamsF64, at + table.beamsF64 + table.tetherF64),
        attachmentCapacity: table.tetherCapacity, rows: EMPTY_ROWS,
      },
      projectiles: {
        rows: slots.subarray(at + table.beamsF64 + table.tetherF64, at + table.groupsF64),
        capacity: table.projectileCapacity,
      },
    });
  }
  // The writer owns the ring. Until this next slot is complete the previous
  // one already holds the ordered id, life and archetype for each body.
  let previousRows = 0;
  let prevCount = -1;
  let membership = 0;
  let epochPending = tableWasWritten(header, slots, slotCount, stride);
  let lastTick = null;
  const stats = {
    writes: 0, published: 0, overflowHeld: 0, rows: 0, overflowTicks: 0, overflowRows: 0, writeErrors: 0,
    epoch: header[H_EPOCH], membership: 0,
    beams: 0, tether: 0, projectiles: 0, groupDrops: 0, groupErrors: 0,
    // Observed saved occupancy + cooked maxima: the floor sizes an expansion
    // candidate. Requested counts (even past a cap) only ever raise these.
    maxRows: capacity, maxBeams: table.beamCapacity, maxTether: table.tetherCapacity,
    maxProjectiles: table.projectileCapacity,
  };

  function dropGroup(cell, bit) {
    stats.groupDrops++;
    const total = Atomics.load(header, cell) + 1;
    Atomics.store(header, cell, total > INT32_MAX || total < 0 ? INT32_MAX : total);
    return bit;
  }

  // Every group reports the true request so a held frame can size its
  // replacement. Only projectiles have a usable prefix for sealed restores.
  const groups = [
    ['beams', table.beamCapacity, 'maxBeams', S_BEAM_COUNT, H_BEAM_DROPS, RENDER_GROUP_OVERFLOW.BEAMS],
    ['tether', table.tetherCapacity, 'maxTether', S_TETHER_COUNT, H_TETHER_DROPS, RENDER_GROUP_OVERFLOW.TETHER],
    ['projectiles', table.projectileCapacity, 'maxProjectiles', S_PROJECTILE_COUNT, H_PROJECTILE_DROPS, RENDER_GROUP_OVERFLOW.PROJECTILES],
  ];
  function writeGroups(state, slot, base) {
    const views = groupViews[slot];
    let bits = 0, projectileOver = false;
    for (let i = 0; i < groups.length; i++) {
      const [key, capacity, maximum, countAt, drops, bit] = groups[i];
      let count = 0;
      if (groupFill?.[key]) {
        try {
          const n = key === 'projectiles' ? groupFill.projectiles(state, views.projectiles).rowCount
            : key === 'tether' ? groupFill.tether(state, views.tether, 0) : groupFill.beams(state, views.beams);
          if (Number.isFinite(n) && n > stats[maximum]) stats[maximum] = n;
          if (n > capacity) {
            if (key === 'projectiles') {
              projectileOver = true;
              count = capacity;
            }
            bits |= dropGroup(drops, key === 'projectiles' ? 0 : bit);
          } else if (n > 0) count = n;
        } catch {
          stats.groupErrors++;
          bits |= dropGroup(drops, bit);
          // A throw hides the real count. Require a larger candidate.
          if (stats[maximum] <= capacity) stats[maximum] = capacity + 1;
        }
      }
      slots[base + countAt] = stats[key] = count;
    }
    slots[base + S_GROUP_OVERFLOW] = bits;
    return bits !== 0 || projectileOver;
  }

  function bumpEpoch() {
    const next = (Atomics.load(header, H_EPOCH) + 1) & INT32_MAX || 1;
    Atomics.store(header, H_EPOCH, next);
    stats.epoch = next;
    prevCount = -1;
  }

  function fillRow(rows, o, state, e, generation, archetype) {
    const pos = e.pos;
    const vel = e.vel;
    const quat = e.quat;
    const free = !!quat;
    let flags = 0;
    if (e.alive !== false) flags |= RENDER_FLAG.ALIVE;
    if (e.flags && e.flags.docked) flags |= RENDER_FLAG.DOCKED;
    if (isDying(state, e)) flags |= RENDER_FLAG.DYING;
    if (isCloaked(state, e)) flags |= RENDER_FLAG.CLOAKED;
    if (e.physicsSleeping === true) flags |= RENDER_FLAG.SLEEPING;
    if (free) flags |= RENDER_FLAG.FREE_ATTITUDE;
    if (e.physicsBody?.dynamic === false) flags |= RENDER_FLAG.FIXED;
    if (e.collides) flags |= RENDER_FLAG.COLLIDES;
    if (e.isPlayer) flags |= RENDER_FLAG.PLAYER;
    if (e.flags?.noInterp) flags |= RENDER_FLAG.NO_INTERPOLATION;
    if (typeof e.activity?.pinnedExact === 'boolean') {
      flags |= RENDER_FLAG.CLASSIFIED;
      if (e.activity.pinnedExact) flags |= RENDER_FLAG.PINNED_EXACT;
    }
    rows[o] = e.id;
    rows[o + RENDER_ROW.GENERATION] = generation;
    rows[o + RENDER_ROW.OCCUPANT] = Number.isSafeInteger(e.occupantGeneration) ? e.occupantGeneration : 0;
    rows[o + RENDER_ROW.FLAGS] = flags;
    rows[o + RENDER_ROW.X] = pos ? finiteOr(pos.x) : 0;
    rows[o + RENDER_ROW.Y] = pos ? finiteOr(pos.y) : 0;
    rows[o + RENDER_ROW.Z] = pos ? finiteOr(pos.z) : 0;
    // Same convention as the pose table (v6): the full attitude only for a free body, zeros for a
    // body that only yaws in the plane (its yaw is ROT, its lean BANK/PITCH).
    if (free) {
      rows[o + RENDER_ROW.QX] = finiteOr(quat.x);
      rows[o + RENDER_ROW.QY] = finiteOr(quat.y);
      rows[o + RENDER_ROW.QZ] = finiteOr(quat.z);
      rows[o + RENDER_ROW.QW] = finiteOr(quat.w);
    } else {
      rows[o + RENDER_ROW.QX] = 0; rows[o + RENDER_ROW.QY] = 0; rows[o + RENDER_ROW.QZ] = 0; rows[o + RENDER_ROW.QW] = 0;
    }
    rows[o + RENDER_ROW.ROT] = finiteOr(e.rot);
    rows[o + RENDER_ROW.BANK] = finiteOr(e.bank);
    rows[o + RENDER_ROW.PITCH] = finiteOr(e.pitch);
    rows[o + RENDER_ROW.SCALE] = Number.isFinite(e.scale) && e.scale > 0 ? e.scale : 1;
    rows[o + RENDER_ROW.VX] = vel ? finiteOr(vel.x) : 0;
    rows[o + RENDER_ROW.VZ] = vel ? finiteOr(vel.z) : 0;
    rows[o + RENDER_ROW.ANG] = finiteOr(e.angVel);
    const hullMax = e.hullMax;
    rows[o + RENDER_ROW.HULL] = hullMax > 0 ? clamp01(finiteOr(e.hull) / hullMax) : 1;
    const shieldMax = e.shieldMax;
    rows[o + RENDER_ROW.SHIELD] = shieldMax > 0 ? clamp01(finiteOr(e.shield) / shieldMax) : 0;
    // Drive state from the reads the renderer already makes (vfx _engineDriveFor / _actuatorsFor):
    // kernel throttle telemetry, the boosting flag, and the applied reverse actuator.
    // Kernel-flown craft carry no throttle on their frame; their slewed command rides
    // data.propulsionRuntime.cmdThrottle (the same source the remote-engine audio reads),
    // so it publishes here or a facade row would read a burning ship as coasting.
    const frame = e._flightFrame;
    let throttle = 0;
    let frameThrottle = false;
    if (frame) {
      if (Number.isFinite(frame.throttle)) { throttle = frame.throttle; frameThrottle = true; }
      else if (Number.isFinite(frame.commandedThrottle)) { throttle = frame.commandedThrottle; frameThrottle = true; }
    }
    if (!frameThrottle) {
      const cmd = e.data && e.data.propulsionRuntime && e.data.propulsionRuntime.cmdThrottle;
      if (Number.isFinite(cmd)) throttle = cmd;
    }
    rows[o + RENDER_ROW.THROTTLE] = throttle < 0 ? 0 : (throttle > 1.15 ? 1.15 : throttle);
    rows[o + RENDER_ROW.BOOST] = e.flags && e.flags.boosting ? 1 : 0;
    rows[o + RENDER_ROW.REVERSE] = reverseActuator(state, e, frame);
    rows[o + RENDER_ROW.TEAM] = finiteOr(e.team);
    rows[o + RENDER_ROW.ARCHETYPE] = archetype;
    rows[o + RENDER_ROW.VY] = finiteOr(vel?.y);
    rows[o + RENDER_ROW.HULL_VALUE] = finiteOr(e.hull);
    rows[o + RENDER_ROW.HULL_MAX] = finiteOr(hullMax);
    rows[o + RENDER_ROW.SHIELD_VALUE] = finiteOr(e.shield);
    rows[o + RENDER_ROW.SHIELD_MAX] = finiteOr(shieldMax);
    rows[o + RENDER_ROW.RADIUS] = finiteOr(e.radius);
    rows[o + RENDER_ROW.VISUAL_KEY] = 0;
    const boost = e.boost;
    rows[o + RENDER_ROW.CAP] = finiteOr(e.cap);
    rows[o + RENDER_ROW.CAP_MAX] = finiteOr(e.capMax);
    rows[o + RENDER_ROW.FUEL] = finiteOr(e.fuel);
    rows[o + RENDER_ROW.FUEL_MAX] = finiteOr(e.fuelMax);
    rows[o + RENDER_ROW.HEAT] = finiteOr(e.heat);
    rows[o + RENDER_ROW.HEAT_MAX] = finiteOr(e.heatMax);
    rows[o + RENDER_ROW.MASS] = finiteOr(e.mass);
    rows[o + RENDER_ROW.TTL] = finiteOr(e.ttl);
    rows[o + RENDER_ROW.BOOST_ENERGY] = finiteOr(boost?.energy);
    rows[o + RENDER_ROW.BOOST_MAX] = finiteOr(boost?.max);
    const nativeMass = e.physicsBody?.mass;
    rows[o + RENDER_ROW.BODY_MASS] = nativeMass > 0 && nativeMass !== e.mass ? finiteOr(nativeMass) : 0;
    const remote = options.vitals?.remoteThrottle(e, state);
    rows[o + RENDER_ROW.REMOTE_THROTTLE] = remote ?? -1;
    rows[o + RENDER_ROW.VITALS] =
      (e.hull !== undefined ? PRESENT.HULL_VALUE : 0)
      | (e.hullMax !== undefined ? PRESENT.HULL_MAX : 0)
      | (e.shield !== undefined ? PRESENT.SHIELD_VALUE : 0)
      | (e.shieldMax !== undefined ? PRESENT.SHIELD_MAX : 0)
      | (e.radius !== undefined ? PRESENT.RADIUS : 0)
      | (e.team !== undefined ? PRESENT.TEAM : 0)
      | (e.cap !== undefined ? PRESENT.CAP : 0)
      | (e.capMax !== undefined ? PRESENT.CAP_MAX : 0)
      | (e.fuel !== undefined ? PRESENT.FUEL : 0)
      | (e.fuelMax !== undefined ? PRESENT.FUEL_MAX : 0)
      | (e.heat !== undefined ? PRESENT.HEAT : 0)
      | (e.heatMax !== undefined ? PRESENT.HEAT_MAX : 0)
      | (e.mass !== undefined ? PRESENT.MASS : 0)
      | (e.ttl !== undefined ? PRESENT.TTL : 0)
      | (boost?.energy !== undefined ? PRESENT.BOOST_ENERGY : 0)
      | (boost?.max !== undefined ? PRESENT.BOOST_MAX : 0)
      | (e.collides !== undefined ? PRESENT.COLLIDES : 0)
      | (e.isPlayer !== undefined ? PRESENT.PLAYER : 0)
      | (e.physicsSleeping !== undefined ? PRESENT.SLEEPING : 0)
      | (remote !== undefined ? PRESENT.REMOTE : 0);
  }

  // Never crowd the pilot out of the one sealed slot in a densely populated save.
  function* restoredLives(state) {
    const player = state.entities.get(state.playerId);
    if (player) yield player;
    for (const e of state.entities.values()) if (e !== player) yield e;
  }

  // H_SEQ protects copied rows from an overwrite. H_NEWEST is the release point
  // for a whole turn. Its final event cursor is known only after projection, so
  // keep pending rows private without holding the seqlock across simulation.
  let staging = false;
  function writeTick(state, tick, simTime, deadlineMs, journal = null, clock = null, restore = null, combat = null) {
    if (!state) return 0;
    const tickN = finiteOr(tick, finiteOr(state.tick));
    if (epochPending || (lastTick !== null && tickN < lastTick)) { bumpEpoch(); epochPending = false; }
    const seq = Atomics.load(header, H_SEQ);
    const publish = (((seq >>> 0) >>> 1) + 1) & PUBLISH_MASK;
    const slot = publish % slotCount;
    const base = slot * stride;
    const rowBase = base + SLOT_HEADER_F64;
    const epoch = Atomics.load(header, H_EPOCH);
    Atomics.store(header, H_SEQ, (seq + 1) | 0); // odd: slot `slot` is being written
    let count = 0;
    let dropped = 0;
    let changed = false;
    let heldTick = false;
    try {
      // A sealed restore is published inside save:restoreCommitted. The old
      // journal can still be awaiting its rebuild, so take the restored lives
      // directly, and never infer deaths from that pre-rebuild picture.
      const publishActors = combat && actors;
      if (publishActors) actors.begin();
      const rebuilding = journal?.needsRebuild?.() || journal?.getRebuildInProgress?.();
      const roster = restore || (rebuilding && publishActors) ? null : journal?.activePoseEntities?.();
      const live = roster && typeof state.entities?.get === 'function' ? state.entities : null;
      const list = restore ? restoredLives(state)
        : roster || (state.entities instanceof Map ? state.entities.values() : (state.entityList || []));
      for (const e of list) {
        if (!e || !Number.isSafeInteger(e.id) || e.id <= 0 || (live && live.get(e.id) !== e)) continue;
        if (include && !include(e)) continue;
        const g = journal
          ? (roster || !journal.getActiveGenerationFor ? journal.getActiveGeneration(e.id) : journal.getActiveGenerationFor(e))
          : (generationOf ? generationOf(e) : e.occupantGeneration);
        const generation = Number.isSafeInteger(g) && g > 0 ? g : 0;
        const untracked = journal && !generation && !(restore && e.pos && e.occupantGeneration > 0);
        if (untracked && !publishActors) continue;
        if (count >= capacity) { dropped++; continue; }
        const a = archetypeOf ? archetypeOf(state, e) : 0;
        const archetype = Number.isSafeInteger(a) && a > 0 ? a : 0;
        const offset = rowBase + count * RENDER_ROW_STRIDE;
        fillRow(slots, offset, state, e, generation, archetype);
        const represented = publishActors && actors.writeActor(state, e, slots, offset, ACTOR_ROW);
        if (untracked && !represented) continue;
        options.vitals?.visit(state, e);
        const occupant = slots[offset + RENDER_ROW.OCCUPANT];
        if (!changed) {
          const prior = previousRows + count * RENDER_ROW_STRIDE;
          changed = count >= prevCount || slots[prior] !== e.id
            || slots[prior + RENDER_ROW.GENERATION] !== generation
            || slots[prior + RENDER_ROW.OCCUPANT] !== occupant
            || slots[prior + RENDER_ROW.ARCHETYPE] !== archetype;
        }
        count++;
      }
      if (count !== prevCount) changed = true;
      if (changed) membership = (membership + 1) & INT32_MAX;
      previousRows = rowBase;
      prevCount = count;
      if (count + dropped > stats.maxRows) stats.maxRows = count + dropped;
      const groupOverflow = writeGroups(state, slot, base);
      // Essential overflow (partial roster, a whole dropped beam/tether group, or
      // projectiles past the cap) holds the accepted frame: this slot is never
      // released as newest, so poses/vitals/shots/beams/lines stay the last good
      // adjacent pair until a larger candidate descriptor rebuilds completely.
      // A sealed restore picture is exempt: it names the player first by design.
      heldTick = !restore && (dropped > 0 || groupOverflow);
      slots[base + S_TICK] = tickN;
      slots[base + S_SIM_TIME] = finiteOr(simTime, finiteOr(state.simTime));
      slots[base + S_DEADLINE_MS] = finiteOr(deadlineMs);
      slots[base + S_RATE] = finiteOr(clock?.rate, 1);
      slots[base + S_ROW_COUNT] = count;
      slots[base + S_EPOCH] = epoch;
      slots[base + S_MEMBERSHIP] = membership;
      slots[base + S_JOURNAL_END] = restore || rebuilding
        ? 0 : (journal?.getWriteSequence?.() ?? 0);
      slots[base + S_LIFECYCLE] = clock?.lifecycleGeneration ?? 0;
      slots[base + S_COMMAND] = clock?.appliedCommandSequence ?? 0;
      slots[base + S_STEPS] = combat?.stepCount ?? clock?.stepCount ?? 0;
      slots[base + S_REPLY] = clock?.replySequence ?? 0;
      // Direct writes carry their current prefix. In a staged turn sealTurn fills
      // both fields with the final cursor before releasing the rows to readers.
      slots[base + S_REQUIRED_DURABLE] = Number.isSafeInteger(clock?.requiredDurableSequence)
        && clock.requiredDurableSequence > 0 ? clock.requiredDurableSequence : 0;
      slots[base + S_RING_SEQ] = Number.isSafeInteger(clock?.ringSeq) && clock.ringSeq > 0
        ? clock.ringSeq >>> 0 : 0;
      slots[base + S_OVERFLOW] = dropped > 0 ? 1 : 0;
      slots[base + S_TRUNCATED] = stats.overflowTicks + (dropped > 0 ? 1 : 0);
      slots[base + S_WRITE_ERRORS] = stats.writeErrors;
      const playerId = Number.isSafeInteger(state.playerId) ? state.playerId : 0;
      const player = playerId > 0 ? state.entities?.get?.(playerId) : null;
      slots[base + S_PLAYER_ID] = playerId;
      slots[base + S_PLAYER_OCCUPANT] = player?.occupantGeneration ?? 0;
      for (let k = 0; k < RENDER_PLAYER_FIELDS.length; k++) {
        const key = RENDER_PLAYER_FIELDS[k];
        const value = key === 'boostEnergy' ? player?.boost?.energy
          : key === 'boostMax' ? player?.boost?.max : player?.[key];
        slots[base + S_PLAYER_BASE + k] = finiteOr(value, NaN);
      }
      slots[base + S_COMBAT] = 0;
      if (publishActors) {
        const views = groupViews[slot];
        const recipe = actors.playerRecipe();
        const acquisition = options.acquisition?.(state, views);
        for (let k = 0; k < COMBAT_FIELDS.length; k++) slots[base + S_COMBAT + k] = combat[COMBAT_FIELDS[k]];
        slots[base + S_RECIPE_KEY] = recipe?.playerRecipeKey ?? 0;
        slots[base + S_RECIPE_LENGTH] = recipe?.playerRecipeBytes.length ?? 0;
        if (recipe) views.recipe.set(recipe.playerRecipeBytes);
        slots[base + S_ACQUISITION_LENGTH] = acquisition?.acquisitionLength ?? 0;
        slots[base + S_ACQUISITION_REV] = acquisition?.acquisitionRevision ?? 0;
        slots[base + S_ACQUISITION_SRC] = acquisition?.acquisitionSourceGeneration ?? 0;
        actors.confirmPublication();
        combat.published = !heldTick;
      }
      slots[base + S_PUBLISH] = heldTick ? -1 : publish;
      if (!heldTick && descriptor.transfer) pendingTransfer = base;
      if (dropped > 0) {
        stats.overflowTicks++;
        stats.overflowRows += dropped;
        const total = Atomics.load(header, H_OVERFLOWED) + dropped;
        Atomics.store(header, H_OVERFLOWED, total > INT32_MAX || total < 0 ? INT32_MAX : total);
      }
      if (heldTick) {
        stats.overflowHeld++;
        if (dropped === 0) stats.overflowTicks++;
        prevCount = -1;
      } else {
        stats.published++;
      }
      lastTick = tickN;
      stats.rows = count;
      stats.membership = membership;
      if (restore && !heldTick) {
        restore.tableEpoch = epoch;
        restore.tablePublish = publish;
      }
    } catch (err) {
      // A half-written slot is never published as valid: its stamp marks it unusable, and the
      // roster memory is dropped so the next tick starts a fresh membership.
      slots[base + S_PUBLISH] = -1;
      prevCount = -1;
      count = 0;
      stats.writeErrors++;
    }
    // seq only ever moves forward; moving it back would let a reader validate a torn copy.
    Atomics.store(header, H_SEQ, (seq + 2) | 0);
    if (!staging && !heldTick) Atomics.store(header, H_NEWEST, publish);
    stats.writes++;
    return heldTick ? 0 : count;
  }

  function packedSize(base) {
    return packedHeaderSize(slots, base) + slots[base + S_ROW_COUNT] * RENDER_ROW_STRIDE
      + slots[base + S_BEAM_COUNT] * RENDER_BEAM_STRIDE
      + slots[base + S_TETHER_COUNT] * RENDER_TETHER_STRIDE
      + slots[base + S_PROJECTILE_COUNT] * RENDER_PROJECTILE_STRIDE;
  }

  function packSlot(data, offset, base) {
    const header = packedHeaderSize(slots, base);
    const prefix = S_BYTES + (slots[base + S_COMBAT] > 0 ? Math.ceil(slots[base + S_RECIPE_LENGTH] / 8) : 0);
    data.set(slots.subarray(base, base + prefix), offset);
    if (header > prefix) {
      const start = base + S_BYTES + BLOB_BYTES / 8;
      data.set(slots.subarray(start, start + header - prefix), offset + prefix);
    }
    offset += header;
    const bodies = slots[base + S_ROW_COUNT] * RENDER_ROW_STRIDE;
    const beams = slots[base + S_BEAM_COUNT] * RENDER_BEAM_STRIDE;
    const tether = slots[base + S_TETHER_COUNT] * RENDER_TETHER_STRIDE;
    const shots = slots[base + S_PROJECTILE_COUNT] * RENDER_PROJECTILE_STRIDE;
    data.set(slots.subarray(base + SLOT_HEADER_F64, base + SLOT_HEADER_F64 + bodies), offset);
    const groups = base + SLOT_HEADER_F64 + capacity * RENDER_ROW_STRIDE;
    offset += bodies;
    if (beams) data.set(slots.subarray(groups, groups + beams), offset);
    if (tether) data.set(slots.subarray(groups + table.beamsF64, groups + table.beamsF64 + tether), offset + beams);
    const start = groups + table.beamsF64 + table.tetherF64;
    if (shots) data.set(slots.subarray(start, start + shots), offset + beams + tether);
  }

  const transferBases = new Int32Array(HISTORY_TICKS);
  return {
    writeTick,
    beginTurn() { staging = true; },
    sealTurn(durable, ringEnd) {
      if (!staging) return;
      staging = false;
      const newest = Atomics.load(header, H_SEQ) >>> 1;
      const prior = Atomics.load(header, H_NEWEST);
      const count = Math.min(slotCount, (newest - prior) & PUBLISH_MASK);
      let release = prior;
      for (let i = 0; i < count; i++) {
        const q = (newest - i) & PUBLISH_MASK;
        const base = (q % slotCount) * stride;
        slots[base + S_REQUIRED_DURABLE] = durable;
        slots[base + S_RING_SEQ] = ringEnd >>> 0;
        // A held overflow tick stamped -1 must never become the release point.
        if (release === prior && slots[base + S_PUBLISH] === q) release = q;
      }
      if (release !== prior) Atomics.store(header, H_NEWEST, release);
    },
    takeTransfer(recycled) {
      if (staging || pendingTransfer < 0) return null;
      const base = pendingTransfer;
      const publish = slots[base + S_PUBLISH];
      // Normal turns send one slot. A burst carries only the missing suffix,
      // newest first, linked by absolute offsets into the recycled buffer.
      let count = 0, cells = 0;
      for (let i = 0; i < HISTORY_TICKS; i++) {
        const q = (publish - i) & PUBLISH_MASK;
        const at = (q % slotCount) * stride;
        if (q === lastTransferred || slots[at + S_PUBLISH] !== q
            || slots[at + S_EPOCH] !== slots[base + S_EPOCH]) break;
        transferBases[count++] = at;
        cells += packedSize(at);
      }
      const bytes = cells * 8;
      const buffer = recycled?.byteLength >= bytes ? recycled : new ArrayBuffer(Math.ceil(bytes / 4096) * 4096);
      const data = new Float64Array(buffer);
      let offset = 0;
      for (let i = 0; i < count; i++) {
        const at = transferBases[i];
        packSlot(data, offset, at);
        const next = offset + packedSize(at);
        data[offset + S_TRANSFER_PREVIOUS] = next < cells ? -next - 1 : -1;
        offset = next;
      }
      lastTransferred = publish;
      pendingTransfer = -1;
      return buffer;
    },
    completeSteps(tick) { Atomics.store(header, H_PUBLISHED, tick); },
    /** A new run (load, restart, sector rebuild): the next tick starts a new epoch. */
    reset() { epochPending = true; lastTick = null; },
    /** Sizes an expansion candidate must cover: saved occupancy + cooked maxima. */
    expansionNeed: () => ({
      rows: stats.maxRows, beams: stats.maxBeams,
      tether: stats.maxTether, projectiles: stats.maxProjectiles,
    }),
    capacityNow: () => ({
      rows: capacity, beams: table.beamCapacity,
      tether: table.tetherCapacity, projectiles: table.projectileCapacity,
    }),
    getStats: () => ({ ...stats }),
  };
}

const EMPTY_ROWS = new Float64Array(0);

function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }

/** True when any writer has started or published a tick on this table. */
function tableWasWritten(header, slots, slotCount, stride) {
  if (Atomics.load(header, H_SEQ) !== 0) return true;
  for (let s = 0; s < slotCount; s++) if (slots[s * stride + S_PUBLISH] !== -1) return true;
  return false;
}

function reverseActuator(state, e, frame) {
  // Mirror of vfx _actuatorsFor: the player's runtime telemetry, then the body's own frame, then the
  // applied acceleration's backward component.
  if (state.playerId == null || e.id === state.playerId) {
    const runtime = state.flightRuntime;
    const telemetry = runtime && runtime.telemetry;
    const act = telemetry && telemetry.actuators;
    if (act) return Number.isFinite(act.reverse) && act.reverse > 0 ? act.reverse : 0;
  }
  if (!frame) return 0;
  const act = frame.actuators;
  if (act && Number.isFinite(act.reverse)) return act.reverse > 0 ? act.reverse : 0;
  const acc = frame.acceleration;
  if (!acc) return 0;
  const rot = finiteOr(e.rot);
  const forward = finiteOr(acc.x) * Math.cos(rot) + finiteOr(acc.z) * Math.sin(rot);
  return forward < 0 ? -forward : 0;
}

// ---- reader -----------------------------------------------------------------------------------

function copyGroup(dest, slots, from, length) {
  if (dest.length < length) dest = new Float64Array(Math.max(length, dest.length * 2));
  if (length > 0) dest.set(slots.subarray(from, from + length));
  return dest;
}

function createSlotCopy() {
  return {
    valid: false,
    publish: -1,
    epoch: 0,
    membership: -1,
    slot: -1,
    tick: 0,
    simTime: 0,
    rate: 0,
    deadlineMs: 0,
    rowCount: 0,
    stride: RENDER_ROW_STRIDE,
    player: {}, unacked: 0, omittedCount: 0, requiredDurableSequence: 0, ringSeq: 0,
    combat: null, frame: { layout: ACTOR_ROW, adventureSceneRevision: 0 },
    acquisition: new Uint8Array(BLOB_BYTES),
    rows: new Float64Array(64 * RENDER_ROW_STRIDE),
    beamCount: 0,
    tetherCount: 0,
    projectileCount: 0,
    groupOverflow: 0,
    beams: new Float64Array(0),
    tether: new Float64Array(0),
    projectiles: new Float64Array(0),
    index: null,
    indexOwn: false, // index was built from this copy's own rows (authoritative for it)
  };
}

/**
 * Main-thread reader. Every slot it hands out is a private, validated copy (cached by publish, so a
 * frame copies only the ticks that landed since the last frame). Copies never tear after they are
 * returned and stay valid until the same cache entry is reused (8 shared or 4 transferred ticks).
 * The copies behind the last good latest()/bracket() result are held: a retry that needs their cache
 * entry for a newer publish copies into a spare entry instead, so the "keep the previous result"
 * fallback always has its data, even when the writer laps the ring by exactly 8k ticks.
 * options.afterCopy(slotIndex) is a test seam called between a copy and its seqlock recheck.
 */
export function createRenderTableReader(descriptor, options = {}) {
  const transferred = options.transfer === true;
  const transferCaps = transferred ? resolveGroupCaps(options) : null;
  const transferGroups = transferCaps ? groupsF64Of(transferCaps) : null;
  const table = transferred
    ? {
      header: new Int32Array(HEADER_INTS), slotCount: HISTORY_TICKS,
      capacity: Number.isSafeInteger(options.capacity) && options.capacity > 0
        ? options.capacity : RENDER_TABLE_DEFAULT_CAPACITY,
      beamCapacity: transferCaps.beamCapacity, tetherCapacity: transferCaps.tetherCapacity,
      projectileCapacity: transferCaps.projectileCapacity,
      beamsF64: transferGroups.beams, tetherF64: transferGroups.tether,
      projectilesF64: transferGroups.projectiles,
      groupsF64: transferGroups.beams + transferGroups.tether + transferGroups.projectiles,
    }
    : bindTable(descriptor);
  if (!table) throw new TypeError('createRenderTableReader: not a render table');
  const { header, slots, slotCount, stride } = table;
  const afterCopy = typeof options.afterCopy === 'function' ? options.afterCopy : null;
  const cache = Array.from({ length: slotCount }, createSlotCopy);
  // One shared id->row index per roster membership (rows are dense and ordered, so equal membership
  // means equal rows for every id).
  let sharedIndex = null;
  let sharedIndexKey = '';
  let lastLatest = null;
  let lastLatestPublish = -1;
  let receivedPublish = -1;
  let prefixReady = null;
  // Floor checks and the journal consumer also call latest(). They must not
  // consume the display's advancement signal or refresh a stale picture.
  const empty = { valid: false };
  const pose = { snapshot: empty, previous: null, advanced: false };
  let displayedPublish = -1;
  let lastBracket = null;
  const retained = {};
  // The displayed pair can outlive an intervening latest() call from the journal.
  const detached = [];
  const spare = [];
  let sharedIndexRows = 0;
  const stats = { reads: 0, copies: 0, retries: 0, tornSkips: 0, indexBuilds: 0, indexRepairs: 0 };

  function isHeld(entry) {
    return entry === lastLatest || entry === pose.snapshot || entry === pose.previous
      || (lastBracket !== null && (entry === lastBracket.slotA || entry === lastBracket.slotB));
  }

  /** Return detached copies no longer behind a held result to the spare pool. */
  function releaseDetached() {
    let w = 0;
    for (let i = 0; i < detached.length; i++) {
      const e = detached[i];
      if (isHeld(e)) detached[w++] = e;
      else spare.push(e);
    }
    detached.length = w;
  }
  const candidates = new Int32Array(slotCount); // publish numbers, newest first
  const candidateTimes = new Float64Array(slotCount);

  function untorn(seqAfter, publish) {
    const touched = ((((seqAfter >>> 0) + 1) >>> 0) >>> 1) & PUBLISH_MASK;
    return ((touched - publish) & PUBLISH_MASK) < slotCount;
  }

  function writableCopy(s) {
    let entry = cache[s];
    if (isHeld(entry)) {
      // The last good result still points here: keep it intact and copy into a spare entry.
      detached.push(entry);
      entry = spare.pop() || createSlotCopy();
      cache[s] = entry;
    }
    entry.valid = false;
    return entry;
  }

  // A fresh shared copy is validated by acquire. Transfers are already private.
  function copySlot(publish) {
    const s = publish % slotCount;
    if (cache[s].valid && cache[s].publish === publish) return COPY_CACHED;
    if (transferred) return COPY_MISSING;
    const entry = writableCopy(s);
    const base = s * stride;
    if (slots[base + S_PUBLISH] !== publish) { entry.publish = -1; return COPY_MISSING; }
    readSlot(entry, slots, base, s, publish, false);
    if (afterCopy) afterCopy(s);
    return COPY_FRESH;
  }

  function readSlot(entry, slots, base, s, publish, packed) {
    const rowCount = Math.max(0, Math.min(slots[base + S_ROW_COUNT] | 0, table.capacity));
    const n = rowCount * RENDER_ROW_STRIDE;
    if (entry.rows.length < n) entry.rows = new Float64Array(Math.max(n, entry.rows.length * 2));
    const compact = packed && slots[base + S_TRANSFER_PREVIOUS] < 0;
    const rowBase = base + (compact ? packedHeaderSize(slots, base) : SLOT_HEADER_F64);
    entry.rows.set(slots.subarray(rowBase, rowBase + n));
    entry.tick = slots[base + S_TICK];
    entry.simTime = slots[base + S_SIM_TIME];
    entry.rate = slots[base + S_RATE];
    entry.deadlineMs = slots[base + S_DEADLINE_MS];
    entry.epoch = slots[base + S_EPOCH];
    entry.membership = slots[base + S_MEMBERSHIP];
    entry.rowCount = entry.count = rowCount;
    entry.writes = entry.seq = publish;
    entry.lifecycleGeneration = slots[base + S_LIFECYCLE];
    entry.journalEnd = slots[base + S_JOURNAL_END];
    entry.appliedCommandSequence = slots[base + S_COMMAND];
    entry.steps = slots[base + S_STEPS];
    entry.replySequence = slots[base + S_REPLY];
    entry.requiredDurableSequence = slots[base + S_REQUIRED_DURABLE];
    entry.ringSeq = slots[base + S_RING_SEQ];
    entry.overflow = slots[base + S_OVERFLOW] !== 0;
    entry.truncated = slots[base + S_TRUNCATED];
    entry.writeErrors = slots[base + S_WRITE_ERRORS];
    entry.playerId = slots[base + S_PLAYER_ID];
    entry.playerOccupantGeneration = slots[base + S_PLAYER_OCCUPANT];
    for (let k = 0; k < RENDER_PLAYER_FIELDS.length; k++) {
      entry.player[RENDER_PLAYER_FIELDS[k]] = slots[base + S_PLAYER_BASE + k];
    }
    const groupBase = rowBase + (packed ? rowCount : table.capacity) * RENDER_ROW_STRIDE;
    entry.groupOverflow = slots[base + S_GROUP_OVERFLOW] | 0;
    entry.beamCount = Math.max(0, Math.min(slots[base + S_BEAM_COUNT] | 0, table.beamCapacity));
    entry.tetherCount = Math.max(0, Math.min(slots[base + S_TETHER_COUNT] | 0, table.tetherCapacity));
    entry.projectileCount = Math.max(0, Math.min(slots[base + S_PROJECTILE_COUNT] | 0, table.projectileCapacity));
    entry.beams = copyGroup(entry.beams, slots, groupBase, entry.beamCount * RENDER_BEAM_STRIDE);
    const lineBase = groupBase + (packed ? entry.beamCount * RENDER_BEAM_STRIDE : table.beamsF64);
    const shotBase = lineBase + (packed ? entry.tetherCount * RENDER_TETHER_STRIDE : table.tetherF64);
    entry.tether = copyGroup(entry.tether, slots, lineBase, entry.tetherCount * RENDER_TETHER_STRIDE);
    entry.projectiles = copyGroup(entry.projectiles, slots, shotBase, entry.projectileCount * RENDER_PROJECTILE_STRIDE);
    entry.combat = null;
    if (slots[base + S_COMBAT] > 0) {
      const frame = entry.frame;
      for (let k = 0; k < COMBAT_FIELDS.length; k++) frame[COMBAT_FIELDS[k]] = slots[base + S_COMBAT + k];
      frame.rows = entry.rows;
      frame.rowCount = rowCount;
      frame.coverageTick = entry.tick;
      frame.simTime = entry.simTime;
      frame.playerId = entry.playerId;
      frame.lifecycleGeneration = entry.lifecycleGeneration;
      const bytes = slots.byteOffset + (base + S_BYTES) * 8;
      const key = slots[base + S_RECIPE_KEY];
      const length = Math.min(BLOB_BYTES, Math.max(0, slots[base + S_RECIPE_LENGTH] | 0));
      frame.playerRecipeKey = key;
      frame.playerRecipeBytes = length ? new Uint8Array(slots.buffer, bytes, length).slice() : null;
      const size = Math.min(BLOB_BYTES, Math.max(0, slots[base + S_ACQUISITION_LENGTH] | 0));
      frame.acquisitionBytes = size ? entry.acquisition.subarray(0, size) : null;
      if (size) {
        const offset = bytes + (compact ? Math.ceil(length / 8) * 8 : BLOB_BYTES);
        frame.acquisitionBytes.set(new Uint8Array(slots.buffer, offset, size));
      }
      frame.acquisitionRevision = slots[base + S_ACQUISITION_REV];
      frame.acquisitionSourceGeneration = slots[base + S_ACQUISITION_SRC];
      entry.combat = frame;
    }
    entry.slot = s;
    entry.publish = publish;
    entry.index = null;
    entry.indexOwn = false;
    stats.copies++;
  }

  function validTransfer(data, offset) {
    const rows = data[offset + S_ROW_COUNT], beams = data[offset + S_BEAM_COUNT];
    const tether = data[offset + S_TETHER_COUNT], shots = data[offset + S_PROJECTILE_COUNT];
    if (!validCount(rows, table.capacity) || !validCount(beams, table.beamCapacity)
        || !validCount(tether, table.tetherCapacity) || !validCount(shots, table.projectileCapacity)) return 0;
    const link = data[offset + S_TRANSFER_PREVIOUS];
    if (!Number.isSafeInteger(link)) return 0;
    if (link < 0 && data[offset + S_COMBAT] > 0
      && (!validCount(data[offset + S_RECIPE_LENGTH], BLOB_BYTES)
        || !validCount(data[offset + S_ACQUISITION_LENGTH], BLOB_BYTES))) return 0;
    const header = link < 0 ? packedHeaderSize(data, offset) : SLOT_HEADER_F64;
    const end = offset + header + rows * RENDER_ROW_STRIDE + beams * RENDER_BEAM_STRIDE
      + tether * RENDER_TETHER_STRIDE + shots * RENDER_PROJECTILE_STRIDE;
    return end <= data.length ? end : 0;
  }

  function acceptTransfer(buffer) {
    if (!transferred || !(buffer instanceof ArrayBuffer) || buffer.byteLength % 8) return false;
    const data = new Float64Array(buffer);
    const publish = data[S_PUBLISH];
    if (!Number.isSafeInteger(publish) || publish < 0 || publish > PUBLISH_MASK
        || (receivedPublish >= 0 && ((publish - receivedPublish) & PUBLISH_MASK) > PUBLISH_MASK / 2)
        || publish === receivedPublish) return false;
    // Validate the whole message before recycling any previously accepted copy.
    let offset = 0, count = 0;
    do {
      const end = validTransfer(data, offset);
      if (!end || count === HISTORY_TICKS || data[offset + S_PUBLISH] !== ((publish - count) & PUBLISH_MASK)) return false;
      candidates[count++] = offset;
      const link = data[offset + S_TRANSFER_PREVIOUS];
      offset = link < 0 ? -link - 1 : link;
      if (offset !== 0 && offset !== end) return false;
    } while (offset);
    for (let i = 0; i < count; i++) {
      const q = (publish - i) & PUBLISH_MASK;
      const index = q % slotCount;
      const entry = writableCopy(index);
      readSlot(entry, data, candidates[i], index, q, true);
      entry.valid = true;
    }
    receivedPublish = publish;
    header[H_SEQ] = publish * 2;
    header[H_NEWEST] = publish;
    header[H_PUBLISHED] = cache[publish % slotCount].steps;
    releaseDetached();
    return true;
  }

  function validCount(value, maximum) { return Number.isInteger(value) && value >= 0 && value <= maximum; }

  /**
   * Collect the readable publishes newest-first (same epoch, strictly falling simTime, never the
   * writer's in-progress slot), reading only slot headers. Returns the count, or -1 when torn.
   */
  function collect(seq1) {
    const p = Atomics.load(header, H_NEWEST);
    if (!untorn(seq1, p)) return 0;
    let n = 0;
    let epoch = null, life = null;
    let lastTime = Infinity;
    for (let k = 0; k < HISTORY_TICKS; k++) {
      const q = (p - k) & PUBLISH_MASK;
      const index = q % slotCount;
      const entry = transferred ? cache[index] : null;
      const base = transferred ? 0 : index * stride;
      if ((entry ? entry.publish : slots[base + S_PUBLISH]) !== q) continue;
      const e = entry ? entry.epoch : slots[base + S_EPOCH];
      const l = entry ? entry.lifecycleGeneration : slots[base + S_LIFECYCLE];
      const t = entry ? entry.simTime : slots[base + S_SIM_TIME];
      if (epoch === null) { epoch = e; life = l; }
      else if (e !== epoch || l !== life || !(t < lastTime)) break;
      // Gate history, interpolation and pose selection together. A delayed
      // publication never consumes the display cursor, even after a transfer.
      if (prefixReady) {
        const combatEpoch = entry ? entry.combat?.epoch : slots[base + S_COMBAT];
        if (!prefixReady(entry ? entry.requiredDurableSequence : slots[base + S_REQUIRED_DURABLE],
            entry ? entry.ringSeq : slots[base + S_RING_SEQ], combatEpoch,
            combatEpoch ? (entry ? entry.combat.outcomeSequence : slots[base + S_OUTCOME]) : 0)) continue;
      }
      candidates[n] = q;
      candidateTimes[n] = t;
      lastTime = t;
      n++;
    }
    return n;
  }

  // Frame timing only. Read the same history as bracket(), newest first, without copying
  // body rows or consuming read()'s advancement signal. A lap over the oldest header
  // invalidates the whole sample, just as it would a fresh pose copy.
  function readFrameTicks(out) {
    const ticks = out.ticks ??= [];
    out.count = 0;
    for (let attempt = 0; attempt < READ_ATTEMPTS; attempt++) {
      const n = collect(Atomics.load(header, H_SEQ));
      if (!n) break;
      for (let i = 0; i < n; i++) {
        const index = candidates[i] % slotCount;
        const entry = transferred ? cache[index] : null;
        const base = index * stride;
        const stamp = ticks[i] ??= {};
        stamp.publish = candidates[i];
        stamp.simTime = candidateTimes[i];
        stamp.tick = entry ? entry.tick : slots[base + S_TICK];
        stamp.rate = entry ? entry.rate : slots[base + S_RATE];
        stamp.deadlineMs = entry ? entry.deadlineMs : slots[base + S_DEADLINE_MS];
        stamp.epoch = entry ? entry.epoch : slots[base + S_EPOCH];
        stamp.lifecycleGeneration = entry ? entry.lifecycleGeneration : slots[base + S_LIFECYCLE];
      }
      if (untorn(Atomics.load(header, H_SEQ), candidates[n - 1])) {
        out.count = n;
        break;
      }
    }
    return out;
  }

  /** Copy + validate the given publishes. True when every copy is proven untorn. */
  function acquire(a, b, timeA, timeB) {
    const rA = copySlot(a);
    const rB = b === a ? rA : copySlot(b);
    const seq2 = Atomics.load(header, H_SEQ);
    const ea = cache[a % slotCount];
    const eb = cache[b % slotCount];
    // A fresh copy must be proven untorn; a cached copy is private and was proven when made. The
    // header pass that chose this pair must agree with the copies (a lapped header read retries).
    const okA = rA !== COPY_MISSING && (rA === COPY_CACHED || untorn(seq2, a)) && ea.simTime === timeA;
    const okB = rB !== COPY_MISSING && (rB === COPY_CACHED || untorn(seq2, b)) && eb.simTime === timeB;
    if (okA && okB) {
      ea.valid = true;
      eb.valid = true;
      return true;
    }
    // Only a fresh copy can be torn; a validated private copy stays good.
    if (rA === COPY_FRESH) { ea.valid = false; ea.publish = -1; }
    if (rB === COPY_FRESH && b !== a) { eb.valid = false; eb.publish = -1; }
    return false;
  }

  /** latest(out) -> out { slot, epoch, rowsOverflowed, advanced } ; out.slot null until a tick lands. */
  function latest(out = {}, pair = false) {
    stats.reads++;
    let tore = false;
    for (let attempt = 0; attempt < READ_ATTEMPTS; attempt++) {
      const n = collect(Atomics.load(header, H_SEQ));
      if (n === 0) break;
      tore = true;
      const q = candidates[0];
      const i = pair && n > 1 && candidates[1] === ((q - 1) & PUBLISH_MASK) ? 1 : 0;
      if (acquire(candidates[i], q, candidateTimes[i], candidateTimes[0])) {
        if (pair) out.previous = i ? cache[candidates[i] % slotCount] : null;
        const slot = cache[q % slotCount];
        out.advanced = q !== (transferred ? displayedPublish : lastLatestPublish);
        out.slot = slot;
        out.epoch = slot.epoch;
        out.rowsOverflowed = Atomics.load(header, H_OVERFLOWED);
        out.torn = false;
        lastLatest = slot;
        lastLatestPublish = q;
        releaseDetached();
        return out;
      }
      stats.retries++;
    }
    if (lastLatest && !(lastLatest.valid && lastLatest.publish === lastLatestPublish)) lastLatest = null;
    if (tore) stats.tornSkips++;
    out.advanced = false;
    out.torn = tore;
    out.slot = pair && pose.snapshot.valid ? pose.snapshot : lastLatest;
    out.epoch = out.slot?.epoch ?? 0;
    out.rowsOverflowed = Atomics.load(header, H_OVERFLOWED);
    return out;
  }

  /**
   * bracket(renderTimeS, out) -> out { slotA, slotB, alpha, spanS, extraS, epoch }.
   * slotA is the older pose, slotB the newer; alpha = 1 + (renderTime - simB) / span, the fence's
   * poseSpanAlpha form. alpha is NOT clamped past the newest tick (alpha > 1, extraS > 0) so the
   * consumer applies resolveExtrapolationAlpha per row; before the oldest readable tick it is
   * clamped to 0. One readable tick gives slotA === slotB, alpha 1, spanS 0.
   */
  function bracket(renderTimeS, out = {}, selection = null) {
    stats.reads++;
    // The frame host chose these exact publications before input and reply service.
    // Do not retime a draw if the worker has since advanced or wrapped the ring.
    if (selection) {
      if (lastBracket?.selection === selection) {
        out.slotA = lastBracket.slotA;
        out.slotB = lastBracket.slotB;
        out.spanS = lastBracket.spanS;
        out.alpha = selection.alpha;
        out.epoch = lastBracket.epoch;
        out.extraS = 0;
        out.torn = false;
        return out;
      }
      const { publishA, publishB, timeA, timeB } = selection;
      if (publishA == null || publishB == null || !acquire(publishA, publishB, timeA, timeB)) return null;
      const slotA = cache[publishA % slotCount], slotB = cache[publishB % slotCount];
      if (slotA.tick !== selection.a || slotB.tick !== selection.b || slotA.epoch !== slotB.epoch
          || slotA.lifecycleGeneration !== slotB.lifecycleGeneration) return null;
      out.slotA = slotA;
      out.slotB = slotB;
      out.spanS = timeB - timeA;
      out.alpha = selection.alpha;
      out.epoch = slotB.epoch;
      out.extraS = 0;
      out.torn = false;
      lastBracket = { slotA, slotB, alpha: out.alpha, spanS: out.spanS, extraS: 0,
        epoch: out.epoch, publishA, publishB, selection };
      releaseDetached();
      return out;
    }
    let tore = false;
    for (let attempt = 0; attempt < READ_ATTEMPTS; attempt++) {
      const n = collect(Atomics.load(header, H_SEQ));
      if (n === 0) break;
      tore = true;
      // A non-finite render time draws the newest tick.
      const rt = Number.isFinite(renderTimeS) ? renderTimeS : candidateTimes[0];
      let ia = 0; // index of the newer slot (B) in candidates
      if (n > 1) {
        if (rt >= candidateTimes[0]) ia = 0;
        else {
          ia = n - 2;
          for (let k = 0; k < n - 1; k++) {
            if (rt >= candidateTimes[k + 1]) { ia = k; break; }
          }
        }
      }
      const qB = candidates[ia];
      const ib = n > 1 ? ia + 1 : ia;
      const qA = candidates[ib];
      if (!acquire(qA, qB, candidateTimes[ib], candidateTimes[ia])) { stats.retries++; continue; }
      const slotA = cache[qA % slotCount];
      const slotB = cache[qB % slotCount];
      const span = slotB.simTime - slotA.simTime;
      let alpha = 1;
      if (span > 0) {
        alpha = 1 + (rt - slotB.simTime) / span;
        if (!(alpha >= 0)) alpha = 0;
      }
      out.slotA = slotA;
      out.slotB = slotB;
      out.alpha = alpha;
      out.spanS = span > 0 ? span : 0;
      out.extraS = rt > slotB.simTime && ia === 0 ? rt - slotB.simTime : 0;
      out.epoch = slotB.epoch;
      out.torn = false;
      lastBracket = {
        slotA, slotB, alpha, spanS: out.spanS, extraS: out.extraS, epoch: out.epoch, publishA: qA, publishB: qB,
      };
      releaseDetached();
      return out;
    }
    if (lastBracket && !(lastBracket.slotA.valid && lastBracket.slotA.publish === lastBracket.publishA
      && lastBracket.slotB.valid && lastBracket.slotB.publish === lastBracket.publishB)) lastBracket = null;
    if (tore) stats.tornSkips++;
    if (lastBracket) {
      out.slotA = lastBracket.slotA; out.slotB = lastBracket.slotB; out.alpha = lastBracket.alpha;
      out.spanS = lastBracket.spanS; out.extraS = lastBracket.extraS; out.epoch = lastBracket.epoch;
      out.torn = tore;
      return out;
    }
    out.slotA = null; out.slotB = null; out.alpha = 1; out.spanS = 0; out.extraS = 0; out.epoch = 0; out.torn = tore;
    return out;
  }

  /** Build the id->row index from a copy's own rows and share it under its roster key. */
  function buildIndex(slot) {
    const index = new Map();
    const rows = slot.rows;
    for (let r = 0; r < slot.rowCount; r++) index.set(rows[r * RENDER_ROW_STRIDE], r);
    sharedIndex = index;
    sharedIndexKey = `${slot.epoch}:${slot.membership}`;
    sharedIndexRows = slot.rowCount;
    slot.index = index;
    slot.indexOwn = true;
    stats.indexBuilds++;
    return index;
  }

  /** O(1) sanity check that a shared index was built for a roster shaped like this copy's. */
  function sharedIndexFits(slot) {
    if (sharedIndexRows !== slot.rowCount) return false;
    if (slot.rowCount === 0) return true;
    const last = slot.rowCount - 1;
    return sharedIndex.get(slot.rows[0]) === 0
      && sharedIndex.get(slot.rows[last * RENDER_ROW_STRIDE]) === last;
  }

  /**
   * Row index of body `id` in a slot copy, or -1. With a generation (> 0) the row's life must match
   * exactly; a row whose generation is 0 (unstamped fixture body) matches only a 0/absent request.
   * A shared index that points at a row not holding `id` is stale (a roster key reused): it is
   * rebuilt once from this copy's own rows, never reported as a miss.
   */
  function rowOf(slot, id, generation) {
    if (!slot || !slot.valid) return -1;
    let index = slot.index;
    if (!index) {
      if (sharedIndex && sharedIndexKey === `${slot.epoch}:${slot.membership}` && sharedIndexFits(slot)) {
        index = sharedIndex;
        slot.index = index;
        slot.indexOwn = false;
      } else {
        index = buildIndex(slot);
      }
    }
    let row = index.get(id);
    if (row !== undefined && !slot.indexOwn
      && (row >= slot.rowCount || slot.rows[row * RENDER_ROW_STRIDE] !== id)) {
      stats.indexRepairs++;
      index = buildIndex(slot);
      row = index.get(id);
    }
    if (row === undefined || row >= slot.rowCount) return -1;
    const o = row * RENDER_ROW_STRIDE;
    if (slot.rows[o] !== id) return -1;
    if (generation != null && generation !== 0) {
      if (slot.rows[o + 1] !== generation) return -1;
    }
    return row;
  }

  /** A copy's group as { count, data, stride, overflowed } (data is the copy's own storage). */
  function groupOf(slot, out, count, data, stride, bit) {
    out.count = slot && slot.valid ? count : 0;
    out.data = data;
    out.stride = stride;
    out.overflowed = !!(slot && slot.valid && (slot.groupOverflow & bit));
    return out;
  }

  return {
    latest, acceptTransfer, readFrameTicks,
    /**
     * Retarget a transfer reader at an expansion candidate's sizes. Only the
     * lane's tagged candidate path calls this, before the candidate's first
     * transfer is routed here; the active reader is never resized in place.
     */
    setTransferCaps(sizes) {
      if (!transferred || !sizes) return false;
      const caps = resolveGroupCaps({
        beamCapacity: sizes.beams, tetherCapacity: sizes.tether, projectileCapacity: sizes.projectiles,
      });
      if (!(Number.isSafeInteger(sizes.rows) && sizes.rows > 0)) return false;
      const groups = groupsF64Of(caps);
      table.capacity = sizes.rows;
      table.beamCapacity = caps.beamCapacity;
      table.tetherCapacity = caps.tetherCapacity;
      table.projectileCapacity = caps.projectileCapacity;
      table.beamsF64 = groups.beams;
      table.tetherF64 = groups.tether;
      table.projectilesF64 = groups.projectiles;
      table.groupsF64 = groups.beams + groups.tether + groups.projectiles;
      return true;
    },
    setPrefixReady(predicate) { prefixReady = predicate; },
    // Pin both private copies before input, journal reads or an intervening
    // worker publication can recycle them. The fence reuses these at draw.
    retainFramePair(selection) { bracket(null, retained, selection); },
    completedSteps: () => Atomics.load(header, H_PUBLISHED),
    matchesRestore(slot, receipt) {
      if (!slot?.valid || !receipt || slot.epoch !== receipt.tableEpoch || slot.publish !== receipt.tablePublish
          || slot.tick !== receipt.tick || slot.playerId !== receipt.playerId
          || slot.playerOccupantGeneration !== receipt.playerGeneration) return false;
      const index = rowOf(slot, receipt.playerId, 0);
      return index >= 0 && slot.rows[index * RENDER_ROW_STRIDE + RENDER_ROW.OCCUPANT] === receipt.playerGeneration;
    },
    read(now) {
      const slot = latest(pose, true).slot;
      pose.advanced = !!slot && slot.publish !== displayedPublish;
      pose.snapshot = slot || empty;
      if (slot) {
        if (pose.advanced) {
          displayedPublish = slot.publish;
          slot.advancedAtMs = now;
        }
        slot.readAtMs = now;
      }
      return pose;
    },
    bracket,
    rowOf,
    /** Beams published with this tick (rows of RENDER_BEAM_STRIDE; COMBAT_DRAW_BEAM columns). */
    readBeams: (slot, out = {}) => groupOf(slot, out, slot ? slot.beamCount : 0,
      slot ? slot.beams : null, RENDER_BEAM_STRIDE, RENDER_GROUP_OVERFLOW.BEAMS),
    /** Tether polyline rows published with this tick (COMBAT_DRAW_ATTACHMENT columns). */
    readTether: (slot, out = {}) => groupOf(slot, out, slot ? slot.tetherCount : 0,
      slot ? slot.tether : null, RENDER_TETHER_STRIDE, RENDER_GROUP_OVERFLOW.TETHER),
    /** Projectile rows published with this tick (COMBAT_DRAW_ROW columns). */
    readProjectiles: (slot, out = {}) => groupOf(slot, out, slot ? slot.projectileCount : 0,
      slot ? slot.projectiles : null, RENDER_PROJECTILE_STRIDE, RENDER_GROUP_OVERFLOW.PROJECTILES),
    /**
     * Archetype id of body `id` from the same tick as its pose (column ARCHETYPE; an index into
     * archetypeKeys ARCHETYPE_NAMES), or 0 when the row is missing or the body is unnamed.
     */
    archetypeOf(slot, id, generation) {
      const row = rowOf(slot, id, generation);
      if (row < 0) return 0;
      const value = slot.rows[row * RENDER_ROW_STRIDE + RENDER_ROW.ARCHETYPE];
      return Number.isSafeInteger(value) && value > 0 ? value : 0;
    },
    /** Vitals of body `id` from the same tick as its pose: out { hull, shield, throttle, boost, reverse }, or null. */
    readVitals(slot, id, generation, out = {}) {
      const row = rowOf(slot, id, generation);
      if (row < 0) return null;
      const o = row * RENDER_ROW_STRIDE;
      const rows = slot.rows;
      out.hull = rows[o + RENDER_ROW.HULL];
      out.shield = rows[o + RENDER_ROW.SHIELD];
      out.throttle = rows[o + RENDER_ROW.THROTTLE];
      out.boost = rows[o + RENDER_ROW.BOOST];
      out.reverse = rows[o + RENDER_ROW.REVERSE];
      return out;
    },
    /**
     * Counted drops since the table was minted. Beams and tether drop whole groups; projectile rows
     * past the cap are dropped and counted per tick while the first rows still publish, and an
     * error tick (count 0, projectile overflow bit set) counts here too.
     */
    groupDrops: () => ({
      beams: Atomics.load(header, H_BEAM_DROPS),
      tether: Atomics.load(header, H_TETHER_DROPS),
      projectiles: Atomics.load(header, H_PROJECTILE_DROPS),
    }),
    /** Newest completed publish (cheap liveness probe; no copy). */
    peekPublish: () => Atomics.load(header, H_NEWEST),
    // Backpressure needs the producer's tick even while every drawable slot
    // waits on the consumer. Never expose its rows or consume read()'s cursor.
    peekSealedTick() {
      const publish = Atomics.load(header, H_NEWEST);
      const index = publish % slotCount;
      if (transferred) return cache[index].publish === publish ? cache[index].tick : null;
      const base = index * stride;
      if (slots[base + S_PUBLISH] !== publish) return null;
      const tick = slots[base + S_TICK];
      return untorn(Atomics.load(header, H_SEQ), publish) ? tick : null;
    },
    rowsOverflowed: () => Atomics.load(header, H_OVERFLOWED),
    getStats: () => ({ ...stats }),
  };
}

// Resolve one accepted RTB2 pose. Meshes request attitude as well as the
// planar pose that bands, sockets and HUD anchors share. Cell hints are valid
// only when the source ID still agrees with the local slot.
export function sampleRenderPose(reader, pair, id, occupant, out, full = false, cell = -1, alpha = pair.alpha) {
  const b = pair.slotB;
  if (!b) return null;
  const rb = b.rows;
  const ob = cell >= 0 && rb[cell] === id ? cell : reader.rowOf(b, id) * RENDER_ROW_STRIDE;
  if (ob < 0) return null;
  const R = RENDER_ROW;
  const life = rb[ob + R.OCCUPANT];
  if (occupant > 0 && occupant !== life) return null;
  const a = pair.slotA;
  const x = rb[ob + R.X], z = rb[ob + R.Z], rot = rb[ob + R.ROT];
  let t = Number.isFinite(alpha) ? clamp01(alpha) : 1;
  let ra = rb, oa = ob;
  if (t < 1 && a && a !== b && a.epoch === b.epoch && a.lifecycleGeneration === b.lifecycleGeneration
      && !(rb[ob + R.FLAGS] & RENDER_FLAG.NO_INTERPOLATION)) {
    const o = a.membership === b.membership ? ob : reader.rowOf(a, id) * RENDER_ROW_STRIDE;
    // A journal rebuild may change its generation without changing the body.
    if (o >= 0 && a.rows[o + R.OCCUPANT] === life
        && (life > 0 || a.rows[o + R.GENERATION] === rb[ob + R.GENERATION])) {
      const dx = x - a.rows[o + R.X], dz = z - a.rows[o + R.Z];
      const limit = 40 * Math.max(1, (pair.spanS || 0) * 60);
      if (dx * dx + dz * dz <= limit * limit) { ra = a.rows; oa = o; }
    }
  }
  if (ra === rb) {
    out.x = x; out.z = z; out.rot = rot;
    t = 1;
  } else {
    const ax = ra[oa + R.X], az = ra[oa + R.Z], ar = ra[oa + R.ROT];
    out.x = ax + (x - ax) * t;
    out.z = az + (z - az) * t;
    let d = (rot - ar) % (2 * Math.PI);
    if (d > Math.PI) d -= 2 * Math.PI;
    else if (d < -Math.PI) d += 2 * Math.PI;
    out.rot = ar + d * t;
  }
  if (!full) return out;
  const prev = 1 - t;
  out.y = ra[oa + R.Y] * prev + rb[ob + R.Y] * t;
  out.bank = ra[oa + R.BANK] * prev + rb[ob + R.BANK] * t;
  out.pitch = ra[oa + R.PITCH] * prev + rb[ob + R.PITCH] * t;
  out.free = (rb[ob + R.FLAGS] & RENDER_FLAG.FREE_ATTITUDE) !== 0;
  if (out.free) {
    if (!(ra[oa + R.FLAGS] & RENDER_FLAG.FREE_ATTITUDE)) { ra = rb; oa = ob; }
    const q = oa + R.QX, r = ob + R.QX;
    const dot = ra[q] * rb[r] + ra[q + 1] * rb[r + 1] + ra[q + 2] * rb[r + 2] + ra[q + 3] * rb[r + 3];
    const scale = dot < 0 ? -prev : prev;
    out.qx = ra[q] * scale + rb[r] * t;
    out.qy = ra[q + 1] * scale + rb[r + 1] * t;
    out.qz = ra[q + 2] * scale + rb[r + 2] * t;
    out.qw = ra[q + 3] * scale + rb[r + 3] * t;
  }
  return out;
}

// Pose interpolation and bounded legacy coast helpers.

const EXTRAPOLATION_MAX_HOPS = 24;
const EXTRAPOLATION_MAX_HOP_WU = 40;

/**
 * Span-normalized interpolation alpha for a previous->latest pair: the rendered moment is
 * latest.simTime + accumulator - fixedDt, so t = 1 + (accumulator - fixedDt) / span, clamped [0, 1].
 * Degenerate spans return the fallback alpha unchanged.
 */
export function poseSpanAlpha(latest, previous, accumulatorS, fixedDt, fallbackAlpha = 1) {
  if (!latest || !previous) return fallbackAlpha;
  const dt = Number.isFinite(fixedDt) && fixedDt > 0 ? fixedDt : 0;
  if (!(dt > 0)) return fallbackAlpha;
  const span = latest.simTime - previous.simTime;
  if (!Number.isFinite(span) || span <= 0) return fallbackAlpha;
  const acc = Number.isFinite(accumulatorS) ? accumulatorS : 0;
  const t = 1 + (acc - dt) / span;
  return t < 0 ? 0 : (t > 1 ? 1 : t);
}

/**
 * Drawn alpha for a previous->latest pose pair. Extrapolation is bounded relative to the pair's own
 * hop (clamped to 1 + 24 hops); a teleport-sized hop (> 40 wu per tick of span) draws the arriving
 * pose.
 */
export function resolveExtrapolationAlpha(alpha, prevX, prevZ, x, z, spanS = 0) {
  let t = Number.isFinite(alpha) ? alpha : 1;
  if (t < 0) t = 0;
  const dx = Number(x) - Number(prevX);
  const dz = Number(z) - Number(prevZ);
  if (!Number.isFinite(dx) || !Number.isFinite(dz)) return 1;
  const hop = Math.hypot(dx, dz);
  const span = Number.isFinite(spanS) && spanS > 0 ? spanS : 0;
  const teleportLimit = EXTRAPOLATION_MAX_HOP_WU * Math.max(1, span * 60);
  if (hop > teleportLimit) return 1;
  const maxT = 1 + EXTRAPOLATION_MAX_HOPS;
  return t > maxT ? maxT : t;
}
