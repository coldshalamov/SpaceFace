import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { cargo } from '../src/systems/cargo.js';
import { contactProfile } from '../src/systems/siteProduction.js';
import { drill, extractionTelemetry } from '../src/systems/drill.js';
import {
  COLS, ROWS, ROCK_GEOLOGY, LEGACY_GEOLOGY_FAMILY, generateDrillField, resolveBoreFamily, resolveBoreLayout,
} from '../src/systems/drillFieldModel.js';
import { adoptRockBoreFamily } from '../src/systems/asteroidSites.js';
import { asteroidSiteReadMethods } from '../src/systems/asteroidSiteReadModel.js';
import { tileLensModel } from '../src/ui/asteroid/inspector.js';
import { Color } from 'three';
import { applyWorksGeologyTint, worksHostStone } from '../src/ui/asteroid/asteroidRenderer3d.js';

const families = Object.keys(ROCK_GEOLOGY);
const steps = [[0, 1, 'down'], [-1, 0, 'left'], [1, 0, 'right'], [0, -1, 'up']];

function boards(seed, typeId) {
  const stamp = resolveBoreLayout({ typeId });
  const field = generateDrillField(seed, stamp);
  const old = generateDrillField(seed, typeId);
  const cut = [];
  for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) {
    if (field[c][r].fault && !old[c][r].fault) cut.push([c, r]);
  }
  return { stamp, field, old, cut };
}

test('new fault routes change drilling effort while preserving every original deposit and hazard', () => {
  for (const typeId of families) {
    const signatures = new Set();
    for (const seed of [7, 47, 1234, 99991]) {
      const { stamp, field, old, cut } = boards(seed, typeId);
      assert.equal(resolveBoreFamily({ boreFamily: stamp }), typeId);
      assert.equal(resolveBoreLayout({ boreFamily: typeId, boreSeed: seed }), typeId);
      assert.equal(resolveBoreLayout({ typeId, boreSeed: seed }), LEGACY_GEOLOGY_FAMILY);
      assert.equal(resolveBoreLayout({ typeId, drillCleared: [14, 42] }), typeId);
      const faces = new Set();
      for (const [c, r] of cut) {
        const before = old[c][r], after = field[c][r];
        assert.ok(r >= 3 && !before.cave && ['rock', 'dirt'].includes(before.type));
        assert.ok(extractionTelemetry(after).remainingS <= extractionTelemetry(before).remainingS * .51);
        for (const [x, y] of steps) {
          const t = field[c + x]?.[r + y];
          if (t?.ore || t?.hazard || t?.cave) faces.add(t.ore || (t.hazard ? 'gas' : 'cave'));
        }
        // The only two differences allowed anywhere in the entire cross-section.
        old[c][r] = { ...before, fault: true, hardness: after.hardness };
      }
      assert.ok(cut.length >= 5, `${typeId} ${seed}`);
      assert.ok(faces.size, 'route offers a side cut or a bypass');
      assert.ok(JSON.stringify(field) === JSON.stringify(old), 'all other tile properties stay put');
      signatures.add(JSON.stringify(cut));
    }
    assert.ok(signatures.size > 1, 'different rocks have individual routes');
  }
});

test('new claims, entered rocks and detached industry rebuild the same route', () => {
  for (const typeId of families) {
    const site = { asteroidId: 47 };
    const ent = { id: 47, data: { typeId } };
    const stamp = adoptRockBoreFamily(site, ent);
    assert.equal(stamp, resolveBoreLayout({ typeId }));
    assert.equal(ent.data.boreFamily, stamp);
    const rebuilt = asteroidSiteReadMethods._rockField.call({ state: {} }, site);
    assert.ok(JSON.stringify(rebuilt) === JSON.stringify(generateDrillField(47, stamp)));
    const older = adoptRockBoreFamily({ asteroidId: 47, boreFamily: typeId }, { data: { typeId } });
    assert.equal(older, typeId, 'a claim opened before the new cuts keeps its original geometry');
  }
});

// Find an approach a starting rig can actually cut from the entry shaft.
// No vein access, power upgrade, blast, avatar move, or tile edits are granted.
function walkToFace(field, cut, wanted) {
  const frontier = [[Math.floor(COLS / 2), 0, []]];
  const seen = new Set();
  for (const [c, r, path] of frontier) {
    const id = c + r * COLS;
    if (seen.has(id)) continue;
    seen.add(id);
    const fresh = cut.some(([x, y]) => x === c && y === r);
    for (const [dc, dr, dir] of steps) {
      const t = field[c + dc]?.[r + dr];
      if (!t) continue;
      if (fresh && wanted(t)) return { path, dir, face: t, col: c, row: r };
      if (!t.hazard && !t.ore && !seen.has(id + dc + dr * COLS)) {
        frontier.push([c + dc, r + dr, [...path, dir]]);
      }
    }
  }
  assert.fail('no safe approach to the fault');
}

// Follow the connected fracture to its far end, then backtrack to the
// choice of opening the seam or keeping it intact for the next visit.
function followFault(field, col, row) {
  const frontier = [[col, row, []]], seen = new Set([col + row * COLS]);
  for (const [c, r, path] of frontier) {
    for (const [dx, dy, dir] of steps) {
      const x = c + dx, y = r + dy, tile = field[x]?.[y];
      if (!tile?.fault || tile.ore || tile.hazard || tile.cave || seen.has(x + y * COLS)) continue;
      frontier.push([x, y, [...path, dir]]);
      seen.add(x + y * COLS);
    }
  }
  return frontier.at(-1)[2];
}

function start(typeId, saved = {}) {
  const state = createGameState(47), bus = createBus();
  const rig = Object.create(drill);
  const ctx = { state, bus, helpers: {}, registry: { get: () => null } };
  state.playerId = 1;
  state.player.credits = 300;
  state.player.cargo = { items: {}, usedVolume: 0, capVolume: 100, capMass: 100 };
  state.player.miningBeam = { tierId: 'beam_mk1', dps: 18 };
  state.entities.set(1, { id: 1, type: 'ship', hull: 100, hullMax: 100, data: {} });
  const rock = { id: 47, type: 'asteroid', data: { typeId, yieldU: 18, ...saved } };
  state.entities.set(47, rock);
  Object.create(cargo).init(ctx);
  rig.init(ctx);
  assert.ok(rig.begin(rock.id));
  assert.equal(state.drill.boreFamily, typeId);
  const d = state.drill;
  function move(dir) {
    const { col, row } = d.avatar;
    for (let tick = 0; tick < 900; tick++) {
      rig.tickInput({ [dir]: true }, 1 / 60, { cruise: true });
      if (d.avatar.col !== col || d.avatar.row !== row) return;
    }
    assert.fail(`stuck at ${col},${row} going ${dir}`);
  }
  return { rig, d, rock, state, move, bus };
}

test('the starter rover cuts faster on the same path, can take ore or stop at gas, and retains its tunnel', () => {
  const reverse = { down: 'up', up: 'down', right: 'left', left: 'right' };
  for (const typeId of families) {
    const { field, cut } = boards(47, typeId);
    const face = typeId === 'ast_rare_exotic' ? t => t.cave
      : ['ast_icy', 'ast_gas_cloud'].includes(typeId) ? t => t.hazard : t => t.ore;
    const { path, dir, col, row } = walkToFace(field, cut, face);
    const route = followFault(field, col, row);
    assert.ok(route.length >= 4, typeId);
    const trip = [...path, ...route, ...route.slice().reverse().map(s => reverse[s])];
    const prior = start(typeId, { boreFamily: typeId, boreSeed: 47 });
    for (const step of trip) prior.move(step);
    prior.rig.end();
    const { rig, d, rock, state, move, bus } = start(typeId);
    const breaks = [];
    bus.on('drill:break', e => breaks.push([e.col, e.row]));
    for (const step of trip) move(step);
    assert.ok(d.sessionElapsed < prior.d.sessionElapsed, typeId);
    assert.deepEqual([d.avatar.col, d.avatar.row], [col, row]);
    assert.ok(breaks.some(([x, y]) => x === col && y === row));
    assert.equal(d.gasHits, 0);
    const ring = () => contactProfile(d.field, col, row, COLS, ROWS);
    if (typeId === 'ast_common_rock') {
      const intact = ring().ores.cmdty_ore_iron;
      move(dir);
      assert.ok(state.player.cargo.items.cmdty_ore_iron > 0);
      assert.equal(ring().ores.cmdty_ore_iron || 0, intact - 1, 'taking iron costs one future extractor contact');
    } else if (typeId === 'ast_icy' || typeId === 'ast_gas_cloud') {
      rig.tickInput({ [dir]: true }, 1 / 60, { cruise: true });
      assert.ok(d.gasGuard, 'the fault ends at a live gas warning');
      const intact = ring().gas;
      assert.ok(intact > 0);
      if (typeId === 'ast_gas_cloud') {
        const target = d.gasGuard;
        const debits = [];
        bus.on('economy:chargeCredits', e => debits.push(e.amount));
        assert.ok(rig.armCharge());
        rig.cycleChargePayload();
        assert.equal(rig.cycleChargePayload(), 'vent');
        rig.setChargeAim(target.col, target.row);
        assert.ok(rig.plantCharge());
        for (let i = 0; i < 60; i++) rig.tickInput({}, 1 / 60);
        assert.deepEqual(debits, [90]);
        assert.ok(d.field[target.col][target.row].vented);
        assert.ok(ring().gas < intact, 'venting opens the way and costs gas contacts');
      }
      assert.equal(d.gasHits, 0);
    }
    rig.end();
    const resume = start(typeId, structuredClone(rock.data));
    assert.deepEqual([resume.d.avatar.col, resume.d.avatar.row], [d.avatar.col, d.avatar.row]);
    assert.equal(resume.d.field[col][row].type, 'empty');
    assert.equal(resume.rock.data.boreFamily, rock.data.boreFamily);
    resume.rig.end();
  }
});

test('the live 3D fault tint stands out on every host stone and the lens calls it Cracked', () => {
  for (const typeId of families) {
    const { old, field, cut } = boards(47, typeId);
    const stone = new Color(...worksHostStone(typeId));
    for (const [c, r] of cut) {
      const tile = field[c][r];
      const lens = tileLensModel({ tile });
      assert.ok(lens.chips.some(chip => chip.id === 'fault' && chip.text === 'Cracked'));
      assert.match(lens.body, /^Fast cut/);
      const preview = tileLensModel({ tile, cutPreview: { contactsLost: 1 } });
      assert.match(preview.body, /1 contact/, 'a real loss overrides the general tip');
      const before = applyWorksGeologyTint(old[c][r], stone.clone());
      const after = applyWorksGeologyTint(tile, stone.clone());
      for (const key of ['r', 'g', 'b']) assert.ok(after[key] < before[key] * .7, key);
      const ceiling = applyWorksGeologyTint({ ...tile, cracked: true }, stone.clone());
      assert.ok(ceiling.r > after.r, 'collapse warning still wins over the route');
    }
  }
});
