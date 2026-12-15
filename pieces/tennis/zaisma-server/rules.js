// The rules of a tennis match, and nothing else: who won each point, the score as it's called, who serves and from
// which side. No court, ball or player reaches here, only which side won each point, so the same rules keep the score
// whatever draws the court, and a game made from this template can change them (a longer set, no-ad scoring) in this
// one file.
//
// A match is one short set: first to GAMES_TO_WIN_COUNT games, two clear, with a tiebreak at GAMES_TO_WIN_COUNT all.

/** Games to win the set, and the tiebreak's points to win it; both need two clear. */
export const GAMES_TO_WIN_COUNT = 4;
export const TIEBREAK_POINTS_TO_WIN_COUNT = 7;
/** Side 0 is the near side (the first player), side 1 the far side. */
export const SIDE_COUNT = 2;

const POINT_CALLS = ["0", "15", "30", "40"];

/**
 * The match after points, a list of the side (0 or 1) that won each point, in order. The first server is side 0.
 * Answers { games: [near, far], points: [near, far], isTiebreak, serverSide, courtSide, call, winnerSide, isGamePoint }
 * where courtSide is "deuce" (serve from the right) or "ad", call is the score as an umpire would say it, and
 * winnerSide is null until the match is over.
 */
export function scoreMatch(points) {
  const games = [0, 0];
  let gamePoints = [0, 0];
  let isTiebreak = false;
  let tiebreakFirstServerSideIndex = 0;
  let serverSideIndex = 0;
  let winnerSide = null;
  for (const side of points) {
    if (winnerSide !== null) break;
    gamePoints[side] += 1;
    const [myPointCount, theirPointCount] = [gamePoints[side], gamePoints[1 - side]];
    const targetPointCount = isTiebreak ? TIEBREAK_POINTS_TO_WIN_COUNT : 4;
    if (myPointCount >= targetPointCount && myPointCount - theirPointCount >= 2) {
      games[side] += 1;
      gamePoints = [0, 0];
      if (isTiebreak) {
        winnerSide = side;
        break;
      }
      serverSideIndex = 1 - serverSideIndex;
      if (games[side] >= GAMES_TO_WIN_COUNT && games[side] - games[1 - side] >= 2) winnerSide = side;
      else if (games[0] === GAMES_TO_WIN_COUNT && games[1] === GAMES_TO_WIN_COUNT) {
        isTiebreak = true;
        tiebreakFirstServerSideIndex = serverSideIndex;
      }
    }
  }
  const playedCount = gamePoints[0] + gamePoints[1];
  // In a tiebreak the first server serves one point, then each serves two.
  if (isTiebreak) serverSideIndex = Math.floor((playedCount + 1) / 2) % 2 === 0 ? tiebreakFirstServerSideIndex : 1 - tiebreakFirstServerSideIndex;
  return {
    games,
    points: gamePoints,
    isTiebreak,
    serverSide: serverSideIndex,
    courtSide: playedCount % 2 === 0 ? "deuce" : "ad",
    call: winnerSide === null ? callOf(gamePoints, serverSideIndex, isTiebreak) : "Game, set and match",
    winnerSide,
    isGamePoint: winnerSide === null && isGamePointOf(gamePoints, isTiebreak),
  };
}

/** The score as it's called, the server's first: "15–30", "Deuce", "Advantage", "40–Love". */
function callOf(gamePoints, serverSide, isTiebreak) {
  const [serving, receiving] = [gamePoints[serverSide], gamePoints[1 - serverSide]];
  if (isTiebreak) return `${serving}–${receiving}`;
  if (serving >= 3 && receiving >= 3) {
    if (serving === receiving) return "Deuce";
    return "Advantage";
  }
  const name = (pointCount) => (pointCount === 0 ? "Love" : POINT_CALLS[pointCount]);
  if (serving === receiving) return `${name(serving)} all`;
  return `${name(serving)}–${name(receiving)}`;
}

/** Whether one more point for either side wins the game (or the tiebreak). */
function isGamePointOf(gamePoints, isTiebreak) {
  const targetPointCount = isTiebreak ? TIEBREAK_POINTS_TO_WIN_COUNT : 4;
  return [0, 1].some((sideIndex) => gamePoints[sideIndex] + 1 >= targetPointCount && gamePoints[sideIndex] + 1 - gamePoints[1 - sideIndex] >= 2);
}

/** Which side has the advantage in a deuce game, or null. */
export function advantageSide(match) {
  if (match.isTiebreak) return null;
  const [near, far] = match.points;
  if (near >= 3 && far >= 3 && near !== far) return near > far ? 0 : 1;
  return null;
}
