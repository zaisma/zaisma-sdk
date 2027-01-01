export const BOT_MATCH_LIMITS: { maximumBotPlayerCount: number; minimumMatchDurationSec: number; maximumMatchDurationSec: number; defaultMatchDurationSec: number; defaultShownPlayerCount: number; roomWaitSec: number };
export function botPlayerName(botPlayerIndex: number): string;
export interface BotPlayer {
  player_number: number;
  player_id: string;
  is_blind: boolean;
  room_code: string | null;
  has_bot_player: boolean;
  step_count: number;
  travelled_m: number;
  other_player_count: number;
  correction_count: number;
  snap_count: number;
  late_input_tick_count: number;
  mismatch_count: number;
  mismatch_fix: string | null;
  error_count: number;
  first_error_message: string | null;
  console_error_count: number;
  frame_count: number;
  average_frame_duration_ms: number;
  worst_frame_duration_ms: number;
  /** With conditionsOf: what its room told the page around the game, as it came. */
  room_words?: Record<string, unknown>[];
  /** With conditionsOf: how late its page got to what was due, in the middle; null when it couldn't be asked. */
  page_late_duration_ms?: number | null;
}
/** A connection as the bench's API takes it. */
export interface ConnectionConditions {
  added_ping_duration_ms: number;
  jitter_duration_ms: number;
  packet_loss_pct: number;
}
export interface BotMatchProblem {
  code: string;
  message: string;
  field: null;
  fix: string;
}
export interface BotMatch {
  is_ok: boolean;
  bot_player_count: number;
  match_duration_sec: number;
  has_rooms: boolean;
  room_code: string | null;
  bot_players: BotPlayer[];
  /** With conditionsOf: the game server's call that took the most of its processor. */
  slowest_call?: { handler_name: string; cpu_duration_ms: number } | null;
  /** With conditionsOf: how busy the computer's processor was, and the share of the match it had no room left. */
  processor_busy_pct?: number | null;
  processor_full_pct?: number | null;
  problems: BotMatchProblem[];
}
/** For play-long: a script in every frame before the game, and what reads the first player's game while the match runs. */
export interface LongPlayHooks {
  newDocumentSourceOf(gameSiteUrl: string): string;
  watch(match: { askPage(expression: string): Promise<unknown[]>; sendToGame(method: string, parameters?: Record<string, unknown>, timeoutMs?: number): Promise<Record<string, unknown> | null>; endsAtMs: number }): Promise<void>;
}
export function runBotMatch(given: { benchUrl: string; botPlayerCount: number; matchDurationSec: number; chromePath: string; shownPlayerCount?: number; conditionsOf?: ((botPlayerIndex: number) => ConnectionConditions) | null; longPlay?: LongPlayHooks | null; say: (line: string) => void }): Promise<BotMatch>;
export function gameServerStartError(benchUrl: string): Promise<string | null>;
export function problemsOf(botPlayers: BotPlayer[], options?: { hasRooms?: boolean }): BotMatchProblem[];
export function botMatchLines(match: BotMatch): string[];
