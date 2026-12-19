// The game server of the local bench (local-play.js), as a process of its own: a change to the game server's files
// stops this process (every room saves first) and starts a new one, so the new code is read from scratch.
// Not a command: local-play.js starts it with one JSON argument and hears ZAISMA_LOCAL_RUNNER_READY when it listens.
//
// The game server runs here as a copy of it runs on Zaisma's rooms (like-zaisma.js), and a copy can start again as one does
// there, when it goes over its memory or the bench is asked to: the rooms and their players stay, what the copy kept in
// its own variables is gone, and each room carries on from its state (a real-time room's as of its last copy, taken
// every STATE_COPY_INTERVAL_MS), with no onRestored.
import { renameSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { GAME_SERVER_LIMITS, MEMORY_RESTART_STOP_COUNT, MEMORY_RESTART_WINDOW_MS, MEMORY_WARNING_PCT, ROOM_LIMITS, ROOM_MESSAGE_LIMITS, STATE_COPY_INTERVAL_MS, checkRoomData, copyStartedAgainText, isRoomCode, relay, restoreInfoOf } from "../src/internal.ts";
import { localDatabase, preloadDataFiles } from "./node-parts.js";
import { startServer } from "./node.js";
import { MARK_STARTING, NUMBERS, countWebAssemblyMemories, emptyNumbers, heldToZaismaLimits, loadCopy, memoryBaselineBytes, memorySizeBytes } from "./like-zaisma.js";
import { startServerCost } from "./server-cost.js";

// How startServer hands this runner its way to send room messages as the developer, and its rooms (node.js).
const LOCAL_BENCH = Symbol.for("zaisma.localBench");
const LOCAL_BENCH_ROOM_MESSAGE = Symbol.for("zaisma.localBenchRoomMessage");
const LOCAL_BENCH_VERSION_UPDATE = Symbol.for("zaisma.localBenchVersionUpdate");
const LOCAL_BENCH_IDLE_OFF = Symbol.for("zaisma.localBenchIdleOff");
const LOCAL_BENCH_ROOMS = Symbol.for("zaisma.localBenchRooms");
// Where @zaisma/engine's game server code leaves its way to swap a game's rules into every room as it runs.
const ENGINE_RULES_SWAP = Symbol.for("zaisma.engineRulesSwap");
// How startServer hands this runner how playing in its rooms went (node.js).
const LOCAL_BENCH_RELIABILITY = Symbol.for("zaisma.localBenchReliability");

const SERVER_COST_KEPT_INTERVAL_MS = 30_000;
/** Half a second of CPU: a room or two, played. Less would put one start's cost in place of a match's. */
const LEAST_KEPT_CPU_DURATION_MS = 500;

const config = JSON.parse(process.argv[2] ?? "{}");
try {
  // Said plainly before anything listens: the runner's own listen error would end this process with a stack trace.
  await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", (error) => reject(error?.code === "EADDRINUSE" ? new Error(`Port ${config.port} is already in use, so your game server can't start. Stop what's using it, or start the bench with another --port.`) : error));
    probe.listen(config.port, () => probe.close(resolve));
  });
  let gameServer = relay;
  let checkMemory = () => {};
  let copyAgain = async () => ({ roomCount: 0 });
  let numbersNow = () => null;
  let copyStates = () => {};
  let serverCost = null;
  let running = null;
  // Whether the game server runs rooms: one that only answers requests, schedules or webhooks has no setup (a bot match then waits for no room).
  let hasRooms = true;
  if (config.entry) {
    serverCost = startServerCost(config.entry);
    countWebAssemblyMemories();
    // What the runner holds that isn't the copy's: what it held before the first copy loaded, and then what each copy that
    // started again left behind. Node keeps a module's code and variables for as long as the process runs, however it was loaded,
    // so an old copy's memory stays here, where on Zaisma it's gone: each copy is measured from where it started.
    let baselineBytes = memoryBaselineBytes();
    const dataFileSizeBytes = preloadDataFiles(config.dataFolder);
    const print = (level, text) => (level === "error" ? console.error(text) : console.warn(text));
    // Said as Zaisma's rooms say a game server that fails to load.
    const load = () => {
      serverCost?.startingBegins();
      return loadCopy(config.entry)
        .catch((error) => {
          throw new Error(`Zaisma: the game server didn't start: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
        })
        .finally(() => serverCost?.startingEnds());
    };
    let first = await load();
    hasRooms = !first || typeof first !== "object" || typeof first.setup === "function";
    if (!first || typeof first !== "object") gameServer = first;
    else {
      const isRealTime = first.ticksPerSec !== undefined;
      // On Zaisma a copy holds this many rooms, and each copy has the memory. The rooms here run in one copy, so it has that
      // much for every copy they'd be on there: 4 rooms to a copy share 128 MB, and a fifth room brings 128 MB more.
      const roomCountPerCopy = first.maximumRoomCountPerCopy ?? ROOM_LIMITS.defaultMaximumRoomCountPerCopy;
      // The copy running now: its game server held to Zaisma's limits, its number and when it started.
      let copy = null;
      let copyCount = 0;
      const startCopy = (loaded) => {
        copy = { held: heldToZaismaLimits(loaded, { print, onStart: () => setImmediate(() => checkMemory()) }), copyNumber: ++copyCount, startedAt: new Date().toISOString(), isStartingAgain: false };
      };
      startCopy(first);
      // The rooms' calls reach whichever copy runs now, through handlers that stay the same for the rooms.
      gameServer = Object.fromEntries(Object.entries(first).map(([name, given]) => [name, typeof given === "function" ? (...handlerArguments) => copy.held[name](...handlerArguments) : given]));
      const prepareCopy = gameServer.prepareCopy;
      if (prepareCopy) {
        gameServer.prepareCopy = (...handlerArguments) => {
          serverCost?.startingBegins();
          try {
            return prepareCopy(...handlerArguments);
          } finally {
            serverCost?.startingEnds();
          }
        };
      }
      // Held by nothing from here, so a copy that starts again frees the first one's memory.
      first = null;
      // A real-time room's last copy of its state, as JSON, by room code; and each room's calls in copies that started again since.
      const lastCopies = new Map();
      let copiedAtMs = Date.now();
      // The most the game server held since the bench started, and whether its logs said it passed MEMORY_WARNING_PCT yet.
      let peakMemorySizeBytes = 0;
      let isMemoryWarned = false;
      const maximumMemorySizeBytes = () => GAME_SERVER_LIMITS.maximumMemorySizeBytes * Math.max(1, Math.ceil(roomsNow().size / roomCountPerCopy));
      const measureMemory = () => {
        const sizeBytes = memorySizeBytes(baselineBytes + keptCopyBytes());
        peakMemorySizeBytes = Math.max(peakMemorySizeBytes, sizeBytes);
        const maximumSizeBytes = maximumMemorySizeBytes();
        if (!isMemoryWarned && sizeBytes >= (maximumSizeBytes * MEMORY_WARNING_PCT) / 100 && sizeBytes <= maximumSizeBytes) {
          isMemoryWarned = true;
          print("warn", `Zaisma: the game server holds ${Math.round(sizeBytes / 1024 / 1024)} MB, past ${MEMORY_WARNING_PCT}% of its ${maximumSizeBytes / 1024 / 1024} MB. Past it, its copy starts again, empty, on Zaisma too. Keep less in memory: load only what a match uses, cap lists and caches.`);
        }
        return sizeBytes;
      };
      const earlierNumbers = new Map();
      const keptCopyBytes = () => [...lastCopies.values()].reduce((sum, text) => sum + text.length, 0);
      const roomsNow = () => running?.[LOCAL_BENCH_ROOMS] ?? new Map();
      const stateText = (state) => {
        try {
          return JSON.stringify(state);
        } catch {
          return undefined;
        }
      };
      copyStates = () => {
        if (!isRealTime) return;
        const rooms = roomsNow();
        for (const code of lastCopies.keys()) if (!rooms.has(code)) lastCopies.delete(code);
        for (const [code, room] of rooms) {
          const text = stateText(room.core.state);
          if (text !== undefined) lastCopies.set(code, text);
        }
        copiedAtMs = Date.now();
      };
      numbersNow = () => {
        const places = new Map([...earlierNumbers].map(([key, numbers]) => [key, { ...numbers }]));
        for (const [key, numbers] of copy.held[NUMBERS]()) places.set(key, addNumbers(places.get(key) ?? emptyNumbers(), numbers));
        return { copyNumber: copy.copyNumber, startedAt: copy.startedAt, memorySizeBytes: measureMemory(), peakMemorySizeBytes, maximumMemorySizeBytes: maximumMemorySizeBytes(), copyNumbers: Object.fromEntries(copy.held[NUMBERS]()), places: Object.fromEntries(places) };
      };
      /** Starts the copy again, as Zaisma's rooms do: line is what its logs say. Answers how many rooms carried on. */
      copyAgain = async (line, level) => {
        const oldCopyBytes = memorySizeBytes(baselineBytes + keptCopyBytes());
        const loaded = await load();
        const rooms = roomsNow();
        for (const [code, room] of rooms) {
          // A real-time room goes back to its last copy (the room's state as it starts, when it has none yet); a turn-based
          // room's state comes with each call on Zaisma, so it keeps it. Either way it comes as data, as it crosses there.
          const text = isRealTime ? (lastCopies.get(code) ?? stateText(room.core.state)) : stateText(room.core.state);
          if (text !== undefined) room.core.state = JSON.parse(text);
        }
        for (const [key, numbers] of copy.held[NUMBERS]()) earlierNumbers.set(key, addNumbers(earlierNumbers.get(key) ?? emptyNumbers(), numbers));
        startCopy(loaded);
        if (isRealTime) for (const room of rooms.values()) copy.held[MARK_STARTING](room.core.state);
        print(level, line);
        globalThis.gc?.();
        // The old copy stays in Node's memory: what it held beyond the rooms' states and the data files (which the new copy has too) joins the baseline.
        const stateBytes = [...rooms.values()].reduce((sum, room) => sum + (stateText(room.core.state)?.length ?? 0), 0);
        baselineBytes += Math.max(0, oldCopyBytes - stateBytes - dataFileSizeBytes);
        return { roomCount: rooms.size };
      };
      /** After a restart for memory, as Zaisma's rooms do: each room's onRestored hears why, its players all still here. */
      const tellRestarted = () => {
        const nowMs = Date.now();
        for (const room of roomsNow().values()) room.core.restartedCopy(restoreInfoOf(isRealTime ? copiedAtMs : nowMs, nowMs, null, false, null, "out_of_memory"));
      };
      let memoryRestartsAtMs = [];
      checkMemory = () => {
        if (copy.isStartingAgain) return;
        const sizeBytes = measureMemory();
        if (sizeBytes <= maximumMemorySizeBytes()) return;
        copy.isStartingAgain = true;
        const nowMs = Date.now();
        memoryRestartsAtMs = [...memoryRestartsAtMs.filter((atMs) => nowMs - atMs < MEMORY_RESTART_WINDOW_MS), nowMs];
        if (memoryRestartsAtMs.length >= MEMORY_RESTART_STOP_COUNT) {
          console.error(copyStartedAgainText(sizeBytes));
          console.error(`Your game server went over its memory ${memoryRestartsAtMs.length} times within ${MEMORY_RESTART_WINDOW_MS / 60_000} minutes, so the bench stopped it, as Zaisma's rooms end the match. Fix it and save a game server file to start it again.`);
          void stop(1);
          return;
        }
        void copyAgain(copyStartedAgainText(sizeBytes), "error").then(tellRestarted).catch((error) => {
          console.error(error instanceof Error ? error.message : String(error));
          void stop(1);
        });
      };
    }
  }
  running = startServer({
    [LOCAL_BENCH]: true,
    gameServer,
    gameSlug: config.gameSlug,
    port: config.port,
    origins: [config.origin],
    issuerUrl: config.issuerUrl,
    database: localDatabase(config.databaseFile),
    roomStateFile: config.roomStateFile,
    // room.readDataFile reads the game server's data files from its folder, as on Zaisma's rooms.
    dataFolder: config.dataFolder,
    // onPurchase and onRefund hear purchases through the stand-in developer API on the bench's rooms.
    zaismaKey: config.zaismaKey,
    developerApiUrl: config.developerApiUrl,
  });
  let stopping = null;
  /** The split kept for the upload command, which sends it with the version; nothing's written before there's enough to say. */
  const keepServerCost = () => {
    const measured = config.serverCostFile ? serverCost?.read() : null;
    if (!measured || measured.measuredCpuDurationMs < LEAST_KEPT_CPU_DURATION_MS) return;
    const kept = { measured_at: new Date().toISOString(), parts: measured.parts.map((part) => ({ part_name: part.partName, cpu_duration_ms: Math.round(part.cpuDurationMs), memory_size_bytes: part.memorySizeBytes })) };
    try {
      writeFileSync(`${config.serverCostFile}.new`, JSON.stringify(kept));
      renameSync(`${config.serverCostFile}.new`, config.serverCostFile);
    } catch {
      // A folder that can't be written: the upload goes without it.
    }
  };
  setInterval(keepServerCost, SERVER_COST_KEPT_INTERVAL_MS).unref();
  const stop = (exitCode = 0) => (keepServerCost(), stopping ??= running.close().then(() => process.exit(exitCode)));
  setInterval(() => {
    copyStates();
    checkMemory();
  }, STATE_COPY_INTERVAL_MS).unref();
  for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => stop());
  // The bench holds this pipe open while it runs: when it ends, however it ended, this game server stops too (rooms save first).
  process.stdin.once("close", () => stop());
  // The bench's asks come as JSON lines on the same pipe, { askNumber, askKind, message, roomCode }, each answered on a line of its own:
  // a room message (askKind room_message), the copy starting again (copy_restart), a version published (version_update), a game's rules built again (rules_swap), or how the game server's calls went (numbers).
  const answers = {
    room_message: (asked) => {
      const checked = checkRoomData(asked?.message, ROOM_MESSAGE_LIMITS.maximumRoomMessageSizeBytes);
      const roomCode = typeof asked?.roomCode === "string" && isRoomCode(asked.roomCode) ? asked.roomCode : null;
      if (!checked.isValid || asked.message === null) throw new Error("message isn't plain JSON of up to 16 KB.");
      return running[LOCAL_BENCH_ROOM_MESSAGE](checked.checkedData, roomCode);
    },
    copy_restart: () => copyAgain(copyStartedAgainText(null), "warn"),
    idle_check_off: (asked) => (typeof asked?.playerId === "string" ? (running[LOCAL_BENCH_IDLE_OFF](asked.playerId), { isOff: true }) : { isOff: false }),
    version_update: (asked) => running[LOCAL_BENCH_VERSION_UPDATE](["next_match", "at_once"].includes(asked.matchUpdateMode) ? asked.matchUpdateMode : "now", asked.isReloading === true),
    numbers: () => ({ numbers: numbersNow(), serverCost: serverCost?.read() ?? null, roomReliability: running?.[LOCAL_BENCH_RELIABILITY]?.() ?? null, hasRooms }),
    // The bench's test hook: a room's state as the game server holds it now, as JSON text (null when it isn't plain JSON), and who's playing.
    room_state: (asked) => {
      const room = typeof asked?.roomCode === "string" && isRoomCode(asked.roomCode) ? running?.[LOCAL_BENCH_ROOMS]?.get(asked.roomCode) : null;
      if (!room) return { isFound: false };
      let stateText = null;
      try {
        stateText = JSON.stringify(room.core.state) ?? null;
      } catch {
        stateText = null;
      }
      return { isFound: true, stateText, isEnded: room.core.ended, players: [...room.core.players.values()].map((player) => ({ player_id: player.id, name: player.name, player_kind: player.kind })) };
    },
    // A game's rules in Rust built again (@zaisma/engine): swapped into every room as it runs, where the engine can.
    rules_swap: async (asked) => {
      const swap = globalThis[ENGINE_RULES_SWAP];
      if (typeof swap !== "function" || typeof asked?.rulesBase64 !== "string") return { is_swapped: false, swapped_room_count: 0, reason: "This game server runs no rules in Rust." };
      return await swap(Buffer.from(asked.rulesBase64, "base64"));
    },
  };
  let rest = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    rest += chunk;
    const lines = rest.split("\n");
    rest = lines.pop();
    for (const line of lines) {
      let asked;
      try {
        asked = JSON.parse(line);
      } catch {
        continue;
      }
      const answer = Object.hasOwn(answers, asked?.askKind) ? answers[asked.askKind] : () => { throw new Error("No such ask."); };
      void Promise.resolve().then(() => answer(asked)).then(
        (answered) => console.log(`ZAISMA_LOCAL_RUNNER_ANSWER ${JSON.stringify({ askNumber: asked.askNumber, ...answered })}`),
        (error) => console.log(`ZAISMA_LOCAL_RUNNER_ANSWER ${JSON.stringify({ askNumber: asked.askNumber, errorMessage: error instanceof Error ? error.message : String(error) })}`),
      );
    }
  });
  process.stdin.resume();
  const isListening = () => console.log("ZAISMA_LOCAL_RUNNER_READY");
  if (running.httpServer.listening) isListening();
  else running.httpServer.once("listening", isListening);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

/** Two counts of a place's calls as one. */
function addNumbers(first, second) {
  const isSecondSlower = second.slowestCallCpuDurationMs > first.slowestCallCpuDurationMs;
  return {
    callCount: first.callCount + second.callCount,
    cpuDurationMs: first.cpuDurationMs + second.cpuDurationMs,
    slowestCallCpuDurationMs: isSecondSlower ? second.slowestCallCpuDurationMs : first.slowestCallCpuDurationMs,
    slowestCallHandlerName: isSecondSlower ? second.slowestCallHandlerName : first.slowestCallHandlerName,
    overCpuCallCount: first.overCpuCallCount + second.overCpuCallCount,
    stoppedCount: first.stoppedCount + second.stoppedCount,
  };
}
