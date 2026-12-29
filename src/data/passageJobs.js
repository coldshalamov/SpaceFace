// The chart can advertise the shift without disclosing a load or a receiver.
// Only a scanner pulse on location starts it and lights its actual destination.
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
  vault_eunomia_gulf: Object.freeze({ name: 'Return to Sender', prompt: 'shoot the two sorting drums in order' }),
  vault_orcus_shadow: Object.freeze({ name: 'Afterimage', prompt: 'expose a plate and carry it into shadow' }),
});

export function passageJobFor(site) {
  return Object.hasOwn(jobs, site?.id) ? jobs[site.id] : null;
}
