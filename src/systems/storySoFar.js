// The dock ledger and the telemetry ring tell the same story from different
// receipt shapes. The title screen only needs the receipts, never the ledger's
// catalogue of ships, encounters, wrecks or deeds.
const STORY_SO_FAR_DOING = Object.freeze({
  work: 'ordinary work',
  travel: 'travel',
  curiosity: 'looking around',
  opportunity: 'chasing an opening',
  tension: 'holding tension',
  violence: 'fighting',
  aftermath: 'the aftermath',
  quiet: 'quiet work',
});

export function storyPhaseName(value) {
  return typeof value === 'string' && Object.hasOwn(STORY_SO_FAR_DOING, value) ? value : '';
}

function text(value, fallback = 'unfiled') {
  const out = String(value == null ? fallback : value).replace(/\s+/g, ' ').trim();
  return out || fallback;
}

export { text as ledgerText };

export function formatStorySoFarProse(doing, then, so) {
  return `I was doing ${text(doing, 'ordinary work')}, then ${text(then, 'nothing turned')}, so I ${text(so, 'kept the book')}.`;
}

// Select the same first citation as sorting by time, cause and beat. Keep
// the first exact tie and allocate only when a better receipt is found.
function earlierTurn(turn, cause, beat, time) {
  cause = text(cause, '');
  beat = text(beat, '');
  if (!cause || !beat) return turn;
  const value = Number(time);
  const at = Number.isFinite(value) ? Math.max(0, value) : 0;
  if (turn && (at - turn.at || cause.localeCompare(turn.cause) || beat.localeCompare(turn.beat)) >= 0) return turn;
  return { cause, beat, at };
}

function firstCitation(rows, fromSeed) {
  let turn = null;
  if (Array.isArray(rows)) for (const row of rows) {
    if (!row) continue;
    const time = fromSeed ? row.arrivedAt ?? row.seededAt ?? row.at : row.at;
    turn = earlierTurn(turn, row.cause, row.beat, time);
  }
  return turn;
}

function tellStory(phase, turn) {
  const doing = STORY_SO_FAR_DOING[phase] || STORY_SO_FAR_DOING.work;
  const then = turn ? `a ${turn.beat} arrived` : 'nothing turned';
  const so = turn ? `carry the ${turn.beat} because of the ${turn.cause}` : 'kept the book';
  return {
    doing,
    then,
    so,
    prose: formatStorySoFarProse(doing, then, so),
    phase: phase || 'work',
    cause: turn ? turn.cause : '',
    beat: turn ? turn.beat : '',
  };
}

export function projectStorySoFar(input) {
  const turn = firstCitation(input?.entries, false) ?? firstCitation(input?.escalations, true);
  return tellStory(storyPhaseName(input?.phase), turn);
}

const ORDINARY_PHASES = new Set(['work', 'travel', 'quiet']);

// Rhythm records describe the most recent ordinary work. A debit or an
// escalation can provide the first cited turn, including when logs wrap.
export function renderStorySoFarFromRing(events) {
  let phase = '', ordinary = '', turn = null;
  if (Array.isArray(events)) for (const event of events) {
    if (!event || typeof event !== 'object' || !event.data || typeof event.data !== 'object') continue;
    const { type, data } = event;
    if (type === 'rhythm:phase' && typeof data.phase === 'string') {
      phase = data.phase;
      if (ORDINARY_PHASES.has(phase)) ordinary = phase;
    } else if (type === 'economy:sinkCharged' || type === 'escalation:seeded' || type === 'escalation:arrived') {
      const beat = type === 'economy:sinkCharged' ? data.kind : data.beat;
      if (data.cause && beat) turn = earlierTurn(turn, data.cause, beat, Number.isFinite(data.simTime) ? data.simTime : 0);
    }
  }
  return tellStory(storyPhaseName(ordinary || phase), turn);
}
