# Street: traffic, people, furniture, Times Square, trees

`src/earth/street/`, `createStreet`. Everything is instanced, gathered round the camera each frame, and shares the city's light. Nothing is allocated per frame.

## For others
- `street.obstacle = { x, z, r, vx?, vz?, hx?, hz?, angle? } | null`: the player or the player's car. Vehicles brake for it, walkers step round it.
- `street.light(x, z, dx, dz)`: metres to the next stop line for a driver there and what its light shows (0 green, 1 amber, 2 red), or null. The trip in `scripts/test-earth.mjs` stops at red with it.
- `street.near(x, z, r, out)` fills `out` with moving cars (`NearCar`: box, yaw, speed) and returns how many. `street.hit(id)` stops one for a while. Parked cars and furniture are in `street.solids`.
- Yaw: a car faces (cos, -sin). Road surface is +0.05 m, pavement +0.17 m (`ROAD_Y`, `WALK_Y` in `lanes.ts`, which imports nothing from `place`, `furniture` or `screens`: those three read each other while loading).

## Traffic (`network`, `signals`, `traffic`, `lanes`, `vehicles`)
- 9000 vehicles on ~24 000 lanes and ~51 000 paths through junctions. Within 120 m of the camera they move every frame, to 450 m about 20 times a second, beyond that 4 times.
- Following is the Intelligent Driver Model. A car books its path through a junction, and paths that would touch exclude each other. After six seconds of waiting it is next in turn.
- Lights are a function of time only (60 s cycle), so signals, cars and walkers never disagree. Two junctions with no room between them obey the first light: both green at once may never happen, and that locked whole avenues.
- Stop lines and crossings stand further back where streets cross at a slant. The plan decides (`setA`, `setB` in `city/streets.ts`), and paint, signs, people and cars all follow it. 20 of 22 600 lane ends are more than 2 m off, 19 of them where a ramp joins in mid-block and no line is painted. Nine crossings that a bridge turns into are closed (`Signals.shut`): people don't use them, no bars are painted (`SHUT` on top of the set-back) and their signal heads always show the hand; cars still have their stop line.
- Something still in the way: after 3 s (not at a red light) a car goes round it if there is room. After about 16 s without a way round it dissolves and comes back out of sight.
- Where a bridge or the expressway comes down it has the avenue's green. Where a bridge ends at an avenue its lanes turn into the outer lanes and the street opposite turns right into the kerb lane, so both can share one green. Where there are enough lanes ahead each lane of the bridge gets an exit of its own.
- Nobody books a junction he cannot leave, and nobody stops on a lane under 15 m (`short`): he books through it. Where Broadway passes within 75 m of another avenue its light keeps the other's time.
- The block before a bridge's foot (Second Avenue at 61st Street) is as short. The light before it ends its green 4 s before the one at the foot, so the block empties and the side street finds room. Out of step the avenue stood for 109 s; starting together, the side street for 146 s.
- `ease` thins the traffic on lanes that share their exits with others, that lead to blocks under 35 m, or that end at a tee; `pass` does so for raised roads whose foot has few exits. `feed` waits while a queue stands at the foot.
- Where a road widens, no road leads into the new lane (`open & 1`): two in three cars move over from the lane beside it (`shift`). Nothing appears out of nothing in sight; `feed` only sets cars down more than 420 m away.
- 104 of 24 000 lanes get no moving cars at all: their only way on leads across a second junction that is red whenever they have green (Broadway before Herald Square, Essex Street at Houston Street).
- An avenue fills its next block in every green. Whoever has stood 8 s in a side street has his own length kept there (`keep`).
- Turning cars wait for people in their lane of the crossing or within three strips (8 m) of it, not for the whole crossing (`walked`, `slotOf`). When a car has been held up for 5 s of its green, nobody new steps onto that crossing for 3 s (`after`); without lights too, where people would otherwise never leave a gap. Nobody gets a walk signal across an arm that a bridge turns into (`Signals.shut`): with people on it the foot of the Queensboro Bridge stood for 166 s.
- The first car at a stop line turns before the crowd steps off, which waits up to 4 s for him (`after` in `book`). A crowd takes the whole 20 s of a side street's green, so one car a cycle got through and the block behind filled up. In side streets one car in five turns, not one in three, for the same reason.
- Whoever has stood 40 s without getting through his green may still go in the 6 s after it, if the way is free (`late`). Whoever has stood 25 s before a street that stays full picks another way out.
- Where all lanes must turn, they share the lanes they turn into evenly (`share` in `network.ts`): three into the same one went one car at a time, 7 s apart. Middle lanes of an avenue that ends get fewer cars from eight blocks back.
- Bridge mouths: `openMouths` (`city/roads.ts`) cuts the pavement of the block that a raised road runs into, so the drawn kerb, the car's ground and the walkers' way all stop at its edges. `Landing` in `network.ts` starts and ends the bridge's lanes there; people cross the mouth while the avenue is red, and cars coming down wait for them. A pole across the street shows drivers coming down their light. All eleven mouths where a road meets a street are listed in `plan.mouths`. Five mouths have no junction near enough for a light (Broadway's, below the George Washington Bridge, is 35 m from the next one): cars coming down give way there, and a YIELD sign on their right says so. A light so close to the next would back the avenue up.
- Ramps lie 24 cm above the highest ground across their whole width (`down` in `roads.ts`): laid by their centre line alone, the uphill half vanished under the pavement. The mouth is drawn as `max(street, deck)`, the same rule wheels follow, so the drawn ground and the ground cars stand on agree to 0.4 cm on average at every mouth, on the game's planned heights. The larger differences left, 10 to 28 cm, are at the kerbs and at the ramps' outer edges.
- The car's guidance leads out through the mouths too (`doors` in `car/roads.ts`). It used to leave the ramp 17 m early and cut over the pavement corner. The pieces at a mouth count for both levels (`flat`): a car halfway across Queens Plaza still counted as on the expressway, and the line sent it back to the ramp behind it, into a signal post.
- Left alone the raised roads run empty in 15 minutes. `feed` gives each lane a car every 10 to 26 s, up to 5 per km, taken from a street 700 m or more from the camera.
- A vehicle that has stood 60 s and is over 250 m from the camera is taken away. A hit car stands 5 s and then cannot be stopped again for another 5.
- Longest wait, simulated for 1200 s at both ends of the six bridges and the expressway and at 20 junctions of Midtown, fresh, with the player driving up, and with him in the queue (102 runs): 74 s, on the FDR at 26th Street. The goal was under 75, so there is no room to spare: after a change to lights, lanes or `ease`, run it again. Next come 69 s at the Brooklyn Bridge's far end and 67 s at Sixth Avenue and 59th Street.
- The expressway's traffic starts and ends 420 m of road before the airport gate, dissolving over 70 m, so the way on is clear.

## Vehicles up close (`coach`, `closeup`)
- `coach.ts` holds the plain shapes, `closeup.ts` the detailed ones, 8 000 to 15 000 triangles each: swollen arches over real wheel wells, spoked wheels, seats, driver, dashboard, mirrors. Shut lines, lamps, grille, dirt and number plates are drawn in the shader of `vehicles.ts` (`CLOSE`), glass in a second pass (`PANE`).
- The nearest 14 within 26 m get it (6 within 14 m on low). The change dissolves over 1 m; over 4 m a parked car beside a standing camera stayed speckled.

## People (`people`, `body`)
- 1200 walkers (480 on low), LOD at 13, 42 and 420 m, walk cycle in the vertex shader. They cross on the walk sign, and turning cars wait for them. Beyond 25 m they move every other frame, beyond 60 m every fourth.
- `walks.ts` adds the esplanades and the Central Park paths to the pavements. People enter the park at its gates and lean on the railings by the water.

## Furniture (`place`, `furniture`, `scatter`)
- `keepClear` refuses anything in another street's lanes, on a raised road or its landing, or tall enough to come within 1.5 m of a deck above it.
- Light things share one mesh, and the vertex shader drops the shapes that are not the instance's own. That saves draw calls but every instance pays for all the vertices, so shapes over 130 triangles, far lamps and each car model have their own. The gathered buffers are kept until the camera has moved 1.2 m or turned 2.5 degrees.

## Times Square, trees, steam
- 15 adverts and 3 tickers for invented brands on one 2048² sheet. `screens.ts` finds the walls from the city's solids. News-stands and shelters use the same sheet.
- Steam is lit once per puff corner. Per pixel it cost 2.4 ms on Fifth Avenue.

## Walking the Times Square plazas

The three blocks east of Seventh Avenue have a newsstand, Café Meridian and a flower stall. The plaza lengths are 52.73 m, 28.96 m and 63.70 m from south to north. They use the city's published dimensions as a reference inside the game's compressed Manhattan grid. The stall and building placements are original. [NYC Times Square plazas](https://www.nyc.gov/site/cecm/permitting/times-square.page)

After completing City Lights, choose **Explore Times Square**, stop the car and press **G**. The walking waypoint leads to Mara. **F** orders a coffee from the street side of the counter. Once the cup appears, **F** collects it. The newsstand and flower stall have their own conversations and regular visitors.

The north-up map follows the pilot in the ship, at the wheel and on foot. **J** toggles it, **U** selects the café, parked car, ship or landing pad according to travel mode, and Settings saves visibility and opacity. The blue line uses the driving route to Times Square. Nearby streets come from the collision and navigation plan. The air chart uses the coastline and airfield layout.

A single original portrait atlas adds close-range facial colour to the pilot and pedestrians. At street level the effects bus mixes a 23-second crowd recording by the number and proximity of pedestrians. Nearby steps follow their gait, the cockpit muffles the street, and the café counter has its own preparation sounds.

`src/earth/square/` builds the walkable paving, collision shapes, signs and fixtures. Each stall shares a material for its painted parts and uses a single texture for its lettering. Fixtures draw inside 90 m and the plaza batches inside 550 m. The vendors use the existing pedestrian detail levels and instance buffers.

## Street interactions

Mara serves coffee through the avenue-side window of Café Meridian. Her three recorded lines play from the counter with matching subtitles. Press F to order, wait for the cup and press F to collect it. The player's pilot uses the same articulated body on foot, at the wheel and in the pressurized cockpit. The crowd keeps its instanced bodies and draws face textures on nearby pedestrians. The crowd recording fades with distance and is filtered inside vehicles. Player and nearby pedestrian footfalls follow the walk cycle.

The Earth navigation map marks the café, the player's car, Lazarus and the landing pad. J toggles it and U cycles destinations available in the current vehicle. Visibility and opacity are saved in Settings.

## Times Square regulars

| Where to look | Who works there | What happens on foot |
|---|---|---|
| Evening Edition, south plaza | Len sells papers. Dev delivers the bundles. | Len works on a crossword between returns. Listen for his instructions when Dev reaches the counter. |
| Café Meridian, middle plaza | Mara makes espresso. | Order at the service window, watch for the cup and collect it. |
| The Flower Line, north plaza | Inez trims flowers. Jo works at the theatre. | Jo checks a call sheet, collects a bent flower and carries it back toward the stage door. |

Approach a person and press **F**. The numbered questions under their reply are selectable with the number keys. Leads can open a new question with another person during this Earth visit. Press **F** to say goodbye, or keep walking. On foot, **U** also cycles through the named regulars on the map. A selected person’s marker follows their route.

The four new voices use 21 recorded lines, packed by speaker and decoded on first use. Their subtitles work with sound muted. The same stereo channel serves player conversations and overheard exchanges. The cast uses the existing three pedestrian detail levels. A pair’s route spans 80 seconds, pauses during the pause menu and samples distant positions once per second.

Moving traffic uses repeatable seat assignments. Taxis carry a rear fare, other road vehicles vary their passengers, and buses have seated riders. Nearby riders have faces and clothes. Simpler shapes carry the occupied seats through the next detail level. The glass and body share vertex buffers, and occupants ride in the vehicle draw calls. Street characters and traffic occupants have separate identities.

## Damage

Click or hold X aboard Lazarus to fire the nose guns. A pulse stops at the first solid, vehicle or water surface it touches. The coupe, moving traffic and cars parked at the kerb can be disabled. The coupe loses power as it takes damage and R recovers it. Disabled traffic occupies its lane until it can be cleared offscreen.

Repeated hits scorch and settle procedural city buildings. Roof collision, roof equipment, signs and nearby billboard lighting follow the damage state. Plaza furniture and booths break independently. Losing the coffee booth closes its interaction until the next visit. A hard car impact can also break street fixtures. These changes last for the visit. Bridges, landmark meshes, trees and terrain have fixed structure. Long-range city shadows remain baked.

## Cost
- 3024×1890, on/off in alternate frames on a shared, loaded machine: median 2.1 to 3.8 ms (control, nothing switched: 0.3 to 0.5). The budget was 1.2 ms. About 1 ms of it is CPU. No single part stands out any more.
- The detailed cars: `street.closeCars = false` draws the plainer models right up to the camera. The two in turn, on Fifth Avenue among waiting traffic (GPU included; needs a quiet machine):
```
node scripts/earth-shot.mjs /tmp/ab --size 3024x1890 --q "t=100" --eval "(()=>{const L=__lab,s=L.world.street,r={on:[],off:[]};L.view('359.5,g+1.7,13.5','424.6,g+3,-87.6');for(let i=0;i<200;i++)L.frame(1/20);for(let i=0;i<8;i++)for(const on of i&1?[true,false]:[false,true]){s.closeCars=on;for(let k=0;k<4;k++)L.frame(0);r[on?'on':'off'].push(L.bench(40).total.med)}s.closeCars=true;return r})()"
```
- Low quality still costs about 3 ms at 1440×900, not half.

## Known flaws
- Over budget, see above. Waiting cars can touch at a few slanted side streets.
- A car that gives up behind a parked player fades out in view.
- A few cars still clip corners when one pulls out round an obstacle in a full street.
- Trees within 20 m look like clusters of cards against the sky.

## Sources
- Lane widths: https://www.nycstreetdesign.info/sites/default/files/2020-03/Geometry_SDM_v3_2020_1.pdf
- Signals: https://www.nyc.gov/html/dot/downloads/pdf/nyc-dot-traffic-signal-standard-drawings.pdf, https://www.nycstreetdesign.info/node/195
- Lamps: https://www.nycstreetdesign.info/sites/default/files/2020-03/Lighting_SDM_v3_2020_0.pdf
- Steam stacks: https://en.wikipedia.org/wiki/New_York_City_steam_system
- Screens: https://www.businesswire.com/news/home/20141117005635/en/3359670/
- Street trees: https://www.nycgovparks.org/trees/tree-census/2005-2006
- Driver model: Treiber et al. 2000; lane changes https://arxiv.org/pdf/2204.10807
