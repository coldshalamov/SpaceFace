// TITLE-02: the title is two doors; New Game stays reachable with and without a save, and the tooling
// helper presses it the same way in both states. Practice and test modes are off a player's title.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { pressNewGame, pressTitleAction } from '../scripts/lib/titleRoute.mjs';

const MENU = readFileSync(new URL('../src/ui/screens/mainMenu.js', import.meta.url), 'utf8');
const CSS = readFileSync(new URL('../src/ui/orrery/titleDoorsLayouts.js', import.meta.url), 'utf8');

function fakePage({ labVisible = false } = {}) {
  const log = [];
  const loc = (sel) => ({
    first: () => loc(sel),
    isVisible: async () => (sel.includes('[data-action="circuits"]') ? labVisible : true),
    click: async () => { log.push(['click', sel]); },
    evaluate: async () => { log.push(['dom-click', sel]); },
  });
  return { log, locator: loc, waitForSelector: async (sel, opts) => { log.push(['wait', sel, opts.state]); } };
}

test('pressNewGame presses the New Game hook and waits for the New Game screen', async () => {
  const page = fakePage();
  await pressNewGame(page);
  assert.deepEqual(page.log[0], ['click', '[data-screen="mainMenu"] [data-action="newGame"]']);
  assert.equal(page.log[1][0], 'wait');
  assert.deepEqual(page.log[page.log.length - 1], ['wait', '[data-screen="newGame"]', 'visible']);
});

test('pressNewGame reaches the save confirmation even when a prewarmed New Game screen comes first in the DOM', async () => {
  const page = fakePage();
  const base = page.locator;
  page.locator = (sel) => (sel.includes('sf-confirm__ok')
    ? { first: () => ({ isVisible: async () => true, click: async () => { page.log.push(['click', sel]); } }) }
    : base(sel));
  const waitForSelector = page.waitForSelector;
  page.waitForSelector = async (selector, options) => {
    if (selector.includes('sf-confirm__ok')) {
      assert.ok(selector.startsWith('[data-screen="newGame"]:visible,'),
        'the hidden screen must be excluded before Playwright picks the first matching element');
    }
    await waitForSelector(selector, options);
  };
  await pressNewGame(page);
  assert.ok(page.log.some((e) => e[0] === 'click' && e[1].includes('sf-confirm__ok')));
});

test('pressTitleAction reaches a hidden lab verb through its own handler, and a shown one by a click', async () => {
  const hidden = fakePage();
  await pressTitleAction(hidden, 'circuits');
  assert.ok(hidden.log.some((e) => e[0] === 'dom-click' && e[1].includes('[data-action="circuits"]')));
  const shown = fakePage({ labVisible: true });
  await pressTitleAction(shown, 'circuits');
  assert.deepEqual(shown.log[0], ['click', '[data-screen="mainMenu"] [data-action="circuits"]']);
});

test('with a save the Adventure door is Continue and New Game steps into the small row as its plain word', () => {
  assert.match(MENU, /const adventure = hasSave \? cont : ng/);
  assert.match(MENU, /ng\.classList\.add\('of-title-row-item'\)/);
  assert.match(CSS, /of-title-row-item > button\.of-door > \.of-door__plain \{ display:inline !important; \}/);
  assert.match(MENU, /Start a new game\?/);
});

test('while the shared store is the only thing that could enable Continue, the word waits in the small row as its plain self', () => {
  // DEMO-FIX-FRONT-1: a machine with no local save used to render the sync wait as a fully
  // dressed 'Checking saves' door card among the small row's words. The branch now tags the
  // li with the row-item class, so the word shows as its plain self (or hides once the sync
  // settles with nothing to continue).
  assert.match(MENU, /_layoutTitleRow\(checking = false\)/);
  assert.match(MENU, /if \(checking && !hasSave && cont\) cont\.classList\.add\('of-title-row-item'\)/);
  assert.match(MENU, /this\._layoutTitleRow\(true\)/);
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
  assert.doesNotMatch(MENU, /launchSwarmDoor\(|requestCrucibleRun\(|requestSwarmQuickStart\(/, 'the title never launches a run itself; the setup screen owns Launch');
  assert.match(MENU, /export function openSwarmRunCard\(threatRows, initialPicks = \[\]\)/, 'the wager popup stays here for the setup screen Launch to show right before drop-in');
  assert.doesNotMatch(MENU, /'Ship and room'/, 'no cryptic jump button: the setup screen already showed');
  assert.match(CSS, /pointer-events:auto !important; touch-action:manipulation; user-select:none;/);
});
