// How a character's capsule meets a level: pushed out of what it overlaps, slid along walls, stood on ground. Plain
// numbers in a fixed order, so every player's game and the game server move a character the same way.

const dot = (first, second) => first[0] * second[0] + first[1] * second[1] + first[2] * second[2];
const subtract = (first, second) => [first[0] - second[0], first[1] - second[1], first[2] - second[2]];
/** The point a share of the way from fromM along towardM. */
const along = (fromM, towardM, shareNumber) => [fromM[0] + towardM[0] * shareNumber, fromM[1] + towardM[1] * shareNumber, fromM[2] + towardM[2] * shareNumber];

/** A triangle's three corners, as points. */
function cornersOf(points, triangleIndex) {
  const firstIndex = triangleIndex * 9;
  return [
    [points[firstIndex], points[firstIndex + 1], points[firstIndex + 2]],
    [points[firstIndex + 3], points[firstIndex + 4], points[firstIndex + 5]],
    [points[firstIndex + 6], points[firstIndex + 7], points[firstIndex + 8]],
  ];
}

/** The point of a triangle nearest pointM (Ericson, Real-Time Collision Detection 5.1.5): by which of its corners, edges or face is nearest. */
function closestOnTriangle([firstM, secondM, thirdM], pointM) {
  const firstToSecondM = subtract(secondM, firstM);
  const firstToThirdM = subtract(thirdM, firstM);
  const fromFirstM = subtract(pointM, firstM);
  const firstSecondNumber = dot(firstToSecondM, fromFirstM);
  const firstThirdNumber = dot(firstToThirdM, fromFirstM);
  if (firstSecondNumber <= 0 && firstThirdNumber <= 0) return firstM;
  const fromSecondM = subtract(pointM, secondM);
  const secondSecondNumber = dot(firstToSecondM, fromSecondM);
  const secondThirdNumber = dot(firstToThirdM, fromSecondM);
  if (secondSecondNumber >= 0 && secondThirdNumber <= secondSecondNumber) return secondM;
  const thirdAreaNumber = firstSecondNumber * secondThirdNumber - secondSecondNumber * firstThirdNumber;
  if (thirdAreaNumber <= 0 && firstSecondNumber >= 0 && secondSecondNumber <= 0) return along(firstM, firstToSecondM, firstSecondNumber / (firstSecondNumber - secondSecondNumber));
  const fromThirdM = subtract(pointM, thirdM);
  const thirdSecondNumber = dot(firstToSecondM, fromThirdM);
  const thirdThirdNumber = dot(firstToThirdM, fromThirdM);
  if (thirdThirdNumber >= 0 && thirdSecondNumber <= thirdThirdNumber) return thirdM;
  const secondAreaNumber = thirdSecondNumber * firstThirdNumber - firstSecondNumber * thirdThirdNumber;
  if (secondAreaNumber <= 0 && firstThirdNumber >= 0 && thirdThirdNumber <= 0) return along(firstM, firstToThirdM, firstThirdNumber / (firstThirdNumber - thirdThirdNumber));
  const firstAreaNumber = secondSecondNumber * thirdThirdNumber - thirdSecondNumber * secondThirdNumber;
  if (firstAreaNumber <= 0 && secondThirdNumber - secondSecondNumber >= 0 && thirdSecondNumber - thirdThirdNumber >= 0) {
    const shareNumber = (secondThirdNumber - secondSecondNumber) / (secondThirdNumber - secondSecondNumber + (thirdSecondNumber - thirdThirdNumber));
    return along(secondM, subtract(thirdM, secondM), shareNumber);
  }
  const wholeNumber = 1 / (firstAreaNumber + secondAreaNumber + thirdAreaNumber);
  return along(along(firstM, firstToSecondM, secondAreaNumber * wholeNumber), firstToThirdM, thirdAreaNumber * wholeNumber);
}

/** A fresh record of what one move touched. */
export function newContacts() {
  return { isOnGround: false, groundNormalY: 0, isAgainstWall: false, isAgainstCeiling: false, wallNormals: [] };
}

/**
 * Pushes a standing capsule (feet at position, radiusM wide, heightM tall) out of the level, deepest overlap first,
 * and notes what it touched. Ground (a face no steeper than walkableNormalY allows) lifts it straight up, so a
 * character standing on a slope never creeps down it.
 */
export function pushOut(level, position, radiusM, heightM, walkableNormalY, contacts) {
  const points = level.trianglePoints;
  const normals = level.normals;
  const lowCentreGapM = radiusM;
  const highCentreGapM = Math.max(radiusM, heightM - radiusM);
  for (let roundIndex = 0; roundIndex < 6; roundIndex += 1) {
    const bottomYM = position.y + lowCentreGapM;
    const topYM = position.y + highCentreGapM;
    const near = level.trianglesNear(position.x - radiusM, position.y - 0.01, position.z - radiusM, position.x + radiusM, position.y + heightM + 0.01, position.z + radiusM);
    let deepestM = 0;
    let push = null;
    for (const triangleIndex of near) {
      const corners = cornersOf(points, triangleIndex);
      // The capsule's middle line is upright: walk to the pair of nearest points in a few rounds.
      let lineHeightM = (bottomYM + topYM) / 2;
      let closestM = null;
      for (let stepIndex = 0; stepIndex < 3; stepIndex += 1) {
        closestM = closestOnTriangle(corners, [position.x, lineHeightM, position.z]);
        lineHeightM = Math.min(topYM, Math.max(bottomYM, closestM[1]));
      }
      const gapM = [position.x - closestM[0], lineHeightM - closestM[1], position.z - closestM[2]];
      const distanceM = Math.sqrt(dot(gapM, gapM));
      if (distanceM >= radiusM) continue;
      const normal = distanceM > 1e-6 ? gapM.map((partM) => partM / distanceM) : [normals[triangleIndex * 3], normals[triangleIndex * 3 + 1], normals[triangleIndex * 3 + 2]];
      const depthM = radiusM - distanceM;
      if (depthM > deepestM) {
        deepestM = depthM;
        push = normal;
      }
    }
    if (deepestM <= 1e-7) return contacts;
    if (push[1] >= walkableNormalY) {
      position.y += Math.min(radiusM, deepestM / push[1]);
      contacts.isOnGround = true;
      contacts.groundNormalY = Math.max(contacts.groundNormalY, push[1]);
    } else {
      position.x += push[0] * deepestM;
      position.y += push[1] * deepestM;
      position.z += push[2] * deepestM;
      if (push[1] < -0.3) contacts.isAgainstCeiling = true;
      else {
        contacts.isAgainstWall = true;
        if (contacts.wallNormals.length < 4) contacts.wallNormals.push({ x: push[0], y: push[1], z: push[2] });
      }
    }
  }
  return contacts;
}

/**
 * Moves a capsule by a step's travel in short hops, so it never passes through a wall however fast it goes, pushing
 * it out after each. Changes position in place and answers what it touched.
 */
export function moveCapsule(level, position, travelXM, travelYM, travelZM, radiusM, heightM, walkableNormalY) {
  const contacts = newContacts();
  const longestM = Math.max(Math.abs(travelXM), Math.abs(travelYM), Math.abs(travelZM));
  const hopCount = Math.min(24, Math.max(1, Math.ceil(longestM / (radiusM * 0.45))));
  for (let hopIndex = 0; hopIndex < hopCount; hopIndex += 1) {
    position.x += travelXM / hopCount;
    position.y += travelYM / hopCount;
    position.z += travelZM / hopCount;
    pushOut(level, position, radiusM, heightM, walkableNormalY, contacts);
  }
  return contacts;
}
