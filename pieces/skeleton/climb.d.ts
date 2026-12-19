import type { GaitMeasures, GaitPose, PoseArm, PoseDescription } from "./gait.js";

/** How high a ladder's first rung is above its foot, metres: what the hands and feet of a climb land on. */
export declare const LADDER_FIRST_RUNG_M: number;
/** How far apart a ladder's rungs are, metres. */
export declare const LADDER_RUNG_SPACING_M: number;
/** How far up a ladder one whole cycle of climbing takes a body of the standard's size, in metres: two rungs. */
export declare const CLIMB_CYCLE_M: number;
/** How far one cycle takes a body of these measures, in metres. */
export declare function climbCycleM(measures?: GaitMeasures): number;

export interface ClimbPoseGiven {
  /** Where it is in its climbing, 0 to 100, round and round; counting down as it goes down. climbedM says it instead. */
  climbedPct?: number;
  /** How far up the ladder its feet are, metres: its hands and feet land on the ladder's rungs. */
  climbedM?: number;
  /** How far ahead of it the rungs are, metres. Default 0.32 on the standard's body. */
  ladderAheadM?: number;
  /** How far above its feet the ladder's top edge is, metres: near it the hands take the edge and it pulls up over it. Default no top. */
  topHeightM?: number;
  /** How far ahead of it that edge is, metres: below zero once it's on top. Default 0.3. */
  topAheadM?: number;
  measures?: GaitMeasures;
}
/** The pose of a character on a ladder, facing it: hand over hand, and over the edge at its top. */
export declare function climbPose(given?: ClimbPoseGiven): GaitPose;
/** Climbing up a ledge: topHeightM is how far its top is above the feet now, faceDistanceM how far ahead its edge is (below zero once on top), scramblePct (0 to 100, round and round) where the feet are in their climb. */
export declare function ledgeClimbPose(given?: { topHeightM?: number; faceDistanceM?: number; scramblePct?: number; measures?: GaitMeasures }): GaitPose;
/** The angles that put an arm's hand at a place in the body's own space, for solvePose's arms. A place out of reach is pointed at. */
export declare function armToward(pose: GaitPose, side: "left" | "right", targetM: [number, number, number], measures?: GaitMeasures): PoseArm;
/** A pose from its description, as solvePose takes it, with each hand put at a place in the body's own space where one is given. */
export declare function poseWithHands(description: Omit<PoseDescription, "arms"> & { arms?: Partial<PoseDescription["arms"]> }, handsM: { left?: [number, number, number]; right?: [number, number, number] }, measures?: GaitMeasures): GaitPose;
