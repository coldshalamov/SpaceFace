// Public routes: main menu → mode select → preparation/loadout → spawn → play, through the DOM
// controls a player clicks. No game service is called to skip a step.

import { quoteLoadError } from './environment.mjs';
import { consumePageConditionValue } from '../lib/playwrightCspPolling.mjs';

// Readiness budgets are wall-clock: a saturated machine makes a healthy route read as broken.
// SF_CHECK_BUDGET_SCALE multiplies every fresh budget below (check-game-playable.mjs and
// gate.mjs share the same knob); a `remaining`-of-deadline wait is already scaled upstream.
const BUDGET_SCALE = Math.max(1, Number(process.env.SF_CHECK_BUDGET_SCALE) || 1);
export const T = (ms) => Math.round(ms * BUDGET_SCALE);

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const firstLightHandlerPages = new WeakSet();
const firstLightHandlerActivePages = new WeakSet();

export function isFirstLightPrompt(title, cancelLabel, confirmLabel = '') {
  // confirm.js appends an aria-hidden ESC keycap inside the button.
  const cancel = norm(cancelLabel).toUpperCase().replace(/\s*ESC$/, '');
  return norm(title) === 'Comfort preset' && (cancel === 'KEEP MY SETTINGS'
    || cancel === 'TURN ON COMFORT PRESET' && norm(confirmLabel).toUpperCase() === 'PLAY');
}

// First light is scheduled after the title is painted. On a busy renderer it can appear
// after the menu is ready, while a real New Game click is waiting for actionability.
// Playwright's public locator handler answers that one known settings choice; all other
// dialogs retain normal input ownership. It uses the trusted page mouse for the inner choice
// because a locator action from inside its own locator handler waits on that same handler.
export async function installFirstLightPromptHandler(page, step) {
  if (firstLightHandlerPages.has(page) || typeof page.addLocatorHandler !== 'function') return;
  await page.addLocatorHandler(page.locator('#sf-confirm-root.sf-confirm--in #sf-confirm-title').filter({ hasText: /^Comfort preset$/ }), async () => {
    try {
      await answerFirstRunPrompt(page, step);
    } catch (error) {
      // A route timeout can close the browser while this auto-handler is still completing its
      // trusted click. That teardown rejection is already downstream of the route failure; only
      // suppress it when Playwright confirms the page has closed, and preserve all live-page errors.
      if (typeof page.isClosed === 'function' && page.isClosed()) return;
      throw error;
    }
  }, { noWaitAfter: true });
  firstLightHandlerPages.add(page);
}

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
 * Two owners present a terminal startup failure, and both must be read or the route keeps polling
 * for its whole timeout and reports a generic timeout over a cause the player can see:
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
    const pane = overlay.querySelector('[data-startup-failure="true"]');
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

export async function bootToMenu(page, baseUrl, step) {
  await installFirstLightPromptHandler(page, step);
  // The module entrypoint can keep DOMContentLoaded pending while the game initializes. Commit
  // is enough to begin polling the public startup surface; the readiness loop below owns the
  // longer menu deadline and can report the game's terminal startup pane directly.
  await page.goto(baseUrl, { waitUntil: 'commit' });
  const budgetMs = T(180000);
  const deadline = Date.now() + budgetMs;
  while (Date.now() < deadline) {
    const quote = await readLoadError(page);
    if (quote) throw environmentError(quote);
    const failure = await readStartupFailure(page);
    if (failure) throw startupFailureError(failure);
    const ready = await page.evaluate(() => {
      const el = document.querySelector('[data-screen="mainMenu"]');
      return !!(window.SF && window.SF.state && window.SF.bus && el && getComputedStyle(el).display !== 'none');
    }).catch(() => false);
    if (ready) {
      await dismissCinematicIntro(page, step, { timeout: T(15_000) });
      step('main menu', true, 'menu visible');
      // The registered handler owns a First light prompt that arrives after the intro/title
      // readiness boundary. A second explicit answer would race its public click.
      if (!firstLightHandlerPages.has(page)) await answerFirstRunPrompt(page, step);
      return;
    }
    await page.waitForTimeout(400);
  }
  const quote = await readLoadError(page);
  if (quote) throw environmentError(quote);
  const failure = await readStartupFailure(page);
  if (failure) throw startupFailureError(failure);
  throw new Error(`main menu did not appear within ${Math.round(budgetMs / 1000)}s`);
}

// A fresh profile can be asked a first-run question on the menu (the shared confirm surface, e.g.
// "Comfort preset", the accessibility preset offer). A measured run keeps the shipped settings, so it
// chooses the actual "Play" control (legacy "keep" cancel) and records the answer; nothing else is
// dismissed. The dialog and its choices are selected by their public accessible names.
export async function answerFirstRunPrompt(page, step = () => {}) {
  // The choice is inside the matching dialog. The shared helper uses page.mouse rather than a
  // locator click so an installed handler never waits for itself while activating its own target.
  if (firstLightHandlerActivePages.has(page)) return;
  firstLightHandlerActivePages.add(page);
  try {
    return await answerFirstRunPromptOnce(page, step);
  } finally {
    firstLightHandlerActivePages.delete(page);
  }
}

async function answerFirstRunPromptOnce(page, step) {
  const prompt = await readFirstLightDialogState(page);
  if (!prompt.active) {
    if (prompt.dialogPresent) await waitForFirstLightInputRelease(page);
    return false;
  }
  const title = 'Comfort preset';
  const dialog = page.getByRole('dialog', { name: 'Comfort preset', exact: true });
  const play = dialog.getByRole('button', { name: /^Play$/i });
  const keep = dialog.getByRole('button', { name: /^Keep my settings$/i });
  const playCount = await play.count();
  const keepCount = await keep.count();
  const choice = playCount === 1 ? { control: play, name: 'Play' }
    : playCount === 0 && keepCount === 1 ? { control: keep, name: 'Keep my settings' } : null;
  if (!choice) {
    // Confirm owns a 160 ms close animation: its title can remain in the DOM while the
    // controls have already left the accessibility tree. A locator handler scheduled just
    // before the close must treat that dismissed snapshot as complete, not a broken dialog.
    // A still-active First light with unsupported controls remains a hard gate failure.
    if (!await isActiveFirstLightPrompt(page)) {
      if ((await readFirstLightDialogState(page)).dialogPresent) await waitForFirstLightInputRelease(page);
      return false;
    }
    const labels = await dialog.getByRole('button').allTextContents();
    if (!await isActiveFirstLightPrompt(page)) {
      if ((await readFirstLightDialogState(page)).dialogPresent) await waitForFirstLightInputRelease(page);
      return false;
    }
    throw new Error(`The comfort preset prompt has no uniquely supported settings choice (expected Play or Keep my settings); controls: ${JSON.stringify(labels.map(norm))}`);
  }
  // Keep the semantic accessible-name lookup, then click the actual visible control with trusted
  // mouse input. Locator.click() here re-enters the active locator handler and can wait on itself.
  const box = await choice.control.boundingBox({ timeout: T(10000) }).catch(error => {
      if (error?.name !== 'TimeoutError') throw error;
      return null;
    });
  if (!box || !(box.width > 0) || !(box.height > 0) || !(await choice.control.isEnabled())) {
    const current = await readFirstLightDialogState(page);
    if (!current.active) {
      if (current.dialogPresent) await waitForFirstLightInputRelease(page);
      return false;
    }
    throw new Error(`The comfort preset prompt's ${choice.name} control is not visibly actionable`);
  }
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await waitForFirstLightInputRelease(page);
  step('first-run prompt', true, `answered "${title}" with ${choice.name} (shipped settings)`);
  return true;
}

async function readFirstLightDialogState(page) {
  return page.evaluate(() => {
    const root = document.getElementById('sf-confirm-root');
    const dialog = root?.querySelector('[role="dialog"]');
    const title = String(dialog?.querySelector('#sf-confirm-title')?.textContent || '').replace(/\s+/g, ' ').trim();
    return { active: !!(root?.classList.contains('sf-confirm--in') && title === 'Comfort preset'),
      dialogPresent: !!(dialog && title === 'Comfort preset') };
  });
}

async function waitForFirstLightInputRelease(page) {
  const cleanupHandle = await page.waitForFunction(() => {
    const root = document.getElementById('sf-confirm-root');
    const dialog = root?.querySelector('[role="dialog"]');
    const currentTitle = String(dialog?.querySelector('#sf-confirm-title')?.textContent || '').replace(/\s+/g, ' ').trim();
    if (dialog && currentTitle !== 'Comfort preset') return { superseded: true, title: currentTitle || 'another confirmation' };
    if (dialog) return false;
    if (root && (root._sfConfirmToken != null || root.innerHTML.trim())) return false;
    return { released: true };
  }, null, { timeout: T(5000) });
  const cleanup = await consumePageConditionValue(cleanupHandle);
  if (cleanup?.superseded) {
    throw new Error(`The comfort preset prompt was superseded before input release; preserving ${cleanup.title}`);
  }
  if (cleanup?.released !== true) throw new Error('The comfort preset dialog did not release its modal input fence');
  return true;
}

// Cinematic-loop only: resolves when a present First light either becomes visible (opening) or
// releases its input fence (closing). Other callers keep the strict release wait above.
async function waitForFirstLightOpenOrRelease(page, timeout) {
  try {
    const outcomeHandle = await page.waitForFunction(() => {
      const root = document.getElementById('sf-confirm-root');
      const dialog = root?.querySelector('[role="dialog"]');
      const title = String(dialog?.querySelector('#sf-confirm-title')?.textContent || '').replace(/\s+/g, ' ').trim();
      if (dialog && title !== 'Comfort preset') return { superseded: true, title: title || 'another confirmation' };
      if (dialog) return root.classList.contains('sf-confirm--in') ? { opened: true } : false;
      if (root && (root._sfConfirmToken != null || root.innerHTML.trim())) return false;
      return { released: true };
    }, null, { timeout });
    const outcome = await consumePageConditionValue(outcomeHandle);
    if (outcome?.superseded) {
      throw new Error(`The comfort preset prompt was superseded before input release; preserving ${outcome.title}`);
    }
    if (outcome?.opened !== true && outcome?.released !== true) {
      throw new Error('The comfort preset prompt did not open or release its modal input fence');
    }
  } catch (error) {
    if (error?.name !== 'TimeoutError') throw error;
  }
}

async function isActiveFirstLightPrompt(page) {
  return page.evaluate(() => {
    const root = document.getElementById('sf-confirm-root');
    if (!root || !root.classList.contains('sf-confirm--in')) return false;
    const dialog = root.querySelector('[role="dialog"]');
    const title = dialog?.querySelector('#sf-confirm-title');
    if (!title || String(title.textContent || '').replace(/\s+/g, ' ').trim() !== 'Comfort preset') return false;
    const style = getComputedStyle(title);
    return style.display !== 'none' && style.visibility !== 'hidden' && title.getClientRects().length > 0;
  }).catch(() => false);
}

/** Dismiss the public cinematic, allowing First light to interrupt and consume one Space press. */
export async function dismissCinematicIntro(page, step = () => {}, { timeout = 15_000 } = {}) {
  const deadline = Date.now() + T(timeout);
  let shown = false;
  let spacePresses = 0;
  let promptAnswers = 0;
  let last = { splashVisible: false, firstLightVisible: false };
  const finish = () => {
    if (shown) {
      const message = spacePresses ? 'visible cinematic dismissed with Space' : 'visible cinematic finished';
      const interruption = promptAnswers ? ` after ${promptAnswers} comfort preset interruption` : '';
      step('intro-dismissed', true, message + interruption);
    } else step('intro-not-shown', true, 'fresh route reached the menu without a visible cinematic');
    return { shown, spacePresses, promptAnswers };
  };

  while (Date.now() < deadline) {
    last = await page.evaluate(() => {
      const visible = (node) => {
        if (!node || node.hidden) return false;
        const style = getComputedStyle(node);
        const rect = node.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden'
          && rect.width > 0 && rect.height > 0;
      };
      const splash = document.getElementById('cinematic-splash');
      const root = document.getElementById('sf-confirm-root');
      const dialog = root?.querySelector('[role="dialog"]');
      const title = dialog?.querySelector('#sf-confirm-title');
      const firstLightDialogPresent = !!(title && String(title.textContent || '').replace(/\s+/g, ' ').trim() === 'Comfort preset');
      const firstLightVisible = !!(root?.classList.contains('sf-confirm--in') && firstLightDialogPresent && visible(title));
      const otherModal = [...document.querySelectorAll('[aria-modal="true"]')].find((node) => {
        if (node.id === 'cinematic-splash') return false;
        // perf-lane: the main menu is the screen the cinematic plays over (bootToMenu waits for it), not an unrelated modal.
        if (node.closest?.('[data-screen="mainMenu"]')) return false;
        if (firstLightDialogPresent && (node === dialog || node.contains(title))) return false;
        return visible(node);
      });
      return { splashVisible: visible(splash), splashClosing: !!splash?.classList.contains('is-closing'),
        firstLightVisible, firstLightDialogPresent,
        otherModalActive: !!otherModal,
        otherModalTitle: String(otherModal?.getAttribute('aria-label') || otherModal?.querySelector('h1,h2,[role="heading"]')?.textContent || '').replace(/\s+/g, ' ').trim() || null };
    });
    if (!last.splashVisible) return finish();
    shown = true;

    if (last.otherModalActive && !last.firstLightVisible) {
      throw new Error(`cinematic input is blocked by an unrelated active modal; ${JSON.stringify(last)}`);
    }

    if (last.firstLightVisible) {
      if (await answerFirstRunPrompt(page, step)) promptAnswers++;
      continue;
    }

    if (last.firstLightDialogPresent) {
      // perf-lane: a present-but-hidden First light is either closing (160 ms fade) or opening
      // (confirm.js mounts the dialog, then adds sf-confirm--in on the next frame; a busy software-GL
      // boot can hold that frame for seconds). Waiting only for release timed out on the opening
      // case, so wait for either outcome and let the loop answer or continue.
      await waitForFirstLightOpenOrRelease(page, Math.max(1, deadline - Date.now()));
      continue;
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
        const root = document.getElementById('sf-confirm-root');
        const title = root?.querySelector('[role="dialog"] #sf-confirm-title');
        const firstLightDialogPresent = !!(title && String(title.textContent || '').replace(/\s+/g, ' ').trim() === 'Comfort preset');
        const firstLightVisible = !!(root?.classList.contains('sf-confirm--in') && firstLightDialogPresent && visible(title));
        const otherModal = [...document.querySelectorAll('[aria-modal="true"]')].find((node) => {
          if (node.id === 'cinematic-splash') return false;
          // perf-lane: the main menu is the screen the cinematic plays over (bootToMenu waits for it), not an unrelated modal.
          if (node.closest?.('[data-screen="mainMenu"]')) return false;
          if (firstLightDialogPresent && (node === root?.querySelector('[role="dialog"]') || node.contains(title))) return false;
          return visible(node);
        });
        return !visible(splash) || (!waitingForFade && splash.classList.contains('is-closing'))
          || firstLightVisible || firstLightDialogPresent || !!otherModal;
      }, last.splashClosing, { timeout: remaining });
    } catch (error) {
      if (error?.name !== 'TimeoutError') throw error;
    }
  }

  // Prompt answering and its input-fence cleanup can finish at the route deadline. The last loop
  // sample may predate that cleanup, so use the same visibility test as the loop before reporting
  // a timeout; an already-dismissed cinematic is complete even if its final animation crossed the
  // deadline. A still-visible splash remains a real failure below.
  last = await page.evaluate(() => {
    const visible = (node) => {
      if (!node || node.hidden) return false;
      const style = getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden'
        && rect.width > 0 && rect.height > 0;
    };
    const splash = document.getElementById('cinematic-splash');
    const root = document.getElementById('sf-confirm-root');
    const dialog = root?.querySelector('[role="dialog"]');
    const title = dialog?.querySelector('#sf-confirm-title');
    const firstLightDialogPresent = !!(title && String(title.textContent || '').replace(/\s+/g, ' ').trim() === 'Comfort preset');
    const firstLightVisible = !!(root?.classList.contains('sf-confirm--in') && firstLightDialogPresent && visible(title));
    const otherModal = [...document.querySelectorAll('[aria-modal="true"]')].find((node) => {
      if (node.id === 'cinematic-splash') return false;
      // perf-lane: the main menu is the screen the cinematic plays over (bootToMenu waits for it), not an unrelated modal.
      if (node.closest?.('[data-screen="mainMenu"]')) return false;
      if (firstLightDialogPresent && (node === dialog || node.contains(title))) return false;
      return visible(node);
    });
    return { splashVisible: visible(splash), splashClosing: !!splash?.classList.contains('is-closing'),
      firstLightVisible, firstLightDialogPresent,
      otherModalActive: !!otherModal,
      otherModalTitle: String(otherModal?.getAttribute('aria-label') || otherModal?.querySelector('h1,h2,[role="heading"]')?.textContent || '').replace(/\s+/g, ' ').trim() || null };
  });
  if (!last.splashVisible) return finish();
  throw new Error(`cinematic did not dismiss within ${T(timeout)}ms; ${JSON.stringify({ ...last, spacePresses, promptAnswers })}`);
}

/** Flight, or a quoted load error. `active` also requires the run phase to be active. */
export async function waitUntilFlight(page, { timeout = 600000, active = false } = {}) {
  const deadline = Date.now() + T(timeout);
  while (Date.now() < deadline) {
    const quote = await readLoadError(page);
    if (quote) throw environmentError(quote);
    const failure = await readStartupFailure(page);
    if (failure) throw startupFailureError(failure);
    const flight = await page.evaluate((needActive) => {
      const st = window.SF && window.SF.state;
      if (!st || st.mode !== 'flight') return false;
      if (!needActive) return true;
      return !!(st.run && st.run.phase === 'active');
    }, active).catch(() => false);
    if (flight) return;
    await page.waitForTimeout(400);
  }
  const quote = await readLoadError(page);
  if (quote) throw environmentError(quote);
  const failure = await readStartupFailure(page);
  if (failure) throw startupFailureError(failure);
  throw new Error(active ? 'flight did not become active before the timeout' : 'flight did not start before the timeout');
}

/** Click a visible, enabled button in #screens whose text contains `text`. */
export async function clickText(page, text, { timeout = 240000, exact = false } = {}) {
  await page.waitForFunction(([t, ex]) => {
    const n = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const b = [...document.querySelectorAll('#screens button')].find((x) => x.offsetParent && (ex ? n(x.textContent) === t : n(x.textContent).includes(t)));
    return !!b && !b.disabled;
  }, [text, exact], { timeout: T(timeout) });
  const loc = page.locator('#screens button:visible').filter({ hasText: exact ? new RegExp(`^\\s*${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) : text }).first();
  await loc.click();
}

export async function waitBootOverlayGone(page, timeout = 300000) {
  await page.waitForFunction(() => {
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

/** Crucible door → ruleset → arena → seed → ship & kit → armory. Returns what the door showed.
 *  `hooks.onShip(doorPrep)` runs after the hull is selected and before the launch click, so a
 *  caller can photograph the ship step. Gauntlet never opens an armory; the door sentence is the preparation. */
export async function crucibleToArmory(page, { ruleset, arena, seed, hull: wantHull = null }, step, hooks = {}) {
  // The Swarm door itself launches round 1 in one press now; the setup screen is its
  // "Customize Swarm" key. Older builds without that key still open the door from Swarm.
  const setupKey = page.locator('[data-screen="mainMenu"] [data-action="swarmSetup"]').first();
  const modeAction = (await setupKey.count().catch(() => 0))
    ? setupKey
    : page.locator('[data-screen="mainMenu"] [data-action="swarm"]').first();
  // TITLE-02: "Customize Swarm" is a lab verb, hidden on a player's title; press it through its own handler.
  if (await modeAction.isVisible()) await modeAction.click({ timeout: T(60000) });
  else await modeAction.evaluate((b) => b.click());
  await page.waitForFunction(() => window.SF.ctx.screenManager.top() === 'crucible', null, { timeout: T(60000) });
  const more = page.locator('#screens .sf-play__more').first();
  if (await more.isVisible().catch(() => false)) {
    await more.click({ timeout: T(5000) }).catch(() => more.evaluate((b) => b.click()));
  }
  const modeTile = page.locator(`#screens .sf-crd-mode[data-ruleset="${ruleset}"]`).first();
  if (await modeTile.getAttribute('aria-pressed') !== 'true') await modeTile.click();
  const arenas = await listDoorArenas(page);
  if (arena) {
    const a = page.locator('#screens .sf-crd-row--arena button').filter({ hasText: arena }).first();
    if (await a.getAttribute('aria-pressed') !== 'true') await a.click({ timeout: T(15000) });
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
  if (ruleset === 'swarm') {
    await clickText(page, 'Review equipment');
    // #318: a Training Derelict fallthrough fails immediately. Any other non-draft
    // world still gets the 60 s named miss (mode, kind, phase, top, helios_core spawn).
    await waitForArmory(page, { failOnTutorial: true });
  } else {
    // Gauntlet does not stop on the draft screen. A survival run is the landing.
    // The same adventure/inactive flight that swallows Swarm is still a miss.
    await clickText(page, 'Enter the Gauntlet');
    await waitForArmory(page, { acceptSurvival: true, verb: 'Enter the Gauntlet' });
  }
  const runSeed = await readLaunchedRunSeed(page);
  if (seedSet && Number.isSafeInteger(seed) && runSeed !== seed) {
    throw new Error(`Crucible seed mismatch: requested ${seed}, launched ${runSeed}`);
  }
  return { arenas, seedSet, seed, runSeed, hull, hulls, doorPrep };
}

/** A non-draft world may sit this long after Review equipment before the route is lost. */
export const ARMORY_WORLD_GRACE_MS = 60000;

/** #318's worker-lane regression: OPEN ARMORY staged the Adventure tutorial instead of the armory. */
export const SWARM_TUTORIAL_MISS = 'Swarm OPEN ARMORY did not open the armory: launch fell into the Adventure tutorial (Training Derelict)';

/**
 * After Review equipment the next public screen is crucibleDraft. The world may boot
 * first; survivalDraft re-opens the draft once the run phase is draft. A flight
 * or loading world that is not in draft, held past the grace, missed the armory.
 * With failOnTutorial, a flight that already shows the tutorial or a rescue cast
 * is lost immediately (the #318 predicate).
 * @returns {'ready'|'wait'|'lost'}
 */
export function classifyArmoryArrival(snap, flightForMs, opts = {}) {
  if (!snap || typeof snap !== 'object') return 'wait';
  if (snap.top === 'crucibleDraft') return 'ready';
  // Gauntlet never opens the draft screen. A live survival run is the landing.
  if (opts.acceptSurvival && snap.kind === 'survival' && snap.phase && snap.phase !== 'inactive') return 'ready';
  // Same predicate as #318's route check: flight, tutorial or rescue cast, and no live survival run.
  if (opts.failOnTutorial && snap.mode === 'flight' && (snap.tutorial || snap.rescue)
      && !(snap.kind === 'survival' && snap.phase && snap.phase !== 'inactive')) return 'lost';
  const inWorld = snap.mode === 'flight' || snap.mode === 'loading';
  if (!inWorld) return 'wait';
  if (snap.phase === 'draft') return 'wait';
  if (Number(flightForMs) >= ARMORY_WORLD_GRACE_MS) return 'lost';
  return 'wait';
}

/** First line of a route failure. formatRouteFailure keeps 180 characters of it. */
export function formatArmoryMiss(snap, verb = 'Review equipment') {
  const top = snap && snap.top ? snap.top : 'none';
  const mode = snap && snap.mode ? snap.mode : 'none';
  const kind = snap && snap.kind ? snap.kind : 'none';
  const phase = snap && snap.phase ? snap.phase : 'none';
  const hud = String(snap && snap.hud || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  let pos = '';
  if (snap && Number.isFinite(snap.x) && Number.isFinite(snap.z)) {
    pos = ` at ${Math.round(snap.x)},${Math.round(snap.z)}`;
    // combatLabSetups.js helios_core. The door relocates here even when survival does not begin.
    if (Math.round(snap.x) === -1900 && Math.round(snap.z) === -2200) pos += ' helios_core spawn';
  }
  const line = `${verb} missed the draft: mode=${mode} kind=${kind} phase=${phase} top=${top}${pos}${hud ? ` hud="${hud}"` : ''}`;
  return line.length > 179 ? line.slice(0, 179) : line;
}

/** #318 sentence plus the named miss. formatRouteFailure keeps 180 characters of the first line. */
export function formatSwarmTutorialMiss(snap) {
  const mode = snap && snap.mode ? snap.mode : 'none';
  const kind = snap && snap.kind ? snap.kind : 'none';
  const phase = snap && snap.phase ? snap.phase : 'none';
  let pos = '';
  if (snap && Number.isFinite(snap.x) && Number.isFinite(snap.z)) {
    pos = ` at ${Math.round(snap.x)},${Math.round(snap.z)}`;
    if (Math.round(snap.x) === -1900 && Math.round(snap.z) === -2200) pos += ' helios_core spawn';
  }
  const line = `${SWARM_TUTORIAL_MISS} mode=${mode} kind=${kind} phase=${phase}${pos}`;
  return line.length > 179 ? line.slice(0, 179) : line;
}

async function readArmorySnap(page) {
  return page.evaluate(() => {
    const st = window.SF && window.SF.state;
    const run = st && st.run;
    const hudEl = document.querySelector('.sf-crun') || document.querySelector('#hud');
    const sm = window.SF && window.SF.ctx && window.SF.ctx.screenManager;
    const player = st && st.entityList && st.entityList.find((e) => e.id === st.playerId);
    return {
      top: sm && typeof sm.top === 'function' ? sm.top() : null,
      mode: st ? st.mode : null,
      kind: run ? run.kind : null,
      phase: run ? run.phase : null,
      x: player && player.pos && Number.isFinite(player.pos.x) ? player.pos.x : null,
      z: player && player.pos && Number.isFinite(player.pos.z) ? player.pos.z : null,
      tutorial: !!(st && st.onboarding && st.onboarding.active === true),
      rescue: !!(st && st.entityList && st.entityList.some((e) => e && e.alive !== false && e.data && e.data.rescue === true)),
      hud: hudEl && hudEl.innerText ? hudEl.innerText.replace(/\s+/g, ' ').trim().slice(0, 80) : '',
    };
  }).catch(() => null);
}

/** Poll the live page. Ready on crucibleDraft. Lost when the world is not a draft. */
async function waitForArmory(page, { timeoutMs = 300000, graceMs = ARMORY_WORLD_GRACE_MS, acceptSurvival = false, failOnTutorial = false, verb = 'Review equipment' } = {}) {
  const deadline = Date.now() + T(timeoutMs);
  let flightSince = null;
  let last = null;
  while (Date.now() < deadline) {
    last = await readArmorySnap(page);
    if (last) {
      const survivalLive = acceptSurvival && last.kind === 'survival' && last.phase && last.phase !== 'inactive';
      const inWorld = (last.mode === 'flight' || last.mode === 'loading') && last.phase !== 'draft' && last.top !== 'crucibleDraft' && !survivalLive;
      if (inWorld) {
        if (flightSince == null) flightSince = Date.now();
      } else if (last.phase !== 'draft') {
        flightSince = null;
      }
      const flightFor = flightSince == null ? 0 : Date.now() - flightSince;
      const status = classifyArmoryArrival(last, flightFor >= graceMs ? graceMs : flightFor, { acceptSurvival, failOnTutorial });
      if (status === 'ready') return last;
      if (status === 'lost') {
        const tutorial = failOnTutorial && last.mode === 'flight' && (last.tutorial || last.rescue)
          && !(last.kind === 'survival' && last.phase && last.phase !== 'inactive');
        throw new Error(tutorial ? formatSwarmTutorialMiss(last) : formatArmoryMiss(last, verb));
      }
    }
    await page.waitForTimeout(500);
  }
  throw new Error(last ? formatArmoryMiss(last, verb) : `${verb}: page had no SF state before the draft opened`);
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

/**
 * Why an armory read returned no cards.
 * `cards` — the selector saw offer cards.
 * `game-empty` — the shelf itself says nothing is offered (zero count, empty node, or the wave sentence).
 * `harness-miss` — the screen claims offers or prints names the card selector did not return.
 */
export function classifyOfferRead({ cards = [], allCount = null, strayNames = [], sub = '', emptyText = '' } = {}) {
  if (cards.length > 0) return { offerSource: 'cards', offerQuote: null };
  const quote = [sub, emptyText].map((s) => String(s || '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' · ').slice(0, 240);
  const stray = (strayNames || []).filter(Boolean);
  if ((Number(allCount) > 0) || stray.length > 0) {
    return { offerSource: 'harness-miss', offerQuote: quote || `category count ${allCount}; names on screen were not .sf-cru-card` };
  }
  if (allCount === 0 || /nothing new fits|no equipment matches/i.test(quote)) {
    return { offerSource: 'game-empty', offerQuote: quote || 'shelf empty' };
  }
  return { offerSource: 'harness-miss', offerQuote: quote || 'armory showed no cards and no empty-shelf sentence' };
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

/** Offer cards plus the shelf census that says whether zero cards is the game or the harness. */
export async function readArmoryShelf(page) {
  const cards = await readArmory(page);
  const census = await page.evaluate(() => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const allBtn = [...document.querySelectorAll('#screens button')].find((b) => {
      const word = b.querySelector('.sf-cru-filter-word');
      return word && norm(word.textContent) === 'All';
    });
    let allCount = null;
    if (allBtn) {
      const c = allBtn.querySelector('.sf-cru-count');
      if (c && /^\d+$/.test(norm(c.textContent))) allCount = Number(norm(c.textContent));
      const aria = allBtn.getAttribute('aria-label') || '';
      const m = aria.match(/All,\s*(\d+)/);
      if (allCount == null && m) allCount = Number(m[1]);
    }
    const sub = norm((document.querySelector('#screens .k-title .sf-cru-sub') || document.querySelector('#screens .sf-cru-sub') || {}).textContent || '');
    const empty = document.querySelector('#screens .orr-armory-empty');
    const emptyText = empty ? norm(empty.textContent) : '';
    const strayNames = [...document.querySelectorAll('#screens .sf-cru-name')].filter((n) => !n.closest('.sf-cru-card')).map((n) => norm(n.textContent)).filter(Boolean);
    return { allCount, sub, emptyText, strayNames };
  });
  return { cards, ...census, fittedClaimed: fittedClaimFromText(`${census.sub} ${census.emptyText}`) };
}

/** The free opening has no Rearrange control until a pilot actually fits something. */
export async function fitFreeStartingGun(page) {
  const shelf = page.getByRole('heading', { name: 'Starting guns', exact: true });
  if (!(await shelf.isVisible())) return null;
  const card = page.locator('#screens .sf-cru-card:visible:not(.is-unavail):not(.is-fitted)')
    .filter({ has: page.locator('.sf-cru-price', { hasText: /^Free$/ }) }).first();
  const offerId = await card.getAttribute('data-offer-id', { timeout: T(15000) });
  if (!offerId) throw new Error('The starting gun card did not identify its offer.');
  const credits = await page.evaluate(() => window.SF.state.run.credits);
  if (credits !== 0) throw new Error(`The free starting shelf opened with ${credits} Scrap.`);
  await card.click({ timeout: T(15000) });
  await page.getByRole('button', { name: /^Fit free: / }).click({ timeout: T(15000) });
  const fit = await page.waitForFunction((offer) => {
    const { state, registry } = window.SF;
    const receipt = registry.get('survivalDraft')?.preparationReceipt?.();
    const run = state.run;
    if (!receipt || receipt.outcome !== 'accepted' || receipt.offerId !== offer || receipt.price !== 0
      || receipt.charged !== false || !Number.isInteger(receipt.slotIndex) || run.credits !== 0) return false;
    const ship = state.player.ownedShips?.[state.player.activeShipIndex];
    const item = ship?.fittedInstances?.[receipt.slotIndex];
    const grant = run.modifiers?.find(row => row.startingEquipment === true && row.offerId === offer);
    if (item?.instanceId == null || item.defId !== receipt.defId || ship.fittings?.[receipt.slotIndex] !== receipt.defId
      || grant?.instanceId !== item.instanceId || grant.defId !== receipt.defId || grant.slotIndex !== receipt.slotIndex) return false;
    return { ...receipt, instanceId: item.instanceId, credits: run.credits };
  }, offerId, { timeout: T(20000) });
  return consumePageConditionValue(fit);
}

/**
 * Open Rearrange loadout, read each fitted row's name and any explanation that is not the name,
 * then Back to armory (draft pop, not a launch). Throws when the control is missing; the caller
 * records that as a harness read failure and still launches.
 */
export async function readFittedRows(page) {
  await clickText(page, 'Rearrange loadout', { timeout: T(15000) });
  await page.waitForFunction(() => window.SF.ctx.screenManager.top() === 'crucibleRefit', null, { timeout: T(20000) });
  await page.waitForTimeout(300);
  const rows = await page.evaluate(() => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    return [...document.querySelectorAll('#screens .sf-cru-row.orr-hp.is-fitted, #screens li.sf-cru-row.is-fitted')].map((row) => {
      const r = row.getBoundingClientRect();
      const name = norm((row.querySelector('.orr-hp__value') || {}).textContent);
      const label = norm((row.querySelector('.orr-hp__label') || {}).textContent);
      const contrastEl = row.querySelector('.orr-hp__contrast');
      const contrast = norm(contrastEl ? contrastEl.textContent : '');
      const clipped = !!(contrastEl && contrastEl.classList.contains('orr-hp__contrast--drawn'));
      let contrastVisible = false;
      if (contrastEl && !clipped) {
        const cs = getComputedStyle(contrastEl);
        const cr = contrastEl.getBoundingClientRect();
        contrastVisible = cs.display !== 'none' && cs.visibility !== 'hidden' && cr.width > 2 && cr.height > 2;
      }
      const slot = norm((row.querySelector('.sf-cru-slottag') || {}).textContent);
      return {
        name: name || label, slotLabel: label, contrast: contrast !== (name || label) ? contrast : '', clipped, contrastVisible,
        lit: row.classList.contains('is-lit'),
        category: slot || 'fitted', role: 'fitted', text: norm(row.textContent).slice(0, 200),
        box: [r.left, r.top, r.right, r.bottom], visible: r.width > 0 && r.height > 0
          && getComputedStyle(row).visibility === 'visible',
      };
    });
  });
  try {
    await clickText(page, 'Back to armory', { timeout: T(8000) });
    await page.waitForFunction(() => window.SF.ctx.screenManager.top() === 'crucibleDraft', null, { timeout: T(8000) });
  } catch (err) {
    // During a draft, Escape pops the refit and does not launch.
    await page.keyboard.press('Escape').catch(() => {});
    const back = await page.waitForFunction(() => window.SF.ctx.screenManager.top() === 'crucibleDraft', null, { timeout: T(8000) }).then(() => true, () => false);
    if (!back) throw err;
  }
  // A lit row that is showing its own contrast proves selection paints the sentence.
  // Other rows' hidden contrast then counts, and the verdict labels that credit inferred.
  const selectedShowsOwn = rows.some((row) => row.lit && row.contrastVisible && row.contrast);
  return {
    rows: rows.map((row) => {
      const seen = fittedSentenceThePlayerSees({
        contrast: row.contrast, clipped: row.clipped, visible: row.contrastVisible, selectedShowsOwn,
      });
      return { ...row, desc: seen.desc, explanationSurface: seen.surface };
    }),
  };
}

/**
 * The sentence a player can read for one armory offer.
 * The Swarm rail hides `.sf-cru-blurb`. The explanation is the reading panel
 * (`.orr-armory-reading__blurb`) for the lit row, and only when that panel's
 * words are the lit row's own blurb (or the lit row has no blurb to compare).
 * A visible panel that names a different sentence is a mismatch, not an
 * explanation. Another row's hidden blurb counts only once that match holds.
 */
export function explanationThePlayerSees({ blurb = '', blurbVisible = false, lit = false, reading = '', readingVisible = false, litBlurb = '' } = {}) {
  const text = norm(blurb);
  const shown = norm(reading);
  const litText = norm(litBlurb);
  if (blurbVisible) return { desc: text, surface: 'card' };
  if (lit && readingVisible) {
    if (shown.length > 0 && (litText === '' || shown === litText)) return { desc: shown, surface: 'reading' };
    if (shown.length > 0 && litText !== '') return { desc: '', surface: 'reading-mismatch', panel: shown, expected: litText };
  }
  const panelWired = readingVisible && shown.length > 0 && litText === shown;
  if (panelWired && text.length > 0) return { desc: text, surface: 'reading' };
  return { desc: '', surface: 'none' };
}

/**
 * The sentence a player can read on a refit row.
 * A contrast marked `--drawn` is clipped for the screen reader; the row draws scales, not that sentence.
 * A contrast on screen counts. A hidden contrast counts only when a lit row is
 * showing its own contrast, which is the proof that selection paints the sentence.
 * That credit is inferred for the unselected row (`row-on-select`).
 */
export function fittedSentenceThePlayerSees({ contrast = '', clipped = false, visible = false, selectedShowsOwn = false } = {}) {
  const text = norm(contrast);
  if (clipped) return { desc: '', surface: 'clipped' };
  if (visible && text) return { desc: text, surface: 'row' };
  if (selectedShowsOwn && text) return { desc: text, surface: 'row-on-select' };
  return { desc: '', surface: 'none' };
}

/** Read every armory offer. `desc` is only the sentence the player can read. */
export async function readArmory(page) {
  const raw = await page.evaluate(() => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const shown = (el) => {
      if (!el) return false;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    };
    const wrap = document.querySelector('#screens .orr-armory-reading');
    const readingEl = document.querySelector('#screens .orr-armory-reading__blurb');
    const readingVisible = shown(wrap) && shown(readingEl);
    const reading = readingEl ? norm(readingEl.textContent) : '';
    const cards = [...document.querySelectorAll('#screens .sf-cru-card')].map((c, i) => {
      const r = c.getBoundingClientRect();
      const q = (sel) => { const n = c.querySelector(sel); return n ? norm(n.textContent) : ''; };
      const blurbEl = c.querySelector('.sf-cru-blurb');
      const text = norm(c.textContent);
      const name = q('.sf-cru-name') || (c.getAttribute('aria-label') || '').split('. ')[1] || text.slice(0, 40);
      const cat = q('.sf-cru-verb') || null;
      return {
        i, role: cat || '', name, blurb: q('.sf-cru-blurb'), blurbVisible: shown(blurbEl),
        lit: c.classList.contains('is-lit') || c.getAttribute('aria-pressed') === 'true',
        category: cat, unavailable: c.classList.contains('is-unavail'), text: text.slice(0, 200),
        box: [r.left, r.top, r.right, r.bottom], visible: r.width > 0 && r.height > 0,
      };
    });
    return { reading, readingVisible, cards };
  });
  const lit = raw.cards.find((c) => c.lit);
  return raw.cards.map((c) => {
    const seen = explanationThePlayerSees({
      blurb: c.blurb, blurbVisible: c.blurbVisible, lit: c.lit,
      reading: raw.reading, readingVisible: raw.readingVisible, litBlurb: lit ? lit.blurb : '',
    });
    return {
      ...c, desc: seen.desc, explanationSurface: seen.surface,
      ...(seen.surface === 'reading-mismatch' ? { panel: seen.panel, expected: seen.expected } : {}),
    };
  });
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

const readBuild = (page) => page.evaluate(() => [...document.querySelectorAll('#screens .orr-armory-build li')].map((li) => li.textContent.replace(/\s+/g, ' ').trim()));
const readReading = (page) => page.evaluate(() => { const b = document.querySelector('#screens .orr-armory-purchase'); let n = b; for (let i = 0; i < 6 && n && n.parentElement; i++) n = n.parentElement; return (n ? n.textContent : '').replace(/\s+/g, ' ').trim(); });

/**
 * Silent-replacement probe: install up to `maxBuys` offers (real clicks) and compare the
 * "Current build" list before/after. A part that disappears while the reading never said
 * swap/replace/spares or named the removed part is a silent replacement.
 */
export async function swapProbe(page, maxBuys = 3) {
  const out = { silentSwaps: [], announcedSwaps: 0, buys: 0, swapProbe: 'not-run' };
  const items = await readArmory(page);
  const cand = items.filter((x) => !x.unavailable && x.visible && x.category && !/service/i.test(x.category));
  // Prefer utility/rig offers first: their small slots are the ones a starter kit already fills.
  cand.sort((a, b) => (/rigs/i.test(b.category) ? 1 : 0) - (/rigs/i.test(a.category) ? 1 : 0));
  for (const it of cand.slice(0, 8)) {
    if (out.buys >= maxBuys) break;
    const card = page.locator('#screens .sf-cru-card').nth(it.i);
    await card.click().catch(() => {});
    await page.waitForTimeout(250);
    const buy = page.locator('#screens .orr-armory-purchase').first();
    if (!(await buy.isEnabled().catch(() => false))) continue;
    const before = await readBuild(page); const said = await readReading(page);
    const t = await page.evaluate(() => performance.now());
    await buy.click().catch(() => {});
    await page.waitForTimeout(600);
    const after = await readBuild(page);
    if (JSON.stringify(after) === JSON.stringify(before)) continue;
    out.buys++;
    const nameOf = (row) => row.replace(/^\d+\s*\/\s*\w+\s+\w+\s*/, '');
    const removed = before.filter((row, i) => after[i] !== row && !/^Empty|Empty$/.test(nameOf(row)) && nameOf(row) && nameOf(row) !== 'Empty').map(nameOf);
    if (removed.length) {
      const announced = /swap|replace|spares/i.test(said) || removed.some((r) => said.includes(r));
      if (announced) out.announcedSwaps++; else out.silentSwaps.push({ bought: it.name, removed, said, t });
    }
  }
  out.swapProbe = out.buys ? `${out.buys} installs, ${out.announcedSwaps} announced swaps, ${out.silentSwaps.length} silent` : 'no install possible';
  return out;
}

/** A wrong preparation screen may stay up this long before the route fails. The expected armory still has the long budget. */
export const PREPARATION_UNEXPECTED_MS = 30000;

function prepText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

/**
 * Name painted on a preparation screen that is not the swarm armory.
 * The draft stamp stays "SWARM / REARM" on the Armory screen too, so the heading wins.
 */
export function preparationScreenName(snap) {
  const title = prepText(snap && snap.title);
  if (/^rearm$/i.test(title)) return 'REARM';
  if (title) return title.toUpperCase();
  const stamp = prepText(snap && snap.stamp);
  if (/\brearm\b/i.test(stamp)) return 'REARM';
  if (snap && snap.top) return String(snap.top);
  return 'unknown';
}

/**
 * Swarm preparation is ready when an enabled "Launch round 1" is on screen.
 * The opening equipment screen (including the previous Armory heading) is that same
 * screen while the button is still warming, so it keeps waiting. A different
 * #screens screen, such as Rearm after "Wave 0 cleared", is unexpected.
 * Nothing visible yet is waiting.
 * @returns {{ status: 'ready'|'waiting'|'unexpected', name?: string }}
 */
export function classifyPreparationScreen(snap) {
  if (!snap || typeof snap !== 'object') return { status: 'waiting' };
  if (snap.visible !== true) return { status: 'waiting' };
  const openingReview = snap.mode === 'loading' && snap.openingArmory === true
    && snap.dialog === 'crucibleDraft' && snap.ruleset === 'swarm'
    && snap.loadingOverlay === 'hidden' && !snap.startupFailure;
  if (snap.launch === true && snap.top === 'crucibleDraft'
      && (snap.mode === 'flight' || snap.mode === 'paused' || openingReview) && snap.phase === 'draft'
      && snap.loadingOverlay !== 'visible') {
    return { status: 'ready' };
  }
  const title = prepText(snap.title);
  const sub = prepText(snap.sub);
  if (/^(?:armory|ship equipment)$/i.test(title)) return { status: 'waiting' };
  if (/fit out before round 1/i.test(sub)) return { status: 'waiting' };
  if (!title && !sub) return { status: 'waiting' };
  return { status: 'unexpected', name: preparationScreenName(snap) };
}

/**
 * Hold an unexpected preparation screen until `unexpectedMs`. A return to waiting,
 * or a different name, starts the clock over.
 * @returns {{ status: 'ready'|'waiting'|'unexpected', name: string|null, since: number|null, due: boolean }}
 */
export function notePreparationWait(hold, snap, now, unexpectedMs = PREPARATION_UNEXPECTED_MS) {
  const cls = classifyPreparationScreen(snap);
  if (cls.status !== 'unexpected') return { status: cls.status, name: null, since: null, due: false };
  const since = hold && hold.name === cls.name && Number.isFinite(hold.since) ? hold.since : now;
  return { status: 'unexpected', name: cls.name, since, due: now - since >= unexpectedMs };
}

/** DOM snap for the preparation wait. Null when the page cannot be read. */
export async function readPreparationSnap(page, round = 1) {
  return page.evaluate((expectedRound) => {
    const n = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const root = document.getElementById('screens');
    const visible = !!(root && root.style.display !== 'none' && root.getAttribute('aria-hidden') !== 'true');
    const screen = root?.querySelector('[data-screen][aria-modal="true"]');
    const titleEl = screen?.querySelector('#sf-crucible-draft-title, h1');
    const subEl = screen?.querySelector('.sf-cru-sub');
    const stamp = screen && screen.dataset ? screen.dataset.stamp || '' : '';
    const rendered = (element) => !!(element?.getClientRects().length
      && getComputedStyle(element).visibility === 'visible');
    const controlState = (element) => element ? (rendered(element) ? 'visible' : 'hidden') : 'absent';
    const buttons = screen ? [...screen.querySelectorAll('button')] : [];
    const launch = buttons.some((x) => /^Launch round (\d+)\b/.exec(n(x.textContent))?.[1] === String(expectedRound)
      && rendered(x) && !x.disabled && x.getAttribute('aria-disabled') !== 'true');
    const browse = buttons.find((button) => /^Browse all\b/i.test(n(button.textContent)));
    const overlay = document.getElementById('boot-overlay');
    const state = window.SF && window.SF.state;
    const sm = window.SF && window.SF.ctx && window.SF.ctx.screenManager;
    const startWave = Number.isInteger(state?.run?.telemetry?.startWave) ? state.run.telemetry.startWave : 1;
    return {
      visible,
      title: titleEl ? n(titleEl.textContent) : '',
      sub: subEl ? n(subEl.textContent) : '',
      stamp: n(stamp),
      top: sm && typeof sm.top === 'function' ? sm.top() : null,
      dialog: screen?.dataset.screen ?? null,
      mode: state?.mode ?? null,
      phase: state?.run?.phase ?? null,
      ruleset: state?.run?.ruleset ?? null,
      wave: state?.run?.wave ?? null,
      guns: controlState(screen?.querySelector('[data-category="Weapons"]')),
      browse: controlState(browse),
      loadingOverlay: controlState(overlay),
      startupFailure: overlay?.dataset.startupFailure ?? null,
      openingArmory: state?.run?.wave === startWave - 1
        && state?.render?.veilLiftReason === 'opening-armory'
        && state?.render?.openingFirstPictureReady !== true,
      launch,
    };
  }, round).catch(() => null);
}

/**
 * Wait for swarm preparation's Launch round 1. The expected armory may use the
 * full timeout. A different #screens screen held for about 30s throws
 * `unexpected screen: <NAME>` so the route fails with that name.
 */
export async function waitForPreparationLaunch(page, {
  timeoutMs = 600000,
  unexpectedMs = PREPARATION_UNEXPECTED_MS,
  pollMs = 250,
  now = Date.now,
  round = 1,
  read = null,
} = {}) {
  const deadline = now() + T(timeoutMs);
  let hold = null;
  let last = null;
  const load = read || (() => readPreparationSnap(page, round));
  while (now() < deadline) {
    last = await load();
    const note = notePreparationWait(hold, last, now(), unexpectedMs);
    if (note.status === 'ready') return last;
    if (note.due) throw new Error(`unexpected screen: ${note.name}`);
    hold = note.status === 'unexpected' ? { name: note.name, since: note.since } : null;
    const left = deadline - now();
    if (left <= 0) break;
    await page.waitForTimeout(Math.min(pollMs, left));
  }
  const name = last && (last.title || last.top) ? preparationScreenName(last) : '';
  throw new Error(`preparation: Launch round ${round} did not appear${name ? ` (screen ${name})` : ''}`);
}

export async function armoryLaunchWord(page) {
  return page.evaluate(() => {
    const n = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const b = [...document.querySelectorAll('#screens button')].find((x) => x.offsetParent && !x.disabled && /^(Launch round \d+|Keep current loadout|Continue)/.test(n(x.textContent)));
    return b ? n(b.textContent).replace(/(?:Esc|Enter)$/, '').trim() : null;
  });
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
  const door = page.locator('[data-screen="mainMenu"] [data-action="newGame"]').first();
  await door.waitFor({ state: 'attached', timeout: T(60000) });
  const openDoor = async () => {
    if (await door.isVisible()) await door.click({ timeout: T(60000) });
    else await door.press('Enter', { timeout: T(60000) });
  };
  await openDoor();
  const opened = await page.waitForFunction(() => {
    if (window.SF.ctx.screenManager.top() === 'newGame') return 'newGame';
    const root = document.getElementById('sf-confirm-root');
    if (root?.classList.contains('sf-confirm--in')
      && root.querySelector('#sf-confirm-title')?.textContent?.trim() === 'Comfort preset') return 'firstLight';
    return false;
  }, null, { timeout: T(60000) });
  if (await consumePageConditionValue(opened) === 'firstLight') {
    await answerFirstRunPrompt(page, step);
    await openDoor();
    await page.waitForFunction(() => window.SF.ctx.screenManager.top() === 'newGame', null, { timeout: T(60000) });
  }
  const tutorials = await page.evaluate(() => window.SF.state.settings && window.SF.state.settings.gameplay ? window.SF.state.settings.gameplay.tutorialHints : null);
  step('mode select', true, `New Game (Adventure) · tutorial hints ${tutorials}`);
  if (seed != null) {
    if (!Number.isSafeInteger(seed) || seed <= 0 || seed > 0xffffffff) throw new Error('Invalid universe seed');
    await page.locator('#sf-ng-seed').fill(String(seed));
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
