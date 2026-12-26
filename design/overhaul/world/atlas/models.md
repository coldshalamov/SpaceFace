# What needs building

[Atlas](README.md) · [Concept sheets and prompts](art/README.md) · [Tools](tools.md)

Start with the working silhouette. A wreck a pilot can enter needs an inside, a visible lower lip, an exit seen in reverse and collision that agrees with the hole. A distant skyline can share a small repeating kit. Don't commission a new ship just to tell two work shifts apart.

## Spend first on reusable parts

| In order of first use | Build once | Variants and moving parts | When it earns a finished model |
|---|---|---|---|
| Aim and line | No new hull mesh. One screen-space centre, particle ticks, world contact ring and glass filament. | A bracket, under-hull bite, fingertip, arrow and bow lip all use the same grain shape. | Aim stays exact and a player can name both the selected ship and F candidate in a crowd. |
| Cargo and breakage | One shoulder-high cargo corner, handle, strap, rib and torn plate. | Mate two halves at a real seam. Paint stamp, wear and size distinguish fresh cargo, worth salvaging, and set dressing. | A thrown, dropped or stolen piece is recognisable on the return trip. |
| Pressure machines | Fixed banded foot, toothed pivot, clamp, ratchet, break pin and scorched floor socket. | Launch column and mirror cheek need their own profiles. Share drive, brake and power-off state. | A player can predict a grab, a rebound and the spent state with colour turned down. |
| Flight entrances | A load-rated jamb, roof hatch pair, inner sill, two-sided rail and counterweight cage. | 90 light craft, 128 straight ore cut, 160 cargo gallery, larger turning chamber. Trim follows the actual clear width. Size height separately. | A player flies a load in and out from both views without touching invisible geometry. |
| Industrial inhabitants | Kit the existing worker or pirate hull with forks, winch, side tank, survey dish, cheap armour and removable cargo. | Thin paired forks for salvage, broad square nose for blockers, side arms for gardeners, raised white bar for law. Animate the **work** before adding paint. | A stranger recognises intent before a voice line. Only the shepherd needs a wholly different body on these routes. |
| Light and life | Shared post, socket, crane lamp, laundry rack, folding awning, window strip and clipped sign panel. | Crisis closes shutters or interrupts a shift. Quiet returns relight it. Keep route lights steady against ambient activity. | Traffic entering a berth changes the picture even when nobody is talking. |

The 90/128/160 figures are **clear openings** in world units. A 90 aperture is not rated for the 104-wide lump. A 128 bore needs the rock centred and a straight line. Do not infer turn clearance from width alone. The measurements in [research](research.md) control the first grey pass.

## Sector shopping list

The second column names existing **data references** from the [sector cards](../../../../src/data/sectors.js) and [frontier regions](../../../../src/data/frontierRegions/). A key or a named landmark is a reuse lead. It says nothing yet about back faces, collision, exact dimensions or render cost. The third column is the proposed delta. **New** needs a distinct silhouette or articulation. **Kit** means assemble, recolour or cut an interior into an existing family first. Use the linked sheet for lighting and the original block's piece table for placement.

| Sector | Start with | New work and visible state change |
|---|---|---|
| [Helios Prime](home.md#helios-prime) | `place_dead_hulk`, `place_tally_post`, `place_landmark_candle_fleet`, Helios Station | **New** split coil cradle that opens into bare ribs. **Kit** scalloped crane market, white weigh shed, net roofs and price rack. Reuse a yellow work tug with one fork missing, a bright weld, cabinet and bent/straight piling. Read the asymmetric fork overhead and the sideways recovery in chase. For the claim, animate drill, hook and drive separately. |
| [Ceres Belt](home.md#ceres-belt) | `place_ceres_grave_shard`, `place_worklight_tower`, Mill | **New** chalk pillar set with fading prints and breakable cross-wall revealing a real bore. **Kit** yellow cage, miners' gun rests, paired headlight shutters. |
| [Vesta Forge](home.md#vesta-forge) | `place_vesta_furnace_crown`, Morrowglass and cold drill | **New** four-clamp rotor with tow handle. **Kit** modular sluice, six slab gates with moving shadow, crane, cave glass holding cargo silhouettes. |
| [Tethys Junction](home.md#tethys-junction) | Customs Gate, `place_lane_pin`, switchyard stock | **New** habitable engine and coupler. **Kit** sleeping, market and open freight cars on one 90-long chassis. Three families use horn and roof silhouette as well as paint. |
| [Hyperion Cut](home.md#hyperion-cut) | `place_hyperion_caved_shaft`, claim tugs | **New** patinated dish quadrant and centre plate. **Kit** striped rim stalls, steward light bars and four distinct rival attachments. |
| [Pallas Drift](crossings.md#pallas-drift) | `place_claim_mark`, Drift Market, existing rocks | **Kit** bevel a returning stone to reveal its socket. Rooted stones have tall polished feet. A vacant socket and a damaged surface tell different stories. |
| [Io Reach](crossings.md#io-reach) | `place_io_reach_wreck`, `place_memorial_array` | **New** inhabited warship wall with broadside, laundry bay and a cut-through service hold. **Kit** mirrored bow and dishes. Guns must visibly traverse. |
| [Charon Expanse](crossings.md#charon-expanse) | `place_charon_colony_service_barge`, `place_slurry_tank` | **New** hinged fungal gills hugging the barge, root collar and plantable socket. **Kit** five bed wedges, charred state, gardeners' arms and burner tails. |
| [Sker Haven](crossings.md#sker-haven) | `place_landmark_skerris_throne`, Sker Bazaar, actual lost hulls | **New** tier winch with a captive pin and visible drop footprint. **Kit** beam spans, segmented chain, pink auction rail, welded trophy mount. |
| [Veil Nebula](roads.md#veil-nebula) | `place_asteroid_seamed`, `place_rock_crystal_monolith` | **Kit** a cracked gate clamp and tide marks. The wave is one moving field with a visible front. Avoid an opaque shell. |
| [Ashfall Reach](crossings.md#ashfall-reach) | `place_ash_pin`, Burn Lamp, Vault Maw | **New** cut shell, wheel sector with replaceable strut and a square keyed cradle. Reuse the lower half as the empty bowl. |
| [Nyx March](crossings.md#nyx-march) | `place_worklight_tower`, `place_dead_hulk` | **Kit** six bolt-on stilt kitchens and unlit knife-wing. Dust trails need a true endpoint and fading height, including in chase. |
| [Kepler Scar](crossings.md#kepler-scar) | `place_aftermath_wreck_liner_bow_authored_down`, Scar Bazaar | **Kit** slate ribs, worn drum, striped posts. **New** slack catch net that visibly takes load and draws it to the counter. |
| [Orcus Shadow](roads.md#orcus-shadow) | `place_orcus_signal_plinth`, scrap families | **New** asymmetric shepherd with two folding arms, cable guide and a gauge shaped like the missing plate. It *carries* things now, so the arms need an open and a holding pose. Four row stands with cut-outs, and one empty stand that's plainly waiting. |
| [Rhea Cinder](swarm.md#rhea-cinder-and-the-foundry) | `place_rhea_slag_hauler`, `place_tally_post` | **New** the flue: one black pipe mouth, 240 across, that coughs. **Kit** one bale, r 13, in three heat states (white, orange, grey) that stacks flat on itself, since the whole town wall is that one model instanced. Catchers are existing tugs with a scorched mitt on the winch. |
| [Haumea Rift](swarm.md#haumea-rift-and-cryo) | `place_haumea_fracture_mouth`, Rift Observatory | **New** the lip: a run of ash cliff edge that reads as a drop from straight above, with rope grooves worn in it. **Kit** a stake with a winch drum and a bell, a hut with one window, a knot. The knot matters more than anything else here: tied by hand, not one of yours, and readable at 40 units. Never model what tied it. |
| [Eris Margin](roads.md#eris-margin) | `place_comms_array`, `place_nav_buoy`, any cargo model that already exists | **Reuse** thirty drifting pieces of other people's cargo, dressed only by frost and a spin. **Kit** one plain buoy, unpowered sister hull and a second copy of the coil cradle with your ship's old paint beneath it. |
| [Phoebe Echo](roads.md#phoebe-echo) | `place_phoebe_shard_sphere` | **Kit** three faceted strikes at different heights. Each needs a fill level you can read from above, since it's a four-second fuse: dim, half, brim, spent. The burst is a flat fan toward the crystal opposite, and never a ring. |
| [Nereid Shoal](crossings.md#nereid-shoal) | Nereid Waystation, `place_dead_hulk` | **New** reversible house with roof and furnished underside. One working hinge and a corner with a missing tooth. **Kit** eight domestic tells and a street socket. |
| [Proteus Well](swarm.md#proteus-well-and-lagrange) | `place_proteus_funnel`, `place_cold_locker` | **New** one brass bell mouth, r 60, on a gantry arm, with a clapper that moves when something goes in. Used six times, told apart by dents. **Kit** parcel nets and a skimmer: an existing thief hull with a long thin hook. |
| [Triton Wake](roads.md#triton-wake) | `place_triton_aperture_monolith`, `place_sensor_mast` | **Kit** groove cross-section, two banks, tooth and recovery pocket. Telegraph actual fast ice by aligned gouges. |
| [Eunomia Gulf](crossings.md#eunomia-gulf) | Gulf Hulk, `place_hush_gap`, liner kit | **New** hinged tail and detachable occupied compartment. **Kit** long hull sections, projected fall shadow, low red trade lamp. |
| [Sedna Dark](roads.md#sedna-dark) | `place_sedna_ringworld_arc`, road keeper | **Kit** one lamp that's a load: post foot, cage, handle, lit and dead. It goes in a socket or hangs on a Rope with its light swinging. Its pool of light has to be real, because a convoy steers by it. |
| [Dione Lane](roads.md#dione-lane) | `place_customs_pylon`, weigh deck and pit | **New** linked scoop, pivot and chain drive. **Kit** patched canopy and weight-striped barge. |
| [The Bolus](crossings.md#the-bolus) | Swallowed Rib, Last Manifest, muscle, harvest pegs | **Keep** the existing pieces. Inspect from behind before authoring back surfaces. Add a contracting side fold only if the chase route needs it. |

## Strange cargo, first

Seven small models, and they're the best value on this page: each is used in every sector. All seven have to be told apart as a silhouette at 24 pixels, on the end of a moving line, with colour off.

| Piece | Size | What it looks like | Moving parts it needs |
|---|---|---|---|
| [Heartstone](../blocks/strange.md) | r 9 | A black polished lozenge with one curved, socket-shaped face | None. It *leans*: the face always turns toward Pallas |
| Post seed | r 7, grows to r 14 by 60 tall | A knuckle of bark on four stubby roots | Roots trail, tuck, grip. The post is a second model that grows out of it in about a second |
| Flare drum | r 8 | A dented oil drum with a pull ring | Cap blows off. Light and sparks are effects |
| Gulper | r 11, fat r 16 | A leather bag that's mostly mouth | Chew, snap, bulge, spit. The only one with a rig |
| Loud crystal | r 9 | Three blue-white blades in a clamp | Four brightness steps |
| Dead shim | r 7 | A flat black wedge with a notch, and nothing on it | None. Everybody *else's* lamps flicker |
| Dust sack | r 10 | A tied cloth sack, leaking | Bursts into the dust effect Nyx already needs |

**[A harpoon skiff](../blocks/harpoons.md)** is an eighth: small, white, r 11, a winch on its nose and big brake flaps that open when it's hooked on. Its line is dull steel with orange flags, never glowing. **[Everybody's Ropes](../blocks/ropes.md)** need no models, only the thin plain line.

## The arena kit

| Room | Reuse | Build for this room | Unit variants |
|---|---|---|---|
| Foundry | Present banks, furnaces, gates, loose freight, shop and press heads. **Add early:** a bolted grating, 90 across, lit from below, and roof-hung stop posts for the wheel | Breakaway floor cassette, carrying lip, pour channel, revolving wheel spoke and matching socket on the lower floor | Charger noses show a bare back. Bombers carry a visible belly. Mark the Regent's five plates and two machine strike arcs. |
| Lagrange | Existing ring, warship, jaw, Tidal Engine dressing | Twelve-segment inner lamp ring with growth collars, two actual holes in the wreck and a vane pair on a common axle | Give loose gun houses a traversing barrel. Keep an unmistakable silhouette on a braced ship. The returning Tide wears the player's debris. |
| Cryo | Cold lanes, warm wrecks, Manifold Warden dressing | Reusable thin ice tile, bright safe edge, irregular black lip, trapped-hull block and rising deck | Ghosts write in frost. The Boiler's heat fins open on the warm pass. Ice uses a simplified copy of the trapped hull and never spawns a second paid enemy. |

**Production order.** Finish the sight and one worked machine first. Prove the grab, turn, release and aftermath using grey geometry. Then one close and one distant model, with sockets, damage state, bottom, jambs and collision proxy reviewed together. Instance repeated static parts. Keep active transformations and hit surfaces on the authoritative body. A moving convoy can be represented cheaply at range, but it must have a single stable identity when approached. If the first prototype cannot show the trick clearly with sound off, spend the next pass on shape and motion before detail.
