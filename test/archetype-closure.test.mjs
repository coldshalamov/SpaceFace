// Closure of the archetype load: every body type the visual factory can build, and every type the
// simulation spawns that no census covers (charge, bomb, massSeed, masslineSnareAnchor), is in exactly
// one of three places: a crowd archetype (LEAN_BODY_TYPES, made resident by the load step), a resident
// template (an exemplar the warm builds through the same factory), or a documented exemption that names
// the system that really draws it. A new type that is none of them fails here.
//
// Reads source text on purpose: the switch and the spawn definitions are the facts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { LEAN_BODY_TYPES } from '../src/render/instanceLayer/leanBodies.js';

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const factory = read('src/render/visualFactory.js');

/** The case labels of the factory's one entity-type switch (the one that ends in the fx case). */
function factorySwitchTypes() {
  const anchor = factory.indexOf("if (e.data?.rubricPart === 'body' || e.data?.rubricPart === 'mark')");
  assert.ok(anchor > 0, 'the factory build switch moved: update this test with it');
  const start = factory.indexOf('switch (e.type) {', anchor);
  const end = factory.indexOf("case 'fx':", start);
  assert.ok(start > anchor && end > start);
  const types = new Set();
  for (const m of factory.slice(start, end + 12).matchAll(/^\s{10}case '(\w+)':/gm)) types.add(m[1]);
  return types;
}

/** Types whose resident template an exemplar spec builds (the warm builds them with the live factory). */
function residentTemplateTypes() {
  const out = new Set(['ship', 'asteroid', 'wreck']); // swarmRosterShipExemplarSpecs, asteroid and wreck exemplars
  const from = factory.indexOf('export function combatSpawnableExemplarSpecs');
  const to = factory.indexOf('\nexport function', from + 10);
  assert.ok(from > 0 && to > from);
  for (const m of factory.slice(from, to).matchAll(/type: '(\w+)'/g)) out.add(m[1]);
  return out;
}

/** Spawn definitions no census covers: the type literal sits in the system that mints the entity. */
const UNCOVERED_SPAWNS = Object.freeze({
  charge: 'src/systems/impulseCharges.js',
  bomb: 'src/systems/bombs.js',
  massSeed: 'src/systems/massSeed.js',
  masslineSnareAnchor: 'src/systems/masslineSnares.js',
});

/** Documented exemptions: the system that really draws the type, and a word that proves it is there. */
const EXEMPT = Object.freeze({
  station: { file: 'src/render/visualFactory.js', needle: 'attachStationHlod', why: 'authored place with HLOD, resident through the sector cast files' },
  projectile: { file: 'src/render/visualFactory.js', needle: 'function buildProjectile', why: 'bolts are the cooked weapon-projectile family, drawn by the pooled bolt path' },
  container: { file: 'src/render/visualFactory.js', needle: 'function buildPayload', why: 'builds through the payload body, which is a crowd archetype' },
  charge: { file: 'src/render/ordnanceMotionPresentation.js', needle: "'charge'", why: 'ordnance presentation owns the impulse charge draw' },
  bomb: { file: 'src/render/bombPresentation.js', needle: 'bomb', why: 'bomb presentation owns the bomb draw' },
  massSeed: { file: 'src/render/visualFactory.js', needle: 'function buildMassSeed', why: 'one-off ordnance built once per seed by the factory' },
  masslineSnareAnchor: { file: 'src/render/visualFactory.js', needle: 'function buildMasslineSnareAnchor', why: 'one-off anchor built once per snare by the factory' },
  fauna: { file: 'src/render/faunaVisuals.js', needle: 'fauna', why: 'creature visuals own their rigs' },
  machine: { file: 'src/render/machineVisuals.js', needle: 'machine', why: 'machine visuals own their rigs' },
  planet: { file: 'src/render/planetSiteVisual.js', needle: 'planet', why: 'planet site visual, a static authored place' },
  fx: { file: 'src/render/vfx.js', needle: 'fx', why: 'fx entities are particles, never meshed' },
});

test('the four spawn types no census covers are real spawn definitions', () => {
  for (const [type, file] of Object.entries(UNCOVERED_SPAWNS)) {
    let text = '';
    try { text = read(file); } catch (_) { text = ''; }
    assert.ok(text.includes(`'${type}'`), `${type}: no spawn definition found in ${file}`);
  }
});

test('every body type is an archetype, a resident template or a documented exemption', () => {
  const crowd = new Set(LEAN_BODY_TYPES);
  const templates = residentTemplateTypes();
  const all = new Set([...factorySwitchTypes(), ...Object.keys(UNCOVERED_SPAWNS)]);
  const unaccounted = [...all].filter((type) => !crowd.has(type) && !templates.has(type) && !EXEMPT[type]);
  assert.deepEqual(unaccounted, [], `body types with no archetype, resident template or exemption: ${unaccounted.join(', ')}. `
    + 'Add an archetype (LEAN_BODY_FAMILY_BUDGETS), an exemplar spec, or an EXEMPT row naming the system that draws it.');
});

test('every exemption names a real drawing system and is not stale', () => {
  const crowd = new Set(LEAN_BODY_TYPES);
  const templates = residentTemplateTypes();
  const all = new Set([...factorySwitchTypes(), ...Object.keys(UNCOVERED_SPAWNS)]);
  for (const [type, row] of Object.entries(EXEMPT)) {
    assert.ok(all.has(type), `${type} is exempt but is no longer a body type`);
    assert.ok(!crowd.has(type) && !templates.has(type), `${type} now has an archetype or template: drop its exemption`);
    assert.ok(read(row.file).includes(row.needle), `${type}: ${row.file} no longer mentions ${row.needle}`);
    assert.ok(row.why.length > 10);
  }
});

test('every crowd archetype type is a type the factory builds', () => {
  const types = factorySwitchTypes();
  for (const type of LEAN_BODY_TYPES) assert.ok(types.has(type), `${type} is a crowd archetype but the factory has no case for it`);
});
