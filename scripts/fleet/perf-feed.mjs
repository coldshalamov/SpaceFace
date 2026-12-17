// Keeps the build queue supplied with speed and stability jobs. Claiming before queuing keeps queued jobs off each
// other's files. Stops with .devshots/fleet/land-loop.stop. Start it through scripts/fleet/resume.sh.
import fs from 'node:fs';
import { pickLive } from './fnd-next.mjs';
import { formatBrief } from './fnd-packet.mjs';
import { readFoundationJobs } from '../../plans/first-hour/fh2-status.mjs';

const WANTED = 12, HELD_CAP = 40, PERF = /^(?:(?:SIM|DRAW|LOAD|TIME|LIFE|PLAY|CONTENT|STRUCT|SAVE)-|GATE-(?:8|14)$)/; // FX is the other agent's lane; GATE-23 moves the Play pin, which is the owner's
const STOP = '.devshots/fleet/land-loop.stop';
const Q = '.devshots/fleet/director-queue.txt', ADD = '.devshots/fleet/director-queue.add';
const stamp = () => new Date().toTimeString().slice(0, 8);
const oneLine = (v) => String(Array.isArray(v) ? v.join('; ') : v && typeof v === 'object' ? JSON.stringify(v) : v ?? '')
  .replace(/\s+/g, ' ').trim().slice(0, 300);
let n = 0;
function whyBlocked(r) {
  const by = {};
  for (const x of [...(r.blocked || []), ...(r.decisions || [])].filter((y) => PERF.test(y.id))) {
    const k = x.reason === 'dirty' ? `dirty ${x.detail}` : x.reason;
    by[k] = (by[k] || 0) + 1;
  }
  return Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, c]) => `${k} x${c}`).join('; ') || 'no blocked rows reported';
}
// Owner 12-17: cheap workers first, a stronger reviewer fixes the rest. Screens, styles, art and shaders (judgement
// about how it looks) go to Neon on its two accounts; astra is the reviewer. Small jobs go to Ember on its two free routes; the rest to DeepSeek on two accounts.
const LOOKS = /^(?:src\/(?:ui|art|presentation|systems\/mobile)|styles|assets|public)(?:\/|$)|\.(?:css|html|glsl)$/i;
// OpenCode Go account 1 ("deepseek") hit its weekly limit on 12-17 and the free Ember route answers "Model unavailable", so
// work goes to DeepSeek on account 2, Neon on its two accounts, and Ember through the muse CLI (muse11).
const SPREAD = ['deepseek2', 'neon1', 'neon2'];
export const backendFor = (id, pick = {}) => {
  if ((pick.files || []).some((p) => LOOKS.test(p))) return n++ % 2 ? 'neon2' : 'neon1';
  if ((pick.job?.budgetMin || 75) <= 60) return 'muse11';
  return SPREAD[n++ % SPREAD.length];
};

// The runner refuses a brief without Changes, Number and Budget lines; the first overnight run lost six hours to that.
export const REVIEW_DUTY = `
## Adversarial review (owner 12-17: required before you finish, to keep master merge-worthy)
When your change is done and your focused tests pass, run \`node scripts/fleet/oc.mjs --review "<the claim: what your change does, the files, what the player sees, and what could break it>"\` (DeepSeek, read-only; it takes 10-15 minutes, so
run it in the background while you write the receipt). Fix every real finding or rebut it with evidence. The receipt needs a line "Adversarial review: <what it
found, what you fixed, what you rebutted>". If the helper says a usage limit was hit, use \`--ember\` or say so in the receipt; never skip it silently.
`;
export function completeBrief(text, job = {}) {
  const out = [String(text).trimEnd()];
  if (!/^Number:/m.test(text)) out.push(`Number: ${oneLine(job.check || job.verify) || 'the focused tests for this job pass through the live route and the code it replaces is deleted'}`);
  if (!/^Budget:/m.test(text)) out.push(`Budget: ${job.budgetMin || 75} minutes`);
  if (!/^## Adversarial review/m.test(text)) out.push(REVIEW_DUTY);
  return `${out.join('\n')}\n`;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  while (!fs.existsSync(STOP)) {
    try {
      const waiting = [Q, ADD].flatMap((f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n') : []))
        .filter((l) => l.startsWith('FND-')).length;
      if (waiting < WANTED) {
        const r = pickLive({ width: HELD_CAP });
        const want = r.picks.map((p) => p.id).filter((id) => PERF.test(id)).slice(0, WANTED - waiting);
        if (want.length) {
          const { head, picks } = pickLive({ only: want, claim: true, width: HELD_CAP });
          const byId = new Map(readFoundationJobs().map((j) => [j.id, j]));
          for (const p of picks) {
            fs.writeFileSync(`design/program/fleet/packets/FND-${p.id}.md`, completeBrief(formatBrief(p, head), byId.get(p.id)));
            fs.appendFileSync(ADD, `FND-${p.id} ${backendFor(p.id, p)} 75\n`);
          }
          console.log(stamp(), 'queued', picks.map((p) => p.id).join(' '));
        } else console.log(stamp(), 'nothing can start:', whyBlocked(r));
      }
    } catch (e) { console.log(stamp(), String(e.message).slice(0, 200)); }
    await new Promise((r) => setTimeout(r, 5 * 60 * 1000));
  }
}
