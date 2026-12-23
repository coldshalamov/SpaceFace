#!/usr/bin/env node
// Real screen modules + real draft/fitting owners, using the repository's seeded UI bench.
// Not a full gameplay/bootstrap or GPU performance test. No production data is mutated.
// node scripts/check-crucible-preparation-ui.mjs [--out=/tmp/crucible-ui]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { startBenchServer } from './lib/benchServer.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
const out = path.resolve(process.argv.find(a=>a.startsWith('--out='))?.slice(6) || '.devshots/crucible-preparation');
mkdirSync(out, {recursive:true});
const server = await startBenchServer();
let browser;
const errors = [], checks = [];
try {
  const {chromium} = await loadPlaywright();
  browser = await chromium.launch({headless:true, ...(process.env.SF_CHROMIUM ? {executablePath:process.env.SF_CHROMIUM} : {})});
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(String(error)));
  const open = async (shot, size={width:1440,height:900}) => {
    await page.setViewportSize(size);
    await page.goto(`${server.baseUrl}tools/ui-bench.html?screen=${shot}&chrome=0`);
    await page.waitForFunction(()=>window.__BENCH_READY===true);
    await page.locator('.screen').first().waitFor({state:'visible'});
    assert.match(await page.title(), /SpaceFace/);
    assert.ok((await page.locator('body').innerText()).trim());
  };
  const snap = async name => page.screenshot({path:path.join(out,`${name}.png`)});
  const wallet = () => page.evaluate(()=>window.__BENCH_STATE.run.credits);
  await open('crucible-rearm');
  assert.equal(await page.locator('.block-pick').count(), 3);
  checks.push('Foundry Block offers three cards');

  for (const size of [{width:1280,height:720},{width:390,height:844}]) {
    await open('crucible-refit-swarm', size);
    assert.ok(await page.locator('.door-stay:focus').isVisible());
    await page.keyboard.press('Enter');
    assert.ok(await page.locator('.bench-launch:focus').isVisible());
    const before = await wallet();
    const patch = page.locator('.bench-patch');
    await patch.click();
    assert.ok(await wallet() < before);
    const width = await page.locator('.bench-deck').evaluate(e => e.scrollWidth);
    assert.ok(width <= size.width + 1, 'Bench fits the screen');
    await snap('bench-' + size.width);
  }
  checks.push('Stay focuses Launch and a patch spends Scrap');
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({pass:true,checks,errors},null,2));
} finally {
  if(browser) await browser.close();
  await server.close();
}
