export const SWARM_RUN_OVER_AGAIN = '[data-screen="crucibleResults"][data-plate]:not([data-plate="reading"]) .sf-runover__again[data-action="again"]';
const MAIN_MENU = '[data-screen="mainMenu"]';
const PAUSE = '[data-screen="pause"]';
const CONFIRM = '#sf-confirm-root .sf-confirm__ok';

const visibleControl = (page, selector) => page.locator(`${selector}:visible`).first();

export async function launchSwarmRoundOne(page) {
  await visibleControl(page, `${MAIN_MENU} [data-action="swarm"]`).click({ timeout: 60_000 });
  await page.locator('[data-screen="crucible"]')
    .getByRole('button', { name: 'Launch round 1', exact: true }).click({ timeout: 60_000 });
}

async function confirmPauseAction(page, label) {
  const pause = visibleControl(page, PAUSE);
  if (!await pause.isVisible()) await page.keyboard.press('Escape');
  await pause.getByRole('button', { name: label, exact: true }).click({ timeout: 20_000 });
  await visibleControl(page, CONFIRM).click({ timeout: 10_000 });
}

export async function settleSwarmRunOver(page) {
  const runEnded = await page.evaluate(() => {
    const phase = window.SF?.state?.run?.phase;
    return phase === 'ended' || phase === 'victory'
      || window.SF?.ctx?.screenManager?.top?.() === 'crucibleResults';
  });
  if (!runEnded) await confirmPauseAction(page, 'End run');
  await visibleControl(page, SWARM_RUN_OVER_AGAIN).waitFor({ state: 'visible', timeout: 30_000 });
}

export async function clickSwarmAgain(page) {
  await visibleControl(page, SWARM_RUN_OVER_AGAIN).click({ timeout: 15_000 });
}

async function waitForTitle(page) {
  await page.waitForFunction(() => window.SF?.state?.mode === 'menu', null, { timeout: 30_000 });
  await visibleControl(page, MAIN_MENU).waitFor({ state: 'visible', timeout: 30_000 });
}

export async function leaveSwarmRunOver(page) {
  await visibleControl(page, '[data-screen="crucibleResults"] .sf-runover__menu').click({ timeout: 15_000 });
  await waitForTitle(page);
}

export async function leaveAdventure(page) {
  const gameOver = visibleControl(page, '[data-screen="gameOver"]');
  if (await gameOver.isVisible()) {
    await gameOver.getByRole('button', { name: 'Return to title screen to continue or load another save' })
      .click({ timeout: 20_000 });
  } else if (!await visibleControl(page, MAIN_MENU).isVisible()) {
    await confirmPauseAction(page, 'Main Menu');
  }
  await waitForTitle(page);
}

export async function readSwarmRunOverDom(page, number) {
  const facts = await page.evaluate((selector) => {
    const state = window.SF?.state;
    const settledAgain = [...document.querySelectorAll(selector)]
      .find(button => button.getClientRects().length && getComputedStyle(button).visibility === 'visible');
    return {
      runRuleset: state?.run?.ruleset ?? null,
      runPhase: state?.run?.phase ?? null,
      screen: window.SF?.ctx?.screenManager?.top?.() ?? null,
      runOverPlate: settledAgain?.closest('[data-screen="crucibleResults"]')?.dataset.plate ?? null,
      dom: { nodes: document.getElementsByTagName('*').length },
    };
  }, SWARM_RUN_OVER_AGAIN);
  return { step: `run${number}-runover`, ...facts };
}

export function swarmRunOverDomVerdict({ args, samples }) {
  if (args.runs < 5 || args.route === 'adventure') return null;
  const runs = [1, 5].map((number) => {
    const row = samples.find((sample) => sample.step === `run${number}-runover`);
    const comparable = row?.runRuleset === 'swarm' && row.runPhase === 'ended'
      && row.screen === 'crucibleResults' && row.runOverPlate && row.runOverPlate !== 'reading';
    const nodes = row?.dom?.nodes;
    return { number, nodes: comparable && Number.isSafeInteger(nodes) && nodes > 0 ? nodes : null };
  });
  const [first, fifth] = runs;
  const missingRuns = runs.filter((run) => run.nodes === null).map((run) => run.number);
  const changePct = missingRuns.length ? null : ((fifth.nodes - first.nodes) * 100) / first.nodes;
  const limitPct = 2;
  return {
    verdict: changePct !== null && Math.abs(changePct) <= limitPct ? 'PASS' : 'FAIL',
    run1Nodes: first.nodes, run5Nodes: fifth.nodes, changePct, limitPct, missingRuns,
  };
}
