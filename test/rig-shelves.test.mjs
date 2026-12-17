import test from 'node:test';
import assert from 'node:assert/strict';
import { adventureRigShelf, buildSlotList, fits } from '../src/data/rigShelves.js';
import { SHIPS } from '../src/data/ships.js';
import { WEAPONS } from '../src/data/weapons.js';
import { swarmOpeningGuns, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';
import { openSwarmRig } from '../src/ui/screens/rig.js';
import { swarmDoorStarterCards, swarmDoorSheetForStarterId } from '../src/ui/swarmDoorTraits.js';
import { installDom } from './helpers/mini-dom.mjs';

const hullId = 'ship_hornet';
const slots = buildSlotList(SHIPS.find(s => s.id === hullId));
const catalog = new Map(WEAPONS.map(d => [d.id, d]));

test('Rig offers the free armory grant on its actual slot, without the paid tier-one flamethrower', () => {
  const guns = swarmOpeningGuns(hullId);
  assert.deepEqual(guns.map(g => g.defId), ['wpn_autocannon_s', 'wpn_pulse_laser_s', 'wpn_concussion_cannon_s']);
  for (const gun of guns) {
    assert.ok(fits(slots[gun.slotIndex], catalog.get(gun.defId)));
    assert.ok(!('price' in gun));
    const fitted = swarmPlaySetup({ hullId, gunDefId: gun.defId }).retryOpeningEquipment.gun;
    assert.equal(fitted.defId, gun.defId);
    assert.equal(fitted.slotIndex, gun.slotIndex);
  }
});

test('Adventure lists buyable parts, explains wrong mounts and preserves the exact salvaged instance', () => {
  const slot = SHIPS.flatMap(buildSlotList).find(s => s.facing === 'turret' && s.size === 'L');
  const retired = { defId: 'wpn_gravity_marker_s', instanceId: 'from-the-wreck' };
  const { available, held, refused } = adventureRigShelf(slot, catalog,
    [retired, { defId: 'wpn_autocannon_s' }], d => d.id !== 'wpn_concussion_cannon_s');
  assert.ok(available.includes(catalog.get('wpn_flamethrower_s')));
  assert.ok(!available.some(d => d.id === retired.defId || d.id === 'wpn_concussion_cannon_s'));
  assert.ok(refused.includes(catalog.get('wpn_missile_rack_m')));
  assert.equal(held.length, 1);
  assert.equal(held[0].item, retired);
  assert.ok(held[0].accepted);
});

test('openSwarmRig fences held keys, handles refused then accepted fits without replaying close, and restores focus', (t) => {
  const dom = installDom();
  const prevWin = globalThis.window;
  globalThis.window = new EventTarget();
  t.after(() => {
    dom.restore();
    globalThis.window = prevWin;
  });

  const doc = dom.document;
  const host = doc.createElement('div');
  const opener = doc.createElement('button');
  opener.textContent = 'Rig';
  doc.body.append(opener, host);
  opener.focus();

  const { starterId, shipId } = swarmDoorStarterCards()[0];
  const guns = swarmOpeningGuns(shipId);
  let allowFit = false;
  const chosen = [];
  let closes = 0;
  let handle = null;

  handle = openSwarmRig({
    host,
    rig: {
      hullId: shipId,
      sheetFor: (defId) => swarmDoorSheetForStarterId(starterId, defId),
      setPilot: () => {},
    },
    guns,
    value: guns[0].defId,
    choose: (defId) => {
      chosen.push(defId);
      if (!allowFit) return { ok: false, reason: 'Mount locked' };
      return true;
    },
    close: () => {
      closes += 1;
      handle?.dispose();
    },
  });

  const panel = host.querySelector('.sf-rig');
  assert.ok(panel, 'rig dialog mounts');
  assert.equal(panel.dataset.activeSurface, 'rig');
  const gunBtns = guns.map((g) => panel.querySelector(`[data-rig-part="${g.defId}"]`));
  assert.ok(gunBtns[0], 'committed gun button renders');
  assert.ok(doc.activeElement === gunBtns[0], 'initial focus lands on committed gun');
  assert.equal(gunBtns[0].getAttribute('aria-pressed'), 'true');
  assert.match(gunBtns[0].getAttribute('aria-label'), /Fitted.*Free/);
  assert.match(gunBtns[1].getAttribute('aria-label'), /Fit .*Free/);

  // A held Escape or Enter across the opening boundary cannot accept or dismiss Rig.
  const firePanelKey = (type, init) => {
    const ev = {
      type, defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.stopped = true; },
      ...init,
    };
    for (const fn of panel.listeners[type] || []) fn(ev);
    return ev;
  };
  const heldEsc = firePanelKey('keydown', { key: 'Escape', code: 'Escape', repeat: true });
  assert.equal(heldEsc.defaultPrevented, true);
  assert.equal(closes, 0, 'held Escape cannot immediately close Rig');
  const heldEnter = firePanelKey('keydown', { key: 'Enter', code: 'Enter', repeat: true });
  assert.equal(heldEnter.defaultPrevented, true);
  const carriedUp = firePanelKey('keyup', { key: ' ', code: 'Space' });
  assert.equal(carriedUp.defaultPrevented, true, 'carried Space keyup is swallowed');

  // Refused fit stays open, keeps committed gun pressed, and stamps refused state.
  gunBtns[1].click();
  assert.deepEqual(chosen, [guns[1].defId]);
  assert.equal(closes, 0, 'refused fit cannot close Rig');
  assert.equal(panel.dataset.acceptedOutcome, 'refused');
  assert.equal(gunBtns[0].getAttribute('aria-pressed'), 'true');
  assert.equal(gunBtns[1].getAttribute('aria-pressed'), 'false');
  const strip = panel.querySelector('.sf-rig__strip');
  assert.equal(strip.dataset.rigState, 'refused');
  assert.equal(strip.textContent, 'Mount locked');

  // Home/End/Arrow navigation stays inside Rig stops without index < 0 glitches.
  firePanelKey('keydown', { key: 'Home', code: 'Home' });
  assert.equal(doc.activeElement?.textContent, 'Back to setup');
  firePanelKey('keydown', { key: 'ArrowUp', code: 'ArrowUp' });
  assert.ok(doc.activeElement !== panel, 'wrap moves to last portrait stop');

  // Accepted fit commits once and closes; a second click during close cannot replay.
  allowFit = true;
  gunBtns[1].click();
  gunBtns[1].click();
  assert.deepEqual(chosen, [guns[1].defId, guns[1].defId]);
  assert.equal(closes, 1, 'close fires exactly once');
  assert.equal(panel.dataset.acceptedOutcome, 'fitted');
  assert.equal(host.querySelector('.sf-rig'), null, 'rig dialog removed on dispose');
  assert.ok(doc.activeElement === opener, 'focus returns to caller');
});
