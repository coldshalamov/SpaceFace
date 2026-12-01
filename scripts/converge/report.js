// Markdown and JSON for the daily ten-minute-card report.
//
// The report is written whole: no partial line is ever presented as a pass. A machine pass on a
// line that also has an owner question is OWNER, because only the owner can tick the card.

import { CARD_SOURCE, CARD_LINES, MACHINE_CHECKS, VISION_MOMENTS, coverage } from './card.js';

const KIND = {
  M: 'M',
  V: 'V',
  O: 'O',
};

function fmt(v, digits = 1) {
  return Number.isFinite(v) ? v.toFixed(digits) : '—';
}

function status(value) {
  if (value === 'PASS') return 'PASS';
  if (value === 'FAIL') return 'FAIL';
  if (value === 'NONE') return '—';
  if (value === 'UNCAPTURED') return 'UNCAPTURED';
  if (value === 'UNCLEARED') return 'UNCLEARED';
  return 'OWNER';
}

function legLabel(leg) {
  if (!leg) return 'not run';
  const parts = [`${fmt(leg.simSeconds)} s of play`];
  if (Number.isFinite(leg.wallMs)) parts.push(`wall ${(leg.wallMs / 1000).toFixed(1)} s`);
  if (leg.endReason) parts.push(leg.endReason.replace(/-/g, ' '));
  if (leg.roundsCleared?.length) parts.push(`rounds cleared ${leg.roundsCleared.join(', ')}`);
  return parts.join(' · ');
}

function sessionRows(evaluation) {
  const session = evaluation.session || {};
  const legs = Array.isArray(session.legs) ? session.legs : [];
  return legs.map((leg) => {
    const mode = leg.mode || 'leg';
    const facts = [];
    if (leg.roundsCleared?.length) facts.push(`rounds ${leg.roundsCleared.join(', ')}`);
    if (Number.isFinite(leg.throws?.length)) facts.push(`${leg.throws.length} throw(s)`);
    if (Number.isFinite(leg.impacts?.length)) facts.push(`${leg.impacts.length} contact(s)`);
    if (leg.firstJob) {
      facts.push(leg.firstJob.accepted
        ? `first job ${leg.firstJob.title || leg.firstJob.offerId}`
        : leg.firstJob.offered ? 'job offered, not accepted' : 'no job board reached');
    }
    if (leg.onboarding?.startBeat || leg.onboarding?.endBeat) {
      facts.push(`tutorial ${leg.onboarding.startBeat || '—'} → ${leg.onboarding.endBeat || '—'}${leg.onboarding.finished ? ' (finished)' : ''}`);
    }
    if (leg.dockDenied?.length) facts.push(`${leg.dockDenied.length} dock refusal(s)`);
    if (leg.openingSkip) facts.push('opening swing left for Helios');
    if (leg.deaths?.length) facts.push(`${leg.deaths.length} death(s)`);
    if (leg.error) facts.push(`error: ${String(leg.error).split('\n')[0].slice(0, 120)}`);
    if (leg.endReason) facts.push(leg.endReason.replace(/-/g, ' '));
    return { mode, line: legLabel(leg), facts: facts.join(' · ') || '—' };
  });
}

export function renderReport(evaluation) {
  const session = evaluation.session || {};
  const cov = evaluation.coverage || coverage();
  const summary = evaluation.summary || { pass: 0, fail: 0, owner: 0 };
  const lines = [];

  lines.push('# The ten-minute card — daily report');
  lines.push('');
  lines.push(`Generated **${evaluation.generatedAt || new Date().toISOString()}** by \`node scripts/ten-minute-card.mjs\`.`);
  lines.push(`Card wording and source: \`${CARD_SOURCE}\`.`);
  lines.push(`Session: seed **${session.seed ?? '—'}**, persona **${session.persona || '—'}**, ${fmt(session.totalSimSeconds ?? 0)} s of play.`);
  lines.push('');
  lines.push(`**Today: ${summary.pass} PASS · ${summary.fail} FAIL · ${summary.owner} OWNER.**`);
  lines.push('');
  const machineRan = evaluation.rows.filter((row) => row.machine === 'PASS' || row.machine === 'FAIL');
  const machinePass = evaluation.rows.filter((row) => row.machine === 'PASS').length;
  const visionRan = evaluation.rows.filter((row) => row.vision === 'PASS' || row.vision === 'FAIL' || row.vision === 'UNCLEARED').length;
  lines.push(`Machine checks: **${machinePass} of ${machineRan.length} passed**. Vision moments with frames: **${visionRan} of ${VISION_MOMENTS.length}**. Route to the first job: **${evaluation.machine.firstJob?.ok ? 'PASS' : 'FAIL'}**.`);
  lines.push('');
  lines.push('Kind: **M** machine-checkable, **V** vision-checkable on frames, **O** owner-only.');
  lines.push('');
  lines.push('A machine or vision check that could not run is not a pass: `UNCAPTURED` vision still leaves the line with the owner, and `UNCLEARED` vision fails the line. A machine PASS is never the owner\'s tick.');
  lines.push('');

  lines.push('## The card');
  lines.push('');
  lines.push('| # | The line | Kind | Machine | Vision | Verdict |');
  lines.push('|---:|---|---|---|---|---|');
  for (const row of evaluation.rows) {
    const kind = KIND[row.primary] || row.primary;
    lines.push(`| ${row.number} | ${row.line} | ${kind} | ${status(row.machine)} | ${status(row.vision)} | **${row.verdict}** |`);
  }
  lines.push('');
  lines.push('`UNCLEARED` vision shows as FAIL because a line cannot pass unverified. `UNCAPTURED` vision shows as OWNER because no machine check failed; the eye still has to look.');
  lines.push('');

  lines.push('## Line by line');
  lines.push('');
  for (const row of evaluation.rows) {
    const card = CARD_LINES.find((entry) => entry.id === row.id);
    lines.push(`### ${row.number}. ${row.line}`);
    lines.push('');
    lines.push(`**${row.verdict}** — machine ${row.machine.toLowerCase()}, vision ${row.vision.toLowerCase()}.`);
    lines.push('');
    if (row.machine !== 'NONE') {
      lines.push(`- **Machine (${card.machine}):** ${row.machineDetail || '—'}`);
    } else {
      lines.push('- **Machine:** none. This line is judged by the eye.');
    }
    if (card.vision) {
      const moment = VISION_MOMENTS.find((entry) => entry.id === card.vision);
      lines.push(`- **Vision (\`${card.vision}\`):** ${row.visionDetail || '—'}`);
      if (moment) {
        lines.push(`  - Moment: ${moment.label} — ${moment.when}`);
        if (row.visionFrames?.length) {
          lines.push(`  - Frames: ${row.visionFrames.map((path) => `\`${path}\``).join(', ')}`);
        } else {
          lines.push('  - Frames: none. This headless run has no renderer; the frame pass must capture this moment.');
        }
        lines.push('  - Rubric:');
        for (const question of moment.rubric) lines.push(`    1. ${question}`);
      }
    } else {
      lines.push('- **Vision:** none.');
    }
    if (card.owner) lines.push(`- **Owner:** ${card.owner}`);
    lines.push('');
  }

  lines.push('## Coverage');
  lines.push('');
  lines.push(`Every (M) line has a check: **${cov.machineCovered}/${cov.machineLines}**.`);
  lines.push('');
  lines.push('| # | Primary | Machine check | Vision moment | Owner question |');
  lines.push('|---:|---|---|---|---|');
  for (const row of cov.lines) {
    lines.push(`| ${row.number} | ${KIND[row.primary] || row.primary} | ${row.machine ? `\`${row.machine}\`` : '—'} | ${row.vision ? `\`${row.vision}\`` : '—'} | ${row.owner ? 'yes' : '—'} |`);
  }
  lines.push('');
  lines.push('The machine checks:');
  lines.push('');
  for (const check of Object.values(MACHINE_CHECKS)) {
    lines.push(`- **${check.label}** — ${check.measure}`);
  }
  lines.push('');

  lines.push('## Frames to capture');
  lines.push('');
  lines.push('A headless run cannot see the picture. The frame pass should seek these moments in the same seed and route, then answer the rubric above.');
  lines.push('');
  lines.push('| Moment | Leg | Sim time | Why there |');
  lines.push('|---|---|---:|---|');
  for (const [id, moment] of Object.entries(evaluation.capturePlan || {})) {
    const at = Number.isFinite(moment.atSim) ? `${fmt(moment.atSim, 1)} s` : '—';
    const also = Number.isFinite(moment.alsoAtSim) ? ` and ${fmt(moment.alsoAtSim, 1)} s` : '';
    lines.push(`| \`${id}\` | ${moment.leg || '—'} | ${at}${also} | ${moment.reason} |`);
  }
  lines.push('');

  lines.push('## The session');
  lines.push('');
  const rows = sessionRows(evaluation);
  if (!rows.length) {
    lines.push('No session was attached to this report.');
  } else {
    lines.push('| Leg | Played | Facts |');
    lines.push('|---|---|---|');
    for (const row of rows) lines.push(`| ${row.mode} | ${row.line} | ${row.facts} |`);
    lines.push('');
    if (session.plan) {
      lines.push(`Planned: ${fmt(session.plan.swarmSeconds ?? 0)} s of Swarm and ${fmt(session.plan.adventureSeconds ?? 0)} s of Adventure, cap ${fmt(session.plan.totalSimSeconds ?? 0)} s, seed ${session.seed}, persona ${session.persona}.`);
      lines.push('');
    }
    if (session.stoppedBecause) {
      lines.push(`The session stopped because: ${session.stoppedBecause}.`);
      lines.push('');
    }
    if (session.host) {
      lines.push(`Host: ${session.host.cpus ?? '?'} CPUs, ${session.host.freeMemMiB} MiB free of ${session.host.totalMemMiB} MiB; ${session.host.note}.`);
      lines.push('');
    }
  }

  lines.push('## The first job');
  lines.push('');
  const job = evaluation.machine.firstJob;
  lines.push(job.ok
    ? `PASS — ${job.details}.`
    : `FAIL — ${job.details}.`);
  lines.push('');

  lines.push('## What is wrong or unverified');
  lines.push('');
  const wrong = [];
  for (const leg of (evaluation.session?.legs || [])) {
    if (leg.error) wrong.push(`${leg.mode} leg stopped with an error: ${String(leg.error).split('\n')[0].slice(0, 200)}`);
  }
  if (evaluation.machine.firstJob?.ok !== true) {
    wrong.push(`The Adventure leg did not reach a first job: ${evaluation.machine.firstJob?.details || 'no board reached'}.`);
  }
  for (const row of evaluation.rows) {
    if (row.machine === 'FAIL') wrong.push(`${row.number}. ${row.line} — ${row.machineDetail}`);
    if (row.vision === 'UNCAPTURED') wrong.push(`${row.number}. ${row.line} — no frames captured, so the eye has not checked it.`);
    if (row.vision === 'UNCLEARED') wrong.push(`${row.number}. ${row.line} — ${row.visionDetail}`);
  }
  if (!wrong.length) wrong.push('Nothing machine-checkable failed. The owner still has to tick the card.');
  for (const row of wrong) lines.push(`- ${row}`);
  lines.push('');

  lines.push('## For the owner');
  lines.push('');
  lines.push('Tick or do not. These are the questions the harness cannot answer.');
  lines.push('');
  let n = 0;
  for (const row of evaluation.owner) {
    n += 1;
    lines.push(`${n}. ${row.line}`);
    lines.push(`   - [ ] yes   - [ ] no — ${row.question}`);
  }
  lines.push('');

  lines.push('## How this report was made');
  lines.push('');
  lines.push('- The machine checks read a headless bot session: Swarm rounds 1–3 with an ordinary persona, then Adventure from the opening to the first berth and its job board.');
  lines.push('- The step-time check measures the simulation loop, not a rendered frame. It catches a simulation stall; it does not prove the picture was smooth. The rhythm rubric covers the picture.');
  lines.push('- The owner questions are never answered here. An OWNER line stays OWNER until a person ticks it.');
  lines.push('');
  return lines.join('\n');
}

export function renderJSON(evaluation) {
  return `${JSON.stringify(evaluation, null, 2)}\n`;
}
