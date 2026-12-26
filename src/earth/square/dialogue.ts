import type { RegularCue } from "../../audio/regularVoiceCues";
import type { StreetAudio } from "../../audio/street";
import type { Input } from "../../engine/input";
import type { EarthWalk } from "../walk";
import type { Passengers } from "../helicopter/passengers";
import { passengers as passengerStories } from "../helicopter/stories";
import { conversations, stageDoorLine, StreetStories, type TopicCue } from "./conversations";
import { BARISTA } from "./plan";
import type { SquareActor, SquareRegulars } from "./regulars";

const endPrompt = { key: "F", text: "Say goodbye" };

/** One local speaker at a time, shared by the service window, conversations and street exchanges. */
export class StreetDialogue {
  private root = document.createElement("div");
  private speaker = document.createElement("strong");
  private reply = document.createElement("span");
  private choices = document.createElement("div");
  private stories = new StreetStories();
  private talking?: SquareActor;
  private source: { x: number; z: number } = BARISTA;
  private remaining = 0;
  private options: { cue: TopicCue; label: string }[] = [];
  private expecting?: SquareActor;
  private group?: Passengers;
  private passengerId: number | null = null;
  private readonly asked = new Set<number>();

  get active() { return !!this.talking || this.passengerId !== null; }

  constructor(host: HTMLElement, private audio: () => StreetAudio | undefined) {
    this.root.className = "street-dialogue";
    this.root.hidden = true;
    this.root.setAttribute("role", "status");
    this.choices.className = "street-topics";
    this.root.append(this.speaker, this.reply, this.choices);
    host.append(this.root);
  }

  locate(cam: { x: number; z: number }, rightX: number, rightZ: number) {
    this.audio()?.placeSpeaker(this.source.x - cam.x, this.source.z - cam.z, rightX, rightZ);
  }

  private show(name: string, line: string, source: { x: number; z: number }, seconds: number) {
    this.source = source;
    this.remaining = seconds;
    this.speaker.textContent = name;
    this.reply.textContent = line;
    this.root.hidden = false;
  }

  local(name: string, line: string, source: {x: number; z: number}, topics: string[], carried: string) {
    this.show(name, line, source, Infinity);
    this.choices.replaceChildren();
    for (const [i, label] of topics.entries()) {
      const item = document.createElement("span"), key = document.createElement("kbd");
      key.textContent = String(i + 1);
      item.append(key, label);
      this.choices.append(item);
    }
    if (carried) this.choices.append("Carrying " + carried);
  }

  counter(cue: "order" | "serve" | "return", line: string) {
    this.close();
    this.expecting = undefined;
    this.show("Mara", line, BARISTA, 5.2);
    this.audio()?.speak(cue);
  }

  private line(actor: SquareActor, cue: RegularCue | "door") {
    if (actor.id === "mara") return;
    const seconds = cue === "door" ? this.audio()?.stageDoor() : this.audio()?.regular(actor.id, cue);
    this.show(actor.name, cue === "door" ? stageDoorLine : conversations[actor.id][cue], actor, Math.max(2.6, seconds ?? 3.4) + .35);
    if (cue !== "call") this.stories.hear(actor.id, cue);
  }

  exchange(actor: SquareActor, listener: SquareActor, walk: EarthWalk) {
    const isReply = actor.id === "dev" || actor.id === "jo";
    if (isReply && this.expecting !== actor) return;
    this.expecting = undefined;
    if (this.talking || !this.root.hidden || walk.state !== "walking" || !actor.visible || !listener.visible) return;
    const p = walk.position;
    if (Math.abs(p.y - actor.y) < 3 && Math.hypot(p.x - actor.x, p.z - actor.z) < 9) {
      this.line(actor, "call");
      if (!isReply) this.expecting = listener;
    }
  }

  private topics(actor: SquareActor) {
    this.choices.replaceChildren();
    if (actor.id === "mara") return;
    this.options = this.stories.topics(actor.id);
    for (const [i, topic] of this.options.entries()) {
      const item = document.createElement("span"), key = document.createElement("kbd");
      key.textContent = String(i + 1);
      item.append(key, topic.label);
      this.choices.append(item);
    }
  }

  update(dt: number, input: Input, walk: EarthWalk, regulars: SquareRegulars, counter: boolean) {
    if (this.passengerId !== null) return;
    const p = walk.position, actor = this.talking;
    if (walk.state !== "walking" || walk.astro.swimming) { this.close(); return; }
    if (actor) {
      if (!actor.visible || Math.hypot(p.x - actor.x, p.z - actor.z) > 3.7 || Math.abs(p.y - actor.y) > 1.5) { this.close(); return; }
      regulars.engage(actor.id, p, .35);
      walk.prompt = endPrompt;
      if (input.justPressed("KeyF")) { this.close(); return; }
      const choice = this.options.find((_, i) => input.justPressed("Digit" + (i + 1)));
      if (choice) { this.line(actor, choice.cue); this.topics(actor); }
      return;
    }
    if (!this.root.hidden && ((this.remaining -= dt) <= 0 || Math.hypot(p.x - this.source.x, p.z - this.source.z) > 10)) this.close();
    if (counter) return;
    const candidate = regulars.nearest(p, 2.8, walk.astro.camHeading);
    if (!candidate) return;
    walk.prompt = { key: "F", text: "Talk to " + candidate.name };
    if (!input.justPressed("KeyF")) return;
    this.expecting = undefined;
    this.talking = candidate;
    regulars.engage(candidate.id, p, .35);
    this.line(candidate, "hello");
    this.topics(candidate);
    walk.prompt = endPrompt;
  }

  passenger(input: Input, walk: EarthWalk, group: Passengers) {
    if (walk.state !== "walking" || walk.astro.swimming) {
      if (this.passengerId !== null) this.close();
      return;
    }
    if (this.talking) return;
    const p=walk.position, look=walk.astro.camHeading;
    let id=this.passengerId, best=Infinity;
    if (id === null) {
      for (const a of group.actors) {
        if (a.phase==="aboard" || a.phase==="unloading" || a.phase==="boarding" || a.phase==="unavailable" || a.phase==="crossing") continue;
        const dx=a.position.x-p.x, dz=a.position.z-p.z, d=Math.hypot(dx,dz);
        if (d>2.8 || Math.abs(a.position.y-p.y)>1.25) continue;
        const facing=(look.x*dx+look.z*dz)/Math.max(.05,d);
        if (facing<.54) continue;
        const score=d-2.2*facing;
        if (score<best) { id=a.id; best=score; }
      }
      if (id===null) return;
    }
    const actor=group.actors[id], story=passengerStories[id];
    if (actor.position.distanceToSquared(p)>3.8**2 || Math.abs(actor.position.y-p.y)>1.8 ||
        actor.phase==="aboard" || actor.phase==="boarding" || actor.phase==="unavailable") { this.close(); return; }
    const onStreet = actor.phase === "street";
    const finishedErrand = actor.phase === "routine";
    const opening=this.passengerId === null;
    if (opening) {
      const other=walk.prompt, talk="Talk to "+story.name;
      const action = { key: "E", text: talk };
      walk.prompt = other ? { ...other, secondary: action } : action;
      if (!input.justPressed("KeyE")) return;
      this.close(); this.group=group; this.passengerId=id;
    } else if (input.justPressed("KeyE")) { this.close(); return; }
    group.pauseConversation(id,p);
    const liftPrompt=walk.prompt;
    const end = { key: "E", text: "Say goodbye" };
    walk.prompt = liftPrompt?.key === "F" ? { ...liftPrompt, secondary: end } : end;
    let line = -1;
    if (opening) {
      if (finishedErrand && this.asked.has(id)) line = 3;
      else line = onStreet ? 1 : 0;
    }
    if (!opening) {
      if (input.justPressed("Digit1")) { line=1; this.asked.add(id); }
      if (input.justPressed("Digit2")) line=2;
      if (finishedErrand && input.justPressed("Digit3")) line=3;
    }
    if (line<0) return;
    this.show(story.name, line===0 ? story.hello : story.replies[line-1],actor.position,Infinity);
    this.audio()?.passenger(id,line);
    this.choices.replaceChildren();
    for (let i=0;i<(finishedErrand?3:2);i++) {
      const item=document.createElement("span"), key=document.createElement("kbd");
      key.textContent=String(i+1); item.append(key,story.topics[i]); this.choices.append(item);
    }
  }

  close() {
    this.group?.pauseConversation(null);
    this.group=undefined; this.passengerId=null;
    if (this.root.hidden) return;
    this.talking = undefined;
    this.remaining = 0;
    this.root.hidden = true;
    this.choices.replaceChildren();
    this.audio()?.hush();
  }

  reset() { this.close(); this.expecting = undefined; this.stories.reset(); this.asked.clear(); }
}
