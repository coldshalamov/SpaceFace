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
import { finite } from '../core/math.js';
import { SCANNER_CONTACT_RANGE } from '../systems/scannerReadModel.js';
import { isHostileForAI } from '../ai/hostility.js';
import { presentationAllowsPlayerFacingAction, presentationAllowsTargetLock } from '../core/presentationAdmission.js';
import { verbAcceptsType } from '../data/interactionDescriptorCatalog.js';
import { isPirateDisengaged } from '../ai/doctrine.js';
import { bindSelection, concealedFromPlayer, selectionIsRecycled } from './targetIdentity.js';
import { MASSIVE_ANCHOR_MIN_MASS } from './masslineTargetScoring.js';
import { targetAssistScale } from './autoTargetMode.js';
import { occupantGenerationOf } from '../core/entity.js';
import { queryLane, queryTypes } from '../core/entityQuery.js';
import { bodyOf, isRowId, lightGrabOf } from '../core/battle/lightGrab.js';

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

function inRange(player, e) {
  const dx = e.pos.x - player.pos.x;
  const dz = e.pos.z - player.pos.z;
  return dx * dx + dz * dz <= SCANNER_CONTACT_RANGE * SCANNER_CONTACT_RANGE;
}

/** A ship or drone the pilot may lock as an enemy right now. */
export function isSelectableHostile(state, player, e) {
  if (!player || !player.pos || !e || e === player || e.alive === false || !e.pos) return false;
  if (e.type !== 'ship' && e.type !== 'drone') return false;
  if (!inRange(player, e) || !verbAcceptsType('target', e.type)) return false;
  if (!isHostileForAI(state, e, player)) return false;
  if (!presentationAllowsTargetLock(e, state)) return false;
  return !isPirateDisengaged(e) && !concealedFromPlayer(state, e);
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

// Swarm rows offered to a lock: the nearest to the ship and the ones by the pointer. A Tab list of five hundred
// is no list, and each press would make five hundred records. Chosen, for the owner to judge.
export const ROW_PICKS_SHIP = 24;
export const ROW_PICKS_POINTER = 8;
const ROW_POINTER_WU = 200;

/** The enemy rows a press may lock: the same set the input system stamps as seen. */
export function selectableRows(state, player, pointer = null) {
  const rows = lightGrabOf(state);
  if (!rows || !player?.pos) return [];
  const found = rows.hostiles(player.pos.x, player.pos.z, SCANNER_CONTACT_RANGE, ROW_PICKS_SHIP);
  for (const row of rows.hostiles(pointer?.x, pointer?.z, ROW_POINTER_WU, ROW_PICKS_POINTER)) {
    if (!found.includes(row)) found.push(row);
  }
  return found.filter((e) => isSelectableHostile(state, player, e));
}

/** Legal bodies of one kind, ordered by distance from the ship then id. */
export function collectSelectable(state, kind, pointer = null) {
  const player = playerOf(state);
  const rows = [];
  if (!player || !player.pos) return rows;
  for (const e of entityRows(state, kind)) {
    if (legal(state, kind, player, e)) rows.push({ e, d: bodyDistance(player, e) });
  }
  if (kind === 'hostile') for (const e of selectableRows(state, player, pointer)) rows.push({ e, d: bodyDistance(player, e) });
  rows.sort(compareRows);
  return rows;
}

function compareRows(a, b) {
  if (a.d !== b.d) return a.d - b.d;
  return compareIds(a.e.id, b.e.id);
}

function compareIds(ai, bi) {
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
  const current = wanted && generationOf(e);
  return !current || current === wanted;
}

function pressContacts(state, kind, pointer) {
  const rows = collectSelectable(state, kind, pointer);
  if (pointer?.pickId == null || !pointer.pickGeneration) return rows;
  return rows.filter(({ e }) => e.id !== pointer.pickId || matchesLife(e, pointer.pickGeneration));
}

function generationOf(e) {
  const g = occupantGenerationOf(e);
  return g == null || g === '' ? 0 : finite(g);
}

function startCycle(rows, kind, index, now) {
  const ids = [];
  const gens = [];
  for (const { e } of rows) {
    ids.push(e.id);
    gens.push(generationOf(e));
  }
  return { id: ids[index], kind, cycle: { kind, ids, gens, index, until: now + SELECT_CYCLE_WINDOW_S } };
}

/**
 * Freeze the order, never the eligibility. Drop departures and replaced hull identities, and
 * append newcomers in rank order. If the current pick left or was replaced by a reused id,
 * start fresh with the best remaining contact.
 */
function walkCycle(k, cycle, now, rows) {
  const byId = new Map();
  for (const { e } of rows) byId.set(e.id, generationOf(e));
  const prevGens = Array.isArray(cycle.gens) ? cycle.gens : null;
  const matchesSlot = (id, slot) => {
    const live = byId.get(id);
    const wanted = prevGens?.[slot];
    return live != null && (wanted == null || wanted === 0 || live === 0 || live === wanted);
  };
  const current = cycle.ids[cycle.index];
  if (!matchesSlot(current, cycle.index)) return null;
  const ids = [];
  const gens = [];
  for (let i = 0; i < cycle.ids.length; i++) {
    const id = cycle.ids[i];
    if (!matchesSlot(id, i)) continue;
    const live = byId.get(id);
    byId.delete(id);
    ids.push(id);
    gens.push(live);
  }
  for (const [id, gen] of byId) {
    ids.push(id);
    gens.push(gen);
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
  return startCycle(rows, 'hostile', 0, now);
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
      for (const row of collectSelectable(state, candidateKind, pointer)) {
        const d = Math.hypot(row.e.pos.x - pointer.x, row.e.pos.z - pointer.z);
        if (d <= 40 && (!best || d < best.d)) best = { id: row.e.id, kind: candidateKind, d };
      }
    }
    return best ? { id: best.id, kind: best.kind, cycle: null } : { id: null, kind: null, cycle: null };
  }
  const k = kind === 'object' ? 'object' : 'hostile';
  const player = playerOf(state);
  if (!player || !player.pos) return { id: null, kind: k, cycle: null };
  const rows = pressContacts(state, k, pointer);
  const now = simNow(state);
  if (liveCycle(cycle, k, now)) {
    const walked = walkCycle(k, cycle, now, rows);
    if (walked) return walked;
  }
  if (!rows.length) return { id: null, kind: k, cycle: null };
  // A lit site control may represent a work sensor away from the ground
  // point under the cursor. Honor the visible ray on a fresh object press.
  // pressContacts already excludes stale lifetimes and inadmissible bodies.
  if (k === 'object' && pointer?.pickId != null && pointer.pickGeneration && coneDeg == null) {
    const picked = rows.findIndex(({ e }) => e.id === pointer.pickId
      && e.data?.worldSiteTargetable === true && e.data.worldSiteComponentId);
    if (picked >= 0) return startCycle(rows, k, picked, now);
  }
  const aim = aimOrShip(pointer, player);
  return startCycle(rows, k, nearestToAim(rows, player, aim, coneDeg), now);
}

function aimOrShip(pointer, player) {
  return Number.isFinite(pointer?.x) && Number.isFinite(pointer.z) ? pointer : player.pos;
}

// Sorted rows break equal costs by ship distance then id. A pad flick prefers any
// in-cone target, keeping the unrestricted winner in case the cone is empty.
function nearestToAim(rows, player, aim, coneDeg) {
  const px = aim.x - player.pos.x;
  const pz = aim.z - player.pos.z;
  const len = Number.isFinite(coneDeg) && coneDeg > 0 ? Math.hypot(px, pz) : 0;
  const coneCos = len > 1e-9 ? Math.cos((coneDeg / 2) * Math.PI / 180) : null;
  let best = -1, inCone = -1;
  let bestCost = Infinity, coneCost = Infinity;
  for (let i = 0; i < rows.length; i++) {
    const { e, d } = rows[i];
    const cost = Math.max(0, Math.hypot(e.pos.x - aim.x, e.pos.z - aim.z) - Math.max(0, finite(e.radius)));
    if (cost < bestCost) { bestCost = cost; best = i; }
    if (coneCos == null || !(d > 1e-9) || !(cost < coneCost)) continue;
    const dx = e.pos.x - player.pos.x;
    const dz = e.pos.z - player.pos.z;
    if ((dx * px + dz * pz) / (d * len) < coneCos) continue;
    coneCost = cost;
    inCone = i;
  }
  return inCone >= 0 ? inCone : best;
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
  const rows = collectSelectable(state, 'hostile', pointerWorld).filter(({ e }) => e.id !== deadId);
  if (!rows.length) return null;
  const aim = aimOrShip(pointerWorld, player);
  const best = nearestToAim(rows, player, aim);
  if (best < 0 || rows[best].d > HANDOFF_PLAYER_RANGE_WU) return null;
  const pos = rows[best].e.pos;
  if (Math.hypot(pos.x - aim.x, pos.z - aim.z) > HANDOFF_POINTER_RANGE_WU) return null;
  return startCycle(rows, 'hostile', best, simNow(state));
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
  const current = bodyOf(state, state.player.targetId);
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
  const e = id == null ? null : bodyOf(state, id);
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

function applyEdge(state, memo, edge, onHostileLock, onNoneInReach) {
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
    // A fresh Tab takes the top threat and Shift-Tab the body by the pointer, but neither press
    // may leave a lock where it was: Tab after a hand-off (or any lock the pilot did not press
    // for) and Shift-Tab on its own pick step one on.
    const walking = liveCycle(cycle, want, now);
    // A cone edge (the pad flick) is a fresh directional pick, never a cycle walk, and it keeps
    // its pick even when that body is already locked — flicking at it again means that one.
    const coneDeg = Number.isFinite(edge.coneDeg) && edge.coneDeg > 0 ? edge.coneDeg : null;
    // What the pilot could see when the key went down (stamped by the input system).
    const seen = Array.isArray(edge.seen) ? edge.seen : null;
    const seenGenerations = Array.isArray(edge.seenGenerations) ? edge.seenGenerations : null;
    const pick = kind === 'tab' && coneDeg == null
      ? selectTab(state, pointer, cycle, seen, seenGenerations)
      : selectNext(state, want, pointer, coneDeg == null ? cycle : null, coneDeg);
    if (pick.id == null) {
      // Nothing of that kind in reach: the lock stays as it is, and the HUD says so.
      onNoneInReach?.(want);
      return;
    }
    if (!walking && coneDeg == null && pick.id === state.player.targetId
      && (kind === 'shiftTab' || !selectionMadeByPlayerEdge(state))) {
      // This fresh cycle already contains every eligible body in frozen order.
      const fresh = pick.cycle;
      fresh.index = (fresh.index + 1) % fresh.ids.length;
      pick.id = fresh.ids[fresh.index];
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
  const e = bodyOf(state, memo.id);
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
    for (let i = 0; i < edges.length; i++) applyEdge(state, memo, edges[i], onHostileLock, onNoneInReach);
  }

  // An expired cycle is dropped so the next Tab starts fresh from the threat order.
  const cycle = state.player.selectCycle;
  if (cycle && !(now <= cycle.until)) state.player.selectCycle = null;

  const id = state.player.targetId == null ? null : state.player.targetId;
  if (id != null) {
    const e = bodyOf(state, id);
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
      // Losing sensor contact should never whip a firing gun around to
      // a ship behind the pilot. Continue only in the current aim area.
      writeSelection(state, memo, null, null, null);
      const pick = handoffAfterKill(state, id, inp?.aimWorld);
      if (pick) writeSelection(state, memo, pick.id, pick.kind, null);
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

// Stick aim and the lock lesson need one contact, never the whole Tab cycle.
export function nearestSelectableHostile(state, player = playerOf(state)) {
  if (!player?.pos) return null;
  let best = null, distance = Infinity;
  for (const e of entityRows(state, 'hostile')) {
    if (!isSelectableHostile(state, player, e)) continue;
    const d = bodyDistance(player, e);
    if (!best || d < distance || (d === distance && compareIds(e.id, best.id) < 0)) {
      best = e;
      distance = d;
    }
  }
  // Ships are few and walked; the swarm is asked once, through its grid.
  const row = lightGrabOf(state)?.nearestHostile(player.pos.x, player.pos.z, SCANNER_CONTACT_RANGE);
  if (row && isSelectableHostile(state, player, row) && (!best || bodyDistance(player, row) < distance)) return row;
  return best;
}

function advanceHostile(state, memo, player) {
  const e = nearestSelectableHostile(state, player);
  if (e) writeSelection(state, memo, e.id, 'hostile', null);
}

/**
 * A swarm row was grabbed (row -> full body) or settled back (body -> row): the lock, the missile lock and the
 * missiles in flight go with it. One enemy, two shapes.
 */
export function moveLock(state, fromId, to) {
  const player = state?.player;
  if (!player || fromId == null || !to) return;
  const gen = occupantGenerationOf(to);
  const me = state.entities?.get?.(state.playerId);
  const combat = me?.data?.combat;
  if (combat && combat.lockTarget === fromId) {
    combat.lockTarget = to.id;
    combat.lockTargetGeneration = gen;
  }
  for (const p of state.entityIndex?.projectiles || state.entityList || []) {
    const d = p.data;
    if (p.type !== 'projectile' || d?.targetId !== fromId) continue;
    d.targetId = to.id;
    d.targetGeneration = gen;
  }
  if (player.targetId !== fromId) return;
  const memo = memoFor(state);
  player.targetId = to.id;
  const cycle = player.selectCycle;
  if (cycle?.ids) cycle.ids = cycle.ids.map((id) => (id === fromId ? to.id : id));
  bindSelection(state);
  syncAimLeadIdentity(state, to.id, to, player.targetKind);
  if (memo.id === fromId) {
    memo.id = to.id;
    memo.gen = generationOf(to);
  }
}

/** The table is being emptied: a row id would name some later body, so a lock on one ends here. */
export function releaseRowLock(state) {
  if (isRowId(state?.player?.targetId)) writeSelection(state, memoFor(state), null, null, null);
}
