import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { PALLET_JACK as C } from '../src/data/palletJack.js';
import { sectorGlobalOrigin } from '../src/data/sectorCoordinates.js';
import { addCargo } from '../src/systems/cargo.js';
import { currentSolidDressingRows, physicalObstacleRadius } from '../src/core/physicalObstacleQuery.js';

const external = (runtime, fn) => {

  return fn();
};

async function verifyPursuit({ offsetX, blocked }) {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 79 });
  const state = runtime.state;
  state.mode = 'flight'; state.story.beatIndex = Math.max(1, state.story.beatIndex);
  state.simTime = 120; state.tick = 7200; state.world.currentSectorId = C.sectors[0];
  const origin = sectorGlobalOrigin(C.sectors[0]);
  const pocket = { x: origin.x + offsetX, z: origin.z - 2400 };
  const player = runtime.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, player: state.player,
    pos: { ...pocket }, fittings: [] }));
  state.playerId = player.id;
  let cargo;
  try {
    external(runtime, () => runtime.getSystem('world').enterSector(C.sectors[0], {
      continuous: false, placePlayer: false }));
    external(runtime, () => runtime.getSystem('world').relocatePlayerInSector({
      ...pocket, heading: -Math.PI / 2,
    }, { reason: 'pallet-jack-native-fixture' }));
    assert.equal(await runtime.getSystem('physics').prepareBackend(state, { reset: true }), true);
    external(runtime, () => {
      assert.equal(addCargo(state, 'cmdty_electronics', 3), 3);
      assert.equal(runtime.getSystem('cargo').jettison('cmdty_electronics', 3), 3);
    });
    // The load this test dumped (candidate selection ranks by cargo value, 91409df583,
    // so the first jettisoned pod in the list may be ambient freight instead).
    cargo = state.entityList.find(e => e.alive && e.data?.jettisonedCargo
      && e.data?.commodityId === 'cmdty_electronics' && e.data?.amount === 3);
    assert.ok(cargo);
    const owner = runtime.getSystem('palletJack');
    owner._nextRequest = Number.POSITIVE_INFINITY;
    // Use the actual dump's embargo/collider reactivation, not a hand-authored pickup.
    for (let i = 0; i < 180 && !owner._candidate(); i++) runtime.step(1 / 60);
    assert.equal(owner._candidate(), cargo);
    const encounterId = 'pallet-jack:direct-ai-fixture';
    const admitted = runtime.getSystem('encounterDirector').requestAuthoredEncounter({
      shapeId: C.encounterId, encounterId, sectorId: C.sectors[0],
      anchor: { x: cargo.pos.x - 100, z: cargo.pos.z + 70 }, zoneRadius: C.searchRadius + 250, force: true,
    });
    assert.equal(admitted.ok, true, JSON.stringify(admitted));
    const actor = owner._find('actor'); assert.ok(actor);
    external(runtime, () => runtime.getSystem('world').relocatePlayerInSector({
      x: pocket.x + 1200, z: pocket.z + 600, heading: 0,
    }, { reason: 'pilot-clear-of-dumped-freight' }));
    let rock, crossed = false;
    if (blocked) {
      // The first solid in the original Ceres lane used to pin the tug indefinitely.
      rock = currentSolidDressingRows(state)
        .filter(e => e.pos.z > actor.pos.z && e.pos.x < cargo.pos.x
          && cargo.pos.x - e.pos.x < physicalObstacleRadius(e) + actor.radius)
        .sort((a, b) => a.pos.z - b.pos.z)[0];
      assert.ok(rock && !state.entities.has(rock.id), 'the course crosses a real cold solid');
    }
    const end = state.simTime + 60;
    let n = 0, decision = null;
    const motion = [], grabs = [];
    const grab = owner._grab;
    owner._grab = function() {
      grabs.push({ tick: state.tick, angle: actor.rot, spin: actor.angVel,
        actor: { ...actor.pos }, cargo: { ...cargo.pos }, av: { ...actor.vel }, cv: { ...cargo.vel },
        committed: this._row.incident.grabVelocity, gate: !!this._grabGate() });
      return grab.call(this);
    };
    while (!owner._line() && state.simTime < end && n++ < 3601) {
      runtime.step(1 / 60);
      if (rock && !crossed && actor.pos.z >= rock.pos.z) {
        // Both hulls are compounds. Test the actual skins at the crossing.
        const records = runtime.getSystem('physics')._sg02.records;
        const ship = records.get(actor.id).colliders, solid = records.get(rock.id).colliders;
        assert.equal(ship.length, 3);
        assert.ok(solid.length > 0);
        assert.equal(ship.some(a => solid.some(b => a.intersectsShape(b.shape, b.translation(), b.rotation()))), false);
        crossed = true;
      }
      const inspect = runtime.getSystem('tacticalAI').inspect({ entityId: actor.id });
      decision = inspect.lastResult?.decisions?.find(row => row.entityId === actor.id) || decision;
      if (n % 120 === 0) motion.push({ tick: state.tick, phase: owner._row.incident.phase,
        gap: Math.hypot(actor.pos.x - cargo.pos.x, actor.pos.z - cargo.pos.z) });
    }
    if (rock) assert.ok(crossed && actor.pos.z > rock.pos.z + physicalObstacleRadius(rock) + actor.radius,
      'the tug clears the far side of the blocker within the capture deadline');
    assert.equal(owner._find('actor'), actor);
    assert.equal(owner._find('cargo'), cargo, 'capture retains the actual dumped body');
    assert.ok(decision, 'the production tactical AI issued a live decision for the thief');
    assert.equal(decision.action.maneuver.reason, 'pallet-jack-physical-freight');
    assert.ok(owner._line(), JSON.stringify({ phase: owner._row.incident.phase, motion, grabs }));
    assert.equal(state.entityList.filter(e => e.alive && e.data?.palletJackCargoId).length, 1);
    assert.equal(owner._line().targetId, cargo.id);
    assert.equal(owner._row.incident.receipts.filter(row => row.kind === 'grab').length, 1);
  } finally {
    runtime.dispose();
  }
}

test('Pallet Jack production AI captures the original drifting jettisoned load through its native clamp', () =>
  verifyPursuit({ offsetX: -400, blocked: true }));

test('Pallet Jack also captures drifting freight in the parallel open lane without a belt detour', () =>
  verifyPursuit({ offsetX: -2100, blocked: false }));
