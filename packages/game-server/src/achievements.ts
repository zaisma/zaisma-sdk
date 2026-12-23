/**
 * Achievements: what can be achieved in a game, kept on the player's Zaisma profile. A game declares its own (the
 * developer API's set_achievement) and its game server awards one when a player earns it:
 * room.awardAchievement(playerId, achievementName), or server.awardAchievement outside a room. Zaisma shows its card over
 * the player's game by itself.
 */

/** One of this game's achievements, as an award answers it. */
export interface Achievement {
  /** The achievement's ID: "achievement_…". */
  id: string;
  /** Its name in this game, like "dragon_slayer". */
  achievementName: string;
  /** What players see it called. */
  title: string;
  /** What a player did to earn it. */
  description: string;
  /** What share of the game's players have it, from 0 to 100; null until 20 accounts have played. */
  earnedPct: number | null;
  /** Whether at most 10% of the game's players have it. */
  isRare: boolean;
}

/** What an award answers: the achievement, and whether the player had it already (then nothing new was made, and no card shows). */
export interface AchievementAwardResult {
  achievement: Achievement;
  isAlreadyEarned: boolean;
}

/**
 * Why an award didn't happen. account_needed: the player is a guest, who keeps nothing: ask them to sign in
 * (the game's page calls Zaisma.player.signIn()), then award again. no_achievement: the game has no achievement by that
 * name (a game awards only its own). bad_player_id: not a player ID. slow_down: too many awards to one player in a
 * minute. unavailable: awards can't be made here or just now; try again later.
 */
export type AchievementErrorCode = "account_needed" | "no_achievement" | "bad_player_id" | "slow_down" | "unavailable";

export const ACHIEVEMENT_ERROR_CODES: readonly AchievementErrorCode[] = ["account_needed", "no_achievement", "bad_player_id", "slow_down", "unavailable"];

/** An award that didn't happen, with its code and what to do. Check error.name and error.code, not instanceof: in Zaisma rooms it isn't your copy's class. */
export class AchievementError extends Error {
  readonly code: AchievementErrorCode;
  readonly fix: string;
  constructor(code: AchievementErrorCode, message: string, fix: string) {
    super(`${message} ${fix} (${code})`);
    this.name = "AchievementError";
    this.code = code;
    this.fix = fix;
  }
}

/** room.awardAchievement and server.awardAchievement where the runtime can't reach Zaisma's record of who earned what. */
export const NO_ACHIEVEMENT_AWARDS = (): Promise<AchievementAwardResult> =>
  Promise.reject(new AchievementError("unavailable", "Achievements can't be awarded here.", "Run the game server in Zaisma rooms, or with the Node runner and an API key with purchase_access write for this game as zaismaKey (ZAISMA_KEY)."));

/** What Zaisma answers an award with, before it's a result or an AchievementError: the same from the rooms Worker and the developer API. */
export type AchievementAwardAnswer = AchievementAwardResult | { errorCode: AchievementErrorCode; message: string; fix: string };

/** An award's answer as room.awardAchievement gives it: the result, or the error thrown. */
export function achievementAwardOf(answer: AchievementAwardAnswer): AchievementAwardResult {
  if ("errorCode" in answer) throw new AchievementError(ACHIEVEMENT_ERROR_CODES.includes(answer.errorCode) ? answer.errorCode : "unavailable", answer.message, answer.fix);
  return { achievement: answer.achievement, isAlreadyEarned: answer.isAlreadyEarned };
}
