import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Color, PerspectiveCamera, Scene } from 'three';
import { WeaponVfxPresenter } from '../src/render/weapons/presenter.js';
import { boltInk, createPlayerWakeReader } from '../src/render/weapons/flightInk.js';
import { flightColorsForEntity, listWeaponRecipes, RIBBON_PROFILE, weaponDrawKey } from '../src/render/weapons/recipes.js';

test('shared linear bolt palette matches each weapon and faction, including neutral', () => {
  for (const recipe of Object.values(listWeaponRecipes())) {
    for (const team of [0, 1, 2, 3, undefined]) {
      const ink = boltInk(recipe, team, false);
      const expected = flightColorsForEntity(recipe, { team });
      assert.equal(ink, boltInk(recipe, team, false));
      assert.equal(ink.head, expected.core);
      assert.equal(ink.tail, expected.sheath);
      assert.ok(ink.core.equals(new Color(expected.core)));
      assert.ok(ink.sheath.equals(new Color(expected.sheath)));
    }
  }
});

test('Adventure rigs and fitted skills stack, and Swarm reads only its own pilot', () => {
  const wake = createPlayerWakeReader();
  const player = { id: 4, data: { fittings: ['wpn_pulse_laser_s', 'mod_bank_shot'] } };
  const state = { playerId: player.id, player: { pilot: { fitted: {} } } };
  const bank = wake(state, player);
  assert.equal(bank.profile, RIBBON_PROFILE.CORD);
  player.data.fittings = ['unique_mirrorjaw_pulse'];
  assert.equal(wake(state, player), bank, 'the salvaged Mirrorjaw carries its bank without a rig');
  state.player.pilot.fitted.gunner_pierce = 1;
  const both = wake(state, player);
  assert.notEqual(both.head, bank.head);
  player.data.fittings = ['wpn_pulse_laser_s'];
  const pierce = wake(state, player);
  assert.equal(pierce.profile, RIBBON_PROFILE.FILAMENT);
  state.run = { kind: 'survival', phase: 'arena', pilot: { nodes: [] } };
  assert.equal(wake(state, player), null);
  state.run.pilot.nodes = ['gunner_bounce', 'gunner_bounce'];
  assert.equal(wake(state, player), bank);
  state.run.modifiers = [['mod_piercing_core', 1]];
  assert.equal(wake(state, player), both);
});

test('only the next player volley picks up a draft, with one bounded wake per shot', t => {
  const player = { id: 4, alive: true, type: 'ship', team: 0, radius: 12, pos: { x: 0, z: 0 },
    data: { fittings: ['wpn_pulse_laser_s'] } };
  const shots = [];
  const state = { playerId: player.id, entities: new Map([[player.id, player]]),
    settings: { video: {}, accessibility: {} }, weaponVfxProjectiles: shots,
    run: { kind: 'survival', phase: 'arena', pilot: { nodes: [] } } };
  const presenter = new WeaponVfxPresenter({ scene: new Scene(), state });
  t.after(() => presenter.dispose());
  const camera = new PerspectiveCamera(50, 16 / 9, .5, 4000);
  camera.position.set(0, 144, 0);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const { ribbons, bolts } = presenter;
  const fire = (id, overrides = {}) => shots.push({
    id, ownerId: player.id, team: 0, alive: true, type: 'projectile', worldEpoch: 5, occupantGeneration: 1,
    pos: { x: -45, y: 0, z: 0 }, latestPos: { x: -45, y: 0, z: 0 }, sweepFrom: { x: -55, y: 0, z: 0 },
    vel: { x: 600, y: 0, z: 0 }, weaponDrawKey: weaponDrawKey('wpn_pulse_laser_s'), ...overrides,
  });
  const step = () => {
    for (const shot of shots) {
      shot.sweepFrom.x = shot.pos.x;
      shot.pos.x = shot.latestPos.x += 10;
    }
    presenter.update(1 / 60, { state, camera, viewportHeight: 720, interpolationAlpha: 1 });
  };
  for (const nodes of [[], ['gunner_bounce'], ['gunner_pierce'], ['gunner_bounce', 'gunner_pierce']]) {
    state.run.pilot.nodes = nodes;
    fire(100 + shots.length);
    step();
  }
  fire(104, { ownerId: 12, team: 1 });
  fire(105, { team: 3 });
  fire(106, { weaponDrawKey: weaponDrawKey('wpn_plasma_cannon_m') });
  fire(107, { goldThread: true });
  fire(108, { ownerId: 12, team: 2 });
  fire(109, { data: { hotStreak: true } });
  fire(110, { hotStreak: true, goldThread: true });
  step();
  step();
  const slot = id => ribbons.byEntity.get(id);
  const head = id => new Color().fromArray(ribbons.colHead, slot(id) * 3).getHex();
  const core = id => new Color().fromBufferAttribute(bolts.color, bolts.byEntity.get(id)).getHex();
  assert.equal(ribbons.byEntity.size, shots.length);
  assert.equal(bolts.byEntity.size, shots.length);
  assert.deepEqual(shots.map(s => head(s.id)), [0xd8f4ff, 0xbd8cff, 0x65fff4, 0x59ecff,
    0xffc08a, 0xffc08a, 0xe8deff, 0xffed86, 0xd8f4ff, 0xffffff, 0xffffff]);
  for (let id = 101; id <= 103; id++) {
    assert.equal(core(id), core(100));
    assert.ok(ribbons.width[slot(id)] <= ribbons.width[slot(100)]);
    assert.equal(ribbons.linger[slot(id)], ribbons.linger[slot(100)]);
  }
  assert.equal(core(107), 0xfff8d6);
  assert.equal(ribbons.profile[slot(106)], RIBBON_PROFILE.BRAID);
  for (const id of [109, 110]) {
    assert.equal(core(id), 0xffffff);
    assert.equal(ribbons.profile[slot(id)], RIBBON_PROFILE.FILAMENT);
    assert.ok(ribbons.linger[slot(id)] <= ribbons.linger[slot(107)]);
  }
  const hotSlot = slot(109);
  shots[9].data.goldThread = true;
  step();
  assert.equal(slot(109), hotSlot, 'a kill keeps the same white wake');
  assert.equal(core(109), 0xffffff);
  shots[9].occupantGeneration++;
  shots[9].data = {};
  shots[0].occupantGeneration++;
  step();
  assert.equal(head(100), head(103));
  assert.equal(head(109), head(103), 'reusing the bolt slot drops the white wake');
});
