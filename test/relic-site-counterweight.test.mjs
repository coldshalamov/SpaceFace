// The Counterweight site (relic 3): tow a heavy body onto TARE's plate on
// Dione Lane and the relic rises out of the pit; touching it earns
// relic_counterweight through the live pickup (tare tick ->
// tickRelicBody -> grantRelic), and the earned relic makes telekinesis
// throw heavy hulls at full speed, bosses excepted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TARE } from '../src/data/tare.js';
import { WORLD_ONE_OFFS } from '../src/data/worldOneOffs.js';
import { hasRelic } from '../src/data/relics.js';
import { telekinesisBox, telekinesisDeltaV } from '../src/data/telekinesis.js';
import { createTare } from '../src/systems/tare.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { createBus } from '../src/core/eventBus.js';

function fixture() {
  const bus = createBus();
  const popups = [];
  const fitted = [];
  bus.on('comms:popup', (p) => popups.push(p));
  bus.on('relic:fitted', (p) => fitted.push(p));
  const player = { id: 7, alive: true, isPlayer: true, pos: { x: 900, z: 200 }, vel: { x: 0, z: 0 }, radius: 12 };
  const state = {
    run: { kind: 'adventure' },
    world: { currentSectorId: 'sector_dione_lane' },
    story: { flags: {} },
    simTime: 100,
    playerId: player.id,
    player,
    entityList: [player],
    entities: new Map([[player.id, player]]),
  };
  const helpers = {
    spawnEntity(spec) { const e = { id: 900 + state.entityList.length, alive: true, ...spec }; state.entityList.push(e); state.entities.set(e.id, e); return e; },
    removeEntity(id) { const e = state.entities.get(id); if (e) e.alive = false; },
    sectorCookProviders: [],
  };
  const sys = createTare();
  sys.init({ state, bus, helpers });
  return { state, bus, helpers, popups, fitted, sys, player };
}

const relicOf = (state) => state.entityList.find((e) => e.alive && e.data?.relicId === 'relic_counterweight');
const says = (popups, id) => popups.filter((p) => p.id === id);
const heavyOnPlate = () => ({
  id: 60, alive: true, type: 'wreck', pos: { x: TARE.post.x + 20, z: TARE.post.z }, vel: { x: 0, z: 0 },
  mass: 300, data: { oneOffId: 'oneoff_dione_scale_barge' },
});

test('a Dione sync spawns the relic resting in the pit, registers the pit box, and never doubles', () => {
  const { state, bus } = fixture();
  const relic = relicOf(state);
  assert.ok(relic, 'the sync spawns the counterweight body');
  assert.deepEqual(relic.pos, { x: TARE.post.x, y: -140, z: TARE.post.z });
  const boxes = (state.depthBoxes || []).filter((b) => b.id === 'dione_scale_pit');
  assert.equal(boxes.length, 1, 'the pit box is registered once');
  assert.equal(boxes[0].floorY, -180);
  assert.equal(boxes[0].ceilingY, 0);
  bus.emit('save:loaded', {});
  assert.equal(state.entityList.filter((e) => e.alive && e.data?.relicId === 'relic_counterweight').length, 1,
    'a second sync spawns no new relic');
  assert.equal((state.depthBoxes || []).filter((b) => b.id === 'dione_scale_pit').length, 1,
    'a second sync does not re-register the box');

  const barge = WORLD_ONE_OFFS.find((o) => o.id === 'oneoff_dione_scale_barge');
  assert.ok(barge, 'the dead scale barge is a world one-off');
  assert.equal(barge.physicalBody.mass, 300);
  assert.equal(barge.sectorId, 'sector_dione_lane');
});

test('no heavy body on the plate: the relic stays held in the pit', () => {
  const { state, sys } = fixture();
  sys.update(0.5, state);
  assert.equal(state.story.flags[TARE.counterweightFlag], undefined);
  assert.equal(consumePhysicsCommand(relicOf(state)), null, 'nothing queues an impulse');
});

test('earning it through the live pickup makes heavy hulls throw at full speed', () => {
  const { state, sys, popups, fitted, player } = fixture();
  const boxes = [telekinesisBox({ x: -80, z: -80 }, { x: 80, z: 80 })];
  const cruiser = { type: 'ship', mass: 3000 };
  const light = { type: 'ship', mass: 1 };
  const fullSpeed = telekinesisDeltaV(1, boxes, light, false);
  // Before earning: the cruiser crawls at its mass coupling.
  assert.ok(telekinesisDeltaV(1, boxes, cruiser, hasRelic(state, 'relic_counterweight')) < fullSpeed);

  state.entityList.push(heavyOnPlate());
  sys.update(0.5, state);
  assert.equal(state.story.flags[TARE.counterweightFlag], true, 'the settled barge lifts it');
  assert.equal(says(popups, 'tare_counterweight').length, 1);
  assert.equal(says(popups, 'tare_counterweight')[0].text, 'COUNTERWEIGHT RELEASED.');
  const command = consumePhysicsCommand(relicOf(state));
  assert.ok(command && command.impulses.length === 1, 'the relic gets its rising impulse');
  assert.ok(command.impulses[0].y > 0, 'the impulse points up out of the pit');
  assert.equal(relicOf(state).data.weighedMass, undefined, 'the census does not weigh the relic itself');
  sys.update(0.5, state);
  assert.equal(says(popups, 'tare_counterweight').length, 1, 'the release line says once');

  const relic = relicOf(state);
  player.pos = { x: relic.pos.x + 10, y: relic.pos.y, z: relic.pos.z };
  sys.update(0.5, state);
  assert.equal(hasRelic(state, 'relic_counterweight'), true, 'the touch grants the relic');
  assert.equal(relic.alive, false, 'the taken body is removed');
  assert.equal(fitted.length, 1, 'relic:fitted fires exactly once');
  assert.equal(fitted[0].relicId, 'relic_counterweight');
  assert.equal(fitted[0].via, 'touch');
  assert.equal(says(popups, 'tare_core_read').length, 1);
  assert.match(says(popups, 'tare_core_read')[0].text, /CORE MASS: NOT OF THIS LANE/);

  // The live telekinesis read (hasRelic, as in src/systems/telekinesis.js):
  // the cruiser now leaves at full speed; a boss keeps its coupling.
  const weightless = hasRelic(state, 'relic_counterweight');
  assert.equal(telekinesisDeltaV(1, boxes, cruiser, weightless), fullSpeed);
  const boss = { type: 'ship', mass: 3000, data: { boss: 'iron_maw' } };
  assert.equal(telekinesisDeltaV(1, boxes, boss, weightless), telekinesisDeltaV(1, boxes, boss, false));
  const encounterBoss = { type: 'ship', mass: 3000, data: { encounterBoss: true } };
  assert.equal(telekinesisDeltaV(1, boxes, encounterBoss, weightless), telekinesisDeltaV(1, boxes, encounterBoss, false),
    'an encounter boss keeps its mass coupling under the earned relic');
  const warrantLead = { type: 'ship', mass: 48, data: { warrantHunterId: 'wh_x', ai: { encounterRole: 'boss' } } };
  assert.equal(telekinesisDeltaV(1, boxes, warrantLead, weightless), telekinesisDeltaV(1, boxes, warrantLead, false),
    'a warrant-hunter lead keeps its mass coupling under the earned relic');
  const towjawBoss = { type: 'ship', mass: 420, data: { towjaw: { role: 'boss' } } };
  assert.equal(telekinesisDeltaV(1, boxes, towjawBoss, weightless), telekinesisDeltaV(1, boxes, towjawBoss, false),
    'the Towjaw boss hull keeps its mass coupling under the earned relic');

  sys.update(0.5, state);
  assert.equal(fitted.length, 1, 'an owned relic never refires');
});

test('the site works with TARE dead: the lift and the grant, but no robot lines', () => {
  const { state, sys, popups, player } = fixture();
  const robot = state.entityList.find((e) => e.data?.tare === true);
  robot.alive = false;
  state.story.flags[TARE.goneFlag] = true;
  state.entityList.push(heavyOnPlate());
  sys.update(0.5, state);
  assert.equal(state.story.flags[TARE.counterweightFlag], true);
  assert.equal(says(popups, 'tare_counterweight').length, 0);
  const relic = relicOf(state);
  player.pos = { x: relic.pos.x + 10, y: relic.pos.y, z: relic.pos.z };
  sys.update(0.5, state);
  assert.equal(hasRelic(state, 'relic_counterweight'), true);
  assert.equal(says(popups, 'tare_core_read').length, 0);
});
