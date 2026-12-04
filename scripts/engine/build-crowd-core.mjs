// Rebuilds src/core/crowdCore/crowd_core.wasm from engine/crowd-core (needs Rust; nobody else does).
import { execFileSync } from 'node:child_process';
import { copyFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
execFileSync('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown'], { cwd: root + 'engine/crowd-core', stdio: 'inherit' });
const out = root + 'src/core/crowdCore/crowd_core.wasm';
copyFileSync(root + 'engine/crowd-core/target/wasm32-unknown-unknown/release/crowd_core.wasm', out);
console.log('wrote', out, statSync(out).size, 'bytes');
