# Dubai map and playable visits

Use **Explore Dubai** for the spaceship approach, or **New York to Dubai** for the automatic crossing. The A380 is a separate local flight around Dubai. The game menu also offers direct starts on foot and in vehicles.

In third person on foot, hold **P** for a close-up of your character. During a conversation the camera frames the other person instead. Release **P** to go back to the normal view. **V** switches between first and third person. The camera checks for walls and falls back to the regular view if there is too little space. Swimming, boarding and flight keep their own controls.

| Start | Things to try |
|---|---|
| DXB gates | Walk forward to A3 and use F to board the A380. In the terminal U selects a gate or the exit. Check departure details at A1, A2 or A4 with F. The departures are scripted. |
| Nissan Patrol | Start in the marked arrivals bay. Use W and S for drive and reverse, A and D for steering, Space to stop, V for driver view, G to park or reboard and R to recover. U changes the route between Marina Walk and the desert. Choose before the fork. T toggles cruise assist when near the route. Manual inputs cancel it. |
| E11 | Join Sheikh Zayed Road near Downtown in the Patrol. This start is south of the Al Ain exit. Use T to continue toward Marina Walk. |
| Dune buggy | Use the same manual driving controls as the Patrol. Follow the ruts and flags toward the camp. Leave the vehicle with G at a stop. |
| Fly A380 | T starts takeoff assistance on 12L. Use W and S for throttle, down arrow to pull up, up arrow for nose down, left and right arrows to bank, Q and E for rudder, K for gear and B for brakes. L toggles return and approach assistance while airborne. V cycles views. Stop before using G to leave. R resets to the runway. |
| Dubai Marina | Start at eye level on the east promenade. Press U to select the Marina Mall terrace, Pier 7 and the Mina 07 jetty in sequence. Press F at shop counters or the Pier 7 directory. C hides the controls. |
| Marina shops | Use F to talk to Salim, Leila, Asha and Dani. The west path leads down to the marina. Cross at the pedestrian signal or take a parked car with G. |
| Marina boat | W powers ahead, S reverses, A and D steer and Space brakes. V changes between helm and chase. U changes the highlighted dock. Follow the amber channel to the Palm, Royal or Creek. Use G in calm water at the dock under 6 knots. Walk to the end of the pontoon and press G to reboard. |
| Safa Park | Follow the paved path past the park sign. C opens a first-person walk with the map and prompts hidden. Press C again for controls. V still changes the camera. |
| Metro | Board at Airport Terminal 3 with G. Use V for carriage, exterior and cab views. C toggles a clear view. |
| Workday | Follow one of eight commuters on both legs of their journey. Use the bracket keys to switch commuters, Y to take over walking, H to advance the day and T for a train skip. |
| Fountain | The 48-second cycle repeats. F at the railing restarts the water show. |
| Dubai Mall | Walk into the atrium and across the gallery to six counters. Use F when an action appears. |
| Souk | Eight stalls flank the main lane. Walk through the north gate to the Creek pontoon. |
| Atlantis and The Royal | Explore each resort from its own stretch of the crescent promenade. |
| JLT | The waterfront faces Almas East Lake. The other two basins are Almas West and Lake Allure. |

## Map scope

The data comes from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) via [Geofabrik's Gulf Cooperation Council extract](https://download.geofabrik.de/asia/gcc-states.html). The modified databases are offered under the [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The in-game menu links to the [data download notice](/earth/dubai-atlas.txt).

The city's landing frame predates this data. Its north follows the coast. The transform in `scripts/dubai/projection.py` rotates the features around Downtown and compresses travel between anchor districts. The street data covers a clipped metropolitan window, including some bordering areas. The database excludes tunnels, restricted lanes, many paths, parking aisles and outlying roads. Long roads consist of many segments. Building records are oriented envelopes with inferred heights where map attributes are unavailable. Complex podiums, setbacks, interiors, and multi-level interchanges need individual work.

The airport and the existing walkable districts use custom geometry and take precedence over the extract. The airport has parallel runways, scheduled traffic, terminal groups, freight stands and a custom landing circle and crew pickup. Its apron and concourses have been adjusted for clearance around the game's existing gate and taxi paths. The main shoreline, Marina, Palm, Creek and Water Canal use simplified game geometry. Three JLT lakes and 180 of The World's island outlines use simplified mapped rings. Only the dedicated play areas have scripted interactions. The shops and encounters are fictional. Driving directions use the through routes and local streets maintained by the game. Additional mapped roads can be driven freely, with nearest street names in the car. There is no turn-by-turn coverage of all new lanes. The boat guide follows one marked channel. It cannot plan a path around every obstacle if you leave it.

## Marina on foot

The east walkway covers 820 game metres. The outer rails, storefronts, jetty openings, height sampling, planters and walking routes use the same local coordinate system. The waterfront includes 19 accessible shops and a Pier 7 directory. Shop counters give a short response. The two shops up on the boulevard have the longer character conversations and errands. A shared pedestrian batch includes clerks, friends, joggers and people looking over the water. The two additional yacht gangways are for walking. Mina 07 remains the playable boat.

The game compresses the geography. The Marina Mall frontage, Pier 7, the Marina Gate cluster, JBR residences and Address Beach Resort are visual interpretations. Tenants from the local OSM extract have been rearranged, with representative counters and a fictional Marina Market. The map does not document every present-day business or interior. Lighting uses the existing late-afternoon sun, independently of the social clock.

The [morning walk](https://www.youtube.com/watch?v=O2VWfORT-8c) and [evening walk](https://www.youtube.com/watch?v=en7wGwIaJTg) informed street-level materials, railing heights, awnings, boat berths and planting. Additional visual references include [Marina Walk](https://www.visitdubai.com/en/places-to-visit/marina-walk), [Pier 7](https://www.visitdubai.com/en/restaurants/pier-7), [Marina Gate](https://www.aedas.com/en/project/the-residences-at-marina-gate/), [Address Beach Resort](https://www.killadesign.com/portfolio/address-beach-resort/) and [Dubai Marina Yacht Club](https://www.dubaimarinayachtclub.com/berthing/). No footage is shipped.

The paving uses [ambientCG Tiles 143](https://ambientcg.com/view?id=Tiles143), CC0. The two JPEGs in public/earth contain the 1K colour and a 768px packed texture with the OpenGL normal's red and green channels and roughness in blue. Only the Dubai region loads them. A single-channel contact map is built from static fixtures at district setup. Water reflections use a reduced-resolution mirrored camera, and glass samples a shared city probe. All are raster effects.

The local traffic simulation covers 15 signal sites, including the crossing southeast of the Marina shops. A 70-second cycle separates turning traffic from people on foot. Nearby sedans and SUVs have wheels driven by distance travelled, occupants, transparent windows and brake lamps. The closest fleet uses at most eight detailed cars on high or four on low. Expressway routes run separately. The effects bus adds directional water, foliage and café ambience with a quieter night mix.

Run the navigation and traffic tests below with Node. The Marina browser test expects the development server at http://127.0.0.1:5198. Use TEST_QUALITY=low to check the reduced scene. The visits test works on the production bundle with GAME_URL pointing to its origin.

## Street views and parks

The park layer adds mapped lawns and paths. It clips paths around active roads, buildings and reserved approaches. Trees, benches, lamps and the park visitors are generated. A small pool of nearby pedestrians uses the same animated figures as other Dubai visits. The renderer skips benches, individual leaves, balconies, storefronts and roof details beyond their viewing range. Tiny buildings without recorded heights get lower estimates based on the original footprint area.

Glass uses a shared view of nearby structures and park canopies. The renderer captures a single 128-pixel cube face per update (64 on low), switches after all six faces are ready, slows while stationary and disables the effect high above the city. Moving people, tiny details and interiors are omitted. Water has its own reduced skyline pass and shares local tree and palm silhouettes with the windows. Station finishes and the train interior are artistic reconstructions.

Run `node scripts/test-dubai-parks.mjs` for survey, pedestrian and collision checks. With the development server on port 5198, `node scripts/test-dubai-atlas.mjs` samples the rendered cube and measures city views. Use `TEST_QUALITY=low` for the lower tier. The browser route test is `node scripts/test-dubai-visits.mjs safa metro workday`.

## Expressways and desert

The route control points in `src/earth/dubai/highways.json` are hand-fitted to the projected OSM roads and the game's airport, crossings and activity areas. Each entry stores x and z in local metres with an optional height above the road. The game publishes the data at [dubai-highways.json](/earth/dubai-highways.json). E11, E311, E611, E66 and E44 cover portions of those corridors. The airport feeder, junctions and desert spur are adapted for gameplay. This is not a navigation dataset. Real distances, exits, gates, traffic patterns and schedules differ.

The two guided trips are outbound drives from DXB. Cruise follows a fixed driving line and disengages on an obstruction. It does not reroute through the full street network. The buggy uses four surface samples, changing traction and gravity at dune crests. A shared triangle grid supplies heights to the renderer and to the wheels near the marked loop. The trail, relief and camp are fictional.

The [Nissan design release](https://global.nissannews.com/en/releases/240904-00-j), [local Patrol specifications](https://en.nissan-dubai.com/vehicles/new/allnewpatrol/specifications.html) and [Concourse A project](https://daep.gov.ae/en/our-airports/dubai-international-dxb/concourse-a/) informed the custom vehicle and terminal models. The models and handling are approximations.

Run `node scripts/test-dubai-drive.mjs`, `node scripts/test-dubai-gates.mjs` and `node scripts/test-dubai-dunes.mjs` for road, boarding and terrain regressions. For menu, view, driving and gate checks, run `node scripts/test-dubai-visits.mjs gates patrol buggy e11` against a running game with GAME_URL set to the site origin. The development-only atlas test also checks guided trips against the city's collision grid.

## Rebuilding the data

From the repository root, use a Python environment with osmium and shapely. The original extract snapshot was dated December 25, 2026. A later extract will change counts.

```sh
python3 scripts/dubai/parks.py /path/to/gcc-states-latest.osm.pbf public/earth/dubai-parks.json
python3 scripts/dubai/collect.py /path/to/gcc-states-latest.osm.pbf /tmp/dubai.jsonl
python3 scripts/dubai/bake.py /tmp/dubai.jsonl public/earth/dubai-atlas.bin
python3 scripts/dubai/coast.py /tmp/dubai.jsonl src/earth/dubai/islets.json public/earth/dubai-land.bin
python3 scripts/dubai/lakes.py /tmp/dubai.jsonl src/earth/dubai/lakes.json
npm run build
```

All integers are little endian. The atlas starts with four unsigned 32-bit values, magic 0x31425844, segment count, building count, and byte length of the trailing UTF-8 JSON array of names. Each record is 12 bytes.

* The four signed 16-bit segment coordinates are endpoints in half metres. Two bytes give half width in decimetres and the arterial flag, followed by a 16-bit name index.
* A building starts with signed 16-bit centre coordinates in half metres. Three unsigned 16-bit fields give width and depth in quarter metres and height in metres. The two final bytes encode yaw in 1/256 turns and a facade seed.
* The park file stores versioned JSON with names, polygons, holes and mapped pedestrian paths. Coordinates are in half metres. The engine builds paths and planting once when the player visits Dubai.
* The land file is a series of unsigned 16-bit category and vertex count pairs followed by that many signed 16-bit X and Z pairs in metres. Lake and island rings are JSON arrays in metres. The build emits standalone copies of these JSON files.

## Rendering and verification

Direct Dubai starts build the Gulf coast and the shared sky independently of New York. Intercity flights prepare the destination before departure. Hovering over or focusing a city option starts preparing that region. On a fresh desktop profile with a fine pointer, pausing on the main menu for 750 ms prepares Dubai by default. On return visits the game uses the last city. Data saver, a reported 2G or 3G connection and hidden tabs suppress speculative starts. This trades extra background bandwidth on the game menu for a shorter wait after selection. The public landing page stays independent.

Session and district scripts take priority over map data. District initialization starts the survey, land and park requests once these modules have loaded. The production build checks a lossless round trip of the survey before compressing it. If the compressed file fails, the browser requests the original atlas. A small layer of tall buildings and major roads ships with the production Dubai module. Direct production starts use this layer and the handcrafted streets immediately, even on a cache hit. The full survey is prepared separately. The preview uses a smaller ground texture until the full-resolution plan has reached the GPU. The background job stages the remaining surveyed buildings, collisions, roads, ground plan, parks and shadows together. The navigation chart refreshes offscreen. If both downloads fail the skyline and handcrafted areas remain playable until a reload. A worker produces the coastline, normals and dune heights in parallel. The same calculation can run in slices on the main thread.

The game retains the whole spatial index for collision, navigation and shadows. The renderer sizes each 1,250 m tile's building buffers by distance. The reflection pass shares those buffers. Road strips near the player appear first and a small time budget per frame fills the surrounding ring. Distant details give way to the mipmapped ground plan and skyline. Low mode has a smaller detail budget.

Resident scans stream nearest first within 90 m, two people at a time. Animated stand-ins remain visible until the entire scan decodes. Leaving the region or moving beyond 145 m releases the scan. Crowd portrait sheets and clothes load on first use, and the paving textures load on approach to the Marina.

The production player bundle includes a small, vertex-coloured version of the pilot derived from the same scan at build time. It uses the same joints while the full scan and its two maps download. If the scan fails, the original fitted suit takes over as soon as it is available. The survey and body downloads retry once after nine seconds without new bytes. The second attempt allows twenty seconds of inactivity. Leaving the streaming radius cancels the request without retrying.

In both regions a worker builds pilot geometry and the skin noise volume. A shared queue admits one decoded character or paving texture per animation frame. Existing materials remain visible until their replacement is ready.

`test-dubai-entry.mjs` times the menu click, first city HUD, and first in-world map with the pedestrian HUD active for on-foot starts. For the rooftop flight it measures the first active New York HUD. It records network timings, startup long tasks and frame intervals, with screenshots and JSON when given a directory. Compare an immediate click with a prepared menu separately. The frame sample starts 1.1 seconds after arrival.

Run the following checks with a local dev server and GAME_URL pointing at its origin. The visits test also runs against the production preview or public site using the regular user interface. Set SHOTS to a directory for screenshots. Set FLY=1 for a real-time takeoff.

```sh
node scripts/test-dubai-navigation.mjs
node scripts/test-dubai-signals.mjs
node scripts/test-dubai-marina-audio.mjs
node --test scripts/test-dubai-people.mjs
node scripts/test-dubai-marina.mjs
node scripts/test-dubai-visits.mjs waterfront launch marina
node scripts/test-dubai-launch.mjs
node scripts/test-dubai-airliner.mjs
node scripts/test-dubai-atlas.mjs
node scripts/test-dubai-district.mjs
node scripts/test-dubai-visits.mjs
node scripts/test-dubai-walk.mjs
node scripts/test-intercity.mjs
node scripts/test-intercity.mjs --from-dubai
node scripts/test-dubai-entry.mjs burj /tmp/burj-cold
DWELL=4500 CHECK_DETAIL=1 node scripts/test-dubai-entry.mjs burj /tmp/burj-first-menu
BURST=1 CHECK_DETAIL=1 node scripts/test-dubai-entry.mjs burj /tmp/burj-burst
node scripts/test-dubai-entry.mjs rooftop /tmp/nyc-cold
node --test scripts/test-city-streaming.mjs scripts/test-building-damage.mjs
HOVER=1 DWELL=6000 node scripts/test-dubai-entry.mjs marina /tmp/marina-prepared
FALLBACK=1 node scripts/test-dubai-entry.mjs burj /tmp/burj-fallback
DELAY_MAP=6500 node scripts/test-dubai-entry.mjs burj /tmp/burj-streaming
CHECK_DETAIL=1 STALL_MAP=1 DELAY_PILOT=7200 node scripts/test-dubai-entry.mjs burj /tmp/burj-stall
```
