// Taking hold of a light enemy. A row is offered to the Rope and telekinesis as a plain record; when one of them
// takes it, the row is held (its slot stays, out of the fight) and one ordinary body of that kind is made, so
// everything after that is the normal code. Calm again, the body goes back into its row. Dead, the row dies, and
// the light rules pay and count it once. This is the one owner of which rows have a body.
import * as L from '../core/battle/battleLayout.js';
import { CREDIT_S } from '../core/battle/lightTable.js';
import { makeEnemySpawnSpec } from './enemySpawnSpec.js';
import { applySwarmFeelSpec } from './waveMaterialization.js';
import { SWARM_FEEL_PROFILE } from '../data/swarmFeelProfile.js';
import { swarmCharacterFor } from '../data/swarmCharacter.js';
import { playerOwnsBody } from '../combat/playerOwnsBody.js';
import { haulReturnPending } from '../combat/haulState.js';
import { isRecovering, isTumbling, TUMBLE_STATUS_ID, WEAPON_TUMBLE_KIND } from '../combat/tumbleStatus.js';
import { ensureCombatant } from '../combat/runtime.js';
import { noteActivityEntityDied } from '../world/activityJournal.js';
import { slowOf } from '../core/battle/packFront.js';
import { lightSkinFacts } from '../data/lightSkins.js';
import { moveLock } from '../combat/targetSelect.js';
import { lightAtPointer } from '../core/battle/lightGrab.js';

/** Calm this long before the swap back, so a line cut and thrown in the same breath is never caught between. Chosen. */
export const SETTLE_TICKS = 30;
/** Rows offered around one point: a preview must not rank five hundred. Chosen. */
const OFFER_MAX = 16;
/** The speed, in the kind's own, that a row is allowed (engine/battle layout TOP): faster is still in flight. */
const TOP = 1.8;
const ID = /^light:(\d+):(\d+)$/;
const BURNING_ID = 'status_burning';

export function createLightBodies(battle) {
  // Entity numbers and Blood slots recycle independently.
  const held = new Map();
  const records = new Map();
  let recordsTick = -1;

  const table = () => battle._table;
  const state = () => battle.state;
  const meta = (i) => battle.kinds().meta[table().world.mark.KIND[i]];
  const kindValue = (i, column) => table().world.k[table().world.mark.KIND[i] * L.K_W + column];
  const grabbable = (i) => {
    const t = table(), cls = t.world.mark.CLASS[i];
    // The Brood are no ships: no spawn spec stands for one, and the Rope never took them.
    return (cls === L.ENEMY || cls === L.PIECE) && meta(i).role !== 'brood' && !t.dead(i);
  };

  function recordAt(i) {
    const t = table();
    const tick = state().tick || 0;
    if (tick !== recordsTick) { records.clear(); recordsTick = tick; }
    const gen = t.world.mark.GEN[i];
    const id = `light:${i}:${gen}`;
    let record = records.get(id);
    if (record) return record;
    const { body, mark } = t.world;
    const enemy = mark.CLASS[i] === L.ENEMY;
    record = { id, lightRow: true, type: enemy ? 'ship' : 'wreck', alive: true, collides: true,
      team: enemy ? mark.TEAM[i] : 0, pos: { x: t.x(i), z: t.z(i) }, vel: { x: body.VX[i], z: body.VZ[i] },
      rot: Math.atan2(body.HZ[i], body.HX[i]), radius: body.RAD[i], mass: kindValue(i, L.K_MASS),
      hull: body.HULL[i], hullMax: body.HULLMAX[i], factionId: battle.packs.tagAt(i, gen)?.factionId || meta(i).factionId || null,
      occupantGeneration: gen, data: {}, flags: {} };
    records.set(id, record);
    return record;
  }

  // A power can run arbitrary tests and make nested queries. Give it a
  // private snapshot before it filters. A direct pointer pick also wants
  // every overlapping hull, even when a large one has a more distant centre.
  function allGrabbable(t, x, z, radius, accept) {
    const found = [];
    for (const i of t.disc(x, z, radius)) {
      if (!grabbable(i)) continue;
      const d = (t.x(i) - x) ** 2 + (t.z(i) - z) ** 2;
      if (d > (radius + t.world.body.RAD[i]) ** 2) continue;
      if (accept && !accept(recordAt(i))) continue;
      found.push({ i, d });
    }
    return found.sort((a, b) => a.d - b.d || a.i - b.i);
  }

  /** Grabbable rows touching a disc, nearest the centre first. */
  function near(center, radius, out, { limit = OFFER_MAX, accept = null } = {}) {
    const t = table(), x = center?.x, z = center?.z;
    if (!t || !t.rows() || !(radius > 0) || !Number.isFinite(x) || !Number.isFinite(z)) return out;
    const custom = accept || !Number.isFinite(limit);
    const slots = custom
      ? allGrabbable(t, x, z, radius, accept)
      : t.picks(x, z, radius, Math.ceil(limit), true, false);
    for (let n = 0; n < slots.length && n < limit; n++) {
      const record = recordAt(custom ? slots[n].i : slots[n]);
      if (!out.includes(record)) out.push(record);
    }
    return out;
  }

  const pointerRows = [];
  function under(point, picked = null) {
    return lightAtPointer(point, picked, near, pointerRows);
  }

  function record(id) {
    const match = typeof id === 'string' ? ID.exec(id) : null;
    const t = table();
    if (!match || !t) return null;
    const i = Number(match[1]);
    return t.live(i, Number(match[2])) && grabbable(i) ? recordAt(i) : null;
  }

  /** The well already pulls loose rows. Only convert one that has actually reached the hull.
   * The grid excludes held and dead lives, so the pilot's aimed grabs this step always go first. */
  function takePieceNear(center, radius, minMass, minAgeTicks) {
    const t = table();
    if (!t || !t.rows()) return null;
    const { body, mark } = t.world;
    for (const i of t.picks(center.x, center.z, radius, OFFER_MAX, true, false)) {
      if (mark.CLASS[i] !== L.PIECE || meta(i).id !== 'piece' || !(body.LIFE[i] > 0 && body.HULL[i] > 0)
        || !(kindValue(i, L.K_MASS) >= minMass)) continue;
      // LIFE counts down in seconds while loose. Keep the same age floor as a settled ship wreck.
      if (Math.round((kindValue(i, L.K_LIFE) - body.LIFE[i]) * 60) < minAgeTicks) continue;
      return take(`light:${i}:${mark.GEN[i]}`);
    }
    return null;
  }

  function enemySpec(i, at) {
    const kind = meta(i);
    const spec = makeEnemySpawnSpec(kind.id, 1, at);
    if (kind.swarm) applySwarmFeelSpec(spec, kind.id, SWARM_FEEL_PROFILE, swarmCharacterFor(kind.id));
    const { body } = table().world;
    // A row's hull already holds the armour: carrying both would heal it at every grab. Rows never regenerate.
    spec.hull = body.HULL[i];
    spec.hullMax = body.HULLMAX[i];
    spec.armorHp = spec.armorMax = spec.armorFlat = 0;
    spec.shield = body.SHIELD[i];
    spec.shieldMax = Math.max(body.SHIELD[i], kindValue(i, L.K_SHIELD));
    spec.shieldRegenRate = 0;
    spec.team = table().world.mark.TEAM[i];
    const tag = battle.packs.tagAt(i, table().world.mark.GEN[i]);
    if (tag) spec.factionId = tag.factionId;
    return spec;
  }

  function pieceSpec(i, at) {
    const { body } = table().world;
    const radius = body.RAD[i], mass = kindValue(i, L.K_MASS);
    return { type: 'wreck', team: 0, pos: at, radius, mass, hull: body.HULL[i], hullMax: body.HULLMAX[i], collides: true,
      physicsBody: { schemaVersion: 1, shape: 'capsule', radius, mass, inertiaY: 0.5 * mass * radius * radius,
        dynamic: true, material: 'debris', revision: 0 },
      data: { kind: 'wreck', label: 'Wreckage', name: 'Wreckage', loot: [], salvagePool: {} } };
  }

  // Aiming is not grabbing: any live enemy row, the Brood too, and no wreck pieces. Every row is after the
  // pilot (ai.huntPlayer is what makes a lock call it hostile). One record per life,
  // refreshed on every ask, so whoever holds it for a step reads where the row is now.
  const aims = new Map();

  function aimRecord(i) {
    const t = table();
    const { body, mark } = t.world;
    const gen = mark.GEN[i];
    let row = aims.get(i);
    if (!row || row.occupantGeneration !== gen) {
      const facts = lightSkinFacts(kindValue(i, L.K_SKIN));
      row = { id: `light:${i}:${gen}`, lightRow: true, type: 'ship', occupantGeneration: gen, factionId: facts.factionId,
        pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: { name: facts.name, ai: { huntPlayer: true } }, flags: {} };
      aims.set(i, row);
    }
    row.alive = !t.dead(i);
    row.team = mark.TEAM[i];
    row.pos.x = t.x(i);
    row.pos.z = t.z(i);
    row.vel.x = body.VX[i];
    row.vel.z = body.VZ[i];
    row.rot = Math.atan2(body.HZ[i], body.HX[i]);
    row.radius = body.RAD[i];
    row.mass = kindValue(i, L.K_MASS);
    row.hull = body.HULL[i];
    row.hullMax = body.HULLMAX[i];
    return row;
  }

  const enemyRow = (i) => table().world.mark.CLASS[i] === L.ENEMY && !table().dead(i);

  function aim(id) {
    const match = typeof id === 'string' ? ID.exec(id) : null;
    const t = table();
    if (!match || !t) return null;
    const i = Number(match[1]);
    return t.live(i, Number(match[2])) && enemyRow(i) ? aimRecord(i) : null;
  }

  /** Enemy rows within `radius` of a point, nearest first, at most `limit` (a lock list, never the whole swarm). */
  function hostiles(x, z, radius, limit, shipsOnly = false) {
    const t = table();
    if (!t || !t.rows() || !(radius > 0) || !(limit > 0) || !Number.isFinite(x) || !Number.isFinite(z)) return [];
    return Array.from(t.picks(x, z, radius, limit, false, shipsOnly), aimRecord);
  }

  function nearestHostile(x, z, radius) {
    const t = table();
    if (!t || !t.rows() || !Number.isFinite(x) || !Number.isFinite(z)) return null;
    const i = t.nearest(x, z, radius);
    return i < 0 ? null : aimRecord(i);
  }

  /** The row closest to the line of a stick: smallest bearing error inside `cone`, then the nearer. */
  function inCone(x, z, angle, cone, range) {
    const t = table();
    if (!t || !t.rows()) return null;
    let best = -1, bestErr = cone, bestD = Infinity;
    for (const i of t.disc(x, z, range)) {
      if (!enemyRow(i)) continue;
      const dx = t.x(i) - x, dz = t.z(i) - z;
      const d = Math.hypot(dx, dz);
      if (d > range) continue;
      const off = Math.atan2(dz, dx) - angle;
      const err = Math.abs(Math.atan2(Math.sin(off), Math.cos(off)));
      if (err > bestErr || (err === bestErr && d >= bestD)) continue;
      best = i; bestErr = err; bestD = d;
    }
    return best < 0 ? null : aimRecord(best);
  }

  /** The body for a row, made now. A second taker in the same step gets the same one. null = leave the row be. */
  function take(id) {
    for (const entry of held.values()) {
      if (id === `light:${entry.slot}:${entry.gen}` && current(entry)) return entry.body;
    }
    const t = table();
    const match = typeof id === 'string' ? ID.exec(id) : null;
    const spawn = battle.helpers.spawnEntity;
    if (!match || !t || typeof spawn !== 'function') return null;
    const [, slot, gen] = match.map(Number);
    if (!t.live(slot, gen) || !grabbable(slot)) return null;
    const { body, mark } = t.world;
    const enemy = mark.CLASS[slot] === L.ENEMY;
    const budget = enemy ? battle.helpers.spawnBudget : null;
    const requester = `survival-wave:light-grab:${slot}:${gen}`;
    // The cached offer describes what the pilot pointed at. The solver may
    // already have separated that life from a ram or moved it this step.
    const at = { x: t.x(slot), z: t.z(slot) };
    const spec = enemy ? enemySpec(slot, at) : pieceSpec(slot, at);
    spec.vel = { x: body.VX[slot], z: body.VZ[slot] };
    spec.rot = Math.atan2(body.HZ[slot], body.HX[slot]);
    spec.angVel = body.TUMBLE[slot] > 0 ? body.SPIN[slot] * Math.PI * 2 : 0;
    spec.data = { ...spec.data, lightRow: { slot, gen }, swarmThreatStamped: true };
    const cls = mark.CLASS[slot];
    // The enemy already exists and only changes shape, so a full round cannot refuse it.
    budget?.adopt(requester);
    // Held before the spawn is told, or a listener would see the enemy twice.
    t.hold(slot);
    let made = null;
    // The core publishes the new occupant, then settles ownership before
    // announcing it. A spawn listener can kill or release it synchronously.
    function bind(entity) {
      made = entity;
      budget?.bindEntity(made.id, requester);
      const displaced = held.get(made.id);
      if (displaced) retire(displaced);
      held.set(made.id, { body: made, life: made.occupantGeneration, slot, gen, cls, calm: 0,
        creditUntil: (state().simTime || 0) + body.CREDIT[slot] });
      records.delete(id);
      carryFire(made, slot);
      carryTumble(made, slot);
      moveLock(state(), id, made);
    }
    try {
      if (battle.helpers.spawnEntityBatch) battle.helpers.spawnEntityBatch([spec], ([e]) => bind(e));
      else {
        const e = spawn(spec);
        if (e) bind(e);
      }
    } finally {
      if (!made) {
        t.release(slot, { x: at.x, z: at.z, vx: body.VX[slot], vz: body.VZ[slot],
          hx: body.HX[slot], hz: body.HZ[slot], hull: body.HULL[slot] });
        budget?.releaseSome(requester, 1);
      }
    }
    const entry = made && held.get(made.id);
    return current(entry) && entry.body === made ? made : null;
  }

  function kernel() {
    const k = battle.registry?.get?.('combat')?.kernel;
    return k?.statuses && k.catalog ? k : null;
  }

  function carryFire(made, slot) {
    const k = kernel(), { body } = table().world;
    if (!k || !(body.BURN[slot] > 0) || made.type !== 'ship') return;
    k.statuses.schedule(made, ensureCombatant(state(), made, k.catalog),
      { id: BURNING_ID, stacks: 1, durationTicks: Math.round(body.BURN[slot] * 60) },
      { attackerId: body.CREDIT[slot] > 0 ? state().playerId : null, sustainedBurn: true });
  }

  /** A row thrown off balance is just as far off balance as a body. */
  function carryTumble(made, slot) {
    const k = kernel(), { body } = table().world;
    if (!k || !(body.TUMBLE[slot] > 0) || made.type !== 'ship') return;
    const seconds = body.TUMBLE[slot], now = state().simTime || 0;
    // tumbleStates ends a tumble at data.until; with no pose in the data the hull keeps its angles.
    k.statuses.schedule(made, ensureCombatant(state(), made, k.catalog),
      { id: TUMBLE_STATUS_ID, stacks: 1, durationTicks: Math.ceil(seconds * 60),
        data: { kind: WEAPON_TUMBLE_KIND, startedAt: now, until: now + seconds } },
      { attackerId: body.CREDIT[slot] > 0 ? state().playerId : null });
  }

  /** Seconds of burn on a held body, applied or due next tick. Read-only: never disturbs the hold. */
  function burnSeconds(e) {
    const runtime = state().combat?.entities?.[e.id];
    const active = runtime?.statuses?.[BURNING_ID];
    const due = runtime?.pendingStatuses?.find((row) => row.id === BURNING_ID);
    return { seconds: Math.max(0, active ? active.expiresTick - state().tick : 0, due ? due.durationTicks : 0) / 60,
      source: active || due || null, runtime };
  }

  /** Saving releases the body just like demotion. A live throw or player fire still claims the row. */
  function releasedCredit(entry, burn) {
    if (playerOwnsBody(state(), entry.body)
      || (burn?.seconds > 0 && burn.source?.attackerId === state().playerId)) return CREDIT_S;
    return Math.max(0, entry.creditUntil - (state().simTime || 0));
  }

  /** What the body still has on it, applied or due next tick, goes back onto the row. */
  function carryBack(entry) {
    const { body: e, slot: i } = entry, { body } = table().world;
    const burn = e.type === 'ship' && kernel() ? burnSeconds(e) : null;
    body.CREDIT[i] = releasedCredit(entry, burn);
    if (!burn) return;
    body.BURN[i] = burn.seconds;
    if (body.BURN[i] > 0 && !(body.HEAT[i] > 0)) body.HEAT[i] = table().F[L.F_FIREHEAT];
    for (const id in burn.runtime?.statuses) {
      if (id !== BURNING_ID && id !== TUMBLE_STATUS_ID) table().mire(i, slowOf(id));
    }
  }

  /** Lines, grips and throws still on it, or still flying faster than its kind can. */
  function busy(entry) {
    const s = state(), e = entry.body, now = s.simTime || 0;
    if (s.fields?.hold?.held.some((rec) => rec.id === e.id)) return true;
    // Pin follows this life from launch through release. A calm hull must
    // not fall back into its row while the bolt is in flight or holding it.
    if (s.massSeedStakes?.list?.some(rec => rec.targetId === e.id && rec.targetGeneration === entry.life)) return true;
    if (battle.registry?.get?.('impulseCharges')?.hasStickyCharge?.(e)) return true;
    const lines = s.combat?.attachments?.byId;
    for (const key in lines) {
      const line = lines[key];
      if (line.state === 'active' && (line.targetId === e.id || line.ownerId === e.id)) return true;
    }
    if (battle.registry?.get?.('tetherGameplay')?._bridleSetup?.sourceId === e.id) return true;
    const tk = s.player?.telekinesis;
    if (battle.registry?.get?.('telekinesis')?._boxLives?.has(e.id) || tk?.coldHeld?.includes(e.id)
      || tk?.orbit?.some((row) => row.id === e.id)) return true;
    if (e.carry || e.data.thrownByPlayerUntil > now || e.data.orbitThrownUntil > now) return true;
    if (entry.cls !== L.ENEMY) return !!e._haul || haulReturnPending(s, e) || playerOwnsBody(s, e);
    if (isTumbling(s, e) || isRecovering(s, e)) return true;
    return Math.hypot(e.vel.x, e.vel.z) > kindValue(entry.slot, L.K_SPEED) * TOP;
  }

  function putBack(entry, hull) {
    const e = entry.body, rot = e.rot || 0;
    table().release(entry.slot, { x: e.pos.x, z: e.pos.z, vx: e.vel?.x || 0, vz: e.vel?.z || 0,
      hx: Math.cos(rot), hz: Math.sin(rot), hull });
  }

  /** Its life goes back into the row: hull, shield, fire and whose it is. */
  function demote(entry) {
    const e = entry.body, i = entry.slot;
    const { body } = table().world;
    putBack(entry, Math.min(body.HULLMAX[i], e.hull + (e.armorHp || 0)));
    body.SHIELD[i] = e.shield || 0;
    body.TUMBLE[i] = body.SPIN[i] = body.FLUNG[i] = 0;
    carryBack(entry);
    // The lock and the missiles on the body follow it back into the row.
    const row = entry.cls === L.ENEMY ? aim(`light:${i}:${entry.gen}`) : null;
    if (row) moveLock(state(), e.id, row);
    remove(entry, 'light_row');
  }

  /** The body leaves with no kill, pay, wreck or sound: only the core's own removal. */
  function remove(entry, reason) {
    const e = entry.body;
    if (state().entities.get(e.id) !== e || entry.life !== e.occupantGeneration) return;
    const attachments = battle.registry?.get?.('combat')?.kernel?.attachments;
    for (const line of attachments?.listForEntity?.(e.id) || []) {
      if (line.state === 'active') attachments.breakAttachment(line, reason, null);
    }
    if (state().entities.get(e.id) === e && entry.life === e.occupantGeneration) {
      battle.helpers.removeEntity?.(e.id, { immediate: true, reason });
    }
  }

  const sameRow = (entry) => {
    const { mark } = table().world;
    return mark.GEN[entry.slot] === entry.gen && mark.CLASS[entry.slot] === L.HELD;
  };

  function current(entry) {
    return !!entry && entry.body.alive !== false && entry.life === entry.body.occupantGeneration
      && state().entities.get(entry.body.id) === entry.body && !!table() && sameRow(entry);
  }

  // A core removal can recycle the ID before settle runs. Retire only the
  // old slot, never remove the new ship or transfer a kill to it.
  function retire(entry) {
    const e = entry.body;
    if (!sameRow(entry)) return remove(entry, 'light_stale');
    if (entry.life === e.occupantGeneration && e.alive === false && !(e.hull > 0)) bury(entry, L.C_SHOT, false);
    else table().free(entry.slot);
  }

  /** A row the pilot's work (or nobody's) ends: marked dead where the body is, and buried by the next reap. */
  function bury(entry, cause, credited) {
    const i = entry.slot;
    const { body, mark } = table().world;
    putBack(entry, 0);
    mark.FLAGS[i] |= L.FLAG_DEAD;
    mark.CAUSE[i] = cause;
    body.CREDIT[i] = credited ? CREDIT_S : 0;
  }

  return {
    near,
    under,
    record,
    take,
    takePieceNear,
    aim,
    hostiles,
    nearestHostile,
    inCone,

    /** Damage on a held body: a hit of the pilot's still counts for him once it is a row again. */
    struck(targetId, attackerId, generation) {
      const entry = held.get(targetId);
      if (current(entry) && (generation == null || generation === entry.life) && battle._credited(attackerId)) {
        entry.creditUntil = (state().simTime || 0) + CREDIT_S;
      }
    },

    /** A take that came to nothing: back into the row at once. */
    giveBack(id) {
      const entry = held.get(id);
      if (!current(entry)) return;
      held.delete(id);
      demote(entry);
    },

    /** Each step, before the rows look around. */
    settle() {
      for (const [id, entry] of held) {
        if (!current(entry)) {
          held.delete(id);
          retire(entry);
          continue;
        }
        entry.calm = busy(entry) ? 0 : entry.calm + 1;
        if (entry.calm >= SETTLE_TICKS) { held.delete(id); demote(entry); }
      }
    },

    /** combat.kill asks first. true = this was a grabbed row and it has been dealt with. */
    died(e, killerId, lethal = {}) {
      const entry = held.get(e.id);
      if (!current(entry) || entry.body !== e) return false;
      held.delete(e.id);
      const s = state();
      const thrown = playerOwnsBody(s, e);
      const credited = thrown || entry.creditUntil > (s.simTime || 0) || battle._credited(killerId);
      const cause = causeOfKill(lethal);
      if (thrown && cause === L.C_CRASH) battle._how.set(`${entry.slot}:${entry.gen}`, 'thrown');
      const raider = battle.packs?.tagAt(entry.slot, entry.gen);
      bury(entry, cause, credited);
      battle.helpers.removeEntity?.(e.id, { reason: 'light_dead' });
      e.alive = false;
      noteActivityEntityDied(s, e);
      // A dead pack row is absent from an end-of-step save. Finish its
      // normal Blood kill receipt now, before the next save can omit it.
      if (raider) battle._settleDeaths();
      return true;
    },

    /** Grabbed enemies still to be beaten: a wave is not clear while one is on the Rope. */
    heldEnemies() {
      let n = 0;
      for (const entry of held.values()) if (entry.cls === L.ENEMY && current(entry)) n++;
      return n;
    },
    isHeld: (id) => current(held.get(id)),

    /** A held row as its BODY now stands (for the save): position, speed, heading, hull, shield, fire. Pure read. */
    bodyFacts(slot, gen) {
      const t = table();
      if (!t) return null;
      for (const entry of held.values()) {
        if (entry.slot !== slot || entry.gen !== gen || entry.cls !== L.ENEMY) continue;
        const e = entry.body;
        if (!current(entry)) return null;
        const rot = e.rot || 0, burn = burnSeconds(e);
        return { x: e.pos.x, z: e.pos.z, vx: e.vel?.x || 0, vz: e.vel?.z || 0,
          hx: Math.cos(rot), hz: Math.sin(rot),
          hull: Math.min(t.world.body.HULLMAX[slot], (e.hull || 0) + (e.armorHp || 0)),
          shield: e.shield || 0, burn: burn.seconds, credit: releasedCredit(entry, burn) };
      }
      return null;
    },

    /** The table is about to be emptied: every body made from it goes with it. */
    reset() {
      // By object, never by id: after a load that number may be someone else's.
      for (const entry of held.values()) remove(entry, 'light_reset');
      held.clear();
      records.clear();
      aims.clear();
    },
  };
}

function causeOfKill(lethal) {
  const text = `${lethal?.origin?.kind || ''} ${lethal?.packet?.source?.kind || ''}`.toLowerCase();
  if (/collision|impact|crash|ram/.test(text)) return L.C_CRASH;
  if (/fire|burn|status/.test(text)) return L.C_FIRE;
  if (/explos|blast|bomb|impulse_charge/.test(text)) return L.C_BLAST;
  if (/massline|tether/.test(text)) return L.C_ROPE;
  return L.C_SHOT;
}
