/*
 * The game view, inside every game's frame: while a game plays, it gets every input, as an app or a console game would. The browser keeps only the
 * player's ways out (Zaisma's guide key, holding Esc, closing the tab, the phone's own home gesture). Anything a website does with a press, a scroll or a
 * gesture that a game wouldn't is turned off here: zoom, highlighting text, the browser's menus, scrolling the page, its shortcuts (find, save, print,
 * bookmark, zoom, help), a mouse's side buttons going Back, middle-click autoscroll, dragging pictures and links, dropping a file to open it, iOS's
 * editing gestures, and keyboard focus (Tab hopping between the game's buttons and out of the game, focus rings, a text cursor over its words). Text fields keep all of theirs, a list or log the game scrolls itself still scrolls, and a game's own CSS and handlers always win
 * (these are the weakest rules on the page). Zaisma's page around the frame does the rest (apps/site/src/game-view.ts): full screen, the keyboard
 * held for the game, the screen kept awake, the leave check.
 *
 * A game turns any of these back on with Zaisma.page.setGameView (the SDK), which this hears as the zaisma:game-view event on the frame's own window.
 * When Zaisma's page focuses the frame, the focus goes on to the game's canvas, so an engine that listens there hears its first keys with no click.
 * The first press in the game tells the page (zaisma:first-press), so a game started without a press (a room link) still goes full screen on its first.
 * F8 marks a moment for feedback (zaisma:mark-key to the page), unless the game turns it off (markMomentEnabled).
 * The guide's key (the player's own: holding Esc by default, Shift Tab or F1) is caught here first, before any of the game's own code, whatever the
 * engine: the page says which it is (zaisma:guide-key). It's Zaisma's alone: no game can turn it off, and only the player changes it.
 * Its pulse (zaisma:pulse) tells the page the game's page still runs, so a game that hangs never holds the player's keys.
 * While one of Zaisma's sheets covers the game (zaisma:covered), a pointer the game holds is let go, so the sheet can be pressed.
 * A game that holds the mouse and draws its own pointer (@zaisma/input) says when that pointer is in Zaisma's corner and when it's
 * pressed there (zaisma:pointer-corner, with where it is, and zaisma:corner-press): the Z comes down with the pointer drawn over it, and a press opens
 * the guide, as the system's pointer would.
 * On a phone the page says how far the notch, the clock and the home bar reach into the frame (zaisma:safe-area): env(safe-area-inset-*) reads zero in
 * a frame, so it's rewritten in the game's own CSS to --zaisma-safe-area-top, -right, -bottom and -left, which hold the real distances.
 * Phones that joined the screen reach the game through window.zaismaPhoneLink, which Zaisma's page holds the link for (phone-link-bridge); a
 * page of the game's own shown on a phone talks back through window.zaismaScreenLink.
 * A camera reaches the game through window.zaismaCamera: Zaisma's page keeps the camera and hands over only movement (camera-keeper).
 * Plain JavaScript, no dependencies, MIT licensed.
 */
(function () {
  "use strict";
  var site = typeof __ZAISMA_GAME_VIEW__ === "object" && __ZAISMA_GAME_VIEW__ ? __ZAISMA_GAME_VIEW__.site : "";
  if (window.parent === window || window.__zaismaGameViewSet) return;
  window.__zaismaGameViewSet = true;
  var gameView = { zoomEnabled: false, textSelectionEnabled: false, browserMenuEnabled: false, pageScrollEnabled: false, browserShortcutsEnabled: false, dragEnabled: false, keyboardFocusEnabled: false, markMomentEnabled: true };
  var TEXT_FIELDS = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";
  var CONTROLS = TEXT_FIELDS + ", button, a[href], summary, [role='button']";
  var isIn = function (target, selector) { return Boolean(target && target.closest && target.closest(selector)); };
  var isTextField = function (target) { return isIn(target, TEXT_FIELDS); };

  // :where() weighs nothing, so any rule of the game's own wins.
  var style = document.createElement("style");
  style.setAttribute("data-zaisma", "game-view");
  var draw = function () {
    var rules = [":where(html, body) { overscroll-behavior: none; -webkit-tap-highlight-color: transparent; }"];
    if (!gameView.zoomEnabled) rules.push(":where(html) { touch-action: pan-x pan-y; }");
    if (!gameView.textSelectionEnabled) rules.push(":where(html) { -webkit-user-select: none; user-select: none; cursor: default; }");
    if (!gameView.keyboardFocusEnabled) rules.push(":where(:focus-visible) { outline: none; }");
    if (!gameView.browserMenuEnabled) rules.push(":where(html) { -webkit-touch-callout: none; }");
    if (!gameView.dragEnabled) rules.push(":where(img, a, svg, video, canvas) { -webkit-user-drag: none; }");
    rules.push(":where(" + TEXT_FIELDS + ") { -webkit-user-select: text; user-select: text; -webkit-touch-callout: default; cursor: auto; }");
    style.textContent = rules.join("\n");
  };
  draw();
  (document.head || document.documentElement).appendChild(style);

  // A list, a log or a menu the game scrolls itself: what's under the pointer or the focus that can still move that way.
  var canScrollInside = function (target, deltaX, deltaY) {
    for (var node = target && target.nodeType === 1 ? target : target && target.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
      var computed = getComputedStyle(node);
      if (deltaY && /(auto|scroll)/.test(computed.overflowY) && node.scrollHeight > node.clientHeight) return true;
      if (deltaX && /(auto|scroll)/.test(computed.overflowX) && node.scrollWidth > node.clientWidth) return true;
    }
    return false;
  };
  var stop = function (event) { if (event.cancelable) event.preventDefault(); };
  // Stopping the browser's own use of an input, after the game has heard it: engines skip an event something already stopped (Phaser's keyboard,
  // mouse and wheel do), so a stop that ran first took the arrow keys, Space and the wheel from them. As each event starts, a listener is added
  // last on the window, where it runs after every listener of the game's own (on its canvas, the document or the window); stopping the browser's
  // use works from there all the same. One the game stopped from going on is never stopped here, and its listener is dropped at the next.
  var afterGame = function (eventType, handler, options) {
    window.addEventListener(eventType, function (event) {
      var late = function (lateEvent) {
        window.removeEventListener(eventType, late, options);
        if (lateEvent === event) handler(event);
      };
      window.addEventListener(eventType, late, options);
    }, Object.assign({ capture: true }, options));
  };

  // Zoom: Safari's own gestures, and a trackpad's pinch, which is a wheel with Ctrl held.
  var stopZoom = function (event) { if (!gameView.zoomEnabled) stop(event); };
  document.addEventListener("gesturestart", stopZoom, { passive: false });
  document.addEventListener("gesturechange", stopZoom, { passive: false });
  // The wheel and a trackpad's two fingers scroll the game's page, and sideways swipe a Mac's Back: only what the game scrolls itself moves.
  afterGame("wheel", function (event) {
    if (event.ctrlKey) return stopZoom(event);
    if (!gameView.pageScrollEnabled && !canScrollInside(event.target, event.deltaX, event.deltaY)) stop(event);
  }, { passive: false });

  // Keys: the ones that scroll the page, and the browser's shortcuts. The game hears every one of them first; only the browser's own use is stopped.
  var SCROLL_KEYS = [" ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End"];
  var HELP_KEYS = ["F1", "F3", "F7"];
  // With Ctrl or Cmd: find, save, print, bookmark and zoom.
  var SHORTCUT_KEYS = ["f", "g", "s", "p", "d", "+", "=", "-", "_", "0"];
  // The guide's key, before everything else here and before the game's own code: this script is the first in the game's page, and a key reaches
  // the window's capture first, whatever the engine listens on (Unity and Godot exports listen on the window, the document or their canvas).
  // The page says which key is the player's (zaisma:guide-key, below).
  var playerGuideKey = "hold_escape";
  var guideKey = function () { return playerGuideKey; };
  var hasModifier = function (event) { return event.ctrlKey || event.altKey || event.metaKey; };
  var isGuideKeyHeld = false;
  var tellHold = function (isHeld) {
    if (isGuideKeyHeld === isHeld) return;
    isGuideKeyHeld = isHeld;
    if (site) window.parent.postMessage({ type: "zaisma:guide-key-hold", isHeld: isHeld }, site);
  };
  // Holding Esc: the game never hears Esc go down while it might still be a hold. Let go quickly (a tap), the game hears the whole press then,
  // down and up, at what had the focus, so its pause menu opens as it always did; held on, Zaisma's page fills the ring and opens the guide
  // at half a second, and the game hears nothing of it.
  var ESCAPE_TAP_MS = 450;
  var escapeDownAtMs = 0, escapeTarget = null, isPassingEscape = false;
  // A key event the game reads as a real one: its key, code and the old keyCode and which that older engines read.
  var keyEventOf = function (keyEventType, key, code, keyCodeNumber, init) {
    var keyEvent = new KeyboardEvent(keyEventType, Object.assign({ key: key, code: code, keyCode: keyCodeNumber, which: keyCodeNumber, bubbles: true, cancelable: true, composed: true }, init || {}));
    if (keyCodeNumber && keyEvent.keyCode !== keyCodeNumber) {
      try { Object.defineProperty(keyEvent, "keyCode", { get: function () { return keyCodeNumber; } }); Object.defineProperty(keyEvent, "which", { get: function () { return keyCodeNumber; } }); } catch (error) {}
    }
    return keyEvent;
  };
  // The old keyCode of a key's code, for the keys games read it for: letters, digits, arrows, F keys and the common ones.
  var NAMED_KEY_CODES = { Escape: 27, Enter: 13, NumpadEnter: 13, Space: 32, Tab: 9, Backspace: 8, ShiftLeft: 16, ShiftRight: 16, ControlLeft: 17, ControlRight: 17, AltLeft: 18, AltRight: 18, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46, Insert: 45, Home: 36, End: 35, PageUp: 33, PageDown: 34 };
  var keyCodeOf = function (code) {
    if (/^Key[A-Z]$/.test(code)) return code.charCodeAt(3);
    if (/^Digit[0-9]$/.test(code)) return 48 + Number(code.charAt(5));
    if (/^F([1-9]|1[0-2])$/.test(code)) return 111 + Number(code.slice(1));
    return NAMED_KEY_CODES[code] || 0;
  };
  var passEscape = function () {
    var target = escapeTarget && escapeTarget.isConnected ? escapeTarget : document.activeElement || document.body || document;
    isPassingEscape = true;
    try {
      target.dispatchEvent(keyEventOf("keydown", "Escape", "Escape", 27));
      target.dispatchEvent(keyEventOf("keyup", "Escape", "Escape", 27));
    } catch (error) {}
    isPassingEscape = false;
  };
  window.addEventListener("keydown", function (event) {
    if (isPassingEscape) return;
    var key = guideKey();
    if (key === "hold_escape" && event.key === "Escape" && !hasModifier(event)) {
      event.stopImmediatePropagation();
      stop(event);
      if (event.repeat || escapeDownAtMs) return;
      escapeDownAtMs = Date.now();
      escapeTarget = event.target;
      return tellHold(true);
    }
    // Shift Tab: the game never hears it (Shift alone still reaches it, so a sprint still runs). From wherever the game's focus is, it leaves
    // the game for the Z before it, a real key press that no game can fake, which opens the guide.
    if (key === "shift_tab" && event.key === "Tab" && event.shiftKey && !hasModifier(event)) {
      event.stopImmediatePropagation();
      if (document.activeElement && document.activeElement !== document.body && document.activeElement.blur) document.activeElement.blur();
      return;
    }
    if (key === "f1" && event.key === "F1" && !hasModifier(event)) {
      event.stopImmediatePropagation();
      stop(event);
      if (!event.repeat && site) window.parent.postMessage({ type: "zaisma:guide-key-press" }, site);
    }
  }, true);
  window.addEventListener("keyup", function (event) {
    if (isPassingEscape || event.key !== "Escape") return;
    if (escapeDownAtMs) {
      var heldMs = Date.now() - escapeDownAtMs;
      escapeDownAtMs = 0;
      event.stopImmediatePropagation();
      stop(event);
      if (heldMs < ESCAPE_TAP_MS) passEscape();
      escapeTarget = null;
    }
    tellHold(false);
  }, true);
  window.addEventListener("blur", function () { escapeDownAtMs = 0; escapeTarget = null; tellHold(false); });

  // A controller's Start (the standard layout's button 9) is the guide's too, held the half second Zaisma's page reads beside the game. The game
  // reads its controllers through getGamepads, so here Start reads as up while it's down; let go quickly (a tap), it reads as pressed for a
  // moment after, so the game's pause still opens; held on, the game never sees it.
  var START_BUTTON_INDEX = 9, START_TAP_MS = 450, START_PASS_MS = 120;
  var realGetGamepads = navigator.getGamepads && navigator.getGamepads.bind(navigator);
  if (realGetGamepads) {
    var startDownAtMs = {}, startPassUntilMs = {};
    var padWithStart = function (pad, isPressed) {
      var buttons = Array.prototype.slice.call(pad.buttons);
      buttons[START_BUTTON_INDEX] = { pressed: isPressed, touched: isPressed, value: isPressed ? 1 : 0 };
      return { id: pad.id, index: pad.index, connected: pad.connected, mapping: pad.mapping, timestamp: pad.timestamp, axes: pad.axes, buttons: buttons, vibrationActuator: pad.vibrationActuator, hapticActuators: pad.hapticActuators };
    };
    var readPads = function () {
      var pads = realGetGamepads(), nowMs = Date.now();
      return Array.prototype.map.call(pads, function (pad) {
        if (!pad || pad.mapping !== "standard" || !pad.buttons[START_BUTTON_INDEX]) return pad;
        if (pad.buttons[START_BUTTON_INDEX].pressed) {
          if (!startDownAtMs[pad.index]) startDownAtMs[pad.index] = nowMs;
          return padWithStart(pad, false);
        }
        if (startDownAtMs[pad.index]) {
          if (nowMs - startDownAtMs[pad.index] < START_TAP_MS) startPassUntilMs[pad.index] = nowMs + START_PASS_MS;
          startDownAtMs[pad.index] = 0;
        }
        return startPassUntilMs[pad.index] > nowMs ? padWithStart(pad, true) : pad;
      });
    };
    try { Object.defineProperty(navigator, "getGamepads", { value: readPads, configurable: true, writable: true }); } catch (error) {}
  }
  // Keys let go here that were never pressed here: their press came to Zaisma's page first, and is passed on (zaisma:key-pass).
  var pressedCodes = {}, unpressedKeyUpAtMs = {};
  window.addEventListener("keydown", function (event) { if (event.isTrusted) pressedCodes[event.code] = true; }, true);
  window.addEventListener("keyup", function (event) {
    if (!event.isTrusted) return;
    if (pressedCodes[event.code]) delete pressedCodes[event.code];
    else unpressedKeyUpAtMs[event.code] = Date.now();
  }, true);
  if (site) window.addEventListener("message", function (event) {
    var message = event.data;
    if (event.source !== window.parent || event.origin !== site || !message) return;
    // One of Zaisma's sheets opened over the game (the guide, buying, Report): the mouse is the player's again, so they can press it. A game
    // that holds the pointer (a shooter's aim) and has no pause menu of its own would keep it otherwise; it asks for it again on its next press.
    if (message.type === "zaisma:covered" && message.coveredBy === "sheet") { try { if (document.exitPointerLock) document.exitPointerLock(); } catch (error) {} return; }
    // A key pressed on Zaisma's page before the game had the keyboard: pressed here as well, so the game's first press is never lost.
    if (message.type === "zaisma:key-pass" && (message.keyEventType === "keydown" || message.keyEventType === "keyup") && typeof message.key === "string" && typeof message.code === "string" && message.key.length <= 30 && message.code.length <= 30) {
      var keyTarget = document.activeElement && document.activeElement !== document.documentElement ? document.activeElement : document.body || document;
      var pressKey = function (keyEventType) {
        try { keyTarget.dispatchEvent(keyEventOf(keyEventType, message.key, message.code, keyCodeOf(message.code), { location: Number(message.location) || 0, shiftKey: message.shiftKey === true })); } catch (error) {}
      };
      // A quick tap's let go can reach here before its press does: then the press is let go at once, so no key stays held.
      var isLetGo = message.keyEventType === "keydown" && Date.now() - (unpressedKeyUpAtMs[message.code] || 0) < 1000;
      pressKey(message.keyEventType);
      if (isLetGo) pressKey("keyup");
      delete unpressedKeyUpAtMs[message.code];
      return;
    }
    if (message.type !== "zaisma:guide-key") return;
    if (message.guideKey === "hold_escape" || message.guideKey === "shift_tab" || message.guideKey === "f1") playerGuideKey = message.guideKey;
  });

  afterGame("keydown", function (event) {
    var target = event.target;
    // Tab is the game's, never a hop between its buttons or out of it (Shift Tab too, unless it's the guide's key, above).
    if (event.key === "Tab" && !gameView.keyboardFocusEnabled && !hasModifier(event)) return stop(event);
    if (!gameView.pageScrollEnabled && SCROLL_KEYS.indexOf(event.key) !== -1 && !isIn(target, CONTROLS) && !canScrollInside(target, 1, 1)) stop(event);
    if (gameView.browserShortcutsEnabled) return;
    if (HELP_KEYS.indexOf(event.key) !== -1) return stop(event);
    if ((event.ctrlKey || event.metaKey) && !event.altKey && SHORTCUT_KEYS.indexOf(event.key.toLowerCase()) !== -1) return stop(event);
    if (isTextField(target)) return;
    // Firefox's quick find, and Alt alone showing its menu bar on Windows.
    if (event.key === "/" || event.key === "'" || event.key === "Alt") stop(event);
  });
  // F8 marks a moment for the player's feedback (apps/site/src/feedback.ts): the page takes the picture and says Marked. Nothing opens. A game that
  // needs F8 for itself turns it off (markMomentEnabled: false), and holding the Z still marks on a touch screen.
  window.addEventListener("keydown", function (event) {
    if (event.key !== "F8" || !gameView.markMomentEnabled || event.repeat || !site || isTextField(event.target)) return;
    stop(event);
    window.parent.postMessage({ type: "zaisma:mark-key" }, site);
  });
  afterGame("keyup", function (event) { if (!gameView.browserShortcutsEnabled && event.key === "Alt" && !isTextField(event.target)) stop(event); });

  // The mouse: its side buttons are the game's, never Back and Forward, and its middle button never starts autoscroll.
  var stopMouse = function (event) {
    if (!gameView.browserShortcutsEnabled && (event.button === 3 || event.button === 4)) stop(event);
    else if (!gameView.pageScrollEnabled && event.button === 1 && event.type === "mousedown" && !isTextField(event.target)) stop(event);
  };
  afterGame("mousedown", stopMouse);
  afterGame("mouseup", stopMouse);
  afterGame("auxclick", stopMouse);
  // The browser's own menu: a game's right click is the game's, and a game that draws its own menu has stopped this already.
  window.addEventListener("contextmenu", function (event) { if (!gameView.browserMenuEnabled && !isTextField(event.target)) stop(event); });

  // Text: a double tap and hold, and iOS's three-finger editing gestures (undo, copy, paste), never start editing outside a text field.
  document.addEventListener("selectstart", function (event) { if (!gameView.textSelectionEnabled && !isTextField(event.target)) stop(event); });
  window.addEventListener("touchstart", function (event) { if (!gameView.textSelectionEnabled && event.touches.length >= 3) stop(event); }, { passive: false });

  // Dragging: a picture or a link never lifts out of the game, and a file dropped on it never opens in its place, unless the game takes them itself.
  window.addEventListener("dragstart", function (event) {
    if (!gameView.dragEnabled && !isIn(event.target, "[draggable='true']") && !isTextField(event.target)) stop(event);
  });
  window.addEventListener("dragover", function (event) {
    if (gameView.dragEnabled || event.defaultPrevented) return;
    stop(event);
    if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
  });
  window.addEventListener("drop", function (event) { if (!gameView.dragEnabled && !event.defaultPrevented) stop(event); });

  // A controller is the game's, not the browser's pointer: Edge on Xbox, where the page asks for it.
  try { if ("gamepadInputEmulation" in navigator) navigator.gamepadInputEmulation = "gamepad"; } catch (error) {}

  window.addEventListener("zaisma:game-view", function (event) {
    var changes = event.detail;
    if (!changes || typeof changes !== "object") return;
    Object.keys(gameView).forEach(function (name) { if (typeof changes[name] === "boolean") gameView[name] = changes[name]; });
    draw();
  });

  // The keyboard on into the game itself. Zaisma's page focuses this frame as Play starts, which puts the keys on this page's body, and most engines
  // listen on their canvas (Bevy, Godot, macroquad): their first presses went nowhere until a click. Chrome refuses a game frame focusing itself
  // before the player touches it, and that stays so; once the page has given this frame the focus, moving it within the frame is allowed, so it
  // moves on here to the game's canvas, the biggest one, given a tabindex of -1 if it has none (focusable, never in Tab's order). Only from
  // nothing: whatever the game focused itself keeps the focus. A canvas the engine makes later (Phaser's, three.js's) gets it as it's added.
  var gameCanvas = function () {
    var canvases = document.getElementsByTagName("canvas"), biggest = null, biggestPixelCount = -1;
    for (var i = 0; i < canvases.length; i++) {
      var box = canvases[i].getBoundingClientRect(), pixelCount = box.width * box.height;
      if (pixelCount > biggestPixelCount) { biggest = canvases[i]; biggestPixelCount = pixelCount; }
    }
    return biggest;
  };
  // Whether there's nothing left to do: the keys are with the game already, or with a canvas now, or this frame hasn't the focus.
  var passFocus = function () {
    if (!document.hasFocus()) return true;
    var holder = document.activeElement;
    if (holder && holder !== document.body && holder !== document.documentElement) return true;
    var canvas = gameCanvas();
    if (!canvas) return false;
    if (!canvas.hasAttribute("tabindex")) canvas.setAttribute("tabindex", "-1");
    try { canvas.focus({ preventScroll: true }); } catch (error) {}
    return true;
  };
  var canvasWatch = null;
  var keepPassingFocus = function () {
    if (passFocus()) {
      if (canvasWatch) { canvasWatch.disconnect(); canvasWatch = null; }
      return;
    }
    if (canvasWatch || typeof MutationObserver !== "function") return;
    canvasWatch = new MutationObserver(keepPassingFocus);
    canvasWatch.observe(document.documentElement, { childList: true, subtree: true });
  };
  window.addEventListener("focus", keepPassingFocus);
  // The page may have given this frame the focus before this page started: then it's passed on as the game's page comes in.
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", keepPassingFocus);
  else keepPassingFocus();

  // The first press in the game (a tap or a click ends, a key goes down: what browsers count as a press): the page goes full screen on it if Play
  // had no press of its own. The press is the frame's, and a frame's press counts for the page around it.
  if (!site) return;
  var tellFirstPress = function (event) {
    // Only a press the browser saw counts: one this script made for a phone's pointer opens nothing.
    if (event && !event.isTrusted) return;
    window.removeEventListener("pointerup", tellFirstPress, true);
    window.removeEventListener("keydown", tellFirstPress, true);
    window.parent.postMessage({ type: "zaisma:first-press" }, site);
  };
  window.addEventListener("pointerup", tellFirstPress, true);
  window.addEventListener("keydown", tellFirstPress, true);

  // A press in a game without the keyboard: the page gives it (zaisma:game-pressed). The browser would, unless the game cancels its own presses.
  var tellPressed = function (event) { if (event.isTrusted && !document.hasFocus()) window.parent.postMessage({ type: "zaisma:game-pressed" }, site); };
  window.addEventListener("pointerdown", tellPressed, true);
  // A touch is a press only as it ends, and some browsers move the focus between the two.
  window.addEventListener("pointerup", tellPressed, true);

  // The game's own pointer in Zaisma's corner, while the game holds the mouse: the page brings the Z down, and a press there opens the guide.
  window.addEventListener("zaisma:pointer-corner", function (event) {
    var detail = event.detail || {}, isPlace = function (number) { return typeof number === "number" && isFinite(number) ? Math.round(number) : null; };
    window.parent.postMessage({ type: "zaisma:pointer-corner", isOver: Boolean(detail.isOver), xPx: isPlace(detail.xPx), yPx: isPlace(detail.yPx) }, site);
  });
  window.addEventListener("zaisma:corner-press", function () { window.parent.postMessage({ type: "zaisma:corner-press" }, site); });

  // Phones at the screen (the phone link): the same window.zaismaPhoneLink as on Add a phone's page, which @zaisma/input's couch reads. Zaisma's
  // page holds the link and opens it only when the game first uses this; the game hears the seats, the code and what each phone says, and asks
  // back only for what the page lets it (roles, removing a seat, the code shown or hidden, the pointer shown or hidden, and what a phone's own
  // screen shows and plays), never a key or an address.
  if (site && !window.zaismaPhoneLink) {
    var phoneSeats = [], phoneRoles = null, phoneCode = null, phoneListeners = [], isPhoneLinkOpened = false;
    var openPhoneLink = function () { if (isPhoneLinkOpened) return; isPhoneLinkOpened = true; window.parent.postMessage({ type: "zaisma:phone-link-open" }, site); };
    var askPhoneLink = function (ask, fields) { openPhoneLink(); var message = { type: "zaisma:phone-link-ask", ask: ask }; for (var name in fields) message[name] = fields[name]; window.parent.postMessage(message, site); };
    // A phone's pointer over the game (zaisma:phone-pointer, from the page): where it points gets what a mouse there would give, so a game's
    // own menus and buttons answer a phone with nothing built for it. The events aren't the browser's own (isTrusted is false) and carry the
    // seat (zaismaPhoneSeatIndex), so a game can tell whose press it was, and @zaisma/input never takes one for the screen player's mouse.
    var pointedAt = {}, POINTER_KINDS = ["move", "down", "up", "leave"];
    var firePointer = function (target, name, seatIndex, x, y, buttons, isBubbling) {
      var fields = { bubbles: isBubbling, cancelable: isBubbling, composed: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y, button: name === "pointermove" || name === "mousemove" ? -1 : 0, buttons: buttons };
      var isPointer = name.indexOf("pointer") === 0, sent;
      if (isPointer && typeof PointerEvent === "function") { fields.pointerId = 9000 + seatIndex; fields.pointerType = "mouse"; fields.isPrimary = true; fields.width = 1; fields.height = 1; fields.pressure = buttons ? 0.5 : 0; sent = new PointerEvent(name, fields); }
      else { if (fields.button < 0) fields.button = 0; sent = new MouseEvent(name, fields); }
      try { Object.defineProperty(sent, "zaismaPhoneSeatIndex", { value: seatIndex }); } catch (error) {}
      try { target.dispatchEvent(sent); } catch (error) {}
    };
    var takePhonePointer = function (message) {
      var seatIndex = message.seat_index, kind = message.pointer_kind, x = message.x_px, y = message.y_px;
      if (typeof seatIndex !== "number" || seatIndex < 0 || seatIndex > 63 || seatIndex % 1 || POINTER_KINDS.indexOf(kind) < 0) return;
      var held = pointedAt[seatIndex] || (pointedAt[seatIndex] = { over: null, pressed: null });
      var leave = function () { if (!held.over) return; firePointer(held.over, "pointerout", seatIndex, x || 0, y || 0, 0, true); firePointer(held.over, "mouseout", seatIndex, x || 0, y || 0, 0, true); held.over = null; };
      if (kind === "leave") { if (held.pressed) { firePointer(held.pressed, "pointercancel", seatIndex, 0, 0, 0, true); held.pressed = null; } leave(); return; }
      if (typeof x !== "number" || typeof y !== "number" || !isFinite(x) || !isFinite(y)) return;
      var target = document.elementFromPoint(x, y) || document.documentElement;
      // A menu drawn in a shadow root (@zaisma/game-menu's) is pointed into, as a mouse's press is: the host alone would get the click.
      while (target.shadowRoot) {
        var inner = target.shadowRoot.elementFromPoint(x, y);
        if (!inner || inner === target) break;
        target = inner;
      }
      if (target !== held.over) { leave(); held.over = target; firePointer(target, "pointerover", seatIndex, x, y, held.pressed ? 1 : 0, true); firePointer(target, "mouseover", seatIndex, x, y, held.pressed ? 1 : 0, true); }
      if (kind === "move") { firePointer(target, "pointermove", seatIndex, x, y, held.pressed ? 1 : 0, true); firePointer(target, "mousemove", seatIndex, x, y, held.pressed ? 1 : 0, true); }
      else if (kind === "down") { held.pressed = target; firePointer(target, "pointerdown", seatIndex, x, y, 1, true); firePointer(target, "mousedown", seatIndex, x, y, 1, true); }
      else if (kind === "up") {
        var pressed = held.pressed;
        held.pressed = null;
        firePointer(target, "pointerup", seatIndex, x, y, 0, true);
        firePointer(target, "mouseup", seatIndex, x, y, 0, true);
        // A click is a press that ends on what it started on, as a mouse's is.
        if (pressed && (pressed === target || pressed.contains(target))) firePointer(target, "click", seatIndex, x, y, 0, true);
      }
    };
    window.addEventListener("message", function (event) {
      var message = event.data;
      if (event.source !== window.parent || event.origin !== site || !message) return;
      if (message.type === "zaisma:phone-pointer") { takePhonePointer(message); return; }
      if (message.type === "zaisma:phone-message" && typeof message.text === "string") {
        for (var i = 0; i < phoneListeners.length; i++) { try { phoneListeners[i](message.seat_index, message.channel_name, message.text); } catch (error) {} }
      } else if (message.type === "zaisma:phone-link") {
        var detail = { kind: message.kind };
        if (message.kind === "seats" && Array.isArray(message.seats)) { phoneSeats = message.seats; phoneRoles = message.roles || null; detail.seats = phoneSeats; detail.roles = phoneRoles; }
        else if (message.kind === "code") { phoneCode = message.phone_link_code ? { phone_link_code: message.phone_link_code, join_url: message.join_url, qr_code_svg: message.qr_code_svg, expires_at: message.expires_at } : null; for (var key in phoneCode) detail[key] = phoneCode[key]; }
        else if (message.kind === "problem") detail.message = String(message.message);
        else return;
        try { document.dispatchEvent(new CustomEvent("zaisma:phone-link", { detail: detail })); } catch (error) {}
      }
    });
    var TO_PHONE_TYPES = ["rumble", "set_controls", "show_private_screen", "hide_private_screen", "play_sound", "show_face", "show_game_screen", "hide_game_screen"];
    var isConnectedSeat = function (seatIndex) { return phoneSeats.some(function (seat) { return seat.seat_index === seatIndex && seat.is_connected; }); };
    window.zaismaPhoneLink = {
      seats: function () { openPhoneLink(); return phoneSeats.map(function (seat) { return Object.assign({}, seat); }); },
      roles: function () { openPhoneLink(); return phoneRoles; },
      code: function () { openPhoneLink(); return phoneCode; },
      onMessage: function (listener) { openPhoneLink(); if (typeof listener === "function") phoneListeners.push(listener); },
      // What a game sends a phone, on "control": a rumble, its controls, a private screen shown or hidden, a sound, its face, its own page
      // for the phone (TO_PHONE_TYPES). Zaisma's page checks each and rebuilds it from its own fields, so anything else is dropped there;
      // this only saves the trip. On "game": any text, for the game's own page on that phone (showGameScreen), up to 12000 characters.
      send: function (seatIndex, channelName, text) {
        if (channelName === "game") {
          if (typeof text !== "string" || text.length > 12000) return false;
          askPhoneLink("to_game_screen", { seat_index: seatIndex, text: text });
          return isConnectedSeat(seatIndex);
        }
        var sent;
        try { sent = JSON.parse(text); } catch (error) { return false; }
        if (channelName !== "control" || !sent || TO_PHONE_TYPES.indexOf(sent.type) < 0) return false;
        askPhoneLink("to_phone", { seat_index: seatIndex, message: sent });
        return isConnectedSeat(seatIndex);
      },
      // A page of the game's own on one phone, in place of its buttons: a file in the game's folder ("phone.html"), shown on the game's
      // domain. It talks to the game on "game": there, window.zaismaScreenLink.send(text) and .onMessage(function (text) { ... }).
      showGameScreen: function (seatIndex, screenPath) { askPhoneLink("to_phone", { seat_index: seatIndex, message: { type: "show_game_screen", screen_path: screenPath } }); },
      hideGameScreen: function (seatIndex) { askPhoneLink("to_phone", { seat_index: seatIndex, message: { type: "hide_game_screen" } }); },
      // Which face a phone shows: "game" (the game's controls, private screen or page), "pointer" (Zaisma's, to press the game's own
      // menus by pointing) or "controller" (sticks and buttons, for a phone held as a remote while its player walks about; the game reads
      // it as a gamepad, the input piece's couch.phonePad). A phone is the game's from the first thing the game sends it; this hands it
      // back for a menu or a match's end.
      showFace: function (seatIndex, faceKind) { askPhoneLink("to_phone", { seat_index: seatIndex, message: { type: "show_face", face_kind: faceKind } }); },
      // Zaisma's pointer for each phone held as a remote, drawn over the game by the page; its main button presses where it points. A game
      // that draws its own pointers from the phones' readings hides Zaisma's.
      showPointer: function () { askPhoneLink("show_pointer", {}); },
      hidePointer: function () { askPhoneLink("hide_pointer", {}); },
      setRoles: function (roles) { askPhoneLink("set_roles", { role_mode: roles && roles.role_mode, offered_roles: roles && roles.offered_roles, set_role: roles ? roles.set_role : null }); },
      setSeatRole: function (seatIndex, phoneRole) { askPhoneLink("set_seat_role", { seat_index: seatIndex, phone_role: phoneRole }); },
      removeSeat: function (seatIndex) { askPhoneLink("remove_seat", { seat_index: seatIndex }); },
      showCode: function () { askPhoneLink("show_code", {}); },
      hideCode: function () { askPhoneLink("hide_code", {}); },
    };
  }

  // The game's own page on a phone (showGameScreen): Zaisma's phone page shows it in a frame with this mark on its address, and passes
  // plain text between it and the game on the screen. Only the text: the phone page's own seat, sign-in and controls stay its own.
  //   window.zaismaScreenLink.send("{\"tapped\":[3,4]}");   window.zaismaScreenLink.onMessage(function (text) { ... });
  //   window.zaismaScreenLink.seatIndex()   this phone's seat on the screen, or null before the page says it
  if (site && location.hash === "#zaisma-phone-screen" && !window.zaismaScreenLink) {
    var screenListeners = [], screenSeatIndex = null;
    window.addEventListener("message", function (event) {
      var message = event.data;
      if (event.source !== window.parent || event.origin !== site || !message || message.type !== "zaisma:screen-link") return;
      if (message.kind === "seat" && typeof message.seat_index === "number") screenSeatIndex = message.seat_index;
      else if (message.kind === "message" && typeof message.text === "string") {
        for (var i = 0; i < screenListeners.length; i++) { try { screenListeners[i](message.text); } catch (error) {} }
      }
    });
    window.zaismaScreenLink = {
      seatIndex: function () { return screenSeatIndex; },
      onMessage: function (listener) { if (typeof listener === "function") screenListeners.push(listener); },
      send: function (text) {
        if (typeof text !== "string" || text.length > 12000) return false;
        window.parent.postMessage({ type: "zaisma:screen-link", kind: "send", text: text }, site);
        return true;
      },
    };
    window.parent.postMessage({ type: "zaisma:screen-link", kind: "ready" }, site);
  }

  // The camera (motion/camera): a game never holds one. Zaisma's page keeps the camera, asks the player beside the game the first time this
  // game wants it, and hands the game only movement: each person in view as a body's joints fitted to one standard body, in metres, x to
  // the player's right, y up from the floor, z from the screen toward the player. Never a picture, a sound or anyone's size.
  //   window.zaismaCamera.open({ maximum_person_count: 1 });
  //   window.zaismaCamera.onBodies(function (bodies, moment) { ... });   bodies[i].positions_m, .stance, .confidence_pct; moment.age_ms, moment.camera_lag_ms
  //   window.zaismaCamera.status()   "off", "asking", "declined", "starting", "on" or "unavailable"; a "zaisma:camera" event says each change
  if (site && !window.zaismaCamera) {
    var cameraStatus = "off", cameraListeners = [];
    window.addEventListener("message", function (event) {
      var message = event.data;
      if (event.source !== window.parent || event.origin !== site || !message) return;
      if (message.type === "zaisma:camera" && typeof message.camera_status === "string") {
        cameraStatus = message.camera_status;
        try { document.dispatchEvent(new CustomEvent("zaisma:camera", { detail: { camera_status: cameraStatus } })); } catch (error) {}
      } else if (message.type === "zaisma:camera-bodies" && Array.isArray(message.bodies)) {
        for (var i = 0; i < cameraListeners.length; i++) { try { cameraListeners[i](message.bodies, { age_ms: message.age_ms, camera_lag_ms: typeof message.camera_lag_ms === "number" ? message.camera_lag_ms : null }); } catch (error) {} }
      }
    });
    window.zaismaCamera = {
      open: function (options) { window.parent.postMessage({ type: "zaisma:camera-open", maximum_person_count: options && options.maximum_person_count ? options.maximum_person_count : 1 }, site); },
      close: function () { window.parent.postMessage({ type: "zaisma:camera-close" }, site); },
      status: function () { return cameraStatus; },
      onBodies: function (listener) { if (typeof listener === "function") cameraListeners.push(listener); },
    };
    // A page that just started holds no camera: whatever the page before it in this frame asked for is over.
    window.parent.postMessage({ type: "zaisma:camera-close" }, site);
  }

  // Motion (motion/blend): the phones held as remotes and the camera, as one reading of each player. Zaisma's page works it out beside
  // the game from what the game may already have (the camera's fitted bodies after the player's yes, the remotes' readings) and sends the
  // players; this carries each hand on over the last few milliseconds, so a game draws where the hand is now.
  //   window.zaismaMotion.open({ maximum_person_count: 2, camera_enabled: true });   camera_enabled false: phones only, the player is never asked
  //   var players = window.zaismaMotion.players({ lead_ms: 16 });                    each frame; lead_ms is what the picture takes to reach the eye (not for a hand the camera alone sees: it comes steadied)
  // A player: seat_index (the phone's seat, or null), person_index (the camera's person, or null), source_kind ("phone", "camera", "both"),
  // calibration_status ("none", "calibrating" until the player has moved the phone, "calibrated"), body (a fitted body, or null), left_hand and
  // right_hand ({ position_m, velocity_m_per_sec, rotation, turn_rate_rad_per_sec, position_confidence_pct, rotation_confidence_pct,
  // source_kind }, or null), remote_hand_side ("left", "right" or null), pointer ({ x, y, is_on_screen, confidence_pct, source_kind } or
  // null), remote (the phone's swings and impacts, or null) and tool (the phone held as a tracked tool: { position_m (its screen's middle),
// velocity_m_per_sec, rotation, turn_rate_rad_per_sec, is_seen, is_held_still, calibration_status }, or null without one). Metres, in the room's frame: x to the
// player's right, y up, z toward the player.
  if (site && !window.zaismaMotion) {
    var motionPlayers = [], motionHeardMs = -Infinity, motionListeners = [], MOTION_STALE_AFTER_MS = 600, MOTION_MAXIMUM_LEAD_MS = 100, cameraLagMs = null;
    var setupStatus = null, setupWaiters = [];
    // Where the setup window stands, said by the page at every change: told to the game as a "zaisma:motion-setup" event, and the
    // promise setUp answered settled at "ready" or "closed".
    window.addEventListener("message", function (event) {
      var message = event.data;
      if (event.source !== window.parent || event.origin !== site || !message || message.type !== "zaisma:motion-setup" || typeof message.setup_status !== "string") return;
      setupStatus = message.setup_status;
      try { document.dispatchEvent(new CustomEvent("zaisma:motion-setup", { detail: { setup_status: message.setup_status, setup_step: typeof message.setup_step === "string" ? message.setup_step : null } })); } catch (error) {}
      if (setupStatus === "ready" || setupStatus === "closed") { var waiters = setupWaiters; setupWaiters = []; for (var i = 0; i < waiters.length; i++) waiters[i]({ setup_status: setupStatus }); }
    });
    window.addEventListener("message", function (event) {
      var message = event.data;
      if (event.source !== window.parent || event.origin !== site || !message || message.type !== "zaisma:motion-players" || !Array.isArray(message.players)) return;
      motionPlayers = message.players;
      if (typeof message.camera_lag_ms === "number" && message.camera_lag_ms > 0) cameraLagMs = message.camera_lag_ms;
      motionHeardMs = performance.now() - (typeof message.age_ms === "number" && message.age_ms > 0 ? message.age_ms : 0);
      for (var i = 0; i < motionListeners.length; i++) { try { motionListeners[i](motionPlayers, { age_ms: performance.now() - motionHeardMs }); } catch (error) {} }
    });
    // A hand as it will be leadSec on: moved by its speed, turned by how it's turning.
    var handAhead = function (hand, leadSec) {
      if (!hand || leadSec <= 0) return hand;
      var ahead = {};
      for (var name in hand) ahead[name] = hand[name];
      var speed = hand.velocity_m_per_sec, place = hand.position_m, turning = hand.turn_rate_rad_per_sec, held = hand.rotation;
      ahead.position_m = { x: place.x + speed.x * leadSec, y: place.y + speed.y * leadSec, z: place.z + speed.z * leadSec };
      var angleRad = Math.sqrt(turning.x * turning.x + turning.y * turning.y + turning.z * turning.z) * leadSec;
      if (angleRad > 1e-9) {
        // The turn over leadSec as a rotation, then the hand's own rotation turned by it.
        var sinePerRad = Math.sin(angleRad / 2) / angleRad;
        var turn = { x: turning.x * leadSec * sinePerRad, y: turning.y * leadSec * sinePerRad, z: turning.z * leadSec * sinePerRad, w: Math.cos(angleRad / 2) };
        ahead.rotation = {
          x: turn.w * held.x + turn.x * held.w + turn.y * held.z - turn.z * held.y,
          y: turn.w * held.y - turn.x * held.z + turn.y * held.w + turn.z * held.x,
          z: turn.w * held.z + turn.x * held.y - turn.y * held.x + turn.z * held.w,
          w: turn.w * held.w - turn.x * held.x - turn.y * held.y - turn.z * held.z,
        };
      }
      return ahead;
    };
    window.zaismaMotion = {
      open: function (options) {
        window.parent.postMessage({ type: "zaisma:motion-open" }, site);
        if (window.zaismaPhoneLink) window.zaismaPhoneLink.seats();
        if (window.zaismaCamera && (!options || options.camera_enabled !== false)) window.zaismaCamera.open({ maximum_person_count: options && options.maximum_person_count ? options.maximum_person_count : 1 });
      },
      close: function () { motionPlayers = []; setupStatus = null; cameraLagMs = null; window.parent.postMessage({ type: "zaisma:motion-close" }, site); if (window.zaismaCamera) window.zaismaCamera.close(); },
      // Zaisma's setup window over the game: the player is guided through the controls given ("phone_remote", "camera", or both; or
      // "tracked_tool", the phone followed by the camera, which brings both), then it goes. Answers a promise of { setup_status }: "ready" once everything works, "closed" if the player closed it or chose to play
      // another way. Opens right after the player's own press in the game; asked at another moment it waits behind Zaisma's button.
      setUp: function (options) {
        var controls = options && Array.isArray(options.controls) ? options.controls.filter(function (control) { return control === "phone_remote" || control === "camera" || control === "tracked_tool"; }) : [];
        var personCount = options && options.maximum_person_count > 0 ? options.maximum_person_count : 1;
        // The setup first, so the page knows its window asks for the camera before the camera is asked for.
        window.parent.postMessage({ type: "zaisma:motion-setup", controls: controls, maximum_person_count: personCount }, site);
        window.zaismaMotion.open({ maximum_person_count: personCount, camera_enabled: controls.indexOf("camera") !== -1 || controls.indexOf("tracked_tool") !== -1 });
        return new Promise(function (resolve) { setupWaiters.push(resolve); });
      },
      // Where the setup stands: null before setUp, then "waiting" (behind Zaisma's button), "setting_up", "ready" or "closed". Once
      // ready, a phone that sleeps or drops, or a camera that stops, brings the window back: "setting_up" again until it's fixed.
      setupStatus: function () { return setupStatus; },
      // Every player as they are now, plus lead_ms. Nobody once the page has been silent a while: the phones and the camera are away.
      players: function (options) {
        var sinceMs = performance.now() - motionHeardMs;
        if (sinceMs > MOTION_STALE_AFTER_MS) return [];
        var leadSec = Math.max(0, Math.min(MOTION_MAXIMUM_LEAD_MS, sinceMs + (options && options.lead_ms > 0 ? options.lead_ms : 0))) / 1000;
        // A hand the camera alone sees comes steadied every screen frame: carried on only for the time since, since a guess
        // ahead by its speed overshoots every turn of a fast swing.
        var cameraLeadSec = function (hand) { return hand && hand.source_kind === "camera" ? Math.max(0, Math.min(MOTION_MAXIMUM_LEAD_MS, sinceMs)) / 1000 : leadSec; };
        return motionPlayers.map(function (player) {
          var ahead = {};
          for (var name in player) ahead[name] = player[name];
          ahead.left_hand = handAhead(player.left_hand, cameraLeadSec(player.left_hand));
          ahead.right_hand = handAhead(player.right_hand, cameraLeadSec(player.right_hand));
          ahead.tool = player.tool ? handAhead(player.tool, leadSec) : null;
          return ahead;
        });
      },
      // How late the camera shows a hand, in milliseconds: from a hand truly moving to the game having it, estimated from how fast
      // this computer reads the camera. A game judging a swing against its own clock takes it off. null before the camera's first bodies.
      cameraLagMs: function () { return cameraLagMs; },
      // Each time the page sends them, as it sent them: (players, { age_ms }).
      onPlayers: function (listener) { if (typeof listener === "function") motionListeners.push(listener); },
    };
    // A page that just started holds no motion: whatever the page before it in this frame asked for is over.
    window.parent.postMessage({ type: "zaisma:motion-close" }, site);
  }

  // The player's guide key, asked for as the game starts; the page says it again whenever it changes.
  window.parent.postMessage({ type: "zaisma:guide-key-request" }, site);

  // The safe area: how far the notch, the clock and the home bar reach into the game. A browser tells only the page, never a frame, so the page
  // says it here, and the game's own env(safe-area-inset-*) is rewritten to it wherever its stylesheets use it. A game whose page asks for the whole
  // screen (viewport-fit=cover, as on any iPhone page) keeps its buttons inside by itself; one that doesn't is given the screen below the notch.
  var SAFE_AREA_SIDES = ["top", "right", "bottom", "left"];
  var hasSafeArea = false, safeAreaWatch = null;
  var withPageSafeArea = function (css) { return css.replace(/env\(\s*safe-area-inset-(top|right|bottom|left)/gi, "var(--zaisma-safe-area-$1"); };
  var namesSafeArea = function (css) { return Boolean(css) && css.indexOf("safe-area-inset-") !== -1; };
  var rewriteRules = function (rules) {
    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i];
      if (rule.style && namesSafeArea(rule.style.cssText)) rule.style.cssText = withPageSafeArea(rule.style.cssText);
      if (rule.cssRules && rule.cssRules.length) rewriteRules(rule.cssRules);
    }
  };
  var rewriteStyleSheets = function (root) {
    var sheets = Array.prototype.slice.call(root.styleSheets || []).concat(Array.prototype.slice.call(root.adoptedStyleSheets || []));
    // A stylesheet from another site can't be read: it stays as it is.
    sheets.forEach(function (sheet) { try { rewriteRules(sheet.cssRules); } catch (error) {} });
  };
  // An element placed by its own style, and one whose insides are its own (a shadow root, as Zaisma's pieces draw in).
  var rewriteElement = function (element) {
    var css = element.getAttribute("style");
    if (namesSafeArea(css)) element.setAttribute("style", withPageSafeArea(css));
    if (element.shadowRoot) watchRoot(element.shadowRoot);
  };
  var rewriteInside = function (root) { Array.prototype.forEach.call(root.querySelectorAll("*"), rewriteElement); };
  // Only on a screen with a notch: what's there, and what the game adds later.
  var watchedRoots = typeof WeakSet === "function" ? new WeakSet() : null;
  var watchRoot = function (root) {
    if (!watchedRoots || watchedRoots.has(root)) return;
    watchedRoots.add(root);
    rewriteStyleSheets(root);
    rewriteInside(root);
    safeAreaWatch.observe(root, { childList: true, subtree: true });
  };
  var useSafeArea = function () {
    if (safeAreaWatch) return;
    safeAreaWatch = new MutationObserver(function (changes) {
      var restyledRoots = [];
      changes.forEach(function (change) {
        var hasNewStyles = change.target.nodeName === "STYLE";
        Array.prototype.forEach.call(change.addedNodes, function (node) {
          if (node.nodeType !== 1) return;
          rewriteElement(node);
          if (node.firstElementChild) rewriteInside(node);
          if (node.nodeName === "STYLE" || (node.firstElementChild && node.querySelector("style"))) hasNewStyles = true;
        });
        var root = hasNewStyles ? change.target.getRootNode() : null;
        if (root && restyledRoots.indexOf(root) === -1) restyledRoots.push(root);
      });
      restyledRoots.forEach(rewriteStyleSheets);
    });
    watchRoot(document);
    document.addEventListener("load", function (event) { if (event.target && event.target.nodeName === "LINK") rewriteStyleSheets(document); }, true);
    window.addEventListener("load", function () { rewriteStyleSheets(document); });
  };
  window.addEventListener("message", function (event) {
    var message = event.data;
    if (event.source !== window.parent || event.origin !== site || !message || message.type !== "zaisma:safe-area") return;
    SAFE_AREA_SIDES.forEach(function (side) {
      var insetPx = Number(message[side + "Px"]);
      insetPx = insetPx > 0 && insetPx < 1000 ? insetPx : 0;
      if (insetPx) hasSafeArea = true;
      document.documentElement.style.setProperty("--zaisma-safe-area-" + side, insetPx + "px");
    });
    if (hasSafeArea) useSafeArea();
    // The SDK's Zaisma.page.safeArea.
    window.dispatchEvent(new Event("zaisma:safe-area"));
  });
  var askSafeArea = function () {
    var viewport = document.querySelector('meta[name="viewport"]');
    var isEdgeToEdge = document.readyState === "loading" ? null : Boolean(viewport && /viewport-fit\s*=\s*cover/i.test(viewport.content));
    window.parent.postMessage({ type: "zaisma:safe-area-request", isEdgeToEdge: isEdgeToEdge }, site);
  };
  askSafeArea();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", askSafeArea);

  // The game's pulse: while its page runs, it says so four times a second. A page that stops (a hang, a long freeze) stops it, and Zaisma's page,
  // which runs on beside it, gives the player the keys back (zaisma:pulse in apps/site/src/game-view.ts): the way out never waits on the game.
  // The first says the page has only begun, so a hang while the game loads is seen too, given longer than one in play. Each says how long the
  // game's frames take (frameGapMs, null while it draws none).
  window.parent.postMessage({ type: "zaisma:pulse", isStarting: true, frameGapMs: null }, site);
  setInterval(function () { window.parent.postMessage({ type: "zaisma:pulse", frameGapMs: frameGapMs() }, site); }, 250);

  // A game too heavy for its device takes the graphics chip, and on some phones the page's own time, from Zaisma's page. While Zaisma's page
  // asks (zaisma:drawing-hold: a struggling game, with the guide or Leave open), the game's animation frames wait: nothing new is drawn,
  // its connection, timers and sound go on, and each frame that waited is given once it's let go.
  var nativeRequest = window.requestAnimationFrame, nativeCancel = window.cancelAnimationFrame;
  var isDrawingHeld = false, heldFrames = new Map(), givenIds = new Map(), lastFrameAtMs = 0, frameGaps = [];
  function frameGapMs() {
    if (!frameGaps.length || document.hidden) return null;
    var sorted = frameGaps.slice().sort(function (a, b) { return a - b; });
    return Math.round(sorted[Math.floor(sorted.length / 2)]);
  }
  function giveFrame(id, callback) {
    givenIds.set(id, nativeRequest.call(window, function (frameTimeMs) {
      givenIds.delete(id);
      if (isDrawingHeld) { heldFrames.set(id, callback); return; }
      if (frameTimeMs !== lastFrameAtMs) {
        if (lastFrameAtMs) { frameGaps.push(frameTimeMs - lastFrameAtMs); if (frameGaps.length > 7) frameGaps.shift(); }
        lastFrameAtMs = frameTimeMs;
      }
      callback(frameTimeMs);
    }));
  }
  if (nativeRequest) {
    var nextFrameId = 1;
    window.requestAnimationFrame = function requestAnimationFrame(callback) {
      if (typeof callback !== "function") return nativeRequest.call(window, callback);
      var id = nextFrameId++;
      giveFrame(id, callback);
      return id;
    };
    window.cancelAnimationFrame = function cancelAnimationFrame(id) {
      heldFrames.delete(id);
      if (givenIds.has(id)) { nativeCancel.call(window, givenIds.get(id)); givenIds.delete(id); }
    };
  }
  document.addEventListener("visibilitychange", function () { lastFrameAtMs = 0; });
  window.addEventListener("message", function (event) {
    if (event.source !== window.parent || event.origin !== site || !event.data || event.data.type !== "zaisma:drawing-hold" || typeof event.data.isHeld !== "boolean") return;
    if (isDrawingHeld === event.data.isHeld) return;
    isDrawingHeld = event.data.isHeld;
    if (isDrawingHeld) return;
    lastFrameAtMs = 0;
    var waited = Array.from(heldFrames);
    heldFrames.clear();
    waited.forEach(function (each) { giveFrame(each[0], each[1]); });
  });
})();
