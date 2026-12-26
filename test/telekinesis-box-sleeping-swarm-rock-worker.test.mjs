// Telekinesis over a SLEEPING Swarm rock, on the whole worker route. A cloud playtest (12-07) opened
// the box over a gate-court rock that had lain still for 20+ s and reported an empty cast. This test
// boots a real Swarm room on the production sim host (helios_core, ship_hornet, seed 4242, Rapier
// as the physics owner), lets the gate-court rocks fall asleep there, then drives page mouse events
// through the lane's input capture into the worker's input and telekinesis systems: RIGHT-drag a box
// over the rock, LEFT-drag an arrow, release. A paced drag ships its pointer moves on separate sim
// steps; a quick drag lands each drag inside one step, as several frames do between two steps at
// the 0.03x crawl. The rock must be in the cast and leave along the arrow at the rulebook's throw
// speed, exactly like an awake rock (the control). The floor raycast is a stand-in camera.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { laneCommandSink, uninstallSimCommandSink, installSimCommandSink } from '../src/core/simLaneCommands.js';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { SURVIVAL_ARENA_INTRO_TICKS, SURVIVAL_WAVE_INTRO_TICKS } from '../src/systems/survivalRun.js';
import { deliverPhysicalImpulse } from '../src/combat/physicalEffects.js';
import { telekinesisDeltaV } from '../src/data/telekinesis.js';

class Target { constructor(){this.listeners=new Map();} addEventListener(type,fn){const a=this.listeners.get(type)||[];a.push(fn);this.listeners.set(type,a);} removeEventListener(type,fn){this.listeners.set(type,(this.listeners.get(type)||[]).filter(x=>x!==fn));} dispatch(type,event){for(const fn of this.listeners.get(type)||[])fn(event);} }
const contract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));
const SEED = 4242;

async function withSwarmRoom(run) {
  const stepHook = { fn: null };
  const host = createSimHost({ onStep: (state) => stepHook.fn?.(state) }), main = createGameState(SEED), bus = createBus(), posts = [];
  let receive, lane;
  const oldDoc = globalThis.document, oldWin = globalThis.window;
  const doc = new Target(), win = new Target();
  doc.documentElement = { classList: { add(){}, remove(){} } }; doc.body = { tagName: 'BODY', style: {} };
  doc.activeElement = doc.body; doc.getElementById = () => null; doc.hasFocus = () => true;
  win.getComputedStyle = () => ({ display: 'block', visibility: 'visible', opacity: '1' });
  // The camera: the lane's floor raycast maps the screen around this point (the view follows the fight).
  const view = { x: 0, z: 0 };
  // A real worker has no document: hide it so the sim's input system takes only lane descriptors.
  const asWorker = async (fn) => { const sink = laneCommandSink(); uninstallSimCommandSink(); const d = globalThis.document, w = globalThis.window; delete globalThis.document; delete globalThis.window; try { return await fn(); } finally { globalThis.document = d; globalThis.window = w; if (sink) installSimCommandSink(sink); } };
  try {
    globalThis.document = doc; globalThis.window = win; win.innerWidth = 1280; win.innerHeight = 800;
    Object.assign(win, { setInterval, clearInterval, setTimeout, clearTimeout, performance, requestAnimationFrame: () => 0 });
    win.cancelAnimationFrame = () => {}; win.matchMedia = () => ({ matches: false, addEventListener(){}, removeEventListener(){} });
    lane = createSimLaneRuntime({ state: main, bus, registry: {},
      helpers: { raycastToPlane(ndc, out) { out.x = view.x + ndc.x * 500; out.z = view.z - ndc.y * 300; return out; } },
      flags: { lane: 'worker', sab: false, warnings: [] }, clockMode: 'worker-local',
      channelFactory: () => ({ onMessage(fn) { receive = fn; }, post(msg) { posts.push(msg); }, terminate(){} }) });
    const init = posts.shift(), lean = createLeanWorkerHarness({ init, host: host.host });
    stepHook.fn = lean.onStep;
    const ready = await asWorker(() => host.init({ ...init, scenarioContract: contract }));
    receive(structuredClone({ kind: 'ready', seq: init.seq, ...ready, leanTransport: lean.ready })); await lane.readyPromise;
    const { state, runtime } = host.host;
    const simBus = host.host.bus;
    state.mode = 'flight'; main.mode = 'flight';
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    const player = runtime.spawn(makeShipEntitySpec('ship_hornet', {
      isPlayer: true, player: state.player, pos: { x: 0, z: 0 },
      fittings: ['wpn_concussion_cannon_m', 'wpn_pulse_laser_s'], factionId: 'faction_free',
    }));
    state.playerId = player.id;
    await asWorker(async () => {
      assert.equal(await runtime.getSystem('physics').prepareBackend(state, { reset: true }), true, 'Rapier is the physics owner');
    });
    let seq = 0;
    let commandSequence = 0;
    const shipped = [];
    const tick = async (steps) => {
      const reply = await asWorker(() => host.tick({ kind: 'tick', tick: ++seq, steps, commands: [], generation: 0 }));
      reply.commandSequence = ++commandSequence;
      lean.publish(reply, { deliver: receive });
      await pumpLane(lane);
    };
    // Page events go out as clock commands. `steps` is how many sim steps each one carries: 1 is
    // a paced drag (aim crawls at 0.03x, one step per presented frame here), 0 queues the commands
    // for the next step, the way several frames of a quick drag land between two slow steps.
    // Clock acks need no reply. The lane's short batching timers get a moment to fire first; the
    // frame pump can itself produce the next batch (a held edge ships on the following frame).
    const runCommand = async (msg, steps) => {
      const commands = Array.isArray(msg.commands) ? [...msg.commands] : [];
      shipped.push({ steps, types: commands.map((c) => c.p?.d?.type).filter(Boolean) });
      const reply = await asWorker(() => host.tick({ ...msg, commands, kind: 'tick', tick: ++seq, steps }));
      reply.commandSequence = Number.isSafeInteger(msg.commandSequence) ? msg.commandSequence : ++commandSequence;
      lean.publish(reply, { deliver: receive });
    };
    const drainPosts = async (steps, cap) => {
      for (let i = 0; i < cap; i++) {
        const msg = posts.shift(); if (!msg) break;
        if (msg.kind === 'clockCommand') await runCommand(msg, steps);
        if (posts.length === 0 && i < cap - 1) await new Promise((resolve) => setTimeout(resolve, 60));
      }
    };
    const flush = async (cap = 12, steps = 1) => {
      await new Promise((resolve) => setTimeout(resolve, 60));
      await drainPosts(steps, cap);
      await pumpLane(lane);
      await drainPosts(steps, cap);
      await pumpLane(lane);
    };
    // One presented frame: the lane ships held pointer motion with the frame's batch.
    const frame = async () => { lane.runner.prepareWithoutAdvance(); await flush(); };
    const settle = () => flush(1000);
    await tick(0);
    await asWorker(async () => {
      simBus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: SEED, arenaId: 'helios_core', startWave: 1 });
      simBus.emit('run:loadoutReady', {});
    });
    for (let i = 0; i < SURVIVAL_ARENA_INTRO_TICKS + SURVIVAL_WAVE_INTRO_TICKS + 15; i++) {
      await asWorker(async () => {
        if (state.run && state.run.phase === 'draft') simBus.emit('run:draftResolved', {});
        if (state.run && state.run.phase === 'wave_intro') simBus.emit('run:waveIntroComplete', {});
      });
      await tick(1); await flush();
      if (state.run && state.run.phase === 'active') break;
    }
    assert.equal(state.run && state.run.phase, 'active', 'the Swarm round is live');
    main.run = state.run;
    const at = (x, z) => ({ clientX: ((x - view.x) / 500 + 1) * 640, clientY: (1 + (z - view.z) / 300) * 400 });
    const move = (x, z) => win.dispatch('mousemove', { type: 'mousemove', ...at(x, z), target: doc.body, movementX: 0, movementY: 0 });
    const button = (type, b, x, z) => { move(x, z); win.dispatch(type, { type, button: b, ...at(x, z), target: doc.body, movementX: 0, movementY: 0, timeStamp: 1000 + seq, preventDefault(){}, stopPropagation(){}, stopImmediatePropagation(){} }); };
    // A paced drag: press, `moves` pointer moves each on its own presented frame (its own sim
    // step), release. oneStep: press, moves and release all land in ONE sim step (a quick drag at
    // the crawl).
    const drag = async (b, from, to, { moves = 3, oneStep = false } = {}) => {
      button('mousedown', b, from.x, from.z);
      if (!oneStep) await frame();
      for (let i = 1; i <= moves; i++) {
        const t = i / (moves + 1);
        move(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t);
        if (!oneStep) await frame();
      }
      button('mouseup', b, to.x, to.z);
      if (!oneStep) { await frame(); return; }
      lane.runner.prepareWithoutAdvance();
      await flush(1000, 0);
      await tick(1);
    };
    // The edges the worker's telekinesis system reads, by sim tick, with the watched rock's sleep
    // (entity flag and Rapier body) on that step before telekinesis acts on the edge.
    const edges = [];
    const watch = { id: null };
    const tk = runtime.getSystem('telekinesis');
    const update = tk.update;
    tk.update = function (dt, st) {
      const w = watch.id != null ? st.entities.get(watch.id) : null;
      const asleep = w ? w.physicsSleeping === true && nativeAsleep(runtime, w) : null;
      for (const e of st.input?.telekinesisEdges || []) edges.push({ tick: st.tick, kind: e.kind, pressed: e.pressed, asleep });
      return update.call(this, dt, st);
    };
    await run({ host, main, state, runtime, player, tick, flush, settle, drag, view, simBus, edges, shipped, watch });
  } finally { lane?.close(); host.shutdown(); globalThis.document = oldDoc; globalThis.window = oldWin; }
}

const gateCourtRocks = (state) => state.entityList.filter((e) => e && e.alive !== false && e.pos
  && e.data && e.data.stockpileId === 'gate_court');
const nativeAsleep = (runtime, e) => {
  const rec = runtime.getSystem('physics')?._sg02?.records?.get(e.id);
  return !!(rec && rec.body && typeof rec.body.isSleeping === 'function' && rec.body.isSleeping());
};
const ARROW_WU = 240;
// Round one's waiting Wasps sit among the gate-court rocks: a throw that meets one within the
// frames the speed is read over measures the collision, not the throw.
const CLEAR_RUN_WU = 80;
const clearRun = (state, rock) => !state.entityList.some((e) => e !== rock && e && e.alive !== false && e.pos
  && e.collides !== false
  && e.pos.x - rock.pos.x > 0 && e.pos.x - rock.pos.x < CLEAR_RUN_WU
  && Math.abs(e.pos.z - rock.pos.z) < (e.radius || 0) + (rock.radius || 0) + 6);
// Not covered here: the box AND the arrow landing in the same sim step. src/systems/input.js routes a
// left press to telekinesis only once the sim reports aim, so that press goes to the guns and the
// cast never fires (aim stays open with its box). Owned by the input lane, not this test.

// Wait out the cast's recharge so the next right press opens aim again.
async function recharge({ state, tick, settle }) {
  while (state.simTime < (state.player.telekinesis.readyAt || 0) + 0.1) await tick(30);
  await settle();
}

// Centre the view on the rock, RIGHT-drag a box round it, LEFT-drag an arrow to +x, release.
// expectAsleep: the rock's sleep on the step the left release runs the box query (the throw).
async function boxAndThrow(h, rock, gesture = {}, expectAsleep = null) {
  const { state, tick, settle, drag, view, edges, shipped, watch } = h;
  view.x = rock.pos.x; view.z = rock.pos.z;
  await settle();
  edges.length = 0; shipped.length = 0; watch.id = rock.id;
  const from = { x: rock.pos.x, z: rock.pos.z };
  const pad = Math.max(rock.radius || 0, 10) + 30;
  await drag(2, { x: from.x - pad, z: from.z - pad }, { x: from.x + pad, z: from.z + pad }, gesture);
  const tk = state.player.telekinesis;
  assert.equal(tk.phase, 'aim', 'the right drag opens aim and keeps it open');
  assert.equal(tk.boxes.length, 1, 'one box closed round the rock');
  await drag(0, { x: from.x, z: from.z }, { x: from.x + ARROW_WU, z: from.z }, gesture);
  const at = (kind, pressed) => edges.find((e) => e.kind === kind && e.pressed === pressed)?.tick;
  const ticks = { rightDown: at('right', true), rightUp: at('right', false), leftDown: at('left', true), leftUp: at('left', false) };
  const asleepAt = (kind, pressed) => edges.find((e) => e.kind === kind && e.pressed === pressed)?.asleep;
  const sleep = { boxOpens: asleepAt('right', true), throwQuery: asleepAt('left', false) };
  watch.id = null;
  if (typeof expectAsleep === 'boolean') {
    assert.equal(sleep.boxOpens, expectAsleep, `the rock's sleep on the step the box opens (${JSON.stringify(sleep)})`);
    assert.equal(sleep.throwQuery, expectAsleep, `the rock's sleep on the step the release queries the box (${JSON.stringify(sleep)})`);
  }
  const cast = tk.lastCast;
  assert.ok(cast, `the left release throws (edges ${JSON.stringify(edges)})`);
  assert.ok(cast.ids.includes(rock.id), `the boxed rock ${rock.id} is in the cast (ids ${JSON.stringify(cast.ids)})`);
  assert.deepEqual(cast.dir, { x: 1, z: 0 }, 'the cast runs along the arrow');
  const expected = telekinesisDeltaV(tk.level, cast.boxes, rock);
  for (let i = 0; i < 3; i++) await tick(1);
  const speed = Math.hypot(rock.vel.x, rock.vel.z);
  assert.ok(rock.physicsSleeping !== true, 'the thrown rock is awake');
  assert.ok(rock.vel.x / Math.max(speed, 1e-6) > 0.98, `it flies along the arrow (vel ${rock.vel.x.toFixed(1)}, ${rock.vel.z.toFixed(1)})`);
  assert.ok(speed > expected * 0.85 && speed < expected * 1.15,
    `it leaves at the rulebook throw speed (${speed.toFixed(1)} wu/s, expected ${expected.toFixed(1)})`);
  assert.ok(rock.pos.x - from.x > 15, `it has left its seat (moved ${(rock.pos.x - from.x).toFixed(1)} wu)`);
  const moves = shipped.reduce((n, c) => n + c.types.filter((t) => t === 'mousemove').length, 0);
  return { speed, expected, ticks, sleep, moves, shipped: shipped.map((c) => `${c.steps}:${c.types.join('+')}`) };
}

test('Swarm gate-court rock: a box over a rock asleep 20 s catches it and throws it along the arrow, exactly like an awake one', async (t) => {
  await withSwarmRoom(async (h) => {
    const { state, runtime, tick, settle } = h;
    const t0 = state.simTime;
    while (state.simTime - t0 < 21) await tick(60);
    await settle();
    const rocks = gateCourtRocks(state);
    assert.ok(rocks.length >= 3, `the gate court holds its rocks (${rocks.length})`);
    const asleep = rocks.filter((e) => e.physicsSleeping === true && nativeAsleep(runtime, e));
    assert.ok(asleep.length >= 3, 'after 20 s of sim time the gate-court rocks are asleep in the physics owner');
    let sleepingThrow = null;
    let first = null, second = null;

    await t.test('the sleeping rock is caught and thrown', async (st) => {
      const rock = first = asleep.find((e) => clearRun(state, e));
      assert.ok(rock, 'a sleeping rock has a clear run along the arrow');
      assert.equal(rock.physicsSleeping, true, 'still asleep before the gesture');
      assert.equal(nativeAsleep(runtime, rock), true, 'its Rapier body is asleep');
      sleepingThrow = await boxAndThrow(h, rock, {}, true);
      const { ticks } = sleepingThrow;
      assert.ok(ticks.rightUp - ticks.rightDown >= 3 && ticks.leftUp - ticks.leftDown >= 3,
        `each drag spans several sim steps (${JSON.stringify(ticks)})`);
      assert.ok(sleepingThrow.moves >= 8, `the drags' pointer moves crossed the lane (${sleepingThrow.shipped.join(' | ')})`);
      st.diagnostic(`asleep rock ${rock.id}: ${sleepingThrow.speed.toFixed(1)} wu/s (rulebook ${sleepingThrow.expected.toFixed(1)}), sleep ${JSON.stringify(sleepingThrow.sleep)}`);
    });

    await t.test('control: an awake rock of the same court is thrown the same way', async (st) => {
      await recharge(h);
      const rock = second = asleep.find((e) => e !== first && clearRun(state, e));
      assert.ok(rock, 'a second rock has a clear run along the arrow');
      // A small sideways nudge wakes it; the throw is many times bigger.
      assert.equal(deliverPhysicalImpulse(state, rock, { x: 0, z: rock.mass * 4 }, { kind: 'test_nudge', tag: 'test_nudge' },
        { scaleEnvironment: false }), true, 'the nudge is accepted');
      await tick(2);
      assert.notEqual(rock.physicsSleeping, true, 'the control rock is awake');
      assert.equal(nativeAsleep(runtime, rock), false, 'its Rapier body is awake');
      const awake = await boxAndThrow(h, rock, {}, false);
      st.diagnostic(`awake rock ${rock.id}: ${awake.speed.toFixed(1)} wu/s (rulebook ${awake.expected.toFixed(1)})`);
      if (sleepingThrow) {
        assert.ok(Math.abs(awake.speed - sleepingThrow.speed) < sleepingThrow.expected * 0.1,
          `asleep and awake rocks leave at the same speed (${sleepingThrow.speed.toFixed(1)} vs ${awake.speed.toFixed(1)})`);
      }
    });

    await t.test('the quick gesture (each drag lands inside one sim step, as at the crawl) catches a sleeping rock too', async () => {
      await recharge(h);
      // Thrown rocks fly through the court: take a rock that is asleep now and has not been thrown.
      const rock = gateCourtRocks(state).find((e) => e !== first && e !== second
        && e.physicsSleeping === true && nativeAsleep(runtime, e) && clearRun(state, e));
      assert.ok(rock, 'another gate-court rock is still asleep');
      const { ticks } = await boxAndThrow(h, rock, { moves: 1, oneStep: true }, true);
      assert.ok(ticks.rightDown === ticks.rightUp && ticks.leftDown === ticks.leftUp && ticks.leftDown > ticks.rightUp,
        `the box lands in one step and the arrow in the next (${JSON.stringify(ticks)})`);
    });
  });
});
