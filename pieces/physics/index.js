// @zaisma/physics in a player's game: one physics world of bodies and characters, played alone (createPhysics) or
// shared through a room as a world on the online core (physicsKind), with the same calls either way. The engine
// under it is Rapier, loaded once with loadPhysics. The reference is index.d.ts. MIT licensed.
import { charactersKind, defineShape, worldKind } from "../net/index.js";
import { levelCharactersKindFrom } from "./level-characters.js";
import { checkId, refuse } from "./declare.js";
import { alonePhysics, physicsKindFrom } from "./sync.js";

export const physicsKind = physicsKindFrom(worldKind);
export const levelCharactersKind = levelCharactersKindFrom(charactersKind);
export { definePhysicsWorld } from "./declare.js";
export { defineCharacterKind, stickVehicleControls, walkStep, walkingCharacters, wishOf } from "./characters.js";
export { loadPhysics, physicsEngine } from "./engine.js";
export { loadPhysicsData } from "./data.js";
export { PieceError } from "../piece/index.js";

/**
 * A physics world played alone, with no room: the same calls the kind gives a game online, and update() to call
 * every frame. Throws PieceError "engine_not_loaded" before loadPhysics() has finished.
 */
export function createPhysics(givenWorld, given = {}) {
  if (given === null || typeof given !== "object" || Object.keys(given).some((key) => !["settings", "hooks", "ticksPerSec", "playerId", "characters"].includes(key))) refuse("unknown_argument", "createPhysics takes a world, then { settings, hooks, ticksPerSec, playerId, characters }.", "given", "Give the world first, then an object with any of those.");
  const { ticksPerSec = 30, playerId = "player" } = given;
  if (!(Number.isInteger(ticksPerSec) && ticksPerSec >= 1 && ticksPerSec <= 60)) refuse("bad_argument", `ticksPerSec is ${JSON.stringify(ticksPerSec)}.`, "ticksPerSec", "Give a whole number from 1 to 60: 30 suits most games.");
  checkId(playerId, "bad_character_id", "playerId");
  return alonePhysics(givenWorld, { settings: given.settings, hooks: given.hooks, ticksPerSec, playerId, characters: given.characters, defineShape });
}
