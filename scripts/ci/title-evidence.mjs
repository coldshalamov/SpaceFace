// The boot job has one checkout per attempt. Keep the last completed checkpoint if a later
// browser step hangs. Only record facts from the route, never save data, URLs or console text.
import { execFileSync } from 'node:child_process';
import { renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { flightPictureIssue } from './evidence/flight-picture.mjs';
import { join } from 'node:path';
import { withPlaywrightDeadline } from '../lib/playwrightCspPolling.mjs';

// Runs in the page. Preserve the held-key witness, including draft, reverse and failure
// results. Only a proved leg returns true. Keep its starting pose without another poll.
export function readHeldFlight(code) {
  const held = window.__sfTitleKey;
  if (held?.code !== code || held.released) return false;
  if (!held.result) window.__sfSampleTitleKey?.();
  const result = held.result;
  if (result !== true) return result;
  return { key: code, simTime: held.start?.simTime, x: held.start?.x, z: held.start?.z,
    ...(Number.isFinite(held.start?.stop?.distance) && { backedAway: held.start.stop.distance }),
    ...(held.end && { end: held.end }) };
}

// These buttons normally wait for visibility inside click(). Give that same budget
// to the menu and the click together. Only the picture itself is off the clock.
export async function clickMenu(page, button, stage, timeout, evidence) {
  if (evidence) {
    evidence.at(stage);
    const deadline = Date.now() + timeout;
    const ready = await button.waitFor({ state: 'visible', timeout: Math.min(timeout, 10_000) }).then(() => true, () => false);
    timeout = Math.max(1, deadline - Date.now());
    if (ready) await evidence.shot(page, stage);
    else evidence.missing(stage);
  }
  await button.click({ timeout });
}

// A live game can move on between the first keydown and the picture (especially in Swarm).
// This is the scene immediately before capture, not the frame that proved motion.
// `screen` and `veil` say what stood in front of the game, so a dark picture explains itself.
export function readScene() {
  const s = window.SF?.state;
  const pilot = s?.entities?.get(s.playerId);
  const veil = document.getElementById('boot-overlay');
  const hold = document.getElementById('sf-world-hold');
  const style = hold && getComputedStyle(hold);
  let contextLost;
  try { contextLost = document.getElementById('gl-canvas')?.getContext('webgl2')?.isContextLost(); } catch { /* the canvas has another owner */ }
  return {
    screen: document.body?.dataset?.kScreen || null,
    veil: !!veil && !veil.classList.contains('hidden') && getComputedStyle(veil).display !== 'none',
    hold: !!style && style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0,
    contextLost,
    mode: s?.mode, tick: s?.tick, simTime: s?.simTime, wave: s?.run?.wave, phase: s?.run?.phase,
    hull: pilot?.hull, x: pilot?.pos?.x, z: pilot?.pos?.z,
    screensHidden: document.getElementById('screens')?.getAttribute('aria-hidden') === 'true',
  };
}

export function titleEvidence(out, modes, env = process.env) {
  // Local timing probes and overlays retain the original failure-only capture. An overlay
  // may serve different sources from HEAD and must never be attributed to this checkout.
  if (!env.TITLE_TO_FLIGHT_ATTEMPT || env.TITLE_TO_FLIGHT_OVERLAY) return null;
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: new URL('../../', import.meta.url), encoding: 'utf8' }).trim();
  const doors = modes.map(mode => ({ mode, status: 'partial', stage: 'pending', shots: [] }));
  const path = join(out, 'manifest.json');
  function save() {
    const status = doors.some(d => d.status === 'fail') ? 'fail' : doors.every(d => d.status === 'pass') ? 'pass' : 'partial';
    const data = {
      schema: 1, sha, capturedAt: new Date().toISOString(), attempt: Number(env.TITLE_TO_FLIGHT_ATTEMPT),
      runId: env.GITHUB_RUN_ID ?? null, runAttempt: Number(env.GITHUB_RUN_ATTEMPT || 1), status, doors,
    };
    try {
      writeFileSync(path + '.tmp', JSON.stringify(data, null, 2) + '\n');
      renameSync(path + '.tmp', path);
    } catch (error) {
      console.warn(`Could not update the title evidence (${error.code}).`);
    }
  }
  save();
  return doors.map((door, index) => {
    const prefix = modes.indexOf(door.mode) === index ? door.mode : `${door.mode}-${index + 1}`;
    let captureMs = 0, firstFlight;
    async function snap(page, stage, duringMovement = false) {
      const failure = stage === 'failure';
      const file = failure ? `${prefix}.png` : `${prefix}-${stage}.png`;
      const path = join(out, file);
      const started = Date.now();
      try {
        const look = () => withPlaywrightDeadline(2_000, () => new Error('scene timeout'), () => page.evaluate(readScene)).catch(() => null);
        const explained = failure || stage === 'flight';
        let scene = explained ? await look() : undefined;
        await page.screenshot({ path, timeout: failure ? 60_000 : 10_000 });
        // A page too busy to answer is often mounting the very screen in the picture. Ask again
        // now that it has drawn, and say that the answer is from after the picture. A blank picture
        // is asked about twice: a screen can open between the first answer and the picture.
        let later;
        if (scene === null) {
          scene = await look();
          if (scene) scene.after = true;
        }
        const issue = stage === 'flight' && flightPictureIssue(path, scene);
        if (issue && scene && !scene.after) later = await look();
        if (issue) {
          (door.discarded ??= []).push({ stage, issue, duringMovement, scene, later });
          unlinkSync(path);
          if (duringMovement) save();
          else missing(stage);
          return;
        }
        door.shots.push({ stage, file, capturedAt: new Date().toISOString(), scene });
        save();
      } catch {
        if (!duringMovement) missing(stage);
      } finally {
        if (!duringMovement) captureMs += Date.now() - started;
      }
    }
    function missing(stage) {
      (door.missingShots ??= []).push(stage);
      console.warn(`  ${door.mode}: no ${stage} picture`);
      save();
    }
    return {
      get captureMs() { return captureMs; },
      at(stage) { door.stage = stage; save(); },
      /** W was held and the ship did not move. Kept at once, in case the flight never finishes. */
      stopped(stop) { (door.stopped ??= []).push(stop); save(); },
      interrupted(step, flight) {
        // The exception, DOM, console and save diagnostics belong only in the
        // runner log. A reader needs the last flight and its missing proof.
        door.interrupted = { step };
        if (flight) {
          const { wave, tick, time, hull, ships, x, z, held } = flight;
          const pose = held?.start;
          const from = pose && { x: pose.x, z: pose.z, simTime: pose.simTime };
          Object.assign(door.interrupted, { wave, tick, time, hull, ships, x, z, from, ...(flight.near && { near: flight.near }) });
          if (Number.isInteger(held?.samples) && Number.isInteger(held.commanded)) {
            door.interrupted.input = { samples: held.samples, commanded: held.commanded };
          }
          if (['active', 'cleanup', 'draft', 'ended'].includes(flight.phase)) door.interrupted.phase = flight.phase;
        }
        save();
      },
      missing,
      /** Page errors raised after the verdict, while the staged pictures were taken. */
      later(errors) { door.laterErrors = errors; save(); },
      // A staged picture taken after the verdict (evidence/live-moments.mjs). A black screen is what some of these
      // are looking for, so a picture with something wrong is kept and says so, never thrown away. `png` is a frame the
      // browser already drew (evidence/live-powers.mjs): the page has moved on, so it is not asked what was on top.
      async moment(page, stage, facts, timeout = 10_000, png = null) {
        if (door.shots.some(shot => shot.stage === stage)) return;
        const file = `${prefix}-${stage}.png`;
        const path = join(out, file);
        try {
          if (png) writeFileSync(path, png);
          else await page.screenshot({ path, timeout: Math.min(timeout, 10_000) });
          const scene = png ? null
            : await withPlaywrightDeadline(2_000, () => new Error('scene timeout'), () => page.evaluate(readScene)).catch(() => null);
          if (scene) scene.after = true;
          const issue = flightPictureIssue(path, scene);
          door.shots.push({ stage, file, capturedAt: new Date().toISOString(), scene, staged: facts || {}, ...(issue && { issue }) });
          save();
        } catch { missing(stage); }
      },
      // Swarm may be over by the time a software renderer finishes the latency
      // probe. Start on the first real W edge, without delaying input, release
      // or the movement witness. Retry at the usual checkpoint if it was blank.
      beginFlight(page) {
        firstFlight ??= snap(page, 'flight', true);
      },
      async shot(page, stage) {
        if (stage === 'flight' || stage === 'failure') await firstFlight;
        if (door.shots.some(shot => shot.stage === stage) || door.missingShots?.includes(stage)) return;
        await snap(page, stage);
      },
      finish({ ok, seconds, requests, programs, textures, input }, proof, missingFiles = []) {
        // Keep only the status and repository path of refused game files.
        // Browser errors, save routes, origins and query strings stay out.
        const missing = new Set();
        for (const line of missingFiles) {
          const match = /^(\d{3}) https?:\/\/[^/]+\/((?:src|assets|vendor|styles)\/[\w./-]{1,200})(?:[?#]|$)/.exec(line);
          if (match && !match[2].includes('..')) missing.add(match[1] + ' ' + match[2]);
          if (missing.size >= 8) break;
        }
        if (missing.size) door.missingFiles = [...missing];
        door.status = ok ? 'pass' : 'fail';
        if (proof) door.stage = ok ? 'flight' : 'verification';
        Object.assign(door, { seconds, requests, programs, textures, proof });
        if (input) {
          door.input = { status: input.status, rate: input.rate, latencyMs: input.latencyMs };
          // The unavailable branch can contain a raw browser error. Only preserve short reason codes.
          if (input.status !== 'unavailable' && typeof input.reason === 'string' && /^[a-z][a-z0-9-]{1,63}$/.test(input.reason)) {
            door.input.reason = input.reason;
          }
        }
        save();
      },
    };
  });
}
