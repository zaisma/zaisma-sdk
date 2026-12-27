# Changes

## 1.1.3

- Light bounces between surfaces again, as before lighting 7.1 turned it off by default. It takes about twice the graphics card's work and holds 60 frames a second on a laptop with built-in graphics; for less, take bounceEnabled out of play.js.

## 1.1.2

- Online: the camera and the map follow your own kart, not the first player's; racing again takes everyone from the standings back to the race; a player who leaves has a rival drive on, where their kart stood still on the track; and after someone left, the next race seats everyone properly, where one kart had two drivers and went half as fast. At the standings a room sends a tenth of the messages. The phone in a seat a new player took gets its button names, and a rival's engine stops when a player takes its kart.

## 1.1.1

- Accepts @zaisma/lighting 7 alongside prior versions.

## 1.1.0

- Rebuilt on @zaisma/physics (vehicleFeel: "kart") with a 3D track mesh, two jump ramps for airtime, 8-kart grids, and online multiplayer for up to 8 players through @zaisma/net and zaisma-server/ with rival bots filling empty seats.

## 1.0.5

- Accept @zaisma/body 6 alongside 5.

## 1.0.4

- Upkeep: nothing a game needs to change.

## 1.0.3

- Works with lighting 5 to 6.

## 1.0.2

- Drift sparks are a spray of short, falling streaks with a glow at each rear tyre, so a drift reads as sparks in stills and small clips; drawn in one batch.

## 1.0.0

- The first version: a kart race with the phone as the steering wheel, five rivals at three levels, drifting for boosts, and keys, a gamepad, the mouse or a finger standing in.
