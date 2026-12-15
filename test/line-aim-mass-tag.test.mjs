// fh2-feel-verbs-line-aim-mass-tag: the Rope prompt carries how heavy the aimed-at body is
// relative to your ship (x0.4 LIGHT … x6.0 HUGE), on the free Line pill and at the locked
// selection sigil. Weight informs, it never refuses (R12): a HUGE tag is an invitation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { massTag, massTagText, resolveMasslineBracketRead, bracketReadText } from '../src/ui/line/model.js';

const PLAYER = 1000;

test('tiers follow the brief edges: 0.5 LIGHT boundary, 1.5 EVEN top, 4 HEAVY top', () => {
  assert.deepEqual(massTag({ mass: 400 }, PLAYER), { ratio: 0.4, tier: 'LIGHT', text: 'x0.4 LIGHT' });
  assert.equal(massTag({ mass: 499 }, PLAYER).tier, 'LIGHT', 'below 0.5 is LIGHT');
  assert.deepEqual(massTag({ mass: 500 }, PLAYER), { ratio: 0.5, tier: 'EVEN', text: 'x0.5 EVEN' });
  assert.equal(massTag({ mass: 1400 }, PLAYER).text, 'x1.4 EVEN', 'the tier table, not the loose example, puts 1.4 in EVEN');
  assert.equal(massTag({ mass: 1500 }, PLAYER).tier, 'EVEN', '1.5 is still EVEN');
  assert.equal(massTag({ mass: 1600 }, PLAYER).text, 'x1.6 HEAVY');
  assert.equal(massTag({ mass: 4000 }, PLAYER).tier, 'HEAVY', '4 exactly is still HEAVY');
  assert.equal(massTag({ mass: 4001 }, PLAYER).tier, 'HUGE', 'above 4 is HUGE');
  assert.equal(massTag({ mass: 6000 }, PLAYER).text, 'x6.0 HUGE');
});

test('ratio prints one decimal under 10 and whole at 10 and above', () => {
  assert.equal(massTag({ mass: 9990 }, PLAYER).text, 'x10.0 HUGE', 'just under 10 keeps the decimal (9.99 rounds to 10.0)');
  assert.equal(massTag({ mass: 12000 }, PLAYER).text, 'x12 HUGE');
  assert.equal(massTag({ mass: 180000 }, 6000).text, 'x30 HUGE');
  assert.equal(massTagText({ mass: 2500 }, PLAYER), 'x2.5 HEAVY');
});

test('the coupled masses win: physics body, then the streamed bodyMassT, then authored mass', () => {
  assert.equal(massTag({ mass: 1, physicsBody: { mass: 18000 } }, 6000).text, 'x3.0 HEAVY');
  assert.equal(massTag({ bodyMassT: 2500 }, PLAYER).text, 'x2.5 HEAVY', 'a worker-mirrored mass tags like a live one');
  assert.equal(massTag({ mass: 2000 }, { mass: 1000 }).text, 'x2.0 HEAVY', 'the player ship may be handed over as its entity');
});

test('no tag when there is no target or no mass to ratio', () => {
  assert.equal(massTag(null, PLAYER), null);
  assert.equal(massTag(undefined, PLAYER), null);
  assert.equal(massTag({ mass: 0 }, PLAYER), null);
  assert.equal(massTag({}, PLAYER), null);
  assert.equal(massTag({ mass: 400 }, 0), null, 'no self mass, no claim');
  assert.equal(massTag({ mass: 400 }, NaN), null);
  assert.equal(massTagText(null, PLAYER), '');
});

test('a station or bolted anchor explains the swing while a free load keeps its mass comparison', () => {
  const station = { type: 'station', bodyMassT: PLAYER * 16948 };
  assert.equal(massTagText(station, PLAYER), 'ANCHOR');
  assert.equal(massTag(station, PLAYER).ratio, 16948);
  const body = { type: 'asteroid', fixedBody: true, mass: PLAYER * 6 };
  assert.equal(massTagText(body, PLAYER), 'ANCHOR');
  body.physicsBody = { dynamic: true, mass: body.mass };
  assert.equal(massTagText(body, PLAYER), 'x6.0 HUGE', 'a released rock can move again');
});

test('a huge target is never a refusal: the tag informs and the bracket still says CAN', () => {
  for (const mass of [400, 2500, 6000, 180000]) {
    const tag = massTag({ mass }, PLAYER);
    assert.ok(tag, `mass ${mass} tags`);
    assert.equal('refused' in tag, false, 'a mass tag carries no refusal');
    assert.equal('denied' in tag, false);
    const read = resolveMasslineBracketRead('ready', null);
    assert.equal(read.state, 'CAN', `mass ${mass} never turns a ready latch denied`);
    assert.equal(bracketReadText(read), 'CAN');
  }
  assert.equal(massTag({ mass: 180000 }, PLAYER).tier, 'HUGE');
});

test('both live prompt surfaces read the tag through the model', () => {
  const hud = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  const pill = readFileSync(new URL('../src/ui/masslineHud.js', import.meta.url), 'utf8');
  assert.match(hud, /massTag\(tgt, lineBodyMassT\(p\)\)/, 'the locked sigil tag reads the selection against the streamed player mass');
  assert.match(pill, /massTagText\(target, playerMass\)/, 'the free Line pill carries the tag text');
});
