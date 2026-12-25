import type { RegularCue, RegularVoiceId } from "../../audio/regularVoiceCues";

// Each lead can change a later conversation with another person during the same visit.
export const conversations = {
  len: {
    hello: "Hold the corner of that paper, would you? The wind keeps turning the page.",
    work: "I count the returns before the evening rush. Crossword copies go on top.",
    lead: "Inez has my pencil. I traded it for the name of a flower.",
    later: "Did she tell you? Asters. Six letters. No wonder roses left me a square short.",
    call: "Dev! The evening bundles go on the dry shelf.",
    topics: ["Which papers go first?", "Stuck on the crossword?", "Inez says it’s asters."],
  },
  inez: {
    hello: "Mind the bucket by your shoes. These stems just had a drink.",
    work: "I cut the stems again before the theatre crowd comes through.",
    lead: "Jo always buys the bent ones. Says they look better under stage lights.",
    later: "Len wants his pencil? Tell him the answer is asters.",
    call: "Jo, I saved you a bent one.",
    topics: ["Expecting a rush?", "Who buys the bent stems?", "Len sent me about a pencil."],
  },
  jo: {
    hello: "I’ve got a few minutes before they open the stage door.",
    work: "Tonight it rains on stage. My job is getting the floor dry between scenes.",
    lead: "Dev brought our spare tape. That little roll saved the whole second act.",
    later: "Inez remembered. A straight stem throws a boring shadow.",
    call: "Perfect. That stem throws two shadows.",
    topics: ["What’s on tonight?", "How did rehearsal go?", "Inez saved you a stem."],
  },
  dev: {
    hello: "One more delivery, then I can let the bike cool off.",
    work: "Papers first, then the stage door. Wet bundles are twice as heavy.",
    lead: "Len knows which entrance stays open. Ask him when you pass the stand.",
    later: "The tape made it? Good. I had it tucked inside my jacket.",
    call: "Dry shelf. Got it, Len.",
    topics: ["What are you carrying?", "Where’s the way in?", "Jo got the tape."],
  },
} satisfies Record<RegularVoiceId, Record<RegularCue, string> & { topics: readonly string[] }>;

export const stageDoorLine = "The stage door? Follow the flower buckets. Jo waits by the end of that plaza.";
export type TopicCue = "work" | "lead" | "later" | "door";
const leads = { len: "inez.later", inez: "len.lead", jo: "inez.lead", dev: "jo.lead" } as const;

export class StreetStories {
  private heard = new Set<string>();

  topics(id: RegularVoiceId) {
    const labels = conversations[id].topics;
    const items: { cue: TopicCue; label: string }[] = [
      { cue: "work", label: labels[0] }, { cue: "lead", label: labels[1] },
    ];
    if (this.heard.has(leads[id]) && !this.heard.has(id + ".later")) items.push({ cue: "later", label: labels[2] });
    if (id === "len" && this.heard.has("dev.lead") && !this.heard.has("len.door"))
      items.push({ cue: "door", label: "Dev said you know the stage entrance." });
    return items;
  }

  hear(id: RegularVoiceId, cue: RegularCue | "door") { this.heard.add(id + "." + cue); }
  reset() { this.heard.clear(); }
}
