import type { PieceNeed, PieceStatement, SourceKind, StatedHook, StatedSetting } from "./piece-statement.mjs";
import type { ShownConnection } from "./piece-connections.mjs";
export * from "./piece-statement.mjs";

/** Where a game's connections stand (docs/PIECES.md, "Pieces that work together"). */
export interface ConnectionsAnswer {
  connections: ShownConnection[];
  /** The lines this call wrote in pieces/connections.js. */
  written_connection_lines: string[];
  connections_path: string;
  /** connectPieces' call for the lines in the file, like "connectPieces({ parts, physics })", or null with none. */
  connect_call: string | null;
}

/** A library a game's pieces brought, as its record keeps it. */
export interface RecordedLibrary {
  name: string;
  library_version: string;
  summary: string;
  license: string | null;
  entry_path: string;
  file_paths: string[];
  source_kind: SourceKind;
  files_sha256: string;
}
/** A game's pieces/pieces.json. */
export interface PiecesRecord {
  about: string;
  record_version_number: number;
  /** added_files: each file's hash where the game holds it, as it was added (a record from before CLI 0.170 has none). */
  pieces: { statement: PieceStatement; source_kind: SourceKind; files_sha256: string | null; added_files?: { file_path: string; sha256: string }[] }[];
  libraries: RecordedLibrary[];
  /** The collections the game was built with (zaisma pieces add --collection); a record from before them has none. */
  collection_names?: string[];
}
/** One thing a game can hold in its pieces folder: a piece (with its statement) or a library that isn't one. */
export interface Unit {
  name: string;
  version: string;
  kind: PieceStatement["kind"] | "library";
  needs: PieceNeed[];
  statement: PieceStatement | null;
  library: Omit<RecordedLibrary, "source_kind" | "files_sha256"> | null;
  files: Record<string, Uint8Array> | null;
  sourceKind: SourceKind;
  source: string | null;
}
export interface ShownPiece {
  name: string;
  piece_version: string;
  kind: PieceStatement["kind"];
  standard: string | null;
  summary: string;
  license: string;
  source_kind: SourceKind;
  import_path: string | null;
  server_import_path: string | null;
  needs: PieceNeed[];
  settings: StatedSetting[];
  hooks: StatedHook[];
  is_edited: boolean;
}
export interface ShownLibrary {
  name: string;
  library_version: string;
  summary: string;
  license: string | null;
  source_kind: SourceKind;
  import_path: string;
  is_edited: boolean;
}
export interface ImportMap {
  imports: Record<string, string>;
}
export interface EngineNeed {
  name: string;
  version_range: string;
  needed_by_name: string;
}
export interface PiecesList extends ConnectionsAnswer {
  pieces: ShownPiece[];
  libraries: ShownLibrary[];
  /** The collections the game was built with, from its record. */
  collection_names: string[];
  standards: string[];
  import_map: ImportMap;
}
export interface Brought extends Partial<ConnectionsAnswer> {
  is_dry_run: boolean;
  added_pieces: ShownPiece[];
  added_libraries: ShownLibrary[];
  kept_names: string[];
  engine_needs: EngineNeed[];
  standards: string[];
  new_standards: string[];
  import_map: ImportMap;
}
/** What a piece's CHANGELOG.md says one version changed: the text under its "## <version>" heading. */
export interface ChangelogSection {
  piece_version: string;
  changes_markdown: string;
}
export interface UpdateAnswer extends Brought {
  name: string;
  updated_piece: ShownPiece | null;
  updated_library: ShownLibrary | null;
  earlier_piece_version: string | null;
  earlier_library_version: string | null;
  /** Where the piece came from before this update; its updated_piece's source_kind is where it comes from now. */
  earlier_source_kind: SourceKind;
  /** What moved to another source: the piece itself, and what it brought when it moved to a published source at the same version. */
  moved_sources: { name: string; earlier_source_kind: SourceKind; source_kind: SourceKind }[];
  /** What it brought that stayed where it was, and why: not at that version there, other files there, or changed by hand. */
  unmoved_sources: { name: string; source_kind: SourceKind; unmoved_reason: "not_found" | "files_differ" | "edited" }[];
  /** What the piece's CHANGELOG.md says each version it moved across changed, newest first; empty when it lists none. */
  changelog_sections: ChangelogSection[];
}
/** What a game changed in one of its pieces, against the files that were added. */
export interface DiffAnswer {
  name: string;
  piece_version: string | null;
  library_version: string | null;
  is_edited: boolean;
  /** Each file that differs: diff_text is its lines as a unified diff, null for a file that isn't text, was removed or differs too much to show. */
  changed_files: { file_path: string; change_kind: "changed" | "removed"; diff_text: string | null }[];
}
export interface RemoveAnswer {
  is_dry_run: boolean;
  /** Its lines taken out of pieces/connections.js. */
  removed_connection_lines: string[];
  connect_call: string | null;
  removed_name: string;
  removed_folders: string[];
  no_longer_needed_names: string[];
  import_map: ImportMap;
}
export interface NewerAnswer {
  /** Each with source_kind: where it came from, and so where it was looked up. */
  newer_pieces: { name: string; piece_version: string; newest_piece_version: string; newest_accepted_piece_version: string | null; newer_version_count: number; held_back_by_names: string[]; source_kind: SourceKind; changelog_sections: ChangelogSection[] }[];
  newer_libraries: { name: string; library_version: string; newest_library_version: string; newest_accepted_library_version: string | null; held_back_by_names: string[]; source_kind: SourceKind }[];
  /** Pieces and libraries looked up where they came from, with nothing newer there. */
  up_to_date_pieces: { name: string; source_kind: SourceKind }[];
  /** Pieces and libraries not looked up: from a folder or a .tgz (not_published), from the marketplace with no key (key_needed), or gone from where they came from (not_found). */
  unchecked_pieces: { name: string; source_kind: SourceKind; unchecked_reason: "not_published" | "key_needed" | "not_found" }[];
}
export interface PieceCheckProblem {
  code: string;
  problem_kind: "refused" | "note";
  message: string;
  path: string | null;
  fix: string;
}
export interface PieceCheckAnswer {
  name: string | null;
  piece_version: string | null;
  kind: PieceStatement["kind"] | null;
  /** A pack's or preset's mark, from opening every file as the marketplace does; null for other kinds. */
  contents_kind: "files_only" | "contains_code" | null;
  is_ready: boolean;
  problems: PieceCheckProblem[];
}

export declare const PIECE_CHECK_CODES: Record<string, { problemKind: "refused" | "note"; meaning: string }>;

export declare function planAdd(plan: {
  piece: Unit;
  had?: Record<string, Unit>;
  gameLibraries?: Record<string, string>;
  find: (name: string, needKind: "piece" | "library", ranges: string[]) => Promise<Unit | null> | Unit | null;
}): Promise<{ added: Unit[]; keptNames: string[]; engineNeeds: EngineNeed[] }>;
export declare function needersOf(name: string, had: Record<string, Unit>): { holder: Unit; need: PieceNeed }[];
export declare function checkUpdateFits(update: { name: string; nextVersion: string; had: Record<string, Unit> }): void;
export declare function filesHash(files: Record<string, Uint8Array>): string;
export declare function readTar(bytes: Uint8Array): Record<string, Buffer>;
export declare function readSource(source: string, where?: { baseFolder?: string }): Promise<Unit>;
/**
 * Zaisma's marketplace, as a way to look a piece up by name: versionsOf answers { version: … } or null when it has no
 * such piece, archiveOf the files of the newest version every range accepts. The command makes one from the developer's key.
 */
export interface MarketplaceReader {
  versionsOf(name: string): Promise<Record<string, unknown> | null>;
  archiveOf(name: string, ranges: string[]): Promise<{ version: string; allFiles: Record<string, Uint8Array>; whereFrom: string } | null>;
}
/** What fetching a piece into a folder of its own did. */
export interface FetchedCopy {
  is_dry_run: boolean;
  name: string;
  piece_version: string;
  kind: PieceStatement["kind"];
  source_kind: SourceKind;
  folder: string;
  /** The version of the same piece that was there before; null when the folder was empty. */
  earlier_piece_version: string | null;
  added_paths: string[];
  changed_paths: string[];
  removed_paths: string[];
}
export declare function readPiece(source: string, options?: { marketplace?: MarketplaceReader | null }): Promise<Unit>;
export declare function writePieceCopy(piece: Unit, toFolder: string, options?: { isDryRun?: boolean }): Promise<FetchedCopy>;
export declare function getPiece(source: string, toFolder: string, options?: { isDryRun?: boolean; marketplace?: MarketplaceReader | null }): Promise<FetchedCopy>;
/** The folder in a piece's folder that holds its listing's own pictures: never part of the piece. */
export declare const LISTING_FOLDER: string;
/** One of a listing's pictures from its folder. */
export interface ListingPictureFile {
  /** Its path in the piece's folder: "listing/cover.png". */
  path: string;
  bytes: Uint8Array;
}
/** A piece's listing pictures as its folder keeps them; null with no listing folder. cover null: no cover file. gallery null: no listing/gallery folder. */
export declare function readListingPictures(pieceFolder: string): Promise<{ cover: ListingPictureFile | null; gallery: ListingPictureFile[] | null } | null>;
export declare function readPieceForPublishing(pieceFolder: string): Promise<{ statement: PieceStatement; files: Record<string, Uint8Array> }>;
export declare function readRecord(gameFolder: string): Promise<PiecesRecord>;
export declare function placesOf(unit: Unit): { path: string; filePath: string; hashKey: string }[];
export declare function importMapOf(record: PiecesRecord): ImportMap;
export declare function listPieces(gameFolder: string): Promise<PiecesList>;
/** Notes in the game's record that it was built with a collection; answers every collection the record names. */
export declare function recordCollection(gameFolder: string, collectionName: string, options?: { isDryRun?: boolean }): Promise<string[]>;
export declare function addPiece(gameFolder: string, source: string, options?: { isDryRun?: boolean; marketplace?: MarketplaceReader | null }): Promise<Brought>;
/** zaisma pieces add with several pieces: planned as one, each shared need brought once, nothing written unless every piece fits. */
export declare function addPieces(gameFolder: string, sources: string[], options?: { isDryRun?: boolean; marketplace?: MarketplaceReader | null }): Promise<Brought>;
/** The most pieces one pieces add names. */
export declare const MAXIMUM_ADDED_PIECE_COUNT: number;
/** The first file of a piece's code that doesn't parse, or null. */
export declare function unparsedCodeOf(unit: { statement: unknown; kind: string; files: Record<string, Uint8Array> | null }): { path: string; line_number: number | null; column_number: number | null; message: string } | null;
export declare function updatePiece(gameFolder: string, name: string, options?: { versionRange?: string; source?: string | null; isDiscardingEdits?: boolean; isDryRun?: boolean; marketplace?: MarketplaceReader | null }): Promise<UpdateAnswer>;
/** Throws PiecesError piece_not_added, piece_not_updatable, piece_source_needed, piece_not_found, piece_files_differ. */
export declare function diffPiece(gameFolder: string, name: string, options?: { source?: string | null; marketplace?: MarketplaceReader | null }): Promise<DiffAnswer>;
/** Throws PiecesError piece_not_added, pieces_not_connectable, connections_file_changed. */
export declare function connectPiece(gameFolder: string, name: string, otherName: string, options?: { isDryRun?: boolean }): Promise<ConnectionsAnswer & { is_dry_run: boolean }>;
export declare function removePiece(gameFolder: string, name: string, options?: { isDiscardingEdits?: boolean; isDryRun?: boolean }): Promise<RemoveAnswer>;
/** Which side changed a file a piece's game and game server share, from what was added. */
export type ChangedSide = "game" | "server" | "both" | "unknown";
/** Each shared file of the game's pieces (of names, or all) whose game copy and game server copy differ. */
export declare function differingSidesOf(gameFolder: string, record: PiecesRecord, names?: string[] | null): Promise<{ name: string; filePath: string; gamePath: string; serverPath: string; gameBytes: Uint8Array; serverBytes: Uint8Array | null; changedSide: ChangedSide }[]>;
/**
 * Lays the game server's copy of each file a piece's two sides share from the game's, the one copy. Throws PiecesError
 * piece_not_added, piece_server_copy_edited (a game server's copy changed on its own, unless isTakingGameCopy).
 */
export declare function syncPieceSides(gameFolder: string, options?: { name?: string | null; isTakingGameCopy?: boolean; isDryRun?: boolean }): Promise<{ laid_files: { name: string; file_path: string; from_file_path: string; changed_side: ChangedSide }[]; is_dry_run: boolean }>;
/** Where a source kind is, as a line says it: "a folder", "a .tgz", "npm", "Zaisma's marketplace". */
export declare const placeName: (sourceKind: SourceKind) => string;
export declare function newerPieces(gameFolder: string, options?: { marketplace?: MarketplaceReader | null; isReadingChanges?: boolean }): Promise<NewerAnswer>;
export declare function checkPiece(pieceFolder: string, options?: { isFixing?: boolean }): Promise<PieceCheckAnswer>;
