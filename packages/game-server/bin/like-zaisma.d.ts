/** A fresh copy of the game server, its modules its own files alone, loaded as Zaisma's rooms load one: its default export. Needs --experimental-vm-modules. */
export function loadCopy(entryFile: string): Promise<unknown>;
/** Counts every WebAssembly memory the game server makes or gets from its modules in memorySizeBytes. Called once, before it's imported. */
export function countWebAssemblyMemories(): void;
/** What the runner holds before the game server loads, for memorySizeBytes. */
export function memoryBaselineBytes(): number;
/** The game server's memory now, without baselineBytes: its heap and every ArrayBuffer. */
export function memorySizeBytes(baselineBytes: number): number;
/** A place's calls: how many, their CPU, the slowest and its handler, those past their CPU and those stopped. */
export interface CallNumbers {
  callCount: number;
  cpuDurationMs: number;
  slowestCallCpuDurationMs: number;
  slowestCallHandlerName: string | null;
  overCpuCallCount: number;
  stoppedCount: number;
}
export function emptyNumbers(): CallNumbers;
/** How a held game server's calls went, by room code (OUTSIDE_ROOMS for requests, schedules and webhooks). */
export const NUMBERS: unique symbol;
/** Makes a state's next join and next tick a start's, as the first of each in a fresh copy are on Zaisma. */
export const MARK_STARTING: unique symbol;
export const OUTSIDE_ROOMS: "outside_rooms";
/** The game server with each handler's CPU held to Zaisma's, per room, ending a room that goes past its limits. */
export function heldToZaismaLimits<T extends object>(
  gameServer: T,
  options: { print: (level: "warn" | "error", text: string) => void; onStart?: () => void; nowMs?: () => number; cpuMs?: () => number },
): T & { [NUMBERS]: () => Map<string, CallNumbers>; [MARK_STARTING]: (state: unknown) => void };
