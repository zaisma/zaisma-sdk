/**
 * @zaisma/character/server: the same definition on the game server, which is then the word on every character and
 * judges every hit by what its attacker saw (where the target was on the attacker's screen when they swung).
 *
 * @example
 * // zaisma-server/index.js: fighter.js is the same file the game builds its character from, copied here.
 * import { defineNetServer } from "./pieces/@zaisma/net/server.js";
 * import { characterKind } from "./pieces/@zaisma/character/server.js";
 * import { fighter } from "./fighter.js";
 *
 * const fighters = characterKind(fighter);
 * export default defineNetServer({
 *   kinds: [fighters],
 *   ticksPerSec: 30,
 *   onTick(state, tickDurationSec, room) {
 *     fighters.judgeHits(state, room, tickDurationSec);
 *     const characters = fighters.onServer(state, room);
 *     for (const characterId of characters.ids()) if (characters.state(characterId).healthPointCount === 0) respawnLater(characterId);
 *   },
 * });
 */
import type { Kind, ServerCharacters, Characters } from "../net/index.js";
import type { CharacterDefinition, CharacterInput, CharacterState, Look } from "./index.js";

export { defineCharacter, defineLevel, castOf, hitTouches, lookFields, colorOf, ABILITY_SLOT_COUNT } from "./index.js";
export type * from "./index.js";
export { PieceError } from "../piece/index.js";

export interface ServerCharacterKind extends Kind<Characters<CharacterState, CharacterInput>, ServerCharacters<CharacterState, CharacterInput>> {
  /** Call in the game server's onTick: every open hit window against where its attacker saw each target, each target hit once a cast. */
  judgeHits(state: any, room: any, tickDurationSec: number): void;
}

/** The definition as the online core's characters on the game server, for defineNetServer's kinds. */
export declare function characterKind(definition: CharacterDefinition): ServerCharacterKind;
/** Dresses any character: a look into its state, for everyone. */
export declare function dressCharacter(serverCharacters: ServerCharacters<CharacterState, CharacterInput>, characterId: string, look: Look): boolean;
