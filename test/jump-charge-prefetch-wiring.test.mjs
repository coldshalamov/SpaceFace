// The jump machine's triggers drive the sector loader's lease table: the real wiring function the
// renderer installs, a stub bus, and the real bank with a fake residency and fake file loader.
import { stageLoadSession } from '../src/render/loadSession.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSectorArchetypeBank, wireSectorLoaderTriggers } from '../src/render/sectorArchetypeBank.js';
import { getLoadSession } from '../src/render/loadSession.js';

const CERES = 'sector_ceres_belt';
const TETHYS = 'sector_tethys_junction';
const HELIOS = 'sector_helios_prime';

function rig() {
  const handlers = new Map();
  const onBus = (name, fn) => { handlers.set(name, fn); };
  const emit = (name, payload) => handlers.get(name)?.(payload);
  const state = { world: { currentSectorId: HELIOS }, render: stageLoadSession({ 'holds.sectorShellAdmission': false }) };
  const bank = createSectorArchetypeBank({
    residency: { pinSectorResidency: () => true, unpinSectorResidency: () => true, releaseOwner: () => {} },
    stackFor: ({ sectorId, mode }) => (mode === 'adventure' && sectorId
      ? [{ tier: 'sector', manifestId: `m:${sectorId}`, files: [`a_${sectorId}.glb`], rows: [{ family: 'enemy-hull', id: sectorId, files: [`a_${sectorId}.glb`] }] }]
      : []),
    getPresetId: () => 'medium',
    fileBytesEstimate: 1024,
    warn: () => {},
  });
  wireSectorLoaderTriggers(onBus, () => bank, state);
  return { bank, emit, state };
}

test('chargeStart leases the target; chargeAbort releases only the charge lease', () => {
  const { bank, emit } = rig();
  emit('jump:chargeStart', { targetSectorId: CERES });
  assert.equal(bank.leaseTable().charge, CERES);
  emit('jump:chargeAbort', {});
  assert.equal(bank.leaseTable().charge ?? null, null);
});

test('an unfiled chargeStart does nothing until the confirm names the return sector', () => {
  const { bank, emit } = rig();
  emit('jump:chargeStart', {});
  assert.equal(bank.leaseTable().charge ?? null, null);
  emit('jump:unfiledConfirmed', { returnSectorId: TETHYS });
  assert.equal(bank.leaseTable().charge, TETHYS);
});

test('jump:start joins the charge lease and never arms the shell veil', () => {
  const { bank, emit, state } = rig();
  emit('jump:chargeStart', { targetSectorId: CERES });
  emit('jump:start', { to: CERES });
  assert.equal(bank.leaseTable().charge, CERES);
  assert.equal(getLoadSession(state.render).holds.sectorShellAdmission, false, 'the veil freezes the tunnel; it is armed only at sector:enter');
  emit('jump:start', {});
  assert.equal(bank.leaseTable().charge, CERES, 'no target joins the existing charge lease');
});

test('a recoverable death leases the recovery dock; an unrecoverable or same-sector one does not', () => {
  const { bank, emit } = rig();
  emit('player:death', { recoverable: false, recovery: { sectorId: CERES } });
  assert.equal(bank.leaseTable().recovery ?? null, null);
  emit('player:death', { recoverable: true, recovery: { sectorId: HELIOS } });
  assert.equal(bank.leaseTable().recovery ?? null, null);
  emit('player:death', { recoverable: true, recovery: { sectorId: CERES } });
  assert.equal(bank.leaseTable().recovery, CERES);
});

test('a crossing candidate replaces the previous crossing lease', () => {
  const { bank, emit } = rig();
  emit('sector:membershipCandidate', { sectorId: CERES });
  emit('sector:membershipCandidate', { sectorId: TETHYS });
  assert.equal(bank.leaseTable().crossing, TETHYS);
});
