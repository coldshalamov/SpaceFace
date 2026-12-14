// The Mission Log's abandon confirmation must not lie about a Counterweight watch.
//
// The screen's generic abandon copy says "you will lose all progress" and "no payout will be
// issued". That is true for an ordinary contract, but the sim's own abandon path
// (src/systems/missions.js `abandonMission`) settles an unsettled Counterweight watch at once: the
// yard pays for the crates the pad already logged and the rest of the watch is dropped (SF-143). If
// the confirmation kept the generic pair, the player would be told their logged work pays nothing
// and then receive credits — the copy and the settlement would disagree.
//
// `abandonConfirmation` is the pure content the real 'abandon' click path passes to `confirm`, and
// the last test pins that path to it, so the tested words are the ones a player actually reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { abandonConfirmation, missionLogScreen } from '../src/ui/screens/missionLog.js';

const SETTLE_LINE = 'The yard settles now: logged crates are paid, the rest of the watch is dropped.';

test('an unsettled Counterweight watch confirms a settlement, never a forfeit', () => {
  const m = {
    id: 'cw',
    status: 'active',
    type: 'counterweight_watch',
    title: 'Counterweight Watch',
    counterweight: { settled: false },
  };
  const state = { missions: { active: [m] }, player: { credits: 0 } };
  const view = abandonConfirmation(m, state);

  assert.equal(view.title, 'Abandon Counterweight Watch?');
  assert.equal(view.confirmLabel, 'Abandon');
  assert.equal(view.danger, true);
  assert.ok(view.body.includes(SETTLE_LINE), view.body);
  assert.ok(!view.body.includes('No payout will be issued.'), `no-payout line must not appear: ${view.body}`);
  assert.ok(!view.body.includes('You will lose all progress'), `progress-forfeit line must not appear: ${view.body}`);
});

test('an ordinary contract keeps the forfeit wording, including the collateral line', () => {
  const m = {
    id: 'c1',
    status: 'active',
    type: 'cargo_delivery',
    title: 'Ore Run',
    collateral_cr: 120,
    params: {},
  };
  const state = { missions: { active: [m] }, player: { credits: 0 } };
  const view = abandonConfirmation(m, state);

  assert.equal(view.title, 'Abandon Ore Run?');
  assert.ok(view.body.includes('You will lose all progress on this contract.'), view.body);
  assert.ok(view.body.includes('No payout will be issued.'), view.body);
  assert.ok(view.body.includes('120 cr stake forfeited'), view.body);
  assert.ok(!view.body.includes('The yard settles now'), `settle line must not appear: ${view.body}`);
});

test('the live abandon click path builds its confirmation from the exported helper', async () => {
  const source = await readFile(new URL('../src/ui/screens/missionLog.js', import.meta.url), 'utf8');
  assert.match(
    source,
    /await confirm\(\s*abandonConfirmation\(/,
    "the real 'abandon' handler must confirm with abandonConfirmation(...) so the tested copy is the live copy",
  );
  // The module loaded above, and the screen it exports is the same object the handler lives on.
  assert.equal(missionLogScreen.id, 'missionLog');
});
