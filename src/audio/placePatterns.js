// WHAT EVERY PLACE PLAYS. One character is one step: `.` rests, `x` is a hit, `X` a hard one, `|`
// is a bar line and is thrown away. A pitched track gives `notes`, one per hit, or `roots`, one
// per bar; `climb` then walks scale steps up from that root, hit by hit. Numbers are semitones
// above the place's own A. `len` is a length in steps; `legato` holds each note until the next.
// `/` is a hard one slid into from the note before. Each place has six parts: clock, room, bass,
// drums, harmony and lead. `turn` is the second eight bars some parts play instead, so a long round
// has somewhere to go. A track that `wants` a number waits for that many wrecks on the line.

import { MODES } from './scoreDirector.js';
import { PLACE_SCORES } from '../data/scoreSheet.js';

export const BAND_PARTS = Object.freeze(['clock', 'room', 'bass', 'drums', 'harmony', 'lead']);
export const SECTION_BARS = 8;
/** Which eight bars a round is in: the tune twice, the turn, the tune again. */
const FORM = [0, 0, 1, 0];

const watch = (steps, vel) => [{ voice: 'tick', vel, steps }];

export const PLACE_PATTERNS = {
  // Downstroke punk in a working hall. The half-step A to B-flat clanks like a press.
  helios_core: {
    clock: watch('X...x...X...x...|X...x...X.....x.|X...x...X...x...|X.....x.X...x.x.', 0.9),
    room: [
      { voice: 'hammer', vel: 1, steps: 'X...............|................|........x.......|................' },
      { voice: 'plate', vel: 0.5, octave: 3, len: 14, steps: '................|........X.......|................|........X...X...', notes: [7, 1, 0] },
    ],
    drums: [
      { voice: 'anvil', vel: 1.15, steps: 'X.......X.x.....|X.......X.....x.' },
      { voice: 'brake', vel: 1, wants: 4, steps: '....X.......X...|....X.......X..X|....X.......X...|....X.....x.X.x.' },
      { voice: 'girder', vel: 1.15, wants: 4, steps: '....X...........|............X...' },
      { voice: 'chain', vel: 0.8, wants: 7, steps: 'x.x.x.x.x.x.x.x.|x.x.x.x.x.x.X.x.' },
      { voice: 'rail_clack', vel: 0.7, wants: 7, steps: '...x..x....x..x.|...x..x..x...x..' },
    ],
    bass: [
      { voice: 'fuzz_bass', vel: 0.9, octave: 2, len: 1.5, steps: 'X.x.x.x.X.x.x.x.|X.x.x.x.X.x...x.|X.x.x.x.X.x.x.x.|/.x.x.x./.x.X.X.',
        notes: [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 8, 8, 7, 7, 5, 3, 1, 1] },
      { voice: 'dead_string', vel: 0.8, wants: 2, steps: '.......x.....x.x|...x.........x..|.......x...x...x|...x...x.....x.x' },
    ],
    // One short chord a bar, so the iron is heard. The sixth wreck is a struck plate as much as a
    // guitar, and the eighth hammers the bass's own tune out on it.
    harmony: [
      { voice: 'radio_guitar', vel: 0.85, octave: 2, len: 2, wants: 6, steps: 'X...............|X.............x.|X...............|X...........x.x.|X...............|X.............x.|X...............|X...X...X.......',
        roots: [0, 0, 1, 0, 8, 10, 1, 0] },
      { voice: 'plate', vel: 0.7, octave: 3, len: 3, wants: 6, steps: '......X.....X...|......X...X.....|......X.....X...|..X...X.........', notes: [0, 7, 0, 3, 1, 7, 0, 7] },
      { voice: 'plate', vel: 0.85, octave: 4, len: 3, wants: 8, steps: '............x...|............x...|..........x.x...|X...x...X...x.X.', notes: [0, 0, 1, 0, 8, 7, 5, 1, 0] },
    ],
    lead: [{ voice: 'plate', vel: 0.9, octave: 4, legato: true, steps: 'X...x.x.X.......|x.x.x.x.X.......|X...x.x.X.......|X.......x.x.x.x.|X...x.x.X.......|x.x.x.x.X.......|X.x.X.x.X.x.X.x.|X.......X.......',
      notes: [7, 8, 7, 0, 3, 1, 0, 1, 0, 7, 8, 10, 12, 13, 12, 10, 8, 7, 7, 8, 7, 0, 3, 1, 0, 1, 0, 12, 12, 10, 10, 8, 8, 7, 7, 1, 0] }],
    turn: {
      drums: [
        { voice: 'anvil', vel: 1, steps: 'X.....X.........|X..x......X.....' },
        { voice: 'brake', vel: 0.95, wants: 4, steps: '........X.......|........X.....x.' },
        { voice: 'girder', vel: 1, wants: 4, steps: '........X.......' },
        { voice: 'chain', vel: 0.8, wants: 7, steps: 'X...x...x...x...|X...x...x...X...' },
        { voice: 'rail_clack', vel: 0.7, wants: 7, steps: '..x...x...x.xx..' },
      ],
      bass: [{ voice: 'dead_string', vel: 0.8, wants: 2, steps: '...x....x.....x.|...x....x.....xx' }, { voice: 'fuzz_bass', vel: 0.95, octave: 2, len: 3, steps: 'X...../...x.x...|X...../...x.x...|X...../...x.x...|X...../...x.x...|X...../...x.x...|X...../...x.x...|x.x.x.x.x.x.x.x.|x.x.x.x.X.X.X.X.',
        notes: [5, 5, 3, 5, 5, 5, 7, 8, 3, 3, 1, 3, 3, 3, 5, 7, 8, 8, 7, 8, 10, 10, 8, 10, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 3, 3, 1, 1] }],
      harmony: [{ voice: 'radio_guitar', vel: 0.95, octave: 2, len: 3, steps: 'X.....X.........|X.....X...X.....|X.....X.........|X.....X...X.....|X.....X.........|X.....X.........|X...X...X...X...|X...X...X.X.X.X.',
        roots: [5, 5, 3, 3, 8, 10, 1, 1] }],
      lead: [{ voice: 'plate', vel: 0.95, octave: 4, legato: true, steps: 'X..X..X...X.....|........X.X.X...|X..X..X...X.....|X...............|X..X..X...X.....|X..X..X...X.....|X.x.X.x.X.x.X.x.|X.......X.X.X...',
        notes: [12, 10, 8, 7, 5, 3, 1, 10, 8, 7, 5, 3, 8, 8, 10, 12, 10, 10, 12, 13, 13, 12, 10, 8, 7, 5, 3, 1, 1, 0, 0, 0] }],
    },
  },
  // A slow swing in orbit. The saw bends between long notes the way a slung body bends round the well.
  lagrange_crucible: {
    clock: watch('X.....x.....|X.....x....x|X.....x.....|X..x........', 0.9),
    room: [
      { voice: 'orbit', vel: 1, steps: 'X...........|............' },
      { voice: 'cable_bass', vel: 0.4, octave: 3, len: 11, steps: '............|......X.....|............|...X.....X..', notes: [7, 10, 4] },
    ],
    drums: [
      { voice: 'anvil', vel: 1, steps: 'X.....x.....|X....xx.....' },
      { voice: 'girder', vel: 1, wants: 4, steps: '...X.....X..|...X.....X..|...X.....X..|...X..x..X.x' },
      { voice: 'brake', vel: 0.35, wants: 4, steps: '.........X..|...X........' },
      // Somebody up there cannot stand the waiting.
      { voice: 'rail_clack', vel: 0.8, wants: 7, steps: '..x.xx.x..xx|.xx..x.xx.x.|..x.xx.x..xx|xx.xx.xx.xxx' },
      { voice: 'chain', vel: 0.65, wants: 7, steps: 'x.xx.xx.xx.x|x.xx.xx.xX.x' },
    ],
    bass: [
      { voice: 'fuzz_bass', vel: 1, octave: 2, legato: true, steps: 'X..x..X..x..|X..x..X..x..|X..x..X..x..|X..x../..x.x',
        notes: [0, 4, 7, 9, 10, 9, 7, 4, 5, 9, 12, 9, 7, 5, 4, 2, 10] },
      { voice: 'dead_string', vel: 0.8, wants: 2, steps: '.....x..x..x|..x..x.....x|.....x.xx..x|..x..x..x.xx' },
    ],
    harmony: [
      { voice: 'lap_steel', vel: 0.75, octave: 3, legato: true, wants: 6, steps: 'X.....x.....|X.....x.....|X.....x.....|X.....x.....', notes: [7, 9, 5, 7, 9, 12, 7, 4] },
      { voice: 'radio_guitar', vel: 0.75, octave: 2, len: 5, wants: 6, steps: 'X..x........|X.....X.x...|X..x........|X.....X.x.x.', roots: [0, 10, 5, 0] },
    ],
    lead: [{ voice: 'saw_bow', vel: 0.9, octave: 3, legato: true, steps: 'X...........|X.....X.....|X...........|X.....X.....|X...........|X.....X.....|X...........|X...........',
      notes: [16, 14, 12, 9, 7, 10, 16, 19, 17, 14, 12] }],
    turn: {
      bass: [{ voice: 'fuzz_bass', vel: 0.9, octave: 2, legato: true, steps: 'X.....x..x..|X.....x..x..|X.....x..x..|X.....x..x..|X.....x..x..|X.....x..x..|X..x..x..x..|X..x..x..x..',
        notes: [7, 14, 12, 5, 12, 9, 10, 17, 14, 0, 7, 4, 7, 14, 12, 5, 12, 9, 10, 9, 7, 5, 4, 5, 7, 9] }],
      harmony: [
        { voice: 'radio_guitar', vel: 0.75, octave: 2, len: 8, wants: 6, steps: 'X........x..|X........x..|X........x..|X........x..', roots: [7, 5, 10, 0] },
        { voice: 'lap_steel', vel: 0.75, octave: 3, legato: true, wants: 6, steps: 'X...........|X.....x.....|X...........|X.....x.....', notes: [14, 12, 9, 14, 7, 4] },
      ],
      lead: [{ voice: 'saw_bow', vel: 0.95, octave: 3, legato: true, steps: 'X...........|X...........|X.....X.....|X...........|X...........|X.....X.....|X...........|X...........',
        notes: [19, 17, 14, 10, 16, 14, 12, 9, 10, 7] }],
    },
  },
  // A broken skating-rink waltz, the raised fourth hanging in the cold.
  cryo_drift: {
    clock: watch('X.......x...|X...x...x...|X.......x...|X.....x.x...', 0.9),
    room: [
      { voice: 'breath', vel: 1, steps: 'X...........|............|............|............|....x.......|............|............|............' },
      { voice: 'glass', vel: 0.55, octave: 3, legato: true, steps: '............|............|X.......x...|X...........|............|............|X.......x...|X...........', notes: [18, 16, 11, 18, 14, 11] },
    ],
    drums: [
      { voice: 'anvil', vel: 0.9, steps: 'X...........|X.........x.' },
      { voice: 'brush', vel: 0.9, wants: 4, steps: '....X...x...|....X...X...' },
      { voice: 'brake', vel: 0.4, wants: 4, steps: '....X.......|........X...' },
      { voice: 'chain', vel: 0.6, wants: 7, steps: '..x...x...x.|..x...x...X.' },
      { voice: 'rail_clack', vel: 0.55, wants: 7, steps: '......x..x..|...x......x.' },
    ],
    bass: [
      // A cable plucked once a bar, and a glass that answers it. The fuzz is one long scrape under both.
      { voice: 'cable_bass', vel: 1.2, octave: 2, legato: true, steps: 'X...........|X...........|X...........|X...........|X...........|X...........|X...........|X.......x...', notes: [0, 0, -1, -1, -3, -3, 2, 6, 2] },
      { voice: 'glass', vel: 1, octave: 4, len: 8, steps: '........x...|............', notes: [7] },
      { voice: 'fuzz_bass', vel: 0.6, octave: 2, len: 9, wants: 5, steps: 'X...........|............|X...........|............|X...........|............|X...........|............', notes: [0, -1, -3, 2] },
      { voice: 'dead_string', vel: 0.75, wants: 2, steps: '....x.x.....|....x.....x.|......x...x.|....x.x...xx' },
    ],
    harmony: [{ voice: 'radio_clean', vel: 0.7, octave: 3, len: 3, wants: 6, steps: '....x...x...|....x...x...|....x...x...|....x...x.x.|....x...x...|....x...x...|....x...x...|....X...X.X.',
      roots: [0, 0, -1, -1, -3, -3, 2, 6] },
    { voice: 'radio_guitar', vel: 0.7, octave: 2, len: 7, wants: 8, steps: 'X...........|............|X...........|............|X...........|............|X...........|X...........', roots: [0, 0, -1, -1, -3, -3, 2, 6] }, { voice: 'music_box', vel: 0.75, wants: 8, octave: 5, len: 6, climb: [0, 2, 4, 6, 4], steps: '..x.x.x.x.x.|..x.x.x.x.x.|..x.x.x.x.x.|..x.x.x.x.x.|..x.x.x.x.x.|..x.x.x.x.x.|..x.x.x.x.x.|..x.x.x.x.x.',
      roots: [0, 0, -1, -1, -3, -3, 2, 6] }],
    lead: [{ voice: 'glass', vel: 1.1, octave: 3, legato: true, steps: 'X...x...x...|X...........|X.......x...|X...........|X...x...x...|X...........|X.......x...|X...........|X...x...x...|X...........|X.......x...|X...........|X...x...x...|X...........|X.......x...|X...........',
      notes: [12, 14, 16, 19, 18, 16, 11, 12, 14, 16, 21, 18, 14, 11, 12, 14, 16, 19, 18, 16, 11, 12, 16, 19, 21, 23, 18, 14] }],
    turn: {
      drums: [
        { voice: 'anvil', vel: 0.95, steps: 'X.....x.....|....X...x...' },
        { voice: 'brush', vel: 0.9, wants: 4, steps: '....x...x...|X.......x...' },
        { voice: 'brake', vel: 0.6, wants: 4, steps: '....X.......|X...........' },
        { voice: 'chain', vel: 0.6, wants: 7, steps: 'x.x.x.x.x.x.|x.x.x.x.x.X.' },
      ],
      bass: [{ voice: 'dead_string', vel: 0.75, wants: 2, steps: '...x....x.x.|.x....x...x.' }, { voice: 'cable_bass', vel: 1.2, octave: 2, legato: true, steps: 'X.....x.....|....X...x...|X.....x.....|....X...x...|X.....x.....|....X...x...|X.....x.....|X...x...x...',
        notes: [7, 14, 11, 7, -3, 4, 9, 4, 2, 9, 6, 2, 7, 14, -1, 2, 6] }],
      harmony: [{ voice: 'radio_clean', vel: 0.7, octave: 3, len: 4, wants: 6, steps: 'X.....X.....|....X...x...', roots: [-5, -3] }, { voice: 'music_box', vel: 0.7, wants: 6, octave: 4, len: 6, climb: [0, 4, 2, 6, 4, 2], steps: 'x.x.x.x.x.x.|x.x.x.x.x.x.|x.x.x.x.x.x.|x.x.x.x.x.x.|x.x.x.x.x.x.|x.x.x.x.x.x.|x.x.x.x.x.x.|x.x.x.x.x.x.',
        roots: [-5, -5, -3, -3, 2, 2, -5, -1] }],
      lead: [{ voice: 'glass', vel: 0.9, octave: 4, legato: true, steps: 'X.......x...|X...........|X.......x...|X...........|X.......x...|X...........|X.......x...|X...........',
        notes: [14, 11, 9, 16, 12, 9, 18, 14, 21, 19, 16, 11] }],
    },
  },
  // A dock radio at shift change.
  sector_helios_prime: {
    clock: watch('X...x...x...x...', 0.7),
    drums: [
      { voice: 'anvil', vel: 0.85, steps: 'X.......X.......|X.......X...x...' },
      { voice: 'brake', vel: 0.75, steps: '....X.......X...|....X.......X...' },
      { voice: 'chain', vel: 0.6, steps: 'x.x.x.x.x.x.x.x.|x.x.x.x.x.x.x.x.' },
    ],
    bass: [{ voice: 'fuzz_bass', vel: 0.75, octave: 2, len: 3, steps: 'X...x...x...x...|X...x...x...x...|X...x...x...x...|X...x...x...x...',
      notes: [0, 0, 10, 10, 7, 7, 5, 5, 3, 3, 5, 5, 7, 7, 9, 10] }],
    harmony: [{ voice: 'radio_clean', vel: 0.8, octave: 3, len: 2, steps: '..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.',
      roots: [0, 0, 5, 5, 10, 10, 7, 7] }],
    lead: [{ voice: 'clean_string', vel: 0.8, octave: 4, legato: true, steps: 'X...x...x.x.X...|X...............|X...x...x.x.X...|X.......x.......|X...x...x.x.X...|X.......x.......|x.x.x.x.X.......|X...............',
      notes: [7, 9, 10, 9, 7, 0, 3, 5, 7, 5, 3, 2, 0, 7, 9, 10, 9, 7, 12, 10, 9, 7, 5, 3, 2, 0] }],
  },
  // A miners' dirge.
  sector_ceres_belt: {
    clock: watch('X...x...x...x...', 0.6),
    drums: [
      { voice: 'anvil', vel: 1, steps: 'X.........X.....' },
      { voice: 'brake', vel: 0.9, steps: '........X.......' },
      { voice: 'chain', vel: 0.6, steps: 'x...x...x...x...' },
    ],
    bass: [{ voice: 'fuzz_bass', vel: 1, octave: 2, legato: true, steps: 'X.......X...x...|X...........x.x.', notes: [0, 0, -2, 0, 3, 2] }],
    harmony: [{ voice: 'radio_guitar', vel: 0.75, octave: 3, len: 14, steps: 'X...............|X...............|X...............|X...............', roots: [0, 8, 3, 10] }],
    lead: [{ voice: 'harmonica_horn', vel: 0.85, octave: 4, legato: true, steps: 'X.......X.......|X...............|X.......X.......|X...............|X.......X.......|X.......x.x.x...|X.......X.......|X...............',
      notes: [7, 8, 7, 3, 5, 0, 7, 10, 12, 10, 8, 7, 8, 7, 0] }],
  },
  // A freight train: boom on the anvil, clack on the rail joint.
  sector_tethys_junction: {
    clock: watch('X...x...x...x...', 0.6),
    drums: [
      { voice: 'anvil', vel: 0.9, steps: 'X.......X.......|X.......X.......' },
      { voice: 'rail_clack', vel: 0.85, steps: '....X.......X...|....X.......X..X' },
      { voice: 'chain', vel: 0.6, steps: 'x.x.x.x.x.x.x.x.|x.x.x.x.x.x.x.x.' },
    ],
    bass: [{ voice: 'fuzz_bass', vel: 0.8, octave: 1, len: 3, steps: 'X...x...X...x...|X...x...X...x...|X...x...X...x...|X...x...X...x...',
      notes: [0, 7, 0, 7, 5, 12, 5, 12, 7, 14, 7, 14, 0, 7, 10, 7] }],
    harmony: [{ voice: 'radio_clean', vel: 0.8, octave: 3, len: 2, steps: '..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.',
      roots: [0, 0, 5, 5, 7, 7, 10, 0] }],
    lead: [{ voice: 'lap_steel', vel: 0.8, octave: 3, legato: true, steps: 'X.......x...x...|X...............|X.......x...x...|X...............|X.......x...x...|X.......x.......|x...x...x...x...|X...............',
      notes: [4, 7, 9, 7, 10, 9, 7, 4, 4, 7, 12, 10, 9, 7, 5, 4, 2, 0] }],
  },
};

/** Walk `by` scale steps up from a note of the mode, both in semitones. */
export function scaleStep(mode, from, by) {
  const scale = MODES[mode];
  const octave = Math.floor(from / 12);
  const at = scale.indexOf(from - octave * 12);
  const step = (at < 0 ? 0 : at) + by;
  return scale[((step % 7) + 7) % 7] + (octave + Math.floor(step / 7)) * 12;
}

/** The same tune in another mode: each note keeps its place in the scale. */
function remode(semis, from, to) {
  if (from === to) return semis;
  const octave = Math.floor(semis / 12);
  const at = MODES[from].indexOf(semis - octave * 12);
  return at < 0 ? semis : MODES[to][at] + octave * 12;
}

const voiceLeans = (voice) => voice !== 'fuzz_bass' && voice !== 'cable_bass';

/** One track as a list with a place for every step: null, or the hit that lands there. */
function compileTrack(track, stepsPerBar, home, mode) {
  const steps = track.steps.replaceAll('|', '');
  const hits = [];
  let barHit = 0;
  for (let at = 0; at < steps.length; at += 1) {
    if (at % stepsPerBar === 0) barHit = 0;
    if (steps[at] === '.') continue;
    const hard = steps[at] !== 'x';
    const root = track.roots?.[Math.floor(at / stepsPerBar)];
    let semis = track.notes ? track.notes[hits.length] : root ?? 0;
    if (track.climb) semis = scaleStep(home, root, track.climb[barHit % track.climb.length]);
    semis = remode(semis, home, mode);
    let voice = track.voice;
    if (voice === 'chain' && hard) voice = 'chain_open';
    if (voice === 'tick' && hits.length % 2) voice = 'tock';
    if (voice === 'radio_guitar' && !hard && track.len <= 2) voice = 'radio_guitar_mute';
    hits.push({ at, voice, semis, octave: track.octave ?? 4, vel: track.vel * (hard ? 1 : 0.7), len: track.len ?? 0, from: null, slid: steps[at] === '/' });
    barHit += 1;
  }
  hits.forEach((hit, i) => {
    const next = hits[(i + 1) % hits.length].at + (i + 1 === hits.length ? steps.length : 0);
    if (track.legato) {
      hit.len = next - hit.at;
      // A bow or a slide leans from note to note. A bass that did it all night sounded like a trombone.
      if (voiceLeans(hit.voice)) hit.from = hits[(i + hits.length - 1) % hits.length].semis;
    }
    // A slide has to travel: the same note again is come at from a fourth below.
    if (hit.slid) {
      const last = hits[(i + hits.length - 1) % hits.length].semis;
      hit.from = last === hit.semis ? hit.semis - 5 : last;
    }
  });
  const byStep = new Array(steps.length).fill(null);
  for (const hit of hits) byStep[hit.at] = Object.freeze(hit);
  byStep.wants = track.wants || 0;
  return byStep;
}

const compiled = new Map();

/**
 * A place's parts, ready to play: `parts[name][0]` is the tune's tracks and `[1]` the turn's.
 * A sector with no tune of its own plays another place's in its own `mode`.
 */
export function placeParts(id, mode = PLACE_SCORES[id].mode) {
  const key = `${id}:${mode}`;
  if (compiled.has(key)) return compiled.get(key);
  const source = PLACE_PATTERNS[id];
  const { stepsPerBar, mode: home } = PLACE_SCORES[id];
  const compile = (tracks) => tracks.map((track) => compileTrack(track, stepsPerBar, home, mode));
  const parts = {};
  for (const name of BAND_PARTS) {
    const tune = compile(source[name] || []);
    parts[name] = [tune, source.turn?.[name] ? compile(source.turn[name]) : tune];
  }
  compiled.set(key, parts);
  return parts;
}

/** The tracks a part plays in a bar. `take` starts each round somewhere else in the form. */
export function tracksAt(parts, name, bar, take = 0) {
  return parts[name][FORM[(Math.floor(bar / SECTION_BARS) + take) % FORM.length]];
}
