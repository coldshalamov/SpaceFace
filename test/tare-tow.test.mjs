import test from 'node:test';
import assert from 'node:assert/strict';
import { enterTare, tickTare } from '../src/features/tare/runtime.js';

const aim = { x: 0, z: -7000 };
const idle = () => ({ moveZ: -1, moveX: 0, aimWorld: aim, pull: false, shove: false, hold: false, rope: false });
const press = tick => {
  const on = tick % 60 === 0;
  return { moveZ: -1, moveX: 0, aimWorld: aim, close: on, pull: on, shove: on, hold: on, rope: on };
};
const wild = { moveZ: 1, moveX: 1, aimWorld: { x: 7000, z: -7000 }, pull: true, shove: true, hold: true, rope: true };

function play(input) {
  const site = enterTare('tow');
  for (let tick = 0; tick < 6000; tick++) {
    tickTare(site, input(tick));
    if (site.climb?.tow?.end != null) break;
  }
  assert.ok(site.climb?.tow, 'tow');
  return site;
}

function untilParted(input) {
  const site = enterTare('tow');
  for (let tick = 0; tick < 6000; tick++) {
    tickTare(site, input(tick));
    if (site.climb?.tow?.parted != null) return { site, next: tick + 1 };
  }
  assert.fail('tow never parted');
}

function film(site) {
  const tow = site.climb.tow;
  return {
    time: site.state.simTime,
    pilot: [site.pilot.pos.x, site.pilot.pos.z, site.pilot.vel.x, site.pilot.vel.z, site.pilot.hull],
    alder: [tow.alder.pos.x, tow.alder.pos.z, tow.alder.vel.x, tow.alder.vel.z],
    parted: tow.parted,
    end: tow.end,
  };
}

test('tow appears after two seconds', () => {
  const site = enterTare('tow');
  for (let tick = 0; tick < 121; tick++) tickTare(site, idle());
  assert.ok(site.climb.tow);
});

test('a missed hook costs time and hull but both finish within the new cut', () => {
  const missed = play(idle), caught = play(press);
  const mt = missed.climb.tow, ct = caught.climb.tow;
  console.log('tow seconds from shortcut', {missed:mt.end, caught:ct.end, losses:ct.spent, idle:mt.spent});
  assert.ok(ct.boot && ct.thrown && ct.core);
  assert.ok(Math.abs(ct.end-ct.parted-1)<1e-7);
  assert.ok(ct.alder.pos.z<caught.pilot.pos.z);
  assert.ok(mt.end != null, 'missed finished');
  assert.ok(ct.end != null, 'caught finished');
  assert.ok(missed.state.simTime < 35, missed.state.simTime.toFixed(2));
  assert.ok(caught.state.simTime < 29, caught.state.simTime.toFixed(2));
  assert.ok(caught.state.simTime < missed.state.simTime,
    `${caught.state.simTime.toFixed(2)} < ${missed.state.simTime.toFixed(2)}`);
  assert.ok(missed.pilot.hull > 0, String(missed.pilot.hull));
  assert.ok(caught.pilot.hull > missed.pilot.hull, `${caught.pilot.hull} > ${missed.pilot.hull}`);
});

test('Alder keeps his velocity 55 ticks after the cable parts and the pilot slows', () => {
  const { site, next } = untilParted(press);
  const tow = site.climb.tow, vx = tow.alder.vel.x, vz = tow.alder.vel.z;
  const speed = Math.hypot(vx, vz);
  assert.ok(speed > 0, String(speed));
  for (let n = 0; n < 55; n++) {
    tickTare(site, press(next + n));
    assert.ok(Math.abs(tow.alder.vel.x - vx) < 1e-6, String(tow.alder.vel.x));
    assert.ok(Math.abs(tow.alder.vel.z - vz) < 1e-6, String(tow.alder.vel.z));
  }
  const slow = Math.hypot(site.pilot.vel.x, site.pilot.vel.z);
  assert.ok(slow < speed, `${slow} < ${speed}`);
});

test('input is locked for the first second after the cable parts', () => {
  const a = untilParted(press), b = untilParted(press);
  for (let n = 0; n < 55; n++) {
    tickTare(a.site, idle());
    tickTare(b.site, wild);
    assert.deepEqual(film(b.site), film(a.site));
  }
});

test('the same tow input leaves the same film on replay', () => {
  assert.deepEqual(film(play(press)), film(play(press)));
});

test('one last hull point survives a completely hands-off flight', () => {
  const site=enterTare('tow');
  site.pilot.hull=1;
  for(let i=0;i<6000 && !site.climb.tow?.end;i++) tickTare(site,{...idle(),moveZ:0});
  assert.ok(site.climb.tow?.end);
  assert.equal(site.pilot.hull,1);
});
