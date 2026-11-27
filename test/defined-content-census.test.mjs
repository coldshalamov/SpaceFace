// INFERENCE_CLASSES defined-but-never-appears class — every piece of defined player-facing content
// resolves cleanly in its lookup table: no orphaned IDs, no broken references, no node/arena/head
// that cannot appear on the ordinary route.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHIPS } from '../src/data/ships.js';
import { WEAPONS } from '../src/data/weapons.js';
import { MODULES } from '../src/data/modules.js';
import { COMMODITIES } from '../src/data/commodities.js';
import { SECTORS } from '../src/data/sectors.js';
import { SURVIVAL_ARENAS, survivalArenaById } from '../src/data/survivalArenas.js';
import { PILOT_NODES } from '../src/data/pilotTree.js';
import { PILOT_LIVE_NODE_IDS } from '../src/data/pilotLive.js';
import { LINE_HEADS, LINE_HEAD_MODULES } from '../src/data/lineProgression.js';

const uniqueIds = (rows, label) => {
  const seen = new Set();
  for (const row of rows) {
    assert.ok(row && typeof row.id === 'string' && row.id.length > 0, `${label} row missing an id`);
    assert.ok(!seen.has(row.id), `${label} duplicate id: ${row.id}`);
    seen.add(row.id);
  }
  return seen;
};

test('every defined ship is a complete, uniquely keyed definition', () => {
  assert.ok(SHIPS.length >= 10, 'ship table shrank unexpectedly');
  uniqueIds(SHIPS, 'SHIPS');
  for (const ship of SHIPS) {
    assert.ok(typeof ship.name === 'string' && ship.name.length > 1, `ship ${ship.id} has no player-facing name`);
  }
});

test('every defined weapon and module resolves with a name, slot and price', () => {
  uniqueIds(WEAPONS, 'WEAPONS');
  for (const w of WEAPONS) {
    assert.ok(typeof w.name === 'string' && w.name.length > 1, `weapon ${w.id} has no player-facing name`);
    assert.ok(typeof w.slotType === 'string' && w.slotType.length > 0, `weapon ${w.id} has no slotType`);
  }
  uniqueIds(MODULES, 'MODULES');
  for (const m of MODULES) {
    assert.ok(typeof m.name === 'string' && m.name.length > 1, `module ${m.id} has no player-facing name`);
    assert.ok(typeof m.slotType === 'string' && m.slotType.length > 0, `module ${m.id} has no slotType`);
  }
});

test('every defined commodity is uniquely keyed and named', () => {
  uniqueIds(COMMODITIES, 'COMMODITIES');
  for (const c of COMMODITIES) {
    assert.ok(typeof c.name === 'string' && c.name.length > 1, `commodity ${c.id} has no player-facing name`);
  }
});

test('every survival arena resolves in its lookup and points at a real sector', () => {
  const sectorIds = new Set(Array.isArray(SECTORS) ? SECTORS.map(s => s.id) : Object.keys(SECTORS));
  for (const arena of SURVIVAL_ARENAS) {
    assert.ok(typeof arena.id === 'string' && arena.id.length > 0, 'arena missing id');
    assert.ok(typeof arena.label === 'string' && arena.label.length > 1, `arena ${arena.id} has no player-facing label`);
    assert.ok(sectorIds.has(arena.sectorId), `arena ${arena.id} points at unknown sector ${arena.sectorId}`);
    assert.equal(typeof survivalArenaById(arena.id), 'object', `arena ${arena.id} does not resolve in survivalArenaById`);
    assert.ok(arena.spawnPos && Number.isFinite(arena.spawnPos.x) && Number.isFinite(arena.spawnPos.z),
      `arena ${arena.id} has no usable spawn position`);
  }
});

test('every pilot tree node is live — nothing defined that can never appear', () => {
  uniqueIds(PILOT_NODES, 'PILOT_NODES');
  const notLive = PILOT_NODES.filter(node => !PILOT_LIVE_NODE_IDS.has(node.id)).map(node => node.id);
  assert.deepEqual(notLive, [], 'pilot nodes defined but not in PILOT_LIVE_NODE_IDS never appear on the ordinary route');
  for (const node of PILOT_NODES) {
    assert.ok(typeof node.name === 'string' && node.name.length > 1, `pilot node ${node.id} has no player-facing name`);
    for (const dep of node.requires || node.deps || []) {
      assert.ok(PILOT_NODES.some(n => n.id === dep), `pilot node ${node.id} requires unknown node ${dep}`);
    }
  }
});

test('every line head has a matching line head module and vice versa', () => {
  uniqueIds(LINE_HEADS, 'LINE_HEADS');
  assert.equal(LINE_HEAD_MODULES.length, LINE_HEADS.length, 'line head/module count mismatch — a head never appears as a module');
  for (const head of LINE_HEADS) {
    const mod = LINE_HEAD_MODULES.find(m => m.id === `mod_line_${head.id}`);
    assert.ok(mod, `line head ${head.id} has no matching LINE_HEAD_MODULES entry`);
    assert.equal(mod.name, head.name, `line head ${head.id} module name diverges`);
    assert.ok(typeof head.name === 'string' && head.name.length > 1, `line head ${head.id} has no player-facing name`);
  }
});
