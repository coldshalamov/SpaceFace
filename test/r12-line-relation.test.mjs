// R12. Weight changes who moves. The accessible target read and the held
// line use the same body mass and fixed-body rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lineRelationWord, lineBodyMassT, lineBodyFixed, LINE_RELATION_ANCHOR_RATIO } from '../src/core/flight/lineRelation.js';

const hull = (mass) => ({ mass });

test('R12: a body no heavier than you TOWs — a Wasp on a Hitch is a throw, not a tug', () => {
  assert.equal(lineRelationWord(hull(16), 18), 'TOW', 'Wasp 16 t on a Hitch 18 t');
  assert.equal(lineRelationWord(hull(18), 18), 'TOW', 'an equal mass still swings round you');
  assert.equal(lineRelationWord(hull(16), 200), 'TOW', 'the crane: an Atlas drags a Wasp');
});

test('R12: up to (not including) three times your mass is a TUG', () => {
  assert.equal(lineRelationWord(hull(18.01), 18), 'TUG');
  assert.equal(lineRelationWord(hull(53.99), 18), 'TUG');
});

test('R12: three times your mass or more is an ANCHOR — the mosquito swings round it', () => {
  assert.equal(LINE_RELATION_ANCHOR_RATIO, 3);
  assert.equal(lineRelationWord(hull(54), 18), 'ANCHOR', 'exactly 3x is an anchor');
  assert.equal(lineRelationWord(hull(80), 18), 'ANCHOR', 'a Swarm boulder on a Hitch');
  assert.equal(lineRelationWord(hull(150), 24), 'ANCHOR', 'a Bruiser on a Hornet');
});

test('R12: a bolted body is an ANCHOR whatever its mass, on the main lane and from the worker mirror', () => {
  assert.equal(lineRelationWord({ mass: 8, physicsBody: { mass: 8, dynamic: false } }, 18), 'ANCHOR');
  assert.equal(lineRelationWord({ mass: 8, fixedBody: true }, 18), 'ANCHOR', 'worker-mirrored fixed flag');
  assert.equal(lineBodyFixed({ mass: 8 }), false);
});

test('R12: the physics body mass wins over the nominal mass, including the worker-mirrored figure', () => {
  assert.equal(lineBodyMassT({ mass: 12, physicsBody: { mass: 80 } }), 80);
  assert.equal(lineBodyMassT({ mass: 12, bodyMassT: 80 }), 80, 'worker-mirrored body mass');
  assert.equal(lineBodyMassT({ mass: 12 }), 12);
  assert.equal(lineRelationWord({ mass: 12, bodyMassT: 80 }, 18), 'ANCHOR');
});

test('R12: unknown masses say nothing rather than guess', () => {
  assert.equal(lineRelationWord({}, 18), '');
  assert.equal(lineRelationWord(hull(16), 0), '');
  assert.equal(lineRelationWord(null, 18), '');
});

test('R12: handling advice and the player mass come from the relation, not from line class', async () => {
  const { lineHandlingAdvice, linePlayerMassT } = await import('../src/core/flight/lineRelation.js');
  assert.match(lineHandlingAdvice('TOW'), /trails you/);
  assert.match(lineHandlingAdvice('TUG'), /drags you as much as you drag it/);
  assert.match(lineHandlingAdvice('ANCHOR'), /moves slowly.*swing round it/, 'a heavy loose load moves, slowly');
  assert.match(lineHandlingAdvice('ANCHOR', { fixedBody: true }), /will not move/, 'only a fixed body never moves');
  assert.equal(lineHandlingAdvice(''), '');
  for (const word of ['TOW', 'TUG', 'ANCHOR']) assert.doesNotMatch(lineHandlingAdvice(word), /class|strain|snap|heat|cool/i);
  const player = { id: 1, mass: 18, bodyMassT: 24 };
  assert.equal(linePlayerMassT({ playerId: 1, entities: new Map([[1, player]]) }), 24);
  assert.equal(linePlayerMassT({ player: { mass: 18 } }), 18);
  assert.equal(linePlayerMassT({}), 0);
});

test('R12: the accessible relation follows the marked life, including a recycled id', async () => {
  const { acquisitionDisplayTarget } = await import('../src/ui/line/model.js');
  const rock = { id: 50, mass: 80, occupantGeneration: 4, alive: true, pos: { x: 30, z: 0 } };
  const state = { entities: new Map([[rock.id, rock]]) };
  const pick = { targetId: rock.id, occupantGeneration: 4 };
  const relation = () => lineRelationWord(acquisitionDisplayTarget(state, pick), 18);
  assert.equal(relation(), 'ANCHOR');
  rock.occupantGeneration++;
  rock.mass = 10;
  assert.equal(relation(), '', 'an old mark cannot describe the replacement');
  pick.occupantGeneration++;
  assert.equal(relation(), 'TOW');
  rock.alive = false;
  assert.equal(relation(), '');
});
