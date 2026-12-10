// World-stills stage table (fh2-look-world-place-stills): the named stills every look job shoots.
// Pins the stage ids, their `covers` text, and that each row resolves to a bootable host spec:
// a behaviour-lock manifest replay, a hand-built arena-start (Lagrange/Cryo), or a named place sector.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STILLS, specForStill } from '../scripts/engine/world-stills.mjs';
import { isSpaceLevelArena } from '../src/data/swarmSpaceLevels.js';

const manifest = JSON.parse(readFileSync(new URL('../design/program/engine/replays/manifest.json', import.meta.url), 'utf8'));
const byId = new Map(STILLS.map((s) => [s.id, s]));

// The pre-existing stages keep working (regression list).
const EXISTING = [
  'foundry-r12-t300', 'foundry-r12-t700', 'foundry-r1-t100', 'foundry-r1-t900',
  'boss-iron-maw-t800', 'adv-helios-station-t500', 'adv-helios-traffic-t800',
];

// The place stages this table adds, with the exact covers text each still is judged against.
const PLACE_STILLS = {
  'foundry-r1-t000': 'Foundry round 1 reveal frame (start pocket)',
  'foundry-wall-t100': 'Foundry gatehouse wall tag, camera centred on the tag',
  'foundry-between-rounds': 'Foundry tally board on the gatehouse roof, camera centred on the board (round 1, lamps lit)',
  'boss-arena-iron-maw-entry': 'Iron Maw boss live in the hall, boss mouth lower-centre (tick 700)',
  'helios-apron-t300': 'Helios apron from Adventure flight (tick 300)',
  'helios-berth': 'Helios station berths, camera centred on the station',
  'yard-station': 'Ceres yard station, camera centred on the station',
  'lagrange-start': 'Lagrange Rift start: pilot at the start pocket, scorched planet limb sliver at frame edge',
  'cryo-start': 'Cryo Graveyard start: pilot at the start pocket, ice planet limb sliver at frame edge',
};

test('every pre-existing stage is still in the table', () => {
  for (const id of EXISTING) assert.ok(byId.has(id), `missing pre-existing still ${id}`);
});

test('place stages carry the covers text they are judged by', () => {
  for (const [id, covers] of Object.entries(PLACE_STILLS)) {
    const still = byId.get(id);
    assert.ok(still, `missing place still ${id}`);
    assert.equal(still.covers, covers, `${id} covers`);
  }
});

test('stage ids are unique and every row says what it covers', () => {
  assert.equal(byId.size, STILLS.length, 'duplicate still id');
  for (const s of STILLS) assert.ok(typeof s.covers === 'string' && s.covers.length > 0, `${s.id} covers`);
});

test('replay stages resolve inside the manifest and the tick fits the replay', () => {
  for (const s of STILLS) {
    if (!s.replay) continue;
    const spec = specForStill(s, manifest);
    assert.equal(spec.id, s.replay, `${s.id} boots ${s.replay}`);
    assert.ok(s.tick >= 0 && s.tick <= spec.ticks, `${s.id} tick ${s.tick} outside ${s.replay} (${spec.ticks})`);
  }
});

test('arena-start stages hand-build a space-level Swarm launch spec', () => {
  const cases = [['lagrange-start', 'lagrange_crucible'], ['cryo-start', 'cryo_drift']];
  for (const [id, arenaId] of cases) {
    const still = byId.get(id);
    assert.ok(isSpaceLevelArena(arenaId), `${arenaId} is a space level`);
    const spec = specForStill(still, manifest);
    assert.equal(spec.boot.kind, 'arena-start', `${id} boot kind`);
    assert.equal(spec.boot.arenaId, arenaId, `${id} arena`);
    assert.equal(spec.driver.kind, 'idle', `${id} driver holds the start pocket`);
  }
});

test('yard-station is a named Adventure place in the Ceres belt sector', () => {
  const spec = specForStill(byId.get('yard-station'), manifest);
  assert.equal(spec.boot.kind, 'adventure-place');
  assert.equal(spec.boot.sectorId, 'sector_ceres_belt');
  assert.equal(spec.driver.kind, 'idle');
});

test('camera-override stages name the host follow target they are centred on', () => {
  assert.equal(byId.get('foundry-wall-t100').look.follow, 'scene:Foundry wall tag');
  assert.equal(byId.get('foundry-between-rounds').look.follow, "scene:Kiln's tally board");
  assert.equal(byId.get('helios-berth').look.follow, 'station');
  assert.equal(byId.get('yard-station').look.follow, 'station');
  assert.equal(byId.get('boss-arena-iron-maw-entry').look.follow, 'boss');
});
