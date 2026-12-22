/**
 * Hands for the Zaisma skeleton: an arm that reaches for what its hand holds (a rifle's grip, a crate's side, a
 * steering wheel), and a few hand shapes (open, fist, grip, point, wave) made with two bones a hand that a body adds
 * after the standard's 19: the four fingers as one, and the thumb. No engine, no dependencies.
 *
 *   import { reachArms } from "./pieces/@zaisma/skeleton/hands.js";
 *
 *   // both hands on a crate held in front of the chest:
 *   const pose = reachArms(gaitPose, { left: { positionM: [0.12, 0.8, 0.22] }, right: { positionM: [-0.12, 0.8, 0.22] } });
 *
 * The body piece (@zaisma/body) does this for you: body.reachHands(...), body.setHandShape(...).
 *
 * Errors are SkeletonErrors (index.js). Codes: "bad_reach", "bad_hand_shape".
 */
import type { Point, Rotation } from "./index.js";
import type { GaitMeasures, GaitPose } from "./gait.js";

/** The bones a hand that has shapes adds, after the standard's 19 and in this order. */
export type HandBoneName = "left_fingers" | "left_thumb" | "right_fingers" | "right_thumb";
export declare const HAND_BONE_NAMES: readonly HandBoneName[];

/** How far the fingers curl in toward the palm from straight and the thumb folds across it, degrees (below zero: bent back, spread). */
export interface HandShape {
  fingersCurlDeg: number;
  thumbFoldDeg: number;
}
export type HandShapeName = "relaxed" | "open" | "fist" | "grip" | "point" | "wave";
/** The hand shapes: "relaxed" is how a hand hangs doing nothing. */
export declare const HAND_SHAPES: Readonly<Record<HandShapeName, Readonly<HandShape>>>;
export declare const HAND_SHAPE_NAMES: readonly HandShapeName[];

/** The rotations of one hand's two added bones for a shape, about the hand's own axes as the standard rests. Throws "bad_hand_shape". */
export declare function handShapeRotations(side: "left" | "right", shape: HandShapeName | HandShape): { fingers: Rotation; thumb: Rotation };

/** A hand reaching a place. */
export interface Reach {
  /** Where the hand's joint (the wrist) goes, metres in the body's own axes: x to its left, y up from its feet, z the way it faces. */
  positionM: Point;
  /** How the hand is turned there, in the body's axes: as the pose has it when left out. */
  rotation?: Rotation;
  /** How much the hand reaches, 0 to 100. Default 100. */
  weightPct?: number;
  /** The way the elbow points, in the body's axes: down and a little out when left out. */
  elbowPole?: Point;
}
/** A pose with one hand or both reaching a place, the upper and lower arm bent to it and turned along with the hand, as a real arm shares a twist. The shoulder comes along near the end of its reach; a place too far is reached toward. Answers a new pose. Throws "bad_reach". */
export declare function reachArms(pose: GaitPose, reaches?: { left?: Reach | null; right?: Reach | null }, measures?: GaitMeasures): GaitPose;

/** A way an arm points: round from the way the body faces (to its left above 0), up above 0, and how much of it shows. */
export interface ArmPoint {
  turnDeg: number;
  riseDeg?: number;
  weightPct?: number;
}

/** A pose with an arm, or both, pointing a way, the trunk turning to help where the arm can't alone. Answers a new pose. Throws SkeletonError "bad_point". */
export function pointArms(pose: Pose, points?: { left?: ArmPoint | null; right?: ArmPoint | null }, measures?: Measures): Pose;

/** Which arm points a way: the one it had (keptSide), until that's well over to the other's side. */
export function pointingSide(turnDeg: number, keptSide?: "left" | "right" | null): "left" | "right";

export { emotePose, isEmoteOver, readEmote } from "./emotes.js";
