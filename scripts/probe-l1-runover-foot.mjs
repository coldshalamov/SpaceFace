import { mkdirSync, writeFileSync } from 'node:fs';
import { startBenchServer } from './lib/benchServer.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';

const out = process.env.L1_OUT || '.devshots/l1-runover-foot';
mkdirSync(out, { recursive: true });

const server = await startBenchServer();
const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: Number(process.env.L1_W || 1280), height: Number(process.env.L1_H || 720) } });
  await page.goto(`${server.baseUrl}tools/ui-bench.html?screen=pause&chrome=0`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__BENCH_READY === true);
  await page.evaluate(async () => {
    const rules = {
      mode: 'swarm', arenaId: 'madame_kiln', balanceRevision: 'probe', physicsRevision: 'probe',
      scoringRevision: 'probe', difficulty: 'easy', loadoutRules: 'swarm',
      simulationAssistProfile: 'none', simulationSpeedAssist: 1,
    };
    const result = {
      outcome: 'defeat', seed: 4242, ruleset: 'swarm', arenaId: 'madame_kiln', wave: 6, deepestWave: 6,
      highestRoundEntered: 6, lastRoundCleared: 5, wavesCleared: 5, roundThreatBudget: 30,
      roundThreatResolved: 12, remainingEnemies: 18, kills: 31, score: 1240, credits: 88, xp: 640, level: 4,
      picks: [
        { verb: 'Volume', defId: 'wpn_autocannon_m', wave: 2 },
        { verb: 'Pierce', defId: 'wpn_railgun_m', wave: 4 },
        { verb: 'Screen', defId: 'wpn_flak_turret_s', wave: 6 },
      ],
      headline: 'Reaver Corsair killed you on wave 6 from AFT with its Heavy Autocannon M, through the hull.',
      defeat: {
        attacker: 'Reaver Corsair', faction: 'Crimson Reach', weapon: 'Heavy Autocannon M',
        direction: 'AFT', dominantLayer: 'hull', cause: 'Reaver Corsair · Crimson Reach · hull breach',
        fatalSummary: 'Final hit from Reaver Corsair · aft hull breach.',
        vitalsPct: { shield: 0, armor: 0, hull: 0 },
      },
      damageTrail: [
        { attackerId: 9, weaponId: 'wpn_autocannon_m', amount: 18.4, type: 'kinetic' },
        { attackerId: 11, weaponId: 'wpn_pulse_laser_m', amount: 12.2, type: 'energy' },
        { attackerId: 9, weaponId: 'wpn_autocannon_m', amount: 18.4, type: 'kinetic' },
        { attackerId: null, weaponId: null, amount: 7.1, type: 'collision' },
        { attackerId: 9, weaponId: 'wpn_autocannon_m', amount: 17.9, type: 'kinetic' },
      ],
      recordRules: rules,
      cabinetEntryId: 'probe-current',
    };
    const entries = Array.from({ length: 8 }, (_, index) => ({
      id: index === 0 ? 'probe-current' : `probe-other-${index}`,
      recordedAt: new Date(Date.UTC(2026, 11, 4, 20, index)).toISOString(),
      initials: index === 0 ? null : ['ABC', 'DEF', 'GHI', 'JKL', 'MNO', 'PQR', 'STU'][index - 1],
      result: { ...result, cabinetEntryId: undefined, highestRoundEntered: 4 + index, deepestWave: 4 + index,
        wave: 4 + index, score: 1600 - index * 130, roundThreatResolved: 20 - index },
    }));
    entries[0].result = { ...result };
    localStorage.setItem('sf.save.crucible_meta', JSON.stringify({
      fmt: 'spaceface-crucible-meta', schemaVersion: 1, savedAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      data: { schemaVersion: 1, cabinet: { nextId: 9, entries } },
    }));
    const registry = window.BENCH.registry;
    const get = registry.get.bind(registry);
    registry.get = (name) => (name === 'survivalResults'
      ? { lastResult: () => result, resultRevision: () => 1 }
      : get(name));
    await window.BENCH.goto('crucible-results');
  });
  await page.waitForSelector('.sf-cabinet-entry', { timeout: 5000 });
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => {
    window.__measureFoot = () => {
      const plate = document.querySelector('.sf-runover__plate');
      const foot = document.querySelector('.sf-runover__foot');
      const again = document.querySelector('.sf-runover__again');
      const band = document.querySelector('.sf-cabinet-entry');
      const rect = (node) => {
        const r = node?.getBoundingClientRect();
        return r ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height, width: r.width } : null;
      };
      const pr = rect(plate), fr = rect(foot), ar = rect(again), br = rect(band);
      const visibleFootHeight = fr && pr ? Math.max(0, Math.min(fr.bottom, pr.bottom, innerHeight) - Math.max(fr.top, pr.top, 0)) : 0;
      const visibleAgainHeight = ar && pr ? Math.max(0, Math.min(ar.bottom, pr.bottom, innerHeight) - Math.max(ar.top, pr.top, 0)) : 0;
      return {
        viewport: { width: innerWidth, height: innerHeight },
        plate: pr && { ...pr, clientHeight: plate.clientHeight, scrollHeight: plate.scrollHeight, scrollTop: plate.scrollTop },
        foot: fr, again: ar, cabinet: br,
        visibleFootHeight, visibleAgainHeight,
        footVisible: visibleFootHeight >= Math.min(48, fr?.height || 0),
        againVisible: visibleAgainHeight >= Math.min(40, ar?.height || 0),
        footPosition: getComputedStyle(foot).position,
        footBottom: getComputedStyle(foot).bottom,
      };
    };
    return window.__measureFoot();
  });
  await page.screenshot({ path: `${out}/cabinet-foot-after.png` });
  const before = await page.evaluate(() => {
    for (const sheet of document.styleSheets) try { for (let i=sheet.cssRules.length-1;i>=0;i--) if (sheet.cssRules[i].cssText.includes('sf-cabinet-entry')) sheet.deleteRule(i); } catch {}
    document.querySelector('.sf-runover__plate').scrollTop = 0;
    return window.__measureFoot();
  });
  await page.screenshot({ path: `${out}/cabinet-foot-before.png` });
  const measure = { before, after };
  writeFileSync(`${out}/measure.json`, JSON.stringify(measure, null, 2));
  console.log(JSON.stringify(measure));
} finally {
  await browser.close();
  await server.close();
}
