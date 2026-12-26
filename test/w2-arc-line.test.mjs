// W-2 2026-12-06: the Arc Caster launches a bolt and chains to two enemy hulls; Line heads are S modules.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { allocateEntityId, makeEntity } from '../src/core/entity.js';
import { createGameState } from '../src/core/gameState.js';
import { emergentWeaponByKind, emergentWeaponDef } from '../src/data/emergentPrimitives.js';
import { SHIPS } from '../src/data/ships.js';
import { MODULES } from '../src/data/modules.js';
import { LINE_HEAD_MODULES } from '../src/data/lineProgression.js';
import { emergentPrimitives, ensureEmergent, launchEmergent, noteEmergentEnergyHit } from '../src/systems/emergentPrimitives.js';
import { buildSlotList, fits, findMasslineHeadConflict } from '../src/systems/ships.js';
import { offerDraft } from '../src/data/survivalDraft.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';

const DT = 1 / 60;

function world() {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.input.actions = {};
  emergentPrimitives.init({ state, bus: createBus(), helpers: {}, registry: null });
  return state;
}

function spawn(state, spec) {
  const entity = makeEntity({
    alive: true, hull: 100, hullMax: 100, radius: 3, mass: 20, heat: 0, shield: 0,
    angVel: 0, rot: 0, collides: true, flags: {}, data: {}, team: 'enemy', type: 'ship',
    ...spec, id: allocateEntityId(state),
  });
  state.entities.set(entity.id, entity);
  state.entityList.push(entity);
  return entity;
}

function run(state, n) {
  for (let i = 0; i < n; i++) {
    state.tick += 1;
    state.simTime = state.tick / 60;
    emergentPrimitives.update(DT, state);
  }
}

function lost(e) { return Math.round((100 - e.hull) * 1000) / 1000; }

test('W-2 2026-12-06: one Arc Caster shot launches one bolt', () => {
  const state = world();
  const shooter = spawn(state, { team: 'player', pos: { x: 0, z: 0 } });
  const def = emergentWeaponDef('wpn_arc_caster');
  assert.equal(launchEmergent(state, shooter, def, 0), true, 'W-2 2026-12-06: launchEmergent no longer returns false for the caster');
  assert.equal(state.emergent.projectiles.filter((p) => p.alive && p.kind === 'arc_caster').length, 1);
});

test('W-2 2026-12-06: a hit hurts 8, then two more enemy hulls nearest first by 6 and 4.5, never the wing', () => {
  const state = world();
  const shooter = spawn(state, { team: 'player', pos: { x: -30, z: 0 } });
  state.playerId = shooter.id;
  const wing = spawn(state, { team: 'player', pos: { x: 24, z: 30 } });
  const a = spawn(state, { pos: { x: 20, z: 0 } });
  const b = spawn(state, { pos: { x: 20, z: 40 } });   // 40 from a
  const c = spawn(state, { pos: { x: 20, z: -70 } });  // 70 from a, 110 from b
  const d = spawn(state, { pos: { x: 20, z: 130 } });  // 90 from b: out of the 80 reach
  launchEmergent(state, shooter, emergentWeaponDef('wpn_arc_caster'), 0);
  run(state, 40);
  assert.equal(lost(a), 8);
  assert.equal(lost(b), 6, 'nearest enemy in the pack takes jump one');
  assert.equal(lost(c), 0, 'c is 110 from b, out of reach');
  assert.equal(lost(d), 0, 'd is out of reach of b');
  assert.equal(lost(wing), 0, 'the wing-mate is never arced');
  assert.equal(lost(shooter), 0);
  // Now a closer third hull: jump two lands at 4.5
  const e = spawn(state, { pos: { x: 20, z: 70 } });   // 30 from b
  launchEmergent(state, shooter, emergentWeaponDef('wpn_arc_caster'), 0);
  run(state, 40);
  assert.equal(lost(a), 16);
  assert.equal(lost(b), 6 + 6, 'a second shot: b is nearest to a again');
  assert.equal(lost(e), 4.5, 'jump two takes 8 x 0.75^2');
});

test('W-2 2026-12-06: the primer arc walk is unchanged on a fixed scene', () => {
  const state = world();
  const src = spawn(state, { pos: { x: 0, z: 0 } });
  const chain = [];
  for (let i = 1; i <= 6; i++) chain.push(spawn(state, { pos: { x: i * 16, z: 0 } }));
  ensureEmergent(state).coatings.push({ hostId: src.id, until: 99 });
  state.tick = 1;
  assert.equal(noteEmergentEnergyHit(state, src, 12, 0, emergentPrimitives), true);
  const hurtRows = chain.map((e) => lost(e));
  // 529c78214d raised the jump from 4 to 6 with the mite work (a jump now kills a 5 or 6 hull mite).
  assert.deepEqual(hurtRows, [6, 6, 6, 6, 0, 0], 'primer arc: four jumps of 6');
});

test('W-2 2026-12-06: a Line head fits every starter hull, and a second head is refused', () => {
  assert.ok(LINE_HEAD_MODULES.length > 0);
  for (const head of LINE_HEAD_MODULES) assert.equal(head.size, 'S');
  for (const id of ['ship_kestrel', 'ship_pelican', 'ship_wasp', 'ship_mule']) {
    const slots = buildSlotList(SHIPS.find((s) => s.id === id));
    const util = slots.find((s) => s.type === 'utility');
    for (const head of LINE_HEAD_MODULES) assert.equal(fits(util, head), true, `${id} fits ${head.id}`);
  }
  const byId = new Map(MODULES.map((m) => [m.id, m]));
  const second = findMasslineHeadConflict(['mod_line_head_breaker'], 1, byId.get('mod_line_head_coupler'));
  assert.ok(second, 'a second head is refused');
});

test('W-2 2026-12-06: Swarm drafts never deal a Line head earned between runs, nor an Adventure-only head', () => {
  const heads = new Map(LINE_HEAD_MODULES.map((h) => [h.id, h]));
  const adventureOnly = new Set(['mod_line_head_hush', 'mod_line_head_index', 'mod_line_head_seal']);
  let physical = 0;
  for (const hullId of ['ship_kestrel', 'ship_pelican', 'ship_wasp', 'ship_mule']) {
    const draft = offerDraft({ seed: 1, wave: 10, hullId, fittings: [], ruleset: SWARM_RULESET, count: 1000 });
    for (const offer of draft.offers || []) {
      const head = heads.get(offer.defId);
      if (!head) continue;
      assert.ok(!head.lineGate, `${hullId} was dealt the gated head ${head.id}`);
      assert.ok(!adventureOnly.has(head.id), `${hullId} was dealt the Adventure-only head ${head.id}`);
      physical += 1;
    }
  }
  assert.ok(physical > 0, 'the physical heads (weld, override, bell, spore, clamp) stay on the Swarm shelf');
});

test('W-2 2026-12-06: a save with a head in an M slot still fits', () => {
  const mSlot = { type: 'utility', size: 'M', index: 0 };
  for (const head of LINE_HEAD_MODULES) assert.equal(fits(mSlot, head), true);
});
