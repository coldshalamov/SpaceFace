import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createSimCommandRing, pushLaneCommand } from '../scripts/lib/simCommandChannel.mjs';
import { applyDomainPathUpdate, applySpawnInfos, createReadModel, DOMAIN_CADENCE } from '../scripts/lib/simReadModel.mjs';
import { createGameState } from '../src/core/gameState.js';
import { BEATS } from '../src/systems/onboarding.js';
import { missionMapAction, mapActionButtonAttrs, mapOpenIntentFromButton } from '../src/ui/screens/missionLog.js';
import { commitCoursePayload, resolveMapOpenTarget } from '../src/ui/galaxyMap.js';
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
    assert.equal(prepared.recoverySource.slotId, 'boulder:helios_boulder_rim');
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
    assert.equal(source.occupantGeneration, prepared.stable.stamp.occupantGeneration);
    assert.equal(state.entities.get(prepared.targetEntityId).alive, true);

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

test('worker publishes the actual 47-A recovery fix, then the berth after the accepted yield', async () => {
  const host = createSimHost();
  const main = createGameState(4242);
  const mirror = createReadModel();
  const domains = new Map(Object.entries(main));
  let tick = 0;
  const apply = (reply) => {
    applySpawnInfos(mirror, reply.spawnInfos);
    for (const update of reply.domainUpdates || []) {
      const segs = update.segs.length === 1 && update.segs[0].includes('.') ? update.segs[0].split('.') : update.segs;
      applyDomainPathUpdate(domains, { ...update, segs }, new Set());
      main[segs[0]] = domains.get(segs[0]);
    }
  };
  const publish = async () => apply(structuredClone(await host.tick({ tick: ++tick, steps: 0, commands: [] })));
  try {
    apply(structuredClone(await host.init({ profile: 'production', seed: 4242,
      scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8')) })));
    const { state, registry, runtime, bus } = host.host;
    state.mode = 'flight';
    registry.get('world').enterSector('sector_helios_prime');
    const player = runtime.spawn({ type: 'ship', isPlayer: true, team: 0, pos: { x: 0, z: 0 },
      vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, collides: false, physicsBody: false,
      data: { defId: 'ship_kestrel', fittings: [], intent: {}, ai: {} } });
    state.playerId = player.id;
    state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 40, capMass: 200 };
    state.onboarding = { active: true, finished: false, currentBeat: BEATS.findIndex((beat) => beat.key === 'thrust'), beatDoneAt: {}, firedFollowups: {} };
    const owner = registry.get('missions');
    const tutorial = registry.get('onboarding');
    // FIRST HOUR (2026-11-21): BEATS[0] is now the berth; the flight drill is the lesson whose mark is the 47-A site.
    const FLIGHT_DRILL = BEATS.find((beat) => beat.key === 'thrust');
    owner._installContract47aColdStart();
    const mission = state.missions.active.find(m => m.storyTag === 'campaign47a:b0:recovery');
    // OPENING-1: install now binds the source on the first frame — the old-save shape the
    // correction path owns is an unbound fix, so the fixture drops the new binding to stay one.
    const legacyHeliosFix = { ...mission.params.samplePos };
    delete mission.params.sampleSource;
    state.world.currentSectorId = 'sector_ceres_belt';
    tutorial._enterBeat(FLIGHT_DRILL);
    await publish();
    assert.equal(main.world.currentSectorId, 'sector_ceres_belt');
    assert.notEqual(main.nav.waypoint?.label, '47-A Recovery Site',
      'an unbound Helios fix must not become a local recovery marker in Ceres');
    assert.deepEqual(mission.params.samplePos, legacyHeliosFix, 'guidance must preserve the saved fix');

    state.world.currentSectorId = 'sector_helios_prime';
    tutorial._enterBeat(FLIGHT_DRILL);
    await publish();
    assert.equal(main.nav.waypoint?.label, '47-A Recovery Site');
    assert.deepEqual(main.nav.waypoint?.pos, legacyHeliosFix,
      'the legacy fix remains usable on return to its destination sector');

    // The ordinary quick-save made on the Ceres-to-Helios route carries this old unbound Ceres fix.
    mission.params.samplePos = { x: -12960.599947088484, z: 8615.2890039627 };
    await publish(); // The facade has already seen the active contract before the fix exists.
    owner._refreshNavigation({ silent: true });
    const source = owner._resolveContract47aSampleSource(mission);
    assert.ok(source && source.type === 'asteroid', 'normal Helios world has an actual recovery body');
    assert.equal(source.homeSectorId || source.data?.homeSectorId || source.data?.sectorId,
      'sector_helios_prime', 'the corrected fix belongs to the actual Helios field');
    const marked = { x: source.pos.x, z: source.pos.z };
    const sourceIdentity = structuredClone(mission.params.sampleSource);
    assert.ok(sourceIdentity?.fieldId && sourceIdentity?.slotId, 'the actual world slot supplies durable identity');
    assert.deepEqual(owner.serialize().active.find(m => m.id === mission.id).params.samplePos, marked,
      'the existing mission save owns the recovery fix');
    // OPENING-1: the tutorial owns the visible mark while it teaches — the live route's
    // game:started enters the flight drill (beat 0 under the story-first rail), whose waypoint
    // is the bound 47-A site. The zero-steps publish never ticks the system, so enter the beat
    // the way the route does; the missions writer itself stays suppressed behind the rail.
    tutorial._enterBeat(FLIGHT_DRILL);
    await publish();
    let mirrored = main.missions.active.find(m => m.id === mission.id);
    assert.deepEqual(main.nav.waypoint.pos, { x: source.pos.x, z: source.pos.z });
    let action = missionMapAction(main, mirrored, true);
    assert.equal(action.stationId, null);
    assert.deepEqual(action.pos, { x: source.pos.x, z: source.pos.z });
    const attrs = mapActionButtonAttrs(action, mission.id);
    const values = Object.fromEntries([...attrs.matchAll(/(?:^|\s)(data-[\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v]));
    const intent = mapOpenIntentFromButton({ getAttribute: name => values[name] ?? null });
    assert.equal(resolveMapOpenTarget(main, intent).kind, 'waypoint');
    assert.match(pauseStatusLines(main).next, /fetch.*47-A sample.*marked rock/i);

    const manual = { kind: 'local', label: 'Player course', pos: { x: 37, z: 91 } };
    state.nav.waypoint = manual;
    owner._refreshNavigation({ silent: true });
    assert.equal(state.nav.waypoint, manual, 'mission refresh leaves a chosen local course alone');
    await publish();
    mirrored = main.missions.active.find(m => m.id === mission.id);
    const manualAction = missionMapAction(main, mirrored, true);
    assert.equal(manualAction.selectionTarget, '47a-recovery-fix');
    assert.deepEqual(manualAction.pos, { x: source.pos.x, z: source.pos.z });
    assert.equal(resolveMapOpenTarget(main, manualAction).kind, 'waypoint');
    assert.equal(resolveMapOpenTarget(main, { ...manualAction, pos: { x: source.pos.x + 10, z: source.pos.z } }).kind, 'sector');
    assert.equal(main.nav.waypoint.label, 'Player course');
    state.nav.waypoint = null;
    owner._refreshNavigation({ silent: true });

    state.world.currentSectorId = 'sector_ceres';
    delete mission.params.samplePos;
    assert.equal(owner._resolveContract47aSampleSource(mission), null,
      'a legacy save without a fix cannot choose a rock in another sector');
    mission.params.samplePos = { ...marked };
    bus.emit('mining:yield', { commodityId: 'cmdty_ore_iron', qty: 1, minerId: player.id, pos: { ...source.pos } });
    assert.equal(mission.params.sampleRecovered, false, 'same coordinates in another sector are not the sample');
    state.world.currentSectorId = 'sector_helios_prime';
    const actualSlot = source.data.asteroidSlotId;
    source.data.asteroidSlotId = 'recycled-other-slot';
    bus.emit('mining:yield', { commodityId: 'cmdty_ore_iron', qty: 1, minerId: player.id, pos: { ...source.pos } });
    assert.equal(mission.params.sampleRecovered, false, 'a recycled body in the same place is not the saved world slot');
    source.data.asteroidSlotId = actualSlot;
    delete mission.params.sampleSource;
    mission.params.samplePos = { x: 1e8, z: 1e8 };
    bus.emit('mining:yield', { commodityId: 'cmdty_ore_iron', qty: 1, minerId: player.id, pos: { ...mission.params.samplePos } });
    assert.equal(mission.params.sampleRecovered, false, 'an unloaded or missing marked body cannot grant the assay');
    assert.deepEqual(mission.params.samplePos, { x: 1e8, z: 1e8 }, 'the owner never moves a missing fix to an unrelated rock');
    mission.params.samplePos = { ...marked };
    mission.params.sampleSource = sourceIdentity;
    state.onboarding.currentBeat = BEATS.findIndex((beat) => beat.key === 'seam');
    tutorial._enterBeat(BEATS[state.onboarding.currentBeat]);
    await publish();
    assert.equal(main.nav.waypoint?.presentationEntityId, source.id);
    assert.equal(main.nav.waypoint?.presentationEntityGeneration, source.occupantGeneration);
    assert.equal(main.nav.waypoint?.targetEntityId, undefined, 'framing the lesson cannot arm the flight computer');

    player.pos = { x: source.pos.x + 110, z: source.pos.z };
    const chartCourse = commitCoursePayload(state, { id: 'active-waypoint', kind: 'waypoint', objective: true,
      name: '47-A Recovery Site', x: source.pos.x, z: source.pos.z });
    bus.emit('ui:setCourse', chartCourse);
    assert.equal(state.nav.waypoint.kind, 'local');
    tutorial._setObjectiveWaypoint(false);
    const workpoint = state.onboarding.plottedSeam;
    assert.equal(workpoint?.presentationEntityId, source.id);
    assert.match(workpoint?.reason || '', /Pulse the scanner/);
    // The mutable onboarding read model follows its normal staggered publish slot.
    for (let pass = 0; !main.onboarding?.plottedSeam && pass < DOMAIN_CADENCE.onboarding; pass++) await publish();
    main.entities = mirror.entities;
    assert.equal(main.entities.get(source.id)?.occupantGeneration, source.occupantGeneration,
      'the worker publishes the same rock life as the workpoint');
    assert.match(resolvePlottedSeamWorkpoint(main)?.reason || '', /Pulse the scanner/);
    assert.ok(main.nav.waypoint.targetEntityId == null, 'the display anchor does not steer to the rock center');

    bus.emit('mining:yield', { commodityId: 'cmdty_ore_iron', qty: 1, minerId: player.id,
      pos: { x: source.pos.x + 500, z: source.pos.z } });
    assert.equal(mission.params.sampleRecovered, false, 'an unrelated rock cannot earn the sample');
    bus.emit('mining:yield', { commodityId: 'cmdty_ore_iron', qty: 1, minerId: player.id,
      pos: { x: source.pos.x + 10, z: source.pos.z } });
    assert.equal(mission.params.sampleRecovered, false, 'another nearby rock is not the marked body');
    const produced = [];
    bus.on('mining:yield', p => { if (p.minerId === player.id) produced.push({ ...p, sourceAlive: source.alive }); });
    const mining = registry.get('mining');
    const released = mining.applyMining(source.id, (source.data.oreHPMax || source.hullMax || 100) * 3, 1, player.id);
    assert.ok(released > 0, 'the actual mining owner released real ore');
    assert.ok(produced.length && produced.every(p => p.sourceAlive !== false), 'the final yield is emitted before source death');
    assert.deepEqual(produced[0].pos, { x: source.pos.x, z: source.pos.z }, 'the producer reports the rock center');
    assert.equal(mission.params.sampleRecovered, true);
    assert.equal(state.player.cargo.items.cmdty_47a_assay_sample, 1);
    await publish();
    mirrored = main.missions.active.find(m => m.id === mission.id);
    action = missionMapAction(main, mirrored, true);
    assert.equal(action.stationId, 'station_helios', JSON.stringify({ action, recovered: mirrored.params.sampleRecovered, wp: main.nav.waypoint }));
    assert.match(pauseStatusLines(main).next, /take the 47-A sample to Helios Station/i);
  } finally { host.shutdown(); }
});
