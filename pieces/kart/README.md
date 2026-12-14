# Motion starter: steering wheel

The Zaisma Grand Prix: a kart race with the phone held sideways in both hands as the steering wheel. Turn it like a wheel and the kart steers as far as it's turned, whichever end is on the left. Gas is under one thumb, Drift and Brake under the other. Three laps of a seaside circuit against five rivals. Without a phone, the keys, a gamepad, the mouse or a finger drive.

```
npx @zaisma/cli pieces add @zaisma/kart
```

It's a template: its files are copied into your game once and are then your game's own to change.

## What's in it

- **The phone is the wheel:** how far its long side tilts from level is how far the wheel is turned, read from the phone's own turn and never from which way it faces, so it holds however the player stands or sits. A small dead zone keeps it straight in steady hands, and a gentle curve makes small turns fine and big ones full. Zaisma's own window joins the phone (`zaismaMotion.setUp({ controls: ["phone_remote"] })`), and the phone's screen shows three buttons: Gas, Drift and Brake. It buzzes at the lights, at go, into a drift, off a boost, on every bump and at the line.
- **Karts that drift:** grip, weight that carries into a slide, and a top speed that eases off when the kart turns hard. Hold Drift into a corner with the wheel turned and the kart slides into it, steered tighter or wider with the wheel. Held long enough the sparks off its back tyres go blue, longer still orange, and letting go fires a boost.
- **A race:** six karts on a grid, three red lights and go, with a flying start for gas pressed as the last light comes on and a stall for pressing it too early. Three laps, places counted every moment, lap times, a final lap, and the standings at the line. Karts bump and trade speed, glance off the barrier and slow on the grass.
- **Five rivals at three levels,** Easy, Club and Pro, each with a line of its own across the road and a pace of its own. They look down the road, lift for the corners they see coming, and drift through the tight ones. A rival far behind tries a little harder.
- **A seaside circuit on a sunny afternoon:** about 880 metres of tarmac with a hairpin, an S and long sweepers, red and white kerbs through every corner, a barrier both sides, a start gantry with its lights and the race's name, a grandstand full of colour down the main straight, palms, a beach, a lighthouse and boats on the sea, lit by `@zaisma/lighting`.
- **Made to feel good:** a camera low behind the kart that swings toward a drift's slide and widens with speed; karts that lean out of turns and lift their nose on a boost, with front wheels that steer, a steering wheel that turns and drivers whose hands stay on it; a blue flame for a boost; the engine singing up through its speed and working with the gas, the tyres skidding, the shore's waves and gulls; a map of the circuit with every kart on it.
- **Built on pieces:** the drivers from `@zaisma/body` in `@zaisma/wardrobe` clothes, sound from `@zaisma/sound`'s starter library, the keys, gamepad, mouse and touch from `@zaisma/input`, the menu and its settings from `@zaisma/game-menu`, the bursts and puffs from `@zaisma/effects`. On a computer: the arrows or WASD drive, Space drifts, or the mouse steers (left button drifts, right brakes) with the gas held for it. On a phone: a stick under the left thumb steers, Drift and Brake are on the right, and the gas is held for you.

## The files

| File | What it does |
| --- | --- |
| `main.js` | The screens: the title, the levels, the phone joining, the race's numbers on screen, its calls and buzzes, and the standings. |
| `race.js` | The race: the grid, the lights, the laps, the places and the finish. It steps every kart at one fixed rate, so it races the same on any screen. |
| `kart.js` | A kart: speed, steering, grip, the drift and its boosts, the grass, the barrier and bumping. The player's kart and the rivals' are the same. |
| `rivals.js` | How a rival drives, and the three levels. |
| `track.js` | The circuit as numbers: its line, how wide the road is, and where any place is on it. Change the line's points for a new circuit. |
| `hands.js` | Who drives: the phone as the wheel, and the keys, gamepad, mouse and touch, each answering the same controls. |
| `play.js` | The race drawn: the karts between their steps, wheels, drivers' hands, sparks and flames, and the camera. |
| `look/track.js` | The circuit's look: road, kerbs, barrier, gantry, grandstand, palms, beach and sea, and the afternoon's light. |
| `look/karts.js` | The karts and the drivers: who races, their colours and numbers, and how a kart is built. |
| `sound.js` | The engines, tyres, wind, shore and the race's calls. |

## Making it yours

- **A new circuit:** `track.js` holds the points the road runs through; the road, kerbs, barrier, map and rivals' lines all follow from them. Keep corners wider than about 15 metres.
- **The feel:** `KART` in `kart.js` holds every number of the handling, and `RIVAL_LEVELS` in `rivals.js` how fast each level drives.
- **The wheel:** how far it turns for full lock and its dead zone are at the top of `hands.js`.
