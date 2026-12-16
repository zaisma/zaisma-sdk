// Compresses one picture at a time for zaisma upload (picture-compression.mjs), off the main thread: it's sent
// { jobNumber, sourceBytes, sourceKind, mapKind, compressionMode, isFlipped, widthPx, heightPx } and answers
// { jobNumber, copyBytes, averageRgba }, or { jobNumber, problem }. sourceKind is png, jpg or ktx2 (a copy made
// before, kept on this computer, read only for its average colour). The Basis Universal encoder is in vendor/basis/
// (Apache License 2.0, NOTICE.md there).
import { readFile } from "node:fs/promises";
import { parentPort } from "node:worker_threads";

const BASIS = (await import("./vendor/basis/basis_encoder.js")).default;
const basis = await BASIS({ wasmBinary: await readFile(new URL("./vendor/basis/basis_encoder.wasm", import.meta.url)) });
basis.initializeBasis();

/** The encoder's own numbers for what it reads. */
const SOURCE_KIND_NUMBERS = { png: 1, jpg: 2 };
/** The high-quality kind's effort (UASTC's pack level): the fastest, which keeps about 52 dB on a photo. */
const HIGH_QUALITY_PACK_LEVEL = 0;
/** The small kind's quality (ETC1S, 1 to 255) and effort (0 to 6). */
const SMALL_QUALITY_LEVEL = 128;
const SMALL_COMPRESSION_LEVEL = 1;

/** A picture as KTX2 with Basis, with its smaller copies down to one texel. */
function encode({ sourceBytes, sourceKind, mapKind, compressionMode, isFlipped, widthPx, heightPx }) {
  const encoder = new basis.BasisEncoder();
  try {
    encoder.setCreateKTX2File(true);
    encoder.setDebug(false);
    encoder.setStatusOutput(false);
    encoder.setPrintStats(false);
    encoder.setComputeStats(false);
    if (!encoder.setSliceSourceImage(0, sourceBytes, 0, 0, SOURCE_KIND_NUMBERS[sourceKind])) throw new Error(`the ${sourceKind === "png" ? "PNG" : "JPEG"} couldn't be read`);
    // Turned the way three.js turns the texture when it's sent to the graphics card (flipY).
    encoder.setYFlip(isFlipped);
    encoder.setMipGen(true);
    // A normal map's smaller copies stay normals, and its numbers aren't read as colour.
    if (mapKind === "normal") {
      encoder.setNormalMapPreset();
      encoder.setMipRenormalize(true);
    }
    const isColor = mapKind === "color";
    encoder.setPerceptual(isColor);
    encoder.setMipSRGB(isColor);
    encoder.setKTX2AndBasisSRGBTransferFunc(isColor);
    if (compressionMode === "high_quality") {
      encoder.setUASTC(true);
      encoder.setPackUASTCFlags(HIGH_QUALITY_PACK_LEVEL);
      // Left uncompressed inside: the file is sent with Brotli, which takes more off than Zstandard would.
      encoder.setKTX2UASTCSupercompression(false);
    } else {
      encoder.setUASTC(false);
      encoder.setQualityLevel(SMALL_QUALITY_LEVEL);
      encoder.setETC1SCompressionLevel(SMALL_COMPRESSION_LEVEL);
    }
    // UASTC is a byte a texel and its smaller copies a third more; ETC1S less.
    const copyBytes = new Uint8Array(Math.ceil(widthPx * heightPx * 1.4) + 65536);
    const copySizeBytes = encoder.encode(copyBytes);
    if (!copySizeBytes) throw new Error("the encoder made nothing of it");
    return copyBytes.slice(0, copySizeBytes);
  } finally {
    encoder.delete();
  }
}

/** A copy's average colour: its smallest level, one texel, as bytes. */
function averageOf(copyBytes) {
  const file = new basis.KTX2File(copyBytes);
  try {
    if (!file.isValid() || !file.startTranscoding()) throw new Error("the copy isn't a KTX2 file the transcoder reads");
    const levelIndex = file.getLevels() - 1;
    const format = basis.transcoder_texture_format.cTFRGBA32.value;
    const texels = new Uint8Array(file.getImageTranscodedSizeInBytes(levelIndex, 0, 0, format));
    if (!file.transcodeImage(texels, levelIndex, 0, 0, format, 0, -1, -1)) throw new Error("the copy's smallest level didn't transcode");
    return [texels[0], texels[1], texels[2], texels[3]];
  } finally {
    file.close();
    file.delete();
  }
}

parentPort.on("message", (job) => {
  try {
    const copyBytes = job.sourceKind === "ktx2" ? job.sourceBytes : encode(job);
    const averageRgba = averageOf(copyBytes);
    parentPort.postMessage({ jobNumber: job.jobNumber, copyBytes, averageRgba }, job.sourceKind === "ktx2" ? [] : [copyBytes.buffer]);
  } catch (error) {
    parentPort.postMessage({ jobNumber: job.jobNumber, problem: String(error?.message ?? error) });
  }
});
