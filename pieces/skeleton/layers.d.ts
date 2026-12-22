/**
 * Layers for a pose of the Zaisma skeleton: a swing on one arm, an aim on the chest and head, a flinch, a carried
 * crate's arms, each laid over whatever the body is doing, on the bones it names and no others. A layer overrides
 * bones or adds a turn to them, by a weight; and a change of pose is carried over instead of cross-faded: the
 * difference between the old pose and the new one dies away bone by bone, so nothing pops and nothing slides through
 * a halfway pose. No engine, no dependencies.
 *
 *   import { createLayers } from "./pieces/@zaisma/skeleton/layers.js";
 *
 *   const layers = createLayers();
 *   layers.set("aim", { blendKind: "additive", turnSpaceKind: "body", rotations: { chest: chestTurn, head: headTurn } });
 *   // each frame, over the pose the gait or an animation gave:
 *   const pose = layers.apply(basePose, deltaSec);
 *
 * The body piece (@zaisma/body) does this for you: body.setLayer(...), body.clearLayer(...).
 *
 * Errors are SkeletonErrors (index.js). Codes: "bad_mask", "bad_layer".
 */
import type { BoneName, Point, Rotation } from "./index.js";
import type { GaitPose } from "./gait.js";

/** The named sets of bones a layer is laid on. */
export type BoneMaskName = "whole_body" | "upper_body" | "lower_body" | "torso" | "head" | "arms" | "left_arm" | "right_arm" | "legs" | "left_leg" | "right_leg";
/** Each named set's bones. */
export declare const BONE_MASKS: Readonly<Record<BoneMaskName, readonly BoneName[]>>;
/** The masks' names. */
export declare const BONE_MASK_NAMES: readonly BoneMaskName[];
/** A mask: a set's name, a list of bone names, or bone names with how much of the layer each takes, 0 to 100. */
export type BoneMask = BoneMaskName | readonly BoneName[] | Partial<Record<BoneName, number>>;

/** How a layer meets the pose under it: "override" turns its bones to its own rotations, "additive" adds its turns to theirs. */
export type LayerBlendKind = "override" | "additive";
export declare const LAYER_BLEND_KINDS: readonly LayerBlendKind[];
/** What an additive layer's turns are about: the bone's own axes ("bone"), or the body's (x to its left, y up, z the way it faces: "body"), whatever the bones above it are doing. */
export type LayerTurnSpaceKind = "bone" | "body";
export declare const LAYER_TURN_SPACE_KINDS: readonly LayerTurnSpaceKind[];

export interface Layer {
  /** "override" (the default) or "additive". */
  blendKind?: LayerBlendKind;
  /** An additive layer's turns: about each bone's own axes ("bone", the default) or the body's ("body"). */
  turnSpaceKind?: LayerTurnSpaceKind;
  /** Bone name to rotation: an override's are the bones' own rotations, as a pose has them; an additive's are turns added. */
  rotations?: Partial<Record<BoneName, Rotation>>;
  /** The bones it's laid on, and how much of it each takes: the bones it has rotations for when left out. */
  mask?: BoneMask;
  /** How much of it shows, 0 to 100. Default 100. */
  weightPct?: number;
  /** An override layer's place for the hips, metres. */
  hipsPositionM?: Point | null;
  /** An additive layer's move of the hips, metres. */
  hipsOffsetM?: Point | null;
  /** The feet stay where the pose has them, moved by these, while the layer moves the hips: the body solves the legs again. Zeros keep them still. */
  feetOffsetM?: { left: Point; right: Point };
  /** Layers are laid lowest first; of one order, in the order they were first set. Default 0. */
  orderNumber?: number;
  /** How long its coming (and, cleared, its going) is carried over, seconds: 0 for at once. Default 0.2. */
  transitionDurationSec?: number;
}

/** How much of a layer each bone takes, 0 to 1, in the skeleton's order. Throws "bad_mask". */
export declare function boneMask(mask: BoneMask): Float32Array;
/** A rotation part of the way from one to another, the short way round: blendNumber 0 is first, 1 is second. */
export declare function mixRotations(first: Rotation, second: Rotation, blendNumber: number): Rotation;
/** How far apart two rotations are, as an angle in degrees. */
export declare function rotationAngleDeg(first: Rotation, second: Rotation): number;

export interface CarryOver {
  /** The next pose given to apply is a change to carry over, for durationSec (0.2 when left out). */
  begin(durationSec?: number, againstLast?: GaitPose | null, againstBefore?: GaitPose | null): void;
  /** Whether a change is being carried now. */
  readonly isCarrying: boolean;
  /** Forgets everything: the next pose is shown as it's given. */
  reset(): void;
  /** Each frame's pose, answered as shown: the same pose, with what's left of a change carried over on it. */
  apply(pose: GaitPose, deltaSec: number): GaitPose;
}
/** Carries a change of pose over: each bone keeps going from where it was, and the difference dies away. */
export declare function createCarryOver(): CarryOver;

export interface Layers {
  /** Lays a layer, or changes the one of that name. Throws "bad_layer", "bad_mask". */
  set(layerName: string, layer: Layer): void;
  /** Takes a layer away, carried over for transitionDurationSec (0.2 unless given). Answers whether there was one. */
  clear(layerName: string, settings?: { transitionDurationSec?: number }): boolean;
  /** Whether a layer of that name is laid. */
  has(layerName: string): boolean;
  /** The names of the layers laid, in the order they're laid in. */
  readonly layerNames: string[];
  /** Whether apply would change a pose now: a layer is laid, or a change is still being carried. */
  readonly isActive: boolean;
  /** How far the layers laid now move the feet, or null where none says. With it, solve the legs again over the pose's own feet (gait.js: poseFeet, solveLegs). */
  readonly feetOffsetM: { left: Point; right: Point } | null;
  /** The next pose given to apply is a jump to carry over (a pose under the layers that changes at once). */
  carryOver(durationSec?: number): void;
  /** Takes every layer away and forgets what was shown. */
  reset(): void;
  /** The pose with every layer laid over it, lowest orderNumber first. */
  apply(pose: GaitPose, deltaSec: number): GaitPose;
}
/** A stack of layers over a pose. */
export declare function createLayers(): Layers;
