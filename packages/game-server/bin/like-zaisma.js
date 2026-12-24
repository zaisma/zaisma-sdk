// play-locally's game server held to Zaisma's rooms: the limits a copy of the game server has there, measured here, with
// the same lines in its logs and the same ending when it goes past one, so a game server that fails on Zaisma fails on
// the developer's computer first. The Node runner on a developer's own server has none of this: it's theirs to size.
//
// - Memory: a copy has 128 MB, its data files included (read whole as it starts). Over it, the copy starts again empty.
// - CPU: 50 ms a call, a real-time room's ticks 30 to a call sharing 1.5 s, and 5 s for a start; 20 calls over theirs in
//   a minute stop the game server, and Cloudflare stops a call at about 2 s. (The top level's 1 s as the code loads isn't
//   held here: Shieldbreak's took 1.3 s on a Mac and started on Zaisma.)
// - Modules: only the game server's own files, by relative path: no Node modules and no packages left unbundled.
//
// CPU here is the CPU a handler takes before its first await, on this computer: close to what Cloudflare measures, not exact.
// It's the game server's own thread's time, never the wall clock, so it holds while several players' tabs share this computer.
import { isBuiltin } from "node:module";
import { readFileSync, realpathSync } from "node:fs";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import { CALL_STOP_CPU_DURATION_MS, CALL_STOPPED_TEXT, CPU_WARNING_DURATION_MS, CPU_WARNING_PCT, FAILURE_COUNT, FAILURE_WINDOW_MS, GAME_SERVER_LIMITS, GAME_SERVER_STOPPED_TEXT, GROUPED_TICK_COUNT, LONG_PIECE_CPU_DURATION_MS, longPieceText, MEMORY_WARNING_SIZE_BYTES, OVER_BUDGET_CALL_COUNT, OVER_BUDGET_WINDOW_MS, overBudgetText } from "../src/internal.ts";

/** Handlers whose call starts a copy or a room's game server: prepareCopy, setup and onRestored, and the first join and a real-time room's first tick after the last two. */
const START_HANDLER_NAMES = new Set(["prepareCopy", "setup", "onRestored"]);
/** What runs in the call that carries a real-time room's next tick, sharing its CPU: its players' input and their views. */
const TICK_CALL_HANDLER_NAMES = new Set(["onMessage", "onBytes", "stateView"]);
/** Handlers given a room that may only read: it can't end the room. */
const READ_ONLY_HANDLER_NAMES = new Set(["canJoin", "stateView", "onChat"]);

/** This thread's CPU so far, in ms: the garbage collector's threads don't count where Node can tell them apart (24 and later). */
function threadCpuMs() {
  const used = typeof process.threadCpuUsage === "function" ? process.threadCpuUsage() : process.cpuUsage();
  return (used.user + used.system) / 1000;
}
/** Who calls outside rooms (onRequest, onSchedule, onWebhook) count as: one place, as the game's own object on Zaisma. */
const OUTSIDE_ROOMS = "outside_rooms";

/**
 * A fresh copy of the game server, loaded as Zaisma's rooms load one: its modules are zaisma-server/ (or the one
 * zaisma-server.js) and nothing else, an import of anything else failing as it does there, a .json file's import giving its
 * data and a .wasm file's a WebAssembly.Module. Each copy has modules of its own, so what one kept in its variables is gone
 * in the next, and an old copy's memory is freed once nothing holds it. Needs Node's --experimental-vm-modules.
 */
export async function loadCopy(entryFile) {
  const realEntry = realpathSync(entryFile);
  const folder = dirname(realEntry);
  const isFolder = realEntry.endsWith(`${sep}index.js`) && folder.endsWith(`${sep}zaisma-server`);
  const modules = new Map();
  const isOwn = (path) => (isFolder ? path.startsWith(folder + sep) : path === realEntry);
  const moduleOf = (path) => {
    if (modules.has(path)) return modules.get(path);
    const identifier = pathToFileURL(path).href;
    const kind = extname(path).toLowerCase();
    let made;
    if (kind === ".wasm") made = new vm.SyntheticModule(["default"], function () { this.setExport("default", new WebAssembly.Module(readFileSync(path))); }, { identifier });
    else if (kind === ".json") made = new vm.SyntheticModule(["default"], function () { this.setExport("default", JSON.parse(readFileSync(path, "utf8"))); }, { identifier });
    else {
      made = new vm.SourceTextModule(readFileSync(path, "utf8"), {
        identifier,
        initializeImportMeta: (meta) => void (meta.url = identifier),
        importModuleDynamically: async (specifier) => {
          const imported = linked(specifier, path);
          await imported.link(link);
          await imported.evaluate();
          return imported;
        },
      });
    }
    modules.set(path, made);
    return made;
  };
  const linked = (specifier, fromPath) => {
    const fromName = fromPath.slice(folder.length + 1);
    const isRelative = specifier.startsWith("./") || specifier.startsWith("../");
    if (isRelative) {
      const path = resolve(dirname(fromPath), specifier.split(/[?#]/)[0]);
      let realPath = null;
      try {
        realPath = realpathSync(path);
      } catch {
        // Not there: refused below, as Zaisma's rooms refuse a module they don't have.
      }
      if (realPath && isOwn(realPath)) return moduleOf(realPath);
    }
    const why = isBuiltin(specifier)
      ? "Zaisma's rooms run your game server without Node's modules: use what every browser has (fetch, crypto, TextEncoder, setTimeout) and room.readDataFile for files"
      : isRelative
        ? `only the game server's own files load on Zaisma's rooms (${isFolder ? "zaisma-server/" : "the one zaisma-server.js"})`
        : "packages from npm aren't installed on Zaisma's rooms: bundle them into the game server (npx esbuild server.ts --format=esm --bundle --outfile=zaisma-server.js)";
    throw new Error(`No such module "${specifier}", imported from ${fromName}: ${why}.`);
  };
  const link = (specifier, referencing) => linked(specifier, fileURLToPath(referencing.identifier));
  const entry = moduleOf(realEntry);
  await entry.link(link);
  await entry.evaluate();
  return entry.namespace.default;
}

/** The WebAssembly memories the game server made or got from its modules, which Node counts in no figure of its own. */
const webAssemblyMemories = new Set();

/**
 * Notes every WebAssembly memory the game server makes, its modules' exported ones included, so memorySizeBytes counts
 * them as Cloudflare counts a copy's. Called once, before the game server is imported.
 */
export function countWebAssemblyMemories() {
  const keep = (memory) => webAssemblyMemories.add(new WeakRef(memory));
  const keepExported = (instance) => {
    for (const exported of Object.values(instance?.exports ?? {})) if (exported instanceof WebAssembly.Memory) keep(exported);
    return instance;
  };
  const NodeMemory = WebAssembly.Memory;
  WebAssembly.Memory = class extends NodeMemory {
    constructor(...memoryArguments) {
      super(...memoryArguments);
      keep(this);
    }
  };
  const NodeInstance = WebAssembly.Instance;
  WebAssembly.Instance = class extends NodeInstance {
    constructor(...instanceArguments) {
      super(...instanceArguments);
      keepExported(this);
    }
  };
  for (const name of ["instantiate", "instantiateStreaming"]) {
    const nodeInstantiate = WebAssembly[name];
    if (typeof nodeInstantiate !== "function") continue;
    WebAssembly[name] = (...instantiateArguments) => nodeInstantiate(...instantiateArguments).then((made) => (keepExported(made instanceof NodeInstance ? made : made.instance), made));
  }
}

function webAssemblyMemorySizeBytes() {
  let sizeBytes = 0;
  for (const reference of webAssemblyMemories) {
    const memory = reference.deref();
    if (memory) sizeBytes += memory.buffer.byteLength;
    else webAssemblyMemories.delete(reference);
  }
  return sizeBytes;
}

/** How long what was in use after a clean-up is said again, where the game server is near its memory and not past it. */
const MEMORY_KEPT_DURATION_MS = 60_000;
let cleanedUp = { sizeBytes: 0, atMs: -Infinity };
/**
 * The game server's memory now, without what the runner itself held before loading it (baselineBytes): the JavaScript
 * heap, every ArrayBuffer and its WebAssembly memories, as Cloudflare counts a copy's. Much of what looks near its
 * memory is garbage nobody has collected yet, which Cloudflare collects before it runs out: it's collected here first,
 * so what's said is what's in use. Near its memory that's once a minute, and past it every time; under that a game never
 * pauses for it.
 */
export function memorySizeBytes(baselineBytes) {
  const measure = () => {
    const usage = process.memoryUsage();
    return Math.max(0, usage.heapUsed + usage.arrayBuffers + webAssemblyMemorySizeBytes() - baselineBytes);
  };
  const sizeBytes = measure();
  if (sizeBytes < MEMORY_WARNING_SIZE_BYTES || typeof globalThis.gc !== "function") return sizeBytes;
  if (sizeBytes <= GAME_SERVER_LIMITS.maximumMemorySizeBytes && performance.now() - cleanedUp.atMs < MEMORY_KEPT_DURATION_MS) return cleanedUp.sizeBytes;
  globalThis.gc();
  cleanedUp = { sizeBytes: measure(), atMs: performance.now() };
  return cleanedUp.sizeBytes;
}

/** What the runner holds before the game server loads, for memorySizeBytes. */
export function memoryBaselineBytes() {
  if (typeof globalThis.gc === "function") globalThis.gc();
  const usage = process.memoryUsage();
  return usage.heapUsed + usage.arrayBuffers;
}

/**
 * The game server with each handler timed against Zaisma's CPU, per room: print gets each line its logs would have
 * (level and text), and onStart is told after each start, when its memory is worth a look. A room whose game server
 * goes past its limits ends as on Zaisma, with what its players are told there. Each place's calls are counted for the
 * bench's numbers: the answer's NUMBERS function gives them, and its MARK_STARTING one makes a state's next join and next tick a start's.
 */
export function heldToZaismaLimits(gameServer, { print, onStart = () => {}, nowMs = () => Date.now(), cpuMs = threadCpuMs }) {
  const isRealTime = gameServer.ticksPerSec !== undefined;
  /** How long a call's worth of ticks lasts: a group also closes by time, for a real-time room with no onTick. */
  const tickGroupDurationMs = isRealTime ? (GROUPED_TICK_COUNT * 1000) / gameServer.ticksPerSec : 0;
  /**
   * By room code (or OUTSIDE_ROOMS): its tick group, its calls over budget, its stops, and whether it ended. A place's
   * numbers outlast its room, so it only refers to it: held here, every room ever opened would stay in memory.
   */
  const places = new Map();
  /** States whose next tick is a start's, and those whose next join is (setup or onRestored gave or had them). */
  const untickedStates = new WeakSet();
  const unjoinedStates = new WeakSet();
  const noteStarting = (state) => {
    if (state === null || typeof state !== "object") return;
    untickedStates.add(state);
    unjoinedStates.add(state);
  };
  const placeOf = (key) => {
    if (!places.has(key)) places.set(key, { tickCount: 0, tickDurationMs: 0, tickGroupStartedAtMs: nowMs(), overBudgetAtMs: [], failedAtMs: [], hasEnded: false, roomReference: null, numbers: emptyNumbers() });
    return places.get(key);
  };
  const roomOf = (handlerArguments) => handlerArguments.find((given) => given !== null && typeof given === "object" && typeof given.roomCode === "string" && typeof given.end === "function") ?? null;
  // A read-only handler's room (canJoin, stateView, onChat) can't end: the room ends through the one its other handlers had.
  const end = (place, room) => {
    place.hasEnded = true;
    try {
      (place.roomReference?.deref() ?? room)?.end(GAME_SERVER_STOPPED_TEXT);
    } catch {
      // Already ending.
    }
  };
  const overBudget = (place, room) => {
    const atMs = nowMs();
    place.overBudgetAtMs = place.overBudgetAtMs.filter((earlierAtMs) => atMs - earlierAtMs < OVER_BUDGET_WINDOW_MS);
    place.overBudgetAtMs.push(atMs);
    place.numbers.overCpuCallCount++;
    if (place.overBudgetAtMs.length < OVER_BUDGET_CALL_COUNT || !room || place.hasEnded) return;
    print("error", overBudgetText(place.overBudgetAtMs.length));
    place.overBudgetAtMs = [];
    end(place, room);
  };
  const stopped = (place, room) => {
    print("error", `Zaisma: ${CALL_STOPPED_TEXT}`);
    place.numbers.stoppedCount++;
    const atMs = nowMs();
    place.failedAtMs = [...place.failedAtMs.filter((earlierAtMs) => atMs - earlierAtMs < FAILURE_WINDOW_MS), atMs];
    if (place.failedAtMs.length >= FAILURE_COUNT && room && !place.hasEnded) end(place, room);
  };
  // Whether the log said a call came near its CPU yet: once, as Zaisma tells a version's developer once.
  let isCpuWarned = false;
  /** One call's CPU against what Zaisma gives it. */
  const measured = (handlerName, handlerArguments, isStartCall, durationMs) => {
    if (!isStartCall && !isCpuWarned && durationMs >= CPU_WARNING_DURATION_MS) {
      isCpuWarned = true;
      print("warn", `Zaisma: ${handlerName} took ${Math.round(durationMs)} ms of CPU, past ${CPU_WARNING_PCT}% of the ${GAME_SERVER_LIMITS.maximumCallCpuDurationMs} ms a call has. When ${OVER_BUDGET_CALL_COUNT} of a room's calls in a minute go past it, the match ends, on Zaisma too: spread big work over several ticks and cache what doesn't change.`);
    }
    const room = roomOf(handlerArguments);
    const place = placeOf(room ? room.roomCode : OUTSIDE_ROOMS);
    if (room && !READ_ONLY_HANDLER_NAMES.has(handlerName) && place.roomReference?.deref() !== room) place.roomReference = new WeakRef(room);
    const numbers = place.numbers;
    numbers.callCount++;
    numbers.cpuDurationMs += durationMs;
    if (durationMs > numbers.slowestCallCpuDurationMs) {
      numbers.slowestCallCpuDurationMs = durationMs;
      numbers.slowestCallHandlerName = handlerName;
    }
    if (place.hasEnded) return;
    if (isStartCall) {
      if (durationMs > GAME_SERVER_LIMITS.maximumStartCpuDurationMs) stopped(place, room);
      return;
    }
    if (handlerName === "onTick" || (isRealTime && TICK_CALL_HANDLER_NAMES.has(handlerName))) {
      // A call's worth of ticks gone by (a room with no onTick counts none): the next group starts from nothing, as live.
      if (place.tickCount === 0 && place.tickDurationMs > 0 && nowMs() - place.tickGroupStartedAtMs >= tickGroupDurationMs) {
        const isOver = place.tickDurationMs > GROUPED_TICK_COUNT * GAME_SERVER_LIMITS.maximumCallCpuDurationMs;
        place.tickDurationMs = 0;
        if (isOver) overBudget(place, room);
        if (place.hasEnded) return;
      }
      if (place.tickCount === 0 && place.tickDurationMs === 0) place.tickGroupStartedAtMs = nowMs();
      place.tickDurationMs += durationMs;
      if (handlerName === "onTick") place.tickCount++;
      if (place.tickDurationMs > CALL_STOP_CPU_DURATION_MS) {
        place.tickCount = 0;
        place.tickDurationMs = 0;
        return stopped(place, room);
      }
      if (place.tickCount < GROUPED_TICK_COUNT) return;
      const isOver = place.tickDurationMs > GROUPED_TICK_COUNT * GAME_SERVER_LIMITS.maximumCallCpuDurationMs;
      place.tickCount = 0;
      place.tickDurationMs = 0;
      if (isOver) overBudget(place, room);
      return;
    }
    if (durationMs > CALL_STOP_CPU_DURATION_MS) stopped(place, room);
    else if (durationMs > GAME_SERVER_LIMITS.maximumCallCpuDurationMs) overBudget(place, room);
  };
  /** Runs a prepareCopy written as a generator to its end, and says so once when it held everything up in one go. */
  const prepared = (answer, startedAtCpuMs) => {
    const isInPieces = typeof answer?.next === "function" && typeof answer[Symbol.iterator] === "function";
    let longestPieceMs = 0;
    let pieceStartedAtCpuMs = startedAtCpuMs;
    for (let isDone = false; !isDone; pieceStartedAtCpuMs = cpuMs()) {
      isDone = !isInPieces || Boolean(answer.next().done);
      longestPieceMs = Math.max(longestPieceMs, cpuMs() - pieceStartedAtCpuMs);
    }
    if (longestPieceMs >= LONG_PIECE_CPU_DURATION_MS) print("warn", longPieceText(longestPieceMs, isInPieces));
    return isInPieces ? undefined : answer;
  };
  const held = {};
  for (const name of Object.keys(gameServer)) {
    const given = gameServer[name];
    if (typeof given !== "function") {
      held[name] = given;
      continue;
    }
    held[name] = function (...handlerArguments) {
      const state = handlerArguments[0];
      const startingOf = name === "onTick" ? untickedStates : name === "onJoin" ? unjoinedStates : null;
      const isFirstAfterStart = startingOf !== null && state !== null && typeof state === "object" && startingOf.has(state);
      if (isFirstAfterStart) startingOf.delete(state);
      const isStart = START_HANDLER_NAMES.has(name);
      const cpuStartedAtMs = cpuMs();
      let answer;
      try {
        answer = name === "prepareCopy" ? prepared(given.apply(gameServer, handlerArguments), cpuStartedAtMs) : given.apply(gameServer, handlerArguments);
      } catch (error) {
        measured(name, handlerArguments, isStart || isFirstAfterStart, cpuMs() - cpuStartedAtMs);
        throw error;
      }
      // A start often awaits its data files before it builds from them: its CPU counts until it settles (other rooms' calls
      // meanwhile count too, which only errs high on a budget of seconds). Any other call counts until its first await.
      if ((isStart || isFirstAfterStart) && answer && typeof answer.then === "function") answer.then(() => measured(name, handlerArguments, true, cpuMs() - cpuStartedAtMs), () => {});
      else measured(name, handlerArguments, isStart || isFirstAfterStart, cpuMs() - cpuStartedAtMs);
      if (isStart) {
        if (name === "onRestored") noteStarting(handlerArguments[0]);
        if (name === "setup") {
          if (answer && typeof answer.then === "function") answer = answer.then((state) => (noteStarting(state), state));
          else noteStarting(answer);
        }
      }
      if (isStart || isFirstAfterStart) {
        if (answer && typeof answer.then === "function") answer.then(onStart, () => {});
        else onStart();
      }
      return answer;
    };
  }
  Object.defineProperty(held, NUMBERS, { value: () => new Map([...places].map(([key, place]) => [key, { ...place.numbers }])) });
  Object.defineProperty(held, MARK_STARTING, { value: noteStarting });
  return held;
}

/** How a held game server's calls went, by room code (OUTSIDE_ROOMS for requests, schedules and webhooks): see heldToZaismaLimits. */
export const NUMBERS = Symbol("numbers");
/** Makes a state's next join and next tick a start's, as the first of each in a fresh copy are on Zaisma: see heldToZaismaLimits. */
export const MARK_STARTING = Symbol("markStarting");
export { OUTSIDE_ROOMS };

/** A place's calls: how many, their CPU, the slowest and its handler, those past their CPU and those stopped. */
export function emptyNumbers() {
  return { callCount: 0, cpuDurationMs: 0, slowestCallCpuDurationMs: 0, slowestCallHandlerName: null, overCpuCallCount: 0, stoppedCount: 0 };
}
