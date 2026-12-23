import test from 'node:test';
import assert from 'node:assert/strict';
import { firstBreak } from './helpers/swarm-hand.mjs';
import { installDom } from './helpers/mini-dom.mjs';
import { createPilotCardsView, readPilotHand } from '../src/ui/pilotCards.js';
import { readPilotTree, pilotNodeReading } from '../src/ui/screens/pilotTree.js';
import { pilotCardArtSvg } from '../src/ui/pilotCardArt.js';
import { compileFittedAttackSpec } from '../src/combat/adventureAttackReaders.js';
import { createLineage } from '../src/combat/attackLineage.js';
import { emitVolley } from '../src/combat/attackPropagation.js';
import { runPilotCardPool, pilotBendGroupFor, getPilotCard } from '../src/data/pilotTree.js';
import { telekinesisMaxBoxes, telekinesisLevelFor, telekinesisDeltaV, telekinesisRechargeS, telekinesisReleasesFrozen } from '../src/data/telekinesis.js';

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
    const cuts = [...pilotCardArtSvg(face).matchAll(/M(?:45|142) (\d+)H/g)].map(match => Number(match[1]) - 44);
    assert.deepEqual(cuts, [...before, ...after]);
    assert.equal(runPilotCardPool(state).some(card => card.id === shot), after.length < 4);
  }
});

test('the cast preview uses the granted row, the tight-box drone speed and the real cap', t => {
  const run = firstBreak(t, { level: 16 });
  const { state } = run;
  take(run, line);
  // The hands are seeded; take each Mind card as it is offered (a filler pick otherwise) until
  // Strong Mind and Wide Mind are both at their caps, checking every face on the way.
  const want = { [mind]: 3, [wide]: 2 };
  for (let guard = 0; guard < 14 && (want[mind] || want[wide]); guard++) {
    const faces = readPilotHand(state).faces;
    const face = faces.find(f => want[f.id] > 0);
    if (!face) { take(run, faces.find(f => f.id !== mind && f.id !== wide).id); continue; }
    const id = face.id;
    want[id] -= 1;
    const before = telekinesisMaxBoxes(state);
    take(run, id);
    if (id === wide) {
      assert.ok(face.text.includes(before + ' → ' + telekinesisMaxBoxes(state)));
    } else {
      const level = telekinesisLevelFor(state);
      const speed = telekinesisDeltaV(level, [{ x0: 0, x1: 48, z0: 0, z1: 48 }], { type: 'ship', mass: 16 });
      assert.ok(face.text.includes('→ ' + Math.round(speed) + ' wu/s'));
      assert.ok(face.text.includes(telekinesisRechargeS(level) + ' s recharge'));
      if (face.text.includes('Freezes')) assert.ok(telekinesisReleasesFrozen(state));
    }
  }
  assert.deepEqual(want, { [mind]: 0, [wide]: 0 }, 'both Mind cards reached their caps');
  assert.equal(telekinesisMaxBoxes(state), 6);
  assert.ok(!runPilotCardPool(state).some(card => card.id === wide || card.id === mind));
});

test('the Line pilot sees the remaining Guns cost, then gets offered Orbital Saw as its own pick', t => {
  const run = firstBreak(t, { level: 26 });
  const { state } = run;
  // Four Line points first (a filler outside Guns when no Line card is dealt). Long Reel stops
  // at rank 3, so the fourth point comes from another Line card when one is offered.
  for (let guard = 0; guard < 16 && state.run.pilot.points.rigger !== 4; guard++) {
    const faces = readPilotHand(state).faces;
    take(run, (faces.find(f => f.id === line) || faces.find(f => f.branches[0].id === 'rigger') || faces.find(f => f.branches[0].id !== 'gunner' && f.kind === 'node')).id);
  }
  assert.equal(state.run.pilot.points.rigger, 4);
  for (let remaining = 3; remaining >= 0;) {
    const faces = readPilotHand(state).faces;
    const gun = faces.find(f => f.branches[0].id === 'gunner' && f.prospect);
    if (!gun) { take(run, faces.find(f => f.branches[0].id !== 'gunner' && f.kind === 'node').id); continue; }
    assert.match(gun.prospect, /Orbital Saw.*Fire down the Line/);
    assert.ok(gun.prospect.includes(remaining ? 'Guns +' + remaining : 'can appear next'));
    take(run, gun.id);
    remaining -= 1;
  }
  const evo = 'evolution_orbital_saw';
  assert.ok(!state.run.pilot.nodes.includes(evo));
  assert.match(readPilotHand(state).faces.find(f => f.id === evo).text, /every shot/);
  take(run, evo);
});

test('a focused bend names the sibling that remains locked on the reopened Pilot Tree', t => {
  const run = firstBreak(t, { level: 26 });
  const { state, bus } = run;
  // Grow Powers from whatever the seeded hands offer until a hand deals a power bend.
  const bendIn = () => readPilotHand(state).ids.find(id => pilotBendGroupFor(id));
  for (let guard = 0; guard < 24 && !bendIn(); guard++) {
    const faces = readPilotHand(state).faces;
    const plain = faces.filter(f => f.kind === 'node');
    take(run, (plain.find(f => f.branches[0].id === 'conjurer') || plain[0] || faces[0]).id);
  }
  const bendId = bendIn();
  assert.ok(bendId, 'a seeded hand deals a power bend');
  const [siblingId] = pilotBendGroupFor(bendId).siblings;
  const { document, restore } = installDom();
  t.after(restore);
  const create = document.createElement;
  document.createElement = tag => {
    const node = create(tag);
    node.append = (...children) => children.forEach(child => node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child));
    node.replaceChildren = (...children) => { node.innerHTML = ''; node.append(...children); };
    return node;
  };
  const view = createPilotCardsView({ state, bus, host: document.body, doc: document });
  t.after(() => view.destroy());
  const button = view.cards.find(b => b.dataset.nodeId === bendId);
  assert.equal(button.querySelector('.pc__tag--bend').textContent, 'Locks out ' + getPilotCard(siblingId).name);
  button.focus();
  document.activeElement.click();
  const sibling = pilotNodeReading(readPilotTree(state), siblingId);
  assert.equal(sibling.state, 'locked');
  assert.match(sibling.prerequisite, new RegExp('you took ' + getPilotCard(bendId).name));
  assert.equal(sibling.action.enabled, false);
});
