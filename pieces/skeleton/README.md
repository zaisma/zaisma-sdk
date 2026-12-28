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
| `gait.js`, `gait.d.ts` | The gait: the pose of a character standing, walking, jogging, running or in the air, and climbing, swimming, sitting or down, worked out for any speed, any direction and any legs. `gait-standard.js` holds the standard gait's values; `stance.js` the feet of a body that stands, stops or turns where it stands. |
| `surroundings.js`, `swim.js`, `freefall.js` | What `gait.js` builds on: how the body stands up to what touches it, its strokes in the water, and its long falls. |
| `climb.js`, `climb.d.ts` | Climbing: hand over hand up a ladder with the hands and feet on its rungs, over an edge at the top, and `armToward`, which puts a hand at a place. |
| `layers.js`, `layers.d.ts` | Layers laid over a pose on the bones they name (an aim, a swing, a flinch, a carried crate's arms), and changes carried over instead of cross-faded. |
| `ground.js`, `ground.d.ts` | Foot placement: each foot set on the ground really under it, a slope or a stair, from a callback of the game's. |
| `hands.js`, `hands.d.ts` | Arms that reach what their hands hold, and hand shapes (open, fist, grip, point, wave) on two bones a hand a body adds. |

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

It stands at speed 0, walks, passes through a jog and runs, takes to the air when `isOnGround` is false and sinks into the landing when it's true again. Give `moveDirectionDeg`, where it goes against the way it faces (0 ahead, 90 to its left, -90 to its right, 180 behind), and it strides that way with steps made for it: sideways with its legs turned part of the way and its chest ahead, and backing up past sideways, its feet travelling exactly where it goes (`isBackward: true` stands for 180). It pushes off into a start, leans back against a stop and plants its feet where they are, bringing them together in a step or two (`mover.isStanding`), takes a sharp turn back on the foot that's down, and leans into every change of speed. Give `turnSpeedDegPerSec` as well and it leans into its turns; standing, turning steps its feet round instead of spinning it on the spot (`mover.steppingFootName` says which foot is stepping). Every change between ways of moving is carried over: each bone goes on from where it was and the difference dies away, so nothing pops and nothing passes through a halfway pose. `GIRL_GAIT` is the girl's own values of the same settings, and `gaitForFigure(girlPct)` mixes the two as a body's girl figure comes in (`mover.settings = gaitForFigure(100)`). Off its feet, give `movementMode`: `"climb"` climbs a ladder as fast as `riseSpeedMPerSec` says, `"swim"` treads water and swims along its way (level, up or diving), `"sit"` sits and `"down"` lies on the ground; `isLeftHandHolding` and `isRightHandHolding` carry an arm as a hand holding something does. `movingPose`, `airPose`, `swimPose`, `climbPose`, `sitPose` and `downPose` answer a single pose for a speed and a place in the stride, for an engine that drives time itself. `solvePose` makes a pose of a game's own (a crouch, a roll, a wave) from where the hips and the feet are and how the arms are held, the way every pose of the gait is made; `poseJoints` says where a pose puts every joint, and `blendPoses` eases between two. `gait.d.ts` is the reference.

**What touches it.** Give `surroundings` and every move is played as the world makes it, all of it added up: it leans into a wind and gets an arm up before its face in a storm, lifts its knees through snow and pulls its feet out of mud, wades with its arms out of the water, rides the waves it swims in, reaches for ground that comes up under a long fall, and holds out against what draws it. A breeze bends nothing, and `steadyPct: 100` keeps its back, head and arms still while it aims. Its speed stays the game's own.

```js
mover.update(deltaSec, { speedMPerSec, surroundings: { airMPerSec: [14, 0, -3], snowDepthM: 0.2 } });   // in its own axes: left, up, ahead
```

**Jumps and strokes.** A jump let go early (`isJumpCut`) is a short hop with the knees barely tucked, and a long one at speed a leap with one leg ahead. In the water it treads, crawls along the surface, swims on its back when it backs up, and under it takes breaststrokes, glides and dolphin kicks: `mover.swimStroke` says which stroke it's in and how far round, for a sound or a splash.

## Layers, the ground and hands

Over whatever the gait or an animation gives, a game lays layers: each overrides the bones its mask names, or adds a turn to them, by a weight. A layer that comes or goes is carried over, never popped.

```js
import { createLayers } from "./pieces/@zaisma/skeleton/layers.js";

const layers = createLayers();
// The head and chest turned to where the player looks, about the body's own axes whatever it's doing:
layers.set("look", { blendKind: "additive", turnSpaceKind: "body", rotations: { chest: chestTurn, head: headTurn } });
// A wave on the right arm alone, half on:
layers.set("wave", { rotations: wavePose.rotations, mask: "right_arm", weightPct: 50 });
const shown = layers.apply(pose, deltaSec);   // each frame
layers.clear("wave");                         // carried away over 0.2 s
```

A layer: `blendKind` (`"override"`, the default, or `"additive"`), `rotations` (bone name to `[x, y, z, w]`), `mask` (one of `BONE_MASKS`' names: `whole_body`, `upper_body`, `lower_body`, `torso`, `head`, `arms`, `left_arm`, `right_arm`, `legs`, `left_leg`, `right_leg`; a list of bone names; or bone names with a share each, `{ chest: 60, head: 100 }`; the bones it has rotations for when left out), `weightPct`, `turnSpaceKind` (an additive's turns about each bone's own axes, `"bone"`, or the body's, `"body"`), `hipsPositionM` or `hipsOffsetM`, `feetOffsetM` (`{ left, right }`: the feet stay where the pose has them, moved by these, while the hips go; the body solves the legs again), `orderNumber` (lowest laid first) and `transitionDurationSec` (0.2 unless given; 0 at once). `createCarryOver()` carries any jump of a pose over on its own.

Feet stand on the ground that's really there with foot placement. The game answers the ground under a place in the body's own axes; the feet are set on it and tipped to its slope, the hips come down to the lower foot through a spring so stairs don't jolt, and the legs bend again, knees forward:

```js
import { createFootPlacement } from "./pieces/@zaisma/skeleton/ground.js";

const feet = createFootPlacement();
// groundAt(xM, zM): x to the body's left and z the way it faces, from where it stands; answer { heightM, normal }
// (above the body's own ground level), the height alone, or null for no ground there.
const placed = feet.place(pose, deltaSec, { groundAt, bodyHeightM: character.y, maximumSlopeDeg: 50 });
```

A planted foot neither floats nor sinks more than a couple of centimetres on slopes and stairs, and a placed body costs about 30 microseconds a frame on a laptop. `reachArms(pose, { left, right })` (`hands.js`) bends an arm so its hand reaches a place, one arm or both on a two-handed thing, and `handShapeRotations(side, shapeName)` turns the two bones a hand that has shapes adds (`HAND_BONE_NAMES`, after the 19) into `HAND_SHAPES`' `relaxed`, `open`, `fist`, `grip`, `point` or `wave`. The body piece does all of this for you: `body.setLayer`, `body.setGround`, `body.reachHands` and `body.setHandShape`.

`index.d.ts` is the reference. How pieces work: [docs/PIECES.md](https://github.com/zaisma/zaisma-sdk/blob/main/docs/PIECES.md). MIT licensed.
