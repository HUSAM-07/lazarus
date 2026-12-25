import type { RegularCue } from "../../audio/regularVoiceCues";
import type { StreetAudio } from "../../audio/street";
import type { Input } from "../../engine/input";
import type { EarthWalk } from "../walk";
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

  get active() { return !!this.talking; }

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

  close() {
    if (this.root.hidden) return;
    this.talking = undefined;
    this.remaining = 0;
    this.root.hidden = true;
    this.choices.replaceChildren();
    this.audio()?.hush();
  }

  reset() { this.close(); this.expecting = undefined; this.stories.reset(); }
}
