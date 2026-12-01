// CX-080 — the panels the convergence scoreboard measures, and what each number is allowed to mean.
//
// A profile is a *fixed* set of bot sessions. Two runs of the same profile are comparable frame
// for frame and number for number, which is what the merge rule needs. `full` is the panel
// design/program/codex/CX-080 names; `daily` is the bounded panel the owner's laptop can finish
// while the machine is shared; `quick` is the hourly loop's smoke panel.
//
// The Adventure first hour is a route, not a fighting style: it is measured once per seed with the
// ordinary Gunner, because repeating the same route twelve times measures onboarding repetition,
// not the route. That departure is written into every score's panel note so no one mistakes it for
// the plan's full twelve-session Adventure panel.

import { PERSONAS } from '../../src/testing/bots/personas.js';

export const ALL_PERSONAS = Object.freeze(Object.keys(PERSONAS));

export const PROFILES = Object.freeze({
  quick: Object.freeze({
    id: 'quick',
    personas: Object.freeze(['gunner', 'rigger']),
    seeds: Object.freeze([73311]),
    swarmRounds: Object.freeze([1, 3]),
    adventureSessions: Object.freeze([]),
    jobs: 2,
    note: 'Hourly smoke panel: 2 personas x 1 seed, Swarm 1-3. Swarm-only by design; the Adventure '
      + 'first hour runs in the daily and full panels so the hourly loop stays cheap.',
  }),
  daily: Object.freeze({
    id: 'daily',
    personas: Object.freeze([...ALL_PERSONAS]),
    seeds: Object.freeze([73311]),
    swarmRounds: Object.freeze([1, 5]),
    adventureSessions: Object.freeze([
      { persona: 'gunner', seed: 73311 },
      { persona: 'rigger', seed: 73311 },
    ]),
    jobs: 6,
    note: 'Bounded daily panel: 6 personas x 1 seed, Swarm 1-5, two Adventure first hours.',
  }),
  full: Object.freeze({
    id: 'full',
    personas: Object.freeze([...ALL_PERSONAS]),
    seeds: Object.freeze([73311, 73312]),
    swarmRounds: Object.freeze([1, 10]),
    adventureSessions: Object.freeze([
      { persona: 'gunner', seed: 73311 },
      { persona: 'gunner', seed: 73312 },
    ]),
    jobs: 8,
    note: 'The CX-080 panel: 6 personas x 2 seeds, Swarm 1-10, the Adventure first hour once per seed '
      + '(one route per seed, not one per persona: the route does not change with fighting style).',
  }),
});

export function resolveProfile(name) {
  const key = String(name || 'daily').trim();
  const profile = PROFILES[key];
  if (!profile) throw new Error(`unknown profile "${key}"; use ${Object.keys(PROFILES).join(', ')}`);
  return profile;
}

export function swarmSessions(profile) {
  const [first, last] = profile.swarmRounds;
  const out = [];
  for (const persona of profile.personas) {
    for (const seed of profile.seeds) out.push({ mode: 'swarm', persona, seed, rounds: [first, last] });
  }
  return out;
}

export function adventureSessions(profile) {
  return profile.adventureSessions.map((row) => ({ mode: 'adventure', route: 'first-hour', ...row }));
}

export function panelSessions(profile) {
  return [...swarmSessions(profile), ...adventureSessions(profile)];
}

// Plow is the Juggernaut's power in CX-007's pilot; Pull, Shove, Pin and Bomb are open to every
// persona, and the Line and guns are always available. A panel without the Juggernaut therefore
// cannot reach 7 verbs, and the scoreboard must say "6 of 6", not "6 of 7".
export function verbCeiling(profile) {
  return 6 + (profile.personas.includes('juggernaut') ? 1 : 0);
}
