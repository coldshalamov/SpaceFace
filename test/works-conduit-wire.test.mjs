import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const MASTER_SHA256 = '1CC1A0C72684BB4E660406B3392921473C55D677CF88AAC4CDC00ED050931A53';
const FAMILIES = ['power', 'lane'];
const KINDS = ['straight', 'corner', 't', 'cross', 'end', 'junction'];
const ids = FAMILIES.flatMap((family) => KINDS.map((kind) => `place_works_conduit_${family}_${kind}`));
const EXPECTED_ARTIFACTS = Object.freeze({
  // Re-recorded for the AQ-LOD package rebuild (38cbe05ef) + the a1cc1c66d material-classifier
  // runtime-table refresh (hull -> service roles) that 3ce6f4973 applied fleet-wide but missed
  // the conduit set; metadata re-derived via build-render-package-pilots --only=works-conduit-*.
  // Metadata hashes re-recorded 2026-09-30: render.glb hashes are unchanged — the saucer pilot
  // landings (50cc43ef1/4e2e9517f) regenerated each package's provenance block because
  // sourceManifest.sha256 tracks the shared pilots.json, which grew with the saucer entry.
  // Package content verified identical (all 12 render hashes still match).
  // Metadata hashes re-recorded again after 3cb987de46 ("Land the December graphics asset bank:
  // 422 reviewed render packages"), which regenerated every package's provenance/review block;
  // all 12 render and release hashes above are unchanged.
  place_works_conduit_power_straight: Object.freeze({ release: 'C9CBAE5875F29ECBE77BC6679ACBF68783595256082F45F4BF69778B124171BB', releaseBytes: 496144, render: 'B3D3A2281E1B7AC6EBB073E33F482CA7030A52CE59566DA24FEA7F188E89BA02', metadata: '5C0B940446C2822B20C08D423D450F71CD1E5FE584EA4C95F137C6E5D1466A07' }),
  place_works_conduit_power_corner: Object.freeze({ release: 'BA486AA12D5651D360F3FCB96492C0C962836D703230B6C6BB996A6F4B64321D', releaseBytes: 500136, render: 'F502A2AAB0D3E896756105406249C3B0CA87F3C571FE7F9287D2E621F605867B', metadata: '6D23836C2B831B5FCA3BFBF7F60DE9C416B6885D9A5AC41A1C42BB869E74E15E' }),
  place_works_conduit_power_t: Object.freeze({ release: '2C99C0F4A9A5CE16D1D5D889D47D9073CEA5CF3FC27C400C445FCCEF2BB93F15', releaseBytes: 503416, render: '65B0695277D6AE93EBFEB5211EEF7F4CB608D9CF577782BE8CB4B5AFEE52E2F3', metadata: '51F55829175290A576D3A4AFA6747A1213251E47E62FE96C39835DA406F42673' }),
  place_works_conduit_power_cross: Object.freeze({ release: '0DA3F50BA5EDBAE7A9F51C420262EECE9B97DEDAE8404C5BB05FFCFE775285BD', releaseBytes: 516872, render: '861C67A06241C5105F3D64455DFBA283CDAECB92BABE401ACBED5DF2F040AA40', metadata: '895726BE331D67708C21285C330A56282E8D23E215422F80AB88A2AB1F053695' }),
  place_works_conduit_power_end: Object.freeze({ release: '8208EC0E8796B4D8484CFEAD2DD52B8C4A56AD7B549B539C295480B0B4CFB9E6', releaseBytes: 498108, render: '3A2D5C14B24B4ECEA39AFE8CA051CA0058621D84DDC9B4E0E53FA00F0BF73E73', metadata: 'A08C56F52EA8FE5B07319770854AF556F8D061742BA45BBE3DA0528636A6A401' }),
  place_works_conduit_power_junction: Object.freeze({ release: '9B23A993C7CF4C3FB2490B5710DB5886A00D0680500265768C627D7AB26CB3AA', releaseBytes: 529600, render: '8D00AC23CDABD11FDB1F723EB9C438564D10D6E4825025121141F29441946437', metadata: '67D8706EB52FD03C9FB04951EF701798B893EA79DC150D07380609AB087AA75C' }),
  place_works_conduit_lane_straight: Object.freeze({ release: '84224AF598E1F3610B6C1078B116E148BDDB09EF0D9BE87C9665CEDE2BF67CCE', releaseBytes: 466016, render: 'B90763D6933CB525B92787B579C6E646D8A687F36AB85635C898B7489BFBF8A4', metadata: 'BD3FF1849AB6793FC0C7EF7ED1518BE1AF4B312E5FC63B360BB019181C539581' }),
  place_works_conduit_lane_corner: Object.freeze({ release: 'B032032555259D66543C4651776EDBE358CD0058C86874154DAB1CEDD3C38B31', releaseBytes: 470372, render: '50962EC4B22CE7B1EF19ACF1582CB838E750EBBF838EDC8EF2420130D24883BB', metadata: '5AEB8AD650C76556582D91B78CE363ACE739AC1D4ED13047AEE37F57D604D467' }),
  place_works_conduit_lane_t: Object.freeze({ release: '4CB7382F386141782EB7A74706C041429B545EA2CA404D491739B685BAE0AC9A', releaseBytes: 480600, render: '65662CC877DA266442FB54D4221B66B7A35A255578A613B811BDF73ED4914E98', metadata: '3E6A09B6CF42DF4A5142EBDE2D1D920CE842BB5FE6C868CB8794CC5A9629686A' }),
  place_works_conduit_lane_cross: Object.freeze({ release: 'AC0534B4EADB98EF8624630FC2376B11333F376F0B48216066F9A44983E6BC23', releaseBytes: 491028, render: 'C362D0D92B97653B0F8DA19BBCAE8DF3C35471B915980B8FF9F233A80566917F', metadata: '925B0836BC831CEB12F679C317076988D1FD193EE7FBBD68BEA4F77F52EBABC6' }),
  place_works_conduit_lane_end: Object.freeze({ release: '3DFE2ECB230014147052A324D0A471678A355DB1615186FD54D265B3CCB34097', releaseBytes: 467268, render: '0860D7FEF531C98C5D8489294656C4E9A60176F73488323082F2138F6A8FEC1A', metadata: 'ACC7D96706993857F4BA27971ADFBBBA20C2ECF6AB374C5ECC1739FBFB795C9F' }),
  place_works_conduit_lane_junction: Object.freeze({ release: '18A2223AADE22864164562C15D409B0609469555E553156EB61DA25EF88A998B', releaseBytes: 491444, render: 'D70A4170739AB7068EBE79E8CAE5A5179C77BF4B4A776BD1D0C02CCDB4BE3D24', metadata: '30EC056F350E88D75E6DE5AB9300443A917909F58717C8F897FA6BCC8772F1FB' }),
});

function text(path) { return readFileSync(new URL(path, ROOT), 'utf8'); }
function json(path) { return JSON.parse(text(path)); }
function sha(path) {
  return createHash('sha256').update(readFileSync(new URL(path, ROOT))).digest('hex').toUpperCase();
}
function glbJson(path) {
  const payload = readFileSync(new URL(path, ROOT));
  assert.equal(payload.subarray(0, 4).toString('utf8'), 'glTF');
  const length = payload.readUInt32LE(12);
  return JSON.parse(payload.subarray(20, 20 + length).toString('utf8').trim());
}

function assertLanePortEnvelope(contract, id) {
  assert.deepEqual(Object.keys(contract.portsByLod || {}).sort(), ['lod0', 'lod1', 'lod2'], `${id} source LOD port records`);
  for (const [lod, ports] of Object.entries(contract.portsByLod || {})) {
    assert.ok(ports.length > 0, `${id} ${lod} has ports`);
    for (const port of ports) {
      assert.equal(port.ok, true, `${id} ${lod} ${port.axis} measured`);
      assert.equal(port.width, 1.10, `${id} ${lod} ${port.axis} is the shared 1.10-WU lane section`);
      const [x, y] = port.originBlender;
      // GLB stores float32: 1.1 reads back as 1.100000023841858. Compare with tolerance.
      const onFace = (v) => Math.abs(Math.abs(v) - 1.1) < 1e-6;
      if (port.axis.endsWith('X')) assert.ok(onFace(x), `${id} ${lod} ${port.axis} remains on the cell face`);
      if (port.axis.endsWith('Y')) assert.ok(onFace(y), `${id} ${lod} ${port.axis} remains on the cell face`);
    }
  }
}

test('PQ-131.06 wires exactly twelve selected authored conduit variants without LOD2', () => {
  assert.equal(sha('assets/works/conduit_kit/source/works_conduit_kit.glb'), MASTER_SHA256);
  const inventory = json('assets/works/conduit_kit/INVENTORY.json');
  assert.equal(inventory.authoringMaster.sha256, MASTER_SHA256);
  assert.deepEqual(inventory.selectedRuntime.exportedLods, ['lod0', 'lod1']);
  assert.equal(inventory.selectedRuntime.parts.length, 12);

  const parts = json('assets/ships/parts/parts_manifest.json');
  const release = json('assets/ships/release/release_manifest.json');
  const pilots = json('assets/ships/render-packages/pilots.json');
  for (const id of ids) {
    const expected = EXPECTED_ARTIFACTS[id];
    const family = id.includes('_power_') ? 'power' : 'lane';
    const hook = family === 'power' ? 'powered' : 'flow_mesh';
    const sourcePath = `assets/ships/parts/works/${id}.glb`;
    const releasePath = `assets/ships/release/parts/works/${id}.glb`;
    const selected = glbJson(sourcePath);
    const names = selected.nodes.map((node) => node.name || '');
    const contract = selected.asset.extras.spacefaceAsset;
    assert.deepEqual(contract.exportedLods, ['lod0', 'lod1'], id);
    assert.equal(names.some((name) => name.startsWith('LOD2_')), false, `${id} leaks LOD2`);
    assert.equal(names.includes(hook), true, `${id} hook`);
    if (family === 'lane') {
      const fullSource = glbJson(`assets/works/conduit_kit/source/${id}.glb`);
      assertLanePortEnvelope(fullSource.asset.extras.spacefaceAsset, id);
      assertLanePortEnvelope(contract, `${id} selected contract`);
    }

    const part = parts.parts.find((row) => row.id === id);
    assert.equal(part.category, 'places');
    assert.equal(part.file, `works/${id}.glb`);
    const row = release.assets.find((entry) => entry.id === id);
    assert.equal(row.kind, 'part:places');
    assert.equal(row.source, sourcePath);
    assert.equal(row.release, releasePath);
    assert.equal(row.sourceSha256, sha(sourcePath).toLowerCase());
    assert.equal(sha(releasePath), expected.release, `${id} current release hash`);
    assert.equal(readFileSync(new URL(releasePath, ROOT)).length, expected.releaseBytes, `${id} current release bytes`);
    assert.equal(existsSync(new URL(releasePath, ROOT)), true, `${id} release`);
    const key = `works-conduit-${family}-${id.split('_').at(-1)}`;
    const pilot = pilots.pilots.find((entry) => entry.key === key);
    assert.equal(pilot.runtimeAssetId, id);
    assert.equal(pilot.releaseAssetId, id);
    assert.equal(pilot.sourceUrl, releasePath);
    assert.equal(existsSync(new URL(pilot.metadataUrl, ROOT)), true, `${id} package metadata`);
    assert.equal(sha(`${pilot.outputDir}/render.glb`), expected.render, `${id} package render hash`);
    assert.equal(sha(pilot.metadataUrl), expected.metadata, `${id} package metadata hash`);
  }
});
