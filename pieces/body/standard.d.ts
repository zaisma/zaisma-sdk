/**
 * The character standard: what a part is made to, so it fits the default body by construction. No engine, no
 * dependencies but the skeleton. The body's skin, regions, shells, landmarks and body shapes are data
 * (standard.json, here as STANDARD), and these calls answer where a part's points sit on that body, which bones
 * move them, and where they go under any body shape.
 *
 * Everything is in metres in the standard's space: the body faces +Z, +Y is up, its left arm lies along +X, its
 * feet stand on y = 0 and its middle is on x = 0. It stands as it was made (STANDARD.bind_pose): arms out as in the
 * skeleton's T-pose, legs slanting out to feet set apart, toes turned out.
 *
 * @example
 * import { bindPointsToBody, skinWeightsFor, pointsOnShape, fitsShell } from "./pieces/@zaisma/body/standard.js";
 * const bindings = bindPointsToBody(jacketPointsM);          // where each point sits on the skin
 * const weights = skinWeightsFor(bindings);                  // the bones that move it
 * fitsShell(jacketPointsM, "outer");                         // true when nothing pokes under its layer
 * const onATallBody = pointsOnShape(jacketPointsM, weights, { tall: 1 });
 */
import type { BoneName } from "../skeleton/index.js";

/** A point or direction as [x, y, z]. */
export type Point = [number, number, number];

export type RegionName =
  | "head" | "neck" | "chest" | "waist" | "hips"
  | "left_upper_arm" | "left_lower_arm" | "left_hand" | "right_upper_arm" | "right_lower_arm" | "right_hand"
  | "left_upper_leg" | "left_lower_leg" | "left_foot" | "right_upper_leg" | "right_lower_leg" | "right_foot";
/** The layers round the body, nearest first: skin 0 m, under 0.008, clothes 0.02, outer 0.04, armor 0.065. */
export type ShellName = "skin" | "under" | "clothes" | "outer" | "armor";
export type ShapeName = "tall" | "small" | "bulky" | "slim" | "girl" | "big_head";
export type LandmarkName =
  | "crown" | "hairline" | "brow" | "eye_line" | "mouth" | "nose" | "chin" | "left_ear" | "right_ear"
  | "neck" | "nape" | "chest" | "waist" | "hips"
  | "left_shoulder" | "left_elbow" | "left_wrist" | "left_hand_tip" | "left_knee" | "left_ankle" | "left_sole"
  | "right_shoulder" | "right_elbow" | "right_wrist" | "right_hand_tip" | "right_knee" | "right_ankle" | "right_sole";

/** How much of each body shape to mix in: 0 is none, 1 is all of it. A shape left out is 0. */
export type ShapeShares = Partial<Record<ShapeName, number>>;

/** The bones that move a point, heaviest first, at most four, their weights summing to 1. */
export interface PointWeights {
  boneNames: BoneName[];
  weights: number[];
}

/** Where a point sits on the body as made. */
export interface Binding {
  /** The triangle of skin nearest the point: an index into STANDARD.triangles. */
  triangleIndex: number;
  /** That triangle's three corners' shares of the nearest spot: they sum to 1. */
  shares: [number, number, number];
  nearestPointM: Point;
  /** How far the point is from the skin: negative inside the body. */
  distanceM: number;
  regionName: RegionName;
}

/** A pose of the skeleton: each bone's own rotation by name ([x, y, z, w]; a bone left out isn't turned), and the hips' place (left out, they stay where they stand). */
export interface Pose {
  rotations?: Partial<Record<BoneName, [number, number, number, number]>>;
  hipsPositionM?: Point;
}

export interface Landmark {
  name: LandmarkName;
  /** A "point" has one point; a "line" runs from the body's right to its left; a "ring" is closed, starting at its front and going round by the body's left. */
  kind: "point" | "line" | "ring";
  /** The bone it moves with. */
  boneName: BoneName;
  pointsM: Point[];
  summary: string;
}

/** standard.json, as an object. Read standard.json itself for each field's meaning: its about lines say. */
export declare const STANDARD: {
  piece_name: string;
  piece_version: string;
  standard: string;
  about: string;
  body_height_m: number;
  height_with_hair_m: number;
  /** How a point of the source model (the fighter as generated) becomes a point here: matrix_rows times the point, plus offset_m. */
  source_to_standard: { about: string; matrix_rows: [Point, Point, Point]; offset_m: Point };
  /** Each region is a run of triangles. */
  regions: { name: RegionName; first_triangle_index: number; triangle_count: number; shows_skin: boolean }[];
  /** The skin: its points, and its triangles as three indexes into them, every one facing out of the body. */
  vertices_m: Point[];
  triangles: [number, number, number][];
  vertex_bone_names: BoneName[][];
  vertex_bone_weights: number[][];
  /** Each point's outward direction, one unit long. A shell's own point is the skin's point plus this, times the shell's reach there. */
  vertex_shell_directions: Point[];
  /**
   * The pose the body was made in, as a pose of the skeleton: where each joint is, and how each bone is turned in
   * the world (a bone not named isn't). The skeleton rests with straight legs and feet forward; this body stands
   * with its legs slanting out and its toes turned out, and its skin is tied to the bones in that pose.
   */
  bind_pose: { about: string; joints_m: Record<BoneName, Point>; rotations: Partial<Record<BoneName, [number, number, number, number]>> };
  shells: { name: ShellName; distance_m: number; summary: string; vertex_reaches_m: number[] }[];
  outline_margins_m: { body: number; head: number };
  /**
   * Each shape as how much each bone's part is stretched (bone_scales, [x, y, z], 1 as made; a bone left out isn't), how
   * far each bone steps from its place, carrying all that hangs from it (bone_steps_m, in metres, in the body's own
   * directions) and, for a shape with a figure of its own, each of vertices_m's step before its bones move it
   * (point_steps_m; null for the others).
   */
  shapes: { name: ShapeName; summary: string; bone_scales: Partial<Record<BoneName, Point>>; bone_steps_m: Partial<Record<BoneName, Point>>; point_steps_m: Point[] | null }[];
  landmarks: { name: LandmarkName; kind: "point" | "line" | "ring"; bone_name: BoneName; points_m: Point[]; summary: string }[];
  face_frame: { about: string; bone_name: BoneName; center_x_m: number; top_y_m: number; width_m: number; height_m: number; brow_share: number; eye_share: number; mouth_share: number };
  /** The named faces: each an eyes set with its own mouth. */
  faces: { name: string; eyes_name: string; mouth_name: string }[];
  /** The eyes sets and the mouths, each a picture in the face frame; a face is an eyes picture with a mouth picture over it. */
  eyes: { name: string; path: string; frames_path: string | null }[];
  mouths: { name: string; path: string }[];
  /** The skin's colour as made, "#rrggbb". */
  skin_color: string;
};

export declare const REGION_NAMES: readonly RegionName[];
export declare const SHELL_NAMES: readonly ShellName[];
export declare const LANDMARK_NAMES: readonly LandmarkName[];
export declare const SHAPE_NAMES: readonly ShapeName[];
/** The eyes sets, like "neutral", "boy_calm" and "girl_calm": a boy's and a girl's start with their kind. */
export declare const EYES_NAMES: readonly string[];
/** The mouths, like "smirk". */
export declare const MOUTH_NAMES: readonly string[];
/** The body's settings that put on an eyes set, whichever kind it is; null for a name there's no eyes set of. */
export declare function eyesSettings(eyesName: string): { eyesKind: "shared" | "boy" | "girl"; eyesName?: string; boyEyesName?: string; girlEyesName?: string } | null;

/**
 * Ties each point of a part to the body: the nearest triangle of skin, how far out the point lies, and the region
 * it's over. The points are the part's as it sits on the body at rest.
 */
export declare function bindPointsToBody(pointsM: readonly Point[]): Binding[];
/** One point's binding. */
export declare function nearestOnBody(pointM: Point): Binding;
/** The bones that move each bound point, blended from the skin it's tied to: give them to the part's mesh and it bends with the body. */
export declare function skinWeightsFor(bindings: readonly Binding[]): PointWeights[];
/** Points where a mix of body shapes puts them before the bones move them: a shape with a figure of its own (the girl) moves each with the skin nearest it; the others leave it. */
export declare function pointsOnFigure(pointsM: readonly Point[], shapeShares?: ShapeShares): readonly Point[];
/** Ties points to the skin once: the call it answers gives each point's step for a shapeFrame's vertexSteps. */
export declare function figureMover(pointsM: readonly Point[]): (vertexSteps: readonly Point[]) => Point[];
/**
 * The bones that move each point of a part carried along the spine (attach_kind "spine"): hips, spine, chest, neck and
 * head by the point's height, each holding most at its own middle, two bones at most a point, summing to 1.
 */
export declare function spineWeightsFor(pointsM: readonly Point[]): PointWeights[];
/**
 * Points under a mix of body shapes, with the body standing as it was made: each follows the bones in its weights,
 * exactly as the body's own skin does. For each of its bones a point is taken into the bone's own space (back from
 * the bone's joint in STANDARD.bind_pose, turned back by its rotation there), stretched by the bone's stretch, and
 * put back at the bone's joint under the shapes; the point goes to those, weighed. Throws an error with code
 * "unknown_shape" or "bad_shape_share".
 */
export declare function pointsOnShape(pointsM: readonly Point[], weights: readonly PointWeights[], shapeShares?: ShapeShares): Point[];
/**
 * Points in a pose of the skeleton, under a mix of shapes: where the bones carry them. It's how the body's skin, and
 * any part with the skin's weights, lies in a frame of an animation: for checking that a part never pokes through
 * the body as it moves.
 */
export declare function pointsInPose(pointsM: readonly Point[], weights: readonly PointWeights[], pose: Pose, shapeShares?: ShapeShares): Point[];
/** The body's own points in a pose of the skeleton, under a mix of shapes: one for each of STANDARD.vertices_m. */
export declare function bodyPointsInPose(pose: Pose, shapeShares?: ShapeShares): Point[];
/** The body's own points under a mix of shapes, standing as it was made: one for each of STANDARD.vertices_m. */
export declare function bodyPoints(shapeShares?: ShapeShares): Point[];
/** Where each joint is under a mix of shapes with the body standing as it was made, set back on the ground. */
export declare function jointPositions(shapeShares?: ShapeShares): Record<BoneName, Point>;
/** How much each bone's part is stretched under a mix of shapes: [x, y, z] for each bone, in the skeleton's order. */
export declare function boneScales(shapeShares?: ShapeShares): Point[];
/**
 * A mix of shapes worked out once, in the skeleton's order: each bone's stretch (scales), each joint's place with the
 * body standing as it was made (joints), and each bone's step from its parent in its parent's own directions (steps;
 * the hips' is their place), which is where a rig puts its bones; vertexSteps is how far each of STANDARD.vertices_m
 * moves before its bones move it, or null where no shape in the mix has a figure of its own.
 */
export declare function shapeFrame(shapeShares?: ShapeShares): { scales: Point[]; vertexSteps: Point[] | null; joints: Point[]; steps: Point[] };
/**
 * A shell's points, one for each of the body's (so STANDARD.triangles joins them into the shell's surface): the skin
 * pushed out until it lies the shell's distance from the body, further in a hollow, and only halfway across a gap too
 * narrow for it. Throws an error with code "unknown_shell".
 */
export declare function shellPoints(shellName: ShellName, shapeShares?: ShapeShares): Point[];
/** How far a point is from the body's skin as made: negative inside the body. */
export declare function distanceFromBodyM(pointM: Point): number;
/** Whether every point lies at least as far out as a shell, so a part on that layer never pokes into what's under it. toleranceM (default 0.001) forgives that much. */
export declare function fitsShell(pointsM: readonly Point[], shellName: ShellName, toleranceM?: number): boolean;
/** Whether every point stays within the outline: the room a sculpted piece has round the body (0.12 m), wider round the head for hair and hats (0.2 m). */
export declare function fitsOutline(pointsM: readonly Point[]): boolean;
/** A landmark under a mix of shapes. Throws an error with code "unknown_landmark". */
export declare function landmark(landmarkName: LandmarkName, shapeShares?: ShapeShares): Landmark;
/** The spot on a triangle nearest a point. */
export declare function nearestOnTriangle(pointM: Point, firstCorner: Point, secondCorner: Point, thirdCorner: Point): { pointM: Point; shares: [number, number, number]; distanceM: number };

// ---- A part's statement ----

export type PartKind = "hair" | "hat" | "face_wear" | "top" | "bottom" | "shoes" | "gloves" | "armor" | "accessory";
export declare const PART_KINDS: readonly PartKind[];
export declare const ATTACH_KINDS: readonly ["bone", "skin", "spine"];
export declare const COLOR_KINDS: readonly ["hair", "own"];
/** The colours of a part a player may change. */
export declare const COLOR_ROLE_NAMES: readonly ["main", "accent"];

/**
 * A part's statement, its part.json: every field there every time, an unknown one refused. Its model is a plain
 * .glb beside it, one mesh in the standard's space as the part sits on the body at rest, with positions and
 * normals and no bones of its own.
 */
export interface PartStatement {
  /** The format this file is written in: 1. */
  part_statement_version_number: 1;
  /** Lowercase words joined by underscores: "fighter_hair". A body holds one part of a name. */
  name: string;
  part_kind: PartKind;
  /** The standard it's made for, by its name on npm: "@zaisma/standard" for this body. */
  standard: string;
  /** A sentence or two, up to 400 characters. */
  summary: string;
  /** Its .glb, by its path beside the statement. */
  model_path: string;
  /**
   * "bone": it moves whole with attach_bone_name (hair, a hat, a sword). "skin": it bends with the body, each point taking
   * the bones of the skin under it. "spine": it's carried along the spine (a backpack, a hood, a cape, a scarf, a pouch),
   * each point taking the spine's bones at its height, so it bends down the back and twists as the body does.
   */
  attach_kind: "bone" | "skin" | "spine";
  /** The bone a "bone" part moves with; null for a "skin" or "spine" part. */
  attach_bone_name: BoneName | null;
  /** The layer it lies on. */
  shell_name: ShellName;
  /** The body's regions it covers whole, which the body stops drawing while the part is on. */
  hidden_region_names: RegionName[];
  /** "hair": it takes the body's hair colour. "own": it keeps its own. */
  color_kind: "hair" | "own";
  /** Cloth that hangs (a skirt, a coat's tails), up to 16 panels; left out for a part with none. Only a "skin" part has them, and hair or a hat on the head. */
  swing_panels?: SwingPanel[];
  /** What of it hangs loose and blows in the air: a cape, a scarf's ends. Up to four; left out for none. */
  loose_parts?: LoosePart[];
  /** Whether it's drawn in or let out onto what's worn under it (a belt, a sash, a strap), on every body shape. Left out it stays as made. Not on a "bone" part. */
  is_snug?: boolean;
  /** Pieces that move by themselves (a propeller, a tail, wings, an orb that hovers), up to 8; left out for a part with none. Not on a "spine" part. */
  moving_parts?: MovingPart[];
  /** The colours a player may change, each once: left out for a part whose colours stay as made. Only an "own" part has them. */
  color_roles?: ColorRole[];
}

/** A colour of a part that may change: every colour the part is made in for it, its own first. setPartColors repaints them all, keeping how much lighter or darker each is than the first. */
export interface ColorRole {
  role_name: "main" | "accent";
  /** "#rrggbb", up to 8. */
  made_colors: string[];
}

/** One piece of a part that moves by itself, by the time of day, so every player sees it at the same moment of its movement. */
export interface MovingPart {
  /** "spin" turns round and round; "sway" goes there and back between turn_deg's two angles and move_m's two places. */
  motion_kind: "spin" | "sway";
  /** The bone that carries it: attach_bone_name's, for a "bone" part. */
  bone_name: BoneName;
  /** Where it turns, on the body standing in its bind pose, in metres. */
  pivot_m: [number, number, number];
  /** The line it turns about and moves along, in the body's axes. */
  axis: [number, number, number];
  /** How often it repeats, a whole number up to 600; below 0 it turns the other way. */
  cycles_per_min: number;
  /** Where in its movement it starts, 0 to 100. */
  start_pct: number;
  /** A sway's two angles; [0, 0] for a spin. */
  turn_deg: [number, number];
  /** A sway's two places along its axis, in metres from rest; [0, 0] for a spin. */
  move_m: [number, number];
}

/** One panel of hanging cloth: it turns at its pivot, hangs straight down, and a leg that moves out under it carries it. */
export interface SwingPanel {
  /** Where it turns, on the body standing in its bind pose, in metres. */
  pivot_m: [number, number, number];
  /** Which way it faces, round the body from the front: 0 is forward, 90 is the body's left. */
  outward_deg: number;
  /** How far it leans out from straight down at rest. */
  slope_deg: number;
  /** From the pivot to the hem. */
  length_m: number;
}

/** A place a part hangs loose: everything of it between two heights on one side of the body blows in the air. */
export interface LoosePart {
  /** What it hangs from: chest for a cape, head for a hat's ribbon. */
  bone_name: BoneName;
  /** The heights it hangs between, on the body standing in its bind pose, in metres. */
  top_m: number;
  bottom_m: number;
  /** Which side of the body it hangs on: 0 the front, 90 the left, 180 the back. */
  outward_deg: number;
  /** How far round the body it reaches. */
  spread_deg: number;
}

/**
 * Checks a part's statement (its part.json, parsed) and answers it. Throws an error in the shape every piece's
 * errors have (pieceName, code, field, fix) with code "bad_part_statement", field naming the field at fault, or
 * "part_statement_newer" for one written for a newer body.
 */
export declare function readPart(statement: unknown): PartStatement;
