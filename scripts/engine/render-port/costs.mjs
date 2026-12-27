#!/usr/bin/env node
// Read the summaries produced by scripts/lib/playerFlightCadence.mjs.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const format = n => !Number.isFinite(n) ? '—' : n > 0 && n < .01 ? '<0.01' : String(+n.toFixed(2));
const sample = (row, key = 'p95') => row?.count > 0 && Number.isFinite(row[key]) ? row[key] : null;
const p95 = row => format(sample(row));

function slowest(groups) {
  return Object.keys(groups).filter(key => sample(groups[key]) > 0)
    .sort((a, b) => groups[b].p95 - groups[a].p95)[0];
}

function nextProbe(mode, main, worker, resolution) {
  const ledger = 'scripts/probe-player-build.mjs --route-only --electron --flight-cadence=20 --frame-ledger';
  if (!main && !worker) return ledger;
  const probes = [];
  if (main === 'draw' || main === 'prepare') {
    const scene = mode === 'SWARM' ? 'foundry-r12-t300' : 'adv-helios-traffic-t800';
    const size = [720, 1080].includes(resolution) ? ` --resolution=${resolution}` : '';
    probes.push(`scripts/engine/world-stills.mjs time --only=${scene}${size}`);
  } else if (main) probes.push('scripts/probe-main-thread-profile.mjs');
  if (worker) probes.push(worker === 'steps'
    ? `scripts/bench-sim-fight.mjs --scene=${mode === 'SWARM' ? 'swarm12' : 'adventure'} --profile` : ledger);
  return probes.join('  OR  ');
}

function showMode(mode, c) {
  if (c?.status !== 'captured') {
    console.log(`${mode} ${c?.status ?? 'missing'} ${c?.reason ?? c?.interruption ?? ''}`.trim());
    return;
  }
  const groups = Object.fromEntries((c.frameGroups ?? []).map(row => [row.group, row]));
  const main = { prepare: groups.renderPrepareMs, draw: groups.renderDrawMs, apply: groups.applyMs,
    UI: groups.uiMs, VFX: groups.vfxMs, feel: groups.feelMs };
  const reply = c.workerReplyGroups ?? {};
  const worker = { steps: reply.stepsMs, pack: reply.packMs };
  const top = slowest(main), topReply = slowest(worker);
  const partial = Object.keys(c.attributionTruncated ?? {}).filter(k => c.attributionTruncated[k]);
  const rate = c.measuredMs > 0 && Number.isFinite(c.submits) ? c.submits * 1000 / c.measuredMs : null;
  const costs = rows => Object.entries(rows).map(([key, row]) => key + ' ' + p95(row)).join('  ');
  const gaps = ['p95', 'p99', 'max'].map(key => format(sample(c.intervalMs, key))).join('/');
  const settings = c.fixed720Balanced ? '720p Balanced' : [c.startSettings?.resolution, c.startSettings?.qualityPreset].filter(Boolean).join(' ');
  console.log(`${mode}  ${format(c.measuredMs)} ms  ${format(rate)} submits/s  world ${format(c.pace)}x  ${settings}`
    + (c.software ? '  SOFTWARE' : '')
    + (partial.length ? '  PARTIAL ' + partial.join(', ') : ''));
  console.log(`  Main p95   ${costs(main)}  (post inside draw ${p95(groups.renderPostMs)})  callback ${p95(c.callbackWork)}  largest ${top ?? '—'}`);
  console.log(`  Reply p95  ${costs(worker)}  (${p95(reply.steps)} steps/reply)  largest ${topReply ?? '—'}`);
  console.log(`  Timing     submit gaps p95/p99/max ${gaps}  edge waits ${format(c.leadingWaitMs)}/${format(c.trailingWaitMs)}  stall p95 ${p95(reply.stallMs)}  picture age p95 ${p95(c.pictureAgeAtSubmitMs)}`);
  console.log('  Next       ' + nextProbe(mode, top, topReply, c.startSettings?.resolution));
}

const paths = process.argv.slice(2);
if (!paths.length || paths.length > 2) {
  console.error('Usage: node scripts/engine/render-port/costs.mjs <report.json|run-dir> [second report or run-dir]');
  process.exitCode = 2;
} else {
  console.log('Independent captures. Times in ms. — means unreported. CPU-side elapsed times can include waits. GPU time and scanout are unmeasured.');
  for (const path of paths) {
    try {
      const file = statSync(path).isDirectory() ? join(path, 'report.json') : path;
      const report = JSON.parse(readFileSync(file, 'utf8'));
      const rows = Object.entries(report.flightCadenceEvidence ?? {});
      if (!rows.length) throw new Error('no flightCadenceEvidence in report');
      console.log('\n' + file + (report.flightCadencePlan?.flightFire ? ' (firing)' : '') + (report.ok === false ? ' (route failed)' : ''));
      for (const [mode, cadence] of rows) showMode(mode, cadence);
      if (!rows.some(([, c]) => c?.status === 'captured')) process.exitCode = 1;
    } catch (error) {
      console.error(path + ' — ' + error.message);
      process.exitCode = 1;
    }
  }
}
