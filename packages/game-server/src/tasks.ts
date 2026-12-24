/**
 * Tasks: work a room starts and doesn't wait for, like reading a joining player's save from the database. A room's
 * handlers run one at a time, so one that awaits the database holds up everyone's messages and ticks; a task
 * (room.startTask) runs in onTask(task, server) beside the room instead, and onTaskDone(state, finishedTask, room)
 * hears what it answered, in line with the room's other handlers. Zaisma's rooms and the Node runner both run them from
 * here (RoomCore), so they behave the same in both.
 */

import type { Server } from "./server.ts";

export const TASK_LIMITS = {
  /** A task's name, like "load_player". */
  maximumTaskNameCharacterCount: 40,
  /** A task's taskData, as JSON. */
  maximumTaskDataSizeBytes: 64 * 1024,
  /** What onTask answers, as JSON. */
  maximumTaskAnswerSizeBytes: 256 * 1024,
  /** How long onTask may take, awaiting the database included, before the task fails. */
  taskTimeoutSec: 30,
  /** Tasks of one room running side by side; the rest wait their turn. */
  maximumRunningTaskCount: 20,
  /** Tasks of one room running and waiting, and the taskData they hold together, as JSON: both are saved with the room. */
  maximumTaskCount: 500,
  maximumTotalTaskDataSizeBytes: 1024 * 1024,
} as const;

/** A task's name: lowercase letters, digits and underscores, like "load_player". */
export const TASK_NAME = new RegExp(`^[a-z0-9][a-z0-9_]{0,${TASK_LIMITS.maximumTaskNameCharacterCount - 1}}$`);

/** A task as onTask gets it: what room.startTask was given, and an ID that stays the same if it has to run again. */
export interface Task {
  id: string;
  name: string;
  /** The player it's about (taskOptions.playerId), or null. */
  playerId: string | null;
  taskData: unknown;
}

/** What onTaskDone hears: the task, with what onTask answered (null for nothing), or why it failed. One of the two is null. */
export interface FinishedTask extends Task {
  answer: unknown;
  /** The error onTask threw, as text, or null when it finished. */
  error: string | null;
}

/** What room.startTask takes besides the task's name and data. */
export interface TaskOptions {
  /**
   * The player the task is about: one player's tasks run one after another, in the order they were started, so a save
   * always lands before the load after it. Without it, tasks of the same name do.
   */
  playerId?: string;
}

/** A game server that runs tasks. */
export interface TaskHandler {
  onTask?(task: Task, server: Server): unknown;
}

/** Which tasks wait for each other: one player's, or without a player those of one name. */
export const taskLane = (task: Pick<Task, "name" | "playerId">): string => (task.playerId === null ? `name ${task.name}` : `player ${task.playerId}`);

/** What onTask answered, as onTaskDone hears it: plain JSON (nothing is null), within TASK_LIMITS.maximumTaskAnswerSizeBytes, or a mistake. */
export function readTaskAnswer(answer: unknown): { answer: unknown; sizeBytes: number } | { mistake: string } {
  if (answer === undefined || answer === null) return { answer: null, sizeBytes: 0 };
  let text: string | undefined;
  try {
    text = JSON.stringify(answer);
  } catch {
    text = undefined;
  }
  if (text === undefined) return { mistake: "onTask answered something that isn't plain JSON, like a function or an object that refers to itself. Answer numbers, text, true or false, null, lists and plain objects." };
  const sizeBytes = new TextEncoder().encode(text).length;
  if (sizeBytes > TASK_LIMITS.maximumTaskAnswerSizeBytes) return { mistake: `onTask answered over ${TASK_LIMITS.maximumTaskAnswerSizeBytes / 1024} KB. Answer only what the room needs.` };
  return { answer: JSON.parse(text), sizeBytes };
}

/** Runs one task through onTask, with a time limit, and says what it answered or why it failed. It never throws. */
export async function answerTask(handler: TaskHandler, task: Task, server: Server): Promise<{ answer: unknown; sizeBytes: number; failure: Error | null }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const answer = await Promise.race([
      // A copy of the task, so nothing the game changes in it changes the room's own.
      Promise.resolve().then(() => handler.onTask!({ ...task, taskData: structuredClone(task.taskData) }, server)),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`onTask didn't finish within ${TASK_LIMITS.taskTimeoutSec} seconds`)), TASK_LIMITS.taskTimeoutSec * 1000);
      }),
    ]);
    const read = readTaskAnswer(answer);
    return "mistake" in read ? { answer: null, sizeBytes: 0, failure: new Error(read.mistake) } : { ...read, failure: null };
  } catch (error) {
    return { answer: null, sizeBytes: 0, failure: error instanceof Error ? error : new Error(String(error)) };
  } finally {
    clearTimeout(timer);
  }
}

/** A handler of a real-time room that waited this long or longer (or a tick, where that's longer) is named in the game server's logs. */
export const HANDLER_WAIT_NOTE_DURATION_MS = 50;
/** How often one handler's waits go in the logs: at once, then together this often. */
export const HANDLER_WAIT_NOTE_INTERVAL_MS = 60_000;

/** What a developer reads about a handler that held a real-time room up while it waited. */
export function handlerWaitText(handlerName: string, waitDurationMs: number, waitCount: number): string {
  const times = waitCount === 1 ? `${Math.round(waitDurationMs)} ms` : `${waitCount} times in the last minute, up to ${Math.round(waitDurationMs)} ms`;
  return `${handlerName} waited for the database or another server (${times}), and the room stood still for every player meanwhile. Start it with room.startTask instead: onTask waits beside the room, and onTaskDone hears its answer.`;
}

/** Gathers handlers' waits into a line each: the first at once, the next ones together, HANDLER_WAIT_NOTE_INTERVAL_MS apart. */
export function handlerWaitNotes(say: (text: string) => void): (handlerName: string, waitDurationMs: number, nowMs: number) => void {
  const notesByHandler = new Map<string, { saidAtMs: number; waitCount: number; longestWaitDurationMs: number }>();
  return (handlerName, waitDurationMs, nowMs) => {
    const note = notesByHandler.get(handlerName) ?? { saidAtMs: Number.NEGATIVE_INFINITY, waitCount: 0, longestWaitDurationMs: 0 };
    notesByHandler.set(handlerName, note);
    note.waitCount++;
    note.longestWaitDurationMs = Math.max(note.longestWaitDurationMs, waitDurationMs);
    if (nowMs - note.saidAtMs < HANDLER_WAIT_NOTE_INTERVAL_MS) return;
    say(handlerWaitText(handlerName, note.longestWaitDurationMs, note.waitCount));
    notesByHandler.set(handlerName, { saidAtMs: nowMs, waitCount: 0, longestWaitDurationMs: 0 });
  };
}
