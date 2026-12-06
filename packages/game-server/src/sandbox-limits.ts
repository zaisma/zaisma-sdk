import { GAME_SERVER_LIMITS } from "./room.ts";

/**
 * How Zaisma's rooms hold a game server to its limits, and what its logs say when it goes past one. Zaisma's rooms
 * (apps/rooms) and play-locally's runner (bin/like-zaisma.js) share these, so a game server that fails on Zaisma fails
 * the same way on the developer's computer first, with the same line in its logs.
 */

/** A real-time room's ticks go to the game server this many to a call, sharing its CPU (30 x 50 ms). */
export const GROUPED_TICK_COUNT = 30;
/**
 * Calls past their CPU within OVER_BUDGET_WINDOW_MS that stop the game server and end the match, like one that keeps
 * failing (Julius, Nov 13, 2026: the 50 ms a tick has is a budget the room keeps, with Cloudflare's own stop at about
 * 2 s as the backstop).
 */
export const OVER_BUDGET_CALL_COUNT = 20;
export const OVER_BUDGET_WINDOW_MS = 60_000;
/** Where Cloudflare itself stops a call, whatever CPU it was given. */
export const CALL_STOP_CPU_DURATION_MS = 2000;
/** How often a real-time room copies its state (never while a copy is under way): a fresh copy of the game server carries on from the last one. */
export const STATE_COPY_INTERVAL_MS = 5000;
/** Stops in a row (a call stopped, the sandbox failing) after which the room gives up on the game server. */
export const FAILURE_COUNT = 2;


/** A call stopped for running too long. */
export const CALL_STOPPED_TEXT = "Ran on too long and was stopped, like a loop that never ends";

/** What the room tells players when it gives up on the game server. */
export const GAME_SERVER_STOPPED_TEXT = "This game's server stopped working.";

/** Too many calls past their CPU in a minute: the game server stops and the match ends. */
export function overBudgetText(overBudgetCallCount: number): string {
  return `Zaisma: ${overBudgetCallCount} calls in the last minute took more than their CPU (${GAME_SERVER_LIMITS.maximumCallCpuDurationMs} ms a tick, shared by the up to ${GROUPED_TICK_COUNT} ticks a call carries), so the game server stopped and the match ended. Keep each tick under ${GAME_SERVER_LIMITS.maximumCallCpuDurationMs} ms: spread big work over several ticks.`;
}

/**
 * The share of its CPU (50 ms a tick) at which a call is near it: its developer hears it once a version (cpuNearText),
 * and play-locally's bench says it in its log. A call carrying several ticks is counted per tick.
 */
export const CPU_WARNING_PCT = 80;
export const CPU_WARNING_DURATION_MS = (GAME_SERVER_LIMITS.maximumCallCpuDurationMs * CPU_WARNING_PCT) / 100;

/** The game server error a version gets once when its calls come near or past their CPU, its count growing with each such call. */
export function cpuNearText(): string {
  return `Calls came near or past their CPU: ${CPU_WARNING_PCT}% or more of the ${GAME_SERVER_LIMITS.maximumCallCpuDurationMs} ms each has (a call carrying several ticks counted per tick). When ${OVER_BUDGET_CALL_COUNT} of a room's calls within a minute go past it, the room ends its match. Spread big work over several ticks, cache what doesn't change, and build what a match needs once, in setup or its first tick.`;
}

/** The one follow-up a version gets when a room ended its match for calls past their CPU. */
export function cpuStopText(): string {
  return `Ended a match for running past its CPU: ${OVER_BUDGET_CALL_COUNT} of a room's calls within a minute took more than their ${GAME_SERVER_LIMITS.maximumCallCpuDurationMs} ms a tick. Roll back to the last version that worked (publish_version with it), then publish a fix.`;
}

/** The share of its memory at which play-locally's bench warns: Cloudflare shows no copy's memory, so only the bench measures it all. */
export const MEMORY_WARNING_PCT = 80;
/**
 * A room whose game server goes over its memory this many times within MEMORY_RESTART_WINDOW_MS is stuck in a loop:
 * its developer gets one more message, once a version (memoryLoopText). At MEMORY_RESTART_STOP_COUNT in the window the
 * room stops starting it again and ends its match, as one over its CPU does. A new version, or a rollback, starts fresh.
 */
export const MEMORY_RESTART_LOOP_COUNT = 3;
export const MEMORY_RESTART_STOP_COUNT = 5;
export const MEMORY_RESTART_WINDOW_MS = 5 * 60_000;

const megabytes = (sizeBytes: number) => Math.round(sizeBytes / 1024 / 1024);

/**
 * The game server error a memory restart is, the same text for every one so a version has one of it, its count
 * growing (game_server_errors). Its developer hears it once a version.
 */
export function memoryRestartText(): string {
  return `Went over its ${megabytes(GAME_SERVER_LIMITS.maximumMemorySizeBytes)} MB of memory, data files included, so its copy started again, empty, and the room carried on from its last state (onRestored hears restartReason "out_of_memory"). The usual causes: maps or files loaded and never freed, lists that keep growing, caches with no cap. Drop a room's entries when its match ends, and measure it with play-locally's bench.`;
}

/** The one follow-up for a version stuck in a loop of memory restarts. */
export function memoryLoopText(): string {
  return `Keeps running out of memory: a room started its game server again ${MEMORY_RESTART_LOOP_COUNT} times within ${MEMORY_RESTART_WINDOW_MS / 60_000} minutes, and at ${MEMORY_RESTART_STOP_COUNT} the room ends its match. Roll back to the last version that worked (publish_version with it), then publish a fix.`;
}

/** What a room's logs say as it ends its match for memory restarts in a row. */
export function memoryStopText(restartCount: number): string {
  return `Zaisma: the game server went over its ${megabytes(GAME_SERVER_LIMITS.maximumMemorySizeBytes)} MB of memory ${restartCount} times within ${MEMORY_RESTART_WINDOW_MS / 60_000} minutes, so the room stopped starting it again and ended the match. Roll back to the last version that worked, then publish a fix.`;
}

/** The size at which the bench says a game server's memory is near its limit. */
export const MEMORY_WARNING_SIZE_BYTES = Math.round((GAME_SERVER_LIMITS.maximumMemorySizeBytes * MEMORY_WARNING_PCT) / 100);

/**
 * Why a room's copy of its game server went: Cloudflare moved the room to a fresh copy while the old one still answered
 * (moved), the old one was gone (ended), it forgot a room that made no call for two minutes (unused), another room of the version
 * ran past its CPU and took the copy with it (other_room_stopped), the room's own call was stopped or failed and took it
 * (stopped), or nothing says (unknown).
 */
export type CopyLostCause = "moved" | "ended" | "unused" | "other_room_stopped" | "stopped" | "unknown";

/** A call of more CPU than this in all, a start's or one carrying several ticks, has Cloudflare move its room to a fresh copy (measured Nov 19 to Dec 2, 2026). */
export const COPY_MOVE_CPU_DURATION_MS = 1000;

/** What a room's logs say of a call long enough for Cloudflare to move the room to a fresh copy after it. */
export function longCallText(cpuDurationMs: number): string {
  return `Zaisma: one call into the game server took ${Math.round(cpuDurationMs)} ms of CPU in all. After a call of over about ${COPY_MOVE_CPU_DURATION_MS / 1000} second, Cloudflare gives the room a fresh copy of the game server. A call is a start's first tick alone, or up to 30 ticks together: split the first tick's work over several, and keep 30 ticks in a row under that.`;
}

/** The cause a copy's restart has in get_logs (log_lines[].copy_restart.cause): exactly one. */
export const COPY_RESTART_CAUSES = ["long_call", "other_room_long_call", "out_of_memory", "other_room_stopped", "unused", "cloudflare", "unknown"] as const;
export type CopyRestartCause = (typeof COPY_RESTART_CAUSES)[number];

/** Moves nothing explains, within COPY_MOVE_WINDOW_MS in one room, from which the room no longer says they're nothing the game did: its memory can't be seen. */
export const UNEXPLAINED_COPY_MOVE_COUNT = 3;
export const COPY_MOVE_WINDOW_MS = 30 * 60_000;

/** One restart of the copy of the game server running a room, as its log line and get_logs say it. */
export interface CopyRestart {
  cause: CopyRestartCause;
  /** Whether the room carried on from its state as it was, none of it lost. */
  isStateKept: boolean;
  /** How long its ticks were held up; null when that couldn't be measured. */
  pauseDurationMs: number | null;
  /** The CPU of the call that caused it (long_call, other_room_long_call); null otherwise. */
  callCpuDurationMs: number | null;
  /** What the developer does about it; null when there's nothing to do. */
  fix: string | null;
}

const maximumMemoryText = `${megabytes(GAME_SERVER_LIMITS.maximumMemorySizeBytes)} MB of memory`;
const longCallLimitText = `about ${COPY_MOVE_CPU_DURATION_MS / 1000} second of CPU`;
const SPREAD_CALL_FIX = "Split the first tick's work over several ticks, and keep 30 ticks in a row under 1 second of CPU together.";
const MEASURE_MEMORY_FIX = "Measure the game server's memory with play-locally's bench (peak_memory_size_bytes): Zaisma can't see it here.";

/** A pause of this or more is one players can feel: a restart that long says what shortens it, whatever caused it. */
export const FELT_PAUSE_DURATION_MS = 200;
const SHORTEN_PAUSE_FIX = "Build what every room shares (maps, navigation, WebAssembly) in prepareCopy, which runs before the room moves, and keep a room's first tick in a fresh copy short.";

/** What the developer does about a restart of this cause and pause; null when there's nothing to do. */
export function copyRestartFix(cause: CopyRestartCause, isRepeated = false, pauseDurationMs: number | null = null): string | null {
  if (cause === "long_call" || cause === "other_room_long_call") return SPREAD_CALL_FIX;
  if (cause === "out_of_memory") return "Load only what a match uses, drop a room's entries when its match ends, and measure it with play-locally's bench (peak_memory_size_bytes).";
  if (cause === "other_room_stopped") return "Find the call that ran on too long: that room's own log line says it was stopped.";
  if (cause === "unknown" && isRepeated) return MEASURE_MEMORY_FIX;
  if (pauseDurationMs !== null && pauseDurationMs >= FELT_PAUSE_DURATION_MS) return SHORTEN_PAUSE_FIX;
  return null;
}

function copyRestartWhy(restart: CopyRestart): string {
  const callText = `${Math.round(restart.callCpuDurationMs ?? 0)} ms of CPU, and after a call of over ${longCallLimitText} Cloudflare moves its rooms to a fresh copy.`;
  switch (restart.cause) {
    case "long_call":
      return `a call of this room's took ${callText}`;
    case "other_room_long_call":
      return `a call of another room in the same copy took ${callText}`;
    case "out_of_memory":
      return `the copy went over its ${maximumMemoryText}, which every room of this version in it shares.`;
    case "other_room_stopped":
      return "a call of another room of this version ran on too long and was stopped, which takes the copy they share with it.";
    case "unused":
      return "the room made no call for 2 minutes, so the copy let it go. Nothing is wrong.";
    case "cloudflare":
      return `nothing your game did. Cloudflare moved the room to a fresh copy, which it does to many rooms, often soon after they open: no call in that copy had taken over ${longCallLimitText}, and none was reported over its ${maximumMemoryText}.`;
    case "unknown":
      return restart.fix !== MEASURE_MEMORY_FIX
        ? "unknown. Cloudflare ended or moved the copy, and its measurements of that copy's calls didn't reach the room, so Zaisma can't say what caused it."
        : `unknown. It has happened ${UNEXPLAINED_COPY_MOVE_COUNT} times or more in this room within ${COPY_MOVE_WINDOW_MS / 60_000} minutes with no call over ${longCallLimitText} and none reported over memory.`;
  }
}

const pauseText = (pauseDurationMs: number | null) => {
  if (pauseDurationMs === null) return "How long the room paused couldn't be measured.";
  return pauseDurationMs === 0 ? "No tick ran late for it, so players saw no pause." : `The room's ticks paused for about ${pauseDurationMs} ms, ${pauseDurationMs >= FELT_PAUSE_DURATION_MS ? "which players feel: what others do stands still for that long." : "too short for most players to notice."}`;
};
const carriedOnText = (isStateKept: boolean) => (isStateKept ? "The room carried on from its state as it was, none of it lost" : `The room carried on from its last copy of its state, up to ${STATE_COPY_INTERVAL_MS / 1000} seconds old`);

/** What a room's logs say of one restart of its copy: its one cause, what it lost, how long it paused, and what to do. */
export function copyRestartText(restart: CopyRestart): string {
  return `Zaisma: this copy of the game server started again. Why: ${copyRestartWhy(restart)} What it kept in its own variables, outside the room's state, is gone. ${carriedOnText(restart.isStateKept)}, with no onRestored. ${pauseText(restart.pauseDurationMs)} ${restart.fix === null ? (restart.cause === "unknown" ? "There's nothing in it to act on." : "Nothing to fix.") : `To fix: ${restart.fix}`}`;
}

/**
 * The room's own call went over the game server's memory, so its copy started again, empty, and onRestored hears why.
 * memorySizeBytes is what the copy held, or 0 when nobody measured it. null is play-locally's bench, whose developer asked it
 * to start the copy again.
 */
export function copyStartedAgainText(memorySizeBytes: number | null, restart: Pick<CopyRestart, "isStateKept" | "pauseDurationMs"> = { isStateKept: false, pauseDurationMs: null }): string {
  if (memorySizeBytes === null) return `Zaisma: this copy of the game server started again. Why: the bench was asked to start it again. What it kept in its own variables, outside the room's state, is gone. The room carried on from its last state (a real-time room's as of its last copy, taken every ${STATE_COPY_INTERVAL_MS / 1000} seconds), with no onRestored. Nothing to fix.`;
  const held = memorySizeBytes > 0 ? ` (it held ${megabytes(memorySizeBytes)} MB)` : "";
  const pause = restart.pauseDurationMs === null ? "" : ` ${pauseText(restart.pauseDurationMs)}`;
  return `Zaisma: the game server went over its ${maximumMemoryText}${held}, data files included, so its copy started again and what it kept in its own variables, outside the room's state, is gone. ${carriedOnText(restart.isStateKept)}, and onRestored hears restartReason "out_of_memory".${pause} The usual causes: maps or files loaded and never freed, lists that keep growing, caches with no cap. To fix: ${copyRestartFix("out_of_memory")}`;
}
