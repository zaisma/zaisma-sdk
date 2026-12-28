/**
 * The Zaisma gait: how a character on the skeleton stands, walks, jogs, runs, jumps, falls and lands, worked out
 * from a few settings instead of recorded. Give it how fast the character moves and it answers a pose: the feet
 * are placed where they touch the ground and the legs solved from them, so a planted foot never slides, at any
 * speed and on legs of any length. No engine, no dependencies.
 *
 *   import { createMover } from "./pieces/@zaisma/skeleton/gait.js";
 *
 *   const mover = createMover();
 *   // each frame:
 *   const pose = mover.update(deltaSec, { speedMPerSec, isOnGround, riseSpeedMPerSec });
 *   // pose.hipsPositionM and pose.rotations[boneName]: set them on your rig's bones
 *
 * The body piece (@zaisma/body) does this for you: body.playMovement({ speedMPerSec, isOnGround, riseSpeedMPerSec }).
 *
 * Errors are SkeletonErrors (index.js). Codes: "unknown_setting", "bad_setting", "bad_measures", "unknown_animation".
 */
import type { AnimationName, BoneName, Point, Rotation } from "./index.js";

/** The gait's settings: the walk's and the run's come in pairs, and between the two speeds the body jogs on a mix of both. GAIT_SETTINGS says what each is and how far it goes. */
export type GaitSettingName =
  | "walkSpeedMPerSec" | "walkStepLengthM" | "walkGroundSharePct" | "walkBouncePct" | "walkArmSwingDeg" | "walkLeanDeg" | "walkFootLiftM" | "walkHeelStrikeDeg"
  | "walkPushOffDeg" | "walkHipsDropM" | "walkHipTurnDeg" | "walkHipTiltDeg" | "walkHipSwayM" | "walkShoulderTurnDeg" | "walkShoulderRollDeg"
  | "walkElbowBendDeg" | "walkStepWidthPct"
  | "runSpeedMPerSec" | "runStepLengthM" | "runGroundSharePct" | "runBouncePct" | "runArmSwingDeg" | "runLeanDeg" | "runFootLiftM" | "runHeelStrikeDeg"
  | "runPushOffDeg" | "runHipsDropM" | "runHipTurnDeg" | "runHipTiltDeg" | "runHipSwayM" | "runShoulderTurnDeg" | "runShoulderRollDeg"
  | "runElbowBendDeg" | "runStepWidthPct"
  | "headSteadyPct" | "idleBreathDeg" | "idleSwayDeg";

/** A whole gait: a value for every setting. Make one with readGait. */
export type Gait = Readonly<Record<GaitSettingName, number>>;

export interface GaitSetting {
  name: GaitSettingName;
  /** The least and the most the setting may be. */
  minimum: number;
  maximum: number;
  /** What it is, in a sentence. */
  about: string;
}

/** Every setting of the gait, in order. */
export declare const GAIT_SETTINGS: readonly GaitSetting[];
export declare const GAIT_SETTING_NAMES: readonly GaitSettingName[];
/** The standard's gait: what every character walks and runs by unless given another. */
export declare const STANDARD_GAIT: Gait;
/** The girl's gait: the same settings with her own values, for the girl figure. */
export declare const GIRL_GAIT: Gait;
/** The gait a figure moves by: the standard's at girlPct 0, the girl's at 100, a mix between (the body's shapeGirlPct). */
export declare function gaitForFigure(girlPct?: number): Gait;
/**
 * A whole gait from some of its settings: the standard's values with the given ones over them, each checked.
 * Throws "unknown_setting" for a name GAIT_SETTINGS doesn't list, "bad_setting" for a value outside its range.
 */
export declare function readGait(values?: Partial<Record<GaitSettingName, number>>): Gait;
/** The fastest speed a gait's look is made for, on the default body, in metres a second: faster, the run keeps that look and quickens its steps. */
export declare function fastestSpeedMPerSec(gait?: Gait): number;
/** A speed on the default body as the speed that looks the same on other legs: a taller body covers more ground at the same walk. */
export declare function speedOnLegsMPerSec(speedMPerSec: number, measures?: GaitMeasures): number;

/** The legs and feet a gait is solved for. Make one with gaitMeasures; its fields are read-only. */
export interface GaitMeasures {
  /** Each standard bone's joint, measured from its parent's, in metres, in the standard's rest pose (hips: its place above the ground). */
  readonly offsetsM: Readonly<Record<BoneName, Point>>;
  readonly upperLegLengthM: number;
  readonly lowerLegLengthM: number;
  readonly legLengthM: number;
  /** How long the legs are beside the standard skeleton's: 100 for the default body. */
  readonly legSizePct: number;
  /** How long the legs are for the feet under them, 0 (as the default body's) to 1 (a grown figure's): how much of the long-legged run it takes. */
  readonly longLegsNumber: number;
  readonly hipWidthM: number;
  readonly hipJointM: Point;
  /** How high the foot's joint sits with the sole flat on the ground. */
  readonly ankleHeightM: number;
  /** Where each foot's joint stands when the body stands still: this far out from the middle, this far forward. */
  readonly stanceAcrossM: number;
  readonly stanceForwardM: number;
  readonly hipsForwardM: number;
  /** How high the hips are, standing still. */
  readonly standingHipsHeightM: number;
  /** The foot: how far behind its joint the heel touches the ground, how far ahead it pivots as it pushes off, and how far ahead its tip is. */
  readonly footHeelBackM: number;
  readonly footPivotForwardM: number;
  readonly footTipForwardM: number;
}

/**
 * The measures a gait is solved for, from a rig's own bones: offsetsM is each standard bone's joint, measured
 * from its parent's joint, in metres, with the rig standing in the standard's rest pose (hips: its joint's place
 * above the ground between the feet). Leave it out for the standard skeleton. settings.ankleHeightM is how high
 * the foot's joint sits with the sole flat on the ground, when the offsets don't add up to it. A body with longer
 * or shorter legs steps to its own legs, and counts as moving slower or faster for its size. Throws "bad_measures".
 */
export declare function gaitMeasures(offsetsM?: Readonly<Record<BoneName, Point>>, settings?: { ankleHeightM?: number; footHeelBackM?: number; footTipForwardM?: number }): GaitMeasures;
/** The standard skeleton's measures. */
export declare const STANDARD_MEASURES: GaitMeasures;

/** A pose of the skeleton: where the hips are, in metres, and each bone's own rotation. */
export interface GaitPose {
  hipsPositionM: Point;
  rotations: Record<BoneName, Rotation>;
}

/** An arm, as solvePose takes it: every angle in degrees. */
export interface PoseArm {
  /** How far below straight out to the side it hangs: 90 hangs straight down, below zero is raised. */
  down: number;
  /** How far it's swung forward: 90 reaches straight ahead, below zero is behind. */
  forward: number;
  /** How far the elbow is bent. */
  bend: number;
  /** How far the arm is turned about its own length, so a bent forearm points across the body. Default 0. */
  inward?: number;
  /** How far the shoulder is raised, carrying the arm up with it. Default 0. */
  liftDeg?: number;
  /** How far the hand is bent on from the forearm. Default 0. */
  wrist?: number;
}

/** A foot, as solvePose takes it: the leg's rotations are solved from where it is. */
export interface PoseFoot {
  /** Where the foot's joint (the ankle) is, in metres from the body's own place on the ground: +y up, +z its front, +x its left. */
  positionM: Point;
  /** Upright: how far the toes point down, degrees (below zero, up). */
  pitchDeg?: number;
  /** Upright: how far the toes turn out, degrees. Default 0. */
  outDeg?: number;
  /** For a body that isn't upright (swimming, lying, rolling): how the foot is turned in the body's space, in place of pitchDeg and outDeg. */
  rotation?: Rotation;
  /** For a body that isn't upright: the way the knee points, in the body's space. Default the way the foot does, a touch outward. */
  kneeForward?: Point;
}

/** One frame, described the way an animator would: what solvePose takes. */
export interface PoseDescription {
  /** Where the hips' joint is, in metres from the body's own place on the ground. */
  hipsPositionM: Point;
  /** How the hips, and the bones up the back, are turned: each its own rotation, none when left out. */
  hipsRotation?: Rotation;
  spineRotation?: Rotation;
  chestRotation?: Rotation;
  neckRotation?: Rotation;
  headRotation?: Rotation;
  arms: { left: PoseArm; right: PoseArm };
  feet: { left: PoseFoot; right: PoseFoot };
}

/**
 * A pose from a description of one frame: where the hips are and how they and the spine turn, each arm's angles,
 * and where each foot is; the legs' rotations are solved from the feet, so a foot is exactly where it's put on legs
 * of any length. Every pose of the gait is made with it, and so is a game's own (a crouch, a roll, a wave): blend
 * into it with blendPoses, and lay it on a body with the body piece's writePose. measures are the rig's
 * (gaitMeasures, or a body's gaitMeasures), the standard skeleton's when left out.
 */
export declare function solvePose(description: PoseDescription, measures?: GaitMeasures): GaitPose;

/** Where every bone's joint is in a pose, and how each bone is turned in the world. measures are the rig's, the standard skeleton's when left out. */
export declare function poseJoints(pose: GaitPose, measures?: GaitMeasures): Record<BoneName, { positionM: Point; rotation: Rotation }>;
/** A pose part of the way from one to another: blendPct 0 is from, 100 is to. */
export declare function blendPoses(from: GaitPose, to: GaitPose, blendPct: number): GaitPose;

/** A foot as solveLegs takes it: a PoseFoot that may be turned as a whole, yawDeg to the body's left. */
export interface PlacedFoot extends PoseFoot {
  yawDeg?: number;
}
/**
 * The legs' six rotations for hips at a place and turned a way, and each foot where it's told: what solvePose gives
 * the legs. A pose whose hips or feet are moved afterwards (set on real ground, held where they stood) has its legs
 * solved again with this. With one foot left out, only the other leg is solved.
 */
export declare function solveLegs(hipsPositionM: Point, hipsRotation: Rotation, feet: { left?: PlacedFoot; right?: PlacedFoot }, measures?: GaitMeasures): Partial<Record<BoneName, Rotation>>;
/** Where a pose's feet are, as solvePose takes feet: each foot's joint, how far its toes are turned to the body's left (yawDeg) and its pitch. */
export declare function poseFeet(pose: GaitPose, measures?: GaitMeasures): { left: Required<Pick<PlacedFoot, "positionM" | "yawDeg" | "pitchDeg">>; right: Required<Pick<PlacedFoot, "positionM" | "yawDeg" | "pitchDeg">> };

/** How long one cycle of two steps takes at a speed, in seconds, going moveDirectionDeg from where it faces (0 ahead, the default): advance stridePct by 100 times deltaSec over this. */
export declare function cycleDurationSec(speedMPerSec: number, settings?: Gait, measures?: GaitMeasures, moveDirectionDeg?: number): number;

export interface GaitTiming {
  cycleDurationSec: number;
  /** How much of the cycle each foot is planted, 0 to 100: the left from stridePct 0, the right from 50. */
  groundPct: number;
  /** How much of the gait is the run's: 0 walking, 100 running, between them jogging. */
  runPct: number;
  /** How much the body is moving at all: 0 standing, 100 from a slow walk up. */
  movePct: number;
}
/** How a speed is moved at. */
export declare function gaitTiming(speedMPerSec: number, settings?: Gait, measures?: GaitMeasures, moveDirectionDeg?: number): GaitTiming;

export interface MovingPoseGiven {
  /** How fast the character moves along the ground, in metres a second. Default 0: it stands. */
  speedMPerSec?: number;
  /** Where the stride is, 0 to 100 (more wraps round): 0 is the left foot landing, 50 the right. Default 0. */
  stridePct?: number;
  /** Where it is in its standing and breathing, 0 to 100. Default 0. */
  idlePct?: number;
  /** How far it has sunk into a landing, 0 to 100. Default 0. */
  dipPct?: number;
  /** How far it leans to its left from the feet up (below zero, its right), in degrees, as a turn leans it. Default 0. */
  leanDeg?: number;
  /** How far it leans forward (below zero, back), in degrees, as speeding up and slowing down lean it. Default 0. */
  forwardLeanDeg?: number;
  /**
   * Where it goes against the way it faces, degrees: 0 ahead (the default), 90 to its left, -90 to its right, 180 behind.
   * Its feet travel that way exactly, with a stride made for it; past sideways it backs up (play stridePct backwards then).
   */
  moveDirectionDeg?: number;
  settings?: Gait;
  measures?: GaitMeasures;
}
/** The pose of a character moving along the ground at a speed, stridePct of the way through its stride. At speed 0 it stands, breathing. */
export declare function movingPose(given?: MovingPoseGiven): GaitPose;

export interface AirPoseGiven {
  /** How fast the character is going up, in metres a second: below zero, coming down. Default 0. */
  riseSpeedMPerSec?: number;
  /** How far it is from its rising pose (0) into its falling one (100), when given: otherwise worked out from riseSpeedMPerSec. */
  fallingPct?: number;
  /** How much of a run's split legs it keeps, 0 to 100. Default 0. */
  splitPct?: number;
  /** How much of it is a short hop, knees barely tucked, 0 to 100. Default 0. */
  hopPct?: number;
  /** How much of it is a long leap, one leg reaching ahead, 0 to 100. Default 0. */
  leapPct?: number;
  /** Whether the left leg is the one ahead. Default true. */
  isLeftAhead?: boolean;
  /** Where it is in its drifting while it hangs, 0 to 100, round and round. Default 0. */
  driftPct?: number;
  settings?: Gait;
  measures?: GaitMeasures;
}
/** The pose of a character in the air: it stretches as it rises and gathers its legs as it falls. */
export declare function airPose(given?: AirPoseGiven): GaitPose;
/** Pushing off the ground: from a crouch (pushPct 0) to a full stretch (pushPct 100). */
export declare function jumpPose(given?: { pushPct?: number; measures?: GaitMeasures }): GaitPose;
/** How far a landing has sunk (0 to 100), landingPct of the way through it (0 to 100): quickly down, then slowly back up. */
export declare function landingDipPct(landingPct: number): number;

export interface SwimPoseGiven {
  /** How much it swims, 0 to 100: at 0 it treads water upright, at 100 it lies along its way. Default 0. */
  swimPct?: number;
  /** Where it is in its stroke, 0 to 100, round and round. Default 0. */
  strokePct?: number;
  /** How steeply its way rises, in degrees: 0 level, 90 straight up, -90 diving straight down. Default 0. */
  pitchDeg?: number;
  measures?: GaitMeasures;
}
/** The pose of a character in water: treading upright, or lying along its way, arms sweeping and legs kicking. */
export declare function swimPose(given?: SwimPoseGiven): GaitPose;
/** A body on a ladder: climb.js. */
export { CLIMB_CYCLE_M, LADDER_FIRST_RUNG_M, LADDER_RUNG_SPACING_M, climbPose } from "./climb.js";
/** The pose of a character sitting: the body's own place is the top of what it sits on. idlePct (0 to 100) is where it is in its breathing. */
export declare function sitPose(given?: { idlePct?: number; measures?: GaitMeasures }): GaitPose;
/** The pose of a character that has gone down: on its back on the ground. */
export declare function downPose(given?: { measures?: GaitMeasures }): GaitPose;
/** A pose with a hand that holds something: that side's arm carried by the hip, the forearm up and a little ahead. Answers a new pose. */
export declare function holdingPose(pose: GaitPose, hands?: { isLeftHandHolding?: boolean; isRightHandHolding?: boolean }): GaitPose;

/** A way a mover moves a body: on its feet and in the air ("walk"), on a ladder, in water, on a seat, down on the ground. */
export type MovementMode = "walk" | "climb" | "swim" | "sit" | "down";
/** Every MovementMode. */
export declare const MOVEMENT_MODES: readonly MovementMode[];

/** What touches a mover, in its own axes ([left, up, ahead] in place of { x, y, z }); every field may be left out. The body piece's setSurroundings takes the same in the world's axes. */
export interface MoverSurroundings {
  /** How the air blows where it is, metres a second. It leans into a wind and braces in a storm; a breeze bends nothing of it. */
  airMPerSec?: readonly [number, number, number];
  /** How far over its feet the water's surface is while it swims, metres on the default body; null where that isn't known. */
  waterDepthM?: number | null;
  /** Which way the water's surface faces; null for level. */
  waterUpM?: readonly [number, number, number] | null;
  /** How fast the water's surface goes up, below 0 down. */
  waterRiseMPerSec?: number;
  /** How far under its feet it would land; null where that isn't known. */
  groundBelowM?: number | null;
  /** What draws it or pushes it (a black hole), metres a second a second; null for nothing. */
  pullMPerSecPerSec?: readonly [number, number, number] | null;
  /** How deep its feet go through snow, mud and water, metres on the default body. */
  snowDepthM?: number;
  mudDepthM?: number;
  wadeDepthM?: number;
  /** How steady the game needs its back, head and arms, 0 to 100: 100 while it aims. */
  steadyPct?: number;
  /** Whether the view looks out of its own eyes: it braces all the same, its head steady. */
  isSeenThroughEyes?: boolean;
}

/** A way of swimming: upright, along the surface, or under it. */
export type SwimStrokeName = "treading" | "crawl" | "breaststroke" | "backstroke" | "hovering" | "glide" | "dolphin" | "rising" | "sinking";
/** Every SwimStrokeName. */
export declare const SWIM_STROKE_NAMES: readonly SwimStrokeName[];

/** How the character is moving, as a game knows it. */
export interface Movement {
  /**
   * The way it moves. Default "walk": on its feet, and in the air while isOnGround is false. "climb" climbs a ladder
   * as fast as riseSpeedMPerSec says (below zero, down); "swim" treads water and swims along speedMPerSec and
   * riseSpeedMPerSec together; "sit" sits; "down" lies on the ground.
   */
  movementMode?: MovementMode;
  /** Whether its left hand holds something: that arm is carried, on its feet and sitting. Default false. */
  isLeftHandHolding?: boolean;
  /** Whether its right hand holds something. Default false. */
  isRightHandHolding?: boolean;
  /** How fast it moves along the ground, in metres a second. Default 0. */
  speedMPerSec?: number;
  /** Whether it stands on something. Default true. */
  isOnGround?: boolean;
  /** How fast it's going up, in metres a second: below zero while it falls. Default 0. */
  riseSpeedMPerSec?: number;
  /** How fast it turns, in degrees a second, to its left (below zero, to its right): it leans into the turn. Default 0. */
  turnSpeedDegPerSec?: number;
  /** Whether it's backing up, facing away from where it goes: the stride plays backwards. Default false. Stands for moveDirectionDeg 180 when that's left out. */
  isBackward?: boolean;
  /**
   * Where it goes against the way it faces, degrees: 0 ahead, 90 to its left, -90 to its right, 180 behind. It steps off
   * to the side and backs up with strides made for that, its feet travelling exactly where it goes. Default 0 (180
   * with isBackward).
   */
  moveDirectionDeg?: number;
  /** Whether its jump was let go early: it's a short hop then, not a long leap. Default false. */
  isJumpCut?: boolean;
  /** What touches it now: wind, water, snow, mud, a drop under it. Every move is played as that makes it. Default null: nothing. */
  surroundings?: MoverSurroundings | null;
}

/** What the body is doing: standing, walking, jogging, running or in the air, or off its feet on a ladder, in water, on a seat or down. */
export type MovementName = "stand" | "walk" | "jog" | "run" | "air" | "climb" | "swim" | "sit" | "down";

export interface Mover {
  /** The gait it plays. Set it to change the gait. */
  settings: Gait;
  /** The legs it's solved for. Set it when the rig's legs change. */
  measures: GaitMeasures;
  /** Where the stride is, 0 to 100: 0 as the left foot lands, 50 as the right does. */
  stridePct: number;
  /** The speed the stride is playing at, following the speed given. */
  speedMPerSec: number;
  readonly movementName: MovementName;
  /** The stroke it swims now and how far round it is, 0 to 100; null out of the water. */
  readonly swimStroke: { strokeName: SwimStrokeName; strokePct: number } | null;
  /** How far each arm is up before the face against a storm, 0 to 100. */
  readonly shieldPct: { left: number; right: number };
  /** Whether something it stands in bends it now: it's never quite still then. */
  readonly isBraced: boolean;
  /** Whether it stands on something: false in the air and off its feet. */
  readonly isOnGround: boolean;
  /** Whether it stands on feet that stay where they are (stopped, or turning where it stands) instead of striding. */
  readonly isStanding: boolean;
  /** Which foot is in the air stepping while it stands ("left" or "right"), or null. */
  readonly steppingFootName: "left" | "right" | null;
  /** The ways of moving this mover plays: what a movement's movementMode takes. */
  readonly movementModes: readonly MovementMode[];
  /** Starts over, standing: nothing of how it was moving is kept, so its next pose is blended from nothing. */
  reset(): void;
  /**
   * Call every frame with the seconds since the last one and how the character is moving. Answers the pose:
   * standing, walking, jogging or running at the speed, in the air when it leaves the ground, and sinking into
   * the landing when it comes back down, harder the faster it fell; and by its movementMode, climbing, swimming,
   * sitting or down. It strides in any direction (moveDirectionDeg), leans into starts, stops and turns, plants its
   * feet where they are when it stops and steps them together, takes a sharp turn back on the foot that's down, and
   * turning where it stands steps round. Every change is carried over, never cross-faded. Throws "bad_movement".
   */
  update(deltaSec: number, movement?: Movement): GaitPose;
}
/** Plays the gait frame by frame. given.settings: a gait from readGait, the standard's when left out. given.measures: the rig's, from gaitMeasures. */
export declare function createMover(given?: { settings?: Gait; measures?: GaitMeasures }): Mover;

/** A standard animation's pose, playedPct of the way through it (0 to 100), as the gait makes it: what skeleton.glb's six animations are baked from. Throws "unknown_animation". */
export declare function standardAnimationPose(animationName: AnimationName, playedPct: number, settings?: Gait, measures?: GaitMeasures): GaitPose;
