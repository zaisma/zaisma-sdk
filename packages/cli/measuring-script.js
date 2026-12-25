// Made by scripts/build-skill.mjs from packages/sdk/performance.js: never edit it by hand.
(() => {
  if (window.__zaismaFirstDraw) return;
  const state = { firstDrawAtMs: null, drawKind: null, isWebGpuAdapterMissing: false, memories: new Set() };
  window.__zaismaFirstDraw = state;
  const restorers = [];
  // isCanvasKnown: the draw call's context says its canvas; WebGPU's queue and WebGL 1's instancing extension don't.
  const wrap = (prototype, names, kind, isCanvasKnown = true) => {
    if (!prototype) return;
    for (const name of names) {
      const original = prototype[name];
      if (typeof original !== "function") continue;
      prototype[name] = function (...args) {
        const canvas = this && this.canvas;
        // Only a canvas in the page counts: engines test what they can do on canvases they never show.
        if (state.firstDrawAtMs === null && (!isCanvasKnown || (canvas && canvas.isConnected && canvas.width && canvas.height))) {
          state.firstDrawAtMs = performance.timeOrigin + performance.now();
          state.drawKind = kind;
          for (const restore of restorers) restore();
        }
        return original.apply(this, args);
      };
      restorers.push(() => { prototype[name] = original; });
    }
  };
  wrap(window.WebGLRenderingContext && WebGLRenderingContext.prototype, ["drawArrays", "drawElements"], "webgl");
  wrap(window.WebGL2RenderingContext && WebGL2RenderingContext.prototype, ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced", "drawRangeElements"], "webgl");
  wrap(window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype, ["drawImage", "fill", "fillRect", "fillText", "putImageData"], "2d");
  // macroquad and other WebGL 1 engines draw everything instanced, through an extension the page has no global for.
  const originalGetExtension = window.WebGLRenderingContext && WebGLRenderingContext.prototype.getExtension;
  if (originalGetExtension) {
    let isInstancingWrapped = false;
    WebGLRenderingContext.prototype.getExtension = function (name) {
      const extension = originalGetExtension.call(this, name);
      if (extension && !isInstancingWrapped && state.firstDrawAtMs === null && String(name).toLowerCase() === "angle_instanced_arrays") {
        isInstancingWrapped = true;
        wrap(Object.getPrototypeOf(extension), ["drawArraysInstancedANGLE", "drawElementsInstancedANGLE"], "webgl", false);
      }
      return extension;
    };
    restorers.push(() => { WebGLRenderingContext.prototype.getExtension = originalGetExtension; });
  }
  wrap(window.GPUQueue && GPUQueue.prototype, ["submit"], "webgpu", false);
  // A WebGPU game in a browser with no GPU asks for an adapter and gets none: say so, so a check can tell it from a broken game.
  const originalRequestAdapter = window.GPU && GPU.prototype.requestAdapter;
  if (originalRequestAdapter) {
    GPU.prototype.requestAdapter = function (...args) {
      return originalRequestAdapter.apply(this, args).then((adapter) => { if (!adapter) state.isWebGpuAdapterMissing = true; return adapter; });
    };
    restorers.push(() => { GPU.prototype.requestAdapter = originalRequestAdapter; });
  }
  if (!window.WebAssembly) return;
  const keep = (exports) => { for (const value of Object.values(exports || {})) if (value instanceof WebAssembly.Memory) state.memories.add(value); };
  const OriginalMemory = WebAssembly.Memory;
  WebAssembly.Memory = function Memory(descriptor) { const memory = new OriginalMemory(descriptor); state.memories.add(memory); return memory; };
  WebAssembly.Memory.prototype = OriginalMemory.prototype;
  for (const name of ["instantiate", "instantiateStreaming"]) {
    const original = WebAssembly[name];
    if (typeof original !== "function") continue;
    WebAssembly[name] = function (...args) {
      return original.apply(this, args).then((made) => { keep((made.instance || made).exports); return made; });
    };
  }
})();
/*
 * How the game runs for its players. Zaisma adds this to every game page at its public address unless the
 * developer turned the measuring off (performance_measuring_enabled), after the first-draw watch it shares with
 * Zaisma's Chrome check. It measures, and sends the Zaisma game page only, 10 seconds in and then every 30 seconds:
 *   - load time: from the page opening to its first draw on a visible canvas;
 *   - frame rate: seconds of visible play at each frame rate, counted from the game's own animation frames
 *     (requestAnimationFrame, wrapped: one timestamp check and a counter a frame, nothing else), and frames of
 *     50 ms or longer (stutter);
 *   - crashes: an uncaught error after which the game asks for no frame for 5 seconds while visible, and a
 *     WebGL context lost on a canvas in the page that the game didn't lose itself;
 *   - the moment the game first shows, as it happens, and, for the developer's own testing alone, an error's words;
 *   - what the game makes and hasn't let go of (textures, sounds, page elements, timers...), as counts: a game that keeps
 *     more of something the longer it's played is one a phone's browser closes. In the developer's own testing alone, and
 *     only when Zaisma's page asks, also where in the game's code the ones still kept were made;
 *   - script errors the game carried on after: the error's name (TypeError) and its place in the game's files, never its words;
 *   - the graphics chip's family (nvidia, intel, apple...), never the chip's own name, and peak memory where
 *     the browser tells it.
 * The Zaisma page adds it to its play reports as totals per game; nothing says who played. Every 5 seconds it
 * also says it's still answering, so the page can tell a frozen game. Plain JavaScript, no dependencies, MIT licensed.
 */
(function () {
  "use strict";
  var config = typeof __ZAISMA_PERFORMANCE__ === "object" && __ZAISMA_PERFORMANCE__ ? __ZAISMA_PERFORMANCE__ : null;
  if (!config || !config.site || window.parent === window || typeof window.requestAnimationFrame !== "function") return;
  var limits = config.limits;
  var buckets = config.frameRateBuckets;
  var drawn = window.__zaismaFirstDraw || { firstDrawAtMs: null, memories: null };
  var versionMatch = /\/_zaisma\/versions\/([a-z0-9_]+)\//.exec(location.pathname);

  // What's measured since the last report.
  var frameRateSeconds = [];
  var longFrameCount = 0;
  var measuredDurationMs = 0;
  var measuredFrameCount = 0;
  var crashKindCounts = {};
  var hasCrashed = false;
  var peakMemorySizeBytes = 0;
  var graphicsFamily = null;
  var firstContext = null;

  function resetCounts() {
    frameRateSeconds = [];
    for (var i = 0; i <= buckets.length; i++) frameRateSeconds.push(0);
    longFrameCount = 0;
    measuredDurationMs = 0;
    measuredFrameCount = 0;
    crashKindCounts = {};
  }
  resetCounts();

  // A frame rate's bucket. Screens refresh at the buckets' edges (30, 60, 120), so a frame a second of leeway
  // keeps a steady 60 measured as 59.8 in the 60 bucket.
  function bucketOf(framesPerSec) {
    var index = 0;
    while (index < buckets.length && framesPerSec >= buckets[index] - 1) index++;
    return index;
  }

  // Frames: several callbacks in one frame share its timestamp, so a frame counts once. A game that draws only when something changes
  // asks for its next frame late: that wait is its own doing, never slowness, so a second mostly spent on it isn't a frame rate.
  var frameEndedAtMs = 0;
  var isInFrame = false;
  var isNextFrameAsked = false;
  var idleMs = 0;
  var gapIdleMs = 0;
  var lastFrameTimestampMs = null;
  var windowStartTimestampMs = 0;
  var windowFrameCount = 0;
  var lastFrameSeenAtMs = 0;
  function onFrame(timestampMs) {
    if (typeof timestampMs !== "number") timestampMs = performance.now();
    if (timestampMs === lastFrameTimestampMs) return;
    lastFrameSeenAtMs = timestampMs;
    if (lastFrameTimestampMs === null || document.hidden) {
      windowStartTimestampMs = timestampMs;
      windowFrameCount = 0;
      idleMs = 0;
    } else {
      var gapMs = timestampMs - lastFrameTimestampMs;
      idleMs += gapIdleMs;
      if (gapMs >= limits.longFrameDurationMs && gapIdleMs < gapMs / 2) longFrameCount++;
      if (gapMs > 1000) {
        // A pause: the game stopped asking for frames for a while. Measuring starts again from here.
        windowStartTimestampMs = timestampMs;
        windowFrameCount = 0;
        idleMs = 0;
      } else {
        windowFrameCount++;
        var spanMs = timestampMs - windowStartTimestampMs;
        if (spanMs >= 1000) {
          if (idleMs < spanMs * 0.3) {
            frameRateSeconds[bucketOf((windowFrameCount * 1000) / spanMs)] += spanMs / 1000;
            measuredDurationMs += spanMs;
            measuredFrameCount += windowFrameCount;
          }
          windowStartTimestampMs = timestampMs;
          windowFrameCount = 0;
          idleMs = 0;
        }
      }
    }
    gapIdleMs = 0;
    lastFrameTimestampMs = timestampMs;
  }
  var askedInTimestampMs = null;
  var originalRequestAnimationFrame = window.requestAnimationFrame;
  window.requestAnimationFrame = function requestAnimationFrame(callback) {
    if (typeof callback !== "function") return originalRequestAnimationFrame.call(window, callback);
    if (!isNextFrameAsked) {
      isNextFrameAsked = true;
      if (!isInFrame && frameEndedAtMs) gapIdleMs = Math.max(0, performance.now() - frameEndedAtMs);
    }
    return originalRequestAnimationFrame.call(window, function (timestampMs) {
      onFrame(timestampMs);
      // The first of a frame's callbacks: the next ask is for the frame after.
      if (timestampMs !== askedInTimestampMs) {
        askedInTimestampMs = timestampMs;
        isNextFrameAsked = false;
      }
      isInFrame = true;
      try {
        return callback(timestampMs);
      } finally {
        isInFrame = false;
        frameEndedAtMs = performance.now();
      }
    });
  };
  // Hidden time isn't play: the next frame after it starts measuring afresh.
  document.addEventListener("visibilitychange", function () {
    lastFrameTimestampMs = null;
  });

  function crash(kind) {
    if (hasCrashed) return;
    hasCrashed = true;
    crashKindCounts[kind] = 1;
  }

  /* ---- What the game keeps ---- */

  // Made, less what it let go of or the browser collected. One small note a thing made, nothing a frame; a browser that can't say what it
  // collected (no FinalizationRegistry) isn't counted, since a thing dropped would look kept for good.
  var keptCounts = {};
  var isTracingPlaces = config.isTracingPlaces === true;
  var tracedInWindowCount = 0;
  var placeCounts = new Map();
  var keptNotes = new WeakMap();
  var collected = typeof FinalizationRegistry === "function" ? new FinalizationRegistry(letGo) : null;
  function letGo(note) {
    if (!note || note.isOver) return;
    note.isOver = true;
    keptCounts[note.keptKind]--;
    if (note.placeKey) {
      var left = (placeCounts.get(note.placeKey) || 1) - 1;
      if (left > 0) placeCounts.set(note.placeKey, left);
      else placeCounts.delete(note.placeKey);
    }
  }
  function noteOf(keptKind) {
    var note = { keptKind: keptKind, placeKey: null, isOver: false };
    keptCounts[keptKind] = (keptCounts[keptKind] || 0) + 1;
    // In testing only: a stack is far dearer than a count, so at most 200 a second.
    if (isTracingPlaces && tracedInWindowCount < 1000) {
      tracedInWindowCount++;
      note.placeKey = keptKind + "\n" + placesOfStack(stackNow()).slice(0, 4).join("\n");
      if (placeCounts.has(note.placeKey) || placeCounts.size < 2000) placeCounts.set(note.placeKey, (placeCounts.get(note.placeKey) || 0) + 1);
      else note.placeKey = null;
    }
    return note;
  }
  function keep(keptKind, made) {
    if (!collected || !made || (typeof made !== "object" && typeof made !== "function") || keptNotes.has(made)) return made;
    var note = noteOf(keptKind);
    keptNotes.set(made, note);
    collected.register(made, note);
    return made;
  }
  /** Calls the browser's own first and lets nothing of ours reach the game: a count that fails is only a count missed. */
  function wrapMethod(owner, methodName, after) {
    var original = owner && owner[methodName];
    if (typeof original !== "function") return;
    try {
      owner[methodName] = function () {
        var answer = original.apply(this, arguments);
        try { var changed = after(this, arguments, answer); if (changed !== undefined) return changed; } catch (error) {}
        return answer;
      };
    } catch (error) {}
  }
  function countMade(ownerName, methodName, keptKind) {
    wrapMethod(window[ownerName] && window[ownerName].prototype, methodName, function (_owner, _given, made) { keep(keptKind, made); });
  }
  function countLetGo(ownerName, methodName, isGiven) {
    wrapMethod(window[ownerName] && window[ownerName].prototype, methodName, function (owner, given) { letGo(keptNotes.get(isGiven ? given[0] : owner)); });
  }
  ["WebGLRenderingContext", "WebGL2RenderingContext"].forEach(function (contextName) {
    countMade(contextName, "createTexture", "textures");
    countLetGo(contextName, "deleteTexture", true);
    countMade(contextName, "createRenderbuffer", "textures");
    countLetGo(contextName, "deleteRenderbuffer", true);
    countMade(contextName, "createBuffer", "mesh_buffers");
    countLetGo(contextName, "deleteBuffer", true);
  });
  countMade("GPUDevice", "createTexture", "textures");
  countLetGo("GPUTexture", "destroy", false);
  countMade("GPUDevice", "createBuffer", "mesh_buffers");
  countLetGo("GPUBuffer", "destroy", false);
  // Decoded pictures, and sounds with the nodes that play them. A promise's own failure stays the game's to hear.
  var keepWhenMade = function (keptKind) {
    return function (_owner, _given, promise) {
      if (promise && typeof promise.then === "function") return promise.then(function (made) { return keep(keptKind, made); });
    };
  };
  wrapMethod(window, "createImageBitmap", keepWhenMade("pictures"));
  countLetGo("ImageBitmap", "close", false);
  wrapMethod(window.BaseAudioContext && window.BaseAudioContext.prototype, "decodeAudioData", keepWhenMade("sounds"));
  countMade("BaseAudioContext", "createBuffer", "sounds");
  ["createBufferSource", "createGain", "createPanner", "createStereoPanner", "createBiquadFilter", "createOscillator"].forEach(function (methodName) { countMade("BaseAudioContext", methodName, "sound_nodes"); });
  // Repeating timers still running. This file's own use the browser's setInterval, taken before.
  var ownSetInterval = setInterval;
  var ownSetTimeout = setTimeout;
  var timerNotes = new Map();
  wrapMethod(window, "setInterval", function (_owner, _given, timerNumber) { timerNotes.set(timerNumber, noteOf("timers")); });
  // Either call stops either kind of timer.
  ["clearInterval", "clearTimeout"].forEach(function (methodName) {
    wrapMethod(window, methodName, function (_owner, given) {
      if (!timerNotes.has(given[0])) return;
      letGo(timerNotes.get(given[0]));
      timerNotes.delete(given[0]);
    });
  });

  // These have no way to be let go of but the browser's clean-up, and until one comes, what a game dropped looks kept. So they're told as
  // they were after the last whole clean-up, never as they stand. A small clean-up takes only what's new, so what shows a whole one is an
  // object of ours that outlived another before it was dropped.
  var CLEARED_BY_BROWSER = ["canvases", "sounds", "sound_nodes", "script_memory"];
  var leftAmounts = null;
  var heldObject = {}, isHeldOld = false, isOldDropped = false;
  var cleaned = typeof FinalizationRegistry === "function" ? new FinalizationRegistry(function (age) {
    if (age === "new") {
      isHeldOld = true;
      cleaned.register({}, "new");
    } else {
      isOldDropped = false;
      // A moment later, once what else went in the same clean-up is counted out.
      ownSetTimeout(function () {
        leftAmounts = {};
        CLEARED_BY_BROWSER.forEach(function (keptKind) { if (keptCounts[keptKind] !== undefined) leftAmounts[keptKind] = Math.max(0, keptCounts[keptKind]); });
        if (performance.memory && performance.memory.usedJSHeapSize) leftAmounts.script_memory = performance.memory.usedJSHeapSize;
      }, 500);
    }
    if (isHeldOld && !isOldDropped) {
      cleaned.register(heldObject, "old");
      heldObject = {};
      isHeldOld = false;
      isOldDropped = true;
    }
  }) : null;
  if (cleaned) cleaned.register({}, "new");

  // Where a line of a stack is: the game's file as it's named in the game's folder, line and column.
  var stackLinePattern = /^\s*(?:at (?:async )?(?:(.*?) \()?|(?:(.*?)@)?)(https?:\/\/[^\s()]+?):(\d+):(\d+)\)?\s*$/;
  var isOwnFile = /(^|\/)_zaisma\/[a-z-]+\.js$/;
  function fileOf(url) {
    var path = String(url).split(/[?#]/)[0];
    var inVersion = /\/_zaisma\/versions\/[a-z0-9_]+\/(.*)$/.exec(path);
    if (inVersion) path = inVersion[1];
    else if (path.indexOf(location.origin + "/") === 0) path = path.slice(location.origin.length + 1);
    try { path = decodeURIComponent(path); } catch (error) {}
    return path === "" || path.slice(-1) === "/" ? path + "index.html" : path;
  }
  function stackNow() {
    var kept = Error.stackTraceLimit;
    try { Error.stackTraceLimit = 20; } catch (error) {}
    var stack = new Error().stack;
    try { Error.stackTraceLimit = kept; } catch (error) {}
    return stack;
  }
  function framesOfStack(stack) {
    return String(stack || "").split("\n").slice(0, 24).map(function (line) {
      var match = stackLinePattern.exec(line);
      return match ? { functionName: (match[1] || match[2] || "").slice(0, 60), file: fileOf(match[3]), lineNumber: match[4], columnNumber: match[5] } : null;
    }).filter(function (frame) { return frame && !isOwnFile.test(frame.file); });
  }
  function placesOfStack(stack) {
    return framesOfStack(stack).map(function (frame) {
      var place = frame.file + ":" + frame.lineNumber + ":" + frame.columnNumber;
      return (frame.functionName ? frame.functionName + " (" + place + ")" : place).slice(0, 160);
    });
  }

  function readKept() {
    var amounts = {};
    for (var keptKind in keptCounts) amounts[keptKind] = Math.max(0, keptCounts[keptKind]);
    amounts.page_elements = document.getElementsByTagName("*").length;
    if (performance.memory && performance.memory.usedJSHeapSize) amounts.script_memory = performance.memory.usedJSHeapSize;
    // The match test clears up before each reading itself.
    if (config.isMemoryCleaned !== true) CLEARED_BY_BROWSER.forEach(function (keptKind) {
      if (leftAmounts && leftAmounts[keptKind] !== undefined) amounts[keptKind] = leftAmounts[keptKind];
      else delete amounts[keptKind];
    });
    if (drawn.memories && (drawn.memories.size || drawn.memories.length)) {
      amounts.webassembly_memory = 0;
      drawn.memories.forEach(function (memory) { amounts.webassembly_memory += memory.buffer.byteLength; });
    }
    return amounts;
  }
  // The places holding the most of each kind, one a kind, so a kind that's growing always shows where.
  function readKeptPlaces() {
    var most = {};
    placeCounts.forEach(function (keptCount, placeKey) {
      var parts = placeKey.split("\n");
      if (parts[1] && (!most[parts[0]] || most[parts[0]].kept_count < keptCount)) most[parts[0]] = { kept_kind: parts[0], kept_count: keptCount, place_texts: parts.slice(1) };
    });
    return Object.keys(most).map(function (keptKind) { return most[keptKind]; }).sort(function (first, second) { return second.kept_count - first.kept_count; }).slice(0, 6);
  }
  // Only Zaisma's page around the game asks, and only in a play in testing.
  window.addEventListener("message", function (event) {
    if (event.source === window.parent && event.origin === config.site && event.data && event.data.type === "zaisma:trace-kept-things") isTracingPlaces = true;
  });

  /* ---- Errors the game carries on after ---- */

  // By name and place since the last report: at most 5 different ones, so a game that throws each frame costs a count.
  var scriptErrors = new Map();
  function countScriptError(event) {
    var cause = event && (event.reason || event.error);
    var message = String((cause && cause.message) || (event && event.message) || "");
    // The browser's own remark on a layout that took two passes: nothing went wrong.
    if (/^ResizeObserver loop/.test(message)) return;
    var frame = framesOfStack(cause && cause.stack)[0];
    var place = frame ? frame.file + ":" + frame.lineNumber + ":" + frame.columnNumber : event && event.filename && /^https?:/.test(event.filename) ? fileOf(event.filename) + ":" + (event.lineno || 0) + ":" + (event.colno || 0) : null;
    // A browser extension's error isn't the game's.
    if (!place && /(extension|user-script):/.test(String((cause && cause.stack) || (event && event.filename) || ""))) return;
    var errorName = cause && typeof cause.name === "string" ? cause.name.slice(0, 40) : "other";
    var key = errorName + "\n" + (place || "");
    var known = scriptErrors.get(key);
    if (known) known.error_count++;
    else if (scriptErrors.size < 5) scriptErrors.set(key, { error_name: errorName, error_place: place, error_count: 1 });
  }

  // An uncaught error the game doesn't come back from: no frame for 5 seconds after it, while visible.
  var isErrorWatched = false;
  // The words go to Zaisma's page, which keeps them only for a play in testing (the developer's own, a tester's): never a player's.
  var toldErrorCount = 0;
  function tellError(event) {
    if (toldErrorCount >= 20) return;
    toldErrorCount++;
    var cause = event && (event.reason || event.error);
    var words = String((cause && cause.message) || (event && event.message) || cause || "error");
    var place = event && event.filename ? " (" + String(event.filename).split("/").pop().split("?")[0] + ":" + event.lineno + ")" : "";
    send({ type: "zaisma:game-error", errorText: (words.slice(0, 240) + place).slice(0, 300) });
  }
  function onError(event) {
    tellError(event);
    try { countScriptError(event); } catch (error) {}
    if (isErrorWatched || lastFrameTimestampMs === null) return;
    isErrorWatched = true;
    var errorAtMs = performance.now();
    setTimeout(function () {
      isErrorWatched = false;
      if (!document.hidden && lastFrameSeenAtMs <= errorAtMs) crash("error_stop");
    }, limits.errorStopAfterSec * 1000);
  }
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onError);

  // WebGL contexts: a lost one on a canvas in the page counts, unless the game lost it itself (WEBGL_lose_context,
  // as engines do when they clean up) or the page is hidden (phones drop contexts of pages in the background).
  var watchedCanvases = new WeakSet();
  var deliberateCanvases = new WeakSet();
  var loseExtensionCanvases = new WeakMap();
  var isLoseContextWrapped = false;
  var originalGetContext = window.HTMLCanvasElement && HTMLCanvasElement.prototype.getContext;
  if (originalGetContext) {
    HTMLCanvasElement.prototype.getContext = function getContext(contextKind) {
      var webglContext = originalGetContext.apply(this, arguments);
      if (webglContext && !this.isZaismaCanvas) keep("canvases", this);
      if (webglContext && !watchedCanvases.has(this) && /^(webgl|webgl2|experimental-webgl)$/.test(String(contextKind))) {
        watchedCanvases.add(this);
        watchContext(this, webglContext);
      }
      return webglContext;
    };
  }
  function watchContext(canvas, webglContext) {
    if (!firstContext) firstContext = webglContext;
    try {
      var loseExtension = WebGLRenderingContext.prototype.getExtension.call(webglContext, "WEBGL_lose_context");
      if (loseExtension) {
        loseExtensionCanvases.set(loseExtension, canvas);
        var prototype = Object.getPrototypeOf(loseExtension);
        if (!isLoseContextWrapped && typeof prototype.loseContext === "function") {
          isLoseContextWrapped = true;
          var originalLoseContext = prototype.loseContext;
          prototype.loseContext = function loseContext() {
            var lost = loseExtensionCanvases.get(this);
            if (lost) deliberateCanvases.add(lost);
            return originalLoseContext.apply(this, arguments);
          };
        }
      }
    } catch (error) {}
    canvas.addEventListener("webglcontextlost", function () {
      if (canvas.isConnected && !document.hidden && !deliberateCanvases.has(canvas)) crash("context_lost");
    });
  }

  // The graphics chip's family, matched here so its full name never leaves the frame. From the game's own WebGL
  // context when it has one, otherwise a tiny one of ours, made once and let go.
  function familyOf(rendererText) {
    var text = String(rendererText || "").toLowerCase();
    for (var i = 0; i < config.graphicsFamilyPatterns.length; i++) {
      if (new RegExp(config.graphicsFamilyPatterns[i][1]).test(text)) return config.graphicsFamilyPatterns[i][0];
    }
    return null;
  }
  function readGraphicsFamily() {
    var webglContext = firstContext;
    var ownCanvas = null;
    try {
      if (!webglContext || webglContext.isContextLost()) {
        ownCanvas = document.createElement("canvas");
        ownCanvas.width = ownCanvas.height = 1;
        webglContext = originalGetContext && originalGetContext.call(ownCanvas, "webgl");
      }
      if (!webglContext) return "unknown";
      var family = familyOf(webglContext.getParameter(webglContext.RENDERER)) || familyOf(webglContext.getParameter(webglContext.VENDOR));
      if (!family) {
        var debugRendererInfo = webglContext.getExtension("WEBGL_debug_renderer_info");
        if (debugRendererInfo) family = familyOf(webglContext.getParameter(debugRendererInfo.UNMASKED_RENDERER_WEBGL)) || familyOf(webglContext.getParameter(debugRendererInfo.UNMASKED_VENDOR_WEBGL)) || "other";
      }
      if (ownCanvas) {
        var lose = webglContext.getExtension("WEBGL_lose_context");
        if (lose) lose.loseContext();
      }
      return family || "unknown";
    } catch (error) {
      return "unknown";
    }
  }

  function readMemory() {
    var sizeBytes = performance.memory && performance.memory.usedJSHeapSize ? performance.memory.usedJSHeapSize : 0;
    if (drawn.memories) drawn.memories.forEach(function (memory) { sizeBytes += memory.buffer.byteLength; });
    if (sizeBytes > peakMemorySizeBytes) peakMemorySizeBytes = sizeBytes;
  }

  // When the game started loading: as the page opened, or, for a game opened in place from its start (start.js), as Play was pressed.
  var openedAtMs = typeof window.__zaismaOpenedAtMs === "number" ? window.__zaismaOpenedAtMs : performance.timeOrigin;
  function loadingDurationSec() {
    return drawn.firstDrawAtMs === null ? null : Math.round(Math.max(0, drawn.firstDrawAtMs - openedAtMs) / 100) / 10;
  }

  function send(message) {
    try {
      var isTooLong = function () { return JSON.stringify(message).length > limits.maximumGameReportSizeBytes; };
      // How the game ran matters more than which part took what.
      if (message.frame_split && message.frame_split.parts && isTooLong()) message.frame_split.parts = [];
      if (!isTooLong()) window.parent.postMessage(message, config.site);
    } catch (error) {}
  }

  /** Every part of the frame and what it took, by side: what Zaisma's page averages over the visit. */
  function partsOf(split) {
    var parts = [];
    var add = function (partSide, partName, durationMs) {
      if (typeof partName === "string" && typeof durationMs === "number" && durationMs >= 0 && parts.length < 24) parts.push({ part_side: partSide, part_name: partName, duration_ms: Math.round(durationMs * 100) / 100 });
    };
    add("processor", "whole_frame", split.processor_frame_duration_ms);
    if (split.graphics_timing_status === "measured") add("graphics_card", "whole_frame", split.graphics_frame_duration_ms);
    (Array.isArray(split.processor_parts) ? split.processor_parts : []).forEach(function (part) { add("processor", part.part_name, part.work_duration_ms); });
    (Array.isArray(split.graphics_parts) ? split.graphics_parts : []).forEach(function (part) { if (part.part_name !== "frame") add("graphics_card", part.part_name, part.graphics_duration_ms); });
    return parts;
  }

  function readFrameSplit() {
    try {
      var read = window[Symbol.for("zaisma.frame_split")];
      if (typeof read !== "function") return null;
      var split = read();
      if (!split || typeof split !== "object") return null;
      var findPart = function (list, partName, fieldName) {
        if (!Array.isArray(list)) return null;
        for (var i = 0; i < list.length; i++) if (list[i] && list[i].part_name === partName) return list[i][fieldName];
        return null;
      };
      return {
        picture_scale_pct: split.picture_scale_pct,
        graphics_kind: split.graphics_kind || "unknown",
        engine_version: split.engine_version || "",
        graphics_timing_status: split.graphics_timing_status || "unavailable",
        processor_frame_duration_ms: split.processor_frame_duration_ms || 0,
        graphics_frame_duration_ms: split.graphics_frame_duration_ms,
        world_graphics_duration_ms: findPart(split.graphics_parts, "world", "graphics_duration_ms"),
        lighting_graphics_duration_ms: findPart(split.graphics_parts, "lighting_and_shadows", "graphics_duration_ms"),
        finishing_graphics_duration_ms: findPart(split.graphics_parts, "effects_and_finishing", "graphics_duration_ms"),
        game_own_duration_ms: findPart(split.processor_parts, "game_own", "work_duration_ms") || 0,
        slowest_part: split.slowest ? split.slowest.part_name : "",
        worst_freeze_ms: split.worst_freeze ? split.worst_freeze.duration_ms : 0,
        worst_freeze_cause: split.worst_freeze ? split.worst_freeze.cause_kind : "",
        parts: partsOf(split),
        memory_clean_ups_per_min: split.memory_clean_up && split.memory_clean_up.status === "likely" ? split.memory_clean_up.clean_ups_per_min : null,
      };
    } catch (error) {
      return null;
    }
  }

  wrapMethod(window.OffscreenCanvas && window.OffscreenCanvas.prototype, "getContext", function (canvas, _given, madeContext) { if (madeContext) keep("canvases", canvas); });

  // The first draw, told as it happens. A game drawn with page elements alone has no canvas: it shows once the page loaded with something in it.
  var firstDrawTimer = ownSetInterval(function () {
    var isShownWithoutCanvas = document.readyState === "complete" && !document.querySelector("canvas") && performance.now() > 2000 && document.body && document.body.innerText.trim().length > 0;
    if (drawn.firstDrawAtMs === null && !isShownWithoutCanvas) return;
    clearInterval(firstDrawTimer);
    send({ type: "zaisma:first-draw" });
  }, 250);

  var tickCount = 0;
  ownSetInterval(function () {
    tickCount++;
    tracedInWindowCount = 0;
    readMemory();
    send({ type: "zaisma:alive" });
    // The first report 10 seconds in, so a short play still sends one; then every 30 seconds.
    if (tickCount !== 2 && tickCount % Math.round(limits.reportIntervalSec / limits.aliveIntervalSec)) return;
    if (graphicsFamily === null) graphicsFamily = readGraphicsFamily();
    var loadingSec = loadingDurationSec();
    var frameSplit = readFrameSplit();
    // Before how it ran, so the page reads both as one moment.
    try {
      send({ type: "zaisma:play-health", kept_amounts: readKept(), kept_places: isTracingPlaces ? readKeptPlaces() : [], script_errors: Array.from(scriptErrors.values()) });
    } catch (error) {}
    scriptErrors.clear();
    send({
      type: "zaisma:performance",
      version_id: versionMatch ? versionMatch[1] : null,
      graphics_family: graphicsFamily,
      loading_duration_sec: loadingSec,
      // Final once it drew, crashed, or waited as long as the Chrome check does: the page reports the play then.
      is_settled: loadingSec !== null || hasCrashed || performance.timeOrigin + performance.now() - openedAtMs >= limits.loadingGivenUpAfterSec * 1000,
      frame_rate_seconds: frameRateSeconds.map(function (seconds) { return Math.round(seconds); }),
      long_frame_count: longFrameCount,
      measured_duration_sec: Math.round(measuredDurationMs / 1000),
      average_frames_per_sec: measuredDurationMs > 0 ? Math.round((measuredFrameCount * 1000) / measuredDurationMs) : null,
      crash_kind_counts: crashKindCounts,
      peak_memory_size_bytes: peakMemorySizeBytes,
      frame_split: frameSplit,
    });
    resetCounts();
  }, limits.aliveIntervalSec * 1000);
})();
