import test from 'node:test';
import assert from 'node:assert/strict';
import { createCapitalBossFight } from '../src/combat/capitalBossScore.js';
import { buildCapitalBossRecord } from '../src/systems/capitalBossRecord.js';
import { requireCapitalBossEncounter } from '../src/data/encounters/capital-boss.js';
import { drawCapitalWarning } from '../src/presentation/capitalBossPresentation.js';

function scene(encounterId, hull = 60) {
  const fight = createCapitalBossFight({ encounterId, fightId: `f-${encounterId}`, bossId: 2, targetId: 1 });
  fight.started = true;
  const boss = { id: 2, alive: true, hull, hullMax: 100, radius: 20, pos: { x: 300, z: 0 }, rot: 0 };
  return { fight, boss, state: { playerId: 1, entities: new Map([[2, boss]]) } };
}
const fresh = () => ({ id: null, name: '', hull: 0, hullMax: 0, plates: [], winMeter: 'hull' });

test('a pooled boss record equals the fresh record for plated, torn and ledger-less fights, and null with no boss', () => {
  const out = fresh();
  const { fight, state } = scene('capital_boss_tollman');
  const a = buildCapitalBossRecord(state, fight, out);
  assert.deepEqual(a, buildCapitalBossRecord(state, fight));
  assert.ok(a.plates.length >= 2);
  assert.strictEqual(a, out);

  const plates = out.plates;
  const first = plates[0];
  const b = buildCapitalBossRecord(state, fight, out);
  assert.strictEqual(b, a, 'two pooled calls return the same record');
  assert.strictEqual(b.plates, plates, 'and the same plates array');
  assert.strictEqual(b.plates[0], first, 'and the same pip objects');

  fight.plates[0].attached = false;
  assert.deepEqual(buildCapitalBossRecord(state, fight, out), buildCapitalBossRecord(state, fight));
  assert.equal(out.plates[0].attached, false);

  fight.plates = null;
  assert.deepEqual(buildCapitalBossRecord(state, fight, out), buildCapitalBossRecord(state, fight));
  assert.equal(out.plates.length, 0);
  assert.equal(out.plates, plates);

  const spec = requireCapitalBossEncounter('capital_boss_tollman');
  fight.plates = [{ id: spec.plates[0].id, attached: true }];
  assert.deepEqual(buildCapitalBossRecord(state, fight, out), buildCapitalBossRecord(state, fight));
  assert.equal(out.plates.length, 0, 'a partial ledger draws no pips');

  assert.equal(buildCapitalBossRecord({ entities: new Map() }, fight, out), null);
  assert.equal(buildCapitalBossRecord(state, null, out), null);
});

test('a plate-less boss pools to the same record as the fresh read', () => {
  const out = fresh();
  const { fight, state } = scene('capital_boss_hulk', 40);
  assert.deepEqual(buildCapitalBossRecord(state, fight, out), buildCapitalBossRecord(state, fight));
});

test('telegraph outlines are built once per shape', () => {
  const shape = { kind: 'lane', a: { x: 0, z: 0 }, b: { x: 100, z: 0 }, radius: 10 };
  const warning = { startedAt: 0, fireAt: 40, endAt: 80, shapes: [shape] };
  const firstMove = [];
  let rec = firstMove;
  const ctx = {
    save() {}, restore() {}, beginPath() {}, closePath() {}, fill() {}, stroke() {},
    moveTo(x, y) { rec.push([x, y]); }, lineTo(x, y) { rec.push([x, y]); },
  };
  const project = (p) => ({ x: p.x, y: p.z });
  drawCapitalWarning(ctx, warning, 10, project);
  assert.ok(firstMove.length > 4);
  shape.radius = 50; // a built outline is reused: a cast shape never changes, so the cache is keyed by shape
  const second = [];
  rec = second;
  drawCapitalWarning(ctx, warning, 11, project);
  assert.deepEqual(second, firstMove, 'the second frame reads the cached outlines');
});
