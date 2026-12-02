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
 * ran past its CPU and took the copy with it (other_room_stopped), or nothing says (unknown).
 */
export type CopyLostCause = "moved" | "ended" | "unused" | "other_room_stopped" | "unknown";

/** A call of more CPU than this in all, a start's or one carrying several ticks, has Cloudflare move its room to a fresh copy (measured Nov 19 to Dec 2, 2026). */
export const COPY_MOVE_CPU_DURATION_MS = 1000;

/** What a room's logs say of a call long enough for Cloudflare to move the room to a fresh copy after it. */
export function longCallText(cpuDurationMs: number): string {
  return `Zaisma: one call into the game server took ${Math.round(cpuDurationMs)} ms of CPU in all. After a call of over about ${COPY_MOVE_CPU_DURATION_MS / 1000} second, Cloudflare gives the room a fresh copy of the game server. A call is a start's first tick alone, or up to 30 ticks together: split the first tick's work over several, and keep 30 ticks in a row under that.`;
}

const COPY_LOST_REASONS: Record<CopyLostCause, string> = {
  moved: `Cloudflare moved the room to a fresh copy, as it does after a call of over about ${COPY_MOVE_CPU_DURATION_MS / 1000} second of CPU (a line of its own says so here), near the ${megabytes(GAME_SERVER_LIMITS.maximumMemorySizeBytes)} MB of memory, and now and then for nothing the game did.`,
  ended: `Cloudflare ended the copy the room was in: it went over its ${megabytes(GAME_SERVER_LIMITS.maximumMemorySizeBytes)} MB of memory (a line of its own says so here), another room of this version in it ran on too long, or Cloudflare needed its machine.`,
  unused: "the room made no call for 2 minutes, so the copy let it go.",
  other_room_stopped: "another room of this version ran on too long and was stopped, which takes the copy they share with it (that room's own line says so).",
  unknown: `the copy was gone and nothing says why. A copy starts again when it goes over its ${megabytes(GAME_SERVER_LIMITS.maximumMemorySizeBytes)} MB of memory, after a while unused, and for Zaisma's own updates.`,
};

/**
 * The copy of the game server running the room started again, empty: what it kept in its own variables is gone, and the
 * room carries on from its state, as of that moment when the copy it left handed it over (isStateHandedOver). memorySizeBytes
 * is what the copy held when it's known to have gone over its memory, 0 when it went over by an amount nobody measured, and
 * null when it's not known to have; cause says why then.
 */
export function copyStartedAgainText(memorySizeBytes: number | null, cause: CopyLostCause = "unknown", isStateHandedOver = false): string {
  const from = isStateHandedOver ? "The room carried on from its state as it was, none of it lost" : `The room carried on from its last state (a real-time room's as of its last copy, taken every ${STATE_COPY_INTERVAL_MS / 1000} seconds)`;
  const carriedOn = `what it kept in its own variables, outside the room's state, is gone. ${from}, with no onRestored.`;
  if (memorySizeBytes === null) return `Zaisma: this copy of the game server started again, so ${carriedOn} Why: ${COPY_LOST_REASONS[cause]}`;
  const held = memorySizeBytes > 0 ? ` (it held ${Math.round(memorySizeBytes / 1024 / 1024)} MB)` : "";
  return `Zaisma: the game server went over its ${GAME_SERVER_LIMITS.maximumMemorySizeBytes / 1024 / 1024} MB of memory${held}, data files included, so its copy started again and ${carriedOn.replace("with no onRestored", "and onRestored hears restartReason \"out_of_memory\"")} The usual causes: maps or files loaded and never freed, lists that keep growing, caches with no cap. Load only what a match uses, and drop a room's entries when its match ends.`;
}
