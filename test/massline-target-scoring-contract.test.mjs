// Contract tests for Massline target scoring: the live intent scorer (rankMasslineIntent) and its
// physical gates. Pins:
//   • exact-target selection by aim; targets outside the aim cone do not score;
//   • obstruction and ownership GATES ('blocked' / 'protected'), ally damping;
//   • no locked-weapon aim coupling, structurally and behaviorally;
//   • the module stays clock-free and RNG-free, and only sanctioned files import it.
//
// Self-contained fixtures; no live catalog imports. No wall clock, no ambient RNG, no DOM.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { rankMasslineIntent } from '../src/combat/masslineTargetScoring.js';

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

// ── §9 consumer discipline ─────────────────────────────────────────────────────────────────────

// The module specifier as it appears inside an import/export-from/dynamic-import/require. Matching
// the SPECIFIER (a quoted string in a module-resolution position) rather than the bare filename is
// the whole point: this assertion is about the module GRAPH, not about who is allowed to say the
// word. See the note on the test below.
const SCORING_SPECIFIER = String.raw`['"][^'"]*masslineTargetScoring(?:\.js)?['"]`;
const IMPORT_FORMS = [
  // `import ... from '<spec>'` and `export ... from '<spec>'` (incl. multi-line binding lists).
  new RegExp(String.raw`\bfrom\s*${SCORING_SPECIFIER}`),
  // Bare side-effect import: `import '<spec>'`.
  new RegExp(String.raw`\bimport\s*${SCORING_SPECIFIER}`),
  // Dynamic import and CJS require.
  new RegExp(String.raw`\bimport\s*\(\s*${SCORING_SPECIFIER}`),
  new RegExp(String.raw`\brequire\s*\(\s*${SCORING_SPECIFIER}`),
];

test('T03 §9: only the sanctioned consumers import this module', () => {
  // The rung-07 check script and the T04 tether latch are the sanctioned importers. A new importer
  // appearing is a wiring decision for T04+, not an accident this suite lets pass.
  const allowed = new Set([
    'scripts/check-massline-target-scoring.mjs',
    // T04 (w2/t04-latch-eligibility): the tether latch is the first sanctioned runtime consumer
    // of the T03 axes — eligibility + ranking with readable denial reasons.
    'src/systems/tetherGameplay.js',
    // B7 feel-bench scenario: a measurement instrument, not a wiring consumer — it imports only
    // MASSIVE_ANCHOR_MIN_MASS to size the static anchor prop the ship swings around.
    'scripts/lib/bench/scenarios/feel.rope_swing_release.mjs',
    // 82e3e70341 ("One selection"): targetSelect imports only
    // MASSIVE_ANCHOR_MIN_MASS so Shift-Tab never selects a massive anchor
    // asteroid. Constant-only, like the feel-bench importer; it does not call
    // the scorer, so no gun-side steering of massline choice returns.
    'src/combat/targetSelect.js',
    // 3c8cceb4e5: the throw system imports only MASSIVE_ANCHOR_MIN_MASS for
    // throwability-by-mass; constant-only like the entries above.
    'src/systems/masslineThrow.js',
    // 866e2422a8 split the tether latch's acquisition half out of
    // tetherGameplay.js: pointer preview and fixed-tick latch share the
    // scorer so ordering cannot diverge between preview and latch.
    'src/systems/tetherAcquisition.js',
    // 3eb21c9efb: hover prompts match the F latch, so the hover card shares
    // the rank scratch the latch uses.
    'src/ui/worldObjectInteraction.js',
    // 1e809e0548: Foundry first-screen evidence imports only
    // MASSIVE_ANCHOR_MIN_MASS to check live throwable mass.
    'scripts/lib/foundryFirstScreenEvidence.mjs',
    // a104902dc8: game-graph module manifest entry (a string list, not a
    // call-graph import) recording the scorer in the shipped graph.
    'src/ui/gameGraphModules.js',
  ]);
  // src/combat/autoTargetMode.js was sanctioned for rung 08's pickMasslineAutoTarget(). That picker
  // wrote the GUN variable (state.player.targetId) from a LATCH decision, was never called from
  // src/, and has been deleted; scored acquisition is owned by the tether itself. Its entry is
  // REMOVED rather than left as a dormant permission, because the gunnery module is the one file
  // whose re-coupling this module's header (masslineTargetScoring.js:39-41) forbids by name:
  // "a locked gun must never steer massline target choice".
  //
  // DETECTOR, and why it is not a substring scan. This assertion used to fire on any file whose
  // text contained the string "masslineTargetScoring", which made it red on two comments that only
  // CITE the module as documentation — src/data/massSeed.js:48 ("… masslineTargetScoring.js,
  // MASSIVE_ANCHOR_MIN_MASS = 1800") and src/systems/massSeed.js:215 ("Massline scoring contract
  // seam (…)"). Neither imports anything; both are exactly the kind of cross-reference that makes
  // this contract legible, and the suite was punishing them. It matches import/export-from/dynamic
  // import/require specifiers now, which is what "imports this module" means. The allowlist and the
  // failure it produces for a real new importer are unchanged.
  const found = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) { if (!/node_modules|\.git/.test(p)) walk(p); continue; }
      if (!/\.(js|mjs)$/.test(name)) continue;
      if (p.endsWith('masslineTargetScoring.js')) continue;
      const text = readFileSync(p, 'utf8');
      if (IMPORT_FORMS.some((re) => re.test(text))) {
        found.push(relative(root, p).replace(/\\/g, '/'));
      }
    }
  };
  const root = fileURLToPath(new URL('..', import.meta.url));
  walk(join(root, 'src'));
  walk(join(root, 'scripts'));
  for (const f of found) {
    assert.ok(allowed.has(f), `unsanctioned importer: ${f}`);
  }
  // Non-vacuity: the detector must still SEE the sanctioned importers. A regex that matched nothing
  // would pass this test forever.
  assert.ok(found.includes('src/systems/tetherGameplay.js'),
    'detector must find the live latch importer');
  assert.ok(found.includes('scripts/check-massline-target-scoring.mjs'),
    'detector must find the rung-07 check script');
  // And it must not be reading prose: both massSeed files cite the module by path in a comment.
  assert.ok(!found.includes('src/data/massSeed.js') && !found.includes('src/systems/massSeed.js'),
    'a comment citing the module by path is not an import');
});
