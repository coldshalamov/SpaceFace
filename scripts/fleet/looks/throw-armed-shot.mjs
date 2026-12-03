// CX-010 gap 4 — photograph a held swing with a throw armed.
//
// The Line is latched to a light body and swung; the armed throw draws the HUD's dashed path to
// the predicted meeting. In the same frame the payload's data-level "if cut now" ghost
// (`payloadReleaseGhost`) is active, so this pair is the honest test of "one prediction at a time":
// the 3D segment must be hidden while the HUD path is up, and visible again when the throw is not
// armed. Real mouse/keyboard input throughout; staging only teleports and heals one hostile.
//
//   node scripts/fleet/game-lock.mjs run -- node scripts/fleet/looks/throw-armed-shot.mjs
import { chromium as rawChromium } from 'playwright';
import { quietChromium } from '../../lib/quietLaunch.mjs';
const chromium = quietChromium(rawChromium);
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const OUT = '.devshots/cx-010';
const PORT = 8166;
const ROUND = 2;
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn(process.execPath, ['server.js', String(PORT)], { cwd: process.cwd(), stdio: 'ignore' });

function readFrame() {
  const s = window.SF && window.SF.state;
  if (!s) return null;
  const t = s.massline2 && s.massline2.throw;
  const svg = document.querySelector('#sf-ml2 svg.ml2-ghost');
  const path = svg && svg.querySelector('.ml2-ghost-path');
  const holders = [window.SF.registry && window.SF.registry.get && window.SF.registry.get('vfx'),
    window.SF.ctx && window.SF.ctx.vfx, window.SF.vfx,
    window.SF.ctx && window.SF.ctx.render && window.SF.ctx.render.vfx];
  let meshVisible = null;
  for (const holder of holders) {
    if (holder && holder._payloadGhost && holder._payloadGhost.mesh) {
      meshVisible = holder._payloadGhost.mesh.visible === true;
      break;
    }
  }
  const ghost = s.player && s.player.masslineTelemetry && s.player.masslineTelemetry.payloadReleaseGhost;
  return {
    simTime: +Number(s.simTime || 0).toFixed(2),
    mode: s.mode,
    tether: s.player && s.player.tether
      ? { active: s.player.tether.active, targetId: s.player.tether.targetId, phase: s.player.tether.phase, load: s.player.tether.load }
      : null,
    throwState: t ? {
      armed: t.armed === true,
      payloadId: t.payloadId,
      aimTargetId: t.aimTargetId,
      solution: t.solution ? {
        valid: t.solution.valid === true,
        onSolution: t.solution.onSolution === true,
        windowOpen: t.solution.windowOpen === true,
        degraded: t.solution.degraded === true,
        predicted: t.solution.predicted || null,
        model: t.solution.model || null,
        timeToSolution: Number.isFinite(t.solution.timeToSolution) ? t.solution.timeToSolution : null,
        windowEnterS: Number.isFinite(t.solution.window?.enterS) ? t.solution.window.enterS : null,
      } : null,
    } : null,
    ghostData: ghost ? { active: ghost.active === true, x1: ghost.x1, z1: ghost.z1 } : null,
    hudArmedPath: {
      display: svg ? getComputedStyle(svg).display : null,
      pathChars: path ? String(path.getAttribute('d') || '').length : 0,
    },
    vfxCutNowMeshVisible: meshVisible,
  };
}

let browser = null;
const receipt = { schema: 'spaceface.cx010.throwArmedShot.v1', round: ROUND, frames: {} };
try {
  await sleep(2500);
  browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on('pageerror', () => {});
  await page.goto(`http://127.0.0.1:${PORT}/?simLane=main&swarmRound=${ROUND}`, { timeout: 120_000 });

  const t0 = Date.now();
  let live = 0;
  while (Date.now() - t0 < 420_000) {
    const ok = page.locator('.sf-confirm__ok');
    if (await ok.first().isVisible().catch(() => false)) await ok.first().click().catch(() => {});
    const launch = page.getByText(/Launch round/i).first();
    if (await launch.isVisible().catch(() => false)) await launch.click({ force: true, timeout: 5000 }).catch(() => {});
    live = await page.evaluate(() => {
      const s = window.SF && window.SF.state;
      if (!s || s.mode !== 'flight') return 0;
      return (s.entityList || []).filter((e) => e && e.alive !== false && e.type === 'ship' && !e.isPlayer && e.team !== 0).length;
    }).catch(() => 0);
    if (live >= 3) break;
    await sleep(1500);
  }
  if (live < 3) throw new Error('fight never went live');

  // Staging only: teleport one light hostile under the cursor and hold it still. No input or event
  // is synthesised here; every press below is a real mouse/keyboard event.
  await page.evaluate(() => {
    window.__aimWorld = () => {
      const s = window.SF.state; const a = s.input && s.input.aimWorld; const me = s.entities.get(s.playerId);
      return a && me ? { x: a.x, z: a.z, mx: me.pos.x, mz: me.pos.z } : null;
    };
    window.__pin = null;
    const pinLoop = () => {
      const pn = window.__pin;
      if (pn) {
        const e = window.SF.state.entities.get(pn.id);
        if (e) {
          const aw = window.SF.state.input && window.SF.state.input.aimWorld;
          e.pos.x = aw ? aw.x : pn.x; e.pos.z = aw ? aw.z : pn.z;
          e.vel.x = 0; e.vel.z = 0;
        }
      }
      requestAnimationFrame(pinLoop);
    };
    requestAnimationFrame(pinLoop);
    window.__stageLight = (at) => {
      const s = window.SF.state;
      const me = s.entities.get(s.playerId);
      const playerMass = Number(me.physicsBody && me.physicsBody.mass) || Number(me.mass) || 1;
      const hs = (s.entityList || []).filter((e) => e && e.alive !== false && e.type === 'ship'
        && !e.isPlayer && e.team !== 0 && e.team !== 2 && !(e.data && e.data.ai && e.data.ai.passive));
      const light = hs.filter((e) => (Number(e.physicsBody && e.physicsBody.mass) || Number(e.mass) || 1) < playerMass * 0.9);
      if (!light.length) return null;
      const target = light[0];
      target.pos.x = at.x; target.pos.z = at.z;
      target.vel.x = 0; target.vel.z = 0;
      if (Number.isFinite(target.hullMax)) target.hull = target.hullMax;
      if (Number.isFinite(target.shieldMax)) target.shield = target.shieldMax;
      if (Number.isFinite(me.hull) && Number.isFinite(me.hullMax)) me.hull = me.hullMax;
      window.__pin = { id: target.id, x: at.x, z: at.z };
      return { id: target.id, mass: Number(target.physicsBody && target.physicsBody.mass) || Number(target.mass) || null, playerMass };
    };
  });
  await page.mouse.click(640, 360);

  // Latch: aim under the pointer, stage the light body there, press RMB, then let go.
  let staged = null;
  for (let tries = 0; tries < 4 && !staged; tries += 1) {
    await page.mouse.move(820, 360, { steps: 3 });
    await sleep(250);
    const point = await page.evaluate(() => window.__aimWorld());
    staged = await page.evaluate((at) => window.__stageLight(at), point);
    if (!staged) { await sleep(800); continue; }
    await page.mouse.down({ button: 'right' });
    await sleep(120);
    await page.mouse.up({ button: 'right' });
    await sleep(900);
    const active = await page.evaluate(() => window.SF.state.player.tether.active === true);
    if (!active) staged = null;
  }
  if (!staged) throw new Error('no light body could be latched');
  await page.evaluate(() => { window.__pin = null; });
  receipt.staged = staged;

  // The armed path is the 'arm' assist's read ("hold and it releases itself"); the default snap
  // assist only arms during a queued tap. Choose arm as a real player would, so the held swing has
  // the path on screen to photograph.
  await page.evaluate(() => {
    window.SF.state.settings.gameplay.masslineReleaseAssist = 'arm';
    window.SF.bus.emit('settings:changed', {
      section: 'gameplay', key: 'masslineReleaseAssist', value: 'arm',
    });
  });

  // Swing under thrust until the line is taut and the payload's own ghost is eligible.
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyD');
  let control = null;
  for (let i = 0; i < 40; i += 1) {
    await sleep(100);
    control = await page.evaluate(readFrame);
    if (control && control.ghostData && control.ghostData.active === true) break;
  }
  await page.keyboard.up('KeyD');
  await sleep(120);
  control = await page.evaluate(readFrame);
  receipt.frames.control = control;
  if (!control || !control.ghostData || control.ghostData.active !== true) {
    throw new Error('the payload release ghost was never eligible; no honest pair to photograph');
  }
  await page.screenshot({ path: join(OUT, 'held-swing-cut-now.png') });

  // Arm the throw: a real held RMB. Arm mode draws the path while held and releases on the next
  // solution, so press when the solution is not on the current tick and photograph immediately.
  await page.mouse.move(520, 300, { steps: 4 });
  let safe = null;
  for (let i = 0; i < 80; i += 1) {
    safe = await page.evaluate(readFrame);
    const sol = safe && safe.throwState && safe.throwState.solution;
    if (safe && safe.throwState && safe.throwState.armed !== true
        && sol && sol.valid === true && sol.onSolution !== true && sol.windowOpen !== true) break;
    await sleep(60);
  }
  receipt.frames.armMoment = safe;
  await page.mouse.down({ button: 'right' });
  let armed = null;
  for (let i = 0; i < 80; i += 1) {
    await sleep(50);
    armed = await page.evaluate(readFrame);
    if (armed && armed.throwState && armed.throwState.armed === true
        && armed.throwState.solution && armed.throwState.solution.valid === true
        && armed.throwState.solution.predicted
        && armed.hudArmedPath.display !== 'none' && armed.hudArmedPath.pathChars > 8) break;
  }
  await page.screenshot({ path: join(OUT, 'held-swing-armed.png') });
  receipt.frames.armed = armed;
  await page.mouse.up({ button: 'right' });
  await page.keyboard.up('KeyW');

  receipt.verdict = {
    ghostEligibleWhileArmed: !!(armed && armed.ghostData && armed.ghostData.active === true),
    armedPathDrawn: !!(armed && armed.hudArmedPath.display !== 'none' && armed.hudArmedPath.pathChars > 8),
    cutNowMeshHidden: !!(armed && armed.vfxCutNowMeshVisible === false),
    cutNowDrawnWhenNotArmed: !!(control && control.vfxCutNowMeshVisible === true),
  };
  writeFileSync(join(OUT, 'held-swing-armed.json'), `${JSON.stringify(receipt, null, 2)}\n`);
  console.log(JSON.stringify(receipt.verdict, null, 2));
  console.log(`shots: ${join(OUT, 'held-swing-cut-now.png')} · ${join(OUT, 'held-swing-armed.png')}`);
} finally {
  try { await browser?.close(); } catch { /* keep the server shutdown below */ }
  try { server.kill(); } catch { /* already gone */ }
}
