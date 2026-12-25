/*
 * A game's on-screen pad, inside its frame, for a game not built on @zaisma/input that reads the keyboard: its developer turns it on
 * (touch_pad) and says which keys the stick holds and what each of up to four buttons holds. Nothing is drawn until a thumb lands, and
 * never with a mouse: then the buttons come up in the thumb's corner, and a thumb on the lower left is a stick under it, holding the game's
 * movement keys as it's pushed. Each press reaches the game as the keyboard's own (keydown and keyup with its key and code), where the
 * focus is. Buttons untouched for a few seconds fade. A keyboard, a mouse or a controller taking over puts the pad away, and the next
 * touch brings it back. Zaisma adds this script only to a game whose developer switched the pad on.
 * Plain JavaScript, no dependencies, MIT licensed.
 */
(function () {
  "use strict";
  var setup = typeof __ZAISMA_TOUCH_PAD__ === "object" && __ZAISMA_TOUCH_PAD__ ? __ZAISMA_TOUCH_PAD__ : null;
  if (!setup || !setup.touchPad || window.__zaismaTouchPadSet) return;
  window.__zaismaTouchPadSet = true;
  var touchPad = setup.touchPad;
  var STICK_KEYS = {
    wasd: { up: ["w", "KeyW"], down: ["s", "KeyS"], left: ["a", "KeyA"], right: ["d", "KeyD"] },
    arrows: { up: ["ArrowUp", "ArrowUp"], down: ["ArrowDown", "ArrowDown"], left: ["ArrowLeft", "ArrowLeft"], right: ["ArrowRight", "ArrowRight"] },
  };
  var NAMED_KEYS = { Space: " ", Enter: "Enter", Tab: "Tab", Backspace: "Backspace", ShiftLeft: "Shift", ShiftRight: "Shift", ControlLeft: "Control", ControlRight: "Control", AltLeft: "Alt", AltRight: "Alt", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Backquote: "`", Backslash: "\\" };
  var STICK_RADIUS_PX = 56;
  /** How far the thumb goes before a direction's key is held, a share of the stick's reach: past it on both axes, a diagonal holds two. */
  var STICK_DEAD_ZONE_PCT = 35;
  var BUTTON_SIZE_PX = 72;
  var FADE_DELAY_MS = 4000;
  var GAMEPAD_CHECK_INTERVAL_MS = 500;
  /** How far one move of a mouse goes before it puts the pad away: more than a bumped desk. */
  var MOUSE_TAKE_OVER_PX = 8;
  var GLASS = "border:1px solid rgba(255,255,255,.42);background:rgba(20,24,32,.3);box-shadow:inset 0 1px 0 rgba(255,255,255,.2),0 6px 16px rgba(0,0,0,.2);backdrop-filter:blur(10px) saturate(1.4);-webkit-backdrop-filter:blur(10px) saturate(1.4);";

  /** KeyboardEvent.key for a code: KeyE is "e", Digit1 "1", Numpad1 "1", F2 "F2", and the named ones. */
  var keyOf = function (code) {
    if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
    if (/^(Digit|Numpad)\d$/.test(code)) return code.slice(-1);
    if (/^(F\d+|Arrow\w+)$/.test(code)) return code;
    return NAMED_KEYS[code] || code;
  };
  var heldCounts = {};
  /** Holds or lets go of a key; two holders of one key (a button and the stick) let it go only when both have. */
  var setKeyHeld = function (key, code, isHeld) {
    var heldCount = heldCounts[code] || 0;
    heldCounts[code] = Math.max(0, heldCount + (isHeld ? 1 : -1));
    if (isHeld ? heldCount > 0 : heldCounts[code] > 0) return;
    var target = document.activeElement && document.activeElement !== document.documentElement ? document.activeElement : document.body || document;
    try {
      target.dispatchEvent(new KeyboardEvent(isHeld ? "keydown" : "keyup", { key: key, code: code, bubbles: true, cancelable: true, composed: true }));
    } catch (error) {}
  };
  // Touches on the pad are the pad's: the game under it doesn't hear them as its own taps.
  var keep = function (element) {
    ["pointerdown", "pointermove", "pointerup", "pointercancel", "touchstart", "touchmove", "touchend", "touchcancel", "mousedown", "mouseup", "click", "contextmenu"].forEach(function (eventType) {
      element.addEventListener(eventType, function (event) { event.stopPropagation(); if (event.type === "contextmenu" || event.type.indexOf("touch") === 0) event.preventDefault(); }, { passive: false });
    });
  };

  var layer = null, buttonLayer = null, stickZone = null, stickBase = null, stickKnob = null, fadeTimer = null;
  var wake = function () {
    if (!buttonLayer) return;
    buttonLayer.style.opacity = "1";
    clearTimeout(fadeTimer);
    fadeTimer = setTimeout(function () { buttonLayer.style.opacity = ".38"; }, FADE_DELAY_MS);
  };

  var draw = function () {
    if (layer) {
      layer.style.display = "";
      watchGamepads();
      wake();
      return;
    }
    if (!document.body) return;
    layer = document.createElement("div");
    layer.className = "zaisma-touch-pad";
    layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147482000;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;font:600 15px/1 system-ui,-apple-system,sans-serif;";
    if (touchPad.stick_keys && STICK_KEYS[touchPad.stick_keys]) drawStick(STICK_KEYS[touchPad.stick_keys]);
    buttonLayer = document.createElement("div");
    buttonLayer.style.cssText = "position:absolute;right:max(20px, var(--zaisma-safe-area-right, env(safe-area-inset-right, 0px)));bottom:max(20px, var(--zaisma-safe-area-bottom, env(safe-area-inset-bottom, 0px)));width:0;height:0;transition:opacity .6s ease-out;";
    touchPad.buttons.forEach(drawButton);
    layer.appendChild(buttonLayer);
    document.body.appendChild(layer);
    watchGamepads();
    wake();
  };

  /** Lets go of every key the pad holds, so none stays held. */
  var letGoOfEverything = function () {
    Object.keys(heldCounts).forEach(function (code) {
      if (heldCounts[code] > 0) {
        heldCounts[code] = 1;
        setKeyHeld(keyOf(code), code, false);
      }
    });
  };
  // A keyboard, a mouse or a controller taking over puts the pad away (a tablet with a keyboard, a phone with a
  // controller, a touchscreen laptop); the next touch brings it back.
  var putAway = function () {
    if (!layer || layer.style.display === "none") return;
    letGoOfEverything();
    layer.style.display = "none";
  };
  var gamepadTimer = null;
  var watchGamepads = function () {
    if (gamepadTimer !== null || typeof navigator.getGamepads !== "function") return;
    gamepadTimer = setInterval(function () {
      if (!layer || layer.style.display === "none") {
        clearInterval(gamepadTimer);
        gamepadTimer = null;
        return;
      }
      var pads = navigator.getGamepads() || [];
      for (var i = 0; i < pads.length; i++) {
        var pad = pads[i];
        if (!pad) continue;
        var isUsed = pad.buttons.some(function (button) { return button.pressed; }) || pad.axes.some(function (axisNumber) { return Math.abs(axisNumber) > 0.5; });
        if (isUsed) return putAway();
      }
    }, GAMEPAD_CHECK_INTERVAL_MS);
  };

  var drawStick = function (keys) {
    // The lower left: where a left thumb rests. The game keeps the rest of the screen.
    stickZone = document.createElement("div");
    stickZone.style.cssText = "position:absolute;left:0;bottom:0;width:45%;height:60%;pointer-events:auto;touch-action:none;-webkit-tap-highlight-color:transparent;";
    stickBase = document.createElement("div");
    stickBase.style.cssText = "position:absolute;width:" + STICK_RADIUS_PX * 2 + "px;height:" + STICK_RADIUS_PX * 2 + "px;margin:-" + STICK_RADIUS_PX + "px 0 0 -" + STICK_RADIUS_PX + "px;border-radius:50%;box-sizing:border-box;display:none;" + GLASS;
    stickKnob = document.createElement("div");
    var knobPx = Math.round(STICK_RADIUS_PX * 0.86);
    stickKnob.style.cssText = "position:absolute;left:50%;top:50%;width:" + knobPx + "px;height:" + knobPx + "px;margin:-" + knobPx / 2 + "px 0 0 -" + knobPx / 2 + "px;border-radius:50%;background:radial-gradient(circle at 50% 35%, #fff, rgba(236,240,246,.92));box-shadow:0 3px 10px rgba(0,0,0,.3);";
    stickBase.appendChild(stickKnob);
    stickZone.appendChild(stickBase);
    keep(stickZone);
    var pointerId = null, originX = 0, originY = 0, held = { up: false, down: false, left: false, right: false };
    var hold = function (direction, isHeld) {
      if (held[direction] === isHeld) return;
      held[direction] = isHeld;
      setKeyHeld(keys[direction][0], keys[direction][1], isHeld);
    };
    var move = function (event) {
      var zoneBox = stickZone.getBoundingClientRect();
      var offsetXPx = event.clientX - zoneBox.left - originX, offsetYPx = event.clientY - zoneBox.top - originY;
      var distancePx = Math.sqrt(offsetXPx * offsetXPx + offsetYPx * offsetYPx);
      // The knob stays inside the ring however far the thumb goes.
      var knobDistancePx = Math.min(distancePx, STICK_RADIUS_PX);
      var knobXPx = distancePx ? (offsetXPx / distancePx) * knobDistancePx : 0, knobYPx = distancePx ? (offsetYPx / distancePx) * knobDistancePx : 0;
      stickKnob.style.transform = "translate(" + knobXPx + "px," + knobYPx + "px)";
      var deadPx = (STICK_RADIUS_PX * STICK_DEAD_ZONE_PCT) / 100;
      hold("left", offsetXPx < -deadPx);
      hold("right", offsetXPx > deadPx);
      hold("up", offsetYPx < -deadPx);
      hold("down", offsetYPx > deadPx);
    };
    var end = function (event) {
      if (event.pointerId !== pointerId) return;
      pointerId = null;
      stickBase.style.display = "none";
      ["up", "down", "left", "right"].forEach(function (direction) { hold(direction, false); });
    };
    stickZone.addEventListener("pointerdown", function (event) {
      if (pointerId !== null) return;
      pointerId = event.pointerId;
      var zoneBox = stickZone.getBoundingClientRect();
      originX = event.clientX - zoneBox.left;
      originY = event.clientY - zoneBox.top;
      stickBase.style.left = originX + "px";
      stickBase.style.top = originY + "px";
      stickBase.style.display = "block";
      stickKnob.style.transform = "";
      try { stickZone.setPointerCapture(event.pointerId); } catch (error) {}
      wake();
    });
    stickZone.addEventListener("pointermove", function (event) { if (event.pointerId === pointerId) move(event); });
    stickZone.addEventListener("pointerup", end);
    stickZone.addEventListener("pointercancel", end);
    layer.appendChild(stickZone);
  };

  /** The first button in the corner, the others in an arc round it, the thumb's reach. */
  var PLACES_DEG = [null, 180, 135, 90];
  var drawButton = function (button, index) {
    var element = document.createElement("button");
    element.type = "button";
    element.textContent = button.label;
    element.setAttribute("aria-label", button.label);
    var sizePx = index === 0 ? BUTTON_SIZE_PX : Math.round(BUTTON_SIZE_PX * 0.74);
    var centreRightPx = BUTTON_SIZE_PX / 2, centreBottomPx = BUTTON_SIZE_PX / 2;
    if (PLACES_DEG[index] !== null) {
      var angleRad = (PLACES_DEG[index] * Math.PI) / 180;
      centreRightPx -= Math.cos(angleRad) * 1.25 * BUTTON_SIZE_PX;
      centreBottomPx += Math.sin(angleRad) * 1.25 * BUTTON_SIZE_PX;
    }
    element.style.cssText = "position:absolute;right:" + Math.round(centreRightPx - sizePx / 2) + "px;bottom:" + Math.round(centreBottomPx - sizePx / 2) + "px;width:" + sizePx + "px;height:" + sizePx + "px;border-radius:50%;box-sizing:border-box;" + GLASS + "color:#fff;font:inherit;font-size:" + Math.round(sizePx * 0.2) + "px;letter-spacing:.02em;text-shadow:0 1px 2px rgba(0,0,0,.4);pointer-events:auto;touch-action:none;padding:0;-webkit-tap-highlight-color:transparent;transition:transform .09s ease-out,background-color .12s,color .12s;";
    keep(element);
    var key = keyOf(button.key), isHeld = false;
    var press = function (nowHeld) {
      return function (event) {
        if (nowHeld === isHeld) return;
        isHeld = nowHeld;
        wake();
        // A held button answers: it sinks a little and lights up.
        element.style.background = nowHeld ? "rgba(255,255,255,.86)" : "rgba(20,24,32,.3)";
        element.style.color = nowHeld ? "#1b2230" : "#fff";
        element.style.transform = nowHeld ? "scale(.92)" : "";
        setKeyHeld(key, button.key, nowHeld);
        if (nowHeld) try { element.setPointerCapture(event.pointerId); } catch (error) {}
      };
    };
    element.addEventListener("pointerdown", press(true));
    element.addEventListener("pointerup", press(false));
    element.addEventListener("pointercancel", press(false));
    buttonLayer.appendChild(element);
  };

  // A thumb landing draws the pad; a mouse or a pen never does.
  window.addEventListener("pointerdown", function (event) { if (event.pointerType === "touch") draw(); else if (event.pointerType === "mouse") putAway(); }, true);
  window.addEventListener("pointermove", function (event) {
    if (event.pointerType === "mouse" && Math.abs(event.movementX || 0) + Math.abs(event.movementY || 0) > MOUSE_TAKE_OVER_PX) putAway();
  }, true);
  // Only a real key: the pad's own keys are made by the page and never put it away.
  window.addEventListener("keydown", function (event) { if (event.isTrusted) putAway(); }, true);
  // The page hidden (another tab, the phone locked) lets every key go, so none stays held.
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") letGoOfEverything();
  });
})();
