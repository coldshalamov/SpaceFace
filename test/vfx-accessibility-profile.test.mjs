import { DynamicLightPool, EVENT_LIGHT_BUDGET } from '../src/render/dynamicLightPool.js';
import { bindNocturneScene } from '../src/render/nocturne/bridge.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { createBus } from '../src/core/eventBus.js';
import { NpcCableFx } from '../src/render/combat/npcCableFx.js';
import {
  applyFlashAccessibility,
  flashScreenCapSize,
  resolveVfxAccessibilityProfile,
  BIG_FLASH_FRACTION, BIG_FLASHES_PER_SECOND, createFlashBudget,
} from '../src/render/vfxAccessibility.js';
import {
  RIBBON_DISCONTINUITY_MAX_WU,
  RIBBON_NPC_OWNER_CAP,
  eventLightPoolSizeFor,
  resolveMasslineAccessibilityPolicy,
  vfx,
} from '../src/render/vfx.js';

test('event-light shader structure stays invariant across live accessibility and quality settings', () => {
  assert.equal(eventLightPoolSizeFor({ particleQuality: 'high', motionReduce: false }), EVENT_LIGHT_BUDGET);
  assert.equal(eventLightPoolSizeFor({ particleQuality: 'low', motionReduce: false }), EVENT_LIGHT_BUDGET);
  assert.equal(eventLightPoolSizeFor({ particleQuality: 'high', motionReduce: true }), EVENT_LIGHT_BUDGET);
});

test('reduced-flash presentation stays readable without full-screen intensity spikes', () => {
  const full = resolveVfxAccessibilityProfile({ video: {}, accessibility: {} });
  const reduced = resolveVfxAccessibilityProfile({
    video: {},
    accessibility: { flashReduce: true },
  });
  const authored = { life: 0.06, size0: 30, size1: 90, opacity0: 1, opacity1: 0 };
  const fullFlash = applyFlashAccessibility(authored, full);
  const reducedFlash = applyFlashAccessibility(authored, reduced);

  assert.deepEqual(fullFlash, authored);
  assert.ok(reducedFlash.opacity0 <= 0.32);
  assert.ok(reducedFlash.size0 < authored.size0);
  assert.ok(reducedFlash.size1 < authored.size1);
  assert.ok(reducedFlash.life >= 0.1,
    'reduced flashes trade the instantaneous spike for a lower, slightly longer cue');
  assert.equal(reduced.eventLightPeakScale, 0.24);
});

test('the pooled VFX choke points apply reduced-flash policy to every effect family', () => {
  const scene = new THREE.Scene();
  const state = {
    playerId: 1,
    entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 } }]]),
    entityList: [],
    settings: {
      video: { particleQuality: 'high', motionReduce: false, engineTrails: true },
      accessibility: { flashReduce: false },
    },
    render: { scene },
  };
  const bus = createBus();
  const system = Object.create(vfx);
  bindNocturneScene(state.render.scene, new DynamicLightPool(state.render.scene));
  system.init({ state, bus, helpers: {} });

  const normal = system._spawnSprite(0, 0, 0, 0, 0.06, 30, 40, 1, 0, '#ffffff', 0, 0);
  const normalCapped = system._spawnSprite(0, 0, 0, 0, 0.06, 30, 90, 1, 0, '#ffffff', 0, 0);
  system._flashLight({ x: 0, z: 0 }, '#ffffff', 10, 8, 100);
  const normalPeak = system.effectSources()[0].intensity;

  state.settings.accessibility.flashReduce = true;
  const reduced = system._spawnSprite(0, 0, 0, 0, 0.06, 30, 40, 1, 0, '#ffffff', 0, 0);
  const reducedCapped = system._spawnSprite(0, 0, 0, 0, 0.06, 30, 90, 1, 0, '#ffffff', 0, 0);
  const reducedCombustion = system._spawnSprite(4, 0, 0, 0, 0.08, 24, 70, 0.8, 0,
    '#ff6a24', 0, 0, 2.2, 0);
  system._flashLight({ x: 0, z: 0 }, '#ffffff', 10, 8, 100);
  const reducedPeak = system.effectSources()[1].intensity;

  assert.ok(reduced.op0 < normal.op0);
  assert.ok(reduced.size1 < normal.size1);
  assert.equal(normalCapped.size1, flashScreenCapSize(144));
  assert.ok(reducedCapped.size1 < 144 * Math.sqrt(BIG_FLASH_FRACTION),
    'with reduced flashing no flash covers a big part of the picture');
  assert.ok(reducedCapped.size0 < normalCapped.size0);
  assert.ok(reducedCapped.op0 < normalCapped.op0);
  assert.ok(reducedCombustion.op0 <= 0.32,
    'irregular combustion must use the same reduced-flash choke point as generic flash cards');
  assert.ok(reducedCombustion.size1 < 70);
  assert.equal(reducedPeak, normalPeak * 0.24);
});

test('luminous velocity ribbons honor flash, motion, quality, and engine-trail settings live', () => {
  const scene = new THREE.Scene();
  const player = {
    id: 1, type: 'ship', alive: true, radius: 12, rot: 0,
    pos: { x: 0, z: 0 }, vel: { x: 120, z: 0 }, maxSpeed: 120,
    flags: {}, data: {}, _flightFrame: { throttle: 1 },
  };
  const npc = {
    id: 2, type: 'ship', alive: true, radius: 24, rot: 0,
    pos: { x: 0, z: 0 }, vel: { x: 120, z: 0 }, maxSpeed: 120,
    flags: {}, data: { defId: 'ship_ironback' }, _flightFrame: { throttle: 1 },
  };
  const state = {
    playerId: player.id,
    player: { cruise: null, targetId: npc.id },
    entities: new Map([[player.id, player], [npc.id, npc]]),
    entityList: [player, npc],
    settings: {
      video: { particleQuality: 'high', motionReduce: false, engineTrails: true },
      accessibility: { flashReduce: false },
    },
    render: { scene },
  };
  const bus = createBus();
  const system = Object.create(vfx);
  system.init({ state, bus, helpers: {} });

  system._updateRibbonTrails(1 / 60);
  player.pos.x = 12;
  npc.pos.x = 12;
  system._updateRibbonTrails(1 / 30);
  assert.equal(system._ribbonTrails.has(player.id), false,
    'the player never enters _ribbonTrails');
  const trail = system._ribbonTrails.get(npc.id);
  assert.ok(trail && trail.getMesh().visible,
    'the eligible NPC receives a live ordinary-route ribbon');
  const material = trail.getMaterial();
  // Solo trails carry presentation in uniforms; the batched fleet program carries the same
  // values per-vertex in aTrailShade. Read whichever surface the live lane exposes.
  const laneShade = () => {
    const mesh = trail.getMesh();
    if (mesh.name !== 'SF_RibbonTrailBatch') {
      return {
        opacity: material.uniforms.uOpacity.value,
        radiance: material.uniforms.uRadiance.value,
      };
    }
    const shade = mesh.geometry.getAttribute('aTrailShade').array;
    const stats = trail.inspect();
    const base = stats.slot * stats.capacity * 4;
    return { opacity: shade[base], radiance: shade[base + 1] };
  };
  const fullOpacity = laneShade().opacity;
  const fullRadiance = laneShade().radiance;
  assert.ok(fullOpacity > 0.5 && fullRadiance > 1,
    'default presentation keeps a bright HDR filament and colored sheath');

  const rebuildWake = () => {
    npc.pos.x += 2;
    system._updateRibbonTrails(1 / 60);
    npc.pos.x += 12;
    system._updateRibbonTrails(1 / 30);
    assert.equal(trail.getMesh().visible, true, 'boundary reset must reseed into a live wake');
  };
  for (const event of ['ship:appearanceChanged', 'world:playerRelocated', 'save:restoring',
    'sector:exit', 'game:new']) {
    bus.emit(event, event === 'ship:appearanceChanged' ? { id: npc.id } : {});
    assert.equal(trail.getMesh().visible, false, `${event} must clear stale ribbon geometry`);
    assert.equal(trail.inspect().visiblePointCount, 0, `${event} must clear ribbon history`);
    rebuildWake();
  }
  // INF-047: a floating-origin shift re-expresses the committed wake in the new frame — the laid
  // samples are still true, so they are preserved and translated, not cleared.
  const preRebase = trail.inspect();
  const prePos = Float32Array.from(trail.getMesh().geometry.getAttribute('position').array);
  const preTailVertex = Math.max(0, (preRebase.renderedCount - 1) * 6);
  system.reprojectFrame(-4096, 2048);
  const postRebase = trail.inspect();
  assert.equal(trail.getMesh().visible, true,
    'floating-origin shift must preserve the reprojected wake');
  assert.equal(postRebase.visiblePointCount, preRebase.visiblePointCount,
    'floating-origin shift must retain ribbon history');
  assert.equal(postRebase.liveX, preRebase.liveX - 4096,
    'the live nozzle sample must translate by the frame delta');
  assert.equal(postRebase.liveZ, preRebase.liveZ + 2048);
  // Feed the nozzle its shifted pose so the fixture stays in one frame, then both ends of the
  // rebuilt ribbon must sit on the translated samples.
  npc.pos.x -= 4096;
  npc.pos.z += 2048;
  system._updateRibbonTrails(1 / 60);
  const postPos = trail.getMesh().geometry.getAttribute('position').array;
  const postTailVertex = Math.max(0, (trail.inspect().renderedCount - 1) * 6);
  assert.ok(Math.abs(postPos[0] - (prePos[0] - 4096)) < 0.01
    && Math.abs(postPos[2] - (prePos[2] + 2048)) < 0.01,
    'the live head vertex must translate by the frame delta');
  assert.ok(Math.abs(postPos[postTailVertex] - (prePos[preTailVertex] - 4096)) < 0.01
    && Math.abs(postPos[postTailVertex + 2] - (prePos[preTailVertex + 2] + 2048)) < 0.01,
    'the oldest retained vertex must translate by the frame delta');
  // Restore the original frame so the un-shifted nozzle stays consistent below.
  system.reprojectFrame(4096, -2048);
  npc.pos.x += 4096;
  npc.pos.z -= 2048;

  npc.vel.x = 5000;
  npc.pos.x += RIBBON_DISCONTINUITY_MAX_WU * 4;
  system._updateRibbonTrails(0.1);
  assert.equal(trail.getMesh().visible, false,
    'an extreme-speed un-signaled teleport must reseed instead of drawing a screen bridge');
  assert.equal(trail.inspect().visiblePointCount, 1,
    'the production discontinuity ceiling must retain only the current nozzle pose');
  npc.vel.x = 120;
  rebuildWake();

  const reducedFlashShapes = [
    ['accessibility.flashReduce', () => { state.settings.accessibility.flashReduce = true; }],
    ['video.flashReduce', () => { state.settings.video.flashReduce = true; }],
    ['accessibility.reducedFlash', () => { state.settings.accessibility.reducedFlash = true; }],
  ];
  for (const [label, enableReducedFlash] of reducedFlashShapes) {
    state.settings.accessibility.flashReduce = false;
    state.settings.accessibility.reducedFlash = false;
    state.settings.video.flashReduce = false;
    enableReducedFlash();
    player.pos.x += 4;
    system._updateRibbonTrails(1 / 60);
    assert.ok(laneShade().opacity < fullOpacity, `${label} must lower ribbon coverage`);
    assert.ok(laneShade().radiance < fullRadiance,
      `${label} must lower HDR energy without changing trail topology`);
  }
  state.settings.accessibility.reducedFlash = false;

  state.settings.video.engineTrails = false;
  system._updateRibbonTrails(1 / 60);
  assert.equal(trail.getMesh().visible, false, 'engineTrails=false hides and clears the wake immediately');
  assert.equal(trail.inspect().visiblePointCount, 0);

  state.settings.video.engineTrails = true;
  state.settings.video.motionReduce = true;
  system._updateRibbonTrails(1 / 60);
  assert.equal(trail.getMesh().visible, false, 'motionReduce retains compact propulsion without the long wake');

  state.settings.video.motionReduce = false;
  state.settings.video.particleQuality = 'low';
  system._updateRibbonTrails(1 / 60);
  assert.equal(trail.getMesh().visible, false, 'low quality does not leave stale high-quality ribbon geometry');
});

test('dense fleets keep ribbon owners and full NPC history rebuilds bounded', () => {
  const scene = new THREE.Scene();
  const player = {
    id: 1, type: 'ship', alive: true, radius: 12, rot: 0,
    pos: { x: 0, z: 0 }, vel: { x: 120, z: 0 }, maxSpeed: 120,
    flags: {}, data: {}, _flightFrame: { throttle: 1 },
  };
  const npcs = [];
  for (let i = 0; i < RIBBON_NPC_OWNER_CAP * 3; i++) {
    npcs.push({
      id: 100 + i,
      type: 'ship',
      alive: true,
      radius: 24,
      rot: 0,
      pos: { x: 2400 + i * 3, z: 40 },
      vel: { x: 60, z: 0 },
      maxSpeed: 120,
      flags: {},
      data: {},
      _flightFrame: { throttle: 1 },
    });
  }
  const entityList = [player, ...npcs];
  const state = {
    playerId: player.id,
    player: { cruise: null, targetId: npcs[npcs.length - 1].id },
    entities: new Map(entityList.map((e) => [e.id, e])),
    entityList,
    settings: {
      video: { particleQuality: 'high', motionReduce: false, engineTrails: true },
      accessibility: { flashReduce: false },
    },
    render: { scene },
  };
  const system = Object.create(vfx);
  system.init({ state, bus: createBus(), helpers: {} });
  system._trailTierFor = (e, ctx) => (e.id === ctx.targetId ? 'full' : 'reduced');

  const frames = 12;
  for (let frame = 0; frame < frames; frame++) {
    system._trailFrameIndex++;
    for (let i = 0; i < entityList.length; i++) {
      const e = entityList[i];
      e.pos.x += e.vel.x / 60;
    }
    system._updateRibbonTrails(1 / 60);
  }

  let rebuildsBeforeRepeatedToken = 0;
  for (const [id, trail] of system._ribbonTrails) {
    if (id !== player.id && id !== state.player.targetId) {
      rebuildsBeforeRepeatedToken += trail.inspect().fullRebuildCount;
    }
  }
  for (let i = 0; i < entityList.length; i++) entityList[i].pos.x += entityList[i].vel.x / 120;
  system._updateRibbonTrails(1 / 120);
  let rebuildsAfterRepeatedToken = 0;
  for (const [id, trail] of system._ribbonTrails) {
    if (id !== player.id && id !== state.player.targetId) {
      rebuildsAfterRepeatedToken += trail.inspect().fullRebuildCount;
    }
  }
  assert.equal(rebuildsAfterRepeatedToken, rebuildsBeforeRepeatedToken,
    'a high-refresh display frame sharing the same trail tick must not repeat full NPC uploads');

  assert.equal(system._ribbonTrails.has(player.id), false,
    'the player never enters _ribbonTrails');
  assert.ok(system._ribbonTrails.size <= RIBBON_NPC_OWNER_CAP,
    `dense fleet created ${system._ribbonTrails.size} ribbons above the NPC cap`);
  let npcOwners = 0;
  let headSyncs = 0;
  for (const [id, trail] of system._ribbonTrails) {
    if (id === player.id) continue;
    npcOwners++;
    const stats = trail.inspect();
    assert.equal(stats.capacity, 24, 'NPC ribbon capacity must remain fixed');
    if (id === state.player.targetId) {
      assert.ok(stats.fullRebuildCount > Math.ceil(frames / 3),
        'the selected target must retain full-rate presentation inside the fixed owner budget');
    } else {
      assert.ok(stats.fullRebuildCount <= Math.ceil(frames / 3),
        `reduced NPC ${id} rebuilt full history ${stats.fullRebuildCount} times in ${frames} frames`);
      const geo = trail.getMesh().geometry;
      if (trail.getMesh().name === 'SF_RibbonTrailBatch') {
        // Shared-buffer parity: the cadence contract is still a two-vertex head upload, now
        // coalesced into the fleet buffer's single dirty span. Drive one lane's sync in
        // isolation and the published span must be exactly its own head pair — 24 bytes at
        // the lane's slot offset, not the whole pooled buffer.
        geo.attributes.position.updateRanges.length = 0;
        assert.equal(trail.syncHead(0.7, 0.2, 1.5, 1.5), true);
        const range = geo.attributes.position.updateRanges[0];
        const slotBase = stats.slot * stats.capacity * 2;
        assert.equal(range && range.start, slotBase * 3,
          `batched NPC ${id} head sync must publish at its own slot offset`);
        assert.equal(range && range.count, 6,
          `batched NPC ${id} must publish a two-vertex partial upload on repeated trail ticks`);
        assert.equal(range.count * Float32Array.BYTES_PER_ELEMENT, 24,
          `batched NPC ${id} head upload must remain 24 bytes`);
      } else {
        const range = geo.attributes.position.updateRanges[0];
        assert.equal(range && range.count, 6,
          `cadenced NPC ${id} must publish a two-vertex partial upload on repeated trail ticks`);
        assert.equal(range.count * Float32Array.BYTES_PER_ELEMENT, 24,
          `cadenced NPC ${id} head upload must remain 24 bytes`);
      }
    }
    headSyncs += stats.headSyncCount;
    const entity = state.entities.get(id);
    const positions = trail.getMesh().geometry.attributes.position.array;
    const headBase = trail.getMesh().name === 'SF_RibbonTrailBatch'
      ? stats.slot * stats.capacity * 6
      : 0;
    const headX = (positions[headBase] + positions[headBase + 3]) * 0.5;
    const expectedNozzleX = entity.pos.x - entity.radius * 0.88;
    assert.ok(Math.abs(headX - expectedNozzleX) < 5e-4,
      `cadenced NPC ${id} head ${headX} detached from live nozzle ${expectedNozzleX}`);
  }
  assert.equal(npcOwners, RIBBON_NPC_OWNER_CAP,
    'dense fleet must retain exactly the bounded NPC presentation budget');
  assert.ok(system._ribbonTrails.has(state.player.targetId),
    'a late-list selected target must claim the reserved high-fidelity NPC slot');
  assert.ok(headSyncs > 0,
    'cadence-reduced NPC ribbons must use cheap live-head synchronization between rebuilds');
});

test('Massline accessibility freezes rapid motion/pulses while retaining a steady structural read', () => {
  const full = resolveMasslineAccessibilityPolicy({ video: {}, accessibility: {} });
  const motion = resolveMasslineAccessibilityPolicy({
    video: { motionReduce: true },
    accessibility: {},
  });
  const flash = resolveMasslineAccessibilityPolicy({
    video: {},
    accessibility: { flashReduce: true },
  });
  const both = resolveMasslineAccessibilityPolicy({
    video: { motionReduce: true },
    accessibility: { flashReduce: true },
  });

  assert.equal(full.animateMotion, true);
  assert.equal(full.animatePulse, true);
  assert.equal(motion.animateMotion, false);
  assert.equal(motion.animatePulse, false);
  assert.equal(motion.motionAmplitudeScale, 0);
  assert.equal(flash.animateMotion, true,
    'reduced flash may retain non-luminance geometry motion');
  assert.equal(flash.animatePulse, false);
  assert.equal(flash.pulseScale, 0);
  assert.ok(flash.radianceScale > 0 && flash.radianceScale < 1,
    'reduced flash lowers HDR energy without deleting the line');
  assert.ok(flash.opacityScale > 0 && flash.opacityScale < 1,
    'the static cable silhouette remains visible');
  assert.equal(both.animateMotion, false);
  assert.equal(both.animatePulse, false);
  assert.ok(both.radianceScale > 0);
});

test('reduced motion and flash still the player Line and dim it, and leave its shape to tell the load', () => {
  const scene = new THREE.Scene();
  const player = {
    id: 1, alive: true, type: 'ship', radius: 6, rot: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
  };
  const target = {
    id: 2, alive: true, type: 'station', radius: 20,
    pos: { x: 80, z: 0 }, vel: { x: 0, z: 0 }, data: {},
  };
  const tether = {
    active: true,
    targetId: target.id,
    restLength: 70,
    strain: 0,
    load: 0.6,
    phase: 'loaded',
    reeling: false,
  };
  const state = {
    playerId: player.id,
    player: { tether },
    entities: new Map([[player.id, player], [target.id, target]]),
    settings: { video: {}, accessibility: {} },
    simTime: 12,
  };
  const system = Object.create(vfx);
  Object.assign(system, {
    state,
    helpers: { player: () => player },
    _scene: scene,
    _ctmp: new THREE.Color(), _c0: new THREE.Color(), _c1: new THREE.Color(),
    _spawnLocalXZ: {},
    _entityLocalXZ: {},
    _burst: 1,
    _ent: (id) => state.entities.get(id),
    _toLocalXZ(x, z, out) { out.x = x; out.z = z; return out; },
    _bloomRadianceScale: () => 1.4,
    _spawnParticle() {},
    _spawnSprite() {},
  });
  system._initTetherCable();
  const cable = system._tetherCable, u = cable.mesh.material.uniforms;
  const latch = (settings) => {
    state.settings = settings;
    Object.assign(tether, { active: false });
    system._updateTetherCable(1);
    Object.assign(tether, { active: true, load: 0.6, phase: 'loaded', restLength: 70, tensionEstimate: 0 });
    system._updateTetherCable(1 / 60);
    const nicks = [], bends = [], before = cable.ropeFrame.drift;
    for (let i = 0; i < 40; i++) {
      system._updateTetherCable(1 / 60);
      nicks.push(u.uRopeNick.value[0]); bends.push(cable.bow);
    }
    const taut = { light: u.uRopeLight.value[0], cover: u.uRopeCover.value[0], size: cable.core.indexCount };
    tether.tensionEstimate = 1.2; // past its rating
    system._updateTetherCable(1 / 60);
    return { ...taut, nicks, drift: cable.ropeFrame.drift - before, overload: cable.core.indexCount };
  };
  const full = latch({ video: {}, accessibility: {} });
  assert.ok(full.nicks.some(at => at > 0.3 && at < 0.9) && full.drift > 0.5, 'a nick of light and drifting grains by default');
  const reduced = latch({ video: { motionReduce: true }, accessibility: { flashReduce: true } });
  assert.ok(reduced.nicks.every(at => at === -1), 'no travelling light');
  assert.equal(reduced.drift, 0, 'the grains hang still');
  assert.ok(reduced.light < full.light && reduced.cover < full.cover);
  assert.ok(reduced.light > 0 && reduced.cover > 0 && cable.mesh.visible, 'the line itself stays readable');
  assert.ok(reduced.overload > reduced.size, 'the lifted strands say it is about to part without colour or motion');
});

test('the alternate Massline ribbon applies reduced-flash HDR and reduced-motion pulse policy live', () => {
  const makeMaterial = () => ({
    uniforms: {
      uTime: { value: -1 },
      uIntensity: { value: 0 },
      uOpacity: { value: 0 },
      uPulse: { value: -1 },
    },
  });
  const coreMaterial = makeMaterial();
  const haloMaterial = makeMaterial();
  const ribbon = {
    visible: false,
    position: { set() {} },
    rotation: { y: 0 },
    scale: { set() {} },
    userData: {
      energyCore: { material: coreMaterial },
      energyHalo: { material: haloMaterial },
    },
  };
  const player = { id: 1, alive: true, pos: { x: 0, z: 0 } };
  const other = { id: 2, alive: true, pos: { x: 40, z: 0 } };
  const state = {
    playerId: player.id,
    entities: new Map([[player.id, player], [other.id, other]]),
    combat: {
      attachments: {
        byId: {
          incoming: {
            state: 'active',
            ownerId: other.id,
            targetId: player.id,
            masslineTelemetry: { tensionFraction: 0.8 },
            // The line's one load envelope, as attachments.updateTelemetryAndBreak publishes it.
            loadRatio: 1.2,
          },
        },
      },
    },
    settings: { video: {}, accessibility: {} },
  };
  const system = Object.create(vfx);
  Object.assign(system, {
    state,
    _energy: { ribbon },
    _t: 12,
    _spawnLocalXZ: {},
    _bloomRadianceScale: () => 1.4,
    _toLocalXZ(x, z, out) { out.x = x; out.z = z; return out; },
  });

  system._updateEnergyMassline(1 / 60);
  const full = {
    time: coreMaterial.uniforms.uTime.value,
    intensity: coreMaterial.uniforms.uIntensity.value,
    opacity: coreMaterial.uniforms.uOpacity.value,
    pulse: coreMaterial.uniforms.uPulse.value,
  };
  state.settings.video.motionReduce = true;
  state.settings.accessibility.flashReduce = true;
  system._updateEnergyMassline(1 / 60);

  assert.equal(coreMaterial.uniforms.uTime.value, 0);
  assert.equal(coreMaterial.uniforms.uPulse.value, 0);
  assert.ok(coreMaterial.uniforms.uIntensity.value > 0);
  assert.ok(coreMaterial.uniforms.uIntensity.value < full.intensity);
  assert.ok(coreMaterial.uniforms.uOpacity.value > 0);
  assert.ok(coreMaterial.uniforms.uOpacity.value < full.opacity);
  assert.equal(full.time, 12);
  assert.ok(full.pulse > 1);

  // The overload lift reads the line's published envelope, not a second controller ratio.
  state.settings.video.motionReduce = false;
  state.settings.accessibility.flashReduce = false;
  state.combat.attachments.byId.incoming.loadRatio = 0.5;
  system._updateEnergyMassline(1 / 60);
  assert.ok(coreMaterial.uniforms.uIntensity.value < full.intensity,
    'a line back inside its rating drops the overload lift');
});

test('other ships\' ropes redden and fray from the break authority\'s one load envelope', () => {
  const ship = (id, x) => ({ id, type: 'ship', team: 2, alive: true, pos: { x, z: 0 }, vel: { x: 0, z: 0 },
    rot: 0, radius: 8, mass: 20, hull: 100, hullMax: 100, flags: {}, data: {} });
  const entityList = [ship(1, 0), ship(2, -50), ship(3, 50)];
  const state = { mode: 'flight', tick: 60, simTime: 1, playerId: 1, entityList,
    entities: new Map(entityList.map((e) => [e.id, e])), settings: { video: {}, accessibility: {} }, combat: null };
  ensureCombatState(state);
  // Measured tension stays far inside the rating, so only the envelope's stored load can overload.
  const physics = {
    createAttachment: (input) => ({ id: input.attachmentId, attachmentId: input.attachmentId }),
    cutAttachment: () => true,
    setAttachmentReel: () => true,
    getAttachmentTelemetry: () => ({ tension: 40, impulse: 0, yank: 0, restLength: 100, distance: 100 }),
  };
  const attachments = createAttachmentService({ state, catalog: createCombatCatalog(),
    helpers: { combatPhysics: physics }, bus: createBus() });
  const made = attachments.create({ defId: 'tether_standard', ownerId: 2, targetId: 3, controlMode: 'npc_tow',
    sourceWorld: { x: -50, y: 0, z: 0 }, targetWorld: { x: 50, y: 0, z: 0 } });
  assert.equal(made.ok, true, made.reason);
  const link = made.attachment;
  const cables = new NpcCableFx(null, (x, z, out) => Object.assign(out, { x, z }), resolveMasslineAccessibilityPolicy);
  const uniforms = cables.mesh.material.uniforms;
  try {
    attachments.addStoredLoad(link, 0.5);
    state.tick += 1; attachments.updateTelemetryAndBreak();
    cables.update(state);
    assert.equal(cables.mesh.visible, true);
    const calm = uniforms.uRopeColor.value[0].getHex(), whole = cables.surface.vertexCount;
    assert.ok(link.loadRatio > 0.45 && link.loadRatio < 1);
    assert.equal(cables.rope.fray, 0, 'a line inside its rating is whole');
    attachments.addStoredLoad(link, 0.7);
    state.tick += 1; attachments.updateTelemetryAndBreak();
    cables.update(state);
    assert.ok(link.loadRatio > 1, 'the break authority publishes the over-rating envelope');
    assert.ok(uniforms.uRopePull.value[0] < 0.88, 'tension alone would not fray it');
    assert.notEqual(uniforms.uRopeColor.value[0].getHex(), calm, 'over its rating it has reddened');
    assert.ok(cables.surface.vertexCount > whole, 'and strands have lifted off it');
  } finally {
    cables.dispose();
  }
});

// The GPU-aged effects pool keeps the accessibility profile and the
// selected cover budget. The GPU buffers stay resident across preset changes.
test('the GPU effects pool respects reduced motion and the selected screen coverage budget', () => {
  const run = (video) => {
    const player = {
      id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 190, z: 0 }, rot: 0,
      radius: 6, maxSpeed: 200, hull: 100, hullMax: 100, flags: {},
    };
    const state = {
      playerId: 1,
      entities: new Map([[1, player]]),
      entityList: [player],
      mode: 'flight',
      simTime: 1,
      settings: { video: { engineTrails: true, ...video }, accessibility: {} },
      render: { scene: new THREE.Scene(), sectorPalette: { dust: 0x8a7a66 } },
    };
    const system = Object.create(vfx);
    system.init({ state, bus: createBus(), helpers: { player: () => player } });
    for (let k = 0; k < 60; k++) {
      state.simTime += 1 / 60;
      player.pos.x += player.vel.x / 60;
      system._updateHullDustWake();
    }
    const { spawned } = system._leanEffects.families.shard;
    const { coverBudget } = system._leanEffects;
    system.destroy();
    return { spawned, coverBudget };
  };
  const high = run({ qualityPreset: 'high', motionReduce: false });
  const low = run({ qualityPreset: 'low', motionReduce: false });
  const reduced = run({ qualityPreset: 'high', motionReduce: true });
  assert.ok(low.coverBudget > 0 && low.coverBudget < high.coverBudget, 'the preset scales screen coverage');
  assert.ok(reduced.spawned < high.spawned, 'reduced motion thins the wake');
  assert.ok(high.spawned > 0 && low.spawned > 0 && reduced.spawned > 0, 'the wake remains visible');
});

import { installHazardTotemVisuals, updateHazardTotemVisuals, hazardTotemVisualDiagnostics } from '../src/render/vfx/hazardArcVfx.js';

test('low detail retains exact warning rails, held junctions and fixed dose bands under both reductions', () => {
  const bus = createBus(), scene = new THREE.Scene();
  const host = { bus, scene, state: { settings: { video: { particleQuality: 'low' } } } };
  const vf = installHazardTotemVisuals({ build: () => new THREE.Group() });
  const coil = vf.build({ id: 12, data: { hazardTotem: 'arc' } });
  const cask = vf.build({ id: 13, data: { hazardTotem: 'radiation' } });
  scene.add(coil, cask);
  const tick = (now, a11y) => updateHazardTotemVisuals(host, now, .016, a11y);
  tick(1);
  for (const [coilId, reachWu] of [[12, 280], [13, 240]]) {
    bus.emit('hazard:totemMode', { coilId, mode: 'charged', reachWu, latched: true });
  }
  const bands = cask.getObjectByName('hazard-radiation-pulse');
  const { position, color } = bands.geometry.attributes;
  const radii = new Set();
  for (let i = 1; i < position.count; i += 2) {
    radii.add(Math.round(Math.hypot(position.getX(i), position.getZ(i)) * 100));
  }
  assert.deepEqual([...radii], [32, 53, 74, 100]);
  assert.ok(bands.geometry.index.count < position.count * 3, 'inner rails have real gaps');
  for (const still of [false, true]) {
    // renderer.js supplies the world-site flags, separate from the sprite policy.
    const { settings } = host.state;
    settings.video.motionReduce = still;
    settings.accessibility = { flashReduce: !still };
    const options = { reducedMotion: settings.video.motionReduce, reducedFlash: settings.accessibility.flashReduce };
    const start = still ? 2 : 1.1;
    bus.emit('hazard:arcDischarge', { coilId: 12, serial: 42, charged: true,
      segments: [{ ax: 5, az: 6, bx: 120, bz: 76, hop: 0 }] });
    tick(start, options);
    const first = hazardTotemVisualDiagnostics();
    const held = color.array.slice();
    const core = scene.getObjectByName('hazard_arc_fx').children[1].geometry.attributes.position;
    const original = core.array.slice();
    tick(start + .08, options);
    const last = hazardTotemVisualDiagnostics();
    assert.deepEqual(last.junctions, first.junctions);
    assert.equal(last.bolts[0].step, 0);
    assert.equal(last.bolts[0].head === first.bolts[0].head, still);
    assert.deepEqual(core.array.slice(0, 96), original.slice(0, 96));
    assert.equal(core.array.some((n, i) => n !== original[i]), !still);
    assert.equal(bands.scale.x, 240);
    assert.deepEqual(color.array, held);
    assert.ok(held[0] > held[held.length / 2] && held.at(-1) > held[0]);
  }
  const dose = (applied, t) => {
    bus.emit('hazard:doseTick', { coilId: 13, kind: 'radiation', charged: true, hits: [{ applied }] });
    tick(t, {});
    return color.array[0] * bands.material.opacity;
  };
  assert.ok(dose(0, 3) < dose(5, 3));
  bus.emit('game:started', {});
  tick(3.1, {});
  assert.equal(bands.scale.x, 120);
  assert.equal(hazardTotemVisualDiagnostics().liveBolts, 0);
  coil.removeFromParent();
  cask.removeFromParent();
  tick(3.2);
});

test('a pile-up of kills shows at most three big flashes in any second', () => {
  const budget = createFlashBudget();
  const zoom = 200;
  const big = zoom * Math.sqrt(BIG_FLASH_FRACTION);
  let count = 0;
  for (let i = 0; i < 12; i++) if (budget.take(60, zoom, 5 + i / 30) >= big) count += 1;
  assert.equal(count, BIG_FLASHES_PER_SECOND);
  assert.equal(budget.take(10, zoom, 5.4), 10, 'small flashes are never touched');
  assert.equal(budget.take(60, zoom, 6.4), 60, 'a second later the next is whole again');
  assert.equal(budget.take(60, zoom, 0.1), 60, 'a new run starts with a full budget');
  assert.ok(createFlashBudget().take(60, zoom, 1, true) < big, 'reduced flashing has none');
});
