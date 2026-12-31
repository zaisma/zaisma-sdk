/**
 * A game's pictures as the upload command sends them (zaisma picture): each kind's sizes, and the checks the API applies
 * to a picture's file before it's kept (POST /games/:slug/images), read on this computer first so nothing is sent that
 * Zaisma would refuse. The API checks again; these are its rules, kept the same (test/node/pictures.test.ts holds them
 * to the API's).
 */

/** The kinds a game's page and cards show. A shader's textures go with zaisma shader. */
export const PICTURE_KINDS = ["cover", "square", "icon", "key_art", "tall_key_art", "logo", "gallery_picture", "share", "background", "phone_background", "trailer_thumbnail", "update_picture", "achievement_art", "item_picture", "square_item_picture"];

/** The most pictures a game keeps for its big updates' pages (UPDATE_PAGE_LIMITS). */
export const MAXIMUM_UPDATE_PICTURE_COUNT = 60;

export const PICTURE_LIMITS = {
  maximumSizeBytes: 10 * 1024 * 1024,
  maximumSidePx: 8192,
  maximumGalleryPictureCount: 8,
  /** A wide background's width ÷ height. */
  minimumWideBackgroundRatio: 1.3,
  maximumWideBackgroundRatio: 2.4,
  /** A phone background's height ÷ width. */
  minimumPhoneBackgroundRatio: 1.6,
  maximumPhoneBackgroundRatio: 2.4,
};

/** Each kind's shape, the size that shows best, and the least it takes. */
export const PICTURE_KIND_SIZES = {
  cover: { shapeWords: "landscape, 16:9 shows best", bestWidthPx: 2560, bestHeightPx: 1440, minimumLongSidePx: 1280, minimumShortSidePx: 720 },
  square: { shapeWords: "as wide as it is tall", bestWidthPx: 1024, bestHeightPx: 1024, minimumLongSidePx: 512, minimumShortSidePx: 512 },
  icon: { shapeWords: "as wide as it is tall, made to read at a notice's size", bestWidthPx: 256, bestHeightPx: 256, minimumLongSidePx: 128, minimumShortSidePx: 128 },
  key_art: { shapeWords: "landscape, 16:9 shows best", bestWidthPx: 3840, bestHeightPx: 2160, minimumLongSidePx: 1600, minimumShortSidePx: 667 },
  tall_key_art: { shapeWords: "portrait, 1.3 to 2.4 times as tall as wide", bestWidthPx: 1440, bestHeightPx: 2560, minimumLongSidePx: 1200, minimumShortSidePx: 667 },
  logo: { shapeWords: "the game's name on a clear background, any shape", bestWidthPx: 1600, bestHeightPx: 800, minimumLongSidePx: 600, minimumShortSidePx: 60 },
  gallery_picture: { shapeWords: "any picture of the game, landscape or portrait", bestWidthPx: 2560, bestHeightPx: 1440, minimumLongSidePx: 1280, minimumShortSidePx: 720 },
  share: { shapeWords: "landscape, as a chat unfolds a link", bestWidthPx: 1200, bestHeightPx: 630, minimumLongSidePx: 600, minimumShortSidePx: 315 },
  background: { shapeWords: "landscape, 1.3 to 2.4 times as wide as tall", bestWidthPx: 3840, bestHeightPx: 2160, minimumLongSidePx: 1600, minimumShortSidePx: 667 },
  phone_background: { shapeWords: "portrait, 1.6 to 2.4 times as tall as wide", bestWidthPx: 1440, bestHeightPx: 3120, minimumLongSidePx: 1600, minimumShortSidePx: 667 },
  trailer_thumbnail: { shapeWords: "the trailer's own shape, 16:9 shows best", bestWidthPx: 1920, bestHeightPx: 1080, minimumLongSidePx: 1280, minimumShortSidePx: 720 },
  update_picture: { shapeWords: "landscape, 16:9 shows best", bestWidthPx: 3840, bestHeightPx: 2160, minimumLongSidePx: 1280, minimumShortSidePx: 720 },
  achievement_art: { shapeWords: "as wide as it is tall", bestWidthPx: 512, bestHeightPx: 512, minimumLongSidePx: 256, minimumShortSidePx: 256 },
  item_picture: { shapeWords: "landscape, 16:9 shows best", bestWidthPx: 1280, bestHeightPx: 720, minimumLongSidePx: 640, minimumShortSidePx: 360 },
  square_item_picture: { shapeWords: "as wide as it is tall", bestWidthPx: 800, bestHeightPx: 800, minimumLongSidePx: 256, minimumShortSidePx: 256 },
};

/** A cover's and a square cover's small size (is_small), drawn where their card is small. */
export const SMALL_PICTURE_KIND_SIZES = {
  cover: { shapeWords: "landscape, 16:9 like the large one", bestWidthPx: 960, bestHeightPx: 540, minimumLongSidePx: 640, minimumShortSidePx: 360 },
  square: { shapeWords: "as wide as it is tall", bestWidthPx: 480, bestHeightPx: 480, minimumLongSidePx: 256, minimumShortSidePx: 256 },
};

const sizesOf = (kind, isSmall) => (isSmall && (kind === "cover" || kind === "square") ? SMALL_PICTURE_KIND_SIZES[kind] : PICTURE_KIND_SIZES[kind]);

/** One kind's sizes in words, as the API says them. */
export function pictureSizeWords(kind, isSmall = false) {
  const sizes = sizesOf(kind, isSmall);
  if (isSmall) return `${sizes.shapeWords}; ${sizes.bestWidthPx} by ${sizes.bestHeightPx} px, at least ${sizes.minimumLongSidePx} by ${sizes.minimumShortSidePx} px`;
  const isPortrait = sizes.bestHeightPx > sizes.bestWidthPx;
  const least = isPortrait ? `${sizes.minimumShortSidePx} by ${sizes.minimumLongSidePx}` : `${sizes.minimumLongSidePx} by ${sizes.minimumShortSidePx}`;
  return `${sizes.shapeWords}; ${sizes.bestWidthPx} by ${sizes.bestHeightPx} px shows sharp on the largest screens, at least ${least} px`;
}

/**
 * What a picture really is, read from its bytes (never its name): PNG, JPEG or WebP with its size, or null.
 * @param {Uint8Array} bytes
 * @returns {{ type: "image/png" | "image/jpeg" | "image/webp", widthPx: number, heightPx: number } | null}
 */
export function sniffPicture(bytes) {
  const uint16BigEndian = (byteIndex) => (bytes[byteIndex] << 8) | bytes[byteIndex + 1];
  const uint32BigEndian = (byteIndex) => ((bytes[byteIndex] << 24) >>> 0) + (bytes[byteIndex + 1] << 16) + (bytes[byteIndex + 2] << 8) + bytes[byteIndex + 3];
  const uint24LittleEndian = (byteIndex) => bytes[byteIndex] | (bytes[byteIndex + 1] << 8) | (bytes[byteIndex + 2] << 16);
  const ascii = (byteIndex, characterCount) => String.fromCharCode(...bytes.subarray(byteIndex, byteIndex + characterCount));
  if (bytes.length < 30) return null;
  if (bytes[0] === 0x89 && ascii(1, 3) === "PNG" && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a && ascii(12, 4) === "IHDR") {
    return { type: "image/png", widthPx: uint32BigEndian(16), heightPx: uint32BigEndian(20) };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    let byteIndex = 2;
    while (byteIndex + 9 < bytes.length) {
      if (bytes[byteIndex] !== 0xff) return null;
      const markerCode = bytes[byteIndex + 1];
      if (markerCode === 0xff) {
        byteIndex++;
        continue;
      }
      // Start-of-frame markers carry the size; C4, C8 and CC are other tables.
      if (markerCode >= 0xc0 && markerCode <= 0xcf && markerCode !== 0xc4 && markerCode !== 0xc8 && markerCode !== 0xcc) {
        return { type: "image/jpeg", widthPx: uint16BigEndian(byteIndex + 7), heightPx: uint16BigEndian(byteIndex + 5) };
      }
      byteIndex += 2 + uint16BigEndian(byteIndex + 2);
    }
    return null;
  }
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    const chunk = ascii(12, 4);
    if (chunk === "VP8 " && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      return { type: "image/webp", widthPx: (bytes[26] | (bytes[27] << 8)) & 0x3fff, heightPx: (bytes[28] | (bytes[29] << 8)) & 0x3fff };
    }
    if (chunk === "VP8L" && bytes[20] === 0x2f) {
      const packedSizeNumber = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
      return { type: "image/webp", widthPx: (packedSizeNumber & 0x3fff) + 1, heightPx: ((packedSizeNumber >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === "VP8X") return { type: "image/webp", widthPx: uint24LittleEndian(24) + 1, heightPx: uint24LittleEndian(27) + 1 };
  }
  return null;
}

/**
 * The API's checks on one picture's file, in its order: { picture, problem }. problem is the error the API would answer
 * ({ code, message, field, fix }), or null when it would take the file; picture is what the bytes are (null when they
 * aren't a picture).
 * @param {Uint8Array} bytes
 * @param {string} kind
 * @param {{ isSmall?: boolean, isScreenshot?: boolean }} [options]
 */
export function checkPicture(bytes, kind, { isSmall = false, isScreenshot = false } = {}) {
  const refused = (code, message, fix, field = "file", picture = null) => ({ picture, problem: { code, message, field, fix } });
  if (!PICTURE_KINDS.includes(kind)) return refused("bad_kind", `${kind} isn't a kind of picture.`, `Give --kind ${PICTURE_KINDS.join(", ")}.`, "kind");
  if (isSmall && kind !== "cover" && kind !== "square") return refused("bad_kind", `--small is only for kind cover or square, and this is ${kind}.`, "Leave --small out, or send the picture as kind cover or square.", "small");
  if (isScreenshot && kind !== "gallery_picture") return refused("bad_kind", `--screenshot is only for kind gallery_picture, and this is ${kind}.`, "Leave --screenshot out, or send the picture as kind gallery_picture.", "screenshot");
  if (bytes.length > PICTURE_LIMITS.maximumSizeBytes) return refused("image_too_big", `The image is over ${PICTURE_LIMITS.maximumSizeBytes / 1048576} MB.`, "Save it smaller (a JPEG or WebP, or fewer pixels) and send it again.");
  const picture = sniffPicture(bytes);
  if (!picture) return refused("not_an_image", "That isn't a PNG, JPEG or WebP image.", "Send a PNG, JPEG or WebP file; SVG and other types aren't taken.");
  const { widthPx, heightPx } = picture;
  const named = `${isSmall ? "small " : ""}${kind === "square" ? "square cover" : kind.replaceAll("_", " ")}`;
  if (Math.max(widthPx, heightPx) > PICTURE_LIMITS.maximumSidePx) {
    return refused("bad_image_dimensions", `The image is ${widthPx} by ${heightPx} px.`, `Make it at most ${PICTURE_LIMITS.maximumSidePx.toLocaleString("en-US")} px on each side: a ${named} is ${pictureSizeWords(kind, isSmall)}.`, "file", picture);
  }
  if (kind === "square" && Math.abs(widthPx - heightPx) > Math.max(widthPx, heightPx) * 0.01) {
    return refused("not_square", `The square cover is ${widthPx} by ${heightPx} px.`, `Make it as wide as it is tall, like ${PICTURE_KIND_SIZES.square.bestWidthPx} by ${PICTURE_KIND_SIZES.square.bestHeightPx}; or send it as kind cover.`, "file", picture);
  }
  if (kind === "achievement_art" && Math.abs(widthPx - heightPx) > Math.max(widthPx, heightPx) * 0.01) {
    return refused("not_square", `The achievement art is ${widthPx} by ${heightPx} px.`, `Make it as wide as it is tall, like ${PICTURE_KIND_SIZES.achievement_art.bestWidthPx} by ${PICTURE_KIND_SIZES.achievement_art.bestHeightPx}.`, "file", picture);
  }
  if (kind === "square_item_picture" && Math.abs(widthPx - heightPx) > Math.max(widthPx, heightPx) * 0.01) {
    return refused("not_square", `The square item picture is ${widthPx} by ${heightPx} px.`, `Make it as wide as it is tall, like ${PICTURE_KIND_SIZES.square_item_picture.bestWidthPx} by ${PICTURE_KIND_SIZES.square_item_picture.bestHeightPx}; or send it as kind item_picture.`, "file", picture);
  }
  if (kind === "item_picture" && widthPx <= heightPx) {
    return refused("bad_image_dimensions", `The item picture is ${widthPx} by ${heightPx} px, and it's the wide one.`, `Make it ${pictureSizeWords(kind)}; a square one is kind square_item_picture.`, "file", picture);
  }
  if (kind === "icon" && Math.abs(widthPx - heightPx) > Math.max(widthPx, heightPx) * 0.01) {
    return refused("not_square", `The icon is ${widthPx} by ${heightPx} px.`, `Make it as wide as it is tall, like ${PICTURE_KIND_SIZES.icon.bestWidthPx} by ${PICTURE_KIND_SIZES.icon.bestHeightPx}.`, "file", picture);
  }
  const sizes = sizesOf(kind, isSmall);
  const isBackground = kind === "background" || kind === "phone_background";
  if (!isBackground && (Math.max(widthPx, heightPx) < sizes.minimumLongSidePx || Math.min(widthPx, heightPx) < sizes.minimumShortSidePx)) {
    return refused("bad_image_dimensions", `The ${named} is ${widthPx} by ${heightPx} px, too small to show sharp.`, `Make it bigger: a ${named} is ${pictureSizeWords(kind, isSmall)}.`, "file", picture);
  }
  if (kind === "key_art" || kind === "tall_key_art" || kind === "update_picture") {
    const sideRatioNumber = kind === "tall_key_art" ? heightPx / widthPx : widthPx / heightPx;
    if (sideRatioNumber < PICTURE_LIMITS.minimumWideBackgroundRatio || sideRatioNumber > PICTURE_LIMITS.maximumWideBackgroundRatio) {
      return refused("bad_key_art_shape", `The ${named} is ${widthPx} by ${heightPx} px.`, `Make it ${pictureSizeWords(kind)}${kind === "key_art" ? "; a portrait one is kind tall_key_art" : kind === "tall_key_art" ? "; a landscape one is kind key_art" : ""}.`, "file", picture);
    }
  }
  if (isBackground) {
    const sideRatioNumber = kind === "background" ? widthPx / heightPx : heightPx / widthPx;
    const [minimumRatioNumber, maximumRatioNumber] = kind === "background" ? [PICTURE_LIMITS.minimumWideBackgroundRatio, PICTURE_LIMITS.maximumWideBackgroundRatio] : [PICTURE_LIMITS.minimumPhoneBackgroundRatio, PICTURE_LIMITS.maximumPhoneBackgroundRatio];
    if (Math.max(widthPx, heightPx) < sizes.minimumLongSidePx || sideRatioNumber < minimumRatioNumber || sideRatioNumber > maximumRatioNumber) {
      const other = kind === "background" ? "a portrait one is kind phone_background" : "a landscape one is kind background";
      return refused("bad_background_shape", `The ${kind === "background" ? "wide" : "phone"} background is ${widthPx} by ${heightPx} px.`, `Make it ${pictureSizeWords(kind)}; ${other}.`, "file", picture);
    }
  }
  return { picture, problem: null };
}
