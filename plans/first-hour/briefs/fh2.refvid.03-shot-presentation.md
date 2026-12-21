# Make each shot traceable from barrel to contact

`fh2-refvid-03-shot-presentation` · FX-36 · reference-video-flight · [Build map](../../../build_map.md#flight-and-combat-decisions)

**Presentation only.** A flash offset and barrel pulse in the draft leave alternation and mesh recoil unproven. Alternate visible sockets on accepted discharges only where the actual fire pattern alternates. A paired simultaneous shot still uses both. Recoil moves the mount locally, never the camera or collision centre. Use the existing impact owner for hit feedback and [07](fh2.refvid.07-combat-information.md) for the wallet.

**Files:** `src/render/vfx/weaponImpactVfx.js`, `src/render/renderer.js`, `src/audio/audioSystem.js` **Lane:** render

**Check in play.** Fire through a turn. A miss, shield hit and hull hit give different truthful results.

## 04  Make the cause of a hit obvious

### One chain of events

1. **Trigger.** At rest the sight is four fine corner marks with an empty centre. The player's ordinary aim can pass over scenery. A predicted enemy intercept uses a hollow diamond. The current aim and the prediction remain visually distinct. Keep existing targeting assistance settings.
2. **Discharge.** The actual shot chooses the barrel. Attach the flash and the visible streak to that same muzzle. Real dual hardware may alternate left then right. A single physical muzzle gets one flash. If an asset lacks the named socket, use the simulation's launch position and record the art defect separately. Never paint a second damaging-looking streak solely to make a picture symmetrical.
3. **Flight.** Bright head, tapered tail. Use the position at launch and the latest displayed position of that projectile. A trail stays behind during a turn. One low frame rate should not cause a bullet to appear beyond its first collision. Cut the final stroke at the contact.
4. **Impact.** A shield hit briefly lights a curved patch on the struck side. Bare metal ejects small hot chips along the surface normal. Stone emits colder angular fragments and a dust fan. A strike on a closed gate answers with sparks on the steel. The enemy behind it receives no flash, hit tick or damage.
5. **Confirmation.** A successful damaging hit contracts the sight by 3 screen pixels for 60 ms, then releases over 90 ms. A real shove without damage uses one short outward chevron on the pushed side. Only a confirmed player kill adds the wider, broken four-corner mark for 150 ms. A terrain strike makes a sound in the world and leaves the combat sight alone.
6. **Aftermath.** For a small Wasp, put the hottest component at the failure point for 70 ms. Two or three distinctive fragments inherit its travel and move clear for about 350 ms. The next target must be readable through the dying effect by 120 ms. Gameplay wrecks and collectible chips keep their real lifetimes. The size or age of a visual particle never decides collision.

### Give the three starters a vocabulary

| Weapon | From behind | From above | Sound |
| --- | --- | --- | --- |
| Pulse | White core, cyan edge, tail one third of the visible hull length. A 45 ms flash sits tight to the nozzle. | A narrow, broken stitch. At maximum zoom out keep a 1.5 px head so a moving shot survives. | A hard, pitched tick and a very short electric tail. The fifth-shot pair has a slightly lower second tick. |
| Autocannon | Amber tracer one sixth of hull length. The exposed barrel travels back 6% of its visible length over 35 ms and returns over 85 ms. | Broad head, short copper fleck, larger chips at the target. | A low metal crack with a separate clack on the return. |
| Concussion | Two pale crescents leaving the muzzle and one dense white travelling core. The real recoil moves the hull. | A contact crescent expands along the shove vector over 110 ms. Use the enemy's movement to show force. | A short pressure thump. The secondary slam comes from the struck wall or body at the actual later contact. |

Pixels above are at 1280 × 720. Scale with the existing HUD scale. Keep the centre of the sight open. Resolve shield versus hull through damage that was actually applied. Group simultaneous pellet sounds per victim for 50 ms. At high rate, preserve the onset of each shot but share the decaying tail. Cap overlapping player-gun tails at three per family. A kill takes priority over a tail. Never turn the sound cap into a limit on bullets.

**A deliberate miss is useful.** Fire across a wall, through a gap and into a Wasp without releasing. Three different answers are required. First a metal tick and sparks, then a streak with no impact sound, then a hit acknowledgement at the Wasp. The important result is that the player can tell how to correct their aim.

**Where.** `src/systems/weapons.js` owns the launch and resulting shot. Follow combat damage and destruction to confirmation. `src/render/vfx/weaponImpactVfx.js`, `src/render/vfx.js` and `src/render/renderer.js` have impact and socket paths. `src/audio/audioSystem.js` owns the voice mix. Avoid adding another fire listener that duplicates an existing effect. The current recording is silent, so judge the proposed mix by ear.
