# @zaisma/body

The default body on the Zaisma skeleton, for three.js: the shared low-poly fighter, about 1.5 m tall with its hair. Its skin and clothes are painted on, a face is laid on its head, its hair is a part, and it plays every standard animation. A game that wants its own look puts its own character on the skeleton and keeps the animations.

```
npx @zaisma/cli pieces add @zaisma/body
```

```js
import { createBody } from "./pieces/@zaisma/body/index.js";

const body = await createBody({ settings: { faceName: "face_05", hairColor: "#7a3b23" } });
scene.add(body.object);

// each frame:
body.playAnimation(isMoving ? "walk" : "idle");
body.update(deltaSec);

body.settings.set({ skinColor: "#a8683f", shapeTallPct: 40 });   // while playing
body.handAttachment("right").add(sword);
```

Your own character on the skeleton, with every standard animation:

```js
import { bindCharacter } from "./pieces/@zaisma/body/index.js";
const character = await bindCharacter(knight);   // a rigged model in a T-pose, Mixamo or VRM names
character.playAnimation("run");
```

## The character standard

Parts (hair, hats, clothes, armor) fit this body by construction, because they're made to one standard that never changes under them. It's data, `standard.json`, with calls over it in `standard.js` that need no engine:

| | What it is |
| --- | --- |
| The skin | The body's points and triangles in metres: facing +Z, +Y up, the left arm along +X, feet on the ground, standing as it was made (its `bind_pose`: arms out, legs slanting out to feet set apart). |
| Regions | Every triangle belongs to one: head, neck, chest, waist, hips, and on each side upper arm, lower arm, hand, upper leg, lower leg, foot. A part says which it hides. |
| Shells | The skin pushed out to set distances, layer on layer: skin, under (0.008 m), clothes (0.02), outer (0.04), armor (0.065). A part says which it lies on, and never pokes under it. |
| Landmarks | Named points, lines and rings on the skin, each moving with a bone: hairline, brow, eye line, ears, neck, shoulders, wrists, waist, ankles and more. |
| Body shapes | Tall, small, bulky, slim, big head: each stretches the bones' parts, and everything tied to the bones follows. |
| The face frame | Where a face picture lies on the head. |
| The paint layout | Where each region lies in the body's one picture (`paint-layout.json`, `paint-template.png`), for painted clothes; `skin-mask.png` says which pixels are skin. |

A part is a folder with a `part.json` and a `.glb` (`parts/fighter-hair/` is the first):

```js
import { bindPointsToBody, fitsShell, readPart, skinWeightsFor } from "./pieces/@zaisma/body/standard.js";

fitsShell(jacketPointsM, "outer");                         // nothing pokes under its layer
const weights = skinWeightsFor(bindPointsToBody(jacketPointsM));   // the bones that move each point

await body.addPart("./parts/leather-jacket/part.json");    // in a game
```

`index.d.ts` and `standard.d.ts` are the reference. How pieces work: [docs/PIECES.md](https://github.com/zaisma/zaisma-sdk/blob/main/docs/PIECES.md). MIT licensed.
