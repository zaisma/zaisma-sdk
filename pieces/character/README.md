# @zaisma/character

A third-person character that feels good to play, for three.js, alone and online: snappy movement with a forgiving jump, a camera that turns freely, locks over the shoulder and zooms into first person, abilities that are cast, cool down and hit, and online play where a player's own moves answer at once. It stands on the default body in its own look, or on a game's own character on the shared skeleton. Every part of it is optional.

```
npx @zaisma/cli pieces add @zaisma/character
```

It brings `@zaisma/net`, `@zaisma/body`, `@zaisma/input` and `@zaisma/piece`.

## The level and the character, in a file of their own

```js
// fighter.js: the game and its game server build the character from this same file.
import { defineCharacter, defineLevel } from "./pieces/@zaisma/character/define.js";

export const arena = defineLevel({
  shapes: [
    { shapeKind: "box", positionM: { x: 0, y: -0.5, z: 0 }, sizeM: { x: 60, y: 1, z: 60 } },
    { shapeKind: "box", positionM: { x: 6, y: 0.6, z: 0 }, sizeM: { x: 8, y: 0.3, z: 3 }, rotationDeg: { x: 0, y: 0, z: 10 } },
  ],
  startPositionsM: [{ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }],
});

export const fighter = defineCharacter({
  level: arena,
  abilities: [
    { name: "punch", slotNumber: 1, hit: { damagePointCount: 8, knockbackMPerSec: 3 } },
    { name: "slam", slotNumber: 2, cooldownDurationSec: 3, hit: { radiusM: 2.6, upM: 0.4, forwardM: 0, damagePointCount: 18, knockUpMPerSec: 8 } },
  ],
});
```

A level is boxes (a turned box is a ramp) and meshes of triangles, a level made in any editor. What a character walks on can be far simpler than what's drawn.

## In the game

```js
import { createInput } from "./pieces/@zaisma/input/index.js";
import { createNet } from "./pieces/@zaisma/net/index.js";
import { characterActions, characterKind, createCharacterView } from "./pieces/@zaisma/character/index.js";
import { fighter } from "./fighter.js";

const room = await Zaisma.joinRoom();
const net = createNet(room);                       // with a game server: createNet(room, { authorityKind: "server" })
const characters = net.use(characterKind(fighter));
const input = createInput({ actions: characterActions(fighter), element: renderer.domElement });
const view = createCharacterView({ definition: fighter, characters, net, scene, camera, input });

function frame(nowMs) {
  requestAnimationFrame(frame);
  input.update(nowMs);
  view.update(deltaSec, nowMs);                    // controls, the steps, hits, every character drawn, the camera
  renderer.render(scene, camera);
}
```

Alone, `createSoloCharacters(fighter)` gives the same calls with no room; pass it as both `characters` and `net`. `characters.add("dummy:1", { state: { x: 3, z: 3 } })` adds a practice dummy, and `setInput(input, { characterId })` moves one.

## How it plays

- **Movement:** full speed in a blink and a stop as quick; a little less control in the air; a jump just after running off a ledge still counts, and so does a press just before landing. Steps and kerbs up to `step_height_m` are walked up, ramps up to `maximum_slope_deg` are stood on without creeping, walls are slid along.
- **Camera:** hold the right mouse button (drag on a phone, the right stick on a pad) to turn it; the wheel zooms; it comes in front of a wall rather than through it. The shoulder lock (left Shift) puts it over the shoulder, the mouse turning it with no button and the character facing where it looks. Zoomed all the way in, it's the character's own eyes.
- **Abilities:** each in a slot (left click, then E, R, F, Q, G), with a windup, a hit window and a recovery, then a cooldown. A hit takes health, knocks back and up and stuns a moment; at 0 health a character stands still until the game gives it health again.
- **Online:** a player's own character moves at once from their controls. With a game server, the server is the word and judges every hit by what its attacker saw; with no server code, the game of the one who was hit judges it, by what it sees. The attacker's game feels the hit at once (`hitLanded`) either way.

## Changing it

Everything is a setting or a hook, turned while playing:

```js
fighter.settings.set({ jumpHeightM: 4, maximumJumpCount: 2 });       // for every character (set it on the game server too)
characters.set(characters.ownCharacterId, { walkSpeedPct: 150 });     // for one, shared with everyone: a haste
fighter.hooks.on("beforeHit", (hit, { attackerId, targetId }) => (sameTeam(attackerId, targetId) ? null : hit));
view.camera.settings.set({ cameraDistanceM: 10 });
view.settings.set({ shoulderLockMode: "always" });                    // a shooter
```

A game's own fields (`stateFields`, `inputFields`) and moves (`afterStep`) join the character's own, shared and stepped the same way. Its own look: `makeModel(characterId, look)` answers `bindCharacter(model)` from `@zaisma/body`, and the character keeps every animation and all the movement. `dressCharacter(characters, id, { skinColor, hairColor, eyeColorNumber, eyesNumber, mouthNumber })` changes the default body's look.

## On the game server

```js
// zaisma-server/index.js
import { defineNetServer } from "./pieces/@zaisma/net/server.js";
import { characterKind } from "./pieces/@zaisma/character/server.js";
import { fighter } from "./fighter.js";

const fighters = characterKind(fighter);
export default defineNetServer({ kinds: [fighters], ticksPerSec: 30, onTick: (state, tickDurationSec, room) => fighters.judgeHits(state, room, tickDurationSec) });
```

The same on Zaisma's rooms, in `npx @zaisma/cli play-locally` and on your own server.

## For another engine

`MOVEMENT.md` writes down the step and the camera exactly. `index.d.ts` is the reference. How pieces work: [docs/PIECES.md](https://github.com/zaisma/zaisma-sdk/blob/main/docs/PIECES.md). MIT licensed.
