// Offline renderer calibration. Run through game-lock. No game entry, input or save store.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';

const model = 'assets/ships/release/render-packages/hull-starter/render.glb';
const origin = 'http://127.0.0.1';
const arms = ['shipped', 'stock', 'nodes-gl', 'nodes-gpu'];
const picks = process.argv.slice(2);
if (picks.some(p => !arms.includes(p)) || new Set(picks).size !== picks.length) {
  throw Error('Choose unique arms from ' + arms.join(' '));
}
const scratch = '.devshots/render-port';
mkdirSync(scratch, { recursive: true });
const out = mkdtempSync(join(scratch, 'hull-'));
console.log('Hull only, no frame-rate inference. SHA256', createHash('sha256').update(readFileSync(model)).digest('hex').slice(0, 16), out);

// The browser cannot reach a network or mix two copies of Three. Each import map lives in a fresh page.
async function calibrate(browser, arm) {
  const shipped = arm === 'shipped';
  const core = shipped ? '/vendor/' : '/node_modules/three/build/';
  const addons = shipped ? '/vendor/addons/' : '/node_modules/three/examples/jsm/';
  const imports = { three: core + 'three.module.js', 'three/addons/': addons };
  if (arm.startsWith('nodes-')) Object.assign(imports, {
    'three/webgpu': core + 'three.webgpu.js', 'three/tsl': core + 'three.tsl.js',
  });
  const page = await browser.newPage({ viewport: { width: 384, height: 288 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text() + ' ' + msg.location().url); });
  try {
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      const p = url.pathname;
      if (url.origin !== origin) return route.abort();
      if (url.protocol === 'blob:') return route.continue();
      if (p === '/') return route.fulfill({ contentType: 'text/html', body:
        '<link rel="icon" href="data:,"><style>body{margin:0}</style><script type="importmap">' + JSON.stringify({ imports }) + '</script><canvas></canvas>' });
      const image = /^\/assets\/ships\/release\/render-packages\/_shared\/images\/[a-f0-9]{64}\.ktx2$/.test(p);
      if (!image && p !== '/' + model && !([core, addons].some(prefix => p.startsWith(prefix))
        && /^[\w./-]+\.(js|wasm)$/.test(p))) { errors.push("blocked " + p); return route.abort(); }
      return route.fulfill({ path: p.slice(1) });
    });
    await page.goto(origin);
    const result = await page.evaluate(async ({ arm, addons, model }) => {
      const nodes = arm.startsWith('nodes-');
      const T = nodes ? await import('three/webgpu') : await import('three');
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
      const { KTX2Loader } = await import('three/addons/loaders/KTX2Loader.js');
      const canvas = document.querySelector('canvas');
      const renderer = nodes
        ? new T.WebGPURenderer({ canvas, antialias: false, forceWebGL: arm === 'nodes-gl' })
        : new T.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
      if (nodes) await renderer.init();
      const gpu = renderer.backend?.isWebGPUBackend === true;
      if (gpu !== (arm === 'nodes-gpu')) return { mismatch: true, gpu };
      renderer.setSize(384, 288);
      const ktx = new KTX2Loader().setTranscoderPath(addons + 'libs/basis/').setWorkerLimit(1);
      ktx.detectSupport(renderer);
      const { scene: hull } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx).loadAsync(model);
      const scene = new T.Scene();
      scene.background = new T.Color(0x131924);
      const key = new T.DirectionalLight(0xfff7ed, 2.4);
      key.position.set(4, 7, 2);
      scene.add(hull, key, new T.HemisphereLight(0xd1efff, 0x9d8ba8, 1.5));
      const sphere = new T.Box3().setFromObject(hull, true).getBoundingSphere(new T.Sphere());
      const camera = new T.PerspectiveCamera(39, 4 / 3, sphere.radius * .05, sphere.radius * 12);
      camera.position.set(2, 2.7, 1.6).setLength(sphere.radius * 3.35).add(sphere.center);
      camera.lookAt(sphere.center);
      let meshes = 0, triangles = 0, mapped = 0;
      hull.traverse(obj => {
        if (!obj.isMesh) return;
        meshes++;
        triangles += (obj.geometry.index ?? obj.geometry.attributes.position).count / 3;
        if (obj.material.map) mapped++;
      });
      if (!meshes || !(triangles > 0) || !mapped) throw Error('missing hull geometry or textures');
      for (let i = 0; i < 2; i++) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        renderer.render(scene, camera);
      }
      ktx.dispose();
      const info = renderer.backend?.device?.adapterInfo;
      const adapter = info ? [info.vendor, info.architecture].filter(Boolean).join('/') : '';
      return { revision: T.REVISION, gpu, meshes, triangles, mapped, adapter };
    }, { arm, addons, model });
    if (!result.mismatch && result.revision !== (shipped ? '184' : '186')) throw Error('unexpected Three revision ' + result.revision);
    if (result.mismatch) throw Error('requested backend unavailable, got ' + (result.gpu ? 'WebGPU' : 'WebGL'));
    const bytes = await page.screenshot({ path: join(out, arm + '.png') });
    const { data } = PNG.sync.read(bytes);
    let painted = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (Math.abs(data[i] - data[0]) + Math.abs(data[i+1] - data[1]) + Math.abs(data[i+2] - data[2]) > 12) painted++;
    }
    if (errors.length || painted < 1024) throw Error(errors[0] || 'empty hull frame');
    console.log(arm, 'r' + result.revision, result.gpu ? 'WebGPU' : 'WebGL2', result.meshes, 'meshes,',
      result.triangles, 'triangles,', result.mapped, 'textured,', painted, 'foreground pixels', result.adapter);
    return [result.meshes, result.triangles, result.mapped].join('/');
  } finally { await page.close(); }
}

const channel = process.env.SF_PORT_CHANNEL || (existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe') ? 'chrome' : undefined);
const browser = await chromium.launch({ channel });
const ran = [];
try {
  let first;
  for (const arm of picks.length ? picks : arms) {
    let timer;
    try {
      const signature = await Promise.race([calibrate(browser, arm), new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('30s arm timeout')), 30000);
      })]);
      ran.push(arm);
      first ??= signature;
      if (signature !== first) throw Error('geometry or map counts differ across arms');
    } catch (error) {
      console.error(arm, String(error.message).split('\n')[0].slice(0, 220));
      process.exitCode = 1;
      if (error.message.includes('arm timeout')) break;
    } finally { clearTimeout(timer); }
  }
} finally { await browser.close(); }

// Score adjacent pairs to locate drift and compare the two endpoints.
const compare = fileURLToPath(new URL('./pixels.mjs', import.meta.url));
function score(a, b) {
  const check = spawnSync(process.execPath, [compare, join(out, a + '.png'), join(out, b + '.png')], { encoding: 'utf8' });
  if (check.error) throw check.error;
  console.log(a + ' -> ' + b, (check.stdout || check.stderr).trim());
  if (check.status !== 0) process.exitCode = 1;
}
for (let i = 1; i < ran.length; i++) score(ran[i-1], ran[i]);
if (ran.length > 2) score(ran[0], ran.at(-1));
