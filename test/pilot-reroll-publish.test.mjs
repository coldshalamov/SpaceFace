import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  DOMAIN_COLD_BYTES,
  DOMAIN_COLD_TICKS,
  DOMAIN_ENUM_TICKS,
  DOMAIN_WARM_BYTES,
  DOMAIN_WARM_TICKS,
  applyDomainPathUpdate,
  configureDomainMirroring,
} from '../src/sim/runtime/simReadModel.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createPilotProgress, createRunState } from '../src/core/runState.js';
import { readPilotHand } from '../src/ui/pilotCards.js';

function updatePaths(updates) {
  return new Set((updates || []).map((update) => update.segs.join('.')));
}

function domainInterval(node) {
  const sizeInterval = node.bytes > DOMAIN_COLD_BYTES ? DOMAIN_COLD_TICKS
    : node.bytes > DOMAIN_WARM_BYTES ? DOMAIN_WARM_TICKS : 1;
  return Math.max(sizeInterval, Number.isFinite(node.cadence) ? node.cadence : 1, 1);
}

function dueOn(node, tick) {
  const interval = domainInterval(node);
  return interval > 1 && tick % interval === node.slot % interval;
}

function nextThreeOffTicks(start, nodes) {
  for (let tick = start; tick < start + 240; tick += 1) {
    if (nodes.every((node) => [tick, tick + 1, tick + 2].every((candidate) => !dueOn(node, candidate)))) {
      return tick;
    }
  }
  throw new Error('could not find three consecutive non-cadence run passes');
}

test('a paid pilot re-roll publishes the new hand and purse in the same paused reply', async () => {
  configureDomainMirroring({ staggerCold: true });
  const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));
  const lane = createSimHost();
  let shutDown = false;
  try {
    const init = await lane.init({
      profile: 'production',
      seed: 4242,
      bridgeAll: true,
      scenarioContract,
      scenarioContractPath: 'src/data/scenarios/47a.scenario.json',
    });
    assert.equal(init.profile, 'production');
    const mainDomains = new Map();
    for (const update of init.domainUpdates) applyDomainPathUpdate(mainDomains, update);
    const bus = lane.host.bus;
    lane.host.state.mode = 'paused';

    async function pausedReply() {
      const reply = await lane.tick({ tick: 0, steps: 0, commands: [] });
      assert.equal(reply.completedTick, null, 'steps:0 models a paused presentation reply');
      for (const update of reply.domainUpdates) applyDomainPathUpdate(mainDomains, update);
      return reply;
    }

    async function advancePausedTo(target) {
      while (lane.host.domainDiffSeq < target) await pausedReply();
    }

    function offCadenceNodes() {
      return ['run.pilot', 'run.credits'].map((path) => {
        const node = lane.host.domainDiffer.paths.get(path);
        assert.ok(node?.leaf, `${path} must be a registered run leaf`);
        return node;
      });
    }

    // Deal a hand on a paused reply, exactly as the shop-worker harness does. Round two's: the hand
    // after round one is the quiet one, with no re-roll on the screen and none in the worker.
    const pickRun = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 });
    pickRun.arenaId = 'helios_core';
    pickRun.kind = 'survival';
    pickRun.ruleset = 'swarm';
    pickRun.phase = 'cleanup';
    pickRun.wave = 2;
    pickRun.credits = 500;
    pickRun.pilot = createPilotProgress();
    pickRun.pilot.banked = 1;
    lane.host.state.run = pickRun;
    await advancePausedTo(lane.host.domainDiffSeq + DOMAIN_ENUM_TICKS);
    await advancePausedTo(nextThreeOffTicks(lane.host.domainDiffSeq, offCadenceNodes()));
    bus.emit('run:transitionRequested', { expectedPhase: 'cleanup', nextPhase: 'draft', reason: 'wave_clear', tick: 0 });
    const deal = await pausedReply();
    assert.ok(deal.events.some(({ t }) => t === 'run:pilotOffered'), 'the dealt hand crosses the bridge');
    const dealt = mainDomains.get('run');
    assert.equal(dealt.credits, 500);
    assert.ok(Array.isArray(dealt.pilot.offer?.cards) && dealt.pilot.offer.cards.length > 0,
      'the dealt hand is visible on its paused reply');
    const oldCards = [...dealt.pilot.offer.cards];
    assert.equal(dealt.pilot.offer.rerolls, 0);

    // The re-roll request is the public producer the card screen sends. Park the
    // differ on an off-cadence tick so only the rerolled receipt can publish the
    // run snapshot in this same reply — a later cold pass must not rescue it.
    await advancePausedTo(nextThreeOffTicks(lane.host.domainDiffSeq, offCadenceNodes()));
    bus.emit('run:pilotRerollRequested', {});
    const rerolled = await pausedReply();

    const event = rerolled.events.find(({ t }) => t === 'run:pilotOfferRerolled');
    assert.ok(event, 'the worker accepts the re-roll and crosses run:pilotOfferRerolled');
    // The worker really spent the Scrap (500 - 150).
    assert.equal(lane.host.state.run.credits, 350);
    assert.deepEqual([...lane.host.state.run.pilot.offer.cards], event.p.cards);
    assert.equal(lane.host.state.run.pilot.offer.rerolls, 1);

    // The mirrored view (what pilotCards reads on the main thread) shows the
    // new hand and the lower purse in that same reply.
    const paths = updatePaths(rerolled.domainUpdates);
    assert.ok(paths.has('run.credits'), 'run.credits accompanies the rerolled receipt in the same reply');
    assert.ok(paths.has('run.pilot'), 'run.pilot accompanies the rerolled receipt in the same reply');
    const mirrored = mainDomains.get('run');
    assert.equal(mirrored.credits, 350, 'the mirrored purse shows 350 Scrap after the paid re-roll');
    assert.deepEqual(mirrored.pilot.offer.cards, event.p.cards);
    assert.equal(mirrored.pilot.offer.rerolls, 1);
    assert.ok(oldCards.length > 0);
    const hand = readPilotHand({ run: mirrored });
    assert.ok(hand, 'the mirrored run still reads as a hand the card view can show');
    assert.deepEqual(hand.ids, [...event.p.cards].filter((id) => hand.ids.includes(id)));
    assert.equal(hand.credits, 350);
    assert.equal(hand.rerolls, 1);

    lane.shutdown();
    shutDown = true;
  } finally {
    if (!shutDown) lane.shutdown();
  }
});
