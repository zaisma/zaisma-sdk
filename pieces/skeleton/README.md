# @zaisma/skeleton

The shared skeleton: one small standard a character and its animations share, so a game's own characters play every standard animation. It's 19 bones, six animations (`idle`, `walk`, `run`, `jump`, `fall`, `land`) and the gait that makes them, with no engine and no dependencies, and another maker's standard can build on it alone.

```
npx @zaisma/cli pieces add @zaisma/skeleton
```

Most games never call it: the body piece (`@zaisma/body`) brings it, plays its animations and moves by its gait. Use it directly to read the standard in another engine, or to put a rig on it yourself.

| File | What it holds |
| --- | --- |
| `skeleton.json` | Each bone, its parent and where its joint sits at rest, in metres. |
| `animations.json` | The six animations: whether each loops, its length, and the speed that keeps its feet from sliding. |
| `skeleton.glb` | The bones with the animations, as glTF any engine loads. |
| `index.js`, `index.d.ts` | The same as code, bone maps from Mixamo and VRM names, and the maths that plays the animations on a rig with other rest orientations. |
| `gait.js`, `gait.d.ts` | The gait: the pose of a character standing, walking, jogging, running or in the air, and climbing, swimming, sitting or down, worked out for any speed and any legs. `gait-standard.js` holds the standard gait's values. |

At rest the body stands in a T-pose facing +Z, +Y up, its left arm along +X, its legs straight down and its feet pointing forward, and every bone's own axes line up with the world's. Standing still, the animations set the feet apart with the toes turned out (`skeleton.json`'s `stance`); walking and running keep them turned out a little, less as the run quickens.

```js
import { ANIMATIONS, BONE_MAPS, matchBones, readAnimations, SKELETON_FILE_URL } from "./pieces/@zaisma/skeleton/index.js";

const walk = ANIMATIONS.find((animation) => animation.name === "walk");
walk.speedMPerSec; // move the character this fast while it plays

const names = matchBones(myRig.boneNames, BONE_MAPS.mixamo); // { hips: "mixamorig:Hips", ... }
const animations = readAnimations(await (await fetch(SKELETON_FILE_URL)).arrayBuffer());
```

## The gait

The six animations aren't recorded: a gait works them out from settings (how long a step is, how much the hips rise, how far the arms swing), placing each foot where it touches the ground and solving the leg from it. So a planted foot never slides, at any speed. The baked animations are the gait at the walk's and the run's own speeds; for any other speed, play the gait itself:

```js
import { createMover, gaitMeasures } from "./pieces/@zaisma/skeleton/gait.js";

const mover = createMover();                       // the standard gait on the standard skeleton
// mover.measures = gaitMeasures(myRigOffsetsM);   // or on your rig's own legs
// each frame:
const pose = mover.update(deltaSec, { speedMPerSec, isOnGround, riseSpeedMPerSec });
// pose.hipsPositionM, and pose.rotations[boneName] as [x, y, z, w]: set them on the bones
```

It stands at speed 0, walks, passes through a jog and runs, takes to the air when `isOnGround` is false and sinks into the landing when it's true again. Give `turnSpeedDegPerSec` as well and it leans into its turns. Give `isBackward` and the stride plays backwards, for a character backing up while it faces ahead. `GIRL_GAIT` is the girl's own values of the same settings, and `gaitForFigure(girlPct)` mixes the two as a body's girl figure comes in (`mover.settings = gaitForFigure(100)`). Off its feet, give `movementMode`: `"climb"` climbs a ladder as fast as `riseSpeedMPerSec` says, `"swim"` treads water and swims along its way (level, up or diving), `"sit"` sits and `"down"` lies on the ground; `isLeftHandHolding` and `isRightHandHolding` carry an arm as a hand holding something does. `movingPose`, `airPose`, `swimPose`, `climbPose`, `sitPose` and `downPose` answer a single pose for a speed and a place in the stride, for an engine that drives time itself. `solvePose` makes a pose of a game's own (a crouch, a roll, a wave) from where the hips and the feet are and how the arms are held, the way every pose of the gait is made; `poseJoints` says where a pose puts every joint, and `blendPoses` eases between two. `gait.d.ts` is the reference.

`index.d.ts` is the reference. How pieces work: [docs/PIECES.md](https://github.com/zaisma/zaisma-sdk/blob/main/docs/PIECES.md). MIT licensed.
