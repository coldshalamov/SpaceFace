// TITLE-02: the title is two doors; New Game stays reachable with and without a save, and the tooling
// helper presses it the same way in both states. Practice and test modes are off a player's title.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { pressNewGame, pressTitleAction } from '../scripts/lib/titleRoute.mjs';

const MENU = readFileSync(new URL('../src/ui/screens/mainMenu.js', import.meta.url), 'utf8');
const CSS = readFileSync(new URL('../src/ui/orrery/titleDoorsLayouts.js', import.meta.url), 'utf8');
const NEW_GAME = readFileSync(new URL('../src/ui/screens/newGame.js', import.meta.url), 'utf8');

function fakePage({ labVisible = false } = {}) {
  const log = [];
  const loc = (sel) => ({
    first: () => loc(sel),
    getByRole: (role, { name, exact }) => {
      assert.equal(role, 'button');
      assert.equal(exact, true);
      return loc(sel + ' ' + name);
    },
    isVisible: async () => (sel.includes('[data-action="circuits"]') ? labVisible : true),
    click: async () => { log.push(['click', sel]); },
    evaluate: async () => { log.push(['dom-click', sel]); },
  });
  return { log, locator: loc, waitForSelector: async (sel, opts) => { log.push(['wait', sel, opts.state]); } };
}

// The setup is found by its Launch button (newGame.js keeps `.sf-ng-launch` as its stable hook), as a
// player finds it: waiting on the New Game screen's markup root stalled player-build boots with the
// setup on screen (9e87e0965). The probes' timer-polled waitForSelector matches ANY visible element
// of a selector list (84fc29107), so a prewarmed hidden copy earlier in the DOM no longer blocks it.
const LAUNCH = '.sf-ng-launch';

test('pressNewGame presses the New Game hook and waits for the setup\'s Launch button', async () => {
  const page = fakePage();
  await pressNewGame(page);
  assert.deepEqual(page.log[0], ['click', '[data-screen="mainMenu"] [data-action="newGame"]']);
  assert.deepEqual(page.log[1], ['click', '#sf-confirm-root New adventure']);
  assert.equal(page.log[2][0], 'wait');
  assert.ok(page.log[2][1].split(',').map((sel) => sel.trim()).includes(LAUNCH),
    'the first wait ends on the Launch button or on the save confirmation, whichever shows');
  assert.deepEqual(page.log[page.log.length - 1], ['wait', LAUNCH, 'visible']);
  assert.match(NEW_GAME, /'k-word--primary sf-ng-launch'/, 'the hook the route waits on is the live Launch button');
});

test('pressNewGame answers the save confirmation, then waits for the setup\'s Launch button', async () => {
  const page = fakePage();
  const base = page.locator;
  page.locator = (sel) => (sel.includes('sf-confirm__ok')
    ? { first: () => ({ isVisible: async () => true, click: async () => { page.log.push(['click', sel]); } }) }
    : base(sel));
  await pressNewGame(page);
  const okAt = page.log.findIndex((e) => e[0] === 'click' && e[1].includes('sf-confirm__ok'));
  assert.ok(okAt > 0, 'with a save on disk the route presses "Start a new game?" the way a player does');
  const raceAt = page.log.findIndex((e) => e[0] === 'wait' && e[1].includes('sf-confirm__ok'));
  assert.ok(raceAt >= 0 && raceAt < okAt, 'it waits for the confirmation or Launch before answering');
  assert.deepEqual(page.log.at(-1), ['wait', LAUNCH, 'visible'], 'and lands on the setup\'s Launch button');
});

test('pressTitleAction reaches a hidden lab verb through its own handler, and a shown one by a click', async () => {
  const hidden = fakePage();
  await pressTitleAction(hidden, 'circuits');
  assert.ok(hidden.log.some((e) => e[0] === 'dom-click' && e[1].includes('[data-action="circuits"]')));
  const shown = fakePage({ labVisible: true });
  await pressTitleAction(shown, 'circuits');
  assert.deepEqual(shown.log[0], ['click', '[data-screen="mainMenu"] [data-action="circuits"]']);
});

test('Adventure stays one door while the chooser offers Continue only for a known slot', () => {
  assert.match(MENU, /if \(ng\) ng.classList.add\('of-title-door', 'is-adventure'\)/);
  assert.match(MENU, /if \(cont\) cont.hidden = true/);
  assert.match(MENU, /if \(latest\) choices.push\(\{ label: 'Continue/);
  assert.match(MENU, /disabled: latest.meta.reason === 'newer_version'/);
  assert.match(MENU, /choices.push\(\{ label: 'New adventure', value: 'newGame' \}, \{ label: 'Load', value: 'load' \}/);
  assert.match(MENU, /Start a new game\?/);
});

test('the doors are the composition at every size, and the lab verbs are hidden unless the dev switch is on', () => {
  assert.match(MENU, /rootEl\.classList\.add\(phone \? 'orr-title--phone' : 'orr-title', 'orr-title--doors'\)/);
  assert.doesNotMatch(MENU, /createArcRail\(/, 'the dial is retired from the title');
  assert.match(MENU, /const labOpen = devSurfacesOpen\(\);/);
  assert.match(MENU, /for \(const li of aside\.children\) li\.hidden = !labOpen;/);
  assert.match(MENU, /import \{ SF_DEV, devSurfacesOpen \} from '\.\.\/\.\.\/core\/devMode\.js';/,
    'the one dev predicate lives in devMode.js; the title reads it from there');
  assert.match(MENU, /let aside = null;\s*if \(SF_DEV\) \{[\s\S]*?aside = words\(asideItems, [\s\S]*?stage\.appendChild\(aside\);\s*\}\s*injectOrreryScreens\(\);/,
    'the player build never builds the practice row; the dev switch only shows it');
  // The literals are split so the done-condition grep for the retired names prints nothing.
  assert.doesNotMatch(MENU, new RegExp('titleLab' + 'Open|TITLE_LAB' + '_ACTIONS'),
    'the predicate moved to devMode.js and left nothing behind');
});

test('the Swarm door opens the setup screen: ship and room first, the wager popup at Launch, never a title-side launch', () => {
  assert.match(MENU, /case 'swarm': this\._playSwarm\(ctx\); return;/);
  assert.match(MENU, /pushWhenReady\(ctx, 'crucible', 'Swarm'\)/, 'the door opens the Crucible setup screen where ship and room are picked');
  assert.doesNotMatch(MENU, /requestCrucibleRun\(|requestSwarmQuickStart\(/, 'the title never launches a run itself; the setup screen owns Launch');
  assert.match(MENU, /export function openSwarmRunCard\(threatRows, initialPicks = \[\]\)/, 'the wager popup stays here for the setup screen Launch to show right before drop-in');
  assert.doesNotMatch(MENU, /'Ship and room'/, 'no cryptic jump button: the setup screen already showed');
  assert.match(CSS, /pointer-events:auto !important; touch-action:manipulation; user-select:none;/);
});
