# Dubai Metro

Choose **On foot → Dubai Metro** to start on the Airport Terminal 3 platform. The marked street lifts also work during free exploration. Downtown opens by the fountain at Dubai Mall, Union serves the game's Creek Souk, and DMCC opens at Marina Walk.

| Where | Key | Action |
| --- | --- | --- |
| Street | F | Take a marked Metro lift to the platform |
| Platform | U | Change direction at intermediate stops |
| Platform | G | Board the service shown on the map. If it has left, skip the wait for the next open doors |
| Platform | F | Take the lift to the street |
| Aboard | Mouse, V | Look around and cycle through the carriage, outside view and front window |
| Aboard | U or right arrow, left arrow | Select the next or previous destination ahead |
| Aboard | 1, 2, 3, 4 | Select Terminal 3, Union, Burj Khalifa / Dubai Mall or DMCC if ahead |
| Aboard | T | Advance to the selected stop |
| Aboard | Space | End the wait at the current stop and start the door closing cycle |
| Aboard | G | Step onto the platform when the doors are open |

The train stops automatically everywhere. Stay aboard to watch the route in real time. The last stop transfers the player to the platform before the doors close. J and the map opacity setting apply to the service display too.

## Geography and timetable

The 22 stations follow the [Dubai RTA Red Line order](https://rta.ae/wps/portal/rta/ae/public-transport/metro-stations-map?lang=en) from R13 to R37. The game uses a compressed, wholly elevated 21.1 km alignment. It does not simulate the rest of the network, fares or an official timetable. A ride takes about 30 minutes end to end. Lifts transfer between separate street and platform coordinates, including the longer access routes at destination stops.

- `metroLine.ts` owns station coordinates, arc lengths, the grade separation, building setbacks, map drawing and fixed-distance couplers. Platform and train poses use local −Z forward, +X right, and metres. Both trains open on their left.
- `metroSchedule.ts` models a 190-second headway and 16-second dwell with 1.09 m/s² acceleration, a 22.2 m/s speed ceiling and a tighter speed cap on curves. The closest service per direction gets a physical model. Skips advance the service clock. The city clock continues independently.
- `metro.ts` owns the walking transition and the excursion camera. `metroGuideway.ts` builds short culled batches. The nearest detailed station and entrance reuse geometry and repaint bilingual signs. Other stations use a shared shell. The two train sets share car geometry and a sign atlas.
- `metroPeople.ts` assigns trips to background commuters. Office stops get more arrivals in the morning and residential stops later in the day. Riders change seats and board or leave through scheduled door openings. Their simulation ends at the station lifts. The eight named residents retain their own street routines. At most eight detailed people and 54 total are submitted in two crowd draws plus an instanced bag draw.

## Verification

Run the pure motion checks with `node scripts/test-dubai-metro.mjs`. With the dev server on port 5198, run `node scripts/test-dubai-rail-world.mjs` to check the loaded city, station exits and animated passengers. Set `TEST_QUALITY=low` to repeat in low mode. The public game check is `GAME_URL=https://space.ihusam.tech node scripts/test-dubai-visits.mjs metro`. Add `METRO_RUN=1` to wait for a real-time arrival at Terminal 1 and `SHOTS` to save frames.
