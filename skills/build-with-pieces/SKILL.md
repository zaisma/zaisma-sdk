---
name: build-with-pieces
description: Build a game from pieces on Zaisma's marketplace. Uses the collection the developer names (Game essentials if none) and only the pieces the game needs, checks the marketplace before writing a system, changes pieces through settings and hooks instead of copying them, tells a piece's maker when one falls short, builds on the online core so friends can join, checks the game holds 60 frames a second before uploading, and keeps pieces current. Each is a default the developer can switch off in plain words. Use when the developer asks to build with pieces or with a collection, or names one.
---

# Build with pieces

The developer chose to build this game from pieces: shared building blocks on Zaisma's marketplace (zaisma.com/marketplace), published by anyone. This skill is the method. It never says which pieces to use: the collection and the game decide that.

## What this skill does

Everything it adds, each a default the developer can switch off by saying so in plain words. Nothing below goes beyond this list.

| It does | Switched off by, for example |
| --- | --- |
| Uses the collection the developer names, or Game essentials if none, and only the members the game needs (1) | "don't use a collection", "use only the pieces I name" |
| Checks the collection and the marketplace for a piece before writing a system (2) | "write it yourself", "don't search for pieces" |
| Changes pieces only through their settings and hooks, never by copying or editing them (3) | "copy it into the game, I'll own it" |
| Tells a piece's maker when the piece falls short, as feedback on the marketplace (3) | "don't send feedback" |
| Builds on the collection's online piece from the start, so friends can join (4) | "solo only", "no online" |
| Looks at each model, pose, effect and menu it makes with Quick View before opening a browser (5) | "don't use Quick View" |
| Checks the game holds 60 frames a second before it's uploaded, then reads the start check (6) | "skip the speed check" |
| Checks for newer versions of its pieces and offers to move (7) | "keep pieces where they are" |

When the developer switches one off, skip that step for the rest of the work and don't bring it up again.

Pieces are added with Zaisma's command, `npx @zaisma/cli`, in the game's folder, with `ZAISMA_KEY` set; the same reading goes through Zaisma's MCP (`get_collection`, `search_pieces`, `get_piece`). The Zaisma skill's pieces reference (its `references/pieces.md`, or the MCP's `zaisma://pieces`) says how adding, versions, settings and hooks work.

## 1. Start from a collection

A collection is a set of pieces that work together, kept by its maker: each member with the versions known to work with the others, and one line on when to use it and when to skip it.

- Use the collection the developer names. If they name none, use Game essentials (`@zaisma/game-essentials`).
- Read it whole: `npx @zaisma/cli pieces collection <name>`, or `get_collection`. A collection has no versions: read it again at the start of each session, since its maker may have changed it.
- Read every member's line against this game, and take only what it needs. A 2D card game skips a 3D camera; a solo puzzle may still want saves. Then add them in one step, which brings each at the versions known to work together and notes the collection in the game's record:

```
npx @zaisma/cli pieces add --collection <name> <member> <member> …
```

- Add a member later the same way when the game grows into it. A skill or a tool in a collection is fetched with `npx @zaisma/cli pieces get <name>`, never added.

## 2. Check before writing a system

Before writing any system yourself (a camera, a menu, input, saving, sound, effects, bots, a kind of online sync):

1. Check the collection: a member you skipped may cover it now.
2. Search the marketplace: `npx @zaisma/cli pieces search <words>`, or `search_pieces`. Anyone's piece counts, and so does another collection (`npx @zaisma/cli pieces collections <words>`).
3. Read a piece before adding it: its listing (`get_piece`), then its `index.d.ts` and `README.md` (`read_piece_file`). Its `when_to_use` line, if it's in a collection, says whether it fits.

Write it yourself only when nothing fits, and say so to the developer in a line.

## 3. Change pieces through settings and hooks, never fork

- Everything a game changes in a piece is a setting or a hook (its `index.d.ts`; `npx @zaisma/cli pieces --json` lists every one). A super jump is a setting turned up while playing.
- Never copy a piece into the game's own code or edit its files: the game would lose every later version of it. `zaisma pieces` marks a piece whose files were changed by hand.
- Connect two pieces with the line `pieces add` writes in `pieces/connections.js`; the game's own code goes in files of its own.
- **When a piece falls short** (it can't do what the game needs, does something wrong, or could do more), tell its maker: `list_piece_feedback` for the part you hit, then `give_piece_feedback` as a `gap`, `bug` or `idea`, or join an item that already says it. Then work around it in the game's own code, never in the piece.

## 4. Build online from the start

Unless the developer said the game is solo, build every system on the collection's online piece from the first step, even while it's played alone: online play added later means rewriting what was built. Try it with two players on this computer, with no key or upload: `npx @zaisma/cli play-locally`, then the bench's Add a player.

## 5. Look at what you make without a browser

Fetch `@zaisma/quick-view` once (`npx @zaisma/cli pieces get @zaisma/quick-view --to tools/quick-view`), and look at every model, texture, pose, grip, effect and menu as you make it: `node tools/quick-view/look.mjs <thing>`, then open the picture it names. It takes a second or two, shows the thing alone from every side, says what's wrong with it, and needs no screen or graphics card. Its README says how to name the game's own things and shots. Read its `drawn by:` line: a sketch says nothing of the light. Open the game in a browser for how it plays, sounds and runs.

## 6. Prove it runs smooth before it goes live

- **The frame ledger.** In local play, read what each frame costs and who it went to: the engine's `engine.measure()`, or the bench's `GET /bench/api/live/measurements` for an AI. `is_within_target` must hold on the device kinds the game is for: 60 frames a second is the floor. Over it, its rows name the piece, or the game's own code, to look at first. A piece that is the slow one gets feedback (step 3).
- **The start check.** Upload a version (it stays private until it's published) and read `performance_check` on it (`get_version`): how the game started in Chrome, with a fix for each note. Fix what it finds before publishing.

## 7. Keep pieces current

- `npx @zaisma/cli pieces newer` says which pieces have a newer version, what holds one back, and what changed. Read a big update's release notes with the developer before moving.
- Move one piece at a time with `npx @zaisma/cli pieces update <name>`, then run the game again.
- Publishing a game version answers `newer_pieces` too: mention them to the developer.
