// Read-only recognition for the circuit board, including visits from adventure flight.
import { el } from './kit/index.js';
import { RACING_CIRCUITS } from '../data/raceLevels.js';
import { CUP_HEATS, RACING_DIFFICULTIES, RACING_RIVALS, readRacingCareer,
  racingRecognitionStatus } from '../systems/racingCareer.js';
import { pluralWord } from './numberFormat.js';


/** One-line takedown receipt for toasts and the recognition board; null for foreign payloads. */
export function racingTakedownText(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const name = typeof payload.name === 'string' && payload.name
    ? payload.name
    : (typeof payload.rivalId === 'string' ? payload.rivalId : null);
  const lost = Number(payload.lostS);
  const place = typeof payload.setPieceName === 'string' && payload.setPieceName
    ? payload.setPieceName
    : (typeof payload.shutter === 'string' && payload.shutter ? payload.shutter : null);
  if (!name || !place) return null;
  // The set-piece-impact receipts carry no authored lostS — the cost is the physical rejoin —
  // so they voice the crash without fabricating a figure (they used to render 'lost NaNs').
  if (!Number.isFinite(lost)) return `Takedown · ${name} into the ${place}.`;
  return `Takedown · ${name} lost ${lost.toFixed(2)}s in the ${place}.`;
}

// The page runs the race board, so it keeps its own takedown ledger: the worker's array never
// crosses the lane. Writers are page listeners of the bridged race:takedown event (racingHud);
// the cap matches the worker's (oldest dropped) so a long session reads the same on both sides.
const RACING_TAKEDOWN_LEDGER_CAP = 24;
const takedownLedger = [];

/** Store one bridged takedown receipt for the circuit board; foreign payloads are refused. */
export function recordRacingTakedown(payload) {
  if (!racingTakedownText(payload)) return;
  if (takedownLedger.length >= RACING_TAKEDOWN_LEDGER_CAP) takedownLedger.shift();
  takedownLedger.push({ ...payload });
}

/** Forget the page ledger (fresh page / test isolation). The worker exports the same hook. */
export function clearRacingTakedownLedger() {
  takedownLedger.length = 0;
}

export function renderRacingRecognition(storage) {
  const career = readRacingCareer(storage), section = el('section', 'race-board-result dp-glass');
  section.setAttribute('aria-label', 'Local circuit recognition');
  section.append(el('h2', 'k-t-sub', 'Circuit recognition'),
    el('p', 'k-sentence', 'Your meetings and cup honors on this device.'));
  const status = racingRecognitionStatus(storage);
  if (status !== 'ready') {
    const message = el('p', 'k-sentence', status === 'not_stored'
      ? 'The latest result was not stored. Earlier local recognition is shown below.'
      : 'Local storage is unavailable. Results are not stored on this device.');
    message.setAttribute('role', 'status'); section.appendChild(message);
  }
  for (const rival of RACING_RIVALS) {
    const row = career.rivals?.[rival.id];
    let note = 'Not yet met on the grid.';
    if (row) {
      const course = RACING_CIRCUITS.find(level => level.id === row.lastLevelId)?.name;
      const difficulty = RACING_DIFFICULTIES.find(level => level.id === row.lastDifficulty)?.name;
      const last = row.lastOutcome === 'retired' ? 'Rival retired'
        : Number.isFinite(row.lastGapS) ? `${Math.abs(row.lastGapS).toFixed(2)}s ${row.lastOutcome}`
          : `You finished ${row.lastOutcome}`;
      note = `${row.meetings} ${pluralWord(row.meetings, 'meeting', 'meetings')} · ${row.wins} ${pluralWord(row.wins, 'win', 'wins')}. Last: ${last} at ${course} (${difficulty}).`;
    }
    section.appendChild(el('p', 'k-sentence', `${rival.name} · ${rival.style} — ${note}`));
  }
  const honors = RACING_DIFFICULTIES.filter(level => career.cups[level.id]);
  if (!honors.length) section.appendChild(el('p', 'k-sentence', 'Cup honors: finish all three heats to earn recognition across the host courses.'));
  else {
    section.appendChild(el('p', 'k-sentence', `Cup host courses: ${CUP_HEATS.map(heat => heat.name).join(' · ')}.`));
    for (const difficulty of honors) {
      const row = career.cups[difficulty.id];
      section.appendChild(el('p', 'k-sentence', `${row.medal} · ${difficulty.name} cup · best ${row.points}/18 · ${row.finishes} completed.`));
    }
  }
  for (const row of takedownLedger) {
    const line = racingTakedownText(row);
    if (line) section.appendChild(el('p', 'k-sentence', line));
  }
  return section;
}
