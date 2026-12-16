// Keeps the build queue supplied with speed and stability jobs. Claiming before queuing keeps queued jobs off each
// other's files. Stops with .devshots/fleet/land-loop.stop. Start it through scripts/fleet/resume.sh.
import fs from 'node:fs';
import { pickLive } from './fnd-next.mjs';
import { formatBrief } from './fnd-packet.mjs';

const WANTED = 6, HELD_CAP = 40, PERF = /^(SIM|DRAW|LOAD|TIME|LIFE)-/;
const STOP = '.devshots/fleet/land-loop.stop';
const Q = '.devshots/fleet/director-queue.txt', ADD = '.devshots/fleet/director-queue.add';
const stamp = () => new Date().toTimeString().slice(0, 8);
let n = 0;
const who = (id) => (/^(SIM|TIME)/.test(id) ? (n++ % 2 ? 'deepseek2' : 'deepseek') : 'astra');

while (!fs.existsSync(STOP)) {
  try {
    const waiting = [Q, ADD].flatMap((f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n') : []))
      .filter((l) => l.startsWith('FND-')).length;
    if (waiting < WANTED) {
      const want = pickLive({ width: HELD_CAP }).picks.map((p) => p.id).filter((id) => PERF.test(id)).slice(0, WANTED - waiting);
      if (want.length) {
        const { head, picks } = pickLive({ only: want, claim: true, width: HELD_CAP });
        for (const p of picks) {
          fs.writeFileSync(`design/program/fleet/packets/FND-${p.id}.md`, `${formatBrief(p, head)}\n`);
          fs.appendFileSync(ADD, `FND-${p.id} ${who(p.id)} 75\n`);
        }
        console.log(stamp(), 'queued', picks.map((p) => p.id).join(' '));
      } else console.log(stamp(), 'nothing new can start yet');
    }
  } catch (e) { console.log(stamp(), String(e.message).slice(0, 200)); }
  await new Promise((r) => setTimeout(r, 20 * 60 * 1000));
}
