// Whether a piece's new version tells the truth about what it changed (docs/PIECES.md, "A version tells the truth").
// A version that keeps the first number of the one before it (the first two below 1.0.0) says nothing a game uses
// broke, so every game and piece built on a range like ^1.2.0 takes it. This compares what the two offer a game:
// its kind and standard, its settings and hooks, what its entry files export, what it needs and, for a pack or a
// preset, its files. A fixed check: the same two versions always get the same answer. It can't see a change in what
// a piece does under the same names; nothing cheap can.

import { parse as parseJavaScript } from "acorn";
import { compareVersions, parseRange, parseVersion } from "./piece-statement.mjs";

/** The kinds this check reads: a template is the game's own once copied, and a skill or a tool is never in a game. */
export const CHECKED_KINDS = ["foundation", "extension", "game_system", "pack", "preset"];
/** The kinds a game reaches by file path, so a file taken away breaks it. */
const FILE_KINDS = ["pack", "preset"];
/** What the export reader reads of a version before it gives up and leaves exports out of the comparison. */
export const EXPORT_READING_LIMITS = { maximumFileCount: 100, maximumFileSizeBytes: 4_000_000, maximumTotalSizeBytes: 12_000_000 };

/** Whether a later version says nothing broke since an earlier one: semver's caret, the rule ^earlier ranges follow. */
export function isSameLine(earlierVersion, laterVersion) {
  const [earlier, later] = [parseVersion(earlierVersion), parseVersion(laterVersion)];
  if (!earlier || !later || compareVersions(laterVersion, earlierVersion) <= 0) return false;
  if (earlier.majorNumber !== later.majorNumber) return false;
  if (earlier.majorNumber > 0) return true;
  if (earlier.minorNumber !== later.minorNumber) return false;
  // ^0.0.3 takes only 0.0.3, so any newer 0.0.x already says it breaks.
  return earlier.minorNumber > 0;
}

/** The version a change that breaks games should carry after an earlier one. */
export function breakingVersionAfter(earlierVersion) {
  const { majorNumber, minorNumber, patchNumber } = parseVersion(earlierVersion);
  if (majorNumber > 0) return `${majorNumber + 1}.0.0`;
  return minorNumber > 0 ? `0.${minorNumber + 1}.0` : `0.0.${patchNumber + 1}`;
}

// ---- Whether code parses ----

/** The paths of code a browser or a game server runs: what codeParseProblem reads. */
export const PARSED_CODE_PATH = /\.(m?js|cjs)$/i;

/**
 * Why a JavaScript file doesn't parse, or null when it does: { path, line_number, column_number, message }. A .mjs
 * is a module and a .cjs a script; a .js parses as either. Only the syntax is read, never run: a file that doesn't
 * parse fails as it loads, in every browser, so a piece version with one breaks every game that takes it.
 */
export function codeParseProblem(path, text) {
  if (!PARSED_CODE_PATH.test(path)) return null;
  const sourceTypes = /\.mjs$/i.test(path) ? ["module"] : /\.cjs$/i.test(path) ? ["script"] : ["module", "script"];
  let firstError = null;
  for (const sourceType of sourceTypes) {
    try {
      parseJavaScript(text, { ecmaVersion: "latest", sourceType, allowHashBang: true });
      return null;
    } catch (error) {
      firstError ??= error;
    }
  }
  const lineNumber = firstError?.loc?.line ?? null;
  const columnNumber = firstError?.loc ? firstError.loc.column + 1 : null;
  const reason = String(firstError?.message ?? "It isn't JavaScript.").replace(/\s*\(\d+:\d+\)$/, "");
  return { path, line_number: lineNumber, column_number: columnNumber, message: `${path} doesn't parse${lineNumber ? ` at line ${lineNumber}, column ${columnNumber}` : ""}: ${reason}.` };
}

// ---- What a module exports ----

/** The names a binding pattern declares: const { a, b: [c] } = … declares a and c. */
function patternNames(pattern, names) {
  if (!pattern) return;
  if (pattern.type === "Identifier") names.push(pattern.name);
  else if (pattern.type === "ObjectPattern") for (const property of pattern.properties) patternNames(property.type === "RestElement" ? property.argument : property.value, names);
  else if (pattern.type === "ArrayPattern") for (const element of pattern.elements) patternNames(element, names);
  else if (pattern.type === "RestElement") patternNames(pattern.argument, names);
  else if (pattern.type === "AssignmentPattern") patternNames(pattern.left, names);
}

const exportedName = (node) => (node.type === "Identifier" ? node.name : String(node.value));

/** What a module exports by name, and the modules it passes on whole (export * from …); null when it isn't a module acorn reads. */
export function moduleExports(text) {
  let tree;
  try {
    tree = parseJavaScript(text, { ecmaVersion: "latest", sourceType: "module" });
  } catch {
    return null;
  }
  const names = [];
  const passedOnModules = [];
  for (const node of tree.body) {
    if (node.type === "ExportDefaultDeclaration") names.push("default");
    else if (node.type === "ExportAllDeclaration") {
      if (node.exported) names.push(exportedName(node.exported));
      else passedOnModules.push(node.source.value);
    } else if (node.type === "ExportNamedDeclaration") {
      if (node.declaration?.type === "VariableDeclaration") for (const declarator of node.declaration.declarations) patternNames(declarator.id, names);
      else if (node.declaration?.id) names.push(node.declaration.id.name);
      for (const specifier of node.specifiers) names.push(exportedName(specifier.exported));
    }
  }
  return { names, passedOnModules };
}

/** A relative module's path inside the piece, from the file importing it; null when it leaves the piece. */
function resolveRelative(fromPath, modulePath) {
  const parts = fromPath.split("/").slice(0, -1);
  for (const part of modulePath.split("/")) {
    if (part === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else if (part !== ".") parts.push(part);
  }
  return parts.join("/");
}

/**
 * Every name a piece's entry file gives a game, following the piece's own files it passes on whole. Null when that
 * can't be known for sure: the entry isn't JavaScript, a file can't be read or parsed, it passes on another piece or
 * a library whole, or it's past the reading limits. readText(path) answers a file's text, or null.
 */
export async function entryExportNames(entryPath, readText) {
  if (!entryPath || !/\.m?js$/.test(entryPath)) return null;
  const names = new Set();
  const seenPaths = new Set();
  const waitingPaths = [entryPath];
  let totalSizeBytes = 0;
  while (waitingPaths.length) {
    const path = waitingPaths.shift();
    if (seenPaths.has(path)) continue;
    seenPaths.add(path);
    if (seenPaths.size > EXPORT_READING_LIMITS.maximumFileCount) return null;
    const text = await readText(path);
    if (text === null) return null;
    totalSizeBytes += text.length;
    if (totalSizeBytes > EXPORT_READING_LIMITS.maximumTotalSizeBytes) return null;
    const found = moduleExports(text);
    if (!found) return null;
    // export * passes on everything but the default, and only from the entry does a default reach the game.
    for (const name of found.names) if (name !== "default" || path === entryPath) names.add(name);
    for (const modulePath of found.passedOnModules) {
      const resolved = modulePath.startsWith("./") || modulePath.startsWith("../") ? resolveRelative(path, modulePath) : null;
      if (resolved === null) return null;
      waitingPaths.push(resolved);
    }
  }
  return [...names].sort();
}

// ---- Ranges ----

/** One alternative of a range as the stretch of versions it takes: low and high are { version, isIncluded }, null when open. */
function stretchOf(bounds) {
  let low = null;
  let high = null;
  const tighterLow = (bound) => !low || compareVersions(bound.version, low.version) > 0 || (compareVersions(bound.version, low.version) === 0 && !bound.isIncluded);
  const tighterHigh = (bound) => !high || compareVersions(bound.version, high.version) < 0 || (compareVersions(bound.version, high.version) === 0 && !bound.isIncluded);
  for (const { operator, version } of bounds) {
    if (operator === ">=" || operator === ">" || operator === "=") {
      const bound = { version, isIncluded: operator !== ">" };
      if (tighterLow(bound)) low = bound;
    }
    if (operator === "<=" || operator === "<" || operator === "=") {
      const bound = { version, isIncluded: operator !== "<" };
      if (tighterHigh(bound)) high = bound;
    }
  }
  if (low && high) {
    const orderNumber = compareVersions(low.version, high.version);
    if (orderNumber > 0 || (orderNumber === 0 && !(low.isIncluded && high.isIncluded))) return null;
  }
  return { low, high };
}

/**
 * Whether every version an earlier range takes, a later one takes too. Versions are treated as never running out
 * between two others (there's always a 1.9.10 between 1.9.9 and 1.10.0), so a gap anywhere is a version refused.
 */
export function rangeTakesAll(laterRangeText, earlierRangeText) {
  const [earlier, later] = [parseRange(earlierRangeText), parseRange(laterRangeText)];
  if (!earlier || !later) return false;
  const laterStretches = later.map(stretchOf).filter(Boolean);
  return earlier.map(stretchOf).filter(Boolean).every((stretch) => isCovered(stretch, laterStretches));
}

/** Whether some stretches cover one: walks a frontier up from its low end, every version below it covered. */
function isCovered(stretch, stretches) {
  // The frontier: null is below every version; isIncluded says whether the frontier's own version is covered (or not needed).
  let frontier = stretch.low ? { version: stretch.low.version, isIncluded: !stretch.low.isIncluded } : null;
  const isDone = () => {
    if (frontier === "top") return true;
    if (!stretch.high || frontier === null) return false;
    const orderNumber = compareVersions(frontier.version, stretch.high.version);
    return orderNumber > 0 || (orderNumber === 0 && (frontier.isIncluded || !stretch.high.isIncluded));
  };
  for (let i = 0; i <= stretches.length; i++) {
    if (isDone()) return true;
    let reach = null;
    for (const candidate of stretches) {
      // It must start at or below the frontier, with nothing left between.
      const startsInTime = !candidate.low || (frontier !== null && (compareVersions(candidate.low.version, frontier.version) < 0 || (compareVersions(candidate.low.version, frontier.version) === 0 && (candidate.low.isIncluded || frontier.isIncluded))));
      if (!startsInTime) continue;
      const candidateReach = candidate.high ? { version: candidate.high.version, isIncluded: candidate.high.isIncluded } : "top";
      if (reach === "top" || candidateReach === "top") reach = "top";
      else if (!reach || compareVersions(candidateReach.version, reach.version) > 0 || (compareVersions(candidateReach.version, reach.version) === 0 && candidateReach.isIncluded)) reach = candidateReach;
    }
    if (!reach) return false;
    const isProgress = reach === "top" || frontier === null || compareVersions(reach.version, frontier.version) > 0 || (compareVersions(reach.version, frontier.version) === 0 && reach.isIncluded && !frontier.isIncluded);
    if (!isProgress) return false;
    frontier = reach;
  }
  return isDone();
}

// ---- The comparison ----

/**
 * What a later version takes away or changes that games built on the earlier one use, each a sentence; empty when
 * nothing. Each side is { statement, entry_export_names, server_entry_export_names }, a list of names or null when
 * not known (entryExportNames). Only the kinds a game holds and runs are read (CHECKED_KINDS).
 */
export function breakingChanges(earlier, later) {
  const [before, after] = [earlier.statement, later.statement];
  if (!CHECKED_KINDS.includes(before.kind)) return [];
  const changes = [];
  if (after.kind !== before.kind) changes.push(`it's a ${after.kind} now, not a ${before.kind}`);
  if (after.standard !== before.standard) changes.push(`it's built on ${after.standard ?? "no standard"} now, not ${before.standard ?? "no standard"}`);
  for (const [entryField, namesField, importer] of [["entry_path", "entry_export_names", "a game"], ["server_entry_path", "server_entry_export_names", "a game server"]]) {
    if (before[entryField] && !after[entryField]) {
      changes.push(`it has no ${entryField} for ${importer} to import any more`);
      continue;
    }
    const [namesBefore, namesAfter] = [earlier[namesField], later[namesField]];
    if (!namesBefore || !namesAfter) continue;
    const gone = namesBefore.filter((name) => !namesAfter.includes(name));
    if (gone.length) changes.push(`${importer} can't import ${listOf(gone)} from it any more`);
  }
  const settingsAfter = new Map(after.settings.map((setting) => [setting.name, setting]));
  for (const setting of before.settings) {
    const now = settingsAfter.get(setting.name);
    if (!now) changes.push(`the setting ${setting.name} is gone`);
    else if (now.value_kind !== setting.value_kind) changes.push(`the setting ${setting.name} takes a ${now.value_kind} now, not a ${setting.value_kind}`);
    else {
      if (setting.minimum_number !== null && now.minimum_number > setting.minimum_number) changes.push(`the setting ${setting.name} takes nothing under ${now.minimum_number} now, where it took down to ${setting.minimum_number}`);
      if (setting.maximum_number !== null && now.maximum_number < setting.maximum_number) changes.push(`the setting ${setting.name} takes nothing over ${now.maximum_number} now, where it took up to ${setting.maximum_number}`);
      if (setting.maximum_character_count !== null && now.maximum_character_count < setting.maximum_character_count) changes.push(`the setting ${setting.name} takes ${now.maximum_character_count} characters now, where it took ${setting.maximum_character_count}`);
      const goneChoices = (setting.choices ?? []).filter((choice) => !now.choices.includes(choice));
      if (goneChoices.length) changes.push(`the setting ${setting.name} doesn't take ${listOf(goneChoices)} any more`);
    }
  }
  const hooksAfter = new Map(after.hooks.map((hook) => [hook.name, hook]));
  for (const hook of before.hooks) {
    const now = hooksAfter.get(hook.name);
    if (!now) changes.push(`the hook ${hook.name} is gone`);
    else if (now.hook_kind !== hook.hook_kind) changes.push(`the hook ${hook.name} is a ${now.hook_kind} now, not a ${hook.hook_kind}`);
  }
  const needsBefore = new Map(before.needs.map((need) => [need.name, need]));
  for (const need of after.needs) {
    const then = needsBefore.get(need.name);
    if (!then) {
      // A new piece or library is brought by adding; an engine is one the game must already be on.
      if (need.kind === "engine") changes.push(`it needs the engine ${need.name} now`);
    } else if (then.kind !== need.kind) changes.push(`it needs ${need.name} as a ${need.kind} now, not a ${then.kind}`);
    else if (!rangeTakesAll(need.version_range, then.version_range)) changes.push(`it takes ${need.name} ${need.version_range} now, which leaves out versions ${then.version_range} took`);
  }
  if (FILE_KINDS.includes(before.kind)) {
    const pathsAfter = new Set([...after.file_paths, ...after.server_file_paths]);
    const gone = [...before.file_paths, ...before.server_file_paths].filter((path) => !pathsAfter.has(path));
    if (gone.length) changes.push(`${listOf(gone)} ${gone.length === 1 ? "is" : "are"} gone from its files`);
  }
  return changes;
}

/** A few names in a sentence: the first five, then how many more. */
function listOf(names) {
  const shown = names.slice(0, 5);
  const hiddenCount = names.length - shown.length;
  const joined = shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
  return hiddenCount ? `${shown.join(", ")} and ${hiddenCount} more` : joined;
}
