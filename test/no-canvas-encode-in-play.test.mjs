// W2-CANVAS-ENCODE — no image is compressed on the main thread where a player feels it.
// This scan fails on any toDataURL / toBlob / convertToBlob / getImageData call in git-tracked
// src outside the allow-list below. Each entry names why that encode never runs while the
// player is loading or flying. A new call needs its own entry with its own reason — or it
// belongs behind an existing owner (the texture-store drain, an explicit click, a worker).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

const ALLOW = new Map([
  // The one in-play encode: started by main.js one UI frame at a time, only on the title
  // (after it is interactive), a station/docked screen or pause — never loading, never flight.
  ['src/render/canvasTextureStore.js', 'the texture-store drain: one queued texture per UI frame at times the player cannot feel'],
  // Save: one 160×90 JPEG per Save click (~1 ms), the small-canvas capture.
  ['src/save/slotStill.js', 'slot stills: one 160×90 JPEG per Save click, drawn and encoded in the click task'],
  // Voyage log: encodes only when the player attaches a picture to an entry.
  ['src/ui/logbookMedia.js', 'logbook media: encodes when the player attaches a picture to a log entry'],
  ['src/ui/screens/footageVideoCodec.js', 'the footage WebCodecs codec: decode in its own worker path (presented picture, WebCodecs only, no JPEG worker)'],
  // Dev tools (the Dev launcher / lab pages), never the play path.
  ['src/ui/agentFeedback.js', 'dev feedback pill (the Mark tool): captures only on a click in the Dev launcher'],
  ['src/render/shipShot.js', 'dev ship-shot route (/?dev=shipshot): explicit capture query, never the play path'],
  ['src/render/shipPreview.js', 'dev ship preview tool: off the play path'],
  ['src/render/fleetLook.js', 'dev fleet-look tool: off the play path'],
  // Photo mode (867823eb10 restored the Photo door): runPhotoCapture runs only from the
  // Capture click/key handler with the world paused, never a sim step; the async toBlob
  // path is primary and sync toDataURL is only its non-DOM fallback.
  ['src/ui/screens/pause.js', 'photo capture: encodes only on the explicit Capture click in paused photo mode, async toBlob first'],
  // Screen-only canvas readers: 2D canvases the screen itself drew (no WebGL readback, no play-path encode).
  ['src/ui/ship/hullPoster.js', 'screen-only reader: getImageData of an authored hull-poster canvas for the poster image'],
  ['src/ui/orrery/hullSchematic.js', 'screen-only reader: getImageData of a schematic canvas for an alpha map'],
  ['src/ui/station/screens/shipworks.js', 'screen-only reader: getImageData of a shipworks canvas pattern'],
  ['src/ui/asteroid/asteroidRenderer3d.js', 'screen-only reader: getImageData of its own preview canvas for the asteroid screen'],
]);

const CALL = /(?:toDataURL|toBlob|convertToBlob|getImageData)\s*\(/;

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .split('\n')
    .map((line) => line.replace(/(^|[^:'"`\\])\/\/.*$/, '$1'))
    .join('\n');
}

test('no canvas encode outside the allow-listed owners (no canvas encode in play)', () => {
  const files = execFileSync('git', ['ls-files', 'src'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .map((line) => line.trim())
    .filter((file) => /\.(m?js)$/.test(file));
  assert.ok(files.length > 100, 'the scan saw the working tree (git ls-files src)');

  const problems = [];
  const seen = new Set();
  for (const file of files) {
    const hits = (stripComments(readFileSync(join(ROOT, file), 'utf8')).match(CALL) || []).length;
    if (!hits) continue;
    seen.add(file);
    const reason = ALLOW.get(file);
    if (!reason) problems.push(`${file}: ${hits} canvas encode/read call(s); give it an owner in the allow-list with a reason, or move it behind one (the drain, an explicit click, a worker)`);
    else if (reason.length < 20) problems.push(`${file}: its allow-list entry needs a real reason`);
  }
  for (const [file] of ALLOW) {
    if (!seen.has(file)) problems.push(`${file}: allow-listed but encodes nothing any more; delete the entry`);
  }
  assert.deepEqual(problems, []);
});
