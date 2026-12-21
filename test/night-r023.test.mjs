// R023 (shockShell trace sites): update() L237 and reproject() L253 needsUpdate bumps.
// Trial shape: first draw, unchanged frame, transitions (hold/release/rewrite), detach
// (dispose), slot reuse, and device replacement (fresh ShockShell = fresh attribute objects).
//
// Honest seams: attr.version is the ONLY signal the renderer consumes — THREE increments it
// on needsUpdate=true (three.core.js BufferAttribute L17051/L17069-71) and WebGLAttributes
// uploads iff its cached version lags (three.module.js L271), bufferSubData over the handed
// ranges (L199-204) or the whole array when ranges are empty (L148-151). First render (or a
// new renderer/device, or re-creation after geometry.dispose removes the cache entry,
// three.module.js L4135-47/L226-39) uploads the FULL array via createBuffer (L267-269/L75)
// regardless of version/ranges — and createBuffer (L66-139) does NOT clear updateRanges, so
// ranges handed before the first draw stay outstanding until a later version-lagged
// updateBuffer merges/uploads them and clears (L199-208). Node has no GL context: this test
// counts version bumps and handed ranges. consumed() below models ONLY that updateBuffer
// clear (L208); calling it after a first handoff models the reachable state after a later
// bumped updateBuffer upload cleared the ranges, NOT first-draw createBuffer consumption
// (which never clears). reproject() always-bumps (clear + range + bump, pending[0]
// cleared, handedHw[0] = highWater): the old absorbed-skip saved one upload only when
// every shifted slot was float32-absorbed (|coord| >= 2^25), unreachable for live
// floating-origin coords, and there the always-bump merely uploads identical bytes
// redundantly (one extra attr0 upload, same GPU bytes). GPU byte equivalence itself
// is derived from those vendor lines, not executed here. The pending-sA reproject
// case below pins that the always-bump clears pending[0] (no double-bump in update).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ShockShell, shellSpec } from '../src/render/vfx/kit/shockShell.js';

const vers = (s) => s.attrs.map((a) => a.version);
const ranges = (s) => s.attrs.map((a) => a.updateRanges.map((r) => ({ start: r.start, count: r.count })));
const spec = (over = {}) => Object.assign(shellSpec(), over);
const mk = () => new ShockShell(new THREE.Scene(), { capacity: 4 });
function consumed(s) { for (const a of s.attrs) a.clearUpdateRanges(); } // models ONLY updateBuffer's post-upload clear (vendor L208); first-draw createBuffer never clears — see header

test('first draw handoff bumps every attribute once; unchanged frames and identical rewrites bump nothing', () => {
  const s = mk();
  assert.deepEqual(vers(s), [0, 0, 0, 0]);
  s.update(0);
  assert.deepEqual(vers(s), [0, 0, 0, 0], 'clean update bumps nothing (baseline parity)');
  assert.equal(s.emit(spec({ x: 10 })), 0);
  assert.deepEqual(vers(s), [0, 0, 0, 0], 'emit itself bumps nothing; update() hands off');
  s.update(0);
  assert.deepEqual(vers(s), [1, 1, 1, 1]);
  assert.deepEqual(ranges(s), [
    [{ start: 0, count: 4 }], [{ start: 0, count: 4 }],
    [{ start: 0, count: 4 }], [{ start: 0, count: 4 }],
  ], 'baseline full-prefix range (0, highWater*4) per attribute — never narrowed');
  s.update(0);
  assert.deepEqual(vers(s), [1, 1, 1, 1], 'unchanged frame: no writes, no bumps');
  s.update(0.31); // slot 0 expires (end 0.3 < 0.31) so _free reuses it
  assert.equal(s.emit(spec({ x: 10 })), 0, 'slot reuse with the identical spec');
  s.update(0.31);
  assert.deepEqual(vers(s), [1, 1, 1, 1], 'bit-identical rewrite inside the handed range elides all four bumps');
  assert.equal(s.arrays[0][0], 10);
  s.dispose();
});

test('hold transitions: unchanged hold writes nothing; alpha-only rewrite uploads only sC; position-only rewrite uploads only sA; release() uploads only the attribute it touched', () => {
  const s = mk();
  s.update(2);
  assert.equal(s.hold('k', spec({ x: 5, z: -3, to: 20, alpha: 0.8 })), 0);
  s.update(2);
  assert.deepEqual(vers(s), [1, 1, 1, 1]);
  s.hold('k', spec({ x: 5, z: -3, to: 20, alpha: 0.8 }));
  s.update(2);
  assert.deepEqual(vers(s), [1, 1, 1, 1], 'unchanged hold: pre-existing guard skips _write entirely');
  consumed(s);
  s.hold('k', spec({ x: 5, z: -3, to: 20, alpha: 0.4 }));
  s.update(2);
  assert.deepEqual(vers(s), [1, 1, 2, 1], 'alpha-only rewrite: only attrs[2] (sC) bumps');
  assert.equal(s.arrays[2][3], Math.fround(0.4));
  consumed(s);
  s.hold('k', spec({ x: 6, z: -3, to: 20, alpha: 0.4 })); // position-only move (hold guard L233-235 -> _write: cA only, _write L201)
  s.update(2);
  assert.deepEqual(vers(s), [2, 1, 2, 1], 'position-only rewrite: only attrs[0] (sA) bumps');
  assert.deepEqual(s.attrs.map((a) => a.updateRanges.length), [1, 0, 0, 0], 'position-only: sB/sC/sD elide (mirror of the alpha-only case above)');
  assert.equal(s.arrays[0][0], 6);
  consumed(s);
  s.release('k', true);
  assert.equal(s.arrays[2][3], 0, 'immediate release zeroes sC alpha (baseline CPU write)');
  s.update(2);
  assert.deepEqual(vers(s), [2, 1, 3, 1], 'release-immediate touches only sC: only attrs[2] bumps');
  assert.deepEqual(s.attrs.map((a) => a.updateRanges.length), [0, 0, 1, 0]);
  s.dispose();
});

test('release() without immediate touches only sB life', () => {
  const s = mk();
  s.update(2);
  s.hold('k', spec({ x: 5, to: 20 }));
  s.update(2.5);
  assert.deepEqual(vers(s), [1, 1, 1, 1]);
  consumed(s);
  s.release('k', false); // sB life: 1e6 -> max(0.3, 2.5 - 2 + 0.25) = 0.75
  assert.equal(s.arrays[1][2], Math.fround(0.75));
  s.update(2.5);
  assert.deepEqual(vers(s), [1, 2, 1, 1], 'only attrs[1] (sB) bumps');
  s.dispose();
});

test('multi-slot highWater 3: handed ranges are (0, highWater*4) per pending attribute; slot0, slot2 and reproject changes upload the full prefix', () => {
  const s = mk();
  s.update(2);
  assert.equal(s.hold('a', spec({ x: 1, z: 0, to: 10, alpha: 0.9 })), 0);
  assert.equal(s.hold('b', spec({ x: 2, z: 0, to: 11, alpha: 0.9 })), 1);
  assert.equal(s.hold('c', spec({ x: 3, z: 0, to: 12, alpha: 0.9 })), 2);
  assert.equal(s.highWater, 3);
  s.update(2); // update L271-279: per pending attr clear+addUpdateRange(0, highWater*4=12)+bump, _handedHw[k]=3
  assert.deepEqual(vers(s), [1, 1, 1, 1]);
  assert.deepEqual(ranges(s), [
    [{ start: 0, count: 12 }], [{ start: 0, count: 12 }],
    [{ start: 0, count: 12 }], [{ start: 0, count: 12 }],
  ], 'hw=3: every pending attribute hands (0, highWater*4)=(0,12) — a (0,4) or per-slot/per-attr narrowed range strands choir slots 1-2');
  consumed(s);
  s.hold('a', spec({ x: 7, z: 0, to: 10, alpha: 0.9 })); // slot0 position-only: _write cA only (L201), i=0 < _handedHw 3
  s.update(2);
  assert.deepEqual(vers(s), [2, 1, 1, 1], 'slot0 position-only at hw=3: only sA bumps');
  assert.deepEqual(ranges(s), [[{ start: 0, count: 12 }], [], [], []], 'slot0-only change still hands the full prefix (0,12), not (0,(0+1)*4)=(0,4)');
  assert.equal(s.arrays[0][0], 7);
  consumed(s);
  s.hold('c', spec({ x: 9, z: 0, to: 12, alpha: 0.9 })); // slot2 position-only: _write cA only, i=2 < _handedHw 3
  s.update(2);
  assert.deepEqual(vers(s), [3, 1, 1, 1], 'slot2 position-only at hw=3: only sA bumps');
  assert.deepEqual(ranges(s), [[{ start: 0, count: 12 }], [], [], []], 'slot2 change uploads (0,12) covering floats 8-11 — a (0,4) range would strand slot2');
  assert.equal(s.arrays[0][8], 9);
  consumed(s);
  s.hold('c', spec({ x: 9, z: 0, to: 12, alpha: 0.3 })); // slot2 alpha-only: _write cC only (L203)
  s.update(2);
  assert.deepEqual(vers(s), [3, 1, 2, 1], 'slot2 alpha-only at hw=3: only sC bumps');
  assert.deepEqual(ranges(s), [[], [], [{ start: 0, count: 12 }], []], 'slot2 sC change hands (0,12) per pending attribute');
  assert.equal(s.arrays[2][11], Math.fround(0.3));
  consumed(s);
  s.reproject(1, 0); // reproject L301-306 hands attrs[0] (0, highWater*4) too
  assert.deepEqual(vers(s), [4, 1, 2, 1], 'reproject at hw=3: only sA bumps');
  assert.deepEqual(ranges(s), [[{ start: 0, count: 12 }], [], [], []], 'reproject hands (0,12) at hw=3, not (0,4)');
  assert.equal(s.arrays[0][0], 8);
  assert.equal(s.arrays[0][8], 10);
  s.dispose();
});

test('reproject: zero delta is the baseline early return; a real shift bumps only attrs[0]', () => {
  const s = mk();
  s.emit(spec({ x: 10, z: 20 }));
  s.update(0);
  assert.deepEqual(vers(s), [1, 1, 1, 1]);
  s.reproject(0, 0);
  assert.deepEqual(vers(s), [1, 1, 1, 1], 'zero delta: baseline early return');
  s.reproject(10, -5);
  assert.deepEqual(vers(s), [2, 1, 1, 1], 'changed shift bumps only attrs[0] (sA)');
  assert.equal(s.arrays[0][0], 20);
  assert.equal(s.arrays[0][2], 15);
  assert.deepEqual(ranges(s)[0], [{ start: 0, count: 4 }]);
  s.dispose();
});

test('reproject absorbed but sA change is unhanded (emit, no update yet): baseline bump, then update uploads the rest once', () => {
  const s = mk();
  s.emit(spec({ x: 33554432 }));
  s.reproject(1, 0);
  assert.deepEqual(vers(s), [1, 0, 0, 0], 'pending sA blocks the skip: reproject bumps attrs[0] only');
  s.update(0);
  assert.deepEqual(vers(s), [1, 1, 1, 1], 'each attribute handed off exactly once, latest CPU values');
  assert.deepEqual(ranges(s), [
    [{ start: 0, count: 4 }], [{ start: 0, count: 4 }],
    [{ start: 0, count: 4 }], [{ start: 0, count: 4 }],
  ]);
  s.dispose();
});

test('external highWater reset (PowerFx.clear shape) truncates the handed range; an identical rewrite beyond it re-pends', () => {
  const s = mk();
  s.emit(spec({ x: 20 }));
  // PowerFx.clear() else-branch (powerFx.js:1064-66): ShockShell has no clear(), so it clears
  // held and zeroes highWater only — arrays, end[], dirty and handed ranges are untouched.
  s.held.clear();
  s.highWater = 0;
  assert.equal(s.arrays[0][0], 20, 'reset does not touch CPU arrays');
  s.update(0);
  assert.deepEqual(vers(s), [1, 1, 1, 1], 'handoff at highWater 0 bumps pending attributes with range (0,0) — baseline too');
  assert.deepEqual(ranges(s)[0], [{ start: 0, count: 0 }]);
  consumed(s);
  s.update(0.31);
  assert.equal(s.emit(spec({ x: 20 })), 0, 'identical rewrite of slot 0 after the reset');
  s.update(0.31);
  assert.deepEqual(vers(s), [2, 2, 2, 2], 'rewrite at/beyond handedHw re-pends: baseline upload preserved, no stranded values');
  assert.deepEqual(ranges(s)[0], [{ start: 0, count: 4 }]);
  s.dispose();
});

test('partial-pending clear (PowerFx.clear with only sC pended): interim (0,0) handoff resets only sC handedHw, so an identical rewrite re-pends sC alone', () => {
  const s = mk();
  s.update(2);
  assert.equal(s.hold('k', spec({ x: 5, z: -3, to: 20, alpha: 0.8 })), 0);
  s.update(2);
  assert.deepEqual(vers(s), [1, 1, 1, 1], 'all handed at highWater 1: _handedHw=[1,1,1,1] (update L276)');
  consumed(s);
  s.release('k', true); // pends sC only (release L245-251): alpha 0.8 -> 0, _pending[2]=true, dirty=true; no update yet
  assert.equal(s.arrays[2][3], 0);
  // PowerFx.clear() else-branch (powerFx.js L1064-70) BEFORE the next update: held cleared
  // (the key was already removed by release) and highWater=0 only — _pending/_handedHw/arrays
  // untouched, so _pending=[F,F,T,F], _handedHw=[1,1,1,1], dirty still true.
  s.held.clear();
  s.highWater = 0;
  s.update(2); // interim handoff at hw=0: only pending sC gets (0,0)+bump and _handedHw[2]=0 (update L271-279); sA/sB/sD keep handedHw 1
  assert.deepEqual(vers(s), [1, 1, 2, 1], 'interim (0,0) handoff bumps only the pended sC');
  assert.deepEqual(ranges(s), [[], [], [{ start: 0, count: 0 }], []]);
  consumed(s);
  // Bit-identical rewrite of slot 0 vs CURRENT CPU arrays: post-release alpha 0, hold-forced
  // birth 2 / life 1e6 / mode HOLD(2) (hold L224, L229-235, release L247). _write then computes
  // cA=cB=cC=cD=false (L188-195), so pendings come only from i >= _handedHw[k] (L201-204):
  // sC (0>=0) re-pends, sA/sB/sD (0>=1 false) elide. A shared/global handedHw reset to 0 by
  // the interim handoff would re-pend all four here.
  assert.deepEqual(
    [Array.from(s.arrays[0].slice(0, 4)), Array.from(s.arrays[1].slice(0, 4)),
     Array.from(s.arrays[2].slice(0, 4)), Array.from(s.arrays[3].slice(0, 4))],
    [[5, Math.fround(1.2), -3, 2], [0, 20, 1e6, 2], [1, 1, 1, 0], [2, 0, 0, 0]],
    'premise: the rewrite spec below is bit-identical to current slot-0 CPU values');
  assert.equal(s.emit(spec({ x: 5, z: -3, to: 20, alpha: 0, birth: 2, life: 1e6, mode: 2 })), 0);
  s.update(2);
  assert.deepEqual(vers(s), [1, 1, 3, 1], 'identical rewrite re-pends ONLY sC — a global/shared-handedHw mutant bumps all four');
  assert.deepEqual(ranges(s), [[], [], [{ start: 0, count: 4 }], []], 'only sC handed, at (0, highWater*4)=(0,4) with highWater back to 1');
  s.dispose();
});

test('detach (dispose) then reproject still tracks CPU; device replacement (fresh instance) hands off independently', () => {
  const s = mk();
  s.emit(spec({ x: 10 }));
  s.update(0);
  s.dispose();
  assert.equal(s.mesh.parent, null, 'dispose detaches the mesh (removeFromParent)');
  s.reproject(5, 0);
  assert.equal(s.attrs[0].version, 2, 'changed shift still bumps attrs[0] after detach');
  assert.equal(s.arrays[0][0], 15);
  // Device replacement in the live renderer = a fresh ShockShell: fresh attribute objects are
  // fresh WebGLAttributes WeakMap keys, so first render createBuffers the full CPU array
  // (three.module.js L267-269/L75) whatever the versions say. Node asserts the CPU source
  // and the independent handoff counts; the GL create path is the derived vendor line above.
  const fresh = mk();
  fresh.emit(spec({ x: 15 }));
  fresh.update(0);
  assert.deepEqual(vers(fresh), [1, 1, 1, 1]);
  assert.deepEqual(Array.from(fresh.arrays[0].slice(0, 4)), Array.from(s.arrays[0].slice(0, 4)),
    'same CPU sA values the full-array create would upload');
  fresh.dispose();
});
