import { COMBAT_DRAW_ROW as ROW } from './combatDrawPacket.js';
import { weaponDrawKey, weaponDrawRecipe } from '../render/weapons/recipes.js';

export const PROJECTILE_DRAW_SCOPE = 1;
const finite = (value) => Number.isFinite(value) ? value : 0;

/** Project the existing projectile working set without consulting the presentation journal. */
export function createProjectileDrawWriter() {
  const lives = new WeakMap();
  return function fill(state, { rows, capacity }) {
    const index = state.entityIndex;
    const projectiles = index?.ready === true ? index.projectiles : state.entityList;
    let rowCount = 0;
    for (const entity of projectiles ?? []) {
      if (!entity || entity.type !== 'projectile' || entity.alive === false) continue;
      if (rowCount === capacity) return { rowCount: rowCount + 1 };
      const generation = entity.occupantGeneration;
      let life = lives.get(entity);
      if (!life || life.generation !== generation) {
        life = {
          generation,
          birthTick: state.tick,
          data: entity.data,
          key: weaponDrawKey(entity.data?.weaponId, entity.data),
          revision: 0,
        };
        lives.set(entity, life);
      } else if (life.data !== entity.data) {
        life.data = entity.data;
        const key = weaponDrawKey(entity.data?.weaponId, entity.data);
        if (life.key !== key) {
          life.key = key;
          life.revision++;
        }
      }
      const at = rowCount++ * ROW.STRIDE;
      rows[at + ROW.ID] = entity.id;
      rows[at + ROW.BIRTH_GENERATION] = generation;
      rows[at + ROW.BIRTH_TICK] = life.birthTick;
      rows[at + ROW.VISUAL_KEY] = life.key;
      rows[at + ROW.APPEARANCE_REVISION] = life.revision;
      rows[at + ROW.X] = entity.pos.x;
      rows[at + ROW.Y] = entity.pos.y;
      rows[at + ROW.Z] = entity.pos.z;
      rows[at + ROW.ROT] = finite(entity.rot);
      rows[at + ROW.BANK] = finite(entity.bank);
      rows[at + ROW.PITCH] = finite(entity.pitch);
      rows[at + ROW.VX] = entity.vel.x;
      rows[at + ROW.VY] = entity.vel.y;
      rows[at + ROW.VZ] = entity.vel.z;
      rows[at + ROW.ANGULAR_VELOCITY] = finite(entity.angVel);
      rows[at + ROW.FLAGS] = entity.flags?.noInterp === true ? 1 : 0;
      rows[at + ROW.ATTACHMENT_START] = 0;
      rows[at + ROW.ATTACHMENT_COUNT] = 0;
      rows[at + ROW.RADIUS] = entity.radius;
      rows[at + ROW.TEAM] = entity.team ?? 0;
      rows[at + ROW.OWNER_ID] = entity.ownerId ?? 0;
    }
    return { rowCount };
  };
}

/** Retain presentation rows across frames, but never interpolate across lives. */
export function createProjectileDrawView({ scope = PROJECTILE_DRAW_SCOPE, isActorRecipe } = {}) {
  const entities = [];
  const spare = [];
  let current = new Map();
  let next = new Map();
  let receivedEpoch = 0;
  let receivedSequence = 0;
  let receivedTick = 0;

  function clear() {
    for (const entity of entities) spare.push(entity);
    entities.length = 0;
    current.clear();
    next.clear();
    receivedEpoch = 0;
    receivedSequence = 0;
    receivedTick = 0;
  }

  function apply(frame) {
    if (frame.scope !== scope) return;
    if (frame.epoch < receivedEpoch || (frame.epoch === receivedEpoch && receivedSequence >= frame.sequence)) return;
    const { rows } = frame;
    for (let index = 0; index < frame.rowCount; index++) {
      const at = index * ROW.STRIDE;
      const visualKey = rows[at + ROW.VISUAL_KEY];
      if (!weaponDrawRecipe(visualKey) && !isActorRecipe?.(visualKey)) return;
    }
    if (receivedEpoch !== frame.epoch) clear();
    let count = 0;
    for (let index = 0; index < frame.rowCount; index++) {
      const at = index * ROW.STRIDE;
      const recipe = weaponDrawRecipe(rows[at + ROW.VISUAL_KEY]);
      if (!recipe) continue;
      const id = rows[at + ROW.ID];
      const generation = rows[at + ROW.BIRTH_GENERATION];
      const previous = current.get(id);
      const sameLife = previous?.occupantGeneration === generation;
      const entity = sameLife ? previous : spare.pop() ?? {
        type: 'projectile', alive: true, pos: {}, prevPos: {}, latestPos: {}, vel: {},
      };
      const interpolate = sameLife && receivedTick < frame.coverageTick && rows[at + ROW.FLAGS] === 0;
      const x = rows[at + ROW.X];
      const y = rows[at + ROW.Y];
      const z = rows[at + ROW.Z];
      const priorX = entity.latestPos.x;
      const priorY = entity.latestPos.y;
      const priorZ = entity.latestPos.z;
      entity.prevPos.x = interpolate ? priorX : x;
      entity.prevPos.y = interpolate ? priorY : y;
      entity.prevPos.z = interpolate ? priorZ : z;
      entity.pos.x = entity.latestPos.x = x;
      entity.pos.y = entity.latestPos.y = y;
      entity.pos.z = entity.latestPos.z = z;
      entity.travelDistance = sameLife
        ? Math.max(0, (entity.travelDistance || 0) + Math.hypot(x - priorX, y - priorY, z - priorZ))
        : 0;
      entity.vel.x = rows[at + ROW.VX];
      entity.vel.y = rows[at + ROW.VY];
      entity.vel.z = rows[at + ROW.VZ];
      entity.id = id;
      entity.occupantGeneration = generation;
      entity.worldEpoch = frame.epoch;
      entity.radius = rows[at + ROW.RADIUS];
      entity.team = rows[at + ROW.TEAM];
      entity.ownerId = rows[at + ROW.OWNER_ID];
      entity.visualRecipe = recipe;
      entities[count++] = entity;
      next.set(id, entity);
    }
    entities.length = count;
    for (const [id, entity] of current) {
      if (next.get(id) !== entity) spare.push(entity);
    }
    [current, next] = [next, current];
    next.clear();
    receivedEpoch = frame.epoch;
    receivedSequence = frame.sequence;
    receivedTick = frame.coverageTick;
    return true;
  }

  function presentSample(alpha, coastSeconds) {
    const coast = Math.max(0, Math.min(1 / 60, Number.isFinite(coastSeconds) ? coastSeconds : 0));
    for (const { pos, prevPos, latestPos, vel } of entities) {
      pos.x = prevPos.x + (latestPos.x - prevPos.x) * alpha + coast * vel.x;
      pos.y = prevPos.y + (latestPos.y - prevPos.y) * alpha + coast * vel.y;
      pos.z = prevPos.z + (latestPos.z - prevPos.z) * alpha + coast * vel.z;
    }
  }

  return { entities, apply, presentSample, clear };
}
