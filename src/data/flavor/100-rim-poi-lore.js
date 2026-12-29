import { defineFlavorPack } from './catalog.js';

export const flavorOrder = 100;
export const flavorId = 'rim_poi_lore';
export const flavorKind = 'scan_lore';

// Keep each fragment ID with its text when editing a scan.
function scan(id, displayName, sectorId, poiId, fragments) {
  const lines = Object.keys(fragments).map(key => ({ id: key, text: fragments[key] }));
  return { id, displayName, location: { sectorId, poiId }, lines };
}

export default defineFlavorPack({
  id: flavorId,
  kind: flavorKind,
  description: 'Short scan lore for densified rim and junction POIs on the existing 24-sector graph.',
  entries: [
    scan('tethys_weigh_slip', 'Weigh-Slip Buoy', 'sector_tethys_junction', 'poi_tethys_weigh', {
      tw_01: 'MTS paint over Concord metal. The buoy still cites Ref 44-C.',
      tw_02: 'Every mass that passes is sold twice: once as cargo, once as data.',
      tw_03: 'The Quiet leave no pings. The weigh still lists their ghosts.',
    }),
    scan('vesta_slag_choir', 'Slag-Choir Relay', 'sector_vesta_forge', 'poi_vesta_slag_relay', {
      vs_01: 'Forge crews call it a jammer. The Choir call it a hymn.',
      vs_02: 'Radiation spikes in threes. Nobody files the third spike.',
      vs_03: 'Scrap from the freighter wreck still carries Pattern chalk.',
    }),
    scan('charon_lung_marker', 'Lung Marker', 'sector_charon_expanse', 'poi_charon_lung_marker', {
      cl_01: 'Birth records start late. The marker starts earlier.',
      cl_02: 'Air is the claim here. Ore is the excuse.',
      cl_03: 'A snapped tether turned a home into a distress log.',
    }),
    scan('eunomia_gulf_ledger', 'Gulf Ledger Plate', 'sector_eunomia_gulf', 'poi_eunomia_ledger', {
      eg_01: 'Vael script on human steel. The debt is still open.',
      eg_02: 'The hulk lists seven colors of paint. None match the registry.',
      eg_03: 'Gulf traffic ends here. So do most excuses.',
    }),
    scan('orcus_shadow_plinth', 'Shadow Plinth', 'sector_orcus_shadow', 'poi_orcus_plinth', {
      os_01: 'Sensors ghost on approach. The plinth stays sharp.',
      os_02: 'Vael guards do not hail. They measure.',
      os_03: 'The vault is not locked. It is waiting for the correct filing.',
    }),
    scan('sedna_dark_cadence', 'Dark Cadence Beacon', 'sector_sedna_dark', 'poi_sedna_cadence', {
      sd_01: 'Pulse interval shorter than your last visit. Or your first.',
      sd_02: 'Survey post keeps the lights on. The dark keeps the receipts.',
      sd_03: 'Whatever the vault holds, it has already counted you.',
    }),
    scan('haumea_rift_probe', 'Rift Probe Shell', 'sector_haumea_rift', 'poi_haumea_probe', {
      hr_01: 'Ordinary probes return empty. This shell came back with one image.',
      hr_02: 'Ice fissure telemetry ends mid-sentence.',
      hr_03: 'Someone left a buoy because the map would not hold still.',
    }),
    scan('eris_margin_drop', 'Margin Dead Drop', 'sector_eris_margin', 'poi_eris_dead_drop', {
      em_01: 'Quiet leave packages, not messages.',
      em_02: 'The toll-runner wreck still has a sealed second hold.',
      em_03: 'If the drop is empty, someone better than you was here.',
    }),
    // ── The remaining authored rim POIs, same surface: one entry per id, three-plus fragments. ──
    scan('nyx_march_drop', 'March Drop Cache', 'sector_nyx_march', 'poi_nyx_cache', {
      nx_01: 'A cache hung where the cut-lane widens. Its manifest predates the ambush maps.',
      nx_02: 'DMC seals on Quiet lashings. Both sides deny packing it.',
      nx_03: 'The lane keeps its payroll here. The lane keeps it poorly.',
    }),
    scan('nyx_cut_runner', 'Cut-Runner Wreck', 'sector_nyx_march', 'poi_nyx_wreck', {
      nc_01: 'A runner that tried the cut with the wrong lights. The hull kept the toll receipt.',
      nc_02: 'Scorch marks read both directions. The ambush was mutual.',
      nc_03: 'Its transponder still offers the lane a name nobody answers.',
    }),
    scan('hyperion_caved_shaft', 'The Caved Shaft', 'sector_hyperion_cut', 'poi_hyperion_driller', {
      hs_01: 'The drill platform sold its own shaft for parts. The shaft disagreed first.',
      hs_02: 'Hollow asteroid, honest drill. Only one of them filed correctly.',
      hs_03: 'Cut crews steer wide of the mast. The mast steers nothing.',
    }),
    scan('hyperion_cut_beacon', 'Cut Lane Beacon', 'sector_hyperion_cut', 'poi_hyperion_beacon', {
      hb_01: 'The beacon marks the lane and the lane marks the ships that trust it.',
      hb_02: 'Toll lights cycle green-red-green. Ambush logs cycle the same way.',
      hb_03: 'DMC keeps it lit. The Cut keeps it honest in a different sense.',
    }),
    scan('kepler_flight_deck', 'The Flight Deck', 'sector_kepler_scar', 'poi_kepler_hulk', {
      kd_01: 'The carrier died upside-down and the market grew in the shade of it.',
      kd_02: 'Launch rails read as awnings now. The teeth stayed.',
      kd_03: 'Reach stalls pay rent to a hull that cannot collect.',
    }),
    scan('kepler_raider_stash', 'Raider Stash', 'sector_kepler_scar', 'poi_kepler_stash', {
      ks_01: 'A raider cache under scar debris. The tally plates inside are not theirs.',
      ks_02: 'Whoever stocked it marked the shelf life in other people\u2019s hulls.',
      ks_03: 'The Scar patrols pass it by. So did the last owner.',
    }),
    scan('orcus_signal', 'Orcus Signal', 'sector_orcus_shadow', 'poi_orcus_anomaly', {
      sg_01: 'It answers every scan with the same scan, one pulse late.',
      sg_02: 'No source resolves. The behavior files itself.',
      sg_03: 'The Plinth faces it. Nobody remembers which arrived first.',
    }),
    scan('orcus_shadow_vault', 'Shadow Vault', 'sector_orcus_shadow', 'poi_orcus_vault', {
      sv_01: 'The vault accepts no key the survey post has tried.',
      sv_02: 'Cache marks outside; sealed mass inside. The seam between them is deliberate.',
      sv_03: 'Vael patrol passes take longer here. They are reading it, slowly.',
    }),
    scan('rhea_slag_hulk', 'Slag Hauler Hulk', 'sector_rhea_cinder', 'poi_rhea_slag', {
      rs_01: 'A hauler that poured its last load sideways. The slag is still cooling on the chart.',
      rs_02: 'The Cinder foundry logged the hull before the crew.',
      rs_03: 'Its cargo froze mid-air and nobody swept it. The Pour makes good scenery.',
    }),
    scan('rhea_burned_cache', 'Burned Survey Cache', 'sector_rhea_cinder', 'poi_rhea_claim', {
      rc_01: 'A survey cache sealed under a burned camp. The assay tags survived the camp.',
      rc_02: 'Gold assay inside, soot outside. Whoever torched it wanted the map, not the ore.',
      rc_03: 'The claim flag is still legible under the burn. Claims outlive crews here.',
    }),
    scan('haumea_fissure_signal', 'Ice Fissure Signal', 'sector_haumea_rift', 'poi_haumea_fissure', {
      fs_01: 'A thermal rift in the ice sheet. The radio scatter carries heavy things that do not move.',
      fs_02: 'Two wrecks answer its band. The fissure answers first.',
      fs_03: 'The Observatory files every echo. The map refuses to hold the same shape twice.',
    }),
    scan('haumea_range_buoy', 'Rift Range Buoy', 'sector_haumea_rift', 'poi_haumea_buoy', {
      hb2_01: 'A range buoy at the fissure\u2019s edge, replacing the last one the ice ate.',
      hb2_02: 'It marks where probes stop returning telemetry. The mark drifts.',
      hb2_03: 'Rift traffic uses it to pretend the edge is a line.',
    }),
    scan('eris_quiet_drop', 'Quiet Drop Point', 'sector_eris_margin', 'poi_eris_drop', {
      qd_01: 'A Quiet drop with no watcher posted. The watching is the point.',
      qd_02: 'Packages rotate through on no schedule the Margin admits.',
      qd_03: 'The Fence bills the lane for a service it does not name.',
    }),
    scan('eris_toll_runner', 'Toll-Runner Wreck', 'sector_eris_margin', 'poi_eris_wreck', {
      tr_01: 'A toll-runner that outbid the wrong cordon. Its rate card is still pinned.',
      tr_02: 'The second hold never opened. The hull answers for it now.',
      tr_03: 'Margin crews salvage around it, not through it. House rule.',
    }),
    scan('eris_metronome', 'The Metronome', 'sector_eris_margin', 'poi_eris_metronome', {
      mt_01: 'The beam keeps perfect time badly. The eighth second runs short.',
      mt_02: 'Navigators calibrate to it. The Fence sells what slips between beats.',
      mt_03: 'It was built to deny an area. It denies it politely, on schedule.',
    }),
    scan('phoebe_shard_sphere', 'The Shard Sphere', 'sector_phoebe_echo', 'poi_phoebe_echo', {
      ss_01: 'Sixty fragments hold a sphere over the shrine. Active scan isolates one note at a time.',
      ss_02: 'The Echo Shrine sells the song back a note at a time.',
      ss_03: 'The sphere reads hostile intent as tuning error.',
    }),
    scan('phoebe_silent_vault', 'Silent Vault', 'sector_phoebe_echo', 'poi_phoebe_vault', {
      pv_01: 'A sealed Vael cache in the nebula rim. The silence around it is maintained.',
      pv_02: 'Shrine records call its contents evidence. Evidence of what stays unindexed.',
      pv_03: 'The patrol orbit tightens near it. The vault does not notice.',
    }),
    scan('nereid_ice_hull', 'Ice-Hull Wreck', 'sector_nereid_shoal', 'poi_nereid_wreck', {
      ih_01: 'A hull sheathed in its own frozen atmosphere. The ice kept the crew\u2019s last shape.',
      ih_02: 'Shoal salvors read the rime before they cut. The rime reads back poorly.',
      ih_03: 'It filed no distress. The shoal filed it anyway.',
    }),
    scan('nereid_shoal_cache', 'Shoal Cache', 'sector_nereid_shoal', 'poi_nereid_cache', {
      sc_01: 'A cache tucked into the shoal\u2019s blind side. Its lashings match three different owners.',
      sc_02: 'The ice field drifts; the cache stays filed where the map says.',
      sc_03: 'Nobody claims it twice. Claiming it once was enough.',
    }),
    scan('proteus_below_deck', 'Below-Deck Cache', 'sector_proteus_well', 'poi_proteus_stash', {
      bd_01: 'Quiet bearer cases sealed under the debris floor. Passive scans call it floor.',
      bd_02: 'The mass return is honest. The hull above it is not.',
      bd_03: 'Cases ride out on violet strip lanes, single-file, unbilled.',
    }),
    scan('proteus_funnel', 'The Funnel', 'sector_proteus_well', 'poi_proteus_hulk', {
      pf_01: 'A freighter cut into a throat. The design intent is legible from very far away.',
      pf_02: 'Violet strips split the honest path from the short one.',
      pf_03: 'Large hulls enter here in ways their insurers would dispute.',
    }),
    scan('proteus_well_buoy', 'Well Range Buoy', 'sector_proteus_well', 'poi_proteus_buoy', {
      wb_01: 'A range buoy marking the well\u2019s edge. It has outlasted three of its own replacements.',
      wb_02: 'Its broadcast names a depth the charts round off.',
      wb_03: 'Well traffic passes it silently. The buoy notes every pass.',
    }),
    scan('triton_wake_anomaly', 'Wake Anomaly', 'sector_triton_wake', 'poi_triton_anomaly', {
      wa_01: 'A star once occupied this wake. The distortion says it is still leaving.',
      wa_02: 'Nothing here reflects light. Instruments grade the absence as deliberate.',
      wa_03: 'The Watcher was aimed here first. The field lab files it second.',
    }),
    scan('triton_wake_marker', 'Wake Marker', 'sector_triton_wake', 'poi_triton_beacon', {
      wm_01: 'A beacon inside the resonance field, pulsing where the shrine can hear it.',
      wm_02: 'Its interval agrees with the bell. That is not an accident.',
      wm_03: 'Pilots time their tractors off it. The marker does not bill them.',
    }),
    scan('triton_wake_runner', 'Wake-Runner Hull', 'sector_triton_wake', 'poi_triton_wreck', {
      wr_01: 'A runner that mistimed the resonance beat. The discharge kept the hull intact.',
      wr_02: 'Its tractor line is still paid out. Nobody reels it back.',
      wr_03: 'The Wake lets it rest. The Wake is not always so generous.',
    }),
    scan('triton_watcher', 'The Tide-Locked Watcher', 'sector_triton_wake', 'poi_triton_watcher', {
      wt_01: 'A carved aperture aimed at where a star used to be. The carving outdates the star\u2019s absence.',
      wt_02: 'Close passes dampen. The dampening is focused on purpose.',
      wt_03: 'It has watched empty space longer than the map has existed.',
    }),
    scan('triton_field_lab', 'Triton Field Lab', 'sector_triton_wake', 'poi_triton_field_lab', {
      fl_01: 'An Archive platform in the Wake, logging something its instruments cannot show.',
      fl_02: 'Its signal slips in and out of lock. The staff bill the silence as data.',
      fl_03: 'The lab does not publish. It accumulates.',
    }),
    scan('eunomia_gulf_hulk', 'Gulf Hulk', 'sector_eunomia_gulf', 'poi_eunomia_hulk', {
      gh_01: 'The debris chain\u2019s anchor. Everything downstream of it is technically salvage.',
      gh_02: 'Its paint ledger predates three flags. The plates still argue.',
      gh_03: 'The Tideline was towing from here when it stopped towing.',
    }),
    scan('eunomia_paint_scar', 'Paint-Scar Debris', 'sector_eunomia_gulf', 'poi_eunomia_debris', {
      ps_01: 'Debris wearing seven registry colors. The registry denies all seven.',
      ps_02: 'Each scar is a separate incident. The Gulf files them as weather.',
      ps_03: 'Salvors read the paint before the metal. The paint tells more.',
    }),
    scan('eunomia_hush', 'The Quiet Moon', 'sector_eunomia_gulf', 'poi_hush', {
      hu_01: 'A world-shaped gap in the band. Signal stops politely at the edge.',
      hu_02: 'The receiver loses carrier and static together. The silence stays level.',
      hu_03: 'Pilots report the quiet as equipment. The equipment disagrees.',
    }),
    scan('sedna_vault', 'Sedna Vault', 'sector_sedna_dark', 'poi_sedna_vault', {
      vt_01: 'A vault in the dark that predates the post watching it.',
      vt_02: 'The survey log calls it sealed. The vault calls nothing.',
      vt_03: 'Whatever it holds, the cadence beacon counts the seconds it takes to notice.',
    }),
    scan('sedna_ringworld', 'The Ringworld Arc', 'sector_sedna_dark', 'poi_sedna_ringworld', {
      rw_01: 'An arc of ring around a dead star. The rivers dried; the lights stayed on.',
      rw_02: 'The city grid outlived the primary. The maintenance contract did not.',
      rw_03: 'One street still answers a held station. The post files it as anomaly.',
    }),
    scan('dione_lane_relay', 'Lane Relay', 'sector_dione_lane', 'poi_dione_relay', {
      lr_01: 'A relay on the toll lane, repeating what the lane has already sold.',
      lr_02: 'Its carrier is clean. The traffic on it is not.',
      lr_03: 'The lane\u2019s only honest signal. It lies by omission.',
    }),
    scan('dione_dead_drop', 'Toll-Lane Dead Drop', 'sector_dione_lane', 'poi_dione_deaddrop', {
      dd_01: 'A sealed case off the relay: pack marks on the clasp, Meridian rate cards inside.',
      dd_02: 'The lane quotes two prices. The lawful one is the discount.',
      dd_03: 'The drop is heavier than freight and lighter than evidence.',
    }),
    // S-02: the claim cluster on f_ceres_1's rim — two pins, one claim, three crews.
    scan('ceres_claim_tag', 'Claim Forty-Tag', 'sector_ceres_belt', 'poi_ceres_claim_tag', {
      ct_01: 'Third-issue stamp over drilled rock. The filing fees were paid on time.',
      ct_02: 'A second pin stands four hands off: fourth issue, same claim, different crew.',
      ct_03: 'The Board lapsed the dead and re-filed the living in one shift. The rock never noticed.',
    }),
    scan('ceres_vigil', 'Cathedral Vigil', 'sector_ceres_belt', 'poi_ceres_vigil', {
      cv_01: 'A worklight with no work order, burning on a schedule nobody ordered.',
      cv_02: 'Two names welded under the mounting plate. The shipbreak counts tonnage, not names.',
      cv_03: 'The cell is always fresh. The crew that keeps it fresh does not sign the board.',
    }),
    scan('ceres_lapsed_cache', 'Lapsed Claim Cache', 'sector_ceres_belt', 'poi_ceres_lapsed_cache', {
      lc_01: 'Weighed, tagged, never collected. The toll receipt outdates the strike.',
      lc_02: 'The pin above it still holds. The crew under it does not.',
      lc_03: 'Take the ore. The belt already took everything it was owed.',
    }),
    scan('ceres_ash_pin', 'Ash Pin on the Pallas Leg', 'sector_ceres_belt', 'poi_ceres_ash_pin', {
      ap_01: 'A pin cooked to its socket. Its survey ID still transmits on the old band.',
      ap_02: 'Drift crews pass it slow — the ID is still on the books.',
      ap_03: 'The belt keeps its graves in a ledger. This one still pings.',
    }),
    // S-03: the junction's outbound legs, in the two-desk register.
    scan('tethys_marshal_nine', 'Convoy Marshal Nine', 'sector_tethys_junction', 'poi_tethys_marshal_nine', {
      mn_01: 'Meridian paint over a Concord lane keeper. The serial still bleeds through.',
      mn_02: 'Outbound threes form on the lamps. The Tally counts in; this one counts out.',
      mn_03: 'Its on-time log is the shortest file at the junction.',
    }),
    scan('tethys_second_count', 'Second Count Buoy', 'sector_tethys_junction', 'poi_tethys_second_count', {
      sc_01b: 'Concord housing, dark lamps, seal intact. The lease changed; the mount did not.',
      sc_02b: 'The Vesta leg paid a toll before this one. It will pay another after.',
      sc_03b: 'Filed shutdown, filed salvage, filed waiver. Nobody came. The filing is complete.',
    }),
    scan('tethys_refiled', 'The Re-filed Hull', 'sector_tethys_junction', 'poi_tethys_refiled', {
      rf_01: 'Flagged HELD at a bend the lane no longer takes.',
      rf_02: 'The desk was re-filed twice. The hold transferred with the furniture.',
      rf_03: 'Her crew signed the release years ago. The hold did not.',
    }),
    // S-04: the burn's workforce and the foundry's signature.
    scan('vesta_hot_face', 'Hot Face Claim', 'sector_vesta_forge', 'poi_vesta_hot_face', {
      hf_01: 'Seven stamp layers on one pin. The roster is the claim.',
      hf_02: 'Twenty-minute watches. The four-watch crew is still argued about.',
      hf_03: 'The best face in the Forge sits in the burn. Nobody files that as a problem.',
    }),
    scan('vesta_lead_hedge', 'The Lead Hedge', 'sector_vesta_forge', 'poi_vesta_lead_hedge', {
      lh_01: 'Lead doors chalked with watch-tallies. Most run to the floor.',
      lh_02: 'A few columns end mid-tally. Nobody erases those.',
      lh_03: 'The next crew chalks a fresh door. The count stays honest.',
    }),
    scan('vesta_guild_stamps', 'Guild Stamp Post', 'sector_vesta_forge', 'poi_vesta_guild_stamps', {
      gs_01: 'Second Pour at the crown, Third Pour below. The base is all ghosts.',
      gs_02: 'The gallery across the field signs the welders. This signs the work.',
      gs_03: 'A single strike reads as provenance. Unsigned plate does not ship.',
    }),
    // S-05: the drift's kept mooring, the den's doorbell, the kitchen's line.
    scan('pallas_eighteenth', 'The Eighteenth Mooring', 'sector_pallas_drift', 'poi_pallas_eighteenth', {
      pm_01: 'A mooring pin on the Quiessence\u2019s approach, lamp burning over an empty berth.',
      pm_02: 'Seventeen freighters hold formation in the murk. The drift keeps the eighteenth slot on the outside.',
      pm_03: 'Repainted every season. Asking whose season keeps it is bad bookkeeping.',
    }),
    scan('pallas_quiet_bell', 'The Quiet Bell', 'sector_pallas_drift', 'poi_pallas_quiet_bell', {
      qb_01: 'A whistle-buoy on the den\u2019s approach lane. Regulars run the manifold across it once.',
      qb_02: 'Ring twice and the house answers with silence. At the den, silence is a complete sentence.',
      qb_03: 'The only roll the house calls. Nobody is asked to sign it.',
    }),
    scan('pallas_mess_line', 'The Mess Line', 'sector_pallas_drift', 'poi_pallas_mess_line', {
      ml_01: 'Ration pods staged off the market\u2019s south apron, chalk-sorted by skiff and shift.',
      ml_02: 'Every unlisted crew on the fringe eats through this line. The intake overshoots; the surplus clears.',
      ml_03: 'Nobody asks where a pod goes once it leaves the rack. That is the whole arrangement.',
    }),
    // S-13: the memorial markers beside the unplated frontier wrecks — the eulogy register.
    scan('nyx_runner_memorial', 'Runner\u2019s Tally Post', 'sector_nyx_march', 'poi_nyx_runner_memorial', {
      rn_01: 'A tally post beside a stripped wreck. The names it keeps were filed nowhere else.',
      rn_02: 'Toma Reye ran a forged cut with two unpaid hands. The scoring on the flank reads in threes.',
      rn_03: 'Holds and drive were gone before the hull cooled. The post outlasted the paperwork.',
    }),
    scan('rhea_slag_memorial', 'Slagman\u2019s Lantern', 'sector_rhea_cinder', 'poi_rhea_slag_memorial', {
      sl_01: 'A furnace lantern on a cell that still takes charge. Somebody keeps it fed.',
      sl_02: 'Pall Vess, Nera Oku, and the apprentice refused the torch. The ingot reads slag-bound.',
      sl_03: 'The scoring on the bell runs inward. The lantern burns anyway.',
    }),
    scan('haumea_probe_memorial', 'Probe-Keeper\u2019s Stake', 'sector_haumea_rift', 'poi_haumea_probe_memorial', {
      pk_01: 'Anchor knot-work on a survey stake, left by the machine that minds the crack.',
      pk_02: 'RIME-4 came back wrong. Ansi Toro and Bes Mar are recorded at the Anchor.',
      pk_03: 'The shell\u2019s scoring runs inward. No weapon the rift knows does that.',
    }),
    scan('eris_toll_memorial', 'Toll-Book Marker', 'sector_eris_margin', 'poi_eris_toll_memorial', {
      tb_01: 'A torn toll-book page sealed under the plate. The runner HALKETT paid through seventeen times.',
      tb_02: 'On the eighteenth crossing the toll was the hull. Salvors took drive and holds the first day.',
      tb_03: 'The margin keeps what is left. The page keeps the count.',
    }),
    scan('nereid_shoal_memorial', 'Shoal Ledger Marker', 'sector_nereid_shoal', 'poi_nereid_shoal_memorial', {
      sh_01: 'The shoal salvors set this marker by law. The rime keeps the count; the stake keeps the names.',
      sh_02: 'O. Ferro, K. Ferro, and an apprentice nobody carded.',
      sh_03: 'Cut lines on the holds say they were opened after the crew were already ice.',
    }),
    scan('triton_wake_memorial', 'Wake-Bell Marker', 'sector_triton_wake', 'poi_triton_wake_memorial', {
      wk_01: 'A bell buoy with its clapper pulled, tuned silent on the wake drift.',
      wk_02: 'The plate names only the captain — Reva Ils. The wake does not give the other three back.',
      wk_03: 'Kill-marks line the spine like stitching. Too regular to be rock.',
    }),
    scan('eunomia_row_marker', 'Gardener\u2019s Row Marker', 'sector_eunomia_gulf', 'poi_eunomia_row_marker', {
      ro_01: 'A compost post in the Understory\u2019s hand, newer than the wreck it faces.',
      ro_02: 'Row 7 — the hulk YARROW, planted whole. Pell Osta, S. Reck, and the ship\u2019s cat are returned to the garden.',
      ro_03: 'The scoring on the hull predates the planting. The gardener counts what falls.',
    }),
    scan('eunomia_bed_marker', 'Painted-Bed Marker', 'sector_eunomia_gulf', 'poi_eunomia_bed_marker', {
      pb_01: 'Bed 12 — loose tonnage, three crews\u2019 worth of scrap under a compost post.',
      pb_02: 'The names left aboard are written on the stake\u2019s weather side.',
      pb_03: 'Kill-marks point inward from every bearing. Whatever died here was running.',
    }),
    // S-14: the five dressed regions' own scan-lore bindings.
    scan('hyperion_stake_line', 'Second Stake Line', 'sector_hyperion_cut', 'poi_hyperion_stake_line', {
      st_01: 'Claim stakes in the seam\u2019s shadow, filed in the Outpost\u2019s own shorthand: S-LINE TWO.',
      st_02: 'Worked before the cave. Half the stakes name crews the Shaft\u2019s roster dropped.',
      st_03: 'The line is older than the crack in the band. The filing outlived the crew.',
    }),
    scan('hyperion_tag_face', 'Marked Face', 'sector_hyperion_cut', 'poi_hyperion_tag_face', {
      tf_01: 'Auger tally and shift codes on the field\u2019s largest face, painted before the cave took the mast.',
      tf_02: 'One name in a circle. The refinery calls it vandalism; the crews call it the shift board.',
      tf_03: 'The paint predates the drill logs. Nobody files either anymore.',
    }),
    scan('dione_convoy_tally', 'Convoy Tally Post', 'sector_dione_lane', 'poi_dione_convoy_tally', {
      co_01: 'Chalk manifests and berth numbers where the hauler lines form up before the customs read.',
      co_02: 'The convoy count is in Meridian hands. Every flag on the lane agrees this scale is honest.',
      co_03: 'Crews wait out the customs read against this seam. The post is the waiting room.',
    }),
    scan('dione_way_tag', 'Wayline Tag', 'sector_dione_lane', 'poi_dione_way_tag', {
      wy_01: 'Neat block letters, a lane number, a date — filed to within an inch of regulation.',
      wy_02: 'Even the graffiti on the watched lane keeps to the margin.',
      wy_03: 'The customs desk logs it under morale, admissible.',
    }),
    scan('eris_watch_pin', 'Watch Pin', 'sector_eris_margin', 'poi_eris_watch_pin', {
      wp_01: 'A burned survey pin dead-center on the metallic field, pointed at nothing the telescope admits.',
      wp_02: 'The Quiet do not pull dead pins. A pin that watches nothing is the kind that still works.',
      wp_03: 'No signal, no keeper, no filing. The pin was never the payload.',
    }),
    scan('eris_mark_stone', 'Mark Stone', 'sector_eris_margin', 'poi_eris_mark_stone', {
      ms_01: 'A name, a hull weight, a date — in a hand nobody at the Fence teaches.',
      ms_02: 'The filing this mark answers to lives in somebody else\u2019s registry.',
      ms_03: 'On the Margin, the mark that matters is never where the marker is.',
    }),
    scan('eunomia_gulf_stake', 'Gulf Stake', 'sector_eunomia_gulf', 'poi_eunomia_gulf_stake', {
      gu_01: 'A claim stake stamped LICENSE E-1140 in the Understory\u2019s plate script.',
      gu_02: 'The fence\u2019s cutting crews file under a yard license, not a name.',
      gu_03: 'The exotic seam\u2019s last three filings read the same: licensed, uninspected, unreturned.',
    }),
    scan('eunomia_lamp_row', 'Lamp Row', 'sector_eunomia_gulf', 'poi_eunomia_lamp_row', {
      la_01: 'Worklamps strung along the licensed plate drift — half dead, half burning on scavenged cells.',
      la_02: 'The yard\u2019s shift line, strung so the cutting crews find the drift after the fog lifts.',
      la_03: 'The lit half marks where the last crew stopped.',
    }),
    scan('haumea_frost_tag', 'Frost Mark', 'sector_haumea_rift', 'poi_haumea_frost_tag', {
      ft_01: 'A frost-etched tag on the ice field\u2019s clearest face — instrument-log date stamps, one doodle of the fracture the chart will not name.',
      ft_02: 'Observatory crews get bored on the long scans. The mark is the log of the boredom.',
      ft_03: 'The survey post files it as surface contamination, benign.',
    }),
    scan('haumea_listen_pin', 'Listen Pin', 'sector_haumea_rift', 'poi_haumea_listen_pin', {
      lp_01: 'A dropped receiver on the crystalline seam\u2019s edge, still answering the observatory\u2019s ping schedule.',
      lp_02: 'Channel four, on schedule. The acquisition paperwork lists it as recovered.',
      lp_03: 'The ping log disagrees with the paperwork. The equipment cage stopped reconciling the two.',
    }),
    // S-14 remainder: the nine undressed regions' own scan-lore bindings — one entry
    // per new field-edge POI, three-plus fragments each in the region's register.
    scan('kepler_price_post', 'Price Post', 'sector_kepler_scar', 'poi_kepler_price_post', {
      kpp_01: 'A tally post where the Bazaar\u2019s cutters mark rock already spoken for — hull codes, strip counts, favors.',
      kpp_02: 'The stall that owns a stone changes shift to shift. The chalk keeps the last honest answer.',
      kpp_03: 'On the Scar, a price is not a number. It is a name you owe.',
    }),
    scan('kepler_tow_marks', 'Tow Marks', 'sector_kepler_scar', 'poi_kepler_tow_marks', {
      ktm_01: 'Drag-marks and scorch tallies on the seam\u2019s quiet face. One line per late payer.',
      ktm_02: 'The enforcers keep their ledger where the radiation fog eats paint slowest.',
      ktm_03: 'Every mark ends under the carrier\u2019s belly. None of them end anywhere else.',
    }),
    scan('nyx_dark_lantern', 'Dark Lantern', 'sector_nyx_march', 'poi_nyx_dark_lantern', {
      nlp_01: 'A lantern that burns backwards. Lit means the lane is watched; dark means run it.',
      nlp_02: 'The runners who keep it have never once answered for the schedule.',
      nlp_03: 'On the March, the honest signal is the one that says nothing.',
    }),
    scan('nyx_forged_stakes', 'Forged Stakes', 'sector_nyx_march', 'poi_nyx_forged_stakes', {
      nfs_01: 'Claim stakes filed under a registry that exists nowhere else.',
      nfs_02: 'The Fence stakes rock the way it files manifests — forged, tidy, honored.',
      nfs_03: 'Everyone who needs the lane honors the line. That is the whole registry.',
    }),
    scan('orcus_measure_stake', 'Measure Stake', 'sector_orcus_shadow', 'poi_orcus_measure_stake', {
      oms_01: 'A Vael survey stake — an instrument, not a claim mark.',
      oms_02: 'Its tally counts scans in a notation older than the Shadow Cache.',
      oms_03: 'The count increments when nothing is watching it. In the Shadow, that is most of the time.',
    }),
    scan('orcus_shepherd_tag', 'Shepherd\u2019s Tag', 'sector_orcus_shadow', 'poi_orcus_shepherd_tag', {
      ost_01: 'A herder\u2019s tag on the shadow debris\u2019 lead rock. The flock was never driven home.',
      ost_02: 'It names the flock, the driver, and a delivery bearing that ends at the signal\u2019s throat.',
      ost_03: 'The Broken Shepherd\u2019s last job is still posted. The flock is still waiting.',
    }),
    scan('rhea_assay_board', 'Scorch Assay Board', 'sector_rhea_cinder', 'poi_rhea_assay_board', {
      rab_01: 'Scorched assays pinned in sale order. You buy the read, then the rock.',
      rab_02: 'The top pin has been re-hung so often the board reads as a price history.',
      rab_03: 'On the Cinder, the assay is worth more than the claim it condemns.',
    }),
    scan('rhea_escort_tally', 'Escort Tally', 'sector_rhea_cinder', 'poi_rhea_escort_tally', {
      ret_01: 'Hauler marks in one column, escort marks in a shorter one.',
      ret_02: 'The desk files it under weather. The haulers file it under reasons to carry guns.',
      ret_03: 'Every scratch is a run somebody made alone. The column keeps growing.',
    }),
    scan('phoebe_struck_face', 'Struck Face', 'sector_phoebe_echo', 'poi_phoebe_struck_face', {
      psf_01: 'Test-strike scars in a pattern that is almost a scale.',
      psf_02: 'Stones that answer wrong get culled from the song. The face remembers the culls.',
      psf_03: 'The shrine tunes the seam the way a tuner pulls strings — by breaking the wrong ones.',
    }),
    scan('phoebe_listener_post', 'Listener\u2019s Post', 'sector_phoebe_echo', 'poi_phoebe_listener_post', {
      plp_01: 'Two columns on the keeper\u2019s post: those who came to listen, those who came to take.',
      plp_02: 'The second column is longer. Both columns get visited.',
      plp_03: 'The shrine does not stop the takers. It writes them down.',
    }),
    scan('nereid_rime_board', 'Rime Board', 'sector_nereid_shoal', 'poi_nereid_rime_board', {
      nrb_01: 'Claim-lines scratched through the same rime that keeps the salvors\u2019 count.',
      nrb_02: 'A line holds until the ice grows over it. That is the shoal\u2019s whole filing period.',
      nrb_03: 'The board is older than the claim desk. The ice honors both.',
    }),
    scan('nereid_independent_flag', 'Independent Flag', 'sector_nereid_shoal', 'poi_nereid_independent_flag', {
      nif_01: 'A hand-sewn flag, one of a dozen the ice crews fly under the Collective\u2019s cut.',
      nif_02: 'The colors are filed at the Shoal Claim desk and nowhere else.',
      nif_03: 'On the shoal a flag is a signature, not a flag.',
    }),
    scan('proteus_strip_marks', 'Strip Marks', 'sector_proteus_well', 'poi_proteus_strip_marks', {
      psm_01: 'Violet strip-paint in the same hand as the Funnel\u2019s guide strips.',
      psm_02: 'A stone wearing the violet is a stone you are invited not to assay.',
      psm_03: 'The den marks its rock in the same color it marks its throats.',
    }),
    scan('proteus_bearer_post', 'Bearer Post', 'sector_proteus_well', 'poi_proteus_bearer_post', {
      pbp_01: 'Bearer cases stage here before the funnel run. The chalk marks who is owed.',
      pbp_02: 'No names, no cargo, only the count — the only part the den files as evidence.',
      pbp_03: 'The lock opens for the strip-lights, not for hands.',
    }),
    scan('triton_drift_log', 'Drift Log Buoy', 'sector_triton_wake', 'poi_triton_drift_log', {
      tdl_01: 'A telemetry buoy logging how fast the dead metal still travels.',
      tdl_02: 'Eighty million years after departure, the debris is still arriving somewhere.',
      tdl_03: 'The lab files its drift tables quarterly. The wake files nothing.',
    }),
    scan('triton_abandoned_survey', 'Abandoned Survey', 'sector_triton_wake', 'poi_triton_abandoned_survey', {
      tas_01: 'Half a survey grid: stake holes, one bearing line, no completion stamp.',
      tas_02: 'The team filed the seam as measured. The instruments that disagreed were filed as equipment.',
      tas_03: 'In the Wake, an unfinished survey is a finished answer.',
    }),
    scan('sedna_buoy_ledger', 'Buoy Ledger', 'sector_sedna_dark', 'poi_sedna_buoy_ledger', {
      sbl_01: 'Buoy numbers and dark dates. The recovery notes all read the same: left in place.',
      sbl_02: 'The unlit lane\u2019s casualties get a tally post, not a rescue.',
      sbl_03: 'The count grows at a rate the post files as seasonal.',
    }),
    scan('sedna_survey_etch', 'Survey Etch', 'sector_sedna_dark', 'poi_sedna_survey_etch', {
      sse_01: 'Grid lines, sample flags, a return date three seasons old.',
      sse_02: 'The post keeps etching rock for a crew it has stopped expecting.',
      sse_03: 'The alternative is admitting nobody is coming. The etching continues.',
    }),
    // ── The rim POIs merged onto the same sectors: claim stakes with their authored
    // micro-histories, and the six sector wonders — every one carries scan lore too. ──
    scan('nyx_unwritten_bridge', 'The Unwritten Bridge', 'sector_nyx_march', 'world_site_nyx_unwritten_bridge', {
      ub_01: 'Two spans hold a gap the March never bridged on paper. The clamps are the only filing.',
      ub_02: 'The crosswind is a toll with no collector. Open the second clamp and it stops billing.',
      ub_03: 'Nobody wrote the bridge down. Building it twice is how the lane keeps the secret.',
    }),
    scan('nyx_blackglass_lease', 'Blackglass Lease', 'sector_nyx_march', 'poi_claim_blackglass', {
      bg_01: 'Glass-sheared rock under a Quiet cutting front. The docket never carried an origin line.',
      bg_02: 'The lease lapsed the week the Cut-Runner went down. The Fence sells the lapse forward.',
      bg_03: 'A claim whose paper ends at the fence is a claim that was never meant to be read.',
    }),
    scan('hyperion_cutwater', 'Cutwater Anchorage', 'sector_hyperion_cut', 'poi_claim_cutwater', {
      cwa_01: 'The cut\u2019s first anchorage: mooring rings, an assay scale, bunks for four crews.',
      cwa_02: 'Consolidated the season the Shaft took its drift crew. The rings kept the old sizes.',
      cwa_03: 'Haulers still fit the moorings. Nobody files the fit as a vacancy.',
    }),
    scan('kepler_scarline', 'Scarline Hold', 'sector_kepler_scar', 'poi_claim_scarline', {
      slh_01: 'Eleven owners filed straight down the carrier\u2019s debris scar. None of them left it empty.',
      slh_02: 'The Bazaar gets first pick of every plate. That is not a tax; it is the succession rule.',
      slh_03: 'Under the launch rails, ownership is whoever the stalls vouch for this week.',
    }),
    scan('orcus_last_lantern', 'The Last Lantern', 'sector_orcus_shadow', 'world_site_orcus_last_lantern', {
      ll_01: 'A dead lantern on a live intake. The Shadow kept the post after the light filed out.',
      ll_02: 'Its dish still aims where the count said light should go. The instrument outlasted the flame.',
      ll_03: 'Vael survey marks ring the mount. Whatever the lantern last showed, they measured it.',
    }),
    scan('rhea_red_sun_engine', 'The Red Sun Engine', 'sector_rhea_cinder', 'world_site_rhea_red_sun_engine', {
      rse_01: 'A stationary engine bolted to the burn\u2019s math. The ash wall is its exhaust note.',
      rse_02: 'The bleed valve failed mid-cycle. The core stayed hot; the socket stayed cold.',
      rse_03: 'Foundry crews file it as weather. The valve disagrees, on schedule.',
    }),
    scan('rhea_emberwake', 'Emberwake Plot', 'sector_rhea_cinder', 'poi_claim_emberwake', {
      ew_01: 'A corner lot off the Cinder Claim. The flare took the timbers and the assay office together.',
      ew_02: 'The Claim bought ore trucks after. The corner lot was never re-filed.',
      ew_03: 'Scorched stakes at regulation spacing. The burn read the survey before the surveyor did.',
    }),
    scan('haumea_glass_harp', 'The Glass Harp', 'sector_haumea_rift', 'world_site_haumea_glass_harp', {
      ghp_01: 'Three bent chords strung across the fissure\u2019s throat. It sounds when the crack shifts.',
      ghp_02: 'The Observatory logs every note and files the harp as an instrument it did not order.',
      ghp_03: 'Each chord is a real free mass pretending to be a string. The last one ends the music.',
    }),
    scan('nereid_ship_in_ice', 'The Ship Inside the Ice', 'sector_nereid_shoal', 'world_site_nereid_ship_in_ice', {
      sii_01: 'A whole keel inside the floe, grown into the ice like a set bone.',
      sii_02: 'The rime keeps it pristine. The shoal keeps it catalogued under weather.',
      sii_03: 'Salvors cut the seam once and stopped. The shore cradle is still waiting.',
    }),
    scan('nereid_shoal_exchange', 'Shoal Exchange Rock', 'sector_nereid_shoal', 'poi_claim_shoal_exchange', {
      sx_01: 'One scale, same shift: ice crews and the Shoal Claim settling under the Collective\u2019s cut.',
      sx_02: 'It outlived two waystation managers and every indoor-market proposal on file.',
      sx_03: 'The rock is the referee because the rock never left. That is the whole charter.',
    }),
    scan('eunomia_stepwell', 'The Stepwell', 'sector_eunomia_gulf', 'world_site_eunomia_stepwell', {
      swl_01: 'Two ballast steps sunk into the band like a stair built for weather.',
      swl_02: 'The gulf recoils on a schedule the steps interrupt. Nobody signed the plumbing.',
      swl_03: 'The Understory gardens around it. Whatever it steps down to stays unlisted.',
    }),
    scan('sedna_far_ledger', 'Far Ledger', 'sector_sedna_dark', 'poi_claim_far_ledger', {
      fld_01: 'A plinth of filed claims the registries refused: plates, bearers, debts in hull-mark.',
      fld_02: 'The survey post reads every entry and amends none. Reading is not agreeing.',
      fld_03: 'Every line is honored. Nobody has survived dishonoring one to contest the custom.',
    }),
    scan('dione_wayline', 'Wayline Charter', 'sector_dione_lane', 'poi_claim_wayline', {
      wl_01: 'A chartered berth where convoys formed before the customs read. The clock still runs.',
      wl_02: 'Concord moved the scan line half a lane inward. The charter did not move with it.',
      wl_03: 'The formation marks are still painted. Convoys form at the Exchange now, on newer paint.',
    }),
  ],
});
