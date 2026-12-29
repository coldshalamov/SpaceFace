// Recorded parts play alongside the band. Only list edited, loop-checked, cleared assets here.
// Places without a recording use the worker-rendered orbit parts. See docs/DYNAMIC_SCORE.md.
import { PLACE_SCORES } from '../data/scoreSheet.js';
import { foldTonic, resolveScoreIdentity, SECTOR_SCORE_IDENTITY } from './scoreDirector.js';

export const SCORE_PACKS = Object.freeze({});
export const ORBIT_RATE = 24000;
export const ORBIT_BARS = 8;
export const ORBIT_TRIMS = Object.freeze({ bed: 0.92, motion: 0.78, danger: 0.83, lift: 0.65 });
export const STEM_ROLES = Object.freeze(['bed', 'motion', 'danger', 'lift']);
export const MAX_PACK_BYTES = 48 * 1024 * 1024;
const ROAD = 'sector_helios_prime';

// The remote sectors borrow a pattern, never a recording. Use this same grid at export and playback.
function sheet(id) {
  const local = Object.hasOwn(PLACE_SCORES, id);
  const pattern = local ? id : ROAD;
  const source = PLACE_SCORES[pattern];
  const identity = resolveScoreIdentity(id);
  return Object.freeze({
    id, pattern, mode: local ? source.mode : identity.mode,
    key: local ? source.tonic : foldTonic(identity.tonic),
    bpm: local ? source.bpm : source.bpm + 2 * identity.tempo,
    beatsPerBar: source.beatsPerBar, stepsPerBar: source.stepsPerBar, swing: source.swing,
  });
}
const sheets = new Map(Object.keys({ ...PLACE_SCORES, ...SECTOR_SCORE_IDENTITY }).map(id => [id, sheet(id)]));
const voidSheet = sheet(null);
export const scoreSheetFor = id => sheets.get(id) || (id ? sheet(id) : voidSheet);

export function checkScorePack(id, pack, sampleRate = 48000) {
  const grid = sheets.get(id);
  if (!grid || !pack || ![4, 8, 16, 32].includes(pack.bars)) throw new Error('Unknown score or invalid bar count');
  for (const field of ['bpm', 'key', 'mode', 'beatsPerBar', 'stepsPerBar', 'swing']) {
    if (pack[field] !== grid[field]) throw new Error(`${id} needs ${field} = ${grid[field]}`);
  }
  const rows = Object.entries(pack.layers || {});
  if (!pack.layers?.bed) throw new Error('A score pack needs a bed');
  const files = new Set();
  for (const [role, row] of rows) {
    if (!STEM_ROLES.includes(role) || !/^assets\/audio\/music\/[\w/-]+\.wav$/.test(row?.file)
        || files.has(row.file) || !Number.isFinite(row.gain) || row.gain <= 0 || row.gain > 1) {
      throw new Error(`Invalid or duplicate ${id} recording for ${role}`);
    }
    files.add(row.file);
  }
  const seconds = pack.bars * grid.beatsPerBar * 60 / grid.bpm;
  // Stereo float PCM at the device's actual rate. Never decode the whole catalogue.
  if (Math.ceil(seconds * sampleRate) * 8 * rows.length > MAX_PACK_BYTES) throw new Error('Score pack exceeds PCM budget');
  return { rows, seconds };
}

// The band already made the editorial decisions (including forced rests in a Swarm course).
// These values are proportions of the authored trims. A quiet bar must remain quiet.
export function scoreLevels(f, parts, out = {}) {
  out.bed = out.motion = out.danger = out.lift = 0;
  switch (f.mode) {
    case 'silent': case 'over': case 'door': case 'title': return out;
    case 'breath': out.bed = 0.22; return out;
    case 'dock': out.bed = 0.34; return out;
    case 'aftermath': out.bed = 0.62; return out;
    case 'travel':
      out.bed = parts.harmony ? 0.72 : 0;
      out.motion = parts.lead ? 0.24 : 0;
      return out;
    case 'arrival': case 'departure': case 'discovery': case 'work':
      out.bed = 0.85;
      out.motion = f.mode === 'work' ? 1 : 0.48;
      out.lift = f.mode === 'discovery' ? 1 : f.mode === 'arrival' ? 0.45 : 0;
      return out;
    case 'fight': case 'threat': case 'boss': case 'round': case 'encore':
      out.bed = parts.clock || parts.room || parts.harmony ? 0.68 : 0;
      out.motion = parts.bass ? 0.5 + 0.5 * parts.weight : 0;
      out.danger = parts.drums ? (f.mode === 'threat' ? 0.38 : 0.55 + 0.45 * parts.weight) : 0;
      out.lift = parts.lead || (parts.harmony && parts.weight === 1) || f.mode === 'boss' ? 1 : 0;
      return out;
    default: return out;
  }
}
