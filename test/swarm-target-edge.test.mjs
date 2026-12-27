import test from 'node:test';
import assert from 'node:assert/strict';
import { startBenchServer } from '../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';

test('Swarm keeps the Tab bearing on the glass until the Wasp is framed or the lock drops', async () => {
  const { chromium } = await loadPlaywright();
  const server = await startBenchServer();
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1540, height: 819 }, deviceScaleFactor: 1.25 });
    page.setDefaultTimeout(90_000);
    await page.goto(`${server.baseUrl}tools/ui-bench.html?screen=crucibleHud&hudState=fight&chrome=0`);
    await page.waitForFunction(() => window.__BENCH_READY);
    const result = await page.evaluate(async () => {
      const { state, bus } = window.BENCH;
      const { crucibleFocus } = await import('/src/ui/crucibleFocus.js');
      const { survivalHud } = await import('/src/ui/survivalHud.js');
      const { tickSelection } = await import('/src/combat/targetSelect.js');
      // The bench mounts the flight HUD without the mode's campaign suppression system.
      state.run.wave = 1;
      crucibleFocus.init({ state, bus });
      crucibleFocus.update(1 / 60, state);
      survivalHud.update(1 / 60, state);
      const player = state.entities.get(state.playerId);
      player.pos = { x: 0, y: 0, z: 0 };
      player.rot = -Math.PI / 2;
      player.mass = 100;
      const wasp = state.entities.get(13); // nearest raider in the fight fixture
      wasp.data.callsign = 'Wasp';
      wasp.mass = 48;
      wasp.pos = { x: 0, y: 0, z: 830 };
      const root = document.getElementById('hud');
      const arrow = root.querySelector('.sf-target-edge');
      const label = arrow.querySelector('.sf-objarrow__label');
      const inside = (el) => {
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return style.display !== 'none' && style.visibility === 'visible' && r.width > 0 && r.height > 0
          && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
      };
      function frame(edge) {
        state.tick++;
        state.simTime += 1 / 60;
        state.input.selectEdges = edge ? [edge] : [];
        tickSelection(state);
        window.__benchHud.frame(1 / 60);
      }
      // Swarm suppresses Adventure's FLYBY. Put a live incoming-mass
      // warning on the same bearing as the selected contact instead.
      bus.emit('ai:telegraph', {
        phase: 'incoming_mass', entityId: wasp.id, targetId: player.id, durationTicks: 600,
      });
      // Empty seen list is the input system's Tab edge when every hostile is outside the frame.
      frame({ kind: 'tab', x: null, z: null, seen: [] });
      for (let i = 0; i <= 48; i++) {
        if (i) frame();
        if (root.dataset.targetId !== String(wasp.id) || !inside(arrow) || !inside(label)
          || !label.textContent.startsWith('TARGET AFT · Wasp')) {
          throw new Error(`frame ${i}: lock ${root.dataset.targetId}, ${getComputedStyle(arrow).display}, ${label.textContent}`);
        }
      }
      const aft = label.textContent;
      const tell = root.querySelector('.sf-tell--INCOMING.is-on');
      if (!tell || !inside(tell)) throw new Error('Swarm must actually paint the incoming warning');
      const warning = tell.getBoundingClientRect();
      const caption = label.getBoundingClientRect();
      const clear = warning.bottom <= caption.top || warning.top >= caption.bottom
        || warning.right <= caption.left || warning.left >= caption.right;
      wasp.pos = { x: 0, y: 0, z: 120 };
      frame();
      const framed = !!root.dataset.targetXy && getComputedStyle(arrow).display === 'none';
      wasp.pos = { x: 2100, y: 0, z: 0 };
      frame();
      const side = inside(arrow) && inside(label) && arrow.dataset.edge === 'right';
      wasp.pos = { x: -2500, y: 0, z: -1490 };
      frame();
      const corner = inside(arrow) && inside(label) && arrow.dataset.edge === 'top';
      wasp.data.callsign = 'Picket of the Outer Mining Company';
      frame();
      const longName = label.textContent;
      frame({ kind: 'clear', x: null, z: null });
      const dropped = !root.dataset.targetId && getComputedStyle(arrow).display === 'none';
      return { aft, clear, framed, side, corner, longName, dropped };
    });
    assert.equal(result.aft, 'TARGET AFT · Wasp', 'no units in a fight: the lock chevron carries no distance');
    assert.ok(result.clear, 'the incoming warning leaves the lock caption readable');
    assert.ok(result.framed, 'the on-screen selection takes over immediately');
    assert.ok(result.side, 'the same lock gets its side arrow back the instant it leaves the frame');
    assert.ok(result.corner, 'the caption stays inside the viewport near a top corner');
    assert.match(result.longName, /Picket .*…$/);
    assert.doesNotMatch(result.longName, /\d+\s*m\b/, 'the lock caption carries no distance in a fight');
    assert.doesNotMatch(result.longName, /LIGHT|HEAVY|HUGE|x\d/, 'the lock caption carries no mass ratio (FX-HUD-FIGHT-TIER)');
    assert.ok(result.dropped, 'clearing the lock removes its arrow immediately');
  } finally {
    await browser?.close();
    await server.close();
  }
});
