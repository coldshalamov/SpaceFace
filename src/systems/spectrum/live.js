import { bindSpectrumWorld, observeSpectrumTow } from './model.js';
import { queuePhysicsImpulse } from '../../core/physicsAuthority.js';
import { forEachSpectrumBody, spectrumBodyVisualData } from '../../data/spectrum/liveBodies.js';

function pose(entity) {
  return entity?.alive !== false && Number.isFinite(entity?.pos?.x) && Number.isFinite(entity?.pos?.z)
    ? { x: entity.pos.x, z: entity.pos.z, vx: entity.vel?.x || 0, vz: entity.vel?.z || 0 } : null;
}

function bodySpec(model, key, at, radius, velocity, kind) {
  const data = spectrumBodyVisualData(model.sectorId, model.caseId, key, kind);
  const immobile = data.isLandmark;
  return { type: 'fx', team: 2, pos: { x: at.x, y: 0, z: at.z },
    vel: { x: velocity?.x || 0, y: 0, z: velocity?.z || 0 }, radius, mass: immobile ? 80 : 8,
    hull: 200, hullMax: 200, collides: true,
    physicsBody: { shape: 'ball', radius, mass: immobile ? 80 : 8, dynamic: !immobile, material: 'debris', ccd: true },
    data };
}

export function visitSpectrumBodyCandidates(def, caseId, state, saved, visit) {
  const records = new Map(saved.map((row) => [row.key, row]));
  const keys = new Set();
  forEachSpectrumBody(def, (key, at, radius, velocity, kind) => {
    if (!at || keys.has(key)) return;
    keys.add(key);
    const entity = state.entityList.find((e) => e.alive !== false && e.data?.persistenceOwner === 'spectrum'
      && e.data.spectrumKey === key && e.data.spectrumCaseId === caseId);
    const prior = records.get(key);
    if (prior?.missing) return;
    visit(key, at, radius, velocity, kind, entity, prior);
  });
}

export function materializeSpectrum(model, state, helpers, saved = []) {
  if (!model?.liveBound || !helpers?.spawnEntity) return;
  const rows = [];
  visitSpectrumBodyCandidates(model.liveDefinition, model.caseId, state, saved, (key, at, radius, velocity, kind, entity, prior) => {
    if (!entity) entity = helpers.spawnEntity(bodySpec(model, key, prior?.pos || at, radius, prior?.vel || velocity, kind));
    if (entity) rows.push({ key, entityId: entity.id, generation: entity.occupantGeneration });
  });
  model.bindings = rows;
  refreshSpectrumBodies(model, state);
}

const liveScratch = new WeakMap();
export function refreshSpectrumBodies(model, state) {
  if (!model?.liveBound) return;
  let scratch = liveScratch.get(model);
  if (!scratch) liveScratch.set(model, scratch = { rows: new Map(), towed: new Set() });
  const def = model.liveDefinition, { rows, towed } = scratch;
  rows.clear();
  towed.clear();
  for (const binding of model.bindings || []) {
    const entity = state.entities.get(binding.entityId);
    if (entity?.data?.spectrumCaseId === model.caseId && entity.data.spectrumKey === binding.key
      && entity.occupantGeneration === binding.generation) rows.set(binding.key, entity);
  }
  const poses = { emitters: {}, occluders: {}, reflectors: [], body: null };
  for (const emitter of def.emitters) poses.emitters[emitter.id] = pose(rows.get(emitter.propId
    ? `prop:${emitter.propId}` : `emitter:${emitter.id}`));
  for (const occ of def.occluders) {
    const p = pose(rows.get(occ.propId ? `prop:${occ.propId}` : `occluder:${occ.id}`));
    if (p) poses.occluders[occ.id] = { ...p, r: occ.r };
  }
  for (const wall of def.reflectors) {
    const entity = rows.get(`reflector:${wall.id}`), p = pose(entity);
    if (!p) continue;
    const dx = (wall.b.x - wall.a.x) / 2, dz = (wall.b.z - wall.a.z) / 2;
    const c = Math.cos(entity.rot || 0), s = Math.sin(entity.rot || 0);
    const x = dx * c - dz * s, z = dx * s + dz * c;
    poses.reflectors.push({ ...wall, a: { x: p.x - x, z: p.z - z }, b: { x: p.x + x, z: p.z + z } });
  }
  poses.body = def.bodyId === 'sled' ? pose(rows.get('body:sled')) : poses.emitters[def.bodyId];
  model.livePoses = poses;
  const player = state.entities.get(state.playerId);
  if (player?.pos && def.props.length) {
    const links = state.combat?.attachments?.byId;
    for (const id in links) {
      const a = links[id];
      if (a?.state === 'active' && (a.ownerId === state.playerId || a.controllerId === state.playerId)) {
        towed.add(a.targetId);
      }
    }
  }
  for (const prop of def.props) {
    const entity = rows.get(`prop:${prop.id}`), p = pose(entity);
    if (!p || !player?.pos) continue;
    observeSpectrumTow(model, prop.id, p, player.pos, state.simTime, towed.has(entity.id));
  }
}

function driveOrbit(model, state, dt, row, key) {
  const binding = model.bindings?.find(b => b.key === key);
  const entity = binding && state.entities.get(binding.entityId);
  if (!entity || entity.alive === false || entity.occupantGeneration !== binding.generation) return;
  const dx = row.center.x - entity.pos.x, dz = row.center.z - entity.pos.z;
  const omega2 = row.omega * row.omega;
  queuePhysicsImpulse(entity, { x: dx * omega2 * entity.mass * dt, y: 0, z: dz * omega2 * entity.mass * dt },
    { source: 'spectrum-orbit', tick: state.tick, dt, continuous: true });
}

export function driveSpectrumBodies(model, state, dt) {
  if (!model?.liveBound || !Number.isFinite(dt) || dt <= 0) return;
  const def = model.liveDefinition;
  for (const row of def.emitters) if (row.motion === 'arc') driveOrbit(model, state, dt, row, `emitter:${row.id}`);
  for (const row of def.occluders) if (row.motion === 'sweep') driveOrbit(model, state, dt, row, `occluder:${row.id}`);
}

export function captureSpectrumBodies(model, state) {
  return (model?.bindings || []).map((binding) => {
    const entity = state.entities.get(binding.entityId), p = pose(entity);
    const same = entity?.data?.spectrumKey === binding.key && entity.data.spectrumCaseId === model.caseId
      && entity.occupantGeneration === binding.generation;
    return p && same ? { key: binding.key, pos: { x: p.x, z: p.z }, vel: { x: p.vx, z: p.vz } }
      : { key: binding.key, missing: true };
  });
}

export function clearSpectrumBodies(state, helpers) {
  for (const entity of [...state.entityList]) if (entity.data?.persistenceOwner === 'spectrum') helpers?.removeEntity?.(entity.id);
}

export { bindSpectrumWorld };
