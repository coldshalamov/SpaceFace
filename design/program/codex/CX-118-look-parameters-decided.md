# CX-118: Look parameters, decided. Light, material, sky and post values per scene, so the look never drifts (implements CX-050/051/088)

Chunk: H · Wave 4 · Owners: the renderer's lighting and post (`src/render/**`, Nocturne lights), the materials, and the
region and arena data

These are **targets the renderer must express**. Map them to the engine's real parameters; where a parameter does not
exist, use the closest equivalent and log `ASSUMED:` (TASTE-RULES §3).

## Global rules
- **Tone:** filmic tonemapping (ACES or AgX equivalent), exposure set per scene below, and no auto-exposure flicker. Any
  adaptation is slow (≥ 2 s) and only between places.
- **Bloom:** threshold ≥ 1.0 (only real emissive sources bloom), intensity ≤ 0.35, a mip-chain bloom (never a blur
  blob). Each bloom source has a mesh you can point at (CX-050).
- **Shadows:** the key light casts. Contact softness is small (a tight penumbra on the deck). Shadow tint is deep blue
  (multiply the shadow fill by about `#1a2340` at 35%).
- **Fog and haze:** only where there is air or dust (halls, belts). Never in open space.
- **Speculars:** decks and hulls have roughness 0.35-0.65 with variation maps, so key lights make readable highlights.
  Nothing has roughness below 0.2 except glass and ice.

## Per scene
| Scene | Key light | Fill | Sky / backdrop | Exposure | Signature light |
|---|---|---|---|---|---|
| Title hangar (CX-054) | warm work spot `#ffd6a0`, one shadowed spot | `#2a3550` low | the wreck field and stars | -0.3 EV | the tug's Line glow in the distance |
| Foundry (Swarm) | furnace and pour light `#ff8a3c` from the channels | `#1c2a44` | enclosed hall: no sky | 0.0 | the pour channels, banded |
| Breaker Yard | sodium `#ffb35a` floods | `#202838` | dim, the yard's mouth to space | 0.0 | cutting-torch white flickers (sources on the torches) |
| Ice Quarry | cold `#bfe3ff` rim + warm `#ffcf9a` work-lights | `#16243a` | ice walls | -0.2 | light through ice (translucent) |
| Signal Spire | storm violet `#b08cff` + white beacons | `#191c33` | a gas giant limb | -0.1 | periodic lightning as a real light source |
| Drydock 9 | clinical white `#f2f6ff` floods | `#232a36` | half-built carrier hull | +0.1 | red alarm sweeps (a source on the beacons) |
| The Reach (Helios) | sun `#fff1d6` | `#203050` | blue-black, the emerald nebula band `#3fd6a0` at 25% | 0.0 | Helios's sun-ring lit face |
| The Belt | low amber sun `#ffc07a` | `#1d2638` | dust lanes catching the sun | -0.1 | god-rays through the dust (CX-050) |
| Ceres Deep | small white-blue sun `#dfeeff` | `#101b2e` | near-black, ice glints | -0.3 | ice field twinkles |
| Red Wake Waste | red dwarf `#ff7a5a` | `#24161a` | rust haze, wreck silhouettes | -0.2 | wreck graveyards backlit |
| The Quiet | almost none | `#0b0f1a` | true black, sparse stars | -0.6 | your own lights; swarmlight |

## Materials (classes)
| Class | Base | Roughness | Metal | Emissive |
|---|---|---|---|---|
| Hull plate | painted metal, a faction tint (CX-063) | 0.45 ± 0.1 | 0.7 | trims only (CX-047 lit trims) |
| Deck plate | worn steel (the existing Foundry deck) | 0.55 ± 0.1 | 0.8 | none |
| Rock | the CX-087 classes | 0.7-0.9 | 0.0-0.2 | rare-core cracks only |
| Ice | translucent blue-white | 0.15-0.3 | 0.0 | none (light passes through) |
| Glass and canopy | dark tint | 0.05 | 0.0 | the interior glow if crewed |

## Targets
CX-050's audit and sky checks, plus: every scene's filmstrip matches its row (judged on the frames in the receipt),
and no scene's mean luminance changes by more than 15% between two captures of the same moment (no drift).
