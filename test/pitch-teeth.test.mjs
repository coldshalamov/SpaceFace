import test from 'node:test';
import assert from 'node:assert/strict';
import { firstBreak } from './helpers/swarm-hand.mjs';
import { readPilotHand } from '../src/ui/pilotCards.js';
import { compileFittedAttackSpec } from '../src/combat/adventureAttackReaders.js';
import { createLineage } from '../src/combat/attackLineage.js';
import { emitVolley } from '../src/combat/attackPropagation.js';
import { runPilotCardPool } from '../src/data/pilotTree.js';
import { telekinesisMaxBoxes, telekinesisHasColdGrip } from '../src/data/telekinesis.js';

const shot = 'gunner_plus_shot';
const line = 'rigger_long_reel_rank';
const mind = 'conjurer_strong_mind';
const wide = 'conjurer_wide_mind_rank';
function take({ state, bus }, id) {
  const index = readPilotHand(state).ids.indexOf(id);
  assert.notEqual(index, -1, id + ' is offered');
  bus.emit('run:pilotCardRequested', { index });
  assert.equal(state.run.pilot.nodes.at(-1), id);
}

test('each paid Shot plate matches the parallel cuts in the next emitted volley, including fitted rigs', t => {
  for (const fittings of [[], ['mod_twin_mount_mk1'], ['mod_twin_mount']]) {
    const run = firstBreak(t, { level: 5 });
    const { state } = run;
    state.player.ownedShips = [{ fittings }];
    const volley = () => {
      const { spec } = compileFittedAttackSpec(state, { id: state.playerId, fittings }, 'wpn_pulse_laser_s');
      return emitVolley(spec, createLineage({ spec })).emitted.map(root => root.lateralWu);
    };
    const before = volley();
    const face = readPilotHand(state).faces.find(f => f.id === shot);
    take(run, shot);
    const after = volley();
    assert.deepEqual(face.volley, { before: before.length, after: after.length });
    assert.match(face.text, new RegExp(['', '', 'two', 'three', 'four'][after.length] + ' bolts'));
    assert.equal(runPilotCardPool(state).some(card => card.id === shot), after.length < 4);
  }
});

test('the Mind cards match the actual box and freeze thresholds', t => {
  const run = firstBreak(t, { level: 26 });
  const { state } = run;
  take(run, line);
  // The hands are seeded; take each Mind card as it is offered (a filler pick otherwise) until
  // Strong Mind and Wide Mind are both at their caps, checking every face on the way.
  const want = { [mind]: 3, [wide]: 2 };
  for (let guard = 0; guard < 24 && (want[mind] || want[wide]); guard++) {
    const faces = readPilotHand(state).faces;
    const face = faces.find(f => want[f.id] > 0);
    if (!face) { take(run, faces.find(f => f.id !== mind && f.id !== wide).id); continue; }
    const id = face.id;
    want[id] -= 1;
    const before = telekinesisMaxBoxes(state);
    take(run, id);
    if (id === wide) {
      assert.equal(telekinesisMaxBoxes(state), before + 1);
      assert.match(face.text, /box/i);
    } else {
      assert.equal(/freez|frozen/i.test(face.text), telekinesisHasColdGrip(state));
    }
  }
  assert.deepEqual(want, { [mind]: 0, [wide]: 0 }, 'both Mind cards reached their caps');
  assert.equal(telekinesisMaxBoxes(state), 6);
  assert.ok(!runPilotCardPool(state).some(card => card.id === wide || card.id === mind));
});

test('the Rope pilot sees only the pick that opens Orbital Saw, then gets offered Orbital Saw as its own pick', t => {
  const run = firstBreak(t, { level: 26 });
  const { state } = run;
  // Four Line points first. The seeded deal no longer reaches them within the banked picks:
  // CX-144 (38963ebfe6) weights the wild slot toward unused verbs and the card-pool expansions
  // (9f3b761323, 19d37e6979) dilute it. Stage each offer instead; eligibility, points and the
  // prospect faces under test all still run through the real take path.
  const forceOffer = (id) => { state.run.pilot.offer = { cards: [id], rerolls: 0 }; };
  for (const id of [line, line, line, 'rigger_quick_latch']) {
    forceOffer(id);
    take(run, id);
  }
  assert.equal(state.run.pilot.points.rigger, 4);
  // Pair-free Guns in an eligible order (Shot before its Bounce/Pierce partners are held,
  // Rapid Fire and Chain Reactor pair with nothing held, Execution opens at 3 Gun points).
  for (const [remaining, id] of [[3, 'gunner_plus_shot'], [2, 'gunner_rapid_fire'], [1, 'chain_reactor'], [0, 'gunner_execution']]) {
    forceOffer(id);
    const gun = readPilotHand(state).faces.find(f => f.id === id);
    assert.equal(gun.branches[0].id, 'gunner');
    assert.equal(gun.composes, null, `${id} must show its prospect, not a composes line`);
    assert.equal(gun.prospect, remaining ? null : 'Opens Orbital Saw.');
    take(run, id);
  }
  const evo = 'evolution_orbital_saw';
  assert.ok(!state.run.pilot.nodes.includes(evo));
  assert.match(readPilotHand(state).faces.find(f => f.id === evo).text, /every shot/);
  take(run, evo);
});
