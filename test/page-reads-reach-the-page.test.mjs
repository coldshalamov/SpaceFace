// The simulation runs in a worker and the page keeps its own copy of every body. The renderer, the HUD and the audio
// read the copy. Three faults in one week were a field the simulation changes and nobody sends. This reads the whole
// source for such a field, so a new one fails here and not on somebody's screen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeEntity } from '../src/core/entity.js';
import { collectEntityVitals } from '../src/runtime/entityVitals.js';
import { entityInfoBlock } from '../src/runtime/laneSimulationService.js';
import { applyEntityVitals, applySpawnInfos, createReadModel } from '../src/sim/runtime/simFacade.js';
import { ADVICE, COMES_ANOTHER_WAY, NOTHING_TO_SEE, scanPageReads, unsent } from '../scripts/check-page-reads.mjs';

const scan = scanPageReads();

test('every field of a body that changes and that the page reads is sent to the page', () => {
  assert.ok(scan.reads.length > 3000 && scan.writes.length > 3000, 'the reader still understands the source');
  const lines = unsent(scan);
  assert.equal(lines.length, 0, `\n${lines.join('\n')}${ADVICE}`);
});

test('a new field that nobody sends is caught, with its writer and its reader', () => {
  const found = scanPageReads({
    'systems/newThing.js': 'export function step(e, now) {\n  const d = e.data;\n  d.hornUntil = now + 1;\n}',
    'audio/newThing.js': 'export const horn = (entity, now) =>\n  entity.data?.hornUntil > now;',
  }, { only: true });
  assert.deepEqual(unsent(found), ['data.hornUntil is written at src/systems/newThing.js:3 and read at src/audio/newThing.js:2']);
  const inside = scanPageReads({
    'systems/newThing.js': 'export function step(e) { const ai = e.data.ai; ai.motive = "TOLL"; ai.newMood = "cross"; }',
    'ui/newThing.js': 'export const line = entity => entity.data.ai.newMood + entity.data.ai.motive;',
  }, { only: true });
  assert.deepEqual(unsent(inside), ['data.ai.newMood is written at src/systems/newThing.js:1 and read at src/ui/newThing.js:1'], 'also inside an object of which only some fields go along');
  const born = scanPageReads({
    'systems/newThing.js': 'export function add(helpers, spec) { spec.data.horn = 2; return helpers.spawnEntity(spec); }',
    'audio/newThing.js': 'export const horn = entity => entity.data.horn;',
  }, { only: true });
  assert.deepEqual(unsent(born), [], 'what a body is born with goes along with it');
});

test('every reason given above is still about a field that is written and read', () => {
  const names = uses => new Set(uses.flatMap(use => [use.field, `${use.field}.${use.sub}`]));
  const both = names(scan.writes), read = names(scan.reads);
  for (const [name] of [...COMES_ANOTHER_WAY, ...NOTHING_TO_SEE]) {
    assert.ok([...both].some(field => name.test(field) && read.has(field)), `${name} can go`);
  }
});

// The body's own fields, outside `data`: change every one of them and see what the page still has wrong.
const OWN_EXCEPT = {
  homeSectorId: 'every reader falls back to data.homeSectorId', name: 'readers take data.name',
  ownerId: 'bolts bring their own; for the rest data.ownerId is sent', thrust: 'one lamp, falls back to speed',
  turnRate: "the shooting range's own model", flightClass: 'falls back to data.derived', prevRot: 'the page keeps its own',
  type: 'a body never changes kind', id: 'nor its number', armorFlat: 'not read',
};

test("a body's own numbers follow it to the page", () => {
  const ship = Object.assign(makeEntity({ type: 'ship', pos: { x: 0, y: 0, z: 0 }, data: {} }), { id: 9, armorMax: 5, armorHp: 5, name: 'A' });
  Object.defineProperty(ship, 'occupantGeneration', { value: 1 });
  const state = { simTime: 1, playerId: 1, entities: new Map([[9, ship]]), entityList: [ship] };
  const model = createReadModel(), shadow = new Map();
  applySpawnInfos(model, [entityInfoBlock(state, 9, {})]);
  collectEntityVitals(state, shadow);
  const changed = [];
  for (const key of Object.keys(ship)) {
    const value = ship[key];
    if (typeof value === 'number') ship[key] = value === Infinity ? 7 : value + 3;
    else if (typeof value === 'string' || value === null) ship[key] = 'faction_reach';
    else continue;
    changed.push(key);
  }
  ship.id = 9;
  ship.type = 'ship';
  ship.data = {};
  applyEntityVitals(model, collectEntityVitals(state, shadow));
  const row = model.entities.get(9), lines = [];
  for (const key of changed) {
    const reader = scan.own.find(use => use.field === key);
    if (reader && !(key in OWN_EXCEPT) && !Object.is(row[key], ship[key])) lines.push(`entity.${key} (${ship[key]} in the simulation, ${row[key]} on the page) is read at ${reader.at}`);
  }
  assert.equal(lines.length, 0, `\n${lines.join('\n')}\nSend it in writeLiveVitals (src/runtime/entityVitals.js), or give the reason here.`);
});
