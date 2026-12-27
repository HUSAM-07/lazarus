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

## Follow a workday

Choose **On foot → Workday** to meet Maya Nasser at Sidra Residences before 07:30. Walk to Emirates Towers, board with her, get off at World Trade Centre and follow her into Dhow Studio. She leaves at 16:35. The second route starts at Alba Court near Mall of the Emirates and runs via R33 to Palm Systems at Dubai Internet City.

| Key | Action |
| --- | --- |
| Y | Toggle guided walking or start following a nearby scheduled commuter. A gold diamond identifies the person in manual mode. |
| WASD | Walk under your own control. Use the regular F and G Metro controls to travel independently. |
| [ or ] | While tracking someone on foot, start the previous or next commuter’s morning at home. |
| H | Skip a guided walking segment, wait through a work shift or start the next morning at home. |
| T | Advance the train to the selected stop. The guide selects the worker’s destination on boarding. |
| O | End tracking. The worker continues independently. |

The eight workers have four separate apartments and desks per district. Their homes and workplaces are fictional. The ordinary Metro crowd remains separate. The apartment and office paths connect through the same two lift transitions the player uses.

- Each worker has a fixed identity, unit, bag, workstation and pair of journeys in `commutePlan.ts`. Sampling the city clock gives the same pose after time skips or distance culling. The first shifts leave home at 07:30 and 07:48. Later shifts on each route leave one service apart.
- `workday.ts` advances a Dubai minute in four seconds during a nearby commute, then returns to the faster city clock. The guide steers the normal walker behind the commuter. Boarding and alighting use the Metro door checks. Reversing direction hands control back to the player.
- `commuteBuildings.ts` batches four buildings and hides interior detail beyond 125 m. `commutePeople.ts` batches bodies, bags and contact shadows, with close figures inside 17.5 m and a 112 m range limit. Distant workers keep their schedules without full character animation.

## Geography and timetable

The 22 stations follow the [Dubai RTA Red Line order](https://rta.ae/wps/portal/rta/ae/public-transport/metro-stations-map?lang=en) from R13 to R37. The game uses a compressed, wholly elevated 21.1 km alignment. It does not simulate the rest of the network, fares or an official timetable. A ride takes about 30 minutes end to end. Lifts transfer between separate street and platform coordinates, including the longer access routes at destination stops.

- `metroLine.ts` owns station coordinates, arc lengths, the grade separation, building setbacks, map drawing and fixed-distance couplers. Platform and train poses use local −Z forward, +X right, and metres. Both trains open on their left.
- `metroSchedule.ts` models a 190-second headway and 16-second dwell with 1.09 m/s² acceleration, a 22.2 m/s speed ceiling and a tighter speed cap on curves. The closest service per direction gets a physical model. Skips advance the service clock. A nearby scheduled commute shares the elapsed time of a skipped journey with the city clock.
- `metro.ts` owns the walking transition and the excursion camera. `metroGuideway.ts` builds short culled batches. The nearest detailed station and entrance reuse geometry and repaint bilingual signs. Other stations use a shared shell. The two train sets share car geometry and a sign atlas.
- `metroPeople.ts` assigns trips to background commuters. Office stops get more arrivals in the morning and residential stops later in the day. Riders change seats and board or leave through scheduled door openings. Their simulation ends at the station lifts. The eight named residents retain their own street routines. At most eight detailed people and 54 total are submitted in two crowd draws plus an instanced bag draw.

## Verification

For Workday, run `node scripts/test-dubai-commute.mjs` for all 16 trips and `node scripts/test-dubai-follow.mjs` for handoffs. Run `node scripts/test-dubai-commute-world.mjs` against the dev server for physical clearances. The keyboard test is `node scripts/test-dubai-visits.mjs workday`. Set `WORKER=4 WALK_ALL=1` to walk the second route at normal speed, or `MANUAL=1` to test a reversal and boarding manually. Both use the train skip and the wait at the desk.

Run the pure motion checks with `node scripts/test-dubai-metro.mjs`. With the dev server on port 5198, run `node scripts/test-dubai-rail-world.mjs` to check the loaded city, station exits and animated passengers. Set `TEST_QUALITY=low` to repeat in low mode. The public game check is `GAME_URL=https://space.ihusam.tech node scripts/test-dubai-visits.mjs metro`. Add `METRO_RUN=1` to wait for a real-time arrival at Terminal 1 and `SHOTS` to save frames.
