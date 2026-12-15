// The circuit, as numbers: a closed line through the middle of the road, how wide the road is, and where on it any
// point is. No picture reaches here: the karts (kart.js) and the rivals (rivals.js) ask it where they are, and the look
// (look/track.js) draws the road along the same line.
//
// Coordinates, in metres: y up, the start line across the main straight at z 0, the karts setting off toward -z.

/** The line's shape: points it runs through, round the loop, smoothed into one flowing road. */
const SHAPE_POINTS = [
  [-2, 74], [0, -50], [6, -95], [35, -128], [80, -136], [118, -112], [122, -72], [96, -44], [78, -14], [92, 18],
  [134, 30], [168, 58], [166, 104], [130, 126], [92, 112], [62, 92], [30, 110], [14, 140], [-8, 152], [-30, 140],
  [-32, 114], [-16, 96],
];
/** Points per stretch between two shape points, and how many times the line is smoothed after. */
const POINT_COUNT_PER_STRETCH = 40;
const SMOOTHING_PASS_COUNT = 200;

export const TRACK = {
  /** The road's width, kerb to kerb, metres; the kerbs and a strip of grass run past it to the barrier. */
  widthM: 15,
  kerbWidthM: 1.4,
  /** From the road's middle to the barrier, metres. */
  barrierFromMiddleM: 12,
  lapCount: 3,
};

/** The line: { points: [{ x, z, distanceM, tangentX, tangentZ }], lengthM }, built once. */
export const LINE = buildLine();
/** The box the line fits in, metres: { minimumX, maximumX, minimumZ, maximumZ }. */
export const LINE_BOUNDS = boundsOf(LINE.points);

function buildLine() {
  let points = [];
  const shapePointCount = SHAPE_POINTS.length;
  for (let index = 0; index < shapePointCount; index += 1) {
    const [p0, p1, p2, p3] = [-1, 0, 1, 2].map((offsetNumber) => SHAPE_POINTS[(index + offsetNumber + shapePointCount) % shapePointCount]);
    for (let pointIndex = 0; pointIndex < POINT_COUNT_PER_STRETCH; pointIndex += 1) {
      const shareNumber = pointIndex / POINT_COUNT_PER_STRETCH;
      const along = (axis) => 0.5 * (2 * p1[axis] + (-p0[axis] + p2[axis]) * shareNumber + (2 * p0[axis] - 5 * p1[axis] + 4 * p2[axis] - p3[axis]) * shareNumber * shareNumber + (-p0[axis] + 3 * p1[axis] - 3 * p2[axis] + p3[axis]) * shareNumber * shareNumber * shareNumber);
      points.push([along(0), along(1)]);
    }
  }
  for (let passIndex = 0; passIndex < SMOOTHING_PASS_COUNT; passIndex += 1) {
    points = points.map((point, index) => {
      const before = points[(index - 1 + points.length) % points.length];
      const after = points[(index + 1) % points.length];
      return [(before[0] + 2 * point[0] + after[0]) / 4, (before[1] + 2 * point[1] + after[1]) / 4];
    });
  }
  // The start line at z 0 on the main straight: the line begins there, heading toward -z.
  let startIndex = 0;
  let bestM = Infinity;
  points.forEach(([x, z], index) => {
    const nextZ = points[(index + 1) % points.length][1];
    if (nextZ < z && Math.abs(z) + Math.abs(x) * 0.1 < bestM && x < 30) {
      bestM = Math.abs(z) + Math.abs(x) * 0.1;
      startIndex = index;
    }
  });
  points = [...points.slice(startIndex), ...points.slice(0, startIndex)];
  const shiftZ = points[0][1];
  points = points.map(([x, z]) => [x, z - shiftZ]);
  let distanceM = 0;
  const line = points.map(([x, z], index) => {
    const [nextX, nextZ] = points[(index + 1) % points.length];
    const [beforeX, beforeZ] = points[(index - 1 + points.length) % points.length];
    const tangentLengthM = Math.hypot(nextX - beforeX, nextZ - beforeZ) || 1;
    const point = { x, z, distanceM, tangentX: (nextX - beforeX) / tangentLengthM, tangentZ: (nextZ - beforeZ) / tangentLengthM };
    distanceM += Math.hypot(nextX - x, nextZ - z);
    return point;
  });
  return { points: line, lengthM: distanceM };
}

function boundsOf(points) {
  let minimumX = Infinity;
  let maximumX = -Infinity;
  let minimumZ = Infinity;
  let maximumZ = -Infinity;
  for (const point of points) {
    minimumX = Math.min(minimumX, point.x);
    maximumX = Math.max(maximumX, point.x);
    minimumZ = Math.min(minimumZ, point.z);
    maximumZ = Math.max(maximumZ, point.z);
  }
  return { minimumX, maximumX, minimumZ, maximumZ };
}

/** The point on the line this far round from the start, metres (any number: it wraps), between its samples. */
export function pointAt(distanceM) {
  const { points, lengthM } = LINE;
  const wrappedM = ((distanceM % lengthM) + lengthM) % lengthM;
  let lowIndex = 0;
  let highIndex = points.length - 1;
  while (lowIndex < highIndex) {
    const middleIndex = (lowIndex + highIndex + 1) >> 1;
    if (points[middleIndex].distanceM <= wrappedM) lowIndex = middleIndex;
    else highIndex = middleIndex - 1;
  }
  const from = points[lowIndex];
  const to = points[(lowIndex + 1) % points.length];
  const stretchM = (to.distanceM || lengthM) - from.distanceM;
  const shareNumber = stretchM > 0 ? (wrappedM - from.distanceM) / stretchM : 0;
  const tangentX = from.tangentX + (to.tangentX - from.tangentX) * shareNumber;
  const tangentZ = from.tangentZ + (to.tangentZ - from.tangentZ) * shareNumber;
  const tangentLengthM = Math.hypot(tangentX, tangentZ) || 1;
  return { x: from.x + (to.x - from.x) * shareNumber, z: from.z + (to.z - from.z) * shareNumber, distanceM: wrappedM, tangentX: tangentX / tangentLengthM, tangentZ: tangentZ / tangentLengthM };
}

/**
 * Where a place is on the circuit: { index, distanceM, acrossM, tangentX, tangentZ }, how far round from the start and
 * how far right of the line's middle (looking the way the race goes). hintIndex, the answer's index last time, keeps the
 * search near where it was, so a kart beside a stretch of road that loops back near it is never thrown across.
 */
export function placeOn(x, z, hintIndex = null) {
  const { points } = LINE;
  const pointCount = points.length;
  let bestIndex = 0;
  let bestSquaredNumber = Infinity;
  const look = (index) => {
    const point = points[(index + pointCount) % pointCount];
    const squaredNumber = (point.x - x) ** 2 + (point.z - z) ** 2;
    if (squaredNumber < bestSquaredNumber) {
      bestSquaredNumber = squaredNumber;
      bestIndex = (index + pointCount) % pointCount;
    }
  };
  if (hintIndex === null) for (let index = 0; index < pointCount; index += 1) look(index);
  else for (let offsetNumber = -40; offsetNumber <= 40; offsetNumber += 1) look(hintIndex + offsetNumber);
  const point = points[bestIndex];
  const alongM = (x - point.x) * point.tangentX + (z - point.z) * point.tangentZ;
  // Right of the way the race goes (rightOf).
  const acrossM = (x - point.x) * -point.tangentZ + (z - point.z) * point.tangentX;
  return { index: bestIndex, distanceM: point.distanceM + alongM, acrossM, tangentX: point.tangentX, tangentZ: point.tangentZ };
}

/** The right of the line at a point, looking the way the race goes: { x, z }. */
export function rightOf(point) {
  return { x: -point.tangentZ, z: point.tangentX };
}
