# Light (src/earth/light/)

References
- Hillaire 2020, *A Scalable and Production Ready Sky and Atmosphere Rendering Technique* (EGSR; slides: https://blog.selfshadow.com/publications/s2020-shading-course/). Tables, multiple-scattering series, coefficients.
- Bruneton & Neyret 2008 (transmittance table mapping): https://ebruneton.github.io/precomputed_atmospheric_scattering/
- three r187 `PMREMGenerator` (cube PMREM), and our own `render/raytrace.ts` for patching the light chunk.

How it works
- `atmosphere.ts`: transmittance 256×64 and multi-scatter 32×32, then the sky as ONE 3D table (azimuth 96 × elevation 192 × height 32,
  0–34 km), baked once: the sun is fixed and the planet bends away from under the camera, so height, elevation and azimuth are all it depends on.
  Same art-scaled planet (1,400 km) as `eBend`, so the baked horizon and the drawn one coincide.
- Haze: 24 × 48 × 32 (azimuth, elevation, distance² to 420 km) in a 768×48 atlas, redrawn only when camera height changes by 0.2 %. Two fetches
  in `eAerial`. Alpha is green transmittance; red/blue follow by a power. Above 1–9 km the last 38 % before the horizon melts into the limb;
  the drawn world fades to the dome's sea between 84 and 128 km from the origin (`eEdge`), hiding the terrain square's edge.
- `shadows.ts`: "height below which the sun is hidden", six maps on five 1792 × 2240 sheets (RG16F: height, distance to the blocker; 77 MiB; low
  quality 896 × 1120) with rows along the sun's direction: Manhattan in two maps slanted to follow the island (1.9 × 1.75 m a texel, towards the sun × across), airfield 2.0 × 0.8 m, boroughs
  6.7 × 6.7 m; the range and the far country share the last sheet (40 × 17, 293 × 117 m). Towards the sun a shadow is a straight ramp, which filtering
  gives back whole: that is the way to save texels. Halving across, or 2048² sheets, visibly eats narrow gaps of sun on roofs. Neighbouring rows of the slanted pair are offset up the avenue, so points step 4.7 m (4.9 at the airfield) towards the sun before asking. Max-plus doubling, ten passes per 256-row band.
- `ShipShadow`: 1024² silhouette with mips; the mip is the penumbra (1 cm per metre of gap). Under 500 m only.
- `dome.ts`: far-plane triangle drawn after everything solid; sun disc; stars and nebula reused from `world/sky.ts`, turned so its sun is
  ours, fading in 9–25 km. Six PMREM skies by altitude band for the ship; `scene.environment` stays the ground's.

Art knobs (atmosphere.ts): `SUN_SPACE`, `SUN_PATH` (2: colour of a sun 9° up), `SKY_PATH`, `SKY_SUN`, `SKY_GAIN`, `MIE_S/A`. Sunlight gets whiter with height
but its brightness is held back (0.35th power): an eye adapts.

For shader writers
- `eSunColor` is sea-level sun; use `eSunAt(y)` for anything high (clouds, peaks). Units are irradiance: radiance = albedo × E / π.
- `eSky(dir)` is the sky seen from the GROUND (reflections); `eSkyFrom(dir)` from the camera's height (backgrounds).
- `eFill` (`fillAt`): the shade is right by the book (sky ÷ sun on level ground 0.40; the IES clear sky at 20° says 0.42), and looks black in a street,
  because eyes and cameras open up for it. So sky and bounce are drawn ×(2.0, 1.75, 1.4) up to 40 m above the ground, easing to ×(1.2, 1.15, 1.05) at 300 m.
  An artistic choice, not physics: a wall in full sun gains under 10 %, level ground in sun about 25 %. `eAmbientRaw` is without it (clouds).
- `INDIRECT_DONE` marks the end of the indirect light in `withEarthLight`; the hangar's patch looks for it and for the `eLit` line.
- `eAmbient(n)`: sky + bounce for any normal. `eAerialAdd` / `{ additive: true }` for glows. All helpers work in vertex shaders too.
- `light.walker` (feet, or null): an analytic capsule in `eSun`. Things one texel row wide (lamp posts) are dropped from the baked casters.
- Bakes compile with compileAsync and let frames go by (`gpu.ts`: `compiled`, `nextFrame`): in the game's background build no main-thread
  task over 50 ms came from here; longest measured slice 20 ms.

Left: lamp posts and cranes' thin parts cast nothing; penumbra across a shadow's long side is one texel (0.8–1.7 m) whatever the distance;
haze is not shadowed (no shafts); reflections step between six altitude bands.
