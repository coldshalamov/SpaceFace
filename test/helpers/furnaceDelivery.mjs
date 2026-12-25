import assert from 'node:assert/strict';
import { rookPadPosition } from '../../src/characters/rookRules.js';
import { furnaceMouthGlobal } from '../../src/missions/furnaceWorksite.js';
import { materializeAlienEcology } from '../../src/systems/alienEcology.js';
import { ALIEN_SITES } from '../../src/data/alienEcology.js';
import { encounterDirector as encounterDirectorProto } from '../../src/systems/encounterDirector.js';
import { runtime as nestRuntime } from '../../src/data/encounters/705-the-nest.js';
import { tickNestVisit } from '../../src/systems/nestVisit.js';
import { NEST_VISIT, nestApproach } from '../../src/data/nestVisit.js';

/** A real death: the body dies first, then the kill event reports it — the same
 *  observable contract combat's kill producer publishes on the live route. */
export function killEntity(h, entity) {
  assert.ok(entity && entity.alive !== false, 'a live body to kill');
  entity.alive = false;
  h.bus.emit('entity:killed', {
    id: entity.id, killerId: h.state.playerId, type: entity.type,
    pos: { x: entity.pos.x, z: entity.pos.z },
  });
}

/** Move one owned disposal pod across the CR-FEED lip and let the real intake emit
 *  its canonical receipt. Unbound furnace:fed payloads are not evidence. */
function feedFurnaceLot(h, m, slot) {
  const lot = m.params.furnaceLots.find((row) => row.slot === slot);
  const pod = h.state.entities.get(lot.entityId);
  assert.ok(pod && pod.alive && pod.data.furnaceMissionId === m.id, 'real owned disposal pod');
  pod.pos = { ...furnaceMouthGlobal() };
  pod.vel = { x: 0, z: 0 };
  h.furnace.update();
  assert.equal(lot.received, true, 'intake emitted the canonical owned receipt');
  assert.equal(pod.alive, false);
}

/** The furnace worksite's targets are borrowed ecology fauna: the site cast must exist
 *  before the mission borrows it, exactly as the world's sector materialization does. */
function materializeWorksiteDest(h, m) {
  h.state.world.currentSectorId = m.destSectorId;
  materializeAlienEcology(h.ecologyWorld, { id: m.destSectorId }, h.ecologyWorld.active,
    [ALIEN_SITES.closed_refinery]);
  h.bus.emit('sector:enter', { sectorId: m.destSectorId });
  h.missions.spawnTargetsForSector(m.destSectorId);
  h.missions._ensureMissionTargets(m);
}

/** Book 1's furnace detail: clear the four marked mite sites, then settle all three
 *  owned disposal lots through the CR-FEED intake. Kills alone never settle it. */
export function completeFurnaceDetail(h, m) {
  materializeWorksiteDest(h, m);
  assert.equal(m.targetEntityIds.length, 4, 'four real refinery mites');
  for (const id of [...m.targetEntityIds]) killEntity(h, h.state.entities.get(id));
  // Ecology's durable death ledger is written on entity:killed; reconcile it into progress.
  h.missions._ensureMissionTargets(m);
  assert.equal(m.objectiveProgress, 4, 'mite clearance is the cleared-site ledger');
  for (let slot = 0; slot < 3; slot++) feedFurnaceLot(h, m, slot);
  assert.equal(m.status, 'completed', 'clearance plus three settled lots completes the detail');
}

/** Book 2's Cinder board: three real marked Wasps down, one of their actual hulls parked
 *  inside Rook's 100-WU ring at rest — the booth owner emits the canonical receipt. */
export function deliverCinderHull(h, m) {
  assert.equal(m.objectiveProgress, 3);
  assert.equal(m.params.cinderMarkedWrecks.length, 3, 'real deaths produced canonical markers');
  const ref = m.params.cinderMarkedWrecks[0];
  const wreck = h.aftermath._resolveBoundWreck(ref.markerId);
  assert.ok(wreck && wreck.alive, 'recover the real aftermath hull');
  wreck.pos = { ...rookPadPosition() };
  wreck.vel = { x: 0, z: 0 };
  h.rook.update();
  assert.equal(m.params.cinderDeliveredMarkerId, ref.markerId);
  assert.equal(m.status, 'completed', 'the marked hull delivered settles the Cinder board');
}

/** Book 2's Nest: the authored arrival admits through the encounter owner; withdrawing
 *  alive is a real outcome the owner's terminal receipt records — not a claimed event. */
export function visitNest(h) {
  const { state, bus, helpers, registry } = h;
  const director = Object.assign({}, encounterDirectorProto);
  h.systems.encounterDirector = director;
  director.init({ state, bus, helpers, registry });
  state.world.currentSectorId = NEST_VISIT.sectorId;
  state.entities.get(state.playerId).pos = { ...nestApproach() };
  // This harness attaches the director late. Accrue the preceding flight through its
  // real owner rather than granting pressure or forcing past the pacing gate.
  state.simTime += 600;
  director._accrue(state.encounterDirector, state, 600);
  const admission = tickNestVisit(director);
  assert.equal(admission.ok, true, `Nest admission: ${admission.reason}`);
  const live = Object.values(state.encounterDirector.live || {})
    .find((row) => row.shapeId === 'the_nest');
  assert.ok(live, 'the ordinary authored approach admits the real encounter');
  const carrier = state.entities.get(live.data.nest.carrierId);
  assert.ok(carrier && carrier.alive !== false, 'a real carrier was admitted');
  state.simTime = live.data.nest.nextLaunchS + 0.1;
  nestRuntime.tick(director, live, state, state.simTime);
  const wasp = state.entities.get(live.data.nest.waspIds[0]);
  assert.ok(wasp && wasp.alive !== false, 'one genuine Wasp launched');
  state.entities.get(state.playerId).pos = { x: carrier.pos.x + 3100, z: carrier.pos.z };
  nestRuntime.tick(director, live, state, state.simTime);
  assert.equal(live.outcome, 'carrier_escapes');
}
