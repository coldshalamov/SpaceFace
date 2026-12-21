import test from 'node:test';
import assert from 'node:assert/strict';
import {
  updateEntityShieldBubblePresentation,
  shouldPresentShieldBubble,
  SHIELD_BUBBLE_PRESENTATION_EPSILON,
} from '../src/render/weapons/shieldBubblePresentation.js';
import { addShieldContact, clearShieldContacts } from '../src/render/weapons/shieldContacts.js';

function makeBubble(shield = 100) {
  return {
    visible: false,
    material: {
      uniforms: {
        uFlash: { value: 0 },
        uShellTime: { value: 0 },
      },
    },
    userData: {
      _prevShield: shield,
      _prevFlashT: 0,
      _collapseTimer: 0,
      _sfShieldQuietLatched: false,
    },
  };
}

function armQuiet(entity, bubble) {
  // Punch flash then decay until latch.
  bubble.material.uniforms.uFlash.value = 1;
  let now = 1000;
  let sim = 100;
  for (let i = 0; i < 400; i++) {
    now += 0.016;
    sim += 0.016;
    updateEntityShieldBubblePresentation(entity, bubble, now, sim, false);
  }
  return { now, sim };
}

test('shouldPresentShieldBubble idle charged shield stays hidden', () => {
  assert.equal(shouldPresentShieldBubble(100, 0), false);
  assert.equal(shouldPresentShieldBubble(100, SHIELD_BUBBLE_PRESENTATION_EPSILON + 0.01), false,
    'flash alone is not a visible sphere; only a live contact presents the local ripple');
});

test('quiet latch skips while shield/contact/collapse cold', () => {
  const entity = { id: 42, shield: 80 };
  const bubble = makeBubble(80);
  const clock = armQuiet(entity, bubble);
  assert.equal(bubble.userData._sfShieldQuietLatched, true, 'expected quiet latch armed');
  const shellBefore = bubble.material.uniforms.uShellTime.value;
  const skipped = updateEntityShieldBubblePresentation(
    entity, bubble, clock.now + 0.016, clock.sim + 0.016, false,
  );
  assert.equal(skipped, true);
  assert.equal(bubble.material.uniforms.uShellTime.value, shellBefore, 'shell clock frozen while latched');
});

test('shield value change wakes quiet latch', () => {
  const entity = { id: 43, shield: 80 };
  const bubble = makeBubble(80);
  const clock = armQuiet(entity, bubble);
  assert.equal(bubble.userData._sfShieldQuietLatched, true);
  const flashBefore = bubble.material.uniforms.uFlash.value;
  entity.shield = 40; // impact
  const skipped = updateEntityShieldBubblePresentation(
    entity, bubble, clock.now + 0.016, clock.sim + 0.016, false,
  );
  assert.equal(skipped, false);
  // FX-38 rule change (old rule: any shield value drop woke the latch AND
  // punched uFlash by +0.8 decaying over frames; new rule: an ordinary drop
  // wakes once for sampling/legacy charge reconstruction but the blanket
  // flash is deleted, and the latch re-arms in the same call while the
  // bubble is still cold — no contact, no collapse).
  assert.ok(bubble.material.uniforms.uFlash.value <= flashBefore,
    'ordinary drop does not punch the blanket flash (FX-38): flash only decays');
  assert.equal(bubble.userData._sfShieldQuietLatched, true, 'cold bubble re-arms the quiet latch in the same call (FX-38)');
});

test('shield regeneration alone stays invisible', () => {
  const entity = { id: 430, shield: 50 };
  const bubble = makeBubble(40);
  updateEntityShieldBubblePresentation(entity, bubble, 10, 10, false, 1 / 60);
  assert.equal(bubble.visible, false, 'passive regeneration is not a shield-hit visual');
  assert.equal(bubble.material.uniforms.uFlash.value, 0, 'regeneration does not punch the flash channel');
});

test('shield contact wakes quiet latch', () => {
  clearShieldContacts();
  const entity = { id: 44, shield: 80 };
  const bubble = makeBubble(80);
  const clock = armQuiet(entity, bubble);
  assert.equal(bubble.userData._sfShieldQuietLatched, true);
  addShieldContact(entity.id, 1, 0, 0, 1);
  const skipped = updateEntityShieldBubblePresentation(
    entity, bubble, clock.now + 0.016, clock.sim + 0.016, false,
  );
  assert.equal(skipped, false);
  clearShieldContacts();
});

test('shield break starts collapse without presenting a sphere', () => {
  const entity = { id: 46, shield: 80 };
  const bubble = makeBubble(80);
  const clock = armQuiet(entity, bubble);
  entity.shield = 0;
  updateEntityShieldBubblePresentation(entity, bubble, clock.now + 0.016, clock.sim + 0.016, false);
  assert.ok(bubble.userData._collapseTimer > 0);
  assert.equal(bubble.visible, false);
});
