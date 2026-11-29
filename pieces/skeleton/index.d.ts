/**
 * The Zaisma skeleton: one small standard a character and its animations share, so a game's own characters
 * play every standard animation. It names 19 bones and six animations and says how each bone sits at rest.
 * No engine, no dependencies: skeleton.json, animations.json and skeleton.glb hold the same standard as files
 * any engine loads. Another standard may build on it alone.
 */

/** The standard's name, as pieces built on it give it in piece.json. */
export declare const SKELETON_STANDARD: "@zaisma/skeleton";

/** A standard bone's name. */
export type BoneName =
  | "hips" | "spine" | "chest" | "neck" | "head"
  | "left_shoulder" | "left_upper_arm" | "left_lower_arm" | "left_hand"
  | "right_shoulder" | "right_upper_arm" | "right_lower_arm" | "right_hand"
  | "left_upper_leg" | "left_lower_leg" | "left_foot"
  | "right_upper_leg" | "right_lower_leg" | "right_foot";

/** A standard animation's name. */
export type AnimationName = "idle" | "walk" | "run" | "jump" | "fall" | "land";

/** A rotation as [x, y, z, w]. */
export type Rotation = [number, number, number, number];
/** A point or direction as [x, y, z]. */
export type Point = [number, number, number];

export interface Bone {
  name: BoneName;
  /** Its parent's name, or null for hips. */
  parentName: BoneName | null;
  /**
   * Where its joint sits at rest, in metres, on the default body: a short-legged, big-headed figure about 1.5 m
   * tall with its hair. At rest the body stands on the ground in a T-pose facing +Z, +Y up, its left arm along +X,
   * its legs straight down and its feet pointing forward, and every bone's own axes line up with the world's: a
   * bone's rest rotation is none, in any engine.
   */
  restPositionM: Point;
}

/** Every bone, parents first. */
export declare const BONES: readonly Bone[];
/**
 * How the standard animations stand, when a body stands still: its hips this high, each foot's joint this far out
 * from the middle and this far forward of it, its toes turned this far out. Walking and running bring the feet in
 * under the hips and point them forward. The default body was made standing this way.
 */
export declare const STANCE_HIPS_HEIGHT_M: number;
export declare const STANCE_FOOT_ACROSS_M: number;
export declare const STANCE_FOOT_FORWARD_M: number;
export declare const STANCE_TOE_OUT_DEG: number;
/** How far the arms hang out from straight down in idle, in degrees. */
export declare const IDLE_ARM_OUT_DEG: number;
/** The bones' names, in the standard's order. */
export declare const BONE_NAMES: readonly BoneName[];

export interface StandardAnimation {
  name: AnimationName;
  /** A looping animation ends where it starts; the others hold their last pose. */
  isLooping: boolean;
  durationSec: number;
  /** How fast to move the character for its feet not to slide: each animation plays in place. 0 for ones that don't travel. */
  speedMPerSec: number;
  about: string;
}

/**
 * The standard animations.
 * @example
 * const walk = ANIMATIONS.find((animation) => animation.name === "walk");
 * character.position.z += walk.speedMPerSec * deltaSec;
 */
export declare const ANIMATIONS: readonly StandardAnimation[];
/** The animations' names, in the standard's order. */
export declare const ANIMATION_NAMES: readonly AnimationName[];

/** A standard bone's name to another rig's name for it. */
export type BoneMap = Partial<Record<BoneName, string>>;
/** Other rigs' names for the standard's bones: Mixamo's and VRM's. */
export declare const BONE_MAPS: { mixamo: Record<BoneName, string>; vrm: Record<BoneName, string> };

/**
 * An error of this piece, in the shape every piece's errors have: code is stable ("bone_not_found", "bad_glb"),
 * field names the argument at fault, fix says what to do.
 */
export declare class SkeletonError extends Error {
  pieceName: "@zaisma/skeleton";
  code: "bone_not_found" | "bad_glb";
  field: string | null;
  fix: string;
}

/**
 * Finds a rig's bone for each standard bone. The rig's names may all carry one prefix the map doesn't, like
 * "mixamorig:". Throws SkeletonError "bone_not_found" naming every bone it couldn't find.
 * @example
 * const names = matchBones(rig.bones.map((bone) => bone.name), BONE_MAPS.mixamo);
 * names.left_upper_arm; // "mixamorig:LeftArm"
 */
export declare function matchBones(rigBoneNames: readonly string[], boneMap?: BoneMap): Record<BoneName, string>;

/** The rotation that does second, then first. */
export declare function multiplyRotations(first: Rotation, second: Rotation): Rotation;
/** The rotation that undoes this one. */
export declare function invertRotation(rotation: Rotation): Rotation;
/** A point turned by a rotation. */
export declare function rotatePoint(rotation: Rotation, point: Point): Point;

/**
 * A standard animation's rotation for one bone, as that bone's own rotation on a rig whose bones rest in other
 * orientations. restWorldRotation is the rig bone's world rotation with the rig standing in the standard's
 * T-pose, and parentRestWorldRotation its real parent's, whether or not that parent is a standard bone: bones
 * the standard doesn't name stay at rest and carry their children along. The body piece's bindCharacter does
 * this for a three.js character; another engine calls it for each frame of each track.
 */
export declare function retargetRotation(standardRotation: Rotation, restWorldRotation: Rotation, parentRestWorldRotation: Rotation): Rotation;
/** The standard's hips position in an animation, as a rig's: scaled by how tall the rig's hips stand at rest. */
export declare function retargetHipsPosition(positionM: Point, rigHipsRestHeightM: number): Point;

export interface ReadGlb {
  /** The file's glTF description. */
  gltf: any;
  /** An accessor's numbers as a typed array: a copy. */
  accessorValues(accessorIndex: number): Float32Array | Uint32Array | Uint16Array | Uint8Array | Int16Array | Int8Array;
  /** A buffer view's bytes: a copy. */
  viewBytes(bufferViewIndex: number): ArrayBuffer;
}
/** Reads a .glb file's bytes. Enough for the pieces' own files and any plain .glb; not compressed or sparse data. Throws SkeletonError "bad_glb". */
export declare function readGlb(arrayBuffer: ArrayBuffer): ReadGlb;

export interface AnimationTrack {
  boneName: string;
  /** "rotation" holds four numbers a frame ([x, y, z, w]); "position" three, in metres. */
  property: "rotation" | "position";
  timesSec: Float32Array;
  values: Float32Array;
}
export interface ReadAnimation {
  name: string;
  isLooping: boolean;
  durationSec: number;
  speedMPerSec: number;
  tracks: AnimationTrack[];
}
/** The animations in a .glb that follows the standard, such as this piece's skeleton.glb. An animation the standard doesn't name is read too, as not looping. */
export declare function readAnimations(arrayBuffer: ArrayBuffer): ReadAnimation[];

/** Where this piece's skeleton.glb is, beside this file. */
export declare const SKELETON_FILE_URL: string;
