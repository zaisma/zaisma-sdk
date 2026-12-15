// The rules of ten-pin bowling, and nothing else: whose turn it is, how many pins a throw may knock, and the score.
// No lane, pins or player ever reach here, only how many pins each throw knocked down, so the same rules keep the
// score whatever draws the lane, and a game made from this template can change them (fewer frames, a no-tap game)
// in this one file.

/** Ten frames, ten pins; the last frame gives a strike or a spare its bonus throws in the frame itself. */
export const FRAME_COUNT = 10;
export const PIN_COUNT = 10;

/** A bowler's throws so far: pins knocked by each, in order. Answers each frame's marks and running total. */
export function scoreFrames(throws) {
  const frames = [];
  let throwIndex = 0;
  let runningTotalNumber = 0;
  for (let frameIndex = 0; frameIndex < FRAME_COUNT; frameIndex += 1) {
    const isLast = frameIndex === FRAME_COUNT - 1;
    const first = throws[throwIndex];
    if (first === undefined) {
      frames.push({ marks: [], total: null });
      continue;
    }
    if (!isLast && first === PIN_COUNT) {
      const bonus = [throws[throwIndex + 1], throws[throwIndex + 2]];
      const isScored = bonus.every((pins) => pins !== undefined);
      if (isScored) runningTotalNumber += PIN_COUNT + bonus[0] + bonus[1];
      frames.push({ marks: ["X"], total: isScored ? runningTotalNumber : null });
      throwIndex += 1;
      continue;
    }
    const second = throws[throwIndex + 1];
    if (!isLast) {
      const isSpare = second !== undefined && first + second === PIN_COUNT;
      const marks = [markOf(first), second === undefined ? null : isSpare ? "/" : markOf(second)].filter((mark) => mark !== null);
      let isScored = second !== undefined;
      if (isSpare) {
        const bonus = throws[throwIndex + 2];
        isScored = bonus !== undefined;
        if (isScored) runningTotalNumber += PIN_COUNT + bonus;
      } else if (isScored) runningTotalNumber += first + second;
      frames.push({ marks, total: isScored ? runningTotalNumber : null });
      throwIndex += 2;
      continue;
    }
    // The tenth: up to three throws; pins are set again after a strike or a spare.
    const last = throws.slice(throwIndex, throwIndex + 3);
    const marks = [];
    let standingPinCount = PIN_COUNT;
    for (const pins of last) {
      const isFresh = standingPinCount === PIN_COUNT;
      marks.push(isFresh && pins === PIN_COUNT ? "X" : !isFresh && pins === standingPinCount ? "/" : markOf(pins));
      standingPinCount -= pins;
      if (standingPinCount === 0) standingPinCount = PIN_COUNT;
    }
    const isScored = isTenthDone(last);
    if (isScored) runningTotalNumber += last.reduce((sum, pins) => sum + pins, 0);
    frames.push({ marks, total: isScored ? runningTotalNumber : null });
    throwIndex += last.length;
  }
  return { frames, total: runningTotalNumber, isDone: frames[FRAME_COUNT - 1].total !== null };
}

function markOf(pins) {
  return pins === 0 ? "–" : String(pins);
}

function isTenthDone(last) {
  if (last.length < 2) return false;
  const isMarked = last[0] === PIN_COUNT || last[0] + last[1] === PIN_COUNT;
  return last.length === (isMarked ? 3 : 2);
}

/**
 * Where a bowler stands: which frame (from 0), which throw of it (from 0), and how many pins stand for this throw.
 * null once their ten frames are done.
 */
export function nextThrow(throws) {
  let throwIndex = 0;
  for (let frameIndex = 0; frameIndex < FRAME_COUNT; frameIndex += 1) {
    const isLast = frameIndex === FRAME_COUNT - 1;
    if (!isLast) {
      const first = throws[throwIndex];
      if (first === undefined) return { frameIndex, throwInFrameIndex: 0, standingPinCount: PIN_COUNT };
      if (first === PIN_COUNT) {
        throwIndex += 1;
        continue;
      }
      if (throws[throwIndex + 1] === undefined) return { frameIndex, throwInFrameIndex: 1, standingPinCount: PIN_COUNT - first };
      throwIndex += 2;
      continue;
    }
    const last = throws.slice(throwIndex);
    if (isTenthDone(last)) return null;
    let standingPinCount = PIN_COUNT;
    for (const pins of last) {
      standingPinCount -= pins;
      if (standingPinCount === 0) standingPinCount = PIN_COUNT;
    }
    return { frameIndex, throwInFrameIndex: last.length, standingPinCount: standingPinCount };
  }
  return null;
}

/** What a throw was worth saying out loud: "strike", "spare", "gutter", "split" is the lane's to say. */
export function callOf({ knockedCount, standingBeforeCount }) {
  if (standingBeforeCount === PIN_COUNT && knockedCount === PIN_COUNT) return "strike";
  if (standingBeforeCount < PIN_COUNT && knockedCount === standingBeforeCount) return "spare";
  return null;
}
