/**
 * @zaisma/character: a third-person character that feels good to play, for three.js, alone and online.
 *
 * - Movement: snappy on the ground, a little less in the air, a forgiving jump just after running off a ledge and a
 *   press kept a moment before landing; steps and kerbs walked up, ramps stood on, walls slid along. MOVEMENT.md
 *   writes the step down exactly, for another engine to follow.
 * - Camera: turns freely (hold the right mouse button, drag on a phone, the right stick), zooms with the wheel, comes
 *   in front of walls, locks over the shoulder for fighting and aiming, and zoomed all the way in is the character's
 *   own eyes.
 * - Abilities: cast from a slot, with a windup, a window that hits and a recovery, then a cooldown. A hit takes healthPointCount,
 *   knocks back and up, and stuns a moment.
 * - Online, on the online core (@zaisma/net): a player's own moves answer at once; with a game server, the server is
 *   the word and judges every hit by what its attacker saw; with no server code, the one who was hit judges it.
 * - Looks: every character stands on the default body in its own look (skin, hair, face), or on the game's own model
 *   (makeModel), and walks, jumps and swings by itself.
 *
 * Every piece of it is optional, and nothing in it is a look a game must keep.
 *
 * @example
 * // fighter.js: the level and the character, in a file of its own. With a game server, the same file goes in
 * // zaisma-server/ too, so a character moves the same on both.
 * import { defineCharacter, defineLevel } from "./pieces/@zaisma/character/define.js";
 * export const arena = defineLevel({
 *   shapes: [
 *     { shapeKind: "box", positionM: { x: 0, y: -0.5, z: 0 }, sizeM: { x: 60, y: 1, z: 60 } },
 *     { shapeKind: "box", positionM: { x: 4, y: 0.5, z: 0 }, sizeM: { x: 6, y: 0.3, z: 3 }, rotationDeg: { x: 0, y: 0, z: 12 } }, // a ramp
 *   ],
 *   startPositionsM: [{ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }],
 * });
 * export const fighter = defineCharacter({
 *   level: arena,
 *   abilities: [
 *     { name: "punch", slotNumber: 1, hit: { damagePointCount: 8, knockbackMPerSec: 3 } },
 *     { name: "dash_strike", slotNumber: 2, lungeSpeedMPerSec: 16, cooldownDurationSec: 2, hit: { shapeKind: "box", sizeM: { x: 1.2, y: 1.6, z: 1.4 }, damagePointCount: 12 } },
 *   ],
 * });
 *
 * @example
 * // main.js: online, on Zaisma's relay with no server code.
 * import * as THREE from "three";
 * import { createInput } from "./pieces/@zaisma/input/index.js";
 * import { createNet } from "./pieces/@zaisma/net/index.js";
 * import { characterActions, characterKind, createCharacterView } from "./pieces/@zaisma/character/index.js";
 * import { fighter } from "./fighter.js";
 *
 * const room = await Zaisma.joinRoom();
 * const net = createNet(room);                        // with a game server: createNet(room, { authorityKind: "server" })
 * const characters = net.use(characterKind(fighter));
 * const input = createInput({ actions: { ...characterActions(fighter) }, element: renderer.domElement });
 * const view = createCharacterView({ definition: fighter, characters, net, scene, camera, input });
 * function frame(nowMs) {
 *   requestAnimationFrame(frame);
 *   input.update(nowMs);
 *   view.update(deltaSec, nowMs);                     // controls, net.update(), hits, drawing, the camera
 *   renderer.render(scene, camera);
 * }
 *
 * @example
 * // Alone: the same calls with no room.
 * const characters = createSoloCharacters(fighter);
 * characters.add("dummy:1", { state: { x: 3, z: 3 } });
 * const view = createCharacterView({ definition: fighter, characters, net: characters, scene, camera, input });
 *
 * @example
 * // Changed while playing, never by editing the piece.
 * fighter.settings.set({ jumpHeightM: 4, maximumJumpCount: 2 });  // a super double jump, for everyone
 * characters.set(characters.ownCharacterId, { walkSpeedPct: 150 }); // a haste, for one character
 * fighter.hooks.on("beforeHit", (hit, { attackerId, targetId }) => (sameTeam(attackerId, targetId) ? null : hit));
 * view.camera.settings.set({ cameraDistanceM: 10 });
 *
 * Errors are PieceError (@zaisma/piece): pieceName "@zaisma/character", a stable code, the field at fault and a fix.
 * Codes: "unknown_argument", "bad_argument", "bad_level", "bad_ability", "bad_model", "unknown_id", "bad_value", and the
 * frame's "unknown_setting", "bad_setting", "unknown_hook", "bad_hook". MIT licensed.
 */
import type { AnimationClip, Object3D, PerspectiveCamera, Vector3 } from "three";
import type { Hooks, Settings } from "../piece/index.js";
import type { Characters, Kind, Net, ServerCharacters } from "../net/index.js";
import type { Input, Binding } from "../input/index.js";
export { PieceError } from "../piece/index.js";

/** A point in metres, +Y up. */
export interface Point {
  x: number;
  y: number;
  z: number;
}

// ---- The level ----

/**
 * One shape of a level. "box": positionM (its middle), sizeM, rotationDeg (degrees about x, then y, then z, as
 * three.js turns an object: a turned box is a ramp). "mesh": pointsM (x, y, z of each point in a row) and
 * triangleIndices (three point indexes a triangle), placed by positionM and rotationDeg: a level made in any editor.
 */
export interface LevelShape {
  shapeKind: "box" | "mesh";
  positionM?: Point;
  sizeM?: Point;
  rotationDeg?: Point;
  pointsM?: number[];
  triangleIndices?: number[];
}

export interface LevelDeclaration {
  /** Up to 5,000 shapes and 200,000 triangles in all, within 2,000 m of the middle. */
  shapes?: LevelShape[];
  /** Where characters start, their feet on the ground; each id takes one of them. Default the middle. */
  startPositionsM?: Point[];
  /** Below this height a character is put back at its start. Default -50. */
  fallOutHeightM?: number;
}

/** A level, checked and built: what defineCharacter takes. The same in every game and on the game server. */
export interface Level {
  readonly isCharacterLevel: true;
  readonly triangleCount: number;
  readonly startPositionsM: readonly Point[];
  readonly fallOutHeightM: number;
  /** The first hit of a ray within maximumDistanceM: { distanceM, normal }, or null. The camera uses it to stay out of walls. */
  raycast(originM: Point, directionM: Point, maximumDistanceM: number): { distanceM: number; normal: Point } | null;
  /** The declaration, checked: for a level built from a scene, kept as a file. */
  toJson(): LevelDeclaration;
}

/** Checks a level and builds what characters collide with. Throws PieceError "bad_level", "unknown_argument". */
export declare function defineLevel(declaration?: LevelDeclaration): Level;

// ---- The character ----

/**
 * What a hit does. shapeKind "sphere" (radiusM) or "box" (sizeM: x across, y up, z ahead, turned with the attacker),
 * its middle forwardM ahead of the attacker's feet and upM above them.
 */
export interface HitDeclaration {
  shapeKind?: "sphere" | "box";
  /** Default 0.9. */
  forwardM?: number;
  /** Default 0.9. */
  upM?: number;
  /** Default 0.7. */
  radiusM?: number;
  sizeM?: Point;
  /** Health taken, a whole number. Default 10. */
  damagePointCount?: number;
  /** How fast the target is pushed away from the attacker. Default 4. */
  knockbackMPerSec?: number;
  /** How fast it's thrown up. Default 0. */
  knockUpMPerSec?: number;
  /** How long it can't move or cast. Default 0.3. */
  stunDurationSec?: number;
  /** How many it hits in one cast at most. Default 100. */
  maximumTargetCount?: number;
}

/** An ability: cast from its slot, it winds up, its hit window is open, it recovers; then it cools down. */
export interface AbilityDeclaration {
  /** Lowercase words joined by underscores, up to 40 characters: "punch", "ground_slam". */
  name: string;
  /** The input field isAbilitySlot<n>Pressed that casts it, 1 to 6. Default its place in the list, from 1. */
  slotNumber?: number;
  /** Defaults 0.12, 0.12, 0.2 and 0.45. */
  windupDurationSec?: number;
  activeDurationSec?: number;
  recoveryDurationSec?: number;
  cooldownDurationSec?: number;
  /** How fast the caster moves while casting, as a share of its walk. Default 35. */
  movementSpeedPct?: number;
  /** Default true. */
  isCastInAirAllowed?: boolean;
  /** Through the hit window, the caster rushes ahead this fast. Default 0, none. */
  lungeSpeedMPerSec?: number;
  /** Whether the caster turns to where the player looks as it casts. Default true. */
  isFacingView?: boolean;
  /** What it does to whom it touches, or null for an ability that hits nothing (a dash, a taunt). */
  hit?: HitDeclaration | null;
  /** The model's own animation to play (body.addAnimation, in makeModel or modelMade), or null for the piece's own strike. */
  animationName?: string | null;
  /** Its touch button's word, up to 12 characters. Default its name. */
  touchLabel?: string;
}

/** The movement's settings (piece.json): the same in every game and on the game server, so set them on both. */
export interface CharacterSettingValues {
  walkSpeedMPerSec: number;
  sprintSpeedPct: number;
  speedUpDurationSec: number;
  slowDownDurationSec: number;
  airControlPct: number;
  turnSpeedDegPerSec: number;
  jumpHeightM: number;
  jumpRiseDurationSec: number;
  maximumFallSpeedMPerSec: number;
  maximumJumpCount: number;
  ledgeGraceDurationSec: number;
  jumpBufferDurationSec: number;
  stepHeightM: number;
  maximumSlopeDeg: number;
  characterRadiusM: number;
  characterHeightM: number;
  maximumHealthPointCount: number;
  knockbackSlowDownDurationSec: number;
}

/**
 * The definition's hooks. Those told "in the step" run wherever a character is stepped (every player's game that
 * runs it and the game server) and never again on a replay. "Where a hit is judged" is the game server, or with no
 * server code the game of the one who was hit.
 */
export interface CharacterHookHandlers {
  /** In the step, before a cast: answer false to refuse it. Answer from the state alone. */
  beforeCast: (isAllowed: boolean, attempt: { characterId: string; abilityName: string; state: CharacterState }) => boolean | void;
  castStarted: (cast: { characterId: string; abilityName: string }) => void;
  jumped: (jump: { characterId: string; jumpNumber: number }) => void;
  landed: (landing: { characterId: string; fallSpeedMPerSec: number }) => void;
  fellOut: (fall: { characterId: string }) => void;
  /** Where a hit is judged: answer another hit (a block halves it), or null to let it pass. */
  beforeHit: (hit: { damagePointCount: number; knockbackMPerSec: number; knockUpMPerSec: number; stunDurationSec: number }, attempt: { attackerId: string; targetId: string; abilityName: string; roomState: any }) => Partial<{ damagePointCount: number; knockbackMPerSec: number; knockUpMPerSec: number; stunDurationSec: number }> | null | void;
  hit: (hit: { attackerId: string; targetId: string; abilityName: string; damagePointCount: number; remainingHealthPointCount: number }) => void;
  /** Health reached 0: the character stands still until the game gives it health again (characters.set). */
  knockedOut: (knockOut: { attackerId: string; targetId: string; abilityName: string }) => void;
}

/**
 * What a character shares, field by field: the online core sends only what changed. Look fields are whole numbers:
 * colours as 0xrrggbb (lookFields and colorOf turn them to and from "#rrggbb"), eyesNumber and mouthNumber the places from 1 in the body's
 * EYES_NAMES and MOUTH_NAMES (eyesNumber 0 for a bare face), hairNumber 1 the fighter's hair (0 bald), outfitNumber and bodyBaseNumber for a game's own wardrobe and the avatar.
 */
export interface CharacterState {
  x: number;
  y: number;
  z: number;
  velocityXMPerSec: number;
  velocityYMPerSec: number;
  velocityZMPerSec: number;
  facingYawRad: number;
  isOnGround: boolean;
  airborneTickCount: number;
  jumpBufferTickCount: number;
  jumpCount: number;
  /** The ability being cast, its place in abilities from 1; 0 for none. */
  castAbilityNumber: number;
  castTickCount: number;
  slot1CooldownTickCount: number;
  slot2CooldownTickCount: number;
  slot3CooldownTickCount: number;
  slot4CooldownTickCount: number;
  slot5CooldownTickCount: number;
  slot6CooldownTickCount: number;
  stunTickCount: number;
  healthPointCount: number;
  /** Goes up by one with every hit taken: what hitTaken watches. */
  hitTakenCount: number;
  /** One character's own speed and jump, 0 to 1000, default 100: a haste, a slow, a super jump. */
  walkSpeedPct: number;
  jumpHeightPct: number;
  skinColorNumber: number;
  hairColorNumber: number;
  eyeColorNumber: number;
  eyesNumber: number;
  mouthNumber: number;
  hairNumber: number;
  outfitNumber: number;
  bodyBaseNumber: number;
  [ownField: string]: any;
}

/** What moves a character: a player's controls, as createCharacterView reads them. */
export interface CharacterInput {
  /** The stick, -1 to 1: moveX to the view's right, moveY forward along it. */
  moveX: number;
  moveY: number;
  /** Where the player looks, radians about Y: forward is (sin, 0, cos). For a three.js camera, camera.rotation.y + PI. */
  viewYawRad: number;
  /** The character faces where the player looks (the shoulder lock, first person) rather than where it goes. */
  isFacingView: boolean;
  isSprinting: boolean;
  jump: boolean;
  isAbilitySlot1Pressed: boolean;
  isAbilitySlot2Pressed: boolean;
  isAbilitySlot3Pressed: boolean;
  isAbilitySlot4Pressed: boolean;
  isAbilitySlot5Pressed: boolean;
  isAbilitySlot6Pressed: boolean;
  [ownField: string]: any;
}

export interface CharacterGiven {
  settings?: Partial<CharacterSettingValues>;
  hooks?: Partial<CharacterHookHandlers>;
  /** What it walks in. Default a flat floor 200 m across. */
  level?: Level;
  /** Up to 32. */
  abilities?: AbilityDeclaration[];
  /** Fields of the game's own a character shares (a team, a mana bar), declared as the online core declares fields. */
  stateFields?: object[];
  /** Fields of the game's own its input carries (a block button). */
  inputFields?: object[];
  /** The game's own changes after each step (a wall run, a glide), from the state and input alone: answer the state, or change it in place. */
  afterStep?: (state: CharacterState, input: CharacterInput, stepContext: { characterId: string; tickDurationSec: number; tickIndex: number; isReplay: boolean }) => CharacterState | void;
  /** Fields a character starts with, past where its start puts it. */
  startState?: (characterId: string) => Partial<CharacterState>;
  /** The kind's name, when a room has two kinds of character. Default "characters". */
  name?: string;
}

/** A character, defined: what characterKind, createSoloCharacters and createCharacterView take. */
export interface CharacterDefinition {
  readonly isCharacterDefinition: true;
  readonly name: string;
  readonly settings: Settings<CharacterSettingValues>;
  readonly hooks: Hooks<CharacterHookHandlers>;
  readonly level: Level;
  readonly abilities: readonly Required<AbilityDeclaration>[];
  /** One fixed step, from a state and an input alone: MOVEMENT.md writes it down. */
  step(state: CharacterState, input: CharacterInput, stepContext: { characterId: string; tickDurationSec: number; tickIndex: number; isReplay: boolean }): CharacterState;
  /** Where a character starts. */
  startState(characterId: string): Partial<CharacterState>;
}

/** Defines a character. Throws PieceError "bad_level", "bad_ability", "bad_argument", "unknown_argument". */
export declare function defineCharacter(given?: CharacterGiven): CharacterDefinition;

// ---- Online, alone ----

/** The definition as the online core's characters, for net.use. The same definition always answers the same kind. */
export declare function characterKind(definition: CharacterDefinition): Kind<Characters<CharacterState, CharacterInput>, ServerCharacters<CharacterState, CharacterInput>>;

/** Characters with no room: the same calls as net.use(characterKind(...)), every character this game's to change. */
export interface SoloCharacters extends Characters<CharacterState, CharacterInput> {
  readonly tickDurationSec: number;
  /** Call every frame in place of net.update(), or let createCharacterView call it (net: characters). */
  update(nowMs?: number): void;
  /** One fixed step now, whatever the clock: for tests and replays. */
  step(): void;
}

/** Characters played alone, with the player's own ("player", or playerId) already there. Throws "bad_argument", "unknown_argument". */
export declare function createSoloCharacters(definition: CharacterDefinition, soloOptions?: { playerId?: string; ticksPerSec?: number }): SoloCharacters;

// ---- Controls, camera, view ----

/**
 * The input piece's actions a character uses, for createInput's actions: jump, ability1 to ability6 for the slots the
 * definition uses (left click and E, R, F, Q, G; the right trigger and the face buttons; a touch button each, named
 * after the ability), shoulderLock (left Shift, the right stick's press), zoomIn and zoomOut (the wheel, I and O, the
 * d-pad). Add a "sprint" action of the game's own and the view reads it too.
 */
export declare function characterActions(definition: CharacterDefinition): Record<string, Partial<Binding>>;

/** The camera's settings (piece.json, camera_…). */
export interface CameraSettingValues {
  cameraDistanceM: number;
  cameraMinimumDistanceM: number;
  cameraMaximumDistanceM: number;
  cameraZoomStepM: number;
  cameraHeightM: number;
  cameraShoulderOffsetM: number;
  cameraFieldOfViewDeg: number;
  cameraMinimumPitchDeg: number;
  cameraMaximumPitchDeg: number;
  cameraCollisionEnabled: boolean;
}

export interface CharacterCamera {
  readonly settings: Settings<CameraSettingValues>;
  /** Where the player looks about Y: a character's viewYawRad. */
  yawRad: number;
  pitchRad: number;
  /** How far out the player zoomed. */
  distanceM: number;
  readonly isAtNearest: boolean;
  isShoulderLocked: boolean;
  readonly position: Vector3;
  readonly lookingAt: Vector3;
  /** Turns the view by the input piece's lookRad. */
  turn(lookRad: { x: number; y: number }): void;
  /** Zooms out by notches (in, below 0). */
  zoom(stepCount: number): void;
  /** Places the camera behind focusM (the character's feet), or at its eyes. */
  update(deltaSec: number, focusM: Point, isEyes?: boolean): void;
}

/** The camera alone, for a game that reads controls itself. Throws "bad_argument", "unknown_argument". */
export declare function createCharacterCamera(given?: { camera?: PerspectiveCamera; level?: Level; settings?: Partial<CameraSettingValues> }): CharacterCamera;

/** A character's model: createBody's answer, or bindCharacter's for a game's own on the skeleton. */
export interface CharacterModel {
  object: Object3D;
  clips: Record<string, AnimationClip>;
  playMovement(movement: { speedMPerSec: number; isOnGround: boolean; riseSpeedMPerSec: number }, settings?: { crossFadeDurationSec?: number }): void;
  playAnimation(animationName: string, settings?: { crossFadeDurationSec?: number; speedPct?: number; isRestarting?: boolean }): unknown;
  addAnimation(clip: AnimationClip, settings?: { isLooping?: boolean }): unknown;
  update(deltaSec: number): void;
  dispose?(): void;
  [own: string]: any;
}

/** A look, as lookFields and makeModel take it. */
export interface Look {
  skinColor?: string;
  hairColor?: string;
  eyeColor?: string;
  eyesNumber?: number;
  mouthNumber?: number;
  hairNumber?: number;
  outfitNumber?: number;
  bodyBaseNumber?: number;
}

export interface ViewSettingValues {
  /** Whether zooming all the way in gives the character's own eyes. Default true. */
  firstPersonEnabled: boolean;
  /** "toggle" (the default), "hold", "always" or "off". */
  shoulderLockMode: "toggle" | "hold" | "always" | "off";
}

export interface ViewHookHandlers {
  /** In every player's game: a character took a hit, as its state says. */
  hitTaken: (hit: { characterId: string; healthPointCount: number }) => void;
  /** In the attacker's own game, the moment its swing meets someone on its screen. For the feel only. */
  hitLanded: (hit: { attackerId: string; targetId: string; abilityName: string }) => void;
  /** A character's model was made: put a sword in its hand. */
  modelMade: (made: { characterId: string; model: CharacterModel }) => void;
}

export interface ViewGiven {
  definition: CharacterDefinition;
  /** net.use(characterKind(definition)), or createSoloCharacters(definition). */
  characters: Characters<CharacterState, CharacterInput> | SoloCharacters;
  /** What runs the steps: the net, or the solo characters themselves. Left out, the game calls net.update() itself before view.update. */
  net?: Net | SoloCharacters | null;
  scene: Object3D;
  /** The camera the game draws with. Left out, view.camera still says where it should be. */
  camera?: PerspectiveCamera | null;
  /** createInput's answer, with characterActions among its actions. Left out, the game sets the own character's input itself. */
  input?: Input | null;
  /** Settings of the view and its camera (camera_…). */
  settings?: Partial<ViewSettingValues & CameraSettingValues>;
  hooks?: Partial<ViewHookHandlers>;
  /** A character's model of the game's own, from its id and look: a promise of createBody's or bindCharacter's answer. Default the default body in its look. */
  makeModel?: (characterId: string, look: Required<Look>) => Promise<CharacterModel> | CharacterModel;
}

export interface CharacterView {
  readonly settings: Settings<ViewSettingValues>;
  readonly hooks: Hooks<ViewHookHandlers>;
  readonly camera: CharacterCamera;
  readonly ownCharacterId: string;
  /** A character's model once made, or null. */
  modelOf(characterId: string): CharacterModel | null;
  /** Every frame: controls into input, the steps, hits judged here when nobody else does, every character drawn, the camera placed. */
  update(deltaSec: number, nowMs?: number): void;
  dispose(): void;
}

/** Draws every character and moves the player's own. Throws "bad_argument", "unknown_argument", "bad_model". */
export declare function createCharacterView(given: ViewGiven): CharacterView;

// ---- Looks and hits ----

/** A look as a character's state holds it: what set() takes. Throws "bad_argument", "unknown_argument". */
export declare function lookFields(look: Look): Partial<CharacterState>;
/** "#rrggbb" from a state's whole-number colour. */
export declare function colorOf(colorNumber: number): string;
/** Dresses a character this game is the word on: characters.set with lookFields. */
export declare function dressCharacter(characters: Characters<CharacterState, CharacterInput>, characterId: string, look: Look): boolean;
/** The ability a state is casting and whether its hit window is open. */
export declare function castOf(definition: CharacterDefinition, state: CharacterState, tickDurationSec: number): { ability: Required<AbilityDeclaration>; isHitWindowOpen: boolean } | null;
/** Whether an ability's hit, from where the attacker is, touches a target. */
export declare function hitTouches(definition: CharacterDefinition, ability: Required<AbilityDeclaration>, attackerState: CharacterState, targetState: CharacterState): boolean;
/** The ability slots: 6. */
export declare const ABILITY_SLOT_COUNT: 6;
