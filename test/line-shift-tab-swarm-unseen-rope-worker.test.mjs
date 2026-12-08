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
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { laneCommandSink, uninstallSimCommandSink, installSimCommandSink } from '../src/core/simLaneCommands.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { applyFeatureConfigToMaps, restoreFeatureMaps, snapshotFeatureMaps } from '../src/data/featureFlags.js';
import { SURVIVAL_ARENA_INTRO_TICKS, SURVIVAL_WAVE_INTRO_TICKS } from '../src/systems/survivalRun.js';
import { createUiInput } from '../src/ui/input.js';
import { isAttachable, buildAcquisitionSnapshot } from '../src/systems/tetherGameplay.js';
import { collectJournalPresentationEntities } from '../src/world/presentationSources.js';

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
    const init = posts.shift(), leanH = createLeanWorkerHarness({ init, host: host.host }); stepHook.fn = leanH.onStep;
    const ready = await asWorker(() => host.init({ ...init, scenarioContract: contract }));
    receive(structuredClone({ kind: 'ready', seq: init.seq, ...ready, leanTransport: leanH.ready })); await lane.readyPromise;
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
      const prev = snapshotFeatureMaps();
      applyFeatureConfigToMaps(runtime.config && runtime.config.features);
      try { assert.equal(await runtime.getSystem('physics').prepareBackend(state, { reset: true }), true, 'Rapier is the physics owner'); }
      finally { restoreFeatureMaps(prev); }
    });
    let seq = 0;
    const shipped = [];
    const tick = async (steps) => {
      const reply = await asWorker(() => host.tick({ kind: 'tick', tick: ++seq, steps, commands: [], generation: 0 }));
      reply.commandSequence = 0; leanH.publish(reply, { deliver: receive }); await pumpLane(lane);
    };
    // Page events go out as clock commands. `steps` is how many sim steps each one carries: 1 is
    // a paced drag (aim crawls at 0.03x, one step per presented frame here), 0 queues the commands
    // for the next step, the way several frames of a quick drag land between two slow steps.
    // Clock acks need no reply. The lane's short batching timers get a moment to fire first.
    const flush = async (cap = 12, steps = 1) => {
      await new Promise((resolve) => setTimeout(resolve, 60));
      for (let i = 0; i < cap; i++) {
        const msg = posts.shift(); if (!msg) break;
        if (msg.kind === 'clockCommand') {
          const commands = Array.isArray(msg.commands) ? [...msg.commands] : [];
          shipped.push({ steps, types: commands.map((c) => c.p?.d?.type).filter(Boolean) });
          const reply = await asWorker(() => host.tick({ ...msg, commands, kind: 'tick', tick: ++seq, steps }));
          reply.commandSequence = Number.isSafeInteger(msg.commandSequence) ? msg.commandSequence : 0; leanH.publish(reply, { deliver: receive }); await pumpLane(lane);
        }
        if (posts.length === 0 && i < cap - 1) await new Promise((resolve) => setTimeout(resolve, 60));
      }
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
    await run({ lane, bus, host, main, state, runtime, player, tick, flush, settle, drag, view, simBus, edges, shipped, watch });
  } finally { lane?.close(); host.shutdown(); globalThis.document = oldDoc; globalThis.window = oldWin; }
}


const gateCourtRocks = (state) => state.entityList.filter((e) => e && e.alive !== false && e.pos
  && e.data && e.data.stockpileId === 'gate_court');
const nativeAsleep = (runtime, e) => {
  const rec = runtime.getSystem('physics')?._sg02?.records?.get(e.id);
  return !!(rec && rec.body && typeof rec.body.isSleeping === 'function' && rec.body.isSleeping());
};

// Shift-Tab a body, park a Wasp under the cursor, press F with no pointer motion. Returns what the Line did.
async function shiftTabThenF(h, pickBody, { nTabs = 8 } = {}) {
  const { state, main, bus, runtime, tick, flush, simBus, player } = h;
  const body = pickBody();
  assert.ok(body, 'a body to select');
  const doc = globalThis.document, win = globalThis.window;
  const manager = { isOpen: () => false, pushScreen() {}, popScreen() {}, top: () => null, getActiveScreenDef: () => null };
  const input = createUiInput({ state: main, bus, registry: { get: () => null } }, manager);
  try {
    const key = (type, code, shift = false) => {
      const ev = { key: code, code, target: doc.body, shiftKey: shift, ctrlKey: false, altKey: false, metaKey: false, repeat: false, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} };
      doc.dispatch(type, ev); win.dispatch(type, ev);
    };
    const away = Math.hypot(body.pos.x - player.pos.x, body.pos.z - player.pos.z) || 1;
    const foe = runtime.spawn({ type: 'ship', team: 1, hull: 100, hullMax: 100, mass: 10, radius: 5,
      pos: { x: player.pos.x - (body.pos.x - player.pos.x) / away * 70, z: player.pos.z - (body.pos.z - player.pos.z) / away * 70 },
      data: { defId: 'ship_wasp', enemyId: 'wasp', fittings: [], intent: {}, ai: { hostileTeams: [0] } } });
    let cur = { x: body.pos.x, z: body.pos.z };
    const pin = () => { const wi = state.input || (state.input = {}); wi.aimWorld = { x: cur.x, z: cur.z, active: true }; wi.aimIntentActive = true; };
    const at = (x, z) => ({ clientX: (x / 500 + 1) * 640, clientY: (1 + z / 300) * 400 });
    win.dispatch('mousemove', { type: 'mousemove', ...at(Math.max(-499, Math.min(499, cur.x)), Math.max(-299, Math.min(299, cur.z))), target: doc.body, movementX: 0, movementY: 0 });
    pin(); await flush(12, 1);
    for (let n = 0; n < nTabs && state.player.targetId !== body.id; n++) { pin(); key('keydown', 'Tab', true); key('keyup', 'Tab', true); await flush(12, 1); pin(); await tick(2); }
    assert.equal(state.player.targetId, body.id, 'Shift-Tab selected the body');
    assert.equal(state.player.targetKind, 'object');
    const evs = [];
    for (const n of ['tether:latched', 'tether:latchDenied', 'tether:released']) simBus.on(n, (p) => evs.push(n + ':' + JSON.stringify(p).slice(0, 300)));
    cur = { x: foe.pos.x, z: foe.pos.z }; pin();
    key('keydown', 'KeyF'); await flush(12, 1);
    for (let i = 0; i < 40; i++) { pin(); await tick(2); }
    const tether = state.player.tether;
    const out = { body, foe, tether, evs, selectedAfter: state.player.targetId, release: async () => { key('keyup', 'KeyF'); await flush(12, 1); } };
    return out;
  } finally { input.dispose(); }
}

test('Swarm: Shift-Tab a sleeping gate-court rock, a Wasp under the cursor, F with no pointer motion ropes the selected rock', async () => {
  await withSwarmRoom(async (h) => {
    const { state, runtime, tick, settle, player } = h;
    const t0 = state.simTime;
    while (state.simTime - t0 < 21) await tick(60);
    await settle();
    const r = await shiftTabThenF(h, () => gateCourtRocks(state).filter((e) => e.physicsSleeping === true && nativeAsleep(runtime, e))
      .sort((a, b) => Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) - Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z))[0]);
    assert.ok(r.tether && r.tether.active, 'F latched something; ' + r.evs.join(' | '));
    assert.equal(r.tether.targetId, r.body.id, `F roped the selected rock ${r.body.id}, not ${r.tether.targetId}; events ${r.evs.join(' | ')}`);
    assert.equal(state.player.targetId, r.body.id, 'the selection survived the press');
    await r.release();
  });
});

// Shift-Tab reads the whole scanner range (5200 wu); the Line reaches ~390. A selection the rope cannot
// reach used to fall through to the nearest other body (cloud playtest 12-07: F roped 215, rock 363 stayed
// asleep). The selection decides: the press is refused and says why, and the selection stays.
test('Swarm: Shift-Tab a rock out of rope reach, F refuses and ropes nothing else', async () => {
  await withSwarmRoom(async (h) => {
    const { state, runtime, tick, settle, player } = h;
    const t0 = state.simTime;
    while (state.simTime - t0 < 21) await tick(60);
    await settle();
    const far = runtime.spawn({ type: 'asteroid', team: 0, hull: 80, hullMax: 80, mass: 40, radius: 22,
      pos: { x: player.pos.x - 495, z: player.pos.z + 10 }, data: {} });
    await tick(2); await settle();
    const dist = Math.hypot(far.pos.x - player.pos.x, far.pos.z - player.pos.z);
    const r = await shiftTabThenF(h, () => far);
    assert.ok(!(r.tether && r.tether.active), `F ropes nothing when the selected rock ${far.id} (${dist.toFixed(0)} wu) is out of reach; got ${r.tether && r.tether.targetId} (${state.entities.get(r.tether && r.tether.targetId)?.type}); ${r.evs.join(' | ')}`);
    assert.ok(r.evs.some((e) => e.includes('latchDenied') && e.includes('out-of-range')), 'the refusal says out-of-range: ' + r.evs.join(' | '));
    assert.equal(state.player.targetId, far.id, 'the selection survives the refused press');
    await r.release();
  });
});

// Failure 2 (cloud 12-07): a selected awake wreck read as unselected at F keydown with no pointer motion.
// Trap every write that nulls the selection, run the wreck awake and drifting for 30 s of game time with a
// hostile alive, and name any writer that is not the body dying, Backspace, a new pick or the leash.
test('Swarm: a Shift-Tab wreck drifting awake keeps its selection with no pointer motion', async () => {
  await withSwarmRoom(async (h) => {
    const { state, runtime, tick, settle, player, flush, main, bus } = h;
    const wreck = runtime.spawn({ type: 'wreck', team: 0, hull: 50, hullMax: 50, mass: 12, radius: 14,
      pos: { x: player.pos.x + 150, z: player.pos.z + 40 }, vel: { x: 4, z: -3 }, data: { salvage: { scrap: 5 } } });
    assert.ok(wreck && wreck.id != null, 'wreck spawned');
    await tick(2); await settle();
    const doc = globalThis.document, win = globalThis.window;
    const manager = { isOpen: () => false, pushScreen() {}, popScreen() {}, top: () => null, getActiveScreenDef: () => null };
    const input = createUiInput({ state: main, bus, registry: { get: () => null } }, manager);
    const clears = [];
    let held = null;
    try {
      const pl = state.player;
      Object.defineProperty(pl, 'targetId', { configurable: true, enumerable: true,
        get() { return held; },
        set(v) { if (v == null && held != null) clears.push({ tick: state.tick, sel: held, alive: state.entities.get(held)?.alive, stack: new Error().stack.split('\n').slice(2, 6).join(' <- ') }); held = v; } });
      const key = (type, code, shift = false) => {
        const ev = { key: code, code, target: doc.body, shiftKey: shift, ctrlKey: false, altKey: false, metaKey: false, repeat: false, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} };
        doc.dispatch(type, ev); win.dispatch(type, ev);
      };
      const pin = () => { const wi = state.input || (state.input = {}); wi.aimWorld = { x: wreck.pos.x, z: wreck.pos.z, active: true }; wi.aimIntentActive = true; };
      win.dispatch('mousemove', { type: 'mousemove', clientX: ((wreck.pos.x - player.pos.x) / 500 + 1) * 640, clientY: (1 + (wreck.pos.z - player.pos.z) / 300) * 400, target: doc.body, movementX: 0, movementY: 0 });
      pin(); await flush(12, 1);
      for (let n = 0; n < 8 && state.player.targetId !== wreck.id; n++) { pin(); key('keydown', 'Tab', true); key('keyup', 'Tab', true); await flush(12, 1); pin(); await tick(2); }
      assert.equal(state.player.targetId, wreck.id, 'Shift-Tab selected the wreck');
      clears.length = 0;
      for (let i = 0; i < 30; i++) { pin(); await tick(60); if (state.player.targetId !== wreck.id) break; }
      const gone = state.entities.get(wreck.id);
      assert.equal(state.player.targetId, wreck.id, `the wreck selection held for 30 s; writers that nulled it: ${JSON.stringify(clears)}; wreck alive=${gone?.alive} awake=${gone?.physicsSleeping !== true}`);
    } finally { delete state.player.targetId; input.dispose(); }
  });
});

// The rope's REAL candidate list (buildAcquisitionSnapshot's byId: every body it ranks or denies) against the
// mirror's real collector (the bodies the journal ships to the main thread). Anything the rope can name that
// the mirror leaves out is a body the pilot cannot see.
test('every body the Line may rope is a body the main thread mirrors', async () => {
  await withSwarmRoom(async (h) => {
    const { state, player, tick, settle, runtime } = h;
    const t0 = state.simTime;
    while (state.simTime - t0 < 3) await tick(60);
    await settle();
    const near = (dx, dz) => ({ x: player.pos.x + dx, z: player.pos.z + dz });
    const wreck = runtime.spawn({ type: 'wreck', team: 0, hull: 40, hullMax: 40, mass: 10, radius: 12, pos: near(120, 10), data: { salvage: { scrap: 3 } } });
    const pickup = runtime.spawn({ type: 'pickup', team: 0, hull: 1, hullMax: 1, mass: 2, radius: 6, pos: near(100, -60), data: { kind: 'scrap', amount: 2 } });
    const foe = runtime.spawn({ type: 'ship', team: 1, hull: 100, hullMax: 100, mass: 10, radius: 5, pos: near(-110, 20),
      data: { defId: 'ship_wasp', enemyId: 'wasp', fittings: [], intent: {}, ai: { hostileTeams: [0] } } });
    // Mesh-less solids around the ship: a hall wall and a hall machine, drawn as an instanced hall with no body of their own.
    const wall = runtime.spawn({ type: 'station', team: 0, hull: 999, hullMax: 999, mass: 5000, radius: 40, pos: near(0, 150), _noMesh: true,
      data: { roomOwner: 'survival-arena', foundryHallPiece: 'obstacle' } });
    const machine = runtime.spawn({ type: 'asteroid', team: 0, hull: 99, hullMax: 99, mass: 50, radius: 20, pos: near(-60, -140), _noMesh: true,
      data: { roomOwner: 'survival-arena', foundryHallPiece: 'machine', masslineTetherable: true } });
    await tick(2); await settle();
    const host = runtime.getSystem('tetherGameplay');
    const intent = { turn: 0, moveX: 0, moveZ: 0, dir: null, reversed: false };
    const snap = buildAcquisitionSnapshot(host, player, { maxLength: 390 }, state, intent);
    const shipped = new Set(collectJournalPresentationEntities(state, []).map((e) => e.id));
    const named = [...snap.byId.values()];
    assert.ok(named.length >= 3, 'the rope names several bodies here: ' + named.length);
    const unseen = named.filter((e) => !shipped.has(e.id) && !(e._noMesh === true && e.data?.industrialDisasterSiteId != null));
    assert.deepEqual(unseen.map((e) => `${e.id}:${e.type}:${e.data && e.data.foundryHallPiece}`), [], 'every body the rope names is shipped to the main thread');
    assert.ok(!snap.byId.has(wall.id) && !snap.byId.has(machine.id), 'mesh-less hall solids are not rope candidates');
    for (const [label, body] of [['wreck', wreck], ['pickup', pickup], ['hostile', foe]]) {
      assert.ok(snap.byId.has(body.id), `a ${label} stays a rope candidate`);
    }
    const rock = gateCourtRocks(state).find((e) => Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) < 300);
    assert.ok(rock && snap.byId.has(rock.id) && shipped.has(rock.id), 'a field rock in reach stays a rope candidate and is shipped');
    // The wire-shipped industrial-disaster body is the one mesh-less body that stays ropeable.
    const site = { id: 99998, type: 'payload', alive: true, pos: { x: 10, z: 10 }, radius: 10, _noMesh: true, data: { industrialDisasterSiteId: 'x', masslineTetherable: true, worldSiteTargetable: true } };
    assert.equal(isAttachable(site, player.id, state), true, 'an industrial-disaster body its own packet draws stays ropeable');
    assert.equal(isAttachable({ ...site, data: { worldSiteTargetable: true, masslineTetherable: true } }, player.id, state), false, 'a mesh-less body no adapter draws is not ropeable, worldSiteTargetable or not');
  });
});
