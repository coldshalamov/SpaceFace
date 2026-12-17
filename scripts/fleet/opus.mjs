// Owner 12-17: review and hard jobs run on Claude Opus 5.5 through OpenCode's Anthropic provider at medium effort (backend "opus55").
// It is only usable once OpenCode has an Anthropic login (`opencode auth login`, pick Anthropic) or ANTHROPIC_API_KEY is set; until then
// callers fall back to astra so nothing waits on a login.
import fs from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function opusReady() {
  if (process.env.ANTHROPIC_API_KEY) return true;
  try {
    const auth = JSON.parse(fs.readFileSync(join(homedir(), '.local', 'share', 'opencode', 'auth.json'), 'utf8'));
    return Boolean(auth.anthropic);
  } catch { return false; }
}
export const reviewBackend = () => (opusReady() ? 'opus55' : 'astra');
export function opusJobsRunning(runsDir = '.devshots/fleet/runs') {
  try { return fs.readdirSync(runsDir).filter((d) => d.includes('.opus55.') && !fs.existsSync(`${runsDir}/${d}/EXIT.json`)).length; } catch { return 0; }
}
