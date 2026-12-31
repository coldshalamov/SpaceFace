// The same Adventure raid as A6, stopping at B10's throw. No staged encounter or damage.
import { pathToFileURL } from 'node:url';
import { runOpeningSliceA6 } from '../../tools/agentic/a6OpeningSlice.mjs';

export const raidThrowSeeds = [4242, 8008];
const at = seconds => Number.isFinite(seconds) ? seconds.toFixed(2) + 's' : 'none';

// The existing long checks use this too. A predicted hit, an actual contact
// and a credited kill are three different observations, especially on a bank.
export function raidThrowReadout(seed, result) {
  const { beats, events, phase, playerId, throws } = result;
  const raid = beats.find(b => b.name === 'raid');
  const kill = beats.find(b => b.name === 'throw_kill');
  const cause = kill && events.findLast(e => e.ev === 'entity:killed' && e.p?.id === kill.victim
    && e.p.killerId === kill.killerId && e.t <= kill.t);
  const attempt = throws.at(-1);
  const { cut, contact } = attempt || {};
  const parts = [`Seed ${seed} raid ${at(raid?.t)}`];
  if (attempt) {
    parts.push(`catch ${throws.length} at ${at(attempt.latchS)}`,
      `peak ${attempt.peakWUPerS} WU/s on ${attempt.peakLineWU} WU`,
      cut ? `cut at ${at(cut.atS)} toward ${cut.type} #${cut.target}`
        : `no cut (${attempt.atSpeedTicks}/${attempt.scanTicks} ticks at speed)`);
    if (attempt.release) parts.push(contact ? `hit #${contact.id} at ${at(contact.atS)}` : 'no contact');
    else if (cut) parts.push('no release receipt');
  }
  parts.push(kill ? `killed #${kill.victim} at ${at(kill.t)}` : `no kill (${phase})`);
  return {
    summary: parts.join(', ') + '.',
    seed, playerId, phase, raidS: raid?.t, hz: 60, throws,
    kill: kill ? { victim: kill.victim, killerId: kill.killerId, payload: kill.payload,
      onLine: kill.via === 'mid_swing', atS: cause?.t, kind: cause?.p.provenance?.kind,
      weaponId: cause?.p.provenance?.weaponId } : null,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const seed of raidThrowSeeds) {
    const result = await runOpeningSliceA6({ seed, stopAfterBeat: 'throw_kill', maxSimSeconds: 390 });
    console.log(JSON.stringify(raidThrowReadout(seed, result)));
  }
}
