import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createSimCommandRing, pushLaneCommand } from '../src/sim/runtime/simCommandChannel.js';
import { BEATS } from '../src/systems/onboarding.js';
import { contactHailAvailability, createContactHailOffer, createContactHailResponse } from '../src/data/contactHail.js';
import { hailFallbackAvailability } from '../src/ui/hailTarget.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('first job on a real New Game: ticket, cutter, hail, marked iron, then the job arrow', async () => {
  const host = createSimHost();
  try {
    const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url)));
    const init = await host.init({ profile: 'production', seed: 4242, scenarioContract });
    const { state, registry, bus } = host.host;
    let tick = 0;
    const send = async (steps, ...commands) => {
      const ring = createSimCommandRing();
      for (const command of commands) pushLaneCommand(ring, command);
      return host.tick({ tick: ++tick, steps, commands: ring.drain(), ackEnd: 0 });
    };
    const boot = await send(0, { kind: 'mode', mode: 'loading' },
      { kind: 'rpc', id: 'boot', op: 'newGameBoot', args: { opts: { seed: 4242 } } });
    assert.equal(boot.rpcAcks.find(row => row.id === 'boot')?.result?.ok, true);
    await send(0, { kind: 'mode', mode: 'flight' });
    const owner = registry.get('missions');
    const tutorial = registry.get('onboarding');
    const beatIndex = key => BEATS.findIndex(b => b.key === key);
    const rail = () => state.onboarding.active && !state.onboarding.finished;
    assert.ok(state.world.currentSectorId === 'sector_helios_prime' && rail(),
      'a New Game starts in Helios Prime with the tutorial rail live');
    // The ticket is taken at the first dock, when the rail is at the dock lesson.
    state.onboarding.currentBeat = beatIndex('dock');
    tutorial._enterBeat(BEATS[beatIndex('dock')]);
    await send(30);
    assert.ok(state.onboarding.currentBeat < beatIndex('ticket'), 'the rail is before the ticket beat');

    // 1. with the rope job behind them, take the Hitch's iron ticket from the Helios board, the way the dock does
    state.missions.starterJobStep = { starter_hitch: 1 };
    const ticket = owner.ensureBoard('station_helios').slots.find(m => m.params?.starterJobId === 'starter_hitch');
    assert.ok(ticket, 'the Helios board carries the Hitch ticket');
    assert.equal(owner.acceptMission(ticket.id), true, 'the pilot can take the Hitch ticket');
    const mission = state.missions.active.find(m => m.params?.starterJobId === 'starter_hitch');
    assert.ok(mission, 'the Hitch job is on the pilot job list');
    assert.equal(state.onboarding.deferredMissionId, mission.id, 'the job waits behind the tutorial rail');
    // The accepted Helios ticket owns navigation immediately (one arrow writer: missions); the
    // rail stays active for lessons without painting a second, competing onboarding arrow.
    assert.equal(state.nav.waypoint?.onboarding, undefined, 'the rail paints no duplicate onboarding arrow');
    assert.equal(state.nav.waypoint?.kind, 'mission', 'the accepted ticket owns the navigation arrow');
    assert.equal(state.nav.waypoint?.missionId, mission.id);
    assert.equal(state.nav.waypoint?.sectorId, 'sector_helios_prime');

    // 2. the world-owned seam cutter exists with its job
    const cutterOf = () => [...state.entities.values()].find(e => e.alive && e.data?.activityActorSlotId === 'helios_seam_miner');
    let cutter = cutterOf();
    for (let i = 0; i < 20 && !cutter; i++) { await send(30); cutter = cutterOf(); }
    assert.ok(cutter, 'the seam cutter named by the ticket is alive in Helios');
    assert.equal(cutter.homeSectorId || cutter.sectorId, 'sector_helios_prime', 'the cutter works in Helios');
    assert.equal(state.npcJobs.byId[cutter.data.jobId]?.entityId, cutter.id, 'the cutter has its working job');
    assert.equal(state.npcJobs.byId[cutter.data.jobId]?.job?.materialized, true, 'the cutter job is materialized');

    // 3. in hail range with nothing selected, HAIL picks the cutter
    const player = state.entities.get(state.playerId);
    // The pilot leaves the dock inside the cutter's reach (it works about 600 WU away) with the
    // claim's other ships nearer than the cutter; only move the pilot if the sim drifted out of range.
    if (dist(player.pos, cutter.pos) > 850) { player.pos.x = cutter.pos.x - 700; player.pos.z = cutter.pos.z; }
    state.player.targetId = null;
    const cutterDistance = dist(player.pos, cutter.pos);
    const others = [...state.entities.values()].filter(e => e.alive && e.id !== cutter.id && e.id !== player.id
      && (e.type === 'ship' || e.type === 'drone') && dist(e.pos, player.pos) < cutterDistance);
    assert.ok(others.length > 0, 'other ships sit nearer the pilot than the cutter, so the pick means something');
    const fallback = hailFallbackAvailability(state);
    assert.equal(fallback?.targetId, cutter.id,
      `HAIL with nothing selected reaches the seam cutter, not another ship (${others.length} nearer ships)`);

    // 4. the cutter offers MARK FIRST IRON; the course reaches the real world owner and stays
    state.player.targetId = fallback.targetId;
    const hail = createContactHailOffer(state, contactHailAvailability(state), 'chain', state.simTime + 8);
    assert.ok(hail?.actions?.some(a => a.label === 'MARK FIRST IRON'), 'the cutter offers MARK FIRST IRON');
    const reply = createContactHailResponse(state, hail, 'route');
    const course = reply?.firstIronCourse;
    assert.ok(course?.pos, 'picking MARK FIRST IRON answers with a course');
    // A working position stands off a live iron face inside the beam's reach, on the cutter's claim.
    assert.ok(dist(course.pos, course.facePos) < 400, 'the course is a working position beside an iron face');
    assert.ok(dist(course.facePos, cutter.pos) <= 900, 'the iron face is by the cutter');
    assert.equal(course.sectorId, 'sector_helios_prime');
    bus.emit('ui:setCourse', course);
    assert.deepEqual(state.nav.waypoint?.pos, course.pos, 'the marked course is the pilot arrow');
    const marked = structuredClone(state.nav.waypoint);
    assert.notEqual(marked.onboarding, true);
    await send(60);
    for (const key of ['rope', 'raider', 'dock', 'ticket']) {
      state.onboarding.currentBeat = beatIndex(key);
      tutorial._setObjectiveWaypoint(true);
      await send(10);
      assert.deepEqual(state.nav.waypoint, marked, `the ${key} lesson does not overwrite the marked iron course`);
    }

    // 5. the rail ends: the job is tracked and, once the pilot's course clears, its arrow leads to the work
    tutorial._finish();
    assert.equal(state.onboarding.deferredMissionId, null, 'the waiting job is handed over when the rail ends');
    assert.equal(state.ui.trackedMissionId, mission.id, 'the Hitch job is the tracked job');
    assert.deepEqual(state.nav.waypoint, marked, 'a course the pilot marked still wins until it clears');
    state.nav.waypoint = null;
    await send(120);
    const arrow = state.nav.waypoint;
    assert.equal(arrow?.kind, 'mission', 'the job arrow returns when the pilot course clears');
    assert.equal(arrow.missionId, mission.id);
    assert.equal(arrow.sectorId, 'sector_helios_prime');
    // The ticket's work site is the Inner claim (starterWorkday: pos 600,-300, radius 260); the arrow
    // locks the nearest live iron face there, which is the rock the cutter's own face sits beside.
    const face = state.entities.get(arrow.targetEntityId);
    assert.ok(face?.alive && face.type === 'asteroid', 'the arrow is bound to a live rock');
    assert.ok(dist(face.pos, { x: 600, z: -300 }) <= 260, 'the rock is inside the Inner claim');
    assert.ok(dist(arrow.pos, cutter.pos) < 400, 'the arrow leads toward the iron by the cutter, inside Helios');
  } finally { host.shutdown(); }
});
