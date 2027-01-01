import type { BotMatch, BotMatchProblem, ConnectionConditions } from "./bot-match.mjs";
import type { JudgedPlay, PlayFaultKind } from "./play-feel.mjs";

export type ConnectionKind = "good" | "ordinary" | "weak_phone" | "far_away";
export const CONNECTION_KINDS: Record<ConnectionKind, ConnectionConditions>;
export function connectionKindOf(connectionKind: ConnectionKind | "mixed", botPlayerIndex: number): ConnectionKind;
export const TRY_ONLINE_LIMITS: { minimumBotPlayerCount: number; maximumBotPlayerCount: number; defaultBotPlayerCount: number; minimumMatchDurationSec: number; maximumMatchDurationSec: number; defaultMatchDurationSec: number };

export const FAIR_COMPUTER_LIMITS: { maximumProcessorFullPct: number; maximumPageLateDurationMs: number };

export interface TriedPlayer {
  player_number: number;
  player_id: string;
  room_code: string | null;
  connection_kind: ConnectionKind;
  has_bot_player: boolean;
  fault_kind: PlayFaultKind | "none" | null;
  median_ping_duration_ms: number | null;
  others_behind_duration_ms: number | null;
  freeze_duration_ms: number;
  pull_back_count: number;
  jump_count: number;
  standstill_count: number;
  connection_jump_count: number;
  connection_standstill_count: number;
  drop_count: number;
  page_late_duration_ms: number | null;
  error_count: number;
  first_error_message: string | null;
}
export interface OnlineTry {
  is_smooth: boolean;
  bot_player_count: number;
  match_duration_sec: number;
  connection_kind: ConnectionKind | "mixed";
  has_rooms: boolean;
  room_code: string | null;
  judged_player_count: number;
  smooth_player_count: number;
  players: TriedPlayer[];
  faults: { fault_kind: PlayFaultKind; player_count: number; message: string; fix: string }[];
  slowest_call: { handler_name: string; cpu_duration_ms: number } | null;
  is_computer_too_busy: boolean;
  processor_busy_pct: number | null;
  processor_full_pct: number | null;
  notes: { code: string; message: string; fix: string }[];
  problems: BotMatchProblem[];
}
export function playOfRoomWords(roomWords: readonly Record<string, unknown>[]): { play: JudgedPlay; medianPingDurationMs: number | null };
export function judgeOnlineTry(match: BotMatch, connectionKind: ConnectionKind | "mixed"): OnlineTry;
export function tryOnline(given: { benchUrl: string; botPlayerCount: number; matchDurationSec: number; connectionKind: ConnectionKind | "mixed"; chromePath: string; say: (line: string) => void }): Promise<OnlineTry>;
export function onlineTryLines(answer: OnlineTry): string[];
