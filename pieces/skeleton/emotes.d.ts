/**
 * Emotes and poses as files: a wave, a dance or a way of sitting, as the skeleton's bones over time, so any body on the
 * skeleton shows it. The body piece plays one (body.playEmote) and the character piece shows it to everyone in the room.
 *
 * Errors are SkeletonErrors (index.js). Code: "bad_emote".
 */
import type { BoneName, Point, Rotation } from "./index.js";
import type { GaitMeasures, GaitPose } from "./gait.js";
import type { HandShapeName } from "./hands.js";

export type EmoteKind = "emote" | "pose";
export declare const EMOTE_KINDS: readonly EmoteKind[];
export declare const EMOTE_STATEMENT_VERSION_NUMBER: 1;
export declare const MAXIMUM_EMOTE_FRAME_COUNT: number;
export declare const MAXIMUM_EMOTE_DURATION_SEC: number;

/** What's in an emote.json. */
export interface EmoteStatement {
  emote_statement_version_number: 1;
  /** Lowercase words joined by _, 40 characters at most. */
  name: string;
  /** "emote" moves; "pose" is held until it's taken away. */
  emote_kind: EmoteKind;
  standard: "@zaisma/skeleton";
  /** A sentence of up to 200 characters. */
  summary?: string;
  /** Whether it goes round until it's stopped. */
  is_looping: boolean;
  /** Where a looping emote goes back to: what's before it plays once (sitting down, then sitting). Default 0. */
  loop_from_sec?: number;
  duration_sec: number;
  /** The face it wears, one of the body's expressions. */
  expression_name?: string | null;
  /** How each hand is held while it lasts; null leaves it as it is. */
  left_hand_shape_name?: HandShapeName | null;
  right_hand_shape_name?: HandShapeName | null;
  /** From 0 sec on, each later than the one before: the hips' place on the standard skeleton, and each bone's own rotation (one left out isn't turned). */
  frames: { at_sec: number; hips_position_m: Point; rotations: Partial<Record<BoneName, Rotation>> }[];
}

/** An emote read and checked. */
export interface Emote {
  readonly name: string;
  readonly emoteKind: EmoteKind;
  readonly summary: string;
  readonly isLooping: boolean;
  readonly loopFromSec: number;
  readonly durationSec: number;
  readonly expressionName: string | null;
  readonly leftHandShapeName: HandShapeName | null;
  readonly rightHandShapeName: HandShapeName | null;
  readonly frames: readonly { atSec: number; hipsPositionM: Point; rotations: Record<BoneName, Rotation> }[];
}

/** An emote from its file (emote.json, as an object): checked whole. Throws "bad_emote". */
export declare function readEmote(statement: unknown): Emote;
/** Whether an emote that doesn't loop is over at a time. A pose never is. */
export declare function isEmoteOver(emote: Emote, elapsedSec: number): boolean;
/** The pose of an emote elapsedSec after it began, on a body's own legs (its gaitMeasures; the standard skeleton's when left out). */
export declare function emotePose(emote: Emote, elapsedSec: number, measures?: GaitMeasures): GaitPose;
/** An emote's file from its poses, each as solvePose answers it. Throws "bad_emote". */
export declare function writeEmote(given: { name: string; emoteKind?: EmoteKind; summary?: string; isLooping?: boolean; loopFromSec?: number; durationSec: number; expressionName?: string | null; leftHandShapeName?: HandShapeName | null; rightHandShapeName?: HandShapeName | null; poses: { atSec: number; pose: GaitPose }[] }): EmoteStatement;
