export const KEPT_KINDS: readonly ["textures", "mesh_buffers", "canvases", "pictures", "sounds", "sound_nodes", "page_elements", "timers", "script_memory", "webassembly_memory"];
export type KeptKind = (typeof KEPT_KINDS)[number];
/** The two memories are measured in bytes, everything else counted. */
export function isKeptInBytes(keptKind: KeptKind): boolean;
export const PLAY_JUDGING_LIMITS: { settlingDurationSec: number; minimumJudgedReadingCount: number; minimumJudgedDurationSec: number };

/** One play's readings in time order, a list for each thing read; null where a reading has none. */
export interface PlayCourse {
  at_secs: number[];
  frames_per_sec: (number | null)[];
  long_frames_per_min: (number | null)[];
  kept_amounts: Partial<Record<KeptKind, (number | null)[]>>;
}

/** How a play ran early on against late. */
export interface PlayChange {
  early_frames_per_sec: number;
  late_frames_per_sec: number;
  early_long_frames_per_min: number;
  late_long_frames_per_min: number;
  is_slowed: boolean;
}

/** Something the game kept making and didn't let go of. */
export interface GrowingThing {
  kept_kind: KeptKind;
  first_count: number | null;
  last_count: number | null;
  first_size_bytes: number | null;
  last_size_bytes: number | null;
}

/** In a play in testing: where in the game's code the things still kept were made, the most first. Told by the game's frame, so read as text. */
export interface KeptPlace {
  kept_kind: KeptKind;
  kept_count: number;
  /** From the call that made it outwards, each like spawn (js/world.js:120:9). */
  place_texts: string[];
}

export function playChangeOf(course: PlayCourse): PlayChange | null;
/** What an amount grew from and to, or null when it didn't keep growing. */
export function growthOf(kept: number[], leastGrowth: number): { firstAmount: number; lastAmount: number } | null;
export function growingThingsOf(course: PlayCourse, options?: { isMemoryCleaned?: boolean }): GrowingThing[];
/** Each kind of thing a game keeps: what it's called, and how a game lets go of it. */
export const KEPT_KIND_WORDS: Record<KeptKind, { words: string; letGoWords: string }>;
/** Textures went from 120 to 940. */
export function growingThingWords(growing: GrowingThing): string;
/** Where a thing was made, the way a developer reads a stack: innermost first. */
export function keptPlaceWords(place: KeptPlace): string;
