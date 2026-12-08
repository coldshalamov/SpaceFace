// F4-VFX ratchet: the count of particle engines may only shrink, and the end state is 1.
//
// A particle engine is a system that integrates or ages particles per frame, whichever stage does
// it. Today there are five: the GPU-aged pool (the survivor), the sparkField kit write-once field
// (to be merged into the pool's record layout), the three.quarks behaviour-graph system, the
// legacy CPU integrator inside vfx.js, and forceParticleFlow's CPU flow motes. F4-VFX deletes the
// last three and merges the second, leaving exactly one: gpuParticlePool.
//
// The pins below only ever move DOWN, each move in the commit that deletes or merges an engine.
// A change that adds a new particle engine — a new three.quarks importer, a new per-frame CPU
// integration loop, a new write-once particle field outside the pool — turns this red.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import test from 'node:test';


// Crude comment strip: good enough for signature scans (ratchet scans source text, not ASTs).
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
}

function grepFiles(pattern) {
  try {
    const out = execFileSync('git', ['grep', '-l', pattern, '--', 'src'], { encoding: 'utf8' });
    return out.trim().split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

// The pinned present: four three.quarks importers. The migration deletes them with their callers;
// the end state is zero imports and the dependency gone from package.json.
const PINNED_QUARKS_IMPORTERS = [
  'src/data/credits.js',
  'src/render/vfx/forceParticleFlow.js',
  'src/render/vfx/fragmentFamilies.js',
  'src/render/vfx/quarksSystem.js',
];

test('three.quarks has zero importers left — the dependency is gone with its systems', () => {
  // quarksSystem.js and forceParticleFlow.js are deleted; nothing in src may import the package
  // again. (credits.js strings and comments are not imports.)
  const offenders = [];
  for (const file of grepFiles('three.quarks')) {
    const stripped = stripComments(fs.readFileSync(file, 'utf8'));
    if (/from ['"]three\.quarks['"]|require\(['"]three\.quarks['"]\)/.test(stripped)) offenders.push(file);
  }
  assert.deepEqual(offenders, [], `three.quarks imported again in ${offenders.join(', ')}: the engine is deleted, use the pool`);
});

test('the legacy CPU particle integrator in vfx.js is still the only one of its kind', () => {
  // _integrateParticles/_integrateSprites are the deletion target. Nobody else may grow a
  // per-frame CPU particle loop: scan for the tell-tale integration signature outside vfx.js.
  const offenders = [];
  for (const file of grepFiles('_integrateParticles')) {
    if (file === 'src/render/vfx.js') continue;
    const stripped = stripComments(fs.readFileSync(file, 'utf8'));
    if (/_integrateParticles\s*\(/.test(stripped)) offenders.push(file);
  }
  assert.deepEqual(offenders, [], `CPU particle integration spread outside vfx.js: ${offenders.join(', ')}`);
});

test('particle engine count may only shrink toward the one survivor', () => {
  // The engines, counted by their defining module existing AND still being wired:
  //   gpuParticlePool.js  — the survivor, always counted
  //   sparkField.js       — MERGED into the pool spark family; the pin now forbids its return
  //   quarksSystem.js     — deletion target
  //   forceParticleFlow.js — deletion target
  //   vfx.js legacy integrator — deletion target, counted while _integrateParticles exists
  // End state reached: sparkField merged into the pool. Exactly one particle engine exists.
  const PINNED_COUNT = 1;
  let count = 0;
  const present = [];
  if (fs.existsSync('src/render/vfx/gpuParticlePool.js')) { count++; present.push('gpuParticlePool'); }
  // sparkPoolAdapter.js is NOT an engine — a lane interface onto the pool, no integrator.
  // What the ratchet forbids is the old write-once field module resurrecting beside the pool.
  if (fs.existsSync('src/render/vfx/kit/sparkField.js')) { count++; present.push('sparkField'); }
  if (fs.existsSync('src/render/vfx/quarksSystem.js')) { count++; present.push('quarksSystem'); }
  if (fs.existsSync('src/render/vfx/forceParticleFlow.js')) { count++; present.push('forceParticleFlow'); }
  try {
    const vfxSrc = stripComments(fs.readFileSync('src/render/vfx.js', 'utf8'));
    if (/_integrateParticles\s*\(/.test(vfxSrc)) { count++; present.push('vfx legacy integrator'); }
  } catch { /* vfx.js gone is fine — the integrator went with it */ }
  assert.ok(
    count <= PINNED_COUNT,
    `particle engines grew to ${count} (${present.join(', ')}): the F4-VFX ratchet only moves down`,
  );
  assert.ok(count >= 1, 'the pool itself is missing — there must always be exactly one survivor at the end');
});
