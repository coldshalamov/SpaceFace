// ZCode seat policy (pure): what the wrapper does after a zcode process EXITS. The CLI's own --keep-going
// resumes into a still-running turn ("A prompt is already running") and dies, so the wrapper owns continuation:
// it decides only after the process has exited, never while a turn runs.
export const ZCODE_MODEL = 'glm-5.3-flash';
export const ZCODE_RESUME_PROMPT = 'keep going';
const LIMIT = /usage limit reached|\[1308\]|out of usage|quota (exhausted|resets)/i;
const TRANSIENT = /engine did not start the turn|prompt is already running|ECONNRESET|ETIMEDOUT|socket hang up|503|502|overloaded|temporar/i;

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
  if (TRANSIENT.test(tail) || transientCount < 20) {
    return { action: 'retry-later', waitMs: Math.min(60_000 * (transientCount + 1), 10 * 60_000), why: 'transient failure; retry the same session' };
  }
  return { action: 'finish', why: 'repeated unknown failure' };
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
