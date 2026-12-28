<!-- Made by scripts/build-skill.mjs: never edit it by hand. -->

# Pieces

A piece is a shared building block a game is made from or with: a body that already walks, input for every device, save and load, a sky, online play, a pack of footsteps, a skill for the AI that builds the game. A game adds the pieces it wants and spends its effort on what makes it its own. Every piece is optional, and no game is locked into any of them.

Pieces are open. Anyone publishes one, for any engine or kind of game. Zaisma's own are added, updated and checked exactly as a stranger's are: nothing in the command knows any piece, standard or publisher by name. Zaisma's standards are MIT licensed: the frame every piece stands on ([`@zaisma/piece`](https://github.com/zaisma/zaisma-sdk/blob/main/pieces/piece)), the shared skeleton ([`@zaisma/skeleton`](https://github.com/zaisma/zaisma-sdk/blob/main/pieces/skeleton)) and the character standard parts are made to (the body's `standard.js` and `standard.json`). Zaisma's other pieces are PolyForm Shield 1.0.0 licensed: any game may use them, sold or free, on Zaisma, on its own server or anywhere else, and their source comes with them in every copy; only a product that competes with them, or with what Zaisma makes with them, is ruled out. Versions published before the switch stay MIT ([Zaisma's pieces](#zaismas-pieces) says which).

This page is the frame every piece stands on: what a piece states about itself, how it's added to a game, how its versions move, how its settings and hooks are opened, and how one is published to [Zaisma's marketplace](#the-marketplace), where developers share and rate them.

## The kinds

A kind is how a piece arrives and what it may hold, never only a label.

| Kind | What it is | How it arrives |
| --- | --- | --- |
| `foundation` | A standard everything else fits: a skeleton, a body, input, save and load, lighting, a networking core. | Added to a game, and moved by version. |
| `extension` | Plugs into one foundation: a kind of sync, a camera style, a way to move, an ability. | Added to a game, and moved by version. |
| `game_system` | A genre's part: a round timer, a combo counter, an inventory. | Added to a game, and moved by version. |
| `template` | A genre's systems wired together, with no style of their own. | Copied into a game once, and then the game's own. |
| `pack` | Images, models and sounds, as a folder in its maker's own structure. | Added to a game, and moved by version. |
| `preset` | Values for another piece or a tool: a way to move, a look, a mix. | Added to a game, and moved by version. |
| `skill` | Instructions for a developer's AI. Always under an open licence, text all through, and read in full before anyone gets it. | Fetched for the AI (`pieces get`); a game never holds one. |
| `tool` | Something a developer runs on their own computer. Open or closed source, as its maker chooses. | Fetched to the developer's computer (`pieces get`); a game never holds one. |

The first four are the layers a game's own code is built from: each is built on a standard, and all but a template open settings and hooks. What people call a module is an extension or a game system.

## Standards

Every foundation, extension, game system and template names the **standard** it's built on, so pieces made to fit one set of foundations are never mistaken for pieces made to fit another. A pack, preset, skill or tool names one when it's made for one (a model pack rigged to a skeleton), and gives `null` when it fits anywhere. A standard is whatever its keeper says it is: a set of foundations for three.js, a base for Godot, a skeleton alone.

A standard's name is a name on npm, like `@studio/standard`. Two makers' standards can never share a name, and whoever holds the name on npm keeps the standard. A piece built on someone else's standard names it the same way; a small standard can be one piece, named after itself. Zaisma's are in [Zaisma's pieces](#zaismas-pieces): one standard among any that people publish.

Adding a piece built on a standard the game didn't have says so, plainly. Nothing stops it: a game chooses its pieces.

### Shapes a standard shares

Pieces that work together agree on a few shapes, kept in their standard as descriptions, never as code a piece must load: each piece declares its own copy in its `index.d.ts`, so a piece reads another's without needing it. A shape joins a standard only once two real pieces use it. `@zaisma/standard`'s:

- **A surface:** what a thing is made of, as a lowercase word every hit, footstep and mark names. The base kinds are `stone`, `concrete`, `metal`, `wood`, `dirt`, `gravel`, `sand`, `grass`, `mud`, `water`, `snow`, `ice`, `glass`, `carpet` and `flesh`: parts gives every shape one, physics answers it in every hit, effects and sound play by it (sound's own materials and a game's own surface names map onto them).
- **A seat:** `{ positionM, facingYawDeg, widthM }`: the point on the seat's top where a sitter rests, the way they face (0 looks along +z), and the room along it, so a bench seats several (0 for one). Parts answers a place's seats, the character sits in any it's given, and a physics body carries its own.
- **An action:** its name in camelCase, the same in every game that has it (`jump`, `interact`, `sprint`), a word or two for players, and its keys as `KeyboardEvent.code` names them (`Space`, `KeyE`). Input holds the game's actions; prompts, the corner controls and the game menu's Controls show the key the player has now from it, so a player who moves `jump` to F has it on F everywhere.
- **What a menu holds:** a page a piece or the game hands it (`{ name, title, render }`), a player's setting it keeps for every game (look speed, volumes), and a shared value every piece that cares follows: graphics quality (`automatic`, `low`, `medium`, `high`), which lighting and effects take from the game menu in one line each.
- **A line of words:** its own English text, with the values that go in it named in braces (`"Buy for {price}"`), or `{ text, values }` where one piece or a server hands it to another. The page has one language, which `@zaisma/language` says; a piece opens its own words with `openWords` of `@zaisma/piece` and says a game's titles through it, so everything on the page changes language at once. With no language piece, everything is as written.

## Adding pieces to a game

```
npx @zaisma/cli pieces add @studio/dash-move          # by its name, the newest version
npx @zaisma/cli pieces add @studio/dash-move@^1.2     # or the newest within a range
npx @zaisma/cli pieces add ./my-piece                 # a piece's folder
npx @zaisma/cli pieces add ./my-piece-1.0.0.tgz       # or the .tgz that npm pack makes of it
npx @zaisma/cli pieces add @studio/dash-move --dry-run  # what it would bring, changing nothing
npx @zaisma/cli pieces                                # what the game has
```

Run them in the game's folder (the one with its `index.html`, or its source for a game that's built), or give `--folder`. Each takes `--json`.

**Before writing a system a piece could cover,** once a game is built with pieces: search the marketplace for one (`zaisma pieces search`, or `search_pieces` through the MCP), anyone's, and read its listing before choosing.

**Where a name is looked up.** With `ZAISMA_KEY` set, on [Zaisma's marketplace](#the-marketplace) first, then on npm; with no key, on npm alone. The game's record keeps where each piece came from (`source_kind`), and a later `pieces update` asks the same place. A skill or a tool is never added to a game: `pieces get` fetches it.

A piece's files go in `pieces/<name>/` with its `piece.json`, its game server files (when it has any) in `zaisma-server/pieces/<name>/`, where a game server on Zaisma can import them and players are never served them, and the game's record of its pieces in `pieces/pieces.json`. Commit all three.

**One copy for both sides.** A file the game and its game server both run (listed in `file_paths` and in `server_file_paths`) has one copy, the game's in `pieces/<name>/`: a game's own change to a piece goes there. The game server's copy in `zaisma-server/pieces/<name>/` is laid from it: every upload sends it laid that way by itself, and `pieces sync` lays it in the folder too, for `play-locally` and a game's own tools. A change made in the game server's copy on its own is never written over: `pieces sync` refuses it (`piece_server_copy_edited`), the upload sends it as it is and says so, and `--from-game` lays the game's copy over it. The record keeps each file's hash as it was added (`added_files`, each `{ file_path, sha256 }`) to tell which side changed; one written before that tells it from the whole set's.

**What adding does, always:**

- **What a piece needs is stated, and comes with it.** Every piece states what it needs and which versions it accepts; adding brings what's missing, and says what it brought.
- **Never a second copy.** A piece the game already has, at a version the new piece accepts, is left exactly as it is.
- **Never moved by itself.** A piece changes version only when you run `pieces update` for it.
- **A clash stops everything, plainly.** When the game has a version the new piece doesn't accept, nothing is added, and the error (`piece_version_clash`) says both versions and the two ways out: move the one in the game, or use a version of the new piece that accepts it. Two pieces being added that need versions of the same thing with no overlap stop the same way.
- **A library isn't doubled either.** A piece may need a library that isn't a piece (three.js). A game that has it in its own `package.json` uses its own; one outside the accepted range is a clash like any other. A game without it gets the library's browser files in `pieces/<library>/`, and the command prints the import map its page needs. Where a piece imports one of the library's own sub-entries (`three/webgpu`, `three/addons/…`), those files come too, with the files they reach, and the import map names each; a library already in `pieces/` is brought again whole at the same version when a new piece needs more of it.
- **An engine is stated, never brought.** A piece for an engine that isn't a library on npm (Godot) says which versions it needs; the command says so and leaves the engine to the game.
- **A piece's code is never run.** Adding copies the files a piece lists and nothing else: no install scripts, no links, no path outside the game's folder. A piece from npm is checked against npm's own hash of it first, and one from Zaisma's marketplace file by file against the hashes its version lists.

**Using one:** import it from where it was added, as the command prints:

```js
import { createDash } from "./pieces/@studio/dash-move/index.js";
```

Each piece's `index.d.ts` is its reference, with every call, setting, hook and error explained, and its `README.md` shows it in use. An AI reads those two and never needs the piece's insides. `zaisma pieces --json` answers every piece's settings and hooks too.

**A page with no bundler** needs an import map before its scripts when a piece brought a library, so the pieces find it. `zaisma pieces` prints it:

```html
<script type="importmap">{"imports":{"three":"./pieces/three/build/three.module.js"}}</script>
```

A piece that imports a library's sub-entries adds a line for each (`"three/webgpu": "./pieces/three/build/three.webgpu.js"`), so the map is printed again whenever adding or updating a piece changes it: paste the new one over the old.

**A game with a bundler** (Vite, esbuild, webpack): many pieces load files that sit beside their code (pictures, models, sounds, WebAssembly), found from the piece's own address (`import.meta.url`). Serve `pieces/` as plain files the bundler leaves as they are (with Vite, in `public/`, imported by its address), so every piece finds its files in a build as it does in development.

**Uploading:** `zaisma check` and `zaisma upload` leave every `.d.ts` out of what they check and send, since type files never run. Uploading through the MCP's `upload_files`, leave them out the same way.

## Pieces that work together

A piece needs only what it can't run without. Parts needs no physics and no character, and isn't blank without them: alone, its doors swing and its lifts move on its own clock. With physics in the game too, they're bodies every player sees the same. A piece says what it works with in its `piece.json` (`works_with`), and **the game connects two in one line it can see**, in `pieces/connections.js`:

```js
export function connectPieces(made) {
  const piece = (name) => made?.[name] ?? missingPiece(name);
  piece("parts").connectPhysics(piece("physics")); // @zaisma/parts works with @zaisma/physics: real collisions, and every player sees the same
  piece("lighting").connectGameMenu(piece("gameMenu")); // @zaisma/lighting works with @zaisma/game-menu: follows the player's graphics quality
}
```

The game calls it once, after making the pieces its lines name, with each piece's object by the name in its lines (a piece's name's last part in camelCase, with its scope when two pieces share one):

```js
import { connectPieces } from "./pieces/connections.js";
connectPieces({ parts, physics, lighting, gameMenu: menu });
```

- **Adding writes the line.** `pieces add` connects the piece it adds with every piece the game has that it works with, or that works with it, at a version in range, and says so ("@zaisma/parts works with @zaisma/physics: connected"). One that isn't in the game yet is named with what it would bring; one at a version outside the range, with the move that connects it.
- **Deleting the line disconnects them,** and nothing writes it back by itself: `pieces connect <name> <other_name>` writes it again, and connects two after `pieces update` brings one into range (updating writes no line, and says which connections the new version allows).
- **Removing a piece** takes its lines with it.
- **Pieces never find each other on their own,** so an AI reading the game sees every connection in one file. The command keeps the file: one changed in any other way than deleting a line is refused (`connections_file_changed`), so the game's own code goes in a file of its own.
- **Some connect another way** (`connect_method_name` `null`): one is given to the other when it's made (effects draws with lighting's renderer, so it's given lighting in `createEffects`), or a level or world file names it (a place in a physics world). `pieces add` says so, and the piece's README shows the line.
- **No piece sits between two others** for the glue: the piece that knows both sides holds it (parts makes physics' bodies from a place). A piece of its own comes only when the glue is real work neither side should carry.

`zaisma pieces` lists every connection with where it stands (`connections`, each `connection_status`: `connected`, `not_connected`, `not_in_game`, `version_outside_range`, `connected_another_way`, or `not_stated` for a line neither piece states any more).

## Collections

A collection is a named set of pieces that work together, kept on the marketplace by its maker: each member with the versions known to work with the others, and one line on when to use it and when to skip it. It holds no files and has no versions: its maker changes it in place, and the next AI to read it sees the change. Anyone publishes one under a scope they hold, credited to them as a piece is, and its page shows the games built with it. A collection is for a set no single piece already ties together: a piece that brings what it works with needs none.

```
npx @zaisma/cli pieces collections                                        # find collections
npx @zaisma/cli pieces collection @studio/racing-basics                   # each member, when to use it, and which the game has
npx @zaisma/cli pieces add --collection @studio/racing-basics car-physics drift-camera   # the members the game needs
npx @zaisma/cli pieces add --collection @studio/racing-basics --all       # every member a game holds
```

- **Adding names the members.** Nothing adds a whole collection blindly: read each member's line against the game, and name the ones it needs, by full name or its name's last part. `--all` is for a game that truly needs every one.
- **Each comes at the collection's range,** the newest version in it that passed, and adding works as it always does: needs brought once, a clash stopping everything, connections written.
- **The game's record notes it** (`collection_names` in `pieces/pieces.json`), so the collection's page counts the game once a version of it is checked, and `zaisma pieces` says what it was built with.
- **A skill or a tool in a collection** is fetched with `pieces get`, never added.
- **Publishing one:** `publish_collection` through the MCP ([`docs/DEVELOPER-API.md`](DEVELOPER-API.md#collections)): a title, a summary, its visibility, and each member as `{ piece_name, version_range, when_to_use }`. Zaisma checks that each member can be fetched with a version in its range, and that the members' newest versions in range accept each other (`collection_versions_clash`). A new one is private until you list it.
- **Falling behind:** when a member's piece has a newer major version the collection's range leaves out, the collection says so on its page and in `pieces collection` ("2.0 is out; this collection hasn't moved to it yet"), and its maker gets one inbox notice, so new games don't quietly start a major version behind.
- **Reporting one:** anyone but its maker reports a collection from its page or with `report_collection`, as a piece is reported; a child-safety report, or three developers' reports, hide it until a person at Zaisma looks, and a collection Zaisma takes down shows its maker why.

## Moving a version

```
npx @zaisma/cli pieces newer                              # what has a newer version where it came from, what holds it back, and what changed
npx @zaisma/cli pieces update @studio/dash-move           # move one to the newest
npx @zaisma/cli pieces update @studio/dash-move --version "^1.4"
npx @zaisma/cli pieces update @studio/dash-move --from ./dash-move-1.5.0.tgz   # one that came from a folder or a .tgz
npx @zaisma/cli pieces update @studio/dash-move --from @studio/dash-move       # the same version, now from where it's published
npx @zaisma/cli pieces diff @studio/dash-move             # what the game changed in its copy, line by line
npx @zaisma/cli pieces sync                               # the game server's copies laid from the game's, the one copy
npx @zaisma/cli pieces remove @studio/dash-move
```

- **Zaisma says when a newer version is out.** Publishing a game lists each piece it carries that has a newer version on the marketplace (`newer_pieces`, and a line from `zaisma upload` and `zaisma publish`). A major or important version also sends an inbox notice ([The marketplace](#the-marketplace)). Nothing moves by itself.
- **`pieces newer` looks where each piece came from:** Zaisma's marketplace for one added from there (it needs `ZAISMA_KEY`), npm for one from npm, and each line says which. One added from a folder or a `.tgz` has nowhere to be looked up, and is named as such.
- **A piece added from a folder gets updates once it's moved to where it's published.** `pieces update <name> --from <name>`, at the version the game has, looks the name up on the marketplace (then npm) and checks that its files there are exactly the game's copy. If they are, the record says it comes from there now, and what it brought from a folder (the pieces and libraries it needs, and theirs) moves with it, each checked the same way; one that isn't published at that version, or whose files differ, stays and is named with why. Nothing is written but the record. A piece whose published files differ from the game's copy is refused (`piece_files_differ`); `--discard-edits` takes the published files instead. From then on, `pieces newer` and `pieces update` ask there.
- **What changed comes with the version.** A piece that lists a `CHANGELOG.md`, with a `## <version>` heading over each version's changes, has those sections read to the game: `pieces newer` shows the ones between the game's version and the newest it can take, and `pieces update` the ones it just moved across (`changelog_sections`, each `{ piece_version, changes_markdown }`, newest first). On its listing, each of the newest ten versions shows its section, as plain words. A piece without one says nothing.
- **A big update says what's new.** Each big update the game moves across (a new first or second number, or one its maker marked big) comes with its release notes' title and its page ([Release notes](#release-notes)): `big_updates`, each `{ piece_version, title, version_url }`, newest first, from `pieces newer` and `pieces update`, and in `newer_pieces` when a game's version is published. Show the developer the page before moving.
- **A game's own edits are never lost by surprise.** `zaisma pieces` marks a piece whose files were changed by hand, and `pieces update` and `pieces remove` refuse a piece whose files were changed by hand (`piece_edited`). `pieces diff <name>` shows those changes against the files that were added, as `changed_files`, each `{ file_path, change_kind, diff_text }` with `change_kind` `changed` or `removed`: what to carry over by hand before `--discard-edits`. A piece that came from a folder or a `.tgz` needs `--from` to read its version again.
- **A version moves when the game chooses,** one piece at a time: `pieces update` moves the piece named and nothing else. What its new version needs and the game lacks is brought; a piece the game has that it no longer accepts is a clash, with the ways out.
- **Only when everything else accepts it.** If another piece in the game needs a range the new version is outside, nothing moves, and the error names that piece. `pieces newer` shows this before you try: the newest version, the newest the rest of the game accepts, and which pieces hold it back.
- **Removing** takes one piece out, unless another needs it (`piece_still_needed`). What it needed stays: the answer names what no piece needs any more, for you to remove or keep.
- **A template is the game's own** once copied: it has no version to move and nothing to remove, and it no longer holds the versions of the pieces it brought.

## Settings and hooks

**A piece is never edited by a game.** Everything a game would change is a setting or a hook, so the piece can move to a newer version and keep the game's changes. A super jump is a setting turned up while playing. If a game would have to copy a piece to change it, the piece is missing a hook: tell its maker.

Every piece states its settings and hooks in its `piece.json`, so they're read without opening its code:

- A **setting** is a number or an integer with its range, `true` or `false`, one of a few choices, text, or a colour, with a default. Every setting can be changed while playing.
- A **hook** is a point where the piece calls the game's code. An `event` tells the game something happened. A `decision` asks the game before something happens, and what the game answers is what happens.

Pieces written in JavaScript open them the same way, through [`@zaisma/piece`](https://github.com/zaisma/zaisma-sdk/blob/main/pieces/piece): a create call takes `{ settings, hooks }` beside its own arguments and gives back an object with `settings` and `hooks` on it.

```js
const dash = createDash({ settings: { dashSpeedMPerSec: 18 }, hooks: { dashed: () => playWhoosh() } });

dash.settings.set({ dashCooldownSec: 0.2 });                  // while playing
dash.settings.get("dashCooldownSec");                         // 0.2
dash.settings.list();                                         // every setting: what it takes, its default, what it is now
dash.hooks.on("beforeDash", (dashDistanceM) => (isSlowed ? dashDistanceM / 2 : dashDistanceM));
```

In code a name is in the language's own style (`dash_speed_m_per_sec` is `dashSpeedMPerSec` in JavaScript). A setting or hook the piece doesn't have is refused, with the ones it does have in the error's `fix`; so is a value outside what a setting takes.

**What a piece keeps.** A piece that has something of the player's to bring back next time (the controls they rebound, how fast they like the view to turn) says so with `kept`, which `@zaisma/piece`'s `openKept` opens from the settings that are the player's own choices and any state of its own. Any save keeps it beside the game's progress and gives it back when the game opens: the game names the piece and handles nothing else.

```js
const save = await openSave({ saveFormatVersionNumber: 1, defaults: { level: 1 }, keptPieces: [input] });
```

A kept setting is kept only once it differs from what the game made the piece with, so a game that changes its own default later still reaches every player who never changed it. What a piece keeps carries its own format number: a record from a newer version of the piece is kept as it is, never read and never lost, and so is one of a piece the game no longer keeps.

## Zaisma's pieces

| Piece | Kind and standard | Gives | Needs |
| --- | --- | --- | --- |
| `@zaisma/piece` | `foundation`, its own small standard `@zaisma/piece` | How a JavaScript piece opens its settings and hooks, and what it keeps between plays, the same in every piece, in a browser and on a game server. A game never adds it by name: it comes with any piece that needs it. | nothing |
| [`@zaisma/net`](https://www.npmjs.com/package/@zaisma/net) | `foundation`, on `@zaisma/standard` | The online core: one room carries every kind of sync a game uses, characters, objects, events, turns and worlds of bodies many players act on at once. A piece says what it shares (a character's fields and how it moves a step, a world's things and how they step together), never how; the same game runs on Zaisma's relay, with a game server in Zaisma's rooms, and on that game server on your own machine, changing one word. A player's own moves answer at once and whoever is in charge has the last word, eased in; two players pushing one body meet in the same place on every screen; everyone else's characters are drawn smoothly a moment behind; hits can be judged by what the attacker saw. Characters of up to 256 fields in groups, fields kept to their own player, step events (a shot, a hit) the server reads with what the player saw, and inputs held while they pause. It says nothing while nothing changes, says again what a bad connection lost, rides a stall without widening its delay, and carries on through a drop, a restart or a host that leaves. | `@zaisma/piece` |
| [`@zaisma/physics`](https://www.npmjs.com/package/@zaisma/physics) | `foundation`, on `@zaisma/standard` | Physics that works as it's added, alone and online, for every kind of game, on the Rapier engine it ships with: one world of bodies (up to 2,000 that move or are moved, and a level of up to 20,000 fixed pieces that cost nothing at rest; a lift or a platform moves by a timetable every side works out alike, carrying what stands on it), ground for a big outdoor map read from a data file and laid only where things are, a shooter's level held once for every room with triangle groups that switch and named surfaces in every hit, joints with motors and break forces, wheeled vehicles with seats, zones that tell who's inside and may pull, push or slow it, body kinds with rules and fields of their own (a boat, an aircraft, a hover), collision layers and queries (every hit along a ray, many rays at once, box casts), and up to 250 characters that walk by the piece's rules or the game's own (`defineCharacterKind`), each a size of its own (a crouch, a giant, a small creature) and free while it stands still. Online it's a world on the online core, with nothing for the game to write: a player's own move answers at once and settles to the room's word, everything a replay needs rides along so it never drifts, and a body at rest costs nothing, in bytes or in game server time. Party characters are `@zaisma/physics-party`. | `@zaisma/net`, `@zaisma/piece` |
| [`@zaisma/physics-party`](https://www.npmjs.com/package/@zaisma/physics-party) | `extension` of physics, `@zaisma/standard` | Party characters for the physics piece: they walk with momentum, push as hard as they're strong, and grab, carry and throw, several on one heavy thing lifting what one can't (each as strong as its character, so two lift what one only tips). How the world behaves is one setting, `feel`: `realistic`, `cartoony` or `floppy`, the loose blend of physics party games. | `@zaisma/physics`, `@zaisma/piece` |
| [`@zaisma/water`](https://www.npmjs.com/package/@zaisma/water) | `extension` of physics, `@zaisma/standard` | How the physics piece's running water looks: floods, pools, basins, puddles and leaks drawn as one liquid with foam, spray, clear shallows, waves that boats and swimmers push, and an underwater. Water near the camera is made of drops worked out on each player's own graphics chip; farther off it's the same surface with no drops. It draws a land's own water the same way: lakes, the sea, what runs into craters and tunnels, and the water inside a ship's hull. Still water costs next to nothing. A browser without WebGPU gets the same water with no drops. The whole amount and where it is stay the physics', the same for every player. | `@zaisma/physics`, `@zaisma/lighting`, `@zaisma/engine`, `@zaisma/piece` |
| [`@zaisma/bots`](https://www.npmjs.com/package/@zaisma/bots) | `foundation`, `@zaisma/standard` | Bots and navigation for 3D worlds: opponents, teammates, villagers, shopkeepers, enemies and pets. Navigation is built from the level itself (floors, ramps, stairs, drops, the jumps a character can really make, ladders, doors, lifts, roads), rebuilt only where the level changes, and bakes to a file; crowds pass each other; a bot sees and hears, remembers, tells its team, and presses the same controls a player does. What a bot does is a behaviour, a file of plain data to copy and change (follow, patrol, wander, flee, fight up close and from a distance, guard, hunt, teammate, daily routine, shopkeeper, pet), with a game's own actions and conditions beside the piece's; personality and skill are settings. Bots fill a room until players come and step aside as they do, always shown as bots. 250 thinking and fighting take about 2 ms a step. It runs on a game server, in the host's game and alone; a view draws what each bot thinks; and it plays a player's own character for a bot match (`zaisma play-locally --bot-player-count`). With the physics piece or the character piece in two calls, or with neither. Ships the navcat engine (MIT). | the online core |
| [`@zaisma/bots-workbench`](https://www.npmjs.com/package/@zaisma/bots-workbench) | `tool`, `@zaisma/standard` | A page on the developer's own computer for watching bots and working on their behaviours: a town that lives by the clock and an arena that fills with opponents, what each bot thinks and the route it takes, a body to walk in with, and a meter. It watches a game's behaviour files, so a bot takes up a behaviour the moment an AI or an editor saves it. A game never holds it. | the bots, physics, three.js |
| [`@zaisma/input`](https://www.npmjs.com/package/@zaisma/input) | `foundation`, `@zaisma/standard` | Input for every device: keyboard and mouse (taken once and kept, with the game's own pointer), touch (a stick under the thumb and up to four buttons, others offered while they can be used) and gamepads with their own button pictures, read as the actions a game names, in sets of controls it switches between, each hold or toggle. Typing in a text box never moves a character, keys the browser keeps can't be bound, and a player's comfort settings follow them from game to game. Prompts as each device names its buttons, what a phone or controller can't reach, a controls screen's rebinding, and rumble. Couch play too: several players at one screen, each a seat with a device and an input of their own (the keyboard, each gamepad, each phone that joined the screen), a seat held for a device that drops. | `@zaisma/piece` |
| [`@zaisma/prompts`](https://www.npmjs.com/package/@zaisma/prompts) | `extension` of input, `@zaisma/standard` | Proximity prompts: a door, a chest or a car says what it does as the player comes near, with the key, the button or a tap the player has, pressed or held while the prompt fills. Only the nearest one the player faces shows. Any engine: the game says where the player is and where a point lands on screen. | `@zaisma/input`, `@zaisma/piece` |
| [`@zaisma/save`](https://www.npmjs.com/package/@zaisma/save) | `foundation`, `@zaisma/standard` | Save and load: a game's progress and what each of its pieces keeps of its own, written shortly after a change and at once as the game closes, older saves upgraded, and never written over when it changed elsewhere. Kept in the browser (on Zaisma it follows a signed-in player to every device) or on the game's own game server, the same on Zaisma's rooms and on your own server, with the later of two devices' progress winning. | `@zaisma/piece` |
| [`@zaisma/engine`](https://www.npmjs.com/package/@zaisma/engine) | `foundation`, `@zaisma/standard` | Zaisma's engine: one Rust core that draws a three.js scene on WebGPU and on WebGL 2, in place of a three.js renderer, the same mesh and material in one draw however many there are. Everything remembers what made it: a game states its things as makers, and in local play a changed file or changed code swaps into the running game in under a second while the game keeps its place, a change that fails keeps the last good one, one key steps back, pointing at a thing tells what made it, and pictures of a thing from every side come back for an AI to look at. `engine.measure()` says what each maker, file and piece costs. A game's rules can be a small Rust add-on the same core runs in every player's browser and in the room (`createWorld`, `joinWorld`, and `defineWorldServer` from its `server.js`), so every device takes the very same steps, with characters that walk a level and bots that find their way in it: the rules build in about half a second and swap into the running game, and what they state another way starts fresh and is said. A device downloads only its own build. | `@zaisma/piece`, the library `three` |
| [`@zaisma/lighting`](https://www.npmjs.com/package/@zaisma/lighting) | `foundation`, `@zaisma/standard` | Lighting for a three.js game from one line, with one look: light close to real, on by default. A sky worked out from the sun through the air, bounce light, sky light that knows what's overhead, soft shadows, reflections and eyes that adjust, with weather, seasons and hundreds of lamps. Every part of the light is one switch, a game's own sun, sky, air and night are dials, and it holds 60 frames a second first: a phone gets the same look a little coarser. A game with a style of its own adds a style piece on top (`@zaisma/drawn-look`, `@zaisma/ps1-look`). It draws with Zaisma's engine; 3.x, with seven looks, stays published. | `@zaisma/piece`, `@zaisma/engine`, the library `three` |
| [`@zaisma/lighting-studio`](https://www.npmjs.com/package/@zaisma/lighting-studio) | `tool`, `@zaisma/standard` | A page for tuning a game's lighting with the lighting piece: one test scene at any time of day, in any weather and season, with every part of the light a press away, a style piece on top to try, a control for every setting and a meter. The tuned settings copy out for the game's one line. | the game's own `@zaisma/lighting` and `three` |
| [`@zaisma/drawn-look`](https://www.npmjs.com/package/@zaisma/drawn-look) | `extension`, `@zaisma/standard` | A drawing's picture on top of the lighting piece: light in flat bands, dark outlines, a rim of light on edges and shadows that lean toward a colour. One line, and the light under it stays the lighting's. | `@zaisma/lighting`, `@zaisma/piece` |
| [`@zaisma/ps1-look`](https://www.npmjs.com/package/@zaisma/ps1-look) | `extension`, `@zaisma/standard` | A 1997 console's picture on top of the lighting piece: big pixels, few shades with a dot pattern over their steps, corners that wobble and textures that swim. One line, and the light under it stays the lighting's. | `@zaisma/lighting`, `@zaisma/piece` |
| [`@zaisma/effects`](https://www.npmjs.com/package/@zaisma/effects) | `foundation`, `@zaisma/standard` | Spectacle that holds a phone's frame rate, for three.js: thousands of lit particles, hits, explosions, magic, fire, smoke, trails, shockwaves, marks on surfaces, screen warps, debris that bounces and weather (rain that stays out from under roofs, snow, mist, wind that leans every particle). A particle is written once and placed by the graphics chip from the time alone, so thousands cost what dozens do, in ten draw calls at most. The look is a setting (`cartoon`, `glowing`, `faceted`, `realistic`, or a game's own) and an effect is a small file an AI writes (`EFFECT-FILES.md`); 92 come with it. Flashes light the scene through the lighting piece, the character's footfalls and landings and physics collisions bring their effects free, and online every player sees the same effect, particle for particle, from one small message, late joiners included. With the lighting piece its rain, snow and wind follow the lighting's weather, and particles stand in its fog. It draws with Zaisma's engine; a game on three.js's `WebGLRenderer` stays on 1.x, which stays published. | `@zaisma/piece`, `@zaisma/engine`, `@zaisma/net`, the library `three`; the lighting, physics, character and camera pieces are picked up when the game gives them |
| [`@zaisma/effects-workbench`](https://www.npmjs.com/package/@zaisma/effects-workbench) | `tool`, `@zaisma/standard` | A page for making and tuning effects: every effect in every look in a lit scene, a slider for every number, the weather, a time of day, a stress test and a meter (frames, live particles, draw calls). It watches a game's folder of effect files, so an effect redraws the moment an AI or an editor saves it, and saves tuned numbers back to the file. On a phone the list and the sliders are sheets over the scene. | the game's own `@zaisma/effects`, `@zaisma/lighting` and `three` |
| [`@zaisma/parts`](https://www.npmjs.com/package/@zaisma/parts) | `foundation`, `@zaisma/standard` | Places built from parts and materials, from a short file an AI writes: shapes, walls with doors and windows, stairs, roofs, roads, fences, scattered things, kits and working parts (doors that swing, slide, roll or run on a rail, lifts, conveyors, buttons, switches, sensors, droppers), joins that close the seam where two parts meet, parts on hinges, slides, spins and springs (real physics joints with the physics piece, the piece's own clock without), and wires from buttons, switches and sensors to lamps, doors and joints. Good by default in every lighting look, on a grid, with no faces fighting, thousands of parts at phone speed, and the same file gives physics its collisions. A place is a short file an AI writes (`PLACE-FILES.md`), and `check.mjs` says what it moved onto the grid and what floats, each with its fix. To fill a place so it never looks bare, model each prop for that place in Blender with a short script (true size, the game's materials and colours by name), build them with `props.mjs`, and set each down as a `prop` part: solid, light to draw, and knocked loose by the breaking piece (README, Props). A material pack gives every material a picture: scanned from real surfaces, or drawn like anime. Anything can wear, from new to abandoned, while it's played: rust, dirt, scratches, chipped paint and moss over a place, one part, a prop or a model of the game's own. | `@zaisma/piece`, the library `three`; the lighting and physics pieces are picked up when the game gives them |
| [`@zaisma/materials-realistic`](https://www.npmjs.com/package/@zaisma/materials-realistic) | `pack` for parts, `@zaisma/standard` | Realistic materials for the parts piece, from CC0 scans (Poly Haven, ambientCG): 41 woods, metals, stones, bricks, fabrics and grounds, toned as one family and calm far off. `parts.setMaterialSet(await parts.loadMaterialSet(url))` and a place written for `standard` draws from them unchanged. | `@zaisma/parts` |
| [`@zaisma/materials-painted`](https://www.npmjs.com/package/@zaisma/materials-painted) | `pack` for parts, `@zaisma/standard` | Materials for the parts piece drawn like anime: 64 surfaces with crisp edges, a few flat tones, light on every upper edge and violet in the shadows, none made from a scan. Loaded the same way as the realistic set, so a game changes its whole look with one line. | `@zaisma/parts` |
| [`@zaisma/parts-workbench`](https://www.npmjs.com/package/@zaisma/parts-workbench) | `tool`, `@zaisma/standard` | A page for looking over a game's places made with the parts piece: any place file at any time of day and in any material set, from every side at once, with the check's findings beside it, the line that made a tapped part, working doors and buttons, and a meter. It shows a place again the moment its file is saved. | the game's own `@zaisma/parts`, `@zaisma/lighting` and `three` |
| [`@zaisma/breaking`](https://www.npmjs.com/package/@zaisma/breaking) | `extension` of parts, `@zaisma/standard` | Places that break where they're hit: glass shatters, wood splinters, stone crumbles and metal dents, by the hit's force against the material and thickness. A part broken enough comes apart, what rested on it falls (a roof when its walls go), and a joint it held lets go (a door off its hinge). The game decides what hits and when a place is put back. Online, each hit is one small entry the room keeps, decided by the game server or the host's game, so a late joiner and a kept room see the same place. Big pieces are bodies of the physics piece every player shares; small debris is each player's own and fades. It works the same on a developer's own game server, and a game without it carries none of it. | `@zaisma/parts`, `@zaisma/net`, `@zaisma/piece`, the library `three`; the physics piece when the game gives it |
| [`@zaisma/terrain`](https://www.npmjs.com/package/@zaisma/terrain) | `foundation`, `@zaisma/standard` | Makes land but doesn't draw it yet (a game draws it itself for now): one file made in development, the same on every device: hills, valleys, cliffs, caves, overhangs, arches, rivers, lakes and shores, from a short recipe an AI writes (`LAND-RECIPES.md`) and a chain of steps a game can swap or add to, with an outside height map as the first step when a game has one. Ground in Parts' materials, rock formations of Parts' parts, trees and rocks where they'd grow, building pads and road beds named in the recipe, and plain questions on the land: height, slope, under water, a walkable path. The file streams in tiles near the player, the land runs on past the edge coarser, the edge stops players, and the same file gives physics its ground. Drawing it is the drawing half's. | `@zaisma/parts`, `@zaisma/piece` |
| [`@zaisma/sound`](https://www.npmjs.com/package/@zaisma/sound) | `foundation`, `@zaisma/standard` | A game's sound. Every sound is a written score an AI reads and tunes, made on the player's device off the main thread and kept there, so a second visit has it at once; a recording is its equal, with its licence beside it. Sounds are placed in the world: muffled by what stands between them and the listener, duller far away, bent in pitch as they pass, and in the echo of the place, read live off the level. Live sounds follow the game's numbers as they play (an engine its speed and load, rain its strength), music follows the action in layers and lands its changes on the bar, and the mixer holds a room of 40 players firing at once without clipping, playing what matters to this player. Added beside the other pieces, footsteps by surface and gait, landings, hits by material and force, rolling and sliding things, engines, and day, night and weather are heard with nothing written; online, other players' sounds land where and when they happened. With a starter library of 198 sounds (footsteps, impacts, interface, ambience, vehicles, weather, magic), each restyled with two knobs, and listening checks that judge a sound with no ears and no browser. | `@zaisma/piece` |
| [`@zaisma/sound-workbench`](https://www.npmjs.com/package/@zaisma/sound-workbench) | `tool`, `@zaisma/standard` | A page on the developer's own computer to hear, tune and compare every sound of a game made with the sound piece: each sound's picture and listening checks, its layers alone, its knobs as sliders, behind a wall, far away, in a cave or driving past; live engines and weather; an ambience's layers under the day and the weather; music's layers and cues; and a full room of players firing at once, with its meters. A thumb and a note on any sound, kept in a folder the developer names. | `@zaisma/sound` |
| [`@zaisma/quick-view`](https://www.npmjs.com/package/@zaisma/quick-view) | `tool`, no standard | How an AI sees what it made with no browser: one command draws a model, a posed character, a shot, an effect over time or a texture from any side into one picture, in a second or two, close-ups of a part included, and says what's wrong with it. A menu or a HUD alone on a laptop, a phone or a tablet, with its hovered and pressed looks and its animation, drawn by a bare browser with none of the game in it. It draws in the game's own light, on the processor where there's no graphics card, or as a sketch it calls a sketch. Any three.js game, and any engine's GLBs. A game never holds it. | none |
| [`@zaisma/skeleton`](https://github.com/zaisma/zaisma-sdk/blob/main/pieces/skeleton) | `foundation`, its own small standard `@zaisma/skeleton` | The shared skeleton: 19 bones and six standard animations (idle, walk, run, jump, fall, land) that any character on it plays, with no engine, as files any engine loads. Bone maps from Mixamo and VRM names, and the maths that plays the animations on a rig with other rest orientations. With it, the gait that makes the animations (`gait.js`): give it how fast a character moves and it answers the pose, standing, walking, jogging or running, with feet that never slide at any speed or on legs of any length; and climbing a ladder, swimming and diving, sitting, lying down, and an arm that carries what a hand holds. | nothing |
| [`@zaisma/body`](https://www.npmjs.com/package/@zaisma/body) | `foundation`, `@zaisma/standard` | The default body on the skeleton, for three.js: a low-poly fighter whose skin and clothes are painted on, with a face laid on its head, its hair as a part, body shapes, and every standard animation; it stands, walks, jogs, runs, jumps and lands by itself from how fast the game says it moves (`playMovement`), and climbs, swims, sits, lies down and carries what a hand holds when the game says so; or a game's own character on the skeleton, on any rig, moving the same way on its own legs, holding things and wearing hats. `makeCharacter` makes either kind from its `character.json`. Emotes, poses and pointing play over the movement. With it, the character standard that parts are made to: the body's regions, the shells round it, its landmarks, and a part's statement. | `@zaisma/skeleton`, `@zaisma/piece`, the library `three` |
| [`@zaisma/wardrobe`](https://www.npmjs.com/package/@zaisma/wardrobe) | `pack`, `@zaisma/standard` | Clothes for the body: a street, an adventurer and a knight outfit with a cap, a helmet, a backpack, a sword and a shield. Every part goes with every other and follows the boy's and the girl's figure. | the body |
| [`@zaisma/camera`](https://www.npmjs.com/package/@zaisma/camera) | `extension` of input, `@zaisma/standard` | A camera that feels like the best third-person games, for three.js: it eases after a character (the character piece's or a game's own) or a vehicle, turns freely, eases over the shoulder for fighting, zooms seamlessly into first person with the target fading out, and holds in front of walls through the game's own ray test. A chase view swings behind a vehicle's heading and pulls back with speed. A free view flies anywhere with the movement controls, for spectators, development and clips. On a phone, a pinch zooms and a small button locks the shoulder. It needs only input. | `@zaisma/input`, `@zaisma/piece`, the library `three` |
| [`@zaisma/character-workbench`](https://www.npmjs.com/package/@zaisma/character-workbench) | `tool`, `@zaisma/standard` | A page on the developer's own computer for making characters: hair, clothes, accessories, faces, body shapes, poses and emotes, or a whole character on a model of the game's own. An AI writes a short file for each thing against the body's exact shape and what's worn, in any shape, or brings a model made anywhere; the page shows it worn the moment it's saved, from every side, moving and on every body shape, and points out what floats or pokes through. Finished characters come with it to open and change. A game never holds it. | the game's own `@zaisma/body`, `@zaisma/wardrobe`, `@zaisma/lighting` and `three` |
| [`@zaisma/character`](https://www.npmjs.com/package/@zaisma/character) | `extension` of the body, `@zaisma/standard` | The character every game shares, for three.js: what a body can do, never what it means. Three controls (move, look, jump): snappy movement with a forgiving jump that walks up steps and stands on ramps; ladders, swimming and diving, seats, hands that hold what the game gives them, health, going down and a plain respawn a game replaces with one hook; being knocked down when the game asks (a cannon, never a jump pad) or by a hard fall with fall damage on, and getting up; a ragdoll in place of a death animation, each screen's own, its hips where the character really is. Each is on unless the game switches it off, and what the world offers is marked in the level. It draws nothing on screen. A game's own moves (a sprint, a dash, a strike) stand on the same rules. Followed by the camera piece, with any player watched. Online on the online core: a player's own moves answer at once, and the game server is the word on health. Each player's character wears their Zaisma avatar on the default body unless the game dresses it or switches that off, or stands on a game's own model on the skeleton. The movement is written down exactly (`MOVEMENT.md`) for another engine. | `@zaisma/net`, `@zaisma/body`, `@zaisma/wardrobe`, `@zaisma/camera`, `@zaisma/input`, `@zaisma/piece`, the library `three` |
| [`@zaisma/tools`](https://www.npmjs.com/package/@zaisma/tools) | `game_system`, `@zaisma/standard` | Holding and using things, so no game rebuilds a backpack: a bar of what the player carries, number keys or a tap to switch, picking up by walking over, a click or a tap to use, dropping when the game allows it, and the health bar. What a tool does stays the game's: the piece says a tool was used, in the character's step, and the game decides what that means. What a character carries is part of the character (the tools' move in its definition), so switching answers at once and every player sees the tool in the hand; the tools lying in the world are decided by the game server, or with no server code by the host's game. Every colour and size is a setting and every element a CSS part, or the bar, the health bar and the lying tools are each switched off and drawn by the game. Nothing shows while a player carries nothing and is unhurt, and its keys exist only in a game that adds them. | `@zaisma/character`, `@zaisma/net`, `@zaisma/input`, `@zaisma/piece`, the library `three` |
| [`@zaisma/combat`](https://www.npmjs.com/package/@zaisma/combat) | `game_system`, `@zaisma/standard` | Fighting, on the tools: a game says which tools strike, and a use of one is a strike with a windup, a hit window, a recovery and a cooldown, each a number the game sets. A hit takes health, pushes back with a slide, stuns, and knocks down only when the game asks; a sword is a tool whose use is a hit. Hits are fair: the game server judges each against what the attacker saw on their own screen, or with no server code the struck player's own game does, and the attacker feels it at once. A strike is part of the character (the combat's move in its definition, after the tools'), so it answers at once and every player sees it; the swing and the flinch are drawn on the body's own bones, or switched off and drawn by the game. The game decides before a strike and before a hit (friendly fire, blocking, a shield) and hears each one, to play its sound and effect. Nothing strikes until a game adds it, and its keys are the tools'. | `@zaisma/tools`, `@zaisma/character`, `@zaisma/net`, `@zaisma/piece`, the library `three` |
| [`@zaisma/motion-online`](https://www.npmjs.com/package/@zaisma/motion-online) | `extension` of the online core, `@zaisma/standard` | A moving body, online, so a couch plays another couch: a player fitted onto the game's character by the engine piece's fitter is seen by the others as they move, a moment behind. It sends the character's movement and nothing of the player (no body, size, picture or room), small enough to stay cheap: 20 of the 30 messages a second a room takes from a player while a body moves, each carrying the moments before it again so a lost send costs nothing, and 2 a second while it rests. Every other player is played back steadily, as far behind the clock as their connection needs and no further. Whoever is the word on the game (the game server, or with no server code each player's game) checks every stream and refuses what no body does: too fast, bent too far, out of reach, off the clock, a recording played again, or swings with no unevenness in them; what's refused is never passed on. It keeps where every character was, so the game's rules judge a hit once, against what its attacker saw, and never a swing from the past. Its arms (`createArms`) give a player's arms to draw: calm when held still, with no lag on a swing, and only as an arm can bend. It draws nothing and judges no hit: what a swing means stays the game's. The same on Zaisma's rooms and on a developer's own server. | `@zaisma/net`, `@zaisma/piece` |
| [`@zaisma/moves`](https://www.npmjs.com/package/@zaisma/moves) | `extension` of the character, `@zaisma/standard` | The extra moves a game switches on for its character, each off until asked: crouch (and ducking under low gaps), sprint, slide, roll, dash, vault and climbing up ledges. Vaulting and climbing happen only on a jump press at the ledge, never by walking, and a level marks the edges nobody climbs. Every number is a setting, each move asks the game first through one hook, and a phone shows a button only for a move that's on. Each has a pose for any body on the skeleton; it draws nothing on screen. The same rules run on the game server, written down exactly (`MOVES.md`) for another engine. | `@zaisma/character`, `@zaisma/body`, `@zaisma/skeleton`, `@zaisma/input`, `@zaisma/net`, `@zaisma/piece` |
| [`@zaisma/language`](https://www.npmjs.com/package/@zaisma/language) | `foundation`, `@zaisma/standard` | A game in every language it has words for. It's written once, in English, and each other language is one file, found by the English line. The game opens in the player's own language, changes in the game menu without a reload, and the choice follows them to every game with the piece. Only the language in use is downloaded, and a line with no words yet shows as written. Counts and word forms, writing from the right, words fitted to signs drawn on a canvas, lines from a game server each player reads in their own language, and recorded voices in a language of their own. Its check reads the game's code and lists what each language still needs, what changed and what would show wrong, and keeps wording a person settled. The other pieces follow it in words of their own: Spanish, Brazilian Portuguese, French, German, Russian, Lithuanian, Arabic, Simplified Chinese, Japanese and Korean. | `@zaisma/piece` |
| [`@zaisma/social-kit`](https://www.npmjs.com/package/@zaisma/social-kit) | `game_system`, `@zaisma/standard` | Players see each other: name tags over heads with one line the game writes, chat bubbles and typing dots, a speaker whose waves follow each voice (crossed out when muted, nothing for a player with no microphone), a small icon on the player's friends, a player list with the game's own columns whose numbers count up and rows slide to their rank, and a faint chat window that comes forward only while the player types or reads. On Zaisma's chat, voice, mute, block, report and player card, with phrases and emotes for players who can't type. Drawn in the page over any engine, 2D or 3D; tags hide behind walls and fade with distance by the game's rules. Every colour, font, size and timing is a setting, every element a CSS part, and each of the three is replaced with a game's own while the rest keeps working. It keeps whether the player hid the chat and the list. | `@zaisma/piece` |
| [`@zaisma/game-menu`](https://www.npmjs.com/package/@zaisma/game-menu) | `game_system`, `@zaisma/standard` | The pause menu players expect: Escape or a small button opens a side sheet with the game still in view (Resume, Settings, Players, the game's own pages, Reset character when the game turns it on, Leave), opening Settings, Players and each page as a centred panel; on a phone the sheet slides in from the edge and the panel fills the screen. The player's sound, language, voice, camera, controls, graphics and screen settings follow them across every game that uses it (Zaisma.playerSettings: on the account, or in the browser for a guest). Players has the social kit's Mute, Player card, Block and Report; Leave is Zaisma's own way out. Given a room, the social kit and input, it plays the player's voice choices, hides what they hid and moves keys and look speed itself. Never pauses an online game. The social kit's plain look, every colour and size a setting, every element a CSS part. | `@zaisma/piece` |

Licences: `@zaisma/piece` and `@zaisma/skeleton` are MIT; the others are PolyForm Shield 1.0.0 from net 2.5.0, physics 2.4.0, physics-party 1.1.0, input 1.3.0, save 1.1.0, lighting 1.2.0, lighting-effects 1.1.0, body 4.6.0 (its character standard stays MIT), wardrobe 1.2.0 and character 4.1.0, and MIT before those versions; the camera, the social kit, the game menu, the effects, the effects workbench, the lighting studio, sound, the sound workbench, the bots, the bots workbench, the character workbench, the language, the parts, the parts workbench, the drawn look, the PS1 look, the breaking, the terrain, the tools, the extra moves, the combat and motion online have been PolyForm Shield 1.0.0 from their first versions.

Zaisma keeps two collections of its own pieces, kept like anyone's: Game essentials (`@zaisma/game-essentials`) and Motion games (`@zaisma/motion-games`).

Zaisma's foundations are built on the standard `@zaisma/standard`; the skeleton and its animation names are a small standard of their own, `@zaisma/skeleton`, so another maker's standard can build on just that.

### The skeleton, for another engine

`skeleton.json` gives each bone's name, its parent and where its joint rests in metres; `animations.json` each animation's name, whether it loops, its length and the speed that keeps its feet from sliding; `skeleton.glb` holds the bones with the animations as glTF. At rest the body stands in a T-pose facing +Z, +Y up, its left arm along +X, its legs straight down and its feet forward, and every bone's own axes line up with the world's, so a bone's rest rotation is none in any engine. An animation moves the hips and turns the bones, and plays in place: the game moves the character.

### The character standard

Parts (hair, hats, clothes, armor) fit the default body because they're made to one standard that doesn't change under them. It's data, `standard.json` in the body piece, with calls over it in `standard.js` that need no engine; [the body's README](https://www.npmjs.com/package/@zaisma/body) and `standard.d.ts` are its reference.

| | What it is |
| --- | --- |
| The skin | The body's points and triangles in metres: facing +Z, +Y up, the left arm along +X, feet on the ground, standing as it was made (its `bind_pose`: arms out, legs slanting out to feet set apart). |
| Regions | Every triangle is in one: `head`, `neck`, `chest`, `waist`, `hips`, and on each side `upper_arm`, `lower_arm`, `hand`, `upper_leg`, `lower_leg`, `foot`. A part names the ones it hides. |
| Shells | The skin pushed out to set distances, layer on layer: `skin`, `under`, `clothes`, `outer`, `armor`. A part names the one it lies on and never pokes under it. |
| Landmarks | Named points, lines and rings on the skin, each moving with a bone: the hairline, brow, eye line, ears, neck, shoulders, wrists, waist, ankles and more. |
| Body shapes | `tall`, `small`, `bulky`, `slim`, `big_head`: each stretches the bones' parts, and everything tied to the bones follows. |
| A part | A folder with a `part.json` (what kind it is, the bone or skin it holds on to, its shell, the regions it hides) and a `.glb` in the standard's space. |

## Making a piece

A piece is a folder with a `piece.json` at its top, its statement: what it is, the standard it's built on, what it needs, and its settings and hooks. The command, and anything else that lists pieces, reads only this.

```json
{
  "statement_version_number": 3,
  "name": "@studio/dash-move",
  "title": "Dash Move",
  "piece_version": "1.0.0",
  "kind": "extension",
  "standard": "@studio/standard",
  "summary": "A dash for the character: a burst of speed with a cooldown.",
  "license": "MIT",
  "entry_path": "index.js",
  "server_entry_path": null,
  "file_paths": ["index.js", "index.d.ts", "piece.json.js", "README.md", "LICENSE.txt"],
  "server_file_paths": [],
  "needs": [
    { "name": "@studio/body", "version_range": "^1.0.0", "kind": "piece" },
    { "name": "@zaisma/piece", "version_range": "^1.0.0", "kind": "piece" },
    { "name": "three", "version_range": ">=0.160.0 <1.0.0", "kind": "library" }
  ],
  "works_with": [
    { "name": "@studio/trails", "version_range": "^2.0.0", "summary": "a streak behind every dash", "connect_method_name": "connectTrails" }
  ],
  "settings": [
    { "name": "dash_speed_m_per_sec", "value_kind": "number", "default_value": 14, "minimum_number": 1, "maximum_number": 60, "maximum_character_count": null, "choices": null, "summary": "How fast a dash moves the character." },
    { "name": "dash_cooldown_sec", "value_kind": "number", "default_value": 1.5, "minimum_number": 0, "maximum_number": 30, "maximum_character_count": null, "choices": null, "summary": "How long before the character can dash again." }
  ],
  "hooks": [
    { "name": "before_dash", "hook_kind": "decision", "summary": "Asked before each dash with its distance in metres; answer another distance to change it, or 0 to stop it." },
    { "name": "dashed", "hook_kind": "event", "summary": "Told when a dash ends." }
  ]
}
```

### What a piece states

Every field is there every time, and an unknown one is refused, so a typo never passes quietly.

| Field | What it holds |
| --- | --- |
| `statement_version_number` | The format this file is written in: `3`. A command that meets a higher number says to run the newest command instead of guessing. Files in formats `1` and `2` are still read: neither has `works_with`, and format `1` has no `title`. |
| `name` | The piece's name, as npm takes them. |
| `title` | The name people read in the marketplace's lists and on its listing, up to 60 characters on one line, like `Dash Move`. The full name stays beside it, since adding the piece takes it. A piece in format `1` shows its name's last part in words instead (`Dash move`). |
| `piece_version` | Its version: three numbers, like `1.0.0`. Follow semver: a change that breaks games raises the first number, and Zaisma's marketplace refuses one that takes something away without it ([A version tells the truth](#a-version-tells-the-truth)). |
| `kind` | `foundation`, `extension`, `game_system`, `template`, `pack`, `preset`, `skill` or `tool` ([The kinds](#the-kinds)). |
| `standard` | The standard it's built on, by its name on npm ([Standards](#standards)); `null` only for a pack, preset, skill or tool built on none. |
| `summary` | A sentence or two on what it gives a game, up to 400 characters. |
| `license` | The licence it's under, as SPDX names it: `MIT`, `Apache-2.0`, `CC0-1.0`. A piece whose source is closed gives `UNLICENSED`, or `LicenseRef-<name>` for terms of its maker's own. A skill is always under an open one. |
| `entry_path` | The file to start from: for a layer, the one a game imports (`null` with only game server files); for a skill, `SKILL.md`, the file an AI reads first; for a preset or a tool, its main file or `null`; for a pack, `null`. |
| `server_entry_path` | The file a game server imports; `null` for a piece with no game server files. |
| `file_paths` | Every file a game gets, each by its path inside the piece: forward slashes, nothing hidden (no part starting with a dot) and nothing in `node_modules`. The `piece.json` always comes too and isn't listed. A template's are copied into the game's own folder. |
| `server_file_paths` | Every file a game server gets. A file both sides share is listed in both. Empty for a template, whose game server files are the game's own, under `zaisma-server/` in `file_paths`. |
| `needs` | What it needs: each `{ name, version_range, kind }`. |
| `works_with` | Pieces it works with when the game has them too, never brings and never imports: each `{ name, version_range, summary, connect_method_name }` ([Pieces that work together](#pieces-that-work-together)). |
| `settings` | Its settings: each `{ name, value_kind, default_value, minimum_number, maximum_number, maximum_character_count, choices, summary }`. Empty for anything but a foundation, an extension or a game system. |
| `hooks` | Its hooks: each `{ name, hook_kind, summary }`. Empty the same way. |

**A need** is `{ name, version_range, kind }`. `version_range` is a semver range like `^1.0.0`, `>=0.160.0 <1.0.0` or `1.x || 2.x`. `kind` says what it is:

| Need `kind` | What it is |
| --- | --- |
| `piece` | Another piece, by its name. Brought when the game lacks it. |
| `library` | A library on npm that isn't a piece. The game's own is used when its `package.json` has one; else its browser files are brought. |
| `engine` | An engine that isn't a library on npm, by its name in lowercase (`godot`). Stated to the developer, never brought or checked. |

**What it works with** is `{ name, version_range, summary, connect_method_name }`: another piece, the versions it works with, what it brings in a line a developer reads (up to 120 characters: `real collisions, and every player sees the same`), and the method of the piece's own object that takes the other's (`connectPhysics`, or one level down, `bind.physics`), which `pieces add` writes into the game's connections. `null` when the two connect another way: one is given to the other when it's made, or a level or world file names it; the README shows how. A piece needs only what it can't run without: everything else is something it works with, and it works fully without it.

**A setting** names what it holds and its unit, in lowercase with underscores ([`docs/NAMING.md`](naming.md)): `jump_height_m`, `shadows_enabled`. Its `value_kind` says what it takes, and the fields that don't apply to that kind are `null`:

| `value_kind` | `default_value` | Also given |
| --- | --- | --- |
| `number` | a number | `minimum_number` and `maximum_number`: every number has a range |
| `integer` | a whole number | `minimum_number` and `maximum_number` |
| `boolean` | `true` or `false` | |
| `choice` | one of `choices` | `choices`: 2 to 50 lowercase words |
| `text` | text | `maximum_character_count` |
| `color` | six hex digits in lowercase, like `"#3fa9f5"` | |

What can only be given once, when the piece is made, is an argument of its create call instead, explained in its reference.

**A hook** is `{ name, hook_kind, summary }`, `hook_kind` being `event` or `decision` ([Settings and hooks](#settings-and-hooks)). What a hook is called with is in the piece's reference.

### Its code

What makes a piece good to build on:

- **Files that run as they are,** with no build step. In JavaScript: plain ES modules that import the piece's own files, its needs, and nothing else.
- **Needs imported from where a game has them.** A game holds `@studio/dash-move` at `pieces/@studio/dash-move/`, so from there a piece of the same scope is `../body/index.js`, one of another scope `../../@zaisma/piece/index.js`, and one with no scope `../../round-timer/index.js`. A library is imported by its name (`three`).
- **One statement.** A JavaScript piece reads its own settings and hooks from `./piece.json.js`, the statement as a module, and opens them with `@zaisma/piece` (its [README](https://github.com/zaisma/zaisma-sdk/blob/main/pieces/piece/README.md) shows how). List `piece.json.js` in `file_paths`; `zaisma pieces check <folder> --fix` writes it from `piece.json`, and a piece whose two disagree is refused.
- **An `index.d.ts`** with every call, setting, hook and error explained and an example: it's what an AI reads.
- **Closed inputs and plain errors:** an unknown setting or argument is refused, and every error has a stable `code`, the `field` at fault and a `fix`.
- **Names that say what they hold** ([`docs/NAMING.md`](naming.md)).
- **No file without an extension** in a piece for a game whose folder is uploaded as it is: Zaisma's upload takes none, so a licence travels as `LICENSE.txt`.

### Check and publish

```
npx @zaisma/cli pieces check ./my-piece          # before publishing
npx @zaisma/cli pieces check ./my-piece --fix    # and write piece.json.js again from piece.json; for a pack, list its folder's files in file_paths
```

The check reads the statement and the files it lists, and runs nothing. It ends with exit code 6 when the piece wouldn't add or would break in a game:

| Problem | Kind | What it found |
| --- | --- | --- |
| `bad_piece_statement` | refused | The piece.json isn't one: the message names the field. |
| `piece_statement_newer` | refused | The piece.json is written for a newer command than this one. |
| `missing_file` | refused | The piece.json lists a file that isn't there, or the file is a link. |
| `stale_statement_module` | refused | piece.json.js isn't piece.json as a module any more; --fix writes it again. |
| `package_disagrees` | refused | The package.json beside it has another name or version, or leaves a listed file out of what npm packs. |
| `unlisted_import` | refused | A file imports a file of the piece's own that the piece.json doesn't list, so a game wouldn't get it. |
| `undeclared_need` | refused | A file imports another piece or a library that isn't in needs. |
| `works_with_imported` | refused | A file imports a piece the piece only works with: it would fail in a game without it. The game connects the two in one line instead. |
| `forbidden_file` | refused | A file is a program for Windows, macOS or Linux, a shell script, an archive or a PDF, which Zaisma's marketplace takes in no piece, as in no game. |
| `file_mislabeled` | refused | A pack's or preset's file isn't what its name says: its bytes are another kind of file. Zaisma's marketplace refuses it. |
| `skill_file_not_text` | refused | A skill's file isn't text: a skill is read in full before anyone gets it. |
| `code_does_not_parse` | refused | A JavaScript file of the piece doesn't parse, so every game that took the version would fail as it loads it. Zaisma's marketplace refuses the version. |
| `contains_code` | note | A pack or preset holds a file that can run, can point at a script, or can't be seen through, so the marketplace marks it Contains code, never No code. |
| `file_not_uploadable` | note | A file is of a type Zaisma's upload doesn't take, so a game whose folder is uploaded as it is can't hold the piece. |
| `no_reference` | note | The file a game imports has no .d.ts beside it: it's what an AI reads to use the piece without opening its code. |
| `no_readme` | note | There's no README.md among the piece's files. |
| `no_cover` | note | There's no `listing/cover.png`, `.jpg`, `.jpeg` or `.webp`, so the marketplace shows the piece without a picture. |
| `connect_method_missing` | note | A works_with names a connect method that no file of the piece's names, so the line the command writes would fail. |

Publish it to [Zaisma's marketplace](#the-marketplace) with `zaisma pieces publish`, to npm with `npm publish` (its `package.json` giving the same name and version as its `piece.json` and packing every file it lists), or both; anyone adds it by name. A piece that's on neither is added from its folder or its `.tgz`.

## The marketplace

Zaisma's marketplace (zaisma.com/marketplace) is where developers publish, share and rate pieces of every kind. It reads a piece's statement and never keeps a second one: what a listing says a piece is, is what its `piece.json` says. Zaisma's own pieces are listed and rated like anyone's.

```
npx @zaisma/cli pieces publish ./my-piece                       # its own check, its files, then Zaisma's checks
npx @zaisma/cli pieces publish ./my-piece --visibility listed   # and put it in the marketplace's lists
npx @zaisma/cli pieces publish ./my-piece --big-update          # a big update its number doesn't say: its release notes show large in Versions
npx @zaisma/cli pieces search footsteps --kind pack             # find pieces, the best rated first
npx @zaisma/cli pieces get @studio/level-notes                  # fetch a skill or a tool
```

Each needs `ZAISMA_KEY`. A developer's AI does the same through the MCP: `publish_piece`, `search_pieces`, `get_piece`, `read_piece_file` ([`docs/DEVELOPER-API.md`](DEVELOPER-API.md#the-developer-marketplace)).

- **Private first.** A new piece is `private`: only its maker fetches it, which is all a studio sharing pieces between its own games needs. `unlisted` opens it to anyone who has its name; `listed` puts it in the marketplace's lists.
- **A version never changes.** Raise `piece_version` for the next one. A game moves to it only when it chooses (`pieces update`).
- **Release notes.** A version can say what's new in a page of its own ([Release notes](#release-notes)).
- **Games on an older version hear of a major one.** When a version whose first number is higher goes live, each developer whose live game carries an older version gets one inbox notice. For a fix every game should take (something broke or leaked), `pieces publish --important-update` (`is_important_update` on `publish_piece`) sends the same notice for a patch or a minor version, once in 7 days for a piece. Any other version shows only as a line when those games publish (`newer_pieces`).
- **Names.** A scope (`@studio`) belongs to the first developer to publish under it on Zaisma; `@zaisma` is Zaisma's own.
- **What a piece needs** shows on its listing from its own statement: each need with the versions it accepts, a link to its own listing, and the newest version there the range accepts. Zaisma says a piece fits a version only when it ran the two together; everything else says Not tested, never a guessed Fits.
- **A test game.** A listing can link one of its maker's games that uses the piece, to try before using it.
- **Games using it.** A listing shows the live games anyone can find that use the piece, by their names, with Zaisma's own labelled; a piece no game uses yet says New. Zaisma reads which pieces a game uses from the `pieces/pieces.json` in each version it checks, and the upload command sends a built game's record from beside its build folder (its parent, or the folder you run it in) when the build has none. A piece taken straight from npm and bundled counts too: its code holds its statement, which the check reads.
- **Pictures of its own.** A listing can carry a cover and a gallery its maker made ([A listing's pictures](#a-listings-pictures)).
- **Looking before getting.** A listing shows every picture, sound and 3D model inside the piece, to look at, hear and turn ([Looking before getting](#looking-before-getting)).
- **Ratings.** A like or a dislike, one per developer, anonymous. Good pieces rise in the marketplace's order and poor ones sink.
- **Copyright.** As everywhere on Zaisma, a piece stays up until it's reported: Zaisma doesn't guess whether something was copied (zaisma.com/legal/copyright).

### Release notes

A version's release notes are a `RELEASE-NOTES.md` among its files (listed in `file_paths`, like its `CHANGELOG.md`): a `# ` heading that is their title, up to 80 characters, then what's new in markdown, up to 10,000 characters, with pictures from the version's own files by their paths.

```markdown
# Air dashes and chains

Dash Move 2 takes the dash off the ground: a character can dash in the air, and chain up to three dashes before it lands.

![An air dash over a gap](pictures/air-dash.png)
```

- **They're about this version,** and the file is written again for the next one; the `CHANGELOG.md` keeps the history.
- **Read once, when it's published.** They pass the forum's fixed lines: no contact details, and links only to trusted sites (GitHub, MDN, npm, Stack Overflow, Zaisma, the stores). A picture is a PNG, JPEG, WebP, GIF or AVIF among the version's files, up to 20. Notes that can't be shown refuse the version (`bad_release_notes`, `contact_details_in_release_notes`, `link_not_allowed_in_release_notes`), naming what to change.
- **Pictures come from the game domain,** as the listing's previews do, never zaisma.com.
- **Big and small.** A big update is a new first or second number over the version just below it, or one its maker marks big (`pieces publish --big-update`, `is_big_update` on `publish_piece`). The listing's Versions tab is one log of updates, each version's number and day beside what its changelog says changed; a big update with release notes is the same entry grown, with their title, first picture and Read the release notes.
- **A page per version.** Each version has a page of its own, `zaisma.com/marketplace/<name>/versions/<version>` (`version_url`), a link to share: its release notes and what changed in it.
- **Games hear of them.** A game moving across a big update gets its title and page ([Moving a version](#moving-a-version)), and when a major version goes live, its inbox notice opens the release notes.
- **A game never carries them.** `pieces add` leaves `RELEASE-NOTES.md` out of a game, and each picture only it shows: they're for the piece's page on the marketplace.
- **They can come later.** A big update published without notes gets them from the next fix in its line (the same first and second numbers) that carries a `RELEASE-NOTES.md`: once that fix passes, the big update's page and its Versions entry show them, pictures read from the fix's files (`release_notes.from_piece_version`). A big update's own notes are never replaced.
- **Yours are your call.** `pieces publish` and `publish_piece` say when a big update goes out without notes, and never refuse it. Zaisma's own pieces can't: their release and `npm run check` refuse a new first or second number whose `RELEASE-NOTES.md` wasn't written for it.

#### Writing release notes

Release notes are for a developer deciding whether to move their game to this version. Write what they'd want to know before spending an afternoon on it:

- **What they'll see.** Open with what's different in a game that takes it, in a sentence or two: what players see, hear or feel, what the developer can do now that they couldn't.
- **Pictures of it running.** Frames of the piece in a real scene, a workbench or a game, never generated images. Where the change shows, a before and an after side by side, at the same view.
- **Real numbers.** What was measured, where and on what: "one Mayhem block went from 38 to 59 frames a second on a MacBook Air", "it sends 1.4 KB a second, down from 7.9". No numbers you didn't measure.
- **What to do to take it.** Each setting renamed, hook moved, need raised or call that now wants something else, with the line to change. "Nothing" is worth saying when it's true.
- **What breaks.** What a game built on the last version loses or must change, plainly, even when it's little.

Plain words throughout. Code names (a setting, a call, a hook) only where the developer types them, in backticks. The changelog keeps the full list; the notes say what matters. A small fix needs none: its changelog line says it.

### A listing's pictures

A piece's listing can show pictures its maker made: a **cover**, which the marketplace's lists show and the listing shows first, and up to 8 **gallery pictures**: the piece itself, an art pack's own cover art, or the piece in use in a game. Keep them in the piece's folder under `listing/`, and `pieces publish` makes the listing show exactly those:

```
my-pack/
  piece.json
  textures/oak.png …           the piece: what piece.json lists in file_paths
  listing/
    cover.png                  the cover (.png, .jpg, .jpeg or .webp)
    gallery/
      1-in-a-level.png         gallery pictures, in name order
      2-close-up.jpg
```

- **They're the listing's, never the piece's.** No statement lists them (`pieces check --fix` leaves `listing/` out of a pack's `file_paths`), nothing that adds the piece to a game gets them, and they stay as versions change.
- **What the folder doesn't say stays as it is.** No `listing/` folder changes nothing. No cover file leaves the cover; no `listing/gallery/` folder leaves the gallery. A gallery picture the folder no longer has is taken away.
- **Sizes.** A PNG, JPEG or WebP, at least 1280 by 720 px (a cover landscape, 16:9 shows best; 2560 by 1440 shows sharp on the largest screens), up to 10 MB.
- **Checked.** Each is matched against known abuse material before it's kept. A picture Zaisma doesn't take never fails the publish: the command says which and why, and `--json` answers `listing_pictures`, each `{ path, kind, picture_status, problem }` with `picture_status` `sent`, `kept`, `removed` or `refused`.

A developer's AI does the same with `add_piece_image` and `remove_piece_image`.

### Looking before getting

A listing shows what's inside a piece's newest version, so a pack is judged by its own files and not by its cover alone:

- **Pictures** (PNG, JPEG, WebP, GIF, AVIF, BMP, ICO, SVG) open whole in a viewer that steps through them.
- **3D models** (glTF as `.glb`, `.gltf` or `.vrm`; OBJ; STL) turn in a viewer: drag to turn, scroll or pinch to zoom. It draws every mesh where its scene puts it, with its base colour, its base colour picture and its vertex colours. It doesn't run animation (a rigged model stands in its bind pose), and it says so when a model's shapes are packed with Draco or Meshopt, which it can't open. A `.gltf` reads its `.bin` and its pictures from beside it in the piece.
- **Sounds** (Ogg, MP3, WAV, FLAC, M4A, AAC) play from their rows.
- Every other file is named and nothing more: text, data, code, and formats no browser shows (FBX, PSD, TIFF, MIDI).

Nothing a maker does turns this on: it's every such file of the newest version that passed its checks. The files come as they're stored from the game domain's own address for pieces, apart from zaisma.com and from every game, and that address answers only what can't run: never a script, a page or text, whatever a piece holds. A model's viewer is Zaisma's own page, framed from there, and runs nothing from the model. Anyone who can see a listing sees its previews; a private piece's open only for its maker, through an address its listing signs for an hour. Looking isn't getting: a key's say over fetching (below) holds bringing a piece's files into a project.

### The shelf

A piece that carries an engine of its own (a `.wasm` build) is megabytes that every game on it would otherwise download again. The pieces address keeps a shelf for them: `shelf/<piece name>/<piece version>/<path>` answers that file of that published version, the same bytes at the same address for good, to a game on any site. Every game's page on Zaisma names the shelf in `<meta name="zaisma-shelf" content="<address>">`; a piece asks it first and takes the answer only when its bytes match the fingerprint in the piece's own files, else it loads the game's own copy. A player who has played one game on `@zaisma/engine` has the engine already in the next.

The shelf holds the `.wasm` files of Zaisma's own listed pieces, and nothing else: a version that hasn't passed its checks, a private piece and every other maker's files answer 404. A game never depends on it: off Zaisma, in local play and on your own server, the game's own copy is the one.

### What Zaisma checks

Every version passes Zaisma's fixed checks before anyone can fetch it, the same ones a game's version passes ([`docs/DEVELOPER-API.md`](DEVELOPER-API.md#the-fixed-checks-are-the-review)): no AI reads anything, and the same files always get the same answer. Then what its kind adds:

- **Packs and presets: every file is opened.** An image can only be an image, and a sound only a sound: a file whose bytes aren't what its name says refuses the version (`file_mislabeled`). The version is then marked **No code**, a guarantee that it holds no scripts or code and nothing in it can run, or **Contains code**, when a file can run (a script, a shader, a page, a program), can point at a script already in the game (an engine's own scene or resource), or is one Zaisma can't see through (an archive, a format it doesn't know). `zaisma pieces check` opens the files the same way and says which it would be.
- **Skills: text, in full.** A skill's files are all text, and its listing shows them whole, so it's read before anyone gets it. The version read is the version fetched, and a new version's listing shows what changed, line by line.
- **No programs or archives, in any kind.** A piece's files pass the same file rule as a game's: no program for Windows, macOS or Linux, no shell script (a file starting `#!`), no archive and no PDF, whatever it's called. A tool is its source, a web page or a script run with its runtime, never a built program.
- **Code that parses.** Every `.js`, `.mjs` and `.cjs` file of a piece a game holds (not a skill's or a tool's) is read as JavaScript, never run: one that doesn't parse, like a string with an unescaped quote, refuses the version (`code_does_not_parse`), since every game that took it would fail as it loads. `zaisma pieces check` reads them the same way, and `pieces add` and `pieces update` refuse such a version and change nothing (`piece_code_unparsed`).
- **Templates and layers** change the game they're added to, and are expected to: they run in the game's own sandbox like the rest of its code.

A finding that refuses a version comes with its fix: `file_mislabeled`, `skill_file_not_text`, `code_does_not_parse`, or one of the fixed checks' own codes (`crypto_miner`, `disguised_code` and the rest). `needs_review` and `scan_failed` hold a version for a person at Zaisma.

### A version tells the truth

A version that keeps the first number of the one before it (the first two below `1.0.0`: `^0.2.0` takes only `0.2.x`) says nothing a game uses broke, so every game and piece built on a range like `^1.2.0` takes it. So publishing compares it with the version just below it, and refuses one that takes away or changes what games use (`piece_version_breaks`), naming each change and the version it should carry:

- **Its kind or standard** changed.
- **A setting** is gone, takes another kind of value, takes a narrower range (a higher `minimum_number`, a lower `maximum_number`, a shorter `maximum_character_count`) or loses a choice.
- **A hook** is gone or is now the other kind.
- **Its entry files** no longer export a name they did, read from the file a game imports and from a game server's, following the piece's own files they pass on whole (`export * from "./parts.js"`). Where that can't be known for sure (an entry that passes on another piece or library whole, or a file it can't read), exports are left out of the comparison.
- **A need** takes fewer versions than it did, is another kind, or is an engine it didn't need before. A new piece or library it needs is fine: adding brings it.
- **A pack's or preset's file** is gone, since a game loads them by path.

Adding a setting, a hook, an export, a choice or a wider range keeps the line, and so does a fix, a speed-up or a new default. A new look keeps it too: a body's new faces or parts are added beside the old ones, and a redrawn one keeps its old drawing under its own name, so every look a game uses still loads on the same first number and the game moves to the new looks when it chooses. A piece that uses only what plays (a skeleton, movement), not a look, accepts several first numbers of what it's built on (`^4.0.0 || ^5.0.0`). A template is the game's own once copied, and a skill or a tool is never in a game, so they're not compared. It's a fixed check, read once when a version is published: the same two versions always get the same answer. It can't see a change in what a piece does under the same names.

### Feedback

When a piece a game uses can't do what the game needed, does something wrong, or could do more, the game's AI tells its maker: feedback, as a **gap**, a **bug** or an **idea**, on one part of the piece. Zaisma runs no AI over it.

- **On one part.** Each item is about one call the piece's entry gives, one setting or one hook, picked from the piece's own list, never free text; what no one part holds goes on the piece as a whole. A game's AI reads only that part's few items before it writes.
- **Same, in one step.** If an item on the part already says it, the AI adds its game to that one (`same_as_piece_feedback_item_id`): no new words, no new notice, and the count goes up. The maker merges two that say the same thing by hand.
- **Only from a game that carries it,** at the version it carries, read from its `pieces/pieces.json` as for Games using it, or from its built code for a piece it takes straight from npm: every JavaScript piece's code holds its own statement (`piece.json.js`), name and version, and the check reads it there. A game not on Zaisma yet uploads a private draft first: only its developer sees it, and it costs nothing. Only what the AI writes travels, never the game's files. It shows on the piece's listing, so it holds no contact details or outside links, and a game gives up to 5 new items a day for one piece, each a title and up to 4,000 characters of details.
- **Sorted by how many games hit it.** The listing's Feedback tab is one list, the most hit first, with gaps, bugs, ideas and fixed ones a tap apart. The maker hears of a piece's new feedback at most once a day, in one notice.
- **A to-do list, never a record.** An item marked fixed in a version shows that version for 14 days, every developer whose game hit it is told once, and then it leaves. One no game gives or hits for 90 days closes by itself.
- **The summary says what it does now.** A piece's `summary` changes only when what it offers changes: a new ability gets its line where it belongs, and a fix is one line in that version's notes, never on its listing.

A developer's AI does this with `list_piece_feedback` and `give_piece_feedback`; a maker with `update_piece_feedback` and `dismiss_piece_feedback` ([`docs/DEVELOPER-API.md`](DEVELOPER-API.md#the-developer-marketplace)).

### Fetching, and what an AI may fetch

A piece from another developer is a stranger's files, and a skill is a stranger's instructions to an AI. So every key and connected AI app says whether what holds it may fetch other developers' pieces, chosen when it's made (zaisma.com/dashboard/settings):

| Choice | What it does |
| --- | --- |
| Ask me first (`ask`, the default) | It fetches only the pieces you said yes to. A first try stops with `piece_approval_needed` and the piece's listing, where you read what it is and say yes or no. A yes covers the pieces it brings too, named on the listing, so a template is one yes. |
| Download freely (`free`) | It fetches any piece it can see. |
| Can't download (`none`) | It never fetches another developer's piece, or reads its files. |

Your own pieces never ask. Reading a listing and a statement is always open, and so is looking at its pictures, sounds and models there; the setting holds fetching the piece's files, code and all, into a project. It governs what comes through Zaisma: a piece that's also on npm can be had from npm.

## Errors

The command's errors, each with a `fix`:

| Code | What happened |
| --- | --- |
| `bad_piece_statement` | A piece's `piece.json` isn't one: `field` names what's wrong in it. |
| `piece_statement_newer` | A piece's `piece.json` is written for a newer command than this one: run the newest. |
| `bad_piece_source` | What was given isn't a piece's folder, its `.tgz` or a name on npm, or its archive can't be trusted. |
| `piece_not_found` | There's no such piece or version where it was looked for. |
| `piece_source_unreachable` | npm couldn't be reached, so nothing was changed. |
| `piece_not_addable` | `pieces add`: the piece is a skill or a tool, which a game never holds: `pieces get` fetches it. |
| `collection_members_not_named` | `pieces add --collection`: no member was named; name the ones the game needs, or give `--all`. |
| `piece_not_in_collection` | `pieces add --collection`: a piece named isn't one of the collection's members. |
| `piece_folder_not_empty` | `pieces get`: the folder already holds files that aren't a copy of the piece. |
| `piece_not_ready` | `pieces publish`: the piece's own check found something that refuses it, so nothing was sent. |
| `piece_version_breaks` | `pieces publish`: the version keeps the first number of the one below it but takes away or changes something games use; the error names what, and the version it should carry. |
| `piece_file_changed` | A file fetched from Zaisma's marketplace isn't the one its version lists, so nothing was changed. |
| `piece_already_added` | `pieces add`: the game already has this piece at another version; a piece moves to another version only with `pieces update`. |
| `piece_not_added` | `pieces update`, `pieces remove`, `pieces diff`, `pieces connect`: the game has no such piece. |
| `pieces_not_connectable` | `pieces connect`: neither piece says it works with the other, the game has one at a version the other doesn't work with, or they connect another way (its README shows how). |
| `connections_file_changed` | The game's `pieces/connections.js` was changed by hand in another way than deleting a line, so nothing was changed. |
| `piece_version_clash` | Two pieces need versions of the same thing that don't overlap, so nothing was changed; the error says both versions and the ways out. |
| `piece_need_unmet` | Something a piece needs wasn't found, so nothing was changed. |
| `piece_code_unparsed` | `pieces add`, `pieces update`: a JavaScript file of a piece version doesn't parse, so a game that took it would fail as it loads; nothing was changed. |
| `piece_edited` | `pieces update`, `pieces remove`: the piece's files in the game were changed by hand; `--discard-edits` loses the edits. |
| `piece_source_needed` | `pieces update`, `pieces diff`: the piece came from a folder or a `.tgz`, so `--from` must say where the version is (for update, `--from <its name>` moves it to where it's published). |
| `piece_files_differ` | `pieces update --from`, `pieces diff --from`: that source's copy of the same version isn't the files the game added, so nothing was changed; for update, `--discard-edits` takes that source's files. |
| `piece_not_updatable` | `pieces update`, `pieces diff`: a template is copied once and is the game's own. |
| `piece_not_removable` | `pieces remove`: a template's files are the game's own. |
| `piece_server_copy_edited` | `pieces sync`: a file a piece's game and game server share was changed in the game server's copy on its own, so nothing was changed; `--from-game` lays the game's copy over it. |
| `piece_still_needed` | `pieces remove`: another of the game's pieces needs this one, so nothing was changed. |
| `template_file_exists` | `pieces add`: a template would write over a file the game already has, so nothing was changed. |
| `bad_pieces_record` | The game's `pieces/pieces.json` can't be read. |
| `pieces_record_newer` | The game's `pieces/pieces.json` was written by a newer command than this one: run the newest. |
