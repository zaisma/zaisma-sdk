/**
 * @zaisma/net/server: the online core, on the game server. defineNetServer wraps a game server so the kinds of sync
 * its game uses run there too, with the game server as the word on everything. It's plain game server code: the
 * same in Zaisma's rooms, in `npx @zaisma/cli play-locally`, and on your own server.
 *
 * What it keeps: the room's state gains one field of the core's own, state.net, plain JSON holding what the room must
 * carry on from after a restart (each character and each thing in a world, as of the last second; objects and turns
 * as they are). Everything else (who has been told what, inputs waiting for their step, a second of history for
 * judging hits) lives in the game server's memory and is made again when that's lost: players then get what they lack
 * again, and carry on.
 *
 * What it costs: a room whose kinds move every step ticks (30 a second unless ticksPerSec says otherwise); a room of
 * only objects, events and turns doesn't, and sleeps between moves. While nothing moves, nothing is sent.
 *
 * @example
 * // zaisma-server/index.js
 * import { defineNetServer, eventsKind, objectsKind } from "./pieces/@zaisma/net/server.js";
 * import { walker } from "./walker.js"; // the same declaration the game uses, copied into zaisma-server/
 *
 * export default defineNetServer({
 *   kinds: [walker, objectsKind(), eventsKind({ eventNames: ["emote"] })],
 *   ticksPerSec: 30,
 *   hooks: { beforeObjectChange: (isAllowed, { changes }) => isAllowed && !(changes?.x > 100) },
 *   onTick(state, tickDurationSec, room) {
 *     const characters = walker.onServer(state, room);
 *     for (const characterId of characters.ids()) if (characters.state(characterId).y < -20) characters.set(characterId, { x: 0, y: 2 });
 *   },
 * });
 *
 * @example
 * // A hit judged by what the attacker saw, in the hook that takes each input.
 * hooks: {
 *   beforeInput(input, { playerId, roomState }) {
 *     if (input.fire) {
 *       const characters = walker.onServer(roomState, room);
 *       const whereTheySawIt = characters.stateAt(targetId, characters.viewTickNumber(playerId));
 *     }
 *     return input;
 *   },
 * }
 */
import type { Kind, NetHookHandlers, NetSettingValues } from "./index.js";

export { charactersKind, defineKind, defineShape, eventsKind, objectsKind, turnsKind, worldKind } from "./index.js";
export { PieceError } from "../piece/index.js";
export type * from "./index.js";

/** What defineNetServer takes: a game server's own options and handlers (defineGameServer's), plus the core's. */
export interface NetServerDefinition {
  /** The kinds of sync this game uses: the same ones, declared the same way, as the game gives net.use. */
  kinds: Kind<any, any>[];
  /** The core's settings on the game server: they rule the room (how often snapshots go, how far back a hit is judged). */
  settings?: Partial<NetSettingValues>;
  /** A handler for any of the core's hooks. */
  hooks?: Partial<NetHookHandlers>;
  /** Fixed steps a second, 1 to 60: the same as the game's createNet. Left out, a game server with characters or a world ticks 30 a second. */
  ticksPerSec?: number;
  /**
   * When the game's own onTick runs: "every_step" (the default), after each of the room's steps, a late call's
   * catch-up steps included (tickInfo.isCatchingUp says which); "once_per_call", once after the steps a call runs,
   * its tickDurationSec covering them all: for a game tick that does more than keep up (spawns, bots, saves), so a
   * busy server isn't made busier just when it's behind.
   */
  gameTickMode?: "every_step" | "once_per_call";
  /**
   * Everything else is the game server's own: maximumPlayerCount, setup, onJoin, onLeave, onMessage, onBytes, and the
   * rest. Its onTick gets a fourth argument, tickInfo: { tickIndex, isCatchingUp, stepCount }.
   */
  [gameServerOption: string]: any;
}

/**
 * A game server with kinds of sync. Answers the game server to export (or pass to defineGameServer). The game's own
 * handlers get everything that isn't the core's, unchanged:
 *
 * - its onTick runs once for each of the room's steps, after the kinds have stepped (so it sees where everything is
 *   now) and before that step's snapshot goes (so what it sets, a respawn or damage, goes out with it);
 * - the room steps by its clock, not by how often onTick is called: a late call runs the steps owed (the hook
 *   ticksCaughtUp says so), an early one none;
 * - its onLeave runs before a leaver's character and objects go, so it can still read them.
 *
 * Throws PieceError "kinds_missing", "not_a_kind", "kind_already_used", "bad_ticks_per_sec".
 */
export declare function defineNetServer(definition: NetServerDefinition): NetGameServer;

/**
 * What defineNetServer answers: a game server's handlers. A host of its own (a game's own room loop, a test) runs it
 * by calling these with a NetServerRoom: setup once, then onJoin, onLeave, onBack, onBytes and onTick (ticksPerSec
 * times a second) as they happen, passing the state each answers on to the next. That's all the core needs of a host.
 */
export interface NetGameServer {
  ticksPerSec?: number;
  setup(...given: any[]): any;
  onJoin(state: any, player: { id: string }, room: NetServerRoom, ...rest: any[]): any;
  onLeave(state: any, player: { id: string }, room: NetServerRoom, ...rest: any[]): any;
  onBack(state: any, player: { id: string }, room: NetServerRoom, ...rest: any[]): any;
  onMessage(state: any, player: { id: string }, room: NetServerRoom, message: unknown, ...rest: any[]): any;
  onBytes(state: any, player: { id: string }, room: NetServerRoom, bytes: Uint8Array, ...rest: any[]): any;
  onTick?(state: any, tickDurationSec: number, room: NetServerRoom, ...rest: any[]): any;
  [handlerName: string]: any;
}

/** The few calls of a room the core uses on a game server: Zaisma's rooms have them, and so can any host of a game's own. */
export interface NetServerRoom {
  /** Who's in the room now. */
  readonly players: readonly { id: string }[];
  readonly spectators?: readonly { id: string }[];
  /** The room's clock, in milliseconds: the same clock its players' games read. */
  serverTimeMs(): number;
  /** Bytes to one player: latest-only ones (with latestKey) may be replaced by newer ones while the connection is backed up. */
  sendBytes(playerId: string, bytes: Uint8Array, sendOptions?: { delivery?: "reliable" | "latest_only"; latestKey?: string }): unknown;
  /** Bytes to everyone (objects, events and turns use it). */
  broadcastBytes?(bytes: Uint8Array, sendOptions?: unknown): unknown;
  /** A message to one player, and to everyone (objects, events and turns use them). */
  send?(playerId: string, message: unknown, sendOptions?: unknown): unknown;
  broadcast?(message: unknown, sendOptions?: unknown): unknown;
  /** A data file of the game server's folder (a level's ground), for a world's open. */
  readDataFile?(path: string): ArrayBuffer;
}
