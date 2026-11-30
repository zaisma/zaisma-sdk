/**
 * @zaisma/physics: physics that works as it's added, alone and online, for every kind of game. One world of bodies
 * (moving, kinematic or fixed), ground for a big outdoor map laid only where things are, joints, wheeled vehicles,
 * seats, collision layers and queries, and characters whose movement is the piece's walk or the game's own. The
 * engine under it is Rapier, shipped with the piece.
 *
 * Online it's a world on the online core (@zaisma/net's worldKind), and the game writes nothing for the sync:
 * - Whoever is in charge of the room runs the world: the game server when the game has one, else the host's game.
 * - A player's own moves answer at once: their game steps the same world a little ahead and settles to the room's
 *   word, easing what was off instead of jumping. Every place steps on exactly the numbers the wire carries, so a
 *   player's game and the game server don't drift apart between words.
 * - Other players are drawn where they are, and what one of them pushes, rides or holds is drawn with them.
 * - A body at rest costs nothing: it's said once where it stopped, and a room where nothing moves sends nothing.
 *
 * What belongs to one kind of game is a character kind on top: the piece's own walk (walkingCharacters), a game's
 * own (defineCharacterKind: a shooter's thrusters, a farm's speed by surface), or a piece's, like
 * @zaisma/physics-party's hands that grab, carry and throw.
 *
 * @example
 * // world.js: the world, in a file of its own. With a game server, the same file goes in zaisma-server/ too.
 * import { definePhysicsWorld } from "./pieces/@zaisma/physics/world.js";
 * export const yard = definePhysicsWorld({
 *   bodies: [
 *     { id: "valley", motionKind: "fixed", shapes: [{ shapeKind: "heightfield", dataPath: "levels/valley.heights", rowCount: 1501, columnCount: 1501, cellSizeM: 1 }] },
 *     { id: "cart:1", bodyKindName: "cart", positionM: { x: 700, y: 71, z: 700 } },
 *   ],
 *   bodyKinds: { cart: { massKg: 200, shapes: [{ shapeKind: "box", sizeM: { x: 1.4, y: 0.6, z: 2.2 } }], wheels: [...], seats: [{ positionM: { x: 0, y: 0.4, z: 0 } }] } },
 *   startPositionsM: [{ x: 700, y: 72, z: 705 }],
 * });
 *
 * @example
 * // Online: on the relay it needs no server code.
 * import { createNet } from "./pieces/@zaisma/net/index.js";
 * import { loadPhysics, loadPhysicsData, physicsKind } from "./pieces/@zaisma/physics/index.js";
 *
 * await loadPhysics();
 * await loadPhysicsData(yard);                          // the valley's heights, from beside the page
 * const room = await Zaisma.joinRoom();
 * const net = createNet(room);                          // with a game server: createNet(room, { authorityKind: "server" })
 * const physics = net.use(physicsKind(yard));
 * function frame() {
 *   physics.setInput({ moveX: stick.x, moveY: stick.y, viewYawRad: lookYawRad, isRunning: buttons.isHeld("run"), jump: buttons.wasPressed("jump") });
 *   net.update();
 *   for (const characterId of physics.characterIds()) drawCharacter(characterId, physics.drawnCharacter(characterId));
 * }
 */

import type { Kind } from "../net/index.js";
import type { Hooks, Settings } from "../piece/index.js";
import type * as Engine from "./rapier/rapier.js";

export { PieceError } from "../piece/index.js";

// ---- The engine ----

/**
 * Loads and starts the engine (Rapier, as WebAssembly), once: call it and wait before the first createPhysics or
 * net.use(physicsKind(...)). In a browser it fetches rapier/rapier.wasm from beside the piece's files, about 0.6 MB
 * as Zaisma serves it. Give wasm to bring it another way. Later calls answer at once. Throws PieceError
 * "engine_unreachable", "unknown_argument".
 */
export declare function loadPhysics(loadOptions?: { wasm?: BufferSource | WebAssembly.Module | Response | Promise<Response> }): Promise<void>;

/** The engine itself, started, typed (rapier/rapier.d.ts): for what the piece doesn't do for a game. Throws PieceError "engine_not_loaded" before loadPhysics. */
export declare function physicsEngine(): typeof Engine;

/**
 * In a player's game, before the world opens: fetches every data file the world's shapes read (a heightfield's
 * heights, a big mesh), from beside the page or with readFile(path) answering its bytes. A game server reads them
 * itself, from its own folder, as the world opens. Throws PieceError "bad_data_file", "data_file_unreachable".
 */
export declare function loadPhysicsData(world: PhysicsWorld, loadOptions?: { readFile?(path: string): Promise<ArrayBuffer | ArrayBufferView> }): Promise<void>;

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
 * - "mesh": a level's ground and walls as they are, only on a fixed body: pointsM and triangleIndices (up to 50,000
 *   triangles), or dataPath for a file of them (up to 2,000,000; loadPhysicsData says how it's written).
 * - "heightfield": a big outdoor map's ground, only on a fixed body: rowCount by columnCount heights (2 to 4,096
 *   each) cellSizeM apart, the first at the shape's place, a row running along +x and the next row cellSizeM along
 *   +z; heightsM, or dataPath for a file of them (32-bit floats, little endian, row after row). It's laid in tiles
 *   only near what moves (world.groundReachM), so a valley kilometres across costs what its busy corners cost.
 */
export interface ShapeDeclaration {
  shapeKind: "box" | "ball" | "capsule" | "cylinder" | "hull" | "mesh" | "heightfield";
  sizeM?: Point;
  radiusM?: number;
  heightM?: number;
  pointsM?: number[];
  triangleIndices?: number[];
  dataPath?: string;
  heightsM?: number[] | Float32Array;
  rowCount?: number;
  columnCount?: number;
  cellSizeM?: number;
  /** Where the shape sits in its body; default its middle. */
  positionM?: Point;
  /** How the shape is turned in its body; default not at all. */
  rotationDeg?: TurnDeg;
}

/** A wheel of a vehicle: where it hangs from the body, its size, its springs, and whether it steers and drives. */
export interface WheelDeclaration {
  positionM: Point;
  radiusM: number;
  /** The spring's length at rest, default 0.3 m; and how far it travels, default 0.25 m. */
  suspensionRestM?: number;
  suspensionTravelM?: number;
  /** Default false. */
  isSteered?: boolean;
  /** Default true. */
  isDriven?: boolean;
}

/** How a vehicle drives: its engine, brakes, steering and springs. */
export interface VehicleDeclaration {
  /** All the driven wheels together, default 4000 N. */
  maximumEngineForceNewtons?: number;
  /** Each wheel, default 60. */
  maximumBrakeForceNewtons?: number;
  /** Default 32. */
  maximumSteerDeg?: number;
  suspensionStiffnessNumber?: number;
  suspensionDampingNumber?: number;
  /** How hard the tyres grip before they slip, default 10.5. */
  frictionSlipNumber?: number;
  /** How hard they grip sideways, default 1. */
  sideFrictionNumber?: number;
}

/** What a body is made of: its shapes, its weight, its surface, its layer, and its wheels and seats when it has them. */
export interface BodyKindDeclaration {
  /** How heavy it is, 0.01 to 100000 kg; default worked out from its size (250 kg a cubic metre). */
  massKg?: number;
  /** How much of a hit's speed comes back, 0 to 100; default the world's (bouncePct). */
  bouncePct?: number;
  /** How much its surface holds on (its friction), 0 to 300; default the world's (gripPct). */
  gripPct?: number;
  /** Whether a character kind's hands may take hold of it; default true. */
  canBeGrabbed?: boolean;
  /** One of the world's collisionLayers; default "body". */
  collisionLayerName?: string;
  /** Wheels make it a vehicle, driven by whoever sits in its first seat. */
  wheels?: readonly WheelDeclaration[];
  vehicle?: VehicleDeclaration;
  /** Where characters sit, up to 8: the first is the driver's. */
  seats?: readonly { positionM: Point; facingYawDeg?: number }[];
  shapes: readonly ShapeDeclaration[] | ShapeDeclaration[];
}

/** A body: a thing in the world, made of 1 to 16 shapes of its own, or one of the world's bodyKinds. */
export interface BodyDeclaration extends Partial<BodyKindDeclaration> {
  /** 1 to 64 letters, digits, "_", ".", ":" or "-": "sofa", "crate:3". */
  id: string;
  /** One of the world's bodyKinds, by name: the body is made as the kind says, with nothing of its own but its place. */
  bodyKindName?: string;
  /**
   * "moving" (the default): physics moves it. "kinematic": it moves by its own speed and spin (a lift, a platform, a
   * door the game swings), pushing what's in its way and pushed by nothing. "fixed": the world that never moves.
   */
  motionKind?: "moving" | "kinematic" | "fixed";
  /** Where its middle starts; default the middle of the world. */
  positionM?: Point;
  /** How it starts turned; default not at all. */
  rotationDeg?: TurnDeg;
}

/** A body added while playing: one of the world's bodyKinds, somewhere. */
export interface AddedBody {
  id: string;
  bodyKindName: string;
  positionM?: Point;
  rotationDeg?: TurnDeg;
}

/**
 * A joint: two bodies (or a body and a character, or a body and the world) held together. "fixed" holds them as
 * one; "ball" at a point, turning any way; "hinge" turning about axis (a door; minimumNumber and maximumNumber limit
 * it, in radians); "slider" sliding along axis (limits in metres); "spring" pulling toward restLengthM apart
 * (stiffnessNumber, dampingNumber); "rope" never further than restLengthM apart.
 */
export interface JointDeclaration {
  id: string;
  jointKind: "fixed" | "ball" | "hinge" | "slider" | "spring" | "rope";
  bodyId: string;
  /** The other body's or character's id; left out, the world itself, otherAnchorM then a place in the world. */
  otherBodyId?: string;
  /** Where it holds each, in each one's own space. */
  anchorM?: Point;
  otherAnchorM?: Point;
  axis?: Point;
  minimumNumber?: number;
  maximumNumber?: number;
  restLengthM?: number;
  stiffnessNumber?: number;
  dampingNumber?: number;
}

export interface WorldDeclaration {
  /** The world's bodies, up to 1000. A body added while playing (addBody) counts too. */
  bodies?: readonly BodyDeclaration[];
  /** Kinds of body by name, up to 250: bodies that are alike, and what can be added while playing. */
  bodyKinds?: Record<string, BodyKindDeclaration>;
  /** Joints there from the start, up to 1000 with those added while playing. */
  joints?: JointDeclaration[];
  /**
   * Layers by name, up to 15, with the layers each touches (both ways: a layer touches another when either says so).
   * "world" (fixed bodies'), "body" (moving bodies') and "character" (characters') are where things are unless they
   * say otherwise. Default: those three, all touching all. "riding" is the piece's own: what sits in a seat is on it,
   * touching nothing.
   */
  collisionLayers?: Record<string, { touches?: string[] }>;
  /**
   * How big every character is (heightM default 1.5, radiusM default 0.28), the highest step it walks up
   * (stepHeightM, default 0.35) and the steepest slope it climbs (maximumSlopeDeg, default 50).
   */
  character?: { heightM?: number; radiusM?: number; stepHeightM?: number; maximumSlopeDeg?: number };
  /** "on_join" (the default): every player gets a character with their id as they join. "by_game": the game adds them (addCharacter). */
  playerCharacterMode?: "on_join" | "by_game";
  /** Where characters start, their feet on the ground: each new character takes the next, round again. */
  startPositionsM?: Point[];
  /** The height below which anything that falls is put back where it started; default -30. */
  fallOutHeightM?: number;
  /** How many engine steps each of the room's fixed steps takes, 1 to 8; default 2 (60 a second in a 30-a-second room: what cars and quick things want). */
  substepCount?: number;
  /** How far round what moves a heightfield is laid, 2 to 1000 m; default 24. */
  groundReachM?: number;
}

/** A world, checked: what createPhysics and physicsKind take. */
export interface PhysicsWorld {
  readonly isPhysicsWorld: true;
  readonly bodies: readonly CheckedBody[];
  readonly bodyKinds: readonly { name: string; declared: BodyKindDeclaration }[];
  readonly joints: readonly JointDeclaration[];
  readonly collisionLayers: readonly { name: string; touchedNames: string[] }[];
  readonly character: { heightM: number; radiusM: number; stepHeightM: number; maximumSlopeDeg: number };
  readonly playerCharacterMode: "on_join" | "by_game";
  readonly startPositionsM: readonly Point[];
  readonly fallOutHeightM: number;
  readonly substepCount: number;
  readonly groundReachM: number;
}

/** A body's declaration, checked: every field there, its turns as rotations. */
export interface CheckedBody {
  id: string;
  /** 0 for a body with shapes of its own; else the place of its kind among the world's bodyKinds, from 1. */
  bodyKindNumber: number;
  motionKind: "moving" | "kinematic" | "fixed";
  positionM: Point;
  rotation: Rotation;
  massKg: number | null;
  bouncePct: number | null;
  gripPct: number | null;
  canBeGrabbed: boolean;
  collisionLayerName: string;
  shapes: readonly unknown[];
  wheels: readonly Required<WheelDeclaration>[];
  vehicle: Required<VehicleDeclaration> | null;
  seats: readonly { positionM: Point; facingYawRad: number }[];
}

/** Checks a world: what createPhysics and physicsKind take. Throws PieceError "bad_world", "bad_body", "bad_joint" naming the field at fault. */
export declare function definePhysicsWorld(world?: WorldDeclaration): PhysicsWorld;

// ---- Characters ----

/** A character as a character kind's step sees it. Change facingYawRad, isGrounded, airTickCount, velocity (a kinematic one's) and own in place. */
export interface SteppedCharacter {
  readonly id: string;
  /** A kinematic character's speed, metres a second: the engine keeps none for it. A dynamic one's is rigidBody.linvel(). */
  velocity: Point;
  facingYawRad: number;
  isGrounded: boolean;
  airTickCount: number;
  /** The kind's own fields, by name. */
  own: Record<string, any>;
  readonly rigidBody: Engine.RigidBody;
  readonly collider: Engine.Collider;
}

/** A query's hit: whose it was (a body's or a character's id, the other null), where, the surface's normal there, and how far along. */
export interface QueryHit {
  bodyId: string | null;
  characterId: string | null;
  pointM: Point;
  normal: Point;
  distanceM: number;
}
export interface RayQuery {
  fromM: Point;
  directionM: Point;
  maximumDistanceM: number;
  /** Only these layers; default all. */
  collisionLayerNames?: string[];
  /** A body's or character's id to look past: the one asking. */
  excludedId?: string;
}
export interface BallCastQuery extends RayQuery {
  radiusM: number;
}
export interface BallOverlapQuery {
  centerM: Point;
  radiusM: number;
  collisionLayerNames?: string[];
  excludedId?: string;
}

/** The world's numbers a step moves by: the piece's settings, turned by a character kind's own. */
export interface PhysicsTuning {
  gravityMPerSecPerSec: number;
  bouncePct: number;
  gripPct: number;
  linearDampingNumber: number;
  angularDampingNumber: number;
  characterMassKg: number;
  walkSpeedMPerSec: number;
  jumpSpeedMPerSec: number;
  [tuned: string]: number;
}

/** What a character kind's step reaches: the world's queries, the move, and whose step it is. */
export interface CharacterStepContext {
  tickIndex: number;
  tickDurationSec: number;
  isReplay: boolean;
  /** Whether this place is the word on the world (the game server, or the host's game on the relay). */
  isInCharge: boolean;
  tuning: PhysicsTuning;
  /** Says something happened in this step, as @zaisma/net's emit: told once, where the step is first run. */
  emit(eventName: string, payload?: unknown, emitOptions?: { entityId?: string }): void;
  /**
   * Moves a kinematic character by as much of movedM as the world lets it: sliding along walls, up steps and slopes
   * it can climb, snapped down to the ground under it, pushing what's in its way. Answers how far it went and
   * whether it stands.
   */
  moveAndSlide(character: SteppedCharacter, movedM: Point): { movedM: Point; isGrounded: boolean };
  castRay(query: RayQuery): QueryHit | null;
  castBall(query: BallCastQuery): QueryHit | null;
  overlapBall(query: BallOverlapQuery): { bodyId: string | null; characterId: string | null }[];
  /** The engine, for what the piece doesn't do. */
  engine: typeof Engine;
  rapierWorld: Engine.World;
}

/** A field as @zaisma/net declares one (index.d.ts there, "Shapes"). */
export type FieldDeclaration = import("../net/index.js").FieldDeclaration;
export type FieldGroupDeclaration = import("../net/index.js").FieldGroupDeclaration;

export interface CharacterKindDeclaration {
  /** Lowercase words joined by underscores, the same in the game and on its game server. */
  name: string;
  /** "kinematic" (the default): the kind moves it with moveAndSlide. "dynamic": physics moves it, and the kind pushes it with forces. */
  bodyKind?: "kinematic" | "dynamic";
  /** What the kind keeps of each character beyond the piece's own (fuel, stamina, cooldowns): shared on the wire. */
  stateFields?: (FieldDeclaration | FieldGroupDeclaration)[];
  /** What moves it. */
  inputFields: FieldDeclaration[];
  /** One fixed step of one character, the same in every player's game and on the game server. */
  step(character: SteppedCharacter, input: Record<string, any>, stepContext: CharacterStepContext): void;
  /** How a driver's input drives what it sits in: each -1 to 1. Default the stick's (moveY, moveX, isBraking). */
  vehicleControls?(input: Record<string, any>): { engineNumber: number; steerNumber: number; brakeNumber: number };
  /** Step before the world's first engine step instead of just after it (a dynamic kind that pushes with forces). */
  isSteppedBeforeWorld?: boolean;
}
export interface CharacterKind extends CharacterKindDeclaration {
  readonly isCharacterKind: true;
}

/**
 * A character kind of the game's own: its movement rules, its fields, its input. Declare it in a file both sides
 * import (from world.js, at the same place in a game and its game server). Throws PieceError "bad_character_kind".
 */
export declare function defineCharacterKind(declaration: CharacterKindDeclaration): CharacterKind;
/** The piece's own character kind: walks and runs where the stick points along the view, jumps, steps up, slides along walls, drives what it sits in. */
export declare function walkingCharacters(): CharacterKind;
/** One step of the piece's walk, for a kind of the game's own to call for its walking part. */
export declare function walkStep(character: SteppedCharacter, input: Record<string, any>, stepContext: CharacterStepContext): void;
/** Where the player pushes, in the world, from a stick and where they look. */
export declare function wishOf(input: { moveX?: number; moveY?: number; viewYawRad?: number }): { x: number; z: number; lengthNumber: number };
/** Drives a vehicle from its driver's stick: moveY forward and back, moveX steering, isBraking. */
export declare function stickVehicleControls(input: Record<string, any>): { engineNumber: number; steerNumber: number; brakeNumber: number };

// ---- Settings and hooks ----

export interface PhysicsSettingValues {
  /** How fast things fall, metres a second each second; default 9.81. */
  gravityMPerSecPerSec: number;
  /** How much of a hit's speed comes back, 0 to 100; default 10. */
  bouncePct: number;
  /** How much surfaces hold on, 0 to 300; default 70. */
  gripPct: number;
  /** How fast walking characters walk, 0 to 40; default 4.5 (running is 1.8 times this). */
  walkSpeedMPerSec: number;
  /** How high walking characters jump, 0 to 20; default 1. */
  jumpHeightM: number;
  /** How heavy a character is, 1 to 1000; default 70. */
  characterMassKg: number;
}

export interface PhysicsHookHandlers {
  /** Where the world is run: something fell out of the world and goes back. Answer where instead. */
  beforePutBack: (positionM: Point, fallen: { id: string; isCharacter: boolean; roomState: any }) => Point | void;
  /** In every game: a moving body hit something hard enough to hear. */
  bodyHit: (hit: { bodyId: string | null; otherBodyId: string | null; otherCharacterId: string | null; speedMPerSec: number }) => void;
}

// ---- What a game calls ----

/** A body as the world has it now. */
export interface BodyState {
  positionM: Point;
  rotation: Rotation;
  velocityMPerSec: Point;
  spinRadPerSec: Point;
  motionKind: "moving" | "kinematic" | "fixed";
  collisionLayerName: string;
  isResting: boolean;
  riderCharacterIds: string[];
  /** A character kind's own (with @zaisma/physics-party: holderCharacterIds on a body; heldBodyId, handPositionM, loadPct on a character). */
  [kindOwn: string]: any;
}

/** A character as the world has it, or as it's drawn: its feet, facing, speed, footing, what it rides, and its kind's own fields. */
export interface CharacterView {
  characterId: string;
  positionM: Point;
  facingYawRad: number;
  velocityMPerSec: Point;
  speedMPerSec: number;
  riseSpeedMPerSec: number;
  isOnGround: boolean;
  rideBodyId: string | null;
  seatIndex: number | null;
  collisionLayerName: string;
  own: Record<string, any>;
  /** A character kind's own (with @zaisma/physics-party: holderCharacterIds on a body; heldBodyId, handPositionM, loadPct on a character). */
  [kindOwn: string]: any;
}

/** What changes the world, the same alone, in a player's game that runs it, and on a game server. */
export interface PhysicsChanges {
  bodyIds(): string[];
  hasBody(bodyId: string): boolean;
  bodyState(bodyId: string): BodyState | null;
  /** Adds a body of one of the world's bodyKinds. Answers false when the id is taken. */
  addBody(body: AddedBody): boolean;
  removeBody(bodyId: string): boolean;
  /** Sets a body at once: its place and turn (a teleport), its speed or spin, how it moves (a parked cart made fixed), its layer. */
  setBody(bodyId: string, changes: { positionM?: Point; rotationDeg?: TurnDeg; velocityMPerSec?: Point; spinRadPerSec?: Point; motionKind?: "moving" | "kinematic" | "fixed"; collisionLayerName?: string }): boolean;
  /** A sudden change of a body's speed, as a hit gives. */
  pushBody(bodyId: string, pushMPerSec: Point): boolean;
  characterIds(): string[];
  hasCharacter(characterId: string): boolean;
  characterState(characterId: string): CharacterView | null;
  addCharacter(characterId: string, addOptions?: { positionM?: Point }): boolean;
  removeCharacter(characterId: string): boolean;
  /** Sets a character at once: its feet's place (a teleport), speed, facing, layer, or its kind's own fields. */
  setCharacter(characterId: string, changes: { positionM?: Point; velocityMPerSec?: Point; facingYawRad?: number; collisionLayerName?: string; own?: Record<string, any> }): boolean;
  /** Seats a character in a body's seat (the first drives one with wheels); with bodyId null, lets it out where it is. Answers false for a seat that's taken. */
  seatCharacter(characterId: string, bodyId: string | null, seatIndex?: number): boolean;
  jointIds(): string[];
  /** Adds a joint while playing. */
  addJoint(joint: JointDeclaration): boolean;
  removeJoint(jointId: string): boolean;
  /** Lets a joint go (isEnabled false), or holds again. */
  setJoint(jointId: string, changes: { isEnabled: boolean }): boolean;
  isJointEnabled(jointId: string): boolean;
  castRay(query: RayQuery): QueryHit | null;
  castBall(query: BallCastQuery): QueryHit | null;
  overlapBall(query: BallOverlapQuery): { bodyId: string | null; characterId: string | null }[];
}

/** What a game calls on a world in play, alone or online. */
export interface Physics extends PhysicsChanges {
  readonly settings: Settings<PhysicsSettingValues>;
  readonly hooks: Hooks<PhysicsHookHandlers>;
  /** The character kind's own settings and hooks (a piece built on physics), or null. */
  readonly characterSettings: Settings<any> | null;
  readonly characterHooks: Hooks<any> | null;
  readonly world: PhysicsWorld;
  /** Whether this game runs the world: alone, or as the room's host on the relay. Where it doesn't, the changes answer false (on the relay) or throw "not_in_charge" (with a game server: change it there). */
  readonly isInCharge: boolean;
  /** Whether the world is here yet: at once alone or in charge, else once the room has said how it is. */
  readonly isReady: boolean;
  readonly ownCharacterId: string;
  bodyDeclaration(bodyId: string): CheckedBody | null;
  /** Where to draw a body this frame, and a vehicle's steering for its wheels. */
  drawnBody(bodyId: string): { positionM: Point; rotation: Rotation; steerNumber: number } | null;
  /** Puts a three.js object where a body is drawn this frame. */
  applyTo(object3d: { position: { set(x: number, y: number, z: number): void }; quaternion: { set(...parts: number[]): unknown } }, bodyId: string): boolean;
  /** This player's input from now on, or with { characterId } a bot's this game moves: the character kind's input fields. */
  setInput(input: Record<string, any>, setOptions?: { characterId?: string }): boolean;
  /** Where and how to draw a character this frame: what @zaisma/body's playMovement takes, and the kind's own fields. */
  drawnCharacter(characterId: string): CharacterView | null;
  /** Lays the ground near a place for the next step, though nothing moves there: under a camera looking past, before a query far off. */
  keepGroundNear(pointM: Point): void;
  on(eventName: "bodyAdded" | "bodyRemoved" | "characterAdded" | "characterRemoved", listener: (id: string) => void): () => void;
}

/** A world played alone: Physics, and update() every frame. */
export interface AlonePhysics extends Physics {
  /** Runs the fixed steps that are due on the clock given (the page's, left out). */
  update(nowMs?: number): void;
  /** Hears what a character kind's step said happened (emit). */
  onEmitted(listener: (emitted: { entityId: string | null; eventName: string; payload: unknown; tickIndex: number }) => void): () => void;
}

/** Physics' calls on a game server: physics.onServer(state, room). */
export interface ServerPhysics extends PhysicsChanges {
  /** This room's settings: changing them changes this room alone. */
  readonly settings: Settings<PhysicsSettingValues>;
  /** This room's character kind's settings, or null. */
  readonly characterSettings: Settings<any> | null;
  /** A bot's input from now on. Answers false for a player's character. */
  setInput(characterId: string, input: Record<string, any>): boolean;
  /** What steps said happened since this was last asked (emit). */
  takeEmitted(): unknown[];
}

export interface PhysicsKindOptions {
  settings?: Partial<PhysicsSettingValues>;
  hooks?: Partial<PhysicsHookHandlers>;
  /** How the world's characters move: the piece's walk (the default), a game's own, or a piece's (@zaisma/physics-party). */
  characters?: CharacterKind | CharacterKindDeclaration;
}

export interface PhysicsKind extends Kind<Physics, ServerPhysics> {
  readonly settings: Settings<PhysicsSettingValues>;
  readonly hooks: Hooks<PhysicsHookHandlers>;
  readonly world: PhysicsWorld;
  readonly characterKind: CharacterKind & { settings?: Settings<any> };
}

/** Shared physics for a world: a kind of sync for createNet(room).use and defineNetServer's kinds. */
export declare function physicsKind(world: PhysicsWorld | WorldDeclaration, kindOptions?: PhysicsKindOptions): PhysicsKind;

export interface CreatePhysicsOptions extends PhysicsKindOptions {
  /** Fixed steps a second, 1 to 60; default 30. */
  ticksPerSec?: number;
  /** This player's own character's id; default "player". */
  playerId?: string;
}

/** A world played alone, with no room. Throws PieceError "engine_not_loaded" before loadPhysics() has finished. */
export declare function createPhysics(world: PhysicsWorld | WorldDeclaration, createOptions?: CreatePhysicsOptions): AlonePhysics;
