# Motion starter: sword fight

A whole sword fight played with the body. The phone is the sword, the camera sees the player step in, out and aside, and a friend joins from a room link. Without a phone or a camera, the mouse or a finger holds the sword and the keys or a stick do the footwork, so everyone can play.

```
npx @zaisma/cli pieces add @zaisma/sword-fight
```

It's a template: its files are copied into your game once and are then your game's own to change.

## What's in it

- **A courtyard** where players walk between fights, seen from behind, and pick one by standing in a ring. Online, everyone in the courtyard walks in the same one.
- **The ladder:** five rivals, one after another, each teaching one thing: the Recruit, the Fencer who steps out of reach, the Brute whose heavy cuts go through a guard, the Counter who punishes a missed swing, and the Champion.
- **Duels:** two players who stand in the duel ring are paired by the game server into a fight room of their own.
- **A friend's fight:** a private room, with a link to share.
- **The fight:** best of three rounds, with a health bar each. Blades are solid: a cut that meets the other blade presses on it, slides along it when it meets it at a slant, and goes free when the other moves away, so nothing goes through a guard. A blade's strength is the arm behind it: a guard held still is braced, pressed blades push until the weaker is beaten aside, and a committed cut beats aside a blade waved from the wrist. A cut takes health by the arm behind it (a full swing about an eighth), and only when its edge leads: a flick from the wrist or a slap with the flat takes nothing. A held guard blocks a cut, lets a little through and gives ground; with your back to the edge, a full cut breaks it. Put the guard there at the last moment for a perfect parry, which leaves the cutter staggered and knocks a big cut's sword out of its hand. Hold the heavy button for a cut that breaks a guard. There's no stamina: the player's own arm tires.
- **Tracking:** the phone sets the sword, and the camera the body. The camera follows the phone too (`zaismaMotion.setUp({ controls: ["tracked_tool"] })`), so the grip is where the phone is held: out at arm's length, tucked in or across the body. The arms are steadied (still while the phone is, at once when it turns) and solved from the sword, so they bend only as arms do and never pass through the chest; footwork reads the head and shoulders, scaled by the shoulders' width, so it holds up near the screen. Both fighters' steps gather speed and slow with the body's weight.
- **The night, heard:** rain on the stones and the temple's roof with a storm far off, wet steps, blades that tear the air by how fast they go, clash by how hard they meet, slide along each other and cut, and the temple's drum and bell round the fight.
- **A live camera** close over the shoulder, which swings with the cuts, pushes in on a wind-up and punches in on a hit.

## Where the Motion parts live

The starter ties together every part of Motion. Each is a piece of its own, which you can also use without this starter:

| Part | Piece |
| --- | --- |
| The phone held as a sword or a remote | [`@zaisma/input`](https://www.npmjs.com/package/@zaisma/input) |
| Camera body tracking, and the fitter that puts a player onto a character | [`@zaisma/engine`](https://www.npmjs.com/package/@zaisma/engine) |
| A moving body online, checked for what no person can do | [`@zaisma/motion-online`](https://www.npmjs.com/package/@zaisma/motion-online) |
| Every sound of the fight | [`@zaisma/sound`](https://www.npmjs.com/package/@zaisma/sound) |
| Rooms, events and the game server's core | [`@zaisma/net`](https://www.npmjs.com/package/@zaisma/net) |
| The fighters' bodies, faces, hair and clothes | [`@zaisma/body`](https://www.npmjs.com/package/@zaisma/body), [`@zaisma/wardrobe`](https://www.npmjs.com/package/@zaisma/wardrobe) |

## The files

| File | What it does |
| --- | --- |
| `main.js` | The screens: the title, the courtyard, the ladder's cards and the results. A phone's cursor steers them, as it steers Zaisma's own page; in a fight the phone is the sword. |
| `lobby.js` | The courtyard, its rings, and everyone walking in it. |
| `play.js` | A fight, drawn: each player fitted onto their fighter, the camera and the sparks. |
| `fight.js` | The rules: hits, parries, footwork and rounds. It never sees a player, only bodies and blades. |
| `rivals.js` | The five rivals: how each stands, cuts and reacts. |
| `controls.js` | Footwork and the heavy button, from the body, the keys, a gamepad or the touch screen. |
| `online.js` | What a fight and the courtyard send between rooms, and the judge that runs the rules online. |
| `achievements.js` | What the ladder's fights earn. |
| `sound.js` | What it sounds like: what plays for each cut, clash, slide and step, and how loud. |
| `sounds/` | The temple's own two sounds, its drum and its bell, as scores; the rest are the sound piece's. After a change, build it again with the sound piece's `check.mjs`. |
| `look/` | How it looks: the courtyard, the fighters, and the sparks when blades meet. Swap these to make it your own. |
| `zaisma-server/` | The game server: the word on every fight, and the courtyard's pairing. `fight.js`, `online.js` and `moving.js` there are the same files as the game's: copy them again when you change them. |

## Achievements

On Zaisma the game awards these to signed-in players. Make each on your own game with `set_achievement` (or on its Achievements page), or leave out the ones you don't want: a name your game doesn't have awards nothing. The ladder is fought alone, on the player's page, so its achievements need `page_awards_enabled`; a duel's comes from the game server.

| Name | Earned by | Awarded by |
| --- | --- | --- |
| `first_rival` | Beating a rival on the ladder. | The page |
| `perfect_parry` | A perfect parry against a rival. | The page |
| `guard_broken` | Breaking a rival's guard. | The page |
| `untouched` | Beating a rival without being hit. | The page |
| `ladder_climbed` | Beating all five rivals. | The page |
| `ladder_unbeaten` | Beating all five without losing to one. | The page |
| `first_lesson` | Losing to the first rival. | The page |
| `duelist` | Winning a duel against another player. | The game server |

## Make it yours

Start with `look/`: the arena, the fighters' clothes, hair and faces, and the clashes. `sound.js` holds the night's sound: what the yard sounds like is at its top. Then the rivals in `rivals.js`, where each is a few numbers and a lesson. The rules' numbers are at the top of `fight.js`.
