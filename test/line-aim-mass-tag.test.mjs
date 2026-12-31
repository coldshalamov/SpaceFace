// Mass changes the swing. It never denies the catch.
import { selectionRangeText } from '../src/ui/targetPanel.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lineRelationWord } from '../src/core/flight/lineRelation.js';
import { resolveMasslineBracketRead, bracketReadText } from '../src/ui/line/model.js';
import * as model from '../src/ui/line/model.js';

const PLAYER = 1000;

test('the handling word follows the coupled masses: TOW, TUG, ANCHOR', () => {
  assert.equal(lineRelationWord({ mass: 400 }, PLAYER), 'TOW');
  assert.equal(lineRelationWord({ mass: 1000 }, PLAYER), 'TOW', 'no heavier than you: you pull it');
  assert.equal(lineRelationWord({ mass: 1001 }, PLAYER), 'TUG');
  assert.equal(lineRelationWord({ mass: 2999 }, PLAYER), 'TUG');
  assert.equal(lineRelationWord({ mass: 3000 }, PLAYER), 'ANCHOR', 'three times your mass: you swing round it');
  assert.equal(lineRelationWord({ mass: 1, physicsBody: { mass: 18000 } }, PLAYER), 'ANCHOR', 'the physics body wins');
  assert.equal(lineRelationWord({ bodyMassT: 2500 }, PLAYER), 'TUG', 'a worker-mirrored mass reads like a live one');
  assert.equal(lineRelationWord({ type: 'asteroid', fixedBody: true, mass: 10 }, PLAYER), 'ANCHOR', 'bolted down holds');
  assert.equal(lineRelationWord({ mass: 0 }, PLAYER), '', 'no mass, no word');
  assert.equal(lineRelationWord({ mass: 400 }, 0), '', 'no self mass, no claim');
});

test('a huge target is never a refusal: the bracket still says CAN', () => {
  for (const mass of [400, 2500, 6000, 180000]) {
    assert.ok(lineRelationWord({ mass }, PLAYER));
    const read = resolveMasslineBracketRead('ready', null);
    assert.equal(read.state, 'CAN', `mass ${mass} never turns a ready latch denied`);
    assert.equal(bracketReadText(read), 'CAN');
  }
});

test('the old ratio chip and the second scale are gone from the Line model', () => {
  for (const name of ['massTag', 'massTagText', 'massPreviewRead', 'massPreviewWord', 'MASS_BANDS',
    'resolveMassInterpretation', 'latchCouplingRead']) {
    assert.equal(name in model, false, `${name} is back: weight must speak one scale`);
  }
});

test('only the selected contact reports how it would swing, on the range row', () => {
  const player = { targetId: 14 };
  const pilot = { mass: 18, bodyMassT: 24 };
  const selected = { id: 14, mass: 60 };
  const read = () => selectionRangeText('CLOSE', selected, pilot, player);
  assert.equal(read(), 'CLOSE · TUG');
  selected.physicsBody = { mass: 72 };
  assert.equal(read(), 'CLOSE · ANCHOR');
  selected.physicsBody.mass = 22;
  assert.equal(read(), 'CLOSE · TOW');
  assert.equal(selectionRangeText('IN RANGE', { id: 11, mass: 2 }, pilot, player), 'IN RANGE');
  player.tether = { active: true, targetId: 11 };
  assert.equal(read(), 'CLOSE');
  player.tether.active = false;
  player.telekinesis = { phase: 'aim' };
  assert.equal(read(), 'CLOSE');
  player.telekinesis = null;
  selected.alive = false;
  assert.equal(read(), 'CLOSE');
});

test('weight stays off the world reticle and the pointer still has an accessible read', () => {
  const hud = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  const pill = readFileSync(new URL('../src/ui/masslineHud.js', import.meta.url), 'utf8');
  assert.doesNotMatch(hud, /lockMassTag|lineRelationWord/);
  assert.match(pill, /lineRelationWord\(target, lineBodyMassT\(player\)\)/);
  assert.doesNotMatch(`${hud}\n${pill}`, /`x\$\{|HEAVY HAUL|SWINGS LOOSE|'PAYLOAD'/, 'no ratio or mass band prints');
});
