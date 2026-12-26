import assert from "node:assert/strict";
import {resolve} from "node:path";
import {rolldown} from "rolldown";

const modules = ["arcade", "neighbours", "routines", "sites", "voiceCues", "figure", "motion", "face", "visitors"];
const app = await rolldown({input:"routines",plugins:[{
  name:"routines",resolveId:id=>id==="routines"?id:null,
  load:id=>id==="routines"?modules.map(name=>
    `export * from ${JSON.stringify(resolve("src/earth/dubai/"+name+".ts"))};`).join("\n"):null,
}]});
const code = (await app.generate({format:"esm"})).output[0].code;
await app.close();
const {arcades, Neighbours, bodyMotion, residentScale, figure, motionLayout, DUBAI_PERSON, locals, voiceCues, COURTS, STORES, DUBAI_DAY_SECONDS, DUBAI_DAY_MINUTES,
  dubaiTimeLabel, routineAt, courtVisitors, stepVisitors} = await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));

const noInput = {justPressed: () => false};
const offscreen = {state: "driving"};
const dialogue = {
  actor: undefined,
  line: "",
  cargo: "",
  local(_name, line, actor, _choices, cargo) {
    this.actor = actor;
    this.line = line;
    this.cargo = cargo;
  },
  close() { this.actor = undefined; },
};

function tick(neighbours, dt = .05, walk = offscreen, pressed, step = () => {}) {
  if (walk.prompt) walk.prompt = undefined;
  const input = pressed ? {justPressed: key => key === pressed} : noInput;
  neighbours.tick(dt, walk, input, dialogue, undefined, step);
}

function face(actor, offset = 1.2) {
  return {
    state: "walking",
    position: {x: actor.x, y: actor.y, z: actor.z + offset},
    astro: {swimming: false, camHeading: {x: 0, z: -Math.sign(offset)}},
  };
}

// Use the same collision fixtures the player walks around, without a renderer.
const context = {fillRect(){}, strokeRect(){}, fillText(){}, translate(){}, rotate(){}};
globalThis.document = {createElement: () => ({getContext: () => context})};
const solids = [];
arcades({add(){}}, {add: box => solids.push(box)}, true);
const fixtures = solids.filter(box => box.y1 > 6.3 && box.y0 < 7.9);

const day = new Neighbours();
assert.equal(dubaiTimeLabel(day.minuteOfDay), "09:00");
const activities = day.actors.map(() => new Set());
const distance = day.actors.map(() => 0);
const away = day.actors.map(() => 0);
const otherShop = new Set();
const dt = .05;
for (const low of [false,true]) for (let area=0;area<COURTS.length;area++) {
  const site=COURTS[area], visitors=courtVisitors(area,low);
  const initial=visitors.map(a=>a.phase);
  let yielded=false;
  for (let i=0;i<2800;i++) {
    const person=visitors[0], before=person.speed;
    const focus=i>30 && i<90 ? {x:site.x+person.x+.9*Math.cos(person.heading),z:site.z+person.z-.9*Math.sin(person.heading)} : undefined;
    stepVisitors(visitors,i*dt,dt,focus,site,{actors:[]});
    if (focus && person.speed<before-.02) yielded=true;
    for (const a of visitors) {
      const x=site.x+a.x,z=site.z+a.z;
      assert.ok(!fixtures.some(b=>Math.abs(x-b.x)<b.hx+.23&&Math.abs(z-b.z)<b.hz+.23),"Clear visitor route at "+[x,z]);
      assert.ok(Math.abs(a.x)<23 && a.z>3.55 && a.z<10.79);
      assert.ok(visitors.every(b=>b===a||Math.hypot(b.x-a.x,b.z-a.z)>.51),"Crowd spacing");
    }
  }
  assert.ok(yielded && visitors.every((a,i)=>Math.abs(a.phase-initial[i])>.01));
}
console.log("PASS high and low crowd walk paths, fixture clearance, spacing, player yielding and gait advance");
const steps = Math.round(DUBAI_DAY_SECONDS / dt);
for (let frame = 0; frame < steps; frame++) {
  const previous = day.actors.map(({x,z}) => ({x,z}));
  tick(day);
  for (const a of day.actors) {
    const moved = Math.hypot(a.x - previous[a.id].x, a.z - previous[a.id].z);
    assert.ok(moved < .14, a.name + " shifts between activities on foot");
    distance[a.id] += moved;
    activities[a.id].add(a.activity);
    const c = COURTS[a.i >> 1];
    assert.ok(Math.abs(a.x - c.x) < 23 && a.z > c.z - 12 && a.z < c.z + 12, a.name + " stays in the pedestrian court");
    if (!a.visible) {
      assert.ok(a.z < c.z-11 && a.activity.startsWith("Away until "), a.name + " rests offstage");
      away[a.id] += dt;
    }
    const obstruction = fixtures.find(box => Math.abs(a.x - box.x) < box.hx + .2 && Math.abs(a.z - box.z) < box.hz + .2);
    assert.ok(!obstruction, a.name + " crosses a fixture at " + [a.x,a.z]);
    const shop = STORES.findIndex(s => Math.abs(a.x-s.x)<6.8 && a.z<s.z && a.z>s.z-10);
    if (shop >= 0 && shop !== a.i) otherShop.add(a.name);
  }
}
assert.ok(Math.abs(day.minuteOfDay-9*60)<.0001);
assert.deepEqual([...otherShop].sort(), ["Leila", "Omar", "Ravi"]);
for (const [id, total] of distance.entries()) {
  assert.ok(total > 30, day.actors[id].name + " travels between different tasks");
  const schedule = new Set(Array.from({length:DUBAI_DAY_MINUTES}, (_, minute) => routineAt(id, minute)));
  for (const {visits} of schedule) {
    for (const visit of visits) assert.ok(activities[id].has(visit.activity), day.actors[id].name + " reaches " + visit.activity);
  }
  assert.ok(away[id] >= 10 && day.actors[id].visible, day.actors[id].name + " leaves overnight and walks back in the morning");
}
assert.ok(activities[7].has("Running the promenade") && activities[7].has("Cooling down"));

// The established straight-in route can still reach each owner at the till.
const deliveries = new Neighbours();
for (let i = 0; i < STORES.length; i++) {
  const vendor = deliveries.actors[i * 2];
  const walk = face(vendor, 2.16);
  tick(deliveries, dt, walk, "KeyF");
  assert.equal(dialogue.actor, vendor);
  tick(deliveries, dt, walk, "Digit2");
  assert.equal(deliveries.delivery(i >> 1), i);
  assert.ok(dialogue.cargo.includes(STORES[i].item));
  tick(deliveries, dt, walk, "KeyF");
  const visitor = deliveries.actors[i * 2 + 1];
  const doorstep = face(visitor);
  tick(deliveries, dt, doorstep, "KeyF");
  assert.equal(dialogue.actor, visitor);
  tick(deliveries, dt, doorstep, "Digit2");
  assert.equal(dialogue.cargo, "");
  assert.equal(deliveries.delivery(i >> 1), -1);
  tick(deliveries, dt, doorstep, "KeyF");
}

// Omar waits in the court overnight when the player collects his coffee.
const late = new Neighbours(20*60);
const lateVendor = late.actors[0];
const lateVisitor = late.actors[1];
const closing = face(lateVendor, 2.16);
tick(late, dt, closing, "KeyF");
tick(late, dt, closing, "Digit2");
tick(late, dt, closing, "KeyF");
for (let frame = 0; frame < 1500 && late.minuteOfDay >= 20*60; frame++) {
  tick(late);
  assert.ok(lateVisitor.visible, "A pending delivery keeps the visitor in the court");
}
assert.ok(late.minuteOfDay < 6*60);
assert.equal(lateVisitor.activity, "Waiting for the delivery");
const meet = face(lateVisitor);
tick(late, dt, meet, "KeyF");
assert.equal(late.speaker, lateVisitor);
tick(late, dt, meet, "Digit2");
tick(late, dt, meet, "KeyF");
assert.equal(late.delivery(0), -1);
for (let frame = 0; frame < 1100 && lateVisitor.visible; frame++) tick(late);
assert.ok(!lateVisitor.visible, "The visitor goes home after delivery");

// Keep a conversation open across a scheduled departure, then reach Omar
// inside Ravi's bookshop. Its front wall separates the two prompt areas.
const resumed = new Neighbours(11.5*60 - .5);
const omar = resumed.actors[1];
const chat = face(omar);
tick(resumed, dt, chat, "KeyF");
assert.equal(resumed.speaker, omar);
const savedPosition = [omar.x, omar.z];
for (let frame = 0; frame < 40; frame++) tick(resumed, dt, chat);
assert.deepEqual([omar.x, omar.z], savedPosition);
tick(resumed, dt, chat, "KeyF");
for (let frame = 0; frame < 600 && !omar.activity.startsWith("Looking through"); frame++) tick(resumed);
assert.equal(omar.activity, "Looking through architecture books");
assert.ok(omar.x > COURTS[0].x && omar.z < COURTS[0].z);
tick(resumed, dt, face(omar), "KeyF");
assert.equal(dialogue.actor, omar);
resumed.reset();
assert.deepEqual([omar.x, omar.z], savedPosition);
assert.equal(resumed.speaker, undefined);
assert.equal(resumed.minuteOfDay, 11.5*60 - .5);
console.log("PASS eight Dubai routines over a full day, fixture clearance, uninterrupted dialogue, overnight return and deliveries");

// Exercise every menu branch against the packed recording offsets.
let count = 0;
for (const [i, story] of locals.entries()) {
  const street = new Neighbours(), owner = street.actors[i*2], guest = street.actors[i*2+1];
  let clip;
  const audio = {
    localVoice(id, start, duration) { clip = [id, start, duration]; },
    prepareLocal(){}, doorbell(){}, coffee(){},
  };
  function choose(actor, key, slot, text) {
    clip = null;
    const player = face(actor, actor.vendor ? 2.16 : 1.2);
    street.tick(.01, player, {justPressed:k=>k===key}, dialogue, audio, ()=>{});
    assert.equal(dialogue.actor, actor);
    assert.equal(dialogue.line, text);
    assert.deepEqual(clip, [actor.id, ...voiceCues[actor.id][slot]]);
    count++;
  }
  choose(guest, "KeyF", 0, story.intro);
  choose(guest, "Digit1", 1, story.detail);
  choose(guest, "Digit2", 2, story.hint);
  street.close();
  choose(owner, "KeyF", 0, story.hello);
  choose(owner, "Digit1", 1, story.answer);
  street.close();
  choose(owner, "KeyF", 4, "Welcome back. What can I get you?");
  choose(owner, "Digit2", 2, story.receive);
  tick(street, .01, face(guest));
  assert.equal(street.speaker, undefined, "Walking away ends the exchange");
  choose(guest, "KeyF", 5, "Good to see you again.");
  choose(guest, "Digit2", 3, story.finish);
  choose(guest, "Digit2", 4, story.again);
  street.close();
  choose(owner, "KeyF", 3, story.thanks);
}
assert.equal(count, voiceCues.flat().length);
console.log("PASS", count, "Dubai caption and audio cue pairs");

// Check the original asset and the leaner variant on the minimum WebGL2
// attribute budget, including both shoes, finger geometry and the wristwatch.
for (const low of [false, true]) {
  const g = figure(low), triangles = g.index.count / 3;
  assert.ok(Object.keys({...g.attributes,...DUBAI_PERSON,...motionLayout}).length <= 16);
  assert.ok(triangles < (low ? 8000 : 16000));
  for (const a of Object.values(g.attributes)) assert.ok(a.array.every(Number.isFinite));
  const slots = new Set(g.attributes.aPaint.array.filter((_,i)=>i%4===0));
  assert.equal(slots.has(7), !low); // fine nail geometry
  assert.ok(slots.has(10) && slots.has(3));
  console.log(low ? "Low" : "High", triangles, "triangles per resident");
  g.dispose();
}
const motion = bodyMotion(), buf = new Float32Array(40);
let worstSlide = 0, minSole = 1;
for (const actor of new Neighbours().actors) {
  for (const jog of [0,1]) {
    const stride=1.42+.29*jog, stance=.5-.11*jog;
    actor.stride=stride*residentScale[actor.id];
    actor.walk=1+jog;
    for (let frame=0; frame<240; frame++) {
      const phase=frame/240;
      actor.phase=phase*2*Math.PI;
      motion(buf,16,actor,0,phase,1/240);
      assert.ok(buf.every(Number.isFinite));
      for (let j=0;j<2;j++) {
        const k=16+4*j, theta=buf[k], phi=theta+buf[k+1];
        const ankle=.91-buf[32]-.417*(Math.cos(theta)+Math.cos(phi));
        const roll=phi+buf[k+2];
        const sole=ankle-.073*Math.cos(roll)+Math.min(-.082*Math.sin(roll),.184*Math.sin(roll));
        minSole=Math.min(minSole,sole);
        const footPhase=(phase+.5*j)%1;
        if(footPhase<stance){
          const x=.417*(Math.sin(theta)+Math.sin(phi));
          worstSlide=Math.max(worstSlide,Math.abs(x+stride*footPhase-stance*stride*.5));
        }
      }
    }
  }
}
console.log("Stance drift",worstSlide.toFixed(4),"m, lowest sole",minSole.toFixed(4),"m");
assert.ok(minSole>-.003 && worstSlide<.006);
