import type { PieceStatement } from "./piece-statement.mjs";

/** The kinds the check reads: a template, a skill and a tool are never held and run by a game across versions. */
export declare const CHECKED_KINDS: readonly PieceStatement["kind"][];
export declare const EXPORT_READING_LIMITS: { maximumFileCount: number; maximumFileSizeBytes: number; maximumTotalSizeBytes: number };
/** Whether a later version says nothing broke since an earlier one (semver's caret). */
export declare function isSameLine(earlierVersion: string, laterVersion: string): boolean;
/** The version a change that breaks games should carry after an earlier one. */
export declare function breakingVersionAfter(earlierVersion: string): string;
/** What a module exports by name, and the modules it passes on whole; null when acorn can't read it. */
export declare function moduleExports(text: string): { names: string[]; passedOnModules: string[] } | null;
/** Every name a piece's entry file gives a game, or null when that can't be known for sure. */
export declare function entryExportNames(entryPath: string | null, readText: (path: string) => Promise<string | null>): Promise<string[] | null>;
/** Whether every version an earlier range takes, a later one takes too. */
export declare function rangeTakesAll(laterRangeText: string, earlierRangeText: string): boolean;
export interface VersionOffer {
  statement: PieceStatement;
  entry_export_names: string[] | null;
  server_entry_export_names: string[] | null;
}
/** What a later version takes away or changes that games built on the earlier one use, each a sentence. */
export declare function breakingChanges(earlier: VersionOffer, later: VersionOffer): string[];
/** The paths of code a browser or a game server runs: .js, .mjs and .cjs. */
export declare const PARSED_CODE_PATH: RegExp;
/** Why a JavaScript file doesn't parse, or null when it does (or isn't JavaScript). Read, never run. */
export declare function codeParseProblem(path: string, text: string): { path: string; line_number: number | null; column_number: number | null; message: string } | null;
