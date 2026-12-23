/*
 * Game files start before Play. Zaisma's game page opens this, hidden, on the game's own address while a
 * player reads it (on computers, Android phones on Wi-Fi and iPhones, never with Data Saver), so the files the game
 * needed before its first frame are in the browser's cache for this game when the player taps Play. The
 * browser keeps each site's cache apart, which is why it runs here and not on zaisma.com. One file at a time,
 * at low priority, up to 100 MB, and nothing is kept but the cache. The page's query goes on to warm.json: an iPhone's asks for
 * only so much of a game (maximum_start_size_bytes), its code first. Plain JavaScript, no dependencies, MIT licensed.
 *
 * A file an update didn't change redirects to an address the browser already has. Safari reads its cache for a
 * redirect it kept, never for where a fresh one leads, so outside Chromium this first keeps the redirects, which
 * are small and hold no file: then the game's own requests find what's there.
 *
 * Safari also builds a 3D game's graphics programs slowly, the longest wait of a first visit. Its upload's check wrote
 * down which ones a game asks for as it starts (warm-programs.json): in Safari they're built here, in workers, so the
 * browser knows them when the game asks. Each is drawn with once, showing nothing, and none of the game's own code runs.
 */
(function () {
  "use strict";
  function keepRedirects(urls) {
    var nextIndex = 0;
    function keepNext() {
      if (nextIndex >= urls.length) return Promise.resolve();
      return fetch(urls[nextIndex++], { credentials: "same-origin", redirect: "manual", priority: "low" })
        .catch(function () {})
        .then(keepNext);
    }
    return Promise.all([keepNext(), keepNext(), keepNext(), keepNext(), keepNext(), keepNext()]);
  }
  var readList = function (response) {
    return response.ok ? response.json() : null;
  };
  /** Workers building side by side: a phone and its page keep the rest of their processor. */
  var TOUCH_WORKER_COUNT = 2;
  var COMPUTER_WORKER_COUNT = 4;
  /** Longest a page builds: a game this doesn't cover builds the rest as it loads. */
  var MAXIMUM_BUILD_DURATION_MS = 30000;
  /** How long it goes on once Play is pressed: a game asks for its first program a second or two after. */
  var PLAYED_BUILD_DURATION_MS = 1000;
  function toWorkerProgram(list, program) {
    var built = Object.assign({}, program.descriptor, { groupEntries: program.group_entries });
    ["vertex", "fragment", "compute"].forEach(function (stageName) {
      var stage = program[stageName];
      if (!stage) return;
      built[stageName] = Object.assign({}, stage.descriptor, { code: list.codes[stage.code_index] });
    });
    return built;
  }
  function buildPrograms(list, adapter) {
    // In the list's order: what the first picture waits for comes first.
    var waiting = list.programs.slice();
    // On a device asked for as the game asks for its own: for another, Safari turns a program into other words and builds it anew.
    var abilities = {
      featureNames: list.device_descriptor.requiredFeatures.filter(function (name) {
        return adapter.features.has(name);
      }),
      limits: list.device_descriptor.requiredLimits,
    };
    var workers = [];
    function stop() {
      waiting = [];
      workers.forEach(giveNext);
    }
    function giveNext(each) {
      if (each.isBuilding || document.hidden) return;
      var next = waiting.shift();
      if (!next) return each.worker.terminate();
      each.isBuilding = true;
      each.worker.postMessage({ program: toWorkerProgram(list, next) });
    }
    var workerCount = Math.min(waiting.length, navigator.maxTouchPoints > 0 ? TOUCH_WORKER_COUNT : COMPUTER_WORKER_COUNT);
    while (workers.length < workerCount) {
      (function (each) {
        each.worker.onmessage = function (event) {
          each.isBuilding = false;
          if (event.data.canBuild === false) waiting = [];
          giveNext(each);
        };
        each.worker.onerror = stop;
        each.worker.postMessage({ abilities: abilities });
        workers.push(each);
        giveNext(each);
      })({ worker: new Worker("warm-programs.js"), isBuilding: false });
    }
    // A page the player looks away from builds nothing until they're back.
    document.addEventListener("visibilitychange", function () {
      workers.forEach(giveNext);
    });
    // Play is pressed: these go on while the game's own code arrives, then the game builds what's left itself, and has
    // the processor for it.
    addEventListener("message", function (event) {
      if (event.source === parent && event.data && event.data.type === "zaisma:warm-played") setTimeout(stop, PLAYED_BUILD_DURATION_MS);
    });
    setTimeout(stop, MAXIMUM_BUILD_DURATION_MS);
  }
  if (navigator.gpu && typeof Worker === "function" && /^Apple/.test(navigator.vendor)) {
    var query = new URLSearchParams(location.search);
    query.delete("maximum_start_size_bytes");
    query.set("device_kind", navigator.maxTouchPoints > 0 ? "iphone" : "mac");
    Promise.all([fetch("warm-programs.json?" + query, { credentials: "same-origin" }).then(readList), navigator.gpu.requestAdapter()])
      .then(function (answers) {
        // A list that doesn't say what device its programs are for is an older check's: what's built from it is never found.
        if (answers[0] && answers[0].device_descriptor && answers[1]) buildPrograms(answers[0], answers[1]);
      })
      .catch(function () {});
  }
  var redirectsRead = navigator.userAgentData ? Promise.resolve(null) : fetch("warm-redirects.json", { credentials: "same-origin" }).then(readList).catch(function () {});
  Promise.all([fetch("warm.json" + location.search, { credentials: "same-origin" }).then(readList), redirectsRead])
    .then(function (lists) {
      var paths = lists[0] || [];
      var redirects = lists[1] || { start_file_urls: [], other_file_urls: [] };
      return keepRedirects(redirects.start_file_urls).then(function () {
        keepRedirects(redirects.other_file_urls);
        return paths.reduce(function (previous, path) {
          return previous.then(function () {
            return fetch(path, { credentials: "same-origin", priority: "low" })
              .then(function (response) {
                return response.body ? response.body.pipeTo(new WritableStream()) : undefined;
              })
              .catch(function () {});
          });
        }, Promise.resolve());
      });
    })
    .catch(function () {});
})();
