// Public routes: main menu → mode select → preparation/loadout → spawn → play, through the DOM
// controls a player clicks. No game service is called to skip a step.

import { quoteLoadError } from './environment.mjs';
import { consumePageConditionValue } from '../lib/playwrightCspPolling.mjs';
import { pressNewGame } from '../lib/titleRoute.mjs';
import { DEFAULT_STARTER_ID, starterById } from '../../src/data/newGameDefaults.js';

// Readiness budgets are wall-clock: a saturated machine makes a healthy route read as broken.
// SF_CHECK_BUDGET_SCALE multiplies every fresh budget below (check-game-playable.mjs and
// gate.mjs share the same knob); a `remaining`-of-deadline wait is already scaled upstream.
const BUDGET_SCALE = Math.max(1, Number(process.env.SF_CHECK_BUDGET_SCALE) || 1);
export const T = (ms) => Math.round(ms * BUDGET_SCALE);

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** Page text that is a load failure, or null. The sentence is the player's, quoted unchanged. */
export async function readLoadError(page) {
  const text = await page.evaluate(() => (document.body && document.body.innerText) || '').catch(() => '');
  return quoteLoadError(text);
}

function environmentError(quote) {
  const err = new Error(quote);
  err.environmentQuote = quote;
  return err;
}

/**
 * The terminal startup surface's own cause, when the game has already stopped trying.
 *
 * Three owners present a terminal failure, and all must be read or the route keeps polling
 * for its whole timeout and reports a generic timeout over a cause the player can see:
 *  - runtimeFailurePresenter stops play and mounts an alertdialog over the boot surface.
 *    The temporary #runtime-reconnecting dialog is separate and may still recover.
 *  - `failGameStart` / loadingPresenter retire the opening paint hold and put a public Retry /
 *    Back to menu pane inside #boot-overlay, marked `data-startup-failure="true"` on the pane.
 *  - the boot shell's failed import marks #boot-overlay itself `data-startup-failure="failed"`
 *    and writes the module error into the loading label/detail ("Reload to retry. ... (The
 *    requested module ... does not provide an export named ...)"). `retrying` is that shell
 *    scheduling one reload, not a terminal state, so it is left to the reload.
 *
 * The surfaces stay in the DOM after a retry/back, so only a VISIBLE one on a VISIBLE overlay
 * counts; a stale node under a hidden overlay is not a failure.
 */
export async function readStartupFailure(page) {
  const facts = await page.evaluate(() => {
    const overlay = document.getElementById('boot-overlay');
    if (!overlay) return { found: false };
    const runtime = overlay.querySelector('.sf-launch-failed[role="alertdialog"][aria-labelledby="runtime-failure-headline"]');
    const pane = runtime || overlay.querySelector('[data-startup-failure="true"]');
    const bootShell = !pane && overlay.getAttribute('data-startup-failure') === 'failed';
    if (!pane && !bootShell) return { found: false };
    const overlayStyle = getComputedStyle(overlay);
    const node = pane || overlay;
    const nodeStyle = getComputedStyle(node);
    const line = (sel) => String((node.querySelector(sel) || {}).textContent || '').replace(/\s+/g, ' ').trim();
    const overlayVisible = overlayStyle.display !== 'none' && overlayStyle.visibility !== 'hidden'
      && Number(overlayStyle.opacity) >= 0.05;
    if (pane) {
      return {
        found: true,
        overlayVisible,
        runtime: !!runtime,
        message: runtime?.getAttribute('data-failure-message'),
        fills: line('.sf-state__fills'),
        paneVisible: nodeStyle.display !== 'none' && nodeStyle.visibility !== 'hidden'
          && node.getClientRects().length > 0,
        stage: String(pane.getAttribute('data-startup-stage') || ''),
        code: String(pane.getAttribute('data-startup-code')
          || (pane.querySelector('.sf-state__word') || {}).getAttribute?.('data-sf-code') || ''),
        headline: line('.sf-state__head'),
        detail: pane.getAttribute('data-startup-diagnostic') || line('.sf-state__detail'),
        text: String(pane.innerText || ''),
      };
    }
    return {
      found: true,
      overlayVisible,
      paneVisible: overlayVisible && node.getClientRects().length > 0,
      stage: 'boot import',
      code: 'BOOT_IMPORT',
      headline: line('[data-loading-label]'),
      detail: line('[data-loading-detail]'),
      text: String(overlay.innerText || ''),
    };
  }).catch(() => ({ found: false }));
  return startupFailureQuote(facts);
}

/** Pure decision for [readStartupFailure]: the player's stage, code and cause, or null. */
export function startupFailureQuote(facts = {}) {
  if (!facts || facts.found !== true || facts.overlayVisible !== true || facts.paneVisible !== true) return null;
  const stage = norm(facts.stage) || 'startup';
  const code = norm(facts.code);
  if (facts.runtime) {
    const cause = [facts.fills, facts.detail, facts.message].map(norm).filter(Boolean);
    return `${norm(facts.headline) || 'Runtime failure'}${code ? ` (${code})` : ''}: ${cause.join(' ') || norm(facts.text)}`;
  }
  const reported = norm(facts.detail) || norm(facts.text) || norm(facts.headline) || 'the launch stopped';
  return `startup failed during ${stage}${code ? ` (${code})` : ''}: ${reported}`;
}

// A terminal startup pane is the game's own verdict, so it must never be re-classified as a host
// problem by the load-string whitelist. run.mjs checks this marker before that whitelist.
function startupFailureError(quote) {
  const err = new Error(quote);
  err.startupFailure = quote;
  return err;
}

async function checkLaunchFailure(page) {
  const quote = await readLoadError(page);
  const failure = await readStartupFailure(page);
  if (failure) throw startupFailureError(failure);
  if (quote) throw environmentError(quote);
}

// Recheck the terminal surface only when a long launch wait stalls. Keep the
// original deadline and native polling, with no competing poll left on the page.
export async function waitForLaunchCondition(page, predicate, argument, { timeout }) {
  const deadline = Date.now() + timeout;
  let remaining = timeout;
  for (;;) {
    const slice = Math.min(remaining, 2000);
    try {
      return await page.waitForFunction(predicate, argument, { timeout: slice });
    } catch (error) {
      if (error?.name !== 'TimeoutError') throw error;
      const failure = await readStartupFailure(page);
      if (failure) throw startupFailureError(failure);
      remaining = Math.min(remaining - slice, deadline - Date.now());
      if (remaining <= 0) {
        if (slice === timeout) throw error;
        const expired = new Error(`Launch condition timed out after ${timeout}ms. Last poll: ${error.message}`, { cause: error });
        expired.name = 'TimeoutError';
        throw expired;
      }
    }
  }
}

export async function bootToMenu(page, baseUrl, step) {
  // The module entrypoint can keep DOMContentLoaded pending while the game initializes. Commit
  // is enough to begin polling the public startup surface; the readiness loop below owns the
  // longer menu deadline and can report the game's terminal startup pane directly.
  await page.goto(baseUrl, { waitUntil: 'commit' });
  const budgetMs = T(180000);
  const deadline = Date.now() + budgetMs;
  while (Date.now() < deadline) {
    await checkLaunchFailure(page);
    const ready = await page.evaluate(() => {
      const el = document.querySelector('[data-screen="mainMenu"]');
      return !!(window.SF && window.SF.state && window.SF.bus && el && getComputedStyle(el).display !== 'none');
    }).catch(() => false);
    if (ready) {
      await dismissCinematicIntro(page, step, { timeout: T(15_000) });
      step('main menu', true, 'menu visible');
      return;
    }
    await page.waitForTimeout(400);
  }
  await checkLaunchFailure(page);
  throw new Error(`main menu did not appear within ${Math.round(budgetMs / 1000)}s`);
}

/** Dismiss the public cinematic through its Space control. */
export async function dismissCinematicIntro(page, step = () => {}, { timeout = 15_000 } = {}) {
  const deadline = Date.now() + T(timeout);
  let shown = false;
  let spacePresses = 0;
  const readState = () => page.evaluate(() => {
    const visible = (node) => {
      if (!node || node.hidden) return false;
      const style = getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden'
        && rect.width > 0 && rect.height > 0;
    };
    const splash = document.getElementById('cinematic-splash');
    const otherModal = [...document.querySelectorAll('[aria-modal="true"]')].find((node) => {
      if (node.id === 'cinematic-splash') return false;
      // perf-lane: the main menu is the screen the cinematic plays over (bootToMenu waits for it), not an unrelated modal.
      if (node.closest?.('[data-screen="mainMenu"]')) return false;
      return visible(node);
    });
    return { splashVisible: visible(splash), splashClosing: !!splash?.classList.contains('is-closing'),
      otherModalActive: !!otherModal,
      otherModalTitle: String(otherModal?.getAttribute('aria-label') || otherModal?.querySelector('h1,h2,[role="heading"]')?.textContent || '').replace(/\s+/g, ' ').trim() || null };
  });
  const finish = () => {
    if (shown) {
      const message = spacePresses ? 'visible cinematic dismissed with Space' : 'visible cinematic finished';
      step('intro-dismissed', true, message);
    } else step('intro-not-shown', true, 'fresh route reached the menu without a visible cinematic');
    return { shown, spacePresses };
  };

  while (Date.now() < deadline) {
    const last = await readState();
    if (!last.splashVisible) return finish();
    shown = true;

    if (last.otherModalActive) {
      throw new Error(`cinematic input is blocked by an unrelated active modal; ${JSON.stringify(last)}`);
    }

    // Focus returns to the menu while the cinematic is still fading. Space would activate that menu.
    if (!last.splashClosing) {
      await page.keyboard.press('Space');
      spacePresses++;
    }
    const remaining = Math.max(1, deadline - Date.now());
    try {
      await page.waitForFunction((waitingForFade) => {
        const visible = (node) => {
          if (!node || node.hidden) return false;
          const style = getComputedStyle(node);
          const rect = node.getBoundingClientRect();
          return style.display !== 'none' && style.visibility !== 'hidden'
            && rect.width > 0 && rect.height > 0;
        };
        const splash = document.getElementById('cinematic-splash');
        const otherModal = [...document.querySelectorAll('[aria-modal="true"]')].find((node) => {
          if (node.id === 'cinematic-splash') return false;
          // perf-lane: the main menu is the screen the cinematic plays over (bootToMenu waits for it), not an unrelated modal.
          if (node.closest?.('[data-screen="mainMenu"]')) return false;
          return visible(node);
        });
        return !visible(splash) || (!waitingForFade && splash.classList.contains('is-closing'))
          || !!otherModal;
      }, last.splashClosing, { timeout: remaining });
    } catch (error) {
      if (error?.name !== 'TimeoutError') throw error;
    }
  }

  // The fade can finish at the deadline, after the last poll.
  const last = await readState();
  if (!last.splashVisible) return finish();
  throw new Error(`cinematic did not dismiss within ${T(timeout)}ms; ${JSON.stringify({ ...last, spacePresses })}`);
}

/** Flight, or a quoted load error. `active` also requires the run phase to be active. */
export async function waitUntilFlight(page, { timeout = 600000, active = false } = {}) {
  const deadline = Date.now() + T(timeout);
  while (Date.now() < deadline) {
    await checkLaunchFailure(page);
    const flight = await page.evaluate((needActive) => {
      const st = window.SF && window.SF.state;
      if (!st || st.mode !== 'flight') return false;
      if (!needActive) return true;
      return !!(st.run && st.run.phase === 'active');
    }, active).catch(() => false);
    if (flight) return;
    await page.waitForTimeout(400);
  }
  await checkLaunchFailure(page);
  throw new Error(active ? 'flight did not become active before the timeout' : 'flight did not start before the timeout');
}

/** Click a visible, enabled button in #screens whose text contains `text`. */
export async function clickText(page, text, { timeout = 240000, exact = false } = {}) {
  await waitForLaunchCondition(page, ([t, ex]) => {
    const n = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const b = [...document.querySelectorAll('#screens button')].find((x) => x.offsetParent && (ex ? n(x.textContent) === t : n(x.textContent).includes(t)));
    return !!b && !b.disabled;
  }, [text, exact], { timeout: T(timeout) });
  const loc = page.locator('#screens button:visible').filter({ hasText: exact ? new RegExp(`^\\s*${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) : text }).first();
  await loc.click();
}

export async function waitBootOverlayGone(page, timeout = 300000) {
  await waitForLaunchCondition(page, () => {
    const o = document.getElementById('boot-overlay'); if (!o) return true;
    const cs = getComputedStyle(o); return cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05 || o.hidden;
  }, null, { timeout: T(timeout) });
}

export async function listDoorArenas(page) {
  return page.evaluate(() => [...document.querySelectorAll('#screens .sf-crd-row--arena button')]
    .map((b) => ({ name: b.textContent.replace(/\s+/g, ' ').trim(), disabled: !!b.disabled || b.getAttribute('aria-disabled') === 'true', pressed: b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-checked') === 'true' })));
}

/** Every hull tile the Crucible ship step offers: starter id, face word, locked flag. */
export async function listHulls(page) {
  return page.evaluate(() => [...document.querySelectorAll('#screens .sf-crd-hull')]
    .filter(b => b.getClientRects().length > 0)
    .map((b) => ({ id: b.dataset.starterId, face: b.textContent.replace(/\s+/g, ' ').trim().slice(0, 40), locked: b.dataset.locked === '1' || !!b.disabled })));
}

/** The way a player starts Swarm: the title's Swarm door, Launch round 1, then the wager card's Fly key. */
export async function pressSwarmRoundOne(page) {
  await page.locator('[data-screen="mainMenu"] [data-action="swarm"]').first().click({ timeout: T(60000) });
  await page.getByRole('button', { name: 'Launch round 1', exact: true }).click({ timeout: T(60000) });
  const fly = '#sf-confirm-root.sf-confirm--in .sf-confirm__ok';
  await waitForLaunchCondition(page, (ok) => !!document.querySelector(ok) || !!(window.SF?.state?.mode && window.SF.state.mode !== 'menu'),
    fly, { timeout: T(120000) });
  const card = page.locator(fly);
  if (await card.isVisible()) await card.click({ timeout: T(60000) });
}

export async function launchPlayerSwarm(page, step = () => {}) {
  await pressSwarmRoundOne(page);
  await waitForLaunchCondition(page, () => window.SF?.state?.run?.kind === 'survival' && window.SF.state.run.phase !== 'inactive',
    null, { timeout: T(300000) });
  step('mode select', true, 'Swarm door · Launch round 1');
  return { arenas: null, seedSet: false, seed: null, runSeed: await readLaunchedRunSeed(page), hull: null, hulls: null, doorPrep: null };
}

export async function launchCrucible(page, { ruleset, arena, seed, hull: wantHull = null }, step, hooks = {}) {
  // A plain round starts at the player's launch card. Configured lab routes
  // can still request the separate Crucible setup screen.
  const setupKey = page.locator('[data-screen="mainMenu"] [data-action="swarmSetup"]').first();
  const modeAction = (await setupKey.count().catch(() => 0))
    ? setupKey
    : page.locator('[data-screen="mainMenu"] [data-action="swarm"]').first();
  // TITLE-02: "Customize Swarm" is a lab verb, hidden on a player's title; press it through its own handler.
  if (await modeAction.isVisible()) await modeAction.click({ timeout: T(60000) });
  else if (!arena && !wantHull && ['swarm', 'scored'].includes(ruleset)) return launchPlayerSwarm(page, step);
  else await modeAction.evaluate((b) => b.click());
  await page.waitForFunction(() => window.SF.ctx.screenManager.top() === 'crucible', null, { timeout: T(60000) });
  if (ruleset === 'scored') ruleset = 'swarm';
  await page.locator(`#screens .sf-crd-mode[data-ruleset="${ruleset}"]`).click();
  const arenas = await listDoorArenas(page);
  if (arena) {
    const a = page.locator('#screens .sf-crd-row--arena button').filter({ hasText: arena }).first();
    await a.click({ timeout: T(15000) });
  }
  let seedSet = false;
  const seedInput = page.locator('#screens .sf-crd-seed input').first();
  const trySeed = async () => {
    if (seed == null || seedSet) return;
    // The seed is a settings row on the door, often below the fold at 960x540. Scroll it into
    // the centre the way a player does, then replace the digits. A collapsed disclosure is the
    // older door; open that too if it is still there.
    const closed = page.locator('#screens details:not([open]):has(.sf-crd-seed) > summary').first();
    if (await closed.count().catch(() => 0)) await closed.click({ timeout: T(15000) }).catch(() => {});
    if (!(await seedInput.count().catch(() => 0))) return;
    await seedInput.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' })).catch(() => {});
    const want = String(seed);
    try {
      await seedInput.fill(want, { timeout: T(5000) });
      await seedInput.press('Tab');
    } catch {
      // The row is in the DOM but Playwright still calls it hidden (overflow clip). Click the
      // centre and type, which is what a player does once the row is on screen.
      const bb = await seedInput.boundingBox().catch(() => null);
      if (!bb) return;
      await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type(want, { delay: 15 });
      await page.keyboard.press('Tab');
    }
    const got = await seedInput.inputValue().catch(() => '');
    if (String(got).trim() === want) seedSet = true;
  };
  await trySeed();
  const chosen = await listDoorArenas(page);
  step('mode select', true, `Crucible · ${ruleset} · arena ${(chosen.find((x) => x.pressed) || {}).name || arena || 'default'} · seed ${seedSet ? seed : 'field not visible'}`);
  await clickText(page, 'Choose ship');
  await trySeed();
  const hulls = await listHulls(page);
  if (wantHull) {
    const pick = hulls.find((h) => h.id === wantHull || h.face.toLowerCase() === String(wantHull).toLowerCase());
    if (!pick) throw new Error(`hull "${wantHull}" not offered (offered: ${hulls.map((h) => h.id).join(', ')})`);
    if (pick.locked) throw new Error(`hull "${wantHull}" is locked for this profile`);
    // The tile idles in a perpetual CSS motion, so Playwright's "stable" wait never settles under
    // software GL. Click it the way a player does: a trusted mouse click at the tile's centre.
    const tile = page.locator(`#screens .sf-crd-hull[data-starter-id="${pick.id}"]`).first();
    await tile.scrollIntoViewIfNeeded({ timeout: T(15000) }).catch(() => {});
    const bb = await tile.boundingBox();
    if (!bb) throw new Error(`hull "${pick.id}" tile has no box on screen`);
    const picked = (id) => { const t = document.querySelector(`#screens .sf-crd-hull[data-starter-id="${id}"]`); return !!t && t.getAttribute('aria-pressed') === 'true'; };
    await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
    let ok = await page.waitForFunction(picked, pick.id, { timeout: T(4000) }).then(() => true, () => false);
    if (!ok) {
      // Mouse missed (the tile is covered or reflowing): Tab-focus the tile and press Enter, as a keyboard player does.
      const hit = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? `${e.tagName.toLowerCase()}.${[...e.classList].slice(0, 3).join('.')}` : 'nothing'; }, [bb.x + bb.width / 2, bb.y + bb.height / 2]);
      await tile.focus();
      await page.keyboard.press('Enter');
      ok = await page.waitForFunction(picked, pick.id, { timeout: T(8000) }).then(() => true, () => false);
      if (!ok) throw new Error(`hull "${pick.id}" did not select by mouse (centre hits ${hit}) or keyboard`);
    }
    await page.waitForTimeout(400);
  }
  const hull = await page.evaluate(() => { const b = [...document.querySelectorAll('#screens .sf-crd-hull')].find((x) => x.getAttribute('aria-pressed') === 'true' || x.getAttribute('aria-checked') === 'true' || x.classList.contains('is-selected')); return b ? b.textContent.replace(/\s+/g, ' ').trim().slice(0, 60) : null; });
  const doorPrep = await readDoorPreparation(page);
  if (hooks && typeof hooks.onShip === 'function') await hooks.onShip(doorPrep);
  await clickText(page, 'Launch Swarm');
  await waitForLaunchCondition(page, () => {
    const state = window.SF?.state;
    if (state?.mode === 'flight' && state.run?.kind === 'adventure') {
      throw new Error('Swarm launched into Adventure');
    }
    return state?.run?.kind === 'survival' && state.run.phase !== 'inactive';
  }, null, { timeout: T(300000) });
  const runSeed = await readLaunchedRunSeed(page);
  if (seedSet && Number.isSafeInteger(seed) && runSeed !== seed) {
    throw new Error(`Crucible seed mismatch: requested ${seed}, launched ${runSeed}`);
  }
  return { arenas, seedSet, seed, runSeed, hull, hulls, doorPrep };
}

const IRRELEVANT = {
  swarm: [
    [/cargo/i, 'cargo kit — Swarm has no cargo loop'],
    [/market|trade|uplink/i, 'market/trade kit — Swarm has no market'],
    [/drill|prospect|bio-?spectral|biofilm|survey|refin|mining/i, 'prospecting/mining kit — Swarm has no ore economy'],
  ],
};
IRRELEVANT.gauntlet = IRRELEVANT.swarm;

/** "4/8 fitted" or "4 hardpoints fitted" from a door or shelf sentence. 0 when the screen states no count. */
export function fittedClaimFromText(text) {
  const s = String(text || '').replace(/\s+/g, ' ');
  const ratio = s.match(/(\d+)\s*\/\s*(\d+)\s*fitted/i);
  if (ratio) return Number(ratio[1]);
  const hard = s.match(/(\d+)\s+hardpoints?\s+fitted/i);
  return hard ? Number(hard[1]) : 0;
}

/** The selected hull's face and the door's hull sentence, before the launch click. */
export async function readDoorPreparation(page) {
  const snap = await page.evaluate(() => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const hull = [...document.querySelectorAll('#screens .sf-crd-hull')].find((x) => x.getAttribute('aria-pressed') === 'true' || x.getAttribute('aria-checked') === 'true' || x.classList.contains('is-selected'));
    const sub = document.querySelector('#screens .sf-crd-hull-sub');
    return { face: hull ? norm(hull.textContent).slice(0, 120) : '', sub: sub ? norm(sub.textContent).slice(0, 240) : '' };
  });
  const quote = [snap.face, snap.sub].filter(Boolean).join(' · ');
  return { ...snap, quote, fittedClaimed: fittedClaimFromText(quote) };
}

/**
 * The Swarm door's own selection steps, as a player makes them on the play door:
 * pick the default starter in the yard (click, ArrowRight walk, Enter re-pick),
 * then change the starting gun. Returns the resulting setup. The caller owns the
 * door press before and the Launch round 1 click after. Assertions stay here so
 * the player journey runner and any adapter exercise the same public controls.
 */
export async function selectSwarmStarterAndGun(page, { timeoutMs = 60_000 } = {}) {
  const starter = starterById(DEFAULT_STARTER_ID);
  const timeout = T(timeoutMs);
  // This must be the public setup, not the old hidden lab or a quick-start bypass.
  const front = page.locator('[data-screen="crucible"][data-door-view="play"] .sf-play');
  await front.waitFor({ state: 'visible', timeout });
  const ships = front.getByRole('region', { name: 'Choose your ship' });
  const selectedShip = ships.locator('button[data-starter-id][aria-pressed="true"]');
  const starterSelector = `button[data-starter-id="${starter.id}"]`;
  const starterButton = ships.locator(starterSelector);
  const selectedStarter = ships.locator(`${starterSelector}[aria-pressed="true"]`);
  await starterButton.click({ timeout });
  await selectedStarter.waitFor({ state: 'visible', timeout });
  // ArrowRight walks the yard. Enter on a different starter button picks it without launching.
  await selectedShip.press('ArrowRight', { timeout });
  const nextStarter = await selectedShip.getAttribute('data-starter-id', { timeout });
  if (!nextStarter || nextStarter === starter.id) throw new Error('Ship ArrowRight did not select the next starter');
  await starterButton.press('Enter', { timeout });
  await selectedStarter.waitFor({ state: 'visible', timeout });

  const gun = front.locator('[data-pick="gun"]');
  const selectedGun = gun.locator('[role="radio"][aria-checked="true"]');
  const before = await selectedGun.getAttribute('data-value', { timeout });
  await gun.getByRole('button', { name: 'Next starting gun' }).click({ timeout });
  const chosen = await selectedGun.getAttribute('data-value', { timeout });
  if (!chosen || !before || chosen === before) throw new Error('Starting gun selector did not change the fit');
  return { starterId: starter.id, hullId: starter.shipId, gunDefId: chosen };
}

export function auditItems(mode, items) {
  const rules = IRRELEVANT[mode] || [];
  const irrelevant = []; const undescribed = [];
  for (const it of items) {
    const hit = rules.find(([re]) => re.test(it.name));
    if (hit) irrelevant.push({ ...it, reason: hit[1] });
    if (norm(it.desc).length < 12) undescribed.push(it);
  }
  return { irrelevant, undescribed };
}

/** Choose a positive worker run seed before the lagging UI mirror or a zero sentinel. */
export function selectAuthoritativeRunSeed(probe = {}, fallback = null) {
  const candidates = [probe && probe.runSeed, probe && probe.seed, fallback];
  return candidates.find((value) => Number.isSafeInteger(value) && value > 0 && value <= 0xffffffff) ?? null;
}

export async function readLaunchedRunSeed(page) {
  const probe = await page.evaluate(async () => {
    const { laneCommandSink, laneRpc } = await import('/src/core/simLaneCommands.js');
    if (laneCommandSink()) {
      const response = await laneRpc('probeState', {});
      const result = response?.result;
      if (!response?.ok) throw new Error('Authoritative run seed unavailable');
      return { runSeed: result?.runSeed ?? null, seed: result?.seed ?? null };
    }
    const state = window.SF.state;
    return { runSeed: state?.run?.seed ?? null, seed: state?.meta?.seed ?? null };
  });
  const seed = selectAuthoritativeRunSeed(probe);
  if (seed == null) throw new Error('Authoritative run seed unavailable');
  return seed;
}

export async function adventureToFlight(page, step, { seed = null } = {}) {
  await pressNewGame(page, { timeout: T(60000) });
  const tutorials = await page.evaluate(() => window.SF.state.settings && window.SF.state.settings.gameplay ? window.SF.state.settings.gameplay.tutorialHints : null);
  step('mode select', true, `New Game (Adventure) · tutorial hints ${tutorials}`);
  if (seed != null) {
    if (!Number.isSafeInteger(seed) || seed <= 0 || seed > 0xffffffff) throw new Error('Invalid universe seed');
    // The seed row folds away on a player's screen; open whatever holds it first.
    const row = page.locator('#sf-ng-seed');
    await row.evaluate((el) => { for (let n = el.closest('details'); n; n = n.parentElement?.closest('details')) n.open = true; });
    if (await row.isVisible()) await row.fill(String(seed));
    else {
      step('seed', true, 'the seed row is not on a player\'s screen; flying the seed it dealt');
      seed = null;
    }
  }
  await clickText(page, 'Launch', { exact: true });
  await waitUntilFlight(page, { timeout: T(600000) });
  await waitBootOverlayGone(page);
  step('preparation', true, 'default pilot/ship (no changes), Launch');
  const runSeed = await readLaunchedRunSeed(page);
  if (seed != null && runSeed !== seed) throw new Error(`Universe seed mismatch: requested ${seed}, launched ${runSeed}`);
  return { tutorials, seedSet: seed != null, runSeed };
}

export async function racingToFlight(page, step, { format = null } = {}) {
  await clickText(page, 'Circuits', { exact: true });
  await page.waitForFunction(() => window.SF.ctx.screenManager.top() === 'raceBoard', null, { timeout: T(60000) });
  if (format) await page.getByRole('combobox', { name: 'Race format' }).selectOption(format);
  const { course, contractId } = await page.evaluate(() => {
    const board = document.querySelector('#screens [data-screen="raceBoard"]');
    const c = board?.querySelector('.race-board-start h2') || board?.querySelector('.race-board-course h2');
    const selected = board?.querySelector('[data-contract-id] button[aria-pressed="true"]')?.closest('[data-contract-id]');
    return { course: c?.textContent.trim() ?? null, contractId: selected?.dataset.contractId ?? null };
  });
  if (!contractId) throw new Error('Circuits board has no selected contract');
  step('mode select', true, `Circuits · selected event ${course}`);
  // Prepared hidden screens can share the board classes (for example physics venues).
  // Use the actual Circuits screen and the control a player can see.
  const start = page.locator('#screens [data-screen="raceBoard"] .race-board-launch:visible').first();
  await start.waitFor({ state: 'visible', timeout: T(60000) });
  const word = (await start.textContent()).trim();
  await start.click();
  // The board asks "Launch a temporary circuit flight?" before it leaves the menu: answer it like a player.
  const ok = page.locator('.sf-confirm .sf-confirm__ok').first();
  let confirmed = null;
  try { await ok.waitFor({ state: 'visible', timeout: T(15000) }); confirmed = (await ok.textContent()).trim(); await ok.click(); } catch { /* no confirm on this build */ }
  await waitUntilFlight(page, { timeout: T(600000) });
  await waitBootOverlayGone(page);
  const race = await page.waitForFunction((selectedId) => {
    const state = window.SF?.state;
    if (state?.mode !== 'flight') return false;
    const mission = state.missions?.active?.find(m => m?.status === 'active' && m.type === 'race'
      && m.params?.racingContractId === selectedId);
    const sectorId = mission?.params.courseSectorId;
    return sectorId && state.world?.currentSectorId === sectorId ? { sectorId } : false;
  }, contractId, { timeout: T(30000) }).catch(error => {
    if (error?.name !== 'TimeoutError') throw error;
    throw new Error(`Circuits did not start selected contract ${contractId} in its course sector`, { cause: error });
  });
  const { sectorId } = await consumePageConditionValue(race);
  step('preparation', true, `"${word}" on ${course}${confirmed ? ` → confirm "${confirmed}"` : ''} · ${contractId} active in ${sectorId}`);
  const runSeed = await readLaunchedRunSeed(page);
  return { course, runSeed };
}
