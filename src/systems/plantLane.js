// Chance encounters start on approach and keep running when the pilot flies away.
// plantRuntime owns the clock and restarts. Each encounter supplies fresh spawn
// specs in arrival order, then decides what the pilot's actions mean.
import { occupantLifeOf } from '../core/entity.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { kept } from './plantSupport.js';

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
  const body = state.entities.get(ref.id);
  return (ref.body ? body === ref.body : occupantLifeOf(body) === ref.life) ? body : null;
}

export function drift(body, dt) {
  body.pos.x += body.vel.x * dt;
  body.pos.z += body.vel.z * dt;
}

export function playerAttached(state, body) {
  const links = state.combat?.attachments?.byId;
  for (const id in links) {
    const link = links[id];
    if (link && String(link.targetId) === String(body.id) && String(link.ownerId) === String(state.playerId)) return true;
  }
  return false;
}

export function playerThrew(state, body, now) {
  const data = body.data;
  return Number(data.thrownByPlayerUntil) > now
    || (data.lastThrowerId != null && String(data.lastThrowerId) === String(state.playerId));
}

export function laneEncounter({ name, site, destination, needsVelocity, actors, enter, step }) {
  const { sectorId, anchor, activationRadiusWu } = site;
  const sectors = Object.freeze(destination ? [sectorId, destination] : [sectorId]);
  return {
    name, modes: ['flight'], sectors,
    init(ctx) {
      this.state = ctx.state;
      this.helpers = ctx.helpers;
      this.bus = ctx.bus;
      this._scene = null;
    },
    destroy() {
      this.state = this.helpers = this.bus = this._scene = null;
    },
    update(dt, state) {
      if (state?.mode !== 'flight' || state.run?.kind === 'survival') return;
      const sector = state.world?.currentSectorId;
      if (!sectors.includes(sector)) return;
      const player = state.entities?.get(state.playerId);
      if (!player?.pos || (needsVelocity && !player.vel)) return;
      const now = Number.isFinite(state.simTime) ? state.simTime : 0;
      if (this._scene) return step.call(this, this._scene, state, player, dt, now);
      if (sector !== sectorId || kept(this) || typeof this.helpers?.spawnEntity !== 'function') return;
      if (Math.hypot(player.pos.x - anchor.x, player.pos.z - anchor.z) > activationRadiusWu) return;

      // Only the first turn builds actors. Starting a scene must not also
      // advance its clock, move a ship or resolve a choice on that turn.
      const scene = this._scene = {};
      for (const [role, spec] of Object.entries(actors.call(this, now))) {
        scene[role] = Array.isArray(spec)
          ? spec.map(item => spawnActor(this, item)).filter(Boolean)
          : spawnActor(this, spec);
      }
      enter?.call(this, scene, now);
    },
  };
}
