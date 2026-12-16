# Skeleton 1.9: motion that meets the ground and the stick

Skeleton 1.9 makes the gait answer the stick and the ground. A body strides the way it really goes, sideways and backing up with steps made for that; it pushes off into a start, stops on planted feet, takes a sharp turn back on the foot that's down and steps round when it turns where it stands. Its feet stand on slopes and stairs, its arms reach what its hands hold, and anything a game lays over it (an aim, a swing, a flinch) is a layer, carried in and out without a pop.

## What changed

- **Any direction.** The mover takes `moveDirectionDeg` (0 ahead, 90 to its left, 180 behind). Sideways the legs turn part of the way and the stride crabs the rest, the chest still ahead; past sideways it backs up. Planted feet stay where they came down, under a couple of millimetres of slide a frame.
- **Starts, stops, pivots and turning in place.** A start pushes off from the feet as they stand; a stop plants them and brings them together in a step or two (`mover.isStanding`); a sharp turn back dips onto the foot that's down; turning on the spot steps the feet round (`mover.steppingFootName`). The body leans into every change of speed and into its turns.
- **Carried over, never cross-faded.** Every change between ways of moving, and every layer that comes or goes, is carried over: each bone goes on from where it was and the difference dies away over a fifth-degree curve, so nothing pops and nothing passes through a halfway pose.
- **Layers** (`layers.js`): override or additive, on a mask (`upper_body`, `right_arm`, `head`, any bones, or shares of them), with a weight and an order; additive turns about each bone's own axes or the body's.
- **Feet on the ground** (`ground.js`): a callback answers the ground under a place; each planted foot is set on it and tipped to its slope, the hips follow the lower foot through a spring, and the legs bend again, knees forward. A planted foot neither floats nor sinks more than a couple of centimetres on slopes and stairs. It costs about 30 microseconds a body a frame on a laptop.
- **Hands** (`hands.js`): `reachArms` bends one arm or both so the hands reach a place, and `handShapeRotations` gives the two bones a hand adds (`HAND_BONE_NAMES`, after the 19) the shapes `relaxed`, `open`, `fist`, `grip`, `point` and `wave`.

## Taking it

Run `npx @zaisma/cli pieces update @zaisma/skeleton`. Nothing to change: the 19 bones, the six animations and every call stay as they were, and `@zaisma/body` uses all of this for you.
