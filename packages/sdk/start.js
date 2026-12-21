/*
 * The game's start: what's in a game's frame before Play, on the game's own address. It holds only Play, an invisible button the Zaisma game page
 * lays over its own Play, so the player's press lands inside the game's frame. A browser lets a page play sound only after a press in that page
 * (Safari, Firefox and Brave never count a press on the page around it), so the game then opens in this same page, never a new one: Zaisma's page
 * says where (zaisma:start-open), and this page fetches it and writes it over itself, keeping the press. Nothing of the game runs before the press.
 *
 * Safari lets sound start only inside a press, so a game that makes its sound context while it loads would wait for another: the press makes one,
 * started, and the game's first `new AudioContext()` is handed that one (unless it asks for another sample rate or output).
 *
 * What stands before the game's own loading screen (its page, and that page's scripts and styles) is asked for while the player still reads
 * Zaisma's page, which says where (zaisma:start-prepare), so the loading screen shows as Play is pressed. None of it runs before the press.
 *
 * The page tells Zaisma's page how the pointer and focus are on it, so Zaisma's Play shows them, and hands Tab back to it. Plain JavaScript, no
 * dependencies, MIT licensed.
 */
(function () {
  "use strict";
  var site = typeof __ZAISMA_START__ === "object" && __ZAISMA_START__ ? __ZAISMA_START__.site : "";
  if (!site || window.parent === window) return;
  var tell = function (message) { window.parent.postMessage(message, site); };
  var button = document.getElementById("zaisma-play");
  var isOpened = false;

  /* ---- The press's sound context, handed to the game ---- */

  var AudioContextClass = window.AudioContext || window.webkitAudioContext;
  var pressedAudioContext = null;
  if (AudioContextClass) {
    var StartingAudioContext = function AudioContext(options) {
      if (!new.target) return AudioContextClass.apply(this, arguments);
      var isPlain = !options || (options.sampleRate === undefined && options.sinkId === undefined);
      if (new.target === StartingAudioContext && isPlain && pressedAudioContext && pressedAudioContext.state !== "closed") {
        var handed = pressedAudioContext;
        pressedAudioContext = null;
        return handed;
      }
      return Reflect.construct(AudioContextClass, arguments, new.target === StartingAudioContext ? AudioContextClass : new.target);
    };
    StartingAudioContext.prototype = AudioContextClass.prototype;
    Object.setPrototypeOf(StartingAudioContext, AudioContextClass);
    if (window.AudioContext === AudioContextClass) window.AudioContext = StartingAudioContext;
    if (window.webkitAudioContext === AudioContextClass) window.webkitAudioContext = StartingAudioContext;
  }
  // One a game never asks for is let go, so it doesn't hold the device's sound.
  var letGoUnasked = function () {
    setTimeout(function () {
      if (pressedAudioContext) { try { pressedAudioContext.close(); } catch (error) {} pressedAudioContext = null; }
    }, 120000);
  };

  /* ---- The game's page, asked for ahead ---- */

  // A page asked for ahead opens once, and not past this: a page left open longer asks again, so an update reaches it.
  var PREPARED_PAGE_KEEP_DURATION_MS = 5 * 60 * 1000;
  var MAXIMUM_PREPARED_PAGE_COUNT = 2;
  var MAXIMUM_PREPARED_FILE_COUNT = 24;
  var preparedPages = Object.create(null);
  // A page of this game as { url, text }, its own address after any redirect.
  var readPage = function (address) {
    return fetch(address, { credentials: "include" }).then(function (response) {
      var type = response.headers.get("content-type") || "";
      if (!response.ok || !/^text\/html/i.test(type) || response.url.indexOf(location.origin + "/") !== 0) throw new Error("not_a_page");
      return response.text().then(function (text) { return { url: response.url.split("#")[0], text: text }; });
    });
  };
  // The files a page waits for before it shows anything: its scripts but modules, and its styles, from the game's own address.
  var readFirstFiles = function (page) {
    var parts = new DOMParser().parseFromString(page.text, "text/html").querySelectorAll('head script[src]:not([type="module"]):not([async]):not([defer]), link[rel~="stylesheet"][href]');
    for (var i = 0; i < parts.length && i < MAXIMUM_PREPARED_FILE_COUNT; i++) {
      var file;
      try { file = new URL(parts[i].getAttribute("src") || parts[i].getAttribute("href"), page.url); } catch (error) { continue; }
      if (file.origin === location.origin) fetch(file.href, { credentials: "same-origin" }).then(function (response) { return response.arrayBuffer(); }).catch(function () {});
    }
  };
  var prepare = function (address) {
    var target;
    try { target = new URL(address, location.href); } catch (error) { return; }
    var key = target.href.split("#")[0];
    if (target.origin !== location.origin || preparedPages[key]) return;
    var reading = readPage(key);
    preparedPages[key] = { reading: reading, preparedAtMs: performance.now() };
    reading.then(readFirstFiles).catch(function () { delete preparedPages[key]; });
  };
  var takePrepared = function (key) {
    var prepared = preparedPages[key];
    delete preparedPages[key];
    return prepared && performance.now() - prepared.preparedAtMs < PREPARED_PAGE_KEEP_DURATION_MS ? prepared.reading.catch(function () { return readPage(key); }) : readPage(key);
  };

  /* ---- Opening the game in this page ---- */

  // Opens a page of this game in place: fetched, then written over this one, so this page's press still counts for it. The cloud saves' restore
  // page opens the game the same way, so a game that starts there keeps it too. Anything that goes wrong opens it the plain way.
  var openInPlace = function (address) {
    var target;
    try { target = new URL(address, location.href); } catch (error) { return; }
    if (target.origin !== location.origin) return;
    window.__zaismaOpenedAtMs = performance.timeOrigin + performance.now();
    takePrepared(target.href.split("#")[0])
      .then(function (page) {
        history.replaceState(null, "", page.url + target.hash);
        document.open();
        document.write(page.text);
        document.close();
      })
      .catch(function () { location.replace(target.href); });
  };
  window.__zaismaOpenInPlace = openInPlace;

  /* ---- Play ---- */

  if (!button) return;
  button.addEventListener("click", function () {
    if (AudioContextClass && !pressedAudioContext) {
      try {
        pressedAudioContext = new AudioContextClass();
        if (pressedAudioContext.resume) pressedAudioContext.resume().catch(function () {});
        letGoUnasked();
      } catch (error) { pressedAudioContext = null; }
    }
    tell({ type: "zaisma:start-pressed" });
  });
  var pointer = { is_pointed: false, is_pressed: false };
  var tellPointer = function (isPointed, isPressed) {
    if (pointer.is_pointed === isPointed && pointer.is_pressed === isPressed) return;
    pointer = { is_pointed: isPointed, is_pressed: isPressed };
    tell({ type: "zaisma:start-pointer", is_pointed: isPointed, is_pressed: isPressed });
  };
  button.addEventListener("pointerenter", function (event) { if (event.pointerType === "mouse") tellPointer(true, pointer.is_pressed); });
  button.addEventListener("pointerleave", function () { tellPointer(false, false); });
  button.addEventListener("pointerdown", function () { tellPointer(pointer.is_pointed, true); });
  button.addEventListener("pointerup", function () { tellPointer(pointer.is_pointed, false); });
  button.addEventListener("pointercancel", function () { tellPointer(false, false); });
  // Focus shows on Zaisma's Play as its own would, only from the keyboard.
  var tellFocus = function (isFocused) { tell({ type: "zaisma:start-focus", is_focused: isFocused }); };
  button.addEventListener("focus", function () { tellFocus(button.matches(":focus-visible")); });
  button.addEventListener("blur", function () { tellFocus(false); });
  window.addEventListener("blur", function () { tellFocus(false); });
  // Zaisma's page moves focus here when its Play gets it, and takes Tab back, so the keyboard goes on through its page as before.
  window.addEventListener("focus", function () { if (!isOpened) button.focus(); });
  button.addEventListener("keydown", function (event) {
    if (event.key === "Tab") { event.preventDefault(); tell({ type: "zaisma:start-tab", is_backward: event.shiftKey }); }
    else if (event.key === " " || event.key === "Enter") tellPointer(pointer.is_pointed, true);
  });
  button.addEventListener("keyup", function () { tellPointer(pointer.is_pointed, false); });

  window.addEventListener("message", function (event) {
    var told = event.data;
    if (event.origin !== site || event.source !== window.parent || !told || isOpened) return;
    if (told.type === "zaisma:start-prepare" && Array.isArray(told.urls)) {
      told.urls.slice(0, MAXIMUM_PREPARED_PAGE_COUNT).forEach(function (url) { if (typeof url === "string") prepare(url); });
      return;
    }
    if (told.type !== "zaisma:start-open" || typeof told.url !== "string") return;
    isOpened = true;
    openInPlace(told.url);
  });
  tell({ type: "zaisma:start-ready" });
})();
