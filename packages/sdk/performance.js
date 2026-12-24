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

  // Frames: several callbacks in one frame share its timestamp, so a frame counts once.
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
    } else {
      var gapMs = timestampMs - lastFrameTimestampMs;
      if (gapMs >= limits.longFrameDurationMs) longFrameCount++;
      if (gapMs > 1000) {
        // A pause: the game stopped asking for frames for a while. Measuring starts again from here.
        windowStartTimestampMs = timestampMs;
        windowFrameCount = 0;
      } else {
        windowFrameCount++;
        var spanMs = timestampMs - windowStartTimestampMs;
        if (spanMs >= 1000) {
          frameRateSeconds[bucketOf((windowFrameCount * 1000) / spanMs)] += spanMs / 1000;
          measuredDurationMs += spanMs;
          measuredFrameCount += windowFrameCount;
          windowStartTimestampMs = timestampMs;
          windowFrameCount = 0;
        }
      }
    }
    lastFrameTimestampMs = timestampMs;
  }
  var originalRequestAnimationFrame = window.requestAnimationFrame;
  window.requestAnimationFrame = function requestAnimationFrame(callback) {
    if (typeof callback !== "function") return originalRequestAnimationFrame.call(window, callback);
    return originalRequestAnimationFrame.call(window, function (timestampMs) {
      onFrame(timestampMs);
      return callback(timestampMs);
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

  // The first draw, told as it happens. A game drawn with page elements alone has no canvas: it shows once the page loaded with something in it.
  var firstDrawTimer = setInterval(function () {
    var isShownWithoutCanvas = document.readyState === "complete" && !document.querySelector("canvas") && performance.now() > 2000 && document.body && document.body.innerText.trim().length > 0;
    if (drawn.firstDrawAtMs === null && !isShownWithoutCanvas) return;
    clearInterval(firstDrawTimer);
    send({ type: "zaisma:first-draw" });
  }, 250);

  var tickCount = 0;
  setInterval(function () {
    tickCount++;
    readMemory();
    send({ type: "zaisma:alive" });
    // The first report 10 seconds in, so a short play still sends one; then every 30 seconds.
    if (tickCount !== 2 && tickCount % Math.round(limits.reportIntervalSec / limits.aliveIntervalSec)) return;
    if (graphicsFamily === null) graphicsFamily = readGraphicsFamily();
    var loadingSec = loadingDurationSec();
    var frameSplit = readFrameSplit();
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
