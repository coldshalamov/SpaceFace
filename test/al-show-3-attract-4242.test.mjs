import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { decodeTape } from '../src/sim/titleAttractTape.js';
import { createReplayWeaponStage } from '../src/render/replayWeaponStage.js';
import { resolveWeaponRecipe } from '../src/render/weapons/recipes.js';

const TITLE_ATTRACT_TAPE = JSON.parse(readFileSync(
  new URL('../src/sim/titleAttractTapeData.json', import.meta.url), 'utf8'));

test('each 15-second chapter records catch, a real swing, release, measured collision and a field', () => {
  const tape = decodeTape(TITLE_ATTRACT_TAPE);
  assert.equal(tape.schema, 'spaceface.titleAttractTape.v2');
  assert.equal(tape.seconds, 60);
  assert.equal(tape.scenario, 'title.catch-swing-release-impact');
  for (let chapter = 0; chapter < 4; chapter++) {
    const lo = chapter * 900, events = tape.events.filter((e) => e.tick >= lo && e.tick < lo + 900);
    assert.deepEqual(events.map((e) => e.kind), ['catch', 'release', 'impact', 'field']);
    assert.ok(events[2].tick - lo < 1200, 'the complete throw occurs within twenty seconds');
    assert.ok(events[2].deltaV > 30, 'the solver changed the thrown hull velocity at contact');
    assert.equal(tape.forces[Math.floor((lo + 20) / 2)].lines.length, 0);
    const early = tape.forces[Math.floor((lo + 60) / 2)].lines[0];
    const late = tape.forces[Math.floor((lo + 240) / 2)].lines[0];
    assert.ok(early && late);
    assert.ok(Math.abs(Math.atan2(late.bz - late.az, late.bx - late.ax)
      - Math.atan2(early.bz - early.az, early.bx - early.ax)) > 1.2, 'swing exceeds a radian');
    assert.equal(tape.forces[Math.floor((lo + 300) / 2)].lines.length, 0);
    assert.ok(tape.forces.slice((lo + 570) / 2, (lo + 650) / 2).some((f) => f.fields.length));
  }
  assert.ok(tape.shots.weapons.every(Boolean), 'actual weapon identity survives the packed tape');
});

test('replay bolts submit the production weapon-family variant and disable reduced-flash flicker', () => {
  const stage = createReplayWeaponStage(new THREE.Group());
  try {
    const camera = new THREE.PerspectiveCamera(42, 16 / 9);
    stage.begin(camera, 1 / 60, { video: { flashReduce: true } });
    stage.write(1, 'wpn_pulse_s', 0, 10, 20, 80, 0, 1 / 60);
    stage.end();
    assert.equal(stage.pool.size.getW(0), resolveWeaponRecipe('wpn_pulse_s').flight.boltVariant);
    assert.equal(stage.pool.material.uniforms.uBoltFlicker.value, 0);
  } finally { stage.dispose(); }
});
