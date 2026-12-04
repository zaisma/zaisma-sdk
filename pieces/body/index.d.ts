/**
 * @zaisma/body: the default body on the Zaisma skeleton, for three.js.
 *
 * The shared low-poly fighter, about 1.5 m tall with its hair: its own skin and underwear painted on, a face
 * laid on the head, its hair and clothes as parts, body shapes, and every standard animation. A game that wants its own look puts its
 * own character on the skeleton with bindCharacter and keeps the animations. Everything a game would change is a
 * setting or a hook: never edit the piece's files.
 *
 *   import { createBody } from "./pieces/@zaisma/body/index.js";
 *
 *   const body = await createBody({ settings: { eyesKind: "shared", eyesName: "focus", mouthName: "side_grin", eyeColor: "#3a963e", hairColor: "#7a3b23" } });
 *   scene.add(body.object);
 *   // each frame: how the character is moving, as the game knows it
 *   body.playMovement({ speedMPerSec, isOnGround, riseSpeedMPerSec });
 *   body.update(deltaSec);
 *
 *   body.settings.set({ skinColor: "#a8683f", shapeTallPct: 40 });      // while playing
 *   body.handAttachment("right").add(sword);                            // held at the tip of the hand
 *   await body.addPart("./parts/leather-jacket/part.json");             // a part made to the character standard
 *
 * The character standard (standard.js, re-exported here): the body's regions, the shells round it, its landmarks and
 * its body shapes, and the calls that fit a part to them. See standard.d.ts.
 *
 * Settings (piece.json): skinColor, hairColor, faceName ("eyes_and_mouth" or "none"), eyesKind ("shared", "boy" or
 * "girl") and the eyes set of that kind (eyesName, boyEyesName, girlEyesName), eyeColor, mouthName, facePopPct,
 * shapeTallPct, shapeSmallPct, shapeBulkyPct, shapeSlimPct, shapeGirlPct, shapeBigHeadPct (0 to 100 each), crossFadeDurationSec,
 * shadowsEnabled. Hooks: animationStarted(name), animationFinished(name).
 *
 * Errors are PieceErrors (@zaisma/piece): pieceName "@zaisma/body", a stable code, the field at fault and a fix.
 * Codes: "unknown_argument", "file_unreachable", "picture_unreachable", "unknown_animation", "bad_movement", "bad_hair", "bad_outfit", "bad_side",
 * "bad_part", "bad_part_statement", "part_statement_newer", "part_of_another_standard", "part_already_added",
 * "part_not_added", "bad_paint_layers", "unknown_shape", "bad_shape_share", "unknown_shell", "unknown_landmark", and
 * the frame's "unknown_setting", "bad_setting", "unknown_hook", "bad_hook".
 */
import type { AnimationAction, AnimationClip, AnimationMixer, Bone, Group, Object3D, Skeleton, SkinnedMesh } from "three";
import type { Hooks, Settings } from "../piece/index.js";
import type { AnimationName, BoneMap, BoneName, StandardAnimation } from "../skeleton/index.js";
import type { Movement, MovementName } from "../skeleton/gait.js";
import type { LandmarkName, PartStatement, Point } from "./standard.js";

export * from "./standard.js";

/** A picture: its address, or one already loaded. */
export type Picture = string | CanvasImageSource;

export interface BodySettings {
  /** The skin's colour, "#rrggbb". The body's own shading stays; clothes painted on it don't change. Default: the body's own, STANDARD.skin_color. */
  skinColor: string;
  /** The colour of the hair, and of any part that takes the hair's colour. Default: the look's hairstyle's colour. */
  hairColor: string;
  /** Whether a face is laid on the head: "eyes_and_mouth" (the default) or "none". */
  faceName: "eyes_and_mouth" | "none";
  /** Which eyes the face wears: "shared" takes eyesName, "boy" (the default) boyEyesName, narrower, "girl" girlEyesName, rounder, with lashes. */
  eyesKind: "shared" | "boy" | "girl";
  /** The eyes set with eyesKind "shared", like "neutral", "focus" or "wink" (piece.json lists them). */
  eyesName: string;
  /** The eyes set with eyesKind "boy", like "boy_confident". */
  boyEyesName: string;
  /** The eyes set with eyesKind "girl", like "girl_calm". */
  girlEyesName: string;
  /** The colour of the irises, "#rrggbb". Default "#2f86d6", blue. */
  eyeColor: string;
  /** The mouth, with any eyes, like "smirk". How far below the eyes it sits follows the eyes set. */
  mouthName: string;
  /** How much of the face stays as bright as drawn whatever the light: 0 is lit like the skin, 100 never shaded. Default 35. */
  facePopPct: number;
  /** How much of each body shape the body takes, 0 to 100. Default 0. Shapes add up. */
  shapeTallPct: number;
  shapeSmallPct: number;
  shapeBulkyPct: number;
  shapeSlimPct: number;
  shapeGirlPct: number;
  shapeBigHeadPct: number;
  /** How long one animation takes to blend into the next, unless a call says otherwise. 0 to 2, default 0.15. */
  crossFadeDurationSec: number;
  /** Whether the body and its parts cast shadows. Default true. */
  shadowsEnabled: boolean;
}

export interface BodyHooks {
  /** An animation started playing. */
  animationStarted: (animationName: string) => void;
  /** An animation that doesn't loop reached its end. */
  animationFinished: (animationName: string) => void;
}

/** What createBody takes. Settings can be changed while playing; the rest is given once. */
export interface BodyGiven {
  settings?: Partial<BodySettings>;
  hooks?: Partial<BodyHooks>;
  /** The hair to start with: a hair part's part.json, by its address; null for a bare head. Default DEFAULT_HAIR_PART_URL, the fighter's own. */
  hairPartUrl?: string | null;
  /** The clothes to start with: parts' part.json files, by their addresses; an empty list for the body in its underwear. Default DEFAULT_OUTFIT_PART_URLS, the fighter's own. */
  outfitPartUrls?: string[];
  /** body.glb's address or bytes, when it isn't beside the piece. */
  bodyFile?: string | ArrayBuffer;
  /** skeleton.glb's address or bytes, when it isn't beside the skeleton piece. */
  skeletonFile?: string | ArrayBuffer;
}

export interface PlaySettings {
  /** How long the animation takes to blend in from the one playing. Default the crossFadeDurationSec setting. */
  crossFadeDurationSec?: number;
  /** How fast it plays: 100 is as made. Match a walk to how fast the character moves: 100 times its speed over the animation's speedMPerSec. Default 100. */
  speedPct?: number;
  /** Start it again from its beginning even when it's already playing. Default false. */
  isRestarting?: boolean;
}

/** The animation calls a body and a bound character share. */
export interface Animated {
  /** three's own mixer, for anything these calls don't reach. */
  mixer: AnimationMixer;
  /** Every animation it can play, by name: the six standard ones and any the game added. */
  clips: Record<string, AnimationClip>;
  /** The animation playing now: null while the movement plays. */
  readonly currentAnimationName: string | null;
  /** What the movement is doing now, "stand", "walk", "jog", "run" or "air": null while an animation plays. */
  readonly movementName: MovementName | null;
  /**
   * Moves the character as the game says it's moving: call it every frame with how fast it goes along the ground
   * (speedMPerSec), whether it stands on something (isOnGround, default true) and how fast it's going up
   * (riseSpeedMPerSec, below zero while it falls). It stands, walks, jogs or runs to match, its feet never sliding,
   * on the legs it has; off the ground it stretches as it rises and gathers its legs as it falls, and it sinks
   * into the landing, deeper the faster it fell. A speed past the fastest run plays the fastest run. An animation
   * that was playing fades into it over settings.crossFadeDurationSec (default the crossFadeDurationSec setting),
   * and playAnimation fades back out of it. Throws "unknown_argument", "bad_movement".
   */
  playMovement(movement?: Movement, settings?: { crossFadeDurationSec?: number }): void;
  /** Plays an animation by name, blending from the one playing. Calling it every frame with the same name does nothing new. Throws "unknown_animation". */
  playAnimation(animationName: AnimationName | (string & {}), settings?: PlaySettings): AnimationAction;
  /** Adds an animation of the game's own (an attack, an emote), or replaces one of the same name. Its tracks name bones as three does. */
  addAnimation(clip: AnimationClip, settings?: { isLooping?: boolean }): AnimationAction;
  /** Call every frame with the seconds since the last one. */
  update(deltaSec: number): void;
  /** Runs before each update moves the bones. Answers a function that stops it. */
  onBeforeUpdate(listener: (deltaSec: number) => void): () => void;
  /** Runs after each update has moved the bones: the place to aim a head or plant a hand. Answers a function that stops it. */
  onAfterUpdate(listener: (deltaSec: number) => void): () => void;
}

/** A part on the body. */
export interface AddedPart {
  statement: PartStatement;
  mesh: SkinnedMesh;
}

export interface Body extends Animated {
  /** Add this to the scene. Its feet are at its own position and it faces +Z. */
  object: Group;
  mesh: SkinnedMesh;
  skeleton: Skeleton;
  /** Every standard bone, by name. */
  bones: Record<BoneName, Bone>;
  settings: Settings<BodySettings>;
  hooks: Hooks<BodyHooks>;
  /** Where each joint is with the body standing still under its shape now, in metres from the body's own feet: a copy. */
  readonly standingJointPositionsM: Record<BoneName, Point>;
  /** The parts on the body now, by name. */
  readonly parts: Record<string, AddedPart>;
  /**
   * Puts a part on the body from its part.json's address: its statement is checked, its model loaded, and its
   * points given their bones (one bone for a "bone" part, the skin's own for a "skin" part), so it moves with the
   * body and follows its shape. The regions it hides stop being drawn. Throws "bad_part", "bad_part_statement",
   * "part_statement_newer", "part_of_another_standard", "part_already_added", "file_unreachable".
   */
  addPart(partUrl: string): Promise<AddedPart>;
  /** Takes a part off by its name. Throws "part_not_added". */
  removePart(partName: string): void;
  /** Puts hair on the head from a hair part's part.json, in place of what's there; null for a bare head. Resolves to the part, or null. */
  setHair(partUrl: string | null): Promise<AddedPart | null>;
  /** Lays a face picture of the game's own on the head, in place of the setting's: FACE_PICTURE_HEIGHT_PCT as tall as it's wide, see-through but for the eyes, brows and mouth, laid out as STANDARD.face_frame says. null goes back to the setting's. */
  setFacePicture(picture: Picture | null): Promise<void>;
  /** Paints pictures over the body's own, in order: each the size of the whole paint layout (paint-layout.json), see-through wherever it paints nothing. An empty list takes them off. Throws "bad_paint_layers", "picture_unreachable". */
  setPaintLayers(pictures: readonly Picture[]): Promise<void>;
  /** A spot that moves with a landmark's bone and follows the body's shape: add a hat, a shoulder plate or a marker to it. A ring or a line gives its middle. Throws "unknown_landmark". */
  landmarkObject(landmarkName: LandmarkName): Object3D;
  /** A spot at the tip of a hand to hold things at: add a sword or a tool to it. Throws "bad_side". */
  handAttachment(side: "left" | "right"): Object3D;
  /** Frees what the body holds on the graphics card. Remove body.object from the scene yourself. */
  dispose(): void;
}

/** Makes a default body. Throws "unknown_argument", "bad_hair", "bad_outfit", "file_unreachable", "picture_unreachable", or the frame's "unknown_setting", "bad_setting", "unknown_hook". */
export declare function createBody(given?: BodyGiven): Promise<Body>;

export interface CharacterGiven {
  /** Your rig's name for each standard bone. Default BONE_MAPS.mixamo; BONE_MAPS.vrm is there too (both from @zaisma/skeleton). */
  boneMap?: BoneMap;
  skeletonFile?: string | ArrayBuffer;
}

export interface BoundCharacter extends Animated {
  /** The character given. */
  object: Object3D;
  /** The character's own bone for each standard bone. */
  bones: Record<BoneName, Object3D>;
}

/**
 * Puts a character of your own on the Zaisma skeleton, so it plays every standard animation and moves by the
 * same gait, stepping to its own legs: a rigged model already loaded, standing in a T-pose as Mixamo and VRM
 * rigs do. Its own proportions and extra bones (fingers, a cape) stay as they are. Throws "unknown_argument", or the skeleton's "bone_not_found" when the rig lacks a
 * standard bone.
 *
 * @example
 * const { scene: knight } = await new GLTFLoader().loadAsync("knight.glb");
 * const character = await bindCharacter(knight);
 * character.playMovement({ speedMPerSec: 2.8 });
 */
export declare function bindCharacter(character: Object3D, given?: CharacterGiven): Promise<BoundCharacter>;

/** How tall the default body stands, in metres: bare-headed, and with its own hair. */
export declare const BODY_HEIGHT_M: number;
export declare const BODY_HEIGHT_WITH_HAIR_M: number;
/** A face picture's height beside its width: 120, a fifth taller than wide. */
export declare const FACE_PICTURE_HEIGHT_PCT: number;
/** Where this piece's files are, beside this file. */
export declare const BODY_FILE_URL: string;
export declare const SKIN_MASK_FILE_URL: string;
/** The fighter's own hair: the first part on the standard, and a body's hair unless it's given another. */
export declare const DEFAULT_HAIR_PART_URL: string;
/** The fighter's own vest, trousers and shoes: what a body wears unless it's given other clothes. */
export declare const DEFAULT_OUTFIT_PART_URLS: readonly string[];
/** The standard animations, as the skeleton piece gives them. */
export declare const ANIMATIONS: readonly StandardAnimation[];
