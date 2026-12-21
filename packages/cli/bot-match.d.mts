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
  problems: BotMatchProblem[];
}
export function runBotMatch(given: { benchUrl: string; botPlayerCount: number; matchDurationSec: number; chromePath: string; shownPlayerCount?: number; say: (line: string) => void }): Promise<BotMatch>;
export function problemsOf(botPlayers: BotPlayer[], options?: { hasRooms?: boolean }): BotMatchProblem[];
export function botMatchLines(match: BotMatch): string[];
