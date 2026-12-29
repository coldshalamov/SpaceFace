import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { vfx } from '../src/render/vfx.js';
import {
  EXPLOSION_CAUSE_SCHEDULES,
  EXPLOSION_SCHEDULES,
  explosionScheduleFor,
} from '../src/render/combat/phasedExplosions.js';

const source = (readFileSync(new URL('../src/render/vfx.js', import.meta.url), 'utf8')
  + readFileSync(new URL('../src/render/vfx/handlers/shared.js', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
// ae4a84d220 ([FND:FX-41] fuel explosion staged ignition...) deliberately replaced the
// inline per-phase bodies in the presentation module: rupture/pressure/causal structural
// beats now route to ExplosionRupture sheets (src/render/combat/explosionRupture.js) and
// the painted body (ignition/residue/roll/curl/secondary) stays in the recipe module.
// The pins below are behavioural captures against fake rupture/sprite seams, not source
// text, so they survive that ownership split.

function spriteKind(name) {
  const match = source.match(new RegExp(`const ${name} = (\\d+);`));
  assert.ok(match, `${name} numeric kind must remain inspectable`);
  return Number(match[1]);
}

const SPR_FLASH_KIND = spriteKind('SPR_FLASH');
const SPR_RING_KIND = spriteKind('SPR_RING');
const SPR_PUFF_KIND = spriteKind('SPR_PUFF');

function captureExplosionLifecycle({ dirX, dirZ, reduced = false, serial = 41, combustible = true }) {
  const calls = [];
  let phaseLabel = null;
  const harness = Object.create(vfx);
  harness._burst = 1;
  harness.state = {
    settings: { video: { motionReduce: reduced }, accessibility: { flashReduce: reduced } },
  };
  harness.bus = { emit: () => {} };
  harness._spawnSprite = (...args) => calls.push({ type: 'sprite', phase: phaseLabel, args });
  harness._spawnProjectileTrailStreak = (...args) => calls.push({ type: 'streak', phase: phaseLabel, args });
  harness._impactParticleCone = (...args) => calls.push({ type: 'cone', phase: phaseLabel, args });
  harness._flashLight = (...args) => calls.push({ type: 'light', phase: phaseLabel, args });
  harness._eventLight = () => {};
  harness._flashSize = (span) => span;
  // Structural beats since FX-41 land on ExplosionRupture sheets, not streak calls.
  harness._explosionRupture = {
    emitPhase: (phase, entry) => calls.push({ type: 'rupture', phase: phaseLabel, args: [phase, entry] }),
  };
  for (const [classId, scheduleDef] of Object.entries(EXPLOSION_SCHEDULES)) {
    for (const event of scheduleDef.events) {
      phaseLabel = `${classId}:${event.phase}`;
      harness._emitExplosionPhase(event.phase, {
        classId, serial, x: 0, z: 0, radius: classId === 'capital' ? 60 : 8, dirX, dirZ,
        // Scheduled kills carry an explicit angle (the direct-call fallback in the
        // painted body derives one only when a schedule is absent).
        angle: Math.atan2(dirZ, dirX), combustible, age: 0, phaseAt: 0,
      });
    }
  }
  return calls;
}

test('the phased lifecycle is the only executable explosion implementation', () => {
  assert.doesNotMatch(source, /\n\s*_explodeSmall\s*\(/,
    'remove the unreachable legacy small-ship ring explosion body');
  assert.doesNotMatch(source, /\n\s*_explodeCapital\s*\(/,
    'remove the unreachable legacy capital ring explosion body');

  const start = source.indexOf('  _explode(p, big) {');
  const end = source.indexOf('  _onStationSideEvent(...a) {', start);
  assert.ok(start >= 0 && end > start, 'explosion routing seam must remain present');
  const body = source.slice(start, end);
  assert.doesNotMatch(body, /_spawnSprite\(SPR_(?:RING|FLASH)/,
    'routing must queue the phased lifecycle instead of retaining a second unreachable visual body');
});

test('explosion residue uses the irregular smoke role instead of the circular additive glow card', () => {
  const calls = captureExplosionLifecycle({ dirX: 1, dirZ: 0 });
  const residueSprites = calls.filter((call) => (
    call.type === 'sprite' && /:residue$/.test(call.phase)
  ));
  assert.ok(residueSprites.length > 0, 'residue phase emits smoke sprites');
  assert.ok(residueSprites.every((call) => call.args[0] === SPR_PUFF_KIND),
    'residue remains on the bounded pooled smoke lifecycle (SPR_PUFF only)');
  assert.equal(calls.some((call) => call.type === 'sprite' && call.args[0] === SPR_RING_KIND), false,
    'no phase rebuilds the circular additive glow card');
});

test('primary rupture and pressure remain non-ring while bright cores stay directional', () => {
  const normal = captureExplosionLifecycle({ dirX: 1, dirZ: 0 });
  // FX-41 (ae4a84d220): rupture/pressure structural beats route to the rupture
  // sheets owner; the painted body never rebuilds them as ring sprites.
  const rupturePhases = normal.filter((call) => call.type === 'rupture').map((call) => call.args[0]);
  assert.ok(rupturePhases.includes('rupture'), 'rupture routes to the rupture sheets owner');
  // A burning body paints its own pressure beat; an inert one routes pressure
  // to the rupture owner (whose sheet set deliberately declines to draw it).
  const inertPhases = captureExplosionLifecycle({ dirX: 1, dirZ: 0, combustible: false })
    .filter((call) => call.type === 'rupture').map((call) => call.args[0]);
  assert.ok(inertPhases.includes('pressure'), 'inert pressure routes to the rupture sheets owner');
  // Breakup is a schedule stage for heavy/capital (FX-41 dropped it as a
  // generic beat for staged burning presentations, retaining it in the schedule).
  for (const classId of ['heavy', 'capital']) {
    const phases = EXPLOSION_SCHEDULES[classId].events.map((e) => e.phase);
    assert.ok(phases.includes('breakup') && phases.indexOf('breakup') < phases.indexOf('rupture'),
      `${classId} schedule retains a breakup stage before rupture`);
  }
  assert.equal(normal.some((call) => (
    call.type === 'sprite' && call.args[0] === SPR_RING_KIND
    && /:(?:rupture|pressure)$/.test(call.phase)
  )), false, 'primary rupture and pressure must not rebuild an expanding ring');
  const normalReplay = captureExplosionLifecycle({ dirX: 1, dirZ: 0 });
  const reduced = captureExplosionLifecycle({ dirX: 1, dirZ: 0, reduced: true });
  const reducedReplay = captureExplosionLifecycle({ dirX: 1, dirZ: 0, reduced: true });
  assert.deepEqual(normalReplay, normal,
    'identical normal receipts must replay identical structural calls');
  assert.deepEqual(reducedReplay, reduced,
    'identical reduced receipts must replay identical structural calls');

  const allCalls = [...normal, ...reduced];
  const heatCores = allCalls.filter((call) => (
    call.type === 'sprite' && call.args[0] === SPR_FLASH_KIND
  ));
  assert.ok(heatCores.length > 0);
  // FX-41 painted cores carry their elongation in explicit width/height
  // (args 5/6) plus an explicit roll angle (args 13), not the old aspect slot.
  assert.ok(heatCores.every((call) => call.args[5] !== call.args[6] && Number.isFinite(call.args[13])),
    'normal and reduced bright cores must use explicit non-circular size and direction, never circular fallback');
  assert.equal(allCalls.filter((call) => (
    call.type === 'sprite'
    && call.args[0] === SPR_RING_KIND
    && /:(?:rupture|pressure)$/.test(call.phase)
  )).length, 0, 'runtime rupture and pressure must never emit SPR_RING');

  const rotated = captureExplosionLifecycle({ dirX: 0, dirZ: 1 });
  const normalFlashes = normal.filter((call) => call.type === 'sprite' && call.args[0] === SPR_FLASH_KIND);
  const rotatedFlashes = rotated.filter((call) => call.type === 'sprite' && call.args[0] === SPR_FLASH_KIND);
  assert.equal(rotatedFlashes.length, normalFlashes.length);
  for (let i = 0; i < normalFlashes.length; i++) {
    const delta = Math.atan2(
      Math.sin(rotatedFlashes[i].args[13] - normalFlashes[i].args[13]),
      Math.cos(rotatedFlashes[i].args[13] - normalFlashes[i].args[13]),
    );
    assert.ok(Math.abs(delta - Math.PI / 2) < 1e-9,
      `heat-core roll ${i} must rotate with the receipt direction`);
  }
  // Structural streaks are rupture-sheet records since FX-41: the routed
  // entries must carry the rotated receipt direction.
  const normalRuptures = normal.filter((call) => call.type === 'rupture');
  const rotatedRuptures = rotated.filter((call) => call.type === 'rupture');
  assert.ok(normalRuptures.length > 0);
  assert.equal(rotatedRuptures.length, normalRuptures.length);
  assert.ok(normalRuptures.every((call) => call.args[1].dirX === 1 && call.args[1].dirZ === 0),
    'rupture entries carry the normal receipt direction');
  assert.ok(rotatedRuptures.every((call) => call.args[1].dirX === 0 && call.args[1].dirZ === 1),
    'rupture entries rotate with the receipt direction');
});

test('causal destruction profiles retain pooled non-ring structural language', () => {
  for (const cause of Object.keys(EXPLOSION_CAUSE_SCHEDULES)) {
    if (cause === 'generic') continue;
    const calls = [];
    const harness = Object.create(vfx);
    harness._burst = 1;
    harness.state = { settings: { video: {}, accessibility: {} } };
    harness.bus = { emit() {} };
    harness._spawnSprite = (...args) => calls.push({ type: 'sprite', args });
    harness._spawnProjectileTrailStreak = (...args) => calls.push({ type: 'streak', args });
    harness._flashLight = (...args) => calls.push({ type: 'light', args });
    harness._eventLight = () => {};
    harness._flashSize = (span) => span;
    harness._explosionRupture = {
      emitPhase: (phase, entry) => calls.push({ type: 'rupture', args: [phase, entry] }),
    };
    const entry = {
      cause, classId: 'ordinary', serial: 9, x: 0, z: 0, radius: 8,
      dirX: 1, dirZ: 0, hasNormal: true, normalX: 0, normalZ: 1,
      targetVelocityX: 4, targetVelocityZ: -2,
    };
    for (const event of explosionScheduleFor('ordinary', cause).events) {
      harness._emitExplosionPhase(event.phase, entry);
    }
    // Since FX-41 (ae4a84d220) structural streaks are rupture-sheet records:
    // every causal profile must route at least one structural phase there.
    const structural = new Set([
      'rupture', 'kinetic-tear', 'terrain-spall', 'collision-shear',
      'contact-compression', 'internal', 'breakup',
    ]);
    assert.ok(
      calls.some((call) => call.type === 'rupture' && structural.has(call.args[0])),
      `${cause} retains structural rupture beats`,
    );
    assert.equal(calls.some((call) => call.type === 'sprite' && call.args[0] === SPR_RING_KIND), false,
      `${cause} must not regain a circular primary ring`);
  }
});
