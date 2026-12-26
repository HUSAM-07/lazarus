# Dubai on foot

Choose **Burj Khalifa** or **Dubai Marina** under **On foot** to start outside a shop. The ship stays parked at DXB. From the airport, use **U** in a car to select **Burj promenade** or **Marina Walk**. Each route ends in the parking bays. **G** enters a nearby GT or leaves a stopped car.

Walk through the open middle of a shop and up to the counter. Face a person and use **F** to talk, **1** for a story, **2** for a favour and **F** to finish. The map follows the recipient while they move. You can also meet them before visiting the counter. After delivery, both people remember what happened until you restart the mission.

| Shop | Behind the counter | Regular | Errand |
| --- | --- | --- | --- |
| Saffron House | Mariam | Omar, architect | Bring his coffee |
| Paper Sun | Ravi | Noor, photographer | Take her an old postcard |
| Tide & Timber | Salim | Leila, skipper | Collect her harbour chart |
| Lemon Leaf | Asha | Dani, runner | Bring lime and mint |

These are fictional local stories. The eight characters use repeating routes, stops and gestures. Other pedestrians are scenery. Items are tracked through dialogue and the map. The two open shopping courts and four driveable city cars are the interactive parts of this release.

## Engineering notes

- `sites.ts` sets the court, store and car positions. `arcade.ts` builds batched shells and stock, including the collision geometry for windows, shelves, counters and roofs. Keep the door clear when adding props.
- `neighbours.ts` owns each character's route, movement and story state. Distant routines advance four times per second. `life.ts` streams nearby characters through an instanced mesh, sharing the street crowd shader. Door chimes, steps and background chatter use the street audio bus. Dialogue is text.
- `navigation.ts` connects the bays to the same road lines used for rendering. `PlayerMap` switches to the court plan inside 48 m. The vehicle renderer switches between regional fleets. Parked cars keep their individual positions and damage during a mission.
- Run `node scripts/test-dubai-navigation.mjs` for the road graph. With Vite on port 5198, run `node scripts/test-dubai-walk.mjs` in Chrome for all four conversations, errands and both drives. Set `SHOTS` to an output directory for screenshots. The test walks the player through the doors with movement input and positions the player by each moving recipient and car before using the interaction controls.
