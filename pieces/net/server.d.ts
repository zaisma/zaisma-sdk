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
  /** Everything else is the game server's own: maximumPlayerCount, setup, onJoin, onLeave, onMessage, onBytes, onTick, and the rest. */
  [gameServerOption: string]: any;
}

/**
 * A game server with kinds of sync. Answers the game server to export (or pass to defineGameServer). The game's own
 * handlers get everything that isn't the core's, unchanged; its onTick runs after the kinds have stepped, so it sees
 * where everything is now; its onLeave runs before a leaver's character and objects go, so it can still read them.
 * Throws PieceError "kinds_missing", "not_a_kind", "kind_already_used", "bad_ticks_per_sec".
 */
export declare function defineNetServer(definition: NetServerDefinition): any;
