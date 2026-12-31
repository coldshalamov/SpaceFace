// FX-HUD-FIGHT-TIER: weight speaks one scale, on the aim tag only. The Rope prompt says the ruled
// word from lineRelation.js — TOW (you pull it), TUG (even), ANCHOR (it holds, you swing) — never a
// ratio ('x12 HUGE'), a mass figure ('MASS 600 · SWINGS LOOSE') or a second scale (PAYLOAD / EVEN,
// LIGHT / HEAVY / CAPITAL). Weight informs, it never refuses (R12).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lineRelationWord } from '../src/core/flight/lineRelation.js';
import { resolveMasslineBracketRead, bracketReadText } from '../src/ui/line/model.js';
import * as model from '../src/ui/line/model.js';

const PLAYER = 1000;

test('the aim tag word follows the coupled masses: TOW, TUG, ANCHOR', () => {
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

test('both live prompt surfaces speak the ruled word and print no ratio', () => {
  const hud = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  const pill = readFileSync(new URL('../src/ui/masslineHud.js', import.meta.url), 'utf8');
  assert.match(hud, /lineRelationWord\(tgt, lineBodyMassT\(p\)\)/, 'the locked sigil tag reads the ruled word');
  assert.match(pill, /lineRelationWord\(target, playerMass\)/, 'the free Rope prompt reads the ruled word');
  assert.doesNotMatch(`${hud}\n${pill}`, /`x\$\{|HEAVY HAUL|SWINGS LOOSE|'PAYLOAD'/, 'no ratio or mass band prints');
});
