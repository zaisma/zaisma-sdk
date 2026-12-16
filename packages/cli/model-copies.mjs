// Makes the simpler copies of a game's models at upload, in what's sent, never in the folder. A mesh of many
// triangles drawn far off spends most of them on triangles smaller than a pixel; @zaisma/engine draws a simpler copy
// of it there instead (the same vertices, fewer triangles, straying under a pixel). The engine makes those copies
// itself a little a frame, a big mesh's over many seconds of play; made here, a model carries them, and the engine
// draws them from the mesh's first frame and makes none.
//
// They're made by the game's own engine (@zaisma/engine 1.26 or newer, whose web build is in the game), so they're
// exactly the copies it would make: its WebAssembly alone, run here with nothing it could reach, never the game's
// JavaScript, so a game's files run no code on this computer. Each goes in its primitive's extras as simpler_copies:
// three.js's glTF loader puts a primitive's extras on its geometry's userData, where the engine reads them, and
// everything else passes them by.
//
// Left as they are: games without that engine, meshes too small for copies, and meshes this can't read as the
// engine will: compressed (Draco, meshopt), sparse, morphing, points or lines, or with positions that aren't plain
// numbers.
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import * as os from "node:os";
import { dirname, join, posix } from "node:path";
import { readGlb, writeGlb } from "./picture-compression.mjs";

/** The engine's web build that makes the copies: its WebAssembly. */
const ENGINE_WASM_ENDING = "@zaisma/engine/build/engine_webgl2_plain_bg.wasm";
/** A mesh has copies made when it has at least this many indices, as the engine's simplify.rs asks. */
const LEAST_INDEX_COUNT = 3000;
/** The most a model may weigh to be read: bigger ones are sent as they are. */
const MAXIMUM_MODEL_SIZE_BYTES = 512 * 1024 * 1024;
/** The most vertices a mesh may have to be copied, as the engine's add_mesh is handed them. */
const MAXIMUM_VERTEX_COUNT = 1 << 24;
/** The most copies kept on this computer between uploads, oldest let go first. */
const MAXIMUM_KEPT_SIZE_BYTES = 1024 ** 3;
const GLTF_TRIANGLES_MODE_NUMBER = 4;
const GLTF_FLOAT_NUMBER = 5126;
const COMPONENT_ARRAYS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const TYPE_SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
/** What a normalized number's largest value is, by its component type. */
const NORMALIZED_DIVISORS = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

/** Where the copies made on this computer are kept, so the next upload of the same model is instant. */
function keptCopiesFolder() {
  return join(process.env.XDG_CACHE_HOME || join(os.homedir(), ".cache"), "zaisma", "model-copies");
}

const sha256Of = (...parts) => {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(part);
  return hash.digest("hex");
};
const readableSize = (sizeBytes) => (sizeBytes >= 1048576 ? `${(sizeBytes / 1048576).toFixed(1)} MB` : `${Math.ceil(sizeBytes / 1024)} KB`);

/**
 * An accessor's numbers as a flat list of `itemSize` a vertex: plain numbers, normalized ones as shares, or null for
 * one this can't read (sparse, a view with an extension, or past its buffer).
 */
function accessorNumbers(gltf, buffers, accessorIndex, { isNormalizedRead = true } = {}) {
  const accessor = gltf.accessors?.[accessorIndex];
  if (!accessor || accessor.sparse || !Number.isInteger(accessor.bufferView)) return null;
  const ArrayKind = COMPONENT_ARRAYS[accessor.componentType];
  const itemSize = TYPE_SIZES[accessor.type];
  const view = gltf.bufferViews?.[accessor.bufferView];
  const buffer = view && !view.extensions ? buffers[view.buffer] : null;
  if (!ArrayKind || !itemSize || !buffer || !Number.isInteger(accessor.count) || accessor.count < 0) return null;
  const componentSizeBytes = ArrayKind.BYTES_PER_ELEMENT;
  const strideBytes = view.byteStride || itemSize * componentSizeBytes;
  const startBytes = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const endBytes = accessor.count ? startBytes + (accessor.count - 1) * strideBytes + itemSize * componentSizeBytes : startBytes;
  if (endBytes > (view.byteOffset ?? 0) + view.byteLength || endBytes > buffer.length) return null;
  const bufferReader = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const read = { 5120: "getInt8", 5121: "getUint8", 5122: "getInt16", 5123: "getUint16", 5125: "getUint32", 5126: "getFloat32" }[accessor.componentType];
  const divisor = accessor.normalized && isNormalizedRead ? NORMALIZED_DIVISORS[accessor.componentType] : 1;
  const numbers = accessor.componentType === GLTF_FLOAT_NUMBER || divisor !== 1 ? new Float32Array(accessor.count * itemSize) : new ArrayKind(accessor.count * itemSize);
  for (let vertexIndex = 0; vertexIndex < accessor.count; vertexIndex++) {
    for (let itemIndex = 0; itemIndex < itemSize; itemIndex++) {
      const componentNumber = bufferReader[read](startBytes + vertexIndex * strideBytes + itemIndex * componentSizeBytes, true);
      numbers[vertexIndex * itemSize + itemIndex] = divisor === 1 ? componentNumber : Math.max(componentNumber / divisor, -1);
    }
  }
  return { numbers, itemSize, count: accessor.count, componentType: accessor.componentType, type: accessor.type };
}

/** A primitive's lists as the engine's add_mesh takes them, or null for one whose copies aren't made here. */
function meshListsOf(gltf, buffers, primitive) {
  const attributes = primitive.attributes ?? {};
  if ((primitive.mode ?? GLTF_TRIANGLES_MODE_NUMBER) !== GLTF_TRIANGLES_MODE_NUMBER || primitive.extensions || primitive.targets?.length || !Number.isInteger(attributes.POSITION)) return null;
  const positionAccessor = gltf.accessors?.[attributes.POSITION];
  if (positionAccessor?.componentType !== GLTF_FLOAT_NUMBER || positionAccessor.type !== "VEC3" || !(positionAccessor.count <= MAXIMUM_VERTEX_COUNT)) return null;
  const indexCount = Number.isInteger(primitive.indices) ? gltf.accessors?.[primitive.indices]?.count : positionAccessor.count;
  if (!(indexCount >= LEAST_INDEX_COUNT)) return null;
  const positions = accessorNumbers(gltf, buffers, attributes.POSITION);
  if (!positions) return null;
  const optional = (name, itemSizes) => {
    if (!Number.isInteger(attributes[name])) return { numbers: new Float32Array(0), itemSize: 0 };
    const read = accessorNumbers(gltf, buffers, attributes[name]);
    return read && read.count === positions.count && itemSizes.includes(read.itemSize) ? read : null;
  };
  const normals = optional("NORMAL", [3]);
  const uvs = optional("TEXCOORD_0", [2]);
  const colors = optional("COLOR_0", [3, 4]);
  const joints = Number.isInteger(attributes.JOINTS_0) ? accessorNumbers(gltf, buffers, attributes.JOINTS_0, { isNormalizedRead: false }) : null;
  const weights = optional("WEIGHTS_0", [4]);
  if (!normals || !uvs || !colors || !weights || (Number.isInteger(attributes.JOINTS_0) && (!joints || joints.count !== positions.count || joints.itemSize !== 4 || ![5121, 5123].includes(joints.componentType)))) return null;
  let indices = new Uint32Array(0);
  if (Number.isInteger(primitive.indices)) {
    const read = accessorNumbers(gltf, buffers, primitive.indices, { isNormalizedRead: false });
    if (!read || read.itemSize !== 1 || ![5121, 5123, 5125].includes(read.componentType)) return null;
    indices = Uint32Array.from(read.numbers);
    if (indices.some((index) => index >= positions.count)) return null;
  }
  const isSkinned = joints !== null && weights.itemSize === 4;
  return {
    positions: Float32Array.from(positions.numbers),
    normals: Float32Array.from(normals.numbers),
    uvs: Float32Array.from(uvs.numbers),
    colors: Float32Array.from(colors.numbers),
    colorItemCount: colors.itemSize,
    indices,
    joints: isSkinned ? Uint16Array.from(joints.numbers) : new Uint16Array(0),
    weights: isSkinned ? Float32Array.from(weights.numbers) : new Float32Array(0),
    vertexCount: positions.count,
    indexCount,
  };
}

/**
 * The game's engine as a sandbox: its WebAssembly with every call it could make out answering an error (making copies
 * makes none), or null for an engine without `mesh_copies` (older than 1.26). Answers copiesOf(lists), the engine's
 * answer for one mesh. Lists go in as wasm-bindgen passes them: each copied to where the engine's own allocator puts
 * it (`__wbindgen_malloc`) and handed over as its place and length, which the engine frees; the answer comes back as
 * a place and length, read and then freed.
 */
function engineCopier(wasmBytes) {
  const module = new WebAssembly.Module(wasmBytes);
  const imports = {};
  for (const wanted of WebAssembly.Module.imports(module)) {
    if (wanted.kind !== "function") throw new Error(`the engine wants a ${wanted.kind} (${wanted.name}) that making copies doesn't give`);
    imports[wanted.module] ??= {};
    imports[wanted.module][wanted.name] = () => {
      throw new Error(`the engine called ${wanted.name}, which making copies doesn't give`);
    };
  }
  const engine = new WebAssembly.Instance(module, imports).exports;
  if (!(engine.memory instanceof WebAssembly.Memory) || ["mesh_copies", "__wbindgen_malloc", "__wbindgen_free"].some((name) => typeof engine[name] !== "function")) return null;
  const passed = (list) => {
    const offsetBytes = engine.__wbindgen_malloc(list.byteLength, list.BYTES_PER_ELEMENT) >>> 0;
    new Uint8Array(engine.memory.buffer, offsetBytes, list.byteLength).set(new Uint8Array(list.buffer, list.byteOffset, list.byteLength));
    return [offsetBytes, list.length];
  };
  return (lists) => {
    const answer = engine.mesh_copies(
      ...passed(lists.positions),
      ...passed(lists.normals),
      ...passed(lists.uvs),
      ...passed(lists.colors),
      lists.colorItemCount,
      ...passed(lists.indices),
      ...passed(lists.joints),
      ...passed(lists.weights),
    );
    if (!Array.isArray(answer) || answer.length !== 2) throw new Error("the engine's answer wasn't a list");
    const [answerOffsetBytes, answerNumberCount] = [answer[0] >>> 0, answer[1] >>> 0];
    const numbers = new Uint32Array(engine.memory.buffer, answerOffsetBytes, answerNumberCount).slice();
    engine.__wbindgen_free(answerOffsetBytes, answerNumberCount * 4, 4);
    return numbers;
  };
}

/** What the engine answered (`mesh_copies`), as the extras a primitive carries; null for a mesh with no copies. */
function carriedCopiesOf(answer, lists) {
  const copyCount = answer[0];
  if (!copyCount || answer.length < 2 + copyCount * 2) return null;
  const copiedIndexCount = Array.from({ length: copyCount }, (_, copyIndex) => answer[2 + copyIndex * 2]).reduce((totalCount, indexCount) => totalCount + indexCount, 0);
  if (copyCount > 4 || answer.length !== 2 + copyCount * 2 + copiedIndexCount) throw new Error("the engine's answer didn't add up");
  const floatOf = (bits) => new Float32Array(Uint32Array.of(bits).buffer)[0];
  const copies = [];
  for (let copyIndex = 0; copyIndex < copyCount; copyIndex++) copies.push({ index_count: answer[2 + copyIndex * 2], error_m: floatOf(answer[3 + copyIndex * 2]) });
  const indices = answer.subarray(2 + copyCount * 2);
  return { vertex_count: lists.vertexCount, index_count: lists.indexCount, radius_m: floatOf(answer[1]), copies, index_encoding: "delta_varint", indices: deltaVarintBase64(indices) };
}

/**
 * Indices as they compress best: each one's difference from the one before (the first's from 0), zigzagged so a
 * small step back is a small number, in seven-bit groups (the low group first, every group but the last with its
 * high bit set), as base64. Neighbouring triangles name neighbouring vertices, so most indices take a byte or two.
 */
function deltaVarintBase64(indices) {
  const bytes = new Uint8Array(indices.length * 5);
  let byteCount = 0;
  let previousIndex = 0;
  for (const index of indices) {
    const differenceNumber = index - previousIndex;
    previousIndex = index;
    let zigzagNumber = differenceNumber >= 0 ? differenceNumber * 2 : -differenceNumber * 2 - 1;
    while (zigzagNumber >= 128) {
      bytes[byteCount++] = (zigzagNumber % 128) | 128;
      zigzagNumber = Math.floor(zigzagNumber / 128);
    }
    bytes[byteCount++] = zigzagNumber;
  }
  return Buffer.from(bytes.buffer, 0, byteCount).toString("base64");
}

/** A .gltf's buffers: each a file beside it (among the files sent) or a data address; null for one that's neither. */
async function gltfBuffersOf(gltf, modelPath, filesByPath) {
  const buffers = [];
  for (const buffer of gltf.buffers ?? []) {
    const uri = typeof buffer.uri === "string" ? buffer.uri : null;
    if (!uri) return null;
    if (uri.startsWith("data:")) {
      const commaIndex = uri.indexOf(",");
      if (commaIndex < 0 || !uri.slice(0, commaIndex).endsWith(";base64")) return null;
      buffers.push(Buffer.from(uri.slice(commaIndex + 1), "base64"));
      continue;
    }
    let path;
    try {
      path = posix.normalize(posix.join(posix.dirname(modelPath), decodeURIComponent(uri)));
    } catch {
      return null;
    }
    const file = filesByPath.get(path);
    if (!file) return null;
    buffers.push(await readFile(file.full));
  }
  return buffers;
}

/** Lets go of the oldest copies kept on this computer past what's kept. */
async function trimKeptCopies(folder) {
  const kept = [];
  for (const name of await readdir(folder).catch(() => [])) {
    const found = await stat(join(folder, name)).catch(() => null);
    if (found?.isFile()) kept.push({ name, sizeBytes: found.size, usedMs: found.mtimeMs });
  }
  let keptSizeBytes = kept.reduce((sumBytes, file) => sumBytes + file.sizeBytes, 0);
  kept.sort((first, second) => first.usedMs - second.usedMs);
  for (const file of kept) {
    if (keptSizeBytes <= MAXIMUM_KEPT_SIZE_BYTES) break;
    await rm(join(folder, file.name), { force: true });
    keptSizeBytes -= file.sizeBytes;
  }
}

/**
 * Makes the simpler copies of the models among the files to upload (each { path, full, sizeBytes, contentText }),
 * writing the models that change into temporaryFolder: answers the files to upload and what changed, for people.
 * progress(text) is told how far it is.
 */
export async function addModelCopies(files, { temporaryFolder, keptFolder = keptCopiesFolder(), progress = () => {} }) {
  const unchanged = { files, changes: [] };
  const wasmFile = files.find((file) => file.path.endsWith(ENGINE_WASM_ENDING));
  const models = files.filter((file) => /\.(glb|gltf)$/i.test(file.path) && file.sizeBytes <= MAXIMUM_MODEL_SIZE_BYTES);
  if (!wasmFile || !models.length) return unchanged;
  // The game's own engine: one without the copies' call is older, and makes its own as the game plays.
  let wasmBytes;
  let copiesOf;
  let engineFingerprint;
  try {
    wasmBytes = await readFile(wasmFile.full);
    copiesOf = engineCopier(wasmBytes);
    if (!copiesOf) return unchanged;
    engineFingerprint = sha256Of(wasmBytes);
  } catch (error) {
    return { files, changes: [`Left the models as they are: the game's engine couldn't be started here to make their simpler copies (${error?.message ?? error}).`] };
  }

  await mkdir(keptFolder, { recursive: true });
  const filesByPath = new Map(files.map((file) => [file.path, file]));
  const startedMs = Date.now();
  let copiedMeshCount = 0;
  let changedModelCount = 0;
  let addedSizeBytes = 0;
  const problems = [];
  for (const [modelIndex, model] of models.entries()) {
    progress(`Making simpler copies of the models' meshes: ${modelIndex} of ${models.length}`);
    const bytes = new Uint8Array(await readFile(model.full));
    const isGlb = /\.glb$/i.test(model.path);
    let gltf;
    let buffers;
    let glb = null;
    if (isGlb) {
      glb = readGlb(bytes);
      if (!glb?.bin || (glb.gltf.buffers ?? []).length !== 1 || glb.gltf.buffers[0].uri !== undefined) continue;
      gltf = glb.gltf;
      buffers = [glb.bin];
    } else {
      try {
        gltf = JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        continue;
      }
      buffers = await gltfBuffersOf(gltf, model.path, filesByPath);
      if (!buffers) continue;
    }
    // Primitives drawing the same lists share a geometry in three.js, and the copies made of it.
    const carriedByKey = new Map();
    let isChanged = false;
    for (const mesh of gltf.meshes ?? []) {
      for (const primitive of mesh.primitives ?? []) {
        if (primitive.extras !== undefined && (typeof primitive.extras !== "object" || primitive.extras === null || Array.isArray(primitive.extras))) continue;
        if (primitive.extras?.simpler_copies) continue;
        const key = JSON.stringify([primitive.indices, primitive.attributes]);
        if (!carriedByKey.has(key)) {
          let carried = null;
          try {
            const lists = meshListsOf(gltf, buffers, primitive);
            if (lists) {
              const keptPath = join(keptFolder, `${sha256Of(engineFingerprint, ...["positions", "normals", "uvs", "colors", "indices", "joints", "weights"].map((name) => new Uint8Array(lists[name].buffer, lists[name].byteOffset, lists[name].byteLength)), String(lists.colorItemCount))}.json`);
              const kept = await readFile(keptPath, "utf8").catch(() => null);
              if (kept) {
                carried = JSON.parse(kept).simpler_copies;
              } else {
                carried = carriedCopiesOf(copiesOf(lists), lists);
                await writeFile(keptPath, JSON.stringify({ simpler_copies: carried })).catch(() => {});
              }
            }
          } catch (error) {
            problems.push(`${model.path} (mesh ${mesh.name ?? gltf.meshes.indexOf(mesh)}): ${error?.message ?? error}`);
            // An engine stopped partway can't be trusted with the next mesh: a fresh one is.
            copiesOf = engineCopier(wasmBytes);
          }
          carriedByKey.set(key, carried);
        }
        const carried = carriedByKey.get(key);
        if (!carried) continue;
        primitive.extras = { ...(primitive.extras ?? {}), simpler_copies: carried };
        isChanged = true;
      }
    }
    if (!isChanged) continue;
    copiedMeshCount += [...carriedByKey.values()].filter(Boolean).length;
    const rewritten = isGlb ? writeGlb(gltf, glb.bin) : Buffer.from(JSON.stringify(gltf));
    const full = join(temporaryFolder, "model-copies", ...model.path.split("/"));
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, rewritten);
    addedSizeBytes += rewritten.length - model.sizeBytes;
    changedModelCount += 1;
    filesByPath.set(model.path, { path: model.path, full, sizeBytes: rewritten.length, contentText: null });
  }
  await trimKeptCopies(keptFolder);
  progress(`Making simpler copies of the models' meshes: ${models.length} of ${models.length}`);

  const changes = [];
  if (changedModelCount) {
    changes.push(
      `Made simpler copies of ${copiedMeshCount} mesh${copiedMeshCount === 1 ? "" : "es"} in ${changedModelCount} model${changedModelCount === 1 ? "" : "s"} (in ${Math.round((Date.now() - startedMs) / 1000)} s, ${readableSize(Math.max(0, addedSizeBytes))} more before Brotli): ` +
        "the engine draws them far off from their first frame, with fewer triangles and the same look.",
    );
  }
  if (problems.length) changes.push(`Left ${problems.length === 1 ? "a mesh" : `${problems.length} meshes`} without simpler copies (the engine makes its own as the game plays): ${problems.slice(0, 3).join("; ")}${problems.length > 3 ? "…" : ""}`);
  return { files: files.map((file) => filesByPath.get(file.path) ?? file), changes };
}
