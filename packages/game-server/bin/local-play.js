// Play your multiplayer game on your own computer: your game and its game server, with stand-ins for what
// only Zaisma does, so two browser tabs play together with no account, key or internet.
//
//   zaisma-game-server play-locally [folder] [--port 4800] [--game <slug>] [--on-network]
//
// It starts four things on consecutive ports from --port, or without it from the first four free ones from 4800 (then 4810,
// 4820 and so on, saying which): the test bench (4800), whose dev page has the bench's own bar
// above a frame of the player's page, zaisma.com's game page drawn by the site's own code, with the bench answering its
// calls; the game's site (4801), your folder served as Zaisma serves it, with the SDK set up, framed by the player's
// page; the stand-in rooms (4802), which answers the calls the SDK makes to Zaisma's rooms and signs real player passes
// and receipts with keys made on the first run; and your game server (4803), the Node runner, as its own process.
// Different ports are different origins, so the game is on another origin from its page, as on Zaisma.
// Everything it keeps is in ~/.zaisma/play-locally/<folder's name>-<hash of the folder>/, outside the game's folder, so a build that empties
// its output folder (Vite's emptyOutDir) never takes the keys, players, saves or database with it. Nothing here changes the game server: it checks the
// stand-in passes the way it checks Zaisma's, against the keys the stand-in rooms publishes.
import { createServer, request as httpRequest } from "node:http";
import { createServer as createSecureServer } from "node:https";
import { connect, createServer as createSocketServer } from "node:net";
import { homedir, hostname as computerName } from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, watch, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { networkInterfaces } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative as relativePath, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import { hasMlDsa } from "./node-parts.js";
import { BUSY_CLOSE_CODE, CLIP_LIMITS, checkClip, GameServerError, PASS_VERSION_NUMBER, RECEIPT_TOKEN_TYPE, RECEIPT_VERSION_NUMBER, generateSigningKey, guestName, isRoomCode, jwks, loadSigningKey, roomCode, signPass, signToken, verifyPass } from "../src/internal.ts";
import { qrCodeModules, qrCodeSvg } from "../src/qr-code.ts";
import { ARRIVE_SCRIPT_SOURCE, FRAME_ALLOW, KEPT_SCRIPT_SOURCE, devScriptSource } from "./local-play-bench.js";
import { BLIND_LIMITS, blindScriptSource } from "./local-play-blind.js";
import { CLIP_RECORDING, clipScriptSource } from "./local-play-clip.js";
import { testHookScriptSource } from "./local-play-test-hook.js";
import { isCertificateGood, makeCertificate } from "./local-play-certificate.js";
import { LiveError, MAXIMUM_LIVE_MESSAGE_SIZE_BYTES, createLiveLook, liveScriptSource } from "./local-play-live.js";
import { BenchInputError, ConditionedLink, apiConditions, checkedConditions, checkedDropDurationSec, deviceScriptSource, noConditions } from "./local-play-conditions.js";

/** The first of the four ports, when --port isn't given and they're free. */
export const DEFAULT_PORT_NUMBER = 4800;
/** Without --port, the bench tries four ports from 4800, then from 4810, 4820 and so on (a block of 10 ports each), until it finds four nothing holds. */
export const BLOCK_PORT_COUNT = 10;
export const PORT_BLOCK_TRY_COUNT = 20;
/** Where a browser's "localhost" goes: a program on either one would get what's meant for the bench. */
export const LOCALHOST_ADDRESSES = ["127.0.0.1", "::1"];
const PORT_PROBE_TIMEOUT_MS = 1000;
/** The version the SDK's setup names. */
export const LOCAL_VERSION_ID = "version_local";
/** The folder in the game's folder that held what the bench keeps, before it moved out (benchFolderOf): still never served, watched or uploaded, and moved out on the next start. */
export const LOCAL_FOLDER = ".zaisma-local";
/** Every _zaisma/ file the games Worker serves, split by whether it works here or only loads and does nothing (test/node/local-play-parity.test.ts holds this to apps/games/src/index.ts). */
export const SERVED_ZAISMA_PATHS = ["_zaisma/v1.js", "_zaisma/v1.d.ts", "_zaisma/relay.js", "_zaisma/picture.js", "_zaisma/sound.js", "_zaisma/game-view.js", "_zaisma/saves.js", "_zaisma/restore"];
/** The _zaisma/ files only the bench serves, which Zaisma's games Worker never does: the bench's clip recorder, its slow device for a player's game, the live look's link (local-play-live.js), its test hook and its blind players (local-play-blind.js). */
export const ONLY_ON_BENCH_PATHS = ["_zaisma/blind.js", "_zaisma/clip.js", "_zaisma/device.js", "_zaisma/live.js", "_zaisma/test-hook.js"];
export const ONLY_ON_ZAISMA_PATHS = ["_zaisma/performance.js", "_zaisma/pressure.js", "_zaisma/touch-pad.js", "_zaisma/warm", "_zaisma/warm.json", "_zaisma/warm-redirects.json", "_zaisma/warm-programs.json", "_zaisma/warm.js", "_zaisma/warm-programs.js"];
const OPTION_NAMES = ["gameFolder", "port", "isOnNetwork", "isPostQuantum", "gameSlug", "benchFolder", "zaismaKey", "developerApiUrl", "log"];
const SAVE_LIMIT_BYTES = 5 * 1024 * 1024;
const PASS_DURATION_SEC = 24 * 3600;
const SCRIPTS_VERSION_NUMBER = 9;
const SLOW_RESTART_MS = 150;
/** How long the test hook waits for a tab's game, or the game server, to answer what it's asked. */
const TEST_HOOK_ANSWER_TIMEOUT_MS = 10_000;
const RUNNER_START_TIMEOUT_MS = 15_000;
/** How many lines of what the bench and the game server said it keeps, for the dev page's Log and GET /bench/api/log. */
const KEPT_LOG_LINE_COUNT = 5000;
/** What GET /bench/api/log answers at most, and by default. */
const LOG_LIMITS = { defaultLineCount: 200, maximumLineCount: 1000, maximumSearchTextLength: 200 };
/** How long the bench waits for the game server's numbers before GET /bench/api answers without them. */
const NUMBERS_TIMEOUT_MS = 2000;
const LOCAL_RUNNER_KEY = "zaisma-local-key";
/** The most a phone link's call may send: its fields are a few keys and a code. */
const PHONE_LINK_BODY_MAXIMUM_SIZE_BYTES = 1024;
/** How the bench names itself to zaisma.com when it passes a phone link's call on. */
const BENCH_USER_AGENT = "zaisma-play-locally";

const TYPES = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".map": "application/json", ".txt": "text/plain; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".ico": "image/x-icon",
  ".wasm": "application/wasm", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".mp4": "video/mp4", ".webm": "video/webm",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf", ".glb": "model/gltf-binary", ".gltf": "model/gltf+json",
};

const here = fileURLToPath(new URL(".", import.meta.url));

/**
 * The bench's Glass (bench/glass.ts): the site's components, layout and buy sheet, bundled from apps/site's source. The published package
 * carries the bundle (dist/bench/glass.js, made by scripts/build.mjs); in the repository it's bundled from the source as the bench starts,
 * so it always draws the design as it is.
 */
async function loadGlass(localFolder) {
  const built = join(here, "../bench/glass.js");
  if (existsSync(built)) return import(pathToFileURL(built).href);
  const { buildBenchGlass } = await import(pathToFileURL(join(here, "../scripts/bench.mjs")).href);
  const bundled = join(localFolder, "bench-glass.mjs");
  await buildBenchGlass(bundled);
  return import(`${pathToFileURL(bundled).href}?at=${Date.now()}`);
}

/** The brand folder the site serves its logos, favicons, loader and font from: beside the bundle in the package, at the top of the repository. */
const brandFolder = [join(here, "../bench/brand"), join(here, "../../../brand")].find((folder) => existsSync(folder)) ?? null;

/** A file of the brand folder by the path the site serves it at, or null; never its design sources or notes (brand/.assetsignore). */
function brandFile(path) {
  if (!brandFolder) return null;
  let decoded;
  try {
    decoded = decodeURIComponent(path).replace(/^\/+/, "");
  } catch {
    return null;
  }
  const file = resolve(brandFolder, decoded);
  const inside = relativePath(brandFolder, file);
  if (!decoded || inside.startsWith("..") || isAbsolute(inside) || /\.(afdesign|md)$/i.test(file) || !existsSync(file) || !statSync(file).isFile()) return null;
  return file;
}

/** The SDK's served files: in the repository next to the package, in the published package beside bin/. */
function sdkText(name) {
  for (const folder of [join(here, "../../sdk"), join(here, "../sdk")]) if (existsSync(join(folder, name))) return readFileSync(join(folder, name), "utf8");
  throw new GameServerError("missing_sdk_file", "sdk", `${name} is missing from this install of @zaisma/game-server.`, "Install it again: npx --yes @zaisma/game-server@2.");
}

/** A script with its setup handed in as a parameter, as the games Worker does, so the setup is never a global the game can read. */
function withSetup(parameterName, setup, script) {
  return `(function (${parameterName}) {\n${script}\n})(${JSON.stringify(setup)});\n`;
}

/** Put scripts first in <head>, before any game script runs (apps/games/src/index.ts, withScripts). */
export function withScripts(page, scriptUrls) {
  const tag = scriptUrls.map((scriptUrl) => `<script src="${scriptUrl}"></script>`).join("");
  const head = page.match(/<head(\s[^>]*)?>/i);
  if (head) return page.slice(0, head.index + head[0].length) + tag + page.slice(head.index + head[0].length);
  const html = page.match(/<html(\s[^>]*)?>/i);
  if (html) return page.slice(0, html.index + html[0].length) + tag + page.slice(html.index + html[0].length);
  const doctype = page.match(/^\s*<!doctype[^>]*>/i);
  return doctype ? doctype[0] + tag + page.slice(doctype[0].length) : tag + page;
}

/** The headers every file of the game's site carries: the games Worker's (packages/core/src/headers.ts), with the connect sources set to the local origins. */
export function localGameHeaders(contentType, benchOrigin, connectOrigins) {
  return {
    "Content-Type": contentType,
    "Content-Security-Policy": [
      "default-src 'self' data: blob:",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:",
      "style-src 'self' 'unsafe-inline'",
      ["connect-src 'self' data: blob:", ...connectOrigins].join(" "),
      "worker-src 'self' blob:",
      "frame-src 'self'",
      "form-action 'none'",
      "base-uri 'self'",
      "object-src 'none'",
      `frame-ancestors ${benchOrigin}`,
    ].join("; "),
    "Permissions-Policy": "camera=(), microphone=(self), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), display-capture=(), fullscreen=(self), gamepad=(self), autoplay=(self)",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Document-Isolation-Policy": "isolate-and-credentialless",
  };
}

const randomText = (characterCount) => Array.from(crypto.getRandomValues(new Uint8Array(characterCount)), (byte) => "abcdefghijklmnopqrstuvwxyz0123456789"[byte % 36]).join("");
const now = () => Date.now();
const isoOf = (ms) => new Date(ms).toISOString();

/** A fresh bench: no players yet. Accounts are made as players sign in, and kept with their friends, blocks and items. */
function defaultState() {
  return {
    accounts: [],
    // Who each player is: their number to "guest" or an account's id.
    tabs: {},
    // Each player's guest, while they play as one: { id, name }.
    guests: {},
    friends: [],
    // Friend requests waiting between bench accounts: { from, to, createdAtMs }.
    friendRequests: [],
    blocks: [],
    ownedItems: {},
    items: [],
    purchases: [],
    purchaseDelivery: "game",
    isItemsCopied: false,
    itemsCopiedAt: null,
  };
}

/** A pretty price like $1.99, in the currency's own way. */
function priceText(currencyCode, minorUnits) {
  try {
    const format = new Intl.NumberFormat("en", { style: "currency", currency: String(currencyCode).toUpperCase() });
    const fractionDigitCount = format.resolvedOptions().maximumFractionDigits;
    return format.format(minorUnits / 10 ** fractionDigitCount);
  } catch {
    return `${minorUnits} ${currencyCode}`;
  }
}

/** The game server file in the folder, as uploads find it, or null for the relay. */
export function serverEntryOf(gameFolder) {
  for (const entry of ["zaisma-server/index.js", "zaisma-server.js"]) if (existsSync(join(gameFolder, entry))) return join(gameFolder, entry);
  return null;
}

/** Whether a path in the folder is the game server's, in any case: macOS and Windows find zaisma-server.js as ZAISMA-SERVER.JS too. */
const isServerFile = (relativePath) => {
  const lowered = relativePath.toLowerCase();
  return lowered === "zaisma-server.js" || lowered.startsWith("zaisma-server/");
};

function sourceOf(gameFolder) {
  const found = [];
  const walk = (folder) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) walk(path);
      else found.push(path);
    }
  };
  const folder = join(gameFolder, "zaisma-server");
  if (existsSync(folder)) walk(folder);
  if (existsSync(join(gameFolder, "zaisma-server.js"))) found.push(join(gameFolder, "zaisma-server.js"));
  // Code by its text; a data file by its size and time, so a big one isn't read again on every change (any change restarts the runner).
  return found.map((path) => (/\.(js|json|wasm)$/.test(path) ? readFileSync(path, "utf8") : `${path} ${statSync(path).size} ${statSync(path).mtimeMs}`)).join("\n");
}

/** The first non-internal IPv4 addresses of this computer, for a phone on the same Wi-Fi. */
function networkAddresses() {
  const found = [];
  for (const list of Object.values(networkInterfaces())) for (const each of list ?? []) if (each.family === "IPv4" && !each.internal) found.push(each.address);
  return found;
}

function checkedOptions(options) {
  const fail = (code, field, message, fix) => new GameServerError(code, field, message, fix);
  if (options === null || typeof options !== "object" || Array.isArray(options)) throw fail("bad_option", "options", "startLocalPlay takes one object of options.", `Call startLocalPlay({ gameFolder }), with any of: ${OPTION_NAMES.join(", ")}.`);
  for (const field of Object.keys(options)) if (!OPTION_NAMES.includes(field)) throw fail("unknown_option", field, `${field} isn't a startLocalPlay option.`, `startLocalPlay takes: ${OPTION_NAMES.join(", ")}.`);
  const { gameFolder, port = DEFAULT_PORT_NUMBER, isOnNetwork = false, isPostQuantum = false, gameSlug = null, benchFolder = null, zaismaKey = process.env.ZAISMA_KEY ?? "", developerApiUrl = (process.env.ZAISMA_API || "https://zaisma.com").replace(/\/+$/, "") + "/api/dev", log = (line) => console.log(line) } = options;
  if (typeof gameFolder !== "string" || !gameFolder) throw fail("bad_option", "gameFolder", "gameFolder is missing.", "Give the folder of your game, the one with index.html at the top.");
  if (!Number.isInteger(port) || port < 1 || port > 65532) throw fail("bad_option", "port", "port isn't a whole number from 1 to 65532.", "Give the first of four ports, like 4800: the bench, the game's site, the stand-in rooms and your game server take it and the next three.");
  if (typeof isOnNetwork !== "boolean") throw fail("bad_option", "isOnNetwork", "isOnNetwork isn't true or false.", "Give true to let a phone on the same Wi-Fi in, or leave it out.");
  if (typeof isPostQuantum !== "boolean") throw fail("bad_option", "isPostQuantum", "isPostQuantum isn't true or false.", "Give true to sign the bench's passes and receipts with ML-DSA-65, or leave it out.");
  if (isPostQuantum && !hasMlDsa()) throw fail("bad_option", "isPostQuantum", "This Node has no ML-DSA-65.", "Run the bench on Node 24.7 or newer.");
  if (gameSlug !== null && !(typeof gameSlug === "string" && /^[a-z0-9-]{1,40}$/.test(gameSlug))) throw fail("bad_option", "gameSlug", "gameSlug isn't a game's slug.", "A slug is 1 to 40 lowercase letters, digits or hyphens, like sky-hopper.");
  if (benchFolder !== null && !(typeof benchFolder === "string" && benchFolder)) throw fail("bad_option", "benchFolder", "benchFolder isn't a folder's path.", "Give the folder for what the bench keeps, outside the game's folder, or leave it out for ~/.zaisma/play-locally/.");
  if (typeof log !== "function") throw fail("bad_option", "log", "log isn't a function.", "Give a function that takes one line of text, or leave it out to print to the terminal.");
  return { gameFolder: resolve(gameFolder), port, isPortGiven: options.port !== undefined, isOnNetwork, isPostQuantum, gameSlug, benchFolder: benchFolder === null ? null : resolve(benchFolder), zaismaKey, developerApiUrl, log };
}

/** Whether a connection to address:portNumber opens: something listens there. Refused, unreachable or no IPv6 is "no". */
function isAnswering(address, portNumber) {
  return new Promise((done) => {
    const socket = connect({ host: address, port: portNumber });
    const finish = (isOpen) => {
      socket.destroy();
      done(isOpen);
    };
    socket.setTimeout(PORT_PROBE_TIMEOUT_MS, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

/** Whether this process could listen on portNumber at host (undefined: every address), trying and letting go at once. */
function canListen(portNumber, host) {
  return new Promise((done) => {
    const probe = createSocketServer();
    probe.once("error", () => done(false));
    probe.listen(portNumber, host, () => probe.close(() => done(true)));
  });
}

/** What holds a port, in a developer's words: "another test bench (node, process 4242)", "vite (process 77)", or "another program" when the system won't say. */
export function holderOfPort(portNumber) {
  const unknown = "another program";
  if (process.platform === "win32") return unknown;
  const listed = spawnSync("lsof", ["-nP", `-iTCP:${portNumber}`, "-sTCP:LISTEN", "-Fp"], { encoding: "utf8", timeout: 5000 });
  const processId = /^p(\d+)$/m.exec(listed.stdout ?? "")?.[1];
  if (!processId) return unknown;
  if (Number(processId) === process.pid) return "this test bench";
  const commandLine = spawnSync("ps", ["-o", "command=", "-p", processId], { encoding: "utf8", timeout: 5000 }).stdout?.trim() ?? "";
  const programName = basename(commandLine.split(/\s+/)[0] || "") || "a program";
  return /play-locally/.test(commandLine) ? `another test bench (${programName}, process ${processId})` : `${programName} (process ${processId})`;
}

/**
 * The ports of four from firstPortNumber that something already holds: something answers there on 127.0.0.1 or ::1, where a
 * browser's localhost goes, or the bench couldn't listen there itself. A program on ::1 alone doesn't stop a listen on
 * 127.0.0.1, yet the browser reaches it first and the game's frame says "not found"; only asking both addresses finds it.
 */
export async function heldPortsFrom(firstPortNumber, { host = "127.0.0.1" } = {}) {
  const portNumbers = [firstPortNumber, firstPortNumber + 1, firstPortNumber + 2, firstPortNumber + 3];
  const held = await Promise.all(portNumbers.map(async (portNumber) => (await Promise.all(LOCALHOST_ADDRESSES.map((address) => isAnswering(address, portNumber)))).some(Boolean) || !(await canListen(portNumber, host))));
  return portNumbers.filter((_, index) => held[index]);
}

const PORT_ROLES = ["the bench", "the game's site", "the stand-in rooms", "your game server"];
/** "4800 (the bench) and 4801 (the game's site) are held by another test bench (node, process 3692)", one clause for each holder. */
function heldPortsText(firstPortNumber, heldPorts) {
  const portsByHolder = new Map();
  for (const portNumber of heldPorts) {
    const holder = holderOfPort(portNumber);
    portsByHolder.set(holder, [...(portsByHolder.get(holder) ?? []), `${portNumber} (${PORT_ROLES[portNumber - firstPortNumber]})`]);
  }
  const listed = (items) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items[0]);
  return [...portsByHolder].map(([holder, ports]) => `${listed(ports)} ${ports.length > 1 ? "are" : "is"} held by ${holder}`).join("; ");
}

/**
 * The bench's four ports. With --port, those four, or a stop naming each port that's held and what holds it. Without, the
 * first four from 4800 that nothing holds, stepping by 10, and a line saying which when 4800 to 4803 weren't free.
 */
export async function choosePorts({ firstPortNumber: givenPortNumber = DEFAULT_PORT_NUMBER, isPortGiven = false, host = "127.0.0.1", log = () => {}, blockTryCount = PORT_BLOCK_TRY_COUNT } = {}) {
  if (isPortGiven) {
    const heldPorts = await heldPortsFrom(givenPortNumber, { host });
    if (heldPorts.length) throw new GameServerError("bad_option", "port", `The bench needs ports ${givenPortNumber} to ${givenPortNumber + 3}, and ${heldPortsText(givenPortNumber, heldPorts)}.`, `Stop it, or leave out --port and the bench picks four free ports itself, or give another first port, like --port ${givenPortNumber + BLOCK_PORT_COUNT}.`);
    return givenPortNumber;
  }
  let firstHeld = null;
  for (let blockIndex = 0; blockIndex < blockTryCount; blockIndex++) {
    const firstPortNumber = givenPortNumber + blockIndex * BLOCK_PORT_COUNT;
    if (firstPortNumber + 3 > 65535) break;
    const heldPorts = await heldPortsFrom(firstPortNumber, { host });
    if (!heldPorts.length) {
      if (firstHeld) log(`Ports ${givenPortNumber} to ${givenPortNumber + 3} aren't free (${heldPortsText(givenPortNumber, firstHeld)}), so this bench runs on ports ${firstPortNumber} to ${firstPortNumber + 3}.`);
      return firstPortNumber;
    }
    firstHeld ??= heldPorts;
  }
  const lastPortNumber = givenPortNumber + (blockTryCount - 1) * BLOCK_PORT_COUNT;
  throw new GameServerError("bad_option", "port", `No four free ports from ${givenPortNumber} to ${lastPortNumber + 3}: ${heldPortsText(givenPortNumber, firstHeld ?? [])}.`, "Stop a test bench or other server you don't need, or give a first port where four are free, like --port 5800.");
}

/**
 * Where the bench keeps its keys, players, saves and the game's database for a game folder: outside it, in
 * ~/.zaisma/play-locally/<folder's name>-<hash of the folder's real path>/, so a build that empties the folder leaves
 * them be, two dist/ folders keep theirs apart, and the folder alone decides it: the same with --game or without,
 * and through a symlink or another case of its path.
 */
export function benchFolderOf(gameFolder) {
  let realPath = resolve(gameFolder);
  try {
    realPath = realpathSync.native(realPath);
  } catch {
    // Not there yet: its path as given.
  }
  const folderHash = createHash("sha256").update(realPath).digest("hex").slice(0, 12);
  const label = basename(realPath).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "game";
  return join(homedir(), ".zaisma", "play-locally", `${label}-${folderHash}`);
}

/**
 * Start the bench for a game folder. Options (all closed, as startServer's): gameFolder (required), port
 * (the first of four: given, they must be free; left out, the first four free from 4800), isOnNetwork (false: localhost only), isPostQuantum (false: passes and receipts signed with
 * Ed25519, as Zaisma's are; true: with ML-DSA-65), gameSlug (by default the folder's name),
 * zaismaKey (an API key; with gameSlug, each start brings in the game's items from Zaisma; by default the
 * ZAISMA_KEY environment variable), developerApiUrl (where that copy is read from) and log (a function for lines
 * of text; by default the terminal). Answers { benchUrl, gameSiteUrl, roomsUrl, networkUrl, runnerStartCount,
 * close() }: close() saves every room first and finishes once everything has stopped.
 */
export async function startLocalPlay(givenOptions) {
  const { gameFolder, port: givenPortNumber, isPortGiven, isOnNetwork, isPostQuantum, gameSlug: givenSlug, benchFolder: givenBenchFolder, zaismaKey, developerApiUrl, log: printLine } = checkedOptions(givenOptions);
  // Everything the bench says goes to the terminal, and the last of it to the dev page's Log and GET /bench/api/log, each line
  // numbered from 1 as it's said, so a reader carries on from where it left off (new_lines_cursor) however many came since.
  const logLines = [];
  let loggedLineCount = 0;
  const log = (line) => {
    logLines.push(line);
    loggedLineCount++;
    if (logLines.length > KEPT_LOG_LINE_COUNT) logLines.shift();
    printLine(line);
  };
  if (!existsSync(gameFolder) || !statSync(gameFolder).isDirectory()) throw new GameServerError("bad_option", "gameFolder", `${gameFolder} isn't a folder.`, "Give the folder of your game, the one with index.html at the top.");
  const gameSlug = givenSlug ?? (basename(gameFolder).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "my-game");
  // The game page's title: the one the game's own page has, else its slug.
  let gameTitle = gameSlug;
  try {
    gameTitle = /<title[^>]*>([^<]{1,80})<\/title>/i.exec(readFileSync(join(gameFolder, "index.html"), "utf8"))?.[1].trim() || gameSlug;
  } catch {
    // No index.html yet: the game's site says it's missing.
  }
  const host = isOnNetwork ? undefined : "127.0.0.1";
  // Four ports nothing else holds, on 127.0.0.1 or ::1, before anything listens: a program already on one would get the game's
  // frame or its rooms, and the bench would show "not found" (two benches on one computer did, Dec 9, 2026).
  const firstPortNumber = await choosePorts({ firstPortNumber: givenPortNumber, isPortGiven, host, log });
  const ports = { bench: firstPortNumber, game: firstPortNumber + 1, rooms: firstPortNumber + 2, runner: firstPortNumber + 3 };
  const localFolder = givenBenchFolder ?? benchFolderOf(gameFolder);
  // What an older bench kept in the game's folder moves out once, keys, players and saves with it: copied beside its
  // new place and renamed into it, so a copy cut short is never taken for the whole.
  const oldFolder = join(gameFolder, LOCAL_FOLDER);
  if (existsSync(oldFolder) && !existsSync(localFolder)) {
    const copyFolder = `${localFolder}.moving`;
    rmSync(copyFolder, { recursive: true, force: true });
    cpSync(oldFolder, copyFolder, { recursive: true });
    renameSync(copyFolder, localFolder);
    rmSync(oldFolder, { recursive: true, force: true });
    log(`Moved what the bench keeps out of the game's folder, to ${localFolder}.`);
  }
  mkdirSync(join(localFolder, "saves"), { recursive: true });
  // The live look (local-play-live.js): a saved file reaches the running game. A page knows a file by its address on the game's site.
  const live = createLiveLook({
    log,
    picturesFolder: join(localFolder, "live"),
    pathOf(fileUrl) {
      if (!URL.canParse(fileUrl)) return null;
      const urlPath = decodeURIComponent(new URL(fileUrl).pathname).replace(/^\/+/, "");
      return urlPath.startsWith(`${gameSlug}/`) ? urlPath.slice(gameSlug.length + 1) : urlPath;
    },
  });

  // --- The keys: one pair for passes, one for receipts, made on the first run ---
  const keysFile = join(localFolder, "keys.json");
  let keyTexts = existsSync(keysFile) ? JSON.parse(readFileSync(keysFile, "utf8")) : null;
  if (!keyTexts?.pass || !keyTexts?.receipt || (isPostQuantum && (!keyTexts.postQuantumPass || !keyTexts.postQuantumReceipt))) {
    keyTexts = { ...keyTexts, pass: keyTexts?.pass ?? (await generateSigningKey()), receipt: keyTexts?.receipt ?? (await generateSigningKey()), ...(isPostQuantum ? { postQuantumPass: await generateSigningKey("ML-DSA-65"), postQuantumReceipt: await generateSigningKey("ML-DSA-65") } : {}) };
    writeFileSync(keysFile, JSON.stringify(keyTexts, null, 2));
  }
  const passSigning = await loadSigningKey(isPostQuantum ? keyTexts.postQuantumPass : keyTexts.pass);
  const receiptSigning = await loadSigningKey(isPostQuantum ? keyTexts.postQuantumReceipt : keyTexts.receipt);

  // --- The bench's state: who each tab is, friends, blocks, items. It survives a restart ---
  const stateFile = join(localFolder, "bench.json");
  const state = existsSync(stateFile) ? { ...defaultState(), ...JSON.parse(readFileSync(stateFile, "utf8")) } : defaultState();
  const saveState = () => writeFileSync(stateFile, JSON.stringify(state, null, 2));
  // Players made before they had an age and a social mode: grown-ups, playing as their chat setting said.
  for (const account of state.accounts) {
    if (!account.ageBand) account.ageBand = "18+";
    if (!account.socialMode) account.socialMode = account.whoCanChat === "nobody" ? "solo_focused" : account.whoCanChat === "friends" ? "friends_focused" : "open_and_social";
    delete account.whoCanChat;
  }
  if (!existsSync(stateFile)) saveState();
  // The game's items are the ones it has on Zaisma, brought in at every start with --game and a key: an item the bench made up would
  // be one the game's code has never heard of. Offline, the bench keeps the ones it brought in last.
  // The game's microphone, as Zaisma holds it (microphone_enabled): brought in at every start with --game and a key, off otherwise,
  // so the player's page asks for it only when the game has it on. PATCH /bench/api/game sets it for a run.
  let microphoneEnabled = false;
  if (givenSlug && zaismaKey) {
    try {
      const response = await fetch(`${developerApiUrl}/games/${givenSlug}`, { headers: { authorization: `Bearer ${zaismaKey}` } });
      if (response.ok) microphoneEnabled = (await response.json())?.game?.microphone_enabled === true;
      else log(`Couldn't bring in ${givenSlug}'s settings from Zaisma (${response.status}): the game's microphone stays off here.`);
    } catch {
      log(`Couldn't reach Zaisma for ${givenSlug}'s settings: the game's microphone stays off here.`);
    }
    try {
      const response = await fetch(`${developerApiUrl}/games/${givenSlug}/items`, { headers: { authorization: `Bearer ${zaismaKey}` } });
      if (response.ok) {
        const answered = await response.json();
        state.items = Object.values(answered.items ?? {}).map((listedItem) => ({ itemName: listedItem.item_name, title: listedItem.title, description: listedItem.description ?? "", itemKind: listedItem.item_kind, itemCategory: listedItem.item_category, priceMinorUnits: listedItem.price_minor_units ?? null, currencyCode: listedItem.currency_code ?? null }));
        const itemNames = new Set(state.items.map((listedItem) => listedItem.itemName));
        for (const [accountId, owned] of Object.entries(state.ownedItems)) state.ownedItems[accountId] = owned.filter((itemName) => itemNames.has(itemName));
        if (answered.purchase_delivery) state.purchaseDelivery = answered.purchase_delivery;
        state.isItemsCopied = true;
        state.itemsCopiedAt = isoOf(now());
        saveState();
        log(`Brought in ${state.items.length} item${state.items.length === 1 ? "" : "s"} from ${givenSlug} on Zaisma.`);
      } else log(`Couldn't bring in ${givenSlug}'s items from Zaisma (${response.status}): ${state.items.length ? "the bench keeps the ones it brought in last" : "the game has none here"}. Check ZAISMA_KEY reaches the game.`);
    } catch {
      log(`Couldn't reach Zaisma for ${givenSlug}'s items: ${state.items.length ? "the bench keeps the ones it brought in last" : "the game has none here"}.`);
    }
  }
  const glass = await loadGlass(localFolder);
  // A mode a player's band no longer has (13–15's solo-focused, since chat left the presets): their band's own start.
  for (const account of state.accounts) if (!glass.isSocialModeAllowed(account.ageBand, account.socialMode)) account.socialMode = glass.startingSocialMode(account.ageBand);
  const accountOf = (id) => state.accounts.find((account) => account.id === id) ?? null;
  const accountOfPlayer = (playerId) => state.accounts.find((account) => account.playerId === playerId) ?? null;
  const asOf = (playerNumber) => state.tabs[playerNumber] ?? "guest";
  const isPair = (pair, first, second) => (pair[0] === first && pair[1] === second) || (pair[0] === second && pair[1] === first);

  // --- Origins: the browser reaches them by whatever address it was given (localhost, or the computer's address on the network) ---
  const localhostOrigin = (portNumber) => `http://localhost:${portNumber}`;
  const issuerUrl = localhostOrigin(ports.rooms);
  // Over the network the bench speaks HTTPS too (a phone's browser may insist), on the same ports: each origin is the scheme the request came by.
  const schemeOf = (request) => (request.socket.encrypted || (["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(request.socket.remoteAddress) && request.headers["x-forwarded-proto"] === "https") ? "https" : "http");
  const originFor = (request, portNumber) => `${schemeOf(request)}://${hostnameOf(request)}:${portNumber}`;
  const hostnameOf = (request) => /^(\[[^\]]+\]|[^:]+)/.exec(request.headers.host ?? "localhost")?.[1] ?? "localhost";
  const isGameOrigin = (origin) => typeof origin === "string" && URL.canParse(origin) && new URL(origin).port === String(ports.game) && ["http:", "https:"].includes(new URL(origin).protocol);
  const addresses = isOnNetwork ? networkAddresses() : [];
  const networkOrigin = addresses.length ? `https://${addresses[0]}:${ports.bench}` : null;
  // A phone joins the bench's screen through zaisma.com's own phone link: the phone opens zaisma.com (https, which an iPhone's motion
  // sensors need) and joins by the code the screen shows, from anywhere, with nothing to set up. The bench passes its screen's few calls
  // (a new link, the relay's servers) and the link's socket on to Zaisma; the two devices then talk to each other directly, over the same
  // Wi-Fi or through Zaisma's relay. No game file leaves this computer: only what the phone says to the screen travels.
  const zaismaOrigin = new URL(developerApiUrl).origin;

  // The bench's own certificate, made on this computer for its names and addresses and kept until they change or it nears its end.
  let certificate = null;
  if (isOnNetwork) {
    const certificateFile = join(localFolder, "certificate.json");
    const names = [...new Set(["localhost", "127.0.0.1", "::1", computerName(), `${computerName().split(".")[0]}.local`, ...addresses])].filter((each) => /^[A-Za-z0-9.:-]+$/.test(each));
    const kept = existsSync(certificateFile) ? JSON.parse(readFileSync(certificateFile, "utf8")) : null;
    certificate = kept && isCertificateGood(kept, names) ? kept : makeCertificate(names);
    if (certificate !== kept) writeFileSync(certificateFile, JSON.stringify(certificate, null, 2));
  }

  // --- Passes and receipts ---
  const roomKeys = new Map(); // key -> { playerNumber, as }
  // Which open player each pass was given to, so the relay knows whose connection a room's WebSocket is (an account open in two tabs is two).
  const passPlayerNumbers = new Map(); // pass -> player number
  const guestOf = (playerNumber) => {
    // Kept with the bench, as the tab keeps its guest's pass: a restart, or the tab coming back, is the same guest.
    if (!state.guests[playerNumber]) {
      state.guests[playerNumber] = { id: `player_${randomText(10)}`, name: guestName() };
      saveState();
    }
    return state.guests[playerNumber];
  };
  const tagsOf = (accountIds) => accountIds.map((id) => accountOf(id)?.playerTagId).filter(Boolean);
  const friendIdsOf = (accountId) => state.friends.filter((pair) => pair.includes(accountId)).map((pair) => pair.find((id) => id !== accountId));
  const blockIdsOf = (accountId) => [...new Set(state.blocks.filter((block) => block.blocker === accountId || block.blocked === accountId).map((block) => (block.blocker === accountId ? block.blocked : block.blocker)))];
  const ownedNamesOf = (accountId) => state.ownedItems[accountId] ?? [];

  async function passFor(as, playerNumber) {
    const nowSec = Math.floor(now() / 1000);
    const account = as === "guest" ? null : accountOf(as);
    const player = account ? { id: account.playerId, name: account.username, kind: "account" } : { ...guestOf(playerNumber), kind: "guest" };
    // How their chat reaches, by Zaisma's own rules for their age, and an opaque chat group for their band, never the age.
    // who_can_chat is v1's stricter stand-in, for servers that don't read who_reads_my_chat. The bench seals no network:
    // its own chat check lets every message through.
    const chat = account ? glass.chatOf(account.ageBand) : null;
    const claims = account
      ? {
          sub: account.playerId, aud: gameSlug, iss: issuerUrl, pass_version_number: PASS_VERSION_NUMBER, kind: "account",
          who_can_chat: chat.whoReadsMyChat === "friends" ? "friends" : "anyone", who_reads_my_chat: chat.whoReadsMyChat, chat_reading_enabled: true, who_hears_my_voice: chat.whoReadsMyChat, voice_hearing_enabled: true,
          chat_group_id: `chat_group_${createHash("sha256").update(`local:${gameSlug}:${chat.bandGroup}`).digest("hex").slice(0, 24)}`,
          player_tag_id: account.playerTagId, friend_player_tag_ids: tagsOf(friendIdsOf(account.id)), block_player_tag_ids: tagsOf(blockIdsOf(account.id)),
          owned_item_names: ownedNamesOf(account.id), iat: nowSec, exp: nowSec + PASS_DURATION_SEC,
        }
      : { sub: player.id, name: player.name, aud: gameSlug, iss: issuerUrl, pass_version_number: PASS_VERSION_NUMBER, kind: "guest", owned_item_names: [], iat: nowSec, exp: nowSec + PASS_DURATION_SEC };
    const pass = await signPass(passSigning, claims);
    passPlayerNumbers.set(pass, playerNumber);
    // A player the bench's API opened is a script's: "Still there?" stays off for them unless their game turns it on.
    if (scriptedPlayerNumbers.has(playerNumber) && entry()) void askRunner({ askKind: "idle_check_off", playerId: player.id });
    return { pass, player, expiresAt: isoOf((nowSec + PASS_DURATION_SEC) * 1000) };
  }

  async function purchaseFor(purchase) {
    const receipt = await signToken(receiptSigning, RECEIPT_TOKEN_TYPE, {
      sub: purchase.playerId, aud: gameSlug, iss: `${issuerUrl}/receipts`, jti: purchase.id, receipt_version_number: RECEIPT_VERSION_NUMBER, purchase_id: purchase.id, purchased_at: purchase.purchasedAt,
      purchase_status: purchase.refundedAt ? "refunded" : "completed", item_name: purchase.itemName, item_kind: purchase.itemKind, item_count: purchase.itemCount, purchase_source: "grant", paid_minor_units: null, currency_code: null,
      game_account_id: purchase.gameAccountId, iat: Math.floor(now() / 1000),
    });
    return {
      id: purchase.id, itemName: purchase.itemName, itemKind: purchase.itemKind, itemCount: purchase.itemCount, purchaseSource: "grant", purchaseStatus: purchase.refundedAt ? "refunded" : "completed", gameAccountId: purchase.gameAccountId,
      paidMinorUnits: null, currencyCode: null, purchasedAt: purchase.purchasedAt, refundedAt: purchase.refundedAt ?? null, receipt,
    };
  }
  async function claimsOf(pass) {
    try {
      return await verifyPass(typeof pass === "string" ? pass : "", [passSigning.publicKey], { gameSlug, issuerUrl });
    } catch {
      return null;
    }
  }

  // --- Players: every tab or phone that opens the bench is a new player, numbered as it arrives, a guest until it signs in ---
  // A player's page is /p/<number>/g/<slug>, so the requests its page makes say whose they are: same-origin requests carry the page as their
  // referrer. The readable sign-in cookie the page's scripts look for is set for that path alone, so each player's page reads its own.
  // The dev page asks for the state about once a second, which says the player is still here, and says when it closes. One not heard from
  // for 70 seconds is gone too: a browser slows a background tab's timers to once a minute. (Polling, not a held-open stream per tab: a
  // browser holds at most six connections to one address.)
  const PLAYER_OPEN_MS = 70_000;
  const PLAYER_PATH = /^\/p\/([1-9][0-9]{0,3})(?=\/|$)/;
  const heardAtMs = new Map(); // player number -> when its dev page last asked
  const clipRequests = new Map(); // player number -> the AI's recording it waits for: { requestId, durationSec, settle }
  const inspectRequests = new Map(); // player number -> the test hook's read of that player's game it waits for: { requestId, settle }
  // Each open player's conditions (a slow or lossy connection, a slow device) and drop, set through the bench's API (local-play-conditions.js).
  const conditionsByPlayer = new Map(); // player number -> conditions
  const dropEndsAtMsByPlayer = new Map(); // player number -> when their drop ends
  const linksByPlayer = new Map(); // player number -> Set of their room connections' links, both ways
  const conditionsOf = (playerNumber) => conditionsByPlayer.get(playerNumber) ?? noConditions();
  /** A player's conditions, in words for the log. */
  const describeConditions = (conditions) => {
    const parts = [];
    if (conditions.addedPingDurationMs) parts.push(`${conditions.addedPingDurationMs} ms more ping`);
    if (conditions.jitterDurationMs) parts.push(`up to ${conditions.jitterDurationMs} ms of jitter`);
    if (conditions.maximumBytesPerSec !== null) parts.push(`at most ${Math.round(conditions.maximumBytesPerSec / 1000)} KB a second`);
    if (conditions.packetLossPct) parts.push(`${conditions.packetLossPct}% of packets lost`);
    if (conditions.deviceSpeedPct !== 100) parts.push(`a device at ${conditions.deviceSpeedPct}% of this computer's speed`);
    return parts.length ? parts.join(", ") : "the bench's own connection and this computer's speed";
  };
  /**
   * Whether a request comes from the bench's own page on this computer: its Origin is the bench's (a game's page, or another site, has its
   * own), and it comes from this computer, so a device on the same Wi-Fi (on-network) can't write recordings or send one with the key.
   */
  const isBenchPage = (request) => request.headers.origin === originFor(request, ports.bench) && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(request.socket.remoteAddress ?? "");
  /** A recorded clip's body: JSON up to the clip's most in base64, with room. */
  const readClipBody = async (request) => {
    const chunks = [];
    let sizeBytes = 0;
    for await (const chunk of request) {
      sizeBytes += chunk.length;
      if (sizeBytes > CLIP_LIMITS.maximumBodySizeBytes) return {};
      chunks.push(chunk);
    }
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      return body && typeof body === "object" && !Array.isArray(body) ? body : {};
    } catch {
      return {};
    }
  };
  /** Keeps a recording in the bench's folder once it passes Zaisma's checks for a clip; an error answer otherwise, with its fix. */
  const keepClip = async (given) => {
    const fixFor = {
      no_canvas: "This game draws no canvas to record: record any MP4 of it (a screen recorder) and send it with zaisma clip <file.mp4> --game <slug>.",
      recording_unsupported: "This browser has no H.264 encoder: open the bench in Chrome, Edge or Safari, or record any MP4 and send it with zaisma clip.",
      canvas_not_readable: "Serve the pictures the game draws from its own folder (or with CORS), or record any MP4 and send it with zaisma clip.",
      already_recording: "Wait for the recording to finish.",
      game_not_playing: "Press Play on the bench's game page first: the game loads when Play is pressed.",
      recording_failed: "Try again with the game playing in front; or record any MP4 and send it with zaisma clip.",
    };
    if (typeof given.error_code === "string") {
      const code = Object.hasOwn(fixFor, given.error_code) ? given.error_code : "recording_failed";
      return { error: { code, message: typeof given.message === "string" ? given.message.slice(0, 300) : "The recording failed.", fix: fixFor[code] } };
    }
    const clipBytes = typeof given.clip_base64 === "string" ? Buffer.from(given.clip_base64, "base64") : Buffer.alloc(0);
    const stillBytes = typeof given.still_base64 === "string" ? Buffer.from(given.still_base64, "base64") : Buffer.alloc(0);
    const checked = checkClip(new Uint8Array(clipBytes));
    if ("problem" in checked) return { error: checked.problem };
    if (stillBytes.length < 3 || stillBytes[0] !== 0xff || stillBytes[1] !== 0xd8 || stillBytes.length > CLIP_LIMITS.maximumStillSizeBytes) return { error: { code: "bad_clip_still", message: "The recording's still isn't a JPEG.", fix: "Record the clip again." } };
    const name = `clip-${new Date(now()).toISOString().replace(/[:.]/g, "-")}`;
    mkdirSync(join(localFolder, "clips"), { recursive: true });
    writeFileSync(join(localFolder, "clips", `${name}.mp4`), clipBytes);
    writeFileSync(join(localFolder, "clips", `${name}.jpg`), stillBytes);
    const clipFile = join(localFolder, "clips", `${name}.mp4`), stillFile = join(localFolder, "clips", `${name}.jpg`);
    log(`Recorded a ${(checked.facts.durationMs / 1000).toFixed(1)} s clip: ${clipFile}. Send it with: npx @zaisma/cli clip ${clipFile} --game ${gameSlug ?? "<slug>"}`);
    return {
      clip_file: clipFile,
      still_file: stillFile,
      clip_url: `${localhostOrigin(ports.bench)}/bench/clip-files/${name}.mp4`,
      width_px: checked.facts.widthPx,
      height_px: checked.facts.heightPx,
      duration_ms: checked.facts.durationMs,
      size_bytes: clipBytes.length,
      can_send: Boolean(zaismaKey && gameSlug),
      send_command: `npx @zaisma/cli clip ${clipFile} --game ${gameSlug ?? "<slug>"}`,
    };
  };
  const lastRoomCodes = new Map(); // player number -> the room it was last seen in, to go back to after a sign-in that left the page
  let reloadNumber = 0;
  /** Tell every dev page to reload its game, at its next ask. */
  const tell = (event) => {
    if (event === "reload") reloadNumber++;
  };
  /** The players who play blind (local-play-blind.js), by number, kept through a reload; and the change each one's tab is waited on for. */
  const blindPlayerNumbers = new Set();
  const blindChanges = new Map();
  const alive = { has: (playerNumber) => now() - (heardAtMs.get(playerNumber) ?? 0) < PLAYER_OPEN_MS };
  const openPlayerNumbers = () => [...heardAtMs.keys()].filter((playerNumber) => alive.has(playerNumber)).sort((first, second) => first - second);
  const nextPlayerNumber = () => {
    let playerNumber = 1;
    while (alive.has(playerNumber)) playerNumber++;
    return playerNumber;
  };
  /**
   * A tab's player. A tab keeps its number (the dev page keeps it in sessionStorage, as the game keeps its pass there), so coming back is the
   * same player. A new tab takes the first number nobody holds, at once, so two tabs opened together are two players, and starts as a new guest.
   */
  const claimPlayer = (keptNumber) => {
    if (Number.isInteger(keptNumber) && keptNumber > 0 && keptNumber <= 9999) {
      heardAtMs.set(keptNumber, now());
      return keptNumber;
    }
    const playerNumber = nextPlayerNumber();
    blindPlayerNumbers.delete(playerNumber);
    heardAtMs.set(playerNumber, now());
    state.tabs[playerNumber] = "guest";
    delete state.guests[playerNumber];
    saveState();
    return playerNumber;
  };
  const roomsTracked = new Map(); // code -> { sockets: Set<{ isSpectator, playerId }>, isListed, name, labels, maximumPlayerCount, isOpen }
  const ownRooms = new Map(); // player id -> { roomCode, friendJoinsEnabled }
  const saidOnce = new Set();
  const logOnce = (line) => {
    if (saidOnce.has(line)) return;
    saidOnce.add(line);
    log(line);
  };

  /** The player a request is from: its own path (/p/<number>/...), or the page it was made on, theirs or their dev page (/?player=). 0 for none. */
  const playerNumberOf = (request, url) => {
    const own = PLAYER_PATH.exec(url.pathname);
    if (own) return Number(own[1]);
    const referrer = request.headers.referer;
    if (!referrer || !URL.canParse(referrer)) return 0;
    const from = new URL(referrer);
    const page = PLAYER_PATH.exec(from.pathname);
    if (page) return Number(page[1]);
    const devNumber = from.pathname === "/" ? Number(from.searchParams.get("player")) : 0;
    return Number.isInteger(devNumber) && devNumber > 0 && devNumber <= 9999 ? devNumber : 0;
  };
  const playingAccount = (playerNumber) => (asOf(playerNumber) === "guest" ? null : accountOf(asOf(playerNumber)));
  const playerIdOf = (playerNumber) => playingAccount(playerNumber)?.playerId ?? state.guests[playerNumber]?.id ?? null;
  const roomOfPlayerId = (playerId) => (playerId ? ([...roomsTracked].find(([, room]) => [...room.sockets].some((each) => each.playerId === playerId && !each.isSpectator))?.[0] ?? null) : null);

  /** A friend's account's friends playing the game now, as on Zaisma: a player open as them, or a room they're in. */
  function friendsPlaying(accountId) {
    const playingIds = new Set(openPlayerNumbers().map((playerNumber) => asOf(playerNumber)));
    return friendIdsOf(accountId).map((id) => accountOf(id)).filter(Boolean).flatMap((friend) => {
      const code = roomOfPlayerId(friend.playerId);
      const ownRoom = ownRooms.get(friend.playerId) ?? null;
      if (!code && !ownRoom && !playingIds.has(friend.id)) return [];
      return [{ playerId: friend.playerId, username: friend.username, roomCode: code ?? (ownRoom?.friendJoinsEnabled ? ownRoom.roomCode : null), ownRoom }];
    });
  }

  /** A room key for the player, as Zaisma hands one to the page as Play is pressed: the stand-in rooms swaps it for the player's pass. */
  function roomKeyFor(playerNumber) {
    const as = asOf(playerNumber);
    const key = `local_key_${randomText(24)}`;
    roomKeys.set(key, { playerNumber, as });
    return { key, playerKind: as === "guest" ? "guest" : "account" };
  }

  // The bench's players, made on this computer with Zaisma's own age bands and social modes: no passwords, kept in bench.json.
  const EXAMPLE_NAMES = ["Anna", "Ben", "Carla", "David", "Emma", "Felix", "Grace", "Henry", "Iris", "Jonas", "Lena", "Max"];
  const suggestedName = () => EXAMPLE_NAMES.find((name) => !state.accounts.some((account) => account.username === name)) ?? `Player ${state.accounts.length + 1}`;
  const AGE_BANDS = ["13-15", "16-17", "18+"];
  const isUsername = (name) => /^[\p{L}\p{N} _-]{1,20}$/u.test(name);
  const accountByName = (username) => state.accounts.find((account) => account.username.toLowerCase() === username.toLowerCase()) ?? null;
  function makeAccount(username, ageBand = "18+", socialMode = glass.startingSocialMode(ageBand)) {
    const base = username.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "player";
    let id = base;
    for (let suffixNumber = 2; accountOf(id); suffixNumber++) id = `${base}-${suffixNumber}`;
    const account = { id, username, playerId: `player_${randomText(10)}`, playerTagId: `player_tag_${randomText(12)}`, ageBand, socialMode };
    state.accounts.push(account);
    return account;
  }
  /** Why a profile can't be, or null: a name that's a name and not another player's, a band, and a social mode the band can choose. */
  function profileRefusal(username, ageBand, socialMode, exceptId = null) {
    if (!isUsername(username)) return "A name is 1 to 20 letters, digits, spaces, hyphens or underscores.";
    if (state.accounts.some((account) => account.id !== exceptId && account.username.toLowerCase() === username.toLowerCase())) return `There's a player named ${username} already.`;
    if (!AGE_BANDS.includes(ageBand)) return "Pick an age.";
    if (!glass.isSocialModeAllowed(ageBand, socialMode)) return ageBand === "13-15" ? "13–15 can be solo-focused or friends-focused, as on Zaisma." : "Pick how they play.";
    return null;
  }
  /** A tab's name: the account it plays as, or the name the game gives its guest. */
  const tabNameOf = (playerNumber) => playingAccount(playerNumber)?.username ?? guestOf(playerNumber).name;
  /** The bench's players, by name: the order every list of them keeps, whoever played last. */
  const playersByName = () => [...state.accounts].sort((first, second) => first.username.localeCompare(second.username, "en", { sensitivity: "base" }));
  /** Signs a player (tab) in as an account. */
  function signInAs(playerNumber, account) {
    const before = tabNameOf(playerNumber);
    const isAlready = asOf(playerNumber) === account.id;
    state.tabs[playerNumber] = account.id;
    saveState();
    if (isAlready) return;
    log(`${before} signed in as ${account.username}.`);
    // As on Zaisma, the account can be open twice (a phone and a laptop): in a room, the newest connection takes over from the other.
    const tabCount = openPlayerNumbers().filter((openNumber) => asOf(openNumber) === account.id).length + (openPlayerNumbers().includes(playerNumber) ? 0 : 1);
    if (tabCount > 1) log(`${account.username} is open in ${tabCount} tabs now, as on two devices: in a room, the newest connection takes over and the other hears "Joined from somewhere else".`);
  }

  /** A purchase for an account: bought through the buy sheet with the test card, or granted from the player's details. */
  async function addPurchase(account, listedItem, itemCount, gameAccountId, source, purchaseId = `purchase_${randomText(12)}`) {
    const deliveredItemCount = listedItem.itemKind === "consumable" ? itemCount : 1;
    const purchase = { id: purchaseId, playerId: account.playerId, accountId: account.id, itemName: listedItem.itemName, itemKind: listedItem.itemKind, itemCount: deliveredItemCount, gameAccountId: gameAccountId ?? null, purchasedAt: isoOf(now()), isHandled: false, source, refundedAt: null };
    state.purchases.push(purchase);
    if (listedItem.itemKind === "permanent") state.ownedItems[account.id] = [...new Set([...ownedNamesOf(account.id), listedItem.itemName])];
    saveState();
    return purchase;
  }
  async function buy(playerNumber, itemName, itemCount, gameAccountId, purchaseId = `purchase_${randomText(12)}`) {
    const listedItem = state.items.find((each) => each.itemName === itemName);
    if (!listedItem) return { error: { code: "no_item", message: `The game has no item named ${itemName} on Zaisma.`, fix: "Set it on Zaisma (zaisma items set), then start the bench again." } };
    const account = playingAccount(playerNumber);
    if (!account) return { error: { code: "account_needed", message: "Buying is for players signed in, and this player is a guest.", fix: "Sign in from the buy sheet." } };
    return { purchase: await purchaseFor(await addPurchase(account, listedItem, itemCount, gameAccountId, "bought", purchaseId)) };
  }

  /** What the dev page and its sheets show for a player. */
  function devViewFor(playerNumber) {
    const account = playingAccount(playerNumber);
    return {
      gameSlug, playerNumber, isBlind: blindPlayerNumbers.has(playerNumber), accountName: account?.username ?? null, tabName: tabNameOf(playerNumber), roomCode: roomOfPlayerId(playerIdOf(playerNumber)),
      players: playersByName().map((each) => ({ playerId: each.playerId, name: each.username, isThisTab: each.id === account?.id, isInAnotherTab: openPlayerNumbers().some((openNumber) => openNumber !== playerNumber && asOf(openNumber) === each.id) })),
      networkUrl: networkOrigin, logLines: logLines.slice(-LOG_LIMITS.defaultLineCount),
    };
  }

  const matches = (searchText, ...texts) => !searchText || texts.some((text) => text.toLowerCase().includes(searchText.toLowerCase()));
  const titleOf = (itemName) => state.items.find((listedItem) => listedItem.itemName === itemName)?.title ?? itemName;
  const openNumbersOf = (account) => openPlayerNumbers().filter((each) => asOf(each) === account.id);
  const blockedIdsOf = (account) => state.blocks.filter((block) => block.blocker === account.id).map((block) => block.blocked);
  const blockerIdsOf = (account) => state.blocks.filter((block) => block.blocked === account.id).map((block) => block.blocker);
  const playerIdsOf = (accountIds) => accountIds.map((id) => accountOf(id)?.playerId).filter(Boolean);

  // --- The bench's API: everything the Players panel and the dev bar do, as JSON, for the developer's AI as much as for the panel ---
  // Players are named by their player_id, the ID games see. Answers and errors are shaped as Zaisma's developer API's.
  const apiPlayer = (account) => ({
    player_id: account.playerId, name: account.username, age_band: account.ageBand, social_mode: account.socialMode, who_reads_my_chat: glass.chatOf(account.ageBand).whoReadsMyChat,
    open_player_numbers: openNumbersOf(account), friend_player_ids: playerIdsOf(friendIdsOf(account.id)), block_player_ids: playerIdsOf(blockedIdsOf(account)),
    blocked_by_player_ids: playerIdsOf(blockerIdsOf(account)), owned_item_names: ownedNamesOf(account.id),
  });
  const apiPurchase = (purchase) => ({
    purchase_id: purchase.id, player_id: purchase.playerId, item_name: purchase.itemName, item_count: purchase.itemCount, purchase_source: purchase.source === "bought" ? "test_card" : "grant",
    purchased_at: purchase.purchasedAt, is_handled: purchase.isHandled, refunded_at: purchase.refundedAt ?? null,
  });
  const apiOpenPlayer = (playerNumber) => {
    const dropEndsAtMs = dropEndsAtMsByPlayer.get(playerNumber) ?? 0;
    return {
      player_number: playerNumber, player_id: playingAccount(playerNumber)?.playerId ?? null, kind: playingAccount(playerNumber) ? "account" : "guest", room_code: roomOfPlayerId(playerIdOf(playerNumber)), url: `${localhostOrigin(ports.bench)}/?player=${playerNumber}`, is_blind: blindPlayerNumbers.has(playerNumber),
      conditions: apiConditions(conditionsOf(playerNumber)), drop_ends_at: dropEndsAtMs > now() ? isoOf(dropEndsAtMs) : null,
    };
  };
  /** How the game server's calls went (local-play-runner.js), as the bench's API answers them: per room by code, outside_rooms, and its copy; null without a running game server. */
  const apiNumbers = (numbers) => ({
    call_count: numbers.callCount, cpu_duration_ms: Math.round(numbers.cpuDurationMs * 10) / 10, slowest_call_cpu_duration_ms: Math.round(numbers.slowestCallCpuDurationMs * 10) / 10,
    slowest_call_handler_name: numbers.slowestCallHandlerName, over_cpu_call_count: numbers.overCpuCallCount, stopped_count: numbers.stoppedCount,
  });
  const noNumbers = { callCount: 0, cpuDurationMs: 0, slowestCallCpuDurationMs: 0, slowestCallHandlerName: null, overCpuCallCount: 0, stoppedCount: 0 };

  /** Joins asked through the API, by player number, until the tab picks them up; and the players the API opened, for scripts. */
  const movesByPlayer = new Map();
  const scriptedPlayerNumbers = new Set();

  async function answerApi(request, response, url) {
    const reply = (status, body, headers = {}) => {
      response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });
      response.end(JSON.stringify(body));
    };
    const fail = (status, code, message, fix) => reply(status, { error: { code, message, fix } });
    const path = url.pathname.replace(/\/+$/, "");
    const method = request.method;
    const body = method === "GET" || method === "DELETE" ? {} : await readJson(request);
    const noPlayer = () => fail(404, "no_player", "The bench has no player with that player_id.", "GET /bench/api/players lists them.");
    if (path === "/bench/api" && method === "GET") {
      const runnerAnswer = entry() ? await askRunner({ askKind: "numbers" }, NUMBERS_TIMEOUT_MS) : null;
      const numbers = runnerAnswer?.numbers ?? null;
      const roomReliability = runnerAnswer?.roomReliability ?? null;
      const places = numbers?.places ?? {};
      const roomCodes = [...new Set([...roomsTracked.keys(), ...Object.keys(places).filter((key) => /^[A-Z0-9]{6}$/.test(key))])];
      const copyTotals = Object.values(numbers?.copyNumbers ?? {}).reduce((total, each) => ({ ...total, callCount: total.callCount + each.callCount, cpuDurationMs: total.cpuDurationMs + each.cpuDurationMs, overCpuCallCount: total.overCpuCallCount + each.overCpuCallCount, stoppedCount: total.stoppedCount + each.stoppedCount }), noNumbers);
      return reply(200, {
        game_slug: gameSlug, bench_url: localhostOrigin(ports.bench), network_url: networkOrigin, game_site_url: localhostOrigin(ports.game), rooms_url: issuerUrl,
        players: playersByName().map(apiPlayer), open_players: openPlayerNumbers().map(apiOpenPlayer),
        rooms: roomCodes.map((code) => ({ room_code: code, player_count: [...(roomsTracked.get(code)?.sockets ?? [])].filter((each) => !each.isSpectator).length, ...apiNumbers(places[code] ?? noNumbers) })),
        game_server_copy: numbers
          ? {
              copy_number: numbers.copyNumber, started_at: numbers.startedAt, memory_size_bytes: numbers.memorySizeBytes, peak_memory_size_bytes: numbers.peakMemorySizeBytes, maximum_memory_size_bytes: numbers.maximumMemorySizeBytes,
              call_count: copyTotals.callCount, cpu_duration_ms: Math.round(copyTotals.cpuDurationMs * 10) / 10, over_cpu_call_count: copyTotals.overCpuCallCount, stopped_count: copyTotals.stoppedCount,
              outside_rooms: apiNumbers(places.outside_rooms ?? noNumbers),
            }
          : null,
        // What each piece and the game's own code took of the game server's CPU since it started, and the memory each holds (server-cost.js).
        game_server_parts: (runnerAnswer?.serverCost?.parts ?? []).map((part) => ({
          part_name: part.partName, cpu_duration_ms: Math.round(part.cpuDurationMs * 10) / 10, cpu_pct: Math.round((part.cpuDurationMs / (runnerAnswer.serverCost.measuredCpuDurationMs || 1)) * 1000) / 10, memory_size_bytes: part.memorySizeBytes,
        })),
        // How playing in rooms went since the game server started, counted as Zaisma counts a live game's (get_stats' room_reliability).
        room_reliability: roomReliability
          ? {
              reliability_pct: roomReliability.reliabilityPct, stay_count: roomReliability.stayCount, troubled_stay_count: roomReliability.troubledStayCount,
              failed_join_count: roomReliability.failedJoinCount, refused_join_count: roomReliability.refusedJoinCount, slow_join_count: roomReliability.slowJoinCount,
              drop_count: roomReliability.dropCount, quick_comeback_count: roomReliability.quickComebackCount, slow_comeback_count: roomReliability.slowComebackCount,
              drop_not_resumed_count: roomReliability.dropNotResumedCount,
            }
          : null,
        microphone_enabled: microphoneEnabled,
        // Whether the game runs rooms: false for a game server that only answers requests, schedules or webhooks (no setup); null while it isn't running.
        has_rooms: entry() ? (runnerAnswer ? runnerAnswer.hasRooms !== false : null) : true,
        items: state.items.map((listedItem) => ({ item_name: listedItem.itemName, title: listedItem.title, item_kind: listedItem.itemKind, price_text: listedItem.priceMinorUnits === null || !listedItem.currencyCode ? null : priceText(listedItem.currencyCode, listedItem.priceMinorUnits) })),
      });
    }
    // The game's settings on the bench, as update_game sets them on Zaisma: microphone_enabled, for this run.
    if (path === "/bench/api/game" && method === "PATCH") {
      const unknown = Object.keys(body).find((field) => field !== "microphone_enabled");
      if (unknown) return fail(400, "unknown_field", `${unknown} isn't a setting of the bench's game.`, "Give microphone_enabled.");
      if (typeof body.microphone_enabled !== "boolean") return fail(400, "bad_microphone_enabled", "microphone_enabled isn't true or false.", "Give true to let the game ask players for the microphone, or false.");
      microphoneEnabled = body.microphone_enabled;
      return reply(200, { microphone_enabled: microphoneEnabled });
    }
    // What the bench and the game server said: the newest lines, or with new_lines_cursor the ones said since it, oldest first, and only
    // those with search_text in them when it's given; new_lines_cursor in the answer is where to read on from.
    if (path === "/bench/api/log" && method === "GET") {
      const filterNames = ["new_lines_cursor", "search_text", "maximum_line_count"];
      const unknown = [...url.searchParams.keys()].find((name) => !filterNames.includes(name));
      if (unknown) return fail(400, "unknown_field", `${unknown} isn't a filter of the log.`, `GET /bench/api/log takes ${filterNames.join(", ")}.`);
      const cursor = url.searchParams.get("new_lines_cursor");
      const cursorMatch = cursor === null ? null : /^log_line_(0|[1-9][0-9]{0,15})$/.exec(cursor);
      if (cursor !== null && !cursorMatch) return fail(400, "bad_new_lines_cursor", "new_lines_cursor isn't one the log gave.", "Give the new_lines_cursor of the log's last answer, or leave it out for the newest lines.");
      const searchText = url.searchParams.get("search_text") ?? "";
      if (searchText.length > LOG_LIMITS.maximumSearchTextLength) return fail(400, "bad_search_text", `search_text is over ${LOG_LIMITS.maximumSearchTextLength} characters.`, "Give a shorter piece of the lines to find.");
      const countText = url.searchParams.get("maximum_line_count");
      const maximumLineCount = countText === null ? LOG_LIMITS.defaultLineCount : Number(countText);
      if (!Number.isInteger(maximumLineCount) || maximumLineCount < 1 || maximumLineCount > LOG_LIMITS.maximumLineCount) return fail(400, "bad_maximum_line_count", `maximum_line_count isn't a whole number from 1 to ${LOG_LIMITS.maximumLineCount}.`, `Give how many lines to answer at most, ${LOG_LIMITS.defaultLineCount} unless given.`);
      const afterNumber = cursorMatch ? Math.min(Number(cursorMatch[1]), loggedLineCount) : null;
      const firstKeptNumber = loggedLineCount - logLines.length + 1;
      const found = [];
      logLines.forEach((text, index) => {
        const lineNumber = firstKeptNumber + index;
        if ((afterNumber === null || lineNumber > afterNumber) && matches(searchText, text)) found.push({ lineNumber, text });
      });
      const answered = afterNumber === null ? found.slice(-maximumLineCount) : found.slice(0, maximumLineCount);
      const hasMoreLines = afterNumber !== null && found.length > maximumLineCount;
      return reply(200, {
        log_lines: answered.map((line) => line.text),
        new_lines_cursor: `log_line_${hasMoreLines ? answered.at(-1).lineNumber : loggedLineCount}`,
        has_more_lines: hasMoreLines,
        missed_line_count: afterNumber === null ? 0 : Math.max(0, firstKeptNumber - afterNumber - 1),
      });
    }
    // The game server starting again, as it does on Zaisma's rooms: its copy (restart_kind copy: the rooms and their players stay, what it kept in
    // its own variables is gone, and each room carries on from its state with no onRestored) or its rooms (room: each saved, back through onRestored).
    if (path === "/bench/api/restarts" && method === "POST") {
      const unknown = Object.keys(body).find((field) => field !== "restart_kind");
      if (unknown) return fail(400, "unknown_field", `${unknown} isn't part of a restart.`, "Give restart_kind alone.");
      if (!["copy", "room"].includes(body.restart_kind)) return fail(400, "bad_restart_kind", "restart_kind isn't copy or room.", "Give copy for a copy of the game server that starts again with its memory gone, or room for rooms that start again through onRestored.");
      if (!runner) return fail(503, "game_unavailable", "Your game server isn't running.", "Fix what its output says and save the file: it starts again by itself.");
      if (body.restart_kind === "room") {
        const roomCount = roomsTracked.size;
        log("Your game server is starting again, as asked: every room is saved and comes back through onRestored, and players reconnect, as when a room starts again on Zaisma.");
        await restartRunner();
        return runner ? reply(200, { restart_kind: "room", room_count: roomCount }) : fail(503, "game_unavailable", "Your game server didn't start again.", "Its output in GET /bench/api/log says why.");
      }
      if (!entry()) return fail(409, "no_game_server", "This game has no game server of its own: Zaisma's relay runs its rooms, and keeps nothing a copy could lose.", "Add zaisma-server/index.js or zaisma-server.js, or ask for restart_kind room.");
      log("Your game server's copy is starting again, as asked.");
      const answer = await askRunner({ askKind: "copy_restart" });
      if (!answer) return fail(503, "game_unavailable", "Your game server isn't running.", "Fix what its output says and save the file: it starts again by itself.");
      if (answer.errorMessage) return fail(500, "game_server_error", answer.errorMessage, "Fix what it says and save the file: the game server starts again by itself.");
      return reply(200, { restart_kind: "copy", room_count: answer.roomCount });
    }
    // A version published, as Zaisma publishes one: match_update_mode now (the default here: a notice, onVersionUpdate, the switch, players
    // reconnecting and, with is_reloading, their games reloading) or next_match (onVersionAvailable). The files stay the bench's own.
    if (path === "/bench/api/version-updates" && method === "POST") {
      const unknown = Object.keys(body).find((field) => !["match_update_mode", "is_reloading"].includes(field));
      if (unknown) return fail(400, "unknown_field", `${unknown} isn't part of a version update.`, "Give match_update_mode and is_reloading, or neither.");
      const matchUpdateMode = body.match_update_mode ?? "now";
      if (!["now", "at_once", "next_match"].includes(matchUpdateMode)) return fail(400, "bad_match_update_mode", "match_update_mode isn't now, at_once or next_match.", "Give now or at_once to switch running matches, or next_match for onVersionAvailable.");
      if (body.is_reloading !== undefined && typeof body.is_reloading !== "boolean") return fail(400, "bad_is_reloading", "is_reloading isn't true or false.", "Give true when the update changes files players' games load, so they reload.");
      if (!entry()) return fail(409, "no_game_server", "This game has no game server of its own, so its rooms have nothing to switch.", "Add zaisma-server/index.js or zaisma-server.js.");
      const answer = await askRunner({ askKind: "version_update", matchUpdateMode, isReloading: body.is_reloading === true });
      if (!answer) return fail(503, "game_unavailable", "Your game server isn't running.", "Fix what its output says and save the file: it starts again by itself.");
      if (answer.errorMessage) return fail(500, "game_server_error", answer.errorMessage, "Fix what it says and save the file: the game server starts again by itself.");
      log(`A version update (${matchUpdateMode}${body.is_reloading === true ? ", reloading" : ""}) went to ${answer.roomCount} room${answer.roomCount === 1 ? "" : "s"}, as ${answer.versionId}.`);
      return reply(201, { version_id: answer.versionId, match_update_mode: matchUpdateMode, is_reloading: body.is_reloading === true, room_count: answer.roomCount });
    }
    // A room message to one room (room_code) or every room with someone in it, as send_room_message and send_to_every_room send on Zaisma (senderKind "developer").
    if (path === "/bench/api/room-messages" && method === "POST") {
      const roomCode = body.room_code === undefined || body.room_code === null ? null : String(body.room_code).toUpperCase();
      const answer = await askRunner({ askKind: "room_message", message: body.message ?? null, roomCode });
      if (!answer) return fail(503, "game_unavailable", "Your game server isn't running.", "Fix what its output says and save the file: it starts again by itself.");
      if (answer.errorMessage) return fail(400, answer.errorMessage.includes("plain JSON") ? "bad_room_message" : "every_room_send_limit", answer.errorMessage, "Send plain JSON up to 16 KB, at most 10 sends to every room a minute.");
      return reply(200, roomCode ? { is_delivered: answer.isDelivered } : { room_count: answer.roomCount });
    }
    if (path === "/bench/api/players" && method === "GET") return reply(200, { players: playersByName().map(apiPlayer) });
    // A new player: any of a name, an age band and a social mode, each left out taking the next example name and Zaisma's defaults.
    if (path === "/bench/api/players" && method === "POST") {
      const ageBand = body.age_band ?? "18+";
      const socialMode = body.social_mode ?? (AGE_BANDS.includes(ageBand) ? glass.startingSocialMode(ageBand) : "friends_focused");
      const username = typeof body.name === "string" ? body.name.trim() : suggestedName();
      const refused = profileRefusal(username, ageBand, socialMode);
      if (refused) return fail(400, "bad_player", refused, "Give a name of 1 to 20 letters, digits, spaces, hyphens or underscores, an age_band (13-15, 16-17, 18+) and a social_mode the band can choose.");
      const account = makeAccount(username, ageBand, socialMode);
      saveState();
      log(`Made ${username}.`);
      return reply(201, { player: apiPlayer(account) });
    }
    if (path === "/bench/api/open-players" && method === "GET") return reply(200, { open_players: openPlayerNumbers().map(apiOpenPlayer) });
    // A new player (tab) for the AI or a script to open: as a guest, or signed in as one of the bench's players; in a room when it names one; blind when it says so.
    if (path === "/bench/api/open-players" && method === "POST") {
      if (body.is_blind !== undefined && typeof body.is_blind !== "boolean") return fail(400, "bad_is_blind", "is_blind isn't true or false.", "Give true for a player with nothing drawn, or leave it out.");
      const account = body.player_id ? accountOfPlayer(body.player_id) : null;
      if (body.player_id && !account) return noPlayer();
      const playerNumber = claimPlayer();
      scriptedPlayerNumbers.add(playerNumber);
      if (body.is_blind) blindPlayerNumbers.add(playerNumber);
      if (account) signInAs(playerNumber, account);
      const room = typeof body.room_code === "string" && /^[A-Z0-9]{6}$/.test(body.room_code) ? body.room_code : null;
      return reply(201, { ...apiOpenPlayer(playerNumber), url: `${localhostOrigin(ports.bench)}/?player=${playerNumber}${room ? `&room=${room}` : ""}` });
    }
    // A clip of the game as it plays now, for the developer's AI: the open tab records it (the one given, else the one last heard from).
    if (path === "/bench/api/clips" && method === "POST") {
      const open = openPlayerNumbers();
      const playerNumber = Number.isInteger(body.player_number) ? body.player_number : [...open].sort((first, second) => Number(blindPlayerNumbers.has(first)) - Number(blindPlayerNumbers.has(second)) || (heardAtMs.get(second) ?? 0) - (heardAtMs.get(first) ?? 0))[0];
      if (!playerNumber || !open.includes(playerNumber)) return fail(409, "no_open_player", "No open tab of the bench to record the game in.", "Open the bench in a browser (POST /bench/api/open-players gives a url), press Play, then ask again.");
      if (blindPlayerNumbers.has(playerNumber)) return fail(409, "player_is_blind", `Player ${playerNumber} plays blind, so there's no picture to record.`, `Show them first (PATCH /bench/api/open-players/${playerNumber} with is_blind false), or give a shown player's player_number.`);
      const durationSec = Number.isFinite(body.duration_sec) ? Math.min(CLIP_RECORDING.maximumDurationSec, Math.max(CLIP_RECORDING.minimumDurationSec, body.duration_sec)) : CLIP_RECORDING.maximumDurationSec;
      clipRequests.get(playerNumber)?.settle({ error: { code: "recording_replaced", message: "Another recording was asked for.", fix: "Ask once at a time." } });
      const answer = await new Promise((settle) => {
        const timer = setTimeout(() => settle({ error: { code: "recording_timed_out", message: "The tab didn't record a clip in time.", fix: "Keep the bench's tab in front with the game playing (a hidden tab doesn't draw), then ask again." } }), (durationSec + 60) * 1000);
        clipRequests.set(playerNumber, { requestId: `clip_request_${randomText(10)}`, durationSec, settle: (given) => { clearTimeout(timer); clipRequests.delete(playerNumber); settle(given); } });
      });
      return answer.error ? fail(400, answer.error.code, answer.error.message, answer.error.fix) : reply(201, answer);
    }
    // The live look (local-play-live.js): what the last changes did in the running game and what was last pointed at, and
    // what the running game answers when asked to look at a thing, measure itself or step back.
    if (path === "/bench/api/live" && method === "GET") return reply(200, live.state());
    if (path.startsWith("/bench/api/live/")) {
      try {
        if (path === "/bench/api/live/pictures" && method === "POST") {
          const fields = ["maker_name", "side_count", "size_px", "is_alone"];
          const unknown = Object.keys(body).find((field) => !fields.includes(field));
          if (unknown) return fail(400, "unknown_field", `${unknown} isn't part of asking for pictures.`, `Give ${fields.join(", ")}.`);
          if (typeof body.maker_name !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(body.maker_name)) return fail(400, "bad_maker_name", "maker_name isn't a maker's name.", "Give the name a maker was stated with; GET /bench/api/live/measurements lists them.");
          const sideCount = body.side_count ?? 4;
          if (!Number.isInteger(sideCount) || sideCount < 0 || sideCount > 8) return fail(400, "bad_side_count", "side_count isn't a whole number from 0 to 8.", "Give 4 for front, right, back and left; 0 for only the game's own view.");
          const sizePx = body.size_px ?? 512;
          if (!Number.isInteger(sizePx) || sizePx < 64 || sizePx > 2048) return fail(400, "bad_size_px", "size_px isn't a whole number from 64 to 2048.", "Give 512.");
          if (body.is_alone !== undefined && typeof body.is_alone !== "boolean") return fail(400, "bad_is_alone", "is_alone isn't true or false.", "Give false to keep the world around the thing in the pictures.");
          const pictures = await live.takePictures({ makerName: body.maker_name, sideCount, sizePx, isAlone: body.is_alone !== false });
          return reply(201, { maker_name: body.maker_name, pictures });
        }
        if (path === "/bench/api/live/measurements" && method === "GET") return reply(200, (await live.ask("measure")).measured);
        if (path === "/bench/api/live/steps-back" && method === "POST") {
          if (Object.keys(body).length) return fail(400, "unknown_field", `${Object.keys(body)[0]} isn't part of stepping back.`, "Send no body.");
          return reply(201, { step: (await live.ask("step_back")).step ?? null });
        }
      } catch (error) {
        if (error instanceof LiveError) return fail(error.httpStatus, error.code, error.message, error.fix);
        throw error;
      }
    }
    // The test hook reads what a game keeps (a player's storage, a room's state): asked from this computer alone, even with the bench on the network.
    const isTestHook = /^\/bench\/api\/(rooms\/[^/]+|open-players\/[^/]+\/game)$/.test(path);
    if (isTestHook && !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(request.socket.remoteAddress ?? "")) return fail(403, "not_this_computer", "The test hook answers only on the computer the bench runs on.", "Ask it from that computer, at http://localhost and the bench's port.");
    // The test hook: a room's state as its game server holds it now, and who's in it.
    const roomMatch = /^\/bench\/api\/rooms\/([A-Z0-9]{6})$/.exec(path);
    if (roomMatch && method === "GET") {
      const roomCode = roomMatch[1];
      const tracked = roomsTracked.get(roomCode);
      const answered = entry() ? await askRunner({ askKind: "room_state", roomCode }, TEST_HOOK_ANSWER_TIMEOUT_MS) : null;
      if (!tracked && !answered?.isFound) return fail(404, "no_room", `There's no room ${roomCode} on the bench now.`, "GET /bench/api lists the rooms open now.");
      const sockets = [...(tracked?.sockets ?? [])];
      return reply(200, {
        room_code: roomCode,
        player_ids: [...new Set(sockets.filter((each) => !each.isSpectator).map((each) => each.playerId))],
        spectator_count: sockets.filter((each) => each.isSpectator).length,
        players: answered?.isFound ? answered.players : null,
        is_ended: answered?.isFound ? answered.isEnded : null,
        state: answered?.isFound && answered.stateText !== null ? JSON.parse(answered.stateText) : null,
        is_state_readable: Boolean(answered?.isFound && answered.stateText !== null),
      });
    }
    const openMatch = /^\/bench\/api\/open-players\/([1-9][0-9]{0,3})(\/pass|\/conditions|\/drops|\/moves|\/game)?$/.exec(path);
    if (openMatch) {
      const playerNumber = Number(openMatch[1]);
      const refused = (error) => (error instanceof BenchInputError ? fail(400, error.code, error.message, error.fix) : Promise.reject(error));
      // The player's connection and device (local-play-conditions.js): every field left out is as with nothing set.
      if (openMatch[2] === "/conditions" && method === "PUT") {
        let conditions;
        try {
          conditions = checkedConditions(body);
        } catch (error) {
          return refused(error);
        }
        conditionsByPlayer.set(playerNumber, conditions);
        log(`${tabNameOf(playerNumber)} (player ${playerNumber}) plays with ${describeConditions(conditions)}.`);
        return reply(200, apiOpenPlayer(playerNumber));
      }
      // A while with no connection: nothing gets through either way, and new connections wait, until it ends.
      if (openMatch[2] === "/drops" && method === "POST") {
        let dropDurationSec;
        try {
          dropDurationSec = checkedDropDurationSec(body);
        } catch (error) {
          return refused(error);
        }
        const endsAtMs = now() + dropDurationSec * 1000;
        dropEndsAtMsByPlayer.set(playerNumber, endsAtMs);
        for (const link of linksByPlayer.get(playerNumber) ?? []) link.dropUntil(endsAtMs);
        log(`${tabNameOf(playerNumber)} (player ${playerNumber}) lost their connection for ${dropDurationSec} s.`);
        return reply(201, apiOpenPlayer(playerNumber));
      }
      // A Join the player picks while playing (a friend's Join, an invite), as the game page asks it on Zaisma: a game that handles moves
      // switches rooms in place; any other reloads into the room. The tab does it within a second.
      if (openMatch[2] === "/moves" && method === "POST") {
        const unknown = Object.keys(body).find((field) => field !== "room_code");
        if (unknown) return fail(400, "unknown_field", `${unknown} isn't part of a move.`, "Give room_code alone.");
        // A room's code as the game page reads one: a code it can't be (with O, 0, I or 1) would be ignored there.
        if (typeof body.room_code !== "string" || !isRoomCode(body.room_code)) return fail(400, "bad_room_code", "room_code isn't a room's 6-character code (letters and digits, no O, 0, I or 1).", "Give the code of the room to join, as GET /bench/api lists them.");
        if (!openPlayerNumbers().includes(playerNumber)) return fail(409, "no_open_player", `Player ${playerNumber} has no open tab to move.`, "Open the player's url in a browser first (GET /bench/api/open-players), then ask again.");
        movesByPlayer.set(playerNumber, body.room_code);
        log(`${tabNameOf(playerNumber)} (player ${playerNumber}) picks Join on room ${body.room_code}.`);
        return reply(202, { ...apiOpenPlayer(playerNumber), moving_to_room_code: body.room_code });
      }
      // The test hook: what this player's game holds in its own frame (its storage, IndexedDB names and console lines), read by its tab.
      if (openMatch[2] === "/game" && method === "GET") {
        if (!openPlayerNumbers().includes(playerNumber)) return fail(409, "no_open_player", `Player ${playerNumber} has no open tab.`, "Open the player's url in a browser first (POST /bench/api/open-players), then ask again.");
        inspectRequests.get(playerNumber)?.settle({ errorCode: "replaced" });
        const answer = await new Promise((settle) => {
          const timer = setTimeout(() => settle({ errorCode: "no_answer" }), TEST_HOOK_ANSWER_TIMEOUT_MS);
          inspectRequests.set(playerNumber, { requestId: `inspect_request_${randomText(10)}`, settle: (given) => { clearTimeout(timer); inspectRequests.delete(playerNumber); settle(given); } });
        });
        if (answer.errorCode === "game_not_playing") return fail(409, "game_not_playing", "The player's game isn't playing yet.", "Press Play in the player's tab (or wait for it to load), then ask again.");
        if (answer.errorCode === "replaced") return fail(409, "asked_again", "The player's game was asked again before it answered.", "Ask once at a time.");
        if (answer.errorCode) return fail(504, "no_answer", `The player's game didn't answer within ${TEST_HOOK_ANSWER_TIMEOUT_MS / 1000} seconds.`, "Keep the player's tab open, with its game loaded, then ask again.");
        return reply(200, { player_number: playerNumber, ...answer.inspection });
      }
      // A pass for the player, as the game gets one: for a script that joins the game server's rooms itself, over a WebSocket with the game site's Origin.
      if (openMatch[2] === "/pass" && method === "POST") {
        scriptedPlayerNumbers.add(playerNumber);
        const given = await passFor(asOf(playerNumber), playerNumber);
        return reply(200, { pass: given.pass, player: given.player, expires_at: given.expiresAt, game_slug: gameSlug, rooms_url: issuerUrl, game_site_url: localhostOrigin(ports.game) });
      }
      // Blind, or shown: the running game changes over without starting again. Answered once it has, a shown player's picture up.
      if (!openMatch[2] && method === "PATCH") {
        const unknown = Object.keys(body).find((field) => field !== "is_blind");
        if (unknown) return fail(400, "unknown_field", `${unknown} isn't something of an open player to change here.`, "Give is_blind alone; who they play as is a PUT, their connection and device a PUT to /conditions.");
        if (typeof body.is_blind !== "boolean") return fail(400, "bad_is_blind", "is_blind isn't true or false.", "Give true to draw nothing for this player, or false to show them.");
        if (!openPlayerNumbers().includes(playerNumber)) return fail(409, "no_open_player", `Player ${playerNumber} has no open tab.`, "Open the player's url in a browser first (POST /bench/api/open-players takes is_blind too), then ask again.");
        const wasBlind = blindPlayerNumbers.has(playerNumber);
        if (body.is_blind) blindPlayerNumbers.add(playerNumber);
        else blindPlayerNumbers.delete(playerNumber);
        if (wasBlind !== body.is_blind) log(`${tabNameOf(playerNumber)} (player ${playerNumber}) ${body.is_blind ? "plays blind: nothing is drawn for them" : "is shown"}.`);
        blindChanges.get(playerNumber)?.settle(false);
        const isPictureUp = wasBlind === body.is_blind ? !body.is_blind : await new Promise((settle) => {
          const timer = setTimeout(() => done(false), body.is_blind ? TEST_HOOK_ANSWER_TIMEOUT_MS : BLIND_LIMITS.pictureWaitTimeoutMs + 2000);
          const done = (isUp) => { clearTimeout(timer); blindChanges.delete(playerNumber); settle(isUp); };
          blindChanges.set(playerNumber, { isBlind: body.is_blind, settle: done });
        });
        return reply(200, { ...apiOpenPlayer(playerNumber), is_picture_up: isPictureUp });
      }
      // Who this player plays as: one of the bench's players, or null for a new guest.
      if (!openMatch[2] && method === "PUT") {
        if (body.player_id === null) {
          const before = tabNameOf(playerNumber);
          state.tabs[playerNumber] = "guest";
          delete state.guests[playerNumber];
          saveState();
          log(`${before} signed out: this tab is ${tabNameOf(playerNumber)}, a new guest.`);
        } else {
          const account = accountOfPlayer(body.player_id);
          if (!account) return noPlayer();
          signInAs(playerNumber, account);
        }
        heardAtMs.set(playerNumber, now());
        return reply(200, apiOpenPlayer(playerNumber), { "Set-Cookie": signedInCookie(playerNumber) });
      }
    }
    const playerMatch = /^\/bench\/api\/players\/(player_[a-z0-9]{1,40})(\/.*)?$/.exec(path);
    if (!playerMatch) return fail(404, "not_local", `${method} ${path} isn't a call of the bench's API.`, "GET /bench/api says what the bench has; the README's \"Play it on your own computer\" lists every call.");
    const account = accountOfPlayer(playerMatch[1]);
    if (!account) return noPlayer();
    const rest = playerMatch[2] ?? "";
    const done = () => {
      saveState();
      return reply(200, { player: apiPlayer(account) });
    };
    if (rest === "" && method === "GET") return reply(200, { player: apiPlayer(account), purchases: state.purchases.filter((purchase) => purchase.accountId === account.id).map(apiPurchase) });
    if (rest === "" && method === "PATCH") {
      const username = typeof body.name === "string" ? body.name.trim() : account.username;
      const ageBand = body.age_band ?? account.ageBand;
      // A band that can't keep the social mode takes the band's starting one, as Zaisma's account page does.
      const socialMode = body.social_mode ?? (glass.isSocialModeAllowed(ageBand, account.socialMode) ? account.socialMode : glass.startingSocialMode(ageBand));
      const refused = profileRefusal(username, ageBand, socialMode, account.id);
      if (refused) return fail(400, "bad_player", refused, "Give a name of 1 to 20 letters, digits, spaces, hyphens or underscores, an age_band (13-15, 16-17, 18+) and a social_mode the band can choose.");
      Object.assign(account, { username, ageBand, socialMode });
      return done();
    }
    if (rest === "" && method === "DELETE") {
      state.accounts = state.accounts.filter((each) => each.id !== account.id);
      state.friends = state.friends.filter((pair) => !pair.includes(account.id));
      state.friendRequests = (state.friendRequests ?? []).filter((each) => each.from !== account.id && each.to !== account.id);
      state.acceptedFriendRequests = (state.acceptedFriendRequests ?? []).filter((each) => each.from !== account.id && each.to !== account.id);
      state.blocks = state.blocks.filter((block) => block.blocker !== account.id && block.blocked !== account.id);
      state.purchases = state.purchases.filter((purchase) => purchase.accountId !== account.id);
      delete state.ownedItems[account.id];
      for (const [playerNumber, as] of Object.entries(state.tabs)) if (as === account.id) state.tabs[playerNumber] = "guest";
      rmSync(saveFileOf(account.id), { force: true });
      saveState();
      log(`Deleted ${account.username}.`);
      return reply(200, { is_deleted: true });
    }
    const pairMatch = /^\/(friends|blocks)\/(player_[a-z0-9]{1,40})$/.exec(rest);
    if (pairMatch && (method === "PUT" || method === "DELETE")) {
      const other = accountOfPlayer(pairMatch[2]);
      if (!other || other.id === account.id) return fail(404, "no_player", "That's not another of the bench's players.", "GET /bench/api/players lists them.");
      if (pairMatch[1] === "friends") {
        state.friends = state.friends.filter((pair) => !isPair(pair, account.id, other.id));
        if (method === "PUT") {
          if (state.blocks.some((block) => isPair([block.blocker, block.blocked], account.id, other.id))) return fail(409, "blocked_pair", `${account.username} and ${other.username} can't be friends while one blocks the other.`, "Remove the block first: DELETE .../blocks/<player_id>.");
          state.friends.push([account.id, other.id]);
        }
      } else {
        state.blocks = state.blocks.filter((block) => !(block.blocker === account.id && block.blocked === other.id));
        if (method === "PUT") {
          // A block ends a friendship too, as on Zaisma.
          state.friends = state.friends.filter((pair) => !isPair(pair, account.id, other.id));
          state.blocks.push({ blocker: account.id, blocked: other.id });
        }
      }
      return done();
    }
    // Grant one of the game's items: a purchase the game gets as Zaisma would send it.
    if (rest === "/items" && method === "POST") {
      const listedItem = state.items.find((each) => each.itemName === body.item_name);
      if (!listedItem) return fail(404, "no_item", `The game has no item named ${String(body.item_name)} on Zaisma.`, "GET /bench/api lists its items.");
      const itemCount = Number.isInteger(body.item_count) && body.item_count > 0 ? body.item_count : 1;
      const purchase = await addPurchase(account, listedItem, itemCount, typeof body.game_account_id === "string" ? body.game_account_id : null, "grant");
      log(`Granted ${listedItem.title} to ${account.username}.`);
      return reply(201, { purchase: apiPurchase(purchase), player: apiPlayer(account) });
    }
    const itemMatch = /^\/items\/([^/]{1,100})$/.exec(rest);
    if (itemMatch && method === "DELETE") {
      state.ownedItems[account.id] = ownedNamesOf(account.id).filter((itemName) => itemName !== decodeURIComponent(itemMatch[1]));
      return done();
    }
    if (rest === "/purchases" && method === "GET") return reply(200, { purchases: state.purchases.filter((purchase) => purchase.accountId === account.id).map(apiPurchase) });
    const refundMatch = /^\/purchases\/(purchase_[a-z0-9]+)\/refund$/.exec(rest);
    if (refundMatch && method === "POST") {
      const purchase = state.purchases.find((each) => each.id === refundMatch[1] && each.accountId === account.id);
      if (!purchase) return fail(404, "no_purchase", "This player has no purchase with that ID.", "GET .../purchases lists them.");
      if (purchase.refundedAt) return fail(409, "already_refunded", "It was refunded already.", "Nothing to do.");
      // The game hears it as Zaisma's refund: the purchase again, refunded, and a permanent item no longer owned.
      purchase.refundedAt = isoOf(now());
      purchase.isHandled = false;
      if (purchase.itemKind === "permanent") state.ownedItems[account.id] = ownedNamesOf(account.id).filter((itemName) => itemName !== purchase.itemName);
      saveState();
      log(`Refunded ${account.username}'s ${purchase.itemName}.`);
      return reply(200, { purchase: apiPurchase(purchase), player: apiPlayer(account) });
    }
    return fail(404, "not_local", `${method} ${path} isn't a call of the bench's API.`, "The README's \"Play it on your own computer\" lists every call.");
  }

  /** A part of the Players panel, drawn afresh after every change: the list, New player, or one player's tab. */
  function panelHtml(url, place) {
    const view = url.searchParams.get("view") ?? "list";
    const searchText = (url.searchParams.get("search") ?? "").slice(0, 100);
    const current = playingAccount(place.playerNumber);
    const panelPlayer = (account) => ({ playerId: account.playerId, name: account.username, ageBand: account.ageBand, socialMode: account.socialMode, openPlayerNumbers: openNumbersOf(account) });
    const account = view === "player" ? accountOfPlayer(url.searchParams.get("player_id") ?? "") : null;
    if (view === "new") return glass.newPlayerPanelHtml({ suggestedName: suggestedName() });
    if (!account) {
      return glass.playersPanelHtml(place, { players: playersByName().filter((each) => matches(searchText, each.username)).map(panelPlayer), currentPlayerId: current?.playerId ?? null, searchText, totalCount: state.accounts.length });
    }
    const tab = url.searchParams.get("tab") === "items" ? "items" : "profile";
    const named = (ids) => ids.map((id) => accountOf(id)).filter(Boolean).map((other) => ({ playerId: other.playerId, name: other.username }));
    const owned = new Set(ownedNamesOf(account.id));
    return glass.playerPanelHtml(place, {
      player: panelPlayer(account), isCurrent: current?.id === account.id, tab,
      friends: named(friendIdsOf(account.id)), blocked: named(blockedIdsOf(account)), blockedBy: named(blockerIdsOf(account)).map((other) => other.name),
      others: state.accounts.filter((other) => other.id !== account.id).map((other) => ({ playerId: other.playerId, name: other.username })),
      // The game's items, owned first, each with this player's purchases of it, newest first.
      items: state.items
        .filter((listedItem) => matches(searchText, listedItem.title, listedItem.itemName))
        .map((listedItem) => ({
          itemName: listedItem.itemName, title: listedItem.title, itemKind: listedItem.itemKind,
          priceText: listedItem.priceMinorUnits === null || !listedItem.currencyCode ? "only granted" : priceText(listedItem.currencyCode, listedItem.priceMinorUnits), isOwned: owned.has(listedItem.itemName),
          purchases: state.purchases
            .filter((purchase) => purchase.accountId === account.id && purchase.itemName === listedItem.itemName)
            .reverse()
            .map((purchase) => ({
              purchaseId: purchase.id,
              detail: [`${purchase.source === "bought" ? "Test card" : "Granted"}${purchase.itemCount > 1 ? ` × ${purchase.itemCount}` : ""}`, purchase.purchasedAt.slice(0, 16).replace("T", " "), purchase.isHandled ? "handled" : "waiting for the game", ...(purchase.refundedAt ? ["refunded"] : [])].join(" · "),
              isRefunded: Boolean(purchase.refundedAt),
            })),
        }))
        .sort((first, second) => Number(second.isOwned) - Number(first.isOwned) || second.purchases.length - first.purchases.length),
      searchText,
    });
  }

  const placesFor = (request) => ({ localSiteOrigin: localhostOrigin(ports.bench), gameOrigin: originFor(request, ports.game), roomsOrigin: originFor(request, ports.rooms) });
  const readText = async (request) => {
    const chunks = [];
    let sizeBytes = 0;
    for await (const chunk of request) {
      sizeBytes += chunk.length;
      if (sizeBytes > SAVE_LIMIT_BYTES * 2) return null;
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
  };
  const readJson = async (request) => {
    const text = await readText(request);
    try {
      const body = JSON.parse(text || "{}");
      return body && typeof body === "object" && !Array.isArray(body) ? body : {};
    } catch {
      return {};
    }
  };
  const sendPage = (response, page, extraHeaders = {}, httpStatus = page.httpStatus) => {
    const headers = Object.fromEntries(page.headers.filter(([name]) => !["link", "speculation-rules", "cache-control"].includes(name.toLowerCase())));
    response.writeHead(httpStatus, { ...headers, "Cache-Control": "no-store", ...extraHeaders });
    response.end(page.body);
  };
  const signedInCookie = (playerNumber) => (playingAccount(playerNumber) ? `zaisma_in=1; Path=/p/${playerNumber}; SameSite=Lax` : `zaisma_in=; Path=/p/${playerNumber}; SameSite=Lax; Max-Age=0`);

  // The buy sheet's calls (apps/site/src/buy.ts), stood in for: the price, a saved test card, and paying with it grants the item.
  const pendingSales = new Map(); // purchase id -> { playerNumber, itemName, itemCount, gameAccountId }
  const grantedPurchases = new Map(); // purchase id -> the purchase as the sheet gets it
  const sheetPurchase = (given) => ({ id: given.id, item_name: given.itemName, item_kind: given.itemKind, item_count: given.itemCount, purchase_source: given.purchaseSource, purchase_status: given.purchaseStatus, game_account_id: given.gameAccountId, paid_minor_units: given.paidMinorUnits, currency_code: given.currencyCode, purchased_at: given.purchasedAt, refunded_at: given.refundedAt, receipt: given.receipt });
  async function answerBuy(request, response, url, reply) {
    const fail = (status, code, message) => reply(status, { error: { code, message } });
    const body = await readJson(request);
    const path = url.pathname;
    if (request.method === "POST" && path === `/api/buy/${gameSlug}/start`) {
      const playerNumber = playerNumberOf(request, url);
      const listedItem = state.items.find((each) => each.itemName === body.item_name);
      if (!listedItem) return fail(404, "no_item", `This game has no item named ${String(body.item_name)} on Zaisma. Set it there (zaisma items set), then start the bench again.`);
      if (listedItem.priceMinorUnits === null || !listedItem.currencyCode) return fail(400, "not_for_sale", `${listedItem.title} isn't for sale: it's only granted.`);
      if (!playingAccount(playerNumber)) return fail(403, "account_needed", "Buying needs an account.");
      const itemCount = listedItem.itemKind === "consumable" && Number.isInteger(body.item_count) && body.item_count > 0 ? body.item_count : 1;
      const purchaseId = `purchase_${randomText(12)}`;
      pendingSales.set(purchaseId, { playerNumber, itemName: listedItem.itemName, itemCount, gameAccountId: typeof body.game_account_id === "string" ? body.game_account_id : null });
      const totalMinorUnits = listedItem.priceMinorUnits * itemCount;
      return reply(200, {
        purchase_id: purchaseId,
        item: { title: listedItem.title, description: listedItem.description },
        item_count: itemCount,
        price: { price_text: priceText(listedItem.currencyCode, totalMinorUnits), price_minor_units: totalMinorUnits, currency_code: listedItem.currencyCode },
        seller: { business_name: "the game's developer" },
        refund_policy_words: "A test on this computer: the test card is never charged.",
        game_title: gameTitle,
        country_code: null,
        // Stripe's test card, the Wallet's one card, as the site's own local preview has it.
        saved_cards: [{ saved_card_id: "saved_card_local", card_brand: "visa", card_last_digits: "4242", card_expiry_month_number: 12, card_expiry_year_number: 2034, is_default: true }],
        is_confirmation_needed: false,
        confirmation_reason: null,
        confirmation_methods: {},
        has_account_email: true,
        is_eu_withdrawal_line_shown: false,
        wallet: null,
      });
    }
    const payMatch = /^\/api\/buy\/purchases\/(purchase_[a-z0-9]+)\/pay-with-saved-card$/.exec(path);
    if (request.method === "POST" && payMatch) {
      const sale = pendingSales.get(payMatch[1]);
      if (!sale) return fail(404, "no_purchase", "That purchase isn't waiting to be paid.");
      pendingSales.delete(payMatch[1]);
      const answer = await buy(sale.playerNumber, sale.itemName, sale.itemCount, sale.gameAccountId, payMatch[1]);
      if ("error" in answer) return fail(400, answer.error.code, answer.error.message);
      const purchase = sheetPurchase(answer.purchase);
      grantedPurchases.set(purchase.id, purchase);
      return reply(200, { status: "completed", purchase });
    }
    const purchaseMatch = /^\/api\/buy\/purchases\/(purchase_[a-z0-9]+)$/.exec(path);
    if (request.method === "GET" && purchaseMatch) {
      const purchase = grantedPurchases.get(purchaseMatch[1]);
      return purchase ? reply(200, { purchase }) : fail(404, "no_purchase", "No purchase has that ID.");
    }
    return fail(404, "not_local", `${request.method} ${path} is a part of Zaisma's buy sheet the bench has no stand-in for.`);
  }

  // Cloud saves (apps/site/src/saves.ts), stood in for: one save per account, kept in the bench's folder's saves/, with its version number.
  const saveFileOf = (accountId) => join(localFolder, "saves", `${accountId}.json`);
  const savedRowOf = (accountId) => {
    try {
      const row = JSON.parse(readFileSync(saveFileOf(accountId), "utf8"));
      return Number.isInteger(row?.version_number) ? row : null;
    } catch {
      return null;
    }
  };
  async function answerSaves(request, url, reply, playerNumber) {
    const account = playingAccount(playerNumber);
    if (!account) return reply(401, { error: "Sign in to keep your progress." });
    const rest = url.pathname.slice(`/api/saves/${gameSlug}`.length);
    const row = savedRowOf(account.id);
    if (rest === "/copies" && request.method === "GET") return reply(200, { save_copies: [] });
    if (rest.startsWith("/copies/")) return reply(404, { error: { code: "no_save_copy", message: "The bench keeps one save per account, with no earlier versions." } });
    if (rest !== "") return reply(404, { error: { code: "not_local", message: "Not a saves call." } });
    if (request.method === "GET") {
      if (url.searchParams.has("version")) return reply(200, { version_number: row?.version_number ?? 0, saved_at: row?.saved_at ?? null, changed_by_kind: row ? "player" : null });
      const tag = createHash("sha256").update(`${account.id}:${gameSlug}`).digest("hex").slice(0, 16);
      if (!row) return reply(200, { tag, version_number: 0 });
      return reply(200, { tag, version_number: row.version_number, sha256: row.sha256, saved_at: row.saved_at, changed_by_kind: "player", save_data: row.save_data });
    }
    if (request.method !== "PUT") return reply(405, { error: "PUT or GET." });
    const text = await readText(request);
    let body = {};
    try {
      body = JSON.parse(text ?? "") ?? {};
    } catch {
      body = {};
    }
    if (typeof body.save_json !== "string") return reply(400, { error: "save_json is missing." });
    if (Buffer.byteLength(body.save_json) > SAVE_LIMIT_BYTES) return reply(413, { error: "Over 5 MB." });
    let saveData;
    try {
      saveData = JSON.parse(body.save_json);
    } catch {
      return reply(400, { error: "save_json isn't JSON." });
    }
    if (body.keep === true) return reply(200, { save_copy_id: `save_copy_${randomText(12)}` });
    const currentNumber = row?.version_number ?? 0;
    if (body.replace !== true && Number(body.base_version_number) !== currentNumber) return reply(409, { error: "Played on another device.", version_number: currentNumber, saved_at: row?.saved_at ?? null, changed_by_kind: "player" });
    const saved = { version_number: currentNumber + 1, sha256: createHash("sha256").update(body.save_json).digest("hex"), saved_at: isoOf(now()), save_data: saveData };
    writeFileSync(saveFileOf(account.id), JSON.stringify(saved));
    return reply(200, { version_number: saved.version_number, sha256: saved.sha256, saved_at: saved.saved_at, kept_save_copy_id: null });
  }

  /** The calls zaisma.com's game page makes, stood in for (apps/site/src/pages.ts and the scripts and sheets it holds). */
  async function answerSite(request, response, url) {
    const reply = (status, body, headers = {}) => {
      response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });
      response.end(body === null ? undefined : JSON.stringify(body));
    };
    const noContent = () => {
      response.writeHead(204, { "Cache-Control": "no-store" });
      response.end();
    };
    const fragment = (markup) => {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      response.end(markup);
    };
    const path = url.pathname;
    const playerNumber = playerNumberOf(request, url);
    const account = playingAccount(playerNumber);
    const isPost = request.method === "POST";
    const game = `/g/${gameSlug}`;

    // The player's page: the game page as zaisma.com draws it for them.
    const page = PLAYER_PATH.exec(path);
    if (page && path === `/p/${playerNumber}${game}` && request.method === "GET") {
      // Opened in a tab of its own, not in the dev page's frame: the player's dev page, which frames this page with Play pressed (into the
      // room when the link names one) and keeps the player open; the page alone would wait on Play, and the player would close after a minute.
      if (request.headers["sec-fetch-dest"] === "document") {
        const rest = new URLSearchParams(url.searchParams);
        rest.delete("play");
        rest.delete("player");
        response.writeHead(302, { Location: `/?player=${playerNumber}${rest.size ? `&${rest}` : ""}`, "Cache-Control": "no-store" });
        return response.end();
      }
      const pageUrl = `${game}${url.search}`;
      const soldCategories = [...new Set(state.items.filter((listedItem) => listedItem.priceMinorUnits !== null && listedItem.currencyCode).map((listedItem) => listedItem.itemCategory))];
      const drawn = await glass.playerPage({ places: placesFor(request), gameSlug, gameTitle, pageUrl, account: account ? { id: account.id, username: account.username } : null, purchaseDelivery: state.purchaseDelivery, soldCategories, microphoneEnabled });
      return sendPage(response, drawn, { "Set-Cookie": signedInCookie(playerNumber) });
    }
    if (page) return reply(404, { error: { code: "not_local", message: "A player's address holds only their game page." } });
    // A link to the game page (Join a friend, a room's link) reaches the player's own page. The game page sends its links to the top
    // window when it's framed, as in Zaisma's home, so a top-level one comes back to the player's dev page; with no player, a new one's.
    if ((path === game || path === `${game}/`) && request.method === "GET") {
      const room = /^[A-Z0-9]{6}$/.test(url.searchParams.get("room") ?? "") ? url.searchParams.get("room") : null;
      const devPath = `/?${playerNumber ? `player=${playerNumber}` : ""}${room ? `${playerNumber ? "&" : ""}room=${room}` : ""}`;
      const isFramed = request.headers["sec-fetch-dest"] === "iframe";
      response.writeHead(302, { Location: isFramed && playerNumber ? `/p/${playerNumber}${game}${url.search}` : devPath, "Cache-Control": "no-store" });
      return response.end();
    }
    if (path.startsWith("/api/buy/")) return answerBuy(request, response, url, reply);
    if (path === `/api/saves/${gameSlug}` || path.startsWith(`/api/saves/${gameSlug}/`)) return answerSaves(request, url, reply, playerNumber);

    // Play: a ticket for the time reports (which go nowhere here) and the room key. A tester link's play isn't on the bench.
    if (isPost && path === `/api/plays/${gameSlug}`) {
      const body = await readJson(request);
      if (body.ticket !== undefined || body.tester !== undefined || !playerNumber) return noContent();
      return reply(200, { ticket: `ticket_local_${randomText(12)}`, ...roomKeyFor(playerNumber) });
    }
    // A guest who signed in while playing: the account, and a room key for its pass.
    if (isPost && path === `/api/plays/${gameSlug}/account`) {
      await readJson(request);
      if (!account) return reply(401, { error: { code: "not_signed_in", message: "Not signed in." } });
      return reply(200, { player: { id: account.playerId, name: account.username, kind: "account" }, ...roomKeyFor(playerNumber) });
    }
    // Where friends see what a player plays, and what they played: only on Zaisma.
    if (isPost && (path === `/api/me/played/${gameSlug}` || path === "/api/presence" || path === "/csp-reports")) {
      await readText(request);
      return noContent();
    }
    if (request.method === "GET" && path === `${game}/live-version`) return reply(200, { live_version_id: LOCAL_VERSION_ID, live_version_match_update_mode: "next_match" });
    if (request.method === "GET" && path === `${game}/qr-code.svg`) {
      const code = /^[A-Z0-9]{6}$/.test(url.searchParams.get("room") ?? "") ? url.searchParams.get("room") : null;
      const target = `${networkOrigin ?? originFor(request, ports.bench)}/${code ? `?room=${code}` : ""}`;
      response.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "no-store" });
      return response.end(qrCodeSvg(target));
    }

    // Friends: who's playing, the Friend marks in the players sheet, and blocks.
    if (request.method === "GET" && path === `${game}/friends`) return fragment(account ? glass.friendsHereHtml(gameSlug, friendsPlaying(account.id)) : "");
    // The guide's places, from the bench's own players (glass.guidePlaceHtml); its sound and invites are kept nowhere here.
    const guideMatch = /^\/guide\/([a-z]+)$/.exec(path);
    if (guideMatch && request.method === "GET") {
      const friendIds = new Set(account ? friendIdsOf(account.id) : []);
      const markup = glass.guidePlaceHtml(guideMatch[1], url.searchParams, {
        gameSlug,
        account: account ? { username: account.username, playerId: account.playerId } : null,
        friends: account ? friendsPlaying(account.id) : [],
        others: state.accounts.map((other) => ({ username: other.username, playerId: other.playerId, isFriend: friendIds.has(other.id) })),
      });
      return markup === null ? reply(404, { error: { code: "not_found", message: "Nothing here." } }) : fragment(markup);
    }
    if (guideMatch && isPost) {
      const body = await readJson(request);
      if (!account) return reply(401, { error: { code: "not_signed_in", message: "Sign in first.", field: null, fix: "Sign in, then try again." } });
      if (guideMatch[1] === "sound") return reply(200, { sound: body });
      if (guideMatch[1] === "invite") return reply(200, { invite_status: "sent" });
    }
    if (request.method === "GET" && path === "/friends/among") {
      const given = (url.searchParams.get("player_ids") ?? "").split(",").filter(Boolean);
      if (given.length > 50 || given.some((playerId) => !/^player_[a-z0-9]{1,40}$/.test(playerId))) return reply(400, { error: { code: "bad_player_ids", message: "player_ids takes up to 50 player IDs, separated by commas." } });
      const friendIds = new Set(account ? friendIdsOf(account.id) : []);
      const players = given.map((playerId) => accountOfPlayer(playerId)).filter((other) => other && other.id !== account?.id).map((other) => ({ player_id: other.playerId, name: other.username, is_friend: friendIds.has(other.id) }));
      return reply(200, { players });
    }
    const blockMatch = /^\/friends\/blocks\/(player_[a-z0-9]{1,40})$/.exec(path);
    if (blockMatch) {
      const target = accountOfPlayer(blockMatch[1]);
      if (!account || !target || target.id === account.id) return reply(404, { error: { code: "no_player", message: "No account to block there." } });
      if (isPost) {
        await readText(request);
        // A block ends a friendship too, and holds in every game's passes from the next one on.
        state.friends = state.friends.filter((pair) => !isPair(pair, account.id, target.id));
        if (!state.blocks.some((block) => block.blocker === account.id && block.blocked === target.id)) state.blocks.push({ blocker: account.id, blocked: target.id });
        saveState();
        log(`${account.username} blocked ${target.username}.`);
        return reply(200, { is_blocked: true });
      }
      return reply(200, { player: { player_id: target.playerId, name: target.username }, is_friend: friendIdsOf(account.id).includes(target.id), is_blocked: state.blocks.some((block) => block.blocker === account.id && block.blocked === target.id) });
    }
    // Friend requests between bench accounts, as Zaisma's game page sends and answers them (apps/site/src/friend-requests.ts).
    if (path === "/friends/requests" || path.startsWith("/friends/requests/")) {
      if (!account) return reply(401, { error: { code: "not_signed_in", message: "Sign in to add friends." } });
      const requests = (state.friendRequests ??= []);
      const isBlockedPair = (other) => state.blocks.some((block) => isPair([block.blocker, block.blocked], account.id, other.id));
      const isFriend = (other) => friendIdsOf(account.id).includes(other.id);
      const waitingFrom = (from, to) => requests.find((each) => each.from === from && each.to === to);
      const makeFriends = (other) => {
        // The sender hears of the accept on their next look, for a day, as on Zaisma.
        (state.acceptedFriendRequests ??= []).push({ from: other.id, to: account.id, answeredAtMs: Date.now() });
        state.friendRequests = requests.filter((each) => !isPair([each.from, each.to], account.id, other.id));
        if (!isFriend(other)) state.friends.push([account.id, other.id]);
        saveState();
        log(`${account.username} and ${other.username} are friends now.`);
      };
      if (request.method === "GET" && path === "/friends/requests") {
        const accepted = (state.acceptedFriendRequests ?? []).filter((each) => each.from === account.id && each.answeredAtMs > Date.now() - 86400000 && isFriend({ id: each.to })).map((each) => ({ to: accountOf(each.to), answeredAtMs: each.answeredAtMs })).filter((each) => each.to);
        return reply(200, {
          requests: requests.filter((each) => each.to === account.id).map((each) => ({ from: accountOf(each.from), createdAtMs: each.createdAtMs })).filter((each) => each.from).map((each) => ({ player_id: each.from.playerId, name: each.from.username, created_at_ms: each.createdAtMs, game_slug: gameSlug })).reverse(),
          accepted: accepted.map((each) => ({ player_id: each.to.playerId, name: each.to.username, answered_at_ms: each.answeredAtMs })).reverse(),
        });
      }
      const aboutMatch = /^\/friends\/requests\/about\/(player_[a-z0-9]{1,40})$/.exec(path);
      if (request.method === "GET" && aboutMatch) {
        const other = accountOfPlayer(aboutMatch[1]);
        if (!other || other.id === account.id) return reply(200, { player: null, can_send: false, has_sent: false, is_friend: false });
        const hasSent = Boolean(waitingFrom(account.id, other.id));
        const canSend = !isFriend(other) && !hasSent && !isBlockedPair(other) && other.ageBand === account.ageBand && (Boolean(waitingFrom(other.id, account.id)) || glass.takesFriendRequests(other.ageBand, other.socialMode));
        return reply(200, { player: { player_id: other.playerId, name: other.username }, can_send: canSend, has_sent: hasSent, is_friend: isFriend(other) });
      }
      if (isPost && path === "/friends/requests") {
        const body = await readJson(request);
        const other = typeof body.player_id === "string" ? accountOfPlayer(body.player_id) : null;
        if (!other || other.id === account.id) return reply(409, { error: { code: "not_an_account", message: "Only players signed in to Zaisma take friend requests." } });
        if (isFriend(other)) return reply(409, { error: { code: "already_friends", message: "You're friends already." } });
        if (waitingFrom(other.id, account.id)) {
          makeFriends(other);
          return reply(200, { status: "friends" });
        }
        if (waitingFrom(account.id, other.id)) return reply(409, { error: { code: "already_sent", message: "Your request is waiting for them." } });
        if (isBlockedPair(other) || other.ageBand !== account.ageBand || !glass.takesFriendRequests(other.ageBand, other.socialMode)) return reply(409, { error: { code: "not_taking_requests", message: "They aren't taking friend requests from you." } });
        requests.push({ from: account.id, to: other.id, createdAtMs: Date.now() });
        saveState();
        log(`${account.username} sent ${other.username} a friend request.`);
        return reply(200, { status: "sent" });
      }
      const answerMatch = /^\/friends\/requests\/(player_[a-z0-9]{1,40})\/(accept|turn-down)$/.exec(path);
      if (isPost && answerMatch) {
        await readText(request);
        const other = accountOfPlayer(answerMatch[1]);
        if (!other || !waitingFrom(other.id, account.id)) return reply(404, { error: { code: "request_not_found", message: "That request isn't waiting any more." } });
        if (answerMatch[2] === "accept") makeFriends(other);
        else {
          state.friendRequests = requests.filter((each) => !(each.from === other.id && each.to === account.id));
          saveState();
          log(`${account.username} turned down ${other.username}'s friend request.`);
        }
        return reply(200, { answer: answerMatch[2] === "accept" ? "accepted" : "turned_down" });
      }
      return reply(404, { error: { code: "not_found", message: "Nothing here." } });
    }
    // A report goes to Zaisma's moderators, or the game's developer: here the terminal says what it would send.
    if (isPost && path === `${game}/report`) {
      const body = await readJson(request);
      log(`Report (not sent anywhere): ${JSON.stringify({ reason: body.reason, details: body.details, room: body.room, player: body.player?.name ?? null, hasPicture: typeof body.picture === "string" })}`);
      return reply(200, { is_game_hidden: false, is_update_paused: false });
    }
    if (isPost && path === `/api/links/${gameSlug}`) {
      await readText(request);
      logOnce("Only on Zaisma: the game's registered links (Zaisma.links.open). They're set on Zaisma, which opens them there.");
      return reply(404, { error: { code: "unknown_link", message: "The bench has none of the game's registered links: they're set on Zaisma." } });
    }

    // Signing in: Zaisma's sign-in and Make an account go to the bench's Players panel, as a page of its own.
    if ((path === "/signin" || path === "/join") && request.method === "GET") {
      const place = { playerNumber, isPage: true };
      return sendPage(response, await glass.panelPage(placesFor(request), place, panelHtml(new URL("/bench/panel", url), place)));
    }
    if (path === "/bench/panel" && request.method === "GET") {
      const askedNumber = Number(url.searchParams.get("player"));
      const place = { playerNumber: Number.isInteger(askedNumber) && askedNumber > 0 ? askedNumber : playerNumber, isPage: url.searchParams.get("page") === "yes" };
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      return response.end(panelHtml(url, place));
    }
    if (path === "/bench/api" || path.startsWith("/bench/api/")) return answerApi(request, response, url);
    if (path === "/account/kept" && request.method === "GET") {
      const keptNumber = Number(url.searchParams.get("player")) || 0;
      return sendPage(response, await glass.keptPage(placesFor(request), playingAccount(keptNumber)?.username ?? null, keptNumber));
    }
    if (path === "/bench/kept.js") {
      response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
      return response.end(KEPT_SCRIPT_SOURCE);
    }
    return null;
  }

  /** The dev page's own calls. */
  async function answerBench(request, response, url) {
    const reply = (status, body, headers = {}) => {
      response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });
      response.end(JSON.stringify(body));
    };
    const path = url.pathname;
    const givenNumber = Number(url.searchParams.get("player"));
    const playerNumber = Number.isInteger(givenNumber) && givenNumber > 0 ? givenNumber : 0;
    if (path === "/bench/state" && request.method === "GET") {
      if (playerNumber) heardAtMs.set(playerNumber, now());
      const roomCode = playerNumber ? roomOfPlayerId(playerIdOf(playerNumber)) : null;
      if (roomCode) lastRoomCodes.set(playerNumber, roomCode);
      const clipRequest = clipRequests.get(playerNumber);
      const moveRoomCode = movesByPlayer.get(playerNumber) ?? null;
      movesByPlayer.delete(playerNumber);
      return reply(200, { reloadNumber, roomCode, moveRoomCode, openPlayerNumbers: openPlayerNumbers(), clipRequest: clipRequest ? { requestId: clipRequest.requestId, durationSec: clipRequest.durationSec } : null, inspectRequestId: inspectRequests.get(playerNumber)?.requestId ?? null, deviceSpeedPct: conditionsOf(playerNumber).deviceSpeedPct, isBlind: blindPlayerNumbers.has(playerNumber) });
    }
    if (path === "/bench/claim" && request.method === "POST") {
      const given = await readJson(request);
      return reply(200, { playerNumber: claimPlayer(given.keptPlayerNumber) });
    }
    if (path === "/bench/arrive.js") {
      response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
      return response.end(ARRIVE_SCRIPT_SOURCE);
    }
    // A clip the bench's page recorded from the game (local-play-clip.js), or why it couldn't: checked as Zaisma checks one, then kept in the bench's folder.
    if (path === "/bench/clips" && request.method === "POST") {
      if (!isBenchPage(request)) return reply(403, { error: { code: "bad_origin", message: "Only the bench's own page records clips.", fix: "Press Record a clip on the bench's bar." } });
      const given = await readClipBody(request);
      const answer = await keepClip(given);
      const waiting = clipRequests.get(playerNumber);
      if (waiting && waiting.requestId === given.request_id) waiting.settle(answer);
      return reply(answer.error ? 400 : 201, answer);
    }
    // What the test hook read in a player's game (local-play-test-hook.js), passed on by the bench's own page alone.
    if (path === "/bench/inspections" && request.method === "POST") {
      if (!isBenchPage(request)) return reply(403, { error: { code: "bad_origin", message: "Only the bench's own page passes on what its game holds.", fix: "Ask GET /bench/api/open-players/<player_number>/game." } });
      const given = await readJson(request).catch(() => null);
      const waiting = inspectRequests.get(playerNumber);
      if (waiting && given && waiting.requestId === given.request_id) waiting.settle(given.inspection && typeof given.inspection === "object" ? { inspection: given.inspection } : { errorCode: given.error_code === "game_not_playing" ? "game_not_playing" : "no_answer" });
      return reply(200, { is_passed: true });
    }
    // A player's game changed over to blind or shown (local-play-blind.js), passed on by the bench's own page alone.
    if (path === "/bench/blind-changes" && request.method === "POST") {
      if (!isBenchPage(request)) return reply(403, { error: { code: "bad_origin", message: "Only the bench's own page passes on what its game says.", fix: "Ask PATCH /bench/api/open-players/<player_number> with is_blind." } });
      const given = await readJson(request).catch(() => null);
      const waiting = blindChanges.get(playerNumber);
      if (waiting && given?.is_blind === waiting.isBlind) waiting.settle(given.is_picture_up === true);
      return reply(200, { is_passed: true });
    }
    const clipFileMatch = /^\/bench\/clip-files\/(clip-[0-9TZ-]+\.(mp4|jpg))$/.exec(path);
    if (clipFileMatch && request.method === "GET") {
      const file = join(localFolder, "clips", clipFileMatch[1]);
      if (!existsSync(file)) return reply(404, { error: { code: "no_clip_file", message: "The bench has no such clip.", fix: "Record one with Record a clip." } });
      response.writeHead(200, { "Content-Type": clipFileMatch[2] === "mp4" ? "video/mp4" : "image/jpeg", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      return response.end(readFileSync(file));
    }
    // Send to Zaisma, from the bench's bar only: the clip and its still, with the bench's key, as zaisma clip sends them.
    if (path === "/bench/clips/send" && request.method === "POST") {
      if (!isBenchPage(request)) return reply(403, { error: { code: "bad_origin", message: "Only the bench's own page sends clips.", fix: "Press Send to Zaisma on the bench's bar." } });
      const given = await readJson(request);
      const name = typeof given.clip_file === "string" && /^clip-[0-9TZ-]+\.mp4$/.test(given.clip_file) ? given.clip_file : null;
      if (!name || !existsSync(join(localFolder, "clips", name))) return reply(404, { error: { code: "no_clip_file", message: "The bench has no such clip.", fix: "Record one with Record a clip." } });
      if (!zaismaKey || !gameSlug) return reply(400, { error: { code: "no_key", message: "The bench has no API key or game to send it with.", fix: `Run zaisma clip ${join(localFolder, "clips", name)} --game <slug> with ZAISMA_KEY set.` } });
      const sent = await fetch(`${developerApiUrl}/games/${gameSlug}/clip`, {
        method: "PUT",
        headers: { authorization: `Bearer ${zaismaKey}`, "content-type": "application/json", "x-zaisma-client": "bench" },
        body: JSON.stringify({ clip_base64: readFileSync(join(localFolder, "clips", name)).toString("base64"), still_base64: readFileSync(join(localFolder, "clips", name.replace(/\.mp4$/, ".jpg"))).toString("base64") }),
      }).catch(() => null);
      const answer = sent ? await sent.json().catch(() => null) : null;
      if (!sent || !answer) return reply(502, { error: { code: "server_unreachable", message: "Zaisma couldn't be reached.", fix: "Check the connection, then press Send to Zaisma again." } });
      log(sent.ok ? `Clip sent to Zaisma: ${answer.review_message}` : `Zaisma refused the clip: ${answer.error?.message ?? sent.status}`);
      return reply(sent.status, answer);
    }
    if (path === "/bench/leave" && request.method === "POST") {
      heardAtMs.delete(playerNumber);
      return reply(200, { isLeft: true });
    }
    const sheetMatch = /^\/bench\/sheet\/(phone|log)$/.exec(path);
    if (sheetMatch && request.method === "GET") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      return response.end(glass.devSheetBody(sheetMatch[1], devViewFor(playerNumber)));
    }
    if (path === "/bench/dev.js") {
      response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
      return response.end(devScriptSource());
    }
    if (path === "/bench/qr.svg") {
      const target = url.searchParams.get("text") ?? "";
      if (!target || target.length > 200) return reply(400, { error: { code: "bad_text", message: "text isn't a link of up to 200 characters.", fix: "Give the address to show." } });
      response.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "no-store" });
      return response.end(qrCodeSvg(target));
    }
    return reply(404, { error: { code: "not_local", message: `${request.method} ${path} isn't a call the bench makes.`, fix: "Open the bench at its address." } });
  }

  const benchServer = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://bench");
      // The dev page: a new player gets their number first, then the page frames their game page.
      if (url.pathname === "/" && request.method === "GET") {
        const givenNumber = Number(url.searchParams.get("player"));
        let room = /^[A-Z0-9]{6}$/.test(url.searchParams.get("room") ?? "") ? url.searchParams.get("room") : null;
        if (!Number.isInteger(givenNumber) || givenNumber < 1 || givenNumber > 9999) {
          response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
          return response.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test bench</title><body style="margin:0;background:#000"><script src="/bench/arrive.js"></script>`);
        }
        heardAtMs.set(givenNumber, now());
        // Add a player's "blind", for a tab that opens as one; the bench keeps it from here.
        if (url.searchParams.get("blind") === "yes") blindPlayerNumbers.add(givenNumber);
        // Back from a sign-in that left the page: into the room the player was in, while it's still going.
        const lastRoom = lastRoomCodes.get(givenNumber);
        if (!room && lastRoom && roomsTracked.has(lastRoom)) room = lastRoom;
        // The page's own query goes on to the player's game page, as it would on zaisma.com.
        const rest = new URLSearchParams(url.searchParams);
        for (const name of ["player", "room", "play", "blind"]) rest.delete(name);
        const framePath = `/p/${givenNumber}/g/${gameSlug}${room ? `?room=${room}` : "?play"}${rest.size ? `&${rest}` : ""}`;
        // The player page holds the camera beside the game as zaisma.com's own page does; the game's frame inside it never gets it.
        return sendPage(response, await glass.devPage(placesFor(request), devViewFor(givenNumber), { path: framePath, allow: `${FRAME_ALLOW}; camera` }));
      }
      if (url.pathname.startsWith("/bench/") && !/^\/bench\/(kept\.js|panel|api)(\/|$)/.test(url.pathname)) return await answerBench(request, response, url);
      const answered = await answerSite(request, response, url);
      if (answered !== null || response.headersSent) return;
      // The screen's calls to its phone link (a new link, the relay's servers), passed on to zaisma.com's. The phone's own pages and
      // calls are zaisma.com's alone: it never opens the bench.
      const phoneLinkCall = request.method === "POST" ? /^\/api\/phone-links(?:\/(phone_link_[a-z0-9]{1,40})\/(relay|screen-session))?$/.exec(url.pathname) : null;
      if (phoneLinkCall) {
        const chunks = [];
        let sizeBytes = 0;
        for await (const chunk of request) {
          sizeBytes += chunk.length;
          if (sizeBytes > PHONE_LINK_BODY_MAXIMUM_SIZE_BYTES) return void (response.writeHead(413), response.end());
          chunks.push(chunk);
        }
        const passed = phoneLinkCall[2] === "screen-session"
          ? { httpStatus: 404, body: { error: { code: "only_on_zaisma", message: "Signing the screen in from a phone is only on Zaisma.", field: null, fix: "Sign in on the bench itself, from its Players panel." } } }
          : await passPhoneLinkCall(url.pathname, Buffer.concat(chunks));
        response.writeHead(passed.httpStatus, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        return response.end(JSON.stringify(passed.body));
      }
      // Logos, favicons, the loader and the font, from the brand folder as the site serves it.
      const brand = brandFile(url.pathname);
      if (brand) {
        response.writeHead(200, { "Content-Type": TYPES[extname(brand).toLowerCase()] ?? "application/octet-stream", "Cache-Control": "no-cache" });
        return response.end(readFileSync(brand));
      }
      // The camera's tracker files (its model and runtime), and the pictures, clips and font Zaisma's pages show that this install doesn't
      // carry (the public repository keeps only the logo files): fetched once from Zaisma, where the site serves them, and kept with the bench.
      const fetched = await fileFromZaisma(url.pathname);
      if (fetched) {
        response.writeHead(200, { "Content-Type": TYPES[extname(fetched).toLowerCase()] ?? "application/octet-stream", "Cache-Control": "no-cache" });
        return response.end(readFileSync(fetched));
      }
      // The site's stylesheet and scripts, by the paths its page names.
      const asset = await glass.siteAsset(url.pathname);
      if (asset) {
        response.writeHead(asset.httpStatus, asset.headers);
        return response.end(asset.body);
      }
      logOnce(`Only on Zaisma: ${request.method} ${url.pathname}`);
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end(`${url.pathname} is only on Zaisma. The bench is at /.`);
    } catch (error) {
      log(`The bench couldn't answer ${request.url}: ${error instanceof Error ? error.message : error}`);
      if (!response.headersSent) response.writeHead(500);
      response.end();
    }
  });

  /** Paths Zaisma gave no file for this run, so a page asking again doesn't wait on Zaisma each time. */
  const notOnZaisma = new Set();

  /**
   * A file by its served path, from the bench's own copy, fetched from Zaisma first: a tracker file (/tracker/<version>/models/… or
   * runtime/…), or a picture, clip or font of Zaisma's pages (/fonts/jost.<hash>.woff2, /design/covers/<name>.webp, /jams/…).
   */
  async function fileFromZaisma(path) {
    const tracker = /^\/tracker\/([0-9a-f]{16})\/((?:models\/[a-z_]+\.tflite(?:\.part_[0-9])?)|(?:runtime\/litert\.js)|(?:runtime\/wasm\/[a-z0-9_.-]+\.(?:js|wasm)))$/.exec(path);
    const isPageFile = /^\/(?:[a-z0-9-]+\/){0,2}[a-z0-9][a-z0-9.-]{0,99}\.(?:webp|png|jpg|svg|ico|woff2|mp4|webm)$/.test(path) && !path.includes("..");
    if (!tracker && !isPageFile) return null;
    const kept = tracker ? join(localFolder, "tracker", tracker[1], tracker[2]) : join(localFolder, "zaisma-files", path.slice(1));
    if (existsSync(kept)) return kept;
    if (notOnZaisma.has(path)) return null;
    try {
      const fetched = await fetch(`https://zaisma.com${path}`);
      if (!fetched.ok) {
        notOnZaisma.add(path);
        return null;
      }
      mkdirSync(dirname(kept), { recursive: true });
      writeFileSync(kept, Buffer.from(await fetched.arrayBuffer()));
      return kept;
    } catch {
      logOnce(tracker ? "The camera's tracker files couldn't be fetched from Zaisma: the camera works once this computer is online." : "Some of Zaisma's pictures and its font couldn't be fetched: the bench shows them once this computer is online.");
      return null;
    }
  }

  // --- The game's site ---
  const connectOriginsFor = (request) => [originFor(request, ports.rooms), originFor(request, ports.rooms).replace(/^http/, "ws"), originFor(request, ports.bench), originFor(request, ports.game), originFor(request, ports.game).replace(/^http/, "ws")];
  // The screen's socket to its phone link, passed on to zaisma.com's, both ways as it is: the link's news of the seats, and the
  // connection's offers and answers. A close the link gives a reason for (4001 to 4004) reaches the page as it is; any other drop lets
  // the page connect again.
  const phoneLinkSockets = new WebSocketServer({ noServer: true, maxPayload: PHONE_LINK_BODY_MAXIMUM_SIZE_BYTES * 16 });
  benchServer.on("upgrade", (request, socket, head) => {
    const path = new URL(request.url ?? "/", "http://bench").pathname;
    if (!/^\/api\/phone-links\/phone_link_[a-z0-9]{1,40}\/socket$/.test(path)) return socket.destroy();
    phoneLinkSockets.handleUpgrade(request, socket, head, (page) => {
      const zaisma = new WebSocket(zaismaOrigin.replace(/^http/, "ws") + path, { headers: { "User-Agent": BENCH_USER_AGENT }, maxPayload: PHONE_LINK_BODY_MAXIMUM_SIZE_BYTES * 16 });
      const waiting = [];
      const closeWith = (closing, code) => { if (closing.readyState === WebSocket.OPEN || closing.readyState === WebSocket.CONNECTING) closing.close(code >= 4001 && code <= 4004 ? code : 1000); };
      page.on("message", (messageBytes, isBinary) => {
        if (isBinary) return;
        if (zaisma.readyState === WebSocket.OPEN) zaisma.send(messageBytes.toString("utf8"));
        else if (waiting.length < 16) waiting.push(messageBytes.toString("utf8"));
      });
      zaisma.on("open", () => { for (const text of waiting.splice(0)) zaisma.send(text); });
      zaisma.on("message", (messageBytes, isBinary) => { if (!isBinary && page.readyState === WebSocket.OPEN) page.send(messageBytes.toString("utf8")); });
      zaisma.on("close", (code) => closeWith(page, code));
      zaisma.on("error", () => { logOnce("A phone couldn't join: this computer can't reach zaisma.com, where phones join the bench."); closeWith(page, 1000); });
      page.on("close", () => closeWith(zaisma, 1000));
      page.on("error", () => closeWith(zaisma, 1000));
    });
  });

  /** A screen's call to its phone link, passed on to zaisma.com's as the bench's own page would make it there; a structured error when Zaisma can't be reached. */
  async function passPhoneLinkCall(path, bodyBytes) {
    try {
      // Zaisma's phone link takes these from its own pages, and the bench's page is one of them here: it says so as Zaisma's would.
      const answer = await fetch(zaismaOrigin + path, { method: "POST", headers: { "Content-Type": "application/json", Origin: zaismaOrigin, "User-Agent": BENCH_USER_AGENT }, body: bodyBytes.length ? bodyBytes : "{}", signal: AbortSignal.timeout(10_000) });
      const body = await answer.json().catch(() => null);
      if (body && typeof body === "object") return { httpStatus: answer.status, body };
    } catch {}
    logOnce("A phone couldn't join: this computer can't reach zaisma.com, where phones join the bench.");
    return { httpStatus: 503, body: { error: { code: "zaisma_unreachable", message: "Phones join through zaisma.com, and this computer can't reach it.", field: null, fix: "Connect this computer to the internet, then try again." } } };
  }

  const gameServer = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://game");
      const benchOrigin = originFor(request, ports.bench);
      const headersFor = (contentType, cacheControl = "no-cache") => ({ ...localGameHeaders(contentType, benchOrigin, connectOriginsFor(request)), "Cache-Control": cacheControl });
      const send = (status, contentType, body, cacheControl) => {
        response.writeHead(status, headersFor(contentType, cacheControl));
        response.end(request.method === "HEAD" ? undefined : body);
      };
      let path;
      try {
        path = decodeURIComponent(url.pathname).replace(/^\/+/, "");
      } catch {
        return send(400, "text/plain; charset=utf-8", "Bad address.");
      }
      // The game page frames the game at /<slug>/, as Zaisma's games Worker serves a game by path.
      if (path === gameSlug) {
        response.writeHead(301, { Location: `/${gameSlug}/${url.search}` });
        return response.end();
      }
      if (path.startsWith(`${gameSlug}/`)) path = path.slice(gameSlug.length + 1);
      if (path.startsWith("_zaisma/")) {
        const js = "text/javascript; charset=utf-8";
        if (path === "_zaisma/v1.js") {
          const config = { rooms: originFor(request, ports.rooms), game: gameSlug, site: benchOrigin, version: LOCAL_VERSION_ID, purchaseDelivery: state.purchaseDelivery };
          return send(200, js, withSetup("__ZAISMA__", config, sdkText("zaisma.js")));
        }
        if (path === "_zaisma/v1.d.ts") return send(200, "text/plain; charset=utf-8", sdkText("zaisma.d.ts"));
        if (path === "_zaisma/blind.js") return send(200, js, blindScriptSource(benchOrigin));
        if (path === "_zaisma/clip.js") return send(200, js, clipScriptSource(benchOrigin));
        if (path === "_zaisma/device.js") return send(200, js, deviceScriptSource(benchOrigin));
        if (path === "_zaisma/live.js") return send(200, js, liveScriptSource(benchOrigin));
        if (path === "_zaisma/test-hook.js") return send(200, js, testHookScriptSource(benchOrigin));
        if (path === "_zaisma/relay.js") return send(200, js, withSetup("__ZAISMA_RELAY__", { rooms: originFor(request, ports.rooms), game: gameSlug, site: benchOrigin, ownRelayHosts: [], fetchEarly: false }, sdkText("relay.js")));
        if (path === "_zaisma/picture.js") return send(200, js, withSetup("__ZAISMA_PICTURE__", { site: benchOrigin }, sdkText("picture.js")));
        if (path === "_zaisma/sound.js") return send(200, js, withSetup("__ZAISMA_SOUND__", { site: benchOrigin }, sdkText("sound.js")));
        if (path === "_zaisma/game-view.js") return send(200, js, withSetup("__ZAISMA_GAME_VIEW__", { site: benchOrigin }, sdkText("game-view.js")));
        if (path === "_zaisma/saves.js") {
          const versionId = url.searchParams.get("version_id");
          return send(200, js, withSetup("__ZAISMA_SAVES__", { site: benchOrigin, saveLimitBytes: SAVE_LIMIT_BYTES, versionId: versionId === LOCAL_VERSION_ID ? versionId : null }, sdkText("saves.js")));
        }
        if (path === "_zaisma/restore") return send(200, "text/html; charset=utf-8", `<!doctype html><meta charset="utf-8"><title>Loading</title><body style="margin:0;background:#000"><script src="saves.js?v=${SCRIPTS_VERSION_NUMBER}&version_id=${LOCAL_VERSION_ID}"></script>`);
        // Zaisma's measuring of how the game runs, and its warm-up before Play: here they load and do nothing.
        if (path === "_zaisma/performance.js" || path === "_zaisma/pressure.js" || path === "_zaisma/touch-pad.js" || path === "_zaisma/warm.js") return send(200, js, `// ${path} is only on Zaisma: it does nothing here.\n`);
        if (path === "_zaisma/warm") return send(200, "text/html; charset=utf-8", "<!doctype html><title>Only on Zaisma</title>");
        if (path === "_zaisma/warm.json") return send(200, "application/json", "[]");
        return send(404, "text/plain; charset=utf-8", "Not found.");
      }
      const asked = path === "" || path.endsWith("/") ? `${path}index.html` : path;
      const file = resolve(gameFolder, asked);
      // Judged on where the path lands, not how it was written (an encoded slash, .., another letter case), so the bench's
      // own folder (its signing keys) and the game server's files are never served, as on Zaisma.
      const relative = relativePath(gameFolder, file).split(sep).join("/");
      const inside = relative !== "" && !relative.startsWith("../") && relative !== ".." && !isAbsolute(relative);
      if (!inside || relative.split("/")[0].toLowerCase() === LOCAL_FOLDER || isServerFile(relative)) return send(404, "text/plain; charset=utf-8", "File not found: this game is missing a file.");
      let target = file;
      if (existsSync(target) && statSync(target).isDirectory()) target = join(target, "index.html");
      if (!existsSync(target)) return send(404, "text/plain; charset=utf-8", "File not found: this game is missing a file.");
      const contentType = TYPES[extname(target).toLowerCase()] ?? "application/octet-stream";
      const bytes = readFileSync(target);
      if (contentType.startsWith("text/html")) {
        const injected = withScripts(bytes.toString("utf8"), [`/_zaisma/blind.js?v=${SCRIPTS_VERSION_NUMBER}`, `/_zaisma/sound.js?v=${SCRIPTS_VERSION_NUMBER}`, `/_zaisma/game-view.js?v=${SCRIPTS_VERSION_NUMBER}`, `/_zaisma/saves.js?v=${SCRIPTS_VERSION_NUMBER}&version_id=${LOCAL_VERSION_ID}`, `/_zaisma/clip.js?v=${SCRIPTS_VERSION_NUMBER}`, `/_zaisma/device.js?v=${SCRIPTS_VERSION_NUMBER}`, `/_zaisma/live.js?v=${SCRIPTS_VERSION_NUMBER}`, `/_zaisma/test-hook.js?v=${SCRIPTS_VERSION_NUMBER}`]);
        return send(200, contentType, injected);
      }
      const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? "");
      if (range && (range[1] || range[2])) {
        const startByte = range[1] ? Number(range[1]) : Math.max(0, bytes.length - Number(range[2]));
        const endByte = range[1] && range[2] ? Math.min(Number(range[2]), bytes.length - 1) : bytes.length - 1;
        if (startByte > endByte || startByte >= bytes.length) {
          response.writeHead(416, { "Content-Range": `bytes */${bytes.length}` });
          return response.end();
        }
        response.writeHead(206, { ...headersFor(contentType), "Accept-Ranges": "bytes", "Content-Range": `bytes ${startByte}-${endByte}/${bytes.length}`, "Content-Length": endByte - startByte + 1 });
        return response.end(request.method === "HEAD" ? undefined : bytes.subarray(startByte, endByte + 1));
      }
      response.writeHead(200, { ...headersFor(contentType), "Accept-Ranges": "bytes" });
      response.end(request.method === "HEAD" ? undefined : bytes);
    } catch (error) {
      log(`The game's site couldn't answer ${request.url}: ${error instanceof Error ? error.message : error}`);
      if (!response.headersSent) response.writeHead(500);
      response.end();
    }
  });

  // The live look's link: one WebSocket from each page of the game, opened by _zaisma/live.js from the game's own site.
  const liveSockets = new WebSocketServer({ noServer: true, maxPayload: MAXIMUM_LIVE_MESSAGE_SIZE_BYTES });
  gameServer.on("upgrade", (request, socket, head) => {
    if (new URL(request.url ?? "/", "http://game").pathname !== "/_zaisma/live" || !isGameOrigin(request.headers.origin)) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return socket.destroy();
    }
    liveSockets.handleUpgrade(request, socket, head, (page) => live.join(page));
  });

  // --- The stand-in rooms: Zaisma's rooms origin, answering the calls the SDK makes ---
  const roomsProfile = (account, benchOrigin) => ({ id: account.playerId, name: account.username, username: account.username, display_name: account.username, bio: "", link_urls: [], profile_url: `${benchOrigin}/players/${account.username}`, is_profile_private: false, published_games: [], played_games: [], playing_now: null, avatar: null, headshot_url: null });
  const roomsServer = createServer(async (request, response) => {
    const origin = request.headers.origin;
    const url = new URL(request.url ?? "/", "http://rooms");
    const path = url.pathname;
    const cors = isGameOrigin(origin) ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
    const reply = (status, body, headers = {}) => {
      response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors, ...headers });
      response.end(JSON.stringify(body));
    };
    const fail = (status, code, message) => reply(status, { error: { code, message } });
    const notLocal = () => fail(404, "not_local", `${request.method} ${path} is a Zaisma call the local bench has no stand-in for. It works once the game is on Zaisma.`);
    try {
      if (request.method === "OPTIONS") {
        response.writeHead(204, { ...cors, "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type" });
        return response.end();
      }
      if (path === `/v1/pass-keys/${gameSlug}`) return reply(200, jwks([passSigning.publicKey]), { "Access-Control-Allow-Origin": "*" });
      if (path === "/.well-known/receipt-jwks.json") return reply(200, jwks([receiptSigning.publicKey]), { "Access-Control-Allow-Origin": "*" });
      const readBody = async () => {
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        const text = Buffer.concat(chunks).toString("utf8");
        try {
          const body = JSON.parse(text || "{}");
          return body && typeof body === "object" ? body : {};
        } catch {
          return {};
        }
      };
      const playerMatch = /^\/v1\/players\/([a-z0-9_-]{1,60})$/.exec(path);
      if (playerMatch && request.method === "GET") {
        const account = accountOfPlayer(playerMatch[1]);
        if (!account) return fail(404, "no_player", "No stand-in account has that player ID. Guests have no profile.");
        return reply(200, { player: roomsProfile(account, originFor(request, ports.bench)) }, { "Access-Control-Allow-Origin": "*" });
      }
      // The developer API the game server calls to hand over purchases (game_server delivery), stood in for.
      const developerMatch = /^\/api\/dev\/games\/([a-z0-9-]{1,40})(\/.*)?$/.exec(path);
      if (developerMatch) {
        const rest = developerMatch[2] ?? "";
        if (request.method === "GET" && rest === "/items") return reply(200, { items: Object.fromEntries(state.items.map((listedItem) => [listedItem.itemName, { item_name: listedItem.itemName }])), purchase_delivery: state.purchaseDelivery });
        const forPlayer = /^\/players\/([a-z0-9_-]+)\/items$/.exec(rest);
        if (request.method === "GET" && forPlayer) {
          const waiting = state.purchases.filter((purchase) => purchase.playerId === forPlayer[1] && !purchase.isHandled);
          const unhandled = await Promise.all(waiting.map(async (purchase) => {
            const given = await purchaseFor(purchase);
            return { id: given.id, item_name: given.itemName, item_kind: given.itemKind, item_count: given.itemCount, purchase_source: given.purchaseSource, purchase_status: given.purchaseStatus, game_account_id: given.gameAccountId, paid_minor_units: null, currency_code: null, purchased_at: given.purchasedAt, refunded_at: null, receipt: given.receipt };
          }));
          return reply(200, { unhandled_purchases: unhandled });
        }
        const handled = /^\/purchases\/(purchase_[a-z0-9]+)\/handled$/.exec(rest);
        if (request.method === "POST" && handled) {
          const purchase = state.purchases.find((each) => each.id === handled[1]);
          if (!purchase) return fail(404, "no_purchase", "The bench has no purchase by that ID.");
          if (purchase.isHandled) return fail(409, "already_handled", "That purchase is already handled.");
          purchase.isHandled = true;
          saveState();
          return reply(200, { isHandled: true });
        }
        return notLocal();
      }
      // Zaisma's chat check, as the runner's rooms ask it for room.chat (checkChat). The bench keeps Zaisma's witness rule, so
      // a game sees here what it will there: a message an under-18 sends or reads goes only where two other players read it
      // (every bench player counts as established, each on a network of its own), and a stranger from outside Zaisma never
      // chats with an under-18. Its words aren't checked, nothing is flagged, the way /v1/filter stands in below.
      if (request.method === "POST" && path === "/v1/chat/check") {
        const body = await readBody();
        const subOf = (pass) => {
          if (typeof pass !== "string") return null;
          try {
            return JSON.parse(Buffer.from(pass.split(".")[1] ?? "", "base64url").toString("utf8")).sub ?? null;
          } catch {
            return null;
          }
        };
        const senderId = subOf(body.senderPass);
        const passes = Array.isArray(body.receiverPasses) ? body.receiverPasses : [];
        const readerIds = [...new Set(passes.map(subOf).filter((id) => id !== null && id !== senderId))];
        const isMinor = (playerId) => {
          const account = playerId === null ? null : accountOfPlayer(playerId);
          return account !== null && account.ageBand !== "18+";
        };
        const hasMinor = isMinor(senderId) || readerIds.some(isMinor);
        const hasOutsider = body.senderPass === null || passes.some((pass) => pass === null);
        const isWitnessed = readerIds.filter((id) => accountOfPlayer(id) !== null).length >= 2;
        if (hasMinor && (hasOutsider || !isWitnessed)) return reply(200, { isAllowed: false, reason: "not_allowed_to_chat", message: "Chat isn't open for this message.", hasSwearing: false, hasSlur: false });
        return reply(200, { isAllowed: true, reason: null, message: null, hasSwearing: false, hasSlur: false });
      }
      if (request.method === "POST" && ["/v1/pass", "/v1/rooms", "/v1/report", "/v1/filter", "/v1/friends", "/v1/friends/room", "/v1/items/unhandled", "/v1/items/handled"].includes(path)) {
        if (!isGameOrigin(origin)) return fail(403, "bad_origin", "Not allowed from here.");
        const body = await readBody();
        if (body.gameSlug !== gameSlug) return fail(404, "game_unavailable", `The bench plays ${gameSlug}, not ${String(body.gameSlug)}.`);
        if (path === "/v1/pass") {
          const given = typeof body.roomKey === "string" ? roomKeys.get(body.roomKey) : null;
          if (!given) return fail(403, "unchecked", "Zaisma couldn't check this browser, so it can't play online. Reload the game to try again.");
          return reply(200, await passFor(given.as, given.playerNumber));
        }
        if (path === "/v1/rooms") return reply(200, { roomCode: roomCode() });
        if (path === "/v1/filter") return reply(200, { isAllowed: true, reason: null, message: null, hasSwearing: false, hasSlur: false, text: String(body.text ?? ""), is_stand_in: true });
        if (path === "/v1/report") {
          log(`Report (not sent anywhere): ${JSON.stringify({ roomCode: body.roomCode, playerId: body.playerId, playerName: body.playerName, reason: body.reason, details: body.details })}`);
          return reply(200, { isReported: true });
        }
        const claims = await claimsOf(body.pass);
        if (!claims) return fail(401, "bad_pass", "This player's pass didn't check out. Zaisma.player.getPass() gets a new one.");
        if (path === "/v1/friends/room") {
          if (body.serverUrl === null && body.roomCode === null) ownRooms.delete(claims.sub);
          else ownRooms.set(claims.sub, { roomCode: String(body.roomCode ?? ""), friendJoinsEnabled: body.friendJoinsEnabled !== false });
          return reply(200, { isSet: true });
        }
        if (path === "/v1/friends") {
          if (claims.kind !== "account") return fail(403, "account_needed", "Friends are for players signed in to Zaisma. Ask a guest to sign in first (Zaisma.player.signIn).");
          const me = accountOfPlayer(claims.sub);
          // Friends playing the game now, as on the game page: Join's room, or why not.
          const friends = friendsPlaying(me?.id ?? "").map((friend) => ({ player_id: friend.playerId, username: friend.username, room_code: friend.roomCode, server_url: null, join_refusal: friend.roomCode ? null : friend.ownRoom ? "private_room" : "friend_not_in_room" }));
          return reply(200, { friends });
        }
        // /v1/items/unhandled and /v1/items/handled, as apps/rooms answers them. Guests own nothing.
        if (path === "/v1/items/handled") {
          if (state.purchaseDelivery !== "game") return fail(409, "handled_by_server", `This game's purchases go to its ${state.purchaseDelivery === "game_server" ? "game server's onPurchase" : "own server"} (purchase_delivery ${state.purchaseDelivery}), which marks them handled.`);
          const purchase = state.purchases.find((each) => each.id === body.purchaseId && each.playerId === claims.sub);
          if (!purchase) return fail(404, "no_purchase", 'This player has no purchase with that ID in this game: take it from Zaisma.items.on("purchase") or unhandled().');
          if (purchase.isHandled) return fail(409, "already_handled", "It was marked handled already.");
          purchase.isHandled = true;
          saveState();
          return reply(200, { isHandled: true });
        }
        if (claims.kind !== "account") return reply(200, { purchases: [] });
        const waiting = state.purchases.filter((purchase) => purchase.playerId === claims.sub && !purchase.isHandled);
        return reply(200, { purchases: await Promise.all(waiting.map(purchaseFor)) });
      }
      const requestMatch = /^\/v1\/(?:requests|quick-join)\/([a-z0-9-]{1,40})$/.exec(path);
      if (requestMatch && request.method === "POST") {
        if (!isGameOrigin(origin)) return fail(403, "bad_origin", "Not allowed from here.");
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        const upstream = await fetch(`http://127.0.0.1:${ports.runner}${path}`, { method: "POST", headers: { "content-type": "text/plain", origin: localhostOrigin(ports.game) }, body: Buffer.concat(chunks) }).catch(() => null);
        if (!upstream) return fail(503, "busy", "The game server is starting again. Try again in a moment.");
        response.writeHead(upstream.status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors });
        return response.end(Buffer.from(await upstream.arrayBuffer()));
      }
      const listMatch = /^\/v1\/rooms\/([a-z0-9-]{1,40})$/.exec(path);
      if (listMatch && request.method === "GET") {
        if (!isGameOrigin(origin)) return fail(403, "bad_origin", "Not allowed from here.");
        const listed = [...roomsTracked].filter(([, room]) => room.isListed && [...room.sockets].some((each) => !each.isSpectator));
        const rooms = listed.map(([code, room]) => ({
          roomCode: code, playerCount: [...room.sockets].filter((each) => !each.isSpectator).length, heldSeatCount: 0, maximumPlayerCount: room.maximumPlayerCount, spectatorCount: [...room.sockets].filter((each) => each.isSpectator).length,
          maximumSpectatorCount: 0, isOpen: room.isOpen, location: null, isNear: true, name: room.name, labels: room.labels, isKept: false, inviteUrl: `${originFor(request, ports.bench)}/g/${gameSlug}?room=${code}`,
        }));
        let totalPlayerCount = 0;
        for (const room of rooms) totalPlayerCount += room.playerCount;
        return reply(200, { rooms, playing: { playerCount: totalPlayerCount, roomCount: rooms.length, closedRoomCount: rooms.filter((room) => !room.isOpen).length }, joinableRoomCount: rooms.filter((room) => room.isOpen && room.playerCount < room.maximumPlayerCount).length, openRoomCount: rooms.filter((room) => room.isOpen).length, regions: [], region: null, moreOpenRoomCount: 0, filters: [] });
      }
      const itemsMatch = /^\/v1\/items\/([a-z0-9-]{1,40})$/.exec(path);
      if (itemsMatch && request.method === "GET") {
        if (!isGameOrigin(origin)) return fail(403, "bad_origin", "Not allowed from here.");
        return reply(200, { items: state.items.filter((listedItem) => listedItem.priceMinorUnits !== null && listedItem.currencyCode).map((listedItem) => ({ itemName: listedItem.itemName, title: listedItem.title, description: listedItem.description, itemKind: listedItem.itemKind, itemCategory: listedItem.itemCategory, priceMinorUnits: listedItem.priceMinorUnits, currencyCode: listedItem.currencyCode, priceText: priceText(listedItem.currencyCode, listedItem.priceMinorUnits) })) });
      }
      return notLocal();
    } catch (error) {
      log(`The stand-in rooms couldn't answer ${request.method} ${path}: ${error instanceof Error ? error.message : error}`);
      if (!response.headersSent) fail(500, "busy", "The bench couldn't answer. Its terminal says why.");
    }
  });

  // WebSockets to a room go straight to the game server, which checks the pass; the bench only watches the first and the welcome to list rooms.
  const sockets = new WebSocketServer({ noServer: true });
  roomsServer.on("upgrade", (request, socket, head) => {
    const match = /^\/v1\/rooms\/([a-z0-9-]{1,40})\/([A-Z0-9]{6})$/.exec(new URL(request.url ?? "/", "http://rooms").pathname);
    if (!match || !isGameOrigin(request.headers.origin)) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return socket.destroy();
    }
    sockets.handleUpgrade(request, socket, head, (client) => proxyRoom(client, match[2], new URL(request.url, "http://rooms").pathname));
  });
  // A player's conditions apply here, both ways (local-play-conditions.js): the game server hears them as late as they hear it.
  function proxyRoom(client, code, path) {
    const upstream = new WebSocket(`ws://127.0.0.1:${ports.runner}${path}`, { headers: { origin: localhostOrigin(ports.game) } });
    const seen = { isSpectator: false, playerId: null, playerNumber: 0 };
    const waiting = [];
    const toGameServer = new ConditionedLink(() => conditionsOf(seen.playerNumber));
    const toPlayer = new ConditionedLink(() => conditionsOf(seen.playerNumber));
    const sizeOf = (received) => (Array.isArray(received) ? received.reduce((sum, part) => sum + part.length, 0) : (received.byteLength ?? received.length ?? 0));
    /** Whose connection this is, once its hello names their pass: its links join theirs, a drop under way included. */
    const notePlayer = (playerNumber) => {
      if (!playerNumber || seen.playerNumber) return;
      seen.playerNumber = playerNumber;
      if (!linksByPlayer.has(playerNumber)) linksByPlayer.set(playerNumber, new Set());
      linksByPlayer.get(playerNumber).add(toGameServer).add(toPlayer);
      const dropEndsAtMs = dropEndsAtMsByPlayer.get(playerNumber) ?? 0;
      if (dropEndsAtMs > now()) for (const link of [toGameServer, toPlayer]) link.dropUntil(dropEndsAtMs);
    };
    const forgetLinks = () => {
      toGameServer.close();
      toPlayer.close();
      linksByPlayer.get(seen.playerNumber)?.delete(toGameServer);
      linksByPlayer.get(seen.playerNumber)?.delete(toPlayer);
    };
    const room = () => roomsTracked.get(code);
    const forget = () => {
      const tracked = room();
      if (!tracked) return;
      tracked.sockets.delete(seen);
      if (!tracked.sockets.size) roomsTracked.delete(code);
    };
    const closeCode = (givenCode) => (Number.isInteger(givenCode) && givenCode >= 1000 && givenCode <= 4999 && ![1004, 1005, 1006, 1015].includes(givenCode) ? givenCode : 1011);
    client.on("message", (received, isBinary) => {
      if (!isBinary) {
        try {
          const hello = JSON.parse(received.toString());
          if (hello?.type === "hello") {
            seen.isSpectator = hello.isSpectator === true;
            seen.playerId = typeof hello.pass === "string" ? (JSON.parse(Buffer.from(hello.pass.split(".")[1] ?? "", "base64url").toString("utf8")).sub ?? null) : null;
            // The pass says which open player this is; one the bench gave before it started again, the one open player with its ID.
            const byId = openPlayerNumbers().filter((openNumber) => playerIdOf(openNumber) === seen.playerId);
            notePlayer(passPlayerNumbers.get(hello.pass) ?? (byId.length === 1 ? byId[0] : 0));
            const made = hello.room ?? {};
            const tracked = roomsTracked.get(code) ?? { sockets: new Set(), isListed: false, name: null, labels: {}, maximumPlayerCount: 100, isOpen: true };
            if (made.isListed === true) tracked.isListed = true;
            if (typeof made.name === "string") tracked.name = made.name;
            if (made.labels && typeof made.labels === "object") tracked.labels = made.labels;
            roomsTracked.set(code, tracked);
            tracked.sockets.add(seen);
          }
        } catch {
          // Not a hello the bench can read: the game server answers it.
        }
      }
      toGameServer.send(sizeOf(received), () => {
        if (upstream.readyState === WebSocket.OPEN) upstream.send(received, { binary: isBinary });
        else waiting.push([received, isBinary]);
      });
    });
    upstream.on("open", () => {
      for (const [received, isBinary] of waiting.splice(0)) upstream.send(received, { binary: isBinary });
    });
    upstream.on("message", (received, isBinary) => {
      if (!isBinary) {
        try {
          const message = JSON.parse(received.toString());
          if (message?.type === "welcome" && room()) {
            const settings = message.room ?? {};
            if (typeof settings.maximumPlayerCount === "number") room().maximumPlayerCount = settings.maximumPlayerCount;
            if (typeof settings.isOpen === "boolean") room().isOpen = settings.isOpen;
            if (typeof settings.isListed === "boolean") room().isListed = settings.isListed;
          }
        } catch {
          // Not JSON the bench reads.
        }
      }
      toPlayer.send(sizeOf(received), () => {
        if (client.readyState === WebSocket.OPEN) client.send(received, { binary: isBinary });
      });
    });
    // A close comes after what was sent before it, as on a real connection.
    upstream.on("close", (upstreamCloseCode, reason) => {
      forget();
      toPlayer.send(0, () => {
        forgetLinks();
        if (client.readyState === WebSocket.OPEN) client.close(closeCode(upstreamCloseCode), reason.toString().slice(0, 120));
      });
    });
    // The game server is starting again: the game hears "busy" and tries again, with its rooms back as they were.
    upstream.on("error", () => {
      forget();
      forgetLinks();
      if (client.readyState === WebSocket.OPEN) client.close(BUSY_CLOSE_CODE, "busy");
    });
    // A player leaving on purpose (1000, 1001) reaches the game server as leaving, so onLeave runs at once; anything else is a drop.
    client.on("close", (clientCloseCode, reason) => {
      forget();
      toGameServer.send(0, () => {
        forgetLinks();
        if (clientCloseCode === 1000 || clientCloseCode === 1001) upstream.close(clientCloseCode, reason.toString().slice(0, 120));
        else upstream.close();
      });
    });
    client.on("error", () => {
      forgetLinks();
      upstream.terminate();
    });
  }

  // --- The game server: the Node runner, as its own process, so a change starts it again with fresh code ---
  let runner = null;
  let runnerStartCount = 0;
  // The bench's sends to rooms waiting for the game server's answer, by their number (askRunner).
  const runnerAsks = new Map();
  let runnerAskCount = 0;
  /**
   * An ask of the running game server (local-play-runner.js): a room message as the developer API sends one ({ askKind: "room_message", message,
   * roomCode }), its copy starting again ("copy_restart") or how its calls went ("numbers"). Its answer, or null when no game server is running.
   */
  function askRunner(asked, timeoutMs = RUNNER_START_TIMEOUT_MS) {
    if (!runner?.stdin.writable) return Promise.resolve(null);
    const askNumber = ++runnerAskCount;
    return new Promise((resolve) => {
      runnerAsks.set(askNumber, resolve);
      runner.stdin.write(`${JSON.stringify({ askNumber, ...asked })}\n`);
      setTimeout(() => runnerAsks.delete(askNumber) && resolve(null), timeoutMs).unref?.();
    });
  }
  // The game server's source as the running one started with it: a change event with nothing changed (a late or repeated one) starts nothing.
  let runnerSource = null;
  let isClosing = false;
  const runnerFile = join(here, "local-play-runner.js");
  const entry = () => serverEntryOf(gameFolder);
  const roomsAddress = () => issuerUrl;
  function startRunner() {
    return new Promise((done) => {
      runnerSource = sourceOf(gameFolder);
      // Games that handle purchases in their game server get them there, as on Zaisma with purchase_delivery game_server,
      // read again at each start unless the delivery was copied from the game on Zaisma.
      const delivery = /\bonPurchase\b|\bonRefund\b/.test(runnerSource) ? "game_server" : "game";
      if (!state.isItemsCopied && state.purchaseDelivery !== delivery) {
        state.purchaseDelivery = delivery;
        saveState();
        tell("reload");
      }
      const config = { entry: entry(), gameSlug, port: ports.runner, origin: localhostOrigin(ports.game), issuerUrl: roomsAddress(), databaseFile: join(localFolder, "database.sqlite"), roomStateFile: join(localFolder, "room-states.sqlite"), serverCostFile: join(localFolder, "server-cost.json"), dataFolder: join(gameFolder, "zaisma-server"), developerApiUrl: `${roomsAddress()}/api/dev`, zaismaKey: LOCAL_RUNNER_KEY };
      // --expose-gc: the runner collects garbage before it decides a game server is over its memory (like-zaisma.js).
      // --experimental-vm-modules: each copy of the game server has modules of its own (like-zaisma.js, loadCopy).
      const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "--expose-gc", "--experimental-vm-modules", runnerFile, JSON.stringify(config)], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env } });
      let isReady = false;
      const timeout = setTimeout(() => {
        if (!isReady) {
          log("Your game server is slow to start. Its output is above.");
          done(child);
        }
      }, RUNNER_START_TIMEOUT_MS);
      const lines = (stream, label) => {
        let rest = "";
        stream.setEncoding("utf8");
        stream.on("data", (chunk) => {
          rest += chunk;
          const parts = rest.split("\n");
          rest = parts.pop();
          for (const line of parts) {
            if (line === "ZAISMA_LOCAL_RUNNER_READY" && !isReady) {
              isReady = true;
              clearTimeout(timeout);
              done(child);
            } else if (line.startsWith("ZAISMA_LOCAL_RUNNER_ANSWER ")) {
              const answer = JSON.parse(line.slice("ZAISMA_LOCAL_RUNNER_ANSWER ".length));
              runnerAsks.get(answer.askNumber)?.(answer);
              runnerAsks.delete(answer.askNumber);
            } else log(`${label}${line}`);
          }
        });
      };
      lines(child.stdout, "[game server] ");
      lines(child.stderr, "[game server] ");
      child.on("exit", (code) => {
        clearTimeout(timeout);
        if (runner === child) runner = null;
        if (!isReady) {
          if (!isClosing) log("Your game server didn't start. Fix what it says above and save the file: it starts again by itself.");
          done(null);
        } else if (!isClosing && !child.zaismaIsRestarting) log(`Your game server stopped (exit code ${code}). Save a game server file to start it again.`);
      });
      runnerStartCount++;
    }).then((child) => {
      runner = child;
      return child;
    });
  }
  function stopRunner() {
    const child = runner;
    if (!child) return Promise.resolve();
    child.zaismaIsRestarting = true;
    return new Promise((done) => {
      child.once("exit", () => done());
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 10_000).unref();
    });
  }
  let restartChain = Promise.resolve();
  // Only the game's rules in Rust changed (@zaisma/engine): every room takes them where it stands, as each player's
  // game does, so no connection starts again and no press is lost. Where the rooms can't, the game server starts again.
  const swapRulesInRooms = () => {
    restartChain = restartChain.then(async () => {
      if (isClosing || !runner) return;
      const rulesPath = join(gameFolder, "zaisma-server", "rules.wasm");
      const source = sourceOf(gameFolder);
      const answer = existsSync(rulesPath) ? await askRunner({ askKind: "rules_swap", rulesBase64: readFileSync(rulesPath).toString("base64") }) : null;
      if (answer?.is_swapped === true) {
        runnerSource = source;
        log(`Your game server took the new rules where it stands, in ${answer.swapped_room_count} ${answer.swapped_room_count === 1 ? "room" : "rooms"}: nobody's connection started again.`);
        return;
      }
      log(`Your game server changed: starting it again${answer?.reason ? ` (${answer.reason})` : ""}.`);
      await stopRunner();
      await startRunner();
      if (runner) log("Your game server is running again, with its rooms as they were.");
    });
    return restartChain;
  };
  const restartRunner = ({ isOnlyWhenChanged = false } = {}) => {
    restartChain = restartChain.then(async () => {
      if (isClosing) return;
      // A change seen while the game server was starting, which it then started with: it runs those very files.
      if (isOnlyWhenChanged && runner && sourceOf(gameFolder) === runnerSource) return;
      await stopRunner();
      await startRunner();
      if (runner) log("Your game server is running again, with its rooms as they were.");
    });
    return restartChain;
  };

  // --- Watching the folder: the game server's files start it again; anything else goes to the running game, which takes
  // it in place where it can (local-play-live.js) and reloads where it can't ---
  let watcher = null;
  let timer = null;
  let isServerChanged = false;
  const changedServerPaths = new Set();
  let isRulesSourceChanged = false;
  const changedPaths = new Set();
  // A game's rules in Rust (@zaisma/engine): saving their source builds them again with the build script of the game's
  // own engine. What it writes (rules.wasm, and the game server's copy) is then a changed file like any other: the
  // running game takes the new rules in place, and the game server starts again with its rooms as they were.
  const rulesBuildScript = join(gameFolder, "pieces/@zaisma/engine/rules/build.mjs");
  let rulesBuilding = Promise.resolve();
  const buildRules = () => {
    rulesBuilding = rulesBuilding.then(
      () =>
        new Promise((done) => {
          if (isClosing || !existsSync(rulesBuildScript)) return done();
          let answered = "";
          const building = spawn(process.execPath, [rulesBuildScript, gameFolder, "--json"], { stdio: ["ignore", "pipe", "ignore"] });
          building.stdout.on("data", (chunk) => (answered += chunk));
          building.on("error", () => done());
          building.on("close", () => {
            try {
              const answer = JSON.parse(answered.trim().split("\n").pop());
              live.noteRulesBuild(answer);
              log(answer.is_built ? `The rules built in ${(answer.build_duration_ms / 1000).toFixed(2)} s${answer.written_paths.length === 0 ? ", the same as before" : ""}.` : `The rules didn't build, so the game keeps the rules it has: ${answer.error.message}\n${answer.error.fix}`);
            } catch {
              log("The rules' build answered nothing to read: run npx @zaisma/cli rules build to see why.");
            }
            done();
          });
        }),
    );
  };
  try {
    watcher = watch(gameFolder, { recursive: true }, (eventType, name) => {
      const relative = String(name ?? "").split(sep).join("/");
      if (!relative || relative === LOCAL_FOLDER || relative.startsWith(`${LOCAL_FOLDER}/`) || relative.startsWith(".git/") || relative.startsWith("node_modules/") || relative.endsWith(".DS_Store")) return;
      // Rust's own build folder, and a file half written by the rules' build.
      if (/(^|\/)target\//.test(relative) || relative.endsWith("Cargo.lock") || relative.endsWith(".part")) return;
      if (relative.endsWith(".rs") || relative.endsWith("Cargo.toml")) {
        // Source no page loads: the game's own rules are built again, and the files that writes are what changes.
        if (!relative.startsWith("rules/")) return;
        isRulesSourceChanged = true;
      } else if (isServerFile(relative)) {
        isServerChanged = true;
        changedServerPaths.add(relative.toLowerCase());
      }
      else changedPaths.add(relative);
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (isRulesSourceChanged) {
          isRulesSourceChanged = false;
          buildRules();
        }
        const wasServerChanged = isServerChanged;
        const isOnlyRulesChanged = [...changedServerPaths].every((changedPath) => changedPath === "zaisma-server/rules.wasm");
        changedServerPaths.clear();
        // A save often goes through a file of the editor's own beside the real one, gone again by now: only the files
        // still there are told, unless every one is gone (files were deleted).
        const named = [...changedPaths].filter((changedPath) => !changedPath.split("/").pop().startsWith(".") && !statSync(join(gameFolder, changedPath), { throwIfNoEntry: false })?.isDirectory());
        const present = named.filter((changedPath) => existsSync(join(gameFolder, changedPath)));
        const paths = present.length > 0 ? present : named;
        isServerChanged = false;
        changedPaths.clear();
        if (wasServerChanged && (!runner || sourceOf(gameFolder) !== runnerSource)) {
          if (isOnlyRulesChanged && runner) void swapRulesInRooms();
          else {
            log("Your game server changed: starting it again.");
            void restartRunner({ isOnlyWhenChanged: true });
          }
        }
        // An open game hears which files, and says what each did; with none open, the dev pages reload at their next ask.
        if (paths.length > 0 && !live.tellFiles(paths.map((changedPath) => `/${gameSlug}/${changedPath.split("/").map(encodeURIComponent).join("/")}`))) {
          log("A game file changed: the game reloads.");
          tell("reload");
        }
      }, SLOW_RESTART_MS);
    });
  } catch {
    log("This computer can't watch the folder for changes, so reload the game yourself after a change.");
  }

  // --- Start everything ---
  // On the network each port takes both: a connection that opens with TLS's handshake (its first byte, 0x16) goes to HTTPS with the
  // bench's certificate, any other to plain http, so this computer keeps http://localhost and a phone that asks for HTTPS gets it.
  const secureServers = [];
  const fronts = [];
  const frontFor = (server) => {
    if (!certificate) return server;
    const secure = createSecureServer({ cert: certificate.certificatePem, key: certificate.keyPem });
    for (const event of ["request", "upgrade"]) for (const listener of server.listeners(event)) secure.on(event, listener);
    secureServers.push(secure);
    const front = createSocketServer((socket) => {
      socket.once("data", (firstChunk) => {
        socket.pause();
        socket.unshift(firstChunk);
        (firstChunk[0] === 0x16 ? secure : server).emit("connection", socket);
        process.nextTick(() => socket.resume());
      });
      socket.on("error", () => socket.destroy());
    });
    fronts.push(front);
    return front;
  };
  const listen = (server, portNumber) =>
    new Promise((done, failed) => {
      // Taken between the check above and now: said the same way, with what holds it.
      server.once("error", (error) => failed(error?.code === "EADDRINUSE" ? new GameServerError("bad_option", "port", `The bench needs ports ${firstPortNumber} to ${firstPortNumber + 3}, and ${heldPortsText(firstPortNumber, [portNumber])}.`, `Stop it, or start the bench again${isPortGiven ? ` with another first port, like --port ${firstPortNumber + BLOCK_PORT_COUNT}` : ": it picks four free ports itself"}.`) : error));
      server.listen(portNumber, host, () => done());
    });
  const listening = [[benchServer, ports.bench], [gameServer, ports.game], [roomsServer, ports.rooms]].map(([server, portNumber]) => [frontFor(server), portNumber]);
  try {
    for (const [server, portNumber] of listening) await listen(server, portNumber);
  } catch (error) {
    for (const [server] of listening) if (server.listening) server.close();
    watcher?.close();
    throw error;
  }
  // A game with rules in Rust starts on rules built from the source as it is now.
  if (existsSync(join(gameFolder, "rules/Cargo.toml"))) {
    buildRules();
    await rulesBuilding;
  }
  // In line with every later start: a change seen meanwhile (the rules' build just wrote the game server's copy)
  // waits for this start, and never starts a second game server beside it.
  restartChain = restartChain.then(() => startRunner());
  await restartChain;

  const benchUrl = localhostOrigin(ports.bench);
  const networkUrl = networkOrigin;
  return {
    benchUrl,
    gameSiteUrl: localhostOrigin(ports.game),
    roomsUrl: issuerUrl,
    networkUrl,
    gameSlug,
    isGameSlugFromFolder: givenSlug === null,
    benchFolder: localFolder,
    get runnerStartCount() {
      return runnerStartCount;
    },
    async close() {
      isClosing = true;
      clearTimeout(timer);
      watcher?.close();
      live.close();
      await restartChain.catch(() => {});
      await stopRunner();
      for (const front of fronts) front.close();
      await Promise.all([benchServer, gameServer, roomsServer, ...secureServers].map((server) => new Promise((done) => {
        server.close(() => done());
        server.closeAllConnections();
      })));
      for (const client of sockets.clients) client.terminate();
    },
  };
}

/** The bench's QR code for a phone, drawn with half blocks so two rows of modules take one line of the terminal. */
export function terminalQr(text) {
  const modules = qrCodeModules(text);
  const marginModuleCount = 2;
  const sideModuleCount = modules.length + marginModuleCount * 2;
  const dark = (columnIndex, rowIndex) => modules[rowIndex - marginModuleCount]?.[columnIndex - marginModuleCount] === true;
  const lines = [];
  for (let rowIndex = 0; rowIndex < sideModuleCount; rowIndex += 2) {
    let line = "";
    for (let columnIndex = 0; columnIndex < sideModuleCount; columnIndex++) {
      const top = dark(columnIndex, rowIndex);
      const bottom = dark(columnIndex, rowIndex + 1);
      line += top && bottom ? "█" : top ? "▀" : bottom ? "▄" : " ";
    }
    lines.push(line);
  }
  // Dark modules print as the terminal's own light on dark, so the code is drawn inverted on a white block.
  return lines.map((line) => [...line].map((each) => ({ "█": " ", "▀": "▄", "▄": "▀", " ": "█" })[each]).join("")).join("\n");
}
