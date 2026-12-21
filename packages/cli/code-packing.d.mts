export type UploadFile = { path: string; full: string; sizeBytes: number; contentText: string | null };
export declare const CODE_PACKING_MODES: readonly string[];
export declare function packCode(
  files: UploadFile[],
  options: { temporaryFolder: string; packingMode?: string; isPassing?: (packedFiles: UploadFile[]) => boolean | Promise<boolean> },
): Promise<{ files: UploadFile[]; changes: string[] }>;
