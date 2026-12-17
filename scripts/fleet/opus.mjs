// Owner 12-17: review and hard jobs run on Claude Opus 5.5 through OpenCode's Anthropic provider at medium effort (backend "opus55").
// The login is the one the owner already uses in OpenCode desktop; the fleet's OpenCode CLI shares it, so no key is read or copied here.
// opusReady() asks that same CLI (`auth list`) and remembers the answer for ten minutes; if it cannot answer, callers fall back to astra.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

const CLI = join(homedir(), 'AppData', 'Roaming', 'npm', 'node_modules', '@opencode', 'cli', 'bin', 'opencode.exe');
let cached = { at: 0, ok: false };

export function anthropicListed(authListText) { return /^\s*Anthropic\s/m.test(authListText.replace(/\x1b\[[0-9;]*m/g, '')); }
export function opusReady(now = Date.now()) {
  if (now - cached.at < 10 * 60_000) return cached.ok;
  let ok = false;
  try { ok = fs.existsSync(CLI) && anthropicListed(execFileSync(CLI, ['auth', 'list'], { encoding: 'utf8', timeout: 30_000, windowsHide: true })); } catch { ok = false; }
  cached = { at: now, ok };
  return ok;
}
export const reviewBackend = () => (opusReady() ? 'opus55' : 'astra');
export function opusJobsRunning(runsDir = '.devshots/fleet/runs') {
  try { return fs.readdirSync(runsDir).filter((d) => d.includes('.opus55.') && !fs.existsSync(`${runsDir}/${d}/EXIT.json`)).length; } catch { return 0; }
}
