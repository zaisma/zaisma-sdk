// The bench's test hook (local-play.js), for the developer's AI and its scripts: what a player's game holds in its own
// frame, read on request. The bench puts this script in every page of the game (_zaisma/test-hook.js); Zaisma's own
// game servers never serve it. It keeps the game's last console lines and, when the bench's own page asks
// ({ kind: "zaisma-bench-inspect", requestId }, from the bench's origin alone), answers with them, the frame's
// localStorage and sessionStorage, and the names of its IndexedDB databases. Nothing goes anywhere unasked, and the
// frames stay apart as on Zaisma: the bench's page asks, the game's frame answers that page, and nothing else crosses.

/** How much the hook keeps and answers: the newest console lines, and each line and stored value cut to a length. */
export const TEST_HOOK_LIMITS = { keptConsoleLineCount: 500, maximumLineCharacterCount: 2000, maximumStoredValueCharacterCount: 100_000, maximumStoredKeyCount: 500 };

export const testHookScriptSource = (benchOrigin) => `(${testHookScript.toString()})(${JSON.stringify(benchOrigin)}, ${JSON.stringify(TEST_HOOK_LIMITS)});\n`;

/** Runs in the game's page. Written in the oldest JavaScript a browser that can play takes, as the bench's other page scripts are. */
function testHookScript(benchOrigin, limits) {
  if (window.zaismaBenchTestHook) return;
  window.zaismaBenchTestHook = true;
  var lines = [];
  var cut = function (text, maximumCount) {
    return text.length > maximumCount ? text.slice(0, maximumCount) + "…" : text;
  };
  var textOf = function (given) {
    if (typeof given === "string") return given;
    if (given instanceof Error) return given.stack || String(given);
    try {
      var json = JSON.stringify(given);
      return json === undefined ? String(given) : json;
    } catch (error) {
      return String(given);
    }
  };
  var keep = function (level, given) {
    var parts = [];
    for (var partIndex = 0; partIndex < given.length; partIndex++) parts.push(textOf(given[partIndex]));
    lines.push({ logged_at: new Date().toISOString(), level: level, text: cut(parts.join(" "), limits.maximumLineCharacterCount) });
    if (lines.length > limits.keptConsoleLineCount) lines.splice(0, lines.length - limits.keptConsoleLineCount);
  };
  ["log", "info", "warn", "error", "debug"].forEach(function (level) {
    var original = console[level];
    console[level] = function () {
      try {
        keep(level, arguments);
      } catch (error) {
        // Keeping a line never stops the game's own.
      }
      return original.apply(console, arguments);
    };
  });
  addEventListener("error", function (event) {
    keep("error", [event.error || event.message]);
  });
  addEventListener("unhandledrejection", function (event) {
    keep("error", ["Unhandled rejection:", event.reason]);
  });
  var storageOf = function (storage) {
    var entries = {};
    try {
      for (var keyIndex = 0; keyIndex < storage.length && keyIndex < limits.maximumStoredKeyCount; keyIndex++) {
        var key = storage.key(keyIndex);
        entries[key] = cut(storage.getItem(key) || "", limits.maximumStoredValueCharacterCount);
      }
    } catch (error) {
      return null;
    }
    return entries;
  };
  addEventListener("message", function (event) {
    if (event.origin !== benchOrigin || !event.data || event.data.kind !== "zaisma-bench-inspect" || typeof event.data.requestId !== "string") return;
    var requestId = event.data.requestId;
    var answer = function (databaseNames) {
      event.source.postMessage(
        {
          kind: "zaisma-bench-inspection",
          requestId: requestId,
          inspection: { page_url: location.href, local_storage: storageOf(localStorage), session_storage: storageOf(sessionStorage), indexed_db_names: databaseNames, console_lines: lines.slice() },
        },
        event.origin,
      );
    };
    var listing = window.indexedDB && indexedDB.databases ? indexedDB.databases() : null;
    if (!listing) return answer(null);
    listing.then(function (databases) { answer(databases.map(function (database) { return database.name; })); }, function () { answer(null); });
  });
}
