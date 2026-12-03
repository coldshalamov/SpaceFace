import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

function number(value, digits = 2) {
  return Number.isFinite(value) ? value.toFixed(digits) : '—';
}

function cell(value) {
  return String(value ?? '—').replaceAll('|', '\\|').replace(/[\r\n]+/g, ' ');
}

function percentile(values, p) {
  values.sort((a, b) => a - b);
  return values[Math.ceil(values.length * p) - 1];
}

function worstObservedTenSeconds(rows) {
  const window = (rows ?? []).filter(row => Number.isFinite(row.at) && Number.isFinite(row.tick));
  let worst;
  let start = 0;
  for (let end = 1; end < window.length; end++) {
    const at = window[end].at - 10_000;
    while (start + 1 < end && window[start + 1].at <= at) start++;
    const left = window[start];
    const right = window[start + 1];
    if (at < left.at || right.at <= left.at) continue;
    const tick = left.tick + (right.tick - left.tick) * (at - left.at) / (right.at - left.at);
    const pace = (window[end].tick - tick) / 600;
    if (pace >= 0) worst = Math.min(worst ?? Infinity, pace);
  }
  return worst;
}

export async function formatVmLaneReport(run, root) {
  const { plan, checkout, host } = run;
  const launches = [];
  const flights = [];
  const other = [];
  const artifacts = [];
  for (const [name, step] of Object.entries(run.steps)) {
    if (step.report) artifacts.push(`- ${name} · \`${step.report}\``);
    if (step.status !== 'complete') {
      other.push(`- ${name} · ${cell(step.status)} · ${cell(step.error)}`);
      continue;
    }
    if (!step.report) continue;
    let report;
    try { report = JSON.parse(await readFile(resolve(root, step.report), 'utf8')); }
    catch { other.push(`- ${name} · report unavailable`); continue; }
    if (name === 'adventure-authority') {
      other.push(`- ${name} · headless source comparison exited successfully`);
      continue;
    }
    if (name.startsWith('round12-')) {
      for (const arm of report.arms ?? []) {
        const motion = arm.motion;
        const age = (arm.combatDeliveries ?? []).filter(row => !row.covered)
          .map(row => row.submittedAtMs - row.sampled?.committedAtMs).filter(value => Number.isFinite(value) && value >= 0);
        flights.push([`${name} ${arm.label}`, arm.backend, number(motion?.submissionsPerSecond),
          number(motion?.submissionGapP95Ms), number(motion?.submissionGapP99Ms), number(percentile(age, .95)),
          number(motion?.absoluteWorldPace, 3), number(worstObservedTenSeconds(motion?.window), 3)].map(cell));
      }
      continue;
    }
    const launch = report.swarmLaunchEvidence;
    const opening = report.openingEvidence?.SWARM;
    const compile = opening?.openingCookLedger?.find(row => row.step === 'cook.touchCompile');
    const raster = report.resolutionEvidence?.captures?.['02-swarm-reveal.png'];
    launches.push([name, raster?.gpu?.renderer, launch?.status ?? 'reveal only',
      number(launch?.launchToRevealMs ?? opening?.flightVeilWaitMs), number(launch?.launchToFirstControlMs),
      number(launch?.inputToMotionSubmitMs), compile?.issued, compile?.compileCalls, compile?.minted].map(cell));
  }
  const lines = [`# ${plan.job}`, '',
    `Lane ${plan.lane} · ${plan.backend === 'software' ? 'software route smoke only' : 'native GPU comparison'}`,
    '', `- Common checkout \`${checkout}\``, `- Baseline \`${plan.baseline}\``, `- Candidate \`${plan.candidate}\``,
    `- Compared files ${plan.paths.map(path => `\`${path}\``).join(', ')}`,
    `- Host ${host.platform} ${host.osRelease}, ${host.cpu}, ${host.cores} logical cores, ${host.ramGiB} GiB RAM, Node ${host.node}`,
    `- Adapters ${host.adapters.map(row => `${row.Name} driver ${row.DriverVersion}`).join(', ') || 'see capture'}`];
  if (launches.length) lines.push('', '## Cold launch', '',
    '| Arm | Renderer | Control witness | Reveal ms | First submitted thrust ms | Input to motion ms | Compile subjects | Compile calls | Programs minted |',
    '|---|---|---|---:|---:|---:|---:|---:|---:|', ...launches.map(row => `| ${row.join(' | ')} |`));
  if (flights.length) lines.push('', '## Recorded Round 12', '',
    '| Arm | Renderer | Submissions/s | Gap p95 ms | Gap p99 ms | Packet age p95 ms | World pace | Worst sampled 10 s pace |',
    '|---|---|---:|---:|---:|---:|---:|---:|', ...flights.map(row => `| ${row.join(' | ')} |`), '',
    'Packet age ends at world submission. The tape does not measure physical display timing or input-to-picture response.');
  if (other.length) lines.push('', '## Other checks', '', ...other);
  lines.push('', '## Raw reports in the VM checkout', '', ...artifacts, '');
  return lines.join('\n');
}
