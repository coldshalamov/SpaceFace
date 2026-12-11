import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  CULTURE_PORTRAIT_POOL,
  CULTURE_PORTRAIT_ROOT,
  STATION_CULTURE,
  localPortraitForContact,
} from '../src/data/localPortraits.js';
import { CANONICAL_PORTRAITS, PENDING_CANONICAL_PORTRAITS } from '../src/data/portraits.js';
import { SECTORS } from '../src/data/sectors.js';
import { generateContacts } from '../src/ui/station/barContacts.js';

const contact = (stationId, slot, role = 'merchant') => ({ id: `contact_${stationId}_${slot}`, name: `Local ${slot}`, role });

const exists = (url) => access(url).then(() => true, () => false);
test('every shipped culture portrait exists and has provenance', async () => {
  assert.equal(Object.keys(CULTURE_PORTRAIT_POOL).length, 8, 'all eight peoples have a pool');
  const manifest = JSON.parse(await readFile(new URL('../assets/portraits/cultures/manifest.json', import.meta.url), 'utf8'));
  for (const [culture, count] of Object.entries(CULTURE_PORTRAIT_POOL)) {
    assert.ok(count >= 8, `${culture} needs enough distinct faces`);
    for (let n = 1; n <= count; n += 1) {
      const file = `${culture}_${String(n).padStart(2, '0')}.jpg`;
      assert.ok(await exists(new URL(`../assets/portraits/cultures/${file}`, import.meta.url)), `${file} is missing`);
      assert.ok(manifest.files[file]?.subject, `${file} needs provenance`);
    }
  }
});

test('generated station contacts reach their culture portrait through the live producer', () => {
  let seen = 0;
  for (const [stationId, culture] of Object.entries(STATION_CULTURE)) {
    const locals = generateContacts(stationId, {}).filter(c => c.id?.startsWith(`contact_${stationId}_`) && !c.canonicalKey);
    for (const local of locals) {
      seen += 1;
      assert.match(localPortraitForContact(local), new RegExp(`^${CULTURE_PORTRAIT_ROOT}${culture}_\\d{2}\\.jpg$`));
    }
  }
  assert.ok(seen > 0, 'the real contact generator must produce locals');
});

test('every mapped station names a real culture and every culture keeps at least one station', () => {
  const stationIds = new Set();
  for (const sector of SECTORS) for (const station of sector.stations || []) stationIds.add(station.id);
  const used = new Set();
  for (const [stationId, culture] of Object.entries(STATION_CULTURE)) {
    assert.ok(stationIds.has(stationId), `${stationId} is not a real station`);
    assert.ok(culture in CULTURE_PORTRAIT_POOL, `${stationId} maps to an unauthored culture ${culture}`);
    used.add(culture);
  }
  for (const culture of Object.keys(CULTURE_PORTRAIT_POOL)) {
    assert.ok(used.has(culture), `culture ${culture} is authored but no station is home to it`);
  }
});

test('a local at a cultured station gets one stable face from the station people, for any role', () => {
  for (const [stationId, culture] of Object.entries(STATION_CULTURE)) {
    for (const role of ['barkeep', 'merchant', 'miner']) {
      const first = localPortraitForContact(contact(stationId, 0, role));
      assert.equal(first, localPortraitForContact(contact(stationId, 0, role)), 'the same person keeps the same face');
      assert.match(first, new RegExp(`^${CULTURE_PORTRAIT_ROOT}${culture}_\\d{2}\\.jpg$`),
        `${stationId} is ${culture} country — the local face must be one of that people, not a role mask`);
    }
  }
});

test('patrons at one cultured station never share a face while the pool allows', () => {
  for (const stationId of Object.keys(STATION_CULTURE)) {
    const faces = [0, 1, 2, 3].map((slot) => localPortraitForContact(contact(stationId, slot, 'merchant')));
    assert.equal(new Set(faces).size, faces.length, `${stationId} must not seat two patrons on one face`);
  }
});

test('an explicit cultureId overrides the station, and uncultured stations keep the role pool', () => {
  // A Belter drinking at the Quiet's fence is still Beltborn: people, not employers.
  if (CULTURE_PORTRAIT_POOL.beltborn) {
    assert.match(
      localPortraitForContact({ id: 'contact_station_nyx_march_1', role: 'smuggler', cultureId: 'beltborn' }),
      new RegExp(`^${CULTURE_PORTRAIT_ROOT}beltborn_\\d{2}\\.jpg$`),
    );
  }
  // Nyx Fence has no single people — the role pool still covers the mixed crew.
  assert.match(
    localPortraitForContact(contact('station_nyx_march', 1, 'smuggler')),
    /^assets\/portraits\/locals\/smuggler_\d{2}\.jpg$/,
  );
  // Unknown cultures and cast stay out of every pool.
  assert.equal(localPortraitForContact(contact('station_helios', 0, 'merchant')), localPortraitForContact(contact('station_helios', 0, 'merchant')));
  assert.equal(localPortraitForContact({ id: 'contact_station_helios_0', canonicalKey: 'wex', role: 'engineer' }), null);
});

// W-FACES row 543 — the rest of the canon cast and the eleven new faces sit where their canon put
// them, and stations that keep more than one authored face seat them all.
const NEW_FACE_PLACEMENTS = Object.freeze({
  station_dione_customs: ['sula_dree', 'petra_lusk'],
  station_dione: ['callum'],
  station_helios: ['kessler', 'wex'],
  station_ashcache: ['kurtz', 'sump', 'ma_sprocket'],
  station_sker: ['quinn', 'clatter'],
  station_eunomia: ['moss_keeps_moss'],
  station_orcus_shadow: ['brother_index'],
  station_phoebe_echo: ['addendum_seroy'],
  station_depot3: ['cantor_lise'],
  station_sedna: ['mael_ost'],
  station_hyperion_claim: ['nine_finger_abe'],
  station_reach: ['tamsin'],
  station_tethys: ['mira', 'clerk_0003'],
  station_io_merc: ['sallow'],
  station_expanse: ['ferrow'],
});

test('every new face sits at its canon station, even where several share one bar', () => {
  for (const [stationId, keys] of Object.entries(NEW_FACE_PLACEMENTS)) {
    const contacts = generateContacts(stationId, {});
    const seated = new Set(contacts.map((c) => c.canonicalKey).filter(Boolean));
    for (const key of keys) {
      assert.ok(seated.has(key), `${stationId} must seat ${key} — it is the station their canon ties them to`);
      // Kurtz is the Witness: canon keeps him in the terminal register, never on a photograph.
      if (key !== 'kurtz') {
        assert.ok(CANONICAL_PORTRAITS[key] || PENDING_CANONICAL_PORTRAITS[key],
          `${key} must own an identity portrait in the registry (live or pending art)`);
      }
    }
    // No authored face crowds out the room: the bar keeps its standing cap (4, or 5 when the
    // world calendar's shift-end/festival swells the room — unchanged semantics).
    const patrons = contacts.filter((c) => c.id && c.id.startsWith(`contact_${stationId}_`));
    assert.ok(patrons.length <= 5, `${stationId} bar lineup grew past its five-seat cap`);
  }
  const depotHosts = generateContacts('station_depot3', {}).filter((contact) => contact.role === 'barkeep');
  assert.deepEqual(depotHosts.map((contact) => contact.canonicalKey), ['sommelier', 'cantor_lise']);
});
