import test from 'node:test';
import assert from 'node:assert/strict';
import scenarioContract from '../src/data/scenarios/47a.scenario.json' with { type: 'json' };
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { PASSAGE_BY_SECTOR, passagePoint, passageTrapKey, passageTrapSpent } from '../src/data/flightPassages.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTORS } from '../src/data/sectors.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { admitReceipt } from '../src/ui/hudAttention.js';
import { materializePassage } from '../src/world/flightPassageLayout.js';

test('the regular Adventure worker delivers a drum hit, the fight receipt and the spent light to the page', async t => {
  const page = createGameState(47), bus = createBus();
  let init, receive, lean;
  const service = createSimHost({ onStep: state => lean.onStep(state) });
  const lane = createSimLaneRuntime({
    state: page, bus, registry: {}, helpers: {}, flags: { lane: 'worker', sab: false, warnings: [] },
    channelFactory: () => ({
      onMessage(fn) { receive = fn; },
      post(m) { if (m.kind === 'init') init = m; },
      terminate() {},
    }),
  });
  t.after(() => { lane.close(); service.shutdown(); });
  lean = createLeanWorkerHarness({ init, host: service.host });
  const ready = await service.init({ ...init, profile: 'production', scenarioContract });
  receive(structuredClone({ kind: 'ready', seq: init.seq, ...ready, leanTransport: lean.ready }));
  await lane.readyPromise;
  const { state, runtime } = service.host;
  state.mode = page.mode = 'flight';
  Object.assign(state.settings.gameplay, { physicsBackend: 'rapier-dynamic', controlScheme: 'pilot' });
  const site = PASSAGE_BY_SECTOR.sector_nyx_march;
  const at = (x, z) => sectorLocalToGlobalForSector(passagePoint(site, x, z), site.sectorId);
  state.world.currentSectorId = site.sectorId;
  const pilot = runtime.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, team: 0, player: state.player, factionId: 'faction_free', pos: at(-313, -65),
    rot: site.rot, fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules.slice()),
  }));
  state.playerId = pilot.id;
  const spec = makeEnemySpawnSpec('corsair_raider', 10, at(-219, -150), { startedTick: state.tick, noFireResponseWindowS: 3 });
  Object.assign(spec.data.ai, { sectorId: site.sectorId, forcePlayerTarget: true, hostileTeams: [pilot.team] });
  spec.data.combat.targetId = pilot.id;
  const foe = runtime.spawn(spec);
  const owner = runtime.getSystem('world');
  const active = state.world.activeSector = owner._emptySectorBag();
  materializePassage(owner, SECTORS.find(s => s.id === site.sectorId), active);
  assert.ok(await runtime.getSystem('physics').prepareBackend(state, { reset: true }));

  let tick = 0, seq = 0;
  async function step(...events) {
    const commands = events.map(d => ({ t: 'dom', seq: ++seq, p: { d } }));
    const reply = await service.tick({ kind: 'tick', tick: ++tick, commands, generation: 0, steps: 1 });
    reply.commandSequence = seq;
    lean.publish(reply, { deliver: receive });
    pumpLane(lane);
  }
  const key = passageTrapKey(site, 2), point = { clientX: 685, clientY: 360, overFlightCanvas: true };
  const cursorWorld = { ...at(-217, -100), active: true };
  const lights = [], receipts = [];
  bus.on('presentation:vfxCue', p => { if (p.id === 'passage.blackglass') lights.push(p); });
  bus.on('toast', e => { if (admitReceipt({ ...e, state: page, combat: true }).admit) receipts.push(e.text); });
  await step();
  assert.equal(state.scenario.active.id, scenarioContract.id);
  assert.equal(passageTrapSpent(page, key), false);
  const shield = foe.shield;
  await step({ type: 'pointermove', ...point }, { type: 'cursorProjection', ...cursorWorld },
    { type: 'mousedown', ...point, button: 0, cursorWorld });
  await step({ type: 'mouseup', ...point, button: 0, cursorWorld });
  // Story flags travel on a slower cadence than immediate presentation events.
  for (let i = 0; i < 45 && !passageTrapSpent(page, key); i++) await step();
  assert.equal(shield - foe.shield, 120);
  assert.equal(lights.length, 1);
  assert.equal(lights[0].targetId, foe.id);
  assert.ok(receipts.includes('Shields drained'));
  assert.ok(passageTrapSpent(page, key));
  assert.equal(page.story.flags[key], state.story.flags[key]);
});
