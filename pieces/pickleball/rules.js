// Scoring a game of singles pickleball: only the server scores; a rally the server loses passes the serve across
// (a side out). The server serves from the right court when their own score is even, and from the left when odd. First
// to 11, winning by 2. The rally (rally.js) plays the points; this only counts them.

export const POINTS_TO_WIN_COUNT = 11;
export const LEAD_TO_WIN_COUNT = 2;

/**
 * The game after these rallies, given who served first: rallyWinners is each rally's winning side (0 or 1), in order.
 * Answers { scores, serverSide, courtSide, call, winnerSide, isGamePoint } where scores is [near, far], courtSide is
 * the court the next serve comes from ("right" or "left"), call is the score as it's called (server's first), and
 * winnerSide is null until someone has won.
 */
export function scoreGame(rallyWinners, firstServerSideIndex = 0) {
  const scores = [0, 0];
  let serverSideIndex = firstServerSideIndex;
  let winnerSide = null;
  for (const winner of rallyWinners) {
    if (winnerSide !== null) break;
    if (winner === serverSideIndex) {
      scores[serverSideIndex] += 1;
      const otherSideIndex = 1 - serverSideIndex;
      if (scores[serverSideIndex] >= POINTS_TO_WIN_COUNT && scores[serverSideIndex] - scores[otherSideIndex] >= LEAD_TO_WIN_COUNT) winnerSide = serverSideIndex;
    } else serverSideIndex = winner;
  }
  const otherSideIndex = 1 - serverSideIndex;
  const isGamePoint = winnerSide === null && scores[serverSideIndex] + 1 >= POINTS_TO_WIN_COUNT && scores[serverSideIndex] + 1 - scores[otherSideIndex] >= LEAD_TO_WIN_COUNT;
  return {
    scores,
    serverSide: serverSideIndex,
    courtSide: scores[serverSideIndex] % 2 === 0 ? "right" : "left",
    call: `${scores[serverSideIndex]}–${scores[otherSideIndex]}`,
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
export function scoreDoublesGame(rallyWinners, firstServerSideIndex = 0) {
  const scores = [0, 0];
  const courts = [["right", "left"], ["right", "left"]];
  const onRight = (side) => (courts[side][0] === "right" ? 0 : 1);
  let serverSideIndex = firstServerSideIndex;
  let serverNumber = 2;
  let serverMemberIndex = onRight(serverSideIndex);
  let winnerSide = null;
  for (const winner of rallyWinners) {
    if (winnerSide !== null) break;
    if (winner === serverSideIndex) {
      scores[serverSideIndex] += 1;
      courts[serverSideIndex].reverse();
      if (scores[serverSideIndex] >= POINTS_TO_WIN_COUNT && scores[serverSideIndex] - scores[1 - serverSideIndex] >= LEAD_TO_WIN_COUNT) winnerSide = serverSideIndex;
    } else if (serverNumber === 1) {
      serverNumber = 2;
      serverMemberIndex = 1 - serverMemberIndex;
    } else {
      serverSideIndex = winner;
      serverNumber = 1;
      serverMemberIndex = onRight(serverSideIndex);
    }
  }
  const otherSideIndex = 1 - serverSideIndex;
  const isGamePoint = winnerSide === null && scores[serverSideIndex] + 1 >= POINTS_TO_WIN_COUNT && scores[serverSideIndex] + 1 - scores[otherSideIndex] >= LEAD_TO_WIN_COUNT;
  return {
    scores,
    serverSide: serverSideIndex,
    serverMemberIndex,
    serverNumber,
    courtSide: courts[serverSideIndex][serverMemberIndex],
    courts: courts.map((pair) => [...pair]),
    call: `${scores[serverSideIndex]}–${scores[otherSideIndex]}–${serverNumber}`,
    winnerSide,
    isGamePoint,
  };
}
