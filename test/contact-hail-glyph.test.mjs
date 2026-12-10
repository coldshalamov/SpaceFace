// fh2-content-first-hour-friendly-contact-glyph: a LOCKED hailable contact wears the blue
// friendly sigil with the broadcast glyph inside it; a locked contact nobody answers, and any
// hostile contact, wear no glyph. The hail hold in the camera balances ship and contact while
// the hail is live, and the flight chart carries one legend line naming the sigil colours.
// Proof goes through the live producers (resolveSelectionSigil -> contactHailAvailability,
// createTargetReticle -> SelectionSigil, stepCameraFraming, createFlightMinimap paint), never
// through hand-set fields alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  SelectionSigil, SIGIL_CLASS, PALETTE, resolveSelectionSigil,
} from '../src/render/selectionSigil.js';
import { createTargetReticle } from '../src/render/targetReticle.js';
import { createCameraFramingState, stepCameraFraming } from '../src/render/cameraFraming.js';
import { contactHailAvailability } from '../src/data/contactHail.js';
import { MINIMAP_SIGIL_LEGEND, createFlightMinimap } from '../src/ui/map/flightMinimap.js';
import { CONTACT_JOB_ORDER, CONTACT_JOB_PALETTE } from '../src/ui/map/tacticalMapGrammar.js';

globalThis.window = globalThis.window || { innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1 };
globalThis.document = globalThis.document || { body: { classList: { contains: () => false } } };

// --- rigs -------------------------------------------------------------------
// A neutral trader the hail channel answers (team 2, passive hauler) — the first-dock cutter's
// shape. The player entity is in the map under playerId, as the live sim keeps it.
function traderState({ targetKind = 'object', dist = 300, tick = 1 } = {}) {
  const player = { id: 1, type: 'ship', alive: true, team: 0, radius: 6, pos: { x: 0, z: 0 }, data: {} };
  const trader = {
    id: 7, type: 'ship', alive: true, team: 2, radius: 12, pos: { x: dist, z: 0 },
    data: { trafficRole: 'hauler', ai: { passive: true } },
  };
  return {
    mode: 'flight', playerId: 1, simTime: tick / 60, tick,
    settings: { video: {}, accessibility: {} },
    player: { id: 1, team: 0, pos: { x: 0, z: 0 }, targetId: 7, targetKind },
    entities: new Map([[1, player], [7, trader]]),
    render: {
      frameRecord: {
        frame: 1, alpha: 1,
        presented: (id, out) => {
          const e = id === 1 ? player : id === 7 ? trader : null;
          if (!e) return null;
          out.x = e.pos.x; out.z = e.pos.z; out.rot = 0;
          return out;
        },
      },
    },
  };
}

function hostileTollState() {
  const state = traderState({ targetKind: 'hostile', tick: 2 });
  const pirate = state.entities.get(7);
  pirate.team = 1;
  pirate.data = { trafficRole: 'pirate', ai: { archetype: 'pirate' } };
  // An active toll demand: the channel answers (kind 'toll'), so availability is enabled —
  // the glyph must STILL stay off because the contact is hostile (red class, never blue).
  state.pirateParley = {
    squads: { s1: { resolved: false, phase: 'demand', demand: { amount: 100 }, deadlineAt: 999, hailerId: 7, memberIds: [7] } },
  };
  return state;
}

function sigilUniformFor(state) {
  const subject = resolveSelectionSigil(state);
  const sigil = new SelectionSigil(null);
  if (subject) sigil.setSubject(subject, subject.x, subject.z, 1 / 60, state.settings);
  const out = { subject, sigil };
  return out;
}

// --- 1. the glyph -----------------------------------------------------------

test('a locked hailable contact wears the blue friendly sigil with the hail glyph', () => {
  const state = traderState({});
  assert.equal(contactHailAvailability(state).enabled, true, 'rig sanity: the channel answers');
  const { subject, sigil } = sigilUniformFor(state);
  assert.ok(subject, 'the lock is drawn');
  assert.equal(subject.klass, SIGIL_CLASS.FRIENDLY, 'blue, not the grey cargo circle');
  assert.equal(subject.hailGlyph, true);
  assert.equal(subject.reach, 'in-reach', 'the rope affordance survives the friendly class (reach is still computed for a hailable lock)');
  assert.equal(sigil._u.uHail.value, 1, 'the broadcast glyph lights in the shader');
  assert.equal(sigil.inspect().hailGlyph, true);
  sigil.dispose();
});

test('the glyph reaches the sigil through the live target-reticle route', () => {
  const state = traderState({ tick: 3 });
  const reticle = createTargetReticle({ scene: new THREE.Scene(), eventTarget: new EventTarget() });
  const localize = (x, z, out) => { out.x = x; out.z = z; return out; };
  let wallT = 0;
  for (let i = 0; i < 4; i++) {
    state.tick = 3 + i;
    wallT += 1 / 60;
    reticle.update(state, localize, { wallDt: 1 / 60, wallT, reduced: false });
  }
  assert.equal(reticle.sigil._u.uHail.value, 1, 'reticle carries hailGlyph into setSubject');
  assert.equal(reticle.sigil._u.uKlass.value, 1, 'friendly (blue) class code');
  reticle.dispose();
});

test('a locked contact nobody answers wears no glyph (and stays cargo)', () => {
  const state = traderState({ tick: 4 });
  const ship = state.entities.get(7);
  ship.data = { trafficRole: 'fighter', ai: { archetype: 'fighter' } };
  assert.equal(contactHailAvailability(state).enabled, false, 'rig sanity: no channel');
  const { subject, sigil } = sigilUniformFor(state);
  assert.ok(subject);
  assert.equal(subject.klass, SIGIL_CLASS.CARGO);
  assert.equal(subject.hailGlyph, false);
  assert.equal(sigil._u.uHail.value, 0);
  sigil.dispose();
});

test('a hailable contact past hail range wears no glyph until the pilot closes', () => {
  const state = traderState({ dist: 9000, tick: 5 });
  assert.equal(contactHailAvailability(state).enabled, false, 'rig sanity: out of reveal range');
  const { subject, sigil } = sigilUniformFor(state);
  assert.ok(subject);
  assert.equal(subject.hailGlyph, false);
  assert.equal(sigil._u.uHail.value, 0);
  sigil.dispose();
});

test('a hostile contact wears no glyph even while its toll channel answers', () => {
  const state = hostileTollState();
  const availability = contactHailAvailability(state);
  assert.equal(availability.enabled, true, 'rig sanity: the toll channel answers');
  const { subject, sigil } = sigilUniformFor(state);
  assert.ok(subject);
  assert.equal(subject.klass, SIGIL_CLASS.HOSTILE, 'red class keeps the hostile verdict');
  assert.equal(subject.hailGlyph, false);
  assert.equal(sigil._u.uHail.value, 0);
  sigil.dispose();
});

test('only the locked contact gets the glyph: the same trader unlocked gets none', () => {
  const state = traderState({ tick: 6 });
  // No lock: the gun-target fallback can still mark the hull, but nobody is being hailed.
  state.player.targetId = null;
  state.player.targetKind = null;
  const subject = resolveSelectionSigil(state);
  assert.ok(!subject || subject.hailGlyph !== true, 'no glyph without the lock');
});

// --- 2. the camera hail hold -------------------------------------------------

const VIEW = { baseZoom: 144, fov: 50, aspect: 16 / 9, tiltDeg: 60 };

function cameraRig(state) {
  const player = state.entities.get(1);
  const fs = createCameraFramingState(0, 0, 144);
  for (let i = 0; i < 240; i++) {
    state.tick = 10 + i;
    stepCameraFraming(fs, state, player, 0, 0, VIEW, 1 / 60);
  }
  return fs;
}

test('the hail hold balances ship and contact: a locked hailable contact pulls the frame to the midpoint', () => {
  const hailFs = cameraRig(traderState({ dist: 160, tick: 10 }));
  assert.equal(hailFs._line.selection, true);
  assert.equal(hailFs._line.hailHold, true, 'the sigil hail verdict reaches the framing');
  assert.equal(hailFs.output.hailHold, true);

  const plainState = traderState({ dist: 160, tick: 10 });
  plainState.entities.get(7).data = { trafficRole: 'fighter', ai: { archetype: 'fighter' } };
  const plainFs = cameraRig(plainState);
  assert.equal(plainFs._line.selection, true);
  assert.equal(plainFs._line.hailHold, false, 'an ordinary lock keeps the ship-weighted frame');

  const hailBias = Math.abs(hailFs.output.lineBiasX);
  const plainBias = Math.abs(plainFs.output.lineBiasX);
  assert.ok(hailBias > plainBias * 1.15,
    `hail frame sits between ship and contact (${hailBias.toFixed(1)} vs ordinary lock ${plainBias.toFixed(1)})`);
});

test('an open hail radial holds the frame on the locked contact too', () => {
  const state = traderState({ dist: 160, tick: 20 });
  state.entities.get(7).data = { trafficRole: 'fighter', ai: { archetype: 'fighter' } };
  state.ui = { commsRadialOpen: true };
  const fs = createCameraFramingState(0, 0, 144);
  stepCameraFraming(fs, state, state.entities.get(1), 0, 0, VIEW, 1 / 60);
  assert.equal(fs._line.hailHold, true, 'radial open on this lock counts as a live hail');
});

// --- 3. the minimap legend ---------------------------------------------------

test('the legend names the three sigil colours and leaves the eight job hues alone', () => {
  assert.deepEqual(MINIMAP_SIGIL_LEGEND.map((s) => s.label), ['HOSTILE', 'FRIENDLY', 'CARGO']);
  for (const swatch of MINIMAP_SIGIL_LEGEND) {
    const hex = `#${PALETTE[swatch.key].primary.toString(16).padStart(6, '0')}`;
    assert.equal(swatch.color, hex, `${swatch.key} swatch is the sigil palette colour`);
  }
  assert.equal(CONTACT_JOB_ORDER.length, 8, 'eight tactical job hues, untouched by the legend');
  const jobHues = CONTACT_JOB_ORDER.map((job) => CONTACT_JOB_PALETTE[job].toLowerCase());
  for (const swatch of MINIMAP_SIGIL_LEGEND) {
    assert.ok(!jobHues.includes(swatch.color), `${swatch.key} legend colour is not a job hue`);
  }
});

test('painting the flight chart writes the one-line legend (and still paints)', () => {
  const noop = () => {};
  const texts = [];
  const fakeCtx = () => ({
    save: noop, restore: noop, clearRect: noop, fillRect: noop, strokeRect: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop,
    quadraticCurveTo: noop, rect: noop, clip: noop, fill: noop, stroke: noop,
    translate: noop, rotate: noop, scale: noop, setTransform: noop, setLineDash: noop,
    drawImage: noop, strokeText: noop,
    fillText: (t) => { texts.push(String(t)); },
    measureText: (t) => ({ width: String(t || '').length * 7 }),
    createRadialGradient: () => ({ addColorStop: noop }),
    createConicGradient: () => ({ addColorStop: noop }),
    createPattern: () => ({}),
  });
  const fakeDoc = {
    createElement() {
      return {
        width: 0, height: 0, className: '',
        setAttribute: noop, addEventListener: noop, removeEventListener: noop,
        getContext: fakeCtx,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 360, height: 204 }),
      };
    },
  };
  const mm = createFlightMinimap(fakeDoc, 1, noop);
  mm.paint({
    player: { id: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 },
    range: 600, gunRange: 420, lineReach: 390,
    objective: null, infrastructure: [], neutral: [], hostile: [],
    offRangeHostiles: [], ghosts: [], courses: [], rocks: [], roomWalls: [],
    mines: [], activeFields: [], staticHazards: [], heatZone: null,
    targetId: null, blind: false, reducedMotion: false, nowMs: 1000,
    sectorId: 'sector_helios_prime', asteroidVersion: 1, isSwarm: false, expanded: false,
  });
  for (const label of ['HOSTILE', 'FRIENDLY', 'CARGO']) {
    assert.ok(texts.includes(label), `legend writes ${label} on the static layer`);
  }
  mm.dispose();
});
