# Dubai on foot

Choose **Burj Khalifa** or **Dubai Marina** under **On foot** to start outside a shop. The ship stays parked at DXB. From the airport, use **U** in a car to select **Burj promenade** or **Marina Walk**. Each route ends in the parking bays. **G** enters a nearby GT or leaves a stopped car.

Walk through the open middle of a shop and up to the counter. Face a person and use **F** to talk, **1** for a story, **2** for a favour and **F** to finish. The map follows the recipient while they move. You can also meet them before visiting the counter. After delivery, both people remember what happened until you restart the mission.

| Shop | Behind the counter | Regular | Errand |
| --- | --- | --- | --- |
| Saffron House | Mariam | Omar, architect | Bring his coffee |
| Paper Sun | Ravi | Noor, photographer | Take her an old postcard |
| Tide & Timber | Salim | Leila, skipper | Collect her harbour chart |
| Lemon Leaf | Asha | Dani, runner | Bring lime and mint |

These eight fictional residents have individual voices and daily schedules. The court map shows local time. Use **U** to cycle through names, current activities and return times. The morning starts at 09:00. Time advances by four game minutes each second, accelerating to 24 between midnight and 06:00. A full day takes 4 minutes 45 seconds. This clock drives the residents' schedules. The sky still uses the existing daylight lighting.

Residents walk to work, take breaks, visit other shops and leave by the side of the arcade after closing. They pause when you speak to them and catch up afterwards. If you have a pending delivery, the recipient waits for you outside at closing. In third person the camera moves in while you talk. First person stays under your control. Walking away ends the conversation and stops the voice.

Other pedestrians are scenery. Items are tracked through dialogue and the map. The two open shopping courts and four driveable city cars are the interactive parts of this release.

## Engineering notes

- `sites.ts` sets the court, store and car positions. `arcade.ts` builds batched shells and stock, including the collision geometry for windows, shelves, counters and roofs. Keep the door clear when adding props.
- `routines.ts` defines each day's stops and the paths through the arcades. `neighbours.ts` manages movement, conversation and delivery state for all eight, including those outside rendering range.
- `life.ts` submits the nearby residents within 120 m as a single instanced mesh. `figure.ts` builds the clothed body, individual fingers, shoes and watch. `figureMaterial.ts` maps a shared sheet of original generated clothing textures in rest space. No per-character material copies are needed. The low setting reduces ring tessellation and omits the fine nail geometry.
- `motion.ts` computes the two leg angles from the ankle target once per resident per frame. The stance interval is tied to distance travelled and the stride adjusts with height and running speed. Forearms, wrists and hands ease between task poses and conversation gestures. Finger flex, arm rotation, head movement and the hems are applied in the resident shader. These are procedural approximations. The apron and sleeves have no collision solver.
- `faceMesh.ts` and `faceShader.ts` handle the two mesh resolutions, head shapes, portrait sampling, gaze, blinking and jaw movement. `face.ts` registers individual eyes, noses and mouths on one original AI-generated portrait sheet. Background pedestrians use the existing crowd material.
- Each resident has a mono AAC file of original synthesized speech. `voiceCues.ts` indexes 44 responses by offset and length. The street audio bus prepares a recording on approach, caches at most two, ducks the crowd during a line and leaves captions available on audio failure. `speech.ts` estimates jaw opening and lip shape from short bands of the playing audio. This is approximate and uses no network inference during play.
- Run `node scripts/test-dubai-routines.mjs` for a complete day, walks around fixtures, paused conversations, late deliveries, all 44 dialogue cues, mesh limits and a sweep of both feet across walking and running strides. With Vite running on port 5198, use `node scripts/person/dubai-shots.mjs <directory>` to review the wardrobe from both sides and inspect stride phases. The character lab poses the cast together for inspection, separate from their usual routes.
- `navigation.ts` connects the bays to the same road lines used for rendering. `PlayerMap` switches to the court plan inside 48 m. The vehicle renderer switches between regional fleets. Parked cars keep their individual positions and damage during a mission.
- Run `node scripts/test-dubai-navigation.mjs` for the road graph. With Vite on port 5198, run `node scripts/test-dubai-walk.mjs` in Chrome for eight conversations, speech and facial motion, four errands and both drives. Use `LOW=1` to check the lighter meshes. Set `SHOTS` to an output directory for screenshots. The test walks the player through the doors with movement input and positions the player by each moving recipient and car before using the interaction controls.
