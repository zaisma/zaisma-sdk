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

/**
 * Scoring a game of doubles: only the serving team scores. Each team's first server serves from the right court; on a
 * point won the server and their partner swap courts and the same player serves again; on a point lost the partner
 * serves (server 2), and after server 2 the serve passes across (a side out) to the other team's player then on the
 * right. The game opens with the first team's second server, so one fault passes the serve. The score is called as
 * the serving team's, the receiving team's, then the server's number.
 *
 * Answers { scores, serverSide, serverMemberIndex, serverNumber, courtSide, courts, call, winnerSide, isGamePoint }
 * where courts[side][memberIndex] is the court ("right" or "left") each player stands in to start the next point, and
 * courtSide is the server's.
 */
export function scoreDoublesGame(rallyWinners, firstServerSide = 0) {
  const scores = [0, 0];
  const courts = [["right", "left"], ["right", "left"]];
  const onRight = (side) => (courts[side][0] === "right" ? 0 : 1);
  let serverSide = firstServerSide;
  let serverNumber = 2;
  let serverMemberIndex = onRight(serverSide);
  let winnerSide = null;
  for (const winner of rallyWinners) {
    if (winnerSide !== null) break;
    if (winner === serverSide) {
      scores[serverSide] += 1;
      courts[serverSide].reverse();
      if (scores[serverSide] >= POINTS_TO_WIN && scores[serverSide] - scores[1 - serverSide] >= LEAD_TO_WIN) winnerSide = serverSide;
    } else if (serverNumber === 1) {
      serverNumber = 2;
      serverMemberIndex = 1 - serverMemberIndex;
    } else {
      serverSide = winner;
      serverNumber = 1;
      serverMemberIndex = onRight(serverSide);
    }
  }
  const other = 1 - serverSide;
  const isGamePoint = winnerSide === null && scores[serverSide] + 1 >= POINTS_TO_WIN && scores[serverSide] + 1 - scores[other] >= LEAD_TO_WIN;
  return {
    scores,
    serverSide,
    serverMemberIndex,
    serverNumber,
    courtSide: courts[serverSide][serverMemberIndex],
    courts: courts.map((pair) => [...pair]),
    call: `${scores[serverSide]}–${scores[other]}–${serverNumber}`,
    winnerSide,
    isGamePoint,
  };
}
