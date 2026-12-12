// Site fauna resolve their shepherd through one siteId map built once per
// tick (first shepherd in cast order wins), not a find scan per fauna tick.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ALIEN_SITES, buildShepherdBySite } from '../src/data/alienEcology.js';
import { FAUNA_SPECIES } from '../src/data/alienFauna.js';
import { ensureAlienEcologyState } from '../src/data/alienEcologyState.js';
import { tickAlienEcology } from '../src/systems/alienEcology.js';
import { mulberry32 } from '../src/core/rng.js';

const SITE = ALIEN_SITES.shepherds_ring; // veil_glass, relay-bearing cast
const NEEDLE = FAUNA_SPECIES.needle_swarm;
const DT = 0.1;

function angleLerp(a, b, t) {
  const p = Math.PI * 2;
  let d = (b - a) % p;
  if (d > Math.PI) d -= p;
  if (d < -Math.PI) d += p;
  return a + d * Math.min(1, Math.max(0, t));
}

function makeWorld({ severed = false, shepherdRots = [Math.PI / 2, -Math.PI / 2] } = {}) {
  const state = { meta: { seed: 4242 }, simTime: 0, tick: 0, playerId: 1,
    entities: new Map(), entityList: [], rng: mulberry32(4242), player: { cargo: { items: {} } },
    world: { currentSectorId: SITE.sectorId, sectors: {}, rng: mulberry32(4242) } };
  const world = { state, registry: { get: () => null }, active: { dressing: [], pois: [] },
    _toGlobal: (p) => ({ ...p }), _toLocal: (p) => ({ ...p }),
    bus: { emit() {} }, helpers: { mulberry32 } };
  const player = { id: 1, type: 'player', alive: true, occupantGeneration: 1, radius: 10,
    pos: { x: SITE.center.x + 280, z: SITE.center.z }, vel: { x: 0, z: 0 }, rot: 0,
    homeSectorId: SITE.sectorId, data: { fittings: [] } };
  state.entities.set(1, player); state.entityList.push(player);
  const ae = ensureAlienEcologyState(state);
  ae.revelation = 3;
  ae.sites[SITE.siteId] = { state: 'dormant', relaySevered: severed,
    deadFauna: {}, signals: [], beats: { long: true, mid: true, close: true }, offersEmitted: {} };
  let next = 10;
  const spawn = (speciesId, x, z, rot = 0) => {
    const sp = FAUNA_SPECIES[speciesId];
    const e = { id: next++, type: 'fauna', alive: true, occupantGeneration: 1,
      pos: { x, z }, vel: { x: 0, z: 0 }, rot, radius: sp.radius, hull: 100,
      homeSectorId: SITE.sectorId,
      data: { ecology: { speciesId, siteId: SITE.siteId,
        faunaKey: `lk:${speciesId}:${next}`, anchor: { ...SITE.center },
        driveState: sp.drives.idle, phase: 0, stim: {}, driveT: 0 } } };
    state.entities.set(e.id, e); state.entityList.push(e);
    return e;
  };
  const swarm = spawn('needle_swarm', SITE.center.x, SITE.center.z);
  const shepherds = shepherdRots.map((rot) =>
    spawn('blind_shepherd', SITE.center.x, SITE.center.z + 400, rot));
  return { state, world, swarm, shepherds,
    tick() { state.simTime += DT; tickAlienEcology(world, DT); } };
}

const expectedRot = (shepherdRot) =>
  angleLerp(0, angleLerp(0, shepherdRot, NEEDLE.relayAffinity * 0.25),
    Math.min(1, NEEDLE.turnRate * DT));

test('map builder keeps the first shepherd per site and skips shepherd-less rows', () => {
  const row = (siteId) => ({ data: { ecology: { siteId } } });
  const [first, second, other] = [row(SITE.siteId), row(SITE.siteId), row('elsewhere')];
  const map = buildShepherdBySite([null, {}, first, second, other]);
  assert.equal(map.get(SITE.siteId), first);
  assert.equal(map.get('elsewhere'), other);
  assert.equal(map.size, 2);
  assert.equal(buildShepherdBySite(null).size, 0);
});

test('live tick steers coherent fauna by the first cast shepherd, in cast order', () => {
  const ab = makeWorld(); ab.tick();
  assert.equal(ab.swarm.data.ecology.driveState, 'investigate');
  assert.ok(Math.abs(ab.swarm.rot - expectedRot(Math.PI / 2)) < 1e-6,
    `rot ${ab.swarm.rot} should follow first shepherd ${expectedRot(Math.PI / 2)}`);
  const ba = makeWorld({ shepherdRots: [-Math.PI / 2, Math.PI / 2] }); ba.tick();
  assert.ok(Math.abs(ba.swarm.rot - expectedRot(-Math.PI / 2)) < 1e-6,
    `rot ${ba.swarm.rot} should follow swapped first shepherd ${expectedRot(-Math.PI / 2)}`);
});

test('severed relay: map still resolves, but fauna do not take the shepherd blend', () => {
  const run = makeWorld({ severed: true }); run.tick();
  assert.ok(Number.isFinite(run.swarm.rot));
  assert.ok(Math.abs(run.swarm.rot - expectedRot(Math.PI / 2)) > 0.02,
    `severed rot ${run.swarm.rot} must not equal the coherent shepherd blend`);
  assert.equal(buildShepherdBySite(run.shepherds).get(SITE.siteId), run.shepherds[0]);
});
