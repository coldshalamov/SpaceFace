// NPU lab scene — a standalone dogfight built from the REAL visual building
// blocks: authored ship GLBs through the same visual factory + authored-parts
// path the game uses, the real bloom.js post pipeline, the same lighting mood.
// No game boot, no menus, no sim — a playground substrate that loads instantly.
import * as THREE from 'three';
import { createBloom } from './bloom.js';
import { createVisualFactory } from './visualFactory.js';
import { wrapShipWithAuthoredParts } from './partsLibrary.js';
import { makeShipEntitySpec } from '../systems/ships.js';
import { makeEnemySpawnSpec } from '../systems/enemySpawnSpec.js';
import { defaultShipAppearance } from '../core/shipAppearance.js';
import { ENEMY_TYPES } from '../data/enemies.js';
import { loadModelTruthCensus } from '../data/modelTruth.js';
import {
  makeHullPanelTexture, makeHullNormalMap, makeNoiseTexture, makeGreebleTexture,
} from './canvasTextures.js';
import { configureMaterialLibrary } from './materialLibrary.js';
import { compileScenePipelinesSafely } from './compilePipelinesSafely.js';

configureMaterialLibrary({
  cache: (key, make) => make(),
  hullPanel: (opts) => makeHullPanelTexture(opts),
  greeble: (opts) => makeGreebleTexture(opts),
  noise: (opts) => makeNoiseTexture(opts),
  hullNormal: (opts) => makeHullNormalMap(opts),
  decal: (opts) => makeGreebleTexture({ size: opts.size || 256, seed: opts.seed || 1, density: 0.8 }),
});

function bakeEnvironment(renderer, scene) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
  sky.addColorStop(0, '#0d1a30');
  sky.addColorStop(0.55, '#1a3a5f');
  sky.addColorStop(1, '#0a1220');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < 1600; i++) {
    const x = Math.random() * canvas.width;
    const y = Math.random() * canvas.height;
    const r = Math.random() * 1.3 + 0.2;
    ctx.fillStyle = `rgba(255,255,255,${0.2 + Math.random() * 0.6})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 14; i++) {
    const x = Math.random() * canvas.width;
    const y = canvas.height * (0.25 + Math.random() * 0.5);
    const r = 90 + (i % 4) * 45;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${i % 2 ? 110 : 60},${i % 2 ? 190 : 130},${220},0.65)`);
    g.addColorStop(0.5, `rgba(${i % 2 ? 60 : 30},${i % 2 ? 110 : 70},170,0.3)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMap = pmrem.fromEquirectangular(tex).texture;
  pmrem.dispose();
  scene.environment = envMap;
  // A physical sky sphere: bloom's scene pass does not reliably composite
  // scene.background, so the nebula lives on real geometry instead.
  const skyTex = new THREE.CanvasTexture(canvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(480, 32, 20),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  skyDome.renderOrder = -1000;
  scene.add(skyDome);
  return envMap;
}

function applyEnvMap(root, envMap) {
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    for (const material of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (material.metalness > 0.25 || material.isMeshPhysicalMaterial) {
        material.envMap = envMap;
        material.envMapIntensity = material.metalness > 0.6 ? 0.8 : 0.42;
        material.needsUpdate = true;
      }
    }
  });
}

const ENEMY_IDS = ['wasp_swarmer', 'reaver_pirate', 'corsair_raider', 'bruiser_brawler'];

export async function initScene(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0x030711, 1);
  renderer.shadowMap.enabled = false;
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x050a12, 0.0024);
  const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 600);
  const envMap = bakeEnvironment(renderer, scene);

  await loadModelTruthCensus();
  const visualFactory = createVisualFactory({ renderer });

  function prepareFactoryMesh(root) {
    if (!root) return new THREE.Group();
    if (typeof root.userData.updateLod === 'function') root.userData.updateLod('lod0');
    applyEnvMap(root, envMap);
    root.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.frustumCulled = true;
      }
    });
    return root;
  }

  const bloom = createBloom(renderer, canvas.clientWidth || 960, canvas.clientHeight || 540);
  bloom.setOptions({ enabled: true, strength: 0.5, threshold: 0.72, exposure: 1.55, aces: 1, grain: 0.4, vignette: 0.5 });

  const ambient = new THREE.HemisphereLight(0x889cc8, 0x1a1830, 2.1);
  const key = new THREE.DirectionalLight(0xc5d8ff, 3.1);
  key.position.set(50, 110, 35);
  const rim = new THREE.DirectionalLight(0x3a7aaa, 1.1);
  rim.position.set(-60, 45, -55);
  scene.add(ambient, key, rim);

  // --- Ships ---------------------------------------------------------------
  function buildPlayer() {
    const entity = makeShipEntitySpec('ship_kestrel', {
      team: 0,
      factionId: 'faction_free',
      isPlayer: true,
      appearance: defaultShipAppearance('ship_kestrel'),
    });
    entity.id = 910001;
    const fallback = prepareFactoryMesh(visualFactory.build(entity));
    const mesh = wrapShipWithAuthoredParts(entity, fallback, { releaseMode: true });
    return { mesh, radius: entity.radius || 5 };
  }
  function buildEnemy(id, index) {
    const def = ENEMY_TYPES.find((e) => e.id === id) || ENEMY_TYPES[0];
    const entity = makeEnemySpawnSpec(def.id, 1, { x: 0, z: 0 }, { startedTick: 9200 + index });
    entity.id = 920000 + index;
    const fallback = prepareFactoryMesh(visualFactory.build(entity));
    const mesh = wrapShipWithAuthoredParts(entity, fallback, { releaseMode: true });
    return { mesh, radius: entity.radius || 4 };
  }

  const player = {
    ...buildPlayer(),
    pos: new THREE.Vector3(0, 0, 0),
    heading: 0,
    speed: 42,
    bank: 0,
  };
  scene.add(player.mesh);

  const enemies = [];
  for (let i = 0; i < 3; i++) {
    const built = buildEnemy(ENEMY_IDS[i % ENEMY_IDS.length], i);
    const enemy = {
      ...built,
      pos: new THREE.Vector3(Math.cos(i * 2.1) * 120, 0, Math.sin(i * 2.1) * 120),
      heading: i * 2.1,
      speed: 30 + i * 6,
      orbitDir: i % 2 ? 1 : -1,
      bank: 0,
    };
    enemies.push(enemy);
    scene.add(enemy.mesh);
  }

  // --- Asteroids (real factory meshes) --------------------------------------
  const asteroids = [];
  const astTypes = ['ast_common_rock', 'ast_metallic', 'ast_icy', 'ast_crystalline'];
  for (let i = 0; i < 9; i++) {
    const radius = 3 + (i % 3) * 2;
    const mesh = prepareFactoryMesh(visualFactory.build({
      id: 930000 + i,
      type: 'asteroid',
      radius,
      pos: { x: 0, z: 0 },
      data: { typeId: astTypes[i % astTypes.length] },
    }));
    const angle = (i / 9) * Math.PI * 2;
    mesh.position.set(Math.cos(angle) * (230 + (i % 3) * 70), -14 - (i % 3) * 8, Math.sin(angle) * (230 + (i % 3) * 70));
    mesh.rotation.set(i, i * 2.2, i * 0.7);
    scene.add(mesh);
    asteroids.push({ mesh, spin: 0.05 + (i % 3) * 0.03 });
  }

  // --- Bolts — additive energy projectiles, bloom picks them up -------------
  const boltGeo = new THREE.CapsuleGeometry(0.35, 5, 3, 8);
  boltGeo.rotateX(Math.PI / 2);
  const boltMatPlayer = new THREE.MeshBasicMaterial({
    color: 0x9df2ff, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const boltMatEnemy = new THREE.MeshBasicMaterial({
    color: 0xff9a4a, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const bolts = [];
  function fireBolt(from, heading, hostile) {
    const mesh = new THREE.Mesh(boltGeo, hostile ? boltMatEnemy : boltMatPlayer);
    mesh.position.copy(from.pos);
    mesh.position.y += 1;
    mesh.rotation.z = -heading;
    mesh.rotation.y = heading;
    scene.add(mesh);
    bolts.push({
      mesh,
      vel: new THREE.Vector3(Math.cos(heading) * 160, 0, -Math.sin(heading) * 160),
      life: 1.6,
      hostile,
    });
  }

  // --- Explosions — flash + expanding additive shell + sparks ---------------
  const explosions = [];
  const shellGeo = new THREE.SphereGeometry(1, 18, 12);
  function explode(at, scale = 1) {
    const shell = new THREE.Mesh(shellGeo, new THREE.MeshBasicMaterial({
      color: 0xffc36b, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    shell.position.copy(at);
    scene.add(shell);
    const light = new THREE.PointLight(0xffa640, 60 * scale, 90 * scale, 1.8);
    light.position.copy(at);
    scene.add(light);
    explosions.push({ shell, light, age: 0, scale });
  }

  // --- Choreography ----------------------------------------------------------
  let time = 0;
  let playerFireTimer = 0;
  let enemyFireTimer = 0.8;
  let zoom = 1;
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    zoom = Math.max(0.35, Math.min(6, zoom * (event.deltaY > 0 ? 1.12 : 0.89)));
  }, { passive: false });

  function reset() {
    player.pos.set(0, 0, 0);
    player.heading = 0;
    for (let i = 0; i < enemies.length; i++) {
      enemies[i].pos.set(Math.cos(i * 2.1) * 120, 0, Math.sin(i * 2.1) * 120);
    }
    for (const bolt of bolts) scene.remove(bolt.mesh);
    bolts.length = 0;
  }

  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  const tmp = new THREE.Vector3();

  function steer(ship, targetPos, dt, agility) {
    const desired = Math.atan2(-(targetPos.z - ship.pos.z), targetPos.x - ship.pos.x);
    let diff = desired - ship.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const turn = Math.max(-agility * dt, Math.min(agility * dt, diff));
    ship.heading += turn;
    ship.bank += ((turn / Math.max(dt, 0.001)) * 0.25 - ship.bank) * Math.min(1, dt * 5);
    ship.pos.x += Math.cos(ship.heading) * ship.speed * dt;
    ship.pos.z += -Math.sin(ship.heading) * ship.speed * dt;
    ship.mesh.position.copy(ship.pos);
    ship.mesh.rotation.set(0, ship.heading, ship.bank * 0.6);
  }

  function update(dt) {
    time += dt;
    // Player flies a wide weaving patrol — always moving, always turning.
    tmp.set(Math.cos(time * 0.21) * 130, 0, Math.sin(time * 0.16) * 130);
    steer(player, tmp, dt, 0.9);
    // Enemies pursue the player with individual offsets.
    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      tmp.copy(player.pos);
      tmp.x += Math.cos(time * 0.5 + i * 2.2) * 40 * enemy.orbitDir;
      tmp.z += Math.sin(time * 0.5 + i * 2.2) * 40 * enemy.orbitDir;
      steer(enemy, tmp, dt, 1.15);
      const dist = enemy.pos.distanceTo(player.pos);
      if (dist < 26) {
        explode(enemy.pos, 0.7);
        const angle = Math.random() * Math.PI * 2;
        enemy.pos.set(player.pos.x + Math.cos(angle) * 150, 0, player.pos.z + Math.sin(angle) * 150);
      }
    }
    // Fire control — frequent enough that bolts are usually on screen.
    playerFireTimer -= dt;
    if (playerFireTimer <= 0) {
      playerFireTimer = 0.34;
      fireBolt(player, player.heading + (Math.random() - 0.5) * 0.14, false);
    }
    enemyFireTimer -= dt;
    if (enemyFireTimer <= 0) {
      enemyFireTimer = 0.9;
      const enemy = enemies[Math.floor(Math.random() * enemies.length)];
      if (enemy) fireBolt(enemy, enemy.heading + (Math.random() - 0.5) * 0.2, true);
    }
    // Bolts.
    for (let i = bolts.length - 1; i >= 0; i--) {
      const bolt = bolts[i];
      bolt.mesh.position.addScaledVector(bolt.vel, dt);
      bolt.life -= dt;
      let hit = bolt.life <= 0;
      if (!hit) {
        const targets = bolt.hostile ? [player] : enemies;
        for (const target of targets) {
          if (bolt.mesh.position.distanceToSquared(target.pos) < (target.radius + 2) ** 2) {
            hit = true;
            break;
          }
        }
      }
      if (hit) {
        explode(bolt.mesh.position, bolt.hostile ? 0.8 : 1);
        scene.remove(bolt.mesh);
        bolts.splice(i, 1);
      }
    }
    // Explosions.
    for (let i = explosions.length - 1; i >= 0; i--) {
      const ex = explosions[i];
      ex.age += dt;
      const t = ex.age / 0.85;
      if (t >= 1) {
        scene.remove(ex.shell);
        scene.remove(ex.light);
        ex.shell.material.dispose();
        explosions.splice(i, 1);
        continue;
      }
      const r = (2 + t * 16) * ex.scale;
      ex.shell.scale.setScalar(r);
      ex.shell.material.opacity = 0.9 * (1 - t) * (1 - t);
      ex.light.intensity = 60 * ex.scale * (1 - t);
    }
    for (const asteroid of asteroids) {
      asteroid.mesh.rotation.y += asteroid.spin * dt;
      asteroid.mesh.rotation.x += asteroid.spin * 0.4 * dt;
    }
    // Camera: high chase view, drifting gently, zoomable.
    const back = 95 * zoom;
    const height = 78 * zoom;
    camPos.copy(player.pos);
    camPos.x -= Math.cos(player.heading) * back;
    camPos.z += Math.sin(player.heading) * back;
    camPos.y = height;
    camera.position.lerp(camPos, Math.min(1, dt * 3));
    camLook.copy(player.pos);
    camLook.x += Math.cos(player.heading) * 30;
    camLook.z += -Math.sin(player.heading) * 30;
    camera.lookAt(camLook);
  }

  function resize(width, height, renderScale = 1) {
    const w = Math.max(8, Math.round(width * renderScale));
    const h = Math.max(8, Math.round(height * renderScale));
    renderer.setSize(w, h, false);
    bloom.setSize(w, h);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function render() {
    bloom.render(scene, camera);
  }

  function targets() {
    const list = [{ pos: player.pos, kind: 'player' }];
    for (const enemy of enemies) list.push({ pos: enemy.pos, kind: 'enemy' });
    return list;
  }

  // Admit the authored GLB ships — without this the meshes stay procedural
  // fallbacks. Bounded wait so slow asset IO never strands the playground.
  function requestAuthoredShip(mesh) {
    const request = mesh && mesh.userData && mesh.userData.requestAuthoredUpgrade;
    return typeof request === 'function' ? request(renderer, scene) : null;
  }
  const authoredRequests = [requestAuthoredShip(player.mesh), ...enemies.map((enemy) => requestAuthoredShip(enemy.mesh))]
    .filter(Boolean);
  if (authoredRequests.length) {
    const admissions = Promise.allSettled(authoredRequests);
    await Promise.race([
      admissions,
      new Promise((resolve) => setTimeout(resolve, 9000)),
    ]);
    try {
      await compileScenePipelinesSafely(renderer, scene, camera, scene);
    } catch (_) { /* warmup is best-effort */ }
  }

  return { renderer, scene, camera, bloom, update, render, resize, targets, reset };
}
