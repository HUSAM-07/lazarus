# Earth: brief for everyone building it

You can now enter the Earth. From wherever you hit the atmosphere you come down over one place:
**Port Halden**, a coastal city under snow-capped mountains, in an HD world with real gravity and air.
You fly down through plasma and cloud, feel the air take hold, and land: on the runway, a roof, a field, the sea.

An original, fictional place. Procedural only: no downloaded assets, no new npm packages. Three.js 0.187 (WebGL2),
TypeScript, Vite. British spelling in player-facing text.

## Look (from the references we collected on Pinterest and X)
- **Composition**: aerial concept paintings of an alpine coast: jagged snow peaks at the back, a river winding down
  through dark forest and pale farmland, a *small, dense* glass-and-concrete downtown on a peninsula, a harbour with
  moored boats and white wakes, wooded headland and islands. Vancouver from the air at sunset is the closest photo.
- **Light**: last good hour of the day. Low warm sun from the west-south-west (`EARTH.sun`, ~18° up), long shadows
  modelling every ridge and tower, cool blue shade, warm haze that goes blue with distance. Never flat, never grey.
- **Depth by layers**: each ridge paler and bluer than the one before. Broken cumulus with golden tops and shaded
  bases that you descend through; valley mist.
- **Read at every height**: 30 km (a coastline with curvature), 5 km (city and river as a pattern), 500 m (blocks,
  traffic, trees), 5 m (standing on the runway: texture, paint, grass). Break up tiling; no noise mush; no plastic.
- **Entry**: blue limb above, orange plasma wrapped round the ship, white-hot at the leading edges.
- **HUD**: fine 1 px lines, wide-tracked small capitals, one ice-blue accent (`#a9d8ff`), amber/red only for warnings.
  Fonts: PP Frama (see `src/ui/styles.css`). Restrained motion: ease-out, 180–400 ms, nothing bounces.

## Contract
- `src/earth/layout.ts`: where everything is. Read-only: ask main (SendMessage to "main") to change it.
- `src/earth/types.ts`, `ground.ts`, `world.ts`, `lab.ts`: owned by main. Read-only.
- Each agent owns one folder (or named files) and edits nothing else. Keep the exported names and signatures in the
  stubs: others already build against them. Add to them freely.
- Frame: metres, y up, −z north, origin at the waterfront, sea at y = 0. World positions fit in floats: no rebasing.
- Every material goes through `withEarthLight(mat)` (standard materials) or includes `EARTH_LIGHT_GLSL` +
  `EARTH_CURVE_GLSL` with `earthUniforms` (custom shaders): apply `eBend()` to the world position in the vertex
  shader, light with `eDiffuse`/`eSun`, finish with `eAerial`. Pass the UNBENT world position to the fragment helpers.
  No three.js shadow maps, no extra lights in the scene (they would recompile the ship's shaders).
- Output linear HDR into the half-float buffer; tone mapping (AgX), bloom (threshold 1.6) and vignette come later.
  Sunlit white surface ≈ 1; sky ≈ 0.3–0.9. Never output NaN or negatives: one NaN pixel blacks out the frame through bloom.
- `init` runs while the player is flying in space: slice it with `await ctx.breathe()`, no block over ~10 ms, whole
  world built in under ~12 s. Prefer baking on the GPU (then read back what the CPU needs).
- `update` runs every frame: allocate nothing.
- Low quality (`ctx.quality === "low"`) must cost about half.

## Budget (this Mac: M4, at 2560×1440, MSAA 2, median GPU+CPU ms). The whole Earth frame must stay under 14 ms.
terrain 2.2 · city 3 · nature 1.8 · water 1.2 · light/sky 0.6 · clouds 2.8 · post 1.8. Draw calls: under 300 in all.
Measure by difference: `--bench` with and without your module, `--size 2560x1440`.

## Testing
Test server: already running at http://localhost:5198 (no live reload; reload picks up edits). Don't start another, don't stop it.
- `node scripts/earth-shot.mjs <outDir> "name|cam|look" ... [--q "only=light,terrain"] [--size 2560x1440] [--bench] [--eval "js"]`
  e.g. `"arrive|-2500,700,5200|600,120,-900" "field|-6400,g+4,-1000|-3000,g+8,-1060"`. Read the PNGs and judge them hard
  against the look above, at all four heights. `window.__lab` is documented in `src/earth/lab.ts`.
- `scripts/chrome.mjs` for anything custom. Always use it: it mutes audio (the user insists) and holds a machine-wide lock
  so only one Chrome uses the GPU. Keep a session under ~60 s, several views per session; others are waiting.
- Outputs go in `/private/tmp/claude-501/s/690256694655/scratchpad/<your-name>/`, not in the repo.
- `npx tsc --noEmit -p .` must pass for your files (somebody else's half-written file may not: ignore those).
- Don't commit, don't touch git, don't deploy. No Chrome extension or browser-pane tools.

## Craft
- Spend a few minutes on references for your part first (WebSearch: papers, talks, shader write-ups), then build.
  Record what you used in `docs/earth/<your-name>.md`: 10–30 lines, links, key numbers, how it works, what's left.
- Comments in the house style: say why and give the numbers; see `src/render/raytrace.ts`. No comment noise.
- Lessons already paid for: shared scratch vectors must not be passed twice in one expression; after any shader
  change check brightness and look at the picture; first-use shader compiles freeze a frame.
- Finish the job: iterate on the pictures until you'd put them in a trailer. Then report in under 200 words: what's
  built, measured ms, known flaws, anything another module must know.
