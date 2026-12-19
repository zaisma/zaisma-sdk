# Skeleton 1.10: ladders climbed hand over hand, and over the top

A body on a ladder now holds its rungs. A hand and the foot across from it stay where they are while the body rises past them, then reach for the next; at the top the hands take the edge, the body pulls up over them and steps on. Walking stops and sidesteps cleanly too.

![A climb from the side, and the pull over the edge at the top](release-notes/ladder.webp)

## What changed

- **`climbPose`** (now in `climb.js`, still in `gait.js` too) takes `climbedM`, how far up the ladder the feet are, and puts hands and feet on rungs: the first `LADDER_FIRST_RUNG_M` (0.34 m) above the ladder's foot, then every `LADDER_RUNG_SPACING_M` (0.36 m). `topHeightM` and `topAheadM` take it over the top. `climbedPct` works as before.
- **`ledgeClimbPose`, `armToward` and `poseWithHands`**: climbing over an edge, and putting a hand at a place.
- **A sprint that looks like one.** Past about 4.5 m/s (the fastest the run's own look is made for) the body leans well in, its strides lengthen instead of quickening, its knees drive and its arms pump: about 5.5 steps a second at 7.4 m/s, where it took 6.7.
- **No jolts.** A run no longer jerks the body down and up as each foot comes off the ground (it moved up to 3 cm in one frame), and a stop settles in one movement instead of snapping back, popping up and drifting forward. It shows most in first person.
- **Feet leave the ground they left.** A body going up into a jump or a vault no longer jolts as its feet come off.
- **Stopping** brings the feet together in about a sixth of a second, with no lunge, and **sidestepping** takes as many steps as walking ahead (2.7 a second at 4.6 m/s).
- **A body that climbed or was moved somewhere** stands on its new ground at once, where it used to sink into it for a few frames.

## Taking it

Run `npx @zaisma/cli pieces update @zaisma/skeleton`. Take `@zaisma/character` 7.2 with it for the hands on the rungs.

## What breaks

Nothing.
