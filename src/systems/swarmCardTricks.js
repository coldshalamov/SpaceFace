// What the Swarm's cards DO, where the effect is not simply a number some other system reads.
//
// The cards and the pairs are rows in src/data/swarmRanks.js; this file is their hands. It listens to
// receipts the game already publishes, queues, and acts once a tick from survivalArena's slot, before
// fields and physics, so nothing moves a body in the middle of a solve or a death.
//
//   Shield 2/3       a kill puts shield back; a shield that breaks blows the room back
//   Pierce 3         a spent round bursts
//   Long Reel 3      a light ship roped comes in flying, as the pilot's own throw
//   Chain Reactor    the pack's deaths set it off too (a ship's death: swarmElites)
//   Cheese Wire      the taut Rope cuts what it is swept across
//   Pull / Shove     the powers eat enemy shots and mite spit, and bat them back
//   FIRESTORM, LANCE WALL, BURN THROUGH, FUSE, BATTERING RAM, SPIT BACK
//
// RICOCHET and PINBALL live in weapons, STRIKE in collisionConsequences, FLAIL in telekinesis; all
// announce `swarm:pair { id, x, z }`, and the name is stencilled from here.
//
// schedulePhysicalBlast hits the pack and the full bodies once. The
// charge:detonated receipt supplies the picture and sound.
import {
  SWARM_CHAIN_REACTOR_ID, SWARM_CHEESE_WIRE_ID, SWARM_PULL_CARD_ID, SWARM_RANK_LONG_REEL_ID,
  SWARM_RANK_PIN_ID, SWARM_RANK_BOMB_ID,
  SWARM_RANK_PIERCE_ID, SWARM_RANK_SHIELD_ID, SWARM_SHOVE_CARD_ID, swarmPairById, swarmPairLive, swarmRunRank,
} from '../data/swarmRanks.js';
import { liveSwarmRunUntilEnded as liveSwarmRun } from '../core/runState.js';
import { entityIndexLane } from '../core/entityIndexRead.js';
import { occupantGenerationOf } from '../core/entity.js';
import { lightGrabOf } from '../core/battle/lightGrab.js';
import { queueProjectileContinuation, resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { deliverPhysicalImpulse, schedulePhysicalBlast } from '../combat/physicalEffects.js';
import { bombSurfaceFalloff } from '../combat/bombDynamics.js';
import { combatantRuntimeForEntity, ensureCombatant } from '../combat/runtime.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { readKickStamp } from '../combat/impulseKernel.js';
import { closingSpeedFromImpact } from './hullFracture.js';
import { stampPlayerThrow } from './collisionConsequences.js';
import { isHostileToPlayer } from './scannerReadModel.js';
import { isStaked } from './massSeed.js';
import { finite } from '../core/math.js';

/** The numbers a hand feels. Radii in world units, speeds in wu/s, times in seconds or ticks. */
export const CARD_TRICKS = Object.freeze({
  shieldPerKill: 10, shieldPerMite: 1,
  burstMinShare: 0.3,
  shieldBurst: Object.freeze({ radius: 170, damage: 30, speed: 130 }), shieldRearm: 0.5,
  ram: Object.freeze({ radius: 90, perShield: 80, damage: 45, speed: 120, closing: 60, minShield: 0.25 }),
  pierceBurst: Object.freeze({ radius: 45, damage: 18, speed: 30 }), pierceBurstTicks: 6,
  firestorm: Object.freeze({ radius: 90, damage: 30, speed: 60, burn: 4 }), firestormClosing: 45, firestormTicks: 45,
  burnThrough: Object.freeze({ reach: 130, halfAngleDeg: 24, damage: 12, mite: 4, burn: 3 }), burnThroughPerTick: 4,
  chain: Object.freeze({ radius: 50, damage: 40, speed: 40 }), chainReach: 260, chainTicks: 15,
  rope: Object.freeze({ width: 5, cut: 26, cutMite: 6, burn: 3, burnMite: 2, sweep: 35, everyTicks: 6, againTicks: 30 }),
  yankSpeed: 150,
  lasso: Object.freeze({ speed: 260, targets: 8, rearm: 240 }),
  pin: Object.freeze({ reach: 140, targets: 3, share: 0.5 }),
  bomb: Object.freeze({ fuse: 36, generations: 3 }),
  shots: Object.freeze({ max: 24, eatAt: 16, turn: 0.22, orbit: 20, orbitSpeed: 90, holdS: 8, speed: 520, batReach: 1.15, damage: 4 }),
  acid: Object.freeze({ radius: 34, damage: 24, speed: 40 }), acidHome: 240, acidBack: 320,
  wordTicks: 600, wordGapTicks: 90,
});

const QUEUE_MAX = 16;
const VOLLEY_TICKS = 6;
const shipHull = body => !!body?.pos && (body.type === 'ship' || body.type === 'drone');
const isShip = body => shipHull(body) && body.alive !== false;

/** Squared distance from a point to a segment, and the share along it: written into `out`. */
function toSegment(p, a, b, out) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 1e-6 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2)) : 0;
  const ox = p.x - (a.x + dx * t), oz = p.z - (a.z + dz * t);
  out.t = t; out.d2 = ox * ox + oz * oz;
  return out;
}

export function createSwarmCardTricks(ctx) {
  const { state, bus, registry } = ctx;
  const helpers = ctx.helpers || {};
  const unsubs = [];
  const queue = [];
  const near = { t: 0, d2: 0 };
  const seg = { from: { x: 0, z: 0 }, to: { x: 0, z: 0 } };
  const turn = { velocity: { x: 0, z: 0 }, yaw: 0, tick: 0 };
  const fusePoints = [];
  const again = new Map();       // body id -> tick this trick may touch it again
  const wordAt = new Map();      // pair id -> tick its name was last stencilled
  const held = [];               // SPIT BACK: the enemy shots circling where the Pull was
  let packHeld = 0;              // kept in Blood, sharing the same limit
  const acid = [];               // Shove: mite spit on its way back, { x, z, at } landing at that sim time
  let pull = null;               // the live Pull: { x, z, radius, until }
  let lastWord = -Infinity, lastChain = -Infinity, lastSpent = -Infinity, lastRope = -Infinity;
  let nextPrune = 0;
  let ownBlast = false, fireSlot = 0, shieldArmed = null;

  const live = () => {
    const run = liveSwarmRun(state);
    return run && run.phase === 'active' && state.mode === 'flight' ? run : null;
  };
  const pilot = () => {
    const ship = state.playerId != null && state.entities ? state.entities.get(state.playerId) : null;
    return ship && ship.alive !== false && ship.pos ? ship : null;
  };
  const rank = (run, id) => swarmRunRank(run, id);
  // A held Swarm enemy has no hunt order. Recognize that exact body while
  // the row owner still holds it, without changing its AI or the pilot's grip.
  const heldEnemy = body => body.team === 1 && body.data?.lightRow && state.entities.get(body.id) === body
    && lightGrabOf(state)?.isHeld(body.id);
  const enemyHull = body => shipHull(body) && body.id !== state.playerId
    && (heldEnemy(body) || isHostileToPlayer(body, pilot()?.team, state));
  const hostile = body => enemyHull(body) && body.alive !== false;
  const put = (job) => { if (queue.length < QUEUE_MAX) queue.push(job); };
  const cooling = (id, ticks) => {
    if ((again.get(id) ?? -Infinity) > state.tick) return true;
    // A crowded swing must not rearm every ongoing throw and line crossing.
    if (again.size > 256 && state.tick >= nextPrune) {
      for (const [key, until] of again) if (until <= state.tick) again.delete(key);
      nextPrune = state.tick + CARD_TRICKS.rope.againTicks;
    }
    again.set(id, state.tick + ticks);
    return false;
  };
  const pairFired = (id, pos) => bus.emit('swarm:pair', { id, x: pos.x, z: pos.z });

  function hurt(body, damage, damageType, pos, kind, originKind = 'weapon') {
    helpers.routeCombatDamage?.({ attackerId: state.playerId, targetId: body.id,
      targetGeneration: occupantGenerationOf(body),
      packet: scalarHitToDamagePacket({ damage, damageType, pos, source: { kind } }),
      origin: { kind: originKind, id: kind } });
  }

  function ignite(body, seconds) {
    const kernel = registry?.get?.('actions')?.kernel || registry?.get?.('combat')?.kernel;
    if (!kernel?.statuses || !kernel.catalog || !isShip(body) || state.entities.get(body.id) !== body) return;
    kernel.statuses.schedule(body, ensureCombatant(state, body, kernel.catalog),
      { id: 'status_burning', stacks: 1, durationTicks: seconds * 60 },
      { attackerId: state.playerId, actionId: null, sustainedBurn: true });
  }

  /** Charge sets the strength once. The same near side and rim matter on either side of a catch. */
  function burst(pos, spec, kind, share = 1) {
    const center = { x: pos.x, z: pos.z };
    const radius = spec.radius, minShare = CARD_TRICKS.burstMinShare;
    const damage = spec.damage * share, dv = spec.speed * share;
    ownBlast = true;
    bus.emit('charge:detonated', { pos: center, radius, hits: [], shoves: [], trigger: kind, ownerId: state.playerId });
    ownBlast = false;
    schedulePhysicalBlast(state, { center, radius, helpers, excludeId: state.playerId,
      payload: { kind: 'impulse_charge', sourceId: state.playerId, damage, baseImpulse: 0 }, rowDv: dv, minShare,
      statuses: spec.burn ? [{ id: 'status_burning', stacks: 1, durationTicks: spec.burn * 60 }] : null,
      onBody: (body) => {
        if (body.id === state.playerId) return;
        const dx = body.pos.x - center.x, dz = body.pos.z - center.z;
        const d = Math.hypot(dx, dz);
        const fall = Math.max(minShare, bombSurfaceFalloff(d, body.radius, radius));
        const push = dv * fall * (resolvePhysicsBodySpec(body)?.mass || finite(body.mass));
        deliverPhysicalImpulse(state, body, { x: dx / (d || 1) * push, z: dz / (d || 1) * push },
          { actorId: state.playerId, weaponId: null, tag: kind, appliedTick: state.tick }, { port: helpers.combatPhysics });
        if (!hostile(body)) return;
        if (spec.burn) ignite(body, spec.burn);
        hurt(body, Math.max(1, Math.round(damage * fall)), spec.burn ? 'thermal' : 'explosive', center, kind);
      } });
  }

  // ---- receipts: read, remember, queue ---------------------------------------------------------

  function shieldBack(run, amount) {
    const ship = pilot();
    if (!ship || rank(run, SWARM_RANK_SHIELD_ID) < 2 || !(ship.shieldMax > 0) || ship.shield >= ship.shieldMax) return;
    ship.shield = Math.min(ship.shieldMax, finite(ship.shield) + amount);
  }

  function onKilled(payload) {
    const run = live();
    if (!run || !payload || payload.id === state.playerId) return;
    if ((payload.killerId ?? payload.provenance?.actorId) === state.playerId) shieldBack(run, CARD_TRICKS.shieldPerKill);
  }

  function onPackKills(payload) {
    const run = live();
    if (!run || !(payload?.count > 0)) return;
    shieldBack(run, Math.min(5, payload.count) * CARD_TRICKS.shieldPerMite);
    // The blast's own dead never set off the next one, or one mite would clear the room.
    if (ownBlast || !(rank(run, SWARM_CHAIN_REACTOR_ID) > 0) || state.tick - lastChain < CARD_TRICKS.chainTicks) return;
    lastChain = state.tick;
    put({ kind: 'chain', x: finite(payload.pos?.x), z: finite(payload.pos?.z) });
  }

  function onShieldDown(payload) {
    const run = live();
    const ship = pilot();
    if (!run || !ship || payload?.combatantId !== state.playerId) return;
    if (rank(run, SWARM_RANK_SHIELD_ID) < 3 || shieldArmed === false) return;
    shieldArmed = false;
    put({ kind: 'shield', x: ship.pos.x, z: ship.pos.z });
  }

  const charged = ship => ship?.shieldMax > 0 && ship.shield >= CARD_TRICKS.ram.minShield * ship.shieldMax;
  function shieldRam(ship, pos) {
    // A single boosted step may cross several hulls. Only the first spends this charge.
    if (charged(ship) && !queue.some(job => job.kind === 'ram')) put({ kind: 'ram', x: pos.x, z: pos.z });
  }

  function landing(life, x, z) {
    if (!cooling(`firestorm:${life}`, CARD_TRICKS.firestormTicks)) put({ kind: 'firestorm', x, z });
  }

  function burningThrow(body) {
    if (!shipHull(body) || body.id === state.playerId) return;
    if (!combatantRuntimeForEntity(state, body)?.statuses?.status_burning) return;
    if (!(body.data?.thrownByPlayerUntil >= state.simTime) && !readKickStamp(body, state)) return;
    const row = body.data?.lightRow;
    landing(row ? `light:${row.slot}:${row.gen}` : `${body.id}:${occupantGenerationOf(body)}`, body.pos.x, body.pos.z);
  }

  // Blood reports only the striker, before any kick passes to the other hull.
  // Its row may already be wreckage. Use the life and fire at contact.
  const landings = {
    get ram() { return swarmPairLive(live(), 'battering_ram') && charged(pilot()) ? CARD_TRICKS.ram.closing : 0; },
    get storm() { return swarmPairLive(live(), 'firestorm') ? CARD_TRICKS.firestormClosing : 0; },
    read(striker, slot, gen, x, z) {
      if (striker && striker === pilot()) {
        if (this.ram) shieldRam(striker, { x, z });
      } else if (this.storm) {
        if (striker === null) landing(`light:${slot}:${gen}`, x, z);
        else burningThrow(striker);
      }
    },
  };

  function onImpact(payload) {
    if (!payload) return;
    const closing = closingSpeedFromImpact(payload);
    const ram = landings.ram, storm = landings.storm;
    if (!(ram && closing >= ram) && !(storm && closing >= storm)) return;
    const a = state.entities.get(payload.aId), b = state.entities.get(payload.bId);
    if (!a || !b || (payload.aGeneration != null && payload.aGeneration !== occupantGenerationOf(a))
      || (payload.bGeneration != null && payload.bGeneration !== occupantGenerationOf(b))) return;
    const ship = pilot(), driver = payload.causalActorId;
    if (ram && closing >= ram && ship && driver === ship.id && (a === ship || b === ship)) {
      const other = a === ship ? b : a;
      // Collision damage may have killed this exact opponent earlier in the same dispatch.
      if (enemyHull(other)) shieldRam(ship, payload.pos ?? other.pos);
    }
    if (storm && closing >= storm) {
      if (driver === a.id) burningThrow(a);
      if (driver === b.id) burningThrow(b);
    }
  }

  function onPierced(payload) {
    const run = live();
    if (!run || payload?.ownerId !== state.playerId) return;
    if (payload.rootAttackId != null && swarmPairLive(run, 'lance_wall')) lanceHit(run, payload);
    if (!Number.isFinite(payload.dirX) || !Number.isFinite(payload.dirZ) || !swarmPairLive(run, 'burn_through')) return;
    let waiting = 0;
    for (const job of queue) if (job.kind === 'burn_through') waiting++;
    if (waiting >= CARD_TRICKS.burnThroughPerTick) return;
    // A fan of shots through one hull leaves one wake. A deeper hull can still light its own.
    if (payload.rootAttackId != null && spentVolley('fire', payload)) return;
    put({ kind: 'burn_through', x: payload.x, z: payload.z, dir: { x: payload.dirX, z: payload.dirZ },
      skip: payload.targetId, generation: payload.targetGeneration });
  }

  function spentVolley(effect, hit) {
    return cooling(`${effect}:${hit.rootAttackId}:${hit.targetId}:${hit.targetGeneration ?? ''}`, VOLLEY_TICKS + 1);
  }

  // The second lane of a volley through the same hull earns a third impact.
  // A ricochet returning through that hull is still the first bolt.
  function lanceHit(run, hit) {
    if (!(hit.damage > 0) || hit.projectileId == null) return;
    const id = hit.targetId, body = state.entities.get(id);
    const light = !body && helpers.pack?.isShip?.(id);
    if (!light && !hostile(body)) return;
    // A light id already includes its generation. A full hull needs both.
    const generation = light ? null : occupantGenerationOf(body) ?? null;
    if (!light && hit.targetGeneration != null && hit.targetGeneration !== generation) return;
    const hits = run.telemetry.lanceWallHits ??= [];
    while (hits.length && state.tick - hits[0].tick > VOLLEY_TICKS) hits.shift();
    const first = hits.find(row => row.root === hit.rootAttackId && row.id === id && row.generation === generation);
    if (!first) {
      if (hits.length === 32) hits.shift();
      hits.push({ root: hit.rootAttackId, id, generation, tick: state.tick, bolt: hit.projectileId, boltLife: hit.projectileGeneration });
    } else if (first.bolt != null && (first.bolt !== hit.projectileId || first.boltLife !== hit.projectileGeneration)) {
      first.bolt = null;
      if (!spentVolley('lance', hit)) put({ kind: 'lance_wall', id, generation, light,
        damage: hit.damage, damageType: hit.damageType, x: hit.x, z: hit.z });
    }
  }

  function lanceWall(job) {
    if (job.light) {
      if (helpers.pack?.lanceTarget?.(job.id, job.damage, state.playerId)) pairFired('lance_wall', job);
      return;
    }
    const body = state.entities.get(job.id);
    if (!hostile(body) || (occupantGenerationOf(body) ?? null) !== job.generation) return;
    hurt(body, job.damage, job.damageType, job, 'pair_lance_wall', 'pair_lance_wall');
    const kernel = registry.get('combat')?.kernel;
    if (isShip(body) && body.hull > 0 && kernel?.statuses) {
      kernel.statuses.schedule(body, ensureCombatant(state, body, kernel.catalog), {
        id: 'status_tumbling', stacks: 1, durationTicks: 60, applyTick: state.tick,
        data: { kind: 'weapon_tumble', source: 'lance_wall', startedAt: state.simTime, until: state.simTime + 1 },
      }, { attackerId: state.playerId, actionId: null });
    }
    pairFired('lance_wall', job);
  }

  function onSpent(payload) {
    const run = live();
    if (!run || payload?.ownerId !== state.playerId || rank(run, SWARM_RANK_PIERCE_ID) < 3
      || state.tick - lastSpent < CARD_TRICKS.pierceBurstTicks) return;
    lastSpent = state.tick;
    put({ kind: 'spent', x: payload.x, z: payload.z });
  }

  function onLatched(payload) {
    const run = live();
    if (!run || rank(run, SWARM_RANK_LONG_REEL_ID) < 3 || payload?.targetId == null || !(payload.massRatio <= 1)) return;
    if (hostile(state.entities.get(payload.targetId))) put({ kind: 'yank', id: payload.targetId, attachmentId: payload.attachmentId });
  }

  function onDeployed(payload) {
    const run = live();
    const mine = payload && state.entities.get(payload.sourceId)?.ownerId === state.playerId;
    if (!run || !mine || !payload.center) return;
    if (payload.kind === 'well' && rank(run, SWARM_PULL_CARD_ID) > 0) {
      pull = { x: payload.center.x, z: payload.center.z, radius: finite(payload.radius),
        until: Math.min(finite(payload.expireAt) || Infinity, finite(state.simTime) + CARD_TRICKS.shots.holdS) };
    } else if (payload.kind === 'repulsor' && rank(run, SWARM_SHOVE_CARD_ID) > 0) {
      // The pilot can be aiming the next move by the time this cast settles.
      const aim = state.input?.aimWorld;
      put({ kind: 'bat', x: payload.center.x, z: payload.center.z, radius: finite(payload.radius) * CARD_TRICKS.shots.batReach,
        aimX: aim?.x, aimZ: aim?.z });
    }
  }

  /** The one place a pair's name goes up: each a few seconds apart, and never two on top of each other. */
  function onPair(payload) {
    const row = swarmPairById(payload?.id);
    if (!row || !live() || state.tick - lastWord < CARD_TRICKS.wordGapTicks
      || state.tick - (wordAt.get(row.id) ?? -Infinity) < CARD_TRICKS.wordTicks) return;
    lastWord = state.tick;
    wordAt.set(row.id, state.tick);
    bus.emit('run:comboSeen', { id: row.id, name: row.name, x: payload.x, z: payload.z });
  }

  // ---- the tick --------------------------------------------------------------------------------

  function chainFrom(job) {
    const reach = CARD_TRICKS.chainReach;
    let best = null, bestD = reach * reach;
    const consider = (pos) => {
      const d = (pos.x - job.x) ** 2 + (pos.z - job.z) ** 2;
      if (d < bestD) { bestD = d; best = pos; }
    };
    for (const body of entityIndexLane(state, 'shipLike') || state.entityList) if (hostile(body)) consider(body.pos);
    for (const mite of helpers.pack?.targetsNear?.(job, reach, []) || []) consider(mite.pos);
    if (best) burst(best, CARD_TRICKS.chain, 'chain_reactor');
  }

  function burnThrough(job) {
    const spec = CARD_TRICKS.burnThrough;
    const cos = Math.cos(spec.halfAngleDeg * Math.PI / 180);
    let lit = false;
    for (const body of entityIndexLane(state, 'shipLike') || state.entityList) {
      if (!hostile(body)) continue;
      if (body.id === job.skip && (job.generation == null || job.generation === occupantGenerationOf(body))) continue;
      const row = body.data?.lightRow;
      if (row && `light:${row.slot}:${row.gen}` === job.skip) continue;
      const dx = body.pos.x - job.x, dz = body.pos.z - job.z;
      const d = Math.hypot(dx, dz);
      if (d > spec.reach + finite(body.radius) || dx * job.dir.x + dz * job.dir.z < cos * d) continue;
      ignite(body, spec.burn);
      hurt(body, spec.damage, 'thermal', job, 'burn_through');
      lit = true;
    }
    const pack = helpers.pack?.strike?.({ pos: job, radius: spec.reach, dir: job.dir, halfAngleDeg: spec.halfAngleDeg,
      damage: spec.damage, broodDamage: spec.mite, cause: 'fire', excludeId: job.skip, ownerId: state.playerId,
      statuses: [{ id: 'status_burning', stacks: 1, durationTicks: spec.burn * 60 }] });
    const points = [];
    for (let i = 1; i <= 5; i++) points.push({ x: job.x + job.dir.x * i * 22, z: job.z + job.dir.z * i * 22, tick: state.tick });
    fireSlot = (fireSlot + 1) % 6;
    bus.emit('hazard:fireWake', { entityId: `burn_through_${fireSlot}`, kind: 'fire', tick: state.tick, points });
    if (lit || pack?.hits > 0) pairFired('burn_through', job);
  }

  function ram(job, ship) {
    const spec = CARD_TRICKS.ram;
    if (!(ship.shield > 0)) return;
    const share = Math.min(1, ship.shield / ship.shieldMax);
    ship.shield = 0;
    shieldArmed = false;     // the pilot spent it: there is no shield left to break
    burst(job, { radius: spec.radius + spec.perShield * share, damage: spec.damage, speed: spec.speed }, 'battering_ram', 0.5 + 0.5 * share);
    pairFired('battering_ram', job);
  }

  function yank(job, ship) {
    const body = state.entities.get(job.id);
    if (hostile(body) && registry.get('tetherGameplay')?.yankCatch(job.attachmentId, ship, body, CARD_TRICKS.yankSpeed)) {
      stampPlayerThrow(state, body);
    }
  }

  function sling(body, to, speed) {
    if (body.lightRow) return helpers.pack.slingTarget(body.id, to, speed, state.playerId);
    const dx = to.x - body.pos.x, dz = to.z - body.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 1) return false;
    const push = speed * (resolvePhysicsBodySpec(body)?.mass || finite(body.mass));
    const accepted = deliverPhysicalImpulse(state, body, { x: dx / d * push, z: dz / d * push },
      { actorId: state.playerId, weaponId: null, tag: 'massline', appliedTick: state.tick }, { port: helpers.combatPhysics });
    if (accepted) stampPlayerThrow(state, body);
    return accepted;
  }

  // Called only on a completed swing or a landed shot. Keep the closest few in lane
  // order for ties, without sorting or mutating the entire ship list.
  function closest(center, except, radius, limit) {
    const picks = [];
    const consider = body => {
      const d2 = (body.pos.x - center.x) ** 2 + (body.pos.z - center.z) ** 2;
      if (d2 > radius * radius) return;
      let i = picks.length;
      while (i && picks[i - 1].d2 > d2) i--;
      if (i === limit) return;
      picks.splice(i, 0, { body, d2 });
      if (picks.length > limit) picks.pop();
    };
    for (const body of entityIndexLane(state, 'shipLike') || state.entityList) {
      if (body.id !== except && hostile(body)) consider(body);
    }
    const rows = lightGrabOf(state)?.hostiles(center.x, center.z, radius, limit, true);
    if (rows) for (const row of rows) consider(row);
    return picks;
  }

  function plant(run, pos, gen) {
    if (!(gen > 0 && gen < CARD_TRICKS.bomb.generations)) return;
    (run.telemetry.bombDaisy ??= []).push({ x: pos.x, z: pos.z, at: state.tick + CARD_TRICKS.bomb.fuse, gen: gen + 1 });
  }

  function onPackBombKill(pos, gen) {
    const run = live();
    if (run && rank(run, SWARM_RANK_BOMB_ID)) plant(run, pos, gen);
  }

  // Copy the pooled receipt now. A dead ship can leave the world before the
  // next tick, and a shove by itself is not a Bomb kill.
  function onDamage(hit) {
    if (!(hit?.hullDamage > 0) || hit.attackerId !== state.playerId) return;
    const origin = hit.origin;
    const gun = origin?.kind === 'weapon';
    const gen = origin?.kind === 'bomb' || origin?.chargeId === 'charge_standard' ? 1 : origin?.daisyGen;
    if (gun ? !isStaked(state, hit.targetId) : !gen || gen >= CARD_TRICKS.bomb.generations || hit.after?.hull !== 0) return;
    const run = live();
    if (!run || !rank(run, gun ? SWARM_RANK_PIN_ID : SWARM_RANK_BOMB_ID)) return;
    const body = state.entities.get(hit.targetId);
    if (body?.type !== 'ship' && body?.type !== 'drone') return;
    if (hit.targetGeneration != null && occupantGenerationOf(body) !== hit.targetGeneration) return;
    if (!hit.targetHostileToPlayer && !heldEnemy(body)) return;
    if (gun) {
      const { x, z } = body.pos;
      (run.telemetry.pinArcs ??= []).push({ x, z, skip: body.id, damage: hit.hullDamage * CARD_TRICKS.pin.share });
    } else plant(run, body.pos, gen);
  }

  function afterHits({ pinArcs, bombDaisy }) {
    if (pinArcs?.length) {
      const { reach, targets } = CARD_TRICKS.pin;
      for (const hit of pinArcs) {
        for (const { body } of closest(hit, hit.skip, reach, targets)) {
          if (body.lightRow) helpers.pack.strikeTarget(body.id, { damage: hit.damage, ownerId: state.playerId });
          else hurt(body, hit.damage, 'energy', body.pos, 'cardset_pin_arc', 'cardset_pin_arc');
        }
      }
      pinArcs.length = 0;
    }
    while (bombDaisy?.length && bombDaisy[0].at <= state.tick) {
      const bomb = bombDaisy.shift();
      registry.get('impulseCharges').comboBlast(state, bomb, state.playerId,
        { trigger: 'daisy_chain', daisyGen: bomb.gen });
    }
  }

  function lasso(run, line, ship, load) {
    const saved = run.telemetry;
    if (!load?.pos || load.alive === false || (line.phase !== 'loaded' && line.phase !== 'overload')) {
      if (saved.lasso) saved.lasso.id = null;
      return;
    }
    const swing = saved.lasso ??= { ready: 0 };
    if (state.tick < swing.ready) return;
    const angle = Math.atan2(load.pos.z - ship.pos.z, load.pos.x - ship.pos.x);
    // A line without a separate attachment still needs a JSON-safe identity
    // in the run. An undefined telemetry value invalidates every Swarm system.
    const attachment = line.attachmentId ?? null;
    if (swing.id !== load.id || swing.line !== attachment) {
      swing.id = load.id; swing.line = attachment;
      swing.sum = 0; swing.angle = angle;
      return;
    }
    const delta = angle - swing.angle;
    swing.angle = angle;
    const circle = 2 * Math.PI;
    swing.sum += delta > Math.PI ? delta - circle : delta < -Math.PI ? delta + circle : delta;
    if (Math.abs(swing.sum) < circle - 1e-9) return;
    swing.id = null;
    const { speed, targets, rearm } = CARD_TRICKS.lasso;
    const caught = closest(ship.pos, load.id, line.restLength, targets);
    let sent = 0;
    for (const { body } of caught) if (sling(body, load.pos, speed)) sent++;
    if (!sent) return;
    swing.ready = state.tick + rearm;
    bus.emit('run:comboSeen', { id: 'rigger_lasso', name: 'LASSO', x: load.pos.x, z: load.pos.z });
  }

  /** The Rope as an edge: cut with a sweep (Cheese Wire), burn on touch (FUSE). */
  function rope(run, ship) {
    const cuts = rank(run, SWARM_CHEESE_WIRE_ID) > 0;
    const burns = swarmPairLive(run, 'fuse');
    const line = state.player?.tether;
    if ((line?.active || run.telemetry.lasso) && rank(run, 'rigger_lasso')) {
      lasso(run, line, ship, line?.active && state.entities.get(line.targetId));
    }
    if ((!cuts && !burns) || !line?.active || line.targetId == null || line.phase === 'slack') return;
    if (state.tick - lastRope < CARD_TRICKS.rope.everyTicks) return;
    const load = state.entities.get(line.targetId);
    if (!load || load.alive === false || !load.pos) return;
    lastRope = state.tick;
    const spec = CARD_TRICKS.rope;
    seg.from.x = ship.pos.x; seg.from.z = ship.pos.z;
    seg.to.x = load.pos.x; seg.to.z = load.pos.z;
    const length = Math.hypot(seg.to.x - seg.from.x, seg.to.z - seg.from.z);
    if (length < 20) return;
    const nx = -(seg.to.z - seg.from.z) / length, nz = (seg.to.x - seg.from.x) / length;
    const shipAcross = finite(ship.vel?.x) * nx + finite(ship.vel?.z) * nz;
    const loadAcross = finite(load.vel?.x) * nx + finite(load.vel?.z) * nz;
    let touched = null;
    function cross(body, row) {
      toSegment(body.pos, seg.from, seg.to, near);
      if (near.d2 > (spec.width + finite(body.radius)) ** 2) return;
      const sweep = Math.abs(shipAcross + (loadAcross - shipAcross) * near.t - finite(body.vel?.x) * nx - finite(body.vel?.z) * nz);
      const cut = cuts && sweep >= spec.sweep;
      if (!cut && !burns) return;
      // Catching a ship on the Rope or letting it go must not grant another hit.
      const heldRow = body.data?.lightRow;
      const life = heldRow ? `light:${heldRow.slot}:${heldRow.gen}`
        : row ? body.id : `rope:${body.id}:${occupantGenerationOf(body)}`;
      if (cooling(life, spec.againTicks)) return;
      if (!row) {
        if (burns) { ignite(body, spec.burn); touched = body.pos; }
        if (cut) hurt(body, spec.cut, 'kinetic', body.pos, 'cheese_wire');
        return;
      }
      const hull = body.type === 'ship';
      if (burns && hull && helpers.pack.igniteTarget(body.id, spec.burn, state.playerId)) touched = body.pos;
      const damage = (cut ? (hull ? spec.cut : spec.cutMite) : 0) + (burns && !hull ? spec.burnMite : 0);
      if (damage > 0) {
        const hit = helpers.pack.strikeTarget(body.id, { damage, ownerId: state.playerId, cause: 'tether' });
        if (hit && burns && !hull) touched = body.pos;
      }
    }
    for (const body of entityIndexLane(state, 'shipLike') || state.entityList) {
      if (body !== load && hostile(body)) cross(body, false);
    }
    const rows = helpers.pack?.targetsOnLine?.(seg.from, seg.to, spec.width, 16);
    if (rows) for (const body of rows) cross(body, true);
    if (!burns) return;
    const count = Math.min(14, Math.floor(length / 20));
    fusePoints.length = 0;
    for (let i = 1; i <= count; i++) {
      const t = i / (count + 1);
      fusePoints.push({ x: seg.from.x + (seg.to.x - seg.from.x) * t, z: seg.from.z + (seg.to.z - seg.from.z) * t, tick: state.tick });
    }
    bus.emit('hazard:fireWake', { entityId: 'fuse', kind: 'fire', tick: state.tick, points: fusePoints });
    if (touched) pairFired('fuse', touched);
  }

  // ---- Pull and Shove against enemy shots ------------------------------------------------------

  const isShot = (shot, ship) => shot && shot.alive !== false && shot.type === 'projectile' && shot.pos && shot.vel
    && !shot.data?.seeker && shot.ownerId !== state.playerId && shot.team !== ship.team;

  function course(x, z, speed) {
    const d = Math.hypot(x, z) || 1;
    turn.velocity.x = x / d * speed; turn.velocity.z = z / d * speed;
    turn.yaw = Math.atan2(z, x); turn.tick = state.tick;
    return turn;
  }

  function bend(shot, dx, dz, d) {
    const speed = Math.hypot(shot.vel.x, shot.vel.z) || 1;
    const weight = CARD_TRICKS.shots.turn;
    return course(shot.vel.x / speed * (1 - weight) + dx / d * weight,
      shot.vel.z / speed * (1 - weight) + dz / d * weight, Math.max(120, speed * 0.985));
  }

  function circle(shot, center, index) {
    const spec = CARD_TRICKS.shots;
    let dx = shot.pos.x - center.x, dz = shot.pos.z - center.z;
    // A bolt caught dead centre still needs an axis to start its orbit.
    if (!dx && !dz) dx = 1;
    const d = Math.hypot(dx, dz);
    const pullIn = (d - spec.orbit - (index % 3) * 7) / spec.orbit;
    return course(-dz / d - dx / d * pullIn, dx / d - dz / d * pullIn, spec.orbitSpeed);
  }

  function release(shot, ship, job) {
    let dx = finite(job.aimX, shot.pos.x) - shot.pos.x;
    let dz = finite(job.aimZ, shot.pos.z) - shot.pos.z;
    if (!dx && !dz) {
      dx = shot.pos.x - ship.pos.x;
      dz = shot.pos.z - ship.pos.z;
      if (!dx && !dz) dx = 1;
    }
    return course(dx, dz, CARD_TRICKS.shots.speed);
  }

  /** From here on the shot is the pilot's, and it hits like something he meant. */
  function take(shot, ship) {
    shot.ownerId = state.playerId;
    shot.team = ship.team;
    const data = shot.data || (shot.data = {});
    data.attackSource = { id: state.playerId, team: ship.team, life: occupantGenerationOf(ship) };
    data.targetId = null;
    data.damage = finite(data.damage) * CARD_TRICKS.shots.damage;
    const packet = data.damagePacket || data.packet;
    if (packet?.channels) {
      const channels = {};
      for (const [id, value] of Object.entries(packet.channels)) channels[id] = finite(value) * CARD_TRICKS.shots.damage;
      data.damagePacket = { ...packet, channels };
      if (data.packet) data.packet = data.damagePacket;
    }
  }

  function freshFlight(shot, seconds, speed) {
    shot.ttl = Math.max(finite(shot.ttl), seconds);
    shot.data.spawnPos = { x: shot.pos.x, z: shot.pos.z };
    shot.data.flightDistance = seconds * speed;
  }

  function pruneHeld() {
    for (let i = held.length - 1; i >= 0; i--) {
      const { shot, life, until } = held[i];
      if (shot.alive === false || occupantGenerationOf(shot) !== life) held.splice(i, 1);
      else if (state.simTime + 1e-9 >= until) {
        shot.alive = false;
        held.splice(i, 1);
      }
    }
  }

  function pullShots(run, ship) {
    const spec = CARD_TRICKS.shots;
    if (pull && state.simTime >= pull.until) pull = null;
    const keeps = pull && swarmPairLive(run, 'spit_back');
    if (pull) {
      helpers.pack?.turnLobs?.(pull, pull.radius, CARD_TRICKS.acidHome, true);
      const lane = entityIndexLane(state, 'projectiles') || state.entityList;
      for (let i = 0; i < lane.length; i++) {
        const shot = lane[i];
        if (!isShot(shot, ship)) continue;
        const dx = pull.x - shot.pos.x, dz = pull.z - shot.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > pull.radius) continue;
        if (d > spec.eatAt) queueProjectileContinuation(shot, bend(shot, dx, dz, d));
        else if (keeps && held.length + packHeld < spec.max) {
          take(shot, ship);
          held.push({ shot, life: occupantGenerationOf(shot), x: pull.x, z: pull.z, until: state.simTime + spec.holdS });
        } else shot.alive = false;
      }
    }
    for (let i = 0; i < held.length; i++) {
      const row = held[i];
      freshFlight(row.shot, 2, spec.orbitSpeed);
      queueProjectileContinuation(row.shot, circle(row.shot, row, i));
    }
    // Native gun rounds stay in the shot table. A slot can change occupants
    // after any impact, so count the live orbits and never cache their slots.
    if (!pull && !packHeld) return;
    let count = 0;
    helpers.pack?.turnBolts?.(pull, bolt => {
      if (!bolt.held) {
        const dx = pull.x - bolt.pos.x, dz = pull.z - bolt.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > spec.eatAt) return bend(bolt, dx, dz, d).velocity;
        if (!keeps || held.length + packHeld >= spec.max) return null;
        bolt.held = true;
        bolt.team = 0; bolt.damage *= spec.damage; bolt.ttl = spec.holdS;
        bolt.center.x = pull.x; bolt.center.z = pull.z;
        packHeld++;
      }
      return circle(bolt, bolt.center, held.length + count++).velocity;
    });
    packHeld = count;
  }

  function bat(job, ship) {
    const spec = CARD_TRICKS.shots;
    helpers.pack?.turnLobs?.(job, job.radius, CARD_TRICKS.acidBack, false, acid);
    const lane = entityIndexLane(state, 'projectiles') || state.entityList;
    for (let i = 0; i < lane.length; i++) {
      const shot = lane[i];
      if (!isShot(shot, ship)) continue;
      const dx = shot.pos.x - job.x, dz = shot.pos.z - job.z;
      if (dx * dx + dz * dz > job.radius * job.radius) continue;
      const shooter = state.entities.get(shot.ownerId);
      take(shot, ship);
      freshFlight(shot, 2, spec.speed);
      const back = shooter?.pos && shooter.alive !== false
        ? course(shooter.pos.x - shot.pos.x, shooter.pos.z - shot.pos.z, spec.speed)
        : course(dx, dz, spec.speed);
      queueProjectileContinuation(shot, back);
    }
    // SPIT BACK repays one volley at the pointer, even across both shot stores.
    let first = null;
    for (const { shot } of held) {
      freshFlight(shot, 2, spec.speed);
      queueProjectileContinuation(shot, release(shot, ship, job));
      first ??= shot.pos;
    }
    helpers.pack?.turnBolts?.(job, bolt => {
      bolt.ttl = 2;
      if (!bolt.held) {
        // A straight enemy round carries its incoming line, not a shooter id.
        bolt.team = 0; bolt.damage *= spec.damage;
        return course(-bolt.vel.x, -bolt.vel.z, spec.speed).velocity;
      }
      bolt.held = false;
      first ??= { ...bolt.pos };
      return release(bolt, ship, job).velocity;
    });
    packHeld = held.length = 0;
    if (first) pairFired('spit_back', first);
  }

  const ACTS = {
    shield: (job, ship) => burst(ship.pos, CARD_TRICKS.shieldBurst, 'shield_break'),
    ram,
    spent: (job) => burst(job, CARD_TRICKS.pierceBurst, 'pierce_spent'),
    chain: chainFrom,
    burn_through: burnThrough,
    lance_wall: lanceWall,
    firestorm: (job) => { burst(job, CARD_TRICKS.firestorm, 'firestorm'); pairFired('firestorm', job); },
    yank,
    bat,
  };

  function clear() {
    if (packHeld) helpers.pack?.turnBolts?.(null, () => null);
    packHeld = 0;
    queue.length = held.length = acid.length = 0;
    again.clear(); wordAt.clear(); nextPrune = 0;
    pull = null; shieldArmed = null;
    lastWord = lastChain = lastSpent = lastRope = -Infinity;
  }

  return {
    init() {
      const on = (event, fn) => unsubs.push(bus.on(event, fn));
      on('entity:killed', onKilled);
      on('swarm:broodKills', onPackKills);
      on('light:killed', (p) => { for (const b of p.batches) onPackKills(b); });
      helpers.onPackBombKill = onPackBombKill;
      helpers.packLandings = landings;
      on('shieldDown', onShieldDown);
      on('physics:impact', onImpact);
      on('combat:damage', onDamage);
      on('projectile:pierced', onPierced);
      on('projectile:spent', onSpent);
      on('tether:latched', onLatched);
      on('fields:deployed', onDeployed);
      on('swarm:pair', onPair);
      for (const event of ['run:started', 'run:waveCleared', 'run:ended', 'save:restoring', 'save:loaded', 'sector:exit']) on(event, clear);
    },
    destroy() {
      if (helpers.onPackBombKill === onPackBombKill) delete helpers.onPackBombKill;
      if (helpers.packLandings === landings) delete helpers.packLandings;
      for (const off of unsubs.splice(0)) if (typeof off === 'function') off();
      clear();
    },
    update() {
      const run = live();
      const ship = pilot();
      if (!run || !ship) { if (pull || queue.length || held.length || packHeld || acid.length) clear(); return; }
      // A contact, timeout or pooled occupant change can precede this tick’s Shove.
      if (held.length) pruneHeld();
      // A shield that has half filled again can break again. One reading of the ship, so a save
      // made with a broken shield comes back with a broken shield.
      if (shieldArmed !== true && ship.shieldMax > 0) shieldArmed = ship.shield >= CARD_TRICKS.shieldRearm * ship.shieldMax;
      for (let n = queue.length; n > 0; n--) {
        const job = queue.shift();
        ACTS[job.kind](job, ship, run);
      }
      afterHits(run.telemetry);
      rope(run, ship);
      if (pull || held.length || packHeld) pullShots(run, ship);
      for (let i = acid.length - 1; i >= 0; i--) {
        if (acid[i].at > state.simTime) continue;
        burst(acid[i], CARD_TRICKS.acid, 'acid_back');
        acid.splice(i, 1);
      }
    },
    /** For tests: what is being held right now. */
    inspect: () => ({ queued: queue.length, held: held.length + packHeld, pull: !!pull, shieldArmed }),
  };
}
