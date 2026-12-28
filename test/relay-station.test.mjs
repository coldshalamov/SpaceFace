import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { yardDrum, yardSpindle, watchGallery, rimLampSeat } from '../src/render/relayStation.js';

const paint = { hull: '#156b77', accent: '#90dcce' };
const tau = 2 * Math.PI;

test('relay shells and both ring variants keep nondegenerate, consistently wound faces', () => {
  for (const piece of [
    yardSpindle(paint, false), yardSpindle(paint, true), watchGallery(),
    yardDrum(800, 60, 28, tau, paint), yardDrum(620, 50, 24, tau, paint),
    yardDrum(800, 60, 28, tau - 50 * Math.PI / 180, paint),
  ]) {
    assert.ok(piece.boundingSphere.radius > 0);
    const { position, color, normal, uv } = piece.attributes;
    assert.equal(position.count, normal.count);
    assert.equal(color.count, position.count);
    assert.equal(piece.index.count % 3, 0);
    for (const a of Object.values(piece.attributes)) {
      assert.equal(a.count, position.count);
      assert.ok(a.array.every(Number.isFinite));
    }
    if (uv) {
      assert.ok(uv.normalized);
      assert.equal(uv.array.BYTES_PER_ELEMENT, 2);
    }
    const read = i => new Vector3().fromBufferAttribute(position, piece.index.getX(i));
    for (let i = 0; i < piece.index.count; i += 3) {
      const a = read(i), b = read(i+1), c = read(i+2);
      const area = b.sub(a).cross(c.sub(a));
      assert.ok(area.lengthSq() > 1e-18, 'nondegenerate triangle ' + i/3);
      assert.ok(area.dot(new Vector3().fromBufferAttribute(normal, piece.index.getX(i))) > 0, 'outward face ' + i/3);
    }
    piece.dispose();
  }
});

test('the open hoop leaves the physical docking corridor clear and both cut faces closed', () => {
  const arc = yardDrum(800, 60, 28, tau - 50 * Math.PI / 180, paint);
  const full = yardDrum(800, 60, 28, tau, paint);
  assert.equal(arc.index.count - full.index.count, 30);
  const p = arc.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const bearing = Math.atan2(p.getY(i), p.getX(i)) + 25 * Math.PI / 180;
    assert.ok(Math.abs(Math.atan2(Math.sin(bearing), Math.cos(bearing))) >= 25 * Math.PI / 180 - 1e-6);
  }
  arc.dispose(); full.dispose();
});

test('the tilted ring clears the deck through a full turn and every hoist has a lens seat', () => {
  const hoop = yardDrum(620, 50, 24, tau, paint);
  const rim = hoop.attributes.position;
  let low = Infinity;
  for (let i = 0; i < rim.count; i++) {
    // The lowest elevation reached by each vertex as local Z turns around the axle.
    const floor = -Math.hypot(rim.getX(i), rim.getY(i)) * Math.sin(.6) - rim.getZ(i) * Math.cos(.6);
    low = Math.min(low, floor);
  }
  assert.ok(low > -.422 && low < -.39, 'bearing needs its clearance under the lower arc');
  const spindle = yardSpindle(paint, false);
  const deckHoists = spindle.userData.parts.find(p => p.name === 'Navigation hoists');
  const positions = spindle.attributes.position;
  for (let n = 0; n < 6; n++) {
    const seat = new Vector3(...rimLampSeat(n));
    let ends = 0;
    for (let i = deckHoists.start; i < deckHoists.start + deckHoists.count; i++) {
      const vertex = new Vector3().fromBufferAttribute(positions, spindle.index.getX(i));
      if (Math.abs(vertex.y - seat.y - .001) < .00001 && vertex.distanceTo(seat) < .023) ends++;
    }
    assert.ok(ends >= 6, 'lamp ' + n + ' ends on a closed cap');
  }
  hoop.dispose();
  spindle.dispose();
});
