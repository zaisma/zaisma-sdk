// The character standard's maths, with no engine: how a point is tied to the default body, how a body shape
// moves it, and how far it is from the skin. Everything here works on plain data (standard.json's), so a tool
// that makes parts, a checker and the body's own code all get the same answers. standard.js gives these calls
// already holding the body's data.

import { invertRotation, multiplyRotations, rotatePoint } from "../skeleton/index.js";

const subtract = (first, second) => [first[0] - second[0], first[1] - second[1], first[2] - second[2]];
const add = (first, second) => [first[0] + second[0], first[1] + second[1], first[2] + second[2]];
const scale = (vector, factor) => [vector[0] * factor, vector[1] * factor, vector[2] * factor];
const dot = (first, second) => first[0] * second[0] + first[1] * second[1] + first[2] * second[2];
const cross = (first, second) => [first[1] * second[2] - first[2] * second[1], first[2] * second[0] - first[0] * second[2], first[0] * second[1] - first[1] * second[0]];
const lengthOf = (vector) => Math.hypot(vector[0], vector[1], vector[2]);
const AXES = [0, 1, 2];
const totalOf = (numbers) => numbers.reduce((first, second) => first + second, 0);

// Where the last triangle measured was nearest: the spot (three numbers), the corners' shares of it (three) and how far.
const measured = new Float64Array(7);

/** Measures the spot on the line between two corners nearest a point, for nearestOnTriangle: kept when it's nearer than the last. */
function measureEdge(pointM, fromM, toM, fromIndex, toIndex) {
  const edgeX = toM[0] - fromM[0], edgeY = toM[1] - fromM[1], edgeZ = toM[2] - fromM[2];
  const edgeLengthM = Math.hypot(edgeX, edgeY, edgeZ);
  let fromShareNumber = 1, toShareNumber = 0;
  if (edgeLengthM) {
    const alongM = Math.min(edgeLengthM, Math.max(0, ((pointM[0] - fromM[0]) * edgeX + (pointM[1] - fromM[1]) * edgeY + (pointM[2] - fromM[2]) * edgeZ) / edgeLengthM));
    fromShareNumber = 1 - alongM / edgeLengthM;
    toShareNumber = alongM / edgeLengthM;
  }
  const x = fromM[0] * fromShareNumber + toM[0] * toShareNumber, y = fromM[1] * fromShareNumber + toM[1] * toShareNumber, z = fromM[2] * fromShareNumber + toM[2] * toShareNumber;
  const distanceM = Math.hypot(pointM[0] - x, pointM[1] - y, pointM[2] - z);
  if (!(distanceM < measured[6])) return;
  measured[0] = x;
  measured[1] = y;
  measured[2] = z;
  measured[3] = measured[4] = measured[5] = 0;
  measured[3 + fromIndex] = fromShareNumber;
  measured[3 + toIndex] = toShareNumber;
  measured[6] = distanceM;
}

/** Measures the spot on a triangle nearest a point into `measured`, making nothing: a body asks this millions of times as it's made. Answers how far it is. */
function measureTriangle(pointM, first, second, third) {
  // Straight down onto the triangle's own flat: the spot is inside when every corner's share of it is at least none.
  const secondEdgeX = second[0] - first[0], secondEdgeY = second[1] - first[1], secondEdgeZ = second[2] - first[2];
  const thirdEdgeX = third[0] - first[0], thirdEdgeY = third[1] - first[1], thirdEdgeZ = third[2] - first[2];
  const normalX = secondEdgeY * thirdEdgeZ - secondEdgeZ * thirdEdgeY, normalY = secondEdgeZ * thirdEdgeX - secondEdgeX * thirdEdgeZ, normalZ = secondEdgeX * thirdEdgeY - secondEdgeY * thirdEdgeX;
  const normalSquareNumber = normalX * normalX + normalY * normalY + normalZ * normalZ;
  if (normalSquareNumber > 0) {
    const firstX = first[0] - pointM[0], firstY = first[1] - pointM[1], firstZ = first[2] - pointM[2];
    const secondX = second[0] - pointM[0], secondY = second[1] - pointM[1], secondZ = second[2] - pointM[2];
    const thirdX = third[0] - pointM[0], thirdY = third[1] - pointM[1], thirdZ = third[2] - pointM[2];
    const firstShareNumber = (normalX * (secondY * thirdZ - secondZ * thirdY) + normalY * (secondZ * thirdX - secondX * thirdZ) + normalZ * (secondX * thirdY - secondY * thirdX)) / normalSquareNumber;
    const secondShareNumber = (normalX * (thirdY * firstZ - thirdZ * firstY) + normalY * (thirdZ * firstX - thirdX * firstZ) + normalZ * (thirdX * firstY - thirdY * firstX)) / normalSquareNumber;
    const thirdShareNumber = (normalX * (firstY * secondZ - firstZ * secondY) + normalY * (firstZ * secondX - firstX * secondZ) + normalZ * (firstX * secondY - firstY * secondX)) / normalSquareNumber;
    if (firstShareNumber >= 0 && secondShareNumber >= 0 && thirdShareNumber >= 0) {
      const x = first[0] * firstShareNumber + second[0] * secondShareNumber + third[0] * thirdShareNumber;
      const y = first[1] * firstShareNumber + second[1] * secondShareNumber + third[1] * thirdShareNumber;
      const z = first[2] * firstShareNumber + second[2] * secondShareNumber + third[2] * thirdShareNumber;
      measured[0] = x;
      measured[1] = y;
      measured[2] = z;
      measured[3] = firstShareNumber;
      measured[4] = secondShareNumber;
      measured[5] = thirdShareNumber;
      return (measured[6] = Math.hypot(pointM[0] - x, pointM[1] - y, pointM[2] - z));
    }
  }
  // Otherwise the nearest spot is on an edge: the nearest of the three edges' nearest.
  measured[6] = Infinity;
  measureEdge(pointM, first, second, 0, 1);
  measureEdge(pointM, second, third, 1, 2);
  measureEdge(pointM, third, first, 2, 0);
  return measured[6];
}

/**
 * The spot on a triangle nearest a point: { pointM, shares, distanceM }. shares are the three corners' shares
 * of that spot (they sum to 1).
 */
export function nearestOnTriangle(pointM, firstCorner, secondCorner, thirdCorner) {
  measureTriangle(pointM, firstCorner, secondCorner, thirdCorner);
  return { pointM: [measured[0], measured[1], measured[2]], shares: [measured[3], measured[4], measured[5]], distanceM: measured[6] };
}

/**
 * The standard's calls over one body's data (standard.json as an object) and its skeleton's bones
 * ([{ name, parentName, restPositionM }], parents first).
 */
export function makeStandard(standardData, bones) {
  const boneIndexOf = Object.fromEntries(bones.map((bone, boneIndex) => [bone.name, boneIndex]));
  // Each bone's step from its parent at rest, in its parent's own directions; and the pose the body was made in:
  // where each joint is there, and how each bone is turned.
  const restSteps = bones.map((bone) => (bone.parentName === null ? bone.restPositionM : subtract(bone.restPositionM, bones[boneIndexOf[bone.parentName]].restPositionM)));
  const bindJoints = bones.map((bone) => standardData.bind_pose.joints_m[bone.name]);
  const bindRotations = bones.map((bone) => standardData.bind_pose.rotations[bone.name] ?? [0, 0, 0, 1]);
  const bindRotationsBack = bindRotations.map(invertRotation);
  const stretched = (vector, stretch) => AXES.map((axisIndex) => vector[axisIndex] * stretch[axisIndex]);
  const shapeByName = Object.fromEntries(standardData.shapes.map((shape) => [shape.name, shape]));
  const shellByName = Object.fromEntries(standardData.shells.map((shell) => [shell.name, shell]));
  const landmarkByName = Object.fromEntries(standardData.landmarks.map((landmark) => [landmark.name, landmark]));
  const regionOfTriangle = [];
  for (const region of standardData.regions) for (let triangleIndex = region.first_triangle_index; triangleIndex < region.first_triangle_index + region.triangle_count; triangleIndex += 1) regionOfTriangle[triangleIndex] = region.name;
  const vertexWeights = standardData.vertices_m.map((point, vertexIndex) => ({ boneNames: standardData.vertex_bone_names[vertexIndex], weights: standardData.vertex_bone_weights[vertexIndex] }));

  const refuse = (code, message, field, fix) => {
    const error = new Error(message);
    Object.assign(error, { name: "PieceError", pieceName: standardData.piece_name, code, field, fix });
    throw error;
  };

  function checkedShares(shapeShares = {}) {
    for (const [shapeName, share] of Object.entries(shapeShares)) {
      if (!shapeByName[shapeName]) refuse("unknown_shape", `There's no body shape "${shapeName}".`, shapeName, `Use: ${standardData.shapes.map((shape) => shape.name).join(", ")}.`);
      if (typeof share !== "number" || !(share >= 0 && share <= 1)) refuse("bad_shape_share", `The share of "${shapeName}" is ${share}; a share runs from 0 (none of it) to 1 (all of it).`, shapeName, "Give a number from 0 to 1.");
    }
    return shapeShares;
  }

  /** How much each bone's part is stretched under a mix of shapes: a list in the bones' order of [x, y, z], 1 being as made. */
  function boneScales(shapeShares = {}) {
    checkedShares(shapeShares);
    return bones.map((bone) => {
      const stretch = [1, 1, 1];
      for (const [shapeName, share] of Object.entries(shapeShares)) {
        const shapeScale = shapeByName[shapeName].bone_scales[bone.name];
        if (shapeScale) for (const axisIndex of AXES) stretch[axisIndex] += share * (shapeScale[axisIndex] - 1);
      }
      return stretch;
    });
  }

  /** How far each bone steps from its place under a mix of shapes, in the body's own directions: the bones' order. */
  const boneSteps = (shapeShares) => bones.map((bone) => {
    const step = [0, 0, 0];
    for (const [shapeName, share] of Object.entries(shapeShares)) {
      const shapeStep = shapeByName[shapeName].bone_steps_m[bone.name];
      if (shapeStep) for (const axisIndex of AXES) step[axisIndex] += share * shapeStep[axisIndex];
    }
    return step;
  });

  /** Where every joint is under a mix of shapes, in the pose the body was made in, before it's set back on the ground: the bones' order. */
  function unsettledJoints(scales, ownSteps) {
    const joints = [];
    bones.forEach((bone, boneIndex) => {
      if (bone.parentName === null) joints.push([...bindJoints[boneIndex]]);
      else {
        const parentIndex = boneIndexOf[bone.parentName];
        joints.push(add(add(joints[parentIndex], rotatePoint(bindRotations[parentIndex], stretched(restSteps[boneIndex], scales[parentIndex]))), ownSteps[boneIndex]));
      }
    });
    return joints;
  }

  /** How far the mix of shapes moves each of the body's own points before its bones do, or null where no shape in it moves any. */
  function figureSteps(shapeShares = {}) {
    checkedShares(shapeShares);
    const moving = Object.entries(shapeShares).filter(([shapeName, share]) => share > 0 && shapeByName[shapeName].point_steps_m);
    if (!moving.length) return null;
    return standardData.vertices_m.map((unused, vertexIndex) => AXES.map((axisIndex) => totalOf(moving.map(([shapeName, share]) => share * shapeByName[shapeName].point_steps_m[vertexIndex][axisIndex]))));
  }

  /** The figure last asked for, and its shares: each character's frame asks for its own a few times as it's dressed, and a crowd's together are tens of thousands of lists. */
  let lastFigure = { sharesText: null, vertexSteps: null };
  function keptFigureSteps(shapeShares) {
    const sharesText = JSON.stringify(shapeShares);
    if (lastFigure.sharesText !== sharesText) lastFigure = { sharesText, vertexSteps: figureSteps(shapeShares) };
    return lastFigure.vertexSteps;
  }

  /** How far a mix's figure moves a bound point: as the spot of skin it's tied to moves. */
  const boundStep = (binding, vertexSteps) => AXES.map((axisIndex) => totalOf(standardData.triangles[binding.triangleIndex].map((vertexIndex, cornerIndex) => binding.shares[cornerIndex] * vertexSteps[vertexIndex][axisIndex])));

  /** Ties points to the skin once, for a figure that changes while playing: answers a call that gives each point's step for the body's own points' steps (a shapeFrame's vertexSteps). bindings, when given, are the points' nearestOnBody answers worked out already. */
  function figureMover(pointsM, bindings = pointsM.map(nearestOnBody)) {
    return (vertexSteps) => bindings.map((binding) => boundStep(binding, vertexSteps));
  }

  /** Any points where a mix's figure puts them, each moving with the skin nearest it: the body's own points exactly. */
  function pointsOnFigure(pointsM, shapeShares = {}) {
    const vertexSteps = figureSteps(shapeShares);
    if (!vertexSteps) return pointsM;
    if (pointsM === standardData.vertices_m) return pointsM.map((pointM, vertexIndex) => add(pointM, vertexSteps[vertexIndex]));
    return pointsM.map((pointM) => add(pointM, boundStep(nearestOnBody(pointM), vertexSteps)));
  }

  // A point follows each of its bones: into the bone's own space, stretched there, and back out at the bone's new joint.
  const movedPoint = (pointM, weights, scales, joints) => {
    const moved = [0, 0, 0];
    weights.boneNames.forEach((boneName, slotIndex) => {
      const boneIndex = boneIndexOf[boneName];
      const inBone = stretched(rotatePoint(bindRotationsBack[boneIndex], subtract(pointM, bindJoints[boneIndex])), scales[boneIndex]);
      const followed = add(joints[boneIndex], rotatePoint(bindRotations[boneIndex], inBone));
      for (const axisIndex of AXES) moved[axisIndex] += weights.weights[slotIndex] * followed[axisIndex];
    });
    return moved;
  };

  /**
   * A mix of shapes worked out once: each bone's stretch (scales), each joint's place in the pose the body was
   * made in, set back so its soles stay on the ground (joints), and each bone's step from its parent in its
   * parent's own directions (steps; the root's is its place), which is where a rig puts its bones. vertexSteps is how far
   * each of the body's own points moves before its bones do (a shape with a figure of its own), or null.
   */
  function shapeFrame(shapeShares = {}) {
    const scales = boneScales(shapeShares);
    const ownSteps = boneSteps(shapeShares);
    const joints = unsettledJoints(scales, ownSteps);
    let lowestM = Infinity;
    pointsOnFigure(standardData.vertices_m, shapeShares).forEach((pointM, vertexIndex) => {
      lowestM = Math.min(lowestM, movedPoint(pointM, vertexWeights[vertexIndex], scales, joints)[1]);
    });
    const settled = joints.map((jointM) => [jointM[0], jointM[1] - lowestM, jointM[2]]);
    const ownShares = { ...shapeShares };
    return { scales, get vertexSteps() { return keptFigureSteps(ownShares); }, joints: settled, steps: bones.map((bone, boneIndex) => (bone.parentName === null ? settled[boneIndex] : add(stretched(restSteps[boneIndex], scales[boneIndexOf[bone.parentName]]), rotatePoint(bindRotationsBack[boneIndexOf[bone.parentName]], ownSteps[boneIndex])))) };
  }

  /** Points under a mix of shapes, in the pose the body was made in: each point follows the bones in its weights, as the body's own skin does. */
  function pointsOnShape(pointsM, weights, shapeShares = {}) {
    const frame = shapeFrame(shapeShares);
    return pointsOnFigure(pointsM, shapeShares).map((pointM, pointIndex) => movedPoint(pointM, weights[pointIndex], frame.scales, frame.joints));
  }

  /**
   * Points in a pose of the skeleton, under a mix of shapes: where the bones carry them. The pose gives each
   * bone's own rotation by name ([x, y, z, w]; a bone left out isn't turned) and may give the hips' place
   * (hipsPositionM; left out, the hips stay where they stand). It's how the body's skin, and any part with the
   * skin's weights, lies in a frame of an animation.
   */
  function pointsInPose(pointsM, weights, pose, shapeShares = {}) {
    const frame = shapeFrame(shapeShares);
    const turns = [];
    const places = [];
    bones.forEach((bone, boneIndex) => {
      const own = pose.rotations?.[bone.name] ?? [0, 0, 0, 1];
      if (bone.parentName === null) {
        turns.push(own);
        places.push(pose.hipsPositionM ?? frame.steps[boneIndex]);
      } else {
        const parentIndex = boneIndexOf[bone.parentName];
        turns.push(multiplyRotations(turns[parentIndex], own));
        places.push(add(places[parentIndex], rotatePoint(turns[parentIndex], frame.steps[boneIndex])));
      }
    });
    return pointsOnFigure(pointsM, shapeShares).map((pointM, pointIndex) => {
      const posed = [0, 0, 0];
      weights[pointIndex].boneNames.forEach((boneName, slotIndex) => {
        const boneIndex = boneIndexOf[boneName];
        const inBone = stretched(rotatePoint(bindRotationsBack[boneIndex], subtract(pointM, bindJoints[boneIndex])), frame.scales[boneIndex]);
        const carried = add(places[boneIndex], rotatePoint(turns[boneIndex], inBone));
        for (const axisIndex of AXES) posed[axisIndex] += weights[pointIndex].weights[slotIndex] * carried[axisIndex];
      });
      return posed;
    });
  }

  /** The body's own points in a pose of the skeleton, under a mix of shapes. */
  const bodyPointsInPose = (pose, shapeShares = {}) => pointsInPose(standardData.vertices_m, vertexWeights, pose, shapeShares);

  /** The body's own points under a mix of shapes, standing as it was made. */
  const bodyPoints = (shapeShares = {}) => pointsOnShape(standardData.vertices_m, vertexWeights, shapeShares);

  /** Each joint's place under a mix of shapes, in the pose the body was made in, by bone name. */
  function jointPositions(shapeShares = {}) {
    const frame = shapeFrame(shapeShares);
    return Object.fromEntries(bones.map((bone, boneIndex) => [bone.name, frame.joints[boneIndex]]));
  }

  // Each triangle's middle and its farthest corner from it, so one too far off to be nearest is passed over.
  const triangleCount = standardData.triangles.length;
  const middles = new Float64Array(triangleCount * 3);
  const reaches = new Float64Array(triangleCount);
  standardData.triangles.forEach((triangle, triangleIndex) => {
    const corners = triangle.map((vertexIndex) => standardData.vertices_m[vertexIndex]);
    const middleM = AXES.map((axisIndex) => (corners[0][axisIndex] + corners[1][axisIndex] + corners[2][axisIndex]) / 3);
    middles.set(middleM, triangleIndex * 3);
    reaches[triangleIndex] = Math.max(...corners.map((corner) => lengthOf(subtract(corner, middleM)))) + 1e-9;
  });
  // How near each triangle could be to the point asked about: its middle's distance less its reach.
  const leastReaches = new Float64Array(triangleCount);

  /** The point nearestOnBodyInto was asked about last, and its row for nearestOnBody: both used again each time. */
  const asked = [0, 0, 0];
  const nearestRow = new Float64Array(7);
  const { triangles, vertices_m: verticesM, vertex_shell_directions: shellDirections } = standardData;
  const measureAsked = (triangleIndex) => {
    const triangle = triangles[triangleIndex];
    return measureTriangle(asked, verticesM[triangle[0]], verticesM[triangle[1]], verticesM[triangle[2]]);
  };
  /**
   * The nearest spot on the body's skin to a point, as made, written into a row of seven numbers and making nothing (a
   * crowd's clothes ask it hundreds of thousands of times): the spot, its triangle's corners' shares of it, and how far out
   * the point is (negative inside the body). Answers the triangle's index.
   */
  function nearestOnBodyInto(xM, yM, zM, row) {
    asked[0] = xM;
    asked[1] = yM;
    asked[2] = zM;
    // The triangle that could be nearest is measured first, so nearly every other is passed over without measuring.
    // Of two as near, the one earlier in the list is the answer, whichever was measured first.
    let firstIndex = 0;
    for (let triangleIndex = 0; triangleIndex < triangleCount; triangleIndex++) {
      const awayX = xM - middles[triangleIndex * 3], awayY = yM - middles[triangleIndex * 3 + 1], awayZ = zM - middles[triangleIndex * 3 + 2];
      leastReaches[triangleIndex] = Math.sqrt(awayX * awayX + awayY * awayY + awayZ * awayZ) - reaches[triangleIndex];
      if (leastReaches[triangleIndex] < leastReaches[firstIndex]) firstIndex = triangleIndex;
    }
    let bestIndex = firstIndex;
    let bestDistanceM = measureAsked(firstIndex);
    for (let triangleIndex = 0; triangleIndex < triangleCount; triangleIndex++) {
      if (leastReaches[triangleIndex] > bestDistanceM || triangleIndex === firstIndex) continue;
      const distanceM = measureAsked(triangleIndex);
      if (distanceM < bestDistanceM || (distanceM === bestDistanceM && triangleIndex < bestIndex)) {
        bestIndex = triangleIndex;
        bestDistanceM = distanceM;
      }
    }
    measureAsked(bestIndex);
    for (let index = 0; index < 6; index++) row[index] = measured[index];
    // Outward at that spot: the corners' own outward directions, blended, so the answer holds on an edge or a corner too.
    const [first, second, third] = [shellDirections[triangles[bestIndex][0]], shellDirections[triangles[bestIndex][1]], shellDirections[triangles[bestIndex][2]]];
    let outwardNumber = 0;
    for (let axisIndex = 0; axisIndex < 3; axisIndex++) outwardNumber += (asked[axisIndex] - row[axisIndex]) * (first[axisIndex] * row[3] + second[axisIndex] * row[4] + third[axisIndex] * row[5]);
    row[6] = outwardNumber < 0 ? -bestDistanceM : bestDistanceM;
    return bestIndex;
  }
  /** The nearest spot on the body's skin to a point, as made: its triangle, the corners' shares, and how far out the point is (negative inside the body). */
  function nearestOnBody(pointM) {
    const triangleIndex = nearestOnBodyInto(pointM[0], pointM[1], pointM[2], nearestRow);
    return { triangleIndex, shares: [nearestRow[3], nearestRow[4], nearestRow[5]], nearestPointM: [nearestRow[0], nearestRow[1], nearestRow[2]], distanceM: nearestRow[6], regionName: regionOfTriangle[triangleIndex] };
  }

  /** Ties each point of a part to the body: the triangle of skin nearest it, the corners' shares of that spot, how far out it lies, and the body region it's over. */
  const bindPointsToBody = (pointsM) => pointsM.map(nearestOnBody);

  /** The bones that move each bound point and how much, blended from the skin it's tied to: at most four a point, heaviest first, summing to 1. */
  function skinWeightsFor(bindings) {
    return bindings.map((binding) => {
      const weightOfBone = {};
      standardData.triangles[binding.triangleIndex].forEach((vertexIndex, cornerIndex) => {
        vertexWeights[vertexIndex].boneNames.forEach((boneName, slotIndex) => {
          weightOfBone[boneName] = (weightOfBone[boneName] ?? 0) + vertexWeights[vertexIndex].weights[slotIndex] * binding.shares[cornerIndex];
        });
      });
      const ranked = Object.entries(weightOfBone).filter((entry) => entry[1] > 0.0005).sort((first, second) => second[1] - first[1] || (first[0] < second[0] ? -1 : 1)).slice(0, 4);
      const kept = ranked.map((entry) => entry[1]);
      return { boneNames: ranked.map((entry) => entry[0]), weights: kept.map((weight) => weight / totalOf(kept)) };
    });
  }

  // The spine's chain, hips to head: each bone holds most at its own middle, so a point between two middles is shared by
  // those two bones by how near it is to each. Carried things (a backpack, a hood, a cape's top) bend down the back as the
  // spine bends, and twist as it twists, never as one lump on one bone.
  const SPINE_CHAIN = ["hips", "spine", "chest", "neck", "head"];
  const spineMiddlesY = SPINE_CHAIN.map((boneName, chainIndex) => {
    const jointY = standardData.bind_pose.joints_m[boneName][1];
    const nextY = chainIndex + 1 < SPINE_CHAIN.length ? standardData.bind_pose.joints_m[SPINE_CHAIN[chainIndex + 1]][1] : standardData.body_height_m;
    return (jointY + nextY) / 2;
  });

  /**
   * The bones that move each point of a part carried on the back or round the neck or waist (attach_kind "spine"): the
   * spine's chain, hips to head, by the point's height, two bones at most, summing to 1.
   */
  function spineWeightsFor(pointsM) {
    return pointsM.map((pointM) => {
      const heightM = pointM[1];
      if (heightM <= spineMiddlesY[0]) return { boneNames: [SPINE_CHAIN[0]], weights: [1] };
      const lastIndex = SPINE_CHAIN.length - 1;
      if (heightM >= spineMiddlesY[lastIndex]) return { boneNames: [SPINE_CHAIN[lastIndex]], weights: [1] };
      const upperIndex = spineMiddlesY.findIndex((middleY) => middleY > heightM);
      const upperShareNumber = (heightM - spineMiddlesY[upperIndex - 1]) / (spineMiddlesY[upperIndex] - spineMiddlesY[upperIndex - 1]);
      const shared = [{ boneName: SPINE_CHAIN[upperIndex - 1], weight: 1 - upperShareNumber }, { boneName: SPINE_CHAIN[upperIndex], weight: upperShareNumber }].filter((entry) => entry.weight > 0.0005).sort((first, second) => second.weight - first.weight);
      const total = totalOf(shared.map((entry) => entry.weight));
      return { boneNames: shared.map((entry) => entry.boneName), weights: shared.map((entry) => entry.weight / total) };
    });
  }

  const shellNamed = (shellName) => shellByName[shellName] ?? refuse("unknown_shell", `There's no shell "${shellName}".`, "shellName", `Use: ${standardData.shells.map((shell) => shell.name).join(", ")}.`);

  /** A shell's points, one for each of the body's, under a mix of shapes: the skin pushed out until it lies the shell's distance from the body. */
  function shellPoints(shellName, shapeShares = {}) {
    const shell = shellNamed(shellName);
    const vertexSteps = figureSteps(shapeShares);
    const pushed = standardData.vertices_m.map((pointM, vertexIndex) => add(vertexSteps ? add(pointM, vertexSteps[vertexIndex]) : pointM, scale(standardData.vertex_shell_directions[vertexIndex], shell.vertex_reaches_m[vertexIndex])));
    const frame = shapeFrame(shapeShares);
    return pushed.map((pointM, vertexIndex) => movedPoint(pointM, vertexWeights[vertexIndex], frame.scales, frame.joints));
  }

  /** How far a point is from the body's skin as made, in metres: negative inside the body. */
  const distanceFromBodyM = (pointM) => nearestOnBody(pointM).distanceM;

  /** Whether every point lies at least as far out as a shell: so a part on that layer never pokes into what's under it. toleranceM forgives that much. */
  function fitsShell(pointsM, shellName, toleranceM = 0.001) {
    const shell = shellNamed(shellName);
    return pointsM.every((pointM) => distanceFromBodyM(pointM) >= shell.distance_m - toleranceM);
  }

  /** Whether every point stays within the outline: the room a sculpted piece has round the body, with more of it round the head, for hair and hats. */
  function fitsOutline(pointsM) {
    const head = standardData.regions.find((region) => region.name === "head");
    return pointsM.every((pointM) => {
      if (nearestOnBody(pointM).distanceM <= standardData.outline_margins_m.body) return true;
      // Past the body's margin a point still fits within the head's wider one, measured from the head's own skin.
      for (let triangleIndex = head.first_triangle_index; triangleIndex < head.first_triangle_index + head.triangle_count; triangleIndex += 1) {
        const triangle = standardData.triangles[triangleIndex];
        if (nearestOnTriangle(pointM, standardData.vertices_m[triangle[0]], standardData.vertices_m[triangle[1]], standardData.vertices_m[triangle[2]]).distanceM <= standardData.outline_margins_m.head) return true;
      }
      return false;
    });
  }

  /** A landmark by name, under a mix of shapes: { name, kind, boneName, pointsM, summary }. */
  function landmark(landmarkName, shapeShares = {}) {
    const found = landmarkByName[landmarkName] ?? refuse("unknown_landmark", `There's no landmark "${landmarkName}".`, "landmarkName", `Use: ${standardData.landmarks.map((entry) => entry.name).join(", ")}.`);
    const weights = found.points_m.map(() => ({ boneNames: [found.bone_name], weights: [1] }));
    return { name: found.name, kind: found.kind, boneName: found.bone_name, pointsM: pointsOnShape(found.points_m, weights, shapeShares), summary: found.summary };
  }

  return { boneScales, shapeFrame, jointPositions, figureMover, pointsOnFigure, pointsOnShape, pointsInPose, bodyPoints, bodyPointsInPose, nearestOnBody, nearestOnBodyInto, bindPointsToBody, skinWeightsFor, spineWeightsFor, shellPoints, distanceFromBodyM, fitsShell, fitsOutline, landmark, regionOfTriangle };
}
