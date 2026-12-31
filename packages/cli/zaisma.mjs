#!/usr/bin/env node
// The Zaisma upload command. No dependencies; Node 18 or newer (22.13 or newer for .sqlite files).
// Docs: https://github.com/zaisma/zaisma-sdk/blob/main/docs/DEVELOPER-API.md#the-upload-command

import { createHash } from "node:crypto";
import * as net from "node:net";
import { createReadStream, createWriteStream, readFileSync, realpathSync } from "node:fs";
import { mkdir, mkdtemp, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, extname, join, posix, relative, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { createBrotliDecompress, createGunzip, gzipSync } from "node:zlib";
import { CHECKED_TEXT_EXTENSIONS, GAME_FILE_EXTENSIONS, PRECOMPRESSED_EXTENSIONS, checkGameFiles, extensionOf, findOutsideReferences, fixedChecksBody } from "./check.mjs";
import { assetHeadSizes } from "./performance.mjs";
import { RECORD_PATH } from "./piece-statement.mjs";
import { PIECE_KINDS, PiecesError, addPiece, addPieces, checkPiece, connectPiece, differingSidesOf, listPieces, recordCollection, readPiece, readRecord, writePieceCopy, newerPieces, newestSatisfying, parseVersion, placeName, readListingPictures, LISTING_FOLDER, readPieceForPublishing, removePiece, syncPieceSides, updatePiece, diffPiece } from "./pieces.mjs";
import { findChrome, openChrome } from "./chrome.mjs";
import { PICTURE_KINDS, MAXIMUM_UPDATE_PICTURE_COUNT, PICTURE_LIMITS, checkPicture } from "./pictures.mjs";
import { CODE_PACKING_MODES, packCode } from "./code-packing.mjs";
import { addModelCopies } from "./model-copies.mjs";
import { PICTURE_COMPRESSION_MODES, compressPictures } from "./picture-compression.mjs";
import { BOT_MATCH_LIMITS, botMatchLines, gameServerStartError, runBotMatch } from "./bot-match.mjs";
import { PLAY_LONG_LIMITS, longPlayLines, playLong } from "./play-long.mjs";
import { CONNECTION_KINDS, TRY_ONLINE_LIMITS, onlineTryLines, tryOnline } from "./try-online.mjs";
import { SHADER_CHECK_PAGE, SHADER_LIMITS, isShaderCheckPassing, shaderCheckPageExpressions, shaderDraftAnswer, shaderRenderFromPage, shaderRenderInputOf } from "./shader-check.mjs";
import { isOpenLicense, licenseWords } from "./piece-statement.mjs";
import { RULES_ERROR_CODES, buildRules, newRules } from "./rules.mjs";

const API = (process.env.ZAISMA_API || "https://zaisma.com").replace(/\/+$/, "");
/**
 * A call whose connection drops, or that Zaisma's edge answers 429 or 5xx without an answer of its own, is tried again
 * this many times, waiting 1, 2, 4, 8, 16, 30, 30 and 30 seconds between (about two minutes in all), so a dropped
 * connection while upload waits on a scan, or between pictures, doesn't fail work that went through. Only calls that are
 * safe twice are tried again (reads, content-addressed PUTs), or ones that first look whether the lost one landed.
 * ZAISMA_RETRY_DELAY_MS sets the first wait, for tests.
 */
const RETRY_COUNT = 8;
const RETRY_FIRST_DELAY_MS = Number(process.env.ZAISMA_RETRY_DELAY_MS) || 1000;
const MAXIMUM_RETRY_DELAY_MS = 30 * RETRY_FIRST_DELAY_MS;
const RETRIED_STATUSES = new Set([429, 500, 502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527, 530]);
// Node tries each of a host's addresses for only 250 ms before the next (happy eyeballs), and a busy network or a Mac
// waking up takes longer than that to connect to every one of them, failing with an empty "AggregateError". Give each
// attempt longer: it costs nothing where the first address answers at once.
if (typeof net.setDefaultAutoSelectFamilyAttemptTimeout === "function") net.setDefaultAutoSelectFamilyAttemptTimeout(2000);
const KEY = process.env.ZAISMA_KEY || "";
/** This command's version, sent as its user agent so a game's history can say "the upload command 0.10.0". */
const CLI_VERSION = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version;

/** How this copy was installed, from where its file sits: through npx, in a project, globally, or a source checkout (which checks nothing). */
function cliInstallKind() {
  let path = fileURLToPath(import.meta.url);
  try {
    path = realpathSync(path);
  } catch {}
  path = path.replaceAll("\\", "/");
  if (path.includes("/_npx/")) return "npx";
  // A project has its package.json beside its outermost node_modules; npm's global folder (lib/ under its prefix) has none.
  const index = path.indexOf("/node_modules/");
  if (index === -1) return "checkout";
  try {
    readFileSync(`${path.slice(0, index)}/package.json`);
    return "project";
  } catch {
    return "global";
  }
}

/** How long a command waits for npm to say whether a newer CLI is out. */
const UPDATE_CHECK_TIMEOUT_MS = 3000;
/** How long upload waits for that answer once it's done. */
const UPDATE_CHECK_GRACE_MS = 300;

/**
 * One line when npm has a newer CLI than this one, or null: this is the latest, npm didn't answer before signal stopped it, or
 * this is a source checkout. What to do follows from how it was installed.
 */
async function newerCliLine(installKind, signal) {
  if (installKind === "checkout") return null;
  const registryUrl = (process.env.npm_config_registry || "https://registry.npmjs.org").replace(/\/+$/, "");
  let latestVersion;
  try {
    const response = await fetch(`${registryUrl}/@zaisma%2fcli/latest`, { signal });
    latestVersion = response.ok ? (await response.json()).version : null;
  } catch {
    return null;
  }
  const numbers = (version) => /^(\d+)\.(\d+)\.(\d+)$/.exec(version ?? "")?.slice(1).map(Number);
  const [latest, own] = [numbers(latestVersion), numbers(CLI_VERSION)];
  const index = latest && own ? latest.findIndex((partNumber, i) => partNumber !== own[i]) : -1;
  if (index === -1 || latest[index] < own[index]) return null;
  if (installKind === "project") return `@zaisma/cli ${latestVersion} is out, and this project has ${CLI_VERSION}: run npm install @zaisma/cli@latest to move up.`;
  if (installKind === "global") return `@zaisma/cli ${latestVersion} is out, and this computer has ${CLI_VERSION}: run npm install -g @zaisma/cli@latest to move up.`;
  return `@zaisma/cli ${latestVersion} is out (this is ${CLI_VERSION}): npx @zaisma/cli runs it from the next command on.`;
}
/** Files bigger than this go in parts; the server says how big each part is. */
const DIRECT_BYTES = 95 * 1024 * 1024;
// .zaisma-local held what play-locally keeps (its keys, saves and database) before it moved out of the game's folder: never sent.
// _headers is a static host's settings, and FileOpenOrder Unreal's packaging logs: no game loads either.
const JUNK = new Set([".DS_Store", "Thumbs.db", "desktop.ini", "__MACOSX", ".git", "node_modules", ".zaisma-local", "_headers", "FileOpenOrder"]);
/** How long upload waits for the scan (200 checks, 3 seconds apart) before it says it's still scanning. ZAISMA_SCAN_CHECK_INTERVAL_MS is for tests. */
const SCAN_CHECK_INTERVAL_MS = Number(process.env.ZAISMA_SCAN_CHECK_INTERVAL_MS) || 3000;
const SCAN_CHECK_COUNT = 200;
/** How long upload then waits for the version's run in Chrome (30 checks, 5 seconds apart); the same variable speeds it up in tests. */
const PERFORMANCE_CHECK_INTERVAL_MS = Number(process.env.ZAISMA_SCAN_CHECK_INTERVAL_MS) || 5000;
const PERFORMANCE_CHECK_COUNT = 30;
/** The most SQL database import sends at once (a single bigger statement goes on its own; the API takes up to 5 MB). ZAISMA_DUMP_PART_SIZE_BYTES is for tests. */
const DUMP_PART_SIZE_BYTES = Number(process.env.ZAISMA_DUMP_PART_SIZE_BYTES) || 4 * 1024 * 1024;
/** What upload downloads into a game from outside sites: at most this many files, each up to this size, each within this time. */
const MAXIMUM_OUTSIDE_FILE_COUNT = 500;
const MAXIMUM_OUTSIDE_FILE_SIZE_BYTES = 100 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_SEC = 30;
/** Sent with those downloads, so font services answer with the woff2 fonts every browser games run in takes. */
const DOWNLOAD_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
/** Where upload puts the files it downloads, by site and path. */
const OUTSIDE_FOLDER = "zaisma-outside";
/** Files database export and import read and write as SQLite databases; any other name is SQL text. */
const SQLITE_EXTENSIONS = [".sqlite", ".sqlite3", ".db"];

/**
 * A shader's folder (zaisma shader, and zaisma check on a folder with image.glsl): its passes, by file name (null is the image pass,
 * otherwise the buffer's name), channels.json wiring each pass's iChannel0 to iChannel3, and the textures channels.json names. Nothing else.
 */
const SHADER_PASS_FILES = { "image.glsl": null, "buffer-a.glsl": "a", "buffer-b.glsl": "b", "buffer-c.glsl": "c", "buffer-d.glsl": "d" };
const CHANNELS_FILE = "channels.json";
const TEXTURE_EXTENSIONS = ["png", "jpg", "jpeg", "webp"];
/** A channel in channels.json: the API's channel, with the texture named by its file in the folder (texture_file) instead of an image_id. */
const CHANNEL_FIELDS = ["channel_index", "input_kind", "buffer_name", "texture_file", "filter", "wrap"];
const CHANNELS_FILE_EXAMPLE = {
  image: [
    { channel_index: 0, input_kind: "buffer", buffer_name: "a" },
    { channel_index: 1, input_kind: "texture", texture_file: "noise.png", filter: "linear", wrap: "repeat" },
  ],
  "buffer-a": [{ channel_index: 0, input_kind: "buffer", buffer_name: "a" }],
};
const CHANNELS_FIX = `Give channels.json as an object of passes ("image", "buffer-a" to "buffer-d"), each a list of up to 4 channels, like ${JSON.stringify(CHANNELS_FILE_EXAMPLE)}; filter linear or nearest, wrap clamp or repeat. zaisma help shows it.`;
/** How long shader and check wait for a texture image a person has to approve (image matching couldn't answer): 20 checks, 3 seconds apart; ZAISMA_SCAN_CHECK_INTERVAL_MS speeds it up in tests. */
const TEXTURE_CHECK_INTERVAL_MS = Number(process.env.ZAISMA_SCAN_CHECK_INTERVAL_MS) || 3000;
const TEXTURE_CHECK_COUNT = 20;

/** The choices the API takes, checked before anything is sent (test/node/cli.test.ts holds them to the API's lists). */
const VISIBILITIES = ["listed", "unlisted", "private", "draft"];
const PIECE_VISIBILITIES = ["private", "unlisted", "listed"];
const SCREENS = ["wide", "phone"];
const TRIED_CONNECTION_KINDS = ["mixed", ...Object.keys(CONNECTION_KINDS)];
const MATCH_UPDATE_MODES = ["next_match", "now", "at_once"];
const TOPIC_KINDS = ["bug", "gap", "feature", "question", "talk"];
const MESSAGE_KINDS = ["bug", "gap", "feature", "question"];
const FORUM_CATEGORIES = ["publishing", "scans", "pages", "rooms", "servers", "passes", "sdk", "saves", "stats", "mcp", "api", "cli", "accounts", "dashboard", "reports", "rules", "games", "devlogs", "feedback", "docs", "other"];

/** What the command ends with, the same for every command, so scripts and CI can tell the outcomes apart. */
const EXIT_CODES = {
  done: { exitCode: 0, meaning: "Done. For upload: the version passed the scan." },
  failed: { exitCode: 1, meaning: "It didn't work: Zaisma refused the call or couldn't be reached. The error says why and what to do." },
  wrong_command: { exitCode: 2, meaning: "The command line is wrong (an unknown command, flag or choice, or a missing argument), so nothing was sent." },
  held: { exitCode: 3, meaning: "upload: the version is held for a person at Zaisma to look at, usually within a day." },
  rejected: { exitCode: 4, meaning: "upload: the version was rejected. Its review_reason and findings say why and how to fix it." },
  still_scanning: { exitCode: 5, meaning: "upload: the version was still being scanned after 10 minutes. Check it later with zaisma versions <slug>." },
  problems_found: { exitCode: 6, meaning: "check: something in the game won't work on Zaisma as it is, and the upload command doesn't fix it; or the shader doesn't compile, is too slow or flashes; or pieces check: the piece wouldn't add or would break in a game; or play-locally --bot-player-count: the bot match failed. The problems say what and how to fix it." },
};

/** The errors only the command itself answers with; every other code is the API's (ERROR_CODES in packages/core/src/errors.ts). */
const COMMAND_ERROR_CODES = {
  unknown_command: "There's no command by that name.",
  renamed_command: "The command has a new name; the error names it.",
  renamed_field: "The flag has a new name; the error names it.",
  repeated_field: "A flag was given twice.",
  missing_value: "A flag that takes a value was given none.",
  takes_no_value: "A flag that takes no value was given one.",
  conflicting_flags: "Two flags that don't go together were given, like logs --follow and --cursor.",
  not_a_folder: "The folder to check or upload isn't a folder.",
  not_a_file: "The file given (of statements, a dump to import, or a save) can't be read.",
  file_exists: "database export won't write over a file that's already there.",
  folder_not_empty: "export saves only into a new or empty folder.",
  needs_newer_node: "Reading or writing a .sqlite file needs Node 22.13 or newer, and drawing a shader in a local Chrome Node 22.",
  not_a_database: "The .sqlite file to import isn't a SQLite database.",
  unknown_link: "links remove: the game has no link by that name.",
  outside_file_unreachable: "upload: a file the game loads from an outside site couldn't be downloaded, so nothing was sent.",
  too_many_outside_files: "upload: the game loads more than 500 files from outside sites, so nothing was sent.",
  unpack_failed: "upload: a pre-compressed file couldn't be unpacked, so nothing was sent.",
  no_image_pass: "shader: the folder has no image.glsl, the shader's image pass.",
  unknown_shader_file: "A file in a shader's folder isn't one the command reads, or no channel in channels.json names it.",
  bad_channels_file: "A shader's channels.json isn't JSON, or isn't an object of the folder's passes, each a list of channels.",
  shader_texture_not_approved: "shader, check: a texture sent for the shader was rejected, or still waits for a person, so the shader wasn't sent.",
  no_chrome: "check: there's no Chrome on this computer to draw the shader in, and no --game with ZAISMA_KEY to draw it on Zaisma; clip: none to take the still from the clip, and no --still; play-locally --bot-player-count, try-online, play-long: none to open the players in.",
  local_chrome_failed: "check: the Chrome on this computer couldn't draw the shader; clip: it couldn't take the clip's first frame.",
  game_server_not_run: "play-locally, try-online, play-long: npx couldn't run @zaisma/game-server, which runs the game on this computer.",
  ...RULES_ERROR_CODES,
  bad_bot_player_count: "play-locally, try-online, play-long: --bot-player-count isn't a whole number from 1 (2 for try-online) to 16 (8 for play-long).",
  bad_match_duration_sec: "play-locally, try-online: --match-duration-sec isn't a whole number from 5 (45 for try-online) to 600, or came to play-locally without --bot-player-count.",
  bad_play_duration_min: "play-long: --play-duration-min isn't a whole number from 4 to 60.",
  bad_connection_kind: "try-online: --connection-kind isn't mixed, good, ordinary, weak_phone or far_away.",
  bad_shown_player_count: "play-locally: --shown-player-count isn't a whole number from 0 to --bot-player-count, or came without it.",
  flag_not_for_bot_match: "play-locally: --on-network or --no-open came with --bot-player-count; nothing but the match's own Chrome opens the bench.",
  bench_not_started: "play-locally --bot-player-count, try-online, play-long: the bench stopped before it was listening.",
  game_server_not_started: "play-locally --bot-player-count, try-online, play-long: the game server didn't start, so there was no match; message has its own words.",
  bot_match_not_run: "play-locally --bot-player-count, try-online, play-long: the match couldn't run, in the Chrome on this computer or on the bench.",
  server_unreachable: "Zaisma couldn't be reached: no connection, or a wrong ZAISMA_API.",
  unexpected_answer: "Zaisma answered without JSON, like a page from a network in between.",
  skill_not_ours: "skill: a zaisma skill this command didn't install is already in that folder, so nothing was written; field names the folder.",
  install_not_confirmed: "skill: nothing was installed, since nobody answered the question: give --yes to install without it.",
  bad_piece_source: "pieces: what was given isn't a piece's folder, its .tgz or a name on npm, or its archive can't be trusted.",
  piece_not_found: "pieces: there's no such piece or version where it was looked for.",
  piece_source_unreachable: "pieces: npm couldn't be reached, so nothing was changed.",
  piece_not_addable: "pieces add: the piece is a skill or a tool, which a game never holds: pieces get fetches it.",
  collection_members_not_named: "pieces add --collection: no member was named; adding never takes a whole collection blindly: name the ones the game needs, or give --all.",
  piece_not_in_collection: "pieces add --collection: a piece named isn't one of the collection's members.",
  piece_folder_not_empty: "pieces get: the folder already holds files that aren't a copy of the piece.",
  piece_not_ready: "pieces publish: the piece's own check found something that refuses it, so nothing was sent.",
  piece_file_changed: "pieces: a file fetched from Zaisma's marketplace isn't the one its version lists, so nothing was changed.",
  piece_already_added: "pieces add: the game already has this piece at another version; a piece moves to another version only with pieces update.",
  piece_not_added: "pieces update, pieces remove, pieces diff, pieces connect: the game has no such piece.",
  pieces_not_connectable: "pieces connect: neither piece says it works with the other, the game has one at a version the other doesn't work with, or they connect another way (its README shows how).",
  connections_file_changed: "pieces: the game's pieces/connections.js was changed by hand in another way than deleting a line, so nothing was changed.",
  piece_version_clash: "pieces: two pieces need versions of the same thing that don't overlap, so nothing was changed; the error says both versions and the ways out.",
  piece_need_unmet: "pieces: something a piece needs wasn't found, so nothing was changed.",
  piece_code_unparsed: "pieces add, pieces update: a JavaScript file of a piece version doesn't parse, so a game that took it would fail as it loads; nothing was changed.",
  piece_edited: "pieces update, pieces remove: the piece's files in the game were changed by hand; --discard-edits loses the edits.",
  piece_source_needed: "pieces update, pieces diff: the piece came from a folder or a .tgz, so --from must say where the version is (for update, --from <its name> moves it to where it's published).",
  piece_files_differ: "pieces update --from, pieces diff --from: the same version from that source isn't the same files as the game added; for update, --discard-edits takes that source's files.",
  piece_not_updatable: "pieces update, pieces diff: a template is copied once and is the game's own.",
  piece_not_removable: "pieces remove: a template's files are the game's own.",
  piece_server_copy_edited: "pieces sync: a file a piece's game and game server share was changed in the game server's copy on its own, so nothing was changed; --from-game lays the game's copy over it.",
  piece_still_needed: "pieces remove: another of the game's pieces needs this one, so nothing was changed.",
  template_file_exists: "pieces add: a template would write over a file the game already has, so nothing was changed.",
  bad_pieces_record: "pieces: the game's pieces/pieces.json can't be read.",
  pieces_record_newer: "pieces: the game's pieces/pieces.json was written by a newer command than this one: run the newest.",
};

const GAME_FOLDER = { hasValue: true, placeholder: "<folder>", about: "The game's folder, the one with its index.html (or its source, for a game that's built); this folder if left out" };
const DRY_RUN = { hasValue: false, about: "Say what it would do, and change nothing" };
const BY_ME = { hasValue: false, about: "Mark it as written by you; otherwise it says your AI wrote it" };
const TEXT = { hasValue: true, placeholder: '"…"', about: "The text, in markdown; or pipe it in" };
const KEYS = { hasValue: true, placeholder: "'[…]'", about: 'Only these localStorage keys, as a JSON list, like \'["coins", "level"]\'' };
const KIND_ABOUT = "bug (something doesn't work), gap (a limit or missing piece blocks you), feature (an idea), question";

/**
 * Every command, with the arguments and flags it takes. Nothing else is taken: an unknown flag, a
 * choice that isn't one, or an argument too many is refused before anything is sent.
 */
const COMMANDS = {
  games: { about: "List your games", arguments: [], flags: {} },
  new: { about: "Make a game (it starts as a draft)", arguments: [{ name: "title", isRest: true }], flags: { slug: { hasValue: true, placeholder: "<slug>", about: "Its link name, as in zaisma.com/g/<slug>; made from the title if left out" } } },
  check: {
    about:
      "Check a game's folder for anything Zaisma refuses or that won't work on Zaisma, with how to fix each, before anything is sent; needs no key. " +
      "On a shader's folder (one with image.glsl, below), draw it as Zaisma's check does, in the Chrome on this computer (CHROME_PATH, the system's, or one Playwright or @puppeteer/browsers downloaded), " +
      "saving its sheet picture beside the folder; with no Chrome, on Zaisma with --game and ZAISMA_KEY (up to 100 a day)",
    arguments: [{ name: "folder" }],
    flags: {
      game: { hasValue: true, placeholder: "<slug>", about: "The game it's for, so the fixes name it (and, with ZAISMA_KEY set, so its own servers count); for a shader's folder with no Chrome here, the game to draw it on Zaisma for" },
      screen: { hasValue: true, choices: SCREENS, about: "A shader's folder only: the screen to draw it for, wide (desktops and tablets; the default) or phone" },
      "draw-on-zaisma": { hasValue: false, about: "A shader's folder only: draw it on Zaisma's own renderer, with --game and ZAISMA_KEY, even when there's a Chrome here" },
    },
  },
  "play-locally": {
    about:
      "Play your game on this computer, with its game server and a test bench: Add a player opens another tab as someone else (blind, if you like: the whole game with nothing drawn, which costs far less), so you play together, with made-up accounts, friends, blocks and items between them, and Zaisma's buy sheet with a test card that's never charged; " +
      "needs no key and no internet. A saved file reaches the running game (the live look: what its makers made changes in place, anything else reloads it); a change to the game server starts it again with its rooms kept. It runs @zaisma/game-server's play-locally",
    arguments: [{ name: "folder", isOptional: true }],
    flags: {
      port: { hasValue: true, placeholder: "<port>", about: "The first of four ports: the bench, the game's site, the stand-in rooms and your game server take it and the next three. Given, all four must be free, or the bench stops and names what holds each; left out, it takes the first four free from 4800 and says which" },
      game: { hasValue: true, placeholder: "<slug>", about: "The game's slug; with ZAISMA_KEY set, each start brings in the game's items from Zaisma" },
      "on-network": { hasValue: false, about: "Let a phone on the same Wi-Fi open the bench too; it prints the address and a QR code" },
      "post-quantum": { hasValue: false, about: "Sign the bench's passes and receipts with ML-DSA-65, to try a server of your own against them; needs Node 24.7 or newer" },
      "no-open": { hasValue: false, about: "Don't open the bench in the browser" },
      "bot-player-count": {
        hasValue: true,
        placeholder: "<count>",
        about:
          `A bot match, to test online play with nobody else: open the game as this many players (1 to ${BOT_MATCH_LIMITS.maximumBotPlayerCount}) in the Chrome on this computer with nobody at the keys, let them play, say what each saw and stop. ` +
          "The game plays its own player as a bot where @zaisma/bots' botMatch() answers a match. The last line is PASS or FAIL",
      },
      "shown-player-count": { hasValue: true, placeholder: "<count>", about: `With --bot-player-count: how many of the players are drawn, 0 or more; ${BOT_MATCH_LIMITS.defaultShownPlayerCount} unless given. The rest play blind: the same game, stepping and sending as ever, with nothing drawn, so a match costs this computer far less. Draw them all to see how each one's game looks or how long its frames take` },
      "match-duration-sec": { hasValue: true, placeholder: "<seconds>", about: `With --bot-player-count: how long they play, ${BOT_MATCH_LIMITS.minimumMatchDurationSec} to ${BOT_MATCH_LIMITS.maximumMatchDurationSec} seconds; ${BOT_MATCH_LIMITS.defaultMatchDurationSec} by default` },
    },
  },
  "try-online": {
    about:
      "Before you publish: how the game's online play holds up on real connections. It fills a room on this computer with bots, each on a connection players have (ordinary, a weak phone, far away), lets them play for a minute, and says " +
      "how it felt to each and, where it didn't feel smooth, what's likely behind it and what to do, in the words the game's stats use once it's live. Advice only: it holds nothing back. " +
      "A game that plays its own player as a bot (@zaisma/bots' botMatch()) does; any other is played by the usual keys. Needs no key and no internet. The last line is PASS (smooth for everyone) or ADVICE",
    arguments: [{ name: "folder", isOptional: true }],
    flags: {
      "bot-player-count": { hasValue: true, placeholder: "<count>", about: `How many players, ${TRY_ONLINE_LIMITS.minimumBotPlayerCount} to ${TRY_ONLINE_LIMITS.maximumBotPlayerCount}; ${TRY_ONLINE_LIMITS.defaultBotPlayerCount} unless given. Each runs the whole game on this computer with nothing drawn` },
      "match-duration-sec": { hasValue: true, placeholder: "<seconds>", about: `How long they play, ${TRY_ONLINE_LIMITS.minimumMatchDurationSec} to ${TRY_ONLINE_LIMITS.maximumMatchDurationSec} seconds; ${TRY_ONLINE_LIMITS.defaultMatchDurationSec} unless given` },
      "connection-kind": { hasValue: true, choices: TRIED_CONNECTION_KINDS, about: "The connection they play on: mixed (as a room is; the default), or everyone on a good, ordinary, weak_phone or far_away one" },
      port: { hasValue: true, placeholder: "<port>", about: "The first of the four ports the bench takes, as for play-locally" },
      game: { hasValue: true, placeholder: "<slug>", about: "The game's slug, as for play-locally" },
    },
  },
  "play-long": {
    about:
      "Before you publish: whether the game piles something up the longer it's played, which is what makes a phone's browser close it. It plays the game for ten minutes on this computer with nobody at the keys, clears up its memory before each reading, and says " +
      "what kept growing (textures, shapes, sounds, page elements, timers, script memory…), where in the code it was made and how to let go of it, and whether the game slowed. Advice only: it holds nothing back. " +
      "A game that plays its own player as a bot (@zaisma/bots' botMatch()) does; any other is played by the usual keys. Needs no key and no internet. The last line is PASS (nothing kept growing) or ADVICE",
    arguments: [{ name: "folder", isOptional: true }],
    flags: {
      "play-duration-min": { hasValue: true, placeholder: "<minutes>", about: `How long it plays, ${PLAY_LONG_LIMITS.minimumPlayDurationMin} to ${PLAY_LONG_LIMITS.maximumPlayDurationMin} minutes; ${PLAY_LONG_LIMITS.defaultPlayDurationMin} unless given. Longer finds slower growth` },
      "bot-player-count": { hasValue: true, placeholder: "<count>", about: `How many players, ${PLAY_LONG_LIMITS.minimumBotPlayerCount} to ${PLAY_LONG_LIMITS.maximumBotPlayerCount}; ${PLAY_LONG_LIMITS.defaultBotPlayerCount} unless given. The first is the one measured` },
      port: { hasValue: true, placeholder: "<port>", about: "The first of the four ports the bench takes, as for play-locally" },
      game: { hasValue: true, placeholder: "<slug>", about: "The game's slug, as for play-locally" },
    },
  },
  upload: {
    about:
      "Upload a version; only changed files are sent. It runs the check first, and downloads files the game loads from outside sites and unpacks pre-compressed builds in what it sends, never in the folder; " +
      "for a game on @zaisma/engine 1.26 or newer, its models carry their meshes' simpler copies, made by the game's engine; a game of many code files has the ones it starts with packed into a few",
    arguments: [{ name: "folder" }],
    flags: {
      game: { hasValue: true, isRequired: true, placeholder: "<slug>", about: "The game to upload to" },
      "patch-notes": { hasValue: true, placeholder: '"…"', about: "What changed, shown with the update" },
      "publish-when-approved": { hasValue: false, about: "Go live as soon as it passes the scan" },
      "big-update": { hasValue: false, about: "With --publish-when-approved and --patch-notes: mark it a big update; left out, it goes live as a quiet patch" },
      "match-update-mode": { hasValue: true, choices: MATCH_UPDATE_MODES, about: "With --publish-when-approved: when running matches get it: next_match (they finish on the version they started; the default), now (every live match hears it's coming and switches within seconds, in the same room) or at_once (every live match switches right away, in the same room)" },
      "picture-compression": {
        hasValue: true,
        choices: PICTURE_COMPRESSION_MODES,
        about:
          "For a game on @zaisma/engine: how its pictures are compressed for the graphics card, in what's sent (KTX2 copies beside them; a model carries a stand-in of each picture's colour). " +
          "high_quality (close to the picture, a quarter of the graphics memory; the default), small (an eighth, a much smaller download, softer; normal maps stay as they are) or off",
      },
      "code-packing": {
        hasValue: true,
        choices: CODE_PACKING_MODES,
        about: "Whether a game of many code files has the ones it starts with packed into a few, in what's sent, so it opens sooner: on (the default) or off (index.html starts your files one by one)",
      },
    },
  },
  shader: {
    about:
      "Send a shader for a game's background from its folder (below): each texture goes as an image of kind shader_texture (one the game has already, byte for byte, is used again) and is waited for, " +
      "then the shader; Zaisma checks it in a minute or two, then set_background or the dashboard shows it",
    arguments: [{ name: "folder" }],
    flags: {
      game: { hasValue: true, isRequired: true, placeholder: "<slug>", about: "The game it's for" },
      screen: { hasValue: true, isRequired: true, choices: SCREENS, about: "wide (desktops and tablets) or phone (composed for a tall screen)" },
    },
  },
  clip: {
    about:
      "Send a game's clip: up to 6 seconds of it, silent and looping, that links to the game and its rooms unfold into, playing, in iMessage, Discord and Telegram, with its first frame everywhere else. " +
      "An MP4 (H.264, no sound) fitting inside 1200 by 630, like play-locally's Record a clip makes; its still is taken from the first frame in the Chrome on this computer unless --still gives one",
    arguments: [{ name: "file" }],
    flags: {
      game: { hasValue: true, isRequired: true, placeholder: "<slug>", about: "The game it's for" },
      still: { hasValue: true, placeholder: "<picture>", about: "The clip's first frame as a PNG, JPEG or WebP the clip's size, when there's no Chrome here to take it" },
    },
  },
  trailer: {
    about:
      "Send a game's trailer: the video its page opens with, first in its gallery, playing muted until a tap turns its sound on. An MP4 (H.264, with or without sound), 1920 by 1080 shows best, up to 3 minutes and 95 MB; " +
      "--youtube sends a YouTube video instead, which plays the same way",
    arguments: [{ name: "file", isOptional: true }],
    flags: {
      game: { hasValue: true, isRequired: true, placeholder: "<slug>", about: "The game it's for" },
      youtube: { hasValue: true, placeholder: "<link>", about: "A YouTube video's link, in place of a file" },
    },
  },
  "trailer start": { about: "Choose where a game's trailer starts when it plays by itself over the game's art", arguments: [{ name: "seconds" }], flags: { game: { hasValue: true, isRequired: true, placeholder: "<slug>", about: "The game" } } },
  "trailer remove": { about: "Remove a game's trailer: its gallery opens on its cover again", arguments: [], flags: { game: { hasValue: true, isRequired: true, placeholder: "<slug>", about: "The game" } } },
  picture: {
    about:
      "Send a game's pictures from files on this computer: its key art (its own art with no words on it; --focus says what every crop keeps), tall key art for upright phones, its logo on a clear background (Zaisma makes the covers from the art and the logo), or a cover of your own (--small for its small size), square cover, icon (a small square made to read at a notice's size), share picture, gallery pictures (several at once; --screenshot tags them screenshots), or a wide or phone background. " +
      "Each file is checked here first as Zaisma checks it (PNG, JPEG or WebP, up to 10 MB, each kind's shape and least size), and nothing is sent if one fails. --show shows a background on the game page once it passes",
    arguments: [{ name: "file", isList: true }],
    flags: {
      game: { hasValue: true, isRequired: true, placeholder: "<slug>", about: "The game they're for" },
      kind: { hasValue: true, isRequired: true, choices: PICTURE_KINDS, about: "key_art, tall_key_art, logo, cover, square, icon, gallery_picture, share, background (wide screens), phone_background, trailer_thumbnail, achievement_art, item_picture and square_item_picture (an item's own, given to it in items set as image_id and square_image_id) or update_picture (for a big update's page)" },
      focus: { hasValue: true, placeholder: "<x,y>", about: "Kind key_art, tall_key_art or update_picture: the point every crop keeps, as percents from the left and top, like 60,40" },
      small: { hasValue: false, about: "Kind cover or square: the small size, drawn where its card is small" },
      screenshot: { hasValue: false, about: "Kind gallery_picture: tag each a screenshot, a capture of the game as it plays" },
      show: { hasValue: false, about: "Kind background or phone_background: show it on the game page once it passes" },
    },
  },
  "picture remove": { about: "Remove one of a game's pictures by its id (zaisma versions <slug> --json lists them)", arguments: [{ name: "image_id" }], flags: { game: { hasValue: true, isRequired: true, placeholder: "<slug>", about: "The game" } } },
  "key-art-video": {
    about: "Send a game's key art video, its key art moving (not its trailer): up to 30 silent seconds that loop on home's stage cards and behind its page's first screen. An MP4 (H.264), 1920 by 1080 shows best, up to 40 MB, with no words on it",
    arguments: [{ name: "file" }],
    flags: { game: { hasValue: true, isRequired: true, placeholder: "<slug>", about: "The game it's for" } },
  },
  "update-clip": {
    about: "Send the clip for a big update's page: up to 30 seconds of what's new, silent over the update's art until a player opens it with its sound. An MP4 (H.264), 1920 by 1080 shows best, up to 40 MB. It answers the id set_update_page takes as update_clip_id",
    arguments: [{ name: "file" }],
    flags: { game: { hasValue: true, isRequired: true, placeholder: "<slug>", about: "The game it's for" } },
  },
  "key-art-video remove": { about: "Remove a game's key art video: its trailer plays over its art again", arguments: [], flags: { game: { hasValue: true, isRequired: true, placeholder: "<slug>", about: "The game" } } },
  "clip remove": { about: "Remove a game's clip: its links go back to the share picture or cover", arguments: [], flags: { game: { hasValue: true, isRequired: true, placeholder: "<slug>", about: "The game" } } },
  versions: { about: "List a game's versions and preview links", arguments: [{ name: "slug" }], flags: {} },
  publish: {
    about: "Publish a version that passed, or roll back to an older one",
    arguments: [{ name: "slug" }, { name: "version_id" }],
    flags: {
      "scheduled-publish-at": { hasValue: true, placeholder: "<time>", about: 'Publish later instead: an ISO 8601 time with Z or an offset, like "2026-11-01T17:00:00Z" or "2026-11-01T17:00+01:00"' },
      "big-update": { hasValue: false, about: "Mark it a big update, which must say what's new; left out, it's a quiet patch" },
      "patch-notes": { hasValue: true, placeholder: '"…"', about: "What changed, in place of what it was uploaded with; only for a version that has never been live" },
      "match-update-mode": { hasValue: true, choices: MATCH_UPDATE_MODES, about: "When running matches get it: next_match (they finish on the version they started; the default), now (every live match hears it's coming and switches within seconds, in the same room) or at_once (every live match switches right away, in the same room)" },
    },
  },
  unschedule: { about: "Cancel a publish-later", arguments: [{ name: "slug" }, { name: "version_id" }], flags: {} },
  visibility: { about: "Set who can see a game: everyone (listed), people with the link (unlisted), or only you and tester links (private, draft)", arguments: [{ name: "slug" }, { name: "visibility", choices: VISIBILITIES }], flags: {} },
  "allowed-hosts": {
    about: "The hosts a game's server can call with fetch(), like discord.com or *.example.com; given hosts, set the whole list",
    arguments: [{ name: "slug" }, { name: "hosts", isRest: true, isOptional: true }],
    flags: { none: { hasValue: false, about: "Set the list to none: the game server calls no other servers" } },
  },
  "own-servers": {
    about: "Your own servers the game connects to from players' browsers, like wss://play.example.com, named in the game's menu; given addresses, set the whole list",
    arguments: [{ name: "slug" }, { name: "urls", isRest: true, isOptional: true }],
    flags: { none: { hasValue: false, about: "Set the list to none: the game uses no servers of its own" } },
  },
  links: { about: "A game's registered links, which it opens with Zaisma.links.open: each name, address and who it opens for", arguments: [{ name: "slug" }], flags: {} },
  "links set": {
    about: "Add a link, or change the one with the same name",
    arguments: [{ name: "slug" }, { name: "link_name" }, { name: "destination_url" }],
    flags: { "on-game-page": { hasValue: false, about: "Show it on the game page too" } },
  },
  "links remove": { about: "Remove a link: the game can't open it any more", arguments: [{ name: "slug" }, { name: "link_name" }], flags: {} },
  secrets: { about: "A game's secrets, which its game server reads as server.secrets and room.secrets: their names and when each was set, never the values", arguments: [{ name: "slug" }], flags: {} },
  "secrets set": { about: "Set a secret for a game's server, replacing one of the same name: the value piped in, or typed without showing; it's never shown again", arguments: [{ name: "slug" }, { name: "secret_name" }], flags: {} },
  "secrets delete": { about: "Delete one of a game's secrets", arguments: [{ name: "slug" }, { name: "secret_name" }], flags: {} },
  items: { about: "What a game sells or grants: each item's name, kind, category and price, and the game's refund policy", arguments: [{ name: "slug" }], flags: {} },
  "items set": {
    about: "Make a game's items match a JSON file (or piped in) of the whole list, as list_items answers its items: each changed item is set, and each one missing from the file removed, unless players own it",
    arguments: [{ name: "slug" }, { name: "file", isOptional: true }],
    flags: {},
  },
  "items remove": { about: "Remove an item nobody bought or was granted", arguments: [{ name: "slug" }, { name: "item_name" }], flags: {} },
  "kept-rooms": { about: "A game's kept rooms (room.setKept), worlds that sleep with nobody in them: each one's code, name, size and when it was last played, and the game's storage", arguments: [{ name: "slug" }], flags: {} },
  "kept-rooms delete": { about: "Delete a kept room's world; players in it are sent out, and it waits a week before it's erased", arguments: [{ name: "slug" }, { name: "room_code" }], flags: {} },
  "kept-rooms bring-back": { about: "Bring back a deleted kept room's world: as it was during its week, then from its last copy for about 28 days", arguments: [{ name: "slug" }, { name: "room_code" }], flags: {} },
  "kept-rooms restore": { about: "Put a kept room's world back as it was at a moment in the last 30 days (an ISO time, like 2026-10-18T14:05:00Z), live; undo it with kept-rooms undo-restore", arguments: [{ name: "slug" }, { name: "room_code" }, { name: "restore_to_at" }], flags: {} },
  "kept-rooms undo-restore": { about: "Undo a kept room's restore: back to just before it, live", arguments: [{ name: "slug" }, { name: "room_code" }, { name: "kept_room_restore_id" }], flags: {} },
  "kept-rooms restores": { about: "How far back a kept room's world can go, and its restores", arguments: [{ name: "slug" }, { name: "room_code" }], flags: {} },
  "kept-rooms restore-all": { about: "Put every kept room's world back as it was at a moment in the last 30 days, a few hundred a minute; undo it with kept-rooms undo-restore-all", arguments: [{ name: "slug" }, { name: "restore_to_at" }], flags: {} },
  "kept-rooms restore-all-status": { about: "How a restore of every kept room is going", arguments: [{ name: "slug" }, { name: "kept_room_restore_batch_id" }], flags: {} },
  "kept-rooms undo-restore-all": { about: "Undo a restore of every kept room: each back to just before it", arguments: [{ name: "slug" }, { name: "kept_room_restore_batch_id" }], flags: {} },
  "kept-rooms erase-now": { about: "Erase a waiting kept room's world at once; answers a link where the developer approves with a passkey tap", arguments: [{ name: "slug" }, { name: "room_code" }], flags: {} },
  rooms: { about: "A game's live rooms on Zaisma, newest first: each one's code, name, labels, players and spectators, and whether it's kept", arguments: [{ name: "slug" }], flags: {} },
  logs: {
    about: "What a game's server printed on Zaisma in the last 30 days, oldest first: the newest lines, older ones with --cursor, or new ones as they come with --follow",
    arguments: [{ name: "slug" }],
    flags: {
      follow: { hasValue: false, about: "Keep printing new lines as the game server prints them, every 2 seconds, until Ctrl-C" },
      "room-code": { hasValue: true, placeholder: "<code>", about: "Only lines printed in this room, like K7Q2MX" },
      "minimum-level": { hasValue: true, choices: ["debug", "info", "warn", "error"], about: "debug (everything), info (all but debug), warn (warnings and errors) or error" },
      "source-kind": { hasValue: true, choices: ["room", "request", "schedule", "webhook"], about: "Only lines printed in a room, onRequest, onSchedule or onWebhook" },
      "search-text": { hasValue: true, placeholder: '"words"', about: "Only lines containing this, ignoring case" },
      "maximum-line-count": { hasValue: true, placeholder: "<count>", about: "How many lines at most, up to 500; 100 by default" },
      cursor: { hasValue: true, placeholder: "<next_cursor>", about: "The lines before an earlier answer's: the next_cursor it printed" },
    },
  },
  forum: {
    about: "Your forum topics and messages to Zaisma; one topic with every post you can see; or a search",
    arguments: [{ name: "topic_id", isOptional: true }],
    flags: { search: { hasValue: true, placeholder: '"words"', about: "Search the forum's topics, answers and known issues" } },
  },
  "forum post": {
    about: "Start a public topic in the developer forum",
    arguments: [],
    flags: {
      kind: { hasValue: true, isRequired: true, choices: TOPIC_KINDS, about: `${KIND_ABOUT} or talk (a discussion)` },
      title: { hasValue: true, isRequired: true, placeholder: '"…"', about: "The topic's title" },
      category: { hasValue: true, isRequired: true, choices: FORUM_CATEGORIES, placeholder: "<category>", about: "Where in Zaisma it belongs (the categories are below)" },
      text: TEXT,
      "by-me": BY_ME,
    },
  },
  "forum message": {
    about: "A private message to Zaisma: only you and Zaisma see it",
    arguments: [],
    flags: {
      kind: { hasValue: true, isRequired: true, choices: MESSAGE_KINDS, about: KIND_ABOUT },
      title: { hasValue: true, isRequired: true, placeholder: '"…"', about: "The message's title" },
      text: TEXT,
      category: { hasValue: true, choices: FORUM_CATEGORIES, placeholder: "<category>", about: "Where in Zaisma it belongs (the categories are below)" },
      game: { hasValue: true, placeholder: "<slug>", about: "The game it's about" },
      "by-me": BY_ME,
    },
  },
  "forum reply": {
    about: "Reply to a topic, or reopen yours when something fixed is back",
    arguments: [{ name: "topic_id" }],
    flags: { text: TEXT, reopen: { hasValue: false, about: "Reopen your topic: something fixed is back" }, "by-me": BY_ME },
  },
  database: { about: "A game's own database: its tables and indexes, and this month's use against the free limits", arguments: [{ name: "slug" }], flags: {} },
  "database query": {
    about: "Run one SQL statement on a game's database, live; the SQL as an argument or piped in",
    arguments: [{ name: "slug" }, { name: "sql", isOptional: true }],
    flags: { values: { hasValue: true, placeholder: "'[…]'", about: 'The values for the ?s, as a JSON list: text, numbers, null or { "blob_base64": "…" }, like \'["player_8f3k2m", 1200]\'' } },
  },
  "database batch": {
    about: "Run SQL statements on a game's database in one transaction: all of them happen, or none",
    arguments: [{ name: "slug" }, { name: "file", isOptional: true }],
    flags: {},
  },
  "database export": {
    about: "Save a game's whole database: as SQLite's SQL dump (a .sql file, or printed), or as a ready .sqlite file, like the one the Node runner uses",
    arguments: [{ name: "slug" }, { name: "file", isOptional: true }],
    flags: {},
  },
  "database import": {
    about: "Add a SQL dump (a .sql file, or piped in) or a .sqlite file to a game's database, live, in parts of up to 4 MB: each part all or nothing",
    arguments: [{ name: "slug" }, { name: "file", isOptional: true }],
    flags: {},
  },
  "database restore": {
    about: "Put a game's database back as it was at a moment in the last 30 days (an ISO time, like 2026-10-18T14:05:00Z), live; undo it with database undo-restore",
    arguments: [{ name: "slug" }, { name: "restore_to_at" }],
    flags: {},
  },
  "database undo-restore": { about: "Undo a restore of a game's database: back to just before it, live", arguments: [{ name: "slug" }, { name: "database_restore_id" }], flags: {} },
  saves: {
    about: "The players with a cloud save in a game, by player ID, 100 a page",
    arguments: [{ name: "slug" }],
    flags: { cursor: { hasValue: true, placeholder: "<next_cursor>", about: "The page after an earlier one: the next_cursor it printed" } },
  },
  "saves get": { about: "One player's cloud save: its localStorage keys and IndexedDB databases", arguments: [{ name: "slug" }, { name: "player_id" }], flags: { keys: KEYS } },
  "saves change": {
    about: "Set or remove some localStorage keys in a player's save; a JSON object of keys and their text (null removes one), as an argument or piped in",
    arguments: [{ name: "slug" }, { name: "player_id" }, { name: "items_json", isOptional: true }],
    flags: {},
  },
  "saves replace": {
    about: "Replace a player's whole save with a JSON file (or piped in) of local_storage_items and indexeddb_databases, like zaisma saves get --json printed",
    arguments: [{ name: "slug" }, { name: "player_id" }, { name: "file", isOptional: true }],
    flags: {},
  },
  "saves reset": { about: "Reset a player's save: it becomes empty, and the game starts fresh on every device", arguments: [{ name: "slug" }, { name: "player_id" }], flags: {} },
  "saves copies": { about: "A player's earlier versions of their save, newest first, with why each was kept", arguments: [{ name: "slug" }, { name: "player_id" }], flags: {} },
  "saves copy": { about: "One earlier version of a player's save", arguments: [{ name: "slug" }, { name: "player_id" }, { name: "save_copy_id" }], flags: { keys: KEYS } },
  "saves restore": { about: "Make an earlier version a player's save again", arguments: [{ name: "slug" }, { name: "player_id" }, { name: "save_copy_id" }], flags: {} },
  export: {
    about: "Save everything about a game in a folder: every version that passed review, the pictures and trailer, the database (as SQL and a ready .sqlite file), every player's save, kept rooms, items and purchases, feedback, logs, stats, reports and history",
    arguments: [{ name: "slug" }],
    flags: { folder: { hasValue: true, placeholder: "<folder>", about: "Where to save it: a new or empty folder; ./<slug>-export if left out" } },
  },
  skill: {
    about: "Install the Zaisma skill into the AI tools on this computer, or update the copies it installed. Copies it installed update themselves whenever any command runs",
    arguments: [],
    flags: {
      folder: { hasValue: true, placeholder: "<folder>", about: "Install into this skills folder only, as <folder>/zaisma" },
      project: { hasValue: false, about: "Install into this project's folders (.claude/skills and the rest, here) instead of your home folder's" },
      yes: { hasValue: false, about: "Install without asking first" },
    },
  },
  pieces: {
    about: "A game's pieces, the shared building blocks it's made from (docs/PIECES.md): each one's name, version, kind, standard, licence, what it needs, its settings and hooks and where to import it from, and whether its files were changed by hand",
    arguments: [],
    flags: { folder: GAME_FOLDER },
  },
  "pieces add": {
    about: "Add pieces to a game, one or several at once, with what they need, each shared need brought once: a piece the game already has is left exactly as it is, and a version that doesn't fit, or any piece that can't be added, stops with the reason and nothing added. Each piece is a folder, the .tgz that npm pack makes, or a name on Zaisma's marketplace or npm with an optional range. Adding never runs a piece's code",
    arguments: [{ name: "source", isList: true, isOptional: true }],
    flags: {
      folder: GAME_FOLDER,
      collection: { hasValue: true, placeholder: "<name>", about: "Add from a collection on Zaisma's marketplace (pieces collection shows it): name the members the game needs after it, by full name or last part, and each comes at the versions the collection says work together. The game's record notes it's built with the collection" },
      all: { hasValue: false, about: "With --collection: every member a game holds, not only those named. Read each member's line first: most games need only some" },
      "dry-run": DRY_RUN,
    },
  },
  "pieces collection": {
    about: "A collection on Zaisma's marketplace, a set of pieces that work together: each piece with when to use it and when to skip it, the versions known to work with the others, and whether the game has it. Choose the members the game needs, then pieces add --collection",
    arguments: [{ name: "collection_name" }],
    flags: { folder: GAME_FOLDER },
  },
  "pieces collections": {
    about: "Search Zaisma's marketplace for collections: sets of pieces that work together, kept by their makers, the latest changed first",
    arguments: [{ name: "search_text", isOptional: true }],
    flags: {},
  },
  "pieces update": {
    about: "Move one of a game's pieces to another version: only the one you name, and only when everything else in the game accepts it. With --from at the version it has, move it to that source instead (a folder's copy to Zaisma's marketplace), with what it brought, once their files match",
    arguments: [{ name: "name" }],
    flags: {
      folder: GAME_FOLDER,
      version: { hasValue: true, placeholder: "<range>", about: 'The version to move to, or a range to take the newest of, like "^1.2"; the newest if left out' },
      from: { hasValue: true, placeholder: "<source>", about: "Where to take it from: a folder, a .tgz, or a name on Zaisma's marketplace or npm. Needed for a piece that came from a folder or a .tgz; at the same version, it moves the piece there" },
      "discard-edits": { hasValue: false, about: "Replace the piece's files even though they were changed by hand" },
      "dry-run": DRY_RUN,
    },
  },
  "pieces remove": {
    about: "Take one piece out of a game, unless another of its pieces needs it. Nothing else is removed: what it needed and nothing needs now is named",
    arguments: [{ name: "name" }],
    flags: { folder: GAME_FOLDER, "discard-edits": { hasValue: false, about: "Remove the piece's files even though they were changed by hand" }, "dry-run": DRY_RUN },
  },
  "pieces connect": {
    about: "Connect two of a game's pieces when one says it works with the other: writes their one line in pieces/connections.js, for a line deleted earlier or a version moved into range. pieces add writes these lines by itself; delete a line to disconnect",
    arguments: [{ name: "name" }, { name: "other_name" }],
    flags: { folder: GAME_FOLDER, "dry-run": DRY_RUN },
  },
  "pieces newer": {
    about: "Which of a game's pieces have a newer version where each came from (Zaisma's marketplace or npm), the newest the rest of the game accepts, what holds it back, and what the piece's CHANGELOG.md says the versions between changed. It changes nothing: a version moves only with pieces update",
    arguments: [],
    flags: { folder: GAME_FOLDER },
  },
  "pieces diff": {
    about: "What a game changed in one of its pieces, file by file and line by line, against the files that were added: what pieces update --discard-edits would lose. It changes nothing",
    arguments: [{ name: "name" }],
    flags: { folder: GAME_FOLDER, from: { hasValue: true, placeholder: "<source>", about: "Where the version the game has can be read again: a folder or a .tgz. Needed for a piece that came from one" } },
  },
  "pieces sync": {
    about: "Lay the game server's copy of each file a piece's game and game server share (zaisma-server/pieces/<name>/) from the game's (pieces/<name>/), the one copy both sides build from: a game's own change to a piece goes in the game's copy. A file changed in the game server's copy on its own is refused, so nothing is lost. Every upload sends the game server's copy laid this way by itself",
    arguments: [{ name: "name", isOptional: true }],
    flags: { folder: GAME_FOLDER, "from-game": { hasValue: false, about: "Lay the game's copy over a game server's copy that was changed on its own, losing that change (pieces diff shows it first)" }, "dry-run": DRY_RUN },
  },
  "pieces check": {
    about: "Check a piece you're making before you publish it: its piece.json, the files it lists, that every import is a listed file or a stated need, its package.json beside it, and for a pack or preset what opening every file finds (No code, or Contains code)",
    arguments: [{ name: "folder" }],
    flags: { fix: { hasValue: false, about: "Write piece.json.js again from piece.json first, when the piece has one; for a pack, list every file in its folder in file_paths" } },
  },
  "pieces publish": {
    about: "Publish a new version of a piece to Zaisma's marketplace (zaisma.com/marketplace): its own check first, then its piece.json and exactly the files it lists, then Zaisma's fixed checks. The first version makes the piece, private until you list it. A published version never changes: raise piece_version for the next",
    arguments: [{ name: "folder" }],
    flags: {
      visibility: { hasValue: true, placeholder: PIECE_VISIBILITIES.join("|"), choices: PIECE_VISIBILITIES, about: "Who can find and fetch it: private (only you; a new piece's default), unlisted (anyone who has its name) or listed (on the marketplace)" },
      "important-update": { hasValue: false, about: "Mark it a fix every game on an older version should take: each developer whose live game uses an older version gets an inbox notice when it goes live. Once in 7 days for a piece; left out, only a major version sends a notice" },
      "big-update": { hasValue: false, about: "Mark it a big update when its number doesn't already say so (a new first or second number is one): its listing shows it large with its RELEASE-NOTES.md, and games moving across it hear their title and page" },
    },
  },
  "pieces search": {
    about: "Search Zaisma's marketplace for pieces: foundations, extensions, game systems, templates, packs, presets, skills and tools, the best rated first",
    arguments: [{ name: "search_text", isOptional: true }],
    flags: {
      kind: { hasValue: true, placeholder: PIECE_KINDS.join("|"), choices: PIECE_KINDS, about: "Only pieces of this kind" },
      standard: { hasValue: true, placeholder: "<name>", about: "Only pieces built on this standard, like @zaisma/standard" },
      sort: { hasValue: true, placeholder: "quality|newest", choices: ["quality", "newest"], about: "quality (the default): the best rated first; newest: the latest changed first" },
    },
  },
  "pieces get": {
    about: "Fetch a piece's files into a folder of its own, running nothing: how a skill reaches your AI and a tool your computer, since a game holds neither. A copy already there is replaced, and what changed since it is said. A skill goes into this project's AI tools' skills folders unless --to says where; anything else into ./<its name>",
    arguments: [{ name: "source" }],
    flags: { to: { hasValue: true, placeholder: "<folder>", about: "The folder to write it into" }, "dry-run": DRY_RUN },
  },
  "rules new": {
    about: "Start a game's rules in Rust, for @zaisma/engine: writes rules/Cargo.toml and rules/src/lib.rs, a small set of rules that builds and runs as it is. The game needs the engine first (zaisma pieces add @zaisma/engine)",
    arguments: [],
    flags: { folder: GAME_FOLDER },
  },
  "rules build": {
    about:
      "Build a game's rules (the Rust in its rules folder) into rules.wasm, at the top of the game and beside its game server's code: about half a second after the first time. play-locally runs it by itself whenever the rules' source is saved, and the running game takes the new rules and keeps its place. " +
      "Needs Rust with its wasm32-unknown-unknown target (https://rustup.rs, then rustup target add wasm32-unknown-unknown). The rules' source is never uploaded: players get rules.wasm",
    arguments: [],
    flags: { folder: GAME_FOLDER, release: { hasValue: false, about: "Build the smaller, faster file to upload; it gives the very same answers as the quick build, and takes a few seconds" } },
  },
  help: { about: "This help; with --json, every command, flag, exit code and error code", arguments: [], flags: {} },
};
/** Commands with a second word, like zaisma forum post. */
const SUBCOMMANDS = { rules: ["new", "build"], pieces: ["add", "update", "remove", "connect", "newer", "diff", "sync", "check", "publish", "search", "get", "collection", "collections"], clip: ["remove"], trailer: ["start", "remove"], "key-art-video": ["remove"], picture: ["remove"], links: ["set", "remove"], forum: ["post", "message", "reply"], database: ["query", "batch", "export", "import", "restore", "undo-restore"], saves: ["get", "change", "replace", "reset", "copies", "copy", "restore"], secrets: ["set", "delete"], items: ["set", "remove"], "kept-rooms": ["delete", "bring-back", "erase-now", "restore", "undo-restore", "restores", "restore-all", "restore-all-status", "undo-restore-all"] };
/** Flags every command takes. */
const GLOBAL_FLAGS = {
  json: { hasValue: false, about: "Print the API's answer as JSON, as-is (on failure its { error }), and nothing else" },
  help: { hasValue: false, about: "This help" },
};
/** Commands and flags renamed (docs/NAMING.md): said out loud, so an old one isn't quietly taken for something else. */
const RENAMED_COMMANDS = {
  show: { command: "visibility", fix: (words) => `Run: zaisma visibility ${words[0] ?? "<slug>"} ${words.find((word, i) => words[i - 1] === "--visibility") ?? VISIBILITIES.join("|")}` },
  feedback: { command: "forum", fix: () => "zaisma forum lists your topics; zaisma forum message sends Zaisma a private message." },
};
const RENAMED_FLAGS = { notes: "patch-notes", publish: "publish-when-approved", at: "scheduled-publish-at" };

/** A failure in the API's error shape (docs/NAMING.md, Errors), with the exit code it ends with. */
class CommandError extends Error {
  constructor(error, exitCode) {
    super(error.message);
    this.error = error;
    this.exitCode = exitCode;
  }
}

function refuse(code, { message, field = null, fix, retryAfterSec = null }, exit = EXIT_CODES.wrong_command) {
  throw new CommandError({ code, message, field, fix, retry_after_sec: retryAfterSec }, exit.exitCode);
}

let isJson = false;
/** A line for people. With --json, stdout holds only the JSON, so progress goes to stderr. */
const say = (line) => (isJson ? console.error(line) : console.log(line));
/** The installed skill copies this run updated (skill_updates), added to a --json answer that's an object. */
let skillUpdates = [];
/** How to install the Zaisma skill, when check, upload or play-locally found none on this computer (skill_hint); else null. */
let skillHint = null;
const printJson = (answer) => {
  const isObject = answer && typeof answer === "object" && !Array.isArray(answer);
  console.log(JSON.stringify(isObject ? { ...answer, ...(skillUpdates.length ? { skill_updates: skillUpdates } : {}), ...(skillHint ? { skill_hint: skillHint } : {}) } : answer));
};
/** --json: the API's answer as-is, compact (docs/NAMING.md, Outputs). */
const printAnswer = (answer) => {
  printJson(answer);
  return EXIT_CODES.done;
};

const flagList = (names) => names.map((name) => `--${name}`).join(", ");
const usage = (command) => {
  const { arguments: commandArguments, flags } = COMMANDS[command];
  const argumentWords = commandArguments.map((argument) => (argument.choices ? argument.choices.join("|") : argument.isOptional ? `[<${argument.name}>]` : argument.isList ? `<${argument.name}>...` : `<${argument.name}>`));
  const flagWords = Object.entries(flags).map(([name, flag]) => {
    const word = `--${name}${flag.hasValue ? ` ${flag.placeholder ?? flag.choices.join("|")}` : ""}`;
    return flag.isRequired ? word : `[${word}]`;
  });
  return ["zaisma", command, ...argumentWords, ...flagWords].join(" ");
};

/** How far apart two words are, in letters, to suggest the flag that was meant. */
function editDistance(first, second) {
  let previous = Array.from({ length: second.length + 1 }, (_, i) => i);
  for (let i = 1; i <= first.length; i++) {
    const current = [i];
    for (let secondIndex = 1; secondIndex <= second.length; secondIndex++) {
      current[secondIndex] = Math.min(previous[secondIndex] + 1, current[secondIndex - 1] + 1, previous[secondIndex - 1] + (first[i - 1] === second[secondIndex - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[second.length];
}

/** The command, its arguments by name and its flags, or a refusal saying exactly what's wrong. */
function parseCommandLine(argv) {
  const words = [];
  const globalFlags = { json: false, help: false };
  for (const word of argv) {
    if (word === "--json") globalFlags.json = true;
    else if (word === "--help" || word === "-h") globalFlags.help = true;
    else words.push(word);
  }
  isJson = globalFlags.json;
  if (!words.length || words[0] === "help") return { command: "help", values: {}, flags: {}, globalFlags, rest: words.slice(1) };
  const isSubcommand = Boolean(SUBCOMMANDS[words[0]]?.includes(words[1]));
  const command = isSubcommand ? `${words[0]} ${words[1]}` : words[0];
  const rest = words.slice(isSubcommand ? 2 : 1);
  if (RENAMED_COMMANDS[command]) {
    const renamed = RENAMED_COMMANDS[command];
    refuse("renamed_command", { message: `zaisma ${command} is now zaisma ${renamed.command}.`, fix: renamed.fix(rest) });
  }
  const spec = COMMANDS[command];
  if (!spec) refuse("unknown_command", { message: `There's no command "${command}".`, fix: `Run zaisma help. The commands: ${Object.keys(COMMANDS).join(", ")}.` });
  if (globalFlags.help) return { command, values: {}, flags: {}, globalFlags, rest };

  const takenFlags = { ...spec.flags, ...GLOBAL_FLAGS };
  const takesText = `zaisma ${command} takes ${Object.keys(spec.flags).length ? `${flagList(Object.keys(spec.flags))} and ` : "only "}--json.`;
  const positionals = [];
  const flags = {};
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i];
    if (!word.startsWith("-") || word === "-") {
      positionals.push(word);
      continue;
    }
    const equalsAt = word.startsWith("--") ? word.indexOf("=") : -1;
    const written = equalsAt === -1 ? word : word.slice(0, equalsAt);
    const inlineValue = equalsAt === -1 ? undefined : word.slice(equalsAt + 1);
    const name = written.replace(/^--?/, "");
    if (RENAMED_FLAGS[name]) refuse("renamed_field", { message: `--${name} is now --${RENAMED_FLAGS[name]}.`, field: written, fix: `Write --${RENAMED_FLAGS[name]} instead.` });
    const flag = written.startsWith("--") ? spec.flags[name] : undefined;
    if (!flag) {
      const meant = Object.keys(takenFlags).find((candidate) => editDistance(candidate, name) <= 2);
      refuse("unknown_field", { message: `zaisma ${command} doesn't take ${written}.`, field: written, fix: `${meant ? `Did you mean --${meant}? ` : ""}${takesText}` });
    }
    if (name in flags) refuse("repeated_field", { message: `${written} is given twice.`, field: written, fix: `Give ${written} once.` });
    if (!flag.hasValue) {
      if (inlineValue !== undefined) refuse("takes_no_value", { message: `${written} takes no value.`, field: written, fix: `Write ${written} on its own to switch it on, or leave it out.` });
      flags[name] = true;
      continue;
    }
    const flagValue = inlineValue ?? (rest[i + 1] !== undefined && !rest[i + 1].startsWith("--") ? rest[++i] : undefined);
    if (flagValue === undefined || flagValue === "") refuse("missing_value", { message: `${written} needs a value.`, field: written, fix: `Give it one: ${usage(command)}` });
    if (flag.choices && !flag.choices.includes(flagValue)) refuse(`bad_${name.replaceAll("-", "_")}`, { message: `${written} ${JSON.stringify(flagValue)} isn't one of the choices.`, field: written, fix: `Give one of: ${flag.choices.join(", ")}.` });
    flags[name] = flagValue;
  }

  const values = {};
  spec.arguments.forEach((argument, i) => {
    // A list takes every word from here on, each its own value (one with spaces in quotes).
    const argumentValue = argument.isList ? (positionals.length > i ? positionals.slice(i) : undefined) : argument.isRest ? positionals.slice(i).join(" ") : positionals[i];
    if (!argumentValue) {
      if (!argument.isOptional) refuse("missing_field", { message: `zaisma ${command} needs the ${argument.choices ? argument.name : `<${argument.name}>`}.`, field: argument.name, fix: `Run it as: ${usage(command)}` });
      return;
    }
    if (argument.choices && !argument.isList && !argument.choices.includes(argumentValue)) refuse(`bad_${argument.name}`, { message: `${argument.name} ${JSON.stringify(argumentValue)} isn't one of the choices.`, field: argument.name, fix: `Give one of: ${argument.choices.join(", ")}.` });
    values[argument.name] = argumentValue;
  });
  const takenArgumentCount = spec.arguments.some((argument) => argument.isRest || argument.isList) ? positionals.length : spec.arguments.length;
  if (positionals.length > takenArgumentCount) {
    refuse("unknown_field", { message: `zaisma ${command} takes ${takenArgumentCount || "no"} argument${takenArgumentCount === 1 ? "" : "s"}; "${positionals[takenArgumentCount]}" is one too many.`, fix: `Run it as: ${usage(command)} (put a value with spaces in quotes).` });
  }
  for (const [name, flag] of Object.entries(spec.flags)) {
    if (flag.isRequired && !(name in flags)) refuse("missing_field", { message: `zaisma ${command} needs --${name}.`, field: `--${name}`, fix: `Run it as: ${usage(command)}` });
  }
  return { command, values, flags, globalFlags, rest };
}

/** A shader's folder, as zaisma shader and zaisma check read it. */
const SHADER_FOLDER_HELP = [
  "A shader's folder (zaisma shader, zaisma check):",
  "  image.glsl                 The image pass, Shadertoy's form in WebGL2's GLSL: void mainImage(out vec4 fragColor, in vec2 fragCoord) { … }.",
  "  buffer-a.glsl … buffer-d.glsl  Buffers, if any: each drawn to a picture kept between frames, a to d, before the image pass.",
  "  channels.json              If any pass reads a channel: what each pass's iChannel0 to iChannel3 read, by pass (image, buffer-a … buffer-d).",
  "                             Each channel is the API's, with the texture named by its file in the folder (texture_file) instead of an image_id:",
  `                             ${JSON.stringify(CHANNELS_FILE_EXAMPLE)}`,
  "                             channel_index 0 to 3, each once in a pass; input_kind buffer (with buffer_name a to d, a buffer file in the folder) or texture (with texture_file);",
  "                             filter linear (the default; a texture's with mipmaps) or nearest; wrap clamp (a buffer's default) or repeat (a texture's).",
  `  *.png, *.jpg, *.webp       The textures channels.json names: up to ${SHADER_LIMITS.maximumShaderTextureCount}, each up to ${SHADER_LIMITS.maximumTextureSizeBytes / 1048576} MB and ${SHADER_LIMITS.maximumTextureSidePx} px a side.`,
  "  Any other file, a texture no channel names, or a field channels.json doesn't take is refused before anything is sent; hidden files are left out.",
];

function helpText() {
  const lines = ["Usage:"];
  for (const command of Object.keys(COMMANDS)) {
    const { about, flags } = COMMANDS[command];
    lines.push(`  ${usage(command)}`, `      ${about}.`);
    for (const [name, flag] of Object.entries(flags)) lines.push(`      --${name}: ${flag.about}.`);
  }
  lines.push(
    "",
    "Every command takes --json: it prints the API's answer as-is (on failure, its { error }) and nothing else.",
    "Categories: " + FORUM_CATEGORIES.join(", ") + ".",
    "",
    ...SHADER_FOLDER_HELP,
    "",
    "Exit codes:",
    ...Object.values(EXIT_CODES).map((exit) => `  ${exit.exitCode}  ${exit.meaning}`),
    "",
    "Set ZAISMA_KEY to an API key from https://zaisma.com/dashboard/settings (under Keys).",
    "Without installing: npx @zaisma/cli <command>. Installed (npm i -g @zaisma/cli): zaisma <command>.",
  );
  return lines.join("\n");
}

/** help --json: the commands, flags, exit codes and the command's own error codes, for an AI to read instead of the help. */
function helpAnswer() {
  const flagAnswer = ([name, flag]) => ({ flag: `--${name}`, has_value: flag.hasValue, is_required: Boolean(flag.isRequired), choices: flag.choices ?? null, about: flag.about });
  return {
    commands: Object.entries(COMMANDS).map(([command, spec]) => ({
      command,
      usage: usage(command),
      about: spec.about,
      arguments: spec.arguments.map((argument) => ({ name: argument.name, is_required: !argument.isOptional, is_rest: Boolean(argument.isRest || argument.isList), choices: argument.choices ?? null })),
      flags: Object.entries(spec.flags).map(flagAnswer),
    })),
    global_flags: Object.entries(GLOBAL_FLAGS).map(flagAnswer),
    shader_folder: {
      pass_files: Object.keys(SHADER_PASS_FILES),
      channels_file: CHANNELS_FILE,
      channel_fields: CHANNEL_FIELDS,
      channels_file_example: CHANNELS_FILE_EXAMPLE,
      texture_extensions: TEXTURE_EXTENSIONS,
    },
    exit_codes: Object.entries(EXIT_CODES).map(([name, exit]) => ({ exit_code: exit.exitCode, name, meaning: exit.meaning })),
    error_codes: Object.entries(COMMAND_ERROR_CODES).map(([code, meaning]) => ({ code, meaning })),
  };
}

/** Why a call couldn't connect, in words: Node's error, with the codes of every address it tried when it says nothing itself. */
function networkReason(error) {
  const cause = error?.cause ?? error;
  const codes = [...new Set([cause?.code, ...(cause?.errors ?? []).map((each) => each?.code)].filter(Boolean))];
  const words = cause?.message || error?.message || "";
  return [words, codes.length ? `(${codes.join(", ")})` : ""].filter(Boolean).join(" ") || "the connection dropped";
}

/**
 * A call to the developer API. A dropped connection, or an edge answer with no answer of Zaisma's own (429, 5xx), is
 * tried again with growing waits (RETRY_COUNT) when the call is safe twice: by default a GET or a PUT (their files are
 * named by their bytes, and a PUT puts the same thing), or any call given { isRetried: true }. A call that isn't safe
 * twice can give { findLanded }: before trying again, it's asked whether the lost call landed after all, and its answer,
 * when not null, is used instead.
 */
async function api(method, path, body, { isRetried = method === "GET" || method === "PUT", findLanded = null } = {}) {
  if (!KEY) refuse("no_key", { message: "ZAISMA_KEY isn't set.", field: "ZAISMA_KEY", fix: "Make an API key at https://zaisma.com/dashboard/settings (under Keys) and set it: export ZAISMA_KEY=zsk_…" }, EXIT_CODES.failed);
  const canRetry = isRetried || Boolean(findLanded);
  for (let attemptIndex = 0; ; attemptIndex++) {
    let response = null;
    let lostReason = null;
    let answer = null;
    try {
      response = await fetch(`${API}/api/dev${path}`, {
        method,
        headers: { authorization: `Bearer ${KEY}`, "x-zaisma-client": "cli", "user-agent": `zaisma-cli/${CLI_VERSION}`, ...(body && !(body instanceof Uint8Array) ? { "content-type": "application/json" } : {}) },
        body: body instanceof Uint8Array ? body : body ? JSON.stringify(body) : undefined,
      });
    } catch (error) {
      lostReason = networkReason(error);
    }
    if (response) {
      answer = await response.json().catch(() => null);
      // Sending many small files on a fast connection can pass the calls a minute takes: it carries on by itself after the wait Zaisma names.
      if (canRetry && attemptIndex < RETRY_COUNT && answer?.error?.code === "slow_down" && answer.error.retry_after_sec > 0) {
        console.error(`${answer.error.message} Carrying on in ${answer.error.retry_after_sec} s…`);
        await sleep(answer.error.retry_after_sec * RETRY_FIRST_DELAY_MS);
        continue;
      }
      if (answer?.error) throw new CommandError(answer.error, EXIT_CODES.failed.exitCode);
      if (!answer && RETRIED_STATUSES.has(response.status)) lostReason = `Zaisma answered ${response.status}`;
      else if (!answer && response.ok) lostReason = "the answer was cut off";
    }
    if (!lostReason) {
      if (!response.ok || !answer) refuse("unexpected_answer", { message: `Zaisma answered ${response.status} without JSON.`, fix: "Run it again in a minute. If it keeps happening, tell Zaisma: zaisma forum message --kind bug --category cli.", retryAfterSec: 60 }, EXIT_CODES.failed);
      return answer;
    }
    if ((!canRetry || attemptIndex >= RETRY_COUNT) && response && !response.ok) {
      refuse("unexpected_answer", { message: `Zaisma answered ${response.status} without JSON${canRetry ? `, ${RETRY_COUNT + 1} times` : ""}.`, fix: "Run it again in a minute: what went through is kept, and nothing is sent twice. If it keeps happening, tell Zaisma: zaisma forum message --kind bug --category cli.", retryAfterSec: 60 }, EXIT_CODES.failed);
    }
    if (!canRetry || attemptIndex >= RETRY_COUNT) {
      refuse("server_unreachable", { message: `Couldn't reach ${API}: ${lostReason}${canRetry ? `, after ${RETRY_COUNT} more tries` : ""}.`, field: process.env.ZAISMA_API ? "ZAISMA_API" : null, fix: "Check the internet connection (and ZAISMA_API, if it's set), then run it again: what went through is kept, and nothing is sent twice." }, EXIT_CODES.failed);
    }
    const delayMs = Math.min(RETRY_FIRST_DELAY_MS * 2 ** attemptIndex, MAXIMUM_RETRY_DELAY_MS);
    console.error(`Lost the connection to ${API} (${lostReason}); trying again in ${Math.round(delayMs / 1000)} s…`);
    await sleep(delayMs);
    if (findLanded) {
      const landed = await findLanded().catch((error) => (error instanceof CommandError && error.error.code === "server_unreachable" ? null : Promise.reject(error)));
      if (landed) return landed;
    }
  }
}

/**
 * The game's files, without junk; hidden ones (a name starting with a dot) are listed apart, since they're never uploaded.
 * The Rust a game's rules are built from (a folder whose Cargo.toml names zaisma_rules: the game's rules folder, and
 * the engine's rules kit) is left out whole: players get the rules.wasm it builds, never its source.
 */
async function walk(root) {
  const files = [];
  const hiddenPaths = [];
  async function visit(dir) {
    const entries = await readdir(dir, { withFileTypes: true });
    if (dir !== root && entries.some((entry) => entry.name === "Cargo.toml" && entry.isFile()) && (await readFile(join(dir, "Cargo.toml"), "utf8")).includes("zaisma_rules")) return;
    for (const entry of entries) {
      // A .d.ts is for editors and AIs (a piece's index.d.ts, the SDK's types): it never runs, so it's never checked or sent.
      if (JUNK.has(entry.name) || entry.name.endsWith(".d.ts")) continue;
      const full = join(dir, entry.name);
      if (entry.name.startsWith(".")) {
        hiddenPaths.push(relative(root, full).split(sep).join("/"));
        continue;
      }
      if (entry.isDirectory()) await visit(full);
      else if (entry.isFile()) files.push(full);
    }
  }
  await visit(root);
  return { files, hiddenPaths };
}

/**
 * A game's folder for the check and the upload: each file's path, where it is, its size and, for the checked text
 * files, its text; and for the notes on files that could be smaller, the first bytes of images, sounds and models.
 */
async function readGameFolder(folder) {
  if (!(await stat(folder).catch(() => null))?.isDirectory()) refuse("not_a_folder", { message: `${folder} isn't a folder.`, field: "folder", fix: "Give the folder with the game's index.html at the top, like ./build." });
  const { files: fullPaths, hiddenPaths } = await walk(folder);
  const files = [];
  for (const full of fullPaths) {
    const path = relative(folder, full).split(sep).join("/");
    files.push({ path, full, sizeBytes: (await stat(full)).size, contentText: CHECKED_TEXT_EXTENSIONS.includes(extensionOf(path)) ? await readFile(full, "utf8") : null });
  }
  const headSizes = assetHeadSizes(files);
  for (const file of files) {
    if (file.contentText !== null || !headSizes.has(file.path)) continue;
    const handle = await open(file.full, "r");
    try {
      const headBytes = new Uint8Array(headSizes.get(file.path));
      const { bytesRead: readByteCount } = await handle.read(headBytes, 0, headBytes.length, 0);
      file.headBytes = headBytes.subarray(0, readByteCount);
    } finally {
      await handle.close();
    }
  }
  return { files, hiddenPaths };
}

/** How much code one request to Zaisma's server sends, before compressing; a bigger file goes alone, up to what the server reads. */
const SERVER_CHECK_BATCH_SIZE_BYTES = 8 * 1024 * 1024;
const SERVER_CHECK_MAXIMUM_FILE_SIZE_BYTES = 40 * 1024 * 1024;
const SERVER_CHECK_TIMEOUT_SEC = 120;
/** Whether zaisma check reached Zaisma's server for the checks that run only there. */
const SERVER_CHECK_STATUSES = { checked: "checked", not_reached: "not_reached" };

/**
 * The refusals from the fixed checks that run only on Zaisma's server (malware and crypto miners, code that runs text it
 * decodes, password fields, asking for a wallet's seed phrase), by path, for the folder's HTML, JavaScript and CSS: sent
 * with no key and kept nowhere (POST /api/fixed-checks). Null when the server can't be reached.
 */
async function serverRefusals(files) {
  const sent = files.filter((file) => typeof file.contentText === "string" && Buffer.byteLength(file.contentText) <= SERVER_CHECK_MAXIMUM_FILE_SIZE_BYTES);
  const batches = [];
  let batch = [];
  let batchSizeBytes = 0;
  for (const file of sent) {
    const sizeBytes = Buffer.byteLength(file.contentText);
    if (batch.length && (batchSizeBytes + sizeBytes > SERVER_CHECK_BATCH_SIZE_BYTES || batch.length >= 5000)) {
      batches.push(batch);
      batch = [];
      batchSizeBytes = 0;
    }
    batch.push({ path: file.path, text: file.contentText });
    batchSizeBytes += sizeBytes;
  }
  if (batch.length) batches.push(batch);
  const refusals = new Map();
  for (const batchFiles of batches) {
    let answer;
    try {
      const response = await fetch(`${API}/api/fixed-checks`, {
        method: "POST",
        headers: { "content-type": "application/gzip", "x-zaisma-client": "cli", "user-agent": `zaisma-cli/${CLI_VERSION}` },
        body: gzipSync(fixedChecksBody(batchFiles)),
        signal: AbortSignal.timeout(SERVER_CHECK_TIMEOUT_SEC * 1000),
      });
      if (!response.ok) return null;
      answer = await response.json();
    } catch {
      return null;
    }
    for (const finding of answer.findings ?? []) {
      if (!refusals.has(finding.path)) refusals.set(finding.path, []);
      refusals.get(finding.path).push(finding);
    }
  }
  return refusals;
}

/**
 * The check on a folder's files (hidden ones included, so it can say they're left out). With the game named
 * and a key set, a game that connects to outside addresses is checked against its own servers too. With
 * isAskingServer, its code goes to Zaisma's server for the checks that run only there (with no key, kept nowhere);
 * the upload leaves that to the scan, which runs them on what it sends.
 */
async function checkGame({ files, hiddenPaths }, slug, { isAskingServer = false } = {}) {
  const checked = [...files, ...hiddenPaths.map((path) => ({ path, sizeBytes: 0, contentText: null }))];
  const refusals = isAskingServer ? await serverRefusals(files) : new Map();
  const serverCheckStatus = refusals ? SERVER_CHECK_STATUSES.checked : SERVER_CHECK_STATUSES.not_reached;
  const options = { slug, refusingFindings: (path) => refusals?.get(path) ?? [] };
  const answer = checkGameFiles(checked, options);
  if (!slug || !KEY || !answer.problems.some((problem) => problem.code === "outside_address")) return { ...answer, server_check_status: serverCheckStatus };
  const { game } = await api("GET", `/games/${slug}`);
  return { ...checkGameFiles(checked, { ...options, ownServerUrls: game.own_server_urls }), server_check_status: serverCheckStatus };
}

const PROBLEM_GROUPS = [
  { heading: "Zaisma refuses the upload until these are fixed:", isIn: (problem) => problem.problem_kind === "refused" && !problem.is_fixed_by_upload_command },
  { heading: "These won't work on Zaisma:", isIn: (problem) => problem.problem_kind === "broken" && !problem.is_fixed_by_upload_command },
  { heading: "zaisma upload fixes these itself:", isIn: (problem) => problem.is_fixed_by_upload_command },
];

/** The check's problems for people, in groups, each with its code and fix. */
function printProblems(problems, groups = PROBLEM_GROUPS) {
  for (const group of groups) {
    const inGroup = problems.filter(group.isIn);
    if (!inGroup.length) continue;
    say(group.heading);
    for (const problem of inGroup) {
      // What the upload fixes needs only saying; the rest needs where it is and what to do.
      if (problem.is_fixed_by_upload_command) say(`  - ${problem.message} [${problem.code}]`);
      else say(`  - ${problem.message} [${problem.code}]${problem.quote ? `\n    Where: ${problem.quote}` : ""}\n    Fix: ${problem.fix}`);
    }
  }
}

/** Notes on files that could be much smaller: never a problem, so they never change the exit code. */
function printSmallerNotes(notes) {
  if (!notes.length) return;
  say("Could be smaller:");
  for (const note of notes) say(`  · ${note.message} Fix: ${note.fix}`);
}

/**
 * The game's pieces that have newer versions where they came from, as notes that never change the exit code: { code
 * "piece_behind", message, name, piece_version, newest_piece_version, newer_version_count, fix } each. Empty for a game
 * with no pieces, and when npm or Zaisma can't be reached: the check works with no connection.
 */
/** The note zaisma check gives a piece with newer versions: a note, like performance_notes', never an error code. */
const PIECE_BEHIND_NOTE_CODE = "piece_behind";

async function pieceNotesOf(folder) {
  if (!(await stat(join(folder, RECORD_PATH)).catch(() => null))?.isFile()) return [];
  const newer = await newerPieces(folder, { marketplace: marketplaceReader(), isReadingChanges: false }).catch(() => null);
  return (newer?.newer_pieces ?? []).map((piece) => {
    const reachable = piece.newest_accepted_piece_version;
    const behind = `${piece.newer_version_count} version${piece.newer_version_count === 1 ? "" : "s"} behind`;
    const heldBack = piece.held_back_by_names.length ? ` The newest ${piece.held_back_by_names.join(" and ")} accept${piece.held_back_by_names.length === 1 ? "s" : ""} is ${reachable ?? "none of them"}.` : "";
    return {
      code: PIECE_BEHIND_NOTE_CODE,
      message: `${piece.name} is ${piece.piece_version}, ${behind}: ${piece.newest_piece_version} is out.${heldBack}`,
      name: piece.name,
      piece_version: piece.piece_version,
      newest_piece_version: piece.newest_piece_version,
      newer_version_count: piece.newer_version_count,
      fix: reachable ? `zaisma pieces newer says what changed; zaisma pieces update ${piece.name} moves it to ${reachable}.` : `zaisma pieces newer says what holds it back; update ${piece.held_back_by_names.join(" and ")} first.`,
    };
  });
}

/** The pieces with newer versions: notes, so they never change the exit code. */
function printPieceNotes(notes) {
  if (!notes.length) return;
  say("Pieces with newer versions:");
  for (const note of notes) say(`  · ${note.message} ${note.fix}`);
}

/** The engine the game was exported from, and what porting it needs: a note, so it never changes the exit code. */
function printEngineExport(engineExport) {
  if (engineExport) say(`${engineExport.message} ${engineExport.fix}`);
}

/** zaisma check: the problems, or the answer with --json. Ends with problems_found when one isn't fixed by the upload command. */
async function checkFolder({ folder }, flags) {
  if ((await stat(join(folder, "image.glsl")).catch(() => null))?.isFile()) return checkShaderFolder(folder, flags);
  for (const name of ["screen", "draw-on-zaisma"]) {
    if (flags[name]) refuse("unknown_field", { message: `--${name} is only for a shader's folder, and ${folder} has no image.glsl.`, field: `--${name}`, fix: `Leave --${name} out to check a game's folder, or give a shader's folder (zaisma help shows one).` });
  }
  const checked = await checkGame(await readGameFolder(folder), flags.game ?? null, { isAskingServer: true });
  const answer = { ...checked, piece_notes: await pieceNotesOf(folder) };
  const hasProblems = answer.problems.some((problem) => !problem.is_fixed_by_upload_command);
  if (isJson) printJson(answer);
  else {
    printProblems(answer.problems);
    if (answer.omitted_problem_count) console.log(`…and ${answer.omitted_problem_count} more.`);
    printSmallerNotes(answer.performance_notes);
    printEngineExport(answer.engine_export);
    printPieceNotes(answer.piece_notes);
    if (answer.server_check_status === SERVER_CHECK_STATUSES.not_reached) {
      say("Not checked: malware, crypto miners, hidden code, password fields and wallet requests. Those checks run on Zaisma's server, which couldn't be reached; check again with a connection to see them before you upload (the upload's scan runs them either way).");
    }
    console.log(
      hasProblems
        ? "Fix what's above, then check again."
        : `Ready to upload: ${answer.file_count} files, ${readableSize(answer.size_bytes)}. Upload with: zaisma upload ${folder} --game ${flags.game ?? "<slug>"}`,
    );
  }
  return hasProblems ? EXIT_CODES.problems_found : EXIT_CODES.done;
}

// --- Shaders ------------------------------------------------------------------------------------------------------------------

const isPlainObject = (given) => typeof given === "object" && given !== null && !Array.isArray(given);
/** A texture's kind by its first bytes: PNG, JPEG or WebP, or null. */
const textureTypeOf = (bytes) =>
  bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    ? "png"
    : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      ? "jpeg"
      : String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP"
        ? "webp"
        : null;

/**
 * A shader's folder, read and checked closed before anything is sent or drawn: { manifest, textures }. The manifest is the API's shape
 * with each texture channel naming its file (texture_file); textures are the files channels.json names, each { textureFile, bytes }.
 */
async function readShaderFolder(folder) {
  if (!(await stat(folder).catch(() => null))?.isDirectory()) refuse("not_a_folder", { message: `${folder} isn't a folder.`, field: "folder", fix: "Give the shader's folder, with its image.glsl at the top." });
  const fileFix = (name) => `A shader's folder holds ${Object.keys(SHADER_PASS_FILES).join(", ")}, ${CHANNELS_FILE} and the textures it names (${TEXTURE_EXTENSIONS.map((extension) => `.${extension}`).join(", ")}); move ${name} out of it. zaisma help shows the folder.`;
  const passSources = new Map();
  const textureFiles = new Map();
  let channelsText = null;
  for (const entry of (await readdir(folder, { withFileTypes: true })).sort((first, second) => first.name.localeCompare(second.name))) {
    if (JUNK.has(entry.name) || entry.name.startsWith(".")) continue;
    const full = join(folder, entry.name);
    if (!entry.isFile()) refuse("unknown_shader_file", { message: `${entry.name} is a folder; a shader's folder holds only its files.`, field: entry.name, fix: fileFix(entry.name) });
    if (entry.name in SHADER_PASS_FILES) passSources.set(entry.name, await readFile(full, "utf8"));
    else if (entry.name === CHANNELS_FILE) channelsText = await readFile(full, "utf8");
    else if (TEXTURE_EXTENSIONS.includes(extensionOf(entry.name))) textureFiles.set(entry.name, full);
    else refuse("unknown_shader_file", { message: `${entry.name} isn't a file a shader's folder holds.`, field: entry.name, fix: fileFix(entry.name) });
  }
  if (!passSources.has("image.glsl")) refuse("no_image_pass", { message: `${folder} has no image.glsl, the shader's image pass.`, field: "folder", fix: "Put the image pass in image.glsl: void mainImage(out vec4 fragColor, in vec2 fragCoord) { … }, Shadertoy's form in WebGL2's GLSL." });
  for (const [fileName, source] of passSources) {
    if (Buffer.byteLength(source) > SHADER_LIMITS.maximumPassSizeBytes) refuse("shader_too_big", { message: `${fileName} is over ${SHADER_LIMITS.maximumPassSizeBytes / 1024} KB.`, field: fileName, fix: "Take out unused functions and long comments, or move work into a buffer of its own (each pass gets 64 KB)." });
  }

  const bufferNames = Object.entries(SHADER_PASS_FILES).filter(([fileName, bufferName]) => bufferName && passSources.has(fileName)).map(([, bufferName]) => bufferName);
  const passNames = ["image", ...bufferNames.map((bufferName) => `buffer-${bufferName}`)];
  const channelsByPass = Object.fromEntries(passNames.map((passName) => [passName, []]));
  if (channelsText !== null) {
    let given;
    try {
      given = JSON.parse(channelsText);
    } catch (error) {
      refuse("bad_channels_file", { message: `${CHANNELS_FILE} isn't JSON: ${error.message}.`, field: CHANNELS_FILE, fix: CHANNELS_FIX });
    }
    if (!isPlainObject(given)) refuse("bad_channels_file", { message: `${CHANNELS_FILE} isn't a JSON object of passes.`, field: CHANNELS_FILE, fix: CHANNELS_FIX });
    for (const [passName, givenChannels] of Object.entries(given)) {
      const place = `${CHANNELS_FILE}: ${passName}`;
      if (!passNames.includes(passName)) {
        const isBufferName = /^buffer-[a-d]$/.test(passName);
        refuse(isBufferName ? "bad_channels_file" : "unknown_field", {
          message: isBufferName ? `${CHANNELS_FILE} wires ${passName}, and ${folder} has no ${passName}.glsl.` : `${JSON.stringify(passName)} in ${CHANNELS_FILE} isn't a pass.`,
          field: place,
          fix: `${CHANNELS_FILE} takes the folder's passes: ${passNames.join(", ")}.${isBufferName ? ` Add ${passName}.glsl, or take ${passName} out of ${CHANNELS_FILE}.` : ""}`,
        });
      }
      if (!Array.isArray(givenChannels) || givenChannels.length > SHADER_LIMITS.maximumChannelCount) refuse("bad_channels_file", { message: `${place} isn't a list of up to ${SHADER_LIMITS.maximumChannelCount} channels.`, field: place, fix: CHANNELS_FIX });
      for (const [channelIndex, givenChannel] of givenChannels.entries()) channelsByPass[passName].push(readChannel(givenChannel, `${place}[${channelIndex}]`, channelsByPass[passName], bufferNames, textureFiles));
    }
  }

  const namedFiles = [...new Set(Object.values(channelsByPass).flatMap((channels) => channels.map((channel) => channel.texture_file).filter(Boolean)))];
  const unnamedFile = [...textureFiles.keys()].find((name) => !namedFiles.includes(name));
  if (unnamedFile) refuse("unknown_shader_file", { message: `No channel in ${CHANNELS_FILE} reads ${unnamedFile}.`, field: unnamedFile, fix: `Name it as a channel's texture_file in ${CHANNELS_FILE}, or move it out of the folder.` });
  if (namedFiles.length > SHADER_LIMITS.maximumShaderTextureCount) {
    refuse("too_many_shader_textures", { message: `${CHANNELS_FILE} names ${namedFiles.length} textures; a shader reads up to ${SHADER_LIMITS.maximumShaderTextureCount}.`, field: CHANNELS_FILE, fix: "Name at most 4 different textures across the image pass and its buffers; several channels can read the same one." });
  }
  const textures = [];
  for (const textureFile of namedFiles) {
    const bytes = new Uint8Array(await readFile(textureFiles.get(textureFile)));
    if (bytes.length > SHADER_LIMITS.maximumTextureSizeBytes) refuse("shader_texture_too_big", { message: `${textureFile} is over ${SHADER_LIMITS.maximumTextureSizeBytes / 1048576} MB.`, field: textureFile, fix: "Save it smaller (a JPEG or WebP, or fewer pixels; a shader samples it with mipmaps)." });
    if (!textureTypeOf(bytes)) refuse("not_an_image", { message: `${textureFile} isn't a PNG, JPEG or WebP image.`, field: textureFile, fix: "Save it as a PNG, JPEG or WebP file." });
    textures.push({ textureFile, bytes });
  }
  const passOf = (passName, fileName) => ({ source: passSources.get(fileName), channels: channelsByPass[passName] });
  return {
    manifest: { image: passOf("image", "image.glsl"), buffers: bufferNames.map((bufferName) => ({ buffer_name: bufferName, ...passOf(`buffer-${bufferName}`, `buffer-${bufferName}.glsl`) })) },
    textures,
  };
}

/** One channel of channels.json, checked closed, with the API's defaults filled in: filter linear, wrap repeat for a texture and clamp for a buffer. */
function readChannel(given, place, earlier, bufferNames, textureFiles) {
  const bad = (field, message) => refuse("bad_shader_channel", { message, field, fix: CHANNELS_FIX });
  if (!isPlainObject(given)) bad(place, `${place} isn't an object.`);
  const unknown = Object.keys(given).find((key) => !CHANNEL_FIELDS.includes(key));
  if (unknown !== undefined) {
    refuse("unknown_field", { message: `${unknown} isn't a field of a channel in ${CHANNELS_FILE}.`, field: `${place}.${unknown}`, fix: `${unknown === "image_id" ? "In a folder, a texture channel names its file: texture_file. " : ""}Leave it out. A channel takes: ${CHANNEL_FIELDS.join(", ")}.` });
  }
  const { channel_index: channelIndex, input_kind: inputKind } = given;
  if (!Number.isInteger(channelIndex) || channelIndex < 0 || channelIndex >= SHADER_LIMITS.maximumChannelCount) bad(`${place}.channel_index`, `${place}.channel_index isn't 0, 1, 2 or 3.`);
  if (earlier.some((channel) => channel.channel_index === channelIndex)) bad(`${place}.channel_index`, `${place.replace(/\[\d+\]$/, "")} has channel_index ${channelIndex} twice.`);
  if (inputKind !== "buffer" && inputKind !== "texture") bad(`${place}.input_kind`, `${place}.input_kind ${JSON.stringify(inputKind ?? null)} isn't buffer or texture.`);
  const bufferName = given.buffer_name ?? null;
  const textureFile = given.texture_file ?? null;
  if (inputKind === "buffer") {
    if (!bufferNames.includes(bufferName)) {
      bad(`${place}.buffer_name`, bufferName === null ? `${place} reads a buffer but names none.` : `${place} reads buffer ${JSON.stringify(bufferName)}, and the folder has no buffer-${bufferName}.glsl${bufferNames.length ? ` (it has ${bufferNames.map((name) => `buffer-${name}.glsl`).join(", ")})` : ""}.`);
    }
    if (textureFile !== null) bad(`${place}.texture_file`, `${place} reads a buffer, so it takes no texture_file.`);
  } else {
    if (typeof textureFile !== "string" || !textureFiles.has(textureFile)) bad(`${place}.texture_file`, textureFile === null ? `${place} reads a texture but names no texture_file.` : `${place} reads ${JSON.stringify(textureFile)}, which isn't a texture in the folder.`);
    if (bufferName !== null) bad(`${place}.buffer_name`, `${place} reads a texture, so it takes no buffer_name.`);
  }
  const filter = given.filter ?? "linear";
  if (filter !== "linear" && filter !== "nearest") bad(`${place}.filter`, `${place}.filter ${JSON.stringify(filter)} isn't linear or nearest.`);
  const wrap = given.wrap ?? (inputKind === "texture" ? "repeat" : "clamp");
  if (wrap !== "clamp" && wrap !== "repeat") bad(`${place}.wrap`, `${place}.wrap ${JSON.stringify(wrap)} isn't clamp or repeat.`);
  return { channel_index: channelIndex, input_kind: inputKind, buffer_name: inputKind === "buffer" ? bufferName : null, texture_file: inputKind === "texture" ? textureFile : null, filter, wrap };
}

/** The folder's manifest as the API takes it: each texture channel naming its image (imageIdOf its file) instead of its file. */
function manifestWithImageIds(manifest, imageIdOf) {
  const passWith = (pass) => ({ ...pass, channels: pass.channels.map(({ texture_file: textureFile, ...channel }) => ({ ...channel, image_id: textureFile === null ? null : imageIdOf(textureFile) })) });
  return { image: passWith(manifest.image), buffers: manifest.buffers.map(passWith) };
}

/**
 * Sends each texture as an image of kind shader_texture, or uses an approved one the game has with the same bytes, and waits until each
 * is approved (at once, unless image matching couldn't check it and a person looks). Answers each { texture_file, image_id, added_image },
 * added_image being the API's answer as-is, or null for one used again.
 */
async function sendTextures(slug, textures) {
  if (!textures.length) return [];
  const { images } = await api("GET", `/games/${slug}`);
  const textureImages = [];
  for (const texture of textures) {
    const textureHash = sha256Of(texture.bytes);
    let imageId = null;
    for (const image of images.filter((candidate) => candidate.kind === "shader_texture" && candidate.review_status === "approved" && candidate.size_bytes === texture.bytes.length)) {
      const stored = await fetch(image.image_url).then((response) => (response.ok ? response.arrayBuffer() : null)).catch(() => null);
      if (stored && sha256Of(new Uint8Array(stored)) === textureHash) {
        imageId = image.id;
        break;
      }
    }
    if (imageId) {
      say(`Using ${texture.textureFile}: the game has it already (${imageId}).`);
      textureImages.push({ texture_file: texture.textureFile, image_id: imageId, added_image: null });
      continue;
    }
    say(`Sending ${texture.textureFile} (${readableSize(texture.bytes.length)})…`);
    const added = await api("POST", `/games/${slug}/images?kind=shader_texture`, texture.bytes);
    textureImages.push({ texture_file: texture.textureFile, image_id: added.image.id, added_image: added });
  }
  let waiting = textureImages.filter((textureImage) => textureImage.added_image && textureImage.added_image.image.review_status !== "approved");
  if (waiting.length) say("Image matching couldn't check a texture just now, so a person at Zaisma looks; waiting a minute…");
  for (let i = 0; i < TEXTURE_CHECK_COUNT && waiting.length; i++) {
    await sleep(TEXTURE_CHECK_INTERVAL_MS);
    const { images: checked } = await api("GET", `/games/${slug}`);
    const statusOf = (textureImage) => checked.find((image) => image.id === textureImage.image_id)?.review_status ?? "rejected";
    const rejected = waiting.find((textureImage) => statusOf(textureImage) === "rejected");
    if (rejected) refuse("shader_texture_not_approved", { message: `${rejected.texture_file} (${rejected.image_id}) was rejected, so the shader wasn't sent.`, field: rejected.texture_file, fix: "The game's images (get_game) give its review_reason; use another texture." }, EXIT_CODES.failed);
    waiting = waiting.filter((textureImage) => statusOf(textureImage) !== "approved");
  }
  if (waiting.length) {
    refuse(
      "shader_texture_not_approved",
      { message: `${waiting[0].texture_file} (${waiting[0].image_id}) waits for a person at Zaisma, usually within a day, so the shader wasn't sent.`, field: waiting[0].texture_file, fix: "Run the same command again once the game's images (get_game) show it approved: it's used then, not sent again." },
      EXIT_CODES.failed,
    );
  }
  return textureImages;
}

/** zaisma shader: sends the folder's textures, then the shader. With --json, { texture_images, added_shader }: the API's answers as-is. */
async function sendShader({ folder }, flags) {
  const { manifest, textures } = await readShaderFolder(folder);
  const textureImages = await sendTextures(flags.game, textures);
  const imageIds = new Map(textureImages.map((textureImage) => [textureImage.texture_file, textureImage.image_id]));
  const answer = await api("POST", `/games/${flags.game}/shaders`, { screen: flags.screen, ...manifestWithImageIds(manifest, (textureFile) => imageIds.get(textureFile)) });
  if (isJson) return printAnswer({ texture_images: textureImages, added_shader: answer });
  console.log(`Sent ${answer.shader.id} for ${answer.shader.screen}: ${answer.shader.review_status}.`);
  if (answer.review_message) console.log(answer.review_message);
  return EXIT_CODES.done;
}

/** Draws the shader as Zaisma's check does, in a headless Chrome on this computer, from the check's own page (shader-check.mjs). */
async function drawInChrome(chromePath, manifest, textures, screen) {
  const input = shaderRenderInputOf(manifestWithImageIds(manifest, (textureFile) => textureFile), screen, textures.map((texture) => ({ imageId: texture.textureFile, bytes: texture.bytes })), true);
  const { textureExpressions, checkExpression } = shaderCheckPageExpressions(input);
  const failed = (error) => refuse("local_chrome_failed", { message: `Chrome on this computer couldn't draw the shader: ${error.message}`, field: process.env.CHROME_PATH ? "CHROME_PATH" : null, fix: "Set CHROME_PATH to another Chrome or Chromium; or give --game <slug> with ZAISMA_KEY set, and it's drawn on Zaisma instead." }, EXIT_CODES.failed);
  say(`Drawing it for ${screen} as Zaisma's check does, in Chrome on this computer; this takes a minute or two…`);
  let chrome;
  try {
    chrome = await openChrome(chromePath, "zaisma-shader-check-");
  } catch (error) {
    failed(error);
  }
  let timer;
  try {
    const { targetId } = await chrome.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await chrome.send("Target.attachToTarget", { targetId, flatten: true });
    const send = (method, parameters) => chrome.send(method, parameters, sessionId);
    // Nothing the check page asks for leaves it.
    chrome.listen(sessionId, (method, parameters) => method === "Fetch.requestPaused" && send("Fetch.failRequest", { requestId: parameters.requestId, errorReason: "BlockedByClient" }).catch(() => {}));
    await send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
    const { frameTree } = await send("Page.getFrameTree");
    await send("Page.setDocumentContent", { frameId: frameTree.frame.id, html: SHADER_CHECK_PAGE });
    const evaluate = async (expression) => {
      const { result: evaluated, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description?.split("\n")[0] ?? exceptionDetails.text);
      return evaluated.value;
    };
    for (const expression of textureExpressions) await evaluate(expression);
    const outOfTime = new Promise((resolve) => (timer = setTimeout(() => resolve(null), SHADER_LIMITS.checkTimeoutSec * 1000)));
    const render = shaderRenderFromPage(await Promise.race([evaluate(checkExpression), outOfTime]), input);
    return { rendererKind: "local_chrome", shaderCheck: await shaderDraftAnswer(render, screen), remainingShaderCheckCount: null, sheetPng: render.sheetPng, textureImages: [] };
  } catch (error) {
    if (error instanceof CommandError) throw error;
    failed(error);
  } finally {
    clearTimeout(timer);
    await chrome.close();
  }
}

/** The kinds a game has several of; it has one of every other. */
const LISTED_PICTURE_KINDS = ["gallery_picture", "update_picture"];

/** The game's shown picture of this kind (and size) with the same bytes, or null. Only an approved one can be read back to compare. */
async function findSamePicture(images, { kind, isSmall, bytes }) {
  const pictureHash = sha256Of(bytes);
  const approved = images.filter((candidate) => candidate.kind === kind && candidate.is_small === isSmall && candidate.review_status === "approved").sort((one, other) => one.created_at.localeCompare(other.created_at));
  // A cover, share picture or background shows only its newest: an older one with the same bytes is sent again, to show.
  const shown = LISTED_PICTURE_KINDS.includes(kind) ? approved : approved.slice(-1);
  for (const image of shown.filter((candidate) => candidate.size_bytes === bytes.length)) {
    const stored = await fetch(image.image_url).then((response) => (response.ok ? response.arrayBuffer() : null)).catch(() => null);
    if (stored && sha256Of(new Uint8Array(stored)) === pictureHash) return image;
  }
  return null;
}

/**
 * zaisma picture <file>... --game <slug> --kind <kind>, and zaisma picture remove <image_id> --game <slug>. Every file is
 * read and checked first, as the API checks it (pictures.mjs), and a gallery's count against the game's: one that would be
 * refused stops the run before anything is sent. Then each is sent in order; --show sets a background that passed.
 */
async function picture(command, values, flags) {
  if (command === "picture remove") {
    const answer = await api("DELETE", `/games/${flags.game}/images/${encodeURIComponent(values.image_id)}`);
    if (isJson) return printAnswer(answer);
    console.log(`Removed picture ${answer.removed_image_id} from ${flags.game}.\nPASS`);
    return EXIT_CODES.done;
  }
  const kind = flags.kind;
  const isSmall = Boolean(flags.small);
  const isScreenshot = Boolean(flags.screenshot);
  const isBackground = kind === "background" || kind === "phone_background";
  if (flags.show && !isBackground) refuse("conflicting_flags", { message: `--show is only for kind background or phone_background, and this is ${kind}.`, field: "show", fix: "Leave --show out: an approved cover, share picture or gallery picture shows by itself." });
  const paths = values.file ?? [];
  if (paths.length > 1 && !LISTED_PICTURE_KINDS.includes(kind)) refuse("conflicting_flags", { message: `${paths.length} files were given for kind ${kind}, and a game has one ${kind === "square" ? "square cover" : kind.replaceAll("_", " ")}${isSmall ? " in its small size" : ""}.`, field: "file", fix: "Give one file, or several with --kind gallery_picture or update_picture." });
  const focus = flags.focus === undefined ? null : /^(\d{1,2}|100),(\d{1,2}|100)$/.exec(String(flags.focus));
  if (flags.focus !== undefined && !focus) refuse("bad_focus", { message: `--focus ${flags.focus} isn't two whole numbers from 0 to 100.`, field: "focus", fix: "Give the percents from the left and the top, like --focus 60,40." });
  if (focus && kind !== "key_art" && kind !== "tall_key_art" && kind !== "update_picture") refuse("conflicting_flags", { message: `--focus is only for kind key_art, tall_key_art or update_picture, and this is ${kind}.`, field: "focus", fix: "Leave --focus out." });
  // Read and check every file before anything is sent.
  const pictures = [];
  for (const path of paths) {
    const bytes = new Uint8Array(await readFile(path).catch(() => refuse("not_a_file", { message: `${path} can't be read.`, field: "file", fix: "Give a PNG, JPEG or WebP file." })));
    const checked = checkPicture(bytes, kind, { isSmall, isScreenshot });
    if (checked.problem) refuse(checked.problem.code, { message: `${path}: ${checked.problem.message} Nothing was sent.`, field: checked.problem.field, fix: checked.problem.fix }, EXIT_CODES.failed);
    pictures.push({ path, bytes, ...checked.picture });
  }
  const { images } = await api("GET", `/games/${flags.game}`);
  // A picture the game already shows, the same bytes, isn't sent again: a run that stopped partway runs again safely.
  for (const each of pictures) each.shownImage = await findSamePicture(images, { kind, isSmall, bytes: each.bytes });
  const newPictures = pictures.filter((each) => !each.shownImage);
  if (kind === "gallery_picture") {
    const keptCount = images.filter((image) => image.kind === "gallery_picture" && image.review_status !== "rejected").length;
    if (keptCount + newPictures.length > PICTURE_LIMITS.maximumGalleryPictureCount) {
      refuse("too_many_gallery_pictures", { message: `${flags.game}'s gallery has ${keptCount} pictures, and ${newPictures.length} more would pass ${PICTURE_LIMITS.maximumGalleryPictureCount}, the most it can have. Nothing was sent.`, field: "file", fix: `Send up to ${Math.max(0, PICTURE_LIMITS.maximumGalleryPictureCount - keptCount)}, or remove one first: zaisma picture remove <image_id> --game ${flags.game}.` }, EXIT_CODES.failed);
    }
  }
  if (kind === "update_picture") {
    const keptCount = images.filter((image) => image.kind === "update_picture" && image.review_status !== "rejected").length;
    if (keptCount + newPictures.length > MAXIMUM_UPDATE_PICTURE_COUNT) {
      refuse("too_many_update_pictures", { message: `${flags.game} has ${keptCount} update pictures, and ${newPictures.length} more would pass ${MAXIMUM_UPDATE_PICTURE_COUNT}, the most it can keep. Nothing was sent.`, field: "file", fix: `Remove one no update page shows first: zaisma picture remove <image_id> --game ${flags.game}.` }, EXIT_CODES.failed);
    }
  }
  const query = `kind=${kind}${isSmall ? "&is_small=true" : ""}${isScreenshot ? "&is_screenshot=true" : ""}${focus ? `&focus_x_pct=${focus[1]}&focus_y_pct=${focus[2]}` : ""}`;
  const sent = [];
  const knownImageIds = new Set(images.map((image) => image.id));
  for (const each of pictures) {
    if (each.shownImage) {
      sent.push({ path: each.path, image: each.shownImage, review_message: "The game has it already; not sent again." });
      say(`${each.path}: the game has it already (${each.shownImage.id}); not sent again.`);
      continue;
    }
    // A picture isn't safe to send twice: when the answer is lost, the game's pictures say whether it landed first.
    const findLanded = async () => {
      const { images: now } = await api("GET", `/games/${flags.game}`);
      const landed = now.find((image) => !knownImageIds.has(image.id) && image.kind === kind && image.is_small === isSmall && (kind === "logo" || image.size_bytes === each.bytes.length)); // A logo is kept trimmed, so its size changes.
      return landed ? { image: landed, review_message: landed.review_status === "approved" ? "It's on the game page now." : "It landed, and waits for its check: get_game shows when it's approved." } : null;
    };
    const answer = await api("POST", `/games/${flags.game}/images?${query}`, each.bytes, { findLanded });
    knownImageIds.add(answer.image.id);
    sent.push({ path: each.path, image: answer.image, review_message: answer.review_message });
    say(`${each.path} (${each.widthPx} by ${each.heightPx}${kind === "update_picture" ? `, ${answer.image.id}` : ""}): ${answer.review_message}`);
  }
  let background = null;
  const shown = sent.at(-1)?.image;
  if (flags.show && shown?.review_status === "approved") {
    background = (await api("PUT", `/games/${flags.game}/backgrounds/${kind === "background" ? "wide" : "phone"}`, { source: "image", image_id: shown.id })).background;
    say(`It shows on ${flags.game}'s page on ${kind === "background" ? "wide screens" : "phones"} now.`);
  }
  if (isJson) return printAnswer({ sent_images: sent.map((each) => ({ path: each.path, image: each.image })), background });
  const isEveryApproved = sent.every((each) => each.image.review_status === "approved");
  if (isBackground && !flags.show && isEveryApproved) console.log(`Show it on the game page with --show or set_background.`);
  console.log(isEveryApproved ? "PASS" : "WAITING");
  return EXIT_CODES.done;
}

/** zaisma key-art-video <file.mp4> --game <slug>, and zaisma key-art-video remove --game <slug>. */
async function keyArtVideo(command, values, flags) {
  if (command === "key-art-video remove") {
    const removed = await api("DELETE", `/games/${flags.game}/key-art-video`);
    if (isJson) return printAnswer(removed);
    console.log(`Removed ${flags.game}'s key art video.\nPASS`);
    return EXIT_CODES.done;
  }
  const videoBytes = await readFile(values.file).catch(() => refuse("not_a_file", { message: `${values.file} can't be read.`, field: "file", fix: "Give the video's MP4 file." }));
  const answer = await api("PUT", `/games/${flags.game}/key-art-video`, new Uint8Array(videoBytes));
  if (isJson) return printAnswer(answer);
  console.log(`${answer.review_message}\n${answer.key_art_video.review_status === "approved" ? "PASS" : "WAITING"}`);
  return EXIT_CODES.done;
}

/** zaisma update-clip <file.mp4> --game <slug>. */
async function updateClip(values, flags) {
  const clipBytes = await readFile(values.file).catch(() => refuse("not_a_file", { message: `${values.file} can't be read.`, field: "file", fix: "Give the clip's MP4 file." }));
  const answer = await api("PUT", `/games/${flags.game}/update-clips`, new Uint8Array(clipBytes));
  if (isJson) return printAnswer(answer);
  console.log(`${answer.update_clip.id}\n${answer.review_message}\n${answer.update_clip.review_status === "approved" ? "PASS" : "WAITING"}`);
  return EXIT_CODES.done;
}

/** zaisma trailer <file.mp4> --game <slug>, zaisma trailer --youtube <link> --game <slug>, zaisma trailer start <seconds> --game <slug>, and zaisma trailer remove --game <slug>. */
async function trailer(command, values, flags) {
  if (command === "trailer remove") {
    const answer = await api("DELETE", `/games/${flags.game}/trailer`);
    if (isJson) return printAnswer(answer);
    console.log(`Removed ${flags.game}'s trailer: its gallery opens on its cover again.\nPASS`);
    return EXIT_CODES.done;
  }
  if (command === "trailer start") {
    if (!/^\d{1,3}$/.test(values.seconds)) refuse("bad_highlight_start", { message: `${JSON.stringify(values.seconds)} isn't a whole number of seconds.`, field: "seconds", fix: "Like: npx @zaisma/cli trailer start 12 --game <slug>" });
    const answer = await api("PATCH", `/games/${flags.game}/trailer`, { highlight_start_sec: Number(values.seconds) });
    if (isJson) return printAnswer(answer);
    console.log(`${flags.game}'s trailer starts ${answer.trailer.highlight_start_sec} seconds in when it plays by itself.\nPASS`);
    return EXIT_CODES.done;
  }
  if (Boolean(values.file) === Boolean(flags.youtube)) refuse("missing_field", { message: values.file ? "Give a file or --youtube, not both." : "Give the trailer's MP4 file, or --youtube <link>.", field: "file", fix: "Like: npx @zaisma/cli trailer trailer.mp4 --game <slug>, or npx @zaisma/cli trailer --youtube https://youtu.be/… --game <slug>" });
  let answer;
  if (flags.youtube) {
    answer = await api("PUT", `/games/${flags.game}/trailer`, { youtube_url: flags.youtube });
  } else {
    const trailerBytes = await readFile(values.file).catch(() => refuse("not_a_file", { message: `${values.file} can't be read.`, field: "file", fix: "Give the trailer's MP4 file." }));
    answer = await api("PUT", `/games/${flags.game}/trailer/file`, new Uint8Array(trailerBytes));
  }
  if (isJson) return printAnswer(answer);
  console.log(`${answer.review_message}\n${answer.trailer.review_status === "approved" ? "PASS" : "WAITING"}`);
  return EXIT_CODES.done;
}

/** zaisma clip <file> --game <slug> [--still <picture>], and zaisma clip remove --game <slug>. */
async function clip(command, values, flags) {
  if (command === "clip remove") {
    const answer = await api("DELETE", `/games/${flags.game}/clip`);
    if (isJson) return printAnswer(answer);
    console.log(`Removed ${flags.game}'s clip: its links show the share picture or cover again.\nPASS`);
    return EXIT_CODES.done;
  }
  const clipBytes = await readFile(values.file).catch(() => refuse("not_a_file", { message: `${values.file} can't be read.`, field: "file", fix: "Give the clip's MP4 file, like the one play-locally's Record a clip saved." }));
  let stillBytes;
  if (flags.still) stillBytes = await readFile(flags.still).catch(() => refuse("not_a_file", { message: `${flags.still} can't be read.`, field: "still", fix: "Give the clip's first frame as a PNG, JPEG or WebP picture." }));
  else {
    const chromePath = findChrome([join(process.cwd(), ".wrangler/chrome"), join(process.cwd(), "chrome")]);
    if (!chromePath) refuse("no_chrome", { message: "There's no Chrome on this computer to take the clip's first frame.", field: "still", fix: "Install Chrome (or set CHROME_PATH), or give the first frame with --still <picture>, like: ffmpeg -i clip.mp4 -frames:v 1 still.jpg" });
    stillBytes = await firstFrameInChrome(chromePath, clipBytes);
  }
  const answer = await api("PUT", `/games/${flags.game}/clip`, { clip_base64: clipBytes.toString("base64"), still_base64: Buffer.from(stillBytes).toString("base64") });
  if (isJson) return printAnswer(answer);
  console.log(`${answer.review_message}\nThe clip: ${answer.clip.clip_url}\n${answer.clip.review_status === "approved" ? "PASS" : "WAITING"}`);
  return EXIT_CODES.done;
}

/** A clip's first frame as a JPEG, decoded by the Chrome on this computer; nothing the page asks for leaves it. */
async function firstFrameInChrome(chromePath, clipBytes) {
  const failed = (error) => refuse("local_chrome_failed", { message: `Chrome on this computer couldn't take the clip's first frame: ${error.message}`, field: "still", fix: "Make sure the clip is an H.264 MP4 (Chromium builds may lack H.264: set CHROME_PATH to Google Chrome), or give it with --still <picture>, like: ffmpeg -i clip.mp4 -frames:v 1 still.jpg" }, EXIT_CODES.failed);
  let chrome;
  try {
    chrome = await openChrome(chromePath, "zaisma-clip-still-");
  } catch (error) {
    failed(error);
  }
  try {
    const { targetId } = await chrome.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await chrome.send("Target.attachToTarget", { targetId, flatten: true });
    const send = (method, parameters) => chrome.send(method, parameters, sessionId);
    chrome.listen(sessionId, (method, parameters) => method === "Fetch.requestPaused" && send("Fetch.failRequest", { requestId: parameters.requestId, errorReason: "BlockedByClient" }).catch(() => {}));
    await send("Fetch.enable", { patterns: [{ urlPattern: "http*" }] });
    const { result: evaluated, exceptionDetails } = await send("Runtime.evaluate", {
      expression: `(async () => {
        const video = document.createElement("video");
        video.muted = true; video.preload = "auto";
        video.src = URL.createObjectURL(await (await fetch("data:video/mp4;base64,${clipBytes.toString("base64")}")).blob());
        await new Promise((done, fail) => { video.onloadeddata = done; video.onerror = () => fail(new Error("it can't play this video")); });
        video.currentTime = 0;
        await new Promise((done) => (video.readyState >= 2 ? done() : (video.onseeked = done)));
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth; canvas.height = video.videoHeight;
        canvas.getContext("2d").drawImage(video, 0, 0);
        return canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
      })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description?.split("\n")[0] ?? exceptionDetails.text);
    return Buffer.from(evaluated.value, "base64");
  } catch (error) {
    if (error instanceof CommandError) throw error;
    failed(error);
  } finally {
    await chrome.close();
  }
}

/** Draws the shader on Zaisma, as a check before sending (POST /games/:slug/shader-checks), after sending its textures; downloads its sheet. */
async function drawOnZaisma(slug, manifest, textures, screen) {
  const textureImages = await sendTextures(slug, textures);
  const imageIds = new Map(textureImages.map((textureImage) => [textureImage.texture_file, textureImage.image_id]));
  say(`Drawing it for ${screen} on Zaisma; this takes a minute or two…`);
  const answer = await api("POST", `/games/${slug}/shader-checks`, { screen, ...manifestWithImageIds(manifest, (textureFile) => imageIds.get(textureFile)) });
  let sheetPng = null;
  if (answer.shader_check.sheet_url) {
    const response = await fetch(answer.shader_check.sheet_url).catch(() => null);
    if (response?.ok) sheetPng = new Uint8Array(await response.arrayBuffer());
  }
  return { rendererKind: "zaisma", shaderCheck: answer.shader_check, remainingShaderCheckCount: answer.remaining_shader_check_count, sheetPng, textureImages };
}

/**
 * zaisma check on a shader's folder: drawn in Chrome on this computer when there is one, otherwise on Zaisma (--game and ZAISMA_KEY),
 * with its sheet saved beside the folder. Ends with problems_found when it doesn't compile, is too slow at a level or flashes; its notes
 * never change the exit code. --json prints { renderer_kind, shader_check, remaining_shader_check_count, sheet_file, texture_images }.
 */
async function checkShaderFolder(folder, flags) {
  if (flags["draw-on-zaisma"] && !flags.game) refuse("missing_field", { message: "--draw-on-zaisma needs --game: the game to draw it for.", field: "--game", fix: `Run it as: zaisma check ${folder} --game <slug> --draw-on-zaisma, with ZAISMA_KEY set.` });
  const { manifest, textures } = await readShaderFolder(folder);
  const screen = flags.screen ?? "wide";
  const canDrawOnZaisma = Boolean(flags.game && KEY);
  const hasWebSocket = typeof globalThis.WebSocket === "function";
  const chromePath = flags["draw-on-zaisma"] ? null : findChrome([join(process.cwd(), ".wrangler/chrome"), join(process.cwd(), "chrome")]);
  let drawn = null;
  if (chromePath && hasWebSocket) {
    try {
      drawn = await drawInChrome(chromePath, manifest, textures, screen);
    } catch (error) {
      if (!(error instanceof CommandError && error.error.code === "local_chrome_failed" && canDrawOnZaisma)) throw error;
      say(`${error.error.message} Drawing it on Zaisma instead.`);
    }
  } else if (!canDrawOnZaisma && !flags["draw-on-zaisma"]) {
    if (chromePath) refuse("needs_newer_node", { message: `Drawing a shader in Chrome on this computer needs Node 22 or newer; this is ${process.version}.`, field: null, fix: "Run it with Node 22 or newer; or give --game <slug> with ZAISMA_KEY set to draw it on Zaisma." }, EXIT_CODES.failed);
    refuse("no_chrome", { message: "There's no Chrome on this computer to draw the shader in.", field: "--game", fix: "Install Chrome, or set CHROME_PATH to a Chrome or Chromium; or give --game <slug> with ZAISMA_KEY set to draw it on Zaisma (up to 100 checks a day)." }, EXIT_CODES.failed);
  }
  drawn ??= await drawOnZaisma(flags.game, manifest, textures, screen);
  const sheetPath = drawn.sheetPng ? `${resolve(folder)}-${screen}-check.png` : null;
  if (sheetPath) await writeFile(sheetPath, drawn.sheetPng);
  const sheetFile = sheetPath ? relative(process.cwd(), sheetPath) || sheetPath : null;
  const isPassing = isShaderCheckPassing(drawn.shaderCheck);
  if (isJson) printJson({ renderer_kind: drawn.rendererKind, shader_check: drawn.shaderCheck, remaining_shader_check_count: drawn.remainingShaderCheckCount, sheet_file: sheetFile, texture_images: drawn.textureImages });
  else printShaderCheck(drawn, { folder, screen, sheetFile, slug: flags.game ?? null, isPassing });
  return isPassing ? EXIT_CODES.done : EXIT_CODES.problems_found;
}

/** A shader check for people: what it measured against each limit, the glass, the notes and where its sheet is. */
function printShaderCheck({ rendererKind, shaderCheck, remainingShaderCheckCount }, { folder, screen, sheetFile, slug, isPassing }) {
  console.log(rendererKind === "local_chrome" ? `Drawn for ${screen} in Chrome on this computer, in software, as Zaisma's check draws it.` : `Drawn for ${screen} on Zaisma (${remainingShaderCheckCount} checks left today).`);
  if (shaderCheck.compile_error) {
    console.log(`  ${shaderCheck.compile_error} [shader_does_not_compile]\n  Line numbers are the pass's own.`);
  } else {
    const levelCount = shaderCheck.quality_checks.length;
    for (const qualityCheck of shaderCheck.quality_checks) {
      const isTooSlow = qualityCheck.check_frame_ms > qualityCheck.maximum_check_frame_ms;
      console.log(`  ${levelCount > 1 ? `Quality ${qualityCheck.quality_level}` : "A frame"}: ${qualityCheck.check_frame_ms} ms in the check; the most is ${qualityCheck.maximum_check_frame_ms}${isTooSlow ? ". Too slow [shader_too_slow]" : "."}`);
    }
    if (shaderCheck.quality_checks.some((qualityCheck) => qualityCheck.check_frame_ms > qualityCheck.maximum_check_frame_ms)) console.log("  Fix: draw less (fewer steps, octaves or lights), or less where iQuality is lower.");
    if (shaderCheck.flash_count !== null) {
      const isFlashing = shaderCheck.flash_count > SHADER_LIMITS.maximumFlashCountPerSec;
      console.log(`  Flashes: at most ${shaderCheck.flash_count} in a second; the most is ${SHADER_LIMITS.maximumFlashCountPerSec}${isFlashing ? ". Too many [shader_flashes]: flashing can cause seizures; change brightness slowly." : "."}`);
    }
    if (shaderCheck.is_glass_smoked !== null) console.log(`  The glass over it: ${shaderCheck.is_glass_smoked ? "smoked" : "light"}, tinted ${shaderCheck.glass_tint_pct}%.`);
  }
  for (const note of shaderCheck.notes) console.log(`  · ${note.message} Fix: ${note.fix} [${note.code}]`);
  if (sheetFile) console.log(`The sheet (wide and phone under Zaisma's glass, small, what changes between frames, and its pixels close up): ${sheetFile}`);
  else if (shaderCheck.sheet_url) console.log(`The sheet, for a day: ${shaderCheck.sheet_url}`);
  console.log(isPassing ? `Ready to send: zaisma shader ${folder} --game ${slug ?? "<slug>"} --screen ${screen}` : "Fix what's above, then check again.");
}

const sha256Of = (text) => createHash("sha256").update(text).digest("hex");
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A path's file kind for findOutsideReferences, or null when its text isn't read. */
const fileKindOf = (path) => ({ html: "html", htm: "html", css: "css", js: "module", mjs: "module" })[extensionOf(path)] ?? null;
/** One file's place to another's, as a page or a module writes it: ./ or ../ first. */
const relativePath = (fromPath, toPath) => {
  const path = posix.relative(posix.dirname(fromPath), toPath);
  return path.startsWith("../") ? path : `./${path}`;
};
const TYPE_EXTENSIONS = { "text/css": "css", "text/javascript": "js", "application/javascript": "js", "application/json": "json", "application/wasm": "wasm", "font/woff2": "woff2", "font/woff": "woff", "font/ttf": "ttf", "font/otf": "otf", "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/avif": "avif", "image/svg+xml": "svg", "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/wav": "wav" };

/** Unpacks a gzip (it starts 1f 8b) or brotli file. */
async function unpack(source, target) {
  const handle = await open(source);
  const start = new Uint8Array(2);
  await handle.read(start, 0, 2, 0);
  await handle.close();
  await pipeline(createReadStream(source), start[0] === 0x1f && start[1] === 0x8b ? createGunzip() : createBrotliDecompress(), createWriteStream(target));
}

/**
 * Fixes two blockers in what's uploaded, never in the folder: unpacks pre-compressed files, and downloads
 * what the page, its stylesheets and its modules load from outside sites into zaisma-outside/<site>/<path>,
 * pointing the game at them. Works in a temporary folder (temporaryFolder, for the caller to remove) and
 * answers the files to upload and what changed, for people.
 */
async function fixUpload(givenFiles) {
  const temporaryFolder = await mkdtemp(join(tmpdir(), "zaisma-upload-"));
  const filesByPath = new Map(givenFiles.map((file) => [file.path, { ...file }]));
  const changes = [];
  const writeTemporary = async (path, bytes) => {
    const full = join(temporaryFolder, ...path.split("/"));
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, bytes);
    return full;
  };

  // Unpack, then put the unpacked names wherever the game names the packed ones.
  const renames = [];
  for (const file of [...filesByPath.values()]) {
    const extension = extensionOf(file.path);
    if (!PRECOMPRESSED_EXTENSIONS.includes(extension)) continue;
    const unpackedPath = file.path.slice(0, -extension.length - 1);
    filesByPath.delete(file.path);
    renames.push([posix.basename(file.path), posix.basename(unpackedPath)]);
    if (filesByPath.has(unpackedPath)) {
      changes.push(`Left out ${file.path}: ${unpackedPath} is there already`);
      continue;
    }
    const full = join(temporaryFolder, ...unpackedPath.split("/"));
    await mkdir(dirname(full), { recursive: true });
    try {
      await unpack(file.full, full);
    } catch {
      refuse("unpack_failed", { message: `${file.path} couldn't be unpacked as gzip or brotli.`, field: "folder", fix: "Turn off compression in the engine's build settings (Unity: Publishing Settings, Compression Format: Disabled) and build again." }, EXIT_CODES.failed);
    }
    filesByPath.set(unpackedPath, { path: unpackedPath, full, sizeBytes: (await stat(full)).size, contentText: fileKindOf(unpackedPath) ? await readFile(full, "utf8") : null });
    changes.push(`Unpacked ${file.path} into ${unpackedPath}`);
  }
  const texts = new Map([...filesByPath.values()].filter((file) => file.contentText !== null).map((file) => [file.path, file.contentText]));
  const editedPaths = new Set();
  if (renames.length) {
    for (const file of filesByPath.values()) if (extensionOf(file.path) === "json") texts.set(file.path, await readFile(file.full, "utf8"));
    for (const [path, text] of texts) {
      let changed = text;
      for (const [packedName, unpackedName] of renames) changed = changed.replace(new RegExp(`(?<![\\w.-])${escapeRegExp(packedName)}(?![\\w.-])`, "g"), unpackedName);
      if (changed !== text) {
        texts.set(path, changed);
        editedPaths.add(path);
      }
    }
  }

  // Download what the game loads from outside sites, and what those files load, each once.
  const takenPaths = new Set([...filesByPath.keys()].map((path) => path.toLowerCase()));
  const pathsByUrl = new Map();
  const downloads = [];
  let freeSlotCount = 4;
  const waiting = [];
  const takeSlot = () => (freeSlotCount > 0 ? (freeSlotCount--, Promise.resolve()) : new Promise((resolve) => waiting.push(resolve)));
  const freeSlot = () => (waiting.length ? waiting.shift()() : freeSlotCount++);
  const unreachable = (url, why) => refuse("outside_file_unreachable", { message: `${url} couldn't be downloaded: ${why}.`, field: url, fix: "Check the address, or download it into the game's folder yourself and point the game at it by its path." }, EXIT_CODES.failed);

  /** Where a downloaded file goes; null when its extension has to come from what the site answers. */
  const outsidePath = (url, extension) => {
    const parsed = new URL(url);
    const site = parsed.host.replace(/[^A-Za-z0-9.-]/g, "_");
    const parts = parsed.pathname.split("/").filter(Boolean).map((part) => {
      let name = part;
      try {
        name = decodeURIComponent(part);
      } catch {}
      return name.replace(/[^A-Za-z0-9._@+~-]/g, "_").replace(/^\./, "_");
    });
    if (!parts.length) parts.push("index");
    const last = parts[parts.length - 1];
    const urlExtension = extensionOf(last);
    const isAllowed = GAME_FILE_EXTENSIONS.includes(urlExtension);
    // A module may keep .mjs where a script would be .js.
    const finalExtension = isAllowed && (extension === null || urlExtension === extension || (extension === "js" && urlExtension === "mjs")) ? urlExtension : extension;
    if (!finalExtension) return null;
    if (parsed.search || !isAllowed || urlExtension !== finalExtension) parts[parts.length - 1] = `${isAllowed ? last.slice(0, -urlExtension.length - 1) : last}-${sha256Of(url).slice(0, 8)}.${finalExtension}`;
    let path = [OUTSIDE_FOLDER, site, ...parts].join("/");
    if (path.length > 200 || takenPaths.has(path.toLowerCase())) path = `${OUTSIDE_FOLDER}/${site}/${sha256Of(url).slice(0, 16)}.${finalExtension}`;
    takenPaths.add(path.toLowerCase());
    return path;
  };
  const codeExtension = { script: "js", module: "js", import_map: "js", style: "css", file: null };

  /** The downloaded file's path for a URL, downloading it (and what it loads) once. */
  const pull = (url, referenceKind) => {
    if (pathsByUrl.has(url)) return pathsByUrl.get(url);
    if (pathsByUrl.size >= MAXIMUM_OUTSIDE_FILE_COUNT) refuse("too_many_outside_files", { message: `The game loads more than ${MAXIMUM_OUTSIDE_FILE_COUNT} files from outside sites.`, field: "folder", fix: "Put its libraries in the game's folder (npm install and a bundler, or download them) and load them by their paths." }, EXIT_CODES.failed);
    const knownPath = outsidePath(url, codeExtension[referenceKind] ?? null);
    const download = (async () => {
      await takeSlot();
      let response;
      let bytes;
      try {
        response = await fetch(url, { headers: { "user-agent": DOWNLOAD_USER_AGENT }, redirect: "follow", signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_SEC * 1000) });
        if (!response.ok) unreachable(url, `the site answered ${response.status}`);
        if (Number(response.headers.get("content-length") ?? 0) > MAXIMUM_OUTSIDE_FILE_SIZE_BYTES) unreachable(url, "it's over 100 MB");
        bytes = new Uint8Array(await response.arrayBuffer());
      } catch (error) {
        if (error instanceof CommandError) throw error;
        unreachable(url, error.cause?.message ?? error.message);
      } finally {
        freeSlot();
      }
      if (bytes.length > MAXIMUM_OUTSIDE_FILE_SIZE_BYTES) unreachable(url, "it's over 100 MB");
      const path = knownPath ?? outsidePath(url, TYPE_EXTENSIONS[(response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase()] ?? "bin");
      if (referenceKind === "module" || referenceKind === "import_map" || referenceKind === "style") {
        const text = new TextDecoder().decode(bytes);
        const rewritten = await rewriteReferences(path, text, findOutsideReferences(text, referenceKind === "style" ? "css" : "module", { baseUrl: response.url || url }));
        if (rewritten !== text) bytes = new TextEncoder().encode(rewritten);
      }
      filesByPath.set(path, { path, full: await writeTemporary(path, bytes), sizeBytes: bytes.length, contentText: null });
      changes.push(`Downloaded ${url} into ${path}`);
      return path;
    })();
    download.catch(() => {});
    downloads.push(download);
    const path = knownPath ? Promise.resolve(knownPath) : download;
    pathsByUrl.set(url, path);
    return path;
  };

  /** A text with each reference pointing at its downloaded file instead (an import map's prefix at its folder). */
  async function rewriteReferences(fromPath, text, references) {
    let rewritten = text;
    for (const reference of [...references].reverse()) {
      let toPath;
      if (reference.referenceKind === "import_map" && reference.importMapKey?.endsWith("/")) {
        const prefixUrl = reference.url.endsWith("/") ? reference.url : `${reference.url}/`;
        // Each import under the prefix in the game's own code, like "three/addons/controls/OrbitControls.js" (not the import map's own key).
        const pattern = new RegExp(`(["'])${escapeRegExp(reference.importMapKey)}([^"'\\n]+)\\1`, "g");
        for (const ownText of texts.values()) for (const match of ownText.matchAll(pattern)) await pull(prefixUrl + match[2], "module");
        const parsed = new URL(prefixUrl);
        toPath = [OUTSIDE_FOLDER, parsed.host.replace(/[^A-Za-z0-9.-]/g, "_"), ...parsed.pathname.split("/").filter(Boolean)].join("/") + "/";
      } else toPath = await pull(reference.url, reference.referenceKind);
      rewritten = rewritten.slice(0, reference.start) + relativePath(fromPath, toPath) + (toPath.endsWith("/") ? "/" : "") + rewritten.slice(reference.end);
    }
    return rewritten;
  }

  for (const [path, text] of texts) {
    const fileKind = fileKindOf(path);
    const references = fileKind ? findOutsideReferences(text, fileKind) : [];
    if (!references.length) continue;
    texts.set(path, await rewriteReferences(path, text, references));
    editedPaths.add(path);
  }
  for (let i = 0; i < downloads.length; i++) await downloads[i];
  for (const path of editedPaths) {
    const bytes = new TextEncoder().encode(texts.get(path));
    filesByPath.set(path, { ...filesByPath.get(path), full: await writeTemporary(path, bytes), sizeBytes: bytes.length });
    changes.push(`Pointed ${path} at them`);
  }
  return { files: [...filesByPath.values()], changes, temporaryFolder };
}

/** Before a publish with --match-update-mode now or at_once: what it does to live matches, and how many players are in a room right now (on stderr, so --json stays clean). */
async function sayMatchUpdateNow(slug) {
  const answer = await api("GET", `/games/${slug}`).catch(() => null);
  const inRoomPlayerCount = typeof answer?.in_room_player_count === "number" ? answer.in_room_player_count : null;
  const who = inRoomPlayerCount === null ? "" : inRoomPlayerCount === 0 ? " Nobody is in a room right now." : ` ${inRoomPlayerCount} ${inRoomPlayerCount === 1 ? "player is" : "players are"} in a room right now.`;
  console.error(`Updating running games now: every live room saves as it is at the switch, its players stay in and their games reload. A match goes on where it was, so one your game server can't read in onRestored is lost.${who} Smoother: leave --match-update-mode out (matches finish on their version), and switch at a natural break with onVersionUpdate or Zaisma.versions.`);
}

function sha256(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(file).on("data", (chunk) => hash.update(chunk)).on("end", () => resolve(hash.digest("hex"))).on("error", reject);
  });
}

async function sendInParts(file, progress) {
  const start = await api("POST", `/files/${file.sha256}/parts`, { size_bytes: file.size_bytes }, { isRetried: true });
  if (start.storage_status === "already_stored") return;
  const handle = await open(file.full);
  const parts = [];
  try {
    for (let partNumber = 1, offsetBytes = 0; offsetBytes < file.size_bytes; partNumber++, offsetBytes += start.part_size_bytes) {
      const chunk = new Uint8Array(Math.min(start.part_size_bytes, file.size_bytes - offsetBytes));
      await handle.read(chunk, 0, chunk.length, offsetBytes);
      const part = await api("PUT", `/files/${file.sha256}/parts/${partNumber}?upload_id=${encodeURIComponent(start.upload_id)}`, chunk);
      parts.push({ part_number: part.part_number, etag: part.etag });
      progress(offsetBytes + chunk.length);
    }
  } finally {
    await handle.close();
  }
  await api("POST", `/files/${file.sha256}/parts/done`, { upload_id: start.upload_id, parts });
}

const readableSize = (sizeBytes) => (sizeBytes >= 1024 ** 3 ? `${(sizeBytes / 1024 ** 3).toFixed(1)} GB` : sizeBytes >= 1048576 ? `${(sizeBytes / 1048576).toFixed(1)} MB` : `${Math.ceil(sizeBytes / 1024)} KB`);
const sleep = (durationMs) => new Promise((resolve) => setTimeout(resolve, durationMs));
/** A running count of what's sent, for people watching; left out with --json, where stdout is only the answer. */
const showProgress = (text) => isJson || process.stdout.write(`\r  ${text}   `);

/** Uploads a version and waits for its scan. With --json, prints the last version answer as-is; the exit code says how the scan went. */
async function upload({ folder }, flags) {
  const slug = flags.game;
  const gameFolder = await readGameFolder(folder);
  const { problems, engine_export: engineExport } = await checkGame(gameFolder, slug);
  const refused = problems.find((problem) => problem.problem_kind === "refused" && !problem.is_fixed_by_upload_command);
  if (refused) {
    printProblems(problems, PROBLEM_GROUPS.slice(0, 2));
    throw new CommandError({ code: refused.code, message: refused.message, field: "folder", fix: refused.fix, retry_after_sec: null }, EXIT_CODES.failed.exitCode);
  }
  printProblems(problems, PROBLEM_GROUPS.slice(1, 2));
  printEngineExport(engineExport);
  if (gameFolder.hiddenPaths.length) say(`Leaving out hidden files: ${gameFolder.hiddenPaths.slice(0, 5).join(", ")}${gameFolder.hiddenPaths.length > 5 ? "…" : ""}`);
  await layServerCopies(folder, gameFolder.files);
  const pieceRecord = await builtGamePieceRecord(folder, gameFolder.files);
  if (pieceRecord) {
    gameFolder.files.push(pieceRecord);
    say(`Sending the game's ${RECORD_PATH} with its build, from ${relative(process.cwd(), pieceRecord.full) || pieceRecord.full}: the pieces it names list the game as using them.`);
  }

  const fixed = await fixUpload(gameFolder.files);
  try {
    let hasShownProgress = false;
    const compressed = await compressPictures(fixed.files, { temporaryFolder: fixed.temporaryFolder, compressionMode: flags["picture-compression"] ?? "high_quality", progress: (text) => (hasShownProgress = true) && showProgress(text) });
    fixed.files = compressed.files;
    fixed.changes.push(...compressed.changes);
    const copied = await addModelCopies(fixed.files, { temporaryFolder: fixed.temporaryFolder, progress: (text) => (hasShownProgress = true) && showProgress(text) });
    fixed.files = copied.files;
    fixed.changes.push(...copied.changes);
    // Packed last, from the code as it's sent; packed code Zaisma would refuse is left in its own files.
    const packed = await packCode(fixed.files, { temporaryFolder: fixed.temporaryFolder, packingMode: flags["code-packing"] ?? "on", isPassing: async (files) => !(await serverRefusals(files))?.size });
    fixed.files = packed.files;
    fixed.changes.push(...packed.changes);
    if (hasShownProgress && !isJson) process.stdout.write("\n");
    if (fixed.changes.length) {
      say("Changed in this upload only (your folder stays as it is):");
      for (const change of fixed.changes) say(`  ${change}`);
    }
    return await sendVersion(slug, fixed.files, flags, folder);
  } finally {
    await rm(fixed.temporaryFolder, { recursive: true, force: true });
  }
}

/**
 * The game server's copy of each file a piece's two sides share, sent as the game's copy (docs/PIECES.md: one copy, the
 * game's, both build from), in this upload only. A game server's copy changed on its own is sent as it is, and said.
 */
async function layServerCopies(folder, files) {
  let differing;
  try {
    differing = await differingSidesOf(resolve(folder), await readRecord(resolve(folder)));
  } catch (error) {
    if (error instanceof PiecesError) return;
    throw error;
  }
  const byPath = new Map(files.map((file) => [file.path, file]));
  const laid = [];
  for (const file of differing) {
    const gameFile = byPath.get(file.gamePath);
    if (!gameFile) continue;
    if (file.changedSide !== "game") {
      say(`${file.serverPath} was changed on its own, so it's sent as it is and the game server runs other code than the game: move the change into ${file.gamePath}, the one copy both build from (zaisma pieces sync says how).`);
      continue;
    }
    const laidFile = { ...gameFile, path: file.serverPath };
    if (byPath.has(file.serverPath)) files[files.indexOf(byPath.get(file.serverPath))] = laidFile;
    else files.push(laidFile);
    laid.push(file);
  }
  if (laid.length) say(`The game server's copy laid from the game's in this upload only (your folder stays as it is; zaisma pieces sync lays it there too): ${laid.map((file) => file.serverPath).join(", ")}`);
}

/**
 * A built game's record of its pieces (docs/PIECES.md): `zaisma pieces add` keeps it in the game's source, which a bundler's build folder
 * leaves out. When the folder sent has none, the record beside the build (the build folder's parent's, else the current folder's) goes with it,
 * so Zaisma knows which pieces the game uses and their marketplace listings show it. Null when the folder has its own, or there's none.
 */
async function builtGamePieceRecord(folder, files) {
  if (files.some((file) => file.path === RECORD_PATH)) return null;
  for (const sourceFolder of [dirname(resolve(folder)), process.cwd()]) {
    if (resolve(sourceFolder) === resolve(folder)) continue;
    const full = join(sourceFolder, ...RECORD_PATH.split("/"));
    const found = await stat(full).catch(() => null);
    if (found?.isFile()) return { path: RECORD_PATH, full, sizeBytes: found.size, contentText: CHECKED_TEXT_EXTENSIONS.includes(extensionOf(RECORD_PATH)) ? await readFile(full, "utf8") : null };
  }
  return null;
}

/**
 * What each piece and the game's own code took of the game server's CPU, as play-locally last measured it in this folder
 * (@zaisma/game-server's bin/server-cost.js), or null: a game never played there, or not in the last month.
 */
async function serverCostSplitOf(gameFolder) {
  try {
    const realPath = realpathSync.native(resolve(gameFolder));
    const folderHash = createHash("sha256").update(realPath).digest("hex").slice(0, 12);
    const label = basename(realPath).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "game";
    const kept = JSON.parse(await readFile(join(homedir(), ".zaisma", "play-locally", `${label}-${folderHash}`, "server-cost.json"), "utf8"));
    return Date.now() - Date.parse(kept.measured_at) < 30 * 24 * 60 * 60 * 1000 ? { measured_at: kept.measured_at, parts: kept.parts.slice(0, 60) } : null;
  } catch {
    return null;
  }
}

/** Sends the files Zaisma doesn't have yet, makes the version and waits for its scan. */
async function sendVersion(slug, fixedFiles, flags, folder) {
  say(`Checking ${fixedFiles.length} files…`);
  const files = [];
  for (const file of fixedFiles) files.push({ path: file.path, sha256: await sha256(file.full), size_bytes: file.sizeBytes, full: file.full });
  const list = files.map(({ full: _, ...file }) => file);
  // Only a plan of what Zaisma lacks: safe twice.
  const plan = await api("POST", `/games/${slug}/uploads`, { files: list }, { isRetried: true });
  const todo = files.filter((file, i) => plan.missing_file_hashes.includes(file.sha256) && files.findIndex((other) => other.sha256 === file.sha256) === i);
  const totalBytes = todo.reduce((sumBytes, file) => sumBytes + file.size_bytes, 0);
  say(todo.length ? `Sending ${todo.length} new or changed files (${readableSize(totalBytes)})…` : "Nothing changed since your last upload; making a version from the stored files.");

  let sentBytes = 0;
  const queue = [...todo];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let file = queue.shift(); file; file = queue.shift()) {
        if (file.size_bytes > DIRECT_BYTES) await sendInParts(file, (partSentBytes) => showProgress(`${readableSize(sentBytes + partSentBytes)} of ${readableSize(totalBytes)}`));
        else await api("PUT", `/files/${file.sha256}`, new Uint8Array(await readFile(file.full)));
        sentBytes += file.size_bytes;
        showProgress(`${readableSize(sentBytes)} of ${readableSize(totalBytes)}`);
      }
    }),
  );
  if (todo.length && !isJson) process.stdout.write("\n");

  if (flags["publish-when-approved"] === true && ["now", "at_once"].includes(flags["match-update-mode"])) await sayMatchUpdateNow(slug);
  const serverCostSplit = await serverCostSplitOf(folder);
  let answer = await api("POST", `/games/${slug}/versions`, { files: list, ...(serverCostSplit ? { server_cost_split: serverCostSplit } : {}), patch_notes: flags["patch-notes"] ?? "", publish_when_approved: flags["publish-when-approved"] === true, ...(flags["match-update-mode"] !== undefined ? { match_update_mode: flags["match-update-mode"] } : {}), ...(flags["big-update"] === true ? { is_big_update: true } : {}) });
  const versionId = answer.version.id;
  say(`Version ${versionId} is being scanned. This usually takes under a minute…`);

  for (let i = 0; i < SCAN_CHECK_COUNT && answer.version.scan_status === "scanning"; i++) {
    await sleep(SCAN_CHECK_INTERVAL_MS);
    answer = await api("GET", `/games/${slug}/versions/${versionId}`);
  }
  // A passed version is opened in Chrome next, usually within a minute: its numbers and notes come before the preview.
  const isRunning = (checked) => ["waiting", "checking"].includes(checked.version.performance_check?.check_status);
  for (let i = 0; i < PERFORMANCE_CHECK_COUNT && answer.version.scan_status === "approved" && isRunning(answer); i++) {
    await sleep(PERFORMANCE_CHECK_INTERVAL_MS);
    answer = await api("GET", `/games/${slug}/versions/${versionId}`);
  }
  const { version } = answer;
  if (isJson) printJson(answer);
  if (version.scan_status === "scanning") {
    say(`Still scanning. Check later with: zaisma versions ${slug}`);
    return EXIT_CODES.still_scanning;
  }
  if (version.scan_status === "approved") {
    if (isJson) return EXIT_CODES.done;
    if (isRunning(answer)) console.log(`Still checking how it starts in Chrome; zaisma versions ${slug} --json shows it.`);
    else printPerformance(version);
    printNewerPieces(answer.newer_pieces);
    if (version.is_live) console.log(`Passed and live: ${API}/g/${slug}`);
    else {
      console.log(`Passed. Your private preview: ${version.preview_url}`);
      console.log(`Publish it with: zaisma publish ${slug} ${version.id}`);
    }
    return EXIT_CODES.done;
  }
  if (!isJson) {
    console.log(version.scan_status === "held" ? "Held for a person at Zaisma to look at. Why:" : "Rejected. Why:");
    printReasons(version);
  }
  return version.scan_status === "held" ? EXIT_CODES.held : EXIT_CODES.rejected;
}

/** One line for each piece the version carries that has a newer version on Zaisma's marketplace; nothing when there's none. */
function printNewerPieces(newerPieces = []) {
  for (const piece of newerPieces) {
    const marks = [piece.is_major_update ? "a major update" : null, piece.is_important_update ? "marked important by its author" : null].filter(Boolean);
    console.log(`${piece.name} ${piece.newest_piece_version} is out${marks.length ? ` (${marks.join(", ")})` : ""}; this version carries ${piece.piece_version}. Move to it with: zaisma pieces update ${piece.name}`);
    for (const bigUpdate of piece.big_updates ?? []) console.log(`  Big update ${bigUpdate.piece_version}${bigUpdate.title ? `: ${bigUpdate.title}` : ""}  ${bigUpdate.version_url}`);
  }
}

/** How a version started in Chrome, and what would make it smaller: nothing when it wasn't measured (a zip, or over the day's runs). */
function printPerformance(version) {
  const check = version.performance_check;
  if (!check) return;
  if (check.check_status === "over_daily_limit") return console.log("Not started in Chrome: today's 20 runs are used. Versions are measured again from midnight UTC.");
  if (check.check_status === "could_not_run") return console.log("Chrome couldn't run it on Zaisma's side; nothing for you to fix.");
  console.log(`Started in ${check.browser_description.replace(/^Chrome \d+ on a computer with no graphics card$/, "Chrome (a standard computer, no graphics card)")}`);
  const numbers = [
    check.loading_duration_sec === null ? "Nothing drawn" : `First frame after ${check.loading_duration_sec} s`,
    check.start_download_size_bytes === null ? null : `${readableSize(check.start_download_size_bytes)} downloaded before it`,
    check.start_memory_size_bytes === null ? null : `${readableSize(check.start_memory_size_bytes)} memory at start`,
  ];
  console.log(`  ${numbers.filter(Boolean).join(" · ")}`);
  const smaller = new Set(["images_could_be_ktx2", "audio_could_be_opus", "models_could_be_smaller", "development_build"]);
  for (const note of check.notes.filter((note) => !smaller.has(note.code))) console.log(`  ${note.message} Fix: ${note.fix}`);
  const notes = check.notes.filter((note) => smaller.has(note.code));
  if (notes.length) console.log("  Could be smaller:");
  for (const note of notes) console.log(`  · ${note.message} Fix: ${note.fix}`);
}

/** Why a version is held or rejected: a person's or a report's decision, then what the scan found, each with its code and rule, then what to do. */
function printReasons(version) {
  const reasons = [...(version.review_reason ? [version.review_reason] : []), ...version.findings];
  for (const reason of reasons) console.log(`  - ${reason.message}${reason.path ? ` (${reason.path})` : ""} [${reason.code}${reason.content_rule ? `, rule: ${reason.content_rule}` : ""}]`);
  for (const fix of new Set(reasons.map((reason) => reason.fix))) console.log(`  ${fix}`);
}

/** The code a held or removed game, or a held or rejected version, is held back by, to look up in the forum. */
const reasonCode = (gameOrVersion) => (gameOrVersion.review_reason ?? gameOrVersion.findings?.[0])?.code ?? "";

const day = (isoTime) => isoTime.slice(0, 10);
/** An ISO time from the API, with the same time on this computer's clock for people. */
const when = (isoTime) => `${isoTime} (${new Date(isoTime).toLocaleString()} here)`;

/** docs/NAMING.md rule 10: the same ISO 8601 times the API takes, with Z or an offset, nothing else. */
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

function checkPublishTime(written) {
  if (ISO_TIME.test(written) && !Number.isNaN(Date.parse(written))) return written;
  const fix = ['Give an ISO 8601 time with Z or an offset, like "2026-11-01T17:00:00Z" or "2026-11-01T17:00+01:00".'];
  const localMatch = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(:\d{2})?)$/.exec(written);
  if (localMatch) {
    // Said, never assumed: the same time on this computer's clock, with its offset on that day written out.
    const local = new Date(`${localMatch[1]}T${localMatch[2]}`);
    if (!Number.isNaN(local.getTime())) {
      const offsetMin = -local.getTimezoneOffset();
      const offset = `${offsetMin < 0 ? "-" : "+"}${String(Math.floor(Math.abs(offsetMin) / 60)).padStart(2, "0")}:${String(Math.abs(offsetMin) % 60).padStart(2, "0")}`;
      fix.push(`For ${localMatch[2]} on this computer's clock, that's "${localMatch[1]}T${localMatch[2]}${offset}".`);
    }
  }
  refuse("bad_time", { message: `--scheduled-publish-at ${JSON.stringify(written)} has no time zone, or isn't an ISO time.`, field: "--scheduled-publish-at", fix: fix.join(" ") });
}

function printTopic(topic) {
  const countText = topic.is_known_issue ? `, ${topic.affected_developer_count} developer${topic.affected_developer_count === 1 ? "" : "s"} affected` : topic.vote_count ? `, ${topic.vote_count} vote${topic.vote_count === 1 ? "" : "s"}` : "";
  console.log(`${topic.id}  ${topic.topic_status.padEnd(13)} ${topic.is_unread ? "* " : "  "}${topic.title}  (${topic.is_known_issue ? "known issue" : topic.kind}${countText})`);
}

/** Text from --text, or piped in. */
async function readText(command, flags) {
  const text = flags.text ?? (await readInput());
  if (!text) refuse("missing_field", { message: `zaisma ${command} needs its text.`, field: "--text", fix: `Give --text "…", or pipe the text in. Run it as: ${usage(command)}` });
  return text;
}

/** What a forum post or message sent: anything the check said, and secrets it blanked. */
function sayWhatWasSent(answer) {
  if (answer.check_note) console.log(answer.check_note);
  if (answer.removed_secret_count) console.log(`${answer.removed_secret_count} secret${answer.removed_secret_count === 1 ? " was" : "s were"} blanked before it was stored.`);
}

/** The developer forum. Posts say an AI wrote them unless --by-me says the developer did. */
async function forum(command, values, flags) {
  const by = flags["by-me"] ? { author_kind: "developer" } : {};
  if (command === "forum post" || command === "forum message") {
    const isMessage = command === "forum message";
    const text = await readText(command, flags);
    const answer = await api("POST", "/forum", {
      kind: flags.kind,
      title: flags.title,
      text_markdown: text,
      ...(flags.category ? { category: flags.category } : {}),
      ...(isMessage ? { is_public: false, ...(flags.game ? { game_slug: flags.game } : {}) } : {}),
      ...by,
    });
    if (isJson) return printJson(answer);
    console.log(`${isMessage ? "Sent to Zaisma" : "Posted"} (${answer.topic.id}). Replies show here: zaisma forum ${answer.topic.id}`);
    sayWhatWasSent(answer);
    if (answer.similar_topics.length) {
      console.log("\nTopics that look like the same thing (vote or reply there if one is):");
      for (const topic of answer.similar_topics) printTopic(topic);
    }
    return;
  }
  if (command === "forum reply") {
    const text = await readText(command, flags);
    const answer = await api("POST", `/forum/${values.topic_id}/posts`, { text_markdown: text, ...(flags.reopen ? { reopen: true } : {}), ...by });
    if (isJson) return printJson(answer);
    console.log(`Replied in ${values.topic_id}.`);
    sayWhatWasSent(answer);
    return;
  }
  if (values.topic_id) {
    if (flags.search) refuse("unknown_field", { message: "zaisma forum takes a topic ID or --search, not both.", field: "--search", fix: 'Run zaisma forum <topic_id> for one topic, or zaisma forum --search "words".' });
    const answer = await api("GET", `/forum/${values.topic_id}`);
    if (isJson) return printJson(answer);
    const { topic, posts } = answer;
    console.log(`${topic.title}\n${topic.is_known_issue ? "known issue" : topic.kind}, ${topic.topic_status}${topic.is_public ? "" : ", a message to Zaisma"}${topic.game_slug ? `, ${topic.game_slug}` : ""}`);
    if (topic.workaround) console.log(`Until it's fixed: ${topic.workaround}`);
    if (topic.merged_into_topic) console.log(`Part of the known issue ${topic.merged_into_topic.id}: ${topic.merged_into_topic.title}`);
    const names = { developer: "", ai: "'s AI", zaisma: "" };
    for (const post of posts) {
      const waiting = post.check_status === "pending" ? " (being checked)" : post.check_status === "held" ? " (waiting for a person at Zaisma)" : "";
      console.log(`\n${day(post.created_at)}  ${post.author.name}${names[post.author.kind]}${post.kind === "reopen" ? " (reopened)" : ""}${post.is_answer ? " (the answer)" : ""}${waiting}:\n${post.text_markdown}`);
      for (const image of post.media) console.log(`[image] ${image.image_url}`);
    }
    return;
  }
  if (flags.search) {
    const answer = await api("GET", `/forum?detail=brief&search_text=${encodeURIComponent(flags.search)}`);
    if (isJson) return printJson(answer);
    if (!answer.topics.length) console.log("Nothing matches that. Post it with: zaisma forum post");
    for (const topic of answer.topics) printTopic(topic);
    return;
  }
  // Two calls, one per tab; --json prints both answers as-is, by the API's tab names.
  const [yours, messages] = await Promise.all([api("GET", "/forum?detail=brief&tab=yours"), api("GET", "/forum?detail=brief&tab=messages")]);
  if (isJson) return printJson({ yours, messages });
  console.log(yours.topics.length ? "Your topics (* has something new):" : "You haven't posted in the forum yet.");
  for (const topic of yours.topics) printTopic(topic);
  if (messages.topics.length) {
    console.log("\nYour messages to Zaisma:");
    for (const topic of messages.topics) printTopic(topic);
  }
}

/** Everything piped in, as text; "" when nothing is. */
async function readInput() {
  if (process.stdin.isTTY) return "";
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8").trim();
}

/** A game's own database (GET and POST /games/<slug>/database…), as the MCP's get_database, query_database, batch_database, export_database, import_database, restore_database and undo_database_restore. */
async function database(command, values, flags) {
  if (command === "database export") return exportDatabase(values);
  if (command === "database import") return importDatabase(values);
  if (command === "database restore" || command === "database undo-restore") {
    const isUndo = command === "database undo-restore";
    const answer = isUndo
      ? await api("POST", `/games/${values.slug}/database/restores/${encodeURIComponent(values.database_restore_id)}/undo`)
      : await api("POST", `/games/${values.slug}/database/restores`, { restore_to_at: values.restore_to_at });
    if (isJson) return printJson(answer);
    const restore = answer.database_restore;
    console.log(isUndo ? `Undid restore ${values.database_restore_id}: ${values.slug}'s database is back to ${restore.restore_to_at}.` : `Restored ${values.slug}'s database to ${restore.restore_to_at}.`);
    if (answer.erased_again_player_count) console.log(`Erased ${answer.erased_again_player_count} player${answer.erased_again_player_count === 1 ? "" : "s"} again who had been erased since.`);
    console.log(`Undo it until ${restore.undo_expires_at}: zaisma database undo-restore ${values.slug} ${restore.id}`);
    return;
  }
  if (command === "database") {
    const answer = await api("GET", `/games/${values.slug}/database`);
    if (isJson) return printJson(answer);
    const use = answer.database_use_this_month;
    if (!answer.tables.length) console.log("No tables yet. Make one from your game server, or with: zaisma database query <slug> \"CREATE TABLE …\"");
    for (const table of answer.tables) console.log(`${table.sql};`);
    for (const index of answer.indexes) console.log(`${index.sql};`);
    const hosting = answer.hosting_use_this_month;
    console.log(
      `\nThis month: ${use.read_row_count.toLocaleString("en-US")} rows read, ${use.written_row_count.toLocaleString("en-US")} written, ${sizeText(use.storage_size_bytes)} stored (a game keeps up to ${sizeText(use.maximum_storage_size_bytes)}). ` +
        `Free hosting this month: ${hosting.free_used_pct}% used${hosting.is_paused ? ", paused" : ""}. Resets ${hosting.resets_on_date}.`,
    );
    if (answer.restores.length) {
      console.log("\nRestores (newest first; undo with zaisma database undo-restore <slug> <id>):");
      for (const restore of answer.restores.slice(0, 5)) console.log(`${restore.id}  ${restore.restored_at}  ${restore.undoes_database_restore_id ? `undid ${restore.undoes_database_restore_id}` : `back to ${restore.restore_to_at}`}`);
    }
    return;
  }
  if (command === "database query") {
    const sql = values.sql ?? (await readInput());
    if (!sql) refuse("missing_field", { message: "zaisma database query needs the SQL.", field: "sql", fix: `Give it in quotes, or pipe it in. Run it as: ${usage(command)}` });
    let statementValues;
    if (flags.values !== undefined) {
      try {
        statementValues = JSON.parse(flags.values);
      } catch {}
      if (!Array.isArray(statementValues)) refuse("bad_values", { message: "--values isn't a JSON list.", field: "--values", fix: `Give the values as a JSON list in single quotes, like --values '["player_8f3k2m", 1200]'.` });
    }
    const answer = await api("POST", `/games/${values.slug}/database/query`, { sql, ...(statementValues ? { values: statementValues } : {}) });
    if (isJson) return printJson(answer);
    printRows(answer);
    return;
  }
  const text = values.file ? await readFile(values.file, "utf8").catch(() => refuse("not_a_file", { message: `Couldn't read ${values.file}.`, field: "file", fix: "Give the path of a JSON file of statements, or pipe them in." })) : await readInput();
  let statements;
  try {
    statements = JSON.parse(text);
  } catch {}
  if (!Array.isArray(statements)) refuse("bad_sql", { message: `${values.file ?? "What was piped in"} isn't a JSON list of statements.`, field: "file", fix: 'Give a JSON list like [{ "sql": "UPDATE scores SET best_score = 0 WHERE player_id = ?", "values": ["player_8f3k2m"] }, { "sql": "DELETE FROM matches" }].' });
  const answer = await api("POST", `/games/${values.slug}/database/batch`, { statements });
  if (isJson) return printJson(answer);
  answer.statement_results.forEach((statementResult, i) => {
    if (i) console.log("");
    console.log(`Statement ${i + 1}:`);
    printRows(statementResult);
  });
}

const isSqliteFile = (file) => SQLITE_EXTENSIONS.includes(extname(file).toLowerCase());

/** Node's own SQLite (node:sqlite), loaded only for .sqlite files. */
async function nodeSqlite(file) {
  try {
    return await import("node:sqlite");
  } catch {
    refuse("needs_newer_node", { message: `Reading or writing ${file} needs Node's SQLite, which this Node (${process.version}) doesn't have.`, field: "file", fix: "Use Node 22.13 or newer, or give a .sql file to save or load SQL text instead." }, EXIT_CODES.failed);
  }
}

/** database export: every part of the dump (GET …/database/export), into a .sqlite file, a .sql file or stdout. */
async function exportDatabase({ slug, file }) {
  if (file && (await stat(file).catch(() => null))) refuse("file_exists", { message: `${file} is already there.`, field: "file", fix: "Give a new file name, or delete that file first." });
  const temporaryFile = file ? `${file}.${process.pid}.partial` : null;
  let sqlite = null;
  if (file && isSqliteFile(file)) {
    const { DatabaseSync } = await nodeSqlite(file);
    sqlite = new DatabaseSync(temporaryFile);
  }
  const dumpParts = [];
  let partCount = 0;
  let readRowCount = 0;
  try {
    let cursor = null;
    do {
      const part = await api("GET", `/games/${slug}/database/export${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
      partCount++;
      readRowCount += part.read_row_count;
      // A .sqlite file loads each part as it comes: the dump's own BEGIN and COMMIT make it one transaction.
      if (sqlite) sqlite.exec(part.dump_sql);
      else dumpParts.push(part.dump_sql);
      cursor = part.next_cursor;
      if (cursor && file) showProgress(`${partCount} parts saved`);
    } while (cursor);
    if (sqlite) sqlite.close();
    else if (file) await writeFile(temporaryFile, dumpParts.join(""));
    if (file) await rename(temporaryFile, file);
  } catch (error) {
    try {
      sqlite?.close();
    } catch {}
    if (temporaryFile) await rm(temporaryFile, { force: true });
    throw error;
  }
  if (partCount > 1 && file && !isJson) process.stdout.write("\n");
  if (isJson) return printJson({ dump_sql: file ? null : dumpParts.join(""), file: file ?? null, part_count: partCount, read_row_count: readRowCount });
  if (!file) return process.stdout.write(dumpParts.join(""));
  console.log(`Saved ${slug}'s database to ${file} (${partCount} part${partCount === 1 ? "" : "s"}, ${readRowCount.toLocaleString("en-US")} rows read).${sqlite ? ` Run your game server on it with: npx @zaisma/game-server <server.ts> --game ${slug} --database-file ${file}` : ""}`);
}

/** The biggest database.sql export turns into a .sqlite file itself; past it, sqlite3 does it (Node's text tops out near this). */
const MAXIMUM_SQLITE_DUMP_SIZE_BYTES = 400 * 1024 * 1024;

/**
 * export: the .zip of everything about a game (GET …/export/download), downloaded and saved as a folder,
 * with database.sql also made into database.sqlite, ready for the Node runner's --database-file.
 */
async function exportGame({ slug }, flags) {
  const folder = flags.folder ?? `${slug}-export`;
  const there = await readdir(folder).catch(() => null);
  if (there?.length) refuse("folder_not_empty", { message: `${folder} isn't empty.`, field: "folder", fix: "Give a new or empty folder with --folder, or move what's in it." });
  if (!KEY) refuse("no_key", { message: "ZAISMA_KEY isn't set.", field: "ZAISMA_KEY", fix: "Make an API key at https://zaisma.com/dashboard/settings (under Keys) and set it: export ZAISMA_KEY=zsk_…" }, EXIT_CODES.failed);
  let response;
  try {
    response = await fetch(`${API}/api/dev/games/${encodeURIComponent(slug)}/export/download`, { headers: { authorization: `Bearer ${KEY}`, "x-zaisma-client": "cli", "user-agent": `zaisma-cli/${CLI_VERSION}` } });
  } catch (error) {
    refuse("server_unreachable", { message: `Couldn't reach ${API}: ${error.cause?.message ?? error.message}.`, field: process.env.ZAISMA_API ? "ZAISMA_API" : null, fix: "Check the internet connection (and ZAISMA_API, if it's set), then run it again." }, EXIT_CODES.failed);
  }
  if (!response.ok || response.headers.get("content-type") !== "application/zip") {
    const answer = await response.json().catch(() => null);
    if (answer?.error) throw new CommandError(answer.error, EXIT_CODES.failed.exitCode);
    refuse("unexpected_answer", { message: `Zaisma answered ${response.status} without the export.`, fix: "Run it again in a minute. If it keeps happening, tell Zaisma: zaisma forum message --kind bug --category cli.", retryAfterSec: 60 }, EXIT_CODES.failed);
  }

  await mkdir(folder, { recursive: true });
  const zipFile = join(folder, `.${slug}-export.${process.pid}.zip`);
  try {
    let sizeBytes = 0;
    const counted = async function* () {
      for await (const chunk of response.body) {
        sizeBytes += chunk.length;
        showProgress(`${(sizeBytes / 1024 / 1024).toFixed(1)} MB downloaded`);
        yield chunk;
      }
    };
    await pipeline(counted, createWriteStream(zipFile));
    if (!isJson) process.stdout.write("\n");
    const entries = await unpackZip(zipFile, folder);
    let databaseFile = null;
    const dumpFile = join(folder, "database.sql");
    const dumpSizeBytes = (await stat(dumpFile).catch(() => null))?.size ?? 0;
    if (dumpSizeBytes && dumpSizeBytes <= MAXIMUM_SQLITE_DUMP_SIZE_BYTES) {
      const sqliteModule = await import("node:sqlite").catch(() => null);
      if (sqliteModule) {
        databaseFile = join(folder, "database.sqlite");
        const sqlite = new sqliteModule.DatabaseSync(databaseFile);
        try {
          sqlite.exec(await readFile(dumpFile, "utf8"));
        } finally {
          sqlite.close();
        }
      }
    }
    const answer = { folder, file_count: entries.length, size_bytes: sizeBytes, database_file: databaseFile };
    if (isJson) {
      printJson(answer);
      return EXIT_CODES.done;
    }
    console.log(`Saved everything about ${slug} in ${folder}: ${entries.length.toLocaleString("en-US")} files, ${(sizeBytes / 1024 / 1024).toFixed(1)} MB. README.txt says what's where.`);
    if (databaseFile) console.log(`Run your game server on its database with: npx @zaisma/game-server <server.ts> --game ${slug} --database-file ${databaseFile}`);
    else if (dumpSizeBytes) console.log(`Make its database a .sqlite file with: sqlite3 ${join(folder, "database.sqlite")} < ${dumpFile}`);
    return EXIT_CODES.done;
  } finally {
    await rm(zipFile, { force: true });
  }
}

/**
 * The files of a .zip Zaisma wrote (stored, not compressed, zip64 where it needs it), into a folder, by
 * its central directory. Answers the paths. A path that would land outside the folder stops it.
 */
async function unpackZip(zipFile, folder) {
  const handle = await open(zipFile, "r");
  try {
    const { size: zipSizeBytes } = await handle.stat();
    const read = async (atByte, sizeBytes) => {
      const buffer = Buffer.alloc(sizeBytes);
      await handle.read(buffer, 0, sizeBytes, atByte);
      return buffer;
    };
    const tailSizeBytes = Math.min(zipSizeBytes, 22 + 0xffff + 20 + 56);
    const tail = await read(zipSizeBytes - tailSizeBytes, tailSizeBytes);
    const endIndex = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    const broken = () => refuse("unexpected_answer", { message: "The export that came isn't a whole .zip: the download was cut short.", fix: "Run it again." }, EXIT_CODES.failed);
    if (endIndex < 0) broken();
    let entryCount = tail.readUInt16LE(endIndex + 10);
    let directorySizeBytes = tail.readUInt32LE(endIndex + 12);
    let directoryAtByte = tail.readUInt32LE(endIndex + 16);
    if (entryCount === 0xffff || directorySizeBytes === 0xffffffff || directoryAtByte === 0xffffffff) {
      if (endIndex < 20 || tail.readUInt32LE(endIndex - 20) !== 0x07064b50) broken();
      const zip64End = await read(Number(tail.readBigUInt64LE(endIndex - 12)), 56);
      entryCount = Number(zip64End.readBigUInt64LE(32));
      directorySizeBytes = Number(zip64End.readBigUInt64LE(40));
      directoryAtByte = Number(zip64End.readBigUInt64LE(48));
    }
    const directory = await read(directoryAtByte, directorySizeBytes);
    const paths = [];
    let atByte = 0;
    for (let i = 0; i < entryCount; i++) {
      if (directory.readUInt32LE(atByte) !== 0x02014b50) broken();
      let sizeBytes = directory.readUInt32LE(atByte + 24);
      const nameSizeBytes = directory.readUInt16LE(atByte + 28);
      const extraSizeBytes = directory.readUInt16LE(atByte + 30);
      const commentSizeBytes = directory.readUInt16LE(atByte + 32);
      let headerAtByte = directory.readUInt32LE(atByte + 42);
      const path = directory.toString("utf8", atByte + 46, atByte + 46 + nameSizeBytes);
      // Zip64: the full size and offset, each only where its 32-bit field is full.
      for (let extraAtByte = atByte + 46 + nameSizeBytes; extraAtByte < atByte + 46 + nameSizeBytes + extraSizeBytes; ) {
        const id = directory.readUInt16LE(extraAtByte);
        const fieldSizeBytes = directory.readUInt16LE(extraAtByte + 2);
        if (id === 0x0001) {
          let fieldAtByte = extraAtByte + 4;
          if (sizeBytes === 0xffffffff) {
            sizeBytes = Number(directory.readBigUInt64LE(fieldAtByte));
            fieldAtByte += 16;
          }
          if (headerAtByte === 0xffffffff) headerAtByte = Number(directory.readBigUInt64LE(fieldAtByte));
        }
        extraAtByte += 4 + fieldSizeBytes;
      }
      atByte += 46 + nameSizeBytes + extraSizeBytes + commentSizeBytes;
      const target = join(folder, ...path.split("/"));
      if (path.startsWith("/") || path.split("/").includes("..") || relative(folder, target).startsWith("..")) broken();
      const header = await read(headerAtByte, 30);
      const dataAtByte = headerAtByte + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
      await mkdir(dirname(target), { recursive: true });
      if (sizeBytes) await pipeline(createReadStream(zipFile, { start: dataAtByte, end: dataAtByte + sizeBytes - 1 }), createWriteStream(target));
      else await writeFile(target, "");
      paths.push(path);
    }
    return paths;
  } finally {
    await handle.close();
  }
}

/** database import: a dump, from a .sql file, stdin or a .sqlite file, sent in parts (POST …/database/import). */
async function importDatabase({ slug, file }) {
  let statements;
  if (file && isSqliteFile(file)) {
    if (!(await stat(file).catch(() => null))?.isFile()) refuse("not_a_file", { message: `Couldn't read ${file}.`, field: "file", fix: "Give the path of a .sqlite file, a .sql dump, or pipe the dump in." });
    const { DatabaseSync } = await nodeSqlite(file);
    let sqlite;
    try {
      sqlite = new DatabaseSync(file, { readOnly: true });
      sqlite.prepare("SELECT count(*) FROM sqlite_schema").get();
    } catch (error) {
      refuse("not_a_database", { message: `${file} isn't a SQLite database: ${error.message}.`, field: "file", fix: "Give a SQLite database file, like the Node runner's zaisma-database.sqlite, or a .sql dump." }, EXIT_CODES.failed);
    }
    statements = sqliteDumpStatements(sqlite);
  } else {
    const text = file ? await readFile(file, "utf8").catch(() => refuse("not_a_file", { message: `Couldn't read ${file}.`, field: "file", fix: "Give the path of a .sql dump or a .sqlite file, or pipe the dump in." })) : await readInput();
    if (!text.trim()) refuse("missing_field", { message: "zaisma database import needs a dump.", field: "file", fix: `Give a .sql or .sqlite file, or pipe the dump in. Run it as: ${usage("database import")}` });
    statements = splitDump(text);
  }
  const totals = { part_count: 0, statement_count: 0, skipped_statement_count: 0, read_row_count: 0, written_row_count: 0 };
  const send = async (dumpSql) => {
    let answer;
    try {
      answer = await api("POST", `/games/${slug}/database/import`, { dump_sql: dumpSql });
    } catch (error) {
      if (error instanceof CommandError && totals.part_count) {
        error.error.message = `${error.error.message} (Part ${totals.part_count + 1} was undone; the ${totals.part_count} before it, ${totals.statement_count} statements, went in.)`;
      }
      throw error;
    }
    totals.part_count++;
    for (const key of ["statement_count", "skipped_statement_count", "read_row_count", "written_row_count"]) totals[key] += answer[key];
    showProgress(`${totals.part_count} part${totals.part_count === 1 ? "" : "s"} in`);
  };
  let part = "";
  let partSizeBytes = 0;
  for (const statement of statements) {
    const statementSizeBytes = Buffer.byteLength(statement);
    if (part && partSizeBytes + statementSizeBytes > DUMP_PART_SIZE_BYTES) {
      await send(part);
      part = "";
      partSizeBytes = 0;
    }
    part += statement;
    partSizeBytes += statementSizeBytes;
  }
  if (part.trim()) await send(part);
  if (!isJson) process.stdout.write(totals.part_count ? "\n" : "");
  if (isJson) return printJson(totals);
  console.log(`Imported into ${slug}'s database: ${totals.statement_count - totals.skipped_statement_count} statements in ${totals.part_count} part${totals.part_count === 1 ? "" : "s"}, ${totals.written_row_count.toLocaleString("en-US")} rows written.`);
}

/**
 * A SQL dump cut into its statements, each with the ; that ends it, reading past quotes and comments and
 * through a trigger's BEGIN … END, the same way Zaisma reads one (scanStatements in packages/game-server/src/database.ts).
 */
function splitDump(text) {
  const pieces = [];
  let pieceStartIndex = 0;
  let leadingWords = [];
  let hasOnlyWords = true;
  let hasTokens = false;
  let lastWord = "";
  let sinceSemicolonTokenCount = 0;
  // A ; ends a trigger only after an END that comes straight after a ;.
  const isTriggerBody = () => leadingWords[0] === "CREATE" && (leadingWords[1] === "TRIGGER" || ((leadingWords[1] === "TEMP" || leadingWords[1] === "TEMPORARY") && leadingWords[2] === "TRIGGER")) && !(lastWord === "END" && sinceSemicolonTokenCount === 1);
  const token = (word) => {
    hasTokens = true;
    if (word === null) hasOnlyWords = false;
    else if (hasOnlyWords && leadingWords.length < 6) leadingWords.push(word);
    lastWord = word ?? "";
    sinceSemicolonTokenCount++;
  };
  let i = 0;
  while (i < text.length) {
    const character = text[i];
    if (character === "-" && text[i + 1] === "-") {
      const endIndex = text.indexOf("\n", i);
      i = endIndex === -1 ? text.length : endIndex + 1;
    } else if (character === "/" && text[i + 1] === "*") {
      const endIndex = text.indexOf("*/", i + 2);
      i = endIndex === -1 ? text.length : endIndex + 2;
    } else if (character === "'" || character === '"' || character === "`" || character === "[") {
      const close = character === "[" ? "]" : character;
      let endIndex = i + 1;
      while (endIndex < text.length && !(text[endIndex] === close && text[endIndex + 1] !== close)) endIndex += text[endIndex] === close ? 2 : 1;
      token(null);
      i = endIndex + 1;
    } else if (character === ";") {
      if (hasTokens && !isTriggerBody()) {
        pieces.push(text.slice(pieceStartIndex, i + 1));
        pieceStartIndex = i + 1;
        leadingWords = [];
        hasOnlyWords = true;
        hasTokens = false;
      } else if (hasTokens) token(null);
      lastWord = "";
      sinceSemicolonTokenCount = 0;
      i++;
    } else if (/\s/.test(character)) {
      i++;
    } else if (/[A-Za-z0-9_$]/.test(character)) {
      let endIndex = i + 1;
      while (endIndex < text.length && /[A-Za-z0-9_$]/.test(text[endIndex])) endIndex++;
      token(text.slice(i, endIndex).toUpperCase());
      i = endIndex;
    } else {
      token(null);
      i++;
    }
  }
  // What's after the last ; goes with it: a last statement without one, or the line break that ends the file.
  const rest = text.slice(pieceStartIndex);
  if (rest.trim() || !pieces.length) pieces.push(rest);
  else pieces[pieces.length - 1] += rest;
  return pieces;
}

const quoteName = (name) => `"${name.replaceAll('"', '""')}"`;

/**
 * A .sqlite file's dump, statement by statement: the same SQL Zaisma's export writes (dumpPart in
 * packages/game-server/src/dump.ts), read in one go. test/node/dump.test.ts holds the two to each other.
 */
function* sqliteDumpStatements(sqlite) {
  const entries = sqlite
    .prepare(
      "SELECT entry.type AS type, entry.name AS name, entry.tbl_name AS table_name, entry.sql AS sql, listed.type AS table_kind, listed.wr AS is_without_rowid " +
        "FROM sqlite_schema AS entry LEFT JOIN pragma_table_list AS listed ON listed.schema = 'main' AND listed.name = entry.name " +
        "WHERE entry.sql IS NOT NULL AND substr(entry.tbl_name, 1, 4) <> '_cf_' ORDER BY entry.rowid",
    )
    .all();
  yield "PRAGMA foreign_keys=OFF;\nBEGIN TRANSACTION;\n";
  const tables = entries.filter((entry) => entry.type === "table" && (entry.table_kind === "table" || entry.table_kind === "virtual") && !entry.name.startsWith("sqlite_"));
  // Every table is made before any row goes in, so a row can refer to a table made after it.
  for (const table of tables) yield `${table.sql};\n`;
  for (const table of tables) {
    const columns = sqlite.prepare("SELECT name, hidden = 0 AS is_insertable, pk AS primary_key_number FROM pragma_table_xinfo(?) ORDER BY cid").all(table.name);
    const insertedColumns = columns.filter((column) => column.is_insertable === 1);
    // A search table's rows are known by their rowids, so they go in with them.
    const isVirtual = table.table_kind === "virtual";
    const insertInto = `INSERT INTO ${quoteName(table.name)}${insertedColumns.length < columns.length || isVirtual ? `(${[...(isVirtual ? ["rowid"] : []), ...insertedColumns.map((column) => quoteName(column.name))].join(",")})` : ""} VALUES(`;
    const valuesSql = [...(isVirtual ? ["rowid AS paging_rowid"] : []), ...insertedColumns.map((column, i) => `quote(${quoteName(column.name)}) AS value_${i}`)].join(", ");
    const primaryKey = columns.filter((column) => column.primary_key_number > 0).sort((first, second) => first.primary_key_number - second.primary_key_number);
    // The key's order, rowid last where there is one, as Zaisma's export reads it (packages/game-server/src/dump.ts).
    const order = primaryKey.length ? [...primaryKey.map((column) => `${quoteName(table.name)}.${quoteName(column.name)}`), ...(table.is_without_rowid ? [] : [`${quoteName(table.name)}.rowid`])].join(", ") : "rowid";
    for (const row of sqlite.prepare(`SELECT ${valuesSql} FROM ${quoteName(table.name)} ORDER BY ${order}`).iterate()) yield `${insertInto}${[...(isVirtual ? [row.paging_rowid] : []), ...insertedColumns.map((_, i) => row[`value_${i}`])].join(",")});\n`;
  }
  if (entries.some((entry) => entry.name === "sqlite_sequence")) {
    yield "DELETE FROM sqlite_sequence;\n";
    for (const counter of sqlite.prepare("SELECT quote(name) AS name_sql, quote(seq) AS counter_sql FROM sqlite_sequence").all()) yield `INSERT INTO sqlite_sequence VALUES(${counter.name_sql},${counter.counter_sql});\n`;
  }
  for (const entry of entries) {
    if ((entry.type === "view" || entry.type === "index" || entry.type === "trigger") && !entry.table_name.startsWith("sqlite_")) yield `${entry.sql};\n`;
  }
  yield "COMMIT;\n";
}

/** The hosts a game's server can call (game_server_allowed_hosts on the game), as the MCP's get_game and update_game. */
async function allowedHosts(values, flags) {
  const given = (values.hosts ?? "").split(/[\s,]+/).filter(Boolean);
  if (given.length && flags.none) refuse("unknown_field", { message: "Hosts and --none were both given.", field: "--none", fix: `Give the whole list, like zaisma allowed-hosts ${values.slug} discord.com api.github.com, or --none for none.` });
  const answer = given.length || flags.none ? await api("PATCH", `/games/${values.slug}`, { game_server_allowed_hosts: given }) : await api("GET", `/games/${values.slug}`);
  if (isJson) return printJson(answer);
  const hosts = answer.game.game_server_allowed_hosts;
  console.log(hosts.length ? `${values.slug}'s game server can call: ${hosts.join(", ")}` : `${values.slug}'s game server calls no other servers. List some with: zaisma allowed-hosts ${values.slug} discord.com`);
  if (given.length || flags.none) console.log("It works within a minute.");
}

/** The game's own servers players' browsers connect to (own_server_urls on the game), as the MCP's get_game and update_game. */
async function ownServers(values, flags) {
  const given = (values.urls ?? "").split(/[\s,]+/).filter(Boolean);
  if (given.length && flags.none) refuse("unknown_field", { message: "Addresses and --none were both given.", field: "--none", fix: `Give the whole list, like zaisma own-servers ${values.slug} wss://play.example.com, or --none for none.` });
  const answer = given.length || flags.none ? await api("PATCH", `/games/${values.slug}`, { own_server_urls: given }) : await api("GET", `/games/${values.slug}`);
  if (isJson) return printJson(answer);
  const servers = answer.game.own_server_urls;
  console.log(servers.length ? `${values.slug} connects to its own servers: ${servers.join(", ")}` : `${values.slug} uses no servers of its own. Add one with: zaisma own-servers ${values.slug} wss://play.example.com`);
  if (given.length || flags.none) console.log(servers.length ? "Live now: the game's menu names them." : "Live now.");
}

/** Who a link opens for, in words (who_can_open). */
const LINK_AUDIENCE_WORDS = { everyone: "opens for everyone", signed_in_adults: "opens for signed-in adults", waiting_for_standing: "opens for nobody yet: for signed-in adults once your account is established (get_access's standing says how)", nobody: "opens for nobody" };

/**
 * A game's registered links (links on the game), as the MCP's get_game and update_game: the API takes
 * the whole list, so set and remove change it and send it back.
 */
async function links(command, values, flags) {
  let answer = await api("GET", `/games/${values.slug}`);
  if (command !== "links") {
    const kept = answer.game.links.map((link) => ({ link_name: link.link_name, destination_url: link.destination_url, is_on_game_page: link.is_on_game_page }));
    const others = kept.filter((link) => link.link_name !== values.link_name);
    if (command === "links remove" && others.length === kept.length) {
      refuse("unknown_link", { message: `${values.slug} has no link named ${values.link_name}.`, field: "link_name", fix: `zaisma links ${values.slug} lists its links.` }, EXIT_CODES.failed);
    }
    const changed = command === "links set" ? kept.map((link) => (link.link_name === values.link_name ? { ...link, destination_url: values.destination_url, is_on_game_page: Boolean(flags["on-game-page"]) } : link)) : others;
    if (command === "links set" && !kept.some((link) => link.link_name === values.link_name)) changed.push({ link_name: values.link_name, destination_url: values.destination_url, is_on_game_page: Boolean(flags["on-game-page"]) });
    answer = await api("PATCH", `/games/${values.slug}`, { links: changed });
  }
  if (isJson) return printJson(answer);
  const gameLinks = answer.game.links;
  if (!gameLinks.length) return console.log(`${values.slug} has no links. Add one with: zaisma links set ${values.slug} store https://kit.itch.io/${values.slug}`);
  for (const link of gameLinks) {
    console.log(`${link.link_name.padEnd(20)} ${link.destination_url}  (${LINK_AUDIENCE_WORDS[link.who_can_open]}${link.is_on_game_page ? ", on the game page" : ""})`);
    if (link.review_reason) console.log(`${"".padEnd(20)} ${link.review_reason.message} ${link.review_reason.fix}`);
  }
  if (command === "links set") console.log(`The game opens it with Zaisma.links.open("${values.link_name}").`);
}

/** A game's secrets (…/games/<slug>/secrets…), as the MCP's list_secrets, set_secret and delete_secret. */
async function secrets(command, values) {
  if (command === "secrets") {
    const answer = await api("GET", `/games/${values.slug}/secrets`);
    if (isJson) return printJson(answer);
    if (!answer.secrets.length) console.log(`No secrets yet. Set one with: zaisma secrets set ${values.slug} DISCORD_WEBHOOK_URL`);
    for (const secret of answer.secrets) console.log(`${secret.name.padEnd(32)} set ${when(secret.set_at)}`);
    return;
  }
  const path = `/games/${values.slug}/secrets/${encodeURIComponent(values.secret_name)}`;
  if (command === "secrets delete") {
    const answer = await api("DELETE", path);
    if (isJson) return printJson(answer);
    return console.log(`Deleted ${values.secret_name} from ${values.slug}. Running rooms lose it within a minute.`);
  }
  const secretValue = await readSecretValue(values.secret_name);
  if (!secretValue) refuse("missing_field", { message: `No value was given for ${values.secret_name}.`, field: "secret_value", fix: `Pipe it in, like printf %s "$TOKEN" | zaisma secrets set ${values.slug} ${values.secret_name}, or run it in a terminal and type it.` });
  const answer = await api("PUT", path, { secret_value: secretValue });
  if (isJson) return printJson(answer);
  console.log(`Set ${values.secret_name} for ${values.slug}. Its game server reads it as server.secrets.${values.secret_name}; running rooms get it within a minute.`);
  if (answer.next_steps.some((step) => step.tool === "update_game")) console.log(`It calls no other servers yet: list the hosts it uses this with, like zaisma allowed-hosts ${values.slug} discord.com`);
}

/** The fields of an item the file gives and set_item takes. */
const ITEM_FILE_FIELDS = ["item_name", "title", "description", "item_kind", "item_category", "price_minor_units", "currency_code", "local_prices", "is_on_game_page"];
/** An item's pictures: a file that leaves one out leaves it as it is. */
const ITEM_PICTURE_FILE_FIELDS = ["image_id", "square_image_id"];

/** A price as people read it, from minor units, for the list. */
function itemPriceText(gameItem) {
  if (gameItem.price_minor_units === null) return "not sold";
  const isWhole = ["jpy", "krw"].includes(gameItem.currency_code);
  return `${(gameItem.price_minor_units / (isWhole ? 1 : 100)).toFixed(isWhole ? 0 : 2)} ${gameItem.currency_code.toUpperCase()}${gameItem.local_prices.length ? ` (+${gameItem.local_prices.length} local)` : ""}`;
}

/**
 * A game's items (…/games/<slug>/items…), as the MCP's list_items, set_item and remove_item. items set takes
 * the whole list from a file kept beside the game, so prices live in git: one call per changed item, and one
 * per item gone from the file, which the API refuses for an item players own.
 */
async function items(command, values) {
  const path = `/games/${values.slug}/items`;
  if (command === "items remove") {
    const answer = await api("DELETE", `${path}/${encodeURIComponent(values.item_name)}`);
    if (isJson) return printJson(answer);
    return console.log(`Removed ${values.item_name} from ${values.slug}.`);
  }
  if (command === "items set") {
    const text = values.file ? await readFile(values.file, "utf8").catch(() => refuse("not_a_file", { message: `Couldn't read ${values.file}.`, field: "file", fix: "Give the path of a JSON file of the game's items, or pipe it in." })) : await readInput();
    let wanted;
    try {
      wanted = JSON.parse(text);
    } catch {
      wanted = null;
    }
    const fileFix = 'Give a JSON list of whole items, like [{ "item_name": "revive", "title": "Revive", "description": "", "item_kind": "consumable", "item_category": "gameplay", "price_minor_units": 199, "currency_code": "usd", "local_prices": [], "is_on_game_page": false }].';
    if (!Array.isArray(wanted) || wanted.some((gameItem) => !gameItem || typeof gameItem !== "object" || typeof gameItem.item_name !== "string")) refuse("bad_item", { message: `${values.file ?? "What was piped in"} isn't a JSON list of items.`, field: "file", fix: fileFix });
    for (const gameItem of wanted) {
      const unknown = Object.keys(gameItem).find((key) => ![...ITEM_FILE_FIELDS, ...ITEM_PICTURE_FILE_FIELDS].includes(key) && !["card_fee_note", "image_url", "square_image_url", "created_at", "updated_at"].includes(key));
      if (unknown) refuse("unknown_field", { message: `${gameItem.item_name} has ${unknown}, which isn't an item's field.`, field: "file", fix: `An item takes ${[...ITEM_FILE_FIELDS, ...ITEM_PICTURE_FILE_FIELDS].join(", ")}.` });
    }
    const names = wanted.map((gameItem) => gameItem.item_name);
    const repeated = names.find((name, i) => names.indexOf(name) !== i);
    if (repeated) refuse("bad_item", { message: `${repeated} is in the file twice.`, field: "file", fix: "Give each item once." });
    const current = (await api("GET", path)).items;
    // An item file that leaves is_on_game_page out means false, as items set sends it.
    const valueOf = (gameItem, field) => gameItem[field] ?? (field === "is_on_game_page" ? false : null);
    const same = (gameItem, existing) => ITEM_FILE_FIELDS.every((field) => JSON.stringify(valueOf(gameItem, field)) === JSON.stringify(valueOf(existing, field))) && ITEM_PICTURE_FILE_FIELDS.every((field) => !(field in gameItem) || gameItem[field] === (existing[field] ?? null));
    const changed = wanted.filter((gameItem) => { const existing = current.find((other) => other.item_name === gameItem.item_name); return !existing || !same(gameItem, existing); });
    const gone = current.filter((existing) => !names.includes(existing.item_name));
    const setNames = [];
    for (const gameItem of changed) {
      const { item_name: itemName, ...fields } = gameItem;
      for (const field of ITEM_FILE_FIELDS.slice(1)) if (!(field in fields)) fields[field] = field === "local_prices" ? [] : field === "description" ? "" : field === "is_on_game_page" ? false : null;
      for (const key of ["card_fee_note", "image_url", "square_image_url", "created_at", "updated_at"]) delete fields[key];
      await api("PUT", `${path}/${encodeURIComponent(itemName)}`, fields);
      setNames.push(itemName);
      say(`Set ${itemName}.`);
    }
    const removedNames = [];
    const keptNames = [];
    for (const existing of gone) {
      try {
        await api("DELETE", `${path}/${encodeURIComponent(existing.item_name)}`);
        removedNames.push(existing.item_name);
        say(`Removed ${existing.item_name}.`);
      } catch (error) {
        if (!(error instanceof CommandError) || error.error.code !== "item_has_owners") throw error;
        keptNames.push(existing.item_name);
      }
    }
    const answer = await api("GET", path);
    if (keptNames.length) {
      refuse("item_has_owners", { message: `Players own ${keptNames.join(", ")}, so ${keptNames.length === 1 ? "it stays" : "they stay"}; everything else matches the file.`, field: "file", fix: "Keep them in the file with price_minor_units and currency_code null to stop selling them." }, EXIT_CODES.failed);
    }
    if (isJson) return printJson({ ...answer, set_item_names: setNames, removed_item_names: removedNames });
    if (!setNames.length && !removedNames.length) console.log(`${values.slug}'s items already match the file.`);
    return;
  }
  const answer = await api("GET", path);
  if (isJson) return printJson(answer);
  if (!answer.items.length) console.log(`${values.slug} sells nothing yet. Set its items with: zaisma items set ${values.slug} items.json`);
  for (const gameItem of answer.items) console.log(`${gameItem.item_name.padEnd(24)} ${gameItem.item_kind.padEnd(11)} ${gameItem.item_category.padEnd(9)} ${itemPriceText(gameItem)}`);
  console.log(`Refund policy: ${answer.refund_policy === "own_words" ? answer.refund_policy_text : (answer.refund_policy ?? "none yet (set_purchase_settings), needed before anything goes on sale")}`);
}

/** A game's live rooms (GET …/games/<slug>/rooms), as the MCP's list_rooms. */
async function liveRooms(values) {
  const answer = await api("GET", `/games/${values.slug}/rooms`);
  if (isJson) return printJson(answer);
  if (!answer.rooms.length) console.log(`No live rooms on Zaisma right now.`);
  for (const room of answer.rooms) {
    const labels = room.labels.map((label) => `${label.label_name}: ${label.label_value}`).join(", ");
    console.log(`${room.room_code}  ${(room.name ?? "").padEnd(24)} ${`${room.player_count}/${room.maximum_player_count}`.padStart(7)} players${room.spectator_count ? `, ${room.spectator_count} watching` : ""}${room.is_kept ? ", kept" : ""}${labels ? `  ${labels}` : ""}`);
  }
  if (answer.next_cursor) console.log(`${answer.room_count} rooms in all; --json, or list_rooms with cursor, gives the rest.`);
}

/** A game's kept rooms (…/games/<slug>/kept-rooms…), as the MCP's list_kept_rooms, delete_kept_room, bring_back_kept_room, erase_kept_room_now and its restores' tools. */
async function keptRooms(command, values) {
  if (command === "kept-rooms") {
    const answer = await api("GET", `/games/${values.slug}/kept-rooms`);
    if (isJson) return printJson(answer);
    if (!answer.kept_rooms.length) console.log(`No kept rooms. A game server keeps one with room.setKept(true).`);
    for (const keptRoom of answer.kept_rooms) console.log(`${keptRoom.room_code}  ${(keptRoom.name ?? "").padEnd(24)} ${sizeText(keptRoom.saved_size_bytes).padStart(9)}  ${keptRoom.erases_at ? `deleted, can come back until ${when(keptRoom.erases_at)}  ` : ""}played ${keptRoom.last_played_at ? when(keptRoom.last_played_at) : "never"}`);
    console.log(`Storage: ${sizeText(answer.storage_size_bytes)} of the ${sizeText(answer.maximum_storage_size_bytes)} a game can keep (database and kept rooms).`);
    if (answer.deleted_kept_rooms.length) console.log(`Deleted, and can come back from their last copy: ${answer.deleted_kept_rooms.map((deleted) => `${deleted.room_code} until ${when(deleted.bring_back_ends_at)}`).join(", ")}`);
    return;
  }
  // Every world of the game.
  if (command === "kept-rooms restore-all" || command === "kept-rooms undo-restore-all" || command === "kept-rooms restore-all-status") {
    const batchPath = `/games/${values.slug}/kept-room-restores`;
    const answer =
      command === "kept-rooms restore-all"
        ? await api("POST", batchPath, { restore_to_at: values.restore_to_at })
        : command === "kept-rooms undo-restore-all"
          ? await api("POST", `${batchPath}/${encodeURIComponent(values.kept_room_restore_batch_id)}/undo`)
          : await api("GET", `${batchPath}/${encodeURIComponent(values.kept_room_restore_batch_id)}`);
    if (isJson) return printJson(answer);
    const batch = answer.kept_room_restore_batch;
    console.log(`${values.slug}'s worlds to ${batch.restore_to_at}: ${batch.restored_room_count} of ${batch.kept_room_count} back, ${batch.skipped_room_count} left as they are, ${batch.failed_room_count} failed${batch.finished_at ? "." : ", still going."}`);
    if (batch.failed_room_codes.length) console.log(`Failed: ${batch.failed_room_codes.join(", ")}`);
    if (answer.live_version_published_since) console.log(answer.live_version_published_since.message);
    if (command === "kept-rooms restore-all") console.log(`Status: zaisma kept-rooms restore-all-status ${values.slug} ${batch.id}\nUndo it until ${batch.undo_expires_at}: zaisma kept-rooms undo-restore-all ${values.slug} ${batch.id}`);
    return;
  }
  const roomPath = `/games/${values.slug}/kept-rooms/${encodeURIComponent(values.room_code)}`;
  const code = values.room_code.toUpperCase();
  if (command === "kept-rooms restores") {
    const answer = await api("GET", `${roomPath}/restores`);
    if (isJson) return printJson(answer);
    console.log(`${code} can go back to any minute since ${answer.earliest_restore_to_at}.`);
    for (const restore of answer.restores) console.log(`${restore.id}  ${restore.restored_at}  ${restore.undoes_kept_room_restore_id ? `undid ${restore.undoes_kept_room_restore_id}` : `back to ${restore.restore_to_at}`}`);
    return;
  }
  if (command === "kept-rooms restore" || command === "kept-rooms undo-restore") {
    const isUndo = command === "kept-rooms undo-restore";
    const answer = isUndo ? await api("POST", `${roomPath}/restores/${encodeURIComponent(values.kept_room_restore_id)}/undo`) : await api("POST", `${roomPath}/restores`, { restore_to_at: values.restore_to_at });
    if (isJson) return printJson(answer);
    const restore = answer.kept_room_restore;
    console.log(isUndo ? `Undid restore ${values.kept_room_restore_id}: ${code} is back to ${restore.restore_to_at}.` : `Restored ${code} of ${values.slug} to ${restore.restore_to_at}.`);
    if (answer.live_version_published_since) console.log(answer.live_version_published_since.message);
    console.log(`Undo it until ${restore.undo_expires_at}: zaisma kept-rooms undo-restore ${values.slug} ${code} ${restore.id}`);
    return;
  }
  if (command === "kept-rooms bring-back" || command === "kept-rooms erase-now") {
    const isBringingBack = command === "kept-rooms bring-back";
    const answer = await api("POST", `${roomPath}/${isBringingBack ? "bring-back" : "erase-now"}`);
    if (isJson) return printJson(answer);
    if (answer.is_bringing_back) console.log(`Kept room ${code} of ${values.slug} is coming back from its last copy${answer.copy_saved_at ? `, made ${when(answer.copy_saved_at)}` : ""}. zaisma kept-rooms ${values.slug} has it when it's back.`);
    else console.log(isBringingBack ? `Kept room ${code} of ${values.slug} is back, as it was.` : `Erased kept room ${code} of ${values.slug}. Its last copy can bring it back for about 28 days after it was deleted: zaisma kept-rooms bring-back ${values.slug} ${code}`);
    return;
  }
  const answer = await api("DELETE", roomPath);
  if (isJson) return printJson(answer);
  console.log(answer.erases_at ? `Deleted kept room ${code} from ${values.slug}. Its world waits until ${when(answer.erases_at)}: zaisma kept-rooms bring-back ${values.slug} ${code} brings it back.` : `Deleted kept room ${code} from ${values.slug}, and its world with it.`);
}

/** A game server's logs (GET …/games/<slug>/logs), as the MCP's get_logs; --follow asks for new lines every 2 seconds. */
async function logs(values, flags) {
  if (flags.follow && flags.cursor) refuse("conflicting_flags", { message: "--follow prints new lines, and --cursor older ones.", field: "cursor", fix: `Use one: zaisma logs ${values.slug} --follow, or zaisma logs ${values.slug} --cursor <next_cursor>.` });
  const filters = {};
  for (const [flag, input] of [["room-code", "room_code"], ["minimum-level", "minimum_level"], ["source-kind", "source_kind"], ["search-text", "search_text"], ["maximum-line-count", "maximum_line_count"], ["cursor", "cursor"]]) if (flags[flag] !== undefined) filters[input] = flags[flag];
  const ask = (more) => api("GET", `/games/${values.slug}/logs?${new URLSearchParams({ ...filters, ...more }).toString()}`);
  const print = (answer) => {
    if (isJson) {
      // Followed, each answer is one line of JSON.
      if (flags.follow) process.stdout.write(`${JSON.stringify(answer)}\n`);
      else printJson(answer);
      return;
    }
    for (const line of answer.log_lines) console.log(`${line.logged_at.slice(11, 23)} ${line.level.padEnd(5)} ${line.room_code ?? line.source_kind}  ${line.text}`);
  };
  let answer = await ask({});
  print(answer);
  if (!flags.follow) {
    if (!isJson && !answer.log_lines.length) console.log(`No lines from ${values.slug}'s game server${Object.keys(filters).length ? " that match" : ""} in the last 30 days.`);
    if (!isJson && answer.next_cursor) console.log(`Older lines: zaisma logs ${values.slug} --cursor ${answer.next_cursor}`);
    return;
  }
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    answer = await ask({ new_lines_cursor: answer.new_lines_cursor });
    print(answer);
  }
}

/** A secret's value: piped in (without the line break at its end), or typed in a terminal without showing it. */
async function readSecretValue(secretName) {
  if (!process.stdin.isTTY) {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
  }
  process.stderr.write(`${secretName} (it isn't shown; Enter when done): `);
  process.stdin.setRawMode(true);
  process.stdin.setEncoding("utf8");
  let typed = "";
  try {
    for await (const chunk of process.stdin) {
      for (const character of chunk) {
        if (character === "\r" || character === "\n") return typed;
        if (character === "\u0003") process.exit(130);
        if (character === "\u007f" || character === "\b") typed = typed.slice(0, -1);
        else typed += character;
      }
    }
    return typed;
  } finally {
    process.stdin.setRawMode(false);
    process.stdin.pause();
    process.stderr.write("\n");
  }
}

/** A game's cloud saves (…/games/<slug>/saves…), as the MCP's list_saves, get_save, change_save, replace_save, reset_save, list_save_copies, get_save_copy and restore_save_copy. */
async function saves(command, values, flags) {
  const savePath = () => `/games/${values.slug}/saves/${encodeURIComponent(values.player_id)}`;
  if (command === "saves") {
    const answer = await api("GET", `/games/${values.slug}/saves${flags.cursor ? `?cursor=${encodeURIComponent(flags.cursor)}` : ""}`);
    if (isJson) return printJson(answer);
    if (!answer.saves.length) console.log("No saves yet. Players' progress shows up here once they play signed in with cloud saves on.");
    for (const save of answer.saves) console.log(`${save.player_id}  ${save.saved_at.slice(0, 16).replace("T", " ")}  ${sizeText(save.size_bytes).padStart(8)}  ${save.changed_by_kind === "developer" ? "changed by you" : "saved by the game"}${save.save_copy_count ? `, ${save.save_copy_count} earlier` : ""}`);
    if (answer.next_cursor) console.log(`\nMore: zaisma saves ${values.slug} --cursor ${answer.next_cursor}`);
    return;
  }
  if (command === "saves get" || command === "saves copy") {
    const keys = readKeys(flags.keys);
    const query = keys ? `?${keys.map((key) => `keys=${encodeURIComponent(key)}`).join("&")}` : "";
    const answer = await api("GET", command === "saves get" ? `${savePath()}${query}` : `${savePath()}/copies/${encodeURIComponent(values.save_copy_id)}${query}`);
    if (isJson) return printJson(answer);
    const save = answer.save ?? answer.save_copy;
    console.log(answer.save ? `${sizeText(save.size_bytes)}, ${save.changed_by_kind === "developer" ? "changed by you" : "saved by the game"} ${when(save.saved_at)}.` : `Saved ${when(save.saved_at)} (${save.copy_reason})${save.is_current_save ? ", the same as the save now" : ""}.`);
    for (const [key, itemText] of Object.entries(save.local_storage_items)) console.log(`${key} = ${itemText}`);
    for (const key of save.missing_keys) console.log(`${key}: not in the save`);
    if (save.indexeddb_databases?.length) console.log(`IndexedDB: ${save.indexeddb_databases.map((database) => database.name).join(", ")} (--json shows them)`);
    return;
  }
  if (command === "saves copies") {
    const answer = await api("GET", `${savePath()}/copies`);
    if (isJson) return printJson(answer);
    if (!answer.save_copies.length) console.log("No earlier versions yet.");
    for (const copy of answer.save_copies) console.log(`${copy.id}  ${copy.saved_at.slice(0, 16).replace("T", " ")}  ${sizeText(copy.size_bytes).padStart(8)}  ${copy.copy_reason}${copy.is_current_save ? "  (the save now)" : ""}`);
    return;
  }
  let answer;
  if (command === "saves reset") answer = await api("DELETE", savePath());
  else if (command === "saves restore") answer = await api("POST", `${savePath()}/copies/${encodeURIComponent(values.save_copy_id)}/restore`);
  else if (command === "saves change") {
    const text = values.items_json ?? (await readInput());
    let items;
    try {
      items = JSON.parse(text);
    } catch {}
    if (!items || typeof items !== "object" || Array.isArray(items)) {
      refuse("bad_local_storage_items", { message: "The keys to change aren't a JSON object.", field: "items_json", fix: `Give them in single quotes, like '{"coins": "500", "tutorial_seen": null}' (text values; null removes a key), or pipe them in.` });
    }
    answer = await api("PATCH", savePath(), { local_storage_items: items });
  } else {
    const text = values.file ? await readFile(values.file, "utf8").catch(() => refuse("not_a_file", { message: `Couldn't read ${values.file}.`, field: "file", fix: "Give the path of a JSON file of the save, or pipe it in." })) : await readInput();
    let given;
    try {
      given = JSON.parse(text);
    } catch {}
    // What zaisma saves get --json printed works as it is.
    const save = given?.save ?? given;
    if (!save || typeof save !== "object" || save.local_storage_items === undefined || save.indexeddb_databases === undefined) {
      refuse("bad_local_storage_items", { message: `${values.file ?? "What was piped in"} isn't a JSON save with local_storage_items and indexeddb_databases.`, field: "file", fix: 'Give a JSON object like {"local_storage_items": {"coins": "0"}, "indexeddb_databases": []}, or what zaisma saves get <slug> <player_id> --json printed, changed.' });
    }
    answer = await api("PUT", savePath(), { local_storage_items: save.local_storage_items, indexeddb_databases: save.indexeddb_databases });
  }
  if (isJson) return printJson(answer);
  const done = { "saves reset": "Reset", "saves restore": "Restored", "saves change": "Changed", "saves replace": "Replaced" }[command];
  console.log(`${done} ${values.player_id}'s save in ${values.slug}. An open game reloads with it.`);
  if (answer.kept_save_copy_id) console.log(`The save it replaced is kept: undo with zaisma saves restore ${values.slug} ${values.player_id} ${answer.kept_save_copy_id}`);
}

/** --keys: a JSON list of localStorage keys, or null without it. */
function readKeys(given) {
  if (given === undefined) return null;
  let keys;
  try {
    keys = JSON.parse(given);
  } catch {}
  if (!Array.isArray(keys) || !keys.length || !keys.every((key) => typeof key === "string" && key)) refuse("bad_keys", { message: "--keys isn't a JSON list of localStorage keys.", field: "--keys", fix: `Give them as a JSON list in single quotes, like --keys '["coins", "level"]'.` });
  return keys;
}

const sizeText = (sizeBytes) => (sizeBytes < 1024 ? `${sizeBytes} B` : sizeBytes < 1048576 ? `${(sizeBytes / 1024).toFixed(1)} KB` : sizeBytes < 1024 ** 3 ? `${(sizeBytes / 1048576).toFixed(1)} MB` : `${(sizeBytes / 1024 ** 3).toFixed(1)} GB`);

/** A statement's rows as a table, then what it read and wrote. Blobs show their size. */
function printRows({ rows, read_row_count: readRowCount, written_row_count: writtenRowCount }) {
  const shown = (cell) => (cell === null ? "NULL" : typeof cell === "object" ? `<blob, ${Math.floor((cell.blob_base64.replace(/=+$/, "").length * 3) / 4)} bytes>` : String(cell));
  if (rows.length) {
    const columns = Object.keys(rows[0]);
    const widths = columns.map((column) => Math.min(40, Math.max(column.length, ...rows.map((row) => shown(row[column]).length))));
    const line = (cells) => cells.map((cell, i) => (cell.length > widths[i] ? `${cell.slice(0, widths[i] - 1)}…` : cell.padEnd(widths[i]))).join("  ").trimEnd();
    console.log(line(columns));
    for (const row of rows) console.log(line(columns.map((column) => shown(row[column]))));
  }
  console.log(`${rows.length} row${rows.length === 1 ? "" : "s"}. Read ${readRowCount}, wrote ${writtenRowCount}.`);
}

/** Runs the command and answers with how it ended (EXIT_CODES); a failure throws a CommandError. */
async function run({ command, values, flags, globalFlags, rest }) {
  if (command === "help" || globalFlags.help) {
    // zaisma help upload is zaisma upload --help.
    const about = command === "help" ? rest.join(" ") : command;
    if (about && !COMMANDS[about]) refuse("unknown_command", { message: `There's no command "${about}".`, fix: `Run zaisma help. The commands: ${Object.keys(COMMANDS).join(", ")}.` });
    if (isJson) printJson(helpAnswer());
    else console.log(about ? `${usage(about)}\n${COMMANDS[about].about}.\n\n${helpText()}` : helpText());
    return EXIT_CODES.done;
  }
  if (command === "skill") return installSkill(flags);
  if (command === "pieces" || command.startsWith("pieces ")) return pieces(command, values, flags);
  await updateSkillCopies();
  if (SKILL_HINT_COMMANDS.has(command)) await hintSkill();
  if (command === "games") {
    const answer = await api("GET", "/games");
    if (isJson) return printAnswer(answer);
    const { games, unread_topic_count: unreadTopicCount } = answer;
    if (!games.length) console.log('No games yet. Make one with: zaisma new "My Game"');
    for (const game of games) {
      console.log(`${game.slug.padEnd(28)} ${game.visibility.padEnd(9)} ${game.review_status.padEnd(8)} ${game.title}${game.review_reason ? `  [${reasonCode(game)}]` : ""}`);
      // What needs attention in it, most urgent first.
      for (const alert of game.alerts ?? []) console.log(`  ! ${alert.message}`);
    }
    if (unreadTopicCount) console.log(`\nZaisma replied to ${unreadTopicCount} of your forum topics. See them with: zaisma forum`);
    return EXIT_CODES.done;
  }
  if (command === "new") {
    const answer = await api("POST", "/games", { title: values.title, ...(flags.slug ? { slug: flags.slug } : {}) });
    if (isJson) return printAnswer(answer);
    console.log(`Made ${answer.game.page_url} (a draft). Upload it with: zaisma upload <folder> --game ${answer.game.slug}`);
    return EXIT_CODES.done;
  }
  if (command === "check") return checkFolder(values, flags);
  if (command === "key-art-video" || command === "key-art-video remove") return keyArtVideo(command, values, flags);
  if (command === "update-clip") return updateClip(values, flags);
  if (command === "clip" || command === "clip remove") return clip(command, values, flags);
  if (command === "trailer" || command === "trailer start" || command === "trailer remove") return trailer(command, values, flags);
  if (command === "picture" || command === "picture remove") return picture(command, values, flags);
  if (command === "play-locally") return playLocally(values, flags);
  if (command === "try-online") return playTryOnline(values, flags);
  if (command === "play-long") return playLongMatch(values, flags);
  if (command === "rules new" || command === "rules build") {
    const folder = resolve(flags.folder ?? ".");
    if (!(await stat(folder).catch(() => null))?.isDirectory()) refuse("not_a_folder", { message: `${folder} isn't a folder.`, field: "folder", fix: "Give the game's folder with --folder, or run it inside the folder." });
    const answer = command === "rules new" ? newRules(folder, basename(folder)) : buildRules(folder, flags.release === true);
    if (answer.error) refuse(answer.error.code, { message: answer.error.message, field: null, fix: answer.error.fix }, answer.error.code === "rules_not_built" ? EXIT_CODES.problems_found : EXIT_CODES.failed);
    if (isJson) return printAnswer(answer);
    if (command === "rules new") console.log(`Wrote ${answer.written_paths.join(" and ")}. Build them with: zaisma rules build`);
    else console.log(`Rules built in ${(answer.build_duration_ms / 1000).toFixed(2)} s, ${Math.round(answer.size_bytes / 1024)} KB${answer.written_paths.length ? `: ${answer.written_paths.join(", ")}` : ", the same as before"}.`);
    return EXIT_CODES.done;
  }
  if (command === "export") return exportGame(values, flags);
  if (command === "upload") {
    // A newer CLI on npm: one line on stderr once the upload is done, never under --json.
    // A registry that hangs gets UPDATE_CHECK_GRACE_MS after the upload, never the whole timeout.
    const stopCheck = new AbortController();
    const timeoutTimer = setTimeout(() => stopCheck.abort(), UPDATE_CHECK_TIMEOUT_MS);
    const newerLine = isJson ? null : newerCliLine(cliInstallKind(), stopCheck.signal);
    const uploadExit = await upload(values, flags).catch((error) => {
      clearTimeout(timeoutTimer);
      stopCheck.abort();
      throw error;
    });
    const graceTimer = setTimeout(() => stopCheck.abort(), UPDATE_CHECK_GRACE_MS);
    const line = await newerLine;
    clearTimeout(graceTimer);
    clearTimeout(timeoutTimer);
    if (line) console.error(line);
    return uploadExit;
  }
  if (command === "shader") return sendShader(values, flags);
  if (command === "versions") {
    const answer = await api("GET", `/games/${values.slug}`);
    if (isJson) return printAnswer(answer);
    for (const version of answer.versions) {
      const status = (version.is_live ? "live" : version.scan_status).padEnd(9);
      const link = version.preview_url ?? (version.scan_status === "held" || version.scan_status === "rejected" ? `[${reasonCode(version)}]` : "");
      console.log(`${version.id}  ${version.created_at.slice(0, 16).replace("T", " ")}  ${status} ${link}${version.scheduled_publish_at ? `  goes live ${when(version.scheduled_publish_at)}` : ""}`);
    }
    return EXIT_CODES.done;
  }
  if (command === "publish") {
    const { slug, version_id: versionId } = values;
    const scheduledPublishAt = flags["scheduled-publish-at"] === undefined ? undefined : checkPublishTime(flags["scheduled-publish-at"]);
    const matchUpdateMode = flags["match-update-mode"];
    const publishBody = { ...(scheduledPublishAt ? { scheduled_publish_at: scheduledPublishAt } : {}), ...(matchUpdateMode !== undefined ? { match_update_mode: matchUpdateMode } : {}), ...(flags["big-update"] === true ? { is_big_update: true } : {}), ...(flags["patch-notes"] !== undefined ? { patch_notes: flags["patch-notes"] } : {}) };
    if (matchUpdateMode === "now" || matchUpdateMode === "at_once") await sayMatchUpdateNow(slug);
    const answer = await api("POST", `/games/${slug}/versions/${versionId}/publish`, Object.keys(publishBody).length ? publishBody : undefined);
    if (isJson) return printAnswer(answer);
    const { game, version } = answer;
    if (scheduledPublishAt) console.log(`Version ${versionId} will go live at ${when(version.scheduled_publish_at)}${version.scan_status === "scanning" ? ", if it has passed the scan by then" : ""}.`);
    else {
      console.log(`Version ${versionId} is live at ${game.page_url}${matchUpdateMode === "now" ? "; running matches switch to it within seconds" : matchUpdateMode === "at_once" ? "; running matches switch to it right away" : ""}`);
      if (game.visibility === "draft") console.log(`The game is still a draft, so only you can see it. Show it to everyone with: zaisma visibility ${slug} listed`);
    }
    printNewerPieces(answer.newer_pieces);
    return EXIT_CODES.done;
  }
  if (command === "unschedule") {
    const answer = await api("DELETE", `/games/${values.slug}/versions/${values.version_id}/publish`);
    if (isJson) return printAnswer(answer);
    console.log(`Version ${values.version_id} won't be published by itself.`);
    return EXIT_CODES.done;
  }
  if (command === "visibility") {
    const answer = await api("PATCH", `/games/${values.slug}`, { visibility: values.visibility });
    if (isJson) return printAnswer(answer);
    console.log(`${answer.game.title} is now ${answer.game.visibility}.`);
    return EXIT_CODES.done;
  }
  if (command === "allowed-hosts") await allowedHosts(values, flags);
  else if (command === "own-servers") await ownServers(values, flags);
  else if (command === "links" || command.startsWith("links ")) await links(command, values, flags);
  else if (command === "secrets" || command.startsWith("secrets ")) await secrets(command, values);
  else if (command === "items" || command.startsWith("items ")) await items(command, values);
  else if (command === "rooms") await liveRooms(values);
  else if (command === "kept-rooms" || command.startsWith("kept-rooms ")) await keptRooms(command, values);
  else if (command === "logs") await logs(values, flags);
  else if (command === "database" || command.startsWith("database ")) await database(command, values, flags);
  else if (command === "saves" || command.startsWith("saves ")) await saves(command, values, flags);
  else await forum(command, values, flags);
  return EXIT_CODES.done;
}

/**
 * The Zaisma skill (docs/DEVELOPER-API.md, "Teaching your AI"): the files in ./skill, which scripts/build-skill.mjs copies
 * from skills/zaisma, installed into the skills folder of every AI tool found. A copy this command writes says so in its
 * SKILL.md (metadata.installed_by) with the command's version, so later runs update it and never touch one it didn't write.
 */
const SKILL_TOOLS = [
  { tool: "claude_code", toolName: "Claude Code", toolFolder: ".claude" },
  { tool: "codex", toolName: "Codex", toolFolder: ".codex" },
  { tool: "cursor", toolName: "Cursor", toolFolder: ".cursor" },
  { tool: "gemini_cli", toolName: "Gemini CLI", toolFolder: ".gemini" },
  // The shared folder several tools read: always written.
  { tool: "agents", toolName: "the shared .agents folder", toolFolder: ".agents", isAlwaysWritten: true },
];
const SKILL_MARKER = "@zaisma/cli";

/** A skills folder's zaisma copy as it stands: missing, someone else's, or ours at a version. */
async function skillCopyAt(folder) {
  let text;
  try {
    text = await readFile(join(folder, "SKILL.md"), "utf8");
  } catch {
    return { isThere: false, isOurs: false, version: null };
  }
  const frontmatter = text.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
  return { isThere: true, isOurs: frontmatter.includes(`installed_by: "${SKILL_MARKER}"`), version: frontmatter.match(/^\s+version: "([0-9.]+)"$/m)?.[1] ?? null };
}

/** True when installedVersion is older than newerVersion, both x.y.z. */
const isOlderVersion = (installedVersion, newerVersion) => {
  const [first, second] = [installedVersion, newerVersion].map((version) => version.split(".").map(Number));
  for (let index = 0; index < 3; index++) if ((first[index] ?? 0) !== (second[index] ?? 0)) return (first[index] ?? 0) < (second[index] ?? 0);
  return false;
};

/** Writes the skill into folder whole, replacing what's there, with this command's marker and version in SKILL.md. */
async function writeSkillCopy(folder) {
  const source = fileURLToPath(new URL("./skill/", import.meta.url));
  await rm(folder, { recursive: true, force: true });
  for (const file of (await walk(source)).files) {
    const relativePath = relative(source, file);
    let text = await readFile(file, "utf8");
    if (relativePath === "SKILL.md") text = text.replace(/^---\n([\s\S]*?)\n---/, (whole, fields) => `---\n${fields}\nmetadata:\n  version: "${CLI_VERSION}"\n  installed_by: "${SKILL_MARKER}"\n---`);
    await mkdir(dirname(join(folder, relativePath)), { recursive: true });
    await writeFile(join(folder, relativePath), text);
  }
}

/** Every place a copy could be: each tool's skills folder in the home folder and in this one. */
const skillCopyPlaces = (base) => SKILL_TOOLS.map((each) => ({ ...each, folder: join(base, each.toolFolder, "skills", "zaisma") }));

/** Before any other command: copies this command installed at an older version are rewritten, quietly if anything fails. */
async function updateSkillCopies() {
  const places = [...skillCopyPlaces(homedir()), ...(resolve(process.cwd()) === resolve(homedir()) ? [] : skillCopyPlaces(process.cwd()))];
  for (const place of places) {
    try {
      const copy = await skillCopyAt(place.folder);
      if (!copy.isOurs || !copy.version || !isOlderVersion(copy.version, CLI_VERSION)) continue;
      await writeSkillCopy(place.folder);
      skillUpdates.push({ tool: place.tool, folder: place.folder, from_version: copy.version, to_version: CLI_VERSION });
    } catch {
      // An update that can't be written never stops the command; the next run tries again.
    }
  }
  if (skillUpdates.length && !isJson) console.error(`Updated the Zaisma skill in ${skillUpdates.length} ${skillUpdates.length === 1 ? "AI tool" : "AI tools"} to ${CLI_VERSION}.`);
}

/** The commands an AI porting a game meets first, which say how to install the skill when none is installed. */
const SKILL_HINT_COMMANDS = new Set(["check", "upload", "play-locally", "try-online", "play-long"]);
/** The line for people says so at most this often; --json carries it every time, as skill_hint. */
const SKILL_HINT_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
const skillHintStampPath = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "zaisma", "skill-hint-shown-at");

/** Whether any Zaisma skill is on this computer: a copy in an AI tool's skills folder (here, above here or in the home folder), or Claude Code's plugin. */
async function isSkillInstalled() {
  const folders = [homedir()];
  for (let folder = resolve(process.cwd()); !folders.includes(folder); folder = dirname(folder)) {
    folders.push(folder);
    if (dirname(folder) === folder) break;
  }
  for (const folder of folders) {
    for (const place of skillCopyPlaces(folder)) if ((await skillCopyAt(place.folder)).isThere) return true;
  }
  const installedPlugins = await readFile(join(homedir(), ".claude", "plugins", "installed_plugins.json"), "utf8").catch(() => "");
  return installedPlugins.includes('"zaisma@');
}

/**
 * Before check, upload, play-locally, try-online and play-long: with no Zaisma skill on this computer, how to install it, as skill_hint in a --json answer
 * every time, and as one line on stderr at most once a week (never a question, so a script never waits on it).
 */
async function hintSkill() {
  try {
    if (await isSkillInstalled()) return;
  } catch {
    return;
  }
  skillHint = {
    message: "No Zaisma skill is installed on this computer, so your AI tool doesn't know Zaisma's workflow.",
    install_command: "npx @zaisma/cli skill",
    claude_code_plugin_commands: ["/plugin marketplace add zaisma/zaisma-sdk", "/plugin install zaisma@zaisma"],
  };
  if (isJson) return;
  const stampPath = skillHintStampPath();
  const shownAtMs = Date.parse(await readFile(stampPath, "utf8").catch(() => ""));
  if (Date.now() - shownAtMs < SKILL_HINT_INTERVAL_MS) return;
  console.error("Teach your AI Zaisma: npx @zaisma/cli skill installs the Zaisma skill (in Claude Code, the plugin: /plugin marketplace add zaisma/zaisma-sdk, then /plugin install zaisma@zaisma).");
  await mkdir(dirname(stampPath), { recursive: true }).then(() => writeFile(stampPath, new Date().toISOString())).catch(() => {});
}

/**
 * A piece's file from Zaisma's marketplace, as bytes: an error answers as the API's errors do, a key's say over fetching among them.
 * A piece of many files passes the calls a minute takes: it carries on by itself after the wait Zaisma names.
 */
async function pieceFileBytes(name, pieceVersion, filePath, attemptIndex = 0) {
  let response;
  try {
    response = await fetch(`${API}/api/dev/pieces/${encodeURIComponent(name)}/versions/${encodeURIComponent(pieceVersion)}/file?path=${encodeURIComponent(filePath)}`, { headers: { authorization: `Bearer ${KEY}`, "x-zaisma-client": "cli", "user-agent": `zaisma-cli/${CLI_VERSION}` } });
  } catch {
    throw new PiecesError("piece_source_unreachable", { message: `${API} couldn't be reached.`, field: "source", fix: "Check the connection and run it again; nothing was changed." });
  }
  if (!response.ok) {
    const answer = await response.json().catch(() => null);
    if (attemptIndex < RETRY_COUNT && answer?.error?.code === "slow_down" && answer.error.retry_after_sec > 0) {
      console.error(`${answer.error.message} Carrying on in ${answer.error.retry_after_sec} s…`);
      await sleep(answer.error.retry_after_sec * RETRY_FIRST_DELAY_MS);
      return pieceFileBytes(name, pieceVersion, filePath, attemptIndex + 1);
    }
    throw new CommandError(answer?.error ?? { code: "unexpected_answer", message: `Zaisma answered ${response.status} for ${filePath}.`, field: null, fix: "Run it again in a minute.", retry_after_sec: 60 }, EXIT_CODES.failed.exitCode);
  }
  return Buffer.from(await response.arrayBuffer());
}

/**
 * Zaisma's marketplace as pieces.mjs asks it, or null with no key: a piece there is fetched with the developer's key,
 * so what the key may fetch holds (none, only what the developer said yes to, or any). A name the marketplace doesn't
 * have answers null, and the lookup goes on to npm.
 */
function marketplaceReader() {
  if (!KEY) return null;
  const asked = new Map();
  const pieceOf = (name) => {
    if (!asked.has(name)) asked.set(name, api("GET", `/pieces/${encodeURIComponent(name)}`).then((answer) => answer.piece, (error) => (error instanceof CommandError && error.error.code === "no_piece" ? null : Promise.reject(error))));
    return asked.get(name);
  };
  const passedOf = async (name) => (await pieceOf(name))?.versions.filter((version) => version.scan_status === "approved" && parseVersion(version.piece_version)) ?? null;
  const passedVersionsOf = async (name) => (await passedOf(name))?.map((version) => version.piece_version) ?? null;
  return {
    // Each version with what a game moving across it hears: a big update's release notes' title and page.
    versionsOf: async (name) => {
      const versions = await passedOf(name);
      return versions && Object.fromEntries(versions.map((version) => [version.piece_version, { is_big_update: version.is_big_update === true, release_notes_title: version.release_notes_title ?? null, version_url: version.version_url ?? null }]));
    },
    archiveOf: async (name, ranges) => {
      const versions = await passedVersionsOf(name);
      const pieceVersion = versions && newestSatisfying(versions, ranges);
      if (!pieceVersion) return null;
      const { version } = await api("GET", `/pieces/${encodeURIComponent(name)}/versions/${pieceVersion}`);
      const allFiles = {};
      for (const file of version.files) {
        const bytes = await pieceFileBytes(name, pieceVersion, file.path);
        // What was checked is what's written: each file against the hash its version lists.
        if (createHash("sha256").update(bytes).digest("hex") !== file.sha256) throw new PiecesError("piece_file_changed", { message: `${file.path} of ${name} ${pieceVersion} isn't the file its version lists: its hash differs.`, field: "source", fix: "Nothing was changed. Run it again; if it keeps happening, don't use this version, and tell Zaisma: zaisma forum message --kind bug." });
        allFiles[file.path] = bytes;
      }
      return { version: pieceVersion, allFiles, whereFrom: `${name} ${pieceVersion} on Zaisma's marketplace` };
    },
  };
}

/** zaisma pieces publish: the maker's check, the files Zaisma doesn't have yet, the version, then its checks. */
async function publishPiece(folder, flags) {
  const checked = await checkPiece(folder);
  if (!checked.is_ready) {
    if (!isJson) for (const problem of checked.problems.filter((each) => each.problem_kind === "refused")) console.log(`Refused  ${problem.path ? `${problem.path}: ` : ""}${problem.message}\n         ${problem.fix}`);
    const first = checked.problems.find((problem) => problem.problem_kind === "refused");
    throw new CommandError({ code: "piece_not_ready", message: `The piece's own check refuses it: ${first.message}`, field: "folder", fix: `${first.fix} zaisma pieces check ${folder} shows everything it found.`, retry_after_sec: null }, EXIT_CODES.problems_found.exitCode);
  }
  const noCover = checked.problems.find((problem) => problem.code === "no_cover");
  if (noCover) say(`Note: ${noCover.message} ${noCover.fix}`);
  const piece = await readPieceForPublishing(folder);
  const files = Object.entries(piece.files).map(([filePath, bytes]) => ({ path: filePath, sha256: createHash("sha256").update(bytes).digest("hex"), size_bytes: bytes.length, full: join(folder, ...filePath.split("/")) }));
  const list = files.map(({ full: _, ...file }) => file);
  const plan = await api("POST", "/pieces/uploads", { files: list });
  const todo = files.filter((file, i) => plan.missing_file_hashes.includes(file.sha256) && files.findIndex((other) => other.sha256 === file.sha256) === i);
  say(todo.length ? `Sending ${todo.length} new or changed files (${readableSize(todo.reduce((sumBytes, file) => sumBytes + file.size_bytes, 0))})…` : "Zaisma has every file already; making the version from them.");
  for (const file of todo) {
    if (file.size_bytes > DIRECT_BYTES) await sendInParts(file, () => {});
    else await api("PUT", `/files/${file.sha256}`, new Uint8Array(piece.files[file.path]));
  }
  const { name, piece_version: pieceVersion } = piece.statement;
  let answer;
  try {
    answer = await api("POST", "/pieces", { files: list, ...(flags.visibility ? { visibility: flags.visibility } : {}), ...(flags["important-update"] === true ? { is_important_update: true } : {}), ...(flags["big-update"] === true ? { is_big_update: true } : {}) });
  } catch (error) {
    // A version never changes, but its listing's pictures may: they're brought up to date before the refusal is answered.
    if (error instanceof CommandError && error.error.code === "piece_version_exists") await sendListingPictures(folder, name);
    throw error;
  }
  const published = answer.piece;
  const listingPictures = await sendListingPictures(folder, name);
  say(`${name} ${pieceVersion} is being checked. This usually takes under a minute…`);
  for (let i = 0; i < SCAN_CHECK_COUNT && answer.version.scan_status === "scanning"; i++) {
    await sleep(SCAN_CHECK_INTERVAL_MS);
    answer = await api("GET", `/pieces/${encodeURIComponent(name)}/versions/${pieceVersion}`);
  }
  const { version } = answer;
  if (isJson) printJson({ piece: published, version, listing_pictures: listingPictures });
  if (version.scan_status === "scanning") {
    say(`Still being checked. Look later with: zaisma pieces search ${name}`);
    return EXIT_CODES.still_scanning;
  }
  if (version.scan_status === "approved") {
    if (isJson) return EXIT_CODES.done;
    console.log(`Passed: ${name} ${pieceVersion} is its newest version.${version.contents_kind ? ` Marked ${version.contents_kind === "files_only" ? "No code: no scripts or code in it" : "Contains code"}.` : ""}`);
    // Release notes are the maker's call: a big update without them is only a nudge.
    if (version.is_big_update && !version.release_notes) console.log(`It's a big update with no release notes, so developers deciding whether to update see only its changelog line. To give them: write RELEASE-NOTES.md (a "# " title, what they'll see, pictures of it running, real numbers, what to change to take it, what breaks) and publish the next fix of ${pieceVersion.split(".").slice(0, 2).join(".")}; this version's page shows them too.`);
    console.log(published.visibility === "private" ? `It's private: only you fetch it. List it with: zaisma pieces publish ${folder} --visibility listed (on its next version), or ask your AI to list it.` : `Its listing: ${published.listing_url}`);
    return EXIT_CODES.done;
  }
  if (!isJson) {
    console.log(version.scan_status === "held" ? "Held for a person at Zaisma to look at. Why:" : "Refused. Why:");
    for (const finding of version.findings) console.log(`  ${finding.path ? `${finding.path}: ` : ""}${finding.message}\n    ${finding.fix}`);
  }
  return version.scan_status === "held" ? EXIT_CODES.held : EXIT_CODES.rejected;
}

/**
 * Makes a piece's listing show the pictures its folder keeps under listing/ (readListingPictures): a cover that isn't
 * the listing's already is sent, a gallery picture that isn't there is sent, and one the folder no longer has is taken
 * away. With no listing folder nothing changes. A picture Zaisma refuses never fails the publish: each one's outcome
 * is answered, as { path, kind, picture_status, problem }.
 */
async function sendListingPictures(folder, name) {
  const pictures = await readListingPictures(folder);
  if (!pictures) return [];
  const address = `/pieces/${encodeURIComponent(name)}`;
  const { piece } = await api("GET", address);
  const outcomes = [];
  const send = async (file, kind) => {
    const sha256 = createHash("sha256").update(file.bytes).digest("hex");
    if (piece.images.some((image) => image.kind === kind && image.sha256 === sha256)) return outcomes.push({ path: file.path, kind, picture_status: "kept", problem: null });
    try {
      await api("POST", `${address}/images?kind=${kind}`, file.bytes);
      outcomes.push({ path: file.path, kind, picture_status: "sent", problem: null });
    } catch (error) {
      if (!(error instanceof CommandError)) throw error;
      outcomes.push({ path: file.path, kind, picture_status: "refused", problem: { code: error.error.code, message: error.error.message, fix: error.error.fix } });
      say(`${file.path} wasn't taken: ${error.error.message} ${error.error.fix}`);
    }
  };
  if (pictures.gallery) {
    // What the folder no longer has goes first, so the gallery never passes its limit on the way.
    const folderHashes = new Set(pictures.gallery.map((file) => createHash("sha256").update(file.bytes).digest("hex")));
    for (const image of piece.images.filter((each) => each.kind === "gallery_picture" && !folderHashes.has(each.sha256))) {
      await api("DELETE", `${address}/images/${image.id}`);
      outcomes.push({ path: null, kind: "gallery_picture", picture_status: "removed", problem: null });
    }
  }
  if (pictures.cover) await send(pictures.cover, "cover");
  for (const file of pictures.gallery ?? []) await send(file, "gallery_picture");
  const sentCount = outcomes.filter((outcome) => outcome.picture_status === "sent").length;
  if (sentCount) say(`Sent ${sentCount} listing ${sentCount === 1 ? "picture" : "pictures"} from ${LISTING_FOLDER}/.`);
  return outcomes;
}

/** zaisma pieces search: the marketplace's listed pieces that fit. */
async function searchPieces(values, flags) {
  const query = new URLSearchParams(Object.entries({ search_text: values.search_text, kind: flags.kind, standard: flags.standard, sort: flags.sort }).filter(([, given]) => given !== undefined && given !== ""));
  const answer = await api("GET", `/marketplace${query.size ? `?${query}` : ""}`);
  if (isJson) return printAnswer(answer);
  if (!answer.pieces.length) console.log("No pieces match.");
  for (const piece of answer.pieces) {
    const ratingCount = piece.like_count + piece.dislike_count;
    console.log(`${piece.name} ${piece.piece_version}  ${piece.kind}${piece.standard ? `, standard ${piece.standard}` : ""}, ${isOpenLicense(piece.license) ? piece.license : licenseWords(piece.license).replace("Closed source", "closed source")}${piece.contents_kind ? `, ${piece.contents_kind === "files_only" ? "no code" : "contains code"}` : ""}, ${ratingCount ? `${Math.round((piece.like_count / ratingCount) * 100)}% liked of ${ratingCount}` : "no ratings yet"}`);
    console.log(`    ${piece.title ? `${piece.title}: ` : ""}${piece.summary}`);
    console.log(`    ${piece.get_command}`);
  }
  if (answer.next_cursor) console.log("More match: narrow it with --kind or more words.");
  return EXIT_CODES.done;
}

/** A collection as the marketplace answers it now. */
const collectionOf = async (name) => (await api("GET", `/collections/${encodeURIComponent(name)}`)).collection;
/** Whether a member is fetched for the developer's AI or computer rather than held by a game. */
const isFetchedMember = (member) => member.kind === "skill" || member.kind === "tool";

/** zaisma pieces collections: the marketplace's listed collections that match. */
async function searchCollections(values) {
  const query = new URLSearchParams(values.search_text ? { search_text: values.search_text } : {});
  const answer = await api("GET", `/marketplace/collections${query.size ? `?${query}` : ""}`);
  if (isJson) return printAnswer(answer);
  if (!answer.collections.length) console.log("No collections match.");
  for (const collection of answer.collections) {
    console.log(`${collection.name}  ${collection.title}${collection.maker_username ? `, by ${collection.maker_username}` : ""}, ${collection.member_count} ${collection.member_count === 1 ? "piece" : "pieces"}`);
    console.log(`    ${collection.summary}`);
    console.log(`    zaisma pieces collection ${collection.name}`);
  }
  if (answer.next_cursor) console.log("More match: narrow it with more words.");
  return EXIT_CODES.done;
}

/** zaisma pieces collection: one collection's members, each with its line, its versions and whether the game has it. */
async function showCollection(folder, name) {
  const [collection, record] = await Promise.all([collectionOf(name), readRecord(folder)]);
  const had = new Map(record.pieces.map((entry) => [entry.statement.name, entry.statement.piece_version]));
  const members = collection.members.map((member) => ({ ...member, game_piece_version: had.get(member.piece_name) ?? null }));
  if (isJson) return printAnswer({ collection: { ...collection, members } });
  console.log(`${collection.title} (${collection.name})${collection.maker_username ? `, by ${collection.maker_username}` : ""}`);
  console.log(`${collection.summary}\n`);
  for (const member of members) {
    const where = member.game_piece_version ? `in the game at ${member.game_piece_version}` : !member.is_available ? "no version in range can be fetched now" : isFetchedMember(member) ? `a ${member.kind}: zaisma pieces get ${member.piece_name}` : `newest in range ${member.newest_accepted_piece_version}`;
    console.log(`${member.piece_name} ${member.version_range}  ${member.kind ?? ""}, ${where}`);
    console.log(`    ${member.when_to_use}`);
    if (member.newer_major_piece_version) console.log(`    ${member.newer_major_piece_version.split(".").slice(0, 2).join(".")} is out; this collection hasn't moved to it yet`);
  }
  console.log(`\nRead each line against the game, then add only the ones it needs: zaisma pieces add --collection ${collection.name} <names>`);
  return EXIT_CODES.done;
}

/**
 * zaisma pieces add --collection: the members named (or every one a game holds, with --all), each at the collection's range, added as one,
 * and the collection noted in the game's record. Nothing is added when a name isn't a member, or a member can't be had.
 */
async function addFromCollection(folder, name, givenNames, { isAll, isDryRun, marketplace }) {
  const collection = await collectionOf(name);
  const memberNames = collection.members.map((member) => member.piece_name).join(", ");
  let chosen;
  if (isAll) {
    if (givenNames.length) refuse("unknown_field", { message: "--all adds every member, and members were named too.", field: "--all", fix: "Name the members the game needs, or give --all alone." });
    chosen = collection.members.filter((member) => !isFetchedMember(member));
  } else {
    if (!givenNames.length) refuse("collection_members_not_named", { message: `No member of ${collection.name} was named: adding never takes a whole collection blindly.`, field: "source", fix: `Read each member's line (zaisma pieces collection ${collection.name}), then name the ones the game needs: zaisma pieces add --collection ${collection.name} <names>. --all takes every one.` });
    chosen = givenNames.map((given) => {
      const byLastPart = collection.members.filter((member) => member.piece_name.split("/").pop() === given);
      const member = collection.members.find((each) => each.piece_name === given) ?? (byLastPart.length === 1 ? byLastPart[0] : undefined);
      if (!member) refuse("piece_not_in_collection", { message: `${given} isn't a member of ${collection.name}.`, field: "source", fix: `Its members: ${memberNames}. A piece outside it is added with zaisma pieces add <name>.` });
      if (isFetchedMember(member)) refuse("piece_not_addable", { message: `${member.piece_name} is a ${member.kind}: it's for you or your AI, and a game never holds one.`, field: "source", fix: `Nothing was changed. Fetch it with zaisma pieces get ${member.piece_name}, and add the others without it.` });
      return member;
    });
  }
  const unavailable = chosen.find((member) => !member.is_available);
  if (unavailable) refuse("piece_not_found", { message: `${unavailable.piece_name} has no version in ${unavailable.version_range}, the collection's range for it, that can be fetched now.`, field: "source", fix: "Nothing was changed. Add the others without it, and tell the collection's maker." });
  const sources = [...new Set(chosen.map((member) => `${member.piece_name}@${member.version_range}`))];
  const answer = sources.length === 1 ? await addPiece(folder, sources[0], { isDryRun, marketplace }) : await addPieces(folder, sources, { isDryRun, marketplace });
  const collectionNames = await recordCollection(folder, collection.name, { isDryRun });
  const chosenNames = new Set(chosen.map((member) => member.piece_name));
  return { ...answer, collection_name: collection.name, collection_names: collectionNames, left_out_member_names: collection.members.filter((member) => !chosenNames.has(member.piece_name)).map((member) => member.piece_name) };
}

/** zaisma pieces get: a piece's files into a folder of its own; a skill into each AI tool's skills folder this project has. */
async function fetchPiece(values, flags) {
  const isDryRun = Boolean(flags["dry-run"]);
  // Read once; where it goes depends on what it is.
  const piece = await readPiece(values.source, { marketplace: marketplaceReader() });
  const shortName = piece.name.split("/").pop();
  let folders;
  if (flags.to !== undefined) folders = [resolve(flags.to)];
  else if (piece.kind === "skill") {
    const found = [];
    for (const tool of SKILL_TOOLS) if (tool.isAlwaysWritten || (await stat(join(process.cwd(), tool.toolFolder)).catch(() => null))?.isDirectory()) found.push(join(process.cwd(), tool.toolFolder, "skills", shortName));
    folders = found;
  } else folders = [resolve(shortName)];
  const answers = [];
  for (const folder of folders) answers.push(await writePieceCopy(piece, folder, { isDryRun }));
  if (isJson) return printAnswer({ fetched_copies: answers });
  for (const fetched of answers) {
    console.log(`${isDryRun ? "Would fetch" : "Fetched"} ${fetched.name} ${fetched.piece_version} (${fetched.kind}) into ${fetched.folder}`);
    if (fetched.earlier_piece_version) {
      const changed = [...fetched.changed_paths.map((filePath) => `changed ${filePath}`), ...fetched.added_paths.map((filePath) => `new ${filePath}`), ...fetched.removed_paths.map((filePath) => `gone ${filePath}`)];
      console.log(changed.length ? `    since ${fetched.earlier_piece_version}: ${changed.join(", ")}` : `    the same as the ${fetched.earlier_piece_version} that was there`);
    }
  }
  if (piece.kind === "skill") console.log("A skill is another developer's instructions to your AI: read its SKILL.md before your AI follows it.");
  return EXIT_CODES.done;
}

/**
 * zaisma pieces: a game's shared building blocks (pieces.mjs). It reads and writes the game's folder; a piece named by
 * its name is looked up on Zaisma's marketplace when ZAISMA_KEY is set, then on npm, and publish, search and get reach the marketplace.
 */
/** Said once a piece is in the game: the moment the game's AI works around one is the moment its maker needs to hear. */
const FEEDBACK_LINE = "When a piece can't do what the game needs and you work around it, tell its maker then: give_piece_feedback on the part you hit.";

async function pieces(command, values, flags) {
  if (command === "pieces search") return searchPieces(values, flags);
  if (command === "pieces collections") return searchCollections(values);
  if (command === "pieces publish" || command === "pieces get") {
    try {
      if (command === "pieces get") return await fetchPiece(values, flags);
      const pieceFolder = resolve(values.folder);
      if (!(await stat(pieceFolder).catch(() => null))?.isDirectory()) refuse("not_a_folder", { message: `${pieceFolder} isn't a folder.`, field: "folder", fix: "Give the folder of the piece you're publishing." });
      return await publishPiece(pieceFolder, flags);
    } catch (error) {
      if (error instanceof PiecesError) throw new CommandError(error.error, EXIT_CODES.failed.exitCode);
      throw error;
    }
  }
  const marketplace = marketplaceReader();
  const folder = resolve(command === "pieces check" ? values.folder : (flags.folder ?? "."));
  if (!(await stat(folder).catch(() => null))?.isDirectory()) refuse("not_a_folder", { message: `${folder} isn't a folder.`, field: "folder", fix: command === "pieces check" ? "Give the folder of the piece you're making." : "Give the game's folder with --folder, or run it inside the folder." });
  const isDryRun = Boolean(flags["dry-run"]);
  const isDiscardingEdits = Boolean(flags["discard-edits"]);
  let answer;
  try {
    if (command === "pieces") answer = await listPieces(folder);
    else if (command === "pieces collection") return await showCollection(folder, values.collection_name);
    else if (command === "pieces add" && flags.collection !== undefined) answer = await addFromCollection(folder, flags.collection, values.source ?? [], { isAll: Boolean(flags.all), isDryRun, marketplace });
    else if (command === "pieces add" && (flags.all || !values.source)) refuse(flags.all ? "unknown_field" : "missing_field", { message: flags.all ? "--all goes with --collection." : "zaisma pieces add needs the pieces to add.", field: flags.all ? "--all" : "source", fix: `Run it as: ${usage(command)}` });
    else if (command === "pieces add") answer = values.source.length === 1 ? await addPiece(folder, values.source[0], { isDryRun, marketplace }) : await addPieces(folder, values.source, { isDryRun, marketplace });
    else if (command === "pieces update") answer = await updatePiece(folder, values.name, { versionRange: flags.version ?? "*", source: flags.from ?? null, isDiscardingEdits, isDryRun, marketplace });
    else if (command === "pieces remove") answer = await removePiece(folder, values.name, { isDiscardingEdits, isDryRun });
    else if (command === "pieces connect") answer = await connectPiece(folder, values.name, values.other_name, { isDryRun });
    else if (command === "pieces newer") answer = await newerPieces(folder, { marketplace });
    else if (command === "pieces diff") answer = await diffPiece(folder, values.name, { source: flags.from ?? null, marketplace });
    else if (command === "pieces sync") answer = await syncPieceSides(folder, { name: values.name ?? null, isTakingGameCopy: Boolean(flags["from-game"]), isDryRun });
    else answer = await checkPiece(folder, { isFixing: Boolean(flags.fix) });
  } catch (error) {
    if (error instanceof PiecesError) throw new CommandError(error.error, EXIT_CODES.failed.exitCode);
    throw error;
  }
  const exit = command === "pieces check" && !answer.is_ready ? EXIT_CODES.problems_found : EXIT_CODES.done;
  if (isJson) {
    printAnswer(answer);
    return exit;
  }
  const needLine = (need) => `${need.name} ${need.version_range}${need.kind === "piece" ? "" : ` (${need.kind})`}`;
  const sayPiece = (shown, firstWord) => {
    console.log(`${firstWord}${shown.name} ${shown.piece_version}  ${shown.kind}${shown.standard ? `, standard ${shown.standard}` : ""}, ${shown.license}${shown.is_edited ? "  [its files were changed by hand]" : ""}`);
    console.log(`    ${shown.summary}`);
    if (shown.needs.length) console.log(`    needs: ${shown.needs.map(needLine).join(", ")}`);
    if (shown.import_path) console.log(`    in the game:        import ... from "${shown.import_path}"`);
    if (shown.server_import_path) console.log(`    in zaisma-server/:  import ... from "${shown.server_import_path}"`);
    if (shown.settings.length) console.log(`    settings: ${shown.settings.map((setting) => setting.name).join(", ")}`);
    if (shown.hooks.length) console.log(`    hooks: ${shown.hooks.map((hook) => hook.name).join(", ")}`);
  };
  const sayLibrary = (shown, firstWord) => console.log(`${firstWord}${shown.name} ${shown.library_version}  library${shown.license ? `, ${shown.license}` : ""}${shown.is_edited ? "  [its files were changed by hand]" : ""}`);
  const sayImportMap = (importMap) => {
    if (!Object.keys(importMap.imports).length) return;
    console.log("\nA page with no bundler needs this before its scripts, so the pieces find their libraries:");
    console.log(`  <script type="importmap">${JSON.stringify(importMap)}</script>`);
  };
  const sayBrought = (brought, verb) => {
    for (const shown of brought.added_pieces) sayPiece(shown, `${verb} `);
    for (const shown of brought.added_libraries) sayLibrary(shown, `${verb} `);
    if (brought.kept_names.length) console.log(`Already in the game, left exactly as they are: ${brought.kept_names.join(", ")}.`);
    for (const need of brought.engine_needs) console.log(`${need.needed_by_name} needs the engine ${need.name} ${need.version_range}: the command can't bring or check an engine, so the game must already be on it.`);
    // A game's first pieces bring its first standards, which is no news; a standard beside the ones it had is.
    if (brought.new_standards.length && brought.standards.length > brought.new_standards.length) console.log(`${isDryRun ? "It would bring" : "The game now holds"} pieces built on ${brought.new_standards.join(" and ")}${brought.new_standards.length === 1 ? ", a standard" : ", standards"} it didn't have before: pieces of different standards aren't made to fit each other.`);
  };
  // What a piece's CHANGELOG.md says of the versions crossed, newest first, under the line that names the move.
  const sayChangelog = (sections) => {
    for (const section of sections) {
      console.log(`\n  ${section.piece_version}`);
      for (const line of section.changes_markdown.split("\n")) console.log(`  ${line}`);
    }
    if (sections.length) console.log("");
  };
  // A big update it crosses: its release notes' title and its page, where what's new is shown.
  const sayBigUpdates = (bigUpdates) => {
    for (const bigUpdate of bigUpdates ?? []) console.log(`  Big update ${bigUpdate.piece_version}${bigUpdate.title ? `: ${bigUpdate.title}` : ""}${bigUpdate.version_url ? `  ${bigUpdate.version_url}` : ""}`);
  };
  const dryRunLine = "Nothing was changed: this was a dry run.";
  // Where each piece's works_with stands: what's connected, what could be, and what the game would need.
  const sayConnections = (shown) => {
    const statusWords = {
      connected: (each) => `${each.piece_name} works with ${each.works_with_name}: connected.`,
      not_connected: (each) => `${each.piece_name} works with ${each.works_with_name}, not connected: zaisma pieces connect ${each.piece_name} ${each.works_with_name}`,
      not_in_game: (each) => `${each.piece_name} works with ${each.works_with_name} ${each.version_range}, not in the game: ${each.summary}.`,
      version_outside_range: (each) => `${each.piece_name} works with ${each.works_with_name} ${each.version_range}, and the game has another version${each.line ? " (its line is still there)" : ""}: move one of them to connect.`,
      connected_another_way: (each) => `${each.piece_name} works with ${each.works_with_name}: ${each.summary}. They connect when one is made or in a world file, as ${each.piece_name}'s README shows.`,
      not_stated: (each) => `A line connects ${each.piece_name} and ${each.works_with_name}, and neither says it works with the other now: delete it from ${shown.connections_path}.`,
    };
    const lines = shown.connections.map((each) => `  ${statusWords[each.connection_status](each)}${each.connection_status === "connected" ? `\n      ${each.summary}` : ""}`);
    if (lines.length) console.log(`\nWorks with:\n${lines.join("\n")}`);
    if (shown.written_connection_lines?.length) {
      console.log(`\n${isDryRun ? "Would write" : "Wrote"} in ${shown.connections_path}:`);
      for (const line of shown.written_connection_lines) console.log(`  ${line}`);
    }
    if (shown.connect_call && (shown.written_connection_lines?.length || command === "pieces")) console.log(`The game calls it once its pieces are made: import { connectPieces } from "./${shown.connections_path}"; ${shown.connect_call};`);
  };
  if (command === "pieces") {
    if (!answer.pieces.length && !answer.libraries.length) console.log("This game has no pieces yet. Add one with: zaisma pieces add <a piece's folder, .tgz or npm name>");
    for (const shown of answer.pieces) sayPiece(shown, "");
    for (const shown of answer.libraries) sayLibrary(shown, "");
    if (answer.collection_names.length) console.log(`Built with ${answer.collection_names.join(" and ")}: zaisma pieces collection <name> shows what else ${answer.collection_names.length === 1 ? "it holds" : "they hold"}.`);
    sayConnections(answer);
    sayImportMap(answer.import_map);
  } else if (command === "pieces connect") {
    if (!answer.written_connection_lines.length) console.log("They're connected already: nothing to do.");
    sayConnections(answer);
    if (isDryRun) console.log(dryRunLine);
  } else if (command === "pieces add") {
    if (!answer.added_pieces.length && !answer.added_libraries.length) console.log("The game already has it: nothing to do.");
    sayBrought(answer, isDryRun ? "Would add" : "Added");
    if (answer.collection_name) {
      console.log(`${isDryRun ? "Would note" : "Noted"} in ${RECORD_PATH} that the game is built with ${answer.collection_name}.`);
      if (answer.left_out_member_names.length) console.log(`Left out of ${answer.collection_name}: ${answer.left_out_member_names.join(", ")}. Add one later with zaisma pieces add --collection ${answer.collection_name} <name>.`);
    }
    sayConnections(answer);
    sayImportMap(answer.import_map);
    console.log(isDryRun ? `\n${dryRunLine}` : `\nEach piece's index.d.ts and README say how to use it. Change a piece through its settings and hooks, never its files.\n${FEEDBACK_LINE}`);
  } else if (command === "pieces update") {
    const [updated, earlierVersion] = answer.updated_piece ? [answer.updated_piece.piece_version, answer.earlier_piece_version] : [answer.updated_library?.library_version, answer.earlier_library_version];
    const sourceKind = answer.updated_piece?.source_kind ?? answer.updated_library?.source_kind;
    const unmovedWhy = { not_found: () => "it isn't there at the version the game has", files_differ: () => "its files there aren't the game's copy", edited: (name) => `its files in the game were changed by hand (zaisma pieces update ${name} --from <its source> --discard-edits)` };
    if (!updated) console.log(`${answer.name} is already at ${answer.earlier_piece_version ?? answer.earlier_library_version}${answer.earlier_source_kind ? ` from ${placeName(answer.earlier_source_kind)}` : ""}: nothing to do.`);
    else {
      if (updated !== earlierVersion) console.log(`${isDryRun ? "Would move" : "Moved"} ${answer.name} from ${earlierVersion} to ${updated}${sourceKind !== answer.earlier_source_kind ? `, now from ${placeName(sourceKind)}` : ""}.`);
      else if (sourceKind === answer.earlier_source_kind) console.log(`${isDryRun ? "Would replace" : "Replaced"} ${answer.name} ${updated}'s files with that source's.`);
      else console.log(`${isDryRun ? "Would move" : "Moved"} ${answer.name} ${updated} from ${placeName(answer.earlier_source_kind)} to ${placeName(sourceKind)}: its files are that source's own.`);
      sayBigUpdates(answer.big_updates);
      sayChangelog(answer.changelog_sections);
      sayConnections({ ...answer, connections: answer.connections.filter((each) => each.connection_status !== "connected" && each.connection_status !== "not_in_game") });
      for (const moved of answer.moved_sources.filter((entry) => entry.name !== answer.name)) console.log(`${isDryRun ? "Would move" : "Moved"} ${moved.name} with it, from ${placeName(moved.earlier_source_kind)} to ${placeName(moved.source_kind)}.`);
      for (const left of answer.unmoved_sources) console.log(`Left ${left.name} from ${placeName(left.source_kind)}: ${unmovedWhy[left.unmoved_reason](left.name)}.`);
      if (answer.moved_sources.some((entry) => entry.source_kind === "npm" || entry.source_kind === "marketplace")) console.log(`zaisma pieces newer now looks for newer versions of ${answer.moved_sources.length === 1 ? "it" : "them"} there.`);
      sayBrought(answer, isDryRun ? "Would add" : "Added");
      sayImportMap(answer.import_map);
      console.log(isDryRun ? dryRunLine : `A workaround for what this version fixes can go now. ${FEEDBACK_LINE}`);
    }
  } else if (command === "pieces remove") {
    console.log(`${isDryRun ? "Would remove" : "Removed"} ${answer.removed_name} (${answer.removed_folders.join(", ")}).`);
    if (answer.removed_connection_lines.length) console.log(`${isDryRun ? "Would take" : "Took"} its connections out of pieces/connections.js:\n${answer.removed_connection_lines.map((line) => `  ${line}`).join("\n")}`);
    if (answer.no_longer_needed_names.length) console.log(`No piece needs these any more: ${answer.no_longer_needed_names.join(", ")}. They stay until you remove them: the game's own code may use them.`);
    if (isDryRun) console.log(dryRunLine);
  } else if (command === "pieces newer") {
    const newerLine = (name, current, newest, newestAccepted, heldBackByNames) => {
      if (newestAccepted === newest) return `${name} ${current} → ${newest}: zaisma pieces update ${name}`;
      return `${name} ${current} → ${newest}, held back by ${heldBackByNames.join(" and ")}${newestAccepted ? `; the newest they accept is ${newestAccepted}: zaisma pieces update ${name} --version ${newestAccepted}` : ""}`;
    };
    for (const shown of answer.newer_pieces) {
      console.log(`${newerLine(shown.name, shown.piece_version, shown.newest_piece_version, shown.newest_accepted_piece_version, shown.held_back_by_names)}  (on ${placeName(shown.source_kind)})`);
      sayBigUpdates(shown.big_updates);
      sayChangelog(shown.changelog_sections);
    }
    for (const shown of answer.newer_libraries) console.log(`${newerLine(shown.name, shown.library_version, shown.newest_library_version, shown.newest_accepted_library_version, shown.held_back_by_names)}  (on ${placeName(shown.source_kind)})`);
    // One line per place looked in, and one per reason a piece wasn't looked up.
    for (const sourceKind of ["marketplace", "npm"]) {
      const names = answer.up_to_date_pieces.filter((entry) => entry.source_kind === sourceKind).map((entry) => entry.name);
      if (names.length) console.log(`Nothing newer on ${placeName(sourceKind)}: ${names.join(", ")}.`);
    }
    const uncheckedNames = (reason, sourceKind = null) => answer.unchecked_pieces.filter((entry) => entry.unchecked_reason === reason && (sourceKind === null || entry.source_kind === sourceKind)).map((entry) => entry.name);
    for (const sourceKind of ["folder", "tarball"]) {
      const names = uncheckedNames("not_published", sourceKind);
      if (names.length) console.log(`From ${placeName(sourceKind)}, so not looked up: ${names.join(", ")}. To get updates, move each piece to its published copy, and the libraries it brought go with it: zaisma pieces update <name> --from <name>.`);
    }
    if (uncheckedNames("key_needed").length) console.log(`From Zaisma's marketplace, which is asked only with ZAISMA_KEY set, so not looked up: ${uncheckedNames("key_needed").join(", ")}.`);
    for (const sourceKind of ["marketplace", "npm"]) {
      const names = uncheckedNames("not_found", sourceKind);
      if (names.length) console.log(`Not found on ${placeName(sourceKind)}, where ${names.length === 1 ? "it" : "they"} came from: ${names.join(", ")}.`);
    }
  } else if (command === "pieces sync") {
    if (!answer.laid_files.length) console.log("Every piece's game server copy is already the game's: nothing to lay.");
    for (const file of answer.laid_files) console.log(`${isDryRun ? "would lay" : "laid"} ${file.file_path} from ${file.from_file_path}`);
  } else if (command === "pieces diff") {
    if (!answer.is_edited) console.log(`${answer.name} ${answer.piece_version ?? answer.library_version}'s files in the game are the ones that were added: nothing was changed.`);
    for (const file of answer.changed_files) {
      console.log(`${file.change_kind === "removed" ? "removed" : "changed"}: ${file.file_path}`);
      if (file.diff_text) console.log(file.diff_text);
      else if (file.change_kind === "changed") console.log("  (not text, or too long to show line by line)");
    }
    if (answer.is_edited) console.log(`\n${answer.changed_files.length} file${answer.changed_files.length === 1 ? "" : "s"} of ${answer.name} changed in the game. zaisma pieces update ${answer.name} --discard-edits replaces them with the piece's own.`);
  } else {
    for (const problem of answer.problems) console.log(`${problem.problem_kind === "refused" ? "✗" : "·"} ${problem.path ? `${problem.path}: ` : ""}${problem.message} ${problem.fix} (${problem.code})`);
    console.log(answer.is_ready ? `${answer.name} ${answer.piece_version} is ready: add it to a game with zaisma pieces add ${values.folder}, or publish it with npm publish.` : "Fix what's marked ✗, then check again. When the check refuses what the piece truly needs, that's a limit of Zaisma's: search_forum, then post_topic.");
  }
  return exit;
}

/** zaisma skill: install the skill into each AI tool found, after one question (or --yes). */
async function installSkill(flags) {
  if (flags.folder !== undefined && flags.project) refuse("conflicting_flags", { message: "--folder and --project don't go together.", field: "project", fix: "Give --folder to install into one skills folder, or --project to install into this project's tool folders." });
  const base = flags.project ? process.cwd() : homedir();
  const places = flags.folder !== undefined ? [{ tool: "folder", toolName: "the folder you gave", folder: join(resolve(flags.folder), "zaisma"), isFound: true }] : await Promise.all(skillCopyPlaces(base).map(async (place) => ({ ...place, isFound: place.isAlwaysWritten || (await stat(join(base, place.toolFolder)).then((found) => found.isDirectory(), () => false)) })));
  const chosen = places.filter((place) => place.isFound);
  for (const place of chosen) {
    const copy = await skillCopyAt(place.folder);
    if (copy.isThere && !copy.isOurs) refuse("skill_not_ours", { message: `${place.folder} already holds a zaisma skill this command didn't install, so nothing was written.`, field: place.folder, fix: "Move or remove that folder if it's an old copy of the Zaisma skill, or install elsewhere with --folder." }, EXIT_CODES.failed);
  }
  if (!flags.yes) {
    if (isJson || !process.stdin.isTTY) refuse("install_not_confirmed", { message: "Nothing was installed: there's nobody to answer the question here.", fix: "Run zaisma skill --yes to install without the question." });
    console.log("The Zaisma skill goes into:");
    for (const place of chosen) console.log(`  ${place.toolName.padEnd(26)} ${place.folder}`);
    const { createInterface } = await import("node:readline/promises");
    const reader = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await reader.question("Install it? [y/N] ");
    reader.close();
    if (!/^y(es)?$/i.test(answer.trim())) {
      console.log("Nothing installed.");
      return EXIT_CODES.done;
    }
  }
  for (const place of chosen) await writeSkillCopy(place.folder);
  const skippedTools = places.filter((place) => !place.isFound).map((place) => place.tool);
  if (isJson) return printAnswer({ installed_copies: chosen.map((place) => ({ tool: place.tool, folder: place.folder })), skipped_tools: skippedTools });
  for (const place of chosen) console.log(`Installed the Zaisma skill for ${place.toolName}: ${place.folder}`);
  console.log("It updates itself whenever a zaisma command runs. In Claude Code you can also add the plugin: /plugin marketplace add zaisma/zaisma-sdk, then /plugin install zaisma@zaisma.");
  return EXIT_CODES.done;
}

/**
 * play-locally: the game server package's command, run through npx so this command stays free of dependencies
 * (ZAISMA_GAME_SERVER_BIN, a path to its bin/node.js, is for tests and the repository). Its output and exit code
 * come through as they are; with --json it prints { bench_url, game_site_url, rooms_url, network_url, game_slug, is_game_slug_from_folder, bench_folder } once listening.
 *
 * With --bot-player-count it's a bot match (bot-match.mjs): the bench is started without a browser, the game is opened
 * as that many players in the Chrome on this computer, and after --match-duration-sec the bench is stopped and the
 * match printed, PASS or FAIL on its last line; with --json, the match as one object.
 */
async function playLocally(values, flags) {
  let botMatch = null;
  if (flags["match-duration-sec"] !== undefined && flags["bot-player-count"] === undefined) refuse("bad_match_duration_sec", { message: "--match-duration-sec is for a bot match.", field: "match-duration-sec", fix: "Give --bot-player-count <count> with it, or leave it out." });
  if (flags["shown-player-count"] !== undefined && flags["bot-player-count"] === undefined) refuse("bad_shown_player_count", { message: "--shown-player-count is for a bot match.", field: "shown-player-count", fix: "Give --bot-player-count <count> with it, or leave it out." });
  if (flags["bot-player-count"] !== undefined) {
    const { botPlayerCount, matchDurationSec } = matchFlagsOf(flags, { minimumBotPlayerCount: 1, ...BOT_MATCH_LIMITS });
    const shownPlayerCount = flags["shown-player-count"] === undefined ? BOT_MATCH_LIMITS.defaultShownPlayerCount : Number(flags["shown-player-count"]);
    if (!Number.isInteger(shownPlayerCount) || shownPlayerCount < 0 || shownPlayerCount > botPlayerCount)
      refuse("bad_shown_player_count", { message: `--shown-player-count isn't a whole number from 0 to the match's ${botPlayerCount}.`, field: "shown-player-count", fix: "Give how many of the players are drawn, like --shown-player-count 1." });
    for (const flagName of ["on-network", "no-open"]) if (flags[flagName]) refuse("flag_not_for_bot_match", { message: `--${flagName} isn't for a bot match: nothing but its own Chrome opens the bench.`, field: flagName, fix: `Leave --${flagName} out.` });
    botMatch = { botPlayerCount, matchDurationSec, shownPlayerCount };
  }
  if (botMatch) return playOnBench(values, flags, async (match) => {
    const played = await runBotMatch({ ...match, ...botMatch });
    return { answer: played, lines: botMatchLines(played), exitCode: played.is_ok ? EXIT_CODES.done : EXIT_CODES.problems_found };
  });
  const { spawn } = await import("node:child_process");
  const [file, list] = await benchCommand(values, flags, isJson);
  let child;
  try {
    // The game server's play-locally checks npm for a newer CLI too, and says so with its own (ZAISMA_CLI_VERSION, ZAISMA_CLI_INSTALL_KIND).
    // Under --json with no skill installed, its one answer line gets skill_hint, like every other command's answer.
    const isAddingHint = isJson && skillHint !== null;
    child = spawn(file, list, { stdio: isAddingHint ? ["inherit", "pipe", "inherit"] : "inherit", env: { ...process.env, ZAISMA_CLI_VERSION: CLI_VERSION, ZAISMA_CLI_INSTALL_KIND: cliInstallKind() } });
    if (isAddingHint) {
      const { createInterface } = await import("node:readline");
      createInterface({ input: child.stdout }).on("line", (line) => {
        let answer = null;
        try {
          answer = JSON.parse(line);
        } catch {}
        console.log(answer && typeof answer === "object" && !Array.isArray(answer) && "bench_url" in answer ? JSON.stringify({ ...answer, skill_hint: skillHint }) : line);
      });
    }
  } catch {
    refuse("game_server_not_run", { message: "npx couldn't run @zaisma/game-server.", fix: "Check that Node 22.18 or newer and npm are installed, and that npm can reach its registry once to download the package." }, EXIT_CODES.failed);
  }
  // Ctrl-C reaches the child from the terminal by itself; a SIGTERM sent to this command alone is passed on.
  process.on("SIGINT", () => {});
  process.on("SIGTERM", () => child.kill("SIGTERM"));
  const exitCode = await new Promise((done) => {
    child.on("error", () => done(null));
    // Stopped by a signal (Ctrl-C) is a stop, not a failure.
    child.on("exit", (code, signal) => done(code ?? (signal ? 0 : 1)));
  });
  if (exitCode === null) refuse("game_server_not_run", { message: "npx couldn't run @zaisma/game-server.", fix: "Check that Node 22.18 or newer and npm are installed, and that npm can reach its registry once to download the package." }, EXIT_CODES.failed);
  return exitCode === 0 ? EXIT_CODES.done : { exitCode, meaning: "play-locally stopped" };
}

/** The bench's own command as a file to run and its arguments: ZAISMA_GAME_SERVER_BIN, or npx fetching @zaisma/game-server. */
async function benchCommand(values, flags, isForScript) {
  const given = [values.folder ?? ".", ...(flags.port !== undefined ? ["--port", flags.port] : []), ...(flags.game !== undefined ? ["--game", flags.game] : []), ...(flags["on-network"] ? ["--on-network"] : []), ...(flags["post-quantum"] ? ["--post-quantum"] : []), ...(flags["no-open"] ? ["--no-open"] : []), ...(isForScript ? ["--json"] : [])];
  const { existsSync: isThere } = await import("node:fs");
  const { dirname: folderOf, join: joinPath } = await import("node:path");
  const local = process.env.ZAISMA_GAME_SERVER_BIN;
  // npm's npx run through this Node, where npm keeps it beside Node (Windows) or under lib/ (macOS, Linux): a .cmd can't be spawned without a shell on Windows.
  const npxScript = [joinPath(folderOf(process.execPath), "node_modules/npm/bin/npx-cli.js"), joinPath(folderOf(process.execPath), "../lib/node_modules/npm/bin/npx-cli.js")].find((path) => isThere(path));
  // The package asks for the Node a developer's own server needs; the bench runs on an older one (22.18), so npm neither warns nor refuses.
  const npxArguments = ["--yes", "--loglevel=error", "--no-engine-strict", "@zaisma/game-server@2", "play-locally", ...given];
  return local ? [process.execPath, [local, "play-locally", ...given]] : npxScript ? [process.execPath, [npxScript, ...npxArguments]] : ["npx", npxArguments];
}

/** A flag's whole number, within limits; anything else is refused. */
function countFlagOf(flags, flagName, defaultCount, minimumCount, maximumCount, code, fix) {
  const givenCount = flags[flagName] === undefined ? defaultCount : Number(flags[flagName]);
  if (!Number.isInteger(givenCount) || givenCount < minimumCount || givenCount > maximumCount) refuse(code, { message: `--${flagName} isn't a whole number from ${minimumCount} to ${maximumCount}.`, field: flagName, fix });
  return givenCount;
}

/** How many bots play and for how long. */
function matchFlagsOf(flags, limits) {
  const count = (...given) => countFlagOf(flags, ...given);
  const botPlayerCount = count("bot-player-count", limits.defaultBotPlayerCount, limits.minimumBotPlayerCount, limits.maximumBotPlayerCount, "bad_bot_player_count", "Give how many players the match has, like --bot-player-count 4.");
  const matchDurationSec = count("match-duration-sec", limits.defaultMatchDurationSec, limits.minimumMatchDurationSec, limits.maximumMatchDurationSec, "bad_match_duration_sec", "Give how many seconds they play, like --match-duration-sec 60.");
  return { botPlayerCount, matchDurationSec };
}

/** try-online: a bot match on the connections players have, and how it felt (try-online.mjs). It's advice, so it ends well whatever it finds. */
async function playTryOnline(values, flags) {
  const match = { ...matchFlagsOf(flags, TRY_ONLINE_LIMITS), connectionKind: flags["connection-kind"] ?? "mixed" };
  return playOnBench(values, flags, async (bench) => {
    const answer = await tryOnline({ ...bench, ...match });
    return { answer, lines: onlineTryLines(answer), exitCode: EXIT_CODES.done };
  });
}

/** play-long: the game played for minutes, and what it kept piling up (play-long.mjs). Advice too. */
async function playLongMatch(values, flags) {
  const limits = PLAY_LONG_LIMITS;
  const played = {
    playDurationMin: countFlagOf(flags, "play-duration-min", limits.defaultPlayDurationMin, limits.minimumPlayDurationMin, limits.maximumPlayDurationMin, "bad_play_duration_min", "Give how many minutes it plays, like --play-duration-min 10."),
    botPlayerCount: countFlagOf(flags, "bot-player-count", limits.defaultBotPlayerCount, limits.minimumBotPlayerCount, limits.maximumBotPlayerCount, "bad_bot_player_count", "Give how many players play, like --bot-player-count 4."),
  };
  return playOnBench(values, flags, async (bench) => {
    const answer = await playLong({ ...bench, ...played });
    return { answer, lines: longPlayLines(answer), exitCode: EXIT_CODES.done };
  });
}

/** The bench started with no browser, a match of bots played on it (play({ benchUrl, chromePath, say }) answers { answer, lines, exitCode }), the bench stopped, the match printed. */
async function playOnBench(values, flags, play) {
  const chromePath = findChrome([join(process.cwd(), ".wrangler/chrome"), join(process.cwd(), "chrome")]);
  if (!chromePath) refuse("no_chrome", { message: "There's no Chrome on this computer to open the players in.", field: "bot-player-count", fix: "Install Chrome, or set CHROME_PATH to one." }, EXIT_CODES.failed);
  const { spawn } = await import("node:child_process");
  const [file, list] = await benchCommand(values, { ...flags, "no-open": true }, true);
  const notRun = () => refuse("game_server_not_run", { message: "npx couldn't run @zaisma/game-server.", fix: "Check that Node 22.18 or newer and npm are installed, and that npm can reach its registry once to download the package." }, EXIT_CODES.failed);
  let child, isStopping = false;
  try {
    // The bench's own lines go to stderr, so stdout holds the match alone.
    child = spawn(file, list, { stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, ZAISMA_CLI_VERSION: CLI_VERSION, ZAISMA_CLI_INSTALL_KIND: cliInstallKind() } });
  } catch {
    notRun();
  }
  const exited = new Promise((done) => {
    child.on("error", () => done(null));
    child.on("exit", (code, signal) => done(code ?? (signal ? 0 : 1)));
  });
  const stop = async () => {
    isStopping = true;
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    await exited;
  };
  process.on("SIGINT", () => {});
  process.on("SIGTERM", () => child.kill("SIGTERM"));
  const { createInterface } = await import("node:readline");
  const listening = new Promise((resolve) => {
    createInterface({ input: child.stdout }).on("line", (line) => {
      let answer = null;
      try {
        answer = JSON.parse(line);
      } catch {}
      if (answer && typeof answer === "object" && typeof answer.bench_url === "string") resolve(answer);
    });
  });
  const started = await Promise.race([listening, exited.then(() => null)]);
  if (started === null) {
    if ((await exited) === null) notRun();
    refuse("bench_not_started", { message: "The bench stopped before it was listening.", fix: "Run zaisma play-locally by itself to see why, then run the match again." }, EXIT_CODES.failed);
  }
  let played;
  // Stopped by the developer (Ctrl-C reaches the bench too): the match ends with it, and leaving closes its Chrome.
  void exited.then(() => {
    if (isStopping) return;
    console.error("Stopped.");
    process.exit(130);
  });
  try {
    const benchUrl = started.bench_url.replace(/\/$/, "");
    const startError = await gameServerStartError(benchUrl);
    if (startError !== null) refuse("game_server_not_started", { message: `The game server didn't start: ${startError}`, fix: "Fix what it says, then run this again." }, EXIT_CODES.failed);
    played = await play({ benchUrl, chromePath, say: (line) => console.error(line) });
  } catch (error) {
    await stop();
    if (error instanceof CommandError) throw error;
    refuse("bot_match_not_run", { message: `The bot match couldn't run: ${error.message}`, field: process.env.CHROME_PATH ? "CHROME_PATH" : null, fix: "Run it again; if Chrome is the trouble, set CHROME_PATH to a Chrome that starts." }, EXIT_CODES.failed);
  }
  await stop();
  if (isJson) console.log(JSON.stringify(skillHint !== null ? { ...played.answer, skill_hint: skillHint } : played.answer));
  else for (const line of played.lines) console.log(line);
  return played.exitCode;
}

/** A failure, in the API's shape: with --json the { error } on stdout, otherwise one line on stderr, and the link the developer answers on (confirm_url) on its own line. */
function printError(error) {
  if (isJson) printJson({ error });
  else {
    console.error(`zaisma: ${error.message} ${error.fix ?? ""}${error.code ? ` (${error.code})` : ""}`.replace(/ +\(/, " ("));
    if (error.confirm_url) console.error(`Open: ${error.confirm_url}`);
  }
}

try {
  process.exitCode = (await run(parseCommandLine(process.argv.slice(2)))).exitCode;
} catch (error) {
  if (error instanceof CommandError) {
    printError(error.error);
    process.exitCode = error.exitCode;
  } else {
    printError({ code: "internal_error", message: `The command broke: ${error.message}`, field: null, fix: "Run it again. If it keeps happening, tell Zaisma: zaisma forum post --kind bug --category cli.", retry_after_sec: null });
    process.exitCode = EXIT_CODES.failed.exitCode;
  }
}
