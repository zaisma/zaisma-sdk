# Changes

## 1.12.0

- The body feels what touches it: surroundings (wind, water, waves, snow, mud, a pull, a drop under it) shape every move, short hops and long leaps are jumps of their own, nine swimming strokes in place of two, and mover.swimStroke says which.

## 1.11.0

- Walking, running, sprinting, sidestepping, jumping and falling gone over from the hips out; emotes, live pointing, and layers that hold the feet.

## 1.10.1

- A crowd's walking leaves far less for the browser to clear away each frame.

## 1.10.0

- Ladders climbed with hands and feet on the rungs, and over the edge at the top (climb.js); stops bring the feet together with no lunge, sidesteps take as many steps as walking ahead, and a body moved somewhere stands on its new ground at once; a sprint past the run's fastest look leans in with long strides and pumping arms, and runs, stops and take-offs move the body with no jolt.

## 1.9.1

- Cache resolved gaits across multiple speeds and stride angles per body measures so crowds reuse hip-height tables instead of recomputing them each frame.

## 1.9.0

- Given a few frames at once, the mover lifts a foot that left the ground part way through them from where it stood then, as it would have frame by frame, instead of tugging it back to there. Posing is cheaper, with the same results frame by frame.
- Strides in any direction, starts, stops, pivots and turning in place on planted feet; layers with bone masks and carried-over transitions (layers.js); feet set on slopes and stairs (ground.js); arms that reach and hand shapes (hands.js).

## 1.8.1

- Each body keeps the gait worked out for its own speed, where one was kept for every body and two bodies moving at different speeds worked theirs out again at each step, and working one out takes a third of the time. Thirty walkers at their own speeds went from 11.7 ms of the page's time a frame to 0.4; the poses are the same.
