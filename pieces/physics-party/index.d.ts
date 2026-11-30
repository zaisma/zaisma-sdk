/**
 * @zaisma/physics-party: party characters for @zaisma/physics. They walk with momentum and push as hard as they're
 * strong; their hands take hold of the nearest thing in reach and carry it, pulling as hard as the character is strong
 * and no harder, so several on one heavy thing lift what one can't; and they throw. How the world behaves is one
 * setting, feel: "realistic", "cartoony" or "floppy". The same file in a game and on its game server.
 *
 * @example
 * import { physicsKind } from "./pieces/@zaisma/physics/index.js";
 * import { partyCharacters } from "./pieces/@zaisma/physics-party/index.js";
 * const physics = net.use(physicsKind(livingRoom, { characters: partyCharacters({ settings: { feel: "floppy" } }) }));
 * physics.setInput({ moveX: stick.x, moveY: stick.y, viewYawRad, liftPct: 60, isGrabbing: buttons.isHeld("grab"), jump: buttons.wasPressed("jump") });
 * const drawn = physics.drawnCharacter(physics.ownCharacterId);   // ... heldBodyId, handPositionM, loadPct
 * physics.characterSettings.set({ feel: "cartoony" });            // where the world is run; every player's game takes it
 */
import type { CharacterKind, Point } from "../physics/index.js";
import type { Hooks, Settings } from "../piece/index.js";

export { PieceError } from "../piece/index.js";

export declare const FEEL_NAMES: readonly ["realistic", "cartoony", "floppy"];

export interface PartySettingValues {
  /** How the world behaves; default "floppy". */
  feel: "realistic" | "cartoony" | "floppy";
  /** How strongly things fall, as a share of the feel's own gravity; default 100. */
  gravityPct: number;
  /** The weight one character carries with ease, in kg; default 25. */
  carryStrengthKg: number;
  /** How far a character reaches to grab, in metres; default 1. */
  reachM: number;
  /** How fast a thrown thing leaves the hands; default 6. */
  throwSpeedMPerSec: number;
}

export interface PartyHookHandlers {
  /** Where the world is run: before a character takes hold of a body. Answer false to refuse. */
  beforeGrab: (isAllowed: boolean, attempt: { characterId: string; bodyId: string; roomState: any }) => boolean | void;
  /** In every game: a character took hold of a body. */
  grabbed: (grab: { characterId: string; bodyId: string | null; isThrown: false }) => void;
  /** In every game: a character let go of a body, or threw it. */
  released: (release: { characterId: string; bodyId: string | null; isThrown: boolean }) => void;
}

/**
 * A party character's input (setInput): a stick (moveX, moveY), where the player looks (viewYawRad), how high the
 * hands are (liftPct, 0 by the feet to 100 overhead), isGrabbing held, and jump and throw pressed.
 */
export interface PartyInput {
  moveX?: number;
  moveY?: number;
  viewYawRad?: number;
  liftPct?: number;
  isGrabbing?: boolean;
  jump?: boolean;
  throw?: boolean;
}

/** What drawnCharacter adds for a party character. */
export interface PartyDrawn {
  heldBodyId: string | null;
  /** Where its hands are on what it holds. */
  handPositionM: Point | null;
  /** How hard it pulls, from 0 to 100 (all it has). */
  loadPct: number;
}

/** Party characters, for physicsKind(world, { characters }) and createPhysics. */
export declare function partyCharacters(given?: { settings?: Partial<PartySettingValues>; hooks?: Partial<PartyHookHandlers> }): CharacterKind & { settings: Settings<PartySettingValues>; hooks: Hooks<PartyHookHandlers> };
