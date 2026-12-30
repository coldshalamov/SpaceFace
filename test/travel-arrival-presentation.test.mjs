// Arriving in a sector has a visible beat, owned by two existing pieces: the presentation orchestrator
// emits the arrival cues for the player's hull on sector entry, and the composed cue table draws streaks
// down the heading and the drive seats settling in the sector's colour. The 09-28 graphics assessment recorded "sector arrival: no effect,
// only a fade"; nothing pinned the opposite, so the claim could not be checked. This file pins it at the
// owners, headless: no GL, no audio.

import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { ActionVfx } from '../src/render/actionVfx.js';
import { presentationOrchestrator } from '../src/systems/presentationOrchestrator.js';
import { TRAVEL_PRESENTATION_CUE_IDS } from '../src/presentation/travelChoreography.js';

const HEADING = Math.PI / 2; // facing +z

function orchestratorHost() {
  const cues = [];
  const player = { id: 7, pos: { x: 120, y: 0, z: -40 }, rot: HEADING };
  const host = Object.create(presentationOrchestrator);
  host.state = { playerId: 7, entities: new Map([[7, player]]), tick: 12, simTime: 3 };
  host._emitCue = (id, payload, options) => { cues.push({ id, payload, options }); return true; };
  return { host, cues, player };
}

/** The arrival cue drawn by the shipping owner, a tenth of a second in. */
function draw(id, { reduced = false, tags = ['arrival'], y = 14 } = {}) {
  const hull = { id: 7, type: 'ship', alive: true, pos: { x: 120, y, z: -40 }, vel: { x: 0, z: 0 }, rot: 0, radius: 6 };
  const state = {
    playerId: 7, simTime: 3, entities: new Map([[7, hull]]),
    settings: { video: { motionReduce: reduced, flashReduce: false } },
  };
  const owner = new ActionVfx(new THREE.Scene());
  const drawn = owner.emit('presentation:cue', {
    id, sourceId: 7, targetId: 'sector_ceres_belt', tags, payload: { heading: HEADING },
    position: { x: 120, y, z: -40 }, direction: { x: Math.cos(HEADING), z: Math.sin(HEADING) },
  }, state);
  const slot = owner.slots.find((s) => s.alive);
  const at = (t) => { state.simTime = 3 + t; owner.update(state); return owner.batch.count; };
  return { drawn, slot, owner, at };
}

test('both arrival cues are part of the shipped travel vocabulary', () => {
  assert.ok(TRAVEL_PRESENTATION_CUE_IDS.includes('travel.arrival.oriented'));
  assert.ok(TRAVEL_PRESENTATION_CUE_IDS.includes('travel.arrival.sector_identity'));
});

test('entering a sector emits the oriented landing and the identity beat for the player hull, on the arrival heading', () => {
  const { host, cues, player } = orchestratorHost();
  host._onTravelSectorEnter({ sectorId: 'sector_ceres_belt', continuous: true, entryPoint: { x: 0, z: 0, heading: 0 }, sector: { palette: { fill: 0xbca58d } }, firstVisit: true });
  const ids = cues.map((c) => c.id);
  assert.deepEqual(ids, ['travel.arrival.oriented', 'travel.arrival.sector_identity']);
  for (const cue of cues) {
    assert.equal(cue.options.sourceId, player.id, 'the cue is addressed to the player hull');
    assert.equal(cue.options.targetId, 'sector_ceres_belt');
    assert.deepEqual(cue.payload.position, { x: 120, y: 0, z: -40 }, 'it lands where the hull is, not at the sector origin');
    assert.ok(Math.abs(cue.payload.direction.x - Math.cos(HEADING)) < 1e-9 && Math.abs(cue.payload.direction.z - Math.sin(HEADING)) < 1e-9,
      'it points down the hull heading');
  }
  assert.ok(cues[1].options.tags.includes('first_visit') && cues[1].options.tags.includes('palette_belt'),
    'the identity beat carries the visit kind and the sector palette');
});

test('the landing runs streaks down the arrival heading, on the hull at its own height', () => {
  const v = draw('travel.arrival.oriented');
  try {
    assert.equal(v.drawn, true);
    assert.ok(Math.abs(v.slot.angle - HEADING) < 1e-9, 'it points down the arrival heading, not the parked nose');
    assert.deepEqual([v.slot.x, v.slot.y, v.slot.z], [120, 14, -40]);
    assert.ok(v.at(0.2) >= 3, 'the streaks are up');
    v.at(2);
    assert.equal(v.owner.live, 0, 'and gone again');
  } finally { v.owner.dispose(); }
});

test('the identity beat takes the sector colour and is a different picture from the landing', () => {
  const belt = draw('travel.arrival.sector_identity', { tags: ['arrival', 'sector_identity', 'palette_belt'] });
  const core = draw('travel.arrival.sector_identity', { tags: ['arrival', 'sector_identity', 'palette_core'] });
  const landing = draw('travel.arrival.oriented');
  try {
    assert.equal(belt.slot.recipe.color.getHexString(), 'ffb35c', 'the belt is amber');
    assert.equal(core.slot.recipe.color.getHexString(), '39d0ff');
    assert.notEqual(belt.slot.recipe.verb, landing.slot.recipe.verb);
  } finally { for (const v of [belt, core, landing]) v.owner.dispose(); }
});

test('reduced motion keeps the landing and holds its streaks still', () => {
  const offsets = (v, t) => { v.at(t); return Array.from(v.owner.batch.attributes[1].array.slice(1, 3)); };
  const full = draw('travel.arrival.oriented');
  const reduced = draw('travel.arrival.oriented', { reduced: true });
  try {
    assert.equal(reduced.drawn, true);
    assert.notDeepEqual(offsets(full, 0.1), offsets(full, 0.3));
    assert.deepEqual(offsets(reduced, 0.1), offsets(reduced, 0.3));
    assert.ok(reduced.owner.batch.count >= 3);
  } finally { full.owner.dispose(); reduced.owner.dispose(); }
});
