// @zaisma/physics-party: the physics piece's characters as party games play them, a character kind on
// @zaisma/physics. Characters walk with momentum and push as hard as they're strong; their hands grab, carry and
// throw, several on one heavy thing lifting what one can't; and the world behaves as its feel says: realistic,
// cartoony, or floppy. The same file in a game and on its game server. The reference is index.d.ts. MIT licensed.
import statement from "./piece.json.js";
import { PieceError, openPiece } from "../piece/index.js";
import { defineCharacterKind } from "../physics/world.js";
import { partyKind } from "./party.js";

export { FEEL_NAMES } from "./feel.js";

/**
 * Party characters, for physicsKind(world, { characters: partyCharacters() }) and createPhysics. Give this piece's
 * settings (feel, gravityPct, carryStrengthKg, reachM, throwSpeedMPerSec) and hooks (beforeGrab, grabbed, released);
 * the answer carries them as settings and hooks. Online, whoever runs the world decides them, and every player's game
 * takes them as they change.
 */
export function partyCharacters(given = {}) {
  if (given === null || typeof given !== "object" || Object.keys(given).some((key) => key !== "settings" && key !== "hooks")) {
    throw new PieceError("@zaisma/physics-party", "unknown_argument", { message: "partyCharacters takes { settings, hooks }.", field: "given", fix: "Give an object with this piece's settings and hooks, each optional." });
  }
  const opened = openPiece(statement, { settings: given.settings, hooks: given.hooks });
  const kind = partyKind({ settings: opened.settings, hooks: opened.hooks, ask: opened.ask, tell: opened.tell, statement, defineCharacterKind });
  return Object.assign(kind, { hooks: opened.hooks });
}
