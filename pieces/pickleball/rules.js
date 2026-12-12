// Scoring a game of singles pickleball: only the server scores; a rally the server loses passes the serve across
// (a side out). The server serves from the right court when their own score is even, and from the left when odd. First
// to 11, winning by 2. The rally (rally.js) plays the points; this only counts them.

export const POINTS_TO_WIN = 11;
export const LEAD_TO_WIN = 2;

/**
 * The game after these rallies, given who served first: rallyWinners is each rally's winning side (0 or 1), in order.
 * Answers { scores, serverSide, courtSide, call, winnerSide, isGamePoint } where scores is [near, far], courtSide is
 * the court the next serve comes from ("right" or "left"), call is the score as it's called (server's first), and
 * winnerSide is null until someone has won.
 */
export function scoreGame(rallyWinners, firstServerSide = 0) {
  const scores = [0, 0];
  let serverSide = firstServerSide;
  let winnerSide = null;
  for (const winner of rallyWinners) {
    if (winnerSide !== null) break;
    if (winner === serverSide) {
      scores[serverSide] += 1;
      const other = 1 - serverSide;
      if (scores[serverSide] >= POINTS_TO_WIN && scores[serverSide] - scores[other] >= LEAD_TO_WIN) winnerSide = serverSide;
    } else serverSide = winner;
  }
  const other = 1 - serverSide;
  const isGamePoint = winnerSide === null && scores[serverSide] + 1 >= POINTS_TO_WIN && scores[serverSide] + 1 - scores[other] >= LEAD_TO_WIN;
  return {
    scores,
    serverSide,
    courtSide: scores[serverSide] % 2 === 0 ? "right" : "left",
    call: `${scores[serverSide]}–${scores[other]}`,
    winnerSide,
    isGamePoint,
  };
}
