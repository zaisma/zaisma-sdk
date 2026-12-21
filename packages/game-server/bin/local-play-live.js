// The live look on the local bench (local-play.js): a saved file reaches the running game instead of reloading
// it. The bench puts a small script in every page of the game (_zaisma/live.js), which keeps one WebSocket to the
// game's own site (/_zaisma/live) and stands on the page as window.ZaismaLive, a link { listen(handler), report(body) }.
// A game drawn by @zaisma/engine joins that link by itself: a changed file's makers remake their things in place.
// A file nobody on the page takes swaps in place when it's one of the page's stylesheets, and reloads the game
// otherwise, as a change always has.
//
// A WebSocket and not an event stream: a browser keeps at most six plain connections to one site, across all its
// tabs, and a bench with a few players open would spend them all on listening.
//
// What goes to a page: { kind: "file_changed", url } and, asked for by the developer's AI through the bench's API
// (/bench/api/live/...), { kind: "take_pictures" | "measure" | "step_back", request_id, ... }. What comes back:
// { kind: "hello" | "joined" } (a page is here; an engine joined its link), { kind: "swapped" | "failed" |
// "stepped_back" | "reloading", ... } (what a change did), { kind: "pointed", thing } (Alt and a click) and the
// answers to what was asked, each with its request_id. A game's rules in Rust are built again by the bench when
// their source is saved (local-play.js); the rules.wasm that writes is a changed file like any other.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** How long a page has to answer what the developer's AI asked of it. */
const LIVE_ANSWER_TIMEOUT_MS = 10_000;
/** How many changes GET /bench/api/live answers: the latest. */
const KEPT_CHANGE_COUNT = 50;
/** The most a page's message may hold: eight pictures of 2048 pixels a side, as PNGs in base64. */
export const MAXIMUM_LIVE_MESSAGE_SIZE_BYTES = 96 * 1024 * 1024;

export const liveScriptSource = (benchOrigin) => `(${liveScript.toString()})(${JSON.stringify(benchOrigin)});\n`;

/** Runs in the game's page. Written in the oldest JavaScript a browser that can play takes, as the bench's other page scripts are. */
function liveScript(benchOrigin) {
  if (window.ZaismaLive) return;
  // A frame inside the game shares the game's link, so one page of a game keeps one connection.
  try {
    if (window.parent !== window && window.parent.ZaismaLive) {
      window.ZaismaLive = window.parent.ZaismaLive;
      return;
    }
  } catch (error) {
    // The page above is the bench's own, on another site: this page is the game's first.
  }
  var handlers = [];
  var unsent = [];
  var socket = null;
  // The room this player is in, as the bench's page tells it each second: a reload comes back into it, as a reload of
  // zaisma.com's game page does (its address keeps ?room=), instead of every player's game opening a room of its own at once.
  var roomCode = null;
  var roomHeard = null;
  addEventListener("message", function (event) {
    if (event.origin !== benchOrigin || !event.data || event.data.kind !== "zaisma-bench-room") return;
    roomCode = typeof event.data.roomCode === "string" && /^[A-Z0-9]{6}$/.test(event.data.roomCode) ? event.data.roomCode : null;
    if (roomHeard) roomHeard();
  });
  // Asks the bench's page for the room now (it may have joined within the last second), and reloads into it, or as it is with none.
  var reload = function () {
    var isDone = false;
    var go = function () {
      if (isDone) return;
      isDone = true;
      if (!roomCode) return location.reload();
      var address = new URL(location.href);
      address.searchParams.set("room", roomCode);
      location.replace(address.href);
    };
    roomHeard = go;
    setTimeout(go, 1500);
    try {
      window.top.postMessage({ kind: "zaisma-bench-room-ask" }, benchOrigin);
    } catch (error) {
      go();
    }
  };
  var report = function (body) {
    var text = JSON.stringify(body);
    if (socket && socket.readyState === 1) socket.send(text);
    else if (unsent.length < 50) unsent.push(text);
  };
  /** Loads a changed stylesheet beside the one the page has and drops the old one once the new one is in. */
  var swapStylesheet = function (url) {
    var links = document.querySelectorAll('link[rel~="stylesheet"]');
    for (var linkIndex = 0; linkIndex < links.length; linkIndex++) {
      var sheet = links[linkIndex];
      if (sheet.href.split("?")[0] !== url) continue;
      var fresh = sheet.cloneNode();
      fresh.href = url + "?live=" + Date.now();
      fresh.addEventListener("load", (function (old) { return function () { old.remove(); }; })(sheet), { once: true });
      fresh.addEventListener("error", (function (failed) { return function () { failed.remove(); }; })(fresh), { once: true });
      sheet.after(fresh);
      return true;
    }
    return false;
  };
  var take = function (event) {
    if (event.kind !== "file_changed") {
      if (handlers.length === 0 && event.request_id) report({ kind: "no_engine", request_id: event.request_id });
      handlers.slice().forEach(function (handler) { handler(event); });
      return Promise.resolve();
    }
    var url = new URL(event.url, location.href).href;
    var asked = handlers.slice();
    var ask = function (handlerIndex) {
      if (handlerIndex >= asked.length) return Promise.resolve(false);
      return Promise.resolve()
        .then(function () { return asked[handlerIndex]({ kind: "file_changed", url: url }); })
        .catch(function (error) { report({ kind: "failed", maker_name: null, message: String((error && error.message) || error) }); return false; })
        .then(function (isTaken) { return isTaken === true ? true : ask(handlerIndex + 1); });
    };
    return ask(0).then(function (isTaken) {
      if (isTaken) return;
      if (swapStylesheet(url)) return report({ kind: "swapped", maker_name: null, reason: "style", url: url });
      report({ kind: "reloading", url: url });
      reload();
    });
  };
  // One at a time, in the order they came: a file's change is taken before the next one is looked at.
  var lastTaken = Promise.resolve();
  var connect = function () {
    socket = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/_zaisma/live");
    socket.onopen = function () {
      report({ kind: "hello", has_engine: handlers.length > 0, is_blind: Boolean(window.ZaismaBlind && window.ZaismaBlind.isBlind) });
      unsent.splice(0).forEach(function (text) { socket.send(text); });
    };
    socket.onmessage = function (message) {
      var event = JSON.parse(message.data);
      lastTaken = lastTaken.then(function () { return take(event); }).catch(function () {});
    };
    // The bench stopped, or started again: ask again each second, quietly.
    socket.onclose = function () { setTimeout(connect, 1000); };
  };
  connect();
  // A blind player's page (_zaisma/blind.js) has no picture to take, so another page is asked first.
  if (window.ZaismaBlind) window.ZaismaBlind.listen(function (change) { report({ kind: "blind_set", is_blind: change.isBlind }); });
  window.ZaismaLive = {
    listen: function (handler) {
      handlers.push(handler);
      report({ kind: "joined" });
      return function () {
        var handlerIndex = handlers.indexOf(handler);
        if (handlerIndex !== -1) handlers.splice(handlerIndex, 1);
      };
    },
    report: report,
  };
}

/** A structured refusal of the bench's live API: its HTTP status, and the error it answers. */
export class LiveError extends Error {
  constructor(httpStatus, code, message, fix) {
    super(message);
    this.httpStatus = httpStatus;
    this.code = code;
    this.fix = fix;
  }
}

/**
 * The bench's side of the live look. `log` writes a line to the terminal and the bench's log; `picturesFolder` is
 * where the pictures a page takes are kept; `pathOf(url)` answers a page's address for a file as the file's path in
 * the game's folder. Answers { join, tellFiles, ask, takePictures, state }.
 */
export function createLiveLook({ log, picturesFolder, pathOf, now = () => Date.now() }) {
  /** Each open page of the game: its socket, whether an engine joined its link, and whether its player is blind. */
  const pages = new Map();
  /** What the developer's AI asked and no page has answered yet, by request_id. */
  const waiting = new Map();
  const changes = [];
  let requestNumber = 0;
  let changeNumber = 0;
  /** The reports already kept for the change under way: every open player's page says the same of it. */
  let keptOfChange = new Set();
  let pointedThing = null;
  let pointedAtMs = null;

  const keep = (change) => {
    const key = `${change.change_kind}|${change.maker_name}|${change.file_path}|${change.message}`;
    if (keptOfChange.has(key)) return false;
    keptOfChange.add(key);
    changes.push({ changed_at: new Date(now()).toISOString(), ...change });
    if (changes.length > KEPT_CHANGE_COUNT) changes.shift();
    return true;
  };

  function takeReport(socket, report) {
    const page = pages.get(socket);
    if (!page || typeof report !== "object" || report === null) return;
    if (report.kind === "hello") {
      page.hasEngine = report.has_engine === true;
      page.isBlind = report.is_blind === true;
    } else if (report.kind === "blind_set") page.isBlind = report.is_blind === true;
    else if (report.kind === "joined") page.hasEngine = true;
    else if (report.kind === "swapped") {
      const filePath = typeof report.url === "string" ? pathOf(report.url) : null;
      const makerName = typeof report.maker_name === "string" ? report.maker_name : null;
      // A change of rules says what the game kept and what started fresh, in the engine's own words.
      const message = report.reason === "rules" && typeof report.message === "string" ? report.message.slice(0, 4000) : null;
      if (keep({ change_kind: "swapped", maker_name: makerName, reason: String(report.reason ?? "code"), file_path: filePath, message })) log(message ?? `${makerName ?? filePath}: changed in the running game.`);
    } else if (report.kind === "failed") {
      const makerName = typeof report.maker_name === "string" ? report.maker_name : null;
      if (keep({ change_kind: "failed", maker_name: makerName, reason: null, file_path: null, message: String(report.message ?? "") })) log(`${makerName ?? "A change"} kept as it was: ${report.message}`);
    } else if (report.kind === "stepped_back") {
      keptOfChange = new Set();
      if (keep({ change_kind: "stepped_back", maker_name: String(report.maker_name ?? ""), reason: null, file_path: null, message: null })) log(`${report.maker_name}: stepped back to what it was.`);
    } else if (report.kind === "reloading") {
      const filePath = typeof report.url === "string" ? pathOf(report.url) : null;
      if (keep({ change_kind: "reloaded", maker_name: null, reason: null, file_path: filePath, message: null })) log(`${filePath ?? "A game file"} changed: the game reloads.`);
    } else if (report.kind === "pointed" && typeof report.thing === "object" && report.thing !== null) {
      pointedThing = report.thing;
      pointedAtMs = now();
      log(`Pointed at ${report.thing.maker_name ?? (report.thing.object_names ?? []).join(" > ") ?? "a thing"}: GET /bench/api/live says what made it.`);
    } else if (typeof report.request_id === "string") {
      const answer = waiting.get(report.request_id);
      if (!answer) return;
      waiting.delete(report.request_id);
      answer(report);
    }
  }

  /** Asks one open page with an engine, and answers what it reports back. */
  function ask(kind, given = {}) {
    if (pages.size === 0) throw new LiveError(409, "no_open_game", "No game is open on the bench to ask.", "Open the bench in a browser (POST /bench/api/open-players gives a url), press Play, then ask again.");
    const enginePages = [...pages.entries()].filter(([, page]) => page.hasEngine);
    const asked = enginePages.find(([, page]) => !page.isBlind) ?? enginePages[0];
    if (!asked) throw new LiveError(409, "no_engine", "The game that's open isn't drawn by @zaisma/engine, so it has nothing to answer with.", "Draw the game with @zaisma/engine (createEngine), or look at it with a clip: POST /bench/api/clips.");
    if (kind === "take_pictures" && asked[1].isBlind) throw new LiveError(409, "player_is_blind", "Every open player plays blind, so there's no picture to take.", "Show one first: PATCH /bench/api/open-players/<player_number> with is_blind false.");
    const requestId = `r${++requestNumber}`;
    return new Promise((done, failed) => {
      const timeoutId = setTimeout(() => {
        waiting.delete(requestId);
        failed(new LiveError(504, "no_answer", `The game didn't answer within ${LIVE_ANSWER_TIMEOUT_MS / 1000} seconds.`, "Bring the game's tab to the front and ask again."));
      }, LIVE_ANSWER_TIMEOUT_MS);
      waiting.set(requestId, (report) => {
        clearTimeout(timeoutId);
        if (report.kind === "no_engine") failed(new LiveError(409, "no_engine", "The game that's open isn't drawn by @zaisma/engine, so it has nothing to answer with.", "Draw the game with @zaisma/engine (createEngine), or look at it with a clip: POST /bench/api/clips."));
        else done(report);
      });
      asked[0].send(JSON.stringify({ kind, request_id: requestId, ...given }));
    });
  }

  return {
    /** A page of the game connected (the game site's /_zaisma/live). */
    join(socket) {
      pages.set(socket, { hasEngine: false, isBlind: false });
      socket.on("message", (received) => {
        try {
          takeReport(socket, JSON.parse(received.toString("utf8")));
        } catch {
          // A message that isn't JSON says nothing.
        }
      });
      socket.on("close", () => pages.delete(socket));
      socket.on("error", () => socket.terminate());
    },

    /** Files of the game changed: each open page hears which, by the address it loads them from. Answers false when no page is open to hear it. */
    tellFiles(urls) {
      if (pages.size === 0) return false;
      changeNumber += 1;
      keptOfChange = new Set();
      for (const url of urls) for (const socket of pages.keys()) socket.send(JSON.stringify({ kind: "file_changed", url, change_number: changeNumber }));
      return true;
    },

    ask,

    /** What building the game's rules again did (pieces/@zaisma/engine/rules/build.mjs's answer): a build that failed is kept with the compiler's own words. */
    noteRulesBuild(answer) {
      changeNumber += 1;
      keptOfChange = new Set();
      if (answer?.is_built === true) keep({ change_kind: "rules_built", maker_name: null, reason: "rules", file_path: "rules.wasm", message: null });
      else keep({ change_kind: "failed", maker_name: "The rules", reason: "rules", file_path: null, message: String(answer?.error?.message ?? "").slice(0, 8000) });
    },

    /** Pictures of a maker's thing, taken by the running game and kept as PNG files. Answers [{ side_name, picture_file }]. */
    async takePictures({ makerName, sideCount, sizePx, isAlone }) {
      const report = await ask("take_pictures", { maker_name: makerName, side_count: sideCount, size_px: sizePx, is_alone: isAlone });
      if (report.error) throw new LiveError(409, String(report.error.code ?? "not_taken"), String(report.error.message ?? "The game couldn't take the pictures."), String(report.error.fix ?? "GET /bench/api/live/measurements lists the game's makers."));
      mkdirSync(picturesFolder, { recursive: true });
      return (Array.isArray(report.pictures) ? report.pictures : []).map((picture) => {
        const pictureFile = join(picturesFolder, `${makerName}_${String(picture.side_name).replace(/[^a-z_]/g, "")}.png`);
        writeFileSync(pictureFile, Buffer.from(String(picture.data_url).split(",")[1] ?? "", "base64"));
        return { side_name: picture.side_name, picture_file: pictureFile };
      });
    },

    /** What GET /bench/api/live answers. */
    state() {
      const openPages = [...pages.values()];
      return {
        open_page_count: openPages.length,
        engine_page_count: openPages.filter((page) => page.hasEngine).length,
        // As the game answered it, with where its maker's file and the files it loads are in the game's folder.
        pointed_thing: pointedThing === null ? null : { ...pointedThing, source_path: typeof pointedThing.source_url === "string" ? pathOf(pointedThing.source_url) : null, file_paths: (Array.isArray(pointedThing.file_urls) ? pointedThing.file_urls : []).map((fileUrl) => pathOf(String(fileUrl))) },
        pointed_at: pointedAtMs === null ? null : new Date(pointedAtMs).toISOString(),
        changes: changes.slice(),
      };
    },

    close() {
      for (const socket of pages.keys()) socket.terminate();
      pages.clear();
    },
  };
}
