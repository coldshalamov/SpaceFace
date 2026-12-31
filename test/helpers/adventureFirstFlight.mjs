// A fresh Adventure from the worker's New Game RPC. No page, screenshots or save files.
// node scripts/test-kit/own-tree.mjs -- node --import=./scripts/test-kit/register.mjs test/helpers/adventureFirstFlight.mjs
// Add --turn to hold the left turn through the same 65 thrust ticks.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { dockBiohazardCargo, resolveDockDeny } from '../../src/core/dockAccess.js';
import { createDockIntent } from '../../src/core/dockIntent.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../../src/core/inputCapture.js';
import { playerBearingLetter } from '../../src/core/playerCompass.js';
import { resetCrucibleMetaForTests, useCrucibleMetaStorage } from '../../src/systems/survivalRecords.js';
import { BOT_FRAME_DT, takeDirectRuntime } from '../../src/testing/bots/harness.js';
import { createSimTestHost } from '../../src/testing/simTestHost.js';
import { berthAnchorFor, berthOfferStation, nearestDockableStation, projectFlightGuidance, stationDisplayName } from '../../src/ui/berthOffer.js';
import { commitCoursePayload, resolveMapOpenTarget } from '../../src/ui/chart/chartScreen.js';
import { commitDockedUiState } from '../../src/ui/dockStateCommit.js';
import { isUiInteractionFenced } from '../../src/ui/input.js';
import { contract47aSampleBody } from '../../src/ui/navigationWaypoint.js';
import { chartActionForNextStep } from '../../src/ui/screens/missionLog.js';
import { travelFromPose } from '../../src/ui/units.js';

const seed = 73311;
const speed = body => Math.round(Math.hypot(body.vel.x, body.vel.z));
const distance = (a, b) => Math.round(Math.hypot(a.x - b.x, a.z - b.z));

async function firstFlight(turn = false) {
  const profile = new Map();
  resetCrucibleMetaForTests();
  useCrucibleMetaStorage({ getItem: k => profile.get(k) ?? null, setItem: (k, v) => profile.set(k, v),
    removeItem: k => profile.delete(k) });
  const host = await createSimTestHost({ seed });
  try {
    // Flight entry already emitted game:started. Detach the page mirror and step
    // the same worker in process, with no second start and no player-state edits.
    const runtime = takeDirectRuntime(host.lane);
    const { state, bus, input, injectInput } = host;
    const pilot = state.entities.get(state.playerId);
    const job = state.missions.active.find(row => row.id === state.ui.trackedMissionId);
    const sample = contract47aSampleBody(state, job);
    const home = nearestDockableStation(state);
    assert.ok(pilot?.alive && job && sample && home, 'expected a tracked recovery job, its physical sample and a local berth');
    const start = state.tick, wallet = state.player.credits, origin = { ...pilot.pos };
    const tick = () => state.tick - start;
    const report = (event, data) => console.log(JSON.stringify({ event, tick: tick(), ...data }));
    const fix = pos => ({ direction: playerBearingLetter(pos.x - pilot.pos.x, pos.z - pilot.pos.z),
      range: travelFromPose(pilot, pos).distanceText });
    const cargo = () => state.player.tether?.active ? state.entities.get(state.player.tether.targetId) : null;
    let steps = 0;
    const step = () => {
      runtime.step(BOT_FRAME_DT);
      steps++;
      input.commitFlightActions(state.tick);
      const receipts = input.peekFlightActionReceipts();
      if (receipts?.length) input.acknowledgeFlightActions(receipts.at(-1).sequence);
    };
    const run = ticks => { for (let n = 0; n < ticks; n++) step(); };
    const keyDown = (code, aim) => injectInput(flightKeyDownDescriptor(state, { code }, () => aim));
    const keyUp = code => injectInput(flightKeyUpDescriptor({ code }));
    function rope(pos) {
      // The page supplies a world pick. The worker still owns reach, line of sight and latch.
      const point = { x: pos.x, z: pos.z, active: true,
        screenX: 640 + (pos.x - pilot.pos.x) / 4, screenY: 360 + (pos.z - pilot.pos.z) / 4 };
      injectInput({ type: 'pointermove', clientX: point.screenX, clientY: point.screenY, overFlightCanvas: true });
      injectInput({ type: 'cursorProjection', ...point, tetherPointer: point });
      step();
      keyDown('KeyF', point);
      keyUp('KeyF');
      step();
    }

    let inRange = false, broughtSample = false, reward = null;
    bus.on('dock:range', e => {
      if (e.shipId === pilot.id && e.stationId === job.destStationId) inRange = e.inRange === true;
    });
    bus.on('mission:completed', e => { if (e.missionId === job.id) reward = e.rewardCr; });
    const guidance = projectFlightGuidance(state);
    report('launch', { seed, sector: state.world.currentSectorId, hull: state.player.ownedShips[state.player.activeShipIndex].defId,
      credits: wallet, prompt: guidance.waypoint.reason, marker: fix(guidance.goal.pos),
      nearestBerth: { name: stationDisplayName(home), ...fix(berthAnchorFor(home, pilot)) } });
    report('trackedJob', { title: job.title, postedCr: job.reward_cr, sample: fix(sample.pos),
      station: job.destStationId, alreadyActive: job.status === 'active' });

    run(90); // read the prompt, then put F on the visible marker
    rope(projectFlightGuidance(state).goal.pos);
    const rock = cargo();
    assert.ok(rock && rock.id === state.onboarding.openingCast.rock, 'F did not catch the marked practice rock');
    const caught = { ...rock.pos };
    report('latch', { key: 'F', target: rock.type, prompt: state.onboarding.beatAction,
      pilotMass: pilot.physicsBody?.mass ?? pilot.mass, loadMass: rock.physicsBody?.mass ?? rock.mass });
    // An anchor can stay almost still while the pilot makes the launch.
    let kick;
    const off = bus.on('tether:cut', e => { if (e.targetId === rock.id) kick = e.launchDv; });
    if (turn) keyDown('KeyA');
    keyDown('KeyW');
    run(65);
    keyUp('KeyW');
    if (turn) keyUp('KeyA');
    run(24);
    report('tow', { key: turn ? 'W+A' : 'W', thrustTicks: 65, coastTicks: 24, pilotMovedWu: distance(origin, pilot.pos),
      pilotWuPerS: speed(pilot), loadMovedWu: distance(caught, rock.pos), loadWuPerS: speed(rock),
      phase: state.player.tether.phase });
    assert.ok(cargo() === rock && state.player.tether.phase === 'loaded', 'thrust should load the line before release');
    rope(rock.pos);
    assert.ok(!cargo(), 'a second F should release the opening rock');
    off();
    assert.ok(Number.isFinite(kick), 'the measured cut belongs to the marked rock');
    report('release', { key: 'F', loadWuPerS: speed(rock), pilotWuPerS: speed(pilot),
      launchWuPerS: +kick.toFixed(2) });
    run(30);

    // Invoke the Mission Log and Local Map selections without opening their DOM.
    const action = chartActionForNextStep(state, job);
    const course = commitCoursePayload(state, resolveMapOpenTarget(state, action));
    assert.equal(course?.targetEntityId, sample.id, 'the job should point to the sample before pickup');
    bus.emit('ui:setCourse', course);
    report('course', { from: 'Mission Log', map: action.label, label: course.label, ...fix(sample.pos),
      autopilot: state.nav.autopilot?.active });
    const flying = () => pilot.alive && state.mode === 'flight' && steps * BOT_FRAME_DT < 60;
    while (flying() && state.nav.autopilot?.active && distance(sample.pos, pilot.pos) > 115) step();
    if (flying() && distance(sample.pos, pilot.pos) <= 130) {
      rope(sample.pos);
      report('pickup', { key: 'F', onLine: cargo() === sample, recovered: job.params.sampleRecovered, ...fix(sample.pos) });
    }
    if (flying() && cargo() === sample && job.params.sampleRecovered) {
      const station = berthOfferStation(state)?.station;
      assert.equal(station?.data?.stationId, job.destStationId, 'the berth offer should name the delivery station');
      const pos = berthAnchorFor(station, pilot);
      const label = stationDisplayName(station);
      // Same request as the helm's Fly to berth. Wait for the physical gate
      // before sending the dock intent and the normal UI acknowledgement.
      bus.emit('ui:setCourse', { pos: { x: pos.x, z: pos.z }, targetEntityId: station.id, label,
        waypointKind: 'local', autopilot: true, berthAutopilot: true, berthStationId: job.destStationId });
      report('return', { action: 'Fly to berth', label, ...fix(pos) });
      while (flying() && !inRange && state.nav.autopilot?.active) step();
      if (flying() && inRange) {
        assert.ok(!isUiInteractionFenced(state) && !state.ui.docked && !dockBiohazardCargo(state).size
          && state.jump?.state !== 'CHARGING' && state.jump?.state !== 'JUMPING',
          'the dock request must be available without a separate decision');
        broughtSample = cargo() === sample;
        const receipt = createDockIntent(state, { stationId: job.destStationId }, pilot);
        bus.emit('dock:attempt', receipt);
        const denial = resolveDockDeny(state, job.destStationId);
        if (!denial) {
          bus.emit('dock:docked', receipt);
          commitDockedUiState(state, receipt, bus);
        }
        report('berth', { inRange, broughtSample, denied: !!denial, docked: state.ui.docked === true });
      }
    }
    report('outcome', { seconds: Math.round(tick() * BOT_FRAME_DT * 10) / 10, alive: pilot.alive,
      docked: state.ui.docked === true, autopilot: state.nav.autopilot?.status,
      completed: reward != null, paidCr: reward, credits: state.player.credits, changeCr: state.player.credits - wallet,
      ...(reward == null && { sampleOnLine: cargo() === sample, sample: fix(sample.pos), tug: job.params.blackLineTug?.phase }) });
    assert.ok(inRange && broughtSample && state.ui.docked && state.ui.dockedStationId === job.destStationId,
      'the live 47-A sample must reach its berth on the Rope within the first minute');
    assert.ok(reward > 0 && reward === job.reward_cr, 'the mission did not settle at the posted price');
    assert.equal(state.player.credits - wallet, reward, 'the actual wallet should gain the mission payment once');
  } finally {
    host.dispose();
    resetCrucibleMetaForTests();
  }
}

if (!process.env.NODE_TEST_CONTEXT && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await firstFlight(process.argv.includes('--turn'));
}
