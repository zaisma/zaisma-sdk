# Motion starter: aiming

Zaisma Marsh Hunt: point your phone at the screen to aim, and shoot the ducks, teal and geese rising from the reeds of a misty marsh at dawn. Lead the far ones, reload with a pump, spare the herons and chase the golden duck. Five waves, streaks and doubles, and up to four hunters with a phone each. Without a phone, the mouse, a finger or a gamepad aim.

```
npx @zaisma/cli pieces add @zaisma/bird-hunt
```

It's a template: its files are copied into your game once and are then your game's own to change.

## What's in it

- **The phone aims:** each hunter's phone points their own crosshair, in their colour, where it points on the screen, steadied against a hand's tremble but quick when it moves. Re-centre on the phone sets its middle. Zaisma's own window joins the phones (`zaismaMotion.setUp({ controls: ["phone_remote"] })`), each phone shows Fire under the thumb and Reload beside it, and Zaisma's own pointer is put away while the game draws the crosshairs. The phone kicks on every shot, buzzes on a hit, and buzzes hard for a heron.
- **A shot that travels:** the shot takes time to get there, so a fast bird far off needs leading, and its spread forgives a near miss. Three shells, a pump to reload, and an empty gun that reloads itself on the next pull.
- **Birds that fly their own way:** mallards burst up out of the reed beds, teal dart and jink, geese cross high in a V, and herons flap slowly past, worth points off if they're shot. From the third wave a golden duck flies fast and weaving, worth five mallards. Hit, a bird tumbles in a burst of feathers and a brief red puff, splashes down and floats a moment.
- **A hunt:** five waves of half a minute each, faster as the morning goes on, a tally after each, four hits in a row raising the multiplier up to four times, a bonus for two birds with one shot, and the scores at the end: birds by kind, aim and best streak for each hunter.
- **A marsh at dawn:** still water to a far treeline, reed beds and cattails swaying in the morning air, decoys bobbing in front of the blind, lily pads, an old boathouse on stilts, a dead tree and a line of posts, under a sky that turns from pink mist to golden morning over the waves, lit by `@zaisma/lighting`.
- **Made to feel good:** a pump shotgun for a hunter alone that follows the crosshair, kicks and flashes and racks on a reload; the view kicks with each shot; points rise off every hit; the marsh's frogs and morning birds, the blast rolling off over the water, quacks, honks, a heron's croak, wings bursting from the reeds and the golden duck's chime.
- **Built on pieces:** sound from `@zaisma/sound` (its starter library and the game's own sounds in `sounds/`), the mouse, gamepad and touch from `@zaisma/input`, the menu and its settings from `@zaisma/game-menu`, the feathers, splashes and fireworks from `@zaisma/effects`. On a computer the mouse aims, a click shoots and R or a right-click reloads; on a phone a tap shoots where it lands; on a gamepad a stick moves the crosshair and the right trigger shoots.

## The files

| File | What it does |
| --- | --- |
| `main.js` | The screens: the title, the phones joining, the crosshairs, scores and shells, the hunt's calls and buzzes, and the final scores. |
| `hunt.js` | The hunt: the waves, each kind of bird and how it flies, the shots, hits, streaks and scores. It steps at one fixed rate, so it plays the same on any screen. |
| `hands.js` | Who aims: a phone for each hunter, and the mouse, touch and gamepad, each answering where the crosshair is and what was pressed. |
| `play.js` | The hunt drawn: each bird between its steps, flying, falling and floating, the feathers and splashes, the gun and the view's kick. |
| `look/marsh.js` | The marsh's look: water, reeds, trees, the blind, decoys and the dawn's light through the waves. |
| `look/birds.js` | How each kind of bird is built and coloured, and the hunters' colours. |
| `look/gun.js` | The shotgun a hunter alone holds. |
| `sound.js` | The marsh, the gun, the birds and the hunt's calls. |
| `sounds/` | The game's own sounds, made by `@zaisma/sound`: the shotgun's shot, pump and shells (recordings from Freesound, public domain, each with its licence in `sounds/recordings/`), an empty click, quacks, honks, a heron, wings and a chime. Change a sound's file, then `node pieces/@zaisma/sound/check.mjs sounds --build`. |

## Making it yours

- **The birds:** `BIRD_KINDS` in `hunt.js` holds each kind's points, speed, size and how it weaves and darts; add a kind there and its look in `look/birds.js`.
- **The waves:** `planWave` in `hunt.js` decides which birds come when and from where; `HUNT` holds the wave's length, the shells, the reload, the shot's speed and spread, and how big birds are drawn.
- **Something other than birds:** clay targets, balloons or ghosts fly the same way: change the looks and the sounds, and keep the hunt.
