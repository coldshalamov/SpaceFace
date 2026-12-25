import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createSimCommandRing, pushLaneCommand } from '../src/sim/runtime/simCommandChannel.js';
import { applyDomainPathUpdate, applySpawnInfos, createReadModel, DOMAIN_CADENCE } from '../src/sim/runtime/simReadModel.js';
import { createGameState } from '../src/core/gameState.js';
import { BEATS } from '../src/systems/onboarding.js';
import { missionMapAction, mapActionButtonAttrs, mapOpenIntentFromButton } from '../src/ui/screens/missionLog.js';
import { commitCoursePayload, resolveMapOpenTarget } from '../src/ui/chart/chartScreen.js';
import { resolvePlottedSeamWorkpoint } from '../src/ui/navigationWaypoint.js';
import { pauseStatusLines } from '../src/ui/screens/pause.js';

test('scene preparation and fresh flight both bind 47-A to the authored rim boulder', async () => {
  const host = createSimHost();
  try {
    const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url)));
    const init = await host.init({ profile: 'production', seed: 4242, scenarioContract });
    const { state, registry } = host.host;
    const send = async (tick, ackEnd, ...commands) => {
      const ring = createSimCommandRing();
      for (const command of commands) pushLaneCommand(ring, command);
      return host.tick({ tick, steps: 0, commands: ring.drain(), ackEnd });
    };
    const boot = await send(1, init.initRebuild?.end || 0, { kind: 'mode', mode: 'loading' },
      { kind: 'rpc', id: 'boot', op: 'newGameBoot', args: { opts: { seed: 4242 } } });
    assert.equal(boot.rpcAcks.find(row => row.id === 'boot')?.result?.ok, true);
    const prepared = structuredClone(state.nav.waypoint);
    // Commit ad61020c66 moved the 47-A recovery mark from the rim boulder to the towable sample wreck beside it.
    assert.equal(prepared.contract47aSample, true);
    assert.equal(state.missions.active.find(row => row.id === prepared.missionId)?.params?.sampleSource?.slotId, 'boulder:helios_boulder_rim');
    const flight = await send(2, boot.journalEnd, { kind: 'mode', mode: 'flight' });
    const mission = state.missions.active.find(row => row.id === prepared.missionId);
    const source = state.entityList.find(entity => entity.data?.asteroidSlotId === mission.params.sampleSource.slotId);
    assert.equal(source.data.authoredBoulderId, 'helios_boulder_rim');
    // Rule (onboarding.js teachingLatch): on a fresh flight the Cold Start job is tracked, but until the
    // first latch the local learner rock owns the single objective slot, so the live marker is the
    // onboarding tether lesson. The 47-A job stays pinned and bound to the authored rim boulder; its own
    // fix returns when the lesson yields (second test).
    assert.equal(state.nav.waypoint.markerId, 'onboarding:tether');
    assert.equal(state.nav.waypoint.onboarding, true);
    assert.equal(mission.params.sampleSource.slotId, 'boulder:helios_boulder_rim');
    const sampleBody = state.entities.get(prepared.targetEntityId);
    assert.equal(sampleBody.data.contract47aSample, true);
    assert.equal(sampleBody.occupantGeneration, prepared.stable.stamp.occupantGeneration);
    assert.equal(sampleBody.alive, true);

    const domains = new Map([['nav', { waypoint: prepared }]]);
    for (const update of flight.domainUpdates.filter(update => update.segs[0] === 'nav')) {
      applyDomainPathUpdate(domains, structuredClone(update), new Set());
    }
    assert.equal(domains.get('nav').waypoint?.markerId, 'onboarding:tether');

    const owner = registry.get('missions');
    const manual = { kind: 'local', label: 'Manual course', pos: { x: 180, z: 75 } };
    const lesson = { ...prepared, onboarding: true, markerId: 'onboarding:tether' };
    for (const waypoint of [manual, lesson]) {
      state.nav.waypoint = waypoint;
      owner.newGame();
      assert.equal(state.nav.waypoint, waypoint, `the installer must preserve ${waypoint.markerId || waypoint.label}`);
    }
  } finally { host.shutdown(); }
});
