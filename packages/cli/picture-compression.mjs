// Compresses a game's pictures for the graphics card at upload, in what's sent, never in the folder. Each picture the
// engine draws on a thing (a base, glow or normal map, and the numbers maps beside them) gets a copy in KTX2 with
// Basis beside it, with its smaller copies, listed in zaisma-pictures.json; the engine (@zaisma/engine 1.25 or newer,
// whose pictures-worker.js is in the game) hands each to the graphics card still compressed, in whatever that card
// reads. A picture inside a model (.glb) is swapped in the model for a stand-in of its colour, four texels a side, so
// the model downloads without it; its original is kept beside the model for code that reads it itself. A picture
// file keeps its place, and its copy is drawn instead of it.
//
// Left as they are: games without that engine, pictures too small or too large, not in 4 by 4 blocks or not PNG or
// JPEG, pictures in an interface (named in a page or a stylesheet), pixel art (sampled without smoothing), pictures a
// game draws into or reads (made in memory, never files) and normal maps in the small mode.
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import * as os from "node:os";
import { dirname, join, posix } from "node:path";
import { Worker } from "node:worker_threads";
import { deflateSync } from "node:zlib";

/** How a game's pictures are compressed: high_quality (UASTC, close to the picture; the default), small (ETC1S, a fraction of the download, softer) or off. */
export const PICTURE_COMPRESSION_MODES = ["high_quality", "small", "off"];
/** The list of compressed copies, at the game's root; the games' site names it on the game's pages. */
export const PICTURE_LIST_PATH = "zaisma-pictures.json";
/** A file of the engine that reads compressed copies: a game without it keeps its pictures as they are. */
const ENGINE_PICTURES_FILE_ENDING = "@zaisma/engine/pictures-worker.js";
/** Smaller pictures gain little; larger ones take the encoder more memory than it has. */
const MINIMUM_SIDE_PX = 64;
const LOOSE_MINIMUM_SIDE_PX = 256;
const MAXIMUM_SIDE_PX = 4096;
/** The stand-in a model carries for a compressed picture: its colour, this many texels a side. */
const STAND_IN_SIDE_PX = 4;
/** What the encoder is: a copy kept on this computer from another version is made again. */
const ENCODER_KEY = "basis 1b33fd5 uastc0 etc1s128-1 mips";
/** The most a list holds, as the engine reads it. */
const MAXIMUM_PICTURE_COUNT = 20000;
/** The most copies kept on this computer between uploads, oldest let go first. */
const MAXIMUM_KEPT_SIZE_BYTES = 2 * 1024 ** 3;
/** The largest text file read for the names of pictures in it. */
const MAXIMUM_READ_TEXT_SIZE_BYTES = 8 * 1024 * 1024;
const GLB_MAGIC_NUMBER = 0x46546c67;
const GLB_JSON_CHUNK_NUMBER = 0x4e4f534a;
const GLB_BIN_CHUNK_NUMBER = 0x004e4942;
const GLTF_NEAREST_FILTER_NUMBER = 9728;
/** A picture file's kind from its name, where no model says: the engine only uses a copy for a map of its kind. */
const NORMAL_NAME_PATTERN = /(^|[^a-z])(normal|normals|nrm|nor|norm)([^a-z]|$)|_n\.(png|jpe?g)$/i;
const LINEAR_NAME_PATTERN = /(^|[^a-z])(rough|roughness|metal|metallic|metalness|ao|occlusion|orm|arm|mask|height|displacement|disp|spec|specular|gloss)([^a-z]|$)/i;

/** Where the copies made on this computer are kept, so the next upload of the same picture is instant. */
function keptCopiesFolder() {
  return join(process.env.XDG_CACHE_HOME || join(os.homedir(), ".cache"), "zaisma", "picture-copies");
}

const extensionOf = (path) => path.slice(path.lastIndexOf(".") + 1).toLowerCase();
const sha256Of = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** A PNG's or JPEG's size from its header; null for one that isn't. */
export function pictureSizeOf(bytes) {
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { sourceKind: "png", widthPx: view.getUint32(16), heightPx: view.getUint32(20) };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    // A JPEG's size is in its frame's header (SOF0 to SOF15, less DHT, JPG and DAC).
    for (let index = 2; index + 9 < bytes.length; ) {
      if (bytes[index] !== 0xff) return null;
      const marker = bytes[index + 1];
      if (marker === 0xff) {
        index += 1;
        continue;
      }
      const segmentSizeBytes = (bytes[index + 2] << 8) | bytes[index + 3];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { sourceKind: "jpg", widthPx: (bytes[index + 7] << 8) | bytes[index + 8], heightPx: (bytes[index + 5] << 8) | bytes[index + 6] };
      index += 2 + segmentSizeBytes;
    }
  }
  return null;
}

/** Whether a picture of this size is one the graphics card takes compressed. */
const isCompressibleSize = ({ widthPx, heightPx }, minimumSidePx) => widthPx % 4 === 0 && heightPx % 4 === 0 && Math.min(widthPx, heightPx) >= minimumSidePx && Math.max(widthPx, heightPx) <= MAXIMUM_SIDE_PX;

/** A PNG of one colour, sidePx a side: a model's stand-in for a picture it no longer carries. */
export function standInPng(rgba, sidePx = STAND_IN_SIDE_PX) {
  const row = [0, ...Array.from({ length: sidePx }, () => rgba).flat()];
  const raw = Uint8Array.from(Array.from({ length: sidePx }, () => row).flat());
  const chunk = (type, chunkBytes) => {
    const typed = Buffer.concat([Buffer.from(type, "ascii"), chunkBytes]);
    const sized = Buffer.alloc(4);
    sized.writeUInt32BE(chunkBytes.length);
    const checked = Buffer.alloc(4);
    checked.writeUInt32BE(crc32(typed));
    return Buffer.concat([sized, typed, checked]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(sidePx, 0);
  header.writeUInt32BE(sidePx, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

let crcTable = null;
function crc32(bytes) {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, index) => {
    let entryNumber = index;
    for (let bitIndex = 0; bitIndex < 8; bitIndex++) entryNumber = entryNumber & 1 ? 0xedb88320 ^ (entryNumber >>> 1) : entryNumber >>> 1;
    return entryNumber >>> 0;
  });
  let checkNumber = 0xffffffff;
  for (const byte of bytes) checkNumber = crcTable[(checkNumber ^ byte) & 0xff] ^ (checkNumber >>> 8);
  return (checkNumber ^ 0xffffffff) >>> 0;
}

/** A .glb's JSON and its binary chunk; null for one this can't rewrite. */
export function readGlb(bytes) {
  if (bytes.length < 20) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC_NUMBER || view.getUint32(4, true) !== 2) return null;
  const jsonSizeBytes = view.getUint32(12, true);
  if (view.getUint32(16, true) !== GLB_JSON_CHUNK_NUMBER || 20 + jsonSizeBytes > bytes.length) return null;
  let gltf;
  try {
    gltf = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonSizeBytes)));
  } catch {
    return null;
  }
  const binStartIndex = 20 + jsonSizeBytes;
  let bin = null;
  if (binStartIndex + 8 <= bytes.length && view.getUint32(binStartIndex + 4, true) === GLB_BIN_CHUNK_NUMBER) bin = bytes.subarray(binStartIndex + 8, binStartIndex + 8 + view.getUint32(binStartIndex, true));
  return { gltf, bin };
}

/** A .glb of this JSON and binary chunk. */
export function writeGlb(gltf, bin) {
  const padded = (bytes, padByte) => {
    const sizeBytes = Math.ceil(bytes.length / 4) * 4;
    const out = Buffer.alloc(sizeBytes, padByte);
    out.set(bytes);
    return out;
  };
  const json = padded(Buffer.from(JSON.stringify(gltf)), 0x20);
  const binary = padded(bin, 0);
  const out = Buffer.alloc(12 + 8 + json.length + 8 + binary.length);
  out.writeUInt32LE(GLB_MAGIC_NUMBER, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(json.length, 12);
  out.writeUInt32LE(GLB_JSON_CHUNK_NUMBER, 16);
  out.set(json, 20);
  out.writeUInt32LE(binary.length, 20 + json.length);
  out.writeUInt32LE(GLB_BIN_CHUNK_NUMBER, 24 + json.length);
  out.set(binary, 28 + json.length);
  return out;
}

/**
 * The kind of map each of a glTF's pictures is drawn as, by image index: color (base and glow maps), normal, or
 * linear (roughness, metalness and occlusion). An image drawn as two kinds, with an extension of its own, or sampled
 * without smoothing (pixel art) is left out.
 */
function mapKindsOf(gltf) {
  const kindsByImage = new Map();
  const refused = new Set();
  const add = (textureInfo, mapKind) => {
    if (!textureInfo || !Number.isInteger(textureInfo.index)) return;
    const texture = gltf.textures?.[textureInfo.index];
    if (!texture || !Number.isInteger(texture.source)) return;
    const sampler = Number.isInteger(texture.sampler) ? gltf.samplers?.[texture.sampler] : null;
    if (texture.extensions || sampler?.magFilter === GLTF_NEAREST_FILTER_NUMBER) refused.add(texture.source);
    if (!kindsByImage.has(texture.source)) kindsByImage.set(texture.source, new Set());
    kindsByImage.get(texture.source).add(mapKind);
  };
  for (const material of gltf.materials ?? []) {
    add(material.pbrMetallicRoughness?.baseColorTexture, "color");
    add(material.emissiveTexture, "color");
    add(material.normalTexture, "normal");
    add(material.pbrMetallicRoughness?.metallicRoughnessTexture, "linear");
    add(material.occlusionTexture, "linear");
  }
  // Images any other texture names (an extension's) are drawn some way this doesn't know.
  const slotTextureCount = new Map();
  for (const texture of gltf.textures ?? []) if (Number.isInteger(texture.source)) slotTextureCount.set(texture.source, (slotTextureCount.get(texture.source) ?? 0) + 1);
  const kinds = new Map();
  for (const [imageIndex, imageKinds] of kindsByImage) if (imageKinds.size === 1 && !refused.has(imageIndex)) kinds.set(imageIndex, [...imageKinds][0]);
  return kinds;
}

/** Whether a .glb's pictures can be taken out of it: one binary chunk, and views nothing else rewrites. */
function isRewritableGlb(gltf, bin) {
  if (!bin || (gltf.buffers ?? []).length !== 1 || gltf.buffers[0].uri !== undefined) return false;
  if ((gltf.bufferViews ?? []).some((bufferView) => bufferView.buffer !== 0 || bufferView.extensions)) return false;
  return true;
}

/**
 * The pictures to compress in a game's files, each { path, sourceKind, widthPx, heightPx, mapKind, isFlipped,
 * copyPath, model? }: a picture file, or an image in a model (model: { path, imageIndex, originalPath }).
 */
async function findPictures(files, compressionMode) {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const pictures = [];
  const isFree = (path) => !byPath.has(path);
  const wantsKind = (mapKind) => mapKind !== "normal" || compressionMode === "high_quality";

  // @zaisma/body reads its model's picture and its parts' itself: one from before it read the originals kept beside
  // them keeps those models whole.
  const bodyCode = files.find((file) => file.path.endsWith("@zaisma/body/index.js"));
  const keptWholePaths = new Set();
  if (bodyCode && !(bodyCode.contentText ?? "").includes("original_path")) {
    keptWholePaths.add(bodyCode.path.replace(/index\.js$/, "body.glb"));
    for (const file of files.filter((each) => posix.basename(each.path) === "part.json" && each.sizeBytes <= MAXIMUM_READ_TEXT_SIZE_BYTES)) {
      const modelPath = await readFile(file.full, "utf8").then((text) => JSON.parse(text).model_path, () => null);
      if (typeof modelPath === "string") keptWholePaths.add(posix.normalize(posix.join(posix.dirname(file.path), modelPath)));
    }
  }

  // Pictures in models.
  for (const file of files) {
    if (extensionOf(file.path) !== "glb" || file.sizeBytes > 512 * 1024 * 1024 || keptWholePaths.has(file.path)) continue;
    const glb = readGlb(new Uint8Array(await readFile(file.full)));
    if (!glb || !isRewritableGlb(glb.gltf, glb.bin)) continue;
    const sharedViews = new Set((glb.gltf.accessors ?? []).map((accessor) => accessor.bufferView));
    for (const [imageIndex, mapKind] of mapKindsOf(glb.gltf)) {
      const image = glb.gltf.images?.[imageIndex];
      if (!image || !Number.isInteger(image.bufferView) || sharedViews.has(image.bufferView) || !wantsKind(mapKind)) continue;
      if (glb.gltf.images.some((other, otherIndex) => otherIndex !== imageIndex && other.bufferView === image.bufferView)) continue;
      const bufferView = glb.gltf.bufferViews[image.bufferView];
      const sourceBytes = glb.bin.subarray(bufferView.byteOffset ?? 0, (bufferView.byteOffset ?? 0) + bufferView.byteLength);
      const pictureSize = pictureSizeOf(sourceBytes);
      if (!pictureSize || !isCompressibleSize(pictureSize, MINIMUM_SIDE_PX)) continue;
      const copyPath = `${file.path}.${imageIndex}.ktx2`;
      const originalPath = `${file.path}.${imageIndex}.${pictureSize.sourceKind}`;
      if (!isFree(copyPath) || !isFree(originalPath)) continue;
      pictures.push({ path: file.path, sourceBytes: new Uint8Array(sourceBytes), ...pictureSize, mapKind, isFlipped: false, copyPath, model: { path: file.path, imageIndex, originalPath } });
    }
  }

  // Picture files a game's code or its models name, and no page or stylesheet does (an interface's).
  const codeTexts = [];
  const interfaceTexts = [];
  const gltfFiles = [];
  for (const file of files) {
    const extension = extensionOf(file.path);
    if (["html", "htm", "css"].includes(extension) && file.contentText !== null) interfaceTexts.push(file.contentText);
    else if (["js", "mjs"].includes(extension) && file.contentText !== null) codeTexts.push(file.contentText);
    else if (["json", "gltf"].includes(extension) && file.sizeBytes <= MAXIMUM_READ_TEXT_SIZE_BYTES) {
      const text = await readFile(file.full, "utf8");
      codeTexts.push(text);
      if (extension === "gltf") gltfFiles.push({ file, text });
    }
  }
  // A .gltf names its pictures as files beside it: they're drawn as its materials say.
  const kindByGltfPicturePath = new Map();
  const gltfModels = [];
  for (const { file, text } of gltfFiles) {
    let gltf;
    try {
      gltf = JSON.parse(text);
    } catch {
      continue;
    }
    const model = { file, gltf, images: [] };
    gltfModels.push(model);
    for (const [imageIndex, mapKind] of mapKindsOf(gltf)) {
      const uri = gltf.images?.[imageIndex]?.uri;
      if (typeof uri !== "string" || /^[a-z]+:/i.test(uri)) continue;
      let picturePath;
      try {
        picturePath = posix.normalize(posix.join(posix.dirname(file.path), decodeURIComponent(uri)));
      } catch {
        continue;
      }
      const known = kindByGltfPicturePath.get(picturePath);
      kindByGltfPicturePath.set(picturePath, known === undefined || known === mapKind ? mapKind : null);
      model.images.push({ imageIndex, picturePath });
    }
  }
  for (const file of files) {
    if (!["png", "jpg", "jpeg"].includes(extensionOf(file.path)) || file.path.split("/").includes("listing")) continue;
    const fileName = posix.basename(file.path);
    const gltfKind = kindByGltfPicturePath.get(file.path);
    if (gltfKind === null) continue;
    if (gltfKind === undefined && !codeTexts.some((text) => text.includes(fileName))) continue;
    if (interfaceTexts.some((text) => text.includes(fileName))) continue;
    const copyPath = `${file.path}.ktx2`;
    if (!isFree(copyPath)) continue;
    const mapKind = gltfKind ?? (NORMAL_NAME_PATTERN.test(fileName) ? "normal" : LINEAR_NAME_PATTERN.test(fileName) ? "linear" : "color");
    if (!wantsKind(mapKind)) continue;
    const sourceBytes = new Uint8Array(await readFile(file.full));
    const pictureSize = pictureSizeOf(sourceBytes);
    if (!pictureSize || !isCompressibleSize(pictureSize, LOOSE_MINIMUM_SIDE_PX)) continue;
    // three.js turns a picture file it loads itself (TextureLoader: flipY), and not one a model names.
    pictures.push({ path: file.path, sourceBytes, ...pictureSize, mapKind, isFlipped: gltfKind === undefined, copyPath, model: null });
  }
  return { pictures: pictures.slice(0, MAXIMUM_PICTURE_COUNT), gltfModels };
}

/** Runs the jobs on as many threads as this computer has to spare, telling onDone as each is done. */
async function runJobs(jobs, onDone) {
  const threadCount = Math.max(1, Math.min(jobs.length, (os.availableParallelism?.() ?? os.cpus().length) - 1, 8));
  const answers = new Array(jobs.length);
  let nextIndex = 0;
  let doneCount = 0;
  const runThread = async () => {
    const worker = new Worker(new URL("./picture-compression-worker.mjs", import.meta.url));
    try {
      while (nextIndex < jobs.length) {
        const jobNumber = nextIndex++;
        const job = jobs[jobNumber];
        answers[jobNumber] = await new Promise((resolve) => {
          const onMessage = (answer) => {
            if (answer.jobNumber !== jobNumber) return;
            worker.off("message", onMessage);
            worker.off("error", onError);
            resolve(answer);
          };
          const onError = (error) => {
            worker.off("message", onMessage);
            resolve({ jobNumber, problem: String(error?.message ?? error) });
          };
          worker.on("message", onMessage);
          worker.once("error", onError);
          worker.postMessage({ jobNumber, ...job });
        });
        onDone(++doneCount);
      }
    } finally {
      await worker.terminate();
    }
  };
  await Promise.all(Array.from({ length: threadCount }, runThread));
  return answers;
}

/** Lets go of the oldest copies kept on this computer past what's kept. */
async function trimKeptCopies(folder) {
  const names = await readdir(folder).catch(() => []);
  const kept = [];
  for (const name of names) {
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

const readableSize = (sizeBytes) => (sizeBytes >= 1048576 ? `${(sizeBytes / 1048576).toFixed(1)} MB` : `${Math.ceil(sizeBytes / 1024)} KB`);
/** What a picture takes on the graphics card as plain texels with its smaller copies, and compressed (a byte a texel for the high-quality kind, half that for the small one). */
const plainSizeBytes = ({ widthPx, heightPx }) => Math.round(widthPx * heightPx * 4 * (4 / 3));
const compressedSizeBytes = ({ widthPx, heightPx }, compressionMode) => Math.round(widthPx * heightPx * (compressionMode === "high_quality" ? 1 : 0.5) * (4 / 3));

/**
 * Compresses the pictures of the files to upload (each { path, full, sizeBytes, contentText }), writing what's new into
 * temporaryFolder: answers the files to upload and what changed, for people. progress(text) is told how far it is.
 */
export async function compressPictures(files, { temporaryFolder, compressionMode = "high_quality", keptFolder = keptCopiesFolder(), progress = () => {} }) {
  const unchanged = { files, changes: [] };
  if (compressionMode === "off" || !files.some((file) => file.path.endsWith(ENGINE_PICTURES_FILE_ENDING))) return unchanged;
  if (files.some((file) => file.path === PICTURE_LIST_PATH)) return { files, changes: [`Left the pictures as they are: the game has a ${PICTURE_LIST_PATH} of its own.`] };
  const { pictures, gltfModels } = await findPictures(files, compressionMode);
  if (!pictures.length) return unchanged;

  // The same picture with the same settings is compressed once, and once a computer: a copy is kept for the next upload.
  await mkdir(keptFolder, { recursive: true });
  const jobs = [];
  const jobIndexByKey = new Map();
  for (const picture of pictures) {
    const key = sha256Of(`${ENCODER_KEY} ${compressionMode} ${picture.mapKind} ${picture.isFlipped} ${sha256Of(picture.sourceBytes)}`);
    picture.keptPath = join(keptFolder, `${key}.ktx2`);
    if (!jobIndexByKey.has(key)) {
      const kept = await readFile(picture.keptPath).catch(() => null);
      jobIndexByKey.set(key, jobs.length);
      jobs.push(kept ? { sourceBytes: new Uint8Array(kept), sourceKind: "ktx2", keptPath: null } : { sourceBytes: picture.sourceBytes, sourceKind: picture.sourceKind, mapKind: picture.mapKind, compressionMode, isFlipped: picture.isFlipped, widthPx: picture.widthPx, heightPx: picture.heightPx, keptPath: picture.keptPath });
    }
    picture.jobIndex = jobIndexByKey.get(key);
  }
  const startedMs = Date.now();
  const answers = await runJobs(
    jobs.map(({ keptPath: _, ...job }) => job),
    (doneCount) => progress(`Compressing pictures for the graphics card: ${doneCount} of ${jobs.length}`),
  );
  for (const [jobIndex, answer] of answers.entries()) if (answer.copyBytes && jobs[jobIndex].keptPath) await writeFile(jobs[jobIndex].keptPath, answer.copyBytes).catch(() => {});
  await trimKeptCopies(keptFolder);

  const writeTemporary = async (path, bytes) => {
    const full = join(temporaryFolder, "compressed-pictures", ...path.split("/"));
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, bytes);
    return { path, full, sizeBytes: bytes.length, contentText: null };
  };
  const filesByPath = new Map(files.map((file) => [file.path, file]));
  const listed = [];
  const problems = [];
  const standInsByModel = new Map();
  for (const picture of pictures) {
    const answer = answers[picture.jobIndex];
    if (!answer.copyBytes) {
      problems.push(`${picture.model ? `${picture.path} (picture ${picture.model.imageIndex})` : picture.path}: ${answer.problem}`);
      continue;
    }
    filesByPath.set(picture.copyPath, await writeTemporary(picture.copyPath, answer.copyBytes));
    listed.push({ picture, copySizeBytes: answer.copyBytes.length });
    if (picture.model) {
      if (!standInsByModel.has(picture.model.path)) standInsByModel.set(picture.model.path, []);
      standInsByModel.get(picture.model.path).push({ picture, averageRgba: answer.averageRgba });
      filesByPath.set(picture.model.originalPath, await writeTemporary(picture.model.originalPath, picture.sourceBytes));
    }
  }

  // Each model carries a stand-in of each compressed picture's colour, and names its copy and its original.
  let savedModelSizeBytes = 0;
  for (const [modelPath, standIns] of standInsByModel) {
    const modelFile = filesByPath.get(modelPath);
    const glb = readGlb(new Uint8Array(await readFile(modelFile.full)));
    const replaced = new Map(standIns.map(({ picture, averageRgba }) => [glb.gltf.images[picture.model.imageIndex].bufferView, { picture, standIn: standInPng(averageRgba) }]));
    for (const { picture } of replaced.values()) {
      const image = glb.gltf.images[picture.model.imageIndex];
      image.mimeType = "image/png";
      // From the game's folder, the list's own key; and from the model's folder, as a glTF uri is.
      image.extras = { ...(image.extras && typeof image.extras === "object" ? image.extras : {}), compressed_copy_path: picture.copyPath, original_path: posix.basename(picture.model.originalPath) };
    }
    // The binary chunk again, each view where it was to 16 bytes, so whatever lined up before still does.
    const parts = [];
    let offsetBytes = 0;
    for (const [bufferViewIndex, bufferView] of glb.gltf.bufferViews.entries()) {
      const bytes = replaced.get(bufferViewIndex)?.standIn ?? glb.bin.subarray(bufferView.byteOffset ?? 0, (bufferView.byteOffset ?? 0) + bufferView.byteLength);
      const paddingBytes = ((((bufferView.byteOffset ?? 0) % 16) - (offsetBytes % 16)) + 16) % 16;
      if (paddingBytes) parts.push(Buffer.alloc(paddingBytes));
      offsetBytes += paddingBytes;
      bufferView.byteOffset = offsetBytes;
      bufferView.byteLength = bytes.length;
      parts.push(bytes);
      offsetBytes += bytes.length;
    }
    const bin = Buffer.concat(parts);
    glb.gltf.buffers[0].byteLength = bin.length;
    const rewritten = writeGlb(glb.gltf, bin);
    savedModelSizeBytes += modelFile.sizeBytes - rewritten.length;
    filesByPath.set(modelPath, await writeTemporary(modelPath, rewritten));
  }

  // A .gltf names the copy of each picture file it draws: three.js reads its pictures with no address to find them by.
  const copyPathByPath = new Map(listed.filter(({ picture }) => !picture.model).map(({ picture }) => [picture.path, picture.copyPath]));
  for (const { file, gltf, images } of gltfModels) {
    const named = images.filter(({ picturePath }) => copyPathByPath.has(picturePath));
    if (!named.length) continue;
    for (const { imageIndex, picturePath } of named) {
      const image = gltf.images[imageIndex];
      image.extras = { ...(image.extras && typeof image.extras === "object" ? image.extras : {}), compressed_copy_path: copyPathByPath.get(picturePath) };
    }
    filesByPath.set(file.path, await writeTemporary(file.path, Buffer.from(JSON.stringify(gltf))));
  }

  const list = { pictures: listed.map(({ picture }) => ({ path: picture.path, ...(picture.model ? { image_index: picture.model.imageIndex } : {}), copy_path: picture.copyPath, map_kind: picture.mapKind, compression_mode: compressionMode, is_flipped: picture.isFlipped })) };
  const changes = [];
  if (listed.length) {
    const listText = `${JSON.stringify(list, null, 2)}\n`;
    filesByPath.set(PICTURE_LIST_PATH, { ...(await writeTemporary(PICTURE_LIST_PATH, Buffer.from(listText))), contentText: listText });
    const plainBytes = listed.reduce((sumBytes, { picture }) => sumBytes + plainSizeBytes(picture), 0);
    const compressedBytes = listed.reduce((sumBytes, { picture }) => sumBytes + compressedSizeBytes(picture, compressionMode), 0);
    const copyBytes = listed.reduce((sumBytes, { copySizeBytes }) => sumBytes + copySizeBytes, 0);
    const modelPictureCount = listed.filter(({ picture }) => picture.model).length;
    changes.push(
      `Compressed ${listed.length} picture${listed.length === 1 ? "" : "s"} for the graphics card (${compressionMode}, in ${Math.round((Date.now() - startedMs) / 1000)} s): ${readableSize(plainBytes)} on it down to ${readableSize(compressedBytes)}. ` +
        `Their copies are KTX2 files beside them (${readableSize(copyBytes)} before Brotli), listed in ${PICTURE_LIST_PATH}` +
        (modelPictureCount ? `; ${standInsByModel.size === 1 ? "1 model carries" : `${standInsByModel.size} models carry`} a stand-in of ${modelPictureCount === 1 ? "its picture's" : "their pictures'"} colour instead (${readableSize(Math.max(0, savedModelSizeBytes))} smaller), with each original beside it.` : "."),
    );
  }
  if (problems.length) changes.push(`Left ${problems.length} picture${problems.length === 1 ? "" : "s"} as ${problems.length === 1 ? "it was" : "they were"}: ${problems.slice(0, 3).join("; ")}${problems.length > 3 ? "…" : ""}`);
  return { files: [...filesByPath.values()], changes };
}
