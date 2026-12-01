# CX-088: Region skies you'd recognise in a screenshot. Each region has its sky, its sun and its light

Chunk: H/E · Wave 4 · Owners: the background and deep-field rendering (memory `spaceface-deep-field-background`), the
regions data, and `07_LOOK_AND_LIGHT.md`

## The rule (01 §6)
"Space is deep blue-black, never grey; each region has a sky you would recognise in a screenshot; the key light is warm
and the shadows are deep blue."

## The lead's call: six regions, six skies
| Region | Sky | Sun / key | Signature |
|---|---|---|---|
| **The Reach (Helios)** | deep blue-black with a distant emerald nebula band (the Freelancer frame) | warm white-gold sun | Helios silhouetted against the nebula |
| **The Belt** | dense dust lanes catching sunlight | low amber sun | god-rays through the dust (CX-050 shafts) |
| **Ceres Deep** | near-black with cold blue ice glints | small white-blue sun | ice fields twinkling |
| **The Storm** | violet storm clouds of a gas giant | lightning flashes as light sources (calm, periodic) | the giant's limb on the horizon |
| **Red Wake Waste** | rust-brown haze with dead wreck silhouettes | a red dwarf | wreck graveyards backlit |
| **The Quiet** | true black with sparse stars | almost no key: your own lights matter | swarmlight (CX-077) |

## Build
1. **Per region:** a skybox or a layered deep field (stars, a nebula volume via a cheap layered texture, the sun disc),
   plus its key light, colour and direction.
2. **Transitions:** crossing between regions on a lane blends the skies over 10 s, never a pop.
3. **Measure:** the sky luminance and hue checks from CX-050, plus a "recognisable" test: a small classifier (a colour
   histogram plus a nearest centroid) identifies the region from a random frame with ≥ 90% accuracy.

## Targets
| Target | Measure |
|---|---|
| The region classifier reaches ≥ 90% on 60 random frames | the test |
| The sky costs ≤ 0.5 ms GPU at Low | the GPU timer |

## Don'ts
- No grey space. No sky that swamps the HUD's contrast (the bench contrast checks over each sky).
