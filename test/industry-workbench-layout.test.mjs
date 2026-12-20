import test from 'node:test';
import assert from 'node:assert/strict';
import { startBenchServer } from '../scripts/lib/benchServer.mjs';
import { loadPlaywright } from '../scripts/lib/load-playwright.mjs';

test('Industry keeps its selected product and real crafting action reachable in a short berth', {timeout:120000}, async () => {
  const server = await startBenchServer();
  const {chromium} = await loadPlaywright();
  const browser = await chromium.launch({headless:true,args:['--disable-gpu','--disable-webgl']});
  try {
    for (const [name,width,height] of [['Ceres berth',1500,900],['compact',700,600],['desktop',1360,720],['phone',390,844]]) {
      const page = await browser.newPage({viewport:{width,height},reducedMotion:'reduce'});
      await page.goto(`${server.baseUrl}tools/ui-bench.html?screen=station-industry&chrome=0${name==='phone'?'&phone=1':''}`);
      await page.waitForFunction(() => window.__BENCH_READY);
      const select=async id=>{const row=page.locator(`.sx-ind-row[data-bp="${id}"]`); await row.scrollIntoViewIfNeeded(); await row.click();};
      if (name === 'compact') {
        await page.evaluate(() => {
          const s = BENCH.state;
          s.ui.dockedStationId = 'station_forge';
          s.crafting = { queues: { station_forge: { bpId: 'bp_build_pulse_laser_s', total: 20, elapsed: 2 } } };
        });
        await select('bp_refine_alloys');
        const titanium = page.locator('.orr-chain__label').filter({ hasText: 'Titanium Ore' });
        const status = page.locator('.sx-fab-status');
        await status.scrollIntoViewIfNeeded();
        assert.match(await status.innerText(), /Fabricator occupied/);
        const material = await titanium.boundingBox();
        const queued = await status.boundingBox();
        assert.ok(material.y + material.height <= queued.y, 'the compact queue status clears the material labels');
        assert.ok(queued.y > 0 && queued.y + queued.height <= height, 'the queue status scrolls into view');
        await page.close();
        continue;
      }
      if (name === 'Ceres berth') {
        await page.evaluate(() => {
          const s = BENCH.state;
          s.ui.dockedStationId = 'station_ceres';
          s.player.cargo.items = { cmdty_ore_iron: 1, cmdty_fuel_cells: 8, cmdty_alloys: 6 };
          s.economy.markets.station_ceres = { cmdty_ore_iron: { stock: 97 } };
        });
        await select('bp_refine_alloys');
        const titanium = page.locator('.orr-chain__label').filter({ hasText: 'Titanium Ore' });
        await titanium.waitFor({ state: 'visible' });
        assert.match(await titanium.innerText(), /not traded here/i);
        const material = await titanium.boundingBox();
        const note = await page.locator('.sx-fab-notes').boundingBox();
        assert.ok(material.y + material.height <= note.y, `Titanium (${material.y}–${material.y + material.height}) clears the refining note (${note.y})`);
      }
      await page.evaluate(async () => {
        const s=BENCH.state; s.ui.dockedStationId='station_forge';
        // Crafting consumes slots, while the plate reads the derived items map.
        // Load the actual bag so the two surfaces see the same stock.
        const {addCargo}=await import('/src/systems/cargo.js');
        s.player.cargo={items:{},slots:[],slotCount:12,capVolume:250,capMass:60,usedVolume:0,usedMass:0};
        for (const [id, qty] of Object.entries({cmdty_ore_iron:6,cmdty_refined_metals:3,cmdty_silicate:4})) {
          if (addCargo(s,id,qty)!==qty) throw new Error('Cannot load '+id);
        }
        const {crafting}=await import('/src/systems/crafting.js');
        const owner=Object.create(crafting); owner.init({state:s,bus:BENCH.bus,registry:BENCH.registry});
        const get=BENCH.registry.get.bind(BENCH.registry);
        BENCH.registry.get=(name)=>name==='crafting'?owner:get(name);
      });
      await select('bp_build_cargo_net_s');
      assert.match(await page.locator('.orr-chain').innerText(),/Silicate Rock/i);
      assert.match(await page.locator('.orr-chain').innerText(),/Deck Cargo Net S/i);
      // The shipped motion default is Full even on a reduce-OS machine (owner, 2026-09-20; accessibility.js
      // honours the OS hint only under an explicit Follow-system choice), so the product arrives through its
      // entrance animation: it must be visible once that settles.
      await page.waitForFunction(() => [...document.querySelectorAll('.orr-chain__unit')].every(el => getComputedStyle(el.parentElement).opacity === '1'), null, {timeout:4000});
      assert.equal(await page.locator('.sx-fab-status').count(),0,'idle line cannot overlap inputs');
      assert.match(await page.locator('.sx-fab-build').innerText(),/Fabricate/i);
      await select('bp_refine_metals');
      const button=page.locator('.sx-fab-build');
      assert.match(await page.locator('.orr-chain').innerText(),/Refined Metals/i);
      assert.match(await button.getAttribute('aria-label'),/Refine: hold/i);
      await button.scrollIntoViewIfNeeded();
      const rect=await button.boundingBox();
      const hit=await button.evaluate(el=>{const r=el.getBoundingClientRect(), e=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return e===el||el.contains(e);});
      assert.ok(hit && rect.y >= (name==='phone'?47:0) && rect.y+rect.height <= height-(name==='phone'?34:0),`${name} action is reachable within the safe area`);
      await button.focus();
      await page.keyboard.down('Space');
      try {
        await page.waitForFunction(()=>BENCH.state.player.cargo.items.cmdty_ore_iron!==6,null,{timeout:4000});
      } finally { await page.keyboard.up('Space'); }
      const amounts=await page.evaluate(()=>{
        const {items,slots}=BENCH.state.player.cargo;
        return ['cmdty_ore_iron','cmdty_refined_metals'].map(id=>[
          items[id], slots.reduce((n,slot)=>n+(slot?.commodityId===id?slot.qty:0),0),
        ]);
      });
      assert.deepEqual(amounts,[[4,4],[4,4]],`${name}: one hold consumes two iron and grants one refined metal in the bag and on its readout`);
      await page.close();
    }
  } finally { await browser.close(); await server.close(); }
});
