// ZCode seat policy (pure): what the wrapper does after a zcode process EXITS. The CLI's own --keep-going
// resumes into a still-running turn ("A prompt is already running") and dies, so the wrapper owns continuation:
// it decides only after the process has exited, never while a turn runs.
export const ZCODE_MODEL = 'glm-5.3-flash';
export const ZCODE54_MODEL = 'GLM-5.4';
export const ZCODE_PROVIDER = 'account:zai-individual-coding-plan';
export const ZCODE54_PROVIDER = 'account:bigmodel-start-plan';
export const ZCODE_RESUME_PROMPT = 'keep going';
// Start Plan exhaustion says "Your Start Plan balance is insufficient" — the
// words arrive balance-first, so quota patterns must match both orders or the
// runner spins on a dead allowance instead of waiting for the refill.
const LIMIT = /usage limit reached|\[1308\]|out of usage|quota (exhausted|resets|exceeded)|start[- ]plan.{0,40}(insufficient|exhausted|used up|run out|no balance)|(?:balance|quota|tokens?|credits?)\b.{0,24}\binsufficient\b|\binsufficient\b.{0,24}\b(?:balance|quota|tokens?|credits?|usage)\b|switch to another model or subscribe/i;
const TRANSIENT = /engine did not start the turn|prompt is already running|session\/create timed out|network_error|ECONNRESET|ETIMEDOUT|socket hang up|503|502|overloaded|temporar|service (?:is |temporarily )?busy|server (?:is )?busy|system busy|request busy|at capacity|over capacity|high demand|temporarily unavailable|please try again|try again later|too many concurrent|concurren(?:t|cy) limit|rate.?limit|429/i;
export function isQuotaExhaustedText(tail = '') { return LIMIT.test(tail); }
export function isTransientBusyText(tail = '') { return TRANSIENT.test(tail); }

// zcode states its reset in China time (UTC+8): "Your limit will reset at 2026-12-01 19:09:21".
export function statedResetMs(text) {
  const m = /reset at (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/i.exec(text || '');
  if (!m) return null;
  const t = Date.parse(`${m[1]}T${m[2]}+08:00`);
  return Number.isFinite(t) ? t : null;
}

// The coding-plan seat model (fleet override: FLEET_ZCODE_MODEL).
export function zcodeModel(env = process.env) { return env.FLEET_ZCODE_MODEL || ZCODE_MODEL; }
export function zcodeProvider(env = process.env) { return env.FLEET_ZCODE_PROVIDER || ZCODE_PROVIDER; }
// The Start Plan seat: GLM-5.4 on the promotion pool (override the provider
// with FLEET_ZCODE54_PROVIDER=account:zai-start-plan when `zcode models`
// shows that family entitled instead).
export function zcode54Model(env = process.env) { return env.FLEET_ZCODE54_MODEL || ZCODE54_MODEL; }
export function zcode54Provider(env = process.env) { return env.FLEET_ZCODE54_PROVIDER || ZCODE54_PROVIDER; }
export function isZcodeBackend(backend) { return backend === 'zcode' || backend === 'zcode54'; }
export function zcodeConfigFor(backend, env = process.env) {
  return backend === 'zcode54'
    ? { model: zcode54Model(env), provider: zcode54Provider(env) }
    : { model: zcodeModel(env), provider: zcodeProvider(env) };
}

/** Next local-clock HH:MM strictly after `now` (today, or tomorrow once passed). */
export function nextClockMs(now = Date.now(), hour = 10, minute = 0) {
  const d = new Date(now);
  d.setHours(hour, minute, 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

/** How long to wait out an exhausted allowance before resuming: the stated
 *  reset (+1 min) when the provider names one, the next 10:00 local refill
 *  for Start Plan / daily-balance exhaustion, else a 15-minute recheck. */
export function quotaWaitMs(tail = '', now = Date.now()) {
  const reset = statedResetMs(tail);
  if (reset && reset > now) return reset - now + 60_000;
  if (/start[- ]plan|balance|daily/i.test(tail)) return nextClockMs(now, 10, 0) - now + 60_000;
  return 15 * 60_000;
}
// A busy morning can last hours; the run deadline (10 h for zcode seats) is
// the real bound, this only stops a permanently wedged seat from spinning.
export const MAX_TRANSIENT_RETRIES = 60;

// input: { running, exitCode, tail, now, receiptDone, cardsAvailable, attempt, maxTransient }
// returns { action: 'wait' | 'finish' | 'resume' | 'use-card-then-resume' | 'wait-then-resume' | 'retry-later', waitMs?, why }
export function decideAfterExit({ running = false, exitCode, tail = '', now = Date.now(), receiptDone = false, cardsAvailable = 0, transientCount = 0 }) {
  if (running) return { action: 'wait', waitMs: 30_000, why: 'a zcode turn is still running; never send a prompt into it' };
  if (receiptDone) return { action: 'finish', why: 'receipt written' };
  if (LIMIT.test(tail)) {
    if (cardsAvailable > 0) return { action: 'use-card-then-resume', waitMs: 0, why: 'limit hit and a banked reset exists' };
    return { action: 'wait-then-resume', waitMs: quotaWaitMs(tail, now), why: 'wait out the allowance (stated reset, next 10:00 refill, or a 15-min recheck)' };
  }
  if (exitCode === 0) return { action: 'finish', why: 'clean exit' };
  // Only real transients retry; a missing zcode.cmd or bad auth ends the run instead of looping.
  if (TRANSIENT.test(tail) && transientCount < MAX_TRANSIENT_RETRIES) {
    return { action: 'retry-later', waitMs: Math.min(60_000 * (transientCount + 1), 10 * 60_000), why: 'transient failure; retry the same session' };
  }
  return { action: 'finish', why: TRANSIENT.test(tail) ? 'repeated transient failure' : 'non-transient failure' };
}

// agy seats (neon1/neon2): an out-of-credits seat must not look like a success or be resumed.
export const OUT_OF_CREDITS_EXIT = 3;
export function classifyAgyExit({ code, tail = '' }) {
  if (/credits balance is too low/i.test(tail) || (/RESOURCE_EXHAUSTED/.test(tail) && /"retryable"\s*:\s*false/.test(tail))) {
    return { outOfCredits: true, resume: false, code: OUT_OF_CREDITS_EXIT };
  }
  if (code === 0 && /run ended with no output and no recorded error/i.test(tail)) return { outOfCredits: false, resume: false, code: 1 };
  return { outOfCredits: false, resume: null, code };
}

// zcode's CLI ends a turn after 1800 s unless told otherwise. Give it the run's remaining budget (seconds; the CLI
// does not count time spent waiting for usage), never less than a minute.
export function zcodeTimeoutSec(remainingMs) {
  return Math.max(60, Math.floor((Number(remainingMs) || 0) / 1000));
}

// A RECEIPT.md only ends a run when its head says the work is finished. Workers write an early
// "Result: PARTIAL" receipt, so mere existence must never stop the retries.
export function receiptIsDone(text) {
  const head = String(text || '').slice(0, 400);
  return /Result:\s*(DONE|BLOCKED|FAILED)/i.test(head) && !/in progress|PARTIAL/i.test(head);
}

// muse seats (ember, wonder): "429 Subscription quota exhausted. Your usage window resets at 2026-12-14T00:00:00Z."
// A reset more than an hour away is a wall, not a rate limit: end the run at once with a distinct exit.
export const QUOTA_OUT_EXIT = 5;
export const QUOTA_OUT_MIN_MS = 3600_000;
export function classifyQuotaOut({ tail = '', now = Date.now() } = {}) {
  if (!/Subscription quota exhausted/i.test(tail)) return { quotaOut: false };
  const all = [...String(tail).matchAll(/resets at (\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:?\d{2}))/gi)];
  const m = all[all.length - 1];
  const t = m ? Date.parse(m[1]) : NaN;
  if (!Number.isFinite(t) || t - now <= QUOTA_OUT_MIN_MS) return { quotaOut: false };
  return { quotaOut: true, until: new Date(t).toISOString(), untilMs: t, code: QUOTA_OUT_EXIT };
}

// Reset cards turn up at random and expire in about 2 hours, so a limit wait polls for them this often.
export const CARD_POLL_MS = 30 * 60_000;
export function nextWaitSliceMs(remainingMs) { return Math.max(0, Math.min(CARD_POLL_MS, remainingMs)); }
// A card only counts as used when the banked count actually dropped.
export function cardApplied(before, after) { return Number.isFinite(before) && Number.isFinite(after) && after < before; }
