# @zaisma/skeleton

The shared skeleton: one small standard a character and its animations share, so a game's own characters play every standard animation. It's 19 bones and six animations (`idle`, `walk`, `run`, `jump`, `fall`, `land`), with no engine and no dependencies, and another maker's standard can build on it alone.

```
npx @zaisma/cli pieces add @zaisma/skeleton
```

Most games never call it: the body piece (`@zaisma/body`) brings it and plays its animations. Use it directly to read the standard in another engine, or to put a rig on it yourself.

| File | What it holds |
| --- | --- |
| `skeleton.json` | Each bone, its parent and where its joint sits at rest, in metres. |
| `animations.json` | The six animations: whether each loops, its length, and the speed that keeps its feet from sliding. |
| `skeleton.glb` | The bones with the animations, as glTF any engine loads. |
| `index.js`, `index.d.ts` | The same as code, bone maps from Mixamo and VRM names, and the maths that plays the animations on a rig with other rest orientations. |

At rest the body stands in a T-pose facing +Z, +Y up, its left arm along +X, its legs straight down and its feet pointing forward, and every bone's own axes line up with the world's. Standing still, the animations set the feet apart with the toes turned out (`skeleton.json`'s `stance`); walking and running point them forward.

```js
import { ANIMATIONS, BONE_MAPS, matchBones, readAnimations, SKELETON_FILE_URL } from "./pieces/@zaisma/skeleton/index.js";

const walk = ANIMATIONS.find((animation) => animation.name === "walk");
walk.speedMPerSec; // move the character this fast while it plays

const names = matchBones(myRig.boneNames, BONE_MAPS.mixamo); // { hips: "mixamorig:Hips", ... }
const animations = readAnimations(await (await fetch(SKELETON_FILE_URL)).arrayBuffer());
```

`index.d.ts` is the reference. How pieces work: [docs/PIECES.md](https://github.com/zaisma/zaisma-sdk/blob/main/docs/PIECES.md). MIT licensed.
