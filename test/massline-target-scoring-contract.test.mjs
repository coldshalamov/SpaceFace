// The Rope follows the submitted pointer, even while the gun leads another ship.
// Exercise both owners on the same bodies, including the frame after a miss.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rankMasslineIntent, MASSIVE_ANCHOR_MIN_MASS } from '../src/combat/masslineTargetScoring.js';
import { isFlungRelease } from '../src/combat/masslinePayload.js';
import { resolveAimPoint } from '../src/combat/aimPoint.js';
import { buildAcquisitionSnapshot } from '../src/systems/tetherAcquisition.js';

const P = () => ({ pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 });
const T = (id, x, z, { vx = 0, vz = 60, mass = 500 } = {}) => ({
  id, pos: { x, z }, vel: { x: vx, z: vz }, mass, radius: 10,
});
const AIM = () => ({ active: true, point: { x: 200, z: 0 } });
const rank = (candidates, opts = {}) => rankMasslineIntent(P(), candidates, { maxRange: 390, aim: AIM(), ...opts });
const find = (ranked, id) => ranked.find((r) => r.id === id);

test('the target under the cursor outranks an identical target off to the side; the far and out-of-cone ones do not score', () => {
  const ranked = rank([T('off', 200, 90), T('on', 200, 0), T('far', 500, 0), T('side', 0, 200)]);
  assert.equal(ranked[0].id, 'on');
  assert.equal(find(ranked, 'far').rating, 'out');
  assert.equal(find(ranked, 'side').rating, 'out');
  assert.equal(find(ranked, 'side').score, 0);
});

test('obstruction gates to blocked; own/station gate to protected; ally is damped but eligible', () => {
  const clear = T('clear', 200, 0);
  const walled = T('walled', 200, 0);
  const ranked = rank([clear, walled], { isObstructed: (t) => t.id === 'walled' });
  assert.equal(ranked[0].id, 'clear');
  assert.equal(find(ranked, 'walled').score, 0);
  assert.equal(find(ranked, 'walled').rating, 'blocked');

  for (const kind of ['own', 'station']) {
    const rec = find(rank([clear], { ownershipOf: () => kind }), 'clear');
    assert.equal(rec.score, 0, `${kind} must gate`);
    assert.equal(rec.rating, 'protected', `${kind} rating`);
  }

  const ownership = { h: 'hostile', n: 'neutral', al: 'ally' };
  const mixed = rank([T('h', 200, 0), T('n', 200, 0), T('al', 200, 0)], {
    ownershipOf: (t) => ownership[t.id], isHostile: (t) => t.id === 'h',
  });
  assert.ok(find(mixed, 'al').score > 0, 'an ally stays eligible (rescue/tow)');
  assert.ok(find(mixed, 'al').score < find(mixed, 'n').score, 'an ally is damped below a neutral');
  assert.ok(find(mixed, 'h').score >= find(mixed, 'n').score, 'a hostile never scores below a neutral');
  // A protected gate wins over obstruction in reporting (most actionable reason first).
  const both = find(rank([clear], { ownershipOf: () => 'station', isObstructed: () => true }), 'clear');
  assert.equal(both.rating, 'protected');
});

test('identical calls are byte-identical and inputs are never mutated', () => {
  const candidates = [T('a', 200, 0), T('b', 150, 30), T('c', 300, -20)];
  const aim = AIM();
  const before = JSON.stringify({ candidates, aim });
  const one = JSON.stringify(rankMasslineIntent(P(), candidates, { maxRange: 390, aim }));
  const two = JSON.stringify(rankMasslineIntent(P(), candidates, { maxRange: 390, aim }));
  assert.equal(one, two);
  assert.equal(JSON.stringify({ candidates, aim }), before, 'inputs must not be mutated');
});

test('weapon-aim style inputs are structurally absent and behaviorally inert', () => {
  const targets = [T('t', 200, 0)];
  const base = JSON.stringify(rank(targets));
  const polluted = JSON.stringify(rank(targets, {
    weaponAim: { x: -1, z: 0 }, lockOnId: 'someone', crosshair: { x: 5, z: 5 }, aimPoint: { x: 9, z: 9 },
  }));
  assert.equal(polluted, base, 'unknown aim-flavored opts change nothing');

  const src = readFileSync(new URL('../src/combat/masslineTargetScoring.js', import.meta.url), 'utf8');
  for (const banned of ['weaponAim', 'lockOn', 'crosshair', 'state.player.targetId']) {
    assert.ok(!src.includes(banned), `module source must not reference ${banned}`);
  }
});

// ── §8 purity statics ──────────────────────────────────────────────────────────────────────────

test('T03 §8: module source is clock-free, RNG-free, DOM-free, NUL-free', () => {
  const src = readFileSync(new URL('../src/combat/masslineTargetScoring.js', import.meta.url), 'utf8');
  for (const banned of ['Math.random', 'Date.now', 'performance.now', 'new Date(', 'setTimeout',
    'setInterval', "from 'three'", 'document.', 'window.']) {
    assert.ok(!src.includes(banned), `source must not contain ${banned}`);
  }
  assert.equal(src.split(String.fromCharCode(0)).length - 1, 0, 'no raw NUL bytes');
});

test('the Rope takes a painted rock across the gun lock and leaves an empty or stale pick empty', () => {
  const pilot = { ...P(), id: 1, radius: 9, alive: true, type: 'ship', team: 0 };
  const enemy = { ...T(2, 120, 0), type: 'ship', team: 1, alive: true };
  const rock = { ...T(3, 0, 140), occupantGeneration: 8, type: 'asteroid', alive: true };
  const state = {
    playerId: pilot.id, player: { targetId: enemy.id, targetKind: 'hostile' },
    entities: new Map([pilot, enemy, rock].map(e => [e.id, e])),
    input: { aimWorld: enemy.pos },
  };
  const host = { helpers: { isMasslineObstructed: () => false } };
  const press = (pickId, pickGeneration) => buildAcquisitionSnapshot(host, pilot, { maxLength: 390 },
    state, { turn: 0, dir: { x: 1, z: 0 } }, null, { ...rock.pos, active: true, pickId, pickGeneration });
  const aim = resolveAimPoint(state);
  assert.equal(aim.targetId, enemy.id);
  assert.equal(aim.kind, 'hostile');
  const painted = press(rock.id, rock.occupantGeneration);
  assert.equal(painted.denial, null);
  assert.equal(painted.context.forceId, rock.id);
  assert.equal(painted.ranked[0].id, rock.id);
  assert.equal(press(null, null).denial, 'no-target');
  assert.equal(press(rock.id, rock.occupantGeneration - 1).denial, 'target-lost');
  assert.deepEqual(resolveAimPoint(state), aim, 'F leaves the gun on its original target');
});

test('the same moving rock crosses from ammunition to anchor at the scoring mass', () => {
  const rock = { ...T(3, 100, 0, { mass: MASSIVE_ANCHOR_MIN_MASS - 1 }), type: 'asteroid' };
  assert.equal(isFlungRelease({}, rock), true);
  rock.mass++;
  assert.equal(isFlungRelease({}, rock), false);
});
