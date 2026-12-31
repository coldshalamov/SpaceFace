import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { offerDraft } from '../src/data/survivalDraft.js';
import { requestCrucibleRun, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';
import { readPilotHand } from '../src/ui/pilotCards.js';
import { createSimCommandRing, pushLaneCommand } from '../src/sim/runtime/simCommandChannel.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';

test('the default Hitch is never offered a medium Tumbler for its small mount', () => {
  const { hullId, loadout } = swarmPlaySetup();
  assert.equal(hullId, 'ship_kestrel');
  const fittings = [];
  for (const { slotIndex, defId } of loadout) fittings[slotIndex] = defId;
  const { ok, offers } = offerDraft({ hullId, fittings, wave: 4, ruleset: 'swarm', pool: 'authored', count: 100 });
  assert.ok(ok && offers.length > 0);
  assert.ok(!offers.some(card => card.defId === 'wpn_tumbler_m'));
});

test('the Hornet carries a hand into round four and equips the Tumbler at the break', async () => {
  const titleBus = createBus();
  let opts;
  titleBus.on('game:new', (payload) => { opts = payload; });
  assert.equal(requestCrucibleRun(titleBus, swarmPlaySetup({ hullId: 'ship_hornet' }), 'swarm'), true);
  const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url)));
  const lane = createSimHost();
  try {
    const ready = await lane.init({ profile: 'production', seed: opts.seed, scenarioContract });
    const { state, registry } = lane.host;
    const combat = registry.get('combat');
    const ring = createSimCommandRing();
    let ackEnd = ready.initRebuild?.end ?? 0;
    let tick = 0;
    async function step(steps, ...commands) {
      for (const command of commands) pushLaneCommand(ring, command);
      const reply = await lane.tick({ tick: ++tick, steps, ackEnd, commands: ring.drain() });
      ackEnd = reply.journal?.end ?? reply.rebuild?.end ?? ackEnd;
      return reply;
    }
    const emit = (event, payload = {}) => step(0, { kind: 'busEmit', emit: event, payload });

    const launched = await step(0, { kind: 'mode', mode: 'loading' },
      { kind: 'rpc', id: 'swarm', op: 'newGameBoot', args: { opts } });
    assert.equal(launched.rpcAcks.find((ack) => ack.id === 'swarm')?.result?.ok, true);
    const ship = state.player.ownedShips[state.player.activeShipIndex];
    assert.equal(ship.defId, 'ship_hornet');
    assert.ok(ship.fittings.some(Boolean), 'the title run starts with its free gun fitted');
    await step(1, { kind: 'mode', mode: 'flight' });

    let carriedCards;
    for (let wave = 1; wave <= 4; wave += 1) {
      for (let batch = 0; batch < 180; batch += 1) {
        if (state.run.wave === wave && state.run.phase === 'draft') break;
        for (const enemy of state.entityList) {
          if (enemy.alive && enemy.data?.runCohort === 'survival') combat.kill(enemy, state.playerId);
        }
        await step(20);
      }
      assert.equal(state.run.wave, wave);
      assert.equal(state.run.phase, 'draft', `round ${wave} reaches the live break`);
      if (wave === 4) break;
      assert.ok(!state.run.pilot.offer?.cards.includes('tumbler'), `no Tumbler at the round-${wave} break`);
      if (wave === 3) {
        // Later banks the hand for the next break; the round then starts on the pilot's own word.
        carriedCards = state.run.pilot.offer?.cards.slice();
        assert.ok(carriedCards?.length, 'there is a hand to carry into round four');
        await emit('run:breathEndRequested', { later: true });
      } else {
        for (let pick = 0; pick < 2 && state.run.pilot.offer; pick += 1) {
          await emit('run:pilotCardRequested', { index: 0 });
        }
      }
      await emit('run:breathEndRequested');
    }

    const hand = state.run.pilot.offer;
    assert.ok(hand, 'clearing round four deals a banked level-up hand');
    const index = hand.cards.indexOf('tumbler');
    assert.equal(index, 2, 'the round-four hand offers Tumbler in the wild slot');
    assert.deepEqual(hand.cards.slice(0, 2), carriedCards.slice(0, 2), 'Later preserves the other cards');
    assert.equal(readPilotHand(state).faces[index]?.name, 'Tumbler', 'the dealt slot is visible to the player');

    const { banked } = state.run.pilot;
    const credits = state.run.credits;
    await emit('run:pilotCardRequested', { index });
    assert.equal(state.run.pilot.banked, banked - 1);
    assert.ok(!state.run.pilot.offer?.cards.includes('tumbler'), 'the break offers Tumbler once');
    assert.equal(state.run.credits, credits);
    assert.ok(ship.fittings.includes('wpn_tumbler_m'), 'the pick reaches the active fit');
    assert.ok(state.entities.get(state.playerId).data.weapons.some((weapon) => weapon.defId === 'wpn_tumbler_m'));
  } finally {
    lane.shutdown();
  }
});
