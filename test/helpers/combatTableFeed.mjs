// A packet-shaped fixture frame laid out as the render-table slot the live lane feeds from, so a test
// drives the same entry points (projectiles/beams/line applyTable) the picture does.
export function tableSlotFromFrame(frame) {
  return {
    valid: true,
    epoch: frame.epoch,
    publish: frame.sequence,
    tick: frame.coverageTick,
    simTime: frame.simTime,
    groupOverflow: 0,
    projectiles: frame.rows,
    projectileCount: frame.rowCount,
    beams: frame.beams,
    beamCount: frame.beamCount ?? 0,
    tether: frame.attachments,
    tetherCount: frame.attachmentCount ?? 0,
  };
}

/** Feed a view's bolts, beams and tether line from `frame` the way the lane feeds them from the table. */
export function feedCombatTable(view, frame, worldEpoch = frame.epoch) {
  const slot = tableSlotFromFrame(frame);
  view.projectiles.applyTable(slot, worldEpoch);
  view.beams.applyTable(slot);
  view.line.applyTable(slot, worldEpoch);
  return slot;
}
