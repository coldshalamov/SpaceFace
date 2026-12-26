// R1 direct tests: post-stage replay signature and scratch-only experiment guard.
import test from 'node:test';
import assert from 'node:assert/strict';
import { REPLAY_SIGNATURE_SCHEMA as S, buildReplaySignature as bs, compareReplaySignatures as cs, firstReplayMismatch as fm } from '../scripts/engine/render-port/replaySignature.mjs';
import { validateReplayExperiment as vr } from '../scripts/engine/world-stills.mjs';
const m = Array(16).fill(1);
const cap = () => ({ settled: true, mode: 'flight', b: { kind: 'webgl', initialized: true }, dev: 'gpu', view: 'fight', exp: 1, dim: { width: 8, height: 8 }, inp: { moveZ: 0.5 }, cam: { p: m, v: m, w: m }, obs: [{ id: 2, generation: 7 }, { id: 1, generation: 3 }], mats: ['m'], meshes: ['x'], clk: { t: 1 }, draw: { submittedFrame: true, calls: 2 } });
const cmp = (a, b) => cs(bs(a), bs(b));
test('matching signatures agree; swapped view and stale generation mismatch', () => {
  const a = bs(cap()), b = bs(cap());
  assert.equal(a.schema, S); assert.match(a.hash, /^[0-9a-f]{16}$/); assert.deepEqual(a.canonical.objects.map((o) => o.id), [1, 2]);
  assert.equal(cs(a, b).equal, true); assert.equal(fm(a, b), null);
  const v = cap(); v.view = 'chase'; assert.equal(cmp(cap(), v).firstMismatch.path, 'view');
  const s = cap(); s.obs[0].generation = 8; assert.equal(cmp(cap(), s).firstMismatch.path, 'objects[1].generation');
  assert.throws(() => cs({ schema: S }, { schema: S }), /invalid schema/);
});
test('missing draw, loading, GPU error, device and backend reject', () => {
  const bad = (p, re) => { const c = { ...cap(), ...p }; assert.throws(() => bs(c), re); };
  bad({ draw: undefined }, /missing draw/); bad({ draw: { submittedFrame: false, calls: 2 } }, /missing draw/); bad({ settled: false }, /loading/); bad({ gpuErrors: ['x'] }, /GPU/); bad({ dev: '' }, /missing device/);
  for (const b of [null, {}, { kind: 'webgl', initialized: false }]) bad({ b }, /uninitialized backend/);
});
test('scratch-only guard rejects unknown/empty shots, device, outside output and existing refs', () => {
  const base = { only: 'foundry-r12-t300,adv-helios-traffic-t800', device: 'gpu', out: '.devshots/render-port/x', root: process.cwd(), exists: () => false };
  assert.deepEqual(vr(base).ids, ['foundry-r12-t300', 'adv-helios-traffic-t800']);
  const bad = (p, re) => assert.throws(() => vr({ ...base, ...p }), re);
  bad({ only: 'foundry-r12-t300,nope' }, /unknown shot/);
  for (const only of ['', ' , ']) bad({ only }, /empty selection/);
  bad({ device: '' }, /missing device/); bad({ out: '' }, /missing output/);
  for (const out of ['.devshots/world-stills/x', '../outside', '.devshots/render-port/../e', '.devshots/render-port']) bad({ out }, /under \.devshots\/render-port/);
  bad({ out: '.devshots/render-port/e', exists: () => true }, /refusing to overwrite/);
});
