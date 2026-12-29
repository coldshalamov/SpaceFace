// Print a production template, check a candidate JSON file, or audit the shipping catalogue.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { checkScorePack, SCORE_PACKS, scoreSheetFor, STEM_ROLES } from '../../src/audio/scoreStems.js';
import { decodeWav, loopDiscontinuity, measureWav } from './loudness-audit.mjs';

export function scoreTemplate(id, bars = 8) {
  const { bpm, key, mode, beatsPerBar, stepsPerBar, swing } = scoreSheetFor(id);
  const layers = Object.fromEntries(STEM_ROLES.map(role => [role, {
    file: `assets/audio/music/${id}/${role}.wav`, gain: 0.16,
  }]));
  const pack = { bpm, key, mode, beatsPerBar, stepsPerBar, swing, bars, layers };
  const { seconds } = checkScorePack(id, pack);
  return { [id]: { ...pack, framesAt48000: Math.round(seconds * 48000) } };
}

export function auditPack(id, pack) {
  const { rows, seconds } = checkScorePack(id, pack);
  const wanted = Math.round(seconds * 48000);
  return rows.map(([role, { file }]) => {
    const { sampleRate, frames, channels } = decodeWav(file);
    if (sampleRate !== 48000 || frames !== wanted || ![1, 2].includes(channels.length)) {
      throw new Error(`${file} needs ${wanted} mono or stereo frames at 48 kHz`);
    }
    if (channels.some(channel => !channel.every(Number.isFinite))) throw new Error(`${file} has invalid samples`);
    const { lufs, truePeakDb } = measureWav(file);
    const { jump, firstDb, lastDb } = loopDiscontinuity(file);
    const issues = [];
    if (truePeakDb >= 0) issues.push('clipping');
    if (lufs < -60) issues.push('silent');
    if (jump > 0.04 || Math.abs(firstDb - lastDb) > 18) issues.push('check loop seam');
    return { id, role, frames, lufs, truePeakDb, jump: +jump.toFixed(5), issues: issues.join(', ') };
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [command, arg, bars] = process.argv.slice(2);
  if (command === '--template') {
    console.log(JSON.stringify(scoreTemplate(arg, bars === undefined ? 8 : Number(bars)), null, 2));
  } else {
    if (command && (command !== '--check' || !arg)) throw new Error('Use --template <place> [bars] or --check <file.json>');
    const catalogue = arg ? JSON.parse(readFileSync(arg, 'utf8').replace(/^\uFEFF/, '')) : SCORE_PACKS;
    const rows = Object.entries(catalogue).flatMap(([id, pack]) => auditPack(id, pack));
    if (rows.length) console.table(rows);
    else if (arg) throw new Error('No packs in candidate file');
    else console.log('No recorded layers installed. The procedural band plays every place.');
    if (rows.some(row => row.issues)) process.exitCode = 1;
  }
}
