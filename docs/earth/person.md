# People on Earth

## Individual full-body scans

The eight named Dubai residents and the Earth pilot each use a different clothed [HSRD-100 scan](https://www.digitalrealitylab.com/blog/hsrd-100/). [Credits and model IDs](../../public/credits.txt) are linked in the game menu. The residents keep their dialogue, voices, story and schedules. Their faces, outfits and hair come from the new cast.

`src/person/fullScan.ts` decodes a packed mesh and a 15-joint palette. Each visible scan takes one draw in the main pass. The pilot follows the existing joint transforms and foot placement. Residents follow the existing stride, gesture and conversation controllers. The rigs share retargeted CMU walking and running cycles. Facial landmarks drive blinking, gaze and mouth movement in `scanMaterial.ts`. The faces animate from a neutral scan. There is no separate performance capture for each actor.

`src/earth/dubai/life.ts` starts loading residents inside 90 m, uses the scans inside 64 m (36 m on low) and releases them past 145 m. On low, resident clothing textures decode at 768² instead of 1536². The 512² face maps stay sharp. The pilot loads independently on Earth. The original models cover loading, failed requests, distant people, station scenes and first-person control grips. Background visitors keep the crowd renderer.

### Rebuilding the scans

Run from the repository root in a Python environment with NumPy, SciPy, Pillow, fast-simplification and xatlas. Tested on macOS with Python 3.14. The normal game build uses the committed files in `public/earth/cast/` and needs no Python or remote data.

```sh
python3 -m pip install numpy==2.5.5 scipy==1.18.1 pillow==13.0.0 fast-simplification==0.2.0 xatlas==0.0.11
work=$(mktemp -d)
python3 scripts/person/cast/fetch.py "$work"
clang++ -O3 -std=c++17 -dynamiclib scripts/person/cast/transfer.cpp -o "$work/transfer.so"
python3 scripts/person/cast/atlas.py "$work" "$work"
python3 scripts/person/cast/rig.py "$work"
```

On Linux use `c++ -O3 -std=c++17 -fPIC -shared` in place of the macOS compiler flags. The download script verifies the nine source archives against pinned checksums. The atlas pass simplifies the meshes to roughly 32,500 triangles before seam repair, preserves extra detail on the head and samples the original surface into new UVs. The rig pass separates joined limbs, fits the bind poses and packs the weights, geometry and face landmarks. Keep the work folder to iterate on rigging without downloading or reprojecting the textures again.

With the dev server on port 5198, run `node scripts/person/cast-shots.mjs <folder>` for close-ups, group views, gestures and locomotion. Run `node --test scripts/test-dubai-people.mjs` for geometry and pose checks. Set `CHECK_SCANS=1` in the production Marina test below to check that only the Marina residents and pilot stream in.

## Tailored pilot and fallback figures

`src/person/` (runtime) + `scripts/build-person.mjs` with `scripts/person/` (sculpting) → `public/person.bin`. The original pilot and resident models incorporate a common facial scan, fitted separately to each character. The following notes describe these models.

**Head, hands, boots**: signed distance fields in millimetres, surface nets, projected back on to the field, thinned by curvature. Proportions follow Farkas' averages for men, moved a little off them so he is somebody (head 197 × 153, face 139, pupils 63 apart, mouth 53, nose 35 wide; the figures are from memory of the tables, not checked against the book). Slightly asymmetric on purpose. Any helper that stops early must stop further out than the widest blend (27 mm): `tube` once did not, and the skin had 0.6 mm steps that read as thin straight lines.
**Flight suit**: a cut pattern dropped on the posed body by a small-step XPBD cloth solver, twice: arms down, and sitting. Both drapes are un-posed to the bind pose; at run time the vertex shader blends them (shape and normals) by how far each elbow, knee, hip and shoulder is bent. So folds are real and they change. Zips, pockets, seams, patches are laid on by ray and follow both.
**Hair**: 7,000 locks combed over the skull with a whorl, a parting sweep and a hairline chart, thinning out over the last centimetre. Within 1.8 m a lock on top is drawn as three, and clipped hair as eight single hairs 0.26 mm wide (twice life, or they vanish). Two shifted highlights after Scheuermann. Alpha to coverage, so it needs MSAA.
**Skin**: diffuse from a table of N·L × curvature (Penner), six-gaussian profile (d'Eon); red runs a little further into shadow edges; two specular lobes; light through the ears. Colour, pores, lines, beard and freckles come from masks in the vertices, one 48³ noise texture and a hashed grid for the stubble. The face also uses a colour atlas and the shared scan texture. Each scale of relief lasts until it is finer than two pixels. Lips: red part 6 and 10 mm high (men's means 5.9 and 11.2).
**Eyes**: ball plus cornea bulge; the iris is refracted behind it; lids 1.8 mm thick with a wet pink edge, blinks and jumps of the gaze. The catchlight is put there: a patch of sky at a fixed place on the cornea.
**Self-shadow**: a 1024² map tight round him, along the sun, in his own frame, to 30 m. It is drawn from `pose()`, between frames: drawn from `onBeforeRender` it broke the scene's pass in two. The bone texture goes up only when a joint has moved; twice a frame made the GPU wait for itself (6.3 → 0.1 ms at 29 m).
**Cost**: file 1.48 MB. Three figures, by the distance to his face: to 1.8 m, to 12 m (about 120,000 triangles), beyond (about 22,000; the plan was 8,000). At 3024 × 1890, frames with him less frames without: 3.1 ms at 0.7 m, 1.3 at 4 m, 0.9 at 10 m, 0.4 at 25 m, measured with other work on the machine (earlier runs said 1.7 to 3.3 at 4 m). The 0.4 ms planned for 4 m is not met.
**Precision**: bones are taken relative to his root and vertices go to the screen through the model-view matrix. Through world space he would shiver by 1 mm out on the airfield.

**Gait** (`gait.ts`): feet follow planned paths and are locked to the ground (slide up to 0.1 mm a frame walking, 1.3 mm running, most of it at toe-off), hips stay within reach, legs are solved. Compared with Winter's and Perry's curves: walk at 1.6 m/s, stride 1.56 m, knee 6° at strike, 22° loading, 56° in swing; run at 4.4 m/s, 180 steps a minute, 28 % stance, knee 113° in swing. `phase`: a heel strikes at every multiple of π, the right one at 0; count it up by `speed / strideAt(speed) · 2π · dt`. Pass NaN and he counts himself.

## Using him
- `createPerson()` returns at once; he appears when `ready` settles. `preloadPerson()` starts the download early. Compile his shaders behind a curtain (`renderer.compileAsync`), or the first frame hitches.
- `root` between the soles. In a seat: `root.y = hip point − HIPS_UP`. Steering wheel: set `person.wheel` (from the middle of the hips: centre, rake, radius). `GRIP` in `gait.ts` fits a rim 31 mm thick: another thickness needs other finger bends.
- `astronaut.ts` calls `pose()` by itself when the suit it was given has one; the Moon's space suit is untouched.
- `setHeadVisible(false)` for first person; he keeps the head's shadow. `bones.neck.visible = false` works too.
- `setArms(false)`: no hands, sleeves cut 12.5 cm below the shoulder (every point below goes to one, by the upper arm's bone: by their own bones a bent elbow pulls it into ribbons), for better ones on the same bones (the driver's: `src/earth/car/hands.ts`).
- Through his own eyes the self-shadow map lies round his arms, and its taps stop turning where the blur is many pixels wide: they showed as stripes on the sleeves.
- Lit by `withHangarLight(withEarthLight(…))`. `earth: false` for a scene with three.js lights (he uses its first directional light for the self-shadow).
- `/person-lab.html`: turntable and poses. `node scripts/person/shots.mjs <folder> face,body,walk`: photographs.

## Fallback facial surfaces and shared motion

[Character credits and sources](../../public/credits.txt) are also linked from the game menu. Both conversions run offline. The compiled assets ship with the game and draw from its own origin. Neither process requires a change to `person.bin`.

- For the face, place `LeePerrySmith.glb`, `Infinite-Level_02_Disp_NoSmoothUV-4096.jpg` and `Map-SPEC.jpg` from the credited Three.js release in a folder. Run `node scripts/person/bake-scan.mjs <folder>` with Chrome installed. The script checks the GLB version and projects the front surface of the scan into a 384 × 512 registration. The channels store depth, displacement detail and specular response. A further 16 rows hold the pilot’s skin scattering table so it shares the same WebGL sampler. This produces `public/earth/skin-relief.png`.
- `src/person/scan.ts` shares the texture and shaders across the two rigs. Each resident has a separate fit. Eyelid rims and the opening between the lips keep their animated shapes. The pilot uses the same displacement in his depth pass. While the map loads, the underlying geometry stays visible. Surface detail fades with pixel size.
- Up to three named residents in conversation range (5.5 m) share a single additional instanced hair draw. It reuses the pose and material and is omitted on low quality.
- For motion, put `02.asf` and `02_01.amc` through `02_03.amc` in a folder. Run `python3 scripts/person/bake-motion.py <folder>` with NumPy and SciPy installed. Forward kinematics yields two walk cycles and a run, each with 32 samples of 14 channels in `src/person/captureData.ts`. `capture.ts` interpolates these by phase and pace into a reusable array. The clip starts at left heel contact, half a cycle from the pilot's phase origin.
- Both rigs combine the captures with their own foot placement and upper body controls. Conversation, work, driving, swimming and flight gestures remain procedural. The full bodies and hair are modeled separately from the scan.

## Sources
Scheuermann, *Practical Real-Time Hair Rendering and Shading* (SIGGRAPH 2004); Penner, *Pre-Integrated Skin Shading* (SIGGRAPH 2011); d'Eon & Luebke, *GPU Gems 3* ch. 14; Macklin et al., *Small Steps in Physics Simulation* (SCA 2019); Mikkelsen, surface-gradient bumps; lip heights from [a study of men's lips](https://pubmed.ncbi.nlm.nih.gov/35290428/); Winter, *Biomechanics and Motor Control of Human Movement* (table 4.1, gait curves); Perry & Burnfield, *Gait Analysis*.

## Crowd and fallback close-ups

Dubai residents and visitors share a head mesh with a finer profile at the eyelids, lips and jaw. Scalp sections follow the underlying skull. The near mesh adds tapered locks and geometry inside the mouth. A single four-component instance attribute carries gaze, head tilt and the small nod at each step. The face uses the existing portrait and speech data, shaded irises and a moving corneal highlight. Each walker keeps their own gaze state across detail changes. Street and crossing walkers advance their step from distance travelled and ease to a halt when waiting. The detailed street crowd remains capped at six near and 24 intermediate figures, or 18 intermediate on low. Distant and overflow street walkers can use the simpler crowd.

With the dev server on port 5198, run `node scripts/person/portraits.mjs <directory>` for eye-level checks of the pilot, residents and visitors across several angles, expressions and detail levels. Run `node scripts/person/dubai-shots.mjs <directory>` for whole-body poses. `SHOTS=<directory> node scripts/test-dubai-walk.mjs` exercises both shop districts, including the hold-P camera, gaze, speaking and hand-offs. Use `LOW=1` for low quality. The production check `GAME_URL=<origin> SHOTS=<directory> node scripts/test-dubai-visits.mjs waterfront marina` walks the promenade, frames the player and speaks to Salim through the regular controls.

## Tailored pilot detail and checks

The player uses a separate rig. The eyes use the current bone orientation for the lid shadow and corneal highlight. A change in direction lifts the brow and sustained exertion changes the jaw and mouth corners, easing back during recovery. Hair and eyebrows use the same offsets in the visible and shadow passes.

The hand generator adds nail beds, pale free edges and palm and joint masks. The skin shader reads them in the hand region. The flight suit adds fine creases at bent joints, fading with distance. Free wrists and fingers relax with the gait and change grip on a ladder. Driving and flight controls retain their fitted grip. Hair tips respond to turns, steps and landing compression in both the colour and shadow passes.

Run `node scripts/person/test-player.mjs` after rebuilding `public/person.bin` to check decoding, nail and palm masks, first-person visibility, the hand poses and hair motion. With the game served on port 5198, give `node scripts/person/shots.mjs <existing-directory> bust,body,hands,walkF,run,drive` a directory for the visual checks.
