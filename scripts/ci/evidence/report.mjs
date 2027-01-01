import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { flightPictureIssue } from './flight-picture.mjs';
import { confirmedFileResult } from './testResults.mjs';
import { describeStop } from '../../lib/titleRoute.mjs';

const json = file => JSON.parse(readFileSync(file, 'utf8'));
const safeFile = /^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\.(?:png|json|log|md|jsonl)$/;
const commit = /^[0-9a-f]{40}$/;
function filesUnder(dir, prefix = '', depth = 0) {
  if (!dir || depth > 4) return [];
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap(f => {
    const name = prefix + f.name;
    if (f.isDirectory()) return filesUnder(dir, name + '/', depth + 1);
    return f.isFile() && safeFile.test(name) ? [name] : [];
  });
}

/** What stood in front of the game when a picture came out blank. */
function covering(scene) {
  if (!scene) return 'the page did not say what was showing';
  return [scene.contextLost && 'graphics context lost', scene.veil && 'loading veil up',
    scene.hold && 'Loading on top',
    scene.screen ? scene.screen + ' on top' : !scene.veil && !scene.hold && 'no menu on top',
    scene.wave && 'R' + scene.wave, scene.phase, scene.hull != null && 'hull ' + Math.round(scene.hull),
    scene.after && 'read after the picture'].filter(Boolean).join(' · ');
}

// File names come from the extracted archive, never from an untrusted manifest path.
export function describe(slot, sample, attempt = 1) {
  const { dir } = sample;
  const files = filesUnder(dir).sort();
  const data = { ...sample, key: slot.id, question: slot.question, kind: slot.kind, files, pictures: [] };
  const pictures = files.filter(file => file.endsWith('.png'));
  const manifest = files.includes('manifest.json') && json(join(dir, 'manifest.json'));
  if (manifest && ['boot', 'pilots', 'screens', 'scenes'].includes(slot.kind)) {
    if (manifest.schema !== 1 || !commit.test(manifest.sha) || manifest.sha !== sample.runSha
      || String(manifest.runId) !== String(sample.run) || manifest.runAttempt !== sample.runAttempt
      || !Number.isFinite(Date.parse(manifest.capturedAt))) {
      throw Error('The capture manifest does not match the Actions run and checkout. Use --refresh or another --run.');
    }
    data.sha = manifest.sha;
    data.capturedAt = manifest.capturedAt;
    data.capture = manifest.status;
  }
  if (slot.kind === 'boot') {
    if (manifest && (manifest.attempt !== attempt || !Array.isArray(manifest.doors))) throw Error('Wrong boot attempt.');
    data.doors = (manifest ? manifest.doors : sample.logged || []).filter(d => !slot.part || d.mode === slot.part);
    data.pictures = pictures.filter(file => !slot.part || file === slot.part + '.png' || file.startsWith(slot.part + '-'));
    if (!manifest) data.capture = 'legacy';
    if (!data.doors.length && !data.pictures.length) throw Error('This run did not record ' + slot.id + '. ' + sample.url);
    for (const door of data.doors) {
      // Older jobs could hand in a single-color compositor clear after a
      // successful movement proof. Exclude that picture, keep the key result.
      for (const shot of door.shots || []) {
        if (shot.stage !== 'flight' || !data.pictures.includes(shot.file)) continue;
        const issue = flightPictureIssue(join(dir, shot.file), shot.scene);
        if (issue) {
          (door.discarded ??= []).push({ stage: shot.stage, issue, scene: shot.scene });
          data.pictures = data.pictures.filter(file => file !== shot.file);
        }
      }
      const missing = (door.shots || []).filter(s => !data.pictures.includes(s.file)).map(s => s.stage);
      if (missing.length) door.missingShots = [...(door.missingShots || []), ...missing];
    }
    if (slot.only) {
      // A topic of its own inside a door that takes other pictures too.
      const mine = stage => slot.shots.includes(slot.part + '-' + stage);
      data.pictures = data.pictures.filter(file => mine(file.slice(slot.part.length + 1, -4)));
      data.doors = data.doors.map(door => ({ ...door, shots: (door.shots || []).filter(s => mine(s.stage)),
        missingShots: (door.missingShots || []).filter(mine) }));
    }
    if (slot.picture) data.pictures = data.pictures.filter(file => file === slot.picture + '.png');
  } else if (['screens', 'pilots', 'scenes'].includes(slot.kind)) {
    if (!manifest || manifest.lane !== slot.kind || !Array.isArray(manifest.entries)) throw Error('Missing or mismatched game capture manifest.');
    if (slot.parts) {
      data.comparison = true;
      data.entries = slot.parts.map(id => {
        const entry = manifest.entries.find(e => e.id === id);
        if (!entry) throw Error('This capture has no ' + id + '. ' + sample.url);
        return entry;
      });
    } else data.entries = manifest.entries.filter(e => !slot.part || e.id === slot.part);
    if (!data.entries.length) throw Error('This capture predates ' + slot.id + '. ' + sample.url);
    for (const entry of data.entries) {
      if (slot.kind === 'pilots') {
        const file = entry.id + '/rows.json';
        if (entry.file === file && files.includes(file)) entry.results = json(join(dir, file));
        if (entry.status === 'pass' && (!entry.results?.length || entry.results.length !== entry.rows)) {
          throw Error('Missing worker observations for ' + entry.id);
        }
      } else {
        const wanted = pictures.filter(file => file.startsWith(entry.id + '/')
          && (!slot.shots || slot.shots.some(shot => file.endsWith('/' + shot + '.png'))));
        data.pictures.push(...wanted);
        if ((entry.pictures || []).some(file => !files.includes(file))) data.capture = 'partial';
      }
    }
  } else if (slot.kind === 'checks') {
    const reports = files.filter(f => f.endsWith('/report.json') || f === 'report.json');
    if (reports.length !== 1) throw Error('Missing or ambiguous check report.');
    const report = json(join(dir, reports[0]));
    if (report.group !== slot.group || (slot.total > 1 && (report.shard?.index !== slot.index || report.shard?.total !== slot.total))
      || !report.results?.length || report.results.length !== report.commandCount) throw Error('Incomplete or mismatched check group.');
    if (slot.check) {
      const selected = report.results.filter(r => r.id === slot.check);
      if (selected.length !== 1 || typeof selected[0].ok !== 'boolean') {
        throw Error('No unique result for ' + slot.check + ' in the captured group. Its job may have changed.');
      }
      const { id, command, ok, reason, durationMs, stdoutTail, stderrTail, failureLines } = selected[0];
      const log = files.find(f => f === id + '.log' || f.endsWith('/' + id + '.log'));
      const excerpt = value => typeof value === 'string' && value.trim() ? value.trim().slice(-3200) : undefined;
      data.check = { id, command, ok, reason, durationMs, log,
        stdout: excerpt(stdoutTail), stderr: excerpt(stderrTail) || excerpt(failureLines) };
      data.capture = ok ? 'pass' : 'fail';
    } else {
      data.checks = report.results.map(({ id, ok, reason }) => ({ id, ok, reason }));
      data.capture = report.ok ? 'pass' : 'fail';
    }
  } else if (slot.kind === 'tests') {
    if (!files.includes('all.jsonl')) throw Error('No combined failure list.');
    const lines = readFileSync(join(dir, 'all.jsonl'), 'utf8').split(/\r?\n/).filter(Boolean);
    const rows = lines.map(line => JSON.parse(line));
    const end = Array.isArray(rows.at(-1)?.completedShards) && !rows.at(-1).file ? rows.pop() : null;
    data.testFile = slot.testFile;
    data.failures = rows.filter(row => !slot.testFile || row.file === slot.testFile)
      .map(({ file, name, message }) => ({ file, name, ...(slot.testFile && { message }) }));
    if (slot.testFile) {
      const result = end?.failed === rows.length && rows.every(row => row?.file)
        && confirmedFileResult(sample, end.completedShards, slot.testFile);
      if (result?.status === 'fail') {
        const { helpers, ...receipt } = result;
        data.testResult = receipt;
        // Keep the original definition site. The same helper can register an
        // identically named case for a different caller with a different error.
        if (Array.isArray(helpers) && helpers.length + data.failures.length === receipt.failed) {
          const linked = helpers.map(h => rows.find(r =>
            r.file === h?.file && r.name === h.name && r.message === h.message));
          if (linked.every(Boolean)) {
            data.failures.push(...linked.map(({ file, name, message }) => ({ file, name, message })));
          }
        }
      } else {
        data.testResult = data.failures.length ? { status: 'fail' } : result || { status: 'unknown' };
      }
      if (result) data.sha = sample.runSha;
    }
  } else {
    data.pictures = pictures;
    if (slot.kind === 'drawing' && files.includes('verdict.md')) {
      const verdict = readFileSync(join(dir, 'verdict.md'), 'utf8');
      data.verdict = verdict.split(/\r?\n/)[0];
      const pair = verdict.match(/Before .([0-9a-f]{40}). .*after .([0-9a-f]{40})./);
      if (pair) { data.before = pair[1]; data.sha = pair[2]; }
    }
  }
  return data;
}

export function compareToLocal(sha, root, testFile) {
  const git = (...args) => execFileSync('git', ['--no-lazy-fetch', '--no-optional-locks', ...args], { cwd: root, encoding: 'utf8',
    env: { ...process.env, GIT_NO_LAZY_FETCH: '1' }, windowsHide: true, timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const local = { relation: 'unknown' };
  try {
    local.head = git('rev-parse', 'HEAD');
    const paths = ['src', 'engine', 'styles', 'tools', 'test/helpers', 'scripts', 'index.html', 'package.json', 'assets'];
    if (testFile) paths.push(testFile);
    const modified = git('status', '--porcelain=v1', '--untracked-files=no', '--', ...paths);
    local.modified = modified ? modified.split('\n').length : 0;
    if (!commit.test(sha)) return local;
    if (sha === local.head) return { ...local, relation: 'same commit', ahead: 0, behind: 0 };
    const [behind, ahead] = git('rev-list', '--left-right', '--count', sha + '...' + local.head).split(/\s+/).map(Number);
    Object.assign(local, { ahead, behind, relation: behind ? (ahead ? 'diverged' : 'local behind') : 'local ahead' });
    const changed = git('diff', '--name-only', '--no-renames', sha, local.head, '--', ...paths);
    local.changed = changed ? changed.split('\n').length : 0;
  } catch { /* An unfetched revision or non-git copy still has useful pictures. */ }
  return local;
}

function summary(e) {
  const line = [e.id, e.status];
  if (e.problem) line.push(e.problem);
  if (e.rows != null) line.push(e.rows + ' rows');
  if (e.pictures) line.push(e.pictures.length + ' pictures');
  if (e.missing?.length) line.push('missing ' + e.missing.join(', '));
  for (const f of e.frames || []) {
    if (!f.settled || f.fallbacks) line.push(f.shot + (f.settled ? '' : ' unsettled') + ' · ' + f.fallbacks + ' fallbacks');
  }
  return line.join(' · ');
}
function flight(row) {
  if (typeof row.summary === 'string' && row.summary.trim()) return row.summary.replace(/\s+/g, ' ').slice(0, 280);
  const together = parts => parts.filter(Boolean).join(' · ');
  const count = (n, what) => n + ' ' + what + (n === 1 ? '' : 's');
  if (row.event === 'outcome' && row.paidCr != null) {
    return together([row.completed ? 'job complete' : 'unfinished', row.docked ? 'docked' : 'in flight',
      row.seconds + ' s', row.paidCr + ' CR paid', 'balance ' + row.credits + ' CR']);
  }
  if (row.play && Array.isArray(row.stuck) && Array.isArray(row.pops)) {
    const hit = row.stuck[0], pop = row.pops[0];
    return together([row.play, Array.isArray(row.preview) && 'preview ' + row.preview.join(' '),
      hit ? 'stuck to ' + hit[2] + ' ' + hit[1] + ' at tick ' + hit[0] : 'no attachment',
      pop ? 'burst at tick ' + pop[0] + ' · ' + pop[3] + ' WU/s · ' + pop[4] + ' hit' : 'no burst',
      row.comparison && Array.isArray(row.matches) && (row.matches.includes('ship') ? 'same ship' : 'ship check missed')]);
  }
  if (row.play && Array.isArray(row.shoveTicks) && Array.isArray(row.kills)) {
    const paid = row.kills.flatMap(k => k.awards || []);
    return together([row.play, 'seed ' + row.seed, row.shoveAt != null && 'input ' + row.shoveAt, row.shoveTicks.length && 'Shove ' + row.shoveTicks.join(', '),
      row.reversed ? 'reversed' : 'no reversal', count(row.kills.length, 'linked kill'),
      row.kills.find(k => k.id === row.lead)?.kind, ...new Set(paid.map(a => a.cause))]);
  }
  if (row.play && row.cracks != null && row.lightBurnKills != null) {
    return together([row.play, count(row.cracks, 'crack'), row.burst && 'burst at tick ' + row.burst.tick,
      count(row.paid, 'paid kill'), row.lightBurnKills && row.lightBurnKills + ' light ships burned',
      Math.round(row.hurt) + ' damage taken']);
  }
  if (row.fedAt != null && row.shell != null) {
    return 'Returned shell ' + row.shell + ' at tick ' + row.fedAt + ' · ' + row.damage + ' damage';
  }
  if (Array.isArray(row.halves) && 'jaw' in row) {
    return together([row.phase, 'tick ' + row.tick, 'pilot hull ' + Math.round(row.pilot),
      row.halves.length + ' hull halves', row.jaw ? row.jaw.mass + ' t jaw' : 'no loose jaw',
      row.follow?.death?.break?.reason,
      ...(row.awards || []).map(([, amount]) => '+' + amount + ' Scrap')]);
  }
  if (Array.isArray(row.sweeps) && row.mines && row.ledger != null) {
    return together([row.big ? 'Big' : 'ordinary', row.phase, row.sweeps.length + ' sweeps',
      row.pilotMineHits + ' pilot hits', ...(row.awards || []).map(a => '+' + a.credits + ' Scrap')]);
  }
  if (Array.isArray(row.rackImpacts) && Array.isArray(row.pilotImpacts)) {
    return together([row.play, row.warningTicks + ' ticks warning', count(row.pilotImpacts.length, 'pilot hit'),
      count(row.rackImpacts.length, 'rack hit'), ...(row.awards || []).map(a => a.cause)]);
  }
  if (row.who && row.seconds != null && 'dive' in row) {
    const time = t => Number.isFinite(t) ? t.toFixed(2) + ' s' : 'none';
    return together([row.who, 'first ' + time(row.first), 'dive ' + time(row.dive),
      'pack ' + row.most, 'without a load ' + row.bare + ' ticks', row.missed?.length && 'missing ' + row.missed.join(', ')]);
  }
  if (row.name && row.throwId && Array.isArray(row.throws)) {
    const speed = row.throws[0]?.exitSpeed;
    return together([row.name, row.control ? 'named flight' : 'comparison', 'cut ' + row.cut, 'boost ' + row.boostAt,
      speed && Math.round(speed) + ' WU/s', row.gates && 'load / pilot ' + row.gates.load + ' / ' + row.gates.pilot,
      row.missed || (row.gates && 'through')]);
  }
  if (row.launchTick && row.bossSpeed != null && Array.isArray(row.hits)) {
    return together([row.play, 'stand-off ' + row.standOff + ' WU', 'Maw ' + Math.round(row.bossSpeed) + ' WU/s',
      row.hits.length + ' contacts', 'pilot ' + Math.round(row.pilotAtLaunch) + ' → ' + Math.round(row.pilotPeak) + ' WU/s',
      row.stunned && 'stunned']);
  }
  if (row.kind && row.dartId && Array.isArray(row.wall)) {
    return together([row.kind, row.lane != null && 'lane ' + row.lane, row.boost && 'boost',
      row.catch?.held === row.dartId ? 'caught' : 'missed', row.cut?.t && 'cut at ' + row.cut.t + ' s',
      row.cut?.pilot && 'pilot x ' + row.cut.pilot[0] + ' / ' + row.release,
      row.wall.map(([wall, state, id, paid]) => wall + ' ' + state + ' by ' + id + (paid ? ' · pilot credit' : '')).join(', ') || 'wall stayed shut']);
  }
  if (row.wave && row.ticks && row.phase && row.waveDamage != null) {
    return ['R' + row.wave, row.alive === false ? 'pilot down' : row.phase, row.ticks + ' ticks',
      row.waveShots + ' shots', row.waveDamage + ' damage taken', 'minimum hull ' + row.minHull,
      'minimum shield ' + row.minShield, row.remaining?.length && row.remaining.length + ' still fighting',
      row.rescues?.length && row.rescues.length + ' repositioned',
      row.duel && 'last duel at tick ' + row.duel.tick + ' · ' + row.duel.pops.length + ' detonation attempts',
      row.duel?.blasts && row.duel.blasts.filter(b => b.hit).length + ' of ' + row.duel.blasts.length + ' blasts hit'].filter(Boolean).join(' · ');
  }
  const text = JSON.stringify(row);
  return text.length <= 275 ? text : text.slice(0, 272) + '…';
}

export function formatReport(data) {
  const { local } = data;
  const lines = [
    data.key + ' · ' + data.question,
    data.url + ' · ' + data.branch + ' · workflow ' + data.conclusion,
    'Captured ' + data.capturedAt + ' · ' + (data.sha || 'checkout unknown') + (data.capture ? ' · '
      + (data.entries || data.doors ? 'group ' : 'capture ') + data.capture : ''),
    'Local ' + (local.head?.slice(0, 12) || 'unknown') + ' · ' + local.relation
      + (local.ahead || local.behind ? ' (+' + local.ahead + ' / -' + local.behind + ')' : '')
      + (local.changed != null ? ' · ' + local.changed + ' tracked game/tool paths changed' : '')
      + (local.modified != null ? ' · ' + local.modified + ' tracked edits here' : ''),
    'GitHub checked ' + data.checkedAt + (data.cached ? ' · cached' : ''),
  ];
  if (data.local.relation !== 'same commit' || data.local.modified) lines.push('Reference only. This sample cannot verify the working tree.');
  if (data.pending) lines.push('Newer boot run ' + data.pending + ' has no completed sample here.');
  if (data.before) lines.push('Comparison baseline ' + data.before);
  if (data.verdict) lines.push(data.verdict);
  if (data.doors) for (const d of data.doors) {
    lines.push([d.mode, d.status, d.stage, d.seconds != null && d.seconds + ' s', d.programs && d.programs + ' programs',
      d.textures && d.textures + ' textures', d.requests && d.requests + ' requests',
      d.proof && 'moved with ' + d.proof.key, d.missingShots?.length && 'missing ' + d.missingShots.join(', ')].filter(Boolean).join(' · '));
    for (const file of d.missingFiles || []) lines.push('  Missing file · ' + file);
    for (const drop of d.discarded || []) lines.push('  Discarded ' + drop.stage + ' picture (' + drop.issue + ')'
      + (drop.scene !== undefined ? ' · ' + covering(drop.scene) : '')
      + (drop.later !== undefined ? ' · then ' + covering(drop.later) : ''));
    if (d.laterErrors) lines.push('  ' + d.laterErrors + ' page errors after the pass, while these were staged');
    for (const shot of d.shots || []) if (shot.staged) {
      const facts = Object.entries(shot.staged).map(([name, value]) => name + ' ' + value);
      lines.push('  Staged ' + shot.file + (shot.issue ? ' · ' + shot.issue.toUpperCase() + ' · ' + covering(shot.scene) : '')
        + (facts.length ? ' · ' + facts.join(', ') : ''));
    }
    const end = d.proof?.end;
    for (const stop of d.stopped || []) lines.push('  FAULT · ' + describeStop(stop));
    if (Number.isFinite(d.proof?.backedAway)) lines.push('  Backed clear under S · ' + d.proof.backedAway.toFixed(1) + ' WU');
    if (end) {
      const wu = Math.hypot(end.x - d.proof.x, end.z - d.proof.z);
      lines.push('  Held ' + d.proof.key + ' · ' + wu.toFixed(1) + ' WU · tick ' + end.tick
        + (end.wave ? ' · R' + end.wave : ''));
    }
    const stop = d.interrupted;
    if (stop) lines.push(['  Waiting for ' + stop.step, stop.wave && 'R' + stop.wave, stop.phase,
      stop.tick != null && 'tick ' + stop.tick, stop.hull != null && 'hull ' + stop.hull].filter(Boolean).join(' · '));
    if (stop?.near) lines.push('  ' + describeStop(stop.near));
    if (d.input) lines.push('  Input ' + d.input.status + (d.input.reason ? ' (' + d.input.reason + ')' : '')
      + (d.input.latencyMs != null ? ' · ' + d.input.latencyMs + ' ms' : ''));
  }
  if (data.entries) for (const e of data.entries) {
    lines.push(summary(e));
    if (e.status === 'fail' && e.command?.length) lines.push('  Ran ' + e.command.join(' '));
    if ((data.comparison || data.entries.length === 1) && e.results) for (const row of e.results) lines.push('  ' + flight(row));
    if (e.bench && e.status !== 'pass' && data.files.includes(e.id + '/report.json')) lines.push('  What went wrong: ' + e.id + '/report.json');
    if (e.file && data.files.includes(e.file)) lines.push('  ' + e.file);
  }
  if (data.check) {
    const c = data.check;
    lines.push([c.ok ? 'ok' : 'FAIL', c.command || c.id, Number.isFinite(c.durationMs) && c.durationMs + ' ms']
      .filter(Boolean).join(' · '));
    if (!c.ok && c.reason && !c.stderr?.includes(c.reason) && !c.stdout?.includes(c.reason)) lines.push(c.reason);
    if (c.stdout) lines.push(c.stdout);
    if (c.stderr) lines.push(c.stderr);
    if (c.log) lines.push('Full log ' + c.log);
  }
  if (data.checks) {
    lines.push(data.checks.filter(c => c.ok).length + '/' + data.checks.length + ' in this group');
    lines.push(...data.checks.map(c => '  ' + (c.ok ? 'ok ' : 'FAIL ') + c.id + (c.ok ? '' : ' · ' + c.reason)));
  }
  if (data.failures) {
    if (data.testResult?.status === 'pass') lines.push('PASS · ' + data.testResult.passed + ' passed · shard ' + data.testResult.shard);
    else if (data.testResult?.reason) lines.push('UNKNOWN · ' + data.testResult.reason + ' · shard ' + data.testResult.shard);
    else if (data.testResult?.status === 'fail' && data.testResult.failed) {
      lines.push('FAIL · ' + data.testResult.failed + ' failed · shard ' + data.testResult.shard);
    } else if (data.testFile && !data.failures.length) lines.push('UNKNOWN · No listed failure. This alone cannot confirm the file ran or passed.');
    else if (data.testFile) lines.push('FAIL · ' + data.failures.length + ' reported in this file');
    else lines.push('Reported failures only · ' + data.failures.length + ' · see all.jsonl and the run for unfinished shards');
    lines.push(...data.failures.map(f => '  ' + f.file + ' · ' + f.name + (f.message ? '\n    ' + f.message : '')));
  }
  if (data.pictures.length) lines.push(...data.pictures.map(file => '  ' + file));
  else if (['boot', 'screens', 'scenes', 'drawing', 'legacy', 'motion'].includes(data.kind)) lines.push('No picture for this question.');
  if (data.dir && existsSync(data.dir)) lines.push('Folder ' + data.dir);
  return lines.join('\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, '');
}
