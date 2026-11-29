// A level a character walks in: its ground, walls, ramps and steps as triangles, with no engine. The same file
// is built in every player's game and on the game server, so a character moves the same on both. Shapes are
// boxes (turned any way, so a turned box is a ramp) or meshes of triangles, a level made in any editor.
import { PieceError } from "../piece/index.js";

const PIECE_NAME = "@zaisma/character";
const SHAPE_FIELDS = { box: ["shapeKind", "positionM", "sizeM", "rotationDeg"], mesh: ["shapeKind", "pointsM", "triangleIndices", "positionM", "rotationDeg"] };
const LEVEL_FIELDS = ["shapes", "startPositionsM", "fallOutHeightM"];
const MAXIMUM_SHAPE_COUNT = 5000;
const MAXIMUM_TRIANGLE_COUNT = 200000;
/** How wide one column of the level's grid is: a character asks only the columns it stands in. */
const CELL_SIZE_M = 4;
const CELL_OFFSET_COUNT = 32768;
/** The reach of a level from its middle, metres: any further and a place loses its millimetres when it's sent. */
export const LEVEL_REACH_M = 2000;

export function refuse(code, message, field, fix) {
  throw new PieceError(PIECE_NAME, code, { message, field, fix });
}

export function refuseUnknown(given, knownNames, what) {
  if (given === undefined || given === null) return;
  if (typeof given !== "object" || Array.isArray(given)) refuse("bad_argument", `${what} isn't an object.`, what, `Give an object with any of: ${knownNames.join(", ")}.`);
  for (const name of Object.keys(given)) {
    if (!knownNames.includes(name)) refuse("unknown_argument", `${what} has no ${name}.`, `${what}.${name}`, `Use: ${knownNames.join(", ")}.`);
  }
}

const isFiniteNumber = (candidate) => typeof candidate === "number" && Number.isFinite(candidate);

function checkPoint(point, field, { isSize = false } = {}) {
  if (!point || typeof point !== "object" || !isFiniteNumber(point.x) || !isFiniteNumber(point.y) || !isFiniteNumber(point.z)) refuse("bad_level", `${field} isn't a point.`, field, "Give { x, y, z } in metres.");
  for (const axisName of ["x", "y", "z"]) {
    if (Math.abs(point[axisName]) > LEVEL_REACH_M) refuse("bad_level", `${field}.${axisName} is past ${LEVEL_REACH_M} m.`, `${field}.${axisName}`, `Keep a level within ${LEVEL_REACH_M} m of its middle.`);
    if (isSize && point[axisName] <= 0) refuse("bad_level", `${field}.${axisName} isn't above 0.`, `${field}.${axisName}`, "Give every side of a box a length above 0.");
  }
  return { x: point.x, y: point.y, z: point.z };
}

/** A turn in degrees about x, then y, then z, as three.js turns an object: its matrix's nine numbers, row by row. */
export function turnMatrix(rotationDeg) {
  const [aboutXRad, aboutYRad, aboutZRad] = [rotationDeg.x, rotationDeg.y, rotationDeg.z].map((angleDeg) => (angleDeg * Math.PI) / 180);
  const [cosineXNumber, sineXNumber] = [Math.cos(aboutXRad), Math.sin(aboutXRad)];
  const [cosineYNumber, sineYNumber] = [Math.cos(aboutYRad), Math.sin(aboutYRad)];
  const [cosineZNumber, sineZNumber] = [Math.cos(aboutZRad), Math.sin(aboutZRad)];
  // three.js's Euler "XYZ": the matrix is the turn about x, times about y, times about z.
  return [
    cosineYNumber * cosineZNumber, -cosineYNumber * sineZNumber, sineYNumber,
    cosineXNumber * sineZNumber + sineXNumber * sineYNumber * cosineZNumber, cosineXNumber * cosineZNumber - sineXNumber * sineYNumber * sineZNumber, -sineXNumber * cosineYNumber,
    sineXNumber * sineZNumber - cosineXNumber * sineYNumber * cosineZNumber, sineXNumber * cosineZNumber + cosineXNumber * sineYNumber * sineZNumber, cosineXNumber * cosineYNumber,
  ];
}

const BOX_CORNERS = [
  [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
  [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
];
// Two triangles for each side, wound to face out.
const BOX_TRIANGLES = [
  0, 2, 1, 0, 3, 2, // back (-z)
  4, 5, 6, 4, 6, 7, // front (+z)
  0, 1, 5, 0, 5, 4, // bottom
  3, 7, 6, 3, 6, 2, // top
  0, 4, 7, 0, 7, 3, // left (-x)
  1, 2, 6, 1, 6, 5, // right (+x)
];

/**
 * Checks a level's declaration and builds what a character collides with. Throws PieceError "bad_level",
 * "unknown_argument".
 */
export function defineLevel(declaration = {}) {
  refuseUnknown(declaration, LEVEL_FIELDS, "level");
  const shapes = declaration.shapes ?? [];
  if (!Array.isArray(shapes)) refuse("bad_level", "level.shapes isn't a list.", "level.shapes", "Give a list of shapes: { shapeKind: \"box\", positionM, sizeM } or { shapeKind: \"mesh\", pointsM, triangleIndices }.");
  if (shapes.length > MAXIMUM_SHAPE_COUNT) refuse("bad_level", `level.shapes has ${shapes.length} shapes.`, "level.shapes", `Keep to ${MAXIMUM_SHAPE_COUNT}; join a level's pieces into meshes.`);
  const points = [];
  const checkedShapes = shapes.map((shape, shapeIndex) => {
    const field = `level.shapes[${shapeIndex}]`;
    const fields = SHAPE_FIELDS[shape?.shapeKind];
    if (!fields) refuse("bad_level", `${field}.shapeKind is ${JSON.stringify(shape?.shapeKind)}.`, `${field}.shapeKind`, "Use \"box\" or \"mesh\".");
    refuseUnknown(shape, fields, field);
    const positionM = checkPoint(shape.positionM ?? { x: 0, y: 0, z: 0 }, `${field}.positionM`);
    const rotationDeg = shape.rotationDeg === undefined ? { x: 0, y: 0, z: 0 } : checkPoint(shape.rotationDeg, `${field}.rotationDeg`);
    const matrix = turnMatrix(rotationDeg);
    const place = (x, y, z) => points.push(
      positionM.x + matrix[0] * x + matrix[1] * y + matrix[2] * z,
      positionM.y + matrix[3] * x + matrix[4] * y + matrix[5] * z,
      positionM.z + matrix[6] * x + matrix[7] * y + matrix[8] * z,
    );
    if (shape.shapeKind === "box") {
      const sizeM = checkPoint(shape.sizeM, `${field}.sizeM`, { isSize: true });
      for (let i = 0; i < BOX_TRIANGLES.length; i += 1) {
        const corner = BOX_CORNERS[BOX_TRIANGLES[i]];
        place((corner[0] * sizeM.x) / 2, (corner[1] * sizeM.y) / 2, (corner[2] * sizeM.z) / 2);
      }
      return { shapeKind: "box", positionM, sizeM, rotationDeg };
    }
    const { pointsM, triangleIndices } = shape;
    if (!Array.isArray(pointsM) || pointsM.length % 3 !== 0 || !pointsM.every(isFiniteNumber)) refuse("bad_level", `${field}.pointsM isn't a list of points.`, `${field}.pointsM`, "Give the points as numbers in a row: x, y, z of each.");
    if (!Array.isArray(triangleIndices) || triangleIndices.length % 3 !== 0) refuse("bad_level", `${field}.triangleIndices isn't a list of triangles.`, `${field}.triangleIndices`, "Give three point indexes for each triangle.");
    const pointCount = pointsM.length / 3;
    for (const pointIndex of triangleIndices) {
      if (!Number.isInteger(pointIndex) || pointIndex < 0 || pointIndex >= pointCount) refuse("bad_level", `${field}.triangleIndices has ${pointIndex}, which isn't one of its ${pointCount} points.`, `${field}.triangleIndices`, `Give indexes from 0 to ${pointCount - 1}.`);
      place(pointsM[pointIndex * 3], pointsM[pointIndex * 3 + 1], pointsM[pointIndex * 3 + 2]);
    }
    return { shapeKind: "mesh", positionM, rotationDeg, pointsM: [...pointsM], triangleIndices: [...triangleIndices] };
  });
  const triangleCount = points.length / 9;
  if (triangleCount > MAXIMUM_TRIANGLE_COUNT) refuse("bad_level", `The level has ${triangleCount} triangles.`, "level.shapes", `Keep to ${MAXIMUM_TRIANGLE_COUNT}: what a character walks on can be far simpler than what's drawn.`);
  const startPositionsM = (declaration.startPositionsM ?? [{ x: 0, y: 0, z: 0 }]).map((point, pointIndex) => checkPoint(point, `level.startPositionsM[${pointIndex}]`));
  if (startPositionsM.length === 0) refuse("bad_level", "level.startPositionsM is empty.", "level.startPositionsM", "Give at least one place, or leave it out for the middle of the level.");
  const fallOutHeightM = declaration.fallOutHeightM ?? -50;
  if (!isFiniteNumber(fallOutHeightM) || Math.abs(fallOutHeightM) > LEVEL_REACH_M) refuse("bad_level", "level.fallOutHeightM isn't a height in the level.", "level.fallOutHeightM", `Give a height in metres within ${LEVEL_REACH_M}.`);
  return buildLevel(new Float64Array(points), { shapes: checkedShapes, startPositionsM, fallOutHeightM });
}

const dot = (first, second) => first[0] * second[0] + first[1] * second[1] + first[2] * second[2];
const subtract = (first, second) => [first[0] - second[0], first[1] - second[1], first[2] - second[2]];
const cross = (first, second) => [first[1] * second[2] - first[2] * second[1], first[2] * second[0] - first[0] * second[2], first[0] * second[1] - first[1] * second[0]];
function cornersOf(points, triangleIndex) {
  const firstIndex = triangleIndex * 9;
  return [0, 3, 6].map((offsetIndex) => [points[firstIndex + offsetIndex], points[firstIndex + offsetIndex + 1], points[firstIndex + offsetIndex + 2]]);
}

function cellKey(cellX, cellZ) {
  return (cellX + CELL_OFFSET_COUNT) * 65536 + (cellZ + CELL_OFFSET_COUNT);
}

function buildLevel(trianglePoints, declared) {
  const triangleCount = trianglePoints.length / 9;
  // Each triangle's way out (its normal) and its bounds, and the grid columns it lies in.
  const normals = new Float64Array(triangleCount * 3);
  const bounds = new Float64Array(triangleCount * 6);
  const cells = new Map();
  for (let triangleIndex = 0; triangleIndex < triangleCount; triangleIndex += 1) {
    const [firstM, secondM, thirdM] = cornersOf(trianglePoints, triangleIndex);
    const firstToSecondM = subtract(secondM, firstM), firstToThirdM = subtract(thirdM, firstM);
    const outward = cross(firstToSecondM, firstToThirdM);
    const lengthNumber = Math.sqrt(dot(outward, outward)) || 1;
    normals.set(outward.map((partNumber) => partNumber / lengthNumber), triangleIndex * 3);
    const lowX = Math.min(firstM[0], secondM[0], thirdM[0]), lowY = Math.min(firstM[1], secondM[1], thirdM[1]), lowZ = Math.min(firstM[2], secondM[2], thirdM[2]);
    const highX = Math.max(firstM[0], secondM[0], thirdM[0]), highY = Math.max(firstM[1], secondM[1], thirdM[1]), highZ = Math.max(firstM[2], secondM[2], thirdM[2]);
    bounds.set([lowX, lowY, lowZ, highX, highY, highZ], triangleIndex * 6);
    for (let cellX = Math.floor(lowX / CELL_SIZE_M); cellX <= Math.floor(highX / CELL_SIZE_M); cellX += 1) {
      for (let cellZ = Math.floor(lowZ / CELL_SIZE_M); cellZ <= Math.floor(highZ / CELL_SIZE_M); cellZ += 1) {
        const key = cellKey(cellX, cellZ);
        let list = cells.get(key);
        if (!list) cells.set(key, (list = []));
        list.push(triangleIndex);
      }
    }
  }
  const seenStamps = new Uint32Array(triangleCount);
  let stampNumber = 0;
  const found = [];
  /** The triangles whose bounds meet a box: a list reused between calls, read before the next. */
  function trianglesNear(lowX, lowY, lowZ, highX, highY, highZ) {
    found.length = 0;
    stampNumber += 1;
    if (stampNumber === 0xffffffff) {
      seenStamps.fill(0);
      stampNumber = 1;
    }
    const firstCellX = Math.floor(lowX / CELL_SIZE_M), lastCellX = Math.floor(highX / CELL_SIZE_M);
    const firstCellZ = Math.floor(lowZ / CELL_SIZE_M), lastCellZ = Math.floor(highZ / CELL_SIZE_M);
    if ((lastCellX - firstCellX + 1) * (lastCellZ - firstCellZ + 1) > 4096) return found;
    for (let cellX = firstCellX; cellX <= lastCellX; cellX += 1) {
      for (let cellZ = firstCellZ; cellZ <= lastCellZ; cellZ += 1) {
        const list = cells.get(cellKey(cellX, cellZ));
        if (!list) continue;
        for (const triangleIndex of list) {
          if (seenStamps[triangleIndex] === stampNumber) continue;
          seenStamps[triangleIndex] = stampNumber;
          const boundsIndex = triangleIndex * 6;
          if (bounds[boundsIndex] > highX || bounds[boundsIndex + 3] < lowX || bounds[boundsIndex + 1] > highY || bounds[boundsIndex + 4] < lowY || bounds[boundsIndex + 2] > highZ || bounds[boundsIndex + 5] < lowZ) continue;
          found.push(triangleIndex);
        }
      }
    }
    return found;
  }

  /**
   * The first hit of a ray from originM along directionM (any length) within maximumDistanceM, as
   * { distanceM, normal } or null. Both faces of a triangle count.
   */
  function raycast(originM, directionM, maximumDistanceM) {
    const lengthM = Math.hypot(directionM.x, directionM.y, directionM.z) || 1;
    const direction = [directionM.x / lengthM, directionM.y / lengthM, directionM.z / lengthM];
    const origin = [originM.x, originM.y, originM.z];
    const end = direction.map((partNumber, axisIndex) => origin[axisIndex] + partNumber * maximumDistanceM);
    const near = trianglesNear(Math.min(origin[0], end[0]), Math.min(origin[1], end[1]), Math.min(origin[2], end[2]), Math.max(origin[0], end[0]), Math.max(origin[1], end[1]), Math.max(origin[2], end[2]));
    let bestDistanceM = maximumDistanceM;
    let bestTriangleIndex = -1;
    // Möller and Trumbore: where the ray crosses each triangle's plane, and whether that's inside it.
    for (const triangleIndex of near) {
      const [firstM, secondM, thirdM] = cornersOf(trianglePoints, triangleIndex);
      const firstEdgeM = subtract(secondM, firstM), secondEdgeM = subtract(thirdM, firstM);
      const across = cross(direction, secondEdgeM);
      const determinantNumber = dot(firstEdgeM, across);
      if (Math.abs(determinantNumber) < 1e-12) continue;
      const fromFirstM = subtract(origin, firstM);
      const secondShareNumber = dot(fromFirstM, across) / determinantNumber;
      if (secondShareNumber < 0 || secondShareNumber > 1) continue;
      const turned = cross(fromFirstM, firstEdgeM);
      const thirdShareNumber = dot(direction, turned) / determinantNumber;
      if (thirdShareNumber < 0 || secondShareNumber + thirdShareNumber > 1) continue;
      const distanceM = dot(secondEdgeM, turned) / determinantNumber;
      if (distanceM >= 0 && distanceM < bestDistanceM) {
        bestDistanceM = distanceM;
        bestTriangleIndex = triangleIndex;
      }
    }
    if (bestTriangleIndex < 0) return null;
    return { distanceM: bestDistanceM, normal: { x: normals[bestTriangleIndex * 3], y: normals[bestTriangleIndex * 3 + 1], z: normals[bestTriangleIndex * 3 + 2] } };
  }

  return Object.freeze({
    isCharacterLevel: true,
    triangleCount,
    trianglePoints,
    normals,
    startPositionsM: declared.startPositionsM,
    fallOutHeightM: declared.fallOutHeightM,
    trianglesNear,
    raycast,
    /** The declaration, checked: what defineLevel takes, for a level built from a scene and kept as a file. */
    toJson: () => ({ shapes: declared.shapes, startPositionsM: declared.startPositionsM, fallOutHeightM: declared.fallOutHeightM }),
  });
}
