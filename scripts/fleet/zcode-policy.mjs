// ZCode seat policy (pure): what the wrapper does after a zcode process EXITS. The CLI's own --keep-going
// resumes into a still-running turn ("A prompt is already running") and dies, so the wrapper owns continuation:
// it decides only after the process has exited, never while a turn runs.
export const ZCODE_MODEL = 'glm-5.3-flash';
export const ZCODE_RESUME_PROMPT = 'keep going';
const LIMIT = /usage limit reached|\[1308\]|out of usage|quota (exhausted|resets)/i;
const TRANSIENT = /engine did not start the turn|prompt is already running|session\/create timed out|network_error|ECONNRESET|ETIMEDOUT|socket hang up|503|502|overloaded|temporar/i;

// zcode states its reset in China time (UTC+8): "Your limit will reset at 2026-12-01 19:09:21".
export function statedResetMs(text) {
  const m = /reset at (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/i.exec(text || '');
  if (!m) return null;
  const t = Date.parse(`${m[1]}T${m[2]}+08:00`);
  return Number.isFinite(t) ? t : null;
}

// Never lets a zcode line pick another model.
export function zcodeModel() { return ZCODE_MODEL; }

// input: { running, exitCode, tail, now, receiptDone, cardsAvailable, attempt, maxTransient }
// returns { action: 'wait' | 'finish' | 'resume' | 'use-card-then-resume' | 'wait-then-resume' | 'retry-later', waitMs?, why }
export function decideAfterExit({ running = false, exitCode, tail = '', now = Date.now(), receiptDone = false, cardsAvailable = 0, transientCount = 0 }) {
  if (running) return { action: 'wait', waitMs: 30_000, why: 'a zcode turn is still running; never send a prompt into it' };
  if (receiptDone) return { action: 'finish', why: 'receipt written' };
  if (LIMIT.test(tail)) {
    if (cardsAvailable > 0) return { action: 'use-card-then-resume', waitMs: 0, why: 'limit hit and a banked reset exists' };
    const reset = statedResetMs(tail);
    if (reset && reset > now) return { action: 'wait-then-resume', waitMs: reset - now + 60_000, why: 'wait for the stated reset, resume 1 min after' };
    return { action: 'wait-then-resume', waitMs: 15 * 60_000, why: 'limit with no stated reset; recheck in 15 min' };
  }
  if (exitCode === 0) return { action: 'finish', why: 'clean exit' };
  // Only real transients retry; a missing zcode.cmd or bad auth ends the run instead of looping.
  if (TRANSIENT.test(tail) && transientCount < 20) {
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
