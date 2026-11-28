// Lit 3D arena stages for the eight non-Foundry swarm arenas. The Foundry has its own authored
// set (foundrySet.js — untouched here); every other arena used to fight over empty floor. Each
// stage is a compact procedural deck 62 units below the flight plane: no collisions, no sim
// writes, pure presentation. Movers (rings, beacons, searchlights, rollers) advance in frame(dt)
// with zero per-frame allocation, honor motionReduce/flashReduce, and everything owned is
// disposed in dispose().
import * as THREE from 'three';

export const ARENA_STAGE_DECK_Y = -62;

// Palettes are hex triples: [deck, trim, accent-emissive]. Architecture notes ride each row so
// the eight rooms never read as recolors of one another.
export const ARENA_STAGE_SPECS = Object.freeze({
  ceres_belt: Object.freeze({
    label: 'Ceres Mining Belt',
    deck: 0x4a3a28, trim: 0x2e2418, accent: 0xffb347,
    architecture: 'octagonal iron-ochre quarry deck, ore-barge docking ribs, amber perimeter pylons, rotating quarry flood-beacon ring',
  }),
  tethys_hub: Object.freeze({
    label: 'Tethys Exchange',
    deck: 0x1e3a3c, trim: 0x6b5a2e, accent: 0x59d8e8,
    architecture: 'teal-and-brass orbital concourse, concentric transit lane rings, cargo gantry trusses, sweeping customs searchlight arms',
  }),
  lagrange_crucible: Object.freeze({
    label: 'Lagrange Arena',
    deck: 0x232a3a, trim: 0x1a2030, accent: 0x59d8e8,
    architecture: 'slate-cobalt harmonic deck, twin counter-rotating cyan calibration rings, saddle guide rails',
  }),
  cinder_sluice: Object.freeze({
    label: 'Cinder Sluice',
    deck: 0x33241e, trim: 0x1e1410, accent: 0xff6a2a,
    architecture: 'molten slag channel deck, glowing ember central sluice trough, angled heat-baffle blast walls, pulsing furnace underglow bars',
  }),
  cryo_drift: Object.freeze({
    label: 'Cryo Drift',
    deck: 0x2a3844, trim: 0x4a3a28, accent: 0x9adfff,
    architecture: 'split four-quadrant thermal deck — two ice-blue, two amber-steel — with corner frost-condenser pylons',
  }),
  storm_lattice: Object.freeze({
    label: 'Storm Lattice',
    deck: 0x1c2030, trim: 0x12162a, accent: 0x9a6cff,
    architecture: 'dark slate induction floor, violet-cyan conductor busbar cross-lattice, corner coil towers with rhythmic induction rings',
  }),
  asteroid_mill: Object.freeze({
    label: 'Asteroid Mill',
    deck: 0x2e2a26, trim: 0x1a1814, accent: 0xffb347,
    architecture: 'ore-crushing mill floor, dual counter-turning mill-wheel rings recessed below deck, hazard-band perimeter rails',
  }),
  the_hive: Object.freeze({
    label: 'The Hive',
    deck: 0x2a3020, trim: 0x1a2012, accent: 0x6cff9a,
    architecture: 'hexagonal chitinous chamber deck, pulsing brood-green spore vents, curved outer rib arches',
  }),
});

export const STAGE_ARENA_IDS = Object.freeze(Object.keys(ARENA_STAGE_SPECS));

const STAGE_ID_SET = new Set(STAGE_ARENA_IDS);

/**
 * True only when a non-Foundry stage arena is genuinely entered: the explicit swarm arena event,
 * or a sector entry while a survival run is active. The Foundry is never a stage arena.
 */
export function isArenaStageEntry(event, arenaId, runKind = null) {
  if (!STAGE_ID_SET.has(arenaId)) return false;
  return event === 'swarm:arenaEntered' || (event === 'sector:enter' && runKind === 'survival');
}

const DECK_RADIUS = 210;
const TWO_PI = Math.PI * 2;

function std(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color, roughness: opts.roughness ?? 0.82, metalness: opts.metalness ?? 0.34,
    emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.emissiveIntensity ?? 0,
    transparent: opts.transparent === true, opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
  });
}

export function createArenaStageSet(scene, arenaId, opts = {}) {
  const spec = ARENA_STAGE_SPECS[arenaId] || null;
  const root = new THREE.Group();
  root.name = `arena-stage-${arenaId || 'unknown'}`;
  const center = { x: 0, z: 0 };
  const ownedGeometries = [];
  const ownedMaterials = [];
  const movers = [];       // { obj, axis:'y'|'x'|'z', rate, reducedRate }
  const pulsers = [];      // { mat, base, amp, rate, phase }
  const disposables = [];

  function geo(g) { ownedGeometries.push(g); return g; }
  function mat(m) { ownedMaterials.push(m); return m; }
  function mesh(g, m, x = 0, y = 0, z = 0) {
    const me = new THREE.Mesh(geo(g), mat(m));
    me.position.set(x, y, z);
    return me;
  }
  function spin(obj, rate, axis = 'y', reducedRate = rate * 0.25) {
    movers.push({ obj, axis, rate, reducedRate });
  }
  function pulse(material, base, amp, rate, phase = 0) {
    pulsers.push({ mat: material, base, amp, rate, phase });
    material.emissiveIntensity = base;
  }

  const deck = new THREE.Group();
  deck.position.y = ARENA_STAGE_DECK_Y;
  root.add(deck);

  if (spec) {
    const deckMat = mat(std(spec.deck));
    const trimMat = mat(std(spec.trim, { metalness: 0.5 }));
    const accentMat = mat(std(spec.trim, {
      emissive: spec.accent, emissiveIntensity: 0.55, metalness: 0.2, roughness: 0.5,
    }));

    // Every room starts from a broad deck slab and a trim rim; the silhouette (octagonal,
    // hexagonal, round) is per-arena so the floorplan itself reads distinct from above.
    const sides = arenaId === 'ceres_belt' ? 8 : arenaId === 'the_hive' ? 6 : 48;
    const slab = mesh(new THREE.CylinderGeometry(DECK_RADIUS, DECK_RADIUS * 1.02, 6, sides), deckMat, 0, -3, 0);
    deck.add(slab);
    const rim = mesh(new THREE.TorusGeometry(DECK_RADIUS * 0.98, 2.2, 8, sides), trimMat, 0, 0.5, 0);
    rim.rotation.x = Math.PI / 2;
    deck.add(rim);

    if (arenaId === 'ceres_belt') {
      // Ore-barge docking ribs: eight heavy radial spine boxes.
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TWO_PI;
        const rib = mesh(new THREE.BoxGeometry(6, 4, DECK_RADIUS * 0.72), trimMat,
          Math.cos(a) * DECK_RADIUS * 0.36, 1.5, Math.sin(a) * DECK_RADIUS * 0.36);
        rib.rotation.y = -a + Math.PI / 2;
        deck.add(rib);
      }
      // Amber perimeter marker pylons.
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TWO_PI + Math.PI / 8;
        const px = Math.cos(a) * DECK_RADIUS * 0.9;
        const pz = Math.sin(a) * DECK_RADIUS * 0.9;
        deck.add(mesh(new THREE.CylinderGeometry(1.6, 2.2, 26, 6), trimMat, px, 13, pz));
        deck.add(mesh(new THREE.CylinderGeometry(1.9, 1.9, 2.4, 6), accentMat, px, 27, pz));
      }
      // Rotating quarry flood-beacon ring.
      const beaconRing = new THREE.Group();
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TWO_PI;
        beaconRing.add(mesh(new THREE.BoxGeometry(3, 3, 14), accentMat,
          Math.cos(a) * 46, 0, Math.sin(a) * 46));
      }
      beaconRing.position.y = 24;
      deck.add(beaconRing);
      spin(beaconRing, 0.22, 'y', 0.05);
      pulse(accentMat, 0.55, 0.25, 1.4);
    } else if (arenaId === 'tethys_hub') {
      // Concentric transit lane rings.
      for (const [r, tube] of [[0.55, 1.4], [0.75, 1.4]]) {
        const ring = mesh(new THREE.TorusGeometry(DECK_RADIUS * r, tube, 8, 64), accentMat, 0, 0.8, 0);
        ring.rotation.x = Math.PI / 2;
        deck.add(ring);
      }
      // Cargo gantry perimeter trusses.
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TWO_PI;
        const px = Math.cos(a) * DECK_RADIUS * 0.88;
        const pz = Math.sin(a) * DECK_RADIUS * 0.88;
        deck.add(mesh(new THREE.BoxGeometry(4, 30, 4), trimMat, px, 15, pz));
        const arm = mesh(new THREE.BoxGeometry(4, 3, 30), trimMat, px * 0.94, 30, pz * 0.94);
        arm.rotation.y = -a + Math.PI / 2;
        deck.add(arm);
      }
      // Sweeping customs searchlight arms: two slow opposed rotators.
      for (const dir of [1, -1]) {
        const arm = new THREE.Group();
        arm.add(mesh(new THREE.BoxGeometry(DECK_RADIUS * 0.7, 2, 3), accentMat, DECK_RADIUS * 0.35, 0, 0));
        arm.position.y = 34;
        deck.add(arm);
        spin(arm, 0.3 * dir, 'y', 0.08 * dir);
      }
      pulse(accentMat, 0.55, 0.15, 0.9);
    } else if (arenaId === 'lagrange_crucible') {
      // Twin counter-rotating cyan calibration rings flanking the saddle.
      for (const [y, dir] of [[10, 1], [-14, -1]]) {
        const ring = mesh(new THREE.TorusGeometry(DECK_RADIUS * 0.5, 2.6, 10, 64), accentMat, 0, y, 0);
        ring.rotation.x = Math.PI / 2;
        deck.add(ring);
        spin(ring, 0.35 * dir, 'z', 0.09 * dir);
      }
      // Saddle guide rails: two long parallel runners through the middle.
      for (const off of [-30, 30]) {
        deck.add(mesh(new THREE.BoxGeometry(DECK_RADIUS * 1.5, 2.4, 4), trimMat, 0, 1, off));
        deck.add(mesh(new THREE.BoxGeometry(DECK_RADIUS * 1.5, 1.2, 1.6), accentMat, 0, 2.6, off));
      }
      pulse(accentMat, 0.55, 0.3, 0.7);
    } else if (arenaId === 'cinder_sluice') {
      // Glowing ember sluice trough along the flow axis.
      const troughMat = mat(std(0x1e1410, {
        emissive: spec.accent, emissiveIntensity: 1.0, roughness: 0.4, metalness: 0.1,
      }));
      deck.add(mesh(new THREE.BoxGeometry(DECK_RADIUS * 1.7, 3, 16), trimMat, 0, 0.5, 0));
      deck.add(mesh(new THREE.BoxGeometry(DECK_RADIUS * 1.66, 1.6, 9), troughMat, 0, 1.6, 0));
      pulse(troughMat, 1.0, 0.5, 1.8);
      // Angled heat-baffle blast walls.
      for (const side of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const x = -DECK_RADIUS * 0.6 + i * DECK_RADIUS * 0.4;
          const wall = mesh(new THREE.BoxGeometry(10, 22, 3), trimMat, x, 11, side * 40);
          wall.rotation.z = side * 0.35;
          wall.rotation.y = side * 0.2;
          deck.add(wall);
        }
      }
      // Pulsing furnace underglow bars along the sides.
      for (const side of [-1, 1]) {
        for (let i = 0; i < 5; i++) {
          const x = -DECK_RADIUS * 0.7 + i * DECK_RADIUS * 0.35;
          deck.add(mesh(new THREE.BoxGeometry(14, 1.6, 4), accentMat, x, 0.9, side * 68));
        }
      }
      pulse(accentMat, 0.55, 0.45, 2.4, 1.1);
    } else if (arenaId === 'cryo_drift') {
      // Four quadrants: two ice-blue, two amber-steel — the thermal split made visible.
      const iceMat = mat(std(0x3a5a74, { emissive: 0x9adfff, emissiveIntensity: 0.28, roughness: 0.35, metalness: 0.2 }));
      const warmMat = mat(std(0x5a4630, { emissive: 0xffb347, emissiveIntensity: 0.2, roughness: 0.6 }));
      const q = DECK_RADIUS * 0.46;
      const quadSize = DECK_RADIUS * 0.88;
      const quads = [
        [-q / 2, -q / 2, iceMat], [q / 2, q / 2, iceMat],
        [q / 2, -q / 2, warmMat], [-q / 2, q / 2, warmMat],
      ];
      for (const [x, z, m] of quads) {
        deck.add(mesh(new THREE.BoxGeometry(quadSize / 2, 1.6, quadSize / 2), m, x * 1.55, 0.4, z * 1.55));
      }
      // Corner frost-condenser pylons with slow vapor pulse.
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const px = sx * DECK_RADIUS * 0.82;
        const pz = sz * DECK_RADIUS * 0.82;
        deck.add(mesh(new THREE.CylinderGeometry(3, 4.4, 34, 8), trimMat, px, 17, pz));
        deck.add(mesh(new THREE.SphereGeometry(3.2, 10, 8), accentMat, px, 36, pz));
      }
      pulse(accentMat, 0.55, 0.3, 0.8);
    } else if (arenaId === 'storm_lattice') {
      // Conductor busbar cross-lattice: glowing violet bars in a grid.
      const busMat = mat(std(0x12162a, {
        emissive: spec.accent, emissiveIntensity: 0.9, roughness: 0.4, metalness: 0.3,
      }));
      for (let i = -2; i <= 2; i++) {
        const off = i * DECK_RADIUS * 0.32;
        deck.add(mesh(new THREE.BoxGeometry(DECK_RADIUS * 1.6, 1, 2.4), busMat, 0, 0.6, off));
        deck.add(mesh(new THREE.BoxGeometry(2.4, 1, DECK_RADIUS * 1.6), busMat, off, 0.6, 0));
      }
      pulse(busMat, 0.9, 0.5, 2.1);
      // Corner coil towers with rhythmic induction rings.
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const px = sx * DECK_RADIUS * 0.8;
        const pz = sz * DECK_RADIUS * 0.8;
        deck.add(mesh(new THREE.CylinderGeometry(2.4, 3.4, 40, 8), trimMat, px, 20, pz));
        const coil = new THREE.Group();
        for (let k = 0; k < 3; k++) {
          const ringM = mesh(new THREE.TorusGeometry(4.6, 0.9, 6, 18), accentMat, 0, 10 + k * 10, 0);
          ringM.rotation.x = Math.PI / 2;
          coil.add(ringM);
        }
        coil.position.set(px, 0, pz);
        deck.add(coil);
        spin(coil, 0.5 * sx * sz, 'y', 0.12 * sx * sz);
      }
      pulse(accentMat, 0.55, 0.4, 2.1, 0.6);
    } else if (arenaId === 'asteroid_mill') {
      // Dual counter-turning mill-wheel rings recessed below the deck.
      for (const [r, dir] of [[0.42, 1], [0.62, -1]]) {
        const wheel = new THREE.Group();
        const ringM = mesh(new THREE.TorusGeometry(DECK_RADIUS * r, 5, 10, 48), trimMat, 0, 0, 0);
        ringM.rotation.x = Math.PI / 2;
        wheel.add(ringM);
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * TWO_PI;
          const tooth = mesh(new THREE.BoxGeometry(4, 3, 9), accentMat,
            Math.cos(a) * DECK_RADIUS * r, 1.4, Math.sin(a) * DECK_RADIUS * r);
          tooth.rotation.y = -a;
          wheel.add(tooth);
        }
        wheel.position.y = -1.5;
        deck.add(wheel);
        spin(wheel, 0.4 * dir, 'y', 0.1 * dir);
      }
      // Hazard-band safety perimeter rails.
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TWO_PI;
        const px = Math.cos(a) * DECK_RADIUS * 0.92;
        const pz = Math.sin(a) * DECK_RADIUS * 0.92;
        const post = mesh(new THREE.BoxGeometry(2, 9, 2), i % 2 ? accentMat : trimMat, px, 4.5, pz);
        post.rotation.y = -a;
        deck.add(post);
      }
      pulse(accentMat, 0.55, 0.2, 1.2);
    } else if (arenaId === 'the_hive') {
      // Brood-green spore vents around the rim: low domes that breathe.
      const ventMat = mat(std(0x1a2012, {
        emissive: spec.accent, emissiveIntensity: 0.7, roughness: 0.7, metalness: 0.05,
      }));
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TWO_PI;
        const px = Math.cos(a) * DECK_RADIUS * 0.78;
        const pz = Math.sin(a) * DECK_RADIUS * 0.78;
        deck.add(mesh(new THREE.SphereGeometry(5, 10, 6, 0, TWO_PI, 0, Math.PI / 2), ventMat, px, 0.5, pz));
      }
      pulse(ventMat, 0.7, 0.5, 1.1);
      // Curved outer rib arches: tilted half-tori rearing over the deck edge.
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TWO_PI;
        const rib = mesh(new THREE.TorusGeometry(26, 3.2, 8, 20, Math.PI), trimMat,
          Math.cos(a) * DECK_RADIUS * 0.9, 2, Math.sin(a) * DECK_RADIUS * 0.9);
        rib.rotation.y = -a + Math.PI / 2;
        deck.add(rib);
      }
    }

    // 1-2 cheap practicals per room, guarded so a bare mock scene never throws.
    try {
      const glow = new THREE.PointLight(spec.accent, 1.4, DECK_RADIUS * 2.4, 1.8);
      glow.position.set(0, ARENA_STAGE_DECK_Y + 60, 0);
      root.add(glow);
      disposables.push(glow);
      if (opts.practicals !== false && (arenaId === 'cinder_sluice' || arenaId === 'storm_lattice' || arenaId === 'the_hive')) {
        const fill = new THREE.PointLight(0xffffff, 0.5, DECK_RADIUS * 1.8, 2);
        fill.position.set(DECK_RADIUS * 0.4, ARENA_STAGE_DECK_Y + 90, DECK_RADIUS * 0.3);
        root.add(fill);
        disposables.push(fill);
      }
    } catch { /* headless or lightless host: geometry alone still reads */ }
  }

  if (scene && typeof scene.add === 'function') scene.add(root);

  let clockS = 0;
  const stageSet = {
    root,
    center,
    arenaId,
    spec,
    ready: Promise.resolve(),
    frame(dt, frameOpts = {}) {
      const motionReduce = frameOpts.motionReduce === true;
      const flashReduce = frameOpts.flashReduce === true;
      clockS += Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
      for (let i = 0; i < movers.length; i++) {
        const mv = movers[i];
        const rate = motionReduce ? mv.reducedRate : mv.rate;
        if (rate === 0) continue;
        mv.obj.rotation[mv.axis] += rate * (Number.isFinite(dt) ? dt : 0);
      }
      for (let i = 0; i < pulsers.length; i++) {
        const p = pulsers[i];
        // flashReduce locks the emission steady at its base level — no rhythmic brightness.
        p.mat.emissiveIntensity = flashReduce ? p.base
          : p.base + p.amp * Math.sin(clockS * p.rate + p.phase);
      }
      root.position.set(center.x, 0, center.z);
    },
    dispose() {
      if (root.parent && typeof root.parent.remove === 'function') root.parent.remove(root);
      else if (scene && typeof scene.remove === 'function') scene.remove(root);
      for (const g of ownedGeometries) { try { g.dispose(); } catch { /* already disposed */ } }
      for (const m of ownedMaterials) { try { m.dispose(); } catch { /* already disposed */ } }
      ownedGeometries.length = 0;
      ownedMaterials.length = 0;
      movers.length = 0;
      pulsers.length = 0;
    },
  };
  return stageSet;
}
