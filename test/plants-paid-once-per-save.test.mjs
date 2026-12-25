// The heavy tail and the snagged tender pay once per save, and the Honest Scale reads once per game:
// the receipt travels with the save, so Continue cannot pay again and an earlier save still can.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pl40TailInRock, PL40_TUNING } from '../src/systems/plants/pl40TailInRock.js';
import { pl75SnaggedTender, PL75_TUNING } from '../src/systems/plants/pl75SnaggedTender.js';
import { pl97HonestScale, PL97_READ_EVENT, PL97_TUNING } from '../src/systems/plants/pl97HonestScale.js';
import { bindPlants } from '../src/runtime/plantRuntime.js';
import { plantLogBus } from './helpers/eventBuses.mjs';

// A fresh plant over a fresh world, as after a restart: only `story` comes from the save.
function boot(plant, sectorId, at, story) {
  const state = {
    simTime: 0, mode: 'flight', playerId: 1, player: {}, run: null, story,
    world: { currentSectorId: sectorId }, entities: new Map(), entityList: [],
    combat: { attachments: { byId: {} } },
  };
  let nextId = 100;
  const add = (spec) => {
    const e = { data: {}, ...spec, alive: true, pos: { ...spec.pos }, vel: { x: 0, z: 0, ...spec.vel } };
    state.entities.set(e.id, e);
    state.entityList.push(e);
    return e;
  };
  const player = add({ id: 1, type: 'ship', pos: at });
  const bus = plantLogBus();
  const inst = Object.create(plant);
  const hub = bindPlants({ 1: inst });
  hub.init({ state, bus, helpers: { spawnEntity: (spec) => add({ ...spec, id: nextId++ }) } });
  return { state, bus, hub, player, tick: () => inst.update(1 / 60, state) };
}

const grants = (h) => h.bus.find('economy:grantCredits').length;
const saved = (story) => JSON.parse(JSON.stringify(story));

function freeTail(h) {
  h.tick();
  const tail = h.state.entityList.find((e) => e.data.pl40Tail);
  if (!tail) return;
  h.bus.emit('tether:releaseRated', { targetId: tail.id, sourceId: 1 });
  tail.pos.x = PL40_TUNING.anchor.x + PL40_TUNING.freeSeparationWu + 40;
  h.tick();
}

function freeTender(h) {
  h.tick();
  const tender = h.state.entityList.find((e) => e.data.pl75Tender);
  if (!tender) return;
  tender.pos.x = PL75_TUNING.anchor.x + PL75_TUNING.freeSeparationWu + 5;
  h.tick();
}

for (const [name, plant, sectorId, anchor, free] of [
  ['PL-40 heavy tail', pl40TailInRock, 'sector_pallas_drift', PL40_TUNING.anchor, freeTail],
  ['PL-75 snagged tender', pl75SnaggedTender, 'sector_charon_expanse', PL75_TUNING.anchor, freeTender],
]) {
  test(`${name}: paid once per save, offered again by a save from before the pay`, () => {
    const first = boot(plant, sectorId, anchor, { flags: {} });
    const before = saved(first.state.story);
    free(first);
    assert.equal(grants(first), 1);

    const continued = boot(plant, sectorId, anchor, saved(first.state.story));
    free(continued);
    assert.equal(grants(continued), 0, 'Continue after a restart does not pay again');

    // Loading the earlier save in the same session takes the credits back, so the scene returns.
    first.bus.emit('save:restoring', {});
    first.state.story = before;
    first.state.entityList.length = 0;
    for (const id of [...first.state.entities.keys()]) if (id !== 1) first.state.entities.delete(id);
    first.state.entityList.push(first.player);
    first.bus.emit('save:loaded', {});
    free(first);
    assert.equal(grants(first), 2);
    first.hub.destroy();
    continued.hub.destroy();
  });
}

test('PL-97: another game or a loaded one gets its own reading from the Scale', () => {
  const h = boot(pl97HonestScale, PL97_TUNING.sector, PL97_TUNING.scalePos, { persistentCargo: ['cmdty_unclassified_composite'] });
  h.state.player.cargo = { slots: [], items: { cmdty_unclassified_composite: 1 } };
  const reads = () => h.bus.find(PL97_READ_EVENT).length;
  h.tick();
  h.tick();
  assert.equal(reads(), 1);
  for (const [i, replaceWorld] of [() => h.hub.newGame(), () => h.bus.emit('save:restoring', {})].entries()) {
    replaceWorld();
    h.tick();
    assert.equal(reads(), i + 2);
  }
  h.hub.destroy();
});
