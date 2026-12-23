// fh2-feel-frame-27-lock-sweep-break-audio-twin — locking on has a sound: sweep, thunk, break.
//
// The producer is the live target reticle (createTargetReticle -> resolveSelectionSigil over a
// real presented frame record, the same rig selection-circle-follows-frame.test.mjs drives).
// Each reticle transition must fire exactly one cue through onLockCue: 'sweep' as the core flies
// out, 'land' once when the sigil blooms at the end of the sweep, 'break' once when the lock
// lets go — and never again while the same lock is merely held.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import { createTargetReticle } from '../src/render/targetReticle.js';
import {
  LOCK_CUE_GAINS,
  LOCK_CUE_RECIPES,
  combatVerbRecipe,
  verbCueCoverage,
  verbCueDispatchIds,
} from '../src/audio/combatVerbCues.js';
import { RECIPES } from '../src/data/audioRecipes.js';
import { SAMPLE_MANIFEST, resolveSampleBinding } from '../src/audio/sampleLibrary.js';
import { resolveAudioCueRecipeId } from '../src/audio/audioSystem.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localize = (x, z, out) => { out.x = x; out.z = z; return out; };
const STEP = 1 / 60;
const flight = { on: true };

globalThis.window = globalThis.window || { innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1 };
globalThis.document = {
  body: { classList: { contains: (name) => flight.on && name === 'sf-flight-pointer' } },
};

function makeRig() {
  const cues = [];
  const e9 = { id: 9, alive: true, radius: 10, team: 'raiders', type: 'fighter', pos: { x: 100, z: 50 } };
  const e10 = { id: 10, alive: true, radius: 12, team: 'raiders', type: 'fighter', pos: { x: -80, z: 40 } };
  const entities = new Map([[9, e9], [10, e10]]);
  const state = {
    player: { id: 1, team: 'player', targetId: 9, targetKind: 'hostile' },
    entities,
    settings: { video: {}, accessibility: {} },
    render: {
      frameRecord: {
        frame: 1, alpha: 1,
        presented: (id, out) => {
          const e = entities.get(id);
          if (!e) return null;
          out.x = e.pos.x; out.z = e.pos.z; out.rot = 0;
          return out;
        },
      },
    },
  };
  const mouse = new EventTarget();
  const reticle = createTargetReticle({
    scene: new THREE.Scene(),
    eventTarget: mouse,
    raycast: (ndc, out) => { out.x = ndc.x * 100; out.z = -ndc.y * 80; return out; },
    onLockCue: (phase, info) => cues.push({ phase, id: info && info.id }),
  });
  let wallT = 0;
  const run = (n = 1, reduced = false) => {
    for (let i = 0; i < n; i++) {
      wallT += STEP;
      reticle.update(state, localize, { wallDt: STEP, wallT, reduced });
    }
  };
  const lockOn = (id) => { state.player.targetId = id; state.player.targetKind = 'hostile'; };
  const dropLock = () => { state.player.targetId = null; state.player.targetKind = null; };
  // The hand is already on the mouse, with nothing marked.
  dropLock();
  const move = new Event('mousemove'); move.clientX = 500; move.clientY = 400; mouse.dispatchEvent(move);
  run(2);
  lockOn(9);
  return { cues, state, reticle, run, lockOn, dropLock };
}

test('a lock sweeps once, lands once when the sigil blooms, breaks once on release, then can lock again', () => {
  flight.on = true;
  const { cues, reticle, run, lockOn, dropLock } = makeRig();

  run(1);
  assert.deepEqual(cues, [{ phase: 'sweep', id: 9 }], 'the new lock sweeps as the core flies out');

  run(4); // mid-sweep (0.15 s at 60 fps is nine frames): no land yet, no repeated sweep
  assert.deepEqual(cues, [{ phase: 'sweep', id: 9 }]);

  run(10); // sweep completes: the sigil bloom lands exactly once
  assert.deepEqual(cues, [{ phase: 'sweep', id: 9 }, { phase: 'land', id: 9 }]);

  run(30); // holding the same lock for half a second says nothing more
  assert.equal(cues.length, 2, 'no repeat on the same lock');

  dropLock();
  run(1);
  assert.deepEqual(cues.at(-1), { phase: 'break', id: 9 }, 'letting go is one dry tick as the sigil retracts');
  run(10);
  assert.equal(cues.length, 3, 'the break does not repeat while unlocked');

  lockOn(9); // a fresh lock on the same hull is a fresh transition
  run(14);
  assert.deepEqual(cues.slice(3), [{ phase: 'sweep', id: 9 }, { phase: 'land', id: 9 }]);
  reticle.dispose();
});

test('switching or dropping mid-sweep never lands the old lock; reduced and pad play land only', () => {
  flight.on = true;

  const sw = makeRig();
  sw.run(3);
  assert.deepEqual(sw.cues, [{ phase: 'sweep', id: 9 }]);
  sw.lockOn(10); // Tab again before the first sweep arrives
  sw.run(14);
  assert.deepEqual(sw.cues, [
    { phase: 'sweep', id: 9 },
    { phase: 'sweep', id: 10 },
    { phase: 'land', id: 10 },
  ], 'the interrupted lock never lands; the new one sweeps then lands once');
  sw.reticle.dispose();

  const mid = makeRig();
  mid.run(3);
  mid.dropLock();
  mid.run(12);
  assert.deepEqual(mid.cues, [
    { phase: 'sweep', id: 9 },
    { phase: 'break', id: 9 },
  ], 'dropping mid-sweep breaks without a land');
  mid.reticle.dispose();

  const red = makeRig();
  red.run(4, true); // reduced motion: no flight to hear, the sigil just blooms
  assert.deepEqual(red.cues, [{ phase: 'land', id: 9 }]);
  red.dropLock();
  red.run(2, true);
  assert.deepEqual(red.cues, [{ phase: 'land', id: 9 }, { phase: 'break', id: 9 }]);
  red.reticle.dispose();

  flight.on = false; // pad / stick play: no pointer, no sweep visual, lock still lands
  try {
    const pad = makeRig();
    pad.run(4);
    assert.deepEqual(pad.cues, [{ phase: 'land', id: 9 }]);
    pad.run(20);
    assert.equal(pad.cues.length, 1, 'held pad lock does not repeat');
    pad.dropLock();
    pad.run(2);
    assert.deepEqual(pad.cues, [{ phase: 'land', id: 9 }, { phase: 'break', id: 9 }]);
    pad.reticle.dispose();
  } finally {
    flight.on = true;
  }
});

test('each lock cue names a live recipe with a designed sample, owned by the reticle route', () => {
  const recipeIds = new Set(RECIPES.map((r) => r.id));
  const coverage = new Map(verbCueCoverage().map((row) => [row.id, row]));
  const dispatch = verbCueDispatchIds();

  for (const phase of ['sweep', 'land', 'break']) {
    const recipe = LOCK_CUE_RECIPES[phase];
    assert.equal(combatVerbRecipe(`lock:${phase}`), recipe, `lock:${phase} names its voice in the verb table`);
    assert.ok(recipeIds.has(recipe), `${recipe} is a live recipe`);
    assert.ok(LOCK_CUE_GAINS[phase] > 0 && LOCK_CUE_GAINS[phase] < 1, `lock:${phase} has a sane gain`);

    const binding = resolveSampleBinding(recipe);
    assert.ok(binding, `${recipe} resolves a sample binding`);
    assert.equal(binding.sampleId, `lock_${phase}`);
    const entry = SAMPLE_MANIFEST.get(binding.sampleId);
    assert.ok(entry, `lock_${phase} is in the sample manifest`);
    const file = path.join(ROOT, entry.file);
    assert.ok(existsSync(file), `${entry.file} exists`);
    assert.ok(statSync(file).size < 60 * 1024, `${entry.file} stays under 60 KB`);
    assert.ok(Math.abs(entry.seconds - { sweep: 0.11, land: 0.07, break: 0.045 }[phase]) < 0.005);

    // The live route: vfx emits `audio:cue` {id: recipe}; audioSystem resolves a literal
    // recipe id to itself, so the reticle's phases reach play() with no second hop.
    assert.equal(resolveAudioCueRecipeId(recipe), recipe, `${recipe} resolves through the audio:cue seam`);

    const row = coverage.get(`lock:${phase}`);
    assert.ok(row, `lock:${phase} has a coverage row`);
    assert.equal(row.dispatcher, 'owner', 'the reticle route owns it; the table must not double it');
    assert.match(row.owner, /targetReticle/);
    assert.equal(dispatch.includes(`lock:${phase}`), false, 'not in the table dispatch list');
  }
});
