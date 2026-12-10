// fh2-engine-sim-31 — Swarm stops stepping systems that only exist for the
// worker-host DOM. Per-system 120-tick no-op proof in SWARM:
//
//   * The nine DOM-guarded HUD rows return at their first line with no
//     document (the worker/Node realm) — no state change, no event — and the
//     worker lane (nodeSafeOnly materialization + its partitions) orders none
//     of them. Their mode scope stays ALWAYS: the browser in-process queue
//     still steps survivalHud/swarmJuiceHud/crucibleFocus in a Swarm run, and
//     the main-lane presentation registry drives all nine on the render side.
//     Rescoping them to ADVENTURE would break that, so no rescope here.
//   * titles / chronicler / voiceArbiter stay ALWAYS: fed Swarm-relevant work
//     (a live combat hold, a kill fact, a voice line) each does real work
//     inside a survival run, so the no-op proof fails and they stay.
//   * plants stays COMBAT_FLIGHT with its landed door lists: the swarm door
//     walks only swarm/all plants (verify-only; the split landed earlier).
//   * The five faction COMBAT_FLIGHT owners stay untouched (SYSTEM_IDLE).
//   * gyreHud is a phantom: no declaration, no update slot at HEAD.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  SYSTEM_CAPABILITIES,
  SYSTEM_IDLE,
  SYSTEM_MODE_DECLARATIONS,
  SIM_MODE,
  PRODUCTION_UPDATE_ORDER,
  getAuthoritativeInitOrder,
  getAuthoritativeUpdateOrder,
  getSystemModeScope,
} from '../src/runtime/authoritativeSystemManifest.js';
import { resolveRuntimeManifest } from '../src/runtime/resolveRuntimeManifest.js';
import { partitionUpdateSystems, updateQueueForThisStep } from '../src/core/catchupPolicy.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { THUNDERCHILD_TITLE_ID } from '../src/data/titles.js';

import { masslineHud } from '../src/ui/masslineHud.js';
import { massSeedHud } from '../src/ui/massSeedHud.js';
import { fieldHud } from '../src/ui/fieldHud.js';
import { pylonHud } from '../src/ui/pylonHud.js';
import { planetHud } from '../src/ui/planetHud.js';
import { miningHud } from '../src/ui/miningHud.js';
import { survivalHud } from '../src/ui/survivalHud.js';
import { swarmJuiceHud } from '../src/ui/swarmJuiceHud.js';
import { crucibleFocus } from '../src/ui/crucibleFocus.js';

import { createTitlesSystem } from '../src/systems/titles.js';
import { createChronicler } from '../src/systems/chronicler.js';
import { voiceArbiter } from '../src/ui/voiceArbiter.js';
import { plantsRuntime } from '../src/systems/plants/plantsRuntime.js';

const DT = 1 / 60;
const TICKS = 120;

const DOM_HUDS = [
  ['masslineHud', masslineHud],
  ['massSeedHud', massSeedHud],
  ['fieldHud', fieldHud],
  ['pylonHud', pylonHud],
  ['planetHud', planetHud],
  ['miningHud', miningHud],
  ['survivalHud', survivalHud],
  ['swarmJuiceHud', swarmJuiceHud],
  ['crucibleFocus', crucibleFocus],
];
const DOM_HUD_IDS = DOM_HUDS.map(([id]) => id);

function swarmRun() {
  return { kind: 'survival', phase: 'active', ruleset: SWARM_RULESET, wave: 3 };
}

function snapshot(state) {
  // The host clock (tick/simTime) advances every tick by construction; owner
  // writes are everything else, so snapshot with the clock stripped.
  return JSON.stringify(state, (key, value) => {
    if (key === 'tick' || key === 'simTime') return undefined;
    return value instanceof Map ? [...value.entries()] : value;
  });
}

// ── (a) DOM-guarded HUD rows: 120-tick no-op in SWARM, out of the worker lane ──

test('every DOM HUD row is domGuarded and keeps its ALWAYS mode scope (not ADVENTURE)', () => {
  for (const id of DOM_HUD_IDS) {
    assert.equal(SYSTEM_CAPABILITIES[id]?.domGuarded, true, `${id} declares domGuarded`);
    const scope = getSystemModeScope(id);
    assert.ok(scope.includes(SIM_MODE.SWARM), `${id} still runs in the browser queue during Swarm`);
    assert.ok(scope.includes(SIM_MODE.FLIGHT), `${id} still runs in Adventure flight`);
  }
});

for (const [id, hud] of DOM_HUDS) {
  test(`${id}: init + 120 SWARM ticks with no document change no state and emit nothing`, () => {
    assert.equal(typeof document, 'undefined', 'proof runs in the worker/Node realm');
    assert.equal(typeof hud.update, 'function', `${id} has an update`);
    const state = {
      mode: 'swarm',
      run: swarmRun(),
      simTime: 10,
      tick: 100,
      playerId: 1,
      entities: new Map([[1, { id: 1, alive: true, pos: { x: 0, z: 0 } }]]),
      ui: {},
      settings: {},
      fields: {},
      massSeed: {},
      planet: null,
    };
    const bus = createBus();
    const emitted = [];
    const emit0 = bus.emit.bind(bus);
    bus.emit = (...args) => { emitted.push(args[0]); return emit0(...args); };
    const before = snapshot(state);
    try {
      // Headless init must not subscribe mirrors that write state (masslineHud's
      // tether:latchDenied denial is the reproduced case) or emit anything.
      hud.init({ state, bus, helpers: {} });
      bus.emit('tether:latchDenied', { reason: 'tooFar', targetId: 9 });
      assert.equal(snapshot(state), before, `${id} init/latchDenied wrote state headless`);
      for (let i = 0; i < TICKS; i++) {
        state.tick += 1;
        state.simTime += DT;
        hud.update(DT, state);
        assert.equal(snapshot(state), before, `${id} wrote state on tick ${i}`);
      }
      assert.deepEqual(
        emitted.filter((name) => name !== 'tether:latchDenied'), [],
        `${id} originated bus events headless: ${emitted.join(', ')}`,
      );
    } finally {
      if (typeof hud.destroy === 'function') hud.destroy();
    }
  });
}

test('the worker lane (nodeSafeOnly) orders none of the DOM HUDs, init or update', () => {
  const init = getAuthoritativeInitOrder('production', { nodeSafeOnly: true });
  const update = getAuthoritativeUpdateOrder('production', { nodeSafeOnly: true });
  const resolved = resolveRuntimeManifest({ profileId: 'production', nodeSafeOnly: true });
  for (const id of DOM_HUD_IDS) {
    assert.equal(init.includes(id), false, `${id} in worker init order`);
    assert.equal(update.includes(id), false, `${id} in worker update order`);
    assert.equal(resolved.authoritativeSystemIds.includes(id), false, `${id} in resolved worker lane`);
    assert.equal(resolved.authoritativeUpdateOrderIds.includes(id), false, `${id} in resolved worker update lane`);
  }
});

test('the SWARM partition built from the worker lane excludes the HUDs and keeps the ALWAYS owners', () => {
  const update = getAuthoritativeUpdateOrder('production', { nodeSafeOnly: true });
  const stubs = update.map((name) => ({ name, update() {} }));
  const partitions = partitionUpdateSystems(stubs, { state: { runtime: { profileId: 'production' } } });
  const swarmAll = partitions.modePartitions[SIM_MODE.SWARM].all.map((s) => s.name);
  for (const id of DOM_HUD_IDS) {
    assert.equal(swarmAll.includes(id), false, `${id} in SWARM worker partition`);
  }
  for (const id of ['titles', 'chronicler', 'voiceArbiter', 'plants']) {
    assert.ok(swarmAll.includes(id), `${id} missing from SWARM worker partition`);
  }
  // The five faction COMBAT_FLIGHT owners stay in Swarm, sleeping via SYSTEM_IDLE.
  for (const id of ['vaelLiens', 'understoryGardens', 'archiveRedaction', 'vergeCourt', 'frontierHomesteads']) {
    assert.ok(getSystemModeScope(id).includes(SIM_MODE.SWARM), `${id} left COMBAT_FLIGHT scope`);
    assert.equal(SYSTEM_IDLE[id], 'hasWork', `${id} lost its SYSTEM_IDLE probe`);
  }
  // And a live SWARM step queue never carries a HUD owner.
  const state = {
    mode: 'swarm', run: swarmRun(), tick: 2, simTime: 0,
    runtime: { profileId: 'production' },
  };
  const queue = updateQueueForThisStep(partitions, state).map((s) => s.name);
  for (const id of DOM_HUD_IDS) assert.equal(queue.includes(id), false, `${id} on a live SWARM queue`);
});

test('gyreHud is a phantom: no declaration and no update slot', () => {
  assert.equal('gyreHud' in SYSTEM_MODE_DECLARATIONS, false, 'gyreHud declares a mode scope');
  assert.equal(PRODUCTION_UPDATE_ORDER.includes('gyreHud'), false, 'gyreHud is in the update order');
});

// ── (c) titles / chronicler / voiceArbiter: fed Swarm work, the no-op proof fails ──

test('titles stays ALWAYS: a live combat hold resolves inside a Swarm run', () => {
  const entity = (id, worldRecordId, overrides = {}) => ({
    id, type: 'ship', alive: true, team: 1, pos: { x: id * 10, z: 0 },
    factionId: 'faction_scn', ...overrides,
    data: { worldRecordId, shipDefId: `ship_${id}`, displayName: `Ship ${id}`, ...(overrides.data || {}) },
  });
  const candidate = entity(1, 'world:swarm-holder', { team: 1, pos: { x: 0, z: 0 } });
  const ally = entity(2, 'world:swarm-screen', { team: 1, pos: { x: 40, z: 0 } });
  const hostiles = [
    entity(10, 'world:swarm-raider-one', { team: 3, pos: { x: 80, z: 0 } }),
    entity(11, 'world:swarm-raider-two', { team: 3, pos: { x: 100, z: 0 } }),
    entity(12, 'world:swarm-raider-three', { team: 3, pos: { x: 120, z: 0 } }),
  ];
  const all = [candidate, ally, ...hostiles];
  const state = {
    story: {}, tick: 0, simTime: 0, playerId: 0, mode: 'flight', run: swarmRun(),
    entities: new Map(all.map((e) => [e.id, e])), entityList: all,
  };
  const bus = createBus();
  const resolved = [];
  bus.on('title:holdResolved', (p) => resolved.push(p));
  const system = createTitlesSystem();
  system.init({ state, bus, helpers: {} });

  const timeline = [100, 600, 1100, 1600, 1900, 2400, 2900, 3400, 3700];
  const killAt = new Map([[100, 0], [1900, 1], [3700, 2]]);
  for (const tick of timeline) {
    state.tick = tick;
    state.simTime = tick * DT;
    const victim = hostiles[tick === 100 ? 0 : tick <= 1900 ? 1 : 2];
    bus.emit('combat:damage', { attackerId: candidate.id, targetId: victim.id, applied: 12 });
    if (killAt.has(tick)) {
      victim.alive = false;
      bus.emit('entity:killed', { id: victim.id, killerId: candidate.id });
    }
  }
  for (let i = 0; i < TICKS; i++) {
    state.tick += 1;
    state.simTime += DT;
    system.update(DT, state);
  }
  assert.ok(resolved.length >= 1, 'titles resolved no combat hold inside a Swarm run');
  assert.equal(state.story.titles.byId[THUNDERCHILD_TITLE_ID]?.holderKey, 'world:swarm-holder');
  assert.ok(getSystemModeScope('titles').includes(SIM_MODE.SWARM), 'titles left ALWAYS scope');
});

test('chronicler stays ALWAYS: a kill fact ingests inside a Swarm run', () => {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.run = swarmRun();
  state.tick = 0;
  state.simTime = 0;
  const bus = createBus();
  const chr = createChronicler();
  chr.init({ state, bus });
  const tick = (n) => {
    for (let i = 0; i < n; i++) {
      state.tick += 1;
      state.simTime += DT;
      chr.update(DT, state);
    }
  };
  tick(1);
  bus.emit('entity:killed', { victimId: 4242, killerId: state.playerId, victimName: 'Swarm Hull' });
  tick(TICKS);
  assert.ok(chr.diagnostics().stories >= 1, 'chronicler ingested nothing inside a Swarm run');
  assert.ok(getSystemModeScope('chronicler').includes(SIM_MODE.SWARM), 'chronicler left ALWAYS scope');
  if (typeof chr.destroy === 'function') chr.destroy();
});

test('voiceArbiter stays ALWAYS: a voice line surfaces inside a Swarm run', () => {
  const bus = createBus();
  const surfaces = [];
  bus.on('voice:surface', (p) => surfaces.push(p));
  const state = {
    simTime: 0, mode: 'flight', run: swarmRun(),
    onboarding: { active: false, finished: true },
  };
  const helpers = {};
  voiceArbiter.init({ bus, state, helpers });
  if (typeof voiceArbiter.newGame === 'function') voiceArbiter.newGame();
  helpers.voice.say({ channel: 'bark', text: 'Swarm bark proof', ttl: 5, id: 'swarm:proof' });
  for (let i = 0; i < TICKS; i++) {
    state.simTime += DT;
    voiceArbiter.update(DT, state);
  }
  assert.ok(surfaces.some((p) => p.text === 'Swarm bark proof'),
    'voiceArbiter surfaced nothing inside a Swarm run');
  assert.ok(getSystemModeScope('voiceArbiter').includes(SIM_MODE.SWARM), 'voiceArbiter left ALWAYS scope');
});

// ── (b) plants verify-only: the landed door split walks swarm plants in Swarm ──

test('plants (verify-only): the swarm door list holds only swarm/all plants and steps 120 ticks', () => {
  const bus = createBus();
  const helperCalls = [];
  const helpers = new Proxy({}, {
    get: (_t, key) => {
      helperCalls.push(String(key));
      return key === 'spawnEntity' ? null : undefined;
    },
  });
  const state = {
    mode: 'flight', tick: 1, simTime: 1, playerId: 1, run: swarmRun(),
    world: { currentSectorId: 'sector_helios_prime' },
    entities: new Map(), entityList: [],
  };
  const rt = Object.create(plantsRuntime);
  rt.init({ state, bus, helpers });
  try {
    const { flight, swarm } = rt._plantsByDoor;
    assert.ok(swarm.length > 0, 'no plants declared for the swarm door');
    assert.ok(swarm.length < flight.length, 'swarm door is not a trim of the flight door');
    for (const plant of swarm) {
      assert.ok(Array.isArray(plant.modes) && plant.modes.includes('swarm'),
        `flight-only plant on the swarm door: ${plant.name}`);
    }
    const swarmSet = new Set(swarm);
    assert.ok(flight.some((p) => !swarmSet.has(p)), 'no Adventure-only plant was dropped from Swarm');
    assert.ok(getSystemModeScope('plants').includes(SIM_MODE.SWARM), 'plants left COMBAT_FLIGHT scope');
    for (let i = 0; i < TICKS; i++) {
      state.tick += 1;
      state.simTime += DT;
      rt.update(DT, state);
    }
  } finally {
    if (typeof rt.destroy === 'function') rt.destroy();
  }
});
