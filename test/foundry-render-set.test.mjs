import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as THREE from 'three';
import { FOUNDRY_DECK_Y, createFoundrySet, isFoundrySetEntry } from '../src/render/arenaSets/foundrySet.js';
import { arenaStageRunForEntry } from '../src/render/arenaSets/arenaStageSet.js';
import { render, withFoundryStowawayReserve } from '../src/render/renderer.js';
import { planFoundryVisualReserve } from '../src/runtime/foundryVisualReservePlan.js';
import { planOrdinarySwarmRound } from '../src/runtime/survivalRoundPlan.js';
import { FOUNDRY_ARENA_ID } from '../src/systems/swarmArena.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { foundryPlateShape } from '../src/data/foundryPlate.js';

test('the Foundry intro uses its remaining preparation slot for the first scheduled ship', async () => {
  const attempted = [];
  const state = { mode: 'flight', run: { phase: 'wave_intro' }, render: {} };
  const owner = {
    state,
    renderer: {},
    scene: new THREE.Scene(),
    vf: { build(entity) {
      attempted.push(entity.type);
      state.run.phase = 'active';
      return null;
    } },
  };
  const rows = [
    { key: 1, capacity: 1, warmCount: 1, exemplar: { type: 'asteroid', data: {} } },
    { key: 2, capacity: 1, warmCount: 1, enemyId: 'wasp_swarmer', opensWave: true, scheduled: 1,
      exemplar: { type: 'ship', data: {} } },
  ];
  const result = await render._prepareFlightStockReserve.call(owner, rows, () => state.run.phase === 'wave_intro', 2);
  assert.deepEqual(attempted, ['ship']);
  assert.equal(result.finishedPhase, 'active');
  assert.equal(owner.scene.children.length, 0);
});

test('round four prepares the opening Wasps and the first Choir before deepening the Wasp reserve', async () => {
  const run = { ruleset: 'swarm', seed: 73311, arenaId: FOUNDRY_ARENA_ID, modifiers: [], telemetry: {} };
  const wave = planOrdinarySwarmRound(run, 4);
  assert.deepEqual(wave.schedule.map(row => [row.enemyId, row.count, row.atTick]), [
    ['wasp_swarmer', 4, 0], ['choir_zealot', 1, 12], ['wasp_swarmer', 5, 12],
  ]);
  const plan = planFoundryVisualReserve(wave, { arenaId: run.arenaId, seed: run.seed });
  const rows = withFoundryStowawayReserve(plan.rows);
  const wasp = rows.find(row => row.enemyId === 'wasp_swarmer');
  assert.equal(wasp.openingCount, 4);
  assert.equal(wasp.scheduled, 9);
  assert.equal(rows.find(row => row.enemyId === 'choir_zealot').openingCount, 0);

  for (const openingWaspsAlreadyStaged of [0, wasp.openingCount]) {
    const attempted = [];
    const hold = {};
    const releaseAt = [];
    const state = { mode: 'flight', run: { phase: 'wave_intro' }, render: {} };
    const owner = {
      state, renderer: {}, scene: new THREE.Scene(),
      vf: { build(spec) { attempted.push(spec.data.lootTableId); return new THREE.Group(); } },
      _beginFoundryWaveStockHold() { return hold; },
      _endFoundryWaveStockHold() {
        if (hold.released) return;
        hold.released = true;
        releaseAt.push(state.render.foundryFlightReserve.shipMissing);
      },
    };
    const bindings = {
      THREE,
      reconcileFoundryFlightBoundaries: () => new Map([[wasp.key, wasp.stowawayCount + openingWaspsAlreadyStaged]]),
      createFoundryFlightPreparationEntity: spec => spec,
      requestAuthoredUpgrade: async () => ({ status: 'prepared' }),
      stageFoundryFlightBoundary: async (_spec, boundary) => { boundary.removeFromParent(); return true; },
      disposeRejectedFoundryFlightBoundary: async boundary => boundary.removeFromParent(),
      yieldToBrowser: async () => {},
    };
    const prepare = new Function(...Object.keys(bindings),
      `return ({ ${render._prepareFlightStockReserve.toString()} })._prepareFlightStockReserve;`)(...Object.values(bindings));
    const result = await prepare.call(owner, rows, () => true, 4);
    const earlyWasps = Array(wasp.openingCount - openingWaspsAlreadyStaged).fill(wasp.enemyId);
    const openingAndNext = [...earlyWasps, 'choir_zealot', wasp.enemyId];
    assert.deepEqual(attempted.slice(0, openingAndNext.length), openingAndNext);
    assert.equal(result.shipMissing, 0);
    assert.deepEqual(releaseAt, [0], 'the full ship reserve still owns the round hold');
    assert.equal(owner.scene.children.length, 0);
  }
});

test('Foundry scenery mounts exclusively on Swarm Foundry entry and retires with the renderer', () => {
  const run = Object.freeze({ kind: 'survival', arenaId: FOUNDRY_ARENA_ID });
  const player = Object.freeze({ pos: Object.freeze({ x: 600, z: 400 }) });
  const entities = new Map([[1, player]]);
  const state = Object.freeze({ mode: 'flight', run, entities, playerId: 1,
    settings: Object.freeze({ video: Object.freeze({ shadows: false }) }) });
  const owner = {
    state,
    scene: new THREE.Scene(),
    _markShadowReceiversDirty() {},
    _ensureKeyLightShadows() {},
    _syncShadowMapEnabled() {},
    _updateShadowFollow() {},
    _syncFoundrySet: render._syncFoundrySet,
    _reconcileFoundrySetWithRun: render._reconcileFoundrySetWithRun,
  };
  for (const [event, arena] of [['sector:enter', run.arenaId], ['swarm:arenaEntered', 'lagrange_crucible']]) {
    assert.equal(isFoundrySetEntry(event, arena), false);
    assert.equal(owner._syncFoundrySet(event, { arenaId: arena }), false);
    assert.equal(owner.scene.children.length, 0);
  }
  assert.equal(owner._syncFoundrySet('swarm:arenaEntered', run), true);
  assert.equal(owner._syncFoundrySet('swarm:arenaEntered', run), false);
  assert.equal(owner.scene.children.length, 1);
  const deck = owner._foundrySet.root;
  assert.deepEqual(owner._foundrySet.center, { x: 600, z: 140 }, 'the launch ship sits at the authored hall start');
  assert.equal(owner._syncFoundrySet('sector:enter', run), false, 'an ordinary sector update preserves the active Foundry');
  assert(owner._foundrySet.root === deck, 'the same scene root stays attached');
  deck.removeFromParent();
  assert.equal(owner._reconcileFoundrySetWithRun(), true, 'the live run restores an unexpectedly detached deck');
  assert.equal(owner.scene.children.length, 1);
  // Owner release checklist 2026-11-20: Shadows Off must mean off in the Foundry too. The set
  // used to force the sun shadow map on over the player's setting.
  assert.equal(owner._shadowSettingOn, false, 'the Foundry honours Shadows Off');
  assert.deepEqual([...entities], [[1, player]]);
  assert.equal(owner._syncFoundrySet('sector:enter', { kind: 'adventure' }), true);
  assert.equal(owner.scene.children.length, 0);
  assert.equal(owner._shadowSettingOn, false);
});

test('ordinary space arenas choose the open stage before the run mirror and replace a same-arena deck', async () => {
  for (const arenaId of ['cryo_drift', 'lagrange_crucible']) {
    const legacyRun = { kind: 'survival', ruleset: 'scored', arenaId, retireToken: 1 };
    const owner = {
      state: { mode: 'flight', run: legacyRun, entities: new Map([[1, { pos: { x: 40, z: 60 } }]]), playerId: 1 },
      scene: new THREE.Scene(),
      _markShadowReceiversDirty() {},
      _syncFoundrySet: render._syncFoundrySet,
      _syncArenaStageSet: render._syncArenaStageSet,
      _reconcileFoundrySetWithRun: render._reconcileFoundrySetWithRun,
    };
    const entryRun = arenaStageRunForEntry('swarm:arenaEntered', arenaId, legacyRun);
    assert.equal(owner._syncFoundrySet('swarm:arenaEntered', entryRun), true);
    const initialSpace = owner._arenaStageSet;
    assert.equal(initialSpace.spaceLevel, true);
    assert.equal(initialSpace.diagnostics().planet, true);
    assert.equal(initialSpace.root.getObjectByName(`arena-stage-plates-${arenaId}`), undefined);

    owner.state.run = { kind: 'survival', arenaId };
    assert.equal(owner._reconcileFoundrySetWithRun(), false);
    assert.equal(owner._arenaStageSet, initialSpace);

    assert.equal(owner._syncFoundrySet('sector:enter', arenaStageRunForEntry('sector:enter', arenaId, legacyRun)), true);
    const legacy = owner._arenaStageSet;
    assert.equal(legacy.spaceLevel, undefined);
    assert.ok(legacy.root.getObjectByName(`arena-stage-plates-${arenaId}`));
    assert.equal(initialSpace.root.parent, null);

    owner.state.run = { ...legacyRun, ...entryRun, retireToken: 2 };
    assert.equal(owner._reconcileFoundrySetWithRun(), true);
    const corrected = owner._arenaStageSet;
    assert.equal(corrected.spaceLevel, true);
    assert.notEqual(corrected.ready, legacy.ready);
    assert.equal(legacy.root.parent, null);

    owner._arenaStageSpace = { arenaId, token: 2, at: { x: -80, z: -220 } };
    assert.equal(owner._reconcileFoundrySetWithRun(), false);
    assert.equal(owner._arenaStageSet, corrected, 'the first anchor receipt reuses the prepared space stage');
    assert.deepEqual(corrected.center, { x: -80, z: -220 });
    assert.equal(corrected.spaceToken, 2);
    assert.equal(owner.scene.children.length, 1);
    await corrected.ready;
    corrected.dispose();
  }
});

test('the Foundry keeps shadows when the player turns them on', () => {
  const run = Object.freeze({ arenaId: FOUNDRY_ARENA_ID });
  const state = Object.freeze({ run, entities: new Map(), playerId: 1,
    settings: Object.freeze({ video: Object.freeze({ shadows: true }) }) });
  const owner = {
    state,
    scene: new THREE.Scene(),
    _markShadowReceiversDirty() {},
    _ensureKeyLightShadows() {},
    _syncShadowMapEnabled() {},
    _updateShadowFollow() {},
    _syncFoundrySet: render._syncFoundrySet,
  };
  assert.equal(owner._syncFoundrySet('swarm:arenaEntered', run), true);
  assert.equal(owner._shadowSettingOn, true);
  const casters = owner._foundrySet.root.children.filter(object => object.castShadow);
  assert.ok(casters.length > 0);
  owner._syncFoundrySet('sector:enter', run);
  assert.ok(casters.every(object => object.castShadow === false));
});

test('the level anchors the set at its centre; round plates stand on foundations to the floor', () => {
  const scene = new THREE.Scene();
  const set = createFoundrySet(scene);
  const at = { x: 1800, z: 2500 };
  const hall = planFoundryHall({ at });
  // The level's pieces are collision-only bodies; any one of them places the whole set.
  const piece = hall.solids.find(toy => toy.hallPiece === 'wall');
  const levelRow = Object.freeze({ pos: Object.freeze(piece.pos), rot: 0, alive: true,
    data: Object.freeze({ roomKind: piece.kind, roomToyId: piece.id, foundryHallPiece: piece.hallPiece }) });
  const plate = { id: 'foundry_plate_1', kind: 'plate', pos: { x: at.x + 300, z: at.z - 200 },
    normal: { x: 0, z: 1 }, halfWidth: 48, referenceRadius: 26 };
  const shape = foundryPlateShape(plate);
  const bank = Object.freeze({ pos: Object.freeze(plate.pos), rot: shape.rot, alive: true,
    data: Object.freeze({ roomKind: 'plate', roomToyId: plate.id, roomSolidId: 'survival-room-w3-foundry_plate_1',
      foundryPlate: Object.freeze(shape) }) });
  assert.equal(set.installBanks(Object.freeze([levelRow, bank]), 3), true);
  set.frame(0, { toLocal: (p, out) => { out.x = p.x - 1800; out.z = p.z - 2500; } });
  set.root.updateMatrixWorld(true);
  assert.ok(set.root.position.length() < 1e-8, 'the set sits on the level centre');
  const walls = set.root.getObjectByName('Foundry bank foundations');
  assert.equal(walls.count, 9);
  const matrix = new THREE.Matrix4();
  walls.getMatrixAt(0, matrix);
  const foundation = new THREE.Box3().copy(walls.geometry.boundingBox).applyMatrix4(matrix);
  assert.ok(Math.abs(foundation.max.y + shape.halfHeight) < 1e-5);
  assert.ok(Math.abs(foundation.min.y - FOUNDRY_DECK_Y) < 1e-5);
  assert.ok(Math.abs(matrix.elements[12] + at.x - bank.pos.x) < 1e-4);
  assert.ok(Math.abs(matrix.elements[14] + at.z - bank.pos.z) < 1e-4);
  const level = set.root.getObjectByName('Foundry machinery and trusses');
  assert.ok(level && level.count > 1000, 'the whole level is one instanced draw');
  const workLenses = set.root.getObjectByName('Foundry work-lamp lenses');
  const bankLenses = set.root.getObjectByName('Foundry bank marker lenses');
  assert.equal(workLenses.instanceColor, null);
  assert.equal(bankLenses.instanceColor, null, 'bank marker lenses omit unused instanceColor to share program');
  set.dispose();
  assert.equal(scene.children.length, 0);
});

test('Foundry set pieces mount their authored LOD1 body, once per source record', async () => {
  const { recordAtLod } = await import('../src/render/arenaSets/foundrySet.js');
  const prim = (name, tags) => ({ name, tags, geometry: {}, material: {} });
  const record = { assetId: 'x', primitives: [prim('COLLISION_HULL'), prim('LOD0_Hull'), prim('LOD1_Hull'), prim('LOD2_Hull'), prim('Trim', { lod: 'lod1' })] };
  const at = recordAtLod(record);
  assert.deepEqual(at.primitives.map((p) => p.name), ['COLLISION_HULL', 'LOD0_Hull', 'Trim']);
  assert.ok(at.primitives.slice(1).every((p) => p.tags.lod === 'lod0'), 'presented as the mount path\'s lod0');
  assert.equal(recordAtLod(record), at, 'cached per source record');
  const lod0Only = { primitives: [prim('LOD0_Hull')] };
  assert.equal(recordAtLod(lod0Only), lod0Only, 'a package without LOD1 is mounted unchanged');
});

test('the level is composed bays on a zoned, pooled floor, and no two finished faces share a plane', async () => {
  const arch = await import('../src/render/arenaSets/foundryLevelArchitecture.js');
  const { FOUNDRY_BAYS, FOUNDRY_OBSTACLE_KINDS } = await import('../src/data/foundryHall.js');
  const rows = arch.buildFoundryLevelRows();
  const plan = arch.FOUNDRY_LEVEL_PLAN;
  const machines = plan.solids.filter((s) => s.hallPiece === 'obstacle');
  // Bays, not a scatter: every machine belongs to a bay, and every bay has several machines.
  assert.ok(FOUNDRY_BAYS.length >= 30, `the floor is laid out in bays (${FOUNDRY_BAYS.length})`);
  assert.ok(machines.every((m) => typeof m.bay === 'string' && FOUNDRY_OBSTACLE_KINDS[m.obstacle]));
  assert.ok(machines.length >= 150, `the bays are full of machines (${machines.length})`);
  // Authored machines stand in the bays (racks, gantries, conveyor trusses), one rack per pitch.
  const rackRows = machines.filter((m) => m.obstacle === 'rack2' || m.obstacle === 'rack3');
  assert.equal(rows.props.racks.length, rackRows.reduce((n, m) => n + (m.obstacle === 'rack3' ? 3 : 2), 0));
  assert.equal(rows.props.gantries.length, machines.filter((m) => m.obstacle === 'gantry').length);
  assert.ok(rows.props.trusses.length > 0);
  // Floor zones and light pools.
  assert.ok(rows.paint.length > 500, 'bay outlines, lanes, chevrons, thresholds and grates are painted');
  assert.ok(arch.FOUNDRY_LEVEL_LIGHT_POOLS.length >= FOUNDRY_BAYS.length + plan.doors.length, 'every bay and door has a pool');
  for (const row of rows.paint) assert.ok(row[1] - row[4] / 2 > FOUNDRY_DECK_Y - 1e-6, 'paint never sinks into the plates');
  assert.ok(arch.FOUNDRY_POOL_Y > Math.max(...rows.paint.map((r) => r[1] + r[4] / 2)), 'the pools lie over every paint layer');
  // HIT-FEEL-1's rule for every row the set draws: two differently coloured faces never share a
  // top plane where their footprints overlap (that is the striped z-fight hatch).
  const tops = new Map();
  for (const row of [...rows.blocks, ...rows.paint]) {
    const key = (row[1] + row[4] / 2).toFixed(3);
    if (!tops.has(key)) tops.set(key, []);
    tops.get(key).push(row);
  }
  let clashes = 0;
  for (const list of tops.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (a[6] !== b[6] && Math.abs(a[0] - b[0]) < (a[3] + b[3]) / 2 && Math.abs(a[2] - b[2]) < (a[5] + b[5]) / 2) clashes++;
      }
    }
  }
  assert.equal(clashes, 0, 'no coplanar overlapping faces of different colours');
});

test('the gate door stands open while a hull is still in the gatehouse bay, then shuts behind it', () => {
  const scene = new THREE.Scene();
  const set = createFoundrySet(scene);
  const at = { x: 0, z: 0 };
  const hall = planFoundryHall({ at });
  const piece = hall.solids.find(toy => toy.hallPiece === 'wall');
  const levelRow = Object.freeze({ pos: Object.freeze(piece.pos), rot: 0, alive: true,
    data: Object.freeze({ roomKind: piece.kind, roomToyId: piece.id, foundryHallPiece: piece.hallPiece }) });
  const gateIndex = hall.doors.findIndex(door => door.opening === true);
  const door = hall.doors[gateIndex];
  assert.ok(door, 'the level has its gate door');
  // A capital lifted into the bay, deep behind the door plane.
  const boss = { id: 9001, type: 'ship', alive: true, radius: 60,
    pos: { x: door.pos.x - door.normal.x * 90, z: door.pos.z - door.normal.z * 90 },
    data: { runCohort: 'survival' } };
  const leaves = set.root.getObjectByName('Foundry blast door leaves');
  const matrix = new THREE.Matrix4();
  const leafSlide = () => {
    leaves.getMatrixAt(gateIndex * 4, matrix);
    const dx = matrix.elements[12] - door.local.x;
    const dz = matrix.elements[14] - door.local.z;
    return Math.abs(dx * door.along.x + dz * door.along.z);
  };
  const run = (seconds) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      set.installBanks([levelRow, boss], 5);
      set.frame(1 / 60);
    }
  };
  run(0.1);
  const shut = leafSlide();
  // Long past the arrival hold: the hull is still inside, so the door still stands open.
  run(8);
  assert.ok(leafSlide() > shut + door.halfWidth, `the door is open over a hull in the bay (${leafSlide().toFixed(1)} vs ${shut.toFixed(1)})`);
  // Halfway through the door plane: still open.
  boss.pos.x = door.pos.x + door.normal.x * 40;
  boss.pos.z = door.pos.z + door.normal.z * 40;
  run(4);
  assert.ok(leafSlide() > shut + door.halfWidth, 'the door is open while the hull straddles it');
  // Clear of the door: it grinds shut behind it.
  boss.pos.x = door.pos.x + door.normal.x * 400;
  boss.pos.z = door.pos.z + door.normal.z * 400;
  run(6);
  assert.ok(leafSlide() < shut + 1, `the door shuts once the hull is clear (${leafSlide().toFixed(1)})`);
  set.dispose();
});
