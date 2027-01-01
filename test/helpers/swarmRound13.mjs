// Lights Out. Shoot the nearest ship, or switch to the first visible Ghost
// before the fifteen-second cutoff. A later Ghost cannot replace a missed kill.
import { pathToFileURL } from 'node:url';
import { swarmCourseFor } from '../../src/data/swarmCourse.js';
import { compareHaul } from './swarmHaulPilot.mjs';
import { flyOpeningTarget, openingResult, watchOpeningKills } from './swarmRound11.mjs';

const ghost = {
  wave: 13, play: 'ghost', focus: 'quiet_ghost', deadline: 15, count: 1, target: kind => kind === 'quiet_ghost',
  rule: swarmCourseFor(13, 'helios_core').flourish, credits: 65,
  miss: 'first Ghost not claimed by 15 seconds', wrongPay: 'paid without an early first Ghost',
  describe(row) {
    const [first] = row.opening;
    return first ? 'first Ghost ' + first.cls + ' at ' + first.t.toFixed(3) + 's' : 'no Ghost fell';
  },
};

export function watchGhostReceipts(h) {
  const watch = watchOpeningKills(h, ghost);
  // In flight the checkpoint joins after the initial dim request. Report
  // only the lighting requests actually seen by this observer.
  watch.row.lights = [];
  h.bus.on('swarm:arenaLights', e => {
    if (e.wave === ghost.wave) watch.row.lights.push({ level: e.level, fadeS: e.fadeS, reason: e.reason });
  });
  return watch;
}

export const ghostResult = row => openingResult(row, ghost);
export const roundThirteen = (play = ghost.play) => flyOpeningTarget(play, ghost, watchGhostReceipts);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await compareHaul(roundThirteen, ghost.play);
}
