// What each piece and the game's own code cost the game server (play-locally): its CPU, sampled every couple of milliseconds, and the
// memory it holds, both by whose file the running code is in. Zaisma's rooms measure each call's whole CPU but can't tell what's
// inside one (a Worker's clock stands still while it computes), so the split is measured here, on the developer's computer, and the
// upload command sends the last one with a version: Zaisma puts its shares on the CPU the live rooms really used.
import { readFileSync, realpathSync } from "node:fs";
import { Session } from "node:inspector";
import { dirname, sep } from "node:path";
import { pathToFileURL } from "node:url";

/** The part the game's own code counts as; every other part is a piece's name. */
export const GAME_OWN_PART_NAME = "game_own";
const SAMPLE_INTERVAL_MS = 2;
/** A memory sample each 32 KB given out: a room's state is far more. */
const MEMORY_SAMPLE_INTERVAL_BYTES = 32 * 1024;
const PIECE_PATH_PATTERN = /(?:^|\/)pieces\/(@[a-z0-9-]+\/[a-z0-9-]+)\//;

/**
 * Starts measuring the game server whose entry file is entryFile, before it loads. read() answers what's measured since:
 * { measuredCpuDurationMs, parts: [{ partName, cpuDurationMs, memorySizeBytes }] }, the most CPU first. Null where this Node can't.
 */
export function startServerCost(entryFile) {
  const session = new Session();
  const ask = (method, parameters) => {
    // The inspector answers these calls before they return.
    let answered = null, failure = null;
    session.post(method, parameters, (error, answer) => { failure = error; answered = answer; });
    if (failure) throw failure;
    return answered;
  };
  const realEntry = realpathSync(entryFile);
  const folderUrl = realEntry.endsWith(`${sep}index.js`) ? `${pathToFileURL(dirname(realEntry)).href}/` : pathToFileURL(realEntry).href;
  /** A bundled file's lines to the file each came from, as esbuild notes them above each ("// pieces/@zaisma/net/core.js"). */
  const sourcesByUrl = new Map();
  const sourcesOf = (url) => {
    if (!sourcesByUrl.has(url)) {
      const sources = [];
      try {
        readFileSync(new URL(url), "utf8").split("\n").forEach((line, lineIndex) => {
          if (/^\s*\/\/ [^ ]+\.[cm]?[jt]s$/.test(line)) sources.push({ lineIndex, path: line.trim().slice(3) });
        });
      } catch {
        // Changed or gone since it loaded: it's the game's own.
      }
      sourcesByUrl.set(url, sources);
    }
    return sourcesByUrl.get(url);
  };
  /** Whose code a frame is: a piece's name, the game's own, or null for what isn't the game server's. */
  const partOf = ({ url, lineNumber }) => {
    if (!url.startsWith(folderUrl)) return null;
    const path = decodeURIComponent(url.slice(folderUrl.length));
    const source = PIECE_PATH_PATTERN.test(path) ? path : (sourcesOf(url).findLast((each) => each.lineIndex <= lineNumber)?.path ?? path);
    return PIECE_PATH_PATTERN.exec(source)?.[1] ?? GAME_OWN_PART_NAME;
  };

  const cpuDurationsUs = new Map();
  const addCpu = (profile) => {
    // Native and built-in code (JSON, sorting, WebAssembly) goes to whoever called it, so each node takes its parent's part until it has its own.
    const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
    const parts = new Map();
    const visit = (node, callerPart) => {
      const part = partOf(node.callFrame) ?? callerPart;
      parts.set(node.id, part);
      for (const childId of node.children ?? []) visit(nodes.get(childId), part);
    };
    visit(profile.nodes[0], null);
    (profile.samples ?? []).forEach((nodeId, sampleIndex) => {
      const part = parts.get(nodeId);
      if (part) cpuDurationsUs.set(part, (cpuDurationsUs.get(part) ?? 0) + Math.max(0, profile.timeDeltas[sampleIndex] ?? 0));
    });
  };
  const memorySizes = () => {
    const sizesBytes = new Map();
    const visit = (node, callerPart) => {
      const part = partOf(node.callFrame) ?? callerPart;
      if (part && node.selfSize) sizesBytes.set(part, (sizesBytes.get(part) ?? 0) + node.selfSize);
      for (const child of node.children) visit(child, part);
    };
    visit(ask("HeapProfiler.getSamplingProfile").profile.head, null);
    return sizesBytes;
  };
  try {
    session.connect();
    ask("Profiler.enable");
    ask("Profiler.setSamplingInterval", { interval: SAMPLE_INTERVAL_MS * 1000 });
    ask("Profiler.start");
    ask("HeapProfiler.startSampling", { samplingInterval: MEMORY_SAMPLE_INTERVAL_BYTES });
  } catch {
    session.disconnect();
    return null;
  }
  let isStarting = false;
  /** Takes the samples so far, so they never pile up. */
  const take = () => {
    const { profile } = ask("Profiler.stop");
    if (!isStarting) addCpu(profile);
    ask("Profiler.start");
  };
  setInterval(take, 30_000).unref();
  return {
    /** A copy's start (its files loading, prepareCopy) is paid once, not by the hour played, so its CPU is left out between these two. */
    startingBegins: () => {
      if (isStarting) return;
      take();
      isStarting = true;
    },
    startingEnds: () => {
      if (!isStarting) return;
      take();
      isStarting = false;
    },
    read: () => {
      take();
      const sizesBytes = memorySizes();
      const parts = [...new Set([...cpuDurationsUs.keys(), ...sizesBytes.keys()])]
        .map((partName) => ({ partName, cpuDurationMs: (cpuDurationsUs.get(partName) ?? 0) / 1000, memorySizeBytes: Math.round(sizesBytes.get(partName) ?? 0) }))
        .sort((first, second) => second.cpuDurationMs - first.cpuDurationMs);
      return { measuredCpuDurationMs: parts.reduce((totalMs, part) => totalMs + part.cpuDurationMs, 0), parts };
    },
  };
}
