# Dubai map and playable visits

Use **Explore Dubai** for the spaceship approach, or **New York to Dubai** for the automatic crossing. The A380 is a separate local flight around Dubai. The game menu also offers direct starts on foot and in both new vehicles.

| Start | Things to try |
|---|---|
| Fly A380 | T starts takeoff assistance on 12L. Use W and S for throttle, down arrow to pull up, up arrow for nose down, left and right arrows to bank, Q and E for rudder, K for gear and B for brakes. L toggles return and approach assistance while airborne. V cycles views. Stop before using G to leave. R resets to the runway. |
| Marina boat | W powers ahead, S reverses, A and D steer and Space brakes. V changes between helm and chase. U changes the highlighted dock. Follow the amber channel to the Palm, Royal or Creek. Use G in calm water at the dock under 6 knots. Walk to the end of the pontoon and press G to reboard. |
| Fountain | The 48-second cycle repeats. F at the railing restarts the water show. |
| Dubai Mall | Walk into the atrium and across the gallery to six counters. Use F when an action appears. |
| Souk | Eight stalls flank the main lane. Walk through the north gate to the Creek pontoon. |
| Atlantis and The Royal | Explore each resort from its own stretch of the crescent promenade. |
| JLT | The waterfront faces Almas East Lake. The other two basins are Almas West and Lake Allure. |

## Map scope

The data comes from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) via [Geofabrik's Gulf Cooperation Council extract](https://download.geofabrik.de/asia/gcc-states.html). The modified databases are offered under the [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The in-game menu links to the [data download notice](/earth/dubai-atlas.txt).

The city's landing frame predates this data. Its north follows the coast. The transform in `scripts/dubai/projection.py` rotates the features around Downtown and compresses travel between anchor districts. The street data covers a clipped metropolitan window, including some bordering areas. The database excludes tunnels, restricted lanes, many paths, parking aisles and outlying roads. Long roads consist of many segments. Building records are oriented envelopes with inferred heights where map attributes are unavailable. Complex podiums, setbacks, interiors, and multi-level interchanges need individual work.

The airport and the existing walkable districts use custom geometry and take precedence over the extract. The airport has parallel runways, scheduled traffic, terminal groups, freight stands and a custom landing circle and crew pickup. Its apron and concourses have been adjusted for clearance around the game's existing gate and taxi paths. The main shoreline, Marina, Palm, Creek and Water Canal use simplified game geometry. Three JLT lakes and 180 of The World's island outlines use simplified mapped rings. Only the dedicated play areas have scripted interactions. The shops and encounters are fictional. Driving directions use the through routes and local streets maintained by the game. Additional mapped roads can be driven freely, with nearest street names in the car. There is no turn-by-turn coverage of all new lanes. The boat guide follows one marked channel. It cannot plan a path around every obstacle if you leave it.

## Rebuilding the data

From the repository root, use a Python environment with osmium and shapely. The original extract snapshot was dated December 25, 2026. A later extract will change counts.

```sh
python3 scripts/dubai/collect.py /path/to/gcc-states-latest.osm.pbf /tmp/dubai.jsonl
python3 scripts/dubai/bake.py /tmp/dubai.jsonl public/earth/dubai-atlas.bin
python3 scripts/dubai/coast.py /tmp/dubai.jsonl src/earth/dubai/islets.json public/earth/dubai-land.bin
python3 scripts/dubai/lakes.py /tmp/dubai.jsonl src/earth/dubai/lakes.json
npm run build
```

All integers are little endian. The atlas starts with four unsigned 32-bit values, magic 0x31425844, segment count, building count, and byte length of the trailing UTF-8 JSON array of names. Each record is 12 bytes.

* The four signed 16-bit segment coordinates are endpoints in half metres. Two bytes give half width in decimetres and the arterial flag, followed by a 16-bit name index.
* A building starts with signed 16-bit centre coordinates in half metres. Three unsigned 16-bit fields give width and depth in quarter metres and height in metres. The two final bytes encode yaw in 1/256 turns and a facade seed.
* The land file is a series of unsigned 16-bit category and vertex count pairs followed by that many signed 16-bit X and Z pairs in metres. Lake and island rings are JSON arrays in metres. The build emits standalone copies of these JSON files.

## Rendering and verification

The atlas loads only during Dubai preparation. A failed atlas request falls back to the procedural grid. A 1,250 m tile holds one instanced batch of road strips and one height-sorted batch of buildings. The engine drops short buildings and road meshes at distance, retaining a mipmapped terrain plan and a reduced skyline in the water reflections. The detail budget is lower in Low mode. A spatial index keeps the full collision data active independently of render distance. There is no live map API dependency during play.

Run the following checks with a local dev server and GAME_URL pointing at its origin. The visits test also runs against the production preview or public site using the regular user interface. Set SHOTS to a directory for screenshots. Set FLY=1 for a real-time takeoff.

```sh
node scripts/test-dubai-navigation.mjs
node scripts/test-dubai-launch.mjs
node scripts/test-dubai-airliner.mjs
node scripts/test-dubai-atlas.mjs
node scripts/test-dubai-district.mjs
node scripts/test-dubai-visits.mjs
node scripts/test-dubai-walk.mjs
node scripts/test-intercity.mjs
```
