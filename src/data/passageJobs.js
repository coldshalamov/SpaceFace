// The chart can advertise the shift without disclosing a load or a receiver.
// Only a scanner pulse on location starts it and lights its actual destination.
export const SHIFT_START_RADIUS = 105;
const night = Object.freeze({ name: 'Night Dispatch', prompt: 'chase a moving echo' });
// This offer is made at the operating machine, separate from the Funnel wreck.
export const FUNNEL_RETURN = Object.freeze({ name: 'Bearer Sling', sectorId: 'sector_proteus_well' });
const jobs = Object.freeze({
  passage_nereid_shoal: night,
  vault_nereid_shoal: night,
  passage_hyperion_cut: Object.freeze({ name: 'Knock Test', prompt: 'throw a drill weight' }),
  passage_charon_expanse: Object.freeze({ name: 'Prime the Beds', prompt: 'test the pump' }),
  passage_eris_margin: Object.freeze({ name: 'Soft Cut', prompt: 'practice a slack release' }),
  passage_phoebe_echo: Object.freeze({ name: 'Sound Check', prompt: 'ring a drum with cargo' }),
  vault_pallas_drift: Object.freeze({ name: 'Thread the Jaw', prompt: 'tow freight out of the spiral' }),
  vault_io_reach: Object.freeze({ name: 'Quiet Ward', prompt: 'sneak or sound three alarms' }),
  vault_eunomia_gulf: Object.freeze({ name: 'Return to Sender', prompt: 'shoot both drums in order' }),
  vault_orcus_shadow: Object.freeze({ name: 'Afterimage', prompt: 'move from light into shadow' }),
  vault_veil_nebula: Object.freeze({ name: 'Second Wind', prompt: 'fly both pressure gates' }),
});

export function passageJobFor(site) {
  return Object.hasOwn(jobs, site?.id) ? jobs[site.id] : null;
}

export function passageTimeKey(site, pace) {
  // Night Dispatch crosses between its two entrances in either direction.
  const id = passageJobFor(site) === night ? 'passage_nereid_shoal' : site.id;
  return id + '_' + (pace || 'shift') + '_best_ms';
}
