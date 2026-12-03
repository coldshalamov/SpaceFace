// CX-080 — what the scoreboard holds, in one place, so the scorer, the merge rule and the daily
// report cannot disagree about a metric's direction or its owner.
//
// `available: false` metrics are not zeros. They are measurements whose tool does not exist yet;
// the scoreboard writes them into `unavailable` with the owning plan and the exact tool that will
// produce them. Turning an unbuilt measurement into 0 would silently pass a merge that broke it.

export const METRICS = Object.freeze([
  {
    id: 'tenSecondTestPercent',
    label: 'Ten-second test',
    unit: '%',
    direction: 'higher',
    source: 'bots',
    available: true,
    why: 'In any ten seconds of play something is thrown or knocked and something reacts (bar §8.2).',
  },
  {
    id: 'roomKillShare',
    label: 'Room-kill share',
    unit: 'share',
    direction: 'higher',
    source: 'bots',
    available: true,
    why: 'Kills caused by the room (collision, impact, Line, rock, hazard) as a share of room + gun kills.',
  },
  {
    id: 'verbCoverage',
    label: 'Verbs used',
    unit: 'of 7',
    direction: 'higher',
    source: 'bots',
    available: true,
    why: 'Pull, Shove, Pin, Bomb, Plow, the Line and guns each happened at least once across the panel.',
  },
  {
    id: 'throwHitWithin2s',
    label: 'Throws that land',
    unit: '%',
    direction: 'higher',
    source: 'bots',
    available: true,
    why: 'Of releases with a payload speed of 25 WU/s or more, the share whose payload strikes a '
      + 'hostile within 2 s at solid or crushing tier (CX-010).',
  },
  {
    id: 'firstThrowS',
    label: 'First throw hit',
    unit: 's',
    direction: 'lower',
    source: 'bots',
    available: true,
    why: 'Seconds from first control to the first solid-or-crushing hostile hit by a thrown payload (CX-010).',
  },
  {
    id: 'releaseGradeMix',
    label: 'Release grade',
    unit: '%',
    direction: 'higher',
    source: 'bots',
    available: true,
    why: 'The value is the share of deliberate releases graded clean or razor; detail carries the '
      + 'full razor/clean/good/messy mix (CX-010).',
  },
  {
    id: 'hummingbird',
    label: 'Hummingbird share',
    unit: '%',
    direction: 'higher',
    source: 'bots',
    available: true,
    why: 'Share of latched time in which the player, not the payload, is the body that orbits '
      + '(lineRelation ANCHOR). CX-010.',
  },
  {
    id: 'deadEnds',
    label: 'Dead ends',
    unit: 'count',
    direction: 'lower',
    source: 'bots',
    available: true,
    why: 'A hostile unreachable for 20 s, or a pilot motionless with hostiles present (CX-030).',
  },
  {
    id: 'sessionsCompleted',
    label: 'Bot sessions completed',
    unit: 'count',
    direction: 'higher',
    source: 'bots',
    available: true,
    why: 'A crashed or timed-out session removes evidence; that is itself a regression.',
  },
  {
    id: 'frameP95Ms',
    label: 'Frame p95',
    unit: 'ms',
    direction: 'lower',
    source: 'perf',
    available: true,
    why: 'Presentation frame time p95 from the latest recorded smooth run (bar §8.5).',
  },
  {
    id: 'frameP99Ms',
    label: 'Frame p99',
    unit: 'ms',
    direction: 'lower',
    source: 'perf',
    available: true,
    why: 'Presentation frame time p99 from the latest recorded smooth run.',
  },
  {
    id: 'loadSeconds',
    label: 'Load time',
    unit: 's',
    direction: 'lower',
    source: 'perf',
    available: true,
    why: 'Seconds to a live frame on the same recorded run (bar §8.5: 10 s to title).',
  },
  {
    id: 'gateStepsPassed',
    label: 'Gate steps passed',
    unit: 'steps',
    direction: 'higher',
    source: 'gate',
    available: true,
    why: 'The sim golden, source syntax and import lint must pass; a fourth step runs when CX-006 lands.',
  },
  {
    id: 'densityTestPercent',
    label: 'Density test',
    unit: '%',
    direction: 'higher',
    source: 'density',
    available: false,
    owner: 'CX-015',
    tool: 'scripts/density-test.mjs',
    why: 'Share of 30 fifty-body frames where the player hull clears 3:1 contrast and every landing attack has an on-body tell.',
  },
  {
    id: 'placeholderDraws',
    label: 'Placeholders drawn',
    unit: 'count',
    direction: 'lower',
    source: 'placeholders',
    available: false,
    owner: 'CX-053',
    tool: 'the CX-053 live scene census (not built)',
    why: 'Fallback, placeholder and resolving markers drawn on the show route and in the first hour.',
  },
  {
    id: 'presentedHidden',
    label: 'Presented-hidden episodes',
    unit: 'count',
    direction: 'lower',
    source: 'residency',
    available: false,
    owner: 'CX-004',
    tool: 'npm run player-truth -- --presented-hold=report',
    why: 'A body already on screen hidden again because a child became unready.',
  },
  {
    id: 'wrongModeLines',
    label: 'Wrong-mode lines',
    unit: 'count',
    direction: 'lower',
    source: 'barks',
    available: false,
    owner: 'CX-061',
    tool: 'the CX-061 mode tag on every bark line (not built)',
    why: 'Adventure radio or barks played in Swarm (or the reverse), and duplicate speakers.',
  },
]);

export const METRIC_BY_ID = Object.freeze(Object.fromEntries(METRICS.map((m) => [m.id, m])));

export function scoredMetrics() {
  return METRICS.filter((m) => m.available);
}

export function unavailableMetrics() {
  return METRICS.filter((m) => !m.available);
}

// The world-clock probe's route names, mapped to the scoreboard's two load readings.
export function betterOf(direction, a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return direction === 'higher' ? (a > b ? 'a' : a < b ? 'b' : 'tie') : (a < b ? 'a' : a > b ? 'b' : 'tie');
}
