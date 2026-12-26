import { STORES } from "./sites";

export const DUBAI_START_MINUTE = 9 * 60;
export const DUBAI_DAY_MINUTES = 24 * 60;
const dawn = 6 * 60;
const minutesPerSecond = 4;
const nightMinutesPerSecond = 24;
export const DUBAI_DAY_SECONDS = (DUBAI_DAY_MINUTES-dawn)/minutesPerSecond + dawn/nightMinutesPerSecond;

export function advanceDubaiMinute(minute: number, seconds: number): number {
  seconds %= DUBAI_DAY_SECONDS;
  const overnight = minute < dawn;
  const boundary = overnight ? dawn : DUBAI_DAY_MINUTES;
  const speed = overnight ? nightMinutesPerSecond : minutesPerSecond;
  const secondsToBoundary = (boundary-minute)/speed;
  return seconds < secondsToBoundary
    ? minute+seconds*speed
    : advanceDubaiMinute(boundary%DUBAI_DAY_MINUTES, seconds-secondsToBoundary);
}

export function dubaiTimeLabel(minute: number) {
  const hours = Math.floor(minute / 60);
  const minutes = Math.floor(minute) % 60;
  return String(hours).padStart(2, "0") + ":" + String(minutes).padStart(2, "0");
}

interface Point {
  readonly x: number;
  readonly z: number;
}

type Shop = 0 | 1;
interface Station extends Point {
  readonly shop?: Shop;
  readonly staff?: true;
  readonly home?: Shop;
}

export interface Visit {
  readonly place: Station;
  readonly activity: string;
  readonly pose: number;
  readonly yaw: number;
  readonly hold: number;
  readonly approach?: string;
  readonly pace?: number;
}

interface Slot {
  readonly minute: number;
  readonly visits: readonly [Visit, ...Visit[]];
}

const shopX = (shop: Shop) => shop === 0 ? -7 : 7;
const frontLane = 4.65;
const backLane = 9.65;
const outdoors = (x: number, z = frontLane): Station => ({ x, z });
const till = (shop: Shop, x = 0, z = -6.58): Station => ({ x: shopX(shop) + x, z, shop, staff: true });
const display = (shop: Shop, x = 2.25, z = -3.45): Station => ({ x: shopX(shop) + x, z, shop });
const visit = (place: Station, activity: string, pose: number, yaw: number, hold = 0, approach?: string, pace?: number): Visit =>
  ({ place, activity, pose, yaw, hold, approach, pace });
const counter = (place: Station, activity: string, hold = 0, pose = 4) => visit(place, activity, pose, -Math.PI / 2, hold);
const shade = (x: number, activity: string, hold = 0) => visit(outdoors(x, 10.2), activity, 2, Math.PI / 2, hold, "Heading to the shade");
const slot = (hour: number, ...visits: [Visit, ...Visit[]]): Slot => ({ minute: hour * 60, visits });
const home = (side: Shop, hour: number) => visit(
  { x: shopX(side)*1.45, z: -11.55, home: side },
  "Away until "+dubaiTimeLabel(hour*60), 0, Math.PI, 0, "Heading home",
);

// Resident order matches the vendor and visitor in each of the four stores.
const day: readonly (readonly Slot[])[] = [
  // Mariam opens early for morning coffee and takes tea after the lunch rush.
  [
    slot(6, counter(till(0, -1.1), "Grinding cardamom", 8), counter(till(0, .9), "Putting the gahwa on")),
    slot(9, counter(till(0), "Serving gahwa", 12), counter(till(0, 1.05), "Refilling the date tray", 8), counter(till(0, -.45), "Serving gahwa")),
    slot(12, counter(till(0, .8), "Packing dates", 7), counter(till(0), "Taking coffee orders")),
    slot(14.5, shade(-9.2, "Taking a tea break", 7), counter(till(0, .5), "Serving afternoon coffee")),
    slot(18.5, counter(till(0, 1.3), "Polishing the coffee pots", 8), counter(till(0, -.8), "Serving evening coffee")),
    slot(20.25, counter(till(0, 1.1), "Wiping the counter", 7), counter(till(0), "Closing the till", 3, 2), home(0, 6)),
  ],
  // Omar works outdoors while the morning shadows move, then checks prints indoors.
  [
    slot(6.5, visit(outdoors(-12.4), "Tracing the first shadows", 4, -.5, 8), visit(outdoors(-8, backLane), "Drawing the tower", 4, Math.PI * .65)),
    slot(9, visit(outdoors(-5, backLane), "Sketching the skyline", 4, Math.PI * .65, 8), visit(outdoors(2.4, backLane), "Comparing the paving shadows", 4, .75, 6), shade(-5.4, "Reviewing his sketches")),
    slot(11.5, visit(display(1, -2.3), "Looking through architecture books", 4, 1.2, 7), visit(outdoors(3.4), "Marking a page", 4, 1.4)),
    slot(14.25, shade(-5.1, "Taking a sketch break", 6), visit(display(0), "Stopping for coffee", 5, -Math.PI / 2, 6), shade(-7.4, "Reading in the shade")),
    slot(17.75, visit(outdoors(9.9, backLane), "Drawing the long shadows", 4, Math.PI * .8, 7), visit(outdoors(-1.8), "Finishing the skyline", 4, .8)),
    slot(20, visit(outdoors(1.9), "Checking tomorrow’s plans", 1, .3, 8), shade(-6.1, "Reviewing the day’s drawings")),
    slot(21.5, shade(-4.6, "Packing up his sketchbook", 5), home(0, 6.5)),
  ],
  // Ravi lays out the print editions before opening and closes after the evening crowd.
  [
    slot(6.25, counter(till(1, .9), "Laying out the old postcards", 5), counter(till(1, -.9), "Checking the new prints")),
    slot(9, counter(till(1), "At the bookshop counter", 10), counter(till(1, -1.1), "Sorting the morning’s prints", 7), counter(till(1, .65), "Wrapping print orders")),
    slot(12.5, counter(till(1, 1.1), "Checking the postcard stock", 9), counter(till(1, -.55), "Serving bookshop customers")),
    slot(15.25, visit(display(0, -2.3), "Picking up a coffee", 5, -Math.PI / 2, 5), counter(till(1), "Back at the bookshop counter")),
    slot(19, counter(till(1, -.9), "Checking tomorrow’s orders", 7), counter(till(1, .75), "Wrapping the last orders")),
    slot(21.25, counter(till(1, -.65), "Closing the bookshop till", 5, 2), home(1, 6.25)),
  ],
  // Noor works both sides of the court to recreate photographs and collects proofs.
  [
    slot(6.5, visit(outdoors(12.4, backLane), "Photographing the morning light", 1, 2.2, 7), visit(outdoors(3.1), "Checking the exposure", 1, 1.4)),
    slot(9, visit(outdoors(11.3, backLane), "Framing the reflection", 1, 2.4, 8), visit(outdoors(6.6), "Reviewing her photos", 1, Math.PI / 2, 7), shade(7.9, "Comparing two photographs")),
    slot(12, visit(display(1), "Checking a proof at Paper Sun", 5, -Math.PI / 2, 8), visit(outdoors(12.3), "Checking the print in daylight", 1, -.4)),
    slot(14.5, shade(10.4, "Taking a break from shooting", 8), visit(outdoors(-3.8, backLane), "Matching an old camera angle", 1, Math.PI * .7)),
    slot(17.5, visit(outdoors(19.6, backLane), "Photographing the warm light", 1, 2.25, 10), visit(outdoors(10.6), "Reviewing the evening shots", 1, 1.3)),
    slot(21, visit(outdoors(5.6, backLane), "Selecting photos to print", 1, 2.4)),
    slot(21.75, visit(outdoors(6.7), "Putting her camera away", 1, Math.PI / 2, 5), home(1, 6.5)),
  ],
  // Salim keeps the chart shop open around the Marina’s morning and evening traffic.
  [
    slot(6, counter(till(0, -1.1), "Laying out harbour charts", 7), counter(till(0, .9), "Checking the model sailboats")),
    slot(9, counter(till(0), "Serving at Tide & Timber", 11), counter(till(0, -.9), "Folding a harbour chart", 8), counter(till(0, .6), "Checking the chart index")),
    slot(11, counter(till(0, 1.18), "Repairing a model mast", 9), counter(till(0, -.6), "Taking chart orders")),
    slot(13.5, shade(-10.7, "Taking an afternoon break", 8), counter(till(0, .45), "Checking the afternoon orders")),
    slot(17.5, counter(till(0, -1.15), "Marking a mooring", 7), counter(till(0), "Serving the evening skippers")),
    slot(20.25, counter(till(0, 1.25), "Counting the model sailboats", 8), counter(till(0, .25), "Closing the chart shop till", 3, 2), home(0, 6)),
  ],
  // Leila checks the wind before sailing and revisits the chart shop later in the day.
  [
    slot(6.5, visit(outdoors(-18.9, backLane), "Checking the morning breeze", 2, -Math.PI / 2, 8), visit(outdoors(-11.4, backLane), "Reading the tide table", 4, -Math.PI / 2)),
    slot(9, visit(outdoors(-9.4, backLane), "Checking the tide table", 4, -Math.PI / 2, 8), visit(outdoors(-17, backLane), "Watching boats come in", 2, -Math.PI / 2, 8), shade(-5.5, "Watching the promenade")),
    slot(11.5, visit(display(0, -2.1), "Checking a berth on the chart", 4, -Math.PI / 2, 8), visit(outdoors(-2.4), "Checking her mooring notes", 1, .95)),
    slot(14.5, visit(display(1, -1.8), "Stopping for a lime drink", 5, -Math.PI / 2, 7), shade(-6.2, "Taking a break in the shade")),
    slot(17.5, visit(outdoors(-19.8, backLane), "Checking the evening breeze", 2, -Math.PI / 2, 8), visit(outdoors(-9.7), "Planning tomorrow’s departure", 4, -.6)),
    slot(21, shade(-7.2, "Reviewing the marina notes")),
    slot(22, shade(-4.7, "Putting away her tide tables", 4), home(0, 6.5)),
  ],
  // Asha sets up before the runners, takes a late break and counts the fruit at close.
  [
    slot(6.25, counter(till(1, 1.1), "Washing mint and limes", 6), counter(till(1, -.9), "Making the first batch")),
    slot(9, counter(till(1), "Making lime and mint drinks", 9), counter(till(1, 1.28), "Restocking the limes", 7), counter(till(1, -.45), "Serving at Lemon Leaf")),
    slot(12, counter(till(1, -.9), "Mixing the lunch batch", 8), counter(till(1, .65), "Pouring lime and mint")),
    slot(15.5, shade(9.4, "Taking a water break", 7), counter(till(1), "Serving the afternoon runners")),
    slot(19.5, counter(till(1, 1.05), "Cutting limes for the last batch", 8), counter(till(1, -.75), "Mixing lime and mint")),
    slot(20.75, counter(till(1, -.95), "Counting the remaining fruit", 8), counter(till(1, .25), "Closing the juice bar till", 3, 2), home(1, 6.25)),
  ],
  // Dani runs in the cooler hours, checks lap times and returns to the court to recover.
  [
    slot(6, visit(outdoors(14, backLane), "Starting a warm-up lap", 1, 0, 4), visit(outdoors(-9.3, backLane), "Checking the lap time", 1, Math.PI, 5, "Running the promenade", 1.6), shade(8.2, "Cooling down")),
    slot(9, visit(outdoors(7.3, backLane), "Checking the recovery pace", 1, .7, 7), visit(outdoors(19.8, backLane), "Checking the lap time", 1, 0, 7, "Running the promenade", 1.55), shade(6.2, "Catching his breath")),
    slot(12.75, visit(display(1), "Refilling his water", 5, -Math.PI / 2, 7), shade(11.7, "Recovering in the shade")),
    slot(16.75, visit(outdoors(12.6), "Checking the evening route", 1, .7, 6), visit(outdoors(-3.9, backLane), "Taking a recovery walk", 2, -Math.PI / 2)),
    slot(18.5, visit(outdoors(-10.9, backLane), "Starting an evening lap", 1, Math.PI, 4), visit(outdoors(18.8, backLane), "Checking the lap time", 1, 0, 5, "Running the promenade", 1.65), shade(7.9, "Cooling down")),
    slot(20.75, visit(display(1, -2.2), "Stopping for his last drink", 5, -Math.PI / 2, 5), shade(13.5, "Logging the evening run", 4), home(1, 6)),
  ],
];

const meetForDelivery = [-8.9, 8.9, -8.9, 8.9].map(x => slot(0, shade(x, "Waiting for the delivery")));

export function routineAt(resident: number, minute: number, carrying = false) {
  const schedule = day[resident];
  let routine = schedule[schedule.length - 1];
  for (let i = schedule.length - 1; i >= 0; i--) {
    if (schedule[i].minute <= minute) {
      routine = schedule[i];
      break;
    }
  }
  return carrying && routine === schedule[schedule.length - 1] ? meetForDelivery[resident>>1] : routine;
}

export function onTheWay(from: Station, to: Visit, area: number) {
  if (from.home !== undefined && to.place.shop === undefined) return "Returning to the promenade";
  if (to.approach) return to.approach;
  if (from.staff && to.place.staff && from.shop === to.place.shop) return "Working behind the counter";
  if (to.place.shop !== undefined) return "Heading to " + STORES[area * 2 + to.place.shop].name;
  return "Walking the promenade";
}

// The counter can only be passed along the aisle. The entrance path goes
// through the open part of the storefront and between the colonnade posts.
function shopPath(shop: Shop, staff: boolean, leaving = false) {
  const x = shopX(shop);
  const door = x + (leaving ? -.7 : .7);
  const aisle = x + (shop === 0 ? 4.6 : -4.6);
  return [
    { x: door, z: frontLane },
    { x: door, z: -1 },
    ...(staff ? [{ x: aisle, z: -3.6 }, { x: aisle, z: -6.58 }] : []),
  ];
}

export function pathBetween(from: Station, to: Station): Point[] {
  if (from === to) return [];
  if (from.home !== undefined) {
    const gate = outdoors(from.home === 0 ? -14.95 : 14.95);
    return [{x:gate.x,z:from.z}, gate, ...pathBetween(gate, to)];
  }
  if (to.home !== undefined) {
    const gate = outdoors(to.home === 0 ? -14.95 : 14.95);
    return [...pathBetween(from, gate), {x:gate.x,z:to.z}, to];
  }
  let points: Point[];
  if (from.shop === to.shop && from.shop !== undefined) {
    const staff = shopPath(from.shop, true).slice(2);
    points = from.staff === to.staff ? [] : from.staff ? staff.reverse() : staff;
  } else if (from.shop === undefined && to.shop === undefined && from.z === to.z) {
    points = [];
  } else {
    points = from.shop === undefined ? [{ x: from.x, z: from.z >= backLane ? backLane : frontLane }] : shopPath(from.shop, !!from.staff, true).reverse();
    const entry = to.shop === undefined ? [{ x: to.x, z: to.z >= backLane ? backLane : frontLane }] : shopPath(to.shop, !!to.staff);
    const exit = points[points.length - 1];
    const next = entry[0];
    if (exit.z !== next.z) {
      // Cross lanes clear of the outdoor tables and the bench row.
      const x = Math.abs(exit.x) < 14.8 ? exit.x : Math.abs(next.x) < 14.8 ? next.x : Math.sign(exit.x)*13.8;
      points.push({ x, z: exit.z }, { x, z: next.z });
    }
    points.push(...entry);
  }
  points.push(to);
  return points.filter((point, index) => {
    const previous = index ? points[index - 1] : from;
    return point.x !== previous.x || point.z !== previous.z;
  });
}
