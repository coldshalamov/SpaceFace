// Run with node --max-old-space-size=260 docs/visual-assets/finish/jets.mjs. Optional --json.
// CPU-only experiment. Two synthetic bodies, prescribed poses, one shared drive.
// Real kernel, render table, domain differ, facade, demand and fallback functions.
// No worker thread, physics solve, game, scene renderer, asset I/O or saves.
import assert from 'node:assert/strict';
import { Group, Scene } from 'three';
import { createBus } from '../../../src/core/eventBus.js';
import { createPropulsionRuntime, stepPropulsion } from '../../../src/core/flight/propulsionKernel.js';
import { PROPULSION_PROFILES } from '../../../src/core/flight/propulsionCatalog.js';
import { computeFlightTelemetry } from '../../../src/core/flight/flightTelemetry.js';
import { createRenderTable, createRenderTableWriter, createRenderTableReader,
  RENDER_ROW, RENDER_TABLE_VERSION } from '../../../src/core/renderTable.js';
import { createDomainDiffer } from '../../../src/sim/runtime/simReadModel.js';
import { createReadModel, applyDomainPathUpdate, domainPathSegments, applyRenderTableRow,
  applySpawnInfos } from '../../../src/sim/runtime/simFacade.js';
import { createAllocationOutput, THRUSTER_DEADBAND } from '../../../src/render/thruster/thrusterAllocator.js';
import { resolveActuatorScale } from '../../../src/render/rcsJets.js';
import { sideJetDemand } from '../../../src/render/vfx/sideJets.js';
import { npcControlJetsAllocated } from '../../../src/render/npcPropulsionOwnership.js';
import { createShipMicroMotionTracker } from '../../../src/render/shipMicroMotion.js';

// Keep the third-party VFX import banner out of machine-readable output.
const json = process.argv.includes('--json');
const log = console.log;
let vfx;
try {
  if (json) console.log = console.error;
  ({ vfx } = await import('../../../src/render/vfx.js'));
} finally { console.log = log; }
const dt = 1 / 60;
const profile = PROPULSION_PROFILES.drive_reaction_m;
const scale = resolveActuatorScale(profile);
const cases = [
  // Hold pose fixed under opposite control. Any sign in the body row can then be located exactly.
  ['idle', 0, 0, 0],
  ['push right', 1, 0, 0],
  ['push left', -1, 0, 0],
  ['small slip', 0, 1, 70],
  ['large slip', 0, 1, 100],
  ['hold', 0, 1, 100, 9],
  ['ease', 0, 1, 70],
  ['level', 0, 0, 0],
];
const sim = { mode: 'flight', playerId: 1, entities: new Map(), input: {}, flightRuntime: {} };
const mirror = createReadModel();
const table = createRenderTable({ capacity: 2 });
const writer = createRenderTableWriter(table), reader = createRenderTableReader(table);
const differ = createDomainDiffer();
const scene = new Scene();
const page = { entities: mirror.entities, render: { scene }, settings: {} };
const tracker = createShipMicroMotionTracker(), bus = createBus();
const events = new Map();
const makeVfx = state => Object.assign(Object.create(vfx), {
  state, _scene: scene, _energy: { fleet: {} }, _actuatorScratch: {},
  _rcsDefaultScale: resolveActuatorScale(null), _rcsScaleCache: new Map([[profile.id, scale]]),
  _rcsPoseScratch: {}, _thrusterWrenchScratch: {}, _thrusterAllocScratch: createAllocationOutput(8),
  // Count admitted effects here. No pool uploads, meshes or pixels are measured.
  _engineColor: () => '#ffffff',
  _spawnSprite() {},
  _spawnProjectileTrailStreak() { events.get(currentId).streaks++; },
});
const direct = makeVfx(sim), presented = makeVfx(page);
let currentId;
tracker.bindEvents(bus);
bus.on('ship:rcsPulse', pulse => {
  currentId = pulse.shipId;
  events.get(currentId).exhaust.push(Math.sign(pulse.dirZ));
  presented._onShipRcsPulse(pulse);
});
for (const id of [1, 2]) {
  const ship = { id, alive: true, isPlayer: id === 1, type: 'ship', team: id - 1, flags: {},
    pos: { x: 20 * id, y: 0, z: 0 }, vel: { x: 0, z: 0 }, angVel: 0, rot: 0, mass: 20,
    radius: 6, inertia: 40, data: { defId: id === 1 ? 'ship_kestrel' : 'ship_wasp' } };
  sim.entities.set(id, ship);
  // Minimal spawn fixture. Never copy telemetry, private flight frames or input into the facade.
  applySpawnInfos(mirror, [{ entityId: id, type: ship.type, x: ship.pos.x, team: ship.team,
    radius: ship.radius, isPlayer: ship.isPlayer, data: ship.data }]);
  const row = mirror.entities.get(id);
  row.mesh = new Group();
  row.mesh.userData.hull = new Group();
  row.mesh.add(row.mesh.userData.hull);
  scene.add(row.mesh);
}

const results = [], rows = {}, roots = new Set();
const round = x => Number.isFinite(x) ? Number(x.toFixed(3)) : null;
function sample(system, id) {
  const ship = system.state.entities.get(id), a = system._actuatorsFor(ship);
  const strafeScale = system._rcsScaleFor(ship._nozzleControl || ship._flightFrame).strafe;
  // No external fields or tethers. A lit allocation still needs a visible socket and a free pool.
  const allocation = system._allocateShipThrusters(ship, a, undefined, { active: false });
  const roles = allocation ? allocation.firings.slice(0, allocation.litCount)
    .filter(f => f.role.startsWith('rcs-') && f.intensity > THRUSTER_DEADBAND).map(f => f.role) : [];
  return { lateral: round(a?.lateral), assist: round(a?.assist?.lateral), strafeScale, roles,
    side: id === 1 ? round(sideJetDemand(a, strafeScale, system.state.input?.moveX)) : null };
}
let tick = 0;
for (const [name, strafe, throttle, vz, count = 1] of cases) for (let step = 1; step <= count; step++) {
  tick++;
  Object.assign(sim, { tick, simTime: tick * dt, input: { moveX: strafe, moveZ: throttle } });
  for (const ship of sim.entities.values()) {
    // Independent instantaneous solves. No integration or AI. The velocity step is a prescribed
    // perturbation on both bodies so the observed-motion path sees exactly the same stimulus.
    ship.vel.x = 10;
    ship.vel.z = vz;
    const input = { strafe, throttle, turn: 0, assistMode: 'assisted' };
    const result = stepPropulsion({ dt, body: ship, profile, input, runtime: createPropulsionRuntime(profile) });
    ship._flightFrame = result.telemetry;
    ship._flightFrame.commandedThrottle = throttle;
    if (ship.isPlayer) {
      sim.flightRuntime.telemetry = computeFlightTelemetry({ body: ship, profile, control: result });
      sim.flightRuntime.angularIntent = null;
    }
  }
  writer.writeTick(sim, tick, sim.simTime, 1000 + tick * dt * 1000);
  const { slot } = reader.latest();
  assert.equal(slot.tick, tick);
  assert.equal(slot.rowCount, 2);
  rows[name] = [...slot.rows.subarray(0, slot.stride * slot.rowCount)];
  for (const update of differ.diff(sim, tick).updates) {
    const segs = domainPathSegments(update.segs);
    if (segs[0] === 'flightRuntime' || segs[0] === 'input') roots.add(segs.join('.'));
    applyDomainPathUpdate(mirror.domains, update, undefined, segs);
  }
  Object.assign(page, Object.fromEntries(mirror.domains));
  assert.equal(page.playerId, sim.playerId);
  for (let o = 0; o < slot.rowCount * slot.stride; o += slot.stride) {
    const id = slot.rows[o + RENDER_ROW.ID], row = page.entities.get(id);
    assert.ok(applyRenderTableRow(row, slot.rows, o, slot.stride));
    assert.equal(row.vel.z, vz);
    events.set(id, { exhaust: [], streaks: 0 });
    tracker.updateCraftMicroMotion(row, row.mesh, sim.simTime, dt, { playerId: page.playerId });
  }
  const pilot = page.entities.get(1), npc = page.entities.get(2);
  if (step === count || events.get(1).exhaust.length || events.get(2).exhaust.length) {
    results.push({ tick, name, inputX: page.input?.moveX ?? null, throttle: pilot.presentationThrottle,
      vz: pilot.vel.z, direct: sample(direct, 1), page: sample(presented, 1),
      npcDirect: sample(direct, 2), npcPage: sample(presented, 2),
      npcAllocated: npcControlJetsAllocated(page, npc, scene),
      playerPuffs: events.get(1), npcPuffs: events.get(2) });
  }
}
tracker.unbindEvents();
const diff = rows['push right'].flatMap((value, i) => {
  if (Object.is(value, rows['push left'][i])) return [];
  const offset = i % (rows.idle.length / 2);
  return [Object.keys(RENDER_ROW).find(k => RENDER_ROW[k] === offset) ?? offset];
});
assert.ok(results[1].direct.side > 0 && results[2].direct.side < 0, 'fixture must command opposite flanks');

assert.ok(results[4].direct.side < 0, 'large-slip fixture must cross the direct volume threshold');
const report = { fixture: 'Synthetic poses, drive_reaction_m, no simulation thread or renderer',
  tableVersion: RENDER_TABLE_VERSION, oppositeStrafeChangedColumns: [...new Set(diff)],
  mirroredInputAndFlightPaths: [...roots], results };
if (json) console.log(JSON.stringify(report, null, 2));
else {
  console.log('Synthetic bodies, real row and domain projection. No worker thread or draw. null means absent.');
  console.log('Opposite strafe, identical poses. Changed body columns', report.oppositeStrafeChangedColumns);
  console.log('Mirrored input and flight paths', report.mirroredInputAndFlightPaths);
  const puffs = p => p.exhaust.length ? p.exhaust.length + '/' + p.streaks + ' ' + (p.exhaust[0] > 0 ? '+Z' : '-Z') : '-';
  console.table(results.map(r => ({ tick: r.tick, name: r.name, moveX: r.inputX, throttle: r.throttle, vz: r.vz,
    directLat: r.direct.lateral, pageLat: r.page.lateral, directSide: r.direct.side, pageSide: r.page.side,
    pilotRCS: r.direct.roles.length + '/' + r.page.roles.length, npcRCS: r.npcDirect.roles.length + '/' + r.npcPage.roles.length,
    pilotPuffs: puffs(r.playerPuffs), npcPuffs: puffs(r.npcPuffs) })));
  console.log('Side = sustained demand. RCS = direct/page corner allocations. Puffs = emitted/admitted streaks and first pulse direction.');
  console.log('Positive slip needs +Z exhaust. No real collision. Use --json for full signals and roles.');
}
