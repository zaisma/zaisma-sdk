/**
 * @zaisma/physics: physics that works as it's added, alone and online. One world of bodies (the floor, the walls,
 * the furniture) and characters that walk, jump, push, grab, carry and throw in it. How the world behaves is one
 * setting, feel: "realistic", "cartoony" or "floppy". The engine under it is Rapier, shipped with the piece.
 *
 * Online it's a world on the online core (@zaisma/net's worldKind), and the game writes nothing for it:
 * - Whoever is in charge of the room runs the world: the game server when the game has one, else the host's game.
 * - A player's own push answers at once: their game steps the same world a little ahead and settles to the room's
 *   word, easing what was off instead of jumping.
 * - Other players are drawn where they are, and what one of them carries or pushes is drawn with them: draw from
 *   drawnCharacter, drawnBody and applyTo.
 * - Several players carry one thing together: each character's hands pull as hard as it's strong and no harder, so
 *   their pulls add up, and what one can only tip or drag, two or three lift.
 * - A body at rest costs nothing: it's said once where it stopped, and a room where nothing moves sends nothing.
 *
 * @example
 * // world.js: the world, in a file of its own. With a game server, the same file goes in zaisma-server/ too.
 * import { definePhysicsWorld } from "./pieces/@zaisma/physics/world.js";
 * export const livingRoom = definePhysicsWorld({
 *   bodies: [
 *     { id: "floor", motionKind: "fixed", positionM: { x: 0, y: -0.5, z: 0 }, shapes: [{ shapeKind: "box", sizeM: { x: 30, y: 1, z: 30 } }] },
 *     { id: "sofa", positionM: { x: 3, y: 0.4, z: 0 }, massKg: 60, shapes: [{ shapeKind: "box", sizeM: { x: 2.4, y: 0.8, z: 0.9 } }] },
 *   ],
 *   startPositionsM: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 2 }],
 * });
 *
 * @example
 * // Alone: no room, the same calls.
 * import { createPhysics, loadPhysics } from "./pieces/@zaisma/physics/index.js";
 * import { livingRoom } from "./world.js";
 *
 * await loadPhysics();                                   // fetches and starts the engine, once
 * const physics = createPhysics(livingRoom, { settings: { feel: "floppy" } });
 * function frame() {
 *   physics.setInput({ moveX: stick.x, moveY: stick.y, viewYawRad: lookYawRad, isGrabbing: buttons.isHeld("grab"), jump: buttons.wasPressed("jump") });
 *   physics.update();                                    // runs the fixed steps that are due
 *   for (const bodyId of physics.bodyIds()) physics.applyTo(meshes.get(bodyId), bodyId);
 *   const drawn = physics.drawnCharacter(physics.ownCharacterId);
 *   requestAnimationFrame(frame);
 * }
 *
 * @example
 * // Online: the same game, through a room. On the relay it needs no server code.
 * import { createNet } from "./pieces/@zaisma/net/index.js";
 * import { loadPhysics, physicsKind } from "./pieces/@zaisma/physics/index.js";
 *
 * await loadPhysics();
 * const room = await Zaisma.joinRoom();
 * const net = createNet(room);                           // with a game server: createNet(room, { authorityKind: "server" })
 * const physics = net.use(physicsKind(livingRoom, { settings: { feel: "floppy" } }));
 * function frame() {
 *   physics.setInput({ moveX: stick.x, moveY: stick.y, viewYawRad: lookYawRad, isGrabbing: buttons.isHeld("grab") });
 *   net.update();                                        // in place of physics.update()
 *   for (const characterId of physics.characterIds()) drawCharacter(characterId, physics.drawnCharacter(characterId));
 * }
 */

import type { Kind } from "../net/index.js";
import type { Hooks, PieceError, Settings } from "../piece/index.js";

export { PieceError } from "../piece/index.js";

// ---- The engine ----

/**
 * Loads and starts the engine (Rapier, as WebAssembly), once: call it and wait before the first createPhysics or
 * net.use(physicsKind(...)). In a browser it fetches rapier/rapier.wasm from beside the piece's files, about 0.6 MB
 * as Zaisma serves it. Give wasm to bring it another way: its bytes, a WebAssembly.Module, or a fetch's response.
 * Later calls answer at once. Throws PieceError "engine_unreachable" when it can't be fetched, "unknown_argument".
 */
export declare function loadPhysics(loadOptions?: { wasm?: BufferSource | WebAssembly.Module | Response | Promise<Response> }): Promise<void>;

// ---- A world ----

/** A point or a direction in the world: x, y and z in metres, +Y up. */
export interface Point {
  x: number;
  y: number;
  z: number;
}

/** A rotation as the engine and three.js hold one: a quaternion's x, y, z and w. */
export interface Rotation {
  x: number;
  y: number;
  z: number;
  w: number;
}

/** A turn as a level is written: degrees about each axis, x first, then y, then z, as three.js turns an object. */
export interface TurnDeg {
  x: number;
  y: number;
  z: number;
}

/**
 * One shape of a body. Each shapeKind takes its own fields and refuses the others:
 * - "box": sizeM, how wide (x), tall (y) and deep (z) it is.
 * - "ball": radiusM.
 * - "capsule": radiusM and heightM, its whole height, round ends included, standing along Y.
 * - "cylinder": radiusM and heightM, standing along Y.
 * - "hull": pointsM, 4 to 255 points as numbers in a row (x, y, z of each): the simple solid shape round them.
 * - "mesh": pointsM and triangleIndices (three point indexes for each triangle, up to 50,000 triangles): a level's
 *   ground and walls as they are. Only on a fixed body.
 */
export interface ShapeDeclaration {
  shapeKind: "box" | "ball" | "capsule" | "cylinder" | "hull" | "mesh";
  sizeM?: Point;
  radiusM?: number;
  heightM?: number;
  pointsM?: number[];
  triangleIndices?: number[];
  /** Where the shape sits in its body; default its middle. */
  positionM?: Point;
  /** How the shape is turned in its body; default not at all. */
  rotationDeg?: TurnDeg;
}

/** What a body is made of: its shapes, its weight, and how its surface behaves. */
export interface BodyKindDeclaration {
  /** How heavy it is, 0.01 to 100000 kg; default worked out from its size, as furniture weighs (250 kg a cubic metre). */
  massKg?: number;
  /** How much of a hit's speed comes back, 0 to 100; default the feel's. */
  bouncePct?: number;
  /** How much its surface holds on (its friction), 0 to 300; default the feel's. */
  gripPct?: number;
  /** Whether characters can take hold of it; default true. */
  canBeGrabbed?: boolean;
  shapes: ShapeDeclaration[];
}

/** A body: a thing in the world, made of 1 to 16 shapes of its own, or one of the world's bodyKinds. */
export interface BodyDeclaration {
  /** 1 to 64 letters, digits, "_", ".", ":" or "-": "sofa", "crate:3". */
  id: string;
  /** One of the world's bodyKinds, by name: the body is made as the kind says, and gives no shapes, massKg, bouncePct, gripPct, canBeGrabbed or motionKind of its own. */
  bodyKindName?: string;
  /** "moving" (the default): physics moves it, and characters push, grab and carry it. "fixed": the world that never moves. */
  motionKind?: "moving" | "fixed";
  /** Where its middle starts; default the middle of the world. */
  positionM?: Point;
  /** How it starts turned; default not at all. */
  rotationDeg?: TurnDeg;
  /** How heavy a moving body is, 0.01 to 100000 kg; default worked out from its size, as furniture weighs (250 kg a cubic metre). */
  massKg?: number;
  /** How much of a hit's speed comes back, 0 to 100; default the feel's. */
  bouncePct?: number;
  /** How much its surface holds on (its friction), 0 to 300; default the feel's. */
  gripPct?: number;
  /** Whether characters can take hold of it; default true for a moving body. A fixed one can't be. */
  canBeGrabbed?: boolean;
  /** Its shapes: given unless it has a bodyKindName. */
  shapes?: ShapeDeclaration[];
}

/** A body added while playing: one of the world's bodyKinds, somewhere. */
export interface AddedBody {
  id: string;
  bodyKindName: string;
  positionM?: Point;
  rotationDeg?: TurnDeg;
}

export interface WorldDeclaration {
  /** The world's bodies, up to 1000. A body added while playing (addBody) counts too. */
  bodies?: BodyDeclaration[];
  /**
   * Kinds of body by name, up to 250: what bodies that are alike are made of (three boxes, a dozen crates), and what
   * can be added while playing. Every player's game has the world's declaration, so adding one sends only its place.
   * A name is lowercase words joined by underscores: "crate", "garden_chair".
   */
  bodyKinds?: Record<string, BodyKindDeclaration>;
  /** How big every character is: heightM default 1.5 (the default body's), radiusM default 0.28. */
  character?: { heightM?: number; radiusM?: number };
  /** "on_join" (the default): every player gets a character with their id as they join. "by_game": the game adds them (addCharacter). */
  playerCharacterMode?: "on_join" | "by_game";
  /** Where characters start, their feet on the ground: each new character takes the next, round again. Default the middle of the world. */
  startPositionsM?: Point[];
  /** The height below which anything that falls is put back where it started; default -30. */
  fallOutHeightM?: number;
}

/** A world, checked: what createPhysics and physicsKind take. */
export interface PhysicsWorld {
  readonly isPhysicsWorld: true;
  readonly bodies: readonly CheckedBody[];
  readonly bodyKinds: readonly { name: string; declared: BodyKindDeclaration }[];
  readonly character: { heightM: number; radiusM: number };
  readonly playerCharacterMode: "on_join" | "by_game";
  readonly startPositionsM: readonly Point[];
  readonly fallOutHeightM: number;
}

/** A body's declaration, checked: every field there, its turns as rotations. */
export interface CheckedBody {
  id: string;
  /** 0 for a body with shapes of its own; else the place of its kind among the world's bodyKinds, from 1. */
  bodyKindNumber: number;
  motionKind: "moving" | "fixed";
  positionM: Point;
  rotation: Rotation;
  /** null for a fixed body. */
  massKg: number | null;
  bouncePct: number | null;
  gripPct: number | null;
  canBeGrabbed: boolean;
  shapes: { shapeKind: ShapeDeclaration["shapeKind"]; sizeM: Point | null; radiusM: number | null; heightM: number | null; pointsM: number[] | null; triangleIndices: number[] | null; positionM: Point; rotation: Rotation }[];
}

/**
 * Checks a world's declaration. Write it in a file of its own, importing this from "./pieces/@zaisma/physics/world.js":
 * that file is at the same place in a game and in its game server's folder, so the one world file is copied to both.
 * Throws PieceError "bad_world" or "bad_body", its field the path at fault ("world.bodies[2].shapes[0].sizeM").
 */
export declare function definePhysicsWorld(declaration?: WorldDeclaration): PhysicsWorld;

/** The feels: "realistic", "cartoony", "floppy". */
export declare const FEEL_NAMES: readonly ["realistic", "cartoony", "floppy"];

// ---- Settings and hooks ----

/** The piece's settings (piece.json): every one can be changed while playing. Online, whoever runs the world decides them, and every player's game takes them as they change. */
export interface PhysicsSettingValues {
  /**
   * How the world behaves; default "floppy". "realistic" is the world as it is. "cartoony" is snappy and forgiving:
   * things fall fast, bounce and settle quickly, and a character turns on the spot. "floppy" is the loose blend of
   * physics party games: characters carry momentum, what they hold swings, and everything knocks everything about.
   */
  feel: "realistic" | "cartoony" | "floppy";
  /** How strongly things fall, as a share of the feel's own gravity, 0 to 400; default 100. */
  gravityPct: number;
  /** How fast a character moves with its stick pushed all the way, 0 to 30 metres a second; default 4.5. Carrying something heavy slows it. */
  walkSpeedMPerSec: number;
  /** How high a character's jump reaches, 0 to 20 m, whatever the gravity; default 1. */
  jumpHeightM: number;
  /**
   * The weight one character carries with ease, 0 to 10000 kg; default 25. Its hands pull a little harder than that
   * and no more, so a heavier thing only drags or tips for one character and lifts for several.
   */
  carryStrengthKg: number;
  /** How far in front of it a character reaches to grab something, 0.2 to 10 m; default 1. */
  reachM: number;
  /** How fast a thrown thing leaves the hands, 0 to 60 metres a second; default 6. A thing heavier than the character carries with ease leaves slower. */
  throwSpeedMPerSec: number;
}

/**
 * The piece's hooks (piece.json). "Where the world is run" is the game server, the host's game on the relay, or a
 * game played alone. Two more belong to the online core, and are given to createNet or defineNetServer: beforeInput
 * (change or drop a player's input before it moves their character) and corrected (a game went back to the room's word).
 */
export interface PhysicsHookHandlers {
  /** Where the world is run: before a character holds a body. Answer false to refuse it: the hands pass it over until they're let down, and a player's game that already showed the hold is put right. */
  beforeGrab: (isAllowed: boolean, attempt: { characterId: string; bodyId: string; roomState: any }) => boolean | void;
  /** Where the world is run: before something that fell below fallOutHeightM is put back where it started (a character's feet, a body's middle). Answer another place. */
  beforePutBack: (positionM: Point, fallen: { id: string; isCharacter: boolean; roomState: any }) => Point | void;
  /** A character took hold of a body: in every player's game as it shows there, and where the world is run. */
  grabbed: (grab: { characterId: string; bodyId: string }) => void;
  /** A character let go of a body, thrown or not. */
  released: (release: { characterId: string; bodyId: string; isThrown: boolean }) => void;
  /** A moving body hit something at 1.2 metres a second or more: a fixed or moving body (otherBodyId) or a character (otherCharacterId), the other null. */
  bodyHit: (hit: { bodyId: string; otherBodyId: string | null; otherCharacterId: string | null; speedMPerSec: number }) => void;
}

// ---- A world in play ----

/** What moves a character: a player's stick and buttons. */
export interface CharacterInput {
  /** The stick, -1 to 1: moveX to the view's right, moveY forward along it. A number past either end is held to it. */
  moveX: number;
  moveY: number;
  /** Where the player looks, in radians about Y: at 0 along +Z, at PI / 2 along +X (forward is x sin(viewYawRad), z cos(viewYawRad)). For a three.js camera looking along its -Z, it's camera.rotation.y + Math.PI. */
  viewYawRad: number;
  /** How high the hands are held, 0 (by the shins, to pick up from the floor) to 100 (overhead); default 50. It aims a grab and a throw too. */
  liftPct: number;
  /** Held: the hands are out, and take hold of what they reach in front of the character. Let go: they let go. */
  isGrabbing: boolean;
  /** A press: counts once, at the next step. */
  jump: boolean;
  /** A press: throws what's held, the way the player looks. The hands hold nothing again until isGrabbing is let go. */
  throw: boolean;
}

/** Where and how to draw a character this frame. */
export interface DrawnCharacter {
  /** Where its feet are. */
  positionM: Point;
  /** Where it faces, in radians about Y, as a three.js object's rotation.y takes it for a body that faces +Z. */
  facingYawRad: number;
  velocityMPerSec: Point;
  /** How fast it moves over the ground, how fast it rises, and whether it stands: what @zaisma/body's playMovement takes. */
  speedMPerSec: number;
  riseSpeedMPerSec: number;
  isOnGround: boolean;
  /** The body it holds, or null. */
  heldBodyId: string | null;
  /** Where its hands are while it holds something, or null. */
  handPositionM: Point | null;
  /** How hard its hands pull, 0 to 100 of all they can: at 100 the thing is more than it can lift alone. */
  loadPct: number;
}

export interface BodyState {
  positionM: Point;
  rotation: Rotation;
  velocityMPerSec: Point;
  /** How fast it turns about each axis. */
  spinRadPerSec: Point;
  /** Whether it's at rest: still, and costing nothing until something touches it. A fixed body always is. */
  isResting: boolean;
  /** The characters holding it. */
  holderCharacterIds: string[];
}

/** What a game calls on a world in play: createPhysics's answer, and what net.use(physicsKind(...)) answers. */
export interface Physics {
  readonly settings: Settings<PhysicsSettingValues>;
  readonly hooks: Hooks<PhysicsHookHandlers>;
  readonly world: PhysicsWorld;
  /** Whether this game runs the world: alone, or as the room's host on the relay. Then addBody, setBody and the like work here. */
  readonly isInCharge: boolean;
  /** Whether the world is here yet: at once alone or in charge, else once the room has said how it is (a moment after joining). */
  readonly isReady: boolean;
  /** This player's own character's id: their player id (alone: "player", or createPhysics's playerId). */
  readonly ownCharacterId: string;

  /** Every body's id. */
  bodyIds(): string[];
  hasBody(bodyId: string): boolean;
  /** A body's declaration, checked: its shapes and sizes, to build what's drawn from. null for a body that isn't here. */
  bodyDeclaration(bodyId: string): CheckedBody | null;
  /** Where to draw a body this frame, smooth between steps. null for a body that isn't here. */
  drawnBody(bodyId: string): { positionM: Point; rotation: Rotation } | null;
  /** Puts a three.js object, or anything with position.set and quaternion.set, where a body is drawn this frame. Answers false for a body that isn't here. */
  applyTo(object3d: { position: { set(x: number, y: number, z: number): unknown }; quaternion: { set(...parts: number[]): unknown } }, bodyId: string): boolean;
  /** A body as the world has it now. null for a body that isn't here. */
  bodyState(bodyId: string): BodyState | null;

  /**
   * Where this game is in charge: adds a body of one of the world's bodyKinds while playing. Answers false when its id
   * is taken or this game isn't in charge. With a game server, throws PieceError "not_in_charge": add it there. Also
   * "bad_body" (no such kind, or shapes given: a body added while playing is one of the world's kinds), "too_many_bodies".
   */
  addBody(declaration: AddedBody): boolean;
  /** Where this game is in charge: removes a moving body. The fixed world stays. */
  removeBody(bodyId: string): boolean;
  /** Where this game is in charge: puts a moving body somewhere at once; only the fields given change. Throws PieceError "unknown_body". */
  setBody(bodyId: string, changes: { positionM?: Point; rotationDeg?: TurnDeg; velocityMPerSec?: Point; spinRadPerSec?: Point }): boolean;
  /** Where this game is in charge: a sudden change of speed, whatever the body weighs. */
  pushBody(bodyId: string, pushMPerSec: Point): boolean;

  /** Every character's id: a player's is their player id. */
  characterIds(): string[];
  hasCharacter(characterId: string): boolean;
  /**
   * This player's input from now on: only the fields given change. Call it whenever input changes, or every frame.
   * With { characterId }, a bot's, where this game is in charge. Answers false when this game doesn't move that
   * character. Throws PieceError "bad_input" for a field inputs don't have or a value that isn't what the field takes.
   */
  setInput(input: Partial<CharacterInput>, setOptions?: { characterId?: string }): boolean;
  /** Where and how to draw a character this frame. null for one that isn't here yet. */
  drawnCharacter(characterId: string): DrawnCharacter | null;
  /** Where this game is in charge: adds a character. With a player's id it's theirs (playerCharacterMode "by_game"); with another id, a bot moved by setInput. */
  addCharacter(characterId: string, addOptions?: { positionM?: Point }): boolean;
  removeCharacter(characterId: string): boolean;
  /** Where this game is in charge: puts a character somewhere at once, standing, its hands empty: a respawn, a checkpoint. */
  setCharacter(characterId: string, changes: { positionM: Point }): boolean;

  /** Hears "bodyAdded", "bodyRemoved", "characterAdded" or "characterRemoved": listener(id). Answers a function that stops listening. */
  on(eventName: "bodyAdded" | "bodyRemoved" | "characterAdded" | "characterRemoved", listener: (id: string) => void): () => void;
}

/** A world played alone. */
export interface AlonePhysics extends Physics {
  /**
   * Call every frame: runs the fixed steps that are due. Give the game's own clock in milliseconds to pause the world
   * (a clock that stops) or slow it (one that runs slow); left out, it's the page's.
   */
  update(nowMs?: number): void;
}

export interface CreatePhysicsOptions {
  settings?: Partial<PhysicsSettingValues>;
  hooks?: Partial<PhysicsHookHandlers>;
  /** Fixed steps a second, 1 to 60; default 30. */
  ticksPerSec?: number;
  /** The id of the player's own character; default "player". */
  playerId?: string;
}

/**
 * A physics world played alone, with no room: the player's character is in it at once, and update() steps it.
 * Throws PieceError "engine_not_loaded" before loadPhysics() has finished, "bad_world", "bad_body", "unknown_argument".
 */
export declare function createPhysics(world: PhysicsWorld | WorldDeclaration, createOptions?: CreatePhysicsOptions): AlonePhysics;

// ---- Online ----

/** What a game server's own code calls on a room's world: physics.onServer(state, room). */
export interface ServerPhysics {
  /**
   * This room's settings. They start as the kind's (physicsKind's settings, and physics.settings after), are kept
   * with the room's state, and changing them changes this room alone, for every player in it.
   */
  readonly settings: Settings<PhysicsSettingValues>;
  bodyIds(): string[];
  hasBody(bodyId: string): boolean;
  bodyState(bodyId: string): BodyState | null;
  /** Adds a body of one of the world's bodyKinds. Answers false when its id is taken. */
  addBody(declaration: AddedBody): boolean;
  removeBody(bodyId: string): boolean;
  setBody(bodyId: string, changes: { positionM?: Point; rotationDeg?: TurnDeg; velocityMPerSec?: Point; spinRadPerSec?: Point }): boolean;
  pushBody(bodyId: string, pushMPerSec: Point): boolean;
  characterIds(): string[];
  hasCharacter(characterId: string): boolean;
  /** A character now: where its feet are, how it moves, and what it holds. null for one that isn't here. */
  characterState(characterId: string): { positionM: Point; facingYawRad: number; velocityMPerSec: Point; isOnGround: boolean; heldBodyId: string | null } | null;
  /** Adds a character: with a player's id theirs (playerCharacterMode "by_game"), with another id a bot moved by setInput. */
  addCharacter(characterId: string, addOptions?: { positionM?: Point }): boolean;
  removeCharacter(characterId: string): boolean;
  setCharacter(characterId: string, changes: { positionM: Point }): boolean;
  /** A bot's input from now on. Answers false for a player's character. */
  setInput(characterId: string, input: Partial<CharacterInput>): boolean;
}

/** Shared physics, as a world on the online core: with its own settings and hooks on it. */
export interface PhysicsKind extends Kind<Physics, ServerPhysics> {
  readonly settings: Settings<PhysicsSettingValues>;
  readonly hooks: Hooks<PhysicsHookHandlers>;
  readonly world: PhysicsWorld;
}

/**
 * Shared physics for a world: a kind of sync for createNet(room).use(...) in the game and, with a game server, for
 * defineNetServer's kinds there (from "./pieces/@zaisma/physics/server.js": server.d.ts). Each kind once per room,
 * used right after createNet like every kind. The world's declaration must be the same on every side: it's what
 * nobody is ever sent.
 *
 * - On the relay (createNet(room)), the host's game runs the world, and the next host's carries on when it leaves.
 *   Nothing to write, and no time on a game server. The world waits while the host's tab is hidden.
 * - With a game server (createNet(room, { authorityKind: "server" })), the server runs it: nobody's tab holds the
 *   world up, and nobody's game can cheat it. It steps only while something moves, and costs nothing at rest.
 *
 * net.use answers a Physics: the same calls as alone, with net.update() in place of update(). Throws PieceError
 * "engine_not_loaded" from net.use before loadPhysics() has finished; "bad_world", "bad_body", "unknown_argument".
 */
export declare function physicsKind(world: PhysicsWorld | WorldDeclaration, kindOptions?: { settings?: Partial<PhysicsSettingValues>; hooks?: Partial<PhysicsHookHandlers> }): PhysicsKind;

export type { Hooks, Settings };
/**
 * Every error of this piece is a PieceError with pieceName "@zaisma/physics": code is stable, field names the
 * argument at fault or is null, fix says what to do. Its codes: unknown_argument, bad_argument, bad_world, bad_body,
 * bad_input, bad_character_id, unknown_body, unknown_character, unknown_event, too_many_bodies, too_many_characters,
 * not_in_charge, engine_not_loaded, engine_unreachable; and @zaisma/piece's unknown_setting, bad_setting,
 * unknown_hook, bad_hook. What the online core refuses is a PieceError of "@zaisma/net".
 */
export type PhysicsErrorCode = PieceError["code"];
