// A single flight update owns the projectile sample shared by bolts, trails and seeker tells.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';

const PLAYER_ID = 1;
const DT = 1 / 60;

function makeHarness() {
  const scene = new THREE.Scene();
  const player = {
    id: PLAYER_ID,
    type: 'ship',
    alive: true,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 6,
  };
  const state = {
    playerId: PLAYER_ID,
    mode: 'flight',
    entities: new Map([[PLAYER_ID, player]]),
    entityList: [player],
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      ready: true,
      version: 1,
      projectiles: [],
      ships: [player],
    },
    simTime: 0,
    tick: 0,
    camera: { focus: { x: 0, z: 0 } },
    world: { frameOrigin: { x: 0, z: 0 } },
    settings: {
      video: { particleQuality: 'low', motionReduce: false, engineTrails: false },
      accessibility: { flashReduce: false },
    },
    render: {
      scene,
      camera: new THREE.PerspectiveCamera(),
      viewport: { height: 720 },
      interpolationAlpha: 1,
    },
    player: {},
    fields: { active: [] },
    combat: { entities: {}, statusNextPendingSeq: 0 },
  };
  const bus = createBus();
  const system = Object.create(vfx);
  system.init({
    state,
    bus,
    helpers: {
      player: () => player,
    },
  });
  return { system, state, bus, player };
}


for (const source of ['index', 'picture']) {
  test(`empty projectiles sleep until a new ${source} sample arrives`, t => {
    const { system, state, player } = makeHarness();
    t.after(() => system.destroy?.());
    const presenter = system._weaponPresenter;
    let walks = 0;
    const sync = presenter._syncBolts.bind(presenter);
    presenter._syncBolts = (...args) => { walks++; return sync(...args); };
    function advance(n = 1) {
      for (let i = 0; i < n; i++) {
        state.tick++;
        state.simTime += DT;
        system.update(DT);
      }
    }
    advance(3);
    const settled = walks;
    advance(40);
    assert.equal(walks, settled, 'no projectile walk during idle flight');
    const projectile = { id: 77, ownerId: 1, type: 'projectile', alive: true, pos: { x: 10, z: 0 },
      prevPos: { x: 8, z: 0 }, vel: { x: 200, z: 0 }, data: { weaponId: 'pulse-bolt' } };
    if (source === 'index') {
      state.entityIndex.version++;
      state.entityIndex.projectiles.push(projectile);
      state.entityList.push(projectile);
    } else state.weaponVfxProjectiles = [projectile];
    advance();
    assert.equal(walks, settled + 1);
    assert.equal(presenter.projectileSample.count, 1);
    assert.equal(presenter.projectileSample.rows[0].entity, projectile);
    assert.equal(system._projectileTrailDiag.candidates, 1);
    state.entityIndex.projectiles.length = 0;
    state.entityList = [player];
    if (source === 'index') state.entityIndex.version++;
    else state.weaponVfxProjectiles.length = 0;
    advance();
    assert.equal(presenter.projectileSample.count, 0);
    advance(120);
    const retired = walks;
    advance(3);
    assert.equal(walks, retired, 'the empty sample sleeps again after trails fade');
  });
}
