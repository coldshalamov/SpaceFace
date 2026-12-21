// One selection (sel.targeting S2). Tab picks a hostile, Shift-Tab picks an object, and the guns,
// the powers, the Line and the pointer all read that one choice (combat/aimPoint.js).
//
// Tab is the pilot's one-key "give me the thing that is shooting at me" (owner ruling 12-07, design
// call 12-13): a hostile on screen before any off the frame, the ones firing at the ship first, then
// the hull nearest the aim line; further presses walk that order; a press with no hostile in range
// says so on the HUD instead of doing nothing.
//
// `selectNext` / `selectTab` are PURE: they read the state and return the next pick plus the cycle
// record to keep, so the main thread can call them to predict the answer while the sim confirms on
// its next tick. Deterministic: sim time, distances and ids only. No rng, no wall clock.
//
// `tickSelection` is the sim side. It runs inside the autoTargetAssist system right after input,
// consumes `state.input.selectEdges` ({ kind: 'tab' | 'shiftTab' | 'break' | 'clear', x, z, seen? }), keeps
// `state.player.targetId` / `targetKind` / `selectCycle`, and walks to the next hostile when the
// locked hostile dies (objects never auto-advance). The old automatic acquisition is gone: a lock
// exists because the pilot pressed Tab, or because a stick-aim mode (G, an idle pad stick) needs a
// body to follow and asks for the nearest hostile.
import { SCANNER_CONTACT_RANGE } from '../systems/scannerReadModel.js';
import { isHostileForAI } from '../ai/engagementAuthority.js';
import { presentationAllowsPlayerFacingAction, presentationAllowsTargetLock } from '../core/presentationAdmission.js';
import { verbAcceptsType } from '../data/interactionDescriptorCatalog.js';
import { isPirateDisengaged } from '../systems/pirateDisengage.js';
import { bindSelection, concealedFromPlayer, selectionIsRecycled } from './targetIdentity.js';
import { MASSIVE_ANCHOR_MIN_MASS } from './masslineTargetScoring.js';
import { targetAssistScale } from './autoTargetMode.js';
import { occupantGenerationOf } from '../core/entity.js';
import { queryLane, queryTypes } from '../core/entityQuery.js';

/** A Tab pressed within this many sim seconds of the last one walks the same frozen list. */
export const SELECT_CYCLE_WINDOW_S = 2;
/** Stick-aim modes (G, an idle pad stick) ask for a body to follow this often (sim seconds). */
export const SELECT_STICK_REFRESH_S = 0.12;
/** A kill hands the lock to a hostile no farther than this from the ship (WU). */
export const HANDOFF_PLAYER_RANGE_WU = 900;
/** ... and no farther than this from the pointer (WU). Outside it the circle retracts. */
export const HANDOFF_POINTER_RANGE_WU = 450;

const OBJECT_TYPES = new Set(['asteroid', 'wreck', 'pickup', 'payload']);
const OBJECT_QUERY_TYPES = Object.freeze([...OBJECT_TYPES]);
const selectableScratch = [];

function playerOf(state) {
  return state && state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
}

function finite(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

function inRange(player, e) {
  const dx = e.pos.x - player.pos.x;
  const dz = e.pos.z - player.pos.z;
  return dx * dx + dz * dz <= SCANNER_CONTACT_RANGE * SCANNER_CONTACT_RANGE;
}

/** A ship or drone the pilot may lock as an enemy right now. */
export function isSelectableHostile(state, player, e) {
  if (!player || !player.pos || !e || e === player || e.alive === false || !e.pos) return false;
  if (e.type !== 'ship' && e.type !== 'drone') return false;
  if (!verbAcceptsType('target', e.type)) return false;
  if (!isHostileForAI(state, e, player)) return false;
  if (!presentationAllowsTargetLock(e, state)) return false;
  if (isPirateDisengaged(e)) return false;
  if (concealedFromPlayer(state, e)) return false;
  return inRange(player, e);
}

/** A free rock, wreck, pickup or cargo body the Line could throw. Never a landmark, station or gate. */
export function isSelectableObject(state, player, e) {
  if (!player || !player.pos || !e || e === player || e.alive === false || !e.pos) return false;
  // An authored World Site body (a mission payload, a site proxy) is selectable whatever its type,
  // once its presentation admits player-facing action.
  if (e.data && e.data.worldSiteTargetable === true) {
    return presentationAllowsPlayerFacingAction(e, state) && inRange(player, e);
  }
  if (!OBJECT_TYPES.has(e.type)) return false;
  if (e.data && (e.data.masslineTetherable === false || e.data.role === 'world_site_component'
    || e.data.role === 'world_site_collision')) return false;
  if (e.flags && e.flags.masslineTetherable === false) return false;
  if (e.physicsBody === false) return false;
  if (e.type === 'asteroid') {
    const mass = Number(e.mass);
    if (!(mass > 0) || mass >= MASSIVE_ANCHOR_MIN_MASS) return false;
  }
  if (!presentationAllowsTargetLock(e, state)) return false;
  return inRange(player, e);
}

function legal(state, kind, player, e) {
  return kind === 'object' ? isSelectableObject(state, player, e) : isSelectableHostile(state, player, e);
}

function bodyDistance(player, e) {
  return Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
}

// The entity map is the authority; entityList is a convenience view that can lag it (a frame or site body
// admitted through the index is in the map first). Hostiles are ship-like hulls; objects are
// the four selectable object types (world-site targetables are payload/wreck bodies). Map
// order preserves the prior entities.values() traversal; minimal list-only states keep list order.
function entityRows(state, kind) {
  const order = state.entities && typeof state.entities.values === 'function' ? 'map' : 'list';
  return kind === 'object'
    ? queryTypes(state, OBJECT_QUERY_TYPES, selectableScratch, order)
    : queryLane(state, 'shipLike', selectableScratch, order);
}

/** Legal bodies of one kind, ordered by distance from the ship then id. */
export function collectSelectable(state, kind) {
  const player = playerOf(state);
  const rows = [];
  if (!player || !player.pos) return rows;
  for (const e of entityRows(state, kind)) {
    if (legal(state, kind, player, e)) rows.push({ e, d: bodyDistance(player, e) });
  }
  rows.sort(compareRows);
  return rows;
}

function compareRows(a, b) {
  if (a.d !== b.d) return a.d - b.d;
  const ai = a.e.id;
  const bi = b.e.id;
  if (Number.isFinite(ai) && Number.isFinite(bi)) return ai - bi;
  const as = String(ai);
  const bs = String(bi);
  return as < bs ? -1 : as > bs ? 1 : 0;
}

function simNow(state) {
  return Number.isFinite(state && state.simTime) ? state.simTime : finite(state && state.tick) / 60;
}

/** True when `cycle` is the frozen walk selectNext continues: same kind, ids present, not yet expired. */
function liveCycle(cycle, kind, now) {
  return !!(cycle && cycle.kind === kind && Array.isArray(cycle.ids) && cycle.ids.length && now <= cycle.until);
}

function matchesLife(e, wanted) {
  return !wanted || !generationOf(e) || generationOf(e) === wanted;
}

function pressContacts(state, kind, pointer) {
  const rows = collectSelectable(state, kind);
  if (pointer?.pickId == null || !pointer.pickGeneration) return rows;
  return rows.filter(({ e }) => e.id !== pointer.pickId || matchesLife(e, pointer.pickGeneration));
}

function generationOf(e) {
  const g = occupantGenerationOf(e);
  return g == null || g === '' ? 0 : finite(g);
}

/**
 * Freeze the order, never the eligibility. Drop departures and replaced hull identities, and
 * append newcomers in rank order. If the current pick left or was replaced by a reused id,
 * start fresh with the best remaining contact.
 */
function walkCycle(k, cycle, now, rows) {
  const byId = new Map();
  for (let i = 0; i < rows.length; i++) byId.set(rows[i].e.id, rows[i].e);
  const prevGens = Array.isArray(cycle.gens) ? cycle.gens : null;
  const matchesSlot = (id, slot) => {
    const e = byId.get(id);
    if (!e) return false;
    const wantGen = prevGens ? prevGens[slot] : 0;
    if (wantGen != null && wantGen !== 0) {
      const liveGen = generationOf(e);
      if (liveGen !== 0 && liveGen !== wantGen) return false;
    }
    return true;
  };
  const current = cycle.ids[cycle.index];
  if (!matchesSlot(current, cycle.index)) return null;
  const ids = [];
  const gens = [];
  for (let i = 0; i < cycle.ids.length; i++) {
    const id = cycle.ids[i];
    if (!matchesSlot(id, i)) continue;
    const e = byId.get(id);
    byId.delete(id);
    ids.push(id);
    gens.push(generationOf(e));
  }
  for (const [id, e] of byId) {
    ids.push(id);
    gens.push(generationOf(e));
  }
  const index = (ids.indexOf(current) + 1) % ids.length;
  return { id: ids[index], kind: k, cycle: { kind: k, ids, gens, index, until: now + SELECT_CYCLE_WINDOW_S } };
}

/**
 * Merely tracking the player doesn't outrank a hull on the aim line.
 */
function threatTier(state, e) {
  const pid = state.playerId;
  const combat = e.data && e.data.combat;
  if (!combat || pid == null || (combat.targetId !== pid && combat.lockTarget !== pid)) return 1;
  const intent = e.data.intent;
  return intent && intent.fire === true ? 0 : 1;
}

/**
 * Tab cycles only what the pilot can see. Rank shooters first, then distance from the aim ray
 * (the nose with no pointer), then distance from the ship. If the frame is empty, keep just the
 * nearest sensor contact so another press can't send the pilot chasing a more distant arrow.
 * `seen` is the list of hostile ids that were on the glass when the key went down (stamped on the
 * edge by the input system); null means the picture is unknown and every hostile counts as seen.
 * Optional `seenGenerations` pins each seen id to the occupant generation observed at press time.
 */
export function rankHostilesForTab(state, pointer, seen = null, seenGenerations = null) {
  const contacts = pressContacts(state, 'hostile', pointer);
  const player = playerOf(state);
  if (!contacts.length || !player || !player.pos) return contacts;
  let rows = contacts;
  if (Array.isArray(seen)) {
    const seenMap = new Map(seen.map((id, i) => [id, seenGenerations?.[i]]));
    rows = contacts.filter(({ e }) => seenMap.has(e.id) && matchesLife(e, seenMap.get(e.id)));
    // The empty-frame fallback may use the closest off-screen contact, never
    // a replacement for a ship whose pictured generation we just rejected.
    if (!rows.length) {
      const nearest = contacts.find(({ e }) => !seenMap.has(e.id));
      return nearest ? [nearest] : [];
    }
  }
  const hasPointer = !!(pointer && Number.isFinite(pointer.x) && Number.isFinite(pointer.z));
  let ux = Math.cos(finite(player.rot));
  let uz = Math.sin(finite(player.rot));
  if (hasPointer) {
    const px = pointer.x - player.pos.x;
    const pz = pointer.z - player.pos.z;
    const len = Math.hypot(px, pz);
    if (len > 1e-6) { ux = px / len; uz = pz / len; }
  }
  for (const row of rows) {
    const e = row.e;
    row.tier = threatTier(state, e);
    const dx = e.pos.x - player.pos.x;
    const dz = e.pos.z - player.pos.z;
    const along = dx * ux + dz * uz;
    const off = along > 0 ? Math.abs(dx * uz - dz * ux) : row.d;
    row.cost = Math.max(0, off - Math.max(0, finite(e.radius)));
  }
  rows.sort((a, b) => a.tier - b.tier || a.cost - b.cost || compareRows(a, b));
  return rows;
}

/**
 * Tab's pick. Pure, like selectNext: `{ id, kind: 'hostile', cycle }`, id null when no hostile is
 * in sensor range. The first press takes the top of rankHostilesForTab; presses within
 * SELECT_CYCLE_WINDOW_S walk the list frozen at that press, in that order, wrapping.
 */
export function selectTab(state, pointer, cycle, seen = null, seenGenerations = null) {
  const player = playerOf(state);
  const now = simNow(state);
  if (!player || !player.pos) return { id: null, kind: 'hostile', cycle: null };
  const rows = rankHostilesForTab(state, pointer, seen, seenGenerations);
  if (liveCycle(cycle, 'hostile', now)) {
    const walked = walkCycle('hostile', cycle, now, rows);
    if (walked) return walked;
  }
  if (!rows.length) return { id: null, kind: 'hostile', cycle: null };
  const ids = rows.map((row) => row.e.id);
  const gens = rows.map((row) => generationOf(row.e));
  return { id: ids[0], kind: 'hostile', cycle: { kind: 'hostile', ids, gens, index: 0, until: now + SELECT_CYCLE_WINDOW_S } };
}

/**
 * The next selection. `kind` is 'hostile' or 'object'; `pointer` is the pointer's world point
 * ({x, z}) or null; `cycle` is the record the last call returned (state.player.selectCycle).
 * Returns { id, kind, cycle }: id is null when nothing is selectable (cycle is then null).
 * The first press takes the body nearest the pointer (the ship when there is no pointer); presses
 * within SELECT_CYCLE_WINDOW_S walk the list frozen at the first press, wrapping. This is the
 * Shift-Tab, pad-flick and kill hand-off pick; a hostile Tab press uses selectTab's threat order.
 * `coneDeg` (optional, degrees) narrows a fresh pick to the bodies whose bearing from the ship is
 * within coneDeg/2 of the bearing to `pointer` — the pad flick's directional pick. With no body
 * in the cone it falls through to the same nearest-the-pointer pick over all rows.
 */
export function selectNext(state, kind, pointer, cycle, coneDeg) {
  if (kind === 'pick') {
    if (!pointer || !Number.isFinite(pointer.x) || !Number.isFinite(pointer.z))
      return { id: null, kind: null, cycle: null };
    const player = playerOf(state);
    if (pointer.pickId != null && state?.entities?.get) {
      const picked = state.entities.get(pointer.pickId);
      const wantGen = pointer.pickGeneration != null ? finite(pointer.pickGeneration) : 0;
      const liveGen = picked ? generationOf(picked) : 0;
      if (!picked || picked.alive === false || (wantGen !== 0 && liveGen !== 0 && liveGen !== wantGen)) {
        return { id: null, kind: null, cycle: null };
      }
      if (isSelectableHostile(state, player, picked)) return { id: picked.id, kind: 'hostile', cycle: null };
      if (isSelectableObject(state, player, picked)) return { id: picked.id, kind: 'object', cycle: null };
    }
    let best = null;
    for (const candidateKind of ['hostile', 'object']) {
      for (const row of collectSelectable(state, candidateKind)) {
        const d = Math.hypot(row.e.pos.x - pointer.x, row.e.pos.z - pointer.z);
        if (d <= 40 && (!best || d < best.d)) best = { id: row.e.id, kind: candidateKind, d };
      }
    }
    return best ? { id: best.id, kind: best.kind, cycle: null } : { id: null, kind: null, cycle: null };
  }
  const k = kind === 'object' ? 'object' : 'hostile';
  const player = playerOf(state);
  if (!player || !player.pos) return { id: null, kind: k, cycle: null };
  return selectNextFromRows(state, k, pointer, cycle, coneDeg, pressContacts(state, k, pointer));
}

/**
 * Score rows already gathered for this decision (pressContacts). Gathering stays separate so
 * applyEdge's Shift-Tab step-off scores the one gather twice instead of enumerating the roster
 * again. Rows are entity refs read live; they are never kept for a later decision — every
 * public entry gathers fresh, so a death or revival between decisions is always seen.
 * `player` must already be validated by the caller.
 */
function selectNextFromRows(state, k, pointer, cycle, coneDeg, rows) {
  const player = playerOf(state);
  const now = simNow(state);
  if (liveCycle(cycle, k, now)) {
    const walked = walkCycle(k, cycle, now, rows);
    if (walked) return walked;
  }
  if (!rows.length) return { id: null, kind: k, cycle: null };
  const hasPointer = !!(pointer && Number.isFinite(pointer.x) && Number.isFinite(pointer.z));
  const ax = hasPointer ? pointer.x : player.pos.x;
  const az = hasPointer ? pointer.z : player.pos.z;
  // Cone narrowing (pad flick): only bodies inside the cone compete; none inside keeps the
  // unrestricted nearest-the-pointer pick below as the fallback.
  const coneCos = (hasPointer && Number.isFinite(coneDeg) && coneDeg > 0)
    ? Math.cos((coneDeg / 2) * Math.PI / 180) : null;
  let pdx = 0;
  let pdz = 0;
  let plen = 0;
  if (coneCos != null) {
    pdx = ax - player.pos.x;
    pdz = az - player.pos.z;
    plen = Math.hypot(pdx, pdz);
    if (!(plen > 1e-9)) { pdx = 0; pdz = 0; }
  }
  let best = -1;
  let bestCost = Infinity;
  for (let pass = 0; pass < 2 && best < 0; pass++) {
    for (let i = 0; i < rows.length; i++) {
      const e = rows[i].e;
      if (pass === 0 && coneCos != null && plen > 1e-9) {
        const dx = e.pos.x - player.pos.x;
        const dz = e.pos.z - player.pos.z;
        const len = Math.hypot(dx, dz);
        if (!(len > 1e-9) || (dx * pdx + dz * pdz) / (len * plen) < coneCos) continue;
      }
      const cost = Math.max(0, Math.hypot(e.pos.x - ax, e.pos.z - az) - Math.max(0, finite(e.radius)));
      if (cost < bestCost) { bestCost = cost; best = i; }
    }
    if (best < 0) bestCost = Infinity;
  }
  const ids = rows.map((row) => row.e.id);
  const gens = rows.map((row) => generationOf(row.e));
  return { id: ids[best], kind: k, cycle: { kind: k, ids, gens, index: best, until: now + SELECT_CYCLE_WINDOW_S } };
}

/**
 * The kill hand-off (feel-frame 31): when the locked hostile dies, the lock blooms on the next
 * hostile near where the pilot is aiming — same instant, no re-press. Pure: reads the state and
 * returns the pick `{ id, kind, cycle }` or null. The pick must be within HANDOFF_PLAYER_RANGE_WU
 * of the ship and HANDOFF_POINTER_RANGE_WU of the pointer; objects never hand off (the caller only
 * asks for this on a hostile lock). `pointerWorld` is the one sim aim point (aimPoint.js), or the
 * stick aim for a pad; when absent the pointer is the ship. Never hands off onto a reused `deadId`.
 */
export function handoffAfterKill(state, deadId, pointerWorld) {
  const player = playerOf(state);
  if (!player || !player.pos) return null;
  const rows = collectSelectable(state, 'hostile').filter(({ e }) => e.id !== deadId);
  if (!rows.length) return null;
  const hasPointer = !!(pointerWorld && Number.isFinite(pointerWorld.x) && Number.isFinite(pointerWorld.z));
  const px = hasPointer ? pointerWorld.x : player.pos.x;
  const pz = hasPointer ? pointerWorld.z : player.pos.z;
  let best = -1;
  let bestCost = Infinity;
  for (let i = 0; i < rows.length; i++) {
    const e = rows[i].e;
    const cost = Math.max(0, Math.hypot(e.pos.x - px, e.pos.z - pz) - Math.max(0, finite(e.radius)));
    if (cost < bestCost) { bestCost = cost; best = i; }
  }
  if (best < 0) return null;
  const e = rows[best].e;
  if (!e || !e.pos) return null;
  if (bodyDistance(player, e) > HANDOFF_PLAYER_RANGE_WU) return null;
  if (Math.hypot(e.pos.x - px, e.pos.z - pz) > HANDOFF_POINTER_RANGE_WU) return null;
  const now = simNow(state);
  const ids = rows.map((row) => row.e.id);
  const gens = rows.map((row) => generationOf(row.e));
  return { id: e.id, kind: 'hostile', cycle: { kind: 'hostile', ids, gens, index: best, until: now + SELECT_CYCLE_WINDOW_S } };
}

// ---------------------------------------------------------------------------------------------
// Sim side

const memoByState = new WeakMap();

function memoFor(state) {
  let m = memoByState.get(state);
  if (!m) { m = { id: null, gen: 0, kind: null, nextStickAt: 0, lockedByEdge: false, since: 0, heldByLine: false }; memoByState.set(state, m); }
  return m;
}

// A Pin can offer a pivot for the next Rope press without stealing a hostile lock.
// A staked enemy keeps its gun lead and hands the lock on when it dies.
export function selectRopePivot(state, entity, ownerId) {
  if (!state.player || ownerId !== state.playerId || entity?.id == null || entity.id === ownerId
      || entity.alive === false || state.entities.get(entity.id) !== entity) return;
  const player = playerOf(state);
  const current = state.entities.get(state.player.targetId);
  if (current && current !== entity && current.alive !== false && !selectionIsRecycled(state, current)
      && kindOfBody(state, player, current) === 'hostile') return;
  writeSelection(state, memoFor(state), entity.id, kindOfBody(state, player, entity), null);
}

function kindOfBody(state, player, e) {
  if (!e) return null;
  if ((e.type === 'ship' || e.type === 'drone') && isHostileForAI(state, e, player)) return 'hostile';
  return 'object';
}

function syncAimLeadIdentity(state, id, entity, kind) {
  const rec = state?.player?.aimLead;
  if (!rec || typeof rec !== 'object') return;
  const nextGen = entity ? (occupantGenerationOf(entity) ?? null) : null;
  const changed = rec.targetId !== id || rec.targetGeneration !== nextGen;
  if (id == null) {
    rec.targetId = null;
    rec.targetGeneration = null;
    rec.kind = null;
    rec.targetX = null;
    rec.targetZ = null;
    rec.dx = 0;
    rec.dz = 0;
    rec.valid = false;
    return;
  }
  rec.targetId = id;
  rec.targetGeneration = nextGen;
  rec.kind = kind;
  rec.targetX = entity?.pos ? entity.pos.x : null;
  rec.targetZ = entity?.pos ? entity.pos.z : null;
  if (changed) {
    rec.dx = 0;
    rec.dz = 0;
    rec.valid = false;
  }
}

function writeSelection(state, memo, id, kind, cycle) {
  const p = state.player;
  const e = id == null ? null : state.entities.get(id);
  const nextGen = e ? generationOf(e) : 0;
  if (state.ui && state.ui.componentSelection) {
    const comp = state.ui.componentSelection;
    const sameReplaced = (memo.id === id && memo.gen !== 0 && nextGen !== 0 && nextGen !== memo.gen)
      || (comp.occupantGeneration != null && nextGen !== 0 && comp.occupantGeneration !== nextGen);
    if (comp.targetId !== id || sameReplaced) {
      state.ui.componentSelection = null;
    }
  }
  p.targetId = id;
  p.targetKind = id == null ? null : kind;
  p.selectCycle = cycle || null;
  if (state.ui && state.ui.objectSelection != null) state.ui.objectSelection = null;
  bindSelection(state);
  syncAimLeadIdentity(state, id, e, id == null ? null : kind);
  memo.id = id;
  memo.gen = nextGen;
  memo.kind = id == null ? null : kind;
  memo.lockedByEdge = false;
  memo.since = state.tick | 0;
  memo.heldByLine = false;
}

/**
 * Forget the selection memo when a body is recycled. The recycler writes player.targetId itself
 * (the kill hand-off); without this the next tick would still see the dead id in its memo and try
 * the hand-off a second time, after the pointer moved. Only the memo for `deadId` is dropped, so a
 * different lock written by input in between is kept.
 */
export function forgetSelection(state, deadId) {
  if (deadId == null) return;
  if (state?.player?.aimLead?.targetId === deadId) {
    syncAimLeadIdentity(state, null, null, null);
  }
  const memo = memoByState.get(state);
  if (!memo || memo.id !== deadId) return;
  memo.id = null;
  memo.gen = 0;
  memo.kind = null;
}

// A selected object is spent once the pilot's own power has sent it away: the Line let go of it (a
// throw, a cut, a snap) or a telekinesis cast threw it. The Line refuses an out-of-reach selection
// rather than roping some other body, so a spent rock left selected would refuse every F after the
// throw that sent it off. Reads the tether and the cast record from the previous step.
function objectSelectionSpent(state, memo, id) {
  const line = state.player.tether;
  if (line && line.active === true && line.targetId === id) {
    memo.heldByLine = true;
    return false;
  }
  if (memo.heldByLine) return true;
  const tk = state.player.telekinesis;
  const cast = tk && tk.lastCast;
  return !!(cast && Array.isArray(cast.ids) && finite(cast.tick, -1) >= memo.since && cast.ids.includes(id));
}

/** True while the current selection was made by a player press (Tab, pad lock, touch lock), not by an auto handoff, auto-fire or an adopted write. */
export function selectionMadeByPlayerEdge(state) {
  const memo = memoByState.get(state);
  return !!memo && memo.lockedByEdge === true && memo.id != null && memo.id === state?.player?.targetId;
}

function applyEdge(state, memo, player, edge, onHostileLock, onNoneInReach) {
  const inp = state.input;
  const kind = edge && edge.kind;
  if (kind === 'pick') {
    const pick = selectNext(state, 'pick', edge, null);
    writeSelection(state, memo, pick.id, pick.kind, null);
    memo.lockedByEdge = pick.id != null;
    if (inp) {
      inp.targetAssistDisabled = pick.id == null;
      if (pick.id == null && inp.autoAim) inp.autoAim = null;
    }
  } else if (kind === 'tab' || kind === 'shiftTab') {
    const want = kind === 'tab' ? 'hostile' : 'object';
    const pointer = Number.isFinite(edge.x) && Number.isFinite(edge.z) ? edge : null;
    const cycle = state.player.selectCycle;
    const now = simNow(state);
    // A fresh Tab takes the top threat even if a hand-off already selected it. Shift-Tab
    // steps past the current object when the pointer would pick that same body again.
    const walking = liveCycle(cycle, want, now);
    // A cone edge (the pad flick) is a fresh directional pick, never a cycle walk, and it keeps
    // its pick even when that body is already locked — flicking at it again means that one.
    const coneDeg = Number.isFinite(edge.coneDeg) && edge.coneDeg > 0 ? edge.coneDeg : null;
    // What the pilot could see when the key went down (stamped by the input system).
    const seen = Array.isArray(edge.seen) ? edge.seen : null;
    const seenGenerations = Array.isArray(edge.seenGenerations) ? edge.seenGenerations : null;
    // One gather for this edge's decision: a Shift-Tab step-off below re-scores the same rows
    // instead of enumerating the roster a second time. Nothing mutates between the two picks
    // (both are pure reads; the write lands after), so the reused rows answer identically.
    let decisionRows = null;
    const next = (from) => {
      if (want === 'hostile') return selectTab(state, pointer, from, seen, seenGenerations);
      if (decisionRows === null) decisionRows = pressContacts(state, want, pointer);
      return selectNextFromRows(state, want, pointer, from, null, decisionRows);
    };
    let pick = coneDeg != null ? selectNext(state, want, pointer, null, coneDeg) : next(cycle);
    if (pick.id == null) {
      // Nothing of that kind in reach: the lock stays as it is, and the HUD says so.
      onNoneInReach?.(want);
      return;
    }
    if (kind === 'shiftTab' && !walking && coneDeg == null && pick.id === state.player.targetId) {
      // Step off the pick's own cycle: the next body in the frozen walk, or the same id when it is
      // the only one.
      const stepped = next(pick.cycle);
      if (stepped.id != null) pick = stepped;
    }
    writeSelection(state, memo, pick.id, pick.kind, pick.cycle);
    if (kind === 'tab' && pick.id != null) onHostileLock?.();
    memo.lockedByEdge = true;
    if (inp) inp.targetAssistDisabled = false;
  } else if (kind === 'break' || kind === 'clear') {
    writeSelection(state, memo, null, null, null);
    // A cleared lock stays cleared: the stick-aim refresh below honours this until the next Tab.
    if (inp) {
      inp.targetAssistDisabled = true;
      if (inp.autoAim) inp.autoAim = null;
    }
  }
}

function bodyGone(state, memo) {
  if (memo.id == null) return false;
  const e = state.entities.get(memo.id);
  if (!e || e.alive === false) return true;
  const gen = occupantGenerationOf(e);
  return memo.gen !== 0 && gen != null && finite(gen) !== memo.gen;
}

/**
 * Per-tick selection upkeep. Call once per sim step, in flight, after input has published its edges.
 * `onHostileLock()` runs when a Tab lands a lock; `onNoneInReach(kind)` when a Tab ('hostile') or a
 * Shift-Tab ('object') found nothing of its kind in sensor range, so the HUD can say so.
 */
export function tickSelection(state, onHostileLock, onNoneInReach) {
  if (!state || !state.player || !state.entities) return;
  const player = playerOf(state);
  if (!player || !player.pos) return;
  const memo = memoFor(state);
  const inp = state.input;
  const now = simNow(state);

  const edges = inp && inp.selectEdges;
  if (Array.isArray(edges) && edges.length) {
    for (let i = 0; i < edges.length; i++) applyEdge(state, memo, player, edges[i], onHostileLock, onNoneInReach);
  }

  // An expired cycle is dropped so the next Tab starts fresh from the threat order.
  const cycle = state.player.selectCycle;
  if (cycle && !(now <= cycle.until)) state.player.selectCycle = null;

  const id = state.player.targetId == null ? null : state.player.targetId;
  if (id != null) {
    const e = state.entities.get(id);
    const liveGen = e ? generationOf(e) : 0;
    const memoMismatch = !!(e && memo.id === id && memo.gen !== 0 && liveGen !== 0 && liveGen !== memo.gen);
    const recycled = !!(e && (memoMismatch || selectionIsRecycled(state, e)));
    if (!e || e.alive === false || recycled) {
      // The selected body died, was removed, or its numeric id was recycled to a new occupant.
      // Never follow a reused id: release it, and hand off only a known hostile onto another live hostile.
      const deadId = id;
      const wasHostile = (memo.id === id ? memo.kind : state.player.targetKind) === 'hostile';
      writeSelection(state, memo, null, null, null);
      if (wasHostile) {
        const pick = handoffAfterKill(state, deadId, inp && inp.aimWorld);
        if (pick) writeSelection(state, memo, pick.id, pick.kind, null);
      }
      return;
    }
    if (memo.id !== id) {
      // Someone else wrote the selection (a saved lock, onboarding, the fold writer): adopt it.
      const kind = kindOfBody(state, player, e);
      memo.id = id;
      memo.gen = liveGen;
      memo.kind = kind;
      memo.lockedByEdge = false;
      memo.since = state.tick | 0;
      memo.heldByLine = false;
    }
    if (memo.kind === 'hostile' && memo.id === id && !(e.pos && Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) <= SCANNER_CONTACT_RANGE)) {
      // A hostile that left sensor range is a lost track: the lock moves on to the next hostile.
      writeSelection(state, memo, null, null, null);
      advanceHostile(state, memo, player);
      return;
    }
    if (memo.kind === 'object' && memo.id === id && objectSelectionSpent(state, memo, id)) {
      // Spent, not cleared by the pilot: assist and stick-aim stay as they were.
      writeSelection(state, memo, null, null, null);
      return;
    }
    state.player.targetKind = memo.kind;
    return;
  }

  // No selection now. If one was held and its body is gone, it was a kill or a removal.
  if (memo.id != null) {
    const deadId = memo.id;
    const gone = bodyGone(state, memo);
    const wasHostile = memo.kind === 'hostile';
    memo.id = null; memo.gen = 0; memo.kind = null;
    if (state.player.targetKind != null) state.player.targetKind = null;
    if (gone && wasHostile) {
      const pick = handoffAfterKill(state, deadId, inp && inp.aimWorld);
      if (pick) { writeSelection(state, memo, pick.id, pick.kind, null); return; }
    }
  } else if (state.player.targetKind != null) {
    state.player.targetKind = null;
  }

  // Stick-aim modes (G combat stick, an idle pad stick) have no pointer to aim with, so they ask
  // for the nearest hostile. A pilot who cleared the lock (assist off) is left alone.
  if (inp && (inp.autoFire === true || inp.aimFromIdleStick === true)
    && inp.targetAssistDisabled !== true && targetAssistScale(state) > 0 && now >= memo.nextStickAt) {
    memo.nextStickAt = now + SELECT_STICK_REFRESH_S;
    advanceHostile(state, memo, player);
  }
}

function advanceHostile(state, memo, player) {
  const rows = collectSelectable(state, 'hostile');
  if (!rows.length) return;
  const e = rows[0].e;
  writeSelection(state, memo, e.id, 'hostile', null);
  void player;
}
