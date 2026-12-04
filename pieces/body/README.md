# @zaisma/body

The default body on the Zaisma skeleton, for three.js: the shared low-poly fighter, about 1.5 m tall with its hair. Its skin and underwear are painted on, a face is laid on its head, its hair and clothes are parts worn on a slim body, and it moves by itself: tell it how fast it's going and it stands, walks, jogs or runs, its feet never sliding. A game that wants its own look puts its own character on the skeleton and keeps the movement and the animations.

```
npx @zaisma/cli pieces add @zaisma/body
```

```js
import { createBody } from "./pieces/@zaisma/body/index.js";

const body = await createBody({ settings: { eyesKind: "shared", eyesName: "focus", mouthName: "side_grin", eyeColor: "#3a963e", hairColor: "#7a3b23" } });
scene.add(body.object);

// each frame: how the character is moving, as your game knows it
body.playMovement({ speedMPerSec, isOnGround, riseSpeedMPerSec });
body.update(deltaSec);

body.settings.set({ skinColor: "#a8683f", shapeTallPct: 40 });   // while playing
body.handAttachment("right").add(sword);
```

Your own character on the skeleton, moving the same way on its own legs:

```js
import { bindCharacter } from "./pieces/@zaisma/body/index.js";
const character = await bindCharacter(knight);   // a rigged model in a T-pose, Mixamo or VRM names
character.playMovement({ speedMPerSec: 2.8 });
```

## Faces

A face is an eyes set and a mouth, and any of them go together. `eyesKind` says which eyes it wears: `shared` takes `eyesName` (45 of them), `boy` takes `boyEyesName` (15, narrower), `girl` takes `girlEyesName` (16, rounder, with lashes). `EYES_NAMES` and `MOUTH_NAMES` list them all, and `eyesSettings("girl_calm")` answers the settings that put one on. `eyeColor` colours the irises of any of them, and how far below the eyes the mouth sits follows the eyes set. `faceName: "none"` leaves the head bare, and `setFacePicture` lays on a face of your own.

## Moving

`playMovement` takes what a game already knows each frame: `speedMPerSec`, how fast the character moves along the ground; `isOnGround`, whether it stands on something; and `riseSpeedMPerSec`, how fast it's going up (below zero while it falls). The body stands at 0, walks at about 1.35 m/s, runs at about 2.8, and jogs between; any speed keeps its feet planted (past a run its steps only quicken, so a sprint holds too), and every body shape steps to its own legs. It leans into its turns, read from how the game turns it, and the girl figure moves her own way: the same walk and run with her own carriage. Off the ground it stretches as it rises and gathers its legs as it falls, and it sinks into the landing, deeper the faster it fell. `body.movementName` says which it's doing: `"stand"`, `"walk"`, `"jog"`, `"run"` or `"air"`.

A game's own animation (an attack, an emote) plays over it with `playAnimation` and fades back when `playMovement` is called again. The six standard animations are still there by name (`playAnimation("walk")`), for a game that wants to play one itself.

## The character standard

Parts (hair, hats, clothes, armor) fit this body by construction, because they're made to one standard that never changes under them. It's data, `standard.json`, with calls over it in `standard.js` that need no engine:

| | What it is |
| --- | --- |
| The skin | The body's points and triangles in metres: facing +Z, +Y up, the left arm along +X, feet on the ground, standing as it was made (its `bind_pose`: arms out, legs slanting out to feet set apart). |
| Regions | Every triangle belongs to one: head, neck, chest, waist, hips, and on each side upper arm, lower arm, hand, upper leg, lower leg, foot. A part says which it hides. |
| Shells | The skin pushed out to set distances, layer on layer: skin, under (0.008 m), clothes (0.02), outer (0.04), armor (0.065). A part says which it lies on, and never pokes under it. Worn together, a part on an outer shell presses the tops and bottoms on inner ones under it: trousers tuck into boots, a shirt goes under plates and into the waistband below them. A hat presses the hair under it in; one on the armor shell (a helmet) covers it. What's carried on the chest bone on the armor shell (a backpack) lies, where it's in front, on the tops worn. |
| Landmarks | Named points, lines and rings on the skin, each moving with a bone: hairline, brow, eye line, ears, neck, shoulders, wrists, waist, ankles and more. |
| Body shapes | Tall, small, bulky, slim, big head: each stretches the bones' parts, and everything tied to the bones follows. Girl: the girl's own figure (`shapeGirlPct: 100`), which the skin, the clothes and the landmarks follow. |
| The face frame | Where a face picture lies on the head. |
| The paint layout | Where each region lies in the body's one picture (`paint-layout.json`, `paint-template.png`), for painted clothes; `skin-mask.png` says which pixels are skin. |

A part is a folder with a `part.json` and a `.glb` (`parts/fighter-hair/` and the fighter's vest, trousers and shoes are the first). A part whose model's material states a metallicFactor above 0 shines with it and with its roughnessFactor. A part with a picture or colours in its model wears them, and a part that bends with the body may carry its own bones (the skeleton's order); one that doesn't is tied to the skin nearest each point. Cloth that hangs (a skirt, a coat's tails) lists its panels in `swing_panels`: each turns at its pivot and hangs straight down, and a leg that moves out under it carries it, so a stride never pokes through. `createBody({ outfitPartUrls: [] })` is the body in its underwear, and `body.removePart("fighter_vest")` takes one off:

```js
import { bindPointsToBody, fitsShell, readPart, skinWeightsFor } from "./pieces/@zaisma/body/standard.js";

fitsShell(jacketPointsM, "outer");                         // nothing pokes under its layer
const weights = skinWeightsFor(bindPointsToBody(jacketPointsM));   // the bones that move each point

await body.addPart("./parts/leather-jacket/part.json");    // in a game
```

`index.d.ts` and `standard.d.ts` are the reference. How pieces work: [docs/PIECES.md](https://github.com/zaisma/zaisma-sdk/blob/main/docs/PIECES.md). MIT licensed.
