// A world's data files: a level's ground as a heightfield of heights, or as a mesh too big to write inline. Read
// once and kept by path, the same bytes in every player's game and on the game server, so every side builds the
// same ground. A player's game fetches them before the world opens (loadPhysicsData); a game server reads them as
// the world opens, from its own folder (room.readDataFile). The data is never changed, so every room shares it.
import { MAXIMUM_DATA_MESH_TRIANGLE_COUNT, refuse } from "./declare.js";

const dataByPath = new Map();

/** Every data file a world's shapes read, by path. */
function dataPathsOf(world) {
  const paths = new Set();
  for (const body of world.bodies) for (const shape of body.shapes) if (shape.dataPath) paths.add(shape.dataPath);
  return [...paths];
}

/** Bytes as a little-endian view, whatever they came as. */
const viewOf = (bytes) => {
  if (bytes instanceof ArrayBuffer) return new DataView(bytes);
  if (ArrayBuffer.isView(bytes)) return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  refuse("bad_data_file", "A data file's bytes aren't bytes.", "bytes", "Give an ArrayBuffer or a typed array.");
};

/** A heightfield's heights from its file: rowCount times columnCount 32-bit floats, row after row. */
function heightsFrom(shape, bytes) {
  const view = viewOf(bytes);
  const heightCount = shape.rowCount * shape.columnCount;
  if (view.byteLength !== heightCount * 4) refuse("bad_data_file", `${shape.dataPath} holds ${view.byteLength} bytes, and a heightfield of ${shape.rowCount} by ${shape.columnCount} is ${heightCount * 4}.`, "dataPath", "Write the heights as 32-bit floats, little endian, row after row: rowCount times columnCount of them, nothing before or after.");
  const heights = new Float32Array(heightCount);
  for (let index = 0; index < heightCount; index += 1) heights[index] = view.getFloat32(index * 4, true);
  return heights;
}

/** A mesh from its file: point and triangle counts, then the points, then the triangles' point indexes. */
function meshFrom(path, bytes) {
  const view = viewOf(bytes);
  const fix = "Write the point count and triangle count as 32-bit whole numbers, then each point's x, y, z as 32-bit floats, then three point indexes for each triangle as 32-bit whole numbers, all little endian.";
  if (view.byteLength < 8) refuse("bad_data_file", `${path} is too short to be a mesh.`, "dataPath", fix);
  const pointCount = view.getUint32(0, true);
  const triangleCount = view.getUint32(4, true);
  if (!pointCount || !triangleCount || triangleCount > MAXIMUM_DATA_MESH_TRIANGLE_COUNT || view.byteLength !== 8 + pointCount * 12 + triangleCount * 12) refuse("bad_data_file", `${path} isn't a mesh of up to ${MAXIMUM_DATA_MESH_TRIANGLE_COUNT} triangles.`, "dataPath", fix);
  const pointsM = new Float32Array(pointCount * 3);
  for (let index = 0; index < pointCount * 3; index += 1) pointsM[index] = view.getFloat32(8 + index * 4, true);
  const triangleIndices = new Uint32Array(triangleCount * 3);
  const firstByteIndex = 8 + pointCount * 12;
  for (let index = 0; index < triangleCount * 3; index += 1) {
    triangleIndices[index] = view.getUint32(firstByteIndex + index * 4, true);
    if (triangleIndices[index] >= pointCount) refuse("bad_data_file", `${path} has a triangle with a point it doesn't have.`, "dataPath", fix);
  }
  return { pointsM, triangleIndices };
}

/** Reads a shape's data from its file's bytes and keeps it by its path. */
function keep(shape, bytes) {
  const shapeData = shape.shapeKind === "heightfield" ? { heightsM: heightsFrom(shape, bytes) } : meshFrom(shape.dataPath, bytes);
  dataByPath.set(shape.dataPath, shapeData);
  return shapeData;
}

const shapeOfPath = (world, path) => world.bodies.flatMap((body) => body.shapes).find((shape) => shape.dataPath === path);

/**
 * In a player's game, before the world opens: fetches every data file the world's shapes read, from beside the
 * page (or with readFile(path), answering its bytes, from anywhere), once. Answers when they're all in.
 */
export async function loadPhysicsData(world, given = {}) {
  if (given === null || typeof given !== "object" || Object.keys(given).some((key) => key !== "readFile")) refuse("unknown_argument", "loadPhysicsData takes a world, then { readFile }.", "given", "Give the world, and readFile(path) answering a file's bytes when they don't come from beside the page.");
  const readFile = given.readFile ?? (async (path) => {
    const response = await fetch(new URL(path, globalThis.document?.baseURI ?? globalThis.location?.href));
    if (!response.ok) refuse("data_file_unreachable", `${path} didn't load (${response.status}).`, "dataPath", "Check that the file is in the game's folder at that path.");
    return response.arrayBuffer();
  });
  await Promise.all(dataPathsOf(world).filter((path) => !dataByPath.has(path)).map(async (path) => keep(shapeOfPath(world, path), await readFile(path))));
}

/**
 * A shape's data, where the world opens: kept already, or read now with readDataFile (a game server's room's, which
 * reads its own folder at once). Throws PieceError "data_not_loaded" in a player's game that didn't load it first.
 */
export function dataOf(shape, readDataFile = null) {
  if (shape.heightsM) return { heightsM: shape.heightsM };
  if (!shape.dataPath) return { pointsM: shape.pointsM instanceof Float32Array ? shape.pointsM : Float32Array.from(shape.pointsM), triangleIndices: shape.triangleIndices instanceof Uint32Array ? shape.triangleIndices : Uint32Array.from(shape.triangleIndices) };
  if (dataByPath.has(shape.dataPath)) return dataByPath.get(shape.dataPath);
  if (!readDataFile) refuse("data_not_loaded", `${shape.dataPath} isn't loaded.`, "dataPath", "In a player's game, await loadPhysicsData(world) before the world opens (before net.use or createPhysics).");
  return keep(shape, readDataFile(shape.dataPath));
}
