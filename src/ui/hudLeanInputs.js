// HUD input record (lean presentation, track D step D1).
//
// The flight HUD used to run every family of its frame — reticle transform, G-LOC vignette,
// readouts, target card, cargo bar, power rail, mission tracker, context row, doctrine tells —
// whenever its clock fired, even when nothing it shows had changed. Each family already compared
// its DOM writes, so a settled frame wrote nothing, but it still paid the work that decides there
// is nothing to write: projections, string formatting, model reads, rail scans.
//
// The HUD fills ONE reused Float64Array each frame with the inputs its
// families read, quantised to what a pixel can show. Every family owns a contiguous slice of that
// array and remembers the slice it last painted from. A family runs only when:
//   - its slice differs from the slice it last painted from (a dirty bit), or
//   - its own animation is live (fades, timers, cooldowns, a held line), or
//   - it was invalidated (resize, settings, rebind, save restore, run end, returning from hidden),
//   - or, for families whose output also depends on state the record cannot see cheaply (text
//     built from missions, bindings, prices, hostile ranges), its quiet age reached maxQuietS.
// That last rule is the same bounded safety refresh the HUD already used for idle receipt
// placement: a missed input is stale for at most a moment, never forever.
//
// Integrators and edge detectors (the g-lag spring, G-LOC build-up, the shield-collapse edge,
// the recoil bloom decay, hull-hit tracking, kill-feed timers, safety alerts) are NOT families:
// they step every frame on raw values in hud.js. Only painting is gated here.
//
// Pure: no DOM, no THREE, no wall clock. The HUD advances the record's clock with its own frame dt.

/** Quantisation steps, in the units each family paints. */
export const HUD_QUANTA = Object.freeze({
  fraction: 1 / 200, // hull, shield, boost, heat
  speed: 0.5, // wu/s
  bearingDeg: 0.5,
  range: 1, // wu
  gLagPx: 0.25,
  bloom: 0.001,
  glocFraction: 0.001,
});

// ---- layout -----------------------------------------------------------------------------------
// Each family: its slots (in order) and the longest it may stay quiet without re-running.
const FAMILY_SPECS = [
  ['RETICLE', Infinity, ['gLagX', 'gLagY', 'bloom', 'reticleEl']],
  // glocActive: 0 = vignette off (no player / reduced motion), 1 = live but clear, 2 = live and
  // showing. The 1/2 split is what makes the last positive frame of a fade -> exactly zero always a
  // change: a fraction under half a quantum rounds to the same 0 as a clear screen, and without
  // the flag the zero branch (the one that arms the sleep timer) would never run.
  ['GLOC', Infinity, ['glocFraction', 'glocActive']],
  // The slow tether block's paint: HUD attention (hull hit, hostiles, run), the HUD job (hull,
  // line, selection, the opening tutorial card), the Swarm chrome, the tether readout, autofire.
  ['READOUTS', 0.5, [
    'hull', 'heat', 'hullHitRecent', 'autoFire', 'tetherActive', 'tetherLatching', 'tetherTarget',
    'runCode', 'swarmGlass', 'modeCode', 'contactVersion', 'viewportW', 'viewportH',
    'temporaryCircuit', 'readoutTarget', 'readoutActions', 'readoutObjectives',
    // The resolved attention word (calm / teach / fight), written by the readouts tick before its
    // gate: a hostile entering weapons range in Adventure is a change, not a 2 Hz catch-up.
    'attention',
  ]],
  // The card's SUBJECT, as engagedContactReadout picks it: the live selection, else the hull the
  // guns are on (the Massline owns fire control). The gun id and the divergence flag carry the
  // 'GUNS ON <name>' row.
  ['TARGET_CARD', 0.5, [
    'targetId', 'targetAlive', 'targetHull', 'targetShield', 'targetArmor', 'targetRange',
    'targetBearing', 'targetSurrendered', 'routeOwnsAttention', 'targetGunId', 'targetDivergent',
  ]],
  ['CARGO_BAR', 0.5, [
    'cargoUsed', 'cargoCap', 'cargoVersion', 'cargoRunCode', 'cargoSlots', 'cargoSlotCount', 'cargoTowed',
  ]],
  ['POWER_RAIL', 0.5, ['actionMask', 'heldPower', 'railTetherActive', 'railRunCode', 'railModeCode', 'powerVersion']],
  ['MISSION_TRACKER', 0.5, [
    'posX', 'posZ', 'trackerSpeed', 'navWaypoint', 'trackedMission', 'activeMissions', 'storyBeat',
    'simSecond', 'trackerModeCode', 'trackerRunCode', 'objectivesVersion',
    // The needle's other inputs, written by the tracker tick before its gate: the position of the
    // waypoint the needle last pointed at (nav, mission or corridor; a waypoint can follow a moving
    // body without changing identity) and, in the stern (racing) view, the camera yaw the bearing
    // is measured against.
    'navWpX', 'navWpZ', 'trackerYaw',
  ]],
  ['CONTEXT_ROW', 0.5, [
    'alertCards', 'toastCards', 'externalCaptions', 'captionShown', 'tellsLive', 'decisionOpen',
  ]],
  ['ORRERY_LABELS', Infinity, ['hullDef', 'hullName', 'promptDevice']],
  ['FLIGHT_TEXT', Infinity, ['speedText']],
  ['DOCTRINE_TELLS', Infinity, ['tellsLiveCount']],
];

const families = [];
const slotIndex = Object.create(null);
let slotCount = 0;
for (const [name, maxQuietS, slots] of FAMILY_SPECS) {
  const start = slotCount;
  for (const slot of slots) slotIndex[slot] = slotCount++;
  families.push(Object.freeze({ name, start, count: slots.length, maxQuietS }));
}

/** Family ids (indices into the record's family table). */
export const HUD_FAMILY = Object.freeze(Object.fromEntries(families.map((f, i) => [f.name, i])));
/** Slot ids (indices into the record's Float64Array). */
export const HUD_SLOT = Object.freeze({ ...slotIndex });
/** The family table: name, first slot, slot count, longest quiet age in seconds. */
export const HUD_FAMILIES = Object.freeze(families.slice());
export const HUD_SLOT_COUNT = slotCount;

/** Missing input. Comparable to itself (NaN is not), so an absent value settles like any other. */
export const HUD_MISSING = -Infinity;

/** Round `value` to a whole number of `step`s (stored as the step count). Non-finite reads as missing. */
export function quantiseHudInput(value, step) {
  const n = Number(value);
  if (!Number.isFinite(n)) return HUD_MISSING;
  return Math.round(n / step);
}

function fractionOf(value, max) {
  const v = Number(value);
  const m = Number(max);
  if (!Number.isFinite(v) || !(m > 0)) return HUD_MISSING;
  return quantiseHudInput(Math.max(0, Math.min(1, v / m)), HUD_QUANTA.fraction);
}

// Action verbs the power rail reacts to, in a fixed bit order. Objects contribute pressed/held,
// booleans contribute themselves.
const ACTION_OBJECT_VERBS = ['pull', 'shove', 'pin', 'bomb', 'rig'];
const ACTION_FLAG_VERBS = [
  'deployWell', 'deployRepulsor', 'deployMassSeed', 'chargeThrow', 'dropBomb',
  'chargeDetonate', 'toggleClearingCone', 'toggleSkimCollector', 'tetherFire', 'gyreSnare',
  'cloakToggle', 'boost',
];

/** Bitmask of the action states the power rail paints from. Allocation-free. */
export function hudActionMask(actions) {
  if (!actions || typeof actions !== 'object') return 0;
  let mask = 0;
  let bit = 1;
  for (let i = 0; i < ACTION_OBJECT_VERBS.length; i++) {
    const a = actions[ACTION_OBJECT_VERBS[i]];
    if (a && typeof a === 'object') {
      if (a.pressed === true) mask += bit;
      if (a.held === true) mask += bit * 2;
    } else if (a === true) mask += bit;
    bit *= 4;
  }
  const line = actions.massline;
  if (line && typeof line === 'object') {
    if (line.held === true) mask += bit;
    if (line.latch === true) mask += bit * 2;
    if (line.source != null) mask += bit * 4;
  }
  bit *= 8;
  for (let i = 0; i < ACTION_FLAG_VERBS.length; i++) {
    if (actions[ACTION_FLAG_VERBS[i]]) mask += bit;
    bit *= 2;
  }
  return mask;
}

function runCodeOf(run) {
  if (!run) return 0;
  const kind = run.kind === 'survival' ? 1 : (run.kind ? 2 : 0);
  const phase = run.phase;
  const phaseCode = phase === 'inactive' ? 1 : phase === 'ended' ? 2 : phase ? 3 + (PHASE_CODES.get(phase) ?? 0) : 0;
  return kind * 64 + phaseCode;
}
const PHASE_CODES = new Map([['combat', 1], ['intermission', 2], ['shop', 3], ['draft', 4], ['boss', 5], ['briefing', 6]]);

function modeCodeOf(state) {
  const mode = state && state.mode;
  const docked = state && state.ui && state.ui.docked ? 1 : 0;
  const code = mode === 'flight' ? 1 : mode ? 2 : 0;
  return code * 2 + docked;
}

// Standalone presenters have mixed text, exact ids and numbers, sometimes a shorter idle
// layout. Use the same changed/ran comparison as numeric families without coercing ids.
function sliceChanged(values, painted, start, count) {
  for (let i = start, end = start + count; i < end; i++) {
    if (!Object.is(values[i], painted[i])) return true;
  }
  return false;
}

export function createHudLeanSlice(capture) {
  let values = [];
  let painted = [];
  let previousCount = -1;
  return (state, view) => {
    const count = capture(values, state, view);
    if (count === previousCount && !sliceChanged(values, painted, 0, count)) return false;
    const old = painted;
    painted = values;
    values = old;
    previousCount = count;
    return true;
  };
}

/**
 * The record. `values` is refilled every frame; `painted` holds, per slot, the value its family
 * last ran from. `clock` is the HUD's own elapsed seconds (frame dt), so quiet ages are
 * deterministic and stop while the HUD is hidden.
 */
export function createHudLeanInputs() {
  const values = new Float64Array(HUD_SLOT_COUNT).fill(HUD_MISSING);
  const painted = new Float64Array(HUD_SLOT_COUNT).fill(HUD_MISSING);
  const lastRunAt = new Float64Array(families.length).fill(-Infinity);
  const forced = new Uint8Array(families.length).fill(1);
  const runs = new Uint32Array(families.length);
  const skips = new Uint32Array(families.length);
  // Ids (entity ids, waypoints, missions, elements) become small integers so they fit the array.
  // A WeakMap for objects so a retired element or entity is never retained by the record.
  const ids = new Map();
  const objectIds = new WeakMap();
  let nextId = 1;

  const record = {
    values,
    painted,
    clock: 0,

    /** Advance the record's clock by one HUD frame. */
    tick(dt) {
      if (Number.isFinite(dt) && dt > 0) record.clock += dt;
    },

    /** Write one slot. Values are already quantised (or are small integers/flags). */
    put(slot, value) {
      values[slot] = Number.isFinite(value) || value === HUD_MISSING ? value : HUD_MISSING;
    },

    /** Write one slot from a raw value and its quantum. */
    putQ(slot, raw, step) {
      values[slot] = quantiseHudInput(raw, step);
    },

    /** A stable small integer for an id or object (null/undefined -> 0). */
    intern(id) {
      if (id === null || id === undefined) return 0;
      if (typeof id === 'object' || typeof id === 'function') {
        let n = objectIds.get(id);
        if (n === undefined) { n = nextId++; objectIds.set(id, n); }
        return n;
      }
      let n = ids.get(id);
      if (n === undefined) {
        // Ids are bounded by what the HUD can show; a long session still must not grow forever.
        if (ids.size > 4096) ids.clear();
        n = nextId++;
        ids.set(id, n);
      }
      return n;
    },

    /** True when the family's slice differs from the slice it last ran from. */
    changed(family) {
      const f = families[family];
      return sliceChanged(values, painted, f.start, f.count);
    },

    /**
     * Should `family` run now? `live` is the family's own animation (fades, timers, cooldowns).
     * Counts a skip when the answer is no, so tests and diagnostics can see the gate.
     */
    due(family, live = false) {
      const f = families[family];
      const yes = forced[family] === 1 || live === true || record.changed(family)
        || record.clock - lastRunAt[family] >= f.maxQuietS;
      if (!yes) skips[family] += 1;
      return yes;
    },

    /** The family ran: remember the slice it ran from. */
    ran(family) {
      const f = families[family];
      for (let i = f.start, end = f.start + f.count; i < end; i++) painted[i] = values[i];
      lastRunAt[family] = record.clock;
      forced[family] = 0;
      runs[family] += 1;
    },

    /** Force one family to run on its next chance. */
    invalidate(family) { forced[family] = 1; },

    /** Force every family (resize, settings, rebind, save restore, run end, back from hidden). */
    invalidateAll() { forced.fill(1); },

    /** Bump a version slot (a counter an event owner increments). */
    bump(slot) { values[slot] = (values[slot] === HUD_MISSING ? 0 : values[slot]) + 1; },

    stats(family) {
      return { runs: runs[family], skips: skips[family], forced: forced[family] === 1 };
    },
  };
  return record;
}

/**
 * Fill the record's shared inputs from state, the player, the selected target and the HUD's own
 * view (`view` carries what only the HUD knows: reticle element, tether, viewport, lane counts).
 * The live HUD samples the context row on its own tick. Callers taking
 * a complete snapshot can fill both groups together.
 */
export function captureHudLeanInputs(record, state, player, target, view) {
  captureHudFrameInputs(record, state, player, target, view);
  captureHudContextInputs(record, view);
}

export function captureHudFrameInputs(record, state, player, target, view) {
  const S = HUD_SLOT;
  const Q = HUD_QUANTA;
  const p = player || null;
  const pl = (state && state.player) || null;

  // READOUTS
  record.put(S.hull, p ? fractionOf(p.hull, p.hullMax) : HUD_MISSING);
  record.putQ(S.heat, pl ? (pl.heat || 0) : 0, Q.fraction);
  const vx = p && p.vel ? Number(p.vel.x) || 0 : 0;
  const vz = p && p.vel ? Number(p.vel.z) || 0 : 0;
  const speed = Math.hypot(vx, vz);
  record.put(S.speedText, Math.round(speed));
  record.put(S.autoFire, state && state.input && state.input.autoFire ? 1 : 0);
  record.put(S.tetherActive, Number(view.tetherActive) || 0);
  record.put(S.tetherLatching, view.tetherLatching ? 1 : 0);
  record.put(S.tetherTarget, record.intern(view.tetherTarget));
  const runCode = runCodeOf(state && state.run);
  record.put(S.runCode, runCode);
  record.put(S.swarmGlass, view.swarmGlass ? 1 : 0);
  const modeCode = modeCodeOf(state);
  record.put(S.modeCode, modeCode);
  record.put(S.contactVersion, Number.isFinite(view.contactVersion) ? view.contactVersion : HUD_MISSING);
  record.put(S.viewportW, Math.round(view.viewportW || 0));
  record.put(S.viewportH, Math.round(view.viewportH || 0));
  record.put(S.temporaryCircuit, view.temporaryCircuit ? 1 : 0);
  record.put(S.readoutTarget, record.intern(pl ? pl.targetId : null));
  const actionMask = hudActionMask(state && state.input && state.input.actions);
  record.put(S.readoutActions, actionMask);
  record.put(S.readoutObjectives, record.values[S.objectivesVersion]);

  // TARGET_CARD
  const t = target || null;
  record.put(S.targetId, record.intern(view.targetId));
  record.put(S.targetAlive, t ? (t.alive === false ? 0 : 1) : HUD_MISSING);
  record.put(S.targetHull, t ? fractionOf(t.hull, t.hullMax) : HUD_MISSING);
  record.put(S.targetShield, t ? fractionOf(t.shield, t.shieldMax) : HUD_MISSING);
  record.put(S.targetArmor, t ? fractionOf(t.armor, t.armorMax) : HUD_MISSING);
  if (t && t.pos && p && p.pos) {
    const dx = (Number(t.pos.x) || 0) - (Number(p.pos.x) || 0);
    const dz = (Number(t.pos.z) || 0) - (Number(p.pos.z) || 0);
    record.putQ(S.targetRange, Math.hypot(dx, dz), Q.range);
    record.putQ(S.targetBearing, Math.atan2(dz, dx) * 180 / Math.PI, Q.bearingDeg);
  } else {
    record.put(S.targetRange, HUD_MISSING);
    record.put(S.targetBearing, HUD_MISSING);
  }
  record.put(S.targetSurrendered, view.targetSurrendered ? 1 : 0);
  record.put(S.routeOwnsAttention, state && state.nav && state.nav.waypoint ? 1 : 0);
  record.put(S.targetGunId, record.intern(view.targetGunId));
  record.put(S.targetDivergent, view.targetDivergent ? 1 : 0);

  // CARGO_BAR
  const cargo = pl && pl.cargo;
  record.putQ(S.cargoUsed, cargo ? cargo.usedVolume || 0 : 0, 0.01);
  record.putQ(S.cargoCap, cargo ? cargo.capVolume || 0 : 0, 0.01);
  record.put(S.cargoRunCode, runCode);
  record.put(S.cargoSlots, cargo && Array.isArray(cargo.slots) ? cargo.slots.length : HUD_MISSING);
  const slotCount = cargo ? Number(cargo.slotCount) : NaN;
  record.put(S.cargoSlotCount, Number.isFinite(slotCount) ? slotCount : HUD_MISSING);
  // What the Line tows (the hold line counts loose cargo on it): the towed body's id while latched.
  const tow = pl && pl.tether;
  record.put(S.cargoTowed, tow && tow.active && tow.targetId != null ? record.intern(tow.targetId) : 0);

  // The adapter refreshes the ring legend and socket bindings together.
  record.put(S.hullDef, record.intern(p?.data?.defId || p?.data?.shipId));
  record.put(S.hullName, record.intern(pl?.ownedShips?.[pl.activeShipIndex ?? 0]?.name));
  record.put(S.promptDevice, record.intern(state?.input?.promptDevice));

  // POWER_RAIL
  record.put(S.actionMask, actionMask);
  record.put(S.heldPower, record.intern(view.heldPower));
  record.put(S.railTetherActive, Number(view.tetherActive) || 0);
  record.put(S.railRunCode, runCode);
  record.put(S.railModeCode, modeCode);

  // MISSION_TRACKER
  record.putQ(S.posX, p && p.pos ? p.pos.x : HUD_MISSING, Q.range);
  record.putQ(S.posZ, p && p.pos ? p.pos.z : HUD_MISSING, Q.range);
  record.putQ(S.trackerSpeed, speed, Q.speed);
  // navWpX/navWpZ/trackerYaw are written by the tracker tick (it knows which waypoint it painted).
  record.put(S.navWaypoint, record.intern(state && state.nav ? state.nav.waypoint : null));
  record.put(S.trackedMission, record.intern(state && state.ui ? state.ui.trackedMissionId : null));
  const active = state && state.missions && state.missions.active;
  record.put(S.activeMissions, Array.isArray(active) ? active.length : 0);
  const beat = state && state.story ? Number(state.story.beatIndex) : NaN;
  record.put(S.storyBeat, Number.isFinite(beat) ? beat : HUD_MISSING);
  const simTime = state ? Number(state.simTime) : NaN;
  record.put(S.simSecond, Number.isFinite(simTime) ? Math.floor(simTime) : HUD_MISSING);
  record.put(S.trackerModeCode, modeCode);
  record.put(S.trackerRunCode, runCode);

  record.put(S.tellsLiveCount, view.tellsLive | 0);
}

export function captureHudContextInputs(record, view) {
  const S = HUD_SLOT;
  record.put(S.alertCards, view.alertCards | 0);
  record.put(S.toastCards, view.toastCards | 0);
  record.put(S.externalCaptions, view.externalCaptions | 0);
  record.put(S.captionShown, view.captionShown ? 1 : 0);
  record.put(S.tellsLive, view.tellsLive | 0);
  record.put(S.decisionOpen, view.decisionOpen ? 1 : 0);
}

/** The HUD-owned view object captureHudLeanInputs reads; reuse one per HUD. */
export function createHudLeanView() {
  return {
    tetherActive: false,
    tetherLatching: false,
    tetherTarget: null,
    swarmGlass: false,
    contactVersion: HUD_MISSING,
    viewportW: 0,
    viewportH: 0,
    temporaryCircuit: false,
    targetId: null,
    targetGunId: null,
    targetDivergent: false,
    targetStatusLive: false,
    targetSurrendered: false,
    heldPower: null,
    alertCards: 0,
    toastCards: 0,
    externalCaptions: 0,
    captionShown: false,
    tellsLive: 0,
    decisionOpen: false,
  };
}
