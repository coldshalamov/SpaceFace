// The worker names each body's look in the render table at spawn: ARCHETYPE_NAMES is the sorted
// union of the cooked tables' record keys (1-based, 0 unnamed), every spawn definition in the
// manifest resolves to a nonzero index through the live spawn-spec producers, and a visual
// change (the fields ship:appearanceChanged announces) changes the published id and bumps
// membership. Publication-only: nothing here feeds the sim step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ARCHETYPE_NAMES, ARCHETYPE_INDEX_UNNAMED, archetypeIndexOf, archetypeKeyBuildCount, archetypeKeyOf,
  archetypeNameForIndex,
} from '../src/data/archetypeKeys.js';
import {
  createRenderTable, createRenderTableReader, createRenderTableWriter, RENDER_ROW, RENDER_ROW_STRIDE,
} from '../src/core/renderTable.js';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import { SHIPS } from '../src/data/ships.js';
import { SWARM_DROP_DEFS } from '../src/data/swarmDrops.js';
import { TRAFFIC_ROLES } from '../src/data/trafficPresentationReads.js';
import { SWARM_BROOD_FAMILIES } from '../src/data/swarmBrood.js';
import { SWARM_BROOD_LATE_FAMILIES } from '../src/data/swarmBroodLate.js';
import { SWARM_MACHINE_FAMILIES } from '../src/data/swarmMachine.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';

const ROOT = resolve(fileURLToPath(new URL('../', import.meta.url)));
const readJson = (rel) => JSON.parse(readFileSync(resolve(ROOT, rel), 'utf8'));

test('ARCHETYPE_NAMES is the sorted union of the cooked tables, 1-based with 0 unnamed', () => {
  const index = readJson('assets/cooked/archetypes.index.json');
  const union = new Set();
  for (const level of [...index.levels, ...index.places]) {
    const table = readJson(`assets/cooked/${level.file}`);
    for (const key of Object.keys(table.records)) union.add(key);
  }
  assert.equal(ARCHETYPE_NAMES[ARCHETYPE_INDEX_UNNAMED], null);
  assert.deepEqual([...ARCHETYPE_NAMES.slice(1)], [...union].sort());
  assert.equal(new Set(ARCHETYPE_NAMES.slice(1)).size, ARCHETYPE_NAMES.length - 1, 'names are unique');
  assert.equal(archetypeNameForIndex(0), null);
  assert.equal(archetypeNameForIndex(ARCHETYPE_NAMES.length), null);
});

test('every spawn definition in the manifest maps to a nonzero archetype index', () => {
  // Ships and enemies through the live spawn-spec producers the game itself spawns with.
  for (const ship of SHIPS) {
    const spec = makeShipEntitySpec(ship.id, { pos: { x: 0, z: 0 } });
    const index = archetypeIndexOf(spec);
    assert.ok(index > 0, `ship def ${ship.id} is unnamed`);
    const player = makeShipEntitySpec(ship.id, { isPlayer: true, pos: { x: 0, z: 0 } });
    assert.equal(archetypeNameForIndex(archetypeIndexOf(player)), 'player-hull|' + ship.id);
    assert.ok(archetypeNameForIndex(index), `ship def ${ship.id} index ${index} has no name`);
  }
  for (const enemy of ENEMY_TYPES) {
    const spec = makeEnemySpawnSpec(enemy.id, 1, { x: 0, z: 0 });
    const index = archetypeIndexOf(spec);
    assert.ok(index > 0, `enemy def ${enemy.id} is unnamed`);
  }
  // Traffic roles, drops and brood families as their spawners stamp them.
  for (const [role, def] of Object.entries(TRAFFIC_ROLES)) {
    const index = archetypeIndexOf({ type: 'ship', data: { defId: def.ship, trafficRole: role } });
    assert.ok(index > 0, `traffic role ${role} is unnamed`);
  }
  for (const drop of SWARM_DROP_DEFS) {
    const index = archetypeIndexOf({ type: 'pickup', data: { dropId: drop.id } });
    assert.ok(index > 0, `swarm drop ${drop.id} is unnamed`);
    assert.equal(archetypeNameForIndex(index), `pickup|${drop.id}`);
  }
  for (const family of [...SWARM_BROOD_FAMILIES, ...SWARM_BROOD_LATE_FAMILIES, ...SWARM_MACHINE_FAMILIES]) {
    const index = archetypeIndexOf({ type: 'drone', data: { familyId: family.id } });
    assert.ok(index > 0, `brood family ${family.id} is unnamed`);
  }
  // The (def, role, variant) spawn-definition form names the same hulls.
  assert.ok(archetypeIndexOf('wasp_swarmer', 'ship_wasp', 'drone_swarm') > 0);
  assert.ok(archetypeIndexOf('ship_kestrel') > 0);
  assert.equal(archetypeIndexOf({ type: 'fx', data: {} }), ARCHETYPE_INDEX_UNNAMED);
});

test('a reused render row follows changes of role, cargo, rock and equipment stamps', () => {
  const entity = { type: 'fx', data: {} };
  const check = () => {
    const key = archetypeKeyOf(entity);
    assert.equal(archetypeNameForIndex(archetypeIndexOf(entity)), key, entity.type);
    const built = archetypeKeyBuildCount();
    assert.equal(archetypeNameForIndex(archetypeIndexOf(entity)), key);
    assert.equal(archetypeKeyBuildCount(), built);
  };
  const stamp = (type, fields) => {
    entity.type = type;
    Object.assign(entity.data, fields);
    check();
  };
  stamp('fx', { placeId: 'place_container_rack' });
  stamp('fx', { dressingId: 'place_utility_module' });
  stamp('fx', { authoredPayloadAssetId: 'pod_cargo_container' });
  stamp('fx', { isGate: true });
  stamp('fx', { isGate: false, defId: 'ship_hornet', appearance: {} });
  entity.data.appearance.variantId = 'customs_cutter';
  check();
  stamp('asteroid', { typeId: 'ast_common_rock' });
  stamp('asteroid', { typeId: 'ast_crystalline' });
  stamp('asteroid', { typeId: 'unknown', rockPlaceId: 'place_aftermath_wreck_corvette_forward' });
  stamp('debris', {});
  stamp('projectile', { defId: undefined, weaponId: 'wpn_glaive_s' });
  stamp('projectile', { weaponDefId: 'wpn_siege_lance_l' });
  stamp('wreck', { hulkVisual: { lootTableId: 'lancer_sniper' } });
  entity.data.hulkVisual.lootTableId = 'detonator_dart';
  check();
  entity.data = { kind: 'magnet' };
  stamp('pickup', {});
  stamp('pickup', { dropId: 'big_bang' });
  stamp('station', { stationTypeId: 'blackmarket' });
  stamp('station', { isGate: true });
  entity.data = { trafficRole: 'stormshift_receiver', worldRecordId: 'one', itinerary: { kind: 'anvil_work' } };
  stamp('ship', {});
  entity.data.itinerary.role = 'receiver';
  check();
  stamp('ship', { trafficRole: 'courier' });
  entity.data = null;
  check();
});

test('a visual change changes the published archetype id and bumps membership', () => {
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table, { archetypeOf: (state, e) => archetypeIndexOf(e) });
  const reader = createRenderTableReader(table);
  const ship = {
    id: 7, occupantGeneration: 3, type: 'ship', team: 0, alive: true,
    pos: { x: 10, y: 0, z: 20 }, vel: { x: 0, z: 0 }, rot: 0, hull: 10, hullMax: 10,
    data: { defId: 'ship_hornet' },
  };
  const state = { entities: new Map([[ship.id, ship]]), tick: 1, simTime: 1 / 60, playerId: 7 };

  writer.writeTick(state, 1, state.simTime, 0);
  const first = {};
  reader.latest(first);
  const before = reader.archetypeOf(first.slot, 7, 3);
  assert.ok(before > 0, 'spawned hornet is named from its first row');
  assert.equal(archetypeNameForIndex(before), 'traffic-hull|ship_hornet');
  assert.equal(first.slot.rows[reader.rowOf(first.slot, 7, 3) * RENDER_ROW_STRIDE + RENDER_ROW.ARCHETYPE], before);

  // A second publish with unchanged spawn fields reuses the cached id: the key builder is not
  // called again for this body (archetypeIndexOf counts its rebuilds).
  const buildsAfterFirst = archetypeKeyBuildCount();
  state.tick = 2;
  state.simTime = 2 / 60;
  writer.writeTick(state, 2, state.simTime, 0);
  const unchanged = {};
  reader.latest(unchanged);
  assert.equal(reader.archetypeOf(unchanged.slot, 7, 3), before);
  assert.equal(archetypeKeyBuildCount(), buildsAfterFirst,
    'unchanged fields do not rebuild the archetype key on the next publish');

  // The appearance change ships.js stamps before emitting ship:appearanceChanged.
  ship.data.appearance = { variantId: 'customs_cutter' };
  state.tick = 3;
  state.simTime = 3 / 60;
  writer.writeTick(state, 3, state.simTime, 0);
  const second = {};
  reader.latest(second);
  const after = reader.archetypeOf(second.slot, 7, 3);
  assert.notEqual(after, before, 'visual change changes the archetype id');
  assert.equal(archetypeNameForIndex(after), 'enemy-hull|customs_cutter|ship_hornet|customs_prow');
  assert.equal(archetypeKeyOf(ship), 'enemy-hull|customs_cutter|ship_hornet|customs_prow');
  assert.notEqual(second.slot.membership, first.slot.membership, 'membership bumps on the visual change');

  // An unnamed body publishes 0 and reads back 0.
  const ghost = {
    id: 8, occupantGeneration: 1, type: 'fx', team: 0, alive: true,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, hull: 1, hullMax: 1, data: {},
  };
  state.entities.set(ghost.id, ghost);
  state.tick = 4;
  state.simTime = 4 / 60;
  writer.writeTick(state, 4, state.simTime, 0);
  const third = {};
  reader.latest(third);
  assert.equal(reader.archetypeOf(third.slot, 8, 1), ARCHETYPE_INDEX_UNNAMED);
});
