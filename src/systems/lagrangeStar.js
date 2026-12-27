// The star you feed: Lagrange's core once the pilot starts throwing things into it.
//
// What he throws in is swallowed and pays. The star grows, brightens and pulls harder, and drags small ships
// in after it. When he feeds it the last piece it swells for two seconds, then lets go of everything in one
// shove that throws the room into its own wrecks and walls, and is small and quiet again.
//
// Only the pilot can feed it that last piece (LAGRANGE_STAR.brim). How full it is lives on the run
// (runStar in core/runState.js, written by runSession). survivalArena ticks this and owns the field and the
// throat it widens; everyone else reads lagrangeStarFill and lagrangeStarSwell.

import { runStar } from '../core/runState.js';
import { isDynamicPhysicsBodyEntity, queuePhysicsImpulse, resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { haulCarriedBy } from '../combat/haulState.js';
import { publishHitstunImpulse, readRecentImpulseProvenance, recordImpulseProvenance } from '../combat/impulseKernel.js';
import { getCombatKernel } from '../combat/kernel.js';
import { stampPlayerThrow } from './collisionConsequences.js';
import {
  LAGRANGE_STAR as STAR, isLagrangeSlingshot, lagrangeSheltered, lagrangeShoveAt, lagrangeStarFill,
  lagrangeStarSwell, lagrangeStarThroat, markLagrangeShoved,
} from './lagrangeCrucible.js';

/** A swallowed hull or rock is worth this much of the star, by its mass. */
const mealOf = mass => Math.max(5, Math.min(14, 4 + mass * 0.1));
const MITE_MEAL = 0.5;
/** Ten Scrap is a gunned-down wasp. A wasp's wreck pays 8 to an empty star and 17 to a full one. */
const SCRAP_PER_MEAL = 1.5;
/** A load that has been slung round first is worth as much more as it came back faster. */
const SLUNG_PAY = 1.6;
/** From here on what the star drags in is the pilot's doing. */
const FED = 0.15;
const BURN_REACH = 460, BURN = 170;
const PILOT_PUSH = 520, PILOT_BURN_REACH = 700, PILOT_BURN = 0.45;
const MITE_EVERY = 15;
const FLIES = new Set(['ship', 'drone', 'asteroid', 'wreck', 'payload']);

export function createLagrangeStar(room) {
  // The swell this room is running, and the front of its shove: `done` holds what the front has passed.
  let swellAt = null, shoved = null, beatAt = 0, pull = null, surge = 1;
  const emit = (event, payload) => room._emit(event, payload);
  const write = (mass, at = null) => emit('run:starRequested', { mass, swellAt: at });
  const pilotOf = state => state.entities.get(state.playerId);

  /** Did the pilot put this body where it is? */
  function byPilot(state, body) {
    return Number(body.data?.thrownByPlayerUntil) >= state.simTime
      || (state.player?.tether?.active === true && state.player.tether.targetId === body.id)
      || readRecentImpulseProvenance(body, state.tick)?.actorId === state.playerId;
  }

  /** It goes down as the pilot's: the kill, the pay and the words all ask the body. */
  function credit(state, body, magnitude) {
    recordImpulseProvenance(body, {
      actorId: state.playerId, weaponId: 'massline', tag: 'massline_throw', appliedTick: state.tick,
      magnitude, by: state.playerId, at: state.simTime,
    });
  }

  function grow(state, meal, thrown) {
    const { mass, swellAt: at } = runStar(state.run);
    if (at !== null || shoved) return;
    const next = mass + meal;
    if (!(thrown && next >= STAR.full)) { write(Math.max(mass, Math.min(STAR.brim, next))); return; }
    // Written with the bite itself: the round asks lagrangeStarBusy, and this may have been its last hull.
    swellAt = state.simTime;
    write(STAR.full, swellAt);
    emit('lagrange:starSwell', {});
    emit('audio:cue', { id: 'sfx_lagrange_star_swell', gain: 0.9, captionOwned: true });
    emit('alert', { key: 'lagrange:star', sev: 'warn', text: 'THE STAR IS FULL', ttl: STAR.swellS });
  }

  function pay(state, meal, body, count) {
    const slung = isLagrangeSlingshot(body, state.simTime);
    const credits = Math.round(meal * SCRAP_PER_MEAL * (1 + lagrangeStarFill(state)) * (slung ? SLUNG_PAY : 1));
    emit('run:awardRequested', { credits, score: credits * 10, xp: Math.round(credits / 4), reason: 'star_fed', wave: state.run.wave });
    emit('lagrange:fed', { credits, score: credits * 10, count, slung, x: body.pos.x, z: body.pos.z });
  }

  function remove(state, body) {
    const at = { id: body.id, mass: body.mass, cause: 'environment', x: body.pos.x, z: body.pos.z, scale: body.radius || 1 };
    const drop = room.ctx?.helpers?.removeEntity;
    if (typeof drop === 'function') drop(body.id, { reason: 'lagrange_swallowed' });
    else body.alive = false;
    emit('lagrange:swallowed', at);
  }

  return {
    byPilot,

    /** Does the star take this thrown body the moment it goes in, or only once it has sunk? */
    takesNow: (state, body) => Number(body.data?.thrownByPlayerUntil) >= state.simTime,

    /** Did the pilot send this hull in? One a fed star has dragged down is his kill too, but not his throw. */
    drags(state, body) {
      const his = byPilot(state, body);
      // The room only kills what is on record as his, and that record is a second shorter than a throw: a hull
      // that came round before it went in, or was held in on the Rope, needs it written again.
      if (his ? readRecentImpulseProvenance(body, state.tick)?.actorId !== state.playerId
        : lagrangeStarFill(state) >= FED && body.data?.boss == null) credit(state, body, 1);
      return his;
    },

    /** A hull has gone down the throat. The room pays for the kill, and the star for the meal if he threw it. */
    hullTaken(state, body, thrown) {
      const meal = mealOf(body.mass);
      if (thrown) pay(state, meal, body, 1);
      grow(state, meal, thrown);
    },

    /** Is this carrying a haul? Then the haul lets go of it all, and it all goes in. */
    swallowHaul(state, core) {
      const haul = haulCarriedBy(state, core.id, core.occupantGeneration ?? null);
      if (!haul?.ships.length) return;
      const aboard = haul.ships.map(ship => state.entities.get(ship.id)).filter(ship => ship && ship.alive !== false);
      emit('haul:swallowed', { coreId: core.id, coreGeneration: core.occupantGeneration ?? null });
      this.matterTaken(state, aboard, core);
    },

    /** Dead weight: rocks, wrecks and crates. What the pilot threw in pays; what fell in only feeds it. */
    matterTaken(state, bodies, thrownWith = bodies[0]) {
      const thrown = byPilot(state, thrownWith);
      let meal = 0;
      for (const body of bodies) meal += mealOf(body.mass);
      if (thrown) pay(state, meal, thrownWith, bodies.length);
      for (const body of bodies) remove(state, body);
      if (thrown || lagrangeStarFill(state) > 0) grow(state, meal, thrown);
    },

    tick(state, level, dt) {
      const run = state.run;
      if (!level?.vortex || run?.phase !== 'active') return;
      const core = level.vortex;
      const star = runStar(run);
      if (star.swellAt !== null && star.swellAt !== swellAt) {
        // The round it was swelling in is over. It is one piece short of it again.
        write(STAR.brim);
      } else if (swellAt !== null && state.simTime - swellAt >= STAR.swellS) {
        shoved = { front: 0, mites: 0, done: new Set() };
        write(0, swellAt);
        swellAt = null;
        emit('lagrange:starBurst', { x: core.x, z: core.z, reach: STAR.reach });
        emit('audio:cue', { id: 'sfx_lagrange_star_burst', gain: 1, duck: true });
      }
      const fill = lagrangeStarFill(state), swelling = lagrangeStarSwell(state) >= 0;
      this.fit(fill, swelling);
      if (shoved) this.shove(state, level, dt);
      else {
        if (fill >= FED && state.tick % MITE_EVERY === 0) {
          const eaten = (room.ctx?.helpers?.pack || room.ctx?.helpers?.brood)?.strike?.({ pos: core, radius: lagrangeStarThroat(fill), damage: 60,
            cause: 'collision', ownerId: state.playerId });
          if (eaten?.killed > 0) grow(state, eaten.killed * MITE_MEAL, false);
        }
        this.beat(state, core, fill, swelling);
      }
    },

    /** The room's own pull and the throat, as wide as the star is full. It lets go of everyone while it swells. */
    fit(fill, swelling) {
      const spec = room._installedFields?.[0];
      for (const toy of room._toys) if (toy.swallow === true) toy.radius = toy.anvilRadius = lagrangeStarThroat(fill);
      if (!spec) return;
      spec.quietStrength ??= spec.strength;
      const want = swelling ? spec.quietStrength * 0.4 : spec.quietStrength + STAR.pull * fill;
      const hot = room._surgeScale(spec.id);
      if (want === pull && hot === surge && spec.strength === want) return;
      pull = spec.strength = want;
      surge = hot;
      // A gust on top of a full star pulls no harder than the full star does, or no hull could leave it.
      room._fieldsSystem()?.updateExternal?.(spec.id, { strength: Math.min(want * hot, spec.quietStrength + STAR.pull) });
    },

    /** Its tick. The fuller it is the faster and the higher, so you can hear how full from anywhere in the room. */
    beat(state, core, fill, swelling) {
      if (fill < FED || swelling || state.simTime < beatAt) return;
      beatAt = state.simTime + 2.2 - 1.85 * fill;
      const pilot = pilotOf(state);
      const d = pilot?.pos ? Math.hypot(pilot.pos.x - core.x, pilot.pos.z - core.z) : 0;
      emit('audio:cue', { id: 'sfx_lagrange_star_tick', captionOwned: true, rate: 0.7 + 0.9 * fill,
        gain: (0.16 + 0.34 * fill) * Math.max(0.35, 1 - d / 2400) });
    },

    /** The front goes out through the room and throws each thing as it gets to it. */
    shove(state, level, dt) {
      const core = level.vortex;
      shoved.front += STAR.frontSpeed * dt;
      for (const body of state.entityList) {
        if (!FLIES.has(body.type) || body.alive === false || !body.pos) continue;
        const d = Math.hypot(body.pos.x - core.x, body.pos.z - core.z);
        if (d > shoved.front || d > STAR.reach || shoved.done.has(body.id)) continue;
        shoved.done.add(body.id);
        this.push(state, body, core, d, lagrangeSheltered(core, body.pos, level.solids));
      }
      // The pack goes in three goes, so the near ones do not wait for the far ones. Only the first burns.
      const ring = Math.floor(shoved.front / (STAR.reach / 3));
      if (ring > shoved.mites) {
        shoved.mites = ring;
        (room.ctx?.helpers?.pack || room.ctx?.helpers?.brood)?.strike?.({ pos: core, radius: Math.min(STAR.reach, ring * STAR.reach / 3),
          damage: ring === 1 ? 60 : 0, dv: STAR.push * 0.6, flingS: 1.4, edge: 0.3, cause: 'collision', ownerId: state.playerId });
      }
      if (shoved.front >= STAR.reach) shoved = null;
    },

    push(state, body, core, d, sheltered) {
      if (!isDynamicPhysicsBodyEntity(body)) return;
      const isPilot = body.id === state.playerId, mass = resolvePhysicsBodySpec(body).mass;
      const nx = (body.pos.x - core.x) / (d || 1), nz = (body.pos.z - core.z) / (d || 1);
      const heavy = isPilot ? 1 : Math.max(0.28, Math.min(1.15, (60 / mass) ** 0.35));
      const dv = (isPilot ? PILOT_PUSH : STAR.push) * lagrangeShoveAt(d) * heavy * (sheltered ? 0.15 : 1);
      if (!isPilot) { credit(state, body, dv * mass); stampPlayerThrow(state, body); }
      markLagrangeShoved(body, state.simTime);
      queuePhysicsImpulse(body, { x: nx * dv * mass, z: nz * dv * mass }, { tick: state.tick });
      if (sheltered || (body.type !== 'ship' && body.type !== 'drone')) return;
      // It takes the helm as well, or the hull's own engine would have stopped it inside its own length.
      if (!isPilot && dv > 0) {
        publishHitstunImpulse(room.ctx?.bus, { source: 'bomb', victimId: body.id, attackerId: state.playerId,
          worldBody: true, victimMass: mass, deltaV: dv, dirX: nx, dirZ: nz, hitSide: body.id % 2 ? 1 : -1, tick: state.tick });
      }
      const reach = isPilot ? PILOT_BURN_REACH : BURN_REACH;
      const damage = Math.max(0, 1 - d / reach) * (isPilot ? PILOT_BURN * body.hullMax : BURN);
      const kernel = damage > 0 && room.ctx ? getCombatKernel(room.ctx) : null;
      kernel?.routeDamage?.({
        attackerId: isPilot ? state.run.arenaId : state.playerId, targetId: body.id,
        packet: scalarHitToDamagePacket({ damage, damageType: 'kinetic', pos: { x: body.pos.x, z: body.pos.z },
          approach: { x: nx, z: nz }, source: { kind: 'crusher_jaws', hullId: 'lagrange-star' } }),
        origin: { kind: 'crusher_jaws', id: 'lagrange-star' },
      });
    },
  };
}
