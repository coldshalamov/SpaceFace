// Chance encounters start on approach and keep running when the pilot flies away.
// plantRuntime owns the clock and restarts. Each encounter supplies fresh spawn
// specs in arrival order, then decides what the pilot's actions mean.
import { distXZDefaulted } from '../core/math.js';
import { occupantLifeOf } from '../core/entity.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { beginEncounter, destroyAfterCleanup, inPilotsHands, kept, listenIfPresent, playerAttached, unsubscribe, unsubscribeSafely } from './plantSupport.js';
import { coast, cruise, follow, steerTo } from './plantMotion.js';
export { inPilotsHands, playerAttached };

export function laneSite(sectorId, x, z, activationRadiusWu) {
  const anchor = Object.freeze(sectorLocalToGlobalForSector({ x, z }, sectorId));
  return { sectorId, anchor, activationRadiusWu };
}

// Keep no dead hull alive. Unstamped bodies (standalone callers) can only
// prove identity by reference. A number alone is never an actor.
export function spawnActor(plant, spec) {
  if (!spec) return null;
  const body = plant.helpers.spawnEntity(spec);
  if (body?.id == null) return null;
  const life = occupantLifeOf(body);
  return life === null ? { id: body.id, body } : { id: body.id, life };
}

export function actor(state, ref) {
  if (!ref) return null;
  const body = state.entities?.get(ref.id);
  return (ref.body ? body === ref.body : occupantLifeOf(body) === ref.life) ? body : null;
}

export function movingActor(state, ref) {
  const body = actor(state, ref);
  return body?.data && body.alive !== false && body.pos && body.vel ? body : null;
}

export function playerThrew(state, body, now) {
  const data = body?.data;
  if (!data) return false;
  return Number(data.thrownByPlayerUntil) > now
    || (data.lastThrowerId != null && String(data.lastThrowerId) === String(state.playerId));
}

/** True while the pilot has this body: it coasts for the turn, and the scene must not steer it. */
export function leftToPilot(state, body, now, turnS) {
  if (!inPilotsHands(state, body, now)) return false;
  coast(body, turnS);
  return true;
}

const HOME_WU_S = 90;
const taken = new WeakSet(); // bodies the pilot pulled off their path

/** `follow`, for a body the pilot may have. Let go far from its path, it flies back; it does not jump. */
export function followUnlessHeld(state, body, now, x, z, turnS) {
  if (leftToPilot(state, body, now, turnS)) {
    taken.add(body);
    return;
  }
  if (taken.has(body)) {
    if (Math.hypot(x - body.pos.x, z - body.pos.z) > 30) {
      steerTo(body, x, z, HOME_WU_S, turnS);
      return;
    }
    taken.delete(body);
  }
  follow(body, x, z, turnS);
}

/** Keep a scene's ship on its course, except while it is in the pilot's hands. */
export function holdCourse(state, body, vx, vz, now) {
  if (inPilotsHands(state, body, now)) coast(body);
  else cruise(body, vx, vz);
}

export function playerImpact(state, id, hit) {
  if (id == null) return false;
  const a = hit.aId ?? hit.entityId;
  const b = hit.bId ?? hit.otherId;
  return (a === id && String(b) === String(state.playerId)) || (b === id && String(a) === String(state.playerId));
}

export function markPlayerImpact(role, field = 'playerTouched') {
  return (on, state) => on('physics:impact', (scene, hit) => {
    const ref = scene[role];
    if (!playerImpact(state, ref?.id, hit)) return;
    const body = actor(state, ref);
    if (body?.data && body.alive !== false) body.data[field] = true;
  });
}

export function laneEncounter({ name, site, destination, needsVelocity, receipt, actors, enter, bind, step }) {
  const { anchor, activationRadiusWu, homeSector } = site;
  const sectorId = site.sectorId ?? site.sector ?? homeSector;
  // A pod with a home sector can be towed through any gate. Only its first
  // turn is local. A fixed route, by contrast, names both endpoints.
  const sectors = homeSector ? null : Object.freeze(destination ? [sectorId, destination] : [sectorId]);
  return {
    name, modes: ['flight'], sectors,
    init(ctx) {
      beginEncounter(this, ctx);
      // Bind in roster order, even when the encounter hasn't spawned yet.
      if (bind) {
        const on = listenIfPresent(this);
        bind.call(this, (event, fn) => on(event, payload => {
          if (this._scene && payload) fn(this._scene, payload);
        }), ctx.state);
      }
    },
    destroy() {
      unsubscribe(this);
      this.state = this.helpers = this.bus = this._scene = null;
    },
    update(dt, state) {
      if (state?.mode !== 'flight' || state.run?.kind === 'survival') return;
      const sector = state.world?.currentSectorId;
      if (sectors && !sectors.includes(sector)) return;
      const player = state.entities?.get(state.playerId);
      if (!player?.pos || (needsVelocity && !player.vel)) return;
      const now = Number.isFinite(state.simTime) ? state.simTime : 0;
      if (this._scene) return step.call(this, this._scene, state, player, dt, now);
      // Repeatable scenes have no saved completion flag.
      if (sector !== sectorId || (receipt !== false && kept(this, receipt))) return;
      if (actors && typeof this.helpers?.spawnEntity !== 'function') return;
      if (Math.hypot(player.pos.x - anchor.x, player.pos.z - anchor.z) > activationRadiusWu) return;

      // Only the first turn builds actors. Starting a scene must not also
      // advance its clock, move a ship or resolve a choice on that turn.
      const scene = this._scene = {};
      if (actors) for (const [role, spec] of Object.entries(actors.call(this, now))) {
        scene[role] = Array.isArray(spec)
          ? spec.map(item => spawnActor(this, item)).filter(Boolean)
          : spawnActor(this, spec);
      }
      enter?.call(this, scene, now);
    },
  };
}

// Roadside jobs share an approach and a saved world outcome. Keep spawn calls
// sequential: some actors depend on an earlier spawn, and the host records each
// body for cleanup on departure. Offers can listen even before the first turn.
export function roadsideJob({ name, site, settled, reset, bind, close, spawn, step, ...actions }) {
  return {
    name, modes: ['flight'], sectors: Object.freeze([site.sector]),
    ...actions,
    init(ctx) {
      // beginEncounter calls destroy, which also resets the job's local fields.
      beginEncounter(this, ctx, { nullableBus: true });
      if (bind) bind.call(this, listenIfPresent(this));
    },
    destroy() {
      close?.call(this);
      unsubscribeSafely(this);
      this.state = this.bus = this.helpers = null;
      this._spawned = this._done = false;
      reset.call(this);
    },
    update(dt, state) {
      if (state?.mode !== 'flight' || state.run?.kind === 'survival') return;
      if (state.world?.currentSectorId !== site.sector || this._done) return;
      const player = state.entities?.get(state.playerId);
      if (!player?.pos) return;
      const now = Number.isFinite(state.simTime) ? state.simTime : 0;
      if (this._spawned) return step.call(this, dt, state, player, now);
      if (settled(state.world) || distXZDefaulted(player.pos, site.anchor) > site.activationRadiusWu) return;
      if (typeof this.helpers?.spawnEntity !== 'function') return;
      this._spawned = true;
      spawn.call(this, now);
    },
  };
}

// A station scene only advances in its home sector. Publish that same guard
// to the host so off-sector turns never enter the scheduled bucket. Listeners
// stay bound, including those that clear props and memories on departure.
export function sectorScene({ sectorId, plId }, { propRole, start, turn, ...scene }) {
  if (propRole) scene._spawn = function spawnProp(spec) {
    const spawn = this.helpers?.spawnEntity;
    if (typeof spawn !== 'function') return null;
    const data = spec.data || {};
    spec.data = { ...data, plants: { ...data.plants, [plId]: { role: propRole } } };
    const body = spawn(spec);
    if (body?.id != null) this._ownedIds.add(body.id);
    return body || null;
  };
  return {
    ...scene, modes: ['flight'], sectors: Object.freeze([sectorId]),
    init(ctx) {
      beginEncounter(this, ctx, { nullableBus: true });
      this._accum = 0;
      start.call(this, listenIfPresent(this));
    },
    destroy: destroyAfterCleanup,
    update(dt) {
      const state = this.state;
      if (!state || !this.bus || (state.mode && state.mode !== 'flight')) return;
      if (state.world?.currentSectorId === sectorId) turn.call(this, dt, state);
    },
  };
}

// Some clocks start only while their anchor exists. Check at the scene's own
// point of use and retain its original reset-to-zero cadence.
export function sceneDue(scene, dt, period) {
  scene._accum += dt;
  if (scene._accum < period) return false;
  scene._accum = 0;
  return true;
}
