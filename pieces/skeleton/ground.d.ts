/**
 * Feet on the ground that's really there. A pose is made for flat ground at the body's own height; foot placement
 * sets each foot on what is under it (a slope, a stair, a kerb), tips a planted foot to the slope, brings the hips
 * down through a spring far enough for both legs to reach, and bends the legs again to match, knees forward. It asks
 * the game for the ground through one callback and needs nothing else: no level, no physics, no engine.
 *
 *   import { createFootPlacement } from "./pieces/@zaisma/skeleton/ground.js";
 *
 *   const feet = createFootPlacement();
 *   // each frame, after the mover:
 *   const placed = feet.place(pose, deltaSec, { groundAt, bodyHeightM: character.y });
 *
 * The body piece (@zaisma/body) does this for you: body.setGround(groundAt).
 *
 * Errors are SkeletonErrors (index.js). Code: "bad_ground".
 */
import type { Point } from "./index.js";
import type { GaitMeasures, GaitPose } from "./gait.js";

/** The ground under a place: how far above the body's own ground level it is, metres, and which way it faces ([x, y, z] in the body's axes; worked out from the looks when left out). */
export interface GroundAnswer {
  heightM: number;
  normal?: Point | null;
}
/** The game's ground: under a place in the body's own axes (x to its left, z the way it faces, from where it stands), the ground there, its height alone, or null for none. */
export type GroundAt = (xM: number, zM: number) => GroundAnswer | number | null | undefined;

/** What foot placement goes by unless told otherwise: the highest step up or down a foot follows, metres, and the steepest ground it tips to, degrees. */
export declare const FOOT_PLACEMENT_DEFAULTS: Readonly<{ maximumStepM: number; maximumSlopeDeg: number }>;

export interface FootPlacementGiven {
  groundAt: GroundAt;
  /** How high the body stands in the world, metres. Only its changes matter: lifted onto a stair in one go, the feet stay where they were and the hips come up after them. Default 0. */
  bodyHeightM?: number;
  /** The rig's legs (gaitMeasures): the standard's when left out. */
  measures?: GaitMeasures;
  /** How much it shows, 0 to 100: 0 leaves the pose as it is and asks for no ground. Default 100. */
  weightPct?: number;
  maximumStepM?: number;
  maximumSlopeDeg?: number;
}
export interface FootPlacement {
  /** The pose with its feet on the ground under them. Throws "bad_ground". */
  place(pose: GaitPose, deltaSec: number, given: FootPlacementGiven): GaitPose;
  /** Forgets the ground it was standing on, for a body moved somewhere else. */
  reset(): void;
}
/** Foot placement for one body. */
export declare function createFootPlacement(): FootPlacement;

/** Each foot's sole in a pose: the heel and the front of it ([x, y, z] in the body's axes). */
export declare function soleOf(pose: GaitPose, measures?: GaitMeasures): { left: { heelM: Point; frontM: Point }; right: { heelM: Point; frontM: Point } };
