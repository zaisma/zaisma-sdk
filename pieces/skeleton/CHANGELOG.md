# Changes

## 1.9.1

- Cache resolved gaits across multiple speeds and stride angles per body measures so crowds reuse hip-height tables instead of recomputing them each frame.

## 1.9.0

- Given a few frames at once, the mover lifts a foot that left the ground part way through them from where it stood then, as it would have frame by frame, instead of tugging it back to there. Posing is cheaper, with the same results frame by frame.
- Strides in any direction, starts, stops, pivots and turning in place on planted feet; layers with bone masks and carried-over transitions (layers.js); feet set on slopes and stairs (ground.js); arms that reach and hand shapes (hands.js).

## 1.8.1

- Each body keeps the gait worked out for its own speed, where one was kept for every body and two bodies moving at different speeds worked theirs out again at each step, and working one out takes a third of the time. Thirty walkers at their own speeds went from 11.7 ms of the page's time a frame to 0.4; the poses are the same.
