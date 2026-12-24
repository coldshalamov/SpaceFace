// GATE-STRANGER-LOG — one plain page about where a stranger got stuck. Pure formatter:
// strangerLogText(session, frames, machine, previous) reads the telemetry session record
// (see src/systems/telemetry.js) and prints one fact a line. No score, no grade, no advice.
// What did not happen reads "never". The last three lines are the only machine facts.

function mmss(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function secs(ms) {
  return `${((Number(ms) || 0) / 1000).toFixed(1)}s`;
}

function firstLine(label, atMs) {
  return atMs != null && atMs >= 0 ? `${label}: ${mmss(atMs)}` : `${label}: never`;
}

const TOOL_LINES = [
  ['rope', 'Rope'],
  ['telekinesis', 'Telekinesis'],
  ['shove', 'Shove'],
  ['pull', 'Pull'],
  ['bomb', 'Bomb'],
  ['pin', 'Pin'],
  ['plow', 'Plow'],
];

const REFUSAL_LINES = [
  ['telekinesis', 'Telekinesis refused'],
  ['bomb', 'Bomb refused'],
  ['pin', 'Pin refused'],
  ['beam', 'Beam refused'],
  ['countermeasure', 'Countermeasure refused'],
];

function sessionLines(session) {
  const lines = [];
  const s = (session && typeof session === 'object' && session.stranger) || {};
  const launches = Array.isArray(s.launches) ? s.launches : [];
  for (const row of launches) {
    if (row && row.again !== true) lines.push(`Launch to control: ${secs(row.pressToControlMs)}`);
  }
  lines.push(firstLine('First shot', s.firstShotAt));
  lines.push(firstLine('First Rope', s.firstRopeAt));
  lines.push(firstLine('First swung kill', s.firstSwingKillAt));
  lines.push(firstLine('First haul of 3', s.haulThreeAt));
  lines.push(`Largest haul: ${Number.isInteger(s.haulMax) && s.haulMax > 0 ? s.haulMax : 0}`);
  const tools = s.tools || {};
  for (const [key, label] of TOOL_LINES) lines.push(firstLine(label, tools[key]));
  const deaths = Array.isArray(session && session.deathLog) ? session.deathLog : [];
  for (const d of deaths) {
    const who = d.killerName || d.cause || 'unknown';
    const round = d.round != null ? `, round ${d.round}` : '';
    lines.push(`Death at ${mmss(d.atMs)}${round}: ${who}`);
  }
  for (const row of launches) {
    if (row && row.again === true) lines.push(`Again to control: ${secs(row.pressToControlMs)}`);
  }
  const dry = s.longestDry || {};
  lines.push(dry.ms > 0
    ? `Longest without a kill: ${mmss(dry.ms)}${dry.round != null ? ` in round ${dry.round}` : ''}`
    : 'Longest without a kill: never');
  const refusals = s.refusals || {};
  for (const [key, label] of REFUSAL_LINES) {
    const n = Number.isInteger(refusals[key]) ? refusals[key] : 0;
    lines.push(n > 0 ? `${label}: ${n}` : `${label}: never`);
  }
  const failed = Array.isArray(s.failedLaunches) ? s.failedLaunches : [];
  if (failed.length === 0) {
    lines.push('Failed launches: never');
  } else {
    for (const f of failed) {
      lines.push(`Launch failed at ${mmss(f.atMs)}${f.stage ? `: ${f.stage}` : ''}`);
    }
  }
  if (s.quit) {
    lines.push(`Quit at ${mmss(s.quit.atMs)}${s.quit.round != null ? `, round ${s.quit.round}` : ''}`);
  } else {
    lines.push('Quit: never');
  }
  return lines;
}

function frameLines(frames) {
  if (!frames) {
    return ['Frames a second: never', 'Frame time nineteen in twenty beat: never', 'Longest gap: never'];
  }
  const mean = Number(frames.meanFps);
  const p95 = frames.proof && frames.proof.frameTime ? Number(frames.proof.frameTime.p95Ms) : NaN;
  let longest = 0;
  if (Array.isArray(frames.worst)) {
    for (const row of frames.worst) {
      if (row && row.tick > 0 && Number.isFinite(row.ms) && row.ms > longest) longest = row.ms;
    }
  }
  return [
    Number.isFinite(mean) && mean > 0 ? `Frames a second: ${mean.toFixed(1)}` : 'Frames a second: never',
    Number.isFinite(p95) ? `Frame time nineteen in twenty beat: ${p95 >= 62 ? 'over 62 ms' : `${p95} ms`}` : 'Frame time nineteen in twenty beat: never',
    longest > 0 ? `Longest gap: ${longest} ms` : 'Longest gap: never',
  ];
}

function machineLines(machine) {
  const m = machine && typeof machine === 'object' ? machine : {};
  const gpu = typeof m.gpu === 'string' && m.gpu.trim() && m.gpu !== 'unknown' ? m.gpu : 'not known';
  const mem = Number(m.memoryGb);
  const memory = Number.isFinite(mem) && mem > 0 ? (mem >= 8 ? '8 GB or more' : `${mem} GB`) : 'not known';
  const pv = Number(m.platformVersion);
  const windows = Number.isFinite(pv) && pv >= 13 ? 'Windows 11' : Number.isFinite(pv) && pv >= 1 && pv <= 10 ? 'Windows 10' : 'not known';
  return [`Graphics: ${gpu}`, `Memory: ${memory}`, `Windows: ${windows}`];
}

/**
 * The whole page as plain text. `frames` is a hitchRecorder ringReport (current session
 * only); `machine` is { gpu, memoryGb, platformVersion } read by the caller on the page;
 * `previous` is the stored session before this one, printed without frame lines.
 */
export function strangerLogText(session, frames, machine, previous) {
  const lines = [...sessionLines(session), ...frameLines(frames)];
  if (previous) {
    lines.push('The session before');
    lines.push(...sessionLines(previous));
  }
  lines.push(...machineLines(machine));
  return lines.join('\n') + '\n';
}
