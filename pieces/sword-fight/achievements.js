// What a player can achieve here, awarded from the game's page: the ladder is fought alone, so no server sees it. A duel won
// is the game server's to award (zaisma-server/index.js). Your game on Zaisma needs an achievement by each name for it to
// show (README.md, Achievements); one it doesn't have, or a guest playing, changes nothing.

function award(achievementName) {
  window.Zaisma?.achievements?.award(achievementName).catch(() => {});
}

/** Hears the ladder's fights and awards what they earn. Duels and split screen aren't heard. */
export function createLadderAchievements() {
  let wasHit = false;
  /** Whether every rival since the first was beaten at the first try. */
  let isUnbeaten = false;
  return {
    /** A fight against the rival at this place on the ladder starts. */
    started(rivalIndex) {
      wasHit = false;
      if (rivalIndex === 0) isUnbeaten = true;
    },
    /** One event of the fight, as the rules tell it. */
    heard(event, myIndex) {
      if (event.eventKind === "hit" && event.fighterIndex === myIndex) wasHit = true;
      if (event.eventKind !== "clash" || event.parriedFighterIndex !== 1 - myIndex) return;
      if (event.isPerfect) award("perfect_parry");
      if (event.isGuardBroken) award("guard_broken");
    },
    /** The fight is over. */
    ended({ isWon, rivalIndex, rivalCount }) {
      if (!isWon) {
        isUnbeaten = false;
        if (rivalIndex === 0) award("first_lesson");
        return;
      }
      award("first_rival");
      if (!wasHit) award("untouched");
      if (rivalIndex !== rivalCount - 1) return;
      award("ladder_climbed");
      if (isUnbeaten) award("ladder_unbeaten");
    },
  };
}
