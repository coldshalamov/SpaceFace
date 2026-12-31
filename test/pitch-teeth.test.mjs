import test from 'node:test';
import assert from 'node:assert/strict';
import { firstBreak } from './helpers/swarm-hand.mjs';
import { readPilotHand } from '../src/ui/pilotCards.js';
import { compileFittedAttackSpec } from '../src/combat/adventureAttackReaders.js';
import { createLineage } from '../src/combat/attackLineage.js';
import { emitVolley } from '../src/combat/attackPropagation.js';
import { runPilotCardPool } from '../src/data/pilotTree.js';
import { telekinesisMaxBoxes, telekinesisHasColdGrip, telekinesisReleasesFrozen } from '../src/data/telekinesis.js';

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

test('a first hand explains what Long Reel and Wide Mind do in the next pack', t => {
  const { state } = firstBreak(t, { seed: 1 });
  const faces = readPilotHand(state).faces;
  const reel = faces.find(f => f.id === line);
  const cast = faces.find(f => f.id === wide);
  assert.match(reel.text, /farther.*faster/i);
  assert.equal(reel.change, 'Winch 100% → 125%');
  assert.match(cast.text, /box.*harder/i);
  assert.equal(cast.change, 'Boxes 4 → 5');
  state.run.modifiers = [{ kind: 'swarm_tap', offerId: 'long_reel' }];
  assert.equal(readPilotHand(state).faces.find(f => f.id === line).change, 'Winch 70% → 88%');
});

test('the Mind cards match the actual box and freeze thresholds', t => {
  const run = firstBreak(t, { level: 6, seed: 1 });
  const { state } = run;
  for (const boxes of [5, 6]) {
    const face = readPilotHand(state).faces.find(f => f.id === wide);
    assert.ok(face, 'Wide Mind is dealt');
    assert.match(face.text, /box/i);
    assert.equal(face.change, `Boxes ${telekinesisMaxBoxes(state)} → ${boxes}`);
    take(run, wide);
    assert.equal(telekinesisMaxBoxes(state), boxes);
    assert.equal(runPilotCardPool(state).some(card => card.id === wide), boxes < 6);
  }

  // The two Mind cards aren't partners. Stage only the switch to Strong Mind
  // from the legal pool, then take both rank-ups from the dealer as usual.
  assert.ok(runPilotCardPool(state).some(card => card.id === mind));
  state.run.pilot.offer = { cards: [mind], rerolls: 0 };
  for (const rank of [1, 2, 3]) {
    const face = readPilotHand(state).faces.find(f => f.id === mind);
    assert.ok(face, `Strong Mind ${rank} is offered`);
    take(run, mind);
    assert.equal(telekinesisHasColdGrip(state), rank >= 2);
    assert.equal(telekinesisReleasesFrozen(state), rank === 3);
    assert.equal(/freez|frozen/i.test(face.text), telekinesisHasColdGrip(state));
    assert.equal(/frozen/i.test(face.text), telekinesisReleasesFrozen(state));
  }
  assert.deepEqual(state.run.pilot.nodes, [wide, wide, mind, mind, mind]);
  assert.equal(telekinesisMaxBoxes(state), 6);
  assert.ok(!runPilotCardPool(state).some(card => card.id === wide || card.id === mind));
});

test('the Rope pilot sees the remaining Guns picks, then opens Orbital Saw as its own pick', t => {
  const run = firstBreak(t, { level: 26 });
  const { state } = run;
  // Stage the offers to read the face before taking each point through the actual bus.
  const forceOffer = (id) => { state.run.pilot.offer = { cards: [id], rerolls: 0 }; };
  for (const id of [line, line, line]) {
    forceOffer(id);
    take(run, id);
  }
  assert.equal(state.run.pilot.points.rigger, 3);
  // Pair-free Guns in an eligible order (Shot before its Bounce/Pierce partners are held,
  // Rapid Fire and Chain Reactor pair with nothing held).
  for (const [remaining, id] of [[2, 'gunner_plus_shot'], [1, 'gunner_rapid_fire'], [0, 'chain_reactor']]) {
    forceOffer(id);
    const gun = readPilotHand(state).faces.find(f => f.id === id);
    assert.equal(gun.branches[0].id, 'gunner');
    assert.equal(gun.composes, null, `${id} must show its prospect, not a composes line`);
    assert.equal(gun.prospect, remaining ? `Then ${remaining} more in Guns for Orbital Saw.` : 'Opens Orbital Saw.');
    take(run, id);
  }
  const evo = 'evolution_orbital_saw';
  assert.ok(!state.run.pilot.nodes.includes(evo));
  assert.match(readPilotHand(state).faces.find(f => f.id === evo).text, /bolts pierce eight ships/);
  take(run, evo);
});
