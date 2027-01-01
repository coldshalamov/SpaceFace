// Pure policy helpers for scripts/fleet/run.mjs:
//  - when an Ember-family run may hand the packet to another route (receipt gates),
//  - counting the backend CLI's own rate-limit error lines (never diff/grep/tool text),
//  - the central finish() guard that keeps a landed receipt from spawning a second backend.
import { receiptBlocksFailover, stripAnsi } from './fallback-receipt.mjs';
import { receiptIsDone } from './zcode-policy.mjs';

// Robin's paid OpenCode Go account runs the newest DeepSeek Flash and nothing else (owner 2027-01-01). Larger models
// emptied its five-hour allowance in twenty minutes that morning. Add another only when Robin names it.
export const GO_MODELS = {
  deepseek: 'opencode-go/deepseek-v4.1-flash#max',
};
/** May this model be started on the Go account? Models marked free do not draw on the allowance. */
export function goModelAllowed(model) {
  return !/^opencode-go\//.test(String(model)) || /-free(?:#|$)/.test(model) || model === GO_MODELS.deepseek;
}
// A row's craft.level says who may build it. Seats that are not listed here are never refused.
const STRONG = ['glm', 'zcode54'];
const LIGHT = ['deepseek', 'deepseek2', 'dsx', 'ember', 'ember11', 'ember11b', 'ember11c', 'ember11m', 'muse11', 'hungerg', 'hungerg2', 'flash', 'savant', 'zcode'];
export function seatMayBuild(seat, level) {
  if (level === 'claude') return !STRONG.includes(seat) && !LIGHT.includes(seat);
  return level !== 'strong' || !LIGHT.includes(seat);
}

export const EMBER_FAILOVER_HITS = 3;
export const EMBER_END_FAILOVER_HITS = 1;

const RATE_LIMIT_PHRASE = /rate_limit_error|Rate limit exceeded|quota exhausted|API error 429|overloaded\b/i;
// An "Error:" line only counts when its message starts with a rate-limit phrase, never a tool
// error such as "Error: Command failed: ... API error 429" or "Error: File not found: ...".
const RATE_LIMIT_ERROR_START = /^(?:model failed:\s*)?(?:rate_limit_error\b|Rate limit exceeded\b|quota exhausted\b|API error 429(?!\d))/i;

/** One line of backend CLI output: is it the CLI's own rate-limit error/status line?
 *  `stderr` allows the lowercase `error:` CLI prefix as well. Leading whitespace, diff lines
 *  (+, -, @@), numbered grep output and arbitrary file text are never counted. */
export function isEmberRateLimitLine(rawLine, { stderr = false } = {}) {
  let line = String(rawLine ?? '').replace(/\r+$/g, '');
  line = stripAnsi(line).replace(/\r/g, '');
  if (!line || /^\s/.test(line)) return false;
  // Unified diff lines and hunk headers are never CLI errors.
  if (line.startsWith('+') || line.startsWith('-') || line.startsWith('@@')) return false;
  // opencode retry status line, e.g. "! retrying (attempt 2): rate_limit_error: Rate limit exceeded..."
  if (/^! retrying \(attempt \d+\):/i.test(line)) return RATE_LIMIT_PHRASE.test(line);
  // CLI error line: upper-case "Error:" everywhere, lower-case "error:" on stderr.
  if (line.startsWith('Error:') || (stderr && line.startsWith('error:'))) {
    const rest = line.slice(line.indexOf(':') + 1).replace(/^\s+/, '');
    return RATE_LIMIT_ERROR_START.test(rest);
  }
  // muse CLI failure line: "agent loop failed: model failed: API error 429 ... (rate_limit_error)"
  if (/^(?:agent loop failed:|model failed:)/i.test(line)) return RATE_LIMIT_PHRASE.test(line);
  // Structured CLI error event: a JSON object line whose type/error says error and carries a phrase.
  if (line.startsWith('{')) {
    try {
      const obj = JSON.parse(line);
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
      const kind = `${obj.type ?? ''} ${obj.event ?? ''} ${obj.subtype ?? ''} ${obj.level ?? ''}`.toLowerCase();
      const errorField = obj.error;
      const hasError = errorField !== undefined && errorField !== null && errorField !== false && errorField !== '' && errorField !== 0;
      const errorish = kind.includes('error') || kind.includes('fail') || hasError;
      return errorish && RATE_LIMIT_PHRASE.test(line);
    } catch { return false; }
  }
  return false;
}

/** Stateful chunk-to-line scanner for stdout/stderr: buffers partial lines per stream,
 *  strips ANSI and CRLF, and counts qualifying CLI rate-limit lines one hit each.
 *  `hits` counts the whole attempt (mid-run threshold); `trailingHits` counts only the
 *  qualifying lines at the end of the stream, reset to 0 by any non-empty line that does not
 *  qualify, so the end-of-run decision only fires on a limit that ended the attempt. */
export function createEmberRateLimitScanner() {
  let hits = 0;
  let trailingHits = 0;
  const pending = { stdout: '', stderr: '' };
  const scanLine = (raw, stderr) => {
    if (isEmberRateLimitLine(raw, { stderr })) {
      hits += 1;
      trailingHits += 1;
      return;
    }
    const line = stripAnsi(String(raw ?? '').replace(/\r+$/g, '')).replace(/\r/g, '');
    if (line.trim()) trailingHits = 0;
  };
  const push = (chunk, { stderr = false } = {}) => {
    const key = stderr ? 'stderr' : 'stdout';
    pending[key] += String(chunk ?? '');
    const parts = pending[key].split('\n');
    pending[key] = parts.pop() ?? '';
    for (const raw of parts) scanLine(raw, stderr);
    return hits;
  };
  const end = () => {
    for (const key of ['stdout', 'stderr']) {
      if (!pending[key]) continue;
      const raw = pending[key];
      pending[key] = '';
      scanLine(raw, key === 'stderr');
    }
    return hits;
  };
  return {
    push,
    end,
    reset() { hits = 0; trailingHits = 0; pending.stdout = ''; pending.stderr = ''; },
    get hits() { return hits; },
    get trailingHits() { return trailingHits; },
  };
}

/** Shared Ember failover decision. Returns { action: 'none' | 'stop' | 'failover', route? }.
 *  A finished receipt or a receipt with a landed commit (even PARTIAL) stops the job: no second
 *  backend is spawned. Otherwise failover fires at `threshold` scanner hits (3 mid-run, 1 at exit). */
export function decideEmberFailover({ hits = 0, threshold = EMBER_FAILOVER_HITS, nextRoute = '', receiptText = '', receiptDone = false } = {}) {
  if (!nextRoute) return { action: 'none', why: 'no next route' };
  if (receiptDone || receiptIsDone(receiptText) || receiptBlocksFailover(receiptText)) {
    return { action: 'stop', why: 'receipt ends the job' };
  }
  if (Number(hits) >= Number(threshold)) return { action: 'failover', route: nextRoute };
  return { action: 'none', why: 'below threshold' };
}

/** Resume/retry guard for a rate-limited non-zero exit: false when a receipt records a finished
 *  job, or when the backend relaunches from a fresh prompt and the receipt records a landed
 *  commit (even PARTIAL), so no second attempt starts. Backends that resume their own session
 *  (-r/-c/-s) pass `sameSession: true` so a PARTIAL receipt with a landed commit keeps resuming. */
export function shouldResumeOnLimit({ exitCode = 0, limited = false, receiptText = '', receiptDone = false, sameSession = false } = {}) {
  if (exitCode === 0 || !limited) return false;
  if (receiptDone || receiptIsDone(receiptText)) return false;
  if (!sameSession && receiptBlocksFailover(receiptText)) return false;
  return true;
}

/** Central finish() guard: when a failover was requested but RECEIPT.md records a landed
 *  commit (even PARTIAL), remove extra.failover so no second backend child is spawned.
 *  Mutates `extra` and returns the dropped route ('' when nothing was dropped). */
export function clearFailoverForLandedReceipt(extra, receiptText) {
  if (!extra || !extra.failover) return '';
  if (!receiptBlocksFailover(receiptText)) return '';
  const dropped = extra.failover;
  delete extra.failover;
  return dropped;
}
