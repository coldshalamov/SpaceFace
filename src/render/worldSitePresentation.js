// PQ-017 generic authored World Site presentation controller. This module owns only renderer
// objects attached to verified GLB sockets; it never writes simulation state or authored materials.

import * as THREE from 'three';
import { SECTOR_WONDER_BY_ID } from '../data/sectorWonders.js';
import { recordMountedRootForUnreadyScan } from './pipelineReadiness.js';
import { impairedDutyCycle, worldSiteConditionForStatus } from '../presentation/worldSiteDamageStates.js';

const TAU = Math.PI * 2;
const FULL_A11Y = Object.freeze({ reducedMotion: false, reducedFlash: false });

export function installWorldSitePresentation(root, entity, { THREE_NS = THREE } = {}) {
  const recipe = entity && entity.data && entity.data.worldSitePresentation;
  if (!root || !root.isObject3D || !validRecipe(recipe)) return null;
  const previous = root.userData && root.userData.worldSitePresentationController;
  if (previous && typeof previous.dispose === 'function') previous.dispose();

  const sockets = new Map();
  root.traverse((object) => {
    if (object && object.userData && object.userData.spacefaceSocket && !sockets.has(object.name)) {
      sockets.set(object.name, object);
    }
  });
  const fixtures = [];
  const fixtureById = new Map();
  const missingSockets = [];
  for (const spec of recipe.fixtures) {
    const socket = sockets.get(spec.socketId);
    if (!socket) {
      if (missingSockets.length < 12) missingSockets.push(spec.socketId);
      continue;
    }
    const wonder = spec.id === 'wonder_status' && SECTOR_WONDER_BY_ID[entity.data.worldSiteId];
    const dial = wonder ? wonderBeacon(wonder, spec.radius, THREE_NS) : null;
    const geometry = dial?.geometry ?? fixtureGeometry(spec, THREE_NS);
    if (!geometry) continue;
    const material = new THREE_NS.MeshBasicMaterial({
      color: spec.color,
      transparent: true,
      opacity: spec.opacity,
      depthWrite: false,
      blending: THREE_NS.AdditiveBlending,
      toneMapped: false,
    });
    const mount = new THREE_NS.Group();
    mount.name = `WorldSitePresentation_${spec.id}`;
    // Optional authored-space height places a light at the tip of an existing beacon;
    // its work sensor remains at the original socket and is not a physical collider.
    if (Number.isFinite(spec.height)) mount.position.y = Math.max(-24, Math.min(24, spec.height));
    mount.userData.worldSitePresentationOwned = true;
    mount.userData.animated = true;
    const mesh = new THREE_NS.Mesh(geometry, material);
    mesh.name = `WorldSiteFixture_${spec.id}`;
    mesh.userData.worldSitePresentationFixtureId = spec.id;
    // The lamp belongs to the presented root but its work belongs to a live, separate
    // component. Keep the owner lifetime, never a recyclable component entity id.
    if (spec.componentId && entity.data?.worldSiteId && entity.data?.role === 'world_site_root') {
      mesh.userData.worldSiteFixtureTarget = {
        owner: entity,
        ownerGeneration: entity.occupantGeneration,
        siteId: entity.data.worldSiteId,
        worldObjectId: entity.data.worldObjectId,
        componentId: spec.componentId,
      };
    }
    mesh.renderOrder = 3;
    mount.add(mesh);
    socket.add(mount);
    recordMountedRootForUnreadyScan(mount);
    const fixture = {
      id: spec.id,
      componentId: spec.componentId,
      spec,
      dial,
      socket,
      mount,
      mesh,
      baseOpacity: spec.opacity,
      pulseRate: 0,
      pulseAmplitude: 0,
      rotateRate: 0,
    };
    fixtures.push(fixture);
    fixtureById.set(spec.id, fixture);
  }
  for (const animation of recipe.animations) {
    const fixture = fixtureById.get(animation.targetId);
    if (!fixture) continue;
    if (animation.kind === 'pulse') {
      fixture.pulseRate = animation.rate;
      fixture.pulseAmplitude = animation.amplitude;
    } else if (animation.kind === 'rotate') {
      fixture.rotateRate = animation.rate;
    }
  }

  let disposed = false;
  const controller = {
    update(liveEntity, simTime, a11y = FULL_A11Y) {
      if (disposed) return;
      const projection = liveEntity && liveEntity.data && liveEntity.data.worldSitePresentation || recipe;
      const statuses = projection && projection.componentStatuses || null;
      const time = Number.isFinite(simTime) ? simTime : 0;
      const reducedMotion = !!a11y.reducedMotion;
      const reducedFlash = !!a11y.reducedFlash;
      for (let i = 0; i < fixtures.length; i += 1) {
        const fixture = fixtures[i];
        // PQ-023 family (c): bind the fixture to its OWN component's status. The previous guard
        // tested key existence against a map projectWorldSitePresentation always fills for every
        // component, so it was vacuous and every fixture rendered identically no matter what had
        // failed. Condition is carried by opacity and scale (both survive greyscale and
        // forced-colors) so damage is never a colour-only signal.
        const secured = fixture.dial && projection.stageId === 'secured';
        if (fixture.dial) fixture.dial.show(statuses, projection, fixture.mesh);
        const status = fixture.componentId && statuses ? statuses[fixture.componentId] : null;
        const condition = worldSiteConditionForStatus(status);
        fixture.mount.visible = true;
        // A damaged fixture must not also idle-pulse as if healthy.
        const impaired = condition.stutter > 0;
        const pulse = !secured && !impaired && !reducedMotion && !reducedFlash && fixture.pulseRate > 0
          ? Math.sin(time * fixture.pulseRate * TAU) * fixture.pulseAmplitude
          : 0;
        const duty = impairedDutyCycle(time, condition.stutter, reducedMotion || reducedFlash);
        fixture.mount.scale.setScalar((1 + pulse) * condition.scaleMul);
        const base = reducedFlash
          ? Math.max(0.55, fixture.baseOpacity * 0.82)
          : fixture.baseOpacity * (1 + pulse * 0.38);
        fixture.mesh.material.opacity = base * condition.opacityScale * duty;
        fixture.mount.rotation.y = !reducedMotion && !impaired && fixture.rotateRate > 0
          ? time * fixture.rotateRate
          : 0;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (let i = 0; i < fixtures.length; i += 1) {
        const fixture = fixtures[i];
        fixture.socket.remove(fixture.mount);
        fixture.mesh.geometry.dispose();
        fixture.mesh.material.dispose();
      }
      if (root.userData.worldSitePresentationController === controller) {
        delete root.userData.worldSitePresentationController;
        delete root.userData.disposeWorldSitePresentation;
      }
    },
    diagnostics() {
      return {
        installed: fixtures.length,
        missingSockets: [...new Set(missingSockets)],
        disposed,
      };
    },
  };
  root.userData.worldSitePresentationController = controller;
  root.userData.disposeWorldSitePresentation = () => controller.dispose();
  controller.update(entity, 0, FULL_A11Y);
  return controller;
}

// The six wonders have a single beacon socket, including sites with
// coincident work anchors. Close a segmented collar around that lens in
// operation order. One index range, one draw, no invented work locations.
function wonderBeacon(wonder, radius, T) {
  const operations = wonder.operations;
  const sections = operations.map(op => wonder.payloads.find(part =>
    part.structural && part.componentId === op.componentId)?.id);
  const lens = new T.SphereGeometry(radius * .55, 8, 4);
  const points = Array.from(lens.attributes.position.array);
  const indices = Array.from(lens.index.array);
  const hub = indices.length;
  lens.dispose();
  const pitch = TAU / operations.length;
  for (let i = 0; i < operations.length; i++) {
    const start = points.length / 3;
    for (const fraction of [.045, .5, .955]) {
      const angle = (i + fraction) * pitch;
      const x = Math.sin(angle) * radius, z = Math.cos(angle) * radius;
      for (const [r, y] of [[.73, -.24], [1, -.16], [1, .16], [.73, .24]]) {
        points.push(r * x, y * radius, r * z);
      }
    }
    for (let j = 0; j < 8; j++) {
      const a = start + j, b = j % 4 === 3 ? a - 3 : a + 1;
      indices.push(a, a + 4, b, b, a + 4, b + 4);
    }
    const end = start + 8;
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3,
      end, end + 2, end + 1, end, end + 3, end + 2);
  }
  const stride = (indices.length - hub) / operations.length;
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  geometry.setIndex(indices);
  let lastColor;
  return {
    geometry,
    show(statuses, projection, mesh) {
      let count = 0;
      while (count < operations.length) {
        const op = operations[count];
        if (statuses?.[op.componentId] !== op.to) break;
        count++;
      }
      // The next gap in the collar is the next piece of work. A seam
      // belongs to the section itself. Its clamp is a separate sensor.
      const binding = mesh.userData.worldSiteFixtureTarget;
      if (binding) {
        binding.componentId = operations[count]?.componentId ?? null;
        binding.sectionId = sections[count] ?? null;
      }
      const length = hub + stride * count;
      if (geometry.drawRange.count !== length) geometry.setDrawRange(0, length);
      const color = projection.fixtures?.[0]?.color;
      if (color != null && color !== lastColor) {
        mesh.material.color.setHex(color);
        lastColor = color;
      }
    },
  };
}

function fixtureGeometry(spec, THREE_NS) {
  if (spec.kind === 'status-light') return new THREE_NS.SphereGeometry(spec.radius, 12, 8);
  if (spec.kind === 'ring') return new THREE_NS.TorusGeometry(spec.radius, spec.tube, 8, 24);
  if (spec.kind === 'bar') return new THREE_NS.BoxGeometry(spec.size[0], spec.size[1], spec.size[2]);
  return null;
}

function validRecipe(recipe) {
  return !!recipe && recipe.schemaVersion === 1
    && Array.isArray(recipe.fixtures) && recipe.fixtures.length <= 12
    && Array.isArray(recipe.animations) && recipe.animations.length <= 12;
}

export default installWorldSitePresentation;
