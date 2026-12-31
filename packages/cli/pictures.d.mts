export type PictureKind = "cover" | "square" | "icon" | "key_art" | "tall_key_art" | "logo" | "gallery_picture" | "share" | "background" | "phone_background" | "trailer_thumbnail" | "update_picture" | "achievement_art" | "item_picture" | "square_item_picture";
export const PICTURE_KINDS: PictureKind[];
export const MAXIMUM_UPDATE_PICTURE_COUNT: number;
export const PICTURE_LIMITS: { maximumSizeBytes: number; maximumSidePx: number; maximumGalleryPictureCount: number; minimumWideBackgroundRatio: number; maximumWideBackgroundRatio: number; minimumPhoneBackgroundRatio: number; maximumPhoneBackgroundRatio: number };
export interface PictureKindSizes {
  shapeWords: string;
  bestWidthPx: number;
  bestHeightPx: number;
  minimumLongSidePx: number;
  minimumShortSidePx: number;
}
export const PICTURE_KIND_SIZES: Record<PictureKind, PictureKindSizes>;
export const SMALL_PICTURE_KIND_SIZES: Record<"cover" | "square", PictureKindSizes>;
export function pictureSizeWords(kind: PictureKind, isSmall?: boolean): string;
export interface SniffedPicture {
  type: "image/png" | "image/jpeg" | "image/webp";
  widthPx: number;
  heightPx: number;
}
export function sniffPicture(bytes: Uint8Array): SniffedPicture | null;
export interface PictureProblem {
  code: string;
  message: string;
  field: string;
  fix: string;
}
export function checkPicture(bytes: Uint8Array, kind: string, options?: { isSmall?: boolean; isScreenshot?: boolean }): { picture: SniffedPicture | null; problem: PictureProblem | null };
