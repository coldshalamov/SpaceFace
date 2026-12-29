import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { world } from '../src/systems/world.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { WRECK_VAULTS } from '../src/data/wreckVaults.js';
import { passagePoint, PASSAGE_DEPTH } from '../src/data/flightPassages.js';
import { sectorLocalToGlobalForSector, sectorMembershipAtGlobal } from '../src/data/sectorCoordinates.js';
import { COMMODITY_BY_ID } from '../src/data/commodities.js';
import { chartZoneAt } from '../src/data/sectorZones.js';
import { worldLoadRecovery } from '../src/data/worldOneOffs.js';
import { holdPassageHeight } from '../src/world/flightPassageRun.js';
import { approachPassage } from '../src/world/flightPassageLayout.js';

// Pilot-sized turning points in open space. The last point is in grappling
// reach of the physical prize. They never feed guidance or the world builder.
const routes = {
  vault_pallas_drift: [[90,-135],[122,-90],[128,128],[-118,130],[-124,2],[-88,6]],
  vault_io_reach: [[92,-157],[102,-105],[92,-63],[-100,-55],[-100,52],[98,54],[100,165],[-41,170]],
  vault_sker_haven: [[-126,-260],[-126,-14],[-26,-8],[122,-9],[126,30]],
  vault_orcus_shadow: [[-32,-145],[-96,-135],[-138,-88],[-136,0],[-112,46],[-53,56],[33,57]],
  vault_nereid_shoal: [[-88,-118],[-105,-70],[-48,-28],[15,23],[90,34],[107,86],[98,124]],
  vault_eunomia_gulf: [[0,-170],[60,-120],[94,-89],[88,-43],[5,-19],[-91,51]],
  vault_veil_nebula: [[92,-232],[110,-169],[90,-102],[-88,30],[-108,118],[-95,184],[8,200]],
};

function visit(vault) {
  const state = createGameState(73311), helpers = {}, bus = createBus();
  const ctx = { state, bus, helpers, registry: null };
  state.mode = 'flight';
  state.meta.seed = 73311;
  Object.create(core).init(ctx);
  const at = (x, z) => sectorLocalToGlobalForSector(passagePoint(vault, x, z), vault.sectorId);
  const pilot = helpers.spawnEntity(makeShipEntitySpec('ship_kestrel', { isPlayer: true, pos: at(0, -260) }));
  state.playerId = pilot.id;
  const sys = Object.create(world);
  sys.init(ctx);
  sys.enterSector(vault.sectorId);
  // The vault is in range here but the main run is still 1,214 WU away.
  Object.assign(pilot.pos, at(0, -1090));
  approachPassage(sys);
  const rows = state.world.dressing.rows.filter(e => e.data.vaultId === vault.id);
  const [prize] = state.entityList.filter(e => e.data?.oneOffId === vault.id + '_load');
  return { state, at, pilot, rows, prize };
}

test('seven side vaults chart at clear water with their own sealed cargo and no overlapping fixed terrain', () => {
  assert.equal(WRECK_VAULTS.length, 7);
  const conflicts = [];
  for (const vault of WRECK_VAULTS) {
    const { state, at, rows, prize } = visit(vault);
    assert.equal(rows.length, vault.walls.length);
    assert.equal(chartZoneAt(vault.sectorId, vault.entry.x, vault.entry.z)?.id, 'zone_' + vault.id);
    assert.equal(worldLoadRecovery(prize), vault.recovery);
    assert.ok(COMMODITY_BY_ID.has(vault.recovery.commodityId));
    assert.ok(prize.data.masslineTetherable && prize.data.salvagePool[vault.load[5]] === vault.load[6]);
    assert.ok(state.entityList.some(e => e.data?.oneOffId === vault.id.replace('vault_', 'passage_') + '_load'));
    const center = at(0, 0);
    for (const e of [...state.world.dressing.rows, ...state.entityList, ...(state.world.asteroidField?.rocks || [])]) {
      if (!e.pos || e.alive === false || e.collides === false || e.physicsBody === false
          || e.type === 'ship' || e.data?.vaultId || e === prize) continue;
      const dx = e.pos.x - center.x, dz = e.pos.z - center.z;
      const x = Math.abs(dx * vault.cos + dz * vault.sin), z = Math.abs(dz * vault.cos - dx * vault.sin);
      if (Math.hypot(Math.max(0,x-215), Math.max(0,z-220)) < 12 + (e.radius || 0)) {
        conflicts.push([vault.id, e.data?.name || e.type]);
      }
    }
    for (const e of rows) assert.equal(sectorMembershipAtGlobal(e.pos), vault.sectorId);
    for (const y of [-49, 117]) {
      assert.equal(holdPassageHeight(state, { pos:{ ...center, y } }), true);
      assert.equal(holdPassageHeight(state, { pos:{ ...at(0, 295), y } }), false);
    }
  }
  assert.deepEqual(conflicts, []);
});

test('Hitch can reach the prize level or dive beneath real bulkheads, then take the same way out', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const problems = [];
  const still = { x:0, y:0, z:0 };
  let rev = 0;
  try {
    for (const vault of WRECK_VAULTS) {
      const { pilot, rows, at, prize } = visit(vault);
      const obstacles = [...rows, prize];
      const way = [[0,-260], ...routes[vault.id]];
      const goal = way.at(-1);
      assert.ok(Math.hypot(goal[0] - vault.load[1], goal[1] - vault.load[2]) < 68);
      function sweep(from, to, y) {
        const a = at(...from), b = at(...to);
        const v = { x:b.x-a.x, y:(to[2] ?? y) - (from[2] ?? y), z:b.z-a.z };
        const ship = { ...pilot, id:900000 + ++rev, pos:a, rot:Math.atan2(v.z,v.x) };
        owner.syncFromEntityLayers(rows, [ship,prize], rev, null, { budgetMints:false });
        const rec = owner.records.get(ship.id);
        assert.equal(rec.proxyId, 'skin:ship_kestrel:polygon');
        return obstacles.filter(e => owner.records.get(e.id).colliders.some(c =>
          rec.colliders.some(h => {
            const start = h.translation();
            start.y += from[2] ?? y;
            return c.castShape(still, h.shape, start, h.rotation(), v, 0, 1, true);
          }))).map(e => obstacles.indexOf(e));
      }
      const end = [0, vault.load[2]];
      assert.ok(sweep(way[0], end, 0).length, vault.name + ' cannot be an empty straightaway');
      // The room has one collider per visible member. Probe the actual
      // native body at the dive floor, at the deck and above the roof.
      for (const [i, row] of rows.entries()) {
        const physical = owner.records.get(row.id).colliders;
        assert.equal(physical.length, 1, row.data.worldRecordId);
        const c = physical[0], p = c.translation(), low = vault.bars[i][5];
        const localPoint = y => ({ x:p.x, y, z:p.z });
        assert.equal(c.containsPoint(localPoint(0)), true);
        assert.equal(c.containsPoint(localPoint(-45)), !low, row.data.worldRecordId);
        assert.equal(c.containsPoint(localPoint(-72)), !low, row.data.worldRecordId);
        if (!low) {
          const top = row.data.vaultBulkhead.top;
          assert.ok(c.containsPoint(localPoint(top - 1)));
          assert.ok(!c.containsPoint(localPoint(top + 1)));
        }
      }
      const dive = vault.vents ? [way[0], [0,-155,-62], [0,95,68], [0,165,85], [0,end[1],56]] : [way[0],end];
      if (vault.vents) assert.ok(sweep(way[0],end,PASSAGE_DEPTH).length, 'the lip should stop a flat dive');
      for (const [path, y] of [[way,0], [dive,PASSAGE_DEPTH]]) {
        for (const points of [path, path.slice().reverse()]) for (let i=1;i<points.length;i++) {
          const hits = sweep(points[i-1], points[i], y);
          if (hits.length) problems.push([vault.id, points[i-1], points[i], y, hits]);
        }
      }
      owner.syncFromEntityLayers([], [], ++rev, null, { budgetMints:false });
    }
  } finally { owner.dispose(); }
  assert.deepEqual(problems, [], JSON.stringify(problems));
});
