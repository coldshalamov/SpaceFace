import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CURRENT_VERSION, MIGRATIONS } from '../../src/save/migrations.js';

const { version: savedVersion, data } = JSON.parse(readFileSync(0, 'utf8'));
const migrations = [];
for (let version = savedVersion; version < CURRENT_VERSION;) {
  const migration = MIGRATIONS.find(entry => entry.from === version);
  assert(migration && migration.to > version, `migration missing after version ${version}`);
  migrations.push([version, migration.to]);
  migration.fn(data);
  version = migration.to;
}
const player = data.entities.player;
const { attachmentId } = data.player.tether;
const line = data.combat.attachments.byId[attachmentId];
const target = data.entities.persistent.find(row => String(row.id) === line.targetRef.saveId);
assert(target && line.ownerRef.kind === 'player');
const expected = {
  defId: player.data.defId,
  hull: player.hull,
  motion: { pos: player.pos, vel: player.vel, tick: data.entities.tick, simTime: data.entities.simTime },
  economy: { credits: data.player.credits, cargoItems: data.cargo.items },
  line: { attachmentId, restLength: line.restLength, targetType: target.type, targetMarker: target.data.fixtureMarker },
};
process.stdout.write(JSON.stringify({ expected, migrations, targetVelocity: target.vel }));
