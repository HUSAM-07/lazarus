# Harbor, up close: brief for everyone who builds it

The player's words: "Space station needs to be built in detail. Every single thing should look like it's real… From an FPV view, it should look like
a real human is interacting with things and picking up things and everything."

So: in first person you float through a station that looks photographed, with your own two hands in view. They reach, close round a handrail, turn a
crank, press a switch, take a torch off its Velcro, let it go and it drifts. A picture taken at arm's length from anything has to hold up.

## What is there today
`src/station/` (~3,100 lines): 12 modules at real ISS scale in station-local metres (`layout.ts`), textures drawn on one 2048 atlas, light baked into vertices,
unlit materials; systems that work (`systems.ts`), laptop pages (`pcs.ts`), a crew mission (`mission.ts`). First person has **no body at all**; F plays a toast.
Keep: the layout's plan and scale, the hatch graph, the systems, the pages, mission M-09. Replace: how everything looks, and what F means.
The outside (`src/world/harbor*.ts`) is three times real size and stays outside this job until the inside is done.

## The bar
- Reference is real photographs of the ISS (NASA's are public domain; look, don't copy files into the repo). Every module has its own real look: Destiny's racks,
  Kibo's clean white, Zvezda's tan and green, Zarya's cramped panels, the Cupola's seven windows with their shutter cranks.
- Real things have thickness, bevels, screws, seams, labels, wear, fingerprints, and mess: cables, bags, Velcro squares, clips, taped notes, laptops on arms.
- Physically based materials: base colour, roughness, metal and normal detail; cloth looks like cloth. Baked indirect light, contact shadows, real lamps with the right colour. The unlit look goes.
- Text on labels is real text, legible at arm's length. Invented equipment names where a real maker's name or logo would stand. No real company logos.
- Things people do in zero g: hand over hand, feet under a rail, tools on tethers, loose objects that drift and tumble slowly.

## Who owns what
| Part | Files |
|---|---|
| Hands and interaction (Fable) | `src/station/hands/`, `src/station/crew.ts`, `src/station/interact.ts`, the F part of `aboard.ts` |
| Kit, materials, baked light, pipeline | `src/station/kit/`, `scripts/station/`, `public/station/` |
| Modules, by group, on top of the kit | `src/station/modules/<cell>.ts` or `scripts/station/<cell>.*` |
| Props to pick up | `src/station/props/`, `scripts/station/props.*` |
| Joining, mission, tests, `main.ts` | the main session |

`src/person/` belongs to the pilot's builder: read it, ask for changes, don't edit it. Nothing under `src/earth/` is part of this.

## Contracts (first version; the hands' builder settles the details in `src/station/interact.ts`)
- Everything is in station-local metres, +Y up, as `layout.ts`.
- **Handhold**: a segment (two ends, radius, outward normal) that a hand can close on.
- **Control**: something fixed that moves: a switch, breaker, knob, crank, hatch handle, door, drawer, key. It has a pivot, an axis, a range, detents, a grip, and says when it changed.
- **Prop**: something loose: mesh, mass and size, one or more grips (hand shape and hand pose relative to it), where it is stowed (Velcro, clip, bag), and what using it does.
- Grips are data, so any module can add things without touching the hands' code.

## Budgets
- At 3024×1890 on an M4: a whole frame aboard ≤ 12 ms (it is 9–10 today); hands ≤ 1.0 ms. Never lower the resolution.
- Download aboard ≤ 25 MB in all, loaded when docking begins, split by module; textures ≤ 350 MB on the GPU, compressed or generated.
- Nothing of it runs or is drawn outside the station.

## Rules
- TypeScript, Three.js 0.187, no new npm packages, no downloaded models, textures or sounds: everything is made here by scripts, and stays reproducible.
- No network requests from the game other than its own files. No personal details in anything sent out.
- Scripted Chrome always through `scripts/chrome.mjs` (muted, one at a time: there is a queue). The test server on port 5198 is running: don't start or stop servers. Scratch files go in your own folder under the session's scratchpad.
- Never commit, stash, reset or switch branches. Other builders are editing this checkout: touch only your files.
- Judge by looking: take the picture, open it, compare it with a photograph, fix it, again. Measure with a control. Report what falls short, plainly.
- Code in the style of the files next to it; comments say why. Notes in `docs/station/<part>.md`, one page.
