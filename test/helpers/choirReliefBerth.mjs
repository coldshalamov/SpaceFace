import { mulberry32 } from '../../src/core/rng.js';

export const SEED = 2027;
export const ARRIVAL_MIN_S = 40;
export const ARRIVAL_SPREAD_S = 30;
export const SERVICE_S = 45;
export const MERCY_STAY_S = 90;

function mkBus() {
  const events = [];
  return { events, emit: (type, payload) => { events.push({ type, ...(payload || {}) }); } };
}

export function berthFixture({ seed = SEED } = {}) {
  const bus = mkBus();
  let nextId = 100;
  const patient = {
    id: 'e_patient', type: 'ship', team: 2, alive: true,
    pos: { x: 115, z: 40 }, vel: { x: 0, z: 0 }, radius: 12, hull: 60, hullMax: 100,
    data: { worldRecordId: `choir-relief:${seed}:patient`, choirReliefRole: 'patient',
      trafficRole: 'shuttle' },
  };
  const attendant = {
    id: 'e_attendant', type: 'ship', team: 2, alive: true,
    pos: { x: 200, z: 40 }, vel: { x: 0, z: 0 }, radius: 10, hull: 100, hullMax: 100,
    data: { worldRecordId: `choir-relief:${seed}:attendant`, choirReliefRole: 'attendant',
      trafficRole: 'tender' },
  };
  const home = {
    id: 'e_station', type: 'station', alive: true, pos: { x: 900, z: 0 }, radius: 80,
    data: { stationId: 'station_helios' },
  };
  const state = {
    meta: { seed },
    playerId: 'p1',
    simTime: 0,
    rng: mulberry32(seed),
    world: { currentSectorId: 'sector_helios_prime', records: { byId: {} } },
    entities: new Map([[patient.id, patient], [attendant.id, attendant], [home.id, home]]),
    entityList: [patient, attendant, home],
  };
  const wrecks = {
    bearings: { wreck_choir_tender: { fixedPos: { x: 0, z: 0 }, outcome: 'handed_over' } },
    choirRelief: undefined,
  };
  const spawnedSpecs = [];
  const spawnedEntities = [];
  const jobsById = new Map();
  const kernel = {
    inspect: () => ({ entity: { combat: { subsystems: {} } } }),
    routeDamage: () => ({ ok: true }),
    repair: () => ({ ok: true }),
  };
  const owner = {
    state,
    bus,
    _ensureState: () => wrecks,
    registry: { get: () => ({ ensureKernel: () => kernel, kernel }) },
    helpers: {
      spawnEntity: (spec) => {
        spawnedSpecs.push(spec);
        const entity = {
          id: `e_spawn${++nextId}`, type: 'ship', team: spec.team, alive: true,
          pos: { ...spec.pos }, vel: { x: 0, z: 0 }, radius: 12, hull: 100, hullMax: 100,
          data: { ...spec.data },
        };
        state.entities.set(entity.id, entity);
        state.entityList.push(entity);
        spawnedEntities.push(entity);
        return entity;
      },
      npcJobs: {
        assign: (entity, spec) => {
          const jobId = `job:j${jobsById.size + 1}`;
          jobsById.set(jobId, { entity, spec });
          entity.data.jobId = jobId;
          return jobId;
        },
        get: (jobId) => jobsById.get(jobId) || null,
        release: (jobId) => {
          const entry = jobsById.get(jobId);
          if (entry && entry.entity.data.jobId === jobId) delete entry.entity.data.jobId;
          jobsById.delete(jobId);
        },
      },
    },
  };
  // The job runtime owns motion; the fixture flies each live job hull toward its route
  // destination so the berth's proximity gates are exercised honestly.
  const flyJobs = (dt) => {
    for (const entry of jobsById.values()) {
      const target = entry.spec.route[1].pos;
      const dx = target.x - entry.entity.pos.x;
      const dz = target.z - entry.entity.pos.z;
      const d = Math.hypot(dx, dz);
      const step = entry.spec.speed * dt;
      if (d <= step) {
        entry.entity.pos.x = target.x;
        entry.entity.pos.z = target.z;
      } else {
        entry.entity.pos.x += dx / d * step;
        entry.entity.pos.z += dz / d * step;
      }
    }
  };
  return {
    bus, state, wrecks, owner, patient, attendant, home,
    spawnedSpecs, spawnedEntities, jobsById, flyJobs,
  };
}

export function runnerSpecs(f) {
  return f.spawnedSpecs.filter((s) => Number.isInteger(s.data.choirReliefRunner));
}

export function handOverMercy(f, berth, t) {
  f.state.simTime = t;
  f.patient.pos = { x: f.home.pos.x + 100, z: f.home.pos.z };
  f.patient.vel = { x: 0, z: 0 };
  berth.complete({ jobId: `job:choir-relief:${f.state.meta.seed}:patient` });
}
