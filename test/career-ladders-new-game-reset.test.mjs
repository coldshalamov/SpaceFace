import test from 'node:test';
import assert from 'node:assert/strict';
import { createDockIntent } from '../src/core/dockIntent.js';
import { createSimTestHost } from '../src/testing/simTestHost.js';
import { listLadderDefinitions } from '../src/careers/ladders/careerLadders.js';
import { computeLadderRngSeed, createLadderInstanceState } from '../src/careers/ladders/ladderShared.js';
import { addCargo } from '../src/systems/cargo.js';

async function bootNewGame(host, seed, id) {
  const reply = await host.send(0, { kind: 'mode', mode: 'loading' },
    { kind: 'rpc', id, op: 'newGameBoot', args: { opts: { seed } } });
  const ack = reply.rpcAcks?.find(row => row.id === id);
  assert.ok(ack?.ok && ack.result?.ok, 'new-game boot refused: ' + JSON.stringify(ack)?.slice(0, 300));
  await host.send(0, { kind: 'mode', mode: 'flight' });
}

test('Continue then New Game clears all ladder progress and can post Broker Desk again', async t => {
  const host = await createSimTestHost({ seed: 7217 });
  t.after(() => host.dispose());
  const { state, bus, registry } = host;
  const ladders = registry.get('careerLadders');
  assert.ok(ladders, 'production host owns the career ladders');
  function startHauling() {
    state.mode = 'flight';
    state.world.currentSectorId = 'sector_helios_prime';
    state.playerId = host.runtime.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } }).id;
    state.player.credits = 5000;
    state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 80, capMass: 300 };
    assert.ok(ladders.accept('hauler', { ignorePrereqs: true }).ok);
    assert.equal(state.careers.ladders.hauler.stepId, 'broker_desk');
    // New Game also installs the 47-A story contract.
    const { missionId } = state.careers.ladders.hauler.steps.broker_desk.payload;
    const posted = state.missions.active.find(m => m.id === missionId);
    assert.ok(posted, 'the branch actually posts the Broker Desk contract');
    return posted;
  }

  const contract = startHauling();
  const { cmdtyId, qty } = contract.params;
  assert.equal(addCargo(state, cmdtyId, qty), qty);
  bus.emit('dock:docked', createDockIntent(state, { stationId: contract.destStationId }));
  ladders.deserialize(JSON.parse(JSON.stringify(ladders.serialize())));
  const continued = state.careers.ladders.hauler;
  assert.equal(continued.steps.broker_desk.status, 'done');
  assert.equal(continued.stepId, 'bonded_convoy');
  assert.equal(continued.steps.bonded_convoy.status, 'active');

  await bootNewGame(host, 7218, 'career-ladders-new-game');
  const defs = listLadderDefinitions();
  assert.deepEqual(defs.map(d => d.careerId).sort(), ['hauler', 'hunter', 'prospector']);
  const fresh = state.careers.ladders;
  assert.deepEqual(fresh.__meta.skillProof, {});
  for (const def of defs) {
    const seed = computeLadderRngSeed(state.meta.seed, def.careerId);
    assert.deepEqual(fresh[def.careerId], createLadderInstanceState(def, seed));
  }
  startHauling();
});
