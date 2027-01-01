// Types for play-feel.mjs, so Zaisma's own code reads it type-checked.

export type PlayDropCause = "device_slept" | "network_lost" | "network_changed" | "game_busy" | "room_restarted" | "room_busy" | "weak_network" | "connection_cut";
export const OTHERS_BEHIND_BUCKETS_MS: readonly number[];
export const PULL_BACK_CAUSES: readonly ["game_busy", "room_paused", "late_input", "bumped", "steps_differ"];
export type PullBackCause = (typeof PULL_BACK_CAUSES)[number];
export const PLAY_FAULT_KINDS: readonly ["dropped", "room_paused", "network_froze", "game_froze", "pulled_back", "things_jumped", "shown_late"];
export type PlayFaultKind = (typeof PLAY_FAULT_KINDS)[number];
export const SMOOTH_PLAY_LIMITS: {
  minimumJudgedDurationSec: number;
  maximumUnfeltDropDurationMs: number;
  maximumFrozenPct: number;
  minimumFrozenDurationMs: number;
  maximumPullBacksPerMin: number;
  minimumPullBackCount: number;
  maximumThingFaultsPerMin: number;
  minimumThingFaultCount: number;
  maximumOthersBehindDurationMs: number;
};

export interface PlayDrop {
  drop_cause: PlayDropCause;
  drop_duration_ms: number;
  /** false: the player left, or the game closed, before the connection was back. */
  is_back: boolean;
}

/** One kind of thing the game shares, as this visit saw it. */
export interface SharedThing {
  /** What the game calls it; player and bot for characters. */
  thing_name: string;
  shown_duration_sec: number;
  /** Times one was drawn jumping in a way the room never moved it. */
  jump_count: number;
  /** Times one was drawn standing for a quarter of a second or more while the room moved it on. */
  standstill_count: number;
  /** Of each, those right after the player's connection lost or held up what the room sent. */
  connection_jump_count: number;
  connection_standstill_count: number;
}

/** What the online core counted of how play felt. */
export interface PlayFeel {
  measured_duration_sec: number;
  room_pause_count: number;
  room_pause_duration_ms: number;
  pull_back_counts: Record<PullBackCause, number>;
  others_behind_counts: number[];
  things: SharedThing[];
}

/** The part of a visit's play quality it's judged by. */
export interface JudgedPlay {
  room_play_duration_sec: number;
  freeze_duration_ms: number;
  game_busy_freeze_duration_ms: number;
  drops: PlayDrop[];
  /** null for a game that doesn't share its things through the online core. */
  feel: PlayFeel | null;
}
/** What kept a visit from feeling smooth, "none" for one that did, or null for one too short to say. */
export function playFaultOf(play: JudgedPlay): PlayFaultKind | "none" | null;

/** What a fault's words are made from, added up over the visits, each list the most at fault first. */
export interface Felt {
  pull_backs: { pull_back_cause: PullBackCause; pull_back_count: number }[];
  shared_things: { thing_name: string; jump_count: number; standstill_count: number; connection_jump_count: number; connection_standstill_count: number }[];
  median_others_behind_duration_ms: number | null;
  average_room_pause_duration_ms: number | null;
  drops: { drop_cause: PlayDropCause; drop_count: number }[];
}
export function faultWords(faultKind: PlayFaultKind, felt: Felt): { message: string; fix: string };

/** What the online core hands over when it's asked, counted since it was last. */
export interface CountedFeel {
  measuredDurationMs: number;
  roomPauseCount: number;
  roomPauseDurationMs: number;
  pullBackCounts: Partial<Record<PullBackCause, number>>;
  othersBehindDurationsMs: number[];
  things: { thingName: string; shownDurationMs: number; jumpCount: number; standstillCount: number; connectionJumpCount?: number; connectionStandstillCount?: number }[];
}
export function addCounted(feel: PlayFeel | null, counted: CountedFeel | null): PlayFeel | null;
export function feltOf(plays: readonly JudgedPlay[]): Felt;
