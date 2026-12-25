/*
 * Zaisma's own sound for every game. Zaisma adds this to every game page, first, before any of the game's own scripts: one volume and one mute
 * over all of the game's audio, whatever the game does with its own settings, and voices (the SDK's room.voice) at a volume of their own. The
 * player sets them in the guide's Settings, beside the game, and the Zaisma game page hands them over (zaisma:sound); nothing leaves the frame.
 * Web Audio: whatever the game connects to a context's speakers goes through one gain of Zaisma's on its way. Audio and video elements: the volume
 * a game sets is kept as its own, and the element plays at that times Zaisma's.
 *
 * Sound starts with the press on Play, which lands inside the game's frame (start.js). Where a game starts without one there (a room link, Play
 * pressed on another page, a tester link), a game that made its sound while the browser held it back would stay silent: so on the first press in
 * the game (and each after, while any wait), every sound
 * context the game plays through is woken, unless the game paused it itself, and every play() the browser refused is tried again, unless the game
 * paused it since. Plain JavaScript, no dependencies, MIT licensed.
 */
(function () {
  "use strict";
  var site = typeof __ZAISMA_SOUND__ === "object" && __ZAISMA_SOUND__ ? __ZAISMA_SOUND__.site : "";
  if (!site || window.parent === window || window.__zaismaSoundSet) return;
  window.__zaismaSoundSet = true;
  var sound = { gameVolumePct: 100, isGameSoundOn: true, voiceVolumePct: 100 };
  // Muffled, the game's sound is heard as through a wall: Web Audio through a lowpass, an audio or video element (which has none) quieter.
  var OPEN_HZ = 20000, MUFFLED_HZ = 500, MUFFLED_ELEMENT_VOLUME_PCT = 35;
  var isMuffled = false;
  var levelOf = function (isVoice) { return isVoice ? sound.voiceVolumePct / 100 : sound.isGameSoundOn ? sound.gameVolumePct / 100 : 0; };

  /* ---- Web Audio ---- */

  var Node = window.AudioNode, Destination = window.AudioDestinationNode;
  var gains = [];
  if (Node && Destination) {
    var connect = Node.prototype.connect, disconnect = Node.prototype.disconnect;
    // Each context's own gain in front of its speakers, made the first time something is connected to them.
    var gainOf = function (audioContext) {
      if (audioContext.__zaismaGain) return audioContext.__zaismaGain;
      var gain = audioContext.createGain();
      // Then a lowpass, open but for while Zaisma's page muffles the game (a player's phone left mid-game: the game waits behind it).
      var muffle = audioContext.createBiquadFilter();
      muffle.type = "lowpass";
      muffle.Q.value = 0.7;
      muffle.frequency.value = isMuffled ? MUFFLED_HZ : OPEN_HZ;
      connect.call(gain, muffle);
      connect.call(muffle, audioContext.destination);
      audioContext.__zaismaMuffle = muffle;
      gain.gain.value = levelOf(audioContext.__zaismaVoice === true);
      audioContext.__zaismaGain = gain;
      gains.push({ audioContext: audioContext, gain: gain });
      return gain;
    };
    // A game drawing a sound ahead of time (an OfflineAudioContext) plays it through its speakers later, where the player's volume counts: once.
    var OfflineContext = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    var isSpeakers = function (target) { return target instanceof Destination && !(OfflineContext && target.context instanceof OfflineContext); };
    Node.prototype.connect = function (target) {
      if (isSpeakers(target) && this !== target.context.__zaismaGain) {
        var rest = Array.prototype.slice.call(arguments, 1);
        return connect.apply(this, [gainOf(target.context)].concat(rest));
      }
      return connect.apply(this, arguments);
    };
    Node.prototype.disconnect = function (target) {
      if (isSpeakers(target) && target.context.__zaismaGain && this !== target.context.__zaismaGain) {
        var rest = Array.prototype.slice.call(arguments, 1);
        return disconnect.apply(this, [target.context.__zaismaGain].concat(rest));
      }
      return disconnect.apply(this, arguments);
    };
  }

  // A context the game suspended itself stays as the game left it.
  var AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (AudioContextClass && AudioContextClass.prototype.suspend && AudioContextClass.prototype.resume) {
    var suspend = AudioContextClass.prototype.suspend, resume = AudioContextClass.prototype.resume;
    AudioContextClass.prototype.suspend = function () { this.__zaismaSuspendedByGame = true; return suspend.apply(this, arguments); };
    AudioContextClass.prototype.resume = function () { this.__zaismaSuspendedByGame = false; return resume.apply(this, arguments); };
  }

  /* ---- Audio and video elements ---- */

  var Media = window.HTMLMediaElement;
  var elements = [];
  var refused = [];
  var volume = Media && Object.getOwnPropertyDescriptor(Media.prototype, "volume");
  if (volume && volume.get && volume.set) {
    var own = function (element) { return typeof element.__zaismaVolume === "number" ? element.__zaismaVolume : 1; };
    var apply = function (element) { var isVoice = element.__zaismaVoice === true; volume.set.call(element, Math.max(0, Math.min(1, own(element) * levelOf(isVoice) * (isMuffled && !isVoice ? MUFFLED_ELEMENT_VOLUME_PCT / 100 : 1)))); };
    var keep = function (element) { if (element.__zaismaKept) return; element.__zaismaKept = true; elements.push(new WeakRef(element)); };
    Object.defineProperty(Media.prototype, "volume", {
      configurable: true,
      enumerable: volume.enumerable,
      get: function () { return own(this); },
      set: function (volumeLevel) { this.__zaismaVolume = Math.max(0, Math.min(1, Number(volumeLevel))); keep(this); apply(this); },
    });
    var play = Media.prototype.play, pause = Media.prototype.pause;
    Media.prototype.play = function () {
      var element = this;
      keep(element); apply(element);
      element.__zaismaRefused = false;
      var playing = play.apply(element, arguments);
      // Refused for want of a press: tried again on the first one.
      if (playing && playing.catch) playing.catch(function (error) { if (error && error.name === "NotAllowedError") { element.__zaismaRefused = true; refused.push(new WeakRef(element)); } });
      return playing;
    };
    Media.prototype.pause = function () { this.__zaismaRefused = false; return pause.apply(this, arguments); };
    document.addEventListener("play", function (event) { if (event.target instanceof Media) { keep(event.target); apply(event.target); } }, true);
  }

  function applyAll() {
    gains.forEach(function (each) {
      var level = levelOf(each.audioContext.__zaismaVoice === true);
      try { each.gain.gain.setTargetAtTime(level, each.audioContext.currentTime, 0.02); } catch (error) { each.gain.gain.value = level; }
    });
    elements = elements.filter(function (held) { var element = held.deref(); if (element) apply(element); return Boolean(element); });
  }
  function applyMuffle() {
    gains.forEach(function (each) {
      var muffle = each.audioContext.__zaismaMuffle;
      // Voices stay clear: the players still talk while they wait.
      if (!muffle || each.audioContext.__zaismaVoice === true) return;
      var frequencyHz = isMuffled ? MUFFLED_HZ : OPEN_HZ;
      try { muffle.frequency.setTargetAtTime(frequencyHz, each.audioContext.currentTime, 0.12); } catch (error) { muffle.frequency.value = frequencyHz; }
    });
    applyAll();
  }
  var pct = function (given, fallback) { return typeof given === "number" && given >= 0 && given <= 100 ? Math.round(given) : fallback; };
  window.addEventListener("message", function (event) {
    var told = event.data;
    if (event.origin !== site || event.source !== window.parent || !told) return;
    if (told.type === "zaisma:muffle") { if (isMuffled !== (told.isMuffled === true)) { isMuffled = told.isMuffled === true; applyMuffle(); } return; }
    if (told.type !== "zaisma:sound") return;
    sound = { gameVolumePct: pct(told.gameVolumePct, 100), isGameSoundOn: told.isGameSoundOn !== false, voiceVolumePct: pct(told.voiceVolumePct, 100) };
    applyAll();
  });
  // The player's press: what the browser held back (suspended, or Safari's interrupted) starts now, inside the press. The press is the frame's own, so it counts here in every browser.
  var wake = function () {
    gains.forEach(function (each) {
      var audioContext = each.audioContext;
      if ((audioContext.state === "suspended" || audioContext.state === "interrupted") && !audioContext.__zaismaSuspendedByGame && resume) try { resume.call(audioContext).catch(function () {}); } catch (error) {}
    });
    var waiting = refused;
    refused = [];
    waiting.forEach(function (held) {
      var element = held.deref();
      if (element && element.__zaismaRefused && element.paused && !element.ended) element.play().catch(function () {});
    });
  };
  ["pointerup", "keydown", "touchend"].forEach(function (type) { window.addEventListener(type, wake, true); });

  // Asked for as the game starts, so a game that plays at once plays at the player's volume.
  window.parent.postMessage({ type: "zaisma:sound-request" }, site);
})();
