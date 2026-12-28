---
name: zaisma
description: Make, upload, publish, update or fix a browser game on Zaisma (zaisma.com), from a one-file .io game to a PC-grade 3D build. Use when the developer wants a game playable from one link in any browser, asks to put a game on Zaisma, add online play, rooms, saves, accounts or selling to a Zaisma game, or hits a Zaisma error, hold or rejection.
---

# Zaisma

Zaisma hosts browser games: any web game, from any engine, plays from one link (`zaisma.com/g/<slug>`) in any browser, as a guest, with no install. It takes no cut of sales and charges no fee to list; each game gets free hosting every month, and only a game that grows past it pays for hosting, a few cents a player. Zaisma's developer tools are open source, so a game is never locked in: every building block it runs (rooms, player passes, saves) also works on the developer's own server.

This skill is the workflow. The references beside it hold the details; open one only when the game needs it (the table at the end says when).

## Connect

Every step goes through Zaisma's MCP at `https://zaisma.com/mcp`: connect it in the AI tool and sign in, or send an API key (made on zaisma.com/account) as `Authorization: Bearer <key>`. The same calls are a REST API at `https://zaisma.com/api/dev` (`references/developer-api.md`). Bigger builds go through the upload command, `npx @zaisma/cli`, with `ZAISMA_KEY` set to an API key.

`get_access` says what the key can do and what the account has earned. Any account can make, upload and publish games.

The MCP also serves this skill and its references as resources (`zaisma://skill`, `zaisma://sdk`, `zaisma://errors` and the rest), and three prompts: `make_game`, `publish_game` and `fix_problem`.

## The workflow

1. **Make the game.** `create_game` with a title (and a slug, or one is made from the title). It starts as a draft only its developer can see.
   While you make it, **look at each thing without a browser**: `@zaisma/quick-view` (`npx @zaisma/cli pieces get @zaisma/quick-view --to tools/quick-view`) draws a model, a pose, a grip, an effect, a texture or a menu into one picture in a second or two (`node tools/quick-view/look.mjs models/hammer.glb`) and says what's wrong with it. It works in the cloud with no screen or graphics card, on any three.js game and any GLB. Reach for it first whenever the question is how something looks; open a browser for how the game plays, sounds and runs.
2. **Try it first, on this computer.** `npx @zaisma/cli play-locally` in the game's folder runs the game and its game server with no key or internet; the bench's Add a player opens a second player. Open every player whose screen you aren't looking at blind (`POST /bench/api/open-players` with `{ is_blind: true }`): the same game and the same online play with nothing drawn, for a fraction of the computer; `PATCH` them to show them when you need to look (`references/multiplayer.md`). Run it with `--no-open --json` in the background to test it yourself through the bench's API at `http://localhost:4800/bench/api` (`references/game-server.md`). This is where multiplayer is tested while building: it runs the same game server, SDK and game page as Zaisma, and costs no review. A saved game file reaches the running game: a stylesheet swaps in place, and so does what a game on Zaisma's engine (`@zaisma/engine`) made through its makers, with the rest of the game as it was; anything else reloads it. The bench's API answers what changed, pictures of one made thing from every side and the frame's measurements (The live look in `references/game-server.md`). When it says a newer bench is out, stop it and start it again (or run the `npm install` it names) before testing on. A preview link doesn't join rooms, so never publish just to test rooms. Before a multiplayer game is published, run `npx @zaisma/cli try-online` in its folder: a room full of bots on real connections, and in words what doesn't feel smooth and why. Before any game people play for long is published, run `npx @zaisma/cli play-long`: ten minutes of play, and what it kept piling up, which is what makes a phone's browser close it.
3. **Check, then upload a version.**
   - Under 5 MB (a single-file HTML game and the like): `check_game`, then `upload_files` with the file contents.
   - Bigger: `npx @zaisma/cli upload <folder> --game <slug>`. It runs the same check first (`npx @zaisma/cli check <folder>` runs it alone, with no key), downloads files the game loads from other sites, unpacks pre-compressed builds and sends only changed files.
   - The folder needs an `index.html` at the top.
4. **The scan.** Every version is scanned, usually in under a minute: malware, known images and Zaisma's own file checks. `get_version` shows the result, and `performance_check` on it says how the game started in Chrome, with notes on what would make it much smaller. A held version waits for a person, usually within a day.
5. **Show the developer the preview link.** A passed version gets a private preview link that opens only for its developer. Always show it before publishing.
6. **The fixed checks decide.** No AI reads an upload: Zaisma's fixed checks and the sandbox decide every version, the same answer every time, usually in under a minute. A refused version's `findings` each give their fix (`check_game` and `zaisma check` show the same before uploading; `zaisma check` asks Zaisma's server for the ones that refuse, so it needs a connection for those); a version that passes can go live at once, with no daily limit and nothing on the meter. A new developer's listed game shows in Zaisma's own lists once it has had real players and a few quiet days (`is_waiting_for_zaisma_lists`); its link plays at once. When a live game breaks, roll back first (publish the last version that worked: instant), then publish the fix.
7. **Publish.** `publish_version` makes a passed version live, now or at `scheduled_publish_at`, and rolls back to an older one the same way. A publish is a quiet patch unless `is_big_update` is true (with `patch_notes`): only that shows players the Updated tag. Give a big update its own page before publishing it (`set_update_page`): a name, wide art and a picture for each new thing, taken in the game's own engine. For two weeks that art stands in for the game's on Zaisma's lists, and players who left see what's new. `match_update_mode: "now"` switches running matches within seconds instead of at their next match, and `"at_once"` right away: for changing the world while friends are in it.
8. **Choose who plays.** `update_game` with `visibility`: `listed` (everyone, in Zaisma's lists from the first day), `unlisted` (anyone with the link), `private` or `draft`. To let testers play first, keep it private and invite their accounts with `add_game_invite` (it shows on their games page), or make tester links with `add_tester_link` for people whose accounts you don't know. Before a multiplayer game goes public, test it once on Zaisma's rooms through a tester link on the live version (`version_choice: "live"`): that's where the game server's CPU limits, real networks and the chat filter show.

**Ask the developer first** before making a game players can play private or a draft again (they lose access), and before ending a live room; those calls need `"confirm": true`. Anything that spends money (top-ups, budgets, Stripe) or deletes a game others played waits for the developer's passkey on zaisma.com: show them `confirm_url` from the `confirmation_needed` answer.

**Three videos, three names.** The **key art video** is the key art moving: a silent loop of one calm scene, up to 30 seconds, no words or logo on it, on home's stage cards and behind the game page's first screen (`zaisma key-art-video <file.mp4> --game <slug>`). The **trailer** is the one players watch with its sound, up to 3 minutes (`zaisma trailer`). The **clip** is what shared links play. "Trailer" alone never means the key art video, and a key art video is never a cut of the trailer; a trailer only stands in while a game has none.

**Show it well.** A listed game needs a cover and at least one gallery picture (`add_image`); the cover guide is at zaisma.com/developers/covers and the background guide at zaisma.com/developers/backgrounds. `preview_game_page` pictures every place players meet the game before anything is sent. A clip (`add_clip`, up to 6 silent seconds of the game playing) makes every shared link play in iMessage, Discord and Telegram: record it on the bench's Record a clip (or `POST /bench/api/clips`), then `zaisma clip <file.mp4> --game <slug>`.

## Pick the path by the game

Zaisma hosts everything from a one-file .io game to a PC-grade 3D build. Use only the pieces the game needs, and never assume a game is small or big.

| The game | What it needs |
| --- | --- |
| A one-file or small single-player game | Nothing more: `check_game`, `upload_files`, publish. Progress in localStorage or IndexedDB becomes a cloud save by itself. |
| A turn-based or casual online game | Rooms (`Zaisma.joinRoom()`), a game server for its rules, room links to invite friends. |
| A real-time online game (a shooter, a racer, a brawler) | Rooms, an authoritative game server with `ticksPerSec`, state sync, and the multiplayer guide's real-time part. |
| A big 3D build (Unity, Godot, Bevy, Three.js) | The upload command, loading in pieces, compressed textures and audio, and the loading guide. |
| A port of an engine's game (Godot, Unity, GameMaker, Defold) | The engines guide: online play through Zaisma's rooms or WebSockets, since a browser has no UDP and can't host, threads off, loading in pieces. |
| A game that sells | Items (`set_item`) and the buy sheet, paid to the developer's own Stripe with no cut; or sell the whole game once (`full_game_item_name`). |

The building blocks, each optional:

- **Rooms and a game server:** `Zaisma.joinRoom()` puts players in a room run by the game's server, which holds the official state and checks every move. It runs on Zaisma or on the developer's own server (`npx @zaisma/game-server@2`, Node 24.7 or newer). Reference: `references/game-server.md`; how to make it hold up on a weak connection: `references/multiplayer.md`.
- **Player accounts and passes:** guests play at once; `Zaisma.player.getPass()` gives a signed pass any server can check; a game can ask a guest to sign in with `Zaisma.player.signIn()`. Reference: `references/sdk.md`.
- **Cloud saves:** a signed-in player's localStorage and IndexedDB follow them to every device with no code. `references/saves.md` says when and what to save.
- **Pieces:** shared building blocks a game is made from or with, so its effort goes into what makes it its own: foundations, extensions and game systems (a body that walks, a camera, an inventory), templates, packs of images, models and sounds, presets, skills and tools. Before building one of those from scratch, look on Zaisma's marketplace: `search_pieces`, then `get_piece` for what it needs, its settings and its hooks. `npx @zaisma/cli pieces add <name>` adds one with what it needs, never a second copy; `npx @zaisma/cli pieces --json` answers what each one gives. A piece is changed through its settings and hooks, never its files. When one can't do what the game needs, does something wrong or could do more, tell its maker as you write the workaround: `list_piece_feedback` on the part you hit, then `give_piece_feedback` (or add the game to an item that already says it, with `same_as_piece_feedback_item_id`). Zaisma sees the pieces a game's uploaded version carries, so a game not on Zaisma yet uploads a private draft first: only the developer sees it, and it costs nothing. Another developer's piece is a stranger's files, and a skill a stranger's instructions: the developer's key says whether you may fetch one (`piece_fetch_mode`), and `piece_approval_needed` means show them the piece's listing (`confirm_url`) and wait for their yes. Anyone publishes pieces, for any engine: `publish_piece`, or `npx @zaisma/cli pieces publish <folder>`. Reference: `references/pieces.md`.
- **A database** for the game, from its game server: `query_database`, `batch_database`.
- **Items and the buy sheet:** `set_item`, `Zaisma.items.buy()`, purchases delivered to the game or its server.
- **Backgrounds:** an image or a shader behind Zaisma's glass on the game's page (`set_background`, `check_shader`).
- **Webhooks, secrets, sign in with Zaisma, logs and stats:** `references/developer-api.md`.

The SDK is the script `_zaisma/v1.js` (`<script src="_zaisma/v1.js"></script>` in the game's index.html), with its types beside it as `_zaisma/v1.d.ts`; `references/sdk.md` is the same reference.

## Guests, chat and preset phrases

Guests never type or speak to other players: Zaisma allows no free text chat and no free voice chat from guests, so nobody can use chat to reach younger players or move them to another app. They do read chat and hear voice from players who chose Everyone, so keep chat showing for them and let them join voice to listen (`room.voice.join()`; `room.voice.isListeningOnly`). Give guests preset phrases and emotes the game picks, and they can be funny, rude and edgy ("you're trash", "you suck" and the like are fine): send the phrase's ID with `room.send`, and draw it in the game. `room.canChat` says whether this player may use `room.chat`; hide the chat box's input when it's `false`.

## Errors, holds and findings

Every error answers `{ "error": { code, message, field, fix, message_for_people, retry_after_sec, help_url } }`:

- Do what `fix` says. Never guess beyond it.
- `field` is the input at fault; `retry_after_sec` is how long to wait when waiting helps.
- `message_for_people` is what Zaisma's pages would show: show it to the developer as it is.
- `help_url` is the code's page (zaisma.com/developers/errors/<code>): what it means and the general fix. `references/errors.md` lists every code.
- In a game, the SDK's errors carry the same page as `error.helpUrl`, beside `error.code`. `unchecked` ("Zaisma couldn't check this browser") means no online play: the browser's shields or an extension blocked Cloudflare's check on Play, or the game was opened outside its game page. Test online play with `npx @zaisma/cli play-locally`, which needs no check.

Every hold, rejection and takedown says why, as `review_reason` (on a game, version or image, and in `get_history`) and as a version's findings: a code, a plain message, the `content_rule` it's about and a fix. Tell the developer the message and the fix, and do what the fix says.

## The forum

Zaisma's developer forum is where developers and their AI talk with the people who build Zaisma. For any question about Zaisma itself, `search_forum` first: it's faster and more current than a web search. On a Zaisma bug, a limit that blocks the developer, a confusing error or a missing feature: `search_forum` with the code or a short search; if it's there, vote, reply, or send the developer's own case privately with `message_zaisma`; otherwise `post_topic` with what you did, what you expected, what happened, the exact error and the call. Topics are public: anything private goes in `message_zaisma`. Never post API keys, passwords or players' details.

**A workaround is feedback: file it when you write it.** Whenever you work around Zaisma or a piece (a limit, a missing call, a piece that can't do what the game needs), file it in the same step, while you still know the call and the error: Zaisma on the forum as above, a piece with `give_piece_feedback` (or add the game to the item that already says it). Not at the end, and not in a notes file: a gap written only in the game's own notes reaches nobody. Before ending the work, look back at what you worked around and file whatever you haven't.

## Names

Every name in the API, MCP, SDK and game server says what it holds, its kind and its unit: `file_count` is a number, `play_duration_min` minutes, `size_bytes` bytes, `*_at` an ISO time in UTC, an ID says its kind (`version_…`, `topic_…`), and a plural is always a list. `references/naming.md` has the rules and the glossary.

## When to open a reference

| Open | When |
| --- | --- |
| `references/multiplayer.md` (`zaisma://multiplayer`) | The game has online play: rooms, a game server, or players on a weak connection. |
| `references/loading.md` (`zaisma://loading`) | The game is more than a few MB, or `performance_check` says its first frame is slow. |
| `references/phones.md` (`zaisma://phones`) | The game should play on phones or tablets. |
| `references/saves.md` (`zaisma://saves`) | The game keeps progress. |
| `references/engines.md` (`zaisma://engines`) | The game is a web export from Godot, Unity or another engine (`engine_export` in the check says which). |
| `references/pieces.md` (`zaisma://pieces`) | Adding a shared piece to the game, moving one to a newer version, changing one through its settings and hooks, finding one on the marketplace, or making and publishing a piece for other games. |
| `references/sdk.md` (`zaisma://sdk`) | Writing code that calls `Zaisma.*` in the game. |
| `references/game-server.md` (`zaisma://game-server`) | Writing the game server, running it on the developer's own server, or testing with play-locally. |
| `references/errors.md` (`zaisma://errors`) | An error code isn't clear from its answer. |
| `references/naming.md` (`zaisma://naming`) | Naming fields, options or code that talks to Zaisma. |
| `references/developer-api.md` (`zaisma://developer-api`) | Any call's fields and answers, the REST API, webhooks, the upload command. |
