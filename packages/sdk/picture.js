/*
 * Report pictures. Zaisma adds this to every game page. When a player opens Report on the Zaisma
 * game page, the page asks for one picture of the game as it is right now: the game's biggest
 * canvas, copied straight after the game draws a frame (so WebGL games work too), shrunk and
 * handed back (unless it's all one color). Nothing is taken unless the Zaisma page asks, and nothing leaves the player's
 * browser unless they send the report with the picture. Games that don't draw on a canvas give
 * no picture.
 *
 * A live switch (a version published at once) reloads the game in front of its players, so the page holds the game's last
 * picture over the frame while the new version loads: asked for at the switch (zaisma:switch-picture-request), handed back
 * whole as an image, never sent anywhere. And every game page says once when its biggest canvas first shows a picture
 * (zaisma:drawn), or that it has none, so the page takes the held picture away as a cut. It also says once when anything at all
 * shows (zaisma:shown: a loading bar, a menu's words, the first frame), so the page takes the game's cover away from over it,
 * with is_loading while that's the game's loading screen, and once the game itself shows (zaisma:game-shown), so nothing Zaisma still has to
 * settle before a game is ever settled over one. Plain JavaScript, no dependencies, MIT licensed.
 */
(function () {
  "use strict";
  var site = typeof __ZAISMA_PICTURE__ === "object" && __ZAISMA_PICTURE__ ? __ZAISMA_PICTURE__.site : "";
  if (!site || window.parent === window) return;
  var MAXIMUM_SIDE_PIXEL_COUNT = 1280;
  /** The held picture is the game's own size, up to this: it stands in for the game for a second or two, full screen. */
  var MAXIMUM_SWITCH_SIDE_PIXEL_COUNT = 2560;
  /** How often the page is looked at for its first picture, and for how long; a page with no canvas after the wait says so. */
  var DRAWN_CHECK_INTERVAL_MS = 100;
  var DRAWN_CHECK_DURATION_MS = 30000;
  var NO_CANVAS_WAIT_MS = 1500;
  var waiting = [];
  var isSwitchPictureAsked = false;

  function biggestCanvas() {
    var best = null;
    var bestPixelCount = 0;
    var all = document.getElementsByTagName("canvas");
    for (var i = 0; i < all.length; i++) {
      var pixelCount = all[i].width * all[i].height;
      if (pixelCount > bestPixelCount && all[i].getClientRects().length) {
        best = all[i];
        bestPixelCount = pixelCount;
      }
    }
    return best;
  }

  /** A canvas of Zaisma's own, set apart so what the game keeps (performance.js) never counts it. */
  function makeOwnCanvas() {
    var canvas = document.createElement("canvas");
    canvas.isZaismaCanvas = true;
    return canvas;
  }

  // A canvas that's all one color (a title screen drawn in HTML over it, a game still loading) shows nothing worth sending.
  function blank(canvas, minimumLightnessRangeByte) {
    var small = makeOwnCanvas();
    small.width = 32;
    small.height = 18;
    var canvasContext = small.getContext("2d");
    canvasContext.drawImage(canvas, 0, 0, 32, 18);
    var pixelBytes = canvasContext.getImageData(0, 0, 32, 18).data;
    var darkestByte = 255, lightestByte = 0;
    for (var i = 0; i < pixelBytes.length; i += 4) {
      var lightnessByte = (pixelBytes[i] * 3 + pixelBytes[i + 1] * 6 + pixelBytes[i + 2]) / 10;
      if (lightnessByte < darkestByte) darkestByte = lightnessByte;
      if (lightnessByte > lightestByte) lightestByte = lightnessByte;
    }
    return lightestByte - darkestByte < (minimumLightnessRangeByte || 10);
  }

  function picture() {
    try {
      var from = biggestCanvas();
      if (!from) return null;
      var longestSidePixelCount = Math.max(from.width, from.height);
      var shrunkSidePixelCount = Math.min(longestSidePixelCount, MAXIMUM_SIDE_PIXEL_COUNT);
      var to = makeOwnCanvas();
      to.width = Math.max(1, Math.round((from.width * shrunkSidePixelCount) / longestSidePixelCount));
      to.height = Math.max(1, Math.round((from.height * shrunkSidePixelCount) / longestSidePixelCount));
      var canvasContext = to.getContext("2d");
      canvasContext.fillStyle = "#000";
      canvasContext.fillRect(0, 0, to.width, to.height);
      canvasContext.drawImage(from, 0, 0, to.width, to.height);
      return blank(to) ? null : to.toDataURL("image/jpeg", 0.8);
    } catch (error) {
      return null; // A canvas showing pictures from another site can't be copied.
    }
  }

  // The picture held over the frame through a switch: the biggest canvas at its own size, as an image the page draws.
  function answerSwitch() {
    isSwitchPictureAsked = false;
    var bitmap = null;
    try {
      var from = biggestCanvas();
      if (from && from.width > 0 && from.height > 0 && !blank(from, 3)) {
        var scaleNumber = Math.min(1, MAXIMUM_SWITCH_SIDE_PIXEL_COUNT / Math.max(from.width, from.height));
        var to = makeOwnCanvas();
        to.width = Math.max(1, Math.round(from.width * scaleNumber));
        to.height = Math.max(1, Math.round(from.height * scaleNumber));
        var canvasContext = to.getContext("2d");
        canvasContext.fillStyle = "#000";
        canvasContext.fillRect(0, 0, to.width, to.height);
        canvasContext.drawImage(from, 0, 0, to.width, to.height);
        bitmap = to;
      }
    } catch (error) {
      bitmap = null; // A canvas showing pictures from another site can't be copied.
    }
    if (!bitmap || typeof createImageBitmap !== "function") return window.parent.postMessage({ type: "zaisma:switch-picture", picture: null }, site);
    createImageBitmap(bitmap).then(
      function (picture) { window.parent.postMessage({ type: "zaisma:switch-picture", picture: picture }, site, [picture]); },
      function () { window.parent.postMessage({ type: "zaisma:switch-picture", picture: null }, site); },
    );
  }

  // Once, as the page starts: the first frame its biggest canvas shows anything (not one flat colour), or no canvas at all.
  var startedAtMs = Date.now();
  var lastDrawnCheckAtMs = 0;
  var isDrawnSaid = false;
  var isShownSaid = false;
  var isCanvasDrawn = false;
  function sayShown(isTimedOut) {
    if (isShownSaid) return;
    isShownSaid = true;
    window.parent.postMessage({ type: "zaisma:shown", is_loading: !isGameShowing(), is_timed_out: isTimedOut === true }, site);
  }
  // Whether something stands over an element's middle: a loading screen over a game that already draws under it. A part players see through doesn't.
  function isCovered(element) {
    var box = element.getBoundingClientRect();
    var over = document.elementFromPoint(Math.min(Math.max(box.left + box.width / 2, 0), innerWidth - 1), Math.min(Math.max(box.top + box.height / 2, 0), innerHeight - 1));
    for (; over && over !== element && !over.contains(element) && !element.contains(over); over = over.parentElement) {
      var style = getComputedStyle(over);
      var isSeeThrough = /^(transparent|rgba\(.*, ?0(\.[0-4]\d*)?\))$/.test(style.backgroundColor) && style.backgroundImage === "none";
      if (!isSeeThrough || /^(img|video)$/i.test(over.tagName)) return true;
    }
    return false;
  }
  // The game itself, not its loading screen: its canvas drawn with nothing over it, or a control to press.
  function isGameShowing() {
    if (!document.body) return false;
    var canvas = biggestCanvas();
    if (canvas && isCanvasDrawn && !isCovered(canvas)) return true;
    var controls = document.body.querySelectorAll("button, input, select, textarea, a[href]");
    for (var i = 0; i < controls.length && i < 50; i++) {
      var box = controls[i].getBoundingClientRect();
      if (box.width >= 16 && box.height >= 16 && (!controls[i].checkVisibility || controls[i].checkVisibility({ opacityProperty: true, visibilityProperty: true })) && !isCovered(controls[i])) return true;
    }
    return false;
  }
  var gameShownTimer = setInterval(function () {
    if (!isShownSaid || (!isGameShowing() && Date.now() - startedAtMs < DRAWN_CHECK_DURATION_MS)) return;
    clearInterval(gameShownTimer);
    window.parent.postMessage({ type: "zaisma:game-shown" }, site);
  }, DRAWN_CHECK_INTERVAL_MS);
  // Words, a picture or a control a player can see, outside the canvas: the game's own loading screen or menu.
  function isPageShowing() {
    if (!document.body) return false;
    if (document.body.innerText && document.body.innerText.trim()) return true;
    var parts = document.body.querySelectorAll("img, svg, video, progress, button, input");
    for (var i = 0; i < parts.length && i < 50; i++) {
      var box = parts[i].getBoundingClientRect();
      if (box.width >= 16 && box.height >= 4 && (!parts[i].checkVisibility || parts[i].checkVisibility({ opacityProperty: true, visibilityProperty: true }))) return true;
    }
    return false;
  }
  // Timed out, nothing was ever seen: a page still showing something else (its loading screen) said so already.
  function sayDrawn(isTimedOut) {
    sayShown(isTimedOut);
    isDrawnSaid = true;
    window.parent.postMessage({ type: "zaisma:drawn", is_timed_out: isTimedOut === true }, site);
  }
  function checkDrawn() {
    var nowMs = Date.now();
    if (isDrawnSaid || nowMs - lastDrawnCheckAtMs < DRAWN_CHECK_INTERVAL_MS) return;
    lastDrawnCheckAtMs = nowMs;
    if (!isShownSaid && isPageShowing()) sayShown();
    if (nowMs - startedAtMs > DRAWN_CHECK_DURATION_MS) return sayDrawn(true);
    var canvas = biggestCanvas();
    if (!canvas) {
      if (document.readyState === "complete" && nowMs - startedAtMs > NO_CANVAS_WAIT_MS && isPageShowing()) sayDrawn();
      return;
    }
    try {
      // A game may draw its first frames unseen (hidden while it gets ready): only a canvas players can see counts.
      var isSeen = canvas.checkVisibility ? canvas.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : getComputedStyle(canvas).visibility === "visible";
      if (isSeen && !blank(canvas, 3)) { isCanvasDrawn = true; sayDrawn(); }
    } catch (error) {
      isCanvasDrawn = true;
      sayDrawn();
    }
  }
  var drawnTimer = setInterval(function () {
    if (isDrawnSaid) return clearInterval(drawnTimer);
    // A page that draws no frames (no canvas, or a game drawing only as things change) is looked at here instead.
    if (Date.now() - lastDrawnCheckAtMs > DRAWN_CHECK_INTERVAL_MS * 3) checkDrawn();
  }, DRAWN_CHECK_INTERVAL_MS * 3);

  function answer() {
    if (isSwitchPictureAsked) answerSwitch();
    if (!isDrawnSaid) checkDrawn();
    if (!waiting.length) return;
    var pictureUrl = picture();
    waiting.splice(0).forEach(function (id) {
      window.parent.postMessage({ type: "zaisma:picture", id: id, picture: pictureUrl }, site);
    });
  }

  // Copy inside the game's own frame callback: after it has drawn, before the browser clears a WebGL canvas.
  var nativeFrame = window.requestAnimationFrame;
  if (nativeFrame) {
    window.requestAnimationFrame = function (callback) {
      return nativeFrame.call(window, function (frameTimeMs) {
        try {
          callback(frameTimeMs);
        } finally {
          answer();
        }
      });
    };
  }

  window.addEventListener("message", function (event) {
    if (event.origin !== site || event.source !== window.parent || !event.data) return;
    if (event.data.type === "zaisma:switch-picture-request") {
      isSwitchPictureAsked = true;
      setTimeout(function () {
        if (isSwitchPictureAsked) answerSwitch();
      }, 200);
      return;
    }
    if (event.data.type !== "zaisma:picture-request") return;
    var id = String(event.data.id);
    waiting.push(id);
    // A game that isn't drawing right now (paused, between turns) is copied straight away.
    setTimeout(function () {
      if (waiting.indexOf(id) !== -1) answer();
    }, 200);
  });
})();
