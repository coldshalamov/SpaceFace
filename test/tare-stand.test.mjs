import test from 'node:test';
import assert from 'node:assert/strict';
import { enterTare, tickTare } from '../src/features/tare/runtime.js';
import { ringCount } from '../src/features/tare/stand.js';

const aim = { x: 0, z: -7000 };
const idle = () => ({ moveZ: -1, moveX: 0, aimWorld: aim, pull: false, shove: false, hold: false, rope: false, fire: false });
const holdingFire = () => ({ ...idle(), fire: true });

function play(input) {
  const site = enterTare('tow');
  let dockMass = null;
  for (let tick = 0; tick < 60 * 130; tick++) {
    tickTare(site, input(tick));
    const st = site.climb?.tow?.stand;
    if (st?.docked != null && dockMass == null) dockMass = site.pilot.mass;
    if (st?.ignition != null) break;
  }
  const tow = site.climb?.tow, stand = tow?.stand;
  assert.ok(tow, 'tow');
  assert.ok(stand, 'stand');
  assert.ok(stand.ignition != null, 'ignition');
  return { site, tow, stand, dockMass };
}

test('ring lamps and closing speeds follow mass and time', () => {
  const one = ringCount(1.9, 0);
  assert.equal(one.lamps, 1);
  assert.equal(ringCount(2, 0).lamps, 2);
  assert.ok(Number.isInteger(one.lamps) && Number.isInteger(one.closed));
  for (const mass of [1.9, 2, 4.9]) {
    for (const seconds of [0, 1.5, 24, 1000]) {
      const r = ringCount(mass, seconds);
      assert.ok(Number.isInteger(r.lamps), `${mass}t ${seconds}s lamps`);
      assert.ok(Number.isInteger(r.closed), `${mass}t ${seconds}s closed`);
      assert.equal(r.closed, 0, `${mass}t ${seconds}s`);
    }
  }
  for (const mass of [5, 50]) {
    const r = ringCount(mass, 1.5);
    assert.ok(Number.isInteger(r.closed), `${mass}t closed`);
    assert.equal(r.closed, 12, `${mass}t at 1.5s`);
  }
  for (const mass of [50.1, 51]) {
    const early = ringCount(mass, 1.5);
    assert.ok(Number.isInteger(early.lamps) && Number.isInteger(early.closed), `${mass}t early`);
    assert.ok(early.closed < 12, `${mass}t at 1.5s closed ${early.closed}`);
    const late = ringCount(mass, 24);
    assert.ok(Number.isInteger(late.closed), `${mass}t late`);
    assert.equal(late.closed, 12, `${mass}t at 24s`);
  }
});

test('the stand follows the tow, timestamps blue to ignition and docks at eighteen tonnes', () => {
  const { tow, stand, dockMass } = play(() => holdingFire());
  assert.ok(tow.end);
  assert.ok(stand);
  for (const key of ['blue', 'blind', 'docked', 'ignition']) {
    assert.ok(Number.isFinite(stand[key]), `${key} ${stand[key]}`);
  }
  assert.ok(stand.blue < stand.blind && stand.blind < stand.docked && stand.docked < stand.ignition,
    [stand.blue, stand.blind, stand.docked, stand.ignition].join(' < '));
  assert.equal(dockMass, 18);
  console.log('ship',stand.start,stand.arrival,stand.docked,stand.ignition);
});

test('idle reaches ignition within 130 s after two missed starts and holding fire is sooner', () => {
  const calm = play(() => idle());
  const eager = play(() => holdingFire());
  const a = calm.stand, b = eager.stand;
  assert.equal(a.misses, 2);
  console.log('idle',a.start,a.arrival,a.docked,a.ignition);
  for (const [name, s] of [['idle', a], ['fire', b]]) {
    for (const key of ['docked', 'cough', 'shake', 'ignition']) {
      assert.ok(Number.isFinite(s[key]), `${name} ${key} ${s[key]}`);
    }
    assert.ok(s.docked < s.cough && s.cough < s.shake && s.shake < s.ignition,
      `${name} ` + [s.docked, s.cough, s.shake, s.ignition].join(' < '));
  }
  const wake = a.ignition - a.docked;
  assert.ok(wake >= 7.9 && wake <= 8.1, `idle wake ${wake}`);
  const z=calm.site.pilot.pos.z;
  for(let i=0;i<120;i++) tickTare(calm.site,idle());
  assert.ok(calm.site.pilot.pos.z<z-6);
  assert.ok(Number.isFinite(calm.site.pilot.rot));
  assert.ok(a.graze>a.ignition && a.runner.at!==null);
  for(let i=0;i<70;i++) tickTare(calm.site,idle());
  assert.ok(a.title>a.graze);
  const from = 0;
  assert.ok(a.ignition - from <= 130, `${a.ignition - from} <= 130`);
  assert.ok(b.ignition < a.ignition, `${b.ignition} < ${a.ignition}`);
});

test('two sling taps leave one more reach for 019 before the count', () => {
  const {site,stand:s}=play(i=>({...idle(),rope:[1980,2088,2178].includes(i)}));
  assert.ok(s.cast<s.release && s.release<s.reach && s.reach<s.arrival);
  for(let i=0;i<190;i++) tickTare(site,idle());
  assert.ok(s.graze<s.clear && s.title-s.clear>1);
  console.log('film',s.cast,s.release,s.reach,s.arrival,s.blue,s.blind,s.docked,s.ignition,s.graze,s.clear,s.title);
});
