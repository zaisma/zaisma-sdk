/*
 * The Zaisma SDK. Games include it with one tag, from the game's top folder:
 *   <script src="_zaisma/v1.js"></script>
 * Plain JavaScript, no dependencies, MIT licensed. Its reference is zaisma.d.ts beside this file (served
 * as _zaisma/v1.d.ts): every call, option, event and error code, explained once, there. Change the two
 * together; test/node/sdk-types.test.ts checks that they match.
 *
 * On Zaisma, the games Worker defines __ZAISMA__ before this file with the rooms address, the game and
 * the site; serverUrl points a game played there at your own server. Played anywhere else (exported, on
 * another site, wrapped for a store), a game plays online against your own server only: after
 * Zaisma.setUpOffZaisma({ gameSlug, playerToken }), joinRoom and server.request with a serverUrl send the
 * playerToken in place of a Zaisma pass, and your server says who that is (its identifyPlayer). Saves, the buy
 * sheet, friends and room lists stay on Zaisma, and so does the Zaisma bar.
 */
(function () {
  "use strict";
  var config = typeof __ZAISMA__ === "object" && __ZAISMA__ ? __ZAISMA__ : {};
  var ROOM_CODE = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/;
  var SERVER_URL = /^(wss?|https?):\/\/[^/]/;
  // A game's own server that friends can be sent to: secure addresses only.
  var OWN_SERVER_URL = /^(wss|https):\/\/[^/]/;

  // What each call takes. Anything else is refused, so a misspelled or old option never goes quietly unused.
  var SET_UP_OFF_ZAISMA_OPTIONS = ["gameSlug", "playerToken"];
  var JOIN_OPTIONS = ["roomCode", "serverUrl", "transport", "isListed", "friendJoinsEnabled", "name", "labels", "joinData", "idleTimeoutSec", "idleCheckEnabled", "isSpectator", "sendCombiningEnabled", "unchangedSkippingEnabled"];
  // quickJoin finds rooms on Zaisma or on your own server (serverUrl), so it takes every join option but roomCode and isSpectator, plus region.
  var QUICK_JOIN_OPTIONS = ["serverUrl", "transport", "isListed", "friendJoinsEnabled", "name", "labels", "joinData", "idleTimeoutSec", "idleCheckEnabled", "sendCombiningEnabled", "unchangedSkippingEnabled", "region"];
  var LIST_OPTIONS = ["region", "labels"];
  // move.join joins the room the move names, on this room's server and over its transport, as a player: the game server moves only players.
  var MOVE_JOIN_OPTIONS = JOIN_OPTIONS.filter(function (name) { return name !== "roomCode" && name !== "serverUrl" && name !== "transport" && name !== "isSpectator"; });
  var KICK_OPTIONS = ["keepOut"];
  var SEND_OPTIONS = ["delivery", "latestKey"];
  var SMOOTHING_OPTIONS = ["delayMs"];
  var DELIVERIES = ["reliable", "latest_only"];
  /** How a room on the game's own server is reached: the WebSocket, or the fast lane (WebTransport), which carries latest-only sends as datagrams. */
  var TRANSPORTS = ["websocket", "webtransport"];
  /** A fast lane that isn't up in this long gives way to the WebSocket, for the rest of the room's life. */
  var FAST_LANE_CONNECT_TIMEOUT_MS = 3000;
  // A connection to a room that hasn't opened this long after it was asked for gets a second try beside it (Room._connect).
  var HEDGE_MS = 1500;
  // Tries that still haven't opened are let go and started afresh after this long, then after the next, the last from then on:
  // a try into a network that carried nothing waits longer and longer before it asks again, and a fresh one asks now. Longer
  // each time, so a network that's only very slow still gets the time one try needs.
  var FRESH_TRY_AFTER_MS = [3000, 4000, 4000, 6000, 8000];
  /*
   * A connection that drops comes back with nothing lost (the wire: packages/game-server/src/room.ts, "Coming back with nothing lost").
   * A room that sends beats is taken for gone after QUIET_MS without a word from it, or QUIET_BEAT_COUNT beats or QUIET_PING_COUNT round trips where that's longer:
   * a second connection opens beside the quiet one, and whichever answers first is the connection.
   */
  var QUIET_MS = 600;
  var QUIET_BEAT_COUNT = 2.4;
  // On a slow line, QUIET_PING_COUNT round trips where that's longer still: there, one lost packet alone holds everything behind it
  // for two round trips or more, and a line that's only slow isn't a connection that's gone.
  var QUIET_PING_COUNT = 4;
  var MAXIMUM_QUIET_MS = 2000;
  // On a quiet connection sends carry on until this many frames went since the room was last heard, then wait: a connection that
  // was only slow for a moment never holds the game's sends up, and one that carries nothing never has more on it than a room
  // takes in one moment when it carries again (half its burst; the rest is for what waited).
  var QUIET_SEND_FRAME_COUNT = 30;
  var QUIET_CHECK_MS = 200;
  // After something that often means the network changed (back online, the game shown, the device awake), the room has this long to answer a ping.
  var QUICK_ANSWER_MS = 1000;
  // A timer that fires this late was held by a sleeping device or a frozen page.
  var WAKE_GAP_MS = 2000;
  // Connecting again: at once, then after FIRST_RETRY_MS, doubling up to MAXIMUM_RETRY_MS, each up to a quarter longer so a room's players don't all come at the same instant.
  // For the first QUICK_RETRY_DURATION_MS after a drop, the time in which the room still has everything to carry the stay on, never longer than QUICK_MAXIMUM_RETRY_MS.
  var FIRST_RETRY_MS = 250;
  var MAXIMUM_RETRY_MS = 8000;
  var QUICK_MAXIMUM_RETRY_MS = 2000;
  var QUICK_RETRY_DURATION_MS = 30000;
  // After the browser's word that the network changed, a real-time room's open connection gets a second one opened beside it at once, at most this often.
  var EAGER_CONNECT_INTERVAL_MS = 10000;
  // A room that says it's busy isn't asked again sooner than this.
  var BUSY_RETRY_MS = 500;
  var BUSY_CLOSE_CODE = 1013;
  // The last reliable frames sent, kept to send again after a drop: as many and as much as the room keeps of its own.
  var MAXIMUM_KEPT_FRAME_COUNT = 256;
  var MAXIMUM_KEPT_FRAMES_SIZE_BYTES = 256 * 1024;
  // How a page the browser keeps as the player leaves it (its back-forward cache) closes: the room counts the connection lost, not left.
  var PAGE_KEPT_CLOSE_CODE = 4005;
  var ROOM_INFO_FIELDS = ["name", "labels"];
  var ROOM_EVENTS = ["message", "bytes", "state", "players", "connectionStatus", "ended", "ending", "endingCancelled", "kicked", "replaced", "settings", "move", "moved", "idle", "away", "back", "muted", "error", "versionUpdate", "versionUpdated", "chat", "roomMessage", "speaking", "voiceSpeakers", "typing"];
  /** Voice (room.voice): what the SDK sends (Opus mono, packets this long), when a voice counts as speaking, and the report clip. Zaisma's VOICE_LIMITS has the same. */
  var VOICE_JOIN_OPTIONS = ["isMuted", "isListeningOnly", "ticket"];
  var VOICE_BITRATE_BITS_PER_SEC = 24000;
  var VOICE_PACKET_DURATION_MS = 40;
  var VOICE_JITTER_BUFFER_TARGET_MS = 200;
  // The microphone, echo cancelled against everything the computer plays (Chrome 141 and newer: the game's sound and the voices,
  // through the system's own canceller), so a laptop's speakers stay out of it; a browser that doesn't know "all" cancels the voices.
  function askMicrophone() {
    var asked = { echoCancellation: "all", noiseSuppression: true, autoGainControl: true, channelCount: 1 };
    return navigator.mediaDevices.getUserMedia({ audio: asked }).catch(function (error) {
      if (!error || (error.name !== "TypeError" && error.name !== "OverconstrainedError")) throw error;
      return navigator.mediaDevices.getUserMedia({ audio: Object.assign({}, asked, { echoCancellation: true }) });
    });
  }
  var VOICE_SPEAKING_LEVEL_PCT = 30;
  var VOICE_SPEAKING_HOLD_MS = 300;
  var VOICE_LEVEL_REPORT_INTERVAL_MS = 1000;
  var VOICE_REPORT_AUDIO_DURATION_SEC = 30;
  var VOICE_MAXIMUM_REPORT_AUDIO_SIZE_BYTES = 1000000;
  var VOICE_MAXIMUM_TRANSCEIVER_COUNT = 40;
  /** On a game's own server, a fresh pass goes on the voice channel this often: a pass lasts an hour. */
  var VOICE_PASS_REFRESH_INTERVAL_MS = 30 * 60 * 1000;
  /** Fresh sessions tried in a row after a voice connection fails, before the player is told. */
  var VOICE_MAXIMUM_RECONNECT_COUNT = 3;
  var VOICE_ERROR_TEXT = {
    voice_not_allowed: "Voice isn't open to this player here.",
    voice_unavailable: "Voice isn't available right now.",
    voice_ticket_required: "On its own server, a game's voice needs a ticket from that server.",
    voice_ticket_refused: "The voice ticket was refused: ask the game's server for a new one.",
    hosting_paused: "This game's online play is paused, voice included.",
    rented_share_used: "Voice isn't available from this network right now.",
    busy: "Voice is busy. Try again in a minute.",
  };
  /** Chat (room.chat): the longest message, the lines a room keeps in memory for reports, and how many of them a report carries. */
  var MAXIMUM_CHAT_CHARACTER_COUNT = 2000;
  var KEPT_CHAT_LINE_COUNT = 50;
  /** Typing (room.setTyping): said again at most this often while the player types, and over for the others this long after the last word of it. */
  var TYPING_SEND_INTERVAL_MS = 3000;
  var TYPING_HOLD_DURATION_MS = 6000;
  var REPORTED_CHAT_LINE_COUNT = 20;
  var SAVES_EVENTS = ["conflict", "developerChange"];
  var ITEMS_EVENTS = ["purchase", "refund", "sheetOpen", "sheetClose"];
  var VERSIONS_EVENTS = ["update"];
  var PAGE_EVENTS = ["coveredBy", "safeArea"];
  var BUY_OPTIONS = ["itemCount", "gameAccountId", "ownedCount"];
  /** The room messages this SDK speaks (zaisma.d.ts: the wire protocol), sent in the hello. */
  var PROTOCOL_VERSION_NUMBER = 1;
  /** Reliable sends kept while the connection isn't open or the player is away: a second or two of a busy game. */
  var MAXIMUM_QUEUED_SEND_COUNT = 60;
  /**
   * How the queue goes out once the player is in: 50 at once (the room's burst of 60, less room for what
   * Zaisma says as it reconnects), then 3 every 100 ms (the room's 30 a second), so none comes back too_fast.
   */
  var FLUSH_NOW_COUNT = 50;
  var FLUSH_STEP_COUNT = 3;
  var FLUSH_INTERVAL_MS = 100;
  /** A send's size at most: the room's own limit for a message (too_big). */
  var MAXIMUM_SEND_SIZE_BYTES = 16 * 1024;
  /** Continent codes, for room lists and quickJoin's region. */
  var REGIONS = ["AF", "AN", "AS", "EU", "NA", "OC", "SA"];
  var MINIMUM_IDLE_TIMEOUT_SEC = 30;
  var MAXIMUM_IDLE_TIMEOUT_SEC = 86400;
  /** How long the game hears its player has to answer "Still there?" (Idle.answerTimeoutSec). */
  var IDLE_ANSWER_TIMEOUT_SEC = 30;
  /** The room closes connections with this as its match switches to a version published "now". */
  var VERSION_UPDATE_CLOSE_CODE = 4004;
  /** A real-time room's ping from this on shows as a weak connection beside the game. */
  var WEAK_PING_MS = 150;
  /**
   * Combining (joinRoom's sendCombiningEnabled, on unless the game turns it off, in a room whose welcome says
   * canCombineMessages): what a game sends at once leaves as one frame of up to this many messages, and frames
   * keep under the room's 30 a second with a burst of 60, here 25 with a burst of 40, leaving room for Zaisma's own.
   * Past it, sends wait and go combined in the next frame instead of coming back too_fast.
   */
  var MAXIMUM_COMBINED_MESSAGE_COUNT = 8;
  var PACED_FRAMES_PER_SEC = 25;
  var PACED_FRAME_BURST_COUNT = 40;
  /** The messages inside those frames, under the room's 120 a second with a burst of 240. */
  var PACED_MESSAGES_PER_SEC = 100;
  var PACED_MESSAGE_BURST_COUNT = 200;
  /** An unchanged latest-only send still goes as a datagram this often on the fast lane, since a datagram can be lost. */
  var UNCHANGED_DATAGRAM_INTERVAL_MS = 250;
  /** A latest-only send waits while the socket holds this much not yet sent, checked every LATEST_CHECK_MS. */
  var BACKED_UP_SIZE_BYTES = 64 * 1024;
  var LATEST_CHECK_MS = 50;
  /** Latest-only sends waiting, one per latestKey (the room keeps the same many per player), and its latestKey's length. */
  var MAXIMUM_LATEST_ONLY_SLOT_COUNT = 64;
  var MAXIMUM_LATEST_KEY_CHARACTER_COUNT = 40;
  /** room.smoothedState() draws this far behind the room's clock unless the game says, and keeps a second of views to draw from. */
  var DEFAULT_SMOOTHING_DELAY_MS = 100;
  var KEPT_VIEWS_DURATION_MS = 1000;

  /** A game's slug, as its Zaisma link names it. */
  var GAME_SLUG = /^[a-z0-9-]{1,40}$/;
  /** The longest playerToken a game off Zaisma sends its own server, as UTF-8. */
  var MAXIMUM_PLAYER_TOKEN_SIZE_BYTES = 8 * 1024;
  /** Off Zaisma, after Zaisma.setUpOffZaisma: { gameSlug, playerToken } for joins and requests to the game's own server. */
  var offZaisma = null;

  /** An Error with a code, as the SDK's errors all have. */
  /** A blob as base64, for a JSON body. */
  function blobBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result).slice(String(reader.result).indexOf(",") + 1)); };
      reader.onerror = function () { reject(reader.error); };
      reader.readAsDataURL(blob);
    });
  }
  /** Where an error code's page is, on zaisma.com wherever the game runs: what it means, its causes and what to do. */
  function errorHelpUrl(code) {
    return "https://zaisma.com/developers/errors/" + encodeURIComponent(String(code));
  }

  function codedError(code, message) {
    var error = new Error(message);
    error.code = code;
    error.helpUrl = errorHelpUrl(code);
    return error;
  }

  /** The error for a call that needs Zaisma, in a game running somewhere else (no __ZAISMA__). */
  function notOnZaisma(message) {
    return codedError("not_on_zaisma", message);
  }

  /**
   * Off Zaisma, the game's own server can't take a Zaisma pass: what to do instead, or null when it can go ahead
   * (on Zaisma, or set up off it). serverUrl: the call's own server, which off Zaisma it needs.
   */
  function offZaismaRefusal(serverUrl, call) {
    if (config.rooms) return null;
    if (!serverUrl) return notOnZaisma("Zaisma's rooms serve games played on Zaisma; off Zaisma, give serverUrl, the address of your own game server, to " + call + ".");
    if (!offZaisma) return notOnZaisma("Off Zaisma, call Zaisma.setUpOffZaisma({ gameSlug, playerToken }) first: your own server knows the player by the playerToken, and serverUrl points " + call + " at it.");
    return null;
  }

  /**
   * Set up a game played off Zaisma (zaisma.d.ts: Zaisma.setUpOffZaisma). On a Zaisma page it changes nothing,
   * so the same code runs in both places; elsewhere it keeps the game's slug and its player's token for joins
   * and requests to the game's own server. Called again, it replaces the token (a new sign-in, or signing out).
   */
  function setUpOffZaisma(setUpOptions) {
    var refused = unknownOption(setUpOptions, SET_UP_OFF_ZAISMA_OPTIONS, "Zaisma.setUpOffZaisma");
    if (refused) return Promise.reject(refused);
    if (config.rooms) return Promise.resolve({ isOffZaisma: false });
    setUpOptions = setUpOptions || {};
    var gameSlug = setUpOptions.gameSlug;
    if (typeof gameSlug !== "string" || !GAME_SLUG.test(gameSlug)) return Promise.reject(codedError("bad_game_slug", "gameSlug is your game's slug, as its Zaisma link names it: 1 to 40 lowercase letters, digits or hyphens, like \"my-game\"."));
    var playerToken = setUpOptions.playerToken === undefined ? null : setUpOptions.playerToken;
    var isToken = typeof playerToken === "string" && playerToken.length > 0 && new TextEncoder().encode(playerToken).length <= MAXIMUM_PLAYER_TOKEN_SIZE_BYTES;
    if (playerToken !== null && !isToken) return Promise.reject(codedError("bad_player_token", "playerToken is the player's token for your own server, as text up to 8 KB (a Sign in with Zaisma ID token, or your game's own), or null for a guest."));
    offZaisma = { gameSlug: gameSlug, playerToken: playerToken };
    return Promise.resolve({ isOffZaisma: true });
  }

  /** The error for options a call doesn't take, naming the ones it does, or null when they're all fine. */
  function unknownOption(given, valid, call) {
    if (given === undefined || given === null) return null;
    if (typeof given !== "object") return codedError("unknown_option", call + " takes an object of options: " + valid.join(", ") + ".");
    var unknown = Object.keys(given).filter(function (name) { return valid.indexOf(name) === -1; });
    if (!unknown.length) return null;
    return codedError("unknown_option", call + " doesn't take " + unknown.join(", ") + ". It takes: " + valid.join(", ") + ".");
  }

  // The game's page on Zaisma, or the tester link it was opened from (a private game has no public page).
  function gamePage() {
    return config.page || "/g/" + config.game;
  }

  /** Events by name. eventsOwner names whose events they are in a wrong name's error ("Rooms have"). */
  function Emitter(events, eventsOwner) {
    this._on = {};
    this._events = events;
    this._eventsOwner = eventsOwner || "Rooms have";
  }
  Emitter.prototype.on = function (event, listener) {
    if (this._events && this._events.indexOf(event) === -1) throw codedError("unknown_event", 'There\'s no "' + event + '" event. ' + this._eventsOwner + ": " + this._events.join(", ") + ".");
    (this._on[event] = this._on[event] || []).push(listener);
    return this;
  };
  Emitter.prototype.off = function (event, listener) {
    this._on[event] = (this._on[event] || []).filter(function (each) { return each !== listener; });
    return this;
  };
  // Most events hand the game one thing; "bytes" hands two (the bytes, and whose they are).
  Emitter.prototype._emit = function (event, payload, secondPayload) {
    var given = arguments.length > 2 ? [payload, secondPayload] : [payload];
    (this._on[event] || []).slice().forEach(function (listener) {
      try { listener.apply(null, given); } catch (error) { console.error(error); }
    });
  };

  /**
   * A call to Zaisma rooms. Errors answer { error: { code, message } }, which becomes an Error with that code;
   * no connection, or an answer that isn't one of Zaisma's, is request_failed.
   */
  function post(path, body) {
    if (!config.rooms) return Promise.reject(notOnZaisma("This call goes to Zaisma, so it works only in games played on Zaisma."));
    // text/plain keeps this a simple request, so the browser needs no preflight.
    return fetch(config.rooms + path, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(body) }).then(answered, requestFailed);
  }
  function answered(response) {
    return response.json().then(function (answer) {
      if (response.ok) return answer;
      var error = answer && answer.error;
      if (error && error.code === "rented_share_used") tellRentedShareUsed();
      if (error && error.code) throw codedError(error.code, error.message);
      requestFailed();
    }, requestFailed);
  }
  function requestFailed() {
    throw codedError("request_failed", "Zaisma didn't answer, so check the connection and try again.");
  }
  // A join's own calls (the player's pass, a new room's code) are made once more when no answer came: a line that
  // blinked for a moment refuses nobody. Either call is safe to make twice.
  var ASK_AGAIN_DELAY_MS = 300;
  function postOnceMore(path, body) {
    return post(path, body).catch(function (error) {
      if (!error || error.code !== "request_failed") throw error;
      return new Promise(function (resolve) { setTimeout(resolve, ASK_AGAIN_DELAY_MS); }).then(function () { return post(path, body); });
    });
  }

  /*
   * What a join waits for, told to Zaisma's page once it's in (docs/DEVELOPER-API.md, "What makes joining slow"): the time is laid on one
   * step after another, and time the game itself held the browser up (a late timer says so) is taken out of the step as game_busy.
   */
  var JOIN_TICK_MS = 50;
  var runningJoinClock = null;
  function JoinClock(joinSource) {
    var clock = this;
    this._startedAtMs = this._markedAtMs = this._tickedAtMs = performance.now();
    this._stepName = null;
    this._stepDurationsMs = { browser_check: 0, player_pass: 0, room_search: 0, connection: 0, room_answer: 0, game_busy: 0 };
    this._isHidden = document.hidden;
    this._timer = setInterval(function () { clock._mark(); }, JOIN_TICK_MS);
    this._isEnded = false;
    this.joinSource = joinSource;
    runningJoinClock = this;
    tellJoinToPage({ type: "zaisma:join-started", joinSource: joinSource });
  }
  JoinClock.prototype._mark = function () {
    var nowMs = performance.now();
    if (document.hidden) this._isHidden = true;
    var spentMs = nowMs - this._markedAtMs;
    var lateMs = nowMs - this._tickedAtMs - JOIN_TICK_MS;
    var busyMs = lateMs > 30 ? Math.min(spentMs, lateMs) : 0;
    this._stepDurationsMs.game_busy += busyMs;
    if (this._stepName) this._stepDurationsMs[this._stepName] += spentMs - busyMs;
    this._markedAtMs = this._tickedAtMs = nowMs;
  };
  JoinClock.prototype.enter = function (stepName) {
    if (this._isEnded || this._stepName === stepName) return;
    this._mark();
    this._stepName = stepName;
  };
  JoinClock.prototype.end = function (joinSource, errorCode) {
    if (this._isEnded) return;
    this._mark();
    this._isEnded = true;
    clearInterval(this._timer);
    if (runningJoinClock === this) runningJoinClock = null;
    var stepDurationsMs = {};
    for (var stepName in this._stepDurationsMs) stepDurationsMs[stepName] = Math.round(this._stepDurationsMs[stepName]);
    tellJoinToPage({ type: "zaisma:join-ended", joinSource: joinSource || this.joinSource, joinDurationMs: Math.round(performance.now() - this._startedAtMs), stepDurationsMs: stepDurationsMs, isHidden: this._isHidden, errorCode: errorCode || null });
  };
  function tellJoinToPage(message) {
    if (config.site && window.parent !== window) window.parent.postMessage(message, config.site);
  }

  /*
   * How a room feels and why its connection goes, told to Zaisma's page (docs/DEVELOPER-API.md, "Play quality"): pings and how much they
   * move, what the room sends stopping, what the game sends waiting, and each drop with what happened around it.
   */
  var QUALITY_TELL_INTERVAL_MS = 10000;
  /** Where the online core (@zaisma/net) leaves the function that hands over how play felt. */
  var ROOM_FEEL = Symbol.for("zaisma.room.feel");
  /** What the room sends coming this much later than usual is a freeze the player sees. */
  var FREEZE_LATE_MS = 250;
  /** The browser held up this long just before a drop is what the drop came from. */
  var HELD_DROP_MS = 1500;
  /** A page that ran nothing for longer than this was asleep, not busy. */
  var ASLEEP_AFTER_MS = 30000;
  // When the browser last said so, for every room: the network went, changed, the device or page woke, and the game held the browser up.
  var networkLostAtMs = 0, networkChangedAtMs = 0, wokeAtMs = 0, heldAtMs = 0, heldDurationMs = 0;
  /** Recent pauses of the main thread ({ atMs, durationMs }), so several short stalls in one gap add up as game-busy. */
  var recentHolds = [];
  /** Whether the game held the browser up in the last withinMs, for longer than heldMs: noticed by the quiet checks, or by the next one being late. */
  function wasHeldWithin(withinMs, heldMs) {
    var nowMs = Date.now();
    var longerThanMs = heldMs || 100;
    var totalHeldMs = Math.max(0, nowMs - quietCheckedAtMs - QUIET_CHECK_MS);
    var sinceMs = nowMs - withinMs;
    for (var i = recentHolds.length - 1; i >= 0 && recentHolds[i].atMs >= sinceMs; i--) totalHeldMs += recentHolds[i].durationMs;
    return totalHeldMs > longerThanMs;
  }
  function RoomQuality(room) {
    this._room = room;
    this._drop = null;
    this._usualGapMs = 0;
    this._lastPingMs = null;
    this._frozeAtMs = 0;
    this._toldAtMs = Date.now();
    this._clear();
  }
  RoomQuality.prototype._clear = function () {
    this._told = { openDurationMs: 0, pingDurationsMs: [], jitterDurationsMs: [], networkFreezeCount: 0, gameBusyFreezeCount: 0, freezeDurationMs: 0, gameBusyFreezeDurationMs: 0, backedUpDurationMs: 0 };
  };
  RoomQuality.prototype.ping = function (pingDurationMs) {
    // A ping that waited on the game's own work says nothing of the line.
    if (document.hidden || this._told.pingDurationsMs.length >= 60 || wasHeldWithin(pingDurationMs)) return;
    this._told.pingDurationsMs.push(Math.round(pingDurationMs));
    if (this._lastPingMs !== null) this._told.jitterDurationsMs.push(Math.round(Math.abs(pingDurationMs - this._lastPingMs)));
    this._lastPingMs = pingDurationMs;
  };
  /** A word from a room that beats, gapMs after the last one. */
  RoomQuality.prototype.heard = function (gapMs) {
    if (document.hidden || this._drop || this._room._beatIntervalMs === null || this._room._isResting) { this._usualGapMs = 0; return; }
    if (this._usualGapMs && gapMs > this._usualGapMs + FREEZE_LATE_MS) this._freeze(gapMs);
    this._usualGapMs = this._usualGapMs ? this._usualGapMs * 0.9 + Math.min(gapMs, this._room._beatIntervalMs) * 0.1 : this._room._beatIntervalMs;
  };
  /** Every quiet check: time in the room with the game shown, and how much of it what the game sent was waiting. */
  RoomQuality.prototype.pass = function (gapMs) {
    if (document.hidden || this._room.connectionStatus !== "open") return;
    this._told.openDurationMs += gapMs;
    if (gapMs <= QUIET_CHECK_MS + 100 && this._room._ws && this._room._ws.bufferedAmount > 0) this._told.backedUpDurationMs += gapMs;
    if (Date.now() - this._toldAtMs >= QUALITY_TELL_INTERVAL_MS) this.tell();
  };
  RoomQuality.prototype.tell = function () {
    this._toldAtMs = Date.now();
    if (!this._told.openDurationMs) return;
    // What the game's online core counted of how play felt (pulled back, what jumped), where the game uses it.
    var takeFeel = this._room[ROOM_FEEL];
    tellJoinToPage(Object.assign({ type: "zaisma:room-quality", transport: this._room.transport, feel: typeof takeFeel === "function" ? takeFeel() : null }, this._told));
    this._clear();
  };
  RoomQuality.prototype.dropped = function (noticedBy, closeCode) {
    if (this._drop) return;
    this.tell();
    this._drop = { atMs: Date.now(), noticedBy: noticedBy, closeCode: closeCode || 0, isHidden: document.hidden, isOffline: navigator.onLine === false, isFrozen: Date.now() - this._frozeAtMs < 10000, pingDurationMs: this._room.pingDurationMs };
    tellJoinToPage({ type: "zaisma:room-dropped", dropCause: this._causeOf(false) });
  };
  /** The drop is over: back (isRestarted, to a room that had to start the stay anew), or the player left without it. */
  RoomQuality.prototype.over = function (isBack, isRestarted) {
    if (!this._drop) return;
    tellJoinToPage({ type: "zaisma:room-drop-over", dropCause: this._causeOf(isRestarted === true), dropDurationMs: Date.now() - this._drop.atMs, isBack: isBack });
    this._drop = null;
    this._usualGapMs = 0;
    this._lastPingMs = null;
  };
  RoomQuality.prototype._freeze = function (gapMs) {
    if (wasHeldWithin(gapMs, gapMs / 2)) { this._told.gameBusyFreezeCount++; this._told.gameBusyFreezeDurationMs += gapMs; }
    else { this._told.networkFreezeCount++; this._frozeAtMs = Date.now(); }
    this._told.freezeDurationMs += gapMs;
  };
  /** The connection that had gone quiet spoke again and stays: a freeze, not a drop. */
  RoomQuality.prototype.stayed = function () {
    if (!this._drop) return;
    this._freeze(Date.now() - this._room._heardAtMs);
    this.forget();
  };
  /** The player walked away as the connection went: no drop of theirs. */
  RoomQuality.prototype.forget = function () {
    if (this._drop) tellJoinToPage({ type: "zaisma:room-drop-over", dropCause: null, dropDurationMs: 0, isBack: true });
    this._drop = null;
  };
  RoomQuality.prototype._causeOf = function (isRestarted) {
    var drop = this._drop;
    var wasAround = function (atMs, beforeMs) { return atMs >= drop.atMs - beforeMs; };
    if (drop.noticedBy === "page_restored" || drop.isHidden || wasAround(wokeAtMs, 3000)) return "device_slept";
    if (drop.isOffline || wasAround(networkLostAtMs, 3000)) return "network_lost";
    if (wasAround(networkChangedAtMs, 3000)) return "network_changed";
    if (heldDurationMs >= HELD_DROP_MS && heldAtMs >= drop.atMs - 5000 && heldAtMs <= drop.atMs + 1000) return "game_busy";
    if (drop.closeCode === BUSY_CLOSE_CODE) return "room_busy";
    if (isRestarted || drop.closeCode === VERSION_UPDATE_CLOSE_CODE || drop.closeCode === 1001 || drop.closeCode === 1011 || drop.closeCode === 1012) return "room_restarted";
    if (drop.noticedBy === "no_answer" || drop.isFrozen || (typeof drop.pingDurationMs === "number" && drop.pingDurationMs >= WEAK_PING_MS)) return "weak_network";
    return "connection_cut";
  };
  /** A join the game asked for, timed until it's in or it fails. */
  function timedJoin(joinSource, start) {
    var clock = new JoinClock(joinSource);
    return start(clock).then(function (room) {
      clock.end(room._joinSource);
      return room;
    }, function (error) {
      clock.end(null, (error && error.code) || "unknown");
      throw error;
    });
  }

  var passKey = "zaisma:pass:" + config.game;
  var passPromise = null;
  var keyPromise = null;
  // Whether the page's key came, so a join knows whether it waits for the browser's check or for the pass.
  var isKeyHere = false;
  // The page's last key gave no pass (refused, spent or run out): the next ask says so, and the page gets a fresh one.
  var isKeySpent = false;
  var isInParty = false;
  var UNCHECKED = "Zaisma couldn't check this browser, so it can't play online. Reload the game to try again.";
  var CHECK_BLOCKED = "Something on this device or network blocks challenges.cloudflare.com, which online play needs. Allow that address, then reload the game.";
  var NO_ONLINE_PLAY_IN_PREVIEW = "Online play is off in a preview of a version players don't have yet. Test online play with npx @zaisma/cli play-locally, or publish the version and play it through a tester link.";

  /**
   * The game page's key to player passes, as { key, playerKind }: whose passes it gives, the signed-in
   * account's or a guest's. zaisma.com gives one when Cloudflare's check on Play says a real browser
   * pressed it, so bots can't fill rooms; a game opened anywhere else gets none.
   */
  function roomKey() {
    if (!keyPromise) {
      var isAgain = isKeySpent;
      keyPromise = new Promise(function (resolve, reject) {
        function fail(message) { reject(codedError("unchecked", message)); }
        function failInPreview(message) { reject(codedError("no_online_play_in_preview", message)); }
        if (!config.site || window.parent === window) return fail("Online play works when the game is played on Zaisma.");
        // The check usually answers in a second or two, or asks the player to tap a box.
        var timer = setTimeout(function () { removeEventListener("message", onMessage); fail(UNCHECKED); }, 30000);
        function onMessage(event) {
          if (event.origin !== config.site || event.source !== window.parent || !event.data || event.data.type !== "zaisma:room-key") return;
          removeEventListener("message", onMessage);
          clearTimeout(timer);
          if (runningJoinClock && runningJoinClock._stepName === "browser_check") runningJoinClock.enter("player_pass");
          isKeyHere = true;
          if (typeof event.data.isInParty === "boolean") isInParty = event.data.isInParty;
          // A guest who bought in this browser has a lasting guest player ID, so a pass this tab kept for another guest isn't theirs.
          if (typeof event.data.key === "string") resolve({ key: event.data.key, playerKind: event.data.playerKind === "account" ? "account" : "guest", guestPlayerId: typeof event.data.guestPlayerId === "string" ? event.data.guestPlayerId : null });
          // A preview of a version players don't have yet has no key on purpose, and the page says so, instead of the browser check.
          else if (event.data.code === "no_online_play_in_preview") failInPreview(typeof event.data.message === "string" && event.data.message ? event.data.message.slice(0, 300) : NO_ONLINE_PLAY_IN_PREVIEW);
          else fail(event.data.is_check_blocked === true ? CHECK_BLOCKED : UNCHECKED);
        }
        addEventListener("message", onMessage);
        window.parent.postMessage(isAgain ? { type: "zaisma:room-key", is_again: true } : { type: "zaisma:room-key" }, config.site);
      });
      // A key that didn't come isn't kept: the next join asks the page again, so one failed check doesn't hold the tab until a reload.
      isKeyHere = false;
      keyPromise.catch(function () { keyPromise = null; isKeySpent = true; });
    }
    return keyPromise;
  }

  /** A pass from the page's key; a key Zaisma no longer takes (its passes spent, or run out) is swapped for a fresh one, once. */
  function passFromKey(given, isRetry) {
    return postOnceMore("/v1/pass", { gameSlug: config.game, roomKey: given.key }).catch(function (error) {
      if (isRetry || !error || error.code !== "unchecked") throw error;
      keyPromise = null;
      isKeySpent = true;
      return roomKey().then(function (fresh) { return passFromKey(fresh, true); });
    });
  }

  /**
   * What a Zaisma room or request hears about where this player plays from on the meter: the word /v1/pass gave beside the pass, which
   * this SDK can't read, and two things an honest browser can say. Nothing that tells this person from anyone else. Only rooms read them.
   */
  var keptPlayShare = null;
  var isInputSeen = false;
  var graphicsChipAnswer = null;
  function hasGraphicsChip() {
    if (graphicsChipAnswer !== null) return graphicsChipAnswer;
    graphicsChipAnswer = false;
    try {
      var webgl = document.createElement("canvas").getContext("webgl2") || document.createElement("canvas").getContext("webgl");
      if (webgl) {
        var rendererInfo = webgl.getExtension("WEBGL_debug_renderer_info");
        var renderer = rendererInfo ? String(webgl.getParameter(rendererInfo.UNMASKED_RENDERER_WEBGL)) : "";
        graphicsChipAnswer = !/swiftshader|llvmpipe|software|basic render/i.test(renderer);
        var losing = webgl.getExtension("WEBGL_lose_context");
        if (losing) losing.loseContext();
      }
    } catch (error) {
      graphicsChipAnswer = true; // a browser that won't say counts as one that has one
    }
    return graphicsChipAnswer;
  }
  function playShareFacts() {
    return { playShare: keptPlayShare || undefined, hasGraphicsChip: hasGraphicsChip(), isInputSeen: isInputSeen };
  }
  function firstInput() {
    if (isInputSeen) return;
    isInputSeen = true;
    // A room told of no graphics chip and no input hears of the input now, without waiting for the game to send anything.
    if (graphicsChipAnswer === false) joined.forEach(function (room) { if (room._ws && room._ws.readyState === 1) room._say({ type: "here" }); });
  }
  var FIRST_INPUTS = ["keydown", "pointerdown", "wheel", "touchstart"];
  FIRST_INPUTS.forEach(function (type) { addEventListener(type, firstInput, { capture: true, passive: true }); });
  addEventListener("gamepadconnected", firstInput);
  /** Zaisma's game page says why a player on a rented network is stopped, with Sign in: only Zaisma can do that step. */
  function tellRentedShareUsed() {
    if (config.site && window.parent !== window) window.parent.postMessage({ type: "zaisma:rented-share-used" }, config.site);
  }

  /** The pass this tab kept, while it has 10 minutes or more left, else null. */
  function keptPass() {
    try {
      var kept = JSON.parse(sessionStorage.getItem(passKey) || "null");
      keptPlayShare = sessionStorage.getItem(passKey + ":share");
      return kept && Date.parse(kept.expiresAt) - Date.now() > 10 * 60 * 1000 ? kept : null;
    } catch (error) {
      return null; // storage off: fetch a new pass
    }
  }

  /**
   * This tab's player: { id, name, kind, pass, expiresAt }. The signed-in account, or a guest. Kept for
   * the tab, so a guest who reloads stays the same guest and gets their seat back.
   */
  // A pass asked for ahead of the join it's for: as the game loads from a room link, and while quick join reads the room list.
  // The join then waits only for its connection. Kept a minute, and handed out once.
  var EARLY_PASS_DURATION_MS = 60000;
  var earlyPass = null;
  function getPassEarly() {
    if (!config.rooms || earlyPass) return;
    getPass().then(function (mine) { earlyPass = { mine: mine, gotAtMs: Date.now() }; }, function () { /* the join asks again and says why */ });
  }
  function getPass() {
    if (!config.rooms) return Promise.reject(notOnZaisma("Player passes come from Zaisma, so they work only in games played on Zaisma."));
    if (earlyPass && !passPromise) {
      var early = earlyPass;
      earlyPass = null;
      if (Date.now() - early.gotAtMs < EARLY_PASS_DURATION_MS) return Promise.resolve(early.mine);
    }
    if (!passPromise) {
      passPromise = roomKey().then(function (given) {
        // A guest keeps their pass, so a reload is the same guest. An account gets a new one with each page's key: the key is for
        // whoever is signed in now (another account than the kept pass's, maybe), and its pass brings their chat settings, friends
        // and blocks as they are now; the account's player ID is the same either way. So does a guest who bought in this browser:
        // their ID lasts anyway, and the pass brings what they own now (a code from another browser may have moved purchases).
        var kept = keptPass();
        if (kept && kept.kind === "guest" && given.playerKind === "guest" && !given.guestPlayerId) return kept;
        return passFromKey(given, false).then(function (answer) {
          isKeySpent = false;
          var mine = { id: answer.player.id, name: answer.player.name, kind: answer.player.kind, pass: answer.pass, expiresAt: answer.expiresAt };
          keptPlayShare = answer.playShare || null;
          try {
            sessionStorage.setItem(passKey, JSON.stringify(mine));
            if (keptPlayShare) sessionStorage.setItem(passKey + ":share", keptPlayShare);
          } catch (error) { /* fine */ }
          return mine;
        });
      }, function (error) {
        // No key this time (the check couldn't answer): the pass this tab kept still works.
        var kept = keptPass();
        if (kept) return kept;
        throw error;
      }).then(function (mine) {
        passPromise = null;
        return mine;
      }, function (error) {
        passPromise = null;
        throw error;
      });
    }
    return passPromise;
  }

  /**
   * An account's public profile by player ID: what anyone sees of it on zaisma.com/@username, in the SDK's
   * camelCase. Guests have none (error.code "no_player").
   */
  function getProfile(playerId) {
    if (!config.rooms) return Promise.reject(notOnZaisma("Profiles come from Zaisma, so they work only in games played on Zaisma."));
    if (typeof playerId !== "string" || !/^player_[a-z0-9]+$/.test(playerId)) return Promise.reject(codedError("bad_player_id", "playerId isn't a player ID like \"player_8f3k2m\": take it from room.players or Zaisma.player.getPass()."));
    return fetch(config.rooms + "/v1/players/" + playerId).then(answered, requestFailed).then(function (answer) {
      var profile = answer.player;
      var game = function (playedGame) {
        var shown = { slug: playedGame.slug, title: playedGame.title, pageUrl: playedGame.page_url };
        if (playedGame.played_period) shown.playedPeriod = playedGame.played_period;
        return shown;
      };
      return {
        id: profile.id,
        name: profile.name,
        username: profile.username,
        displayName: profile.display_name,
        bio: profile.bio,
        linkUrls: profile.link_urls,
        profileUrl: profile.profile_url,
        isProfilePrivate: profile.is_profile_private,
        publishedGames: profile.published_games.map(game),
        playedGames: profile.played_games.map(game),
        playingNow: profile.playing_now ? game(profile.playing_now) : null,
        avatar: profile.avatar ? avatarOfData(profile.avatar) : guestAvatar(profile.id),
        // The avatar items in that look, already in avatar as their wardrobe parts: what each is and the game it came from.
        wornAvatarItems: (profile.worn_avatar_items || []).map(function (worn) {
          return { id: worn.id, itemName: worn.item_name, label: worn.label, slotName: worn.slot_name, partItemName: worn.part_item_name, mainColor: worn.main_color, accentColor: worn.accent_color, game: worn.game ? game(worn.game) : null };
        }),
        headshotUrl: profile.headshot_url || null,
      };
    });
  }

  /*
   * Avatars: the look a player keeps across Zaisma on the shared body, which @zaisma/character's view dresses every
   * player's character in unless a game switches it off. A guest wears one of Zaisma's default looks, picked by their guest ID, so every
   * tab in the room draws them the same and nothing about them is kept or sent. The default looks and the pick are the
   * character piece's (pieces/character/avatar.js); test/node/avatar-sdk.test.ts keeps them the same.
   */
  var DEFAULT_AVATARS = [
    ["boy", "#e7aa79", "#231c1a", "#2f86d6", "boy_confident", "side_grin", [["grid_jacket", "#1f2a44", "#f07a1e"], ["joggers", "#3a3b42", null], ["running_shoes", "#f2f0ea", "#f07a1e"]], "fighter_hair"],
    ["girl", "#edb78e", "#7a3b23", "#3a963e", "girl_smiling", "open_smile", [["tee_overshirt", "#ece6d8", "#1f8c8c"], ["straight_trousers", "#3b5d8f", null], ["canvas_sneakers", "#f2f0ea", "#e4e1d8"], ["rounded_backpack", "#1f8c8c", "#3b5d8f"]], "soft_bob_hair"],
    ["boy", "#8d5524", "#231c1a", "#7a4a26", "boy_smiling", "open_smile", [["utility_vest", "#d9a531", "#f2f0ea"], ["cargo_trousers", "#5c6640", null], ["chunky_sneakers", "#3a3b42", "#f2f0ea"]], "swept_shag_hair"],
    ["girl", "#c68642", "#4a2f1f", "#c28a2e", "girl_confident", "smirk", [["streak_windbreaker", "#ece6d8", "#c8322c"], ["joggers", "#1c1c21", null], ["running_shoes", "#f2f0ea", "#c8322c"], ["round_glasses", "#1d1d21", null]], "high_tail_hair"],
    ["boy", "#edb78e", "#d9a441", "#3a963e", "boy_kind", "smirk", [["tee_overshirt", "#5c6640", "#efd77a"], ["straight_trousers", "#b9a888", null], ["canvas_sneakers", "#3a3b42", "#f2f0ea"], ["knit_beanie", "#efd77a", null]], "fighter_hair"],
    ["girl", "#6e3f1f", "#231c1a", "#7a4a26", "girl_calm", "side_grin", [["grid_jacket", "#ece6d8", "#b9a3de"], ["straight_trousers", "#1f2a44", null], ["chunky_sneakers", "#f2f0ea", "#b9a3de"]], "long_straight_hair"],
    ["boy", "#e7aa79", "#7a3b23", "#2f86d6", "boy_excited", "open_smile", [["streak_windbreaker", "#1f2a44", "#3fb7c9"], ["joggers", "#55575f", null], ["running_shoes", "#f2f0ea", "#3fb7c9"], ["neck_headphones", "#f1f0ec", "#3a3a42"]], "wolf_cut_hair"],
    ["girl", "#efc3a4", "#e8d3a0", "#2f86d6", "girl_kind", "parted", [["utility_vest", "#1f8c8c", "#ece6d8"], ["cargo_trousers", "#b9a888", null], ["canvas_sneakers", "#f2f0ea", "#e4e1d8"], ["chunky_scarf", "#d9a531", null]], "long_layered_hair"],
    ["boy", "#e7aa79", "#231c1a", "#3b2a1e", "boy_calm", "parted", [["grid_jacket", "#c8322c", "#1c1c21"], ["straight_trousers", "#1c1c21", null], ["chunky_sneakers", "#f2f0ea", "#1c1c21"]], "half_tied_hair"],
    ["girl", "#edb78e", "#b5672c", "#3a963e", "girl_curious", "unsure", [["tee_overshirt", "#f2f0ea", "#2f4a3a"], ["joggers", "#2f4a3a", null], ["canvas_sneakers", "#f2f0ea", "#e4e1d8"], ["belt_bag", "#ee7a62", "#2e2e34"]], "low_braid_hair"],
    ["boy", "#e7aa79", "#4a2f1f", "#7a4a26", "boy_serious", "parted", [["utility_vest", "#3a3b42", "#d9a531"], ["cargo_trousers", "#1c1c21", null], ["chunky_sneakers", "#8a8d94", "#f2f0ea"], ["sling_bag", "#3a3b42", "#d9a531"]], "swept_spikes_hair"],
    ["girl", "#edb78e", "#231c1a", "#c28a2e", "girl_excited", "open_smile", [["streak_windbreaker", "#b9a3de", "#1f2a44"], ["straight_trousers", "#ece6d8", null], ["running_shoes", "#3a3b42", "#b9a3de"]], "twin_tails_hair"],
  ];
  function defaultAvatar(randomNumber) {
    var look = DEFAULT_AVATARS[Math.min(DEFAULT_AVATARS.length - 1, Math.floor(randomNumber * DEFAULT_AVATARS.length))];
    return {
      bodyBaseName: look[0], skinColor: look[1], hairName: look[7], hairColor: look[2], eyeColor: look[3], eyesName: look[4], mouthName: look[5],
      wornItemNames: look[6].map(function (worn) { return worn[0]; }),
      wornItemColors: look[6].map(function (worn) { return { itemName: worn[0], mainColor: worn[1], accentColor: worn[2] }; }),
    };
  }
  function seededRandom(seedText) {
    var seedNumber = 2166136261;
    var text = String(seedText);
    for (var index = 0; index < text.length; index++) {
      var code = text.codePointAt(index);
      if (code > 0xffff) index++;
      seedNumber = Math.imul(seedNumber ^ code, 16777619) >>> 0;
    }
    return function () {
      seedNumber = (seedNumber + 0x6d2b79f5) >>> 0;
      var mixedNumber = Math.imul(seedNumber ^ (seedNumber >>> 15), 1 | seedNumber);
      mixedNumber = (mixedNumber + Math.imul(mixedNumber ^ (mixedNumber >>> 7), 61 | mixedNumber)) ^ mixedNumber;
      return ((mixedNumber ^ (mixedNumber >>> 14)) >>> 0) / 4294967296;
    };
  }
  /*
   * A game keeps the copy of @zaisma/character it was made with, which knows only the starter items there were then and refuses a look
   * with any other. So an item it doesn't know comes as the closest one it does, in the player's colours, or not at all. Each copy says
   * how many it knows (starter_item_count); one that says nothing knows the first 49. In the wardrobe's order from item 50:
   * [item, the closest older one or null, that one's own accent when it has one]. test/node/avatar-sdk.test.ts keeps it complete.
   */
  var FIRST_NEWER_ITEM_NUMBER = 50;
  var NEWER_ITEMS = [["varsity_jacket", "grid_jacket", "#3c78ff"], ["block_hoodie", "streak_windbreaker", "#f07a1e"], ["puffer_jacket", "streak_windbreaker", "#f07a1e"], ["long_coat", "tee_overshirt", "#1f8c8c"], ["striped_shirt", "tee_overshirt", "#1f8c8c"], ["zaisma_hoodie", "grid_jacket", "#3c78ff"], ["zaisma_jacket", "grid_jacket", "#3c78ff"], ["wide_jeans", "straight_trousers", null], ["parachute_trousers", "cargo_trousers", null], ["pleated_skirt", "joggers", null], ["wide_shorts", "cargo_trousers", null], ["fitted_shorts", "joggers", null], ["high_tops", "canvas_sneakers", "#e4e1d8"], ["platform_boots", "chunky_sneakers", "#f2f0ea"], ["lace_boots", "chunky_sneakers", "#f2f0ea"], ["sock_slides", "canvas_sneakers", "#e4e1d8"], ["backward_cap", "knit_beanie", null], ["bucket_hat", "knit_beanie", null], ["fluffy_earmuffs", null, null], ["zaisma_cap", "knit_beanie", null], ["summer_dress", "tee_overshirt", "#1f8c8c"], ["linen_shirt", "tee_overshirt", "#1f8c8c"], ["suit_jacket", "grid_jacket", "#3c78ff"], ["plaid_shirt", "tee_overshirt", "#1f8c8c"], ["gingham_blouse", "tee_overshirt", "#1f8c8c"], ["linen_trousers", "straight_trousers", null], ["tailored_trousers", "straight_trousers", null], ["dungarees", "straight_trousers", null], ["denim_pinafore", "straight_trousers", null], ["espadrilles", "canvas_sneakers", "#e4e1d8"], ["loafers", "canvas_sneakers", "#e4e1d8"], ["rubber_boots", "chunky_sneakers", "#f2f0ea"], ["sun_hat", null, null], ["farm_hat", null, null], ["neckerchief", "chunky_scarf", null], ["pirate_coat", "tee_overshirt", "#1f8c8c"], ["pirate_breeches", "cargo_trousers", null], ["pirate_boots", "chunky_sneakers", "#f2f0ea"], ["tricorn", null, null], ["pirate_beard", null, null], ["pirate_sash", "sash", null], ["ronin_kimono", "tee_overshirt", "#1f8c8c"], ["ronin_hakama", "cargo_trousers", null], ["ronin_sandals", "canvas_sneakers", "#e4e1d8"], ["ronin_straw_hat", null, null], ["ronin_scarf", "chunky_scarf", null], ["ronin_shoulder_guard", "shoulder_pads", null], ["ronin_obi", "sash", null], ["witch_dress", "tee_overshirt", "#1f8c8c"], ["witch_boots", "chunky_sneakers", "#f2f0ea"], ["witch_hat", null, null], ["witch_cape", "hooded_cape", "#d8b24a"], ["witch_belt", "utility_belt", "#cfa64a"], ["diver_jacket", "utility_vest", "#efede8"], ["diver_trousers", "cargo_trousers", null], ["diver_boots", "chunky_sneakers", "#f2f0ea"], ["diver_helmet", null, null], ["diver_breastplate", "shoulder_pads", null], ["diver_tank", "rounded_backpack", "#1f5d63"], ["diver_belt", "utility_belt", "#cfa64a"], ["robot_chest", "grid_jacket", "#3c78ff"], ["robot_legs", "joggers", null], ["robot_boots", "chunky_sneakers", "#f2f0ea"], ["robot_helmet", null, null], ["robot_pack", "rounded_backpack", "#1f5d63"]];
  function wornInThisGame(wornItem) {
    var knownCount = window[Symbol.for("zaisma.starter_item_count")] || FIRST_NEWER_ITEM_NUMBER - 1;
    var worn = wornItem;
    for (;;) {
      var index = NEWER_ITEMS.findIndex(function (newer) { return newer[0] === worn.itemName; });
      if (index < 0 || index + FIRST_NEWER_ITEM_NUMBER <= knownCount) return worn;
      if (!NEWER_ITEMS[index][1]) return null;
      worn = { itemName: NEWER_ITEMS[index][1], mainColor: worn.mainColor, accentColor: NEWER_ITEMS[index][2] && (worn.accentColor || NEWER_ITEMS[index][2]) };
    }
  }
  /* The same for hair, eyes and mouths: each newer one and the closest older one. A copy says which it knows (avatar_face_names); one that says nothing knows none of these. */
  var OLDER_FACE_NAMES = {"tousled_hair":"fighter_hair","curtain_hair":"swept_shag_hair","quiff_hair":"swept_spikes_hair","curly_hair":"swept_shag_hair","undercut_hair":"fighter_hair","pixie_hair":"soft_bob_hair","boy_winking":"boy_smug","boy_angry":"boy_serious","boy_round":"boy_curious","boy_sparkly":"boy_excited","boy_puppy":"boy_kind","boy_lashes":"boy_smiling","boy_winged":"boy_smug","boy_cat":"boy_smug","boy_fox":"boy_smug","boy_narrow":"boy_calm","boy_bold":"boy_serious","boy_split":"boy_confident","boy_baggy":"boy_calm","boy_peaceful":"boy_laughing","boy_squeezed":"boy_laughing","boy_teary":"boy_kind","boy_starry":"boy_excited","boy_hearts":"boy_excited","boy_dizzy":"boy_curious","boy_rings":"boy_curious","boy_glowing":"boy_serious","boy_beads":"boy_calm","boy_dots":"boy_calm","boy_pixels":"boy_calm","boy_crosses":"boy_laughing","girl_angry":"girl_serious","girl_round":"girl_curious","girl_sparkly":"girl_excited","girl_puppy":"girl_kind","girl_lashes":"girl_smiling","girl_winged":"girl_smug","girl_cat":"girl_smug","girl_fox":"girl_smug","girl_narrow":"girl_calm","girl_bold":"girl_serious","girl_split":"girl_confident","girl_baggy":"girl_calm","girl_peaceful":"girl_laughing","girl_squeezed":"girl_laughing","girl_teary":"girl_kind","girl_starry":"girl_excited","girl_hearts":"girl_excited","girl_dizzy":"girl_curious","girl_rings":"girl_curious","girl_glowing":"girl_serious","girl_beads":"girl_calm","girl_dots":"girl_calm","girl_pixels":"girl_calm","girl_crosses":"girl_laughing","grin":"open_smile","big_laugh":"open_smile","flat":"unsure","frown":"unsure","clenched":"unsure","wobbly":"unsure","worried":"parted","cat":"smile","tongue_out":"open_smile","kiss":"pout","lips":"smile","gum":"pout","straw":"side_grin","fang":"smirk","vampire":"open_smile","buck_teeth":"smile","gap_grin":"open_smile","braces":"open_smile"};
  function faceInThisGame(faceName) {
    var knownNames = window[Symbol.for("zaisma.avatar_face_names")] || [];
    while (Object.prototype.hasOwnProperty.call(OLDER_FACE_NAMES, faceName) && knownNames.indexOf(faceName) < 0) faceName = OLDER_FACE_NAMES[faceName];
    return faceName;
  }
  function avatarOfData(avatarData) {
    var worn = avatarData.worn_item_colors.map(function (entry) { return wornInThisGame({ itemName: entry.item_name, mainColor: entry.main_color, accentColor: entry.accent_color }); }).filter(Boolean);
    return { bodyBaseName: avatarData.body_base_name, skinColor: avatarData.skin_color, hairName: faceInThisGame(avatarData.hair_name), hairColor: avatarData.hair_color, eyeColor: avatarData.eye_color, eyesName: faceInThisGame(avatarData.eyes_name), mouthName: faceInThisGame(avatarData.mouth_name), wornItemNames: worn.map(function (wornItem) { return wornItem.itemName; }), wornItemColors: worn };
  }
  /** A guest's look: a default one, from their guest ID, the same in every tab and kept nowhere. Outside Zaisma, one picked for the page. */
  var pageGuestAvatar = null;
  function guestAvatar(guestId) {
    if (guestId) return defaultAvatar(seededRandom(guestId)());
    if (!pageGuestAvatar) pageGuestAvatar = defaultAvatar(crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296);
    return pageGuestAvatar;
  }

  /**
   * A player's avatar look, in the SDK's camelCase: this tab's player with no ID, or anyone's by player ID. An
   * account's is the look they keep (a random one until they choose); a guest's is random for the time they play.
   */
  function getAvatar(playerId) {
    if (playerId !== undefined && (typeof playerId !== "string" || !/^player_[a-z0-9]+$/.test(playerId))) return Promise.reject(codedError("bad_player_id", "playerId isn't a player ID like \"player_8f3k2m\": take it from room.players or Zaisma.player.getPass(), or leave it out for this tab's player."));
    var whose = playerId === undefined
      ? (config.rooms ? getPass().then(function (mine) { return mine; }, function () { return null; }) : Promise.resolve(null))
      : Promise.resolve({ id: playerId, kind: null });
    return whose.then(function (mine) {
      if (!mine) return guestAvatar(null);
      if (mine.kind === "guest" || !config.rooms) return guestAvatar(mine.id);
      return getProfile(mine.id).then(function (profile) { return profile.avatar; }, function (error) {
        // A guest's ID, from a room's players: their look is made from it, as their own tab makes it.
        if (error && error.code === "no_player") return guestAvatar(mine.id);
        throw error;
      });
    });
  }

  /*
   * Signing in while the game runs. The Zaisma page asks the player beside the game and signs them in in
   * a new tab, so the game keeps running. However the player signs in (here, or the page's "Keep your
   * progress"), the page says so (zaisma:signed-in): the room key was the guest's, so the next pass
   * comes from the account's key (and the guest's kept pass, of the wrong kind, isn't used).
   */
  var signInPromise = null;
  var signInWaiters = [];

  window.addEventListener("message", function (event) {
    if (!config.site || event.origin !== config.site || event.source !== window.parent || !event.data) return;
    if (event.data.type === "zaisma:party") {
      isInParty = event.data.isInParty === true;
      earlyPass = null;
      try { sessionStorage.removeItem(passKey); } catch (storageError) { /* fine */ }
      return;
    }
    if (event.data.type !== "zaisma:signed-in") return;
    var given = event.data.player;
    if (!given || typeof given.id !== "string" || typeof given.name !== "string") return;
    if (typeof event.data.isInParty === "boolean") isInParty = event.data.isInParty;
    keyPromise = null;
    friendsAsked = null;
    var signedIn = { id: given.id, name: given.name, kind: "account" };
    signInWaiters.splice(0).forEach(function (waiter) { waiter.resolve(signedIn); });
  });

  /*
   * Ask the page for something while the game runs and wait for its answer (signIn, offerAccount): one
   * promise at a time, resolved with the account once the player is signed in. The page answers at once
   * that it's asking; no answer in 3 seconds means no Zaisma page is around the game. statuses maps the
   * page's other answers to the error each one is.
   */
  function askPage(messageType, notOnZaismaMessage, statuses) {
    return new Promise(function (resolve, reject) {
      // Signed in (zaisma:signed-in, above): stop listening for the page's answers.
      var waiter = { resolve: function (signedIn) { settle(null); resolve(signedIn); } };
      signInWaiters.push(waiter);
      var isAsking = false;
      var timer = setTimeout(function () { if (!isAsking) settle(notOnZaisma(notOnZaismaMessage)); }, 3000);
      function settle(error) {
        removeEventListener("message", onMessage);
        clearTimeout(timer);
        signInWaiters = signInWaiters.filter(function (each) { return each !== waiter; });
        if (error) reject(error);
      }
      function onMessage(event) {
        if (event.origin !== config.site || event.source !== window.parent || !event.data || event.data.type !== messageType) return;
        var status = event.data.status;
        if (status === "asking") isAsking = true;
        else if (Object.prototype.hasOwnProperty.call(statuses, status)) settle(codedError(statuses[status][0], statuses[status][1]));
      }
      addEventListener("message", onMessage);
      window.parent.postMessage({ type: messageType }, config.site);
    });
  }

  /** Ask a guest to sign in, without leaving the game: the account, once they have (zaisma.d.ts: Zaisma.player.signIn). */
  function signIn() {
    if (!config.site || window.parent === window) return Promise.reject(notOnZaisma("Signing in works when the game is played on its zaisma.com page."));
    if (signInPromise) return signInPromise;
    signInPromise = askPage("zaisma:sign-in", "No Zaisma page answered: signing in works when the game is played on its zaisma.com page.", {
      declined: ["sign_in_declined", "The player chose Not now. Ask again when they press something that needs an account, not on a timer."],
    }).then(function (signedIn) {
      signInPromise = null;
      return signedIn;
    }, function (error) {
      signInPromise = null;
      throw error;
    });
    return signInPromise;
  }

  /** Show Zaisma's "Keep your progress" card at the game's moment: the account, once the player has one (zaisma.d.ts: Zaisma.player.offerAccount). */
  var offerPromise = null;
  function offerAccount() {
    if (!config.site || window.parent === window) return Promise.reject(notOnZaisma("The \"Keep your progress\" card shows when the game is played on its zaisma.com page."));
    if (offerPromise) return offerPromise;
    offerPromise = askPage("zaisma:account-offer", "No Zaisma page answered: the \"Keep your progress\" card shows when the game is played on its zaisma.com page.", {
      declined: ["sign_in_declined", "The player chose Not now. Zaisma's card won't show again for 3 days; show your own message if you like."],
      too_soon: ["account_offer_too_soon", "Zaisma's card showed this visit or the player chose Not now in the last 3 days. Show your own message instead."],
      cloud_saves_off: ["cloud_saves_off", "This game has cloud saves off, so there's no progress for Zaisma's card to keep: ask with Zaisma.player.signIn() instead."],
      cloud_saves_not_here: ["cloud_saves_not_here", "Cloud saves don't work here (a tester link, or a Zaisma without accounts), so there's no progress for Zaisma's card to keep. Save in the browser as usual."],
    }).then(function (signedIn) {
      offerPromise = null;
      return signedIn;
    }, function (error) {
      offerPromise = null;
      throw error;
    });
    return offerPromise;
  }

  /** Zaisma.player: this tab's player and their account (zaisma.d.ts: Zaisma.player). */
  var player = { getPass: getPass, getProfile: getProfile, getAvatar: getAvatar, signIn: signIn, offerAccount: offerAccount };

  function roomCodeFromPage() {
    try {
      var code = new URLSearchParams(location.search).get("room");
      return code && ROOM_CODE.test(code.toUpperCase()) ? code.toUpperCase() : null;
    } catch (error) {
      return null;
    }
  }

  // How a player came to a room and the kind of page the game is on, for the room's count of how joining goes (the game server's room-reliability.ts).
  var LINK_JOIN_SOURCES = ["friend_status", "invite", "room_link", "room_list"];
  var PAGE_KINDS = ["public", "private", "tester_link", "preview"];

  /** How the player came to the linked room, as Zaisma's link said (?via=): a plain room link when it said nothing. */
  function joinSourceFromPage() {
    try {
      var via = new URLSearchParams(location.search).get("via");
      return LINK_JOIN_SOURCES.indexOf(via) !== -1 ? via : "room_link";
    } catch (error) {
      return "room_link";
    }
  }

  // Room codes Zaisma gave this tab (the page's link, a room list, a friend's room, a join the page asked for), each with the way it came.
  // Joining one is a strict join: it gets into that room or hears why not, and never opens a new, empty room under its code.
  var givenRoomCodes = {};
  function noteGivenRoomCode(roomCode, joinSource) {
    if (typeof roomCode === "string" && ROOM_CODE.test(roomCode) && !givenRoomCodes[roomCode]) givenRoomCodes[roomCode] = joinSource;
  }

  // A game that joins a room of its own choosing while the page's link names one it never tried didn't use the link. The room it
  // joins hears so, once (the hello's unusedLinkJoinSource), and counts it with the game's joins that didn't land.
  var isLinkedRoomTried = false;
  var isUnusedLinkSaid = false;

  /** The kind of page the game is on, as the game domain set it up. */
  function pageKind() {
    if (!config.rooms) return "off_zaisma";
    return PAGE_KINDS.indexOf(config.pageKind) !== -1 ? config.pageKind : "unknown";
  }

  /** Whether the page's link is a Watch (?watch=1 beside ?room=): the player came to watch that room, not to play. */
  function watchFromPage() {
    try {
      return Boolean(roomCodeFromPage()) && new URLSearchParams(location.search).get("watch") === "1";
    } catch (error) {
      return false;
    }
  }

  /** The game's own server a friend's Join names beside the room (?server=), or null. */
  function serverUrlFromPage() {
    try {
      var given = new URLSearchParams(location.search).get("server");
      return given && OWN_SERVER_URL.test(given) ? given.replace(/\/+$/, "") : null;
    } catch (error) {
      return null;
    }
  }

  function hostOf(address) {
    try { return new URL(address).host; } catch (error) { return null; }
  }

  /**
   * The linked room, for a join on this server (serverUrl, or none for Zaisma rooms): a link that names
   * no server is for whichever the game uses, and one that names a server only for that one.
   */
  function linkedRoomFor(serverUrl) {
    var code = roomCodeFromPage();
    var linkedServerUrl = serverUrlFromPage();
    if (!code || !linkedServerUrl) return code;
    return serverUrl && hostOf(String(serverUrl)) === hostOf(linkedServerUrl) ? code : null;
  }

  function randomRoomCode() {
    var alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    return Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(6)), function (byte) { return alphabet[byte & 31]; }).join("");
  }

  /** The idle check the game asked for in joinRoom's options: its timeout, or none at all. */
  function clientIdle(options) {
    var asked = {};
    if (typeof options.idleTimeoutSec === "number") asked.idleTimeoutSec = options.idleTimeoutSec;
    if (typeof options.idleCheckEnabled === "boolean") asked.idleCheckEnabled = options.idleCheckEnabled;
    return asked;
  }

  /** A player as the room shows them, field by field: { id, name, kind }. */
  function shownPlayerOf(given) {
    given = given || {};
    return { id: given.id, name: given.name, kind: given.kind };
  }
  /** The room's player list, each with why they aren't playing (awayReason), or null while they play. */
  function playersOf(given) {
    return (Array.isArray(given) ? given : []).map(function (each) {
      var shown = shownPlayerOf(each);
      shown.awayReason = typeof each.awayReason === "string" ? each.awayReason : null;
      return shown;
    });
  }

  function Room(setup) {
    Emitter.call(this, ROOM_EVENTS);
    this.roomCode = setup.roomCode;
    this.me = null;
    this.players = [];
    this.hostPlayerId = null;
    // The socket only: away is awayReason, not a connection status.
    this.connectionStatus = "connecting";
    this.isSwitchingVersion = false;
    this._switchingVersionId = null;
    this.isReloadingForVersion = false;
    this.awayReason = null;
    this.inviteUrl = inviteUrlFor(this.roomCode, setup.serverUrl);
    this.isListed = setup.isListed === true;
    this.isOpen = true;
    this.friendJoinsEnabled = setup.friendJoinsEnabled !== false;
    this.name = null;
    this.labels = {};
    this.endsAt = null;
    // Watching, not playing (joinRoom({ isSpectator: true })): sends nothing, and never counts as away.
    this.isSpectator = setup.isSpectator === true;
    this.spectatorCount = 0;
    this._url = setup.url;
    // The fast lane's address (joinRoom({ transport: "webtransport" }) on an own server), or null, and whether this room gave it up for the WebSocket.
    this._fastLaneUrl = setup.fastLaneUrl || null;
    this._isFastLaneOff = false;
    // What this connection uses now: "webtransport" once the fast lane opens, else "websocket".
    this.transport = "websocket";
    // Second WebSocket lane for latest-only updates on ticking WebSocket rooms, so one lost TCP packet never stalls play.
    this._laneWs = null;
    this._laneToken = null;
    this._laneOrigin = null;
    this._laneGeneration = 0;
    this._laneReady = false;
    this._laneFlip = false;
    this._laneTimer = null;
    this._laneHeardAtMs = 0;
    this._worldHeardAtMs = 0;
    this._lastLaneMessageSeq = 0;
    this._lastLaneBytesSeq = 0;
    this._laneSlotIds = new Map();
    this._laneSendSeqs = new Map();
    // The player's pass, once it's here, and the connection opened while it was on its way ({ socket, isOpen }), or null.
    this._pass = null;
    this._ahead = null;
    // Off Zaisma: the hello carries the playerToken Zaisma.setUpOffZaisma holds now, so a reconnect uses a refreshed one.
    this._isOffZaisma = setup.isOffZaisma === true;
    this._made = { isListed: this.isListed, friendJoinsEnabled: setup.friendJoinsEnabled === false ? false : undefined, name: setup.name, labels: setup.labels };
    this._joinData = setup.joinData === undefined ? null : setup.joinData;
    this._serverUrl = setup.serverUrl;
    this._tries = 0;
    // For the room's count of how joining goes: how the player came, when the game asked, the hellos said for this join,
    // and, while the connection is gone, since when and what noticed.
    this._joinSource = setup.joinSource || "unknown";
    this._unusedLinkJoinSource = setup.unusedLinkJoinSource || null;
    // A join to a code Zaisma gave the player, until the room lets them in: it never opens a room. And whether Zaisma's page asked for it
    // (its link, or a Join pressed on it), so the page says why when the room refuses.
    this._isStrictJoin = setup.isStrictJoin === true;
    this._isPageJoin = setup.isPageJoin === true;
    this._joinStartedAtMs = setup.joinStartedAtMs || Date.now();
    this._helloCount = setup.priorTryCount || 0;
    this._droppedAtMs = 0;
    this._dropCause = null;
    this._quality = new RoomQuality(this);
    this._done = false;
    // The room's protocolVersionNumber from its welcome, or null before one (or from a room too old to say).
    this._protocolVersionNumber = null;
    this._isReloadingForOtherVersion = false;
    this._ready = null;
    // Walking away: the idle check the game asked for, when the room counts the player away (from welcome),
    // whether they're out of the match (and their connection gone too), and the last ping, pong and message.
    this._clientIdle = setup.clientIdle;
    this._checks = { idleTimeoutSec: null, hiddenTimeoutSec: null };
    this._away = false;
    this._gone = false;
    this._idleSent = false;
    this._pingAtMs = 0;
    this._pongAtMs = 0;
    this._sentAtMs = 0;
    // Ping and the room's clock: the room's probes carry this player's
    // ping and the room's time. The last 8 clock offsets are kept across reconnects, since the room's clock doesn't change.
    this.pingDurationMs = null;
    this._clockOffsetsMs = [];
    this._clockOffsetMs = 0;
    // How often a ticking room probes (from welcome), or null, and when this connection last heard from the room.
    this._probeIntervalSec = null;
    this._heardAtMs = 0;
    // State sync (the game server's stateSyncEnabled): this player's view of the state, null until the
    // first update, and the views of the last second with the room's time of each, for smoothedState().
    this.state = null;
    this._views = [];
    // Latest-only sends waiting for the socket to drain, by "<kind>:<latestKey>", least recently replaced first.
    this._slots = new Map();
    this._slotTimer = null;
    // Combining: whether the game left it on, whether this connection's room takes combined frames (from welcome),
    // the game messages waiting for the end of this task or for the pace ({ dataText, latestKey }), and the pace's bucket.
    this._sendCombiningEnabled = setup.sendCombiningEnabled !== false;
    this._canCombine = false;
    this._outbox = [];
    this._isOutboxDue = false;
    this._outboxTimer = null;
    this._paceTokenCount = PACED_FRAME_BURST_COUNT;
    this._messageTokenCount = PACED_MESSAGE_BURST_COUNT;
    this._pacedAtMs = Date.now();
    // Unchanged latest-only sends are skipped (unchangedSkippingEnabled): the last one given for each slot on this connection.
    this._unchangedSkippingEnabled = setup.unchangedSkippingEnabled !== false;
    this._lastLatest = new Map();
    // Reliable sends waiting for the connection, in order, and whether this outage already said some were dropped.
    this._queue = [];
    this._flushTimer = null;
    this._isQueueFullSaid = false;
    this._isWelcomed = false;
    // Coming back with nothing lost: the stay the room named (welcome's resume, null with a room that keeps none), the game
    // frames heard and sent on it, the last reliable frames sent (to send again where a drop lost them), and how many of
    // the waiting sends are ones going again.
    this._resumeNumber = null;
    this._receivedFrameCount = 0;
    this._sentFrameCount = 0;
    this._sentFrames = [];
    this._sentFramesSizeBytes = 0;
    this._resendCount = 0;
    // Whether the connection went quiet and another is opening beside it: past QUIET_SEND_FRAME_COUNT, sends wait meanwhile, as
    // with no connection. And the game frames put on the connection since the room was last heard, which may all reach it in one moment.
    this._isQuiet = false;
    this._unheardFrameCount = 0;
    this._eagerConnectAtMs = 0;
    // Pings on the connection the room hasn't answered yet: at none, its last pong proves it carries there and back.
    this._unansweredPingCount = 0;
    // The room's beats: how long it lets this connection go without a word (welcome's beatIntervalMs), or null, and whether it rests.
    this._beatIntervalMs = null;
    this._isResting = false;
    // The timer of the next try at connecting, and the ping a quick check waits on: when it went and what would have dropped the connection.
    this._retryTimer = null;
    this._quickCheckAtMs = 0;
    // Chat (room.chat): whether this player can chat at all (from welcome), the messages waiting for the
    // room's answer by their chatNumber, and the room's last chat lines, in memory only, for reports.
    this.canChat = false;
    this._chatNumber = 0;
    this._chats = new Map();
    this._chatLines = [];
    // Typing (room.setTyping): who's typing now, each with the timer that ends it, and what this player last said of their own.
    this.typingPlayerIds = [];
    this._typingTimers = new Map();
    this._isTypingSaid = false;
    this._typingSaidAtMs = 0;
    // Voice (room.voice): whether this player can talk (from welcome), and the room's voice.
    this.canTalk = false;
    this.voice = new RoomVoice(this);
  }
  Room.prototype = Object.create(Emitter.prototype);

  /*
   * Messages and bytes that come before the game listens (a game server's onJoin often sends at once, while the game still
   * loads its world) wait here and reach the first "message" or "bytes" listener, in order, right after it's added. The room
   * holds up to HELD_MESSAGE_COUNT of each, then drops the oldest; a message still waiting after HELD_WARNING_MS says so once.
   */
  var HELD_MESSAGE_COUNT = 200;
  var HELD_WARNING_MS = 10000;
  Room.prototype.on = function (event, listener) {
    Emitter.prototype.on.call(this, event, listener);
    var room = this;
    var held = this._held && this._held[event];
    if (held && held.length) {
      this._held[event] = [];
      // After the call that added the listener, so a game that adds its listeners together gets each message once in every one.
      Promise.resolve().then(function () { held.forEach(function (given) { Emitter.prototype._emit.apply(room, [event].concat(given)); }); });
    }
    return this;
  };
  Room.prototype._emit = function (event) {
    if ((event === "message" || event === "bytes") && !(this._on[event] || []).length && !this._done) {
      var room = this;
      this._held = this._held || { message: [], bytes: [] };
      var held = this._held[event];
      held.push(Array.prototype.slice.call(arguments, 1));
      if (held.length > HELD_MESSAGE_COUNT) {
        held.shift();
        if (!this._isHeldDropSaid) {
          this._isHeldDropSaid = true;
          console.warn('Zaisma: room ' + this.roomCode + ' held ' + HELD_MESSAGE_COUNT + ' ' + event + 's for a room.on("' + event + '") that never came, and drops the oldest. Add the listener as soon as joinRoom answers.');
        }
      }
      if (!this._heldWarningTimer) {
        this._heldWarningTimer = setTimeout(function () {
          room._heldWarningTimer = null;
          ["message", "bytes"].forEach(function (name) {
            if (room._held[name].length && !room._isHeldSaid) {
              room._isHeldSaid = true;
              console.warn('Zaisma: ' + room._held[name].length + ' ' + name + (room._held[name].length === 1 ? "" : "s") + ' from room ' + room.roomCode + "'s game server wait for room.on(\"" + name + '"): they reach the first listener as it\'s added.');
            }
          });
        }, HELD_WARNING_MS);
      }
      return;
    }
    return Emitter.prototype._emit.apply(this, arguments);
  };

  /**
   * The fast lane to the game's own server (WebTransport), with what the room uses on a WebSocket: readyState,
   * bufferedAmount, send(text or bytes), close(code, reason), onopen, onmessage and onclose; and sendDatagram
   * for latest-only sends, and onfail when it never came up. One stream carries every frame in order, each
   * [4-byte big-endian payload length][1-byte kind: 0 text, 1 bytes][payload]; a datagram is [kind][payload]
   * (the wire: packages/game-server/src/room.ts, above ServerMessage).
   */
  function FastLane(url) {
    var lane = this;
    this.readyState = 0;
    this.bufferedAmount = 0;
    this.onopen = this.onmessage = this.onclose = this.onfail = null;
    this._writer = null;
    this._datagrams = null;
    this._datagramWriter = null;
    var session;
    function fail(reason) {
      if (lane.readyState !== 0) return;
      lane.readyState = 3;
      clearTimeout(timer);
      try { session.close(); } catch (error) { /* fine */ }
      if (lane.onfail) lane.onfail(reason);
    }
    var timer = setTimeout(function () { fail("no answer in " + FAST_LANE_CONNECT_TIMEOUT_MS / 1000 + " seconds"); }, FAST_LANE_CONNECT_TIMEOUT_MS);
    try {
      session = new WebTransport(url);
    } catch (error) {
      session = null;
      // Called from the room's _connect: it hears the failure once that has set it up.
      setTimeout(function () { fail(error && error.message ? error.message : "refused"); }, 0);
      return;
    }
    this._session = session;
    session.ready.then(function () { return session.createBidirectionalStream(); }).then(function (stream) {
      if (lane.readyState !== 0) return;
      clearTimeout(timer);
      lane._writer = stream.writable.getWriter();
      lane._datagrams = session.datagrams;
      lane._datagramWriter = (typeof session.datagrams.createWritable === "function" ? session.datagrams.createWritable() : session.datagrams.writable).getWriter();
      lane.readyState = 1;
      session.closed.then(function (closeInfo) { lane._closed(closeInfo && typeof closeInfo.closeCode === "number" ? closeInfo.closeCode : 1005, closeInfo && closeInfo.reason ? closeInfo.reason : ""); }, function () { lane._closed(1006, ""); });
      lane._read(stream.readable);
      lane._readDatagrams(session.datagrams.readable);
      if (lane.onopen) lane.onopen();
    }, function (error) {
      fail(error && error.message ? error.message : "refused");
    });
  }
  FastLane.prototype._closed = function (code, reason) {
    if (this.readyState === 3) return;
    this.readyState = 3;
    if (this.onclose) this.onclose({ code: code, reason: reason });
  };
  /** A frame from the stream or a datagram, to the room as a WebSocket's message: text as a string, bytes as an ArrayBuffer. */
  FastLane.prototype._take = function (kind, payload, isDatagram) {
    if (this.readyState !== 1 || !this.onmessage) return;
    if (kind === 0) this.onmessage({ data: new TextDecoder().decode(payload), isDatagram: isDatagram === true });
    else if (kind === 1) this.onmessage({ data: payload.slice().buffer, isDatagram: isDatagram === true });
  };
  FastLane.prototype._read = function (readable) {
    var lane = this;
    var reader = readable.getReader();
    var buffered = new Uint8Array(0);
    function next() {
      reader.read().then(function (read) {
        if (read.done) return;
        var joined = new Uint8Array(buffered.length + read.value.length);
        joined.set(buffered);
        joined.set(read.value, buffered.length);
        buffered = joined;
        while (buffered.length >= 5) {
          var payloadSizeBytes = new DataView(buffered.buffer, buffered.byteOffset, 4).getUint32(0);
          if (buffered.length < 5 + payloadSizeBytes) break;
          lane._take(buffered[4], buffered.subarray(5, 5 + payloadSizeBytes));
          buffered = buffered.subarray(5 + payloadSizeBytes);
        }
        next();
      }, function () { /* the session closed: closed says how */ });
    }
    next();
  };
  FastLane.prototype._readDatagrams = function (readable) {
    var lane = this;
    var reader = readable.getReader();
    function next() {
      reader.read().then(function (read) {
        if (read.done) return;
        if (read.value.length) lane._take(read.value[0], read.value.subarray(1), true);
        next();
      }, function () { /* the session closed */ });
    }
    next();
  };
  /** A text or bytes, as [kind][payload]. */
  function fastLanePayload(message) {
    var payload = typeof message === "string" ? new TextEncoder().encode(message) : new Uint8Array(message);
    var framed = new Uint8Array(1 + payload.length);
    framed[0] = typeof message === "string" ? 0 : 1;
    framed.set(payload, 1);
    return framed;
  }
  /** On the stream, in order, after everything sent before it. */
  FastLane.prototype.send = function (message) {
    if (this.readyState !== 1) return;
    var payload = fastLanePayload(message);
    var frame = new Uint8Array(4 + payload.length);
    new DataView(frame.buffer).setUint32(0, payload.length - 1);
    frame.set(payload, 4);
    var lane = this;
    this.bufferedAmount += frame.length;
    this._writer.write(frame).then(function () { lane.bufferedAmount -= frame.length; }, function () { /* the session closed */ });
  };
  /** As a datagram, when it fits one: false when it doesn't, for the stream to carry it instead. */
  FastLane.prototype.sendDatagram = function (message) {
    if (this.readyState !== 1) return false;
    var datagram = fastLanePayload(message);
    var maximumSizeBytes = this._datagrams.maxDatagramSize;
    if (typeof maximumSizeBytes !== "number" || datagram.length > maximumSizeBytes) return false;
    this._datagramWriter.write(datagram).catch(function () { /* dropped, like a lost one */ });
    return true;
  };
  FastLane.prototype.close = function (code, reason) {
    if (this.readyState === 3) return;
    var wasConnecting = this.readyState === 0;
    this.readyState = 3;
    if (!this._session) return;
    try { this._session.close(wasConnecting ? undefined : { closeCode: typeof code === "number" ? code : 1000, reason: reason || "" }); } catch (error) { /* fine */ }
  };

  /** The link that opens this room: on Zaisma, the game's page with ?room=, and &server= for a room on the game's own server. */
  function inviteUrlFor(roomCode, serverUrl) {
    if (!config.site || !config.game) return null;
    return config.site + gamePage() + "?room=" + roomCode + (serverUrl && OWN_SERVER_URL.test(serverUrl) ? "&server=" + encodeURIComponent(serverUrl) : "");
  }

  /** Whether a send goes onto the socket now: open, the room's welcome heard (before it, a send would be taken for the hello), and the player not away. */
  Room.prototype._canSend = function () {
    return Boolean(this._ws && this._ws.readyState === 1 && this._isWelcomed && !this._away && (!this._isQuiet || this._unheardFrameCount < QUIET_SEND_FRAME_COUNT));
  };

  /** The room's clock now, in epoch milliseconds, estimated from its probes: Date.now() until the first one. */
  Room.prototype.serverTimeMs = function () {
    if (!this._clockOffsetsMs.length) return Date.now();
    return Math.round(performance.timeOrigin + performance.now() + this._clockOffsetMs);
  };

  /** A probe from the room: answered at once, before anything else, and never a game message. */
  Room.prototype._probe = function (message) {
    // Straight onto the socket: an answer isn't something the game said, so it doesn't count for the "here" check.
    if (this._ws && this._ws.readyState === 1) this._ws.send(JSON.stringify({ type: "probe_answer", probeNumber: message.probeNumber }));
    if (typeof message.pingDurationMs === "number") {
      this.pingDurationMs = message.pingDurationMs;
      this._quality.ping(message.pingDurationMs);
    }
    // The page beside the game shows a weak connection: told only when it starts or stops being weak.
    var isWeak = this._probeIntervalSec !== null && this.pingDurationMs !== null && this.pingDurationMs >= WEAK_PING_MS;
    if (isWeak !== this._isWeak) {
      this._isWeak = isWeak;
      this._tellConnection();
    }
    if (typeof message.serverTimeMs !== "number") return;
    this._clockOffsetsMs.push(message.serverTimeMs + (this.pingDurationMs || 0) / 2 - (performance.timeOrigin + performance.now()));
    if (this._clockOffsetsMs.length > 8) this._clockOffsetsMs.shift();
    // Queueing only delays a probe, which makes its sample smaller: the largest is the least delayed. Kept, for a game
    // asks the clock thousands of times a frame.
    this._clockOffsetMs = Math.max.apply(null, this._clockOffsetsMs);
  };

  /** Send a message to the room if the connection is open. */
  Room.prototype._say = function (message) {
    // Game messages waiting in the outbox go first, so the room hears everything in the order it was said.
    if (this._isWelcomed) this._flushOutbox(true);
    if (!this._ws || this._ws.readyState !== 1) return;
    this._ws.send(JSON.stringify(message));
    this._sentAtMs = Date.now();
  };

  // Codes that mean this room won't take the player, so joining fails instead of trying again.
  var REFUSED = ["room_full", "room_closed", "ended", "bad_pass", "bad_player_token", "too_big", "game_unavailable", "kept_out", "refused", "hosting_paused", "rented_share_used", "account_needed", "game_not_open_to_player", "blocked_player_here", "other_version", "spectators_full", "room_not_running", "already_playing", "bad_origin"];

  /**
   * Whether a Zaisma room on another version (other_version) has the page reload the game at it: on the
   * game's Zaisma page, except through a tester link (it plays only its own version) or in a tab that opened
   * into this very room, where the game domain already had its chance to serve the room's version.
   */
  Room.prototype._reloadsForOtherVersion = function () {
    return Boolean(config.site && window.parent !== window && !config.tester && roomCodeFromPage() !== this.roomCode);
  };

  /**
   * Where the room's connection goes. From a tester link, Zaisma rooms hear which one, so its players leave when it's turned off;
   * and how the player came, for joins the rooms' front door turns away before any room hears them.
   */
  Room.prototype._address = function () {
    if (this._serverUrl || this._isOffZaisma) return this._url;
    return this._url + "?join_source=" + this._joinSource + "&page_kind=" + pageKind() + (config.tester ? "&tester=" + config.tester : "") + (this._isStrictJoin ? "&strict_join=1" : "");
  };
  /**
   * Opens a Zaisma room's connection before the player's pass is here: the room takes it once its game server runs, and the hello
   * goes when the pass is in. A browser driven by a script mostly gets no pass, so it starts no room ahead.
   */
  Room.prototype._connectAhead = function () {
    if (this._serverUrl || this._isOffZaisma || navigator.webdriver) return;
    var room = this;
    var ahead = this._ahead = { socket: new WebSocket(this._address()), isOpen: false };
    ahead.socket.binaryType = "arraybuffer";
    ahead.socket.onopen = function () { ahead.isOpen = true; };
    // Refused, or its time to say hello ran out: the join opens a connection of its own, which says why.
    ahead.socket.onclose = function () { if (room._ahead === ahead) room._ahead = null; };
  };
  Room.prototype._letGoAhead = function () {
    var ahead = this._ahead;
    this._ahead = null;
    if (!ahead) return;
    ahead.socket.onopen = ahead.socket.onclose = null;
    try { ahead.socket.close(); } catch (error) { /* fine */ }
  };
  /**
   * Connect and say hello. Beside (isBeside), the connection that's open stays in use until this one opens and takes over;
   * if that one answers first, it stays and this one is let go.
   */
  Room.prototype._connect = function (isBeside) {
    var room = this;
    var old = isBeside === true ? this._ws : null;
    // Whether this connect's socket is the room's: at once, or for one beside another, when it opens.
    var isAdopted = !old;
    // Whether one of this connect's sockets became the room's connection.
    var hasTakenOver = false;
    clearTimeout(this._retryTimer);
    this._retryTimer = null;
    if (this._joinClock) this._joinClock.enter("connection");
    this._quickCheckAtMs = 0;
    // A connect still opening gives way to this one: its tries are let go now, so none of them holds this one up.
    if (this._attempt && !this._attempt.isSettled && this._attempt.stop) this._attempt.stop();
    var letGo = function (socket) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onfail = null;
      try { socket.close(); } catch (error) { /* fine */ }
    };
    /** This connect's socket opened: it's the room's from here, and the one it opened beside goes unheard, so nothing it brings is counted twice. */
    var adopt = function (socket) {
      if (old && room._ws === old) letGo(old);
      isAdopted = hasTakenOver = true;
      attempt.isSettled = true;
      room._ws = socket;
      room._isWelcomed = false;
      room._isQuiet = false;
      room._unheardFrameCount = 0;
      room._unansweredPingCount = 0;
    };
    /**
     * This connect's socket opened. Beside a connection that's still open, it first asks the room for a pong: a room that was
     * only busy for a moment speaks on the old connection before that pong is back, and then the old one stays and this one
     * is let go (heard), so a busy moment never has a whole room say hello again. No pong in QUICK_ANSWER_MS, and it's tried again.
     */
    var takeOver = function (socket) {
      var answerTimer = null;
      var start = function () {
        clearTimeout(answerTimer);
        adopt(socket);
        socket.onmessage = heard;
        socket.onclose = closed;
        opened();
      };
      if (!old || room._ws !== old || old.readyState !== 1) return start();
      socket.onmessage = function (event) { if (event.data === "pong") start(); };
      socket.onclose = function (event) {
        clearTimeout(answerTimer);
        closed(event);
      };
      answerTimer = setTimeout(function () {
        if (room._attempt !== attempt || attempt.isSettled) return;
        letGo(socket);
        closed({ code: 1006, reason: "" });
      }, QUICK_ANSWER_MS);
      socket.send("ping");
    };
    var isFastLane = Boolean(this._fastLaneUrl && !this._isFastLaneOff && typeof WebTransport === "function");
    var isZaismaRoom = !this._serverUrl && !this._isOffZaisma;
    var address = this._address();
    if (!old) this._isWelcomed = false;
    watch();
    // This connect, so a try that opens after the room moved on (left, moved, connected again) knows it's stale.
    // isSettled once it opened or gave up; cancel lets go of one that opens beside a connection that answered after all.
    var attempt = this._attempt = { isSettled: false, startedAtMs: Date.now(), cancel: null, stop: null };
    var ws;
    if (isFastLane) {
      ws = new FastLane(this._fastLaneUrl);
      if (!old) this._ws = ws;
      // The fast lane didn't come up (no UDP on this network, a server without it): the WebSocket, from now on.
      ws.onfail = function (reason) {
        if (room._attempt !== attempt) return;
        room._isFastLaneOff = true;
        if (typeof console !== "undefined") console.warn("Zaisma: the fast lane (WebTransport) to " + room._fastLaneUrl + " didn't connect (" + reason + "), so this room uses the WebSocket.");
        if (!old) room._ws = null;
        if (!room._done) room._connect(Boolean(old && room._ws === old));
      };
      ws.onopen = function () { takeOver(ws); };
      ws.onclose = closed;
      if (old) attempt.cancel = function () { attempt.isSettled = true; letGo(ws); };
    } else {
      // Hedged: a try that hasn't opened in HEDGE_MS (a packet lost on a phone's network waits seconds to be sent again) gets a second
      // beside it, and whichever opens first is the connection. Tries that still haven't opened are let go and started afresh
      // (FRESH_TRY_AFTER_MS): one sent into a network that carried nothing asks again later and later, and a fresh one asks now, so
      // the connection is back soon after the network is. The connect failed only once no try is left.
      var tries = [];
      var isChosen = false;
      var hedgeTimer = null;
      var freshTimer = null;
      var freshCount = 0;
      var stopTimers = function () {
        clearTimeout(hedgeTimer);
        clearTimeout(freshTimer);
      };
      var tryOnce = function () {
        var ahead = room._ahead;
        room._ahead = null;
        var socket = ahead ? ahead.socket : new WebSocket(address);
        socket.binaryType = "arraybuffer";
        tries.push(socket);
        socket.onopen = function () {
          if (isChosen || room._done || room._attempt !== attempt) { letGo(socket); return; }
          isChosen = true;
          stopTimers();
          tries.forEach(function (other) { if (other !== socket) letGo(other); });
          ws = socket;
          takeOver(socket);
        };
        socket.onclose = function (event) {
          tries.splice(tries.indexOf(socket), 1);
          if (isChosen || room._attempt !== attempt) return;
          if (tries.length) { if (room._ws === socket) room._ws = tries[0]; return; }
          stopTimers();
          closed(event);
        };
        // It opened while the pass was on its way: said as soon as this try is the room's.
        if (ahead && ahead.isOpen) Promise.resolve().then(function () { if (socket.onopen) socket.onopen(); });
        return socket;
      };
      var isOpening = function () { return !isChosen && !room._done && room._attempt === attempt; };
      var startTries = function () {
        var stale = tries.splice(0);
        ws = tryOnce();
        if (!old && (!room._ws || stale.indexOf(room._ws) !== -1)) room._ws = ws;
        stale.forEach(letGo);
        hedgeTimer = setTimeout(function () { if (isOpening() && tries.length === 1) tryOnce(); }, HEDGE_MS);
        freshTimer = setTimeout(function () { if (isOpening()) startTries(); }, FRESH_TRY_AFTER_MS[Math.min(freshCount++, FRESH_TRY_AFTER_MS.length - 1)]);
      };
      startTries();
      // Every try is let go, the one that opened and is asking the room for a pong too; not the one that became the connection.
      attempt.stop = function () {
        stopTimers();
        if (!hasTakenOver) tries.splice(0).forEach(letGo);
      };
      if (old) attempt.cancel = function () {
        attempt.isSettled = true;
        attempt.stop();
      };
    }
    function opened() {
      room.transport = isFastLane ? "webtransport" : "websocket";
      room._pingAtMs = room._pongAtMs = room._heardAtMs = room._worldHeardAtMs = Date.now();
      room._probeIntervalSec = null;
      var hello = { type: "hello", protocolVersionNumber: PROTOCOL_VERSION_NUMBER, canStayConnectedOnVersionSwitch: true, room: room._made, joinData: room._joinData, idleTimeoutSec: room._clientIdle.idleTimeoutSec, idleCheckEnabled: room._clientIdle.idleCheckEnabled };
      if (room._isOffZaisma) hello.playerToken = offZaisma.playerToken;
      else {
        hello.pass = room._pass;
        if (!room._serverUrl) {
          var told = playShareFacts();
          hello.playShare = told.playShare;
          hello.hasGraphicsChip = told.hasGraphicsChip;
          hello.isInputSeen = told.isInputSeen;
        }
      }
      // quickJoin's first try at a room: rather another room than one with someone this player blocked.
      if (room._avoidsBlockedPlayers) hello.avoidBlockedPlayers = true;
      // Any quickJoin: Zaisma learns the game joins players by itself, for its Rooms tab.
      if (room._isQuickJoin) hello.isQuickJoin = true;
      // A seat hold the matchmaker reserved for this join, swapped for the player's seat on arrival.
      if (room._seatHoldId) hello.seatHoldId = room._seatHoldId;
      // The version this tab runs, so a Zaisma room on another one has the game reload at it first.
      if (config.version && !room._serverUrl) hello.versionId = config.version;
      if (room.isSpectator) hello.isSpectator = true;
      // A code Zaisma gave the player: the room lets them in or says why, and never opens anew for them (a game's own server reads it here).
      if (room._isStrictJoin) hello.isStrictJoin = true;
      // The stay this connection carries on where the room still has it, and how many of the room's game frames got here: it sends the rest again.
      hello.resume = { resumeNumber: room._resumeNumber, receivedFrameCount: room._resumeNumber === null ? 0 : room._receivedFrameCount };
      // What only this side knows of the join: how long it took from the game's call (or, coming back, how long the player was out), and which try this is.
      room._helloCount++;
      if (isZaismaRoom) {
        var nowMs = Date.now();
        var droppedAtMs = room._droppedAtMs;
        if (room._unusedLinkJoinSource && !isUnusedLinkSaid) hello.unusedLinkJoinSource = room._unusedLinkJoinSource;
        hello.joinReport = { joinSource: room._joinSource, pageKind: pageKind(), joinDurationMs: Math.max(0, nowMs - (droppedAtMs || room._joinStartedAtMs)), tryCount: room._helloCount, dropDurationMs: droppedAtMs ? Math.max(0, nowMs - droppedAtMs) : null, dropCause: room._dropCause };
      }
      room._say(hello);
      if (room._joinClock) room._joinClock.enter("room_answer");
    }
    function heard(event) {
      var isBesideOpening = room._attempt !== attempt;
      if (isBesideOpening && (room._ws !== ws || !room._attempt.cancel)) return;
      var isPong = event.data === "pong";
      if (isPong && room._unansweredPingCount > 0) room._unansweredPingCount--;
      // Its pong is back while another connection opens beside this one, or is about to: this one carries there and back after
      // all, so it stays and the other is let go. Only the pong says so. Any other word says the room's side arrives, and after
      // a silence that side can be back seconds before what this side sent gets through; sends put on it meanwhile would all
      // reach the room in one moment, more than it takes at once.
      if ((isBesideOpening || (room._isQuiet && room._ws === ws)) && isPong && room._unansweredPingCount === 0) {
        if (isBesideOpening) {
          room._attempt.cancel();
          room._attempt = attempt;
        }
        clearTimeout(room._retryTimer);
        room._retryTimer = null;
        room._tries = 0;
        room._droppedAtMs = 0;
        room._dropCause = null;
        room._quality.stayed();
        room._setConnectionStatus("open");
        if (room._isQuiet) room._heardAgain();
      }
      // While it's quiet, a word proves nothing about what was put on it: that count stays until its pong.
      if (!room._isQuiet) room._unheardFrameCount = 0;
      if (isPong) { room._heardAtMs = Date.now(); room._pongAtMs = Date.now(); return; }
      // The room's beat (it has nothing else to say right now), and its word that it rests or runs again.
      if (event.data === "beat") { var beatNowMs = Date.now(); room._quality.heard(beatNowMs - (room._worldHeardAtMs || room._heardAtMs)); room._heardAtMs = room._worldHeardAtMs = beatNowMs; room._isResting = false; return; }
      if (event.data === "rest") { var restNowMs = Date.now(); room._quality.heard(restNowMs - (room._worldHeardAtMs || room._heardAtMs)); room._heardAtMs = room._worldHeardAtMs = restNowMs; room._isResting = true; return; }
      // A game frame, counted on the stay; but for a datagram, which can be lost, so neither side counts it.
      if (typeof event.data !== "string") {
        if (event.isDatagram !== true) room._receivedFrameCount++;
        var nowBytesMs = Date.now();
        room._heardAtMs = nowBytesMs;
        var incoming = event.data;
        if (room._laneToken && incoming.byteLength >= 5) {
          var view = new Uint8Array(incoming);
          if (view[0] === 0xff && view[1] === 0x5a && view[2] === 0x4c && view[3] === 0x02) {
            if (view[4] === 0) {
              incoming = incoming.slice(5);
            } else if (view[4] === 1 && incoming.byteLength >= 9) {
              var seq = ((view[5] << 24) | (view[6] << 16) | (view[7] << 8) | view[8]) >>> 0;
              if (room._laneReady && room._laneHeardAtMs > 0 && nowBytesMs - room._laneHeardAtMs > 10000) room._openLane(room._laneToken, room._laneOrigin);
              if (seq <= room._lastLaneBytesSeq) return;
              room._lastLaneBytesSeq = seq;
              incoming = incoming.slice(9);
            }
          }
        }
        room._quality.heard(nowBytesMs - (room._worldHeardAtMs || nowBytesMs));
        room._worldHeardAtMs = nowBytesMs;
        room._bytes(incoming);
        return;
      }
      var message;
      try { message = JSON.parse(event.data); } catch (error) { return; }
      if (message.type === "message") {
        if (event.isDatagram !== true) room._receivedFrameCount++;
        var nowMsgMs = Date.now();
        room._heardAtMs = nowMsgMs;
        if (typeof message.l === "number") {
          if (room._laneReady && room._laneHeardAtMs > 0 && nowMsgMs - room._laneHeardAtMs > 10000) room._openLane(room._laneToken, room._laneOrigin);
          if (message.l <= room._lastLaneMessageSeq) return;
          room._lastLaneMessageSeq = message.l;
        }
        room._quality.heard(nowMsgMs - (room._worldHeardAtMs || nowMsgMs));
        room._worldHeardAtMs = nowMsgMs;
        room._emit("message", message.data, typeof message.fromPlayerId === "string" ? message.fromPlayerId : null);
        return;
      }
      var nowCtrlMs = Date.now();
      room._quality.heard(nowCtrlMs - (room._worldHeardAtMs || room._heardAtMs));
      room._heardAtMs = room._worldHeardAtMs = nowCtrlMs;
      if (message.type === "lane_ready") {
        if (typeof message.token === "string") {
          room._lastLaneMessageSeq = 0;
          room._lastLaneBytesSeq = 0;
          room._laneSlotIds = new Map();
          room._laneSendSeqs = new Map();
          room._openLane(message.token, typeof message.origin === "string" ? message.origin : null);
        }
        return;
      }
      if (message.type === "probe") {
        room._probe(message);
      } else if (message.type === "welcome") {
        room._closeLane();
        room._laneToken = null;
        room._laneOrigin = null;
        room._lastLaneMessageSeq = 0;
        room._lastLaneBytesSeq = 0;
        room._laneSlotIds = new Map();
        room._laneSendSeqs = new Map();
        var wasAway = room._away;
        var wasComing = room._coming;
        var wasRejoining = room._rejoining === true;
        room._isWelcomed = true;
        if (room._unusedLinkJoinSource) { isUnusedLinkSaid = true; room._unusedLinkJoinSource = null; }
        // In: coming back after a lost connection is no strict join (the room knows this player), and nothing for the page to speak of.
        room._isStrictJoin = room._isPageJoin = false;
        room._rejoining = false;
        room._tries = 0;
        room._helloCount = 0;
        room._droppedAtMs = 0;
        room._dropCause = null;
        room._quality.over(true, room._resumeNumber !== null && !(message.resume && message.resume.isResumed === true));
        room._protocolVersionNumber = typeof message.protocolVersionNumber === "number" ? message.protocolVersionNumber : null;
        room.me = shownPlayerOf(message.me);
        room.isSpectator = message.isSpectator === true;
        room.players = playersOf(message.players);
        room.hostPlayerId = message.hostPlayerId || null;
        room._checks = message.awayChecks || { idleTimeoutSec: null, hiddenTimeoutSec: null };
        room._probeIntervalSec = typeof message.probeIntervalSec === "number" ? message.probeIntervalSec : null;
        room.spectatorCount = typeof message.spectatorCount === "number" ? message.spectatorCount : 0;
        room.canChat = message.canChat === true && !room.isSpectator;
        room.canTalk = (typeof message.canTalk === "boolean" ? message.canTalk : message.canChat === true) && !room.isSpectator;
        // Back after a lost connection: voice starts again on the new one.
        if (room.voice._wantsJoin && !room.voice._joinWaiter) room.voice._rejoin();
        // A room that doesn't say so (an older game server of the game's own) gets one message a frame, as before.
        room._canCombine = message.canCombineMessages === true;
        // The stay: carried on, with what the room didn't get going again before anything new, or a new one.
        room._takeResume(message.resume, message.beatIntervalMs);
        // A new connection: the first latest-only send of each kind goes, whatever went before.
        room._lastLatest = new Map();
        // Back in a match that switched versions while this game stayed loaded: it's on the new one now.
        var switchedVersionId = room.isSwitchingVersion && !room.isReloadingForVersion ? room._switchingVersionId : null;
        room._away = room._gone = room._idleSent = room._coming = room._offered = room._isReloadingForVersion = room.isSwitchingVersion = room.isReloadingForVersion = false;
        room._switchingVersionId = null;
        if (switchedVersionId) versionUpdated(switchedVersionId);
        room.awayReason = null;
        room._isQueueFullSaid = false;
        if (!room.isSpectator) notePageRoom(room.roomCode, true, room.labels);
        // In: coming back after a lost connection never turns the player away for someone they blocked.
        room._avoidsBlockedPlayers = false;
        // A new connection: the room tells this one its blocks afresh, and hears this tab's.
        room._blocks = new Set();
        room._said = {};
        room._sayBlocks();
        // From here on, the room's row counts this player (room lists leave them out once they've left).
        room._joinedAtMs = Date.now();
        if (message.room) room._settle(message.room);
        room.endsAt = message.endsAt || null;
        room._setConnectionStatus("open");
        // What waited for the connection: reliable sends in order, then the latest-only ones.
        room._sendQueued();
        room._sendWaiting();
        if (room._moved || wasAway) { room._moved = false; room._emit("players", room.players); }
        if (room._ready) { room._ready.resolve(room); room._ready = null; }
        // Back to the seat the room held, answering this tab's back: the game hears it, with nothing to rejoin.
        if (wasAway && wasComing && !wasRejoining) {
          room._tellConnection();
          room._emit("back", { roomCode: room.roomCode, isSeatHeld: true, rejoin: function () { /* already in */ } });
        }
        // In (again, after walking away or a move): the Zaisma page counts on knowing.
        room._sayRoomToPage(true);
        room._tellPage();
        // In a room on the game's own servers: Zaisma hears which, for friends' Join.
        room._sayOwnRoom();
        // Hidden already (a move, a reconnect): the room should know.
        if (document.hidden && room._checks.hiddenTimeoutSec) room._say({ type: "hidden" });
      } else if (message.type === "away") {
        room._away = true;
        room._idleSent = room._coming = false;
        room.awayReason = message.awayReason === "hidden" ? "hidden" : "idle";
        room._tellConnection();
        room._emit("away", { awayReason: room.awayReason, seatHoldDurationSec: typeof message.seatHoldDurationSec === "number" ? message.seatHoldDurationSec : 0 });
        left(room);
      } else if (message.type === "players") {
        room.players = playersOf(message.players);
        room.hostPlayerId = message.hostPlayerId || null;
        room._sayBlocks();
        room.typingPlayerIds.filter(function (playerId) { return !room.players.some(function (each) { return each.id === playerId; }); }).forEach(function (playerId) { room._setTypingOf(playerId, false); });
        room._emit("players", room.players);
        room._tellPage();
      } else if (message.type === "blocks") {
        room._blocks = new Set(Array.isArray(message.playerIds) ? message.playerIds : []);
        room._mutedChanged();
      } else if (message.type === "friend_request") {
        // Someone here sent this player a friend request, or accepted theirs: the Zaisma page looks now (never who).
        if (onZaismaPage()) window.parent.postMessage({ type: "zaisma:friend-requests" }, config.site);
      } else if (message.type === "chat" || message.type === "chat_sent" || message.type === "chat_stopped" || (message.type === "error" && typeof message.chatNumber === "number")) {
        room._chatAnswer(message);
      } else if (message.type === "typing") {
        // Muted and blocked players' typing never reaches the game, as their chat doesn't.
        if (typeof message.fromPlayerId === "string" && typeof message.isTyping === "boolean" && !(message.isTyping && room.isMuted(message.fromPlayerId))) room._setTypingOf(message.fromPlayerId, message.isTyping);
      } else if (message.type === "voice") {
        room.voice._answer(message);
      } else if (message.type === "state") {
        room._takeState(message);
      } else if (message.type === "room") {
        var wasTakingFriendJoins = room.friendJoinsEnabled;
        room._settle(message.room);
        if (typeof message.spectatorCount === "number") room.spectatorCount = message.spectatorCount;
        if (room.friendJoinsEnabled !== wasTakingFriendJoins) room._sayOwnRoom();
        room._emit("settings", { isListed: room.isListed, isOpen: room.isOpen, friendJoinsEnabled: room.friendJoinsEnabled, name: room.name, labels: room.labels, spectatorCount: room.spectatorCount });
        if (!room.isSpectator) notePageRoom(room.roomCode, true, room.labels);
        room._tellPage();
      } else if (message.type === "move") {
        if ((room._on.move || []).length) room._emit("move", room._move(message));
        else room._follow(message.roomCode);
      } else if (message.type === "kicked") {
        room._done = true;
        room._emit("kicked", { message: message.message, isKeptOut: message.isKeptOut === true });
        left(room);
      } else if (message.type === "ending") {
        room.endsAt = message.endsAt;
        room._emit("ending", { endsAt: message.endsAt });
      } else if (message.type === "ending_cancelled") {
        room.endsAt = null;
        room._emit("endingCancelled");
      } else if (message.type === "room_message") {
        // A room message for a room whose game server has no onRoomMessage: another room, the game server or the developer sent it.
        var roomMessage = message.roomMessage || {};
        room._emit("roomMessage", { message: roomMessage.message, senderKind: roomMessage.senderKind, fromRoomCode: roomMessage.fromRoomCode || null, sentAt: roomMessage.sentAt });
      } else if (message.type === "version_update") {
        var versionUpdate = { versionId: message.versionId, appliesAt: message.appliesAt, isReloading: message.isReloading === true };
        if (message.step === "now") {
          room._switchingVersionId = versionUpdate.versionId;
          room._isReloadingForVersion = versionUpdate.isReloading;
          // Only Zaisma's page reloads a game for a version: elsewhere it reconnects, and what it ran on would be corrected.
          room.isReloadingForVersion = versionUpdate.isReloading && Boolean(config.site) && window.parent !== window;
          room.isSwitchingVersion = true;
        }
        else room._emit("versionUpdate", versionUpdate);
        if (config.site && window.parent !== window) window.parent.postMessage({ type: "zaisma:version-update", code: room.roomCode, step: message.step === "now" ? "now" : "coming", appliesAt: versionUpdate.appliesAt, isReloading: versionUpdate.isReloading, isHandled: (room._on.versionUpdate || []).length > 0 }, config.site);
      } else if (message.type === "version_updated") {
        // The match moved to the version with this connection open: nothing stopped, and nothing to reload or rejoin.
        room._isReloadingForVersion = room.isSwitchingVersion = room.isReloadingForVersion = false;
        room._switchingVersionId = null;
        versionUpdated(message.versionId);
      } else if (message.type === "ended") {
        room._done = true;
        room._queue = [];
        room._emit("ended", { message: typeof message.message === "string" ? message.message : "", endReason: typeof message.endReason === "string" ? message.endReason : "game" });
        left(room);
      } else if (message.type === "error" && message.code === "other_version" && room._ready && room._reloadsForOtherVersion()) {
        // The room runs another version: the page reloads the game at it, into this room, and this join waits for that.
        room._isReloadingForOtherVersion = room._done = true;
        window.parent.postMessage(room._spectating({ type: "zaisma:reload", code: room.roomCode, versionId: message.versionId }), config.site);
      } else if (message.type === "error") {
        room._emit("error", { code: message.code, message: message.message, helpUrl: errorHelpUrl(message.code) });
        if (message.code === "rented_share_used") tellRentedShareUsed();
        // A join Zaisma's page asked for (its link, a Join pressed on it): the page says why and what the player can do, whatever the game shows.
        if (room._isPageJoin && REFUSED.indexOf(message.code) !== -1) tellJoinRefused(room, message.code);
        if (room._ready && REFUSED.indexOf(message.code) !== -1) {
          room._done = true;
          room._ready.reject(codedError(message.code, message.message));
          room._ready = null;
        }
      }
    }
    /** The match runs the version now and this game stayed loaded: the game hears it, and Zaisma's page takes its notice down. */
    function versionUpdated(versionId) {
      room._emit("versionUpdated", { versionId: versionId });
      if (config.site && window.parent !== window) window.parent.postMessage({ type: "zaisma:version-updated", code: room.roomCode }, config.site);
    }
    function closed(event) {
      if (room._isReloadingForOtherVersion) return;
      // One that opened beside a quiet connection and didn't make it: the quiet one stays in use, and another is tried.
      if (!isAdopted) {
        attempt.isSettled = true;
        if (!room._done && room._attempt === attempt) room._retry(false);
        return;
      }
      attempt.isSettled = true;
      room._closeLane();
      // The match switched to a new version: its files changed, so the page reloads the game at it, back into this room.
      if (event.code === VERSION_UPDATE_CLOSE_CODE && room._isReloadingForVersion && config.site && window.parent !== window) {
        notePageReloadingForVersion();
        room._done = true;
        room._setConnectionStatus("reconnecting");
        window.parent.postMessage(room._spectating({ type: "zaisma:reload", code: room.roomCode }), config.site);
        return;
      }
      // 4000: the match ended. 4001: refused or replaced by another tab. Neither comes back.
      if (room._done || event.code === 4000 || event.code === 4001) {
        // The player joined this room from another tab or device, which took over: this tab's game hears it, to tidy up, and the page that it left.
        var isReplaced = !room._done && event.code === 4001 && event.reason === "Joined from somewhere else" && room._isWelcomed;
        room._done = true;
        room._queue = [];
        room._failChats();
        room._setConnectionStatus("closed");
        if (room._ready) {
          room._ready.reject(codedError("connection_closed", "The connection closed before the room let the player in" + (event.reason ? ": " + event.reason : "") + "."));
          room._ready = null;
        }
        if (isReplaced) {
          room._emit("replaced", { message: "This player joined the room from somewhere else, which took over." });
          left(room);
        }
        return;
      }
      // 4002: the room stopped holding the seat of a player who walked away. Either way, while they're
      // away, the connection is closed until they come back (back, then rejoin).
      if (event.code === 4002 || room._away) {
        if (room._attempt !== attempt && room._attempt.cancel) room._attempt.cancel();
        room._ws = null;
        room._away = room._gone = true;
        // Walked away, not dropped: coming back counts as neither.
        room._droppedAtMs = 0;
        room._dropCause = "walked_away";
        room._quality.forget();
        if (!room.awayReason) room.awayReason = "idle";
        room._setConnectionStatus("closed");
        return;
      }
      room._noteDrop("socket_closed", event.code);
      room._setConnectionStatus("reconnecting");
      // Another connection opened beside this one: it carries on, or is tried again if it had given up already.
      if (room._attempt !== attempt) {
        if (room._ws === ws) room._ws = null;
        if (!room._ws && room._attempt.isSettled && room._retryTimer === null) room._retry(false);
        return;
      }
      // The closed socket goes now, so a move while this waits connects once, not twice.
      room._ws = null;
      room._retry(event.code === BUSY_CLOSE_CODE);
    }
  };

  /**
   * Try the connection again: at once the first time, then after FIRST_RETRY_MS, doubling up to MAXIMUM_RETRY_MS (QUICK_MAXIMUM_RETRY_MS
   * for the first QUICK_RETRY_DURATION_MS after a drop), each up to a quarter longer. Beside the connection that's still open, where
   * there is one. A room that said it's busy isn't asked sooner than BUSY_RETRY_MS.
   */
  Room.prototype._retry = function (isBusy) {
    var room = this;
    var tryIndex = this._tries++;
    var isSoonAfterDrop = this._droppedAtMs > 0 && Date.now() - this._droppedAtMs < QUICK_RETRY_DURATION_MS;
    var waitMs = tryIndex === 0 ? 0 : Math.min(isSoonAfterDrop ? QUICK_MAXIMUM_RETRY_MS : MAXIMUM_RETRY_MS, FIRST_RETRY_MS * Math.pow(2, Math.min(tryIndex - 1, 10)));
    if (isBusy) waitMs = Math.max(waitMs, BUSY_RETRY_MS);
    clearTimeout(this._retryTimer);
    this._retryTimer = setTimeout(function () {
      room._retryTimer = null;
      room._connectAgain();
    }, Math.round(waitMs * (1 + crypto.getRandomValues(new Uint8Array(1))[0] / 1024)));
  };
  /** The try a retry waited for, unless the room is over, the page is kept, the player walked away or a connect is already under way. */
  Room.prototype._connectAgain = function () {
    if (this._done || this._paused || this._away) return;
    var isOpen = Boolean(this._ws && this._ws.readyState === 1);
    if (this._ws && !isOpen) return;
    if (isOpen && this._attempt && !this._attempt.isSettled) return;
    this._connect(isOpen);
  };

  /**
   * The connection went quiet, or didn't answer: another opens beside it, and whichever answers first is the connection.
   * The game sees "reconnecting" at once, and past QUIET_SEND_FRAME_COUNT frames unheard, what it sends waits (reliable sends
   * in order, latest-only ones in their slots) until one of the two answers. With a room that keeps no stay (an older game server), what's sent into a dead
   * connection would be lost, so that one is closed first and sends wait for the new one.
   */
  Room.prototype._connectBeside = function () {
    if (this._done || this._paused) return;
    if (this._away) return this._lost();
    var ws = this._ws;
    if (!ws || ws.readyState !== 1 || !this._isWelcomed) return;
    this._noteDrop("no_answer");
    this._setConnectionStatus("reconnecting");
    // What the game sends from here goes on for QUIET_SEND_FRAME_COUNT frames since the room was last heard, then waits, as
    // with no connection: put on a connection that carries nothing, it would all reach the room in one moment once it carries
    // again, more than the room takes at once, or never.
    if (this._resumeNumber !== null && !this._isQuiet) {
      this._isQuiet = true;
      // Its pong is what says this connection carries again, there and back (heard).
      this._ping();
    }
    // Already under way (one opened at word that the network changed, too), or waiting for its next try.
    if (this._retryTimer !== null || (this._attempt && !this._attempt.isSettled)) return;
    if (this._resumeNumber === null) {
      ws.onclose = null;
      ws.onmessage = null;
      try { ws.close(); } catch (error) { /* fine */ }
      this._ws = null;
    }
    this._tries = 0;
    this._retry(false);
  };

  /**
   * The quiet connection spoke again and stays: what waited goes now. What was put on it before it went quiet may reach the
   * room in the same moment, so that many fewer go at once, and the rest at the room's pace.
   */
  Room.prototype._heardAgain = function () {
    this._isQuiet = false;
    var heldCount = Math.min(FLUSH_NOW_COUNT, this._unheardFrameCount);
    this._paceTokens();
    this._paceTokenCount = Math.max(0, Math.min(this._paceTokenCount, PACED_FRAME_BURST_COUNT - heldCount));
    this._sendQueued(FLUSH_NOW_COUNT - heldCount);
    this._sendWaiting();
  };

  /**
   * Something that often means the network changed (back online, the game shown again, the device awake, another network):
   * a room waiting to try again tries now, and an open connection has QUICK_ANSWER_MS to answer a ping before it's taken for gone.
   * With the browser's own word that the network changed (isNetworkChanged: back online, or another kind of network), a
   * real-time room's open connection gets a second one beside it at once, not after that wait: on the network that went, the
   * open one will never answer, and where it does answer, the second is let go before it has asked the room for anything.
   * Only a room that sends beats: it's running anyway, where a room that sleeps would be woken by the second connection.
   */
  Room.prototype._checkNow = function (isNetworkChanged) {
    if (this._done || this._paused) return;
    var ws = this._ws;
    var nowMs = Date.now();
    if (!ws) {
      if (this._retryTimer === null) return;
      this._tries = 0;
      this._retry(false);
      return;
    }
    // A connect that has been opening for a while may be stuck on the network that went: it starts over on the one that's there now.
    if (this._attempt && !this._attempt.isSettled) {
      if (this._away) return;
      if (nowMs - this._attempt.startedAtMs < QUICK_ANSWER_MS) {
        // A young one keeps its chance. Should it fail, the next try goes at once: the waits before were for the network that went.
        this._tries = 0;
        return;
      }
      var isBeside = ws.readyState === 1;
      if (isBeside && this._attempt.cancel) this._attempt.cancel();
      this._connect(isBeside);
      return;
    }
    if (ws.readyState !== 1 || !this._isWelcomed) return;
    if (this._retryTimer !== null) {
      // A try beside the open connection was waiting for its turn: it goes now.
      this._tries = 0;
      this._retry(false);
    } else if (isNetworkChanged === true && navigator.onLine !== false && this._resumeNumber !== null && this._beatIntervalMs !== null && !this._away && nowMs - this._eagerConnectAtMs >= EAGER_CONNECT_INTERVAL_MS) {
      this._eagerConnectAtMs = nowMs;
      this._connect(true);
    }
    if (this._quickCheckAtMs) return;
    this._quickCheckAtMs = this._pingAtMs = nowMs;
    this._ping();
  };

  /** A ping on the room's connection, counted until its pong is back. */
  Room.prototype._ping = function () {
    this._unansweredPingCount++;
    this._ws.send("ping");
  };

  /** How long this room may go without a word before its connection is taken for gone, or null where it promises no beats right now. */
  Room.prototype._quietMs = function () {
    if (this._beatIntervalMs === null || this._isResting || !this._isWelcomed || this._away || this._idleSent || document.hidden) return null;
    var slowLineMs = typeof this.pingDurationMs === "number" ? Math.min(MAXIMUM_QUIET_MS, QUIET_PING_COUNT * this.pingDurationMs) : 0;
    return Math.max(QUIET_MS, QUIET_BEAT_COUNT * this._beatIntervalMs, slowLineMs);
  };

  /**
   * A welcome's resume and beatIntervalMs. Carried on (isResumed): the counts go on, and the reliable frames the room didn't
   * get go again, in order, before anything waiting. Otherwise a new stay, or none with a room that keeps none.
   */
  Room.prototype._takeResume = function (resume, beatIntervalMs) {
    this._beatIntervalMs = typeof beatIntervalMs === "number" ? beatIntervalMs : null;
    this._isResting = false;
    var sentFrames = this._sentFrames;
    this._sentFrames = [];
    this._sentFramesSizeBytes = 0;
    if (!resume || typeof resume.resumeNumber !== "number") {
      this._resumeNumber = null;
      this._resendCount = 0;
      return;
    }
    var isResumed = resume.isResumed === true && resume.resumeNumber === this._resumeNumber && typeof resume.receivedFrameCount === "number";
    this._resumeNumber = resume.resumeNumber;
    if (!isResumed) {
      this._receivedFrameCount = this._sentFrameCount = this._resendCount = 0;
      return;
    }
    this._sentFrameCount = resume.receivedFrameCount;
    var again = sentFrames.filter(function (sent) { return sent.frameNumber > resume.receivedFrameCount; }).map(function (sent) { return sent.payload; });
    this._queue = again.concat(this._queue);
    this._resendCount += again.length;
  };

  /**
   * A game frame onto the connection, counted on the stay: one the room must get is kept (keptPayload) to send again
   * where a drop loses it; a latest-only one (null) is only counted.
   */
  Room.prototype._put = function (payload, keptPayload) {
    this._ws.send(payload);
    this._unheardFrameCount++;
    if (this._resumeNumber === null) return;
    var frameNumber = ++this._sentFrameCount;
    if (keptPayload === null) return;
    var sizeBytes = typeof keptPayload === "string" ? keptPayload.length : keptPayload.byteLength;
    this._sentFrames.push({ frameNumber: frameNumber, payload: keptPayload, sizeBytes: sizeBytes });
    this._sentFramesSizeBytes += sizeBytes;
    while (this._sentFrames.length > MAXIMUM_KEPT_FRAME_COUNT || this._sentFramesSizeBytes > MAXIMUM_KEPT_FRAMES_SIZE_BYTES) this._sentFramesSizeBytes -= this._sentFrames.shift().sizeBytes;
  };
  /** Game messages as one frame: a single one as it is, several combined. */
  function gameFrameOf(dataTexts) {
    return dataTexts.length === 1 ? '{"type":"message","data":' + dataTexts[0] + "}" : '{"type":"messages","data":[' + dataTexts.join(",") + "]}";
  }

  /** A join Zaisma's page asked for and the room refused, said to the page: its notice gives the reason and one thing to do (zaisma.com's game page). */
  function tellJoinRefused(room, errorCode) {
    if (!onZaismaPage() || room._isJoinRefusalSaid) return;
    room._isJoinRefusalSaid = true;
    window.parent.postMessage({ type: "zaisma:join-refused", code: room.roomCode, errorCode: errorCode, joinSource: room._joinSource, serverUrl: room._serverUrl || null, isSpectator: room.isSpectator === true, isQuickJoin: room._isQuickJoin === true }, config.site);
  }

  /** The connection went, as this side saw it: since when and what noticed, until the room welcomes the player back. Before the first welcome it's a join still being tried, not a drop. */
  Room.prototype._noteDrop = function (dropCause, closeCode) {
    if (this._droppedAtMs || !this._joinedAtMs) return;
    this._droppedAtMs = Date.now();
    this._dropCause = dropCause;
    this._quality.dropped(dropCause, closeCode);
  };

  /** The connection stopped answering (lost signal, a laptop waking up): another opens beside it; a player who walked away has theirs closed until they're back. */
  Room.prototype._lost = function () {
    if (!this._away) return this._connectBeside();
    this._noteDrop("no_answer");
    if (this._attempt && this._attempt.cancel) this._attempt.cancel();
    var ws = this._ws;
    if (ws) {
      ws.onclose = null;
      ws.onmessage = null;
      try { ws.close(); } catch (error) { /* fine */ }
    }
    this._ws = null;
    this._gone = true;
    this._setConnectionStatus("closed");
  };

  /**
   * The player is here (input, or the game shown again). Back from walking away: to their held seat,
   * or once it ran out, their old room if it has space (offered to the game first, when it listens for "back").
   */
  Room.prototype._return = function () {
    if (this._done) return;
    if (this._idleSent && !this._away) {
      this._idleSent = false;
      this._say({ type: "back" });
    }
    if (!this._away || this._coming) return;
    if (this._ws && this._ws.readyState === 1) {
      this._coming = true;
      // Back in is a new stay: what waited while the player was away was the old one's.
      this._say({ type: "back", joinData: this._joinData, idleTimeoutSec: this._clientIdle.idleTimeoutSec, idleCheckEnabled: this._clientIdle.idleCheckEnabled, resume: { resumeNumber: null, receivedFrameCount: 0 } });
      return;
    }
    if (!this._gone || this._offered || this._paused) return;
    this._offered = true;
    var room = this;
    function rejoin() {
      if (room._done || room._ws) return;
      room._tries = 0;
      room._rejoining = true;
      room._setConnectionStatus("connecting");
      room._connect();
    }
    // The seat is gone: a game listening for "back" decides whether to rejoin (its old room, if it has space).
    if ((this._on.back || []).length) this._emit("back", { roomCode: this.roomCode, isSeatHeld: false, rejoin: rejoin });
    else rejoin();
  };

  /** Seconds without input before this room's player is asked "Still there?", or null: the game's choice, else the room's. */
  Room.prototype._idleTimeoutSec = function () {
    if (this.isSpectator || this._clientIdle.idleCheckEnabled === false) return null;
    return typeof this._clientIdle.idleTimeoutSec === "number" ? this._clientIdle.idleTimeoutSec : this._checks.idleTimeoutSec;
  };

  Room.prototype._setConnectionStatus = function (connectionStatus) {
    if (this.connectionStatus === connectionStatus) return;
    this.connectionStatus = connectionStatus;
    this._emit("connectionStatus", connectionStatus);
    this._tellConnection();
  };

  /** The Zaisma page shows the connection beside the game when it isn't fine: weak, reconnecting, lost or away. */
  Room.prototype._tellConnection = function () {
    if (!config.site || window.parent === window) return;
    // The page still hears "away" while the player is away: it shows that, whatever the socket does.
    window.parent.postMessage({ type: "zaisma:connection", code: this.roomCode, connectionStatus: this._away ? "away" : this.connectionStatus, pingDurationMs: this.pingDurationMs, isWeak: this._isWeak === true }, config.site);
  };

  /** Spectators watch: what a spectator tries to send throws, and nothing goes. */
  function spectatorCannotSend() {
    return codedError("spectator_cannot_send", "Spectators watch; they can't send to the room. Join without isSpectator to play.");
  }

  /**
   * Send a message to the game server. Plain JSON, up to 16 KB. Send input when it changes, not every frame.
   * While the connection isn't open or the player is away, reliable sends wait, in order (up to 60).
   * { delivery: "latest_only", latestKey } may drop it for a newer one with the same latestKey, and one the same as
   * the last for its latestKey isn't sent (joinRoom's unchangedSkippingEnabled). What the game sends at once goes in
   * one frame, kept under the room's limit (joinRoom's sendCombiningEnabled). False once the room is gone.
   */
  Room.prototype.send = function (message, sendOptions) {
    if (this.isSpectator) throw spectatorCannotSend();
    var latestKey = readDelivery(sendOptions, "room.send");
    var dataText = JSON.stringify(message);
    var payload = dataText === undefined ? JSON.stringify({ type: "message" }) : '{"type":"message","data":' + dataText + "}";
    checkSendSize(payload);
    if (this._done) return false;
    var isCombined = dataText !== undefined && this._combines();
    if (latestKey !== null) {
      var slotKey = "message:" + latestKey;
      if (this._isUnchanged(slotKey, payload)) return true;
      // On the fast lane or with a second lane open, a latest-only send goes straight there instead of waiting in the combined outbox.
      if (isCombined && !this._ws.sendDatagram && !this._hasOpenLane()) this._putInOutbox(dataText, latestKey);
      else this._sendLatest(slotKey, payload);
    } else if (isCombined) this._putInOutbox(dataText, null);
    else this._sendReliable(payload);
    return true;
  };

  /** Whether a game message goes through the outbox now: combining on, the room takes it, and nothing waiting for the connection. */
  Room.prototype._combines = function () {
    return this._sendCombiningEnabled && this._canCombine && this._canSend() && !this._queue.length;
  };

  /**
   * Whether a latest-only send is the same as the last one given for its slot on this connection, so it needn't go.
   * Noted either way: what was given last is what goes, now or from its slot. A datagram may be lost, so one repeats now and then.
   */
  Room.prototype._isUnchanged = function (slotKey, sentValue) {
    if (!this._unchangedSkippingEnabled) return false;
    var nowMs = Date.now();
    var last = this._lastLatest.get(slotKey);
    var isDatagram = Boolean(this._ws && this._ws.sendDatagram);
    if (last && sameValue(last.sentValue, sentValue) && !(last.isDatagram && nowMs - last.givenAtMs >= UNCHANGED_DATAGRAM_INTERVAL_MS)) return true;
    this._lastLatest.set(slotKey, { sentValue: sentValue, givenAtMs: nowMs, isDatagram: isDatagram });
    return false;
  };
  /** Text or bytes, the same. */
  function sameValue(first, second) {
    if (typeof first === "string" || typeof second === "string") return first === second;
    if (first.byteLength !== second.byteLength) return false;
    var firstBytes = new Uint8Array(first);
    var secondBytes = new Uint8Array(second);
    for (var i = 0; i < firstBytes.length; i++) if (firstBytes[i] !== secondBytes[i]) return false;
    return true;
  }

  /** The pace's tokens now, refilled at PACED_FRAMES_PER_SEC up to PACED_FRAME_BURST_COUNT. */
  Room.prototype._paceTokens = function () {
    var nowMs = Date.now();
    var elapsedSec = (nowMs - this._pacedAtMs) / 1000;
    this._paceTokenCount = Math.min(PACED_FRAME_BURST_COUNT, this._paceTokenCount + elapsedSec * PACED_FRAMES_PER_SEC);
    this._messageTokenCount = Math.min(PACED_MESSAGE_BURST_COUNT, this._messageTokenCount + elapsedSec * PACED_MESSAGES_PER_SEC);
    this._pacedAtMs = nowMs;
    return this._paceTokenCount;
  };
  /**
   * Frames that went, combined or not, and the messages in them: they count against the pace, so bytes and JSON together keep
   * under the room's limit. Never below empty: what went without waiting (bytes, datagrams) doesn't hold the outbox back for long.
   */
  Room.prototype._spendPace = function (frameCount, messageCount) {
    this._paceTokens();
    this._paceTokenCount = Math.max(0, this._paceTokenCount - frameCount);
    this._messageTokenCount = Math.max(0, this._messageTokenCount - (messageCount || 0));
  };

  /** A game message into the outbox: a latest-only one replaces a waiting one with its latestKey, and reliable ones wait up to 60. */
  Room.prototype._putInOutbox = function (dataText, latestKey) {
    var waiting = latestKey === null ? null : this._outbox.filter(function (entry) { return entry.latestKey === latestKey; })[0];
    if (waiting) waiting.dataText = dataText;
    else this._outbox.push({ dataText: dataText, latestKey: latestKey });
    var reliable = this._outbox.filter(function (entry) { return entry.latestKey === null; });
    if (reliable.length > MAXIMUM_QUEUED_SEND_COUNT) {
      this._outbox.splice(this._outbox.indexOf(reliable[0]), 1);
      if (!this._isQueueFullSaid) {
        this._isQueueFullSaid = true;
        this._emit("error", { code: "send_queue_full", message: "Up to " + MAXIMUM_QUEUED_SEND_COUNT + " sends wait to go; older ones were dropped. Send less often.", helpUrl: errorHelpUrl("send_queue_full") });
      }
    }
    if (this._isOutboxDue || this._outboxTimer !== null) return;
    this._isOutboxDue = true;
    var room = this;
    queueMicrotask(function () {
      room._isOutboxDue = false;
      room._flushOutbox(false);
    });
  };

  /**
   * The outbox goes: combined into frames of up to 8 messages and 16 KB, as many frames as the pace allows, the rest at its
   * next token. Forced (before a send that isn't combined, to keep the order), all of it now. With the connection gone,
   * its messages wait as uncombined sends do.
   */
  Room.prototype._flushOutbox = function (isForced) {
    if (!this._outbox.length) return;
    var entries;
    var room = this;
    if (this._done || !this._canSend() || this._queue.length) {
      entries = this._outbox;
      this._outbox = [];
      this._clearOutboxTimer();
      if (this._done) return;
      entries.forEach(function (entry) {
        var payload = '{"type":"message","data":' + entry.dataText + "}";
        if (entry.latestKey === null) room._sendReliable(payload);
        else room._slotLatest("message:" + entry.latestKey, payload);
      });
      return;
    }
    // Latest-only messages wait in their slots while the socket is backed up, as uncombined ones do.
    if (this._ws.bufferedAmount >= BACKED_UP_SIZE_BYTES) {
      this._outbox = this._outbox.filter(function (entry) {
        if (entry.latestKey === null) return true;
        room._slotLatest("message:" + entry.latestKey, '{"type":"message","data":' + entry.dataText + "}");
        return false;
      });
    }
    while (this._outbox.length && (isForced || (this._paceTokens() >= 1 && this._messageTokenCount >= 1))) {
      var frame = [];
      var frameSizeBytes = '{"type":"messages","data":[]}'.length;
      var maximumMessageCount = isForced ? MAXIMUM_COMBINED_MESSAGE_COUNT : Math.min(MAXIMUM_COMBINED_MESSAGE_COUNT, Math.floor(this._messageTokenCount));
      // What of the frame the room must get, kept to go again where a drop loses it: its latest-only messages would be old news by then.
      var keptFrame = [];
      while (this._outbox.length && frame.length < maximumMessageCount) {
        var sizeBytes = utf8SizeOf(this._outbox[0].dataText) + 1;
        if (frame.length && frameSizeBytes + sizeBytes > MAXIMUM_SEND_SIZE_BYTES) break;
        var entry = this._outbox.shift();
        frame.push(entry.dataText);
        if (entry.latestKey === null) keptFrame.push(entry.dataText);
        frameSizeBytes += sizeBytes;
      }
      this._put(gameFrameOf(frame), keptFrame.length ? gameFrameOf(keptFrame) : null);
      this._spendPace(1, frame.length);
      this._sentAtMs = Date.now();
    }
    this._clearOutboxTimer();
    if (!this._outbox.length) return;
    this._outboxTimer = setTimeout(function () {
      room._outboxTimer = null;
      room._flushOutbox(false);
    }, Math.max(1, Math.ceil(Math.max((1 - this._paceTokenCount) / PACED_FRAMES_PER_SEC, (1 - this._messageTokenCount) / PACED_MESSAGES_PER_SEC) * 1000)));
  };
  Room.prototype._clearOutboxTimer = function () {
    if (this._outboxTimer === null) return;
    clearTimeout(this._outboxTimer);
    this._outboxTimer = null;
  };
  /** Text's size in UTF-8, measured only when it could matter. */
  function utf8SizeOf(text) {
    return text.length * 3 <= 1024 ? text.length * 3 : new TextEncoder().encode(text).length;
  }

  /**
   * Send bytes to the game server (its onBytes), like a compact input: an ArrayBuffer or any typed array,
   * up to 16 KB, counted with messages (30 a second). Takes the same sendOptions as room.send.
   */
  Room.prototype.sendBytes = function (bytes, sendOptions) {
    if (this.isSpectator) throw spectatorCannotSend();
    if (!(bytes instanceof ArrayBuffer) && !ArrayBuffer.isView(bytes)) throw codedError("bad_bytes", "room.sendBytes takes bytes: a Uint8Array, another typed array or an ArrayBuffer. For JSON, use room.send.");
    var latestKey = readDelivery(sendOptions, "room.sendBytes");
    if (bytes.byteLength > MAXIMUM_SEND_SIZE_BYTES) throw tooBig();
    if (this._done) return false;
    // A copy: the game may reuse its buffer while this one waits.
    var copy = ArrayBuffer.isView(bytes) ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : bytes.slice(0);
    if (latestKey !== null) {
      if (this._isUnchanged("bytes:" + latestKey, copy)) return true;
      this._sendLatest("bytes:" + latestKey, copy);
    } else this._sendReliable(this._escapePlainBytes(copy));
    return true;
  };
  /** Escapes the rare plain binary frame that starts with the lane magic prefix so the room never mistakes it for a sequenced lane frame. */
  Room.prototype._escapePlainBytes = function (buffer) {
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 4 || buffer.byteLength + 5 > MAXIMUM_SEND_SIZE_BYTES) return buffer;
    var view = new Uint8Array(buffer);
    if (view[0] !== 0xff || view[1] !== 0x5a || view[2] !== 0x4c || view[3] !== 0x02) return buffer;
    var escaped = new Uint8Array(5 + buffer.byteLength);
    escaped[0] = 0xff;
    escaped[1] = 0x5a;
    escaped[2] = 0x4c;
    escaped[3] = 0x02;
    escaped[4] = 0;
    escaped.set(view, 5);
    return escaped.buffer;
  };

  /** The error for a send over 16 KB, in the room's own words (too_big). */
  function tooBig() {
    return codedError("too_big", "Message too big.");
  }
  /** Throws too_big for text over 16 KB in UTF-8, measured only when it could be. */
  function checkSendSize(text) {
    if (text.length * 3 <= MAXIMUM_SEND_SIZE_BYTES) return;
    if (new TextEncoder().encode(text).length > MAXIMUM_SEND_SIZE_BYTES) throw tooBig();
  }

  /** A reliable send: now, or in order once the connection is open again, dropping the oldest past 60. */
  Room.prototype._sendReliable = function (payload) {
    // Game messages waiting in the outbox go first, so everything keeps its order.
    this._flushOutbox(true);
    if (this._canSend() && !this._queue.length) {
      this._put(payload, payload);
      this._spendPace(1);
      this._sentAtMs = Date.now();
      return;
    }
    this._queue.push(payload);
    // Sends going again after a drop wait at the front, beside the 60.
    if (this._queue.length <= MAXIMUM_QUEUED_SEND_COUNT + this._resendCount) return;
    this._queue.splice(this._resendCount, 1);
    if (this._isQueueFullSaid) return;
    this._isQueueFullSaid = true;
    this._emit("error", { code: "send_queue_full", message: "Up to " + MAXIMUM_QUEUED_SEND_COUNT + " sends wait while reconnecting; older ones were dropped.", helpUrl: errorHelpUrl("send_queue_full") });
  };
  /** Reliable sends that waited for the connection, in order and at the room's pace (nowCount at once, FLUSH_NOW_COUNT unless given); then the latest-only ones. */
  Room.prototype._sendQueued = function (nowCount) {
    if (!this._queue.length || !this._canSend() || this._flushTimer !== null) return;
    var room = this;
    var ws = this._ws;
    function send(sendCount) {
      var sent = room._queue.splice(0, sendCount);
      room._resendCount = Math.max(0, room._resendCount - sent.length);
      sent.forEach(function (payload) { room._put(payload, payload); });
      room._spendPace(sent.length);
      room._sentAtMs = Date.now();
    }
    send(nowCount === undefined ? FLUSH_NOW_COUNT : nowCount);
    if (!this._queue.length) return;
    this._flushTimer = setInterval(function () {
      var isGoing = !room._done && room._ws === ws && room._canSend();
      if (isGoing) send(FLUSH_STEP_COUNT);
      if (isGoing && room._queue.length) return;
      clearInterval(room._flushTimer);
      room._flushTimer = null;
      // Done, or the connection changed under it: a new one already welcomed starts again, else its welcome will.
      if (room._queue.length) room._sendQueued();
      else room._sendWaiting();
    }, FLUSH_INTERVAL_MS);
  };

  /** A send's latestKey when its delivery is "latest_only", or null for a reliable one. Mistakes throw, naming what to give. */
  function readDelivery(sendOptions, call) {
    var refused = unknownOption(sendOptions, SEND_OPTIONS, call);
    if (refused) throw refused;
    var given = sendOptions || {};
    if (given.delivery !== undefined && DELIVERIES.indexOf(given.delivery) === -1) throw codedError("bad_send_option", call + "'s delivery is " + JSON.stringify(given.delivery) + '. Give "reliable" (the default) or "latest_only".');
    if (given.latestKey !== undefined && (typeof given.latestKey !== "string" || given.latestKey.length > MAXIMUM_LATEST_KEY_CHARACTER_COUNT)) throw codedError("bad_send_option", call + "'s latestKey must be text up to " + MAXIMUM_LATEST_KEY_CHARACTER_COUNT + ' characters, like "position".');
    if (given.delivery !== "latest_only") return null;
    if (given.latestKey === undefined) throw codedError("bad_send_option", 'latest_only needs a latestKey: the slot this update replaces, like "position".');
    return given.latestKey;
  }

  /** Whether the second WebSocket lane is open and ready for latest-only updates. */
  Room.prototype._hasOpenLane = function () {
    return Boolean(this._laneReady && this._laneWs && this._laneWs.readyState === 1);
  };
  /** Closes any open second lane and cancels its reconnect timer. */
  Room.prototype._closeLane = function () {
    this._laneGeneration++;
    if (this._laneTimer !== null) {
      clearTimeout(this._laneTimer);
      this._laneTimer = null;
    }
    this._laneReady = false;
    var lane = this._laneWs;
    this._laneWs = null;
    if (!lane) return;
    lane.onopen = lane.onmessage = lane.onclose = lane.onerror = null;
    try { lane.close(1000, "Closed"); } catch (error) { /* already closed */ }
  };
  /** Opens a second WebSocket to the same room for latest-only updates, so a single lost TCP packet never stalls play. */
  Room.prototype._openLane = function (token, origin) {
    this._closeLane();
    this._laneToken = token;
    this._laneOrigin = origin && /^wss?:\/\/[^/?#]+$/.test(origin) ? origin : null;
    var generation = ++this._laneGeneration;
    if (this._done || this.isSpectator || this.transport === "webtransport" || !token || !this.me) return;
    var room = this;
    var base = this._address();
    if (this._laneOrigin) base = base.replace(/^wss?:\/\/[^/?#]+/, this._laneOrigin);
    var laneUrl = base + (base.indexOf("?") === -1 ? "?lane=2" : "&lane=2");
    var laneWs;
    try {
      laneWs = new WebSocket(laneUrl);
      laneWs.binaryType = "arraybuffer";
    } catch (error) {
      return;
    }
    this._laneWs = laneWs;
    laneWs.onopen = function () {
      if (room._laneWs !== laneWs || room._done) return;
      try { laneWs.send(JSON.stringify({ type: "lane", playerId: room.me.id, token: token })); } catch (error) { /* closed */ }
    };
    laneWs.onmessage = function (event) {
      if (room._laneWs !== laneWs || room._done) return;
      if (typeof event.data !== "string") {
        var view = new Uint8Array(event.data);
        if (view.length < 9 || view[0] !== 0xff || view[1] !== 0x5a || view[2] !== 0x4c || view[3] !== 0x02 || view[4] !== 1) return;
        var seq = ((view[5] << 24) | (view[6] << 16) | (view[7] << 8) | view[8]) >>> 0;
        var nowLaneBytesMs = Date.now();
        room._laneHeardAtMs = nowLaneBytesMs;
        if (seq <= room._lastLaneBytesSeq) return;
        room._lastLaneBytesSeq = seq;
        room._quality.heard(nowLaneBytesMs - (room._worldHeardAtMs || nowLaneBytesMs));
        room._worldHeardAtMs = nowLaneBytesMs;
        room._bytes(event.data.slice(9));
        return;
      }
      var msg;
      try { msg = JSON.parse(event.data); } catch (error) { return; }
      if (msg.type === "lane_open") {
        room._laneReady = true;
        room._laneHeardAtMs = Date.now();
        return;
      }
      if (msg.type === "message" && typeof msg.l === "number") {
        var nowLaneMsgMs = Date.now();
        room._laneHeardAtMs = nowLaneMsgMs;
        if (msg.l <= room._lastLaneMessageSeq) return;
        room._lastLaneMessageSeq = msg.l;
        room._quality.heard(nowLaneMsgMs - (room._worldHeardAtMs || nowLaneMsgMs));
        room._worldHeardAtMs = nowLaneMsgMs;
        room._emit("message", msg.data, typeof msg.fromPlayerId === "string" ? msg.fromPlayerId : null);
      }
    };
    laneWs.onclose = laneWs.onerror = function () {
      if (room._laneWs !== laneWs) return;
      room._laneWs = null;
      room._laneReady = false;
      if (room._done || room.connectionStatus !== "open" || room._laneGeneration !== generation || room._laneTimer !== null) return;
      var savedOrigin = room._laneOrigin;
      room._laneTimer = setTimeout(function () {
        room._laneTimer = null;
        if (!room._done && room.connectionStatus === "open" && room._laneGeneration === generation) room._openLane(token, savedOrigin);
      }, 2000);
    };
  };

  /** A latest-only send: now, after anything still waiting, or into its slot while the socket is backed up. */
  Room.prototype._sendLatest = function (slotKey, payload) {
    this._flushOutbox(true);
    // On the fast lane, a datagram: a late one is lost rather than waited for, so it skips the slots.
    if (this._canSend() && !this._queue.length && this._ws.sendDatagram && this._ws.sendDatagram(payload)) {
      this._spendPace(1);
      this._sentAtMs = Date.now();
      return;
    }
    if (this._canSend() && !this._queue.length && this._hasOpenLane()) {
      var taggedPayload = this._tagLatestForLane(slotKey, payload);
      if (taggedPayload !== null) {
        this._laneFlip = !this._laneFlip;
        var useLane = this._laneFlip ? this._laneWs.bufferedAmount < BACKED_UP_SIZE_BYTES : this._ws.bufferedAmount >= BACKED_UP_SIZE_BYTES && this._laneWs.bufferedAmount < BACKED_UP_SIZE_BYTES;
        if (useLane) {
          this._sendWaiting();
          this._laneWs.send(taggedPayload);
          this._spendPace(1);
          this._sentAtMs = Date.now();
          return;
        }
        if (!(this._ws.bufferedAmount >= BACKED_UP_SIZE_BYTES)) {
          this._sendWaiting();
          this._put(taggedPayload, null);
          this._spendPace(1);
          this._sentAtMs = Date.now();
          return;
        }
      }
    }
    if (this._canSend() && !this._queue.length && !(this._ws.bufferedAmount >= BACKED_UP_SIZE_BYTES)) {
      this._sendWaiting();
      this._put(this._escapePlainBytes(payload), null);
      this._spendPace(1);
      this._sentAtMs = Date.now();
      return;
    }
    this._slotLatest(slotKey, this._escapePlainBytes(payload));
  };
  /** Tags a client-to-server latest-only send with a per-slot monotonic sequence so a late TCP retransmit on one lane never overwrites a newer send on the other. */
  Room.prototype._tagLatestForLane = function (slotKey, payload) {
    var slotId = this._laneSlotIds.get(slotKey);
    if (slotId === undefined) {
      if (this._laneSlotIds.size >= 256) return null;
      slotId = this._laneSlotIds.size;
      this._laneSlotIds.set(slotKey, slotId);
    }
    var seq = (this._laneSendSeqs.get(slotId) || 0) + 1;
    if (typeof payload === "string") {
      if (!payload.endsWith("}") || utf8SizeOf(payload) + 32 > MAXIMUM_SEND_SIZE_BYTES) return null;
      this._laneSendSeqs.set(slotId, seq);
      return payload.slice(0, -1) + ',"lk":' + slotId + ',"ls":' + seq + "}";
    }
    if (payload instanceof ArrayBuffer) {
      if (payload.byteLength + 10 > MAXIMUM_SEND_SIZE_BYTES) return null;
      this._laneSendSeqs.set(slotId, seq);
      var out = new Uint8Array(10 + payload.byteLength);
      out[0] = 0xff;
      out[1] = 0x5a;
      out[2] = 0x4c;
      out[3] = 0x02;
      out[4] = 1;
      out[5] = slotId & 255;
      out[6] = (seq >>> 24) & 255;
      out[7] = (seq >>> 16) & 255;
      out[8] = (seq >>> 8) & 255;
      out[9] = seq & 255;
      out.set(new Uint8Array(payload), 10);
      return out.buffer;
    }
    return null;
  };
  /** A latest-only send into its slot, to go once the socket drains: the slot keeps only the newest. */
  Room.prototype._slotLatest = function (slotKey, payload) {
    this._slots.delete(slotKey);
    this._slots.set(slotKey, payload);
    if (this._slots.size > MAXIMUM_LATEST_ONLY_SLOT_COUNT) {
      var evictedKey = this._slots.keys().next().value;
      this._slots.delete(evictedKey);
      // It never went: the next send with its latestKey goes, the same or not.
      this._lastLatest.delete(evictedKey);
    }
    if (this._slotTimer === null) {
      var room = this;
      this._slotTimer = setInterval(function () {
        if (room._done) room._slots.clear();
        else if (room._canSend() && !room._queue.length && !(room._ws.bufferedAmount >= BACKED_UP_SIZE_BYTES)) room._sendWaiting();
        if (!room._slots.size) { clearInterval(room._slotTimer); room._slotTimer = null; }
      }, LATEST_CHECK_MS);
    }
  };
  /** Latest-only sends that waited, least recently replaced first. */
  Room.prototype._sendWaiting = function () {
    if (!this._slots.size || !this._canSend() || this._queue.length) return;
    var room = this;
    this._slots.forEach(function (payload) { room._put(payload, null); });
    this._spendPace(this._slots.size);
    this._slots.clear();
    this._sentAtMs = Date.now();
  };

  /** A state update from the game server (stateSyncEnabled): a full copy of this player's view, or what changed. */
  Room.prototype._takeState = function (message) {
    var changes = null;
    if (Object.prototype.hasOwnProperty.call(message, "full")) this.state = message.full;
    else if (Array.isArray(message.changes) && this._views.length) {
      try { this.state = applyStateChanges(this.state, message.changes); } catch (error) { return; }
      changes = message.changes;
    } else return;
    var serverTimeMs = typeof message.serverTimeMs === "number" ? message.serverTimeMs : this.serverTimeMs();
    this._views.push({ serverTimeMs: serverTimeMs, state: this.state });
    while (this._views.length > 2 && this._views[1].serverTimeMs <= serverTimeMs - KEPT_VIEWS_DURATION_MS) this._views.shift();
    this._emit("state", this.state, changes);
  };

  /**
   * The state as it was smoothingOptions.delayMs (100 unless given) behind the room's clock, between the two
   * updates around then: numbers in between (integers too, as fractions), anything else as the older one had
   * it, and what's in only one of them as it is. A copy, so the game can keep it; null until the first update.
   */
  Room.prototype.smoothedState = function (smoothingOptions) {
    var refused = unknownOption(smoothingOptions, SMOOTHING_OPTIONS, "room.smoothedState");
    if (refused) throw refused;
    var delayMs = smoothingOptions && smoothingOptions.delayMs !== undefined ? smoothingOptions.delayMs : DEFAULT_SMOOTHING_DELAY_MS;
    if (typeof delayMs !== "number" || !(delayMs >= 0 && delayMs <= KEPT_VIEWS_DURATION_MS)) throw codedError("bad_delay", "room.smoothedState's delayMs runs from 0 to " + KEPT_VIEWS_DURATION_MS + " milliseconds, like { delayMs: 100 }.");
    var views = this._views;
    if (!views.length) return null;
    var atMs = this.serverTimeMs() - delayMs;
    // The first view newer than then: the one to blend toward.
    var newerIndex = 0;
    while (newerIndex < views.length && views[newerIndex].serverTimeMs <= atMs) newerIndex++;
    if (newerIndex === 0) return blendStates(views[0].state, views[0].state, 0);
    if (newerIndex === views.length) return blendStates(views[newerIndex - 1].state, views[newerIndex - 1].state, 0);
    var older = views[newerIndex - 1];
    var spanMs = views[newerIndex].serverTimeMs - older.serverTimeMs;
    return blendStates(older.state, views[newerIndex].state, spanMs > 0 ? (atMs - older.serverTimeMs) / spanMs : 1);
  };

  /** Two views blended: numbers fraction of the way from older to newer, anything else the older one's, and what's in only one as it is, copied. */
  function blendStates(older, newer, fraction) {
    if (typeof older === "number" && typeof newer === "number") return older + (newer - older) * fraction;
    var isList = Array.isArray(older);
    if (!older || typeof older !== "object" || !newer || typeof newer !== "object" || isList !== Array.isArray(newer)) {
      return older && typeof older === "object" ? blendStates(older, older, 0) : older;
    }
    var blended = isList ? [] : {};
    var keys = isList ? Array.from({ length: Math.max(older.length, newer.length) }, function (unused, i) { return i; }) : Object.keys(older).concat(Object.keys(newer).filter(function (key) { return !Object.prototype.hasOwnProperty.call(older, key); }));
    keys.forEach(function (key) {
      var isInOlder = Object.prototype.hasOwnProperty.call(older, key);
      var isInNewer = Object.prototype.hasOwnProperty.call(newer, key);
      var part = isInOlder && isInNewer ? blendStates(older[key], newer[key], fraction) : isInOlder ? blendStates(older[key], older[key], 0) : blendStates(newer[key], newer[key], 0);
      Object.defineProperty(blended, key, { value: part, writable: true, enumerable: true, configurable: true });
    });
    return blended;
  }

  /**
   * The state with a state update's changes applied, as a new state: what changed is copied along its path
   * and the rest shared, so earlier views stay as they were. The game server's applyStateChanges
   * (packages/game-server/src/state-sync.ts) does the same; test/node/state-sync.test.ts holds them equal.
   */
  function applyStateChanges(state, changes) {
    var copied = new Set();
    function copyOf(given) {
      if (copied.has(given)) return given;
      var copy = Array.isArray(given) ? given.slice() : {};
      if (!Array.isArray(given)) Object.keys(given).forEach(function (key) { Object.defineProperty(copy, key, { value: given[key], writable: true, enumerable: true, configurable: true }); });
      copied.add(copy);
      return copy;
    }
    var root = state;
    changes.forEach(function (change) {
      var path = change[0];
      if (!path.length) { root = change.length > 1 ? change[1] : null; return; }
      root = copyOf(root);
      var parent = root;
      for (var i = 0; i < path.length - 1; i++) {
        var child = copyOf(parent[path[i]]);
        parent[path[i]] = child;
        parent = child;
      }
      var key = path[path.length - 1];
      // A key named __proto__ is plain data, as JSON.parse makes it, never the object's prototype.
      if (change.length > 1) Object.defineProperty(parent, key, { value: change[1], writable: true, enumerable: true, configurable: true });
      else delete parent[key];
    });
    return root;
  }

  /** A binary frame from the room: one byte, the sender's player ID length, the ID (none for the game server), then the bytes. */
  Room.prototype._bytes = function (received) {
    var frame = new Uint8Array(received);
    if (!frame.length) return;
    var fromSizeBytes = frame[0];
    var fromPlayerId = fromSizeBytes ? new TextDecoder().decode(frame.subarray(1, 1 + fromSizeBytes)) : null;
    this._emit("bytes", frame.slice(1 + fromSizeBytes), fromPlayerId);
  };

  /**
   * Show or hide the room in room lists, and open or close it to new players. Works from the room's
   * host (its first player) when the game uses the relay; with a game server, the server decides.
   * The "settings" event says when it changed.
   */
  Room.prototype.setListed = function (isListed) {
    this._say({ type: "room", room: { isListed: Boolean(isListed) } });
  };
  Room.prototype.setOpen = function (isOpen) {
    this._say({ type: "room", room: { isOpen: Boolean(isOpen) } });
  };
  /**
   * Turn Zaisma's Join on or off for this room ("Private room" when off). Works from the room's host
   * when the game uses the relay; with a game server, the server decides. Not a lock: codes and links still work.
   */
  Room.prototype.setFriendJoinsEnabled = function (isEnabled) {
    this._say({ type: "room", room: { friendJoinsEnabled: Boolean(isEnabled) } });
  };
  /** In a room on the game's own servers: Zaisma hears which, with its Join switch, for friends' Join. */
  Room.prototype._sayOwnRoom = function () {
    if (this.isSpectator || !this._serverUrl || !config.rooms || !OWN_SERVER_URL.test(this._serverUrl)) return;
    setOwnRoom({ serverUrl: this._serverUrl, roomCode: this.roomCode, friendJoinsEnabled: this.friendJoinsEnabled }).catch(function () { /* not one of the game's own servers, or a guest */ });
  };
  /**
   * The host removes a player, when the game server gives the host controls (the relay does).
   * keepOut: true keeps them out for the rest of the match. They're told the host removed them.
   */
  Room.prototype.kick = function (playerId, kickOptions) {
    var refused = unknownOption(kickOptions, KICK_OPTIONS, "room.kick");
    if (refused) throw refused;
    this._say({ type: "kick", playerId: playerId, keepOut: Boolean(kickOptions && kickOptions.keepOut) });
  };
  /** Name and label the room: { name, labels }. Leave a field out to keep it; null clears it. */
  Room.prototype.setInfo = function (nameAndLabels) {
    var refused = unknownOption(nameAndLabels, ROOM_INFO_FIELDS, "room.setInfo");
    if (refused) throw refused;
    nameAndLabels = nameAndLabels || {};
    this._say({ type: "room", room: { name: nameAndLabels.name, labels: nameAndLabels.labels } });
  };
  /**
   * The game server sent this player to another room, or the player picked one on Zaisma's page (isAskedByPlayer):
   * { roomCode, isAskedByPlayer, follow(), join(joinOptions) }. follow() moves this room object there. join takes
   * joinRoom's options and joins it as a new room object instead, on the same server as this one (leave this one first).
   */
  Room.prototype._move = function (message, isAskedByPlayer) {
    var serverUrl = this._serverUrl;
    var transport = this._fastLaneUrl ? "webtransport" : undefined;
    var room = this;
    return {
      roomCode: message.roomCode,
      isAskedByPlayer: isAskedByPlayer === true,
      follow: function () { room._follow(message.roomCode, isAskedByPlayer); },
      join: function (joinOptions) {
        var refused = unknownOption(joinOptions, MOVE_JOIN_OPTIONS, "move.join");
        if (refused) return Promise.reject(refused);
        return connect(message.roomCode, Object.assign({}, joinOptions || {}, { serverUrl: serverUrl, transport: transport }, isAskedByPlayer === true ? { joinSource: "room_link", isStrictJoin: true, isPageJoin: true } : {}));
      },
    };
  };
  /** Move this room object to another room of the game: the old connection closes, the new one opens. */
  Room.prototype._follow = function (roomCode, isAskedByPlayer) {
    if (this._done || !ROOM_CODE.test(roomCode) || roomCode === this.roomCode) return;
    var old = this._ws;
    if (old) {
      old.onclose = null;
      old.onmessage = null;
      try { old.close(1000, "Moved"); } catch (error) { /* fine */ }
    }
    this._ws = null;
    left(this);
    // The new room takes the player as they come in: away was the old room's (awayMode "lobby" moves an idle player).
    this._gone = this._coming = this._away = this._idleSent = false;
    this.awayReason = null;
    var fromRoomCode = this.roomCode;
    this.roomCode = roomCode;
    this._url = this._url.replace(/[A-Z0-9]{6}$/, roomCode);
    if (this._fastLaneUrl) this._fastLaneUrl = this._fastLaneUrl.replace(/[A-Z0-9]{6}$/, roomCode);
    this.inviteUrl = inviteUrlFor(roomCode, this._serverUrl);
    // A room the game server moves players to is listed only if the game server lists it.
    this._made = { isListed: false };
    this._joinData = null;
    this._tries = 0;
    // A move the game server made goes to a room it reserved; one the player asked for on Zaisma's page (a friend's Join, an invite, a typed
    // code) is a join like any link's: into that room, or told why not.
    this._joinSource = isAskedByPlayer === true ? "room_link" : "room_move";
    this._isStrictJoin = this._isPageJoin = isAskedByPlayer === true;
    this._isJoinRefusalSaid = false;
    this._joinStartedAtMs = Date.now();
    this._helloCount = 0;
    this._droppedAtMs = 0;
    this._dropCause = null;
    this._moved = true;
    // Another room's state comes with its first update.
    this.state = null;
    this._views = [];
    this._slots.clear();
    this._queue = [];
    this._outbox = [];
    this._clearOutboxTimer();
    // Another room, another stay.
    this._resumeNumber = null;
    this._sentFrames = [];
    this._sentFramesSizeBytes = this._resendCount = this._receivedFrameCount = this._sentFrameCount = 0;
    this._beatIntervalMs = null;
    this._sayRoomToPage();
    this._setConnectionStatus("connecting");
    this._emit("moved", { roomCode: roomCode, fromRoomCode: fromRoomCode, isAskedByPlayer: isAskedByPlayer === true });
    this._connect();
  };
  Room.prototype._settle = function (settings) {
    this.isListed = settings.isListed === true;
    this.isOpen = settings.isOpen !== false;
    this.friendJoinsEnabled = settings.friendJoinsEnabled !== false;
    this.name = typeof settings.name === "string" ? settings.name : null;
    this.labels = settings.labels && typeof settings.labels === "object" ? settings.labels : {};
  };
  /** Tell the Zaisma page the room this tab is in, so its Invite button and address bar point there. */
  Room.prototype._sayRoomToPage = function (isJoined) {
    if (!config.site || window.parent === window) return;
    var message = { type: "zaisma:room", code: this.roomCode };
    if (isJoined) message.joined = true;
    if (this._serverUrl) message.serverUrl = this._serverUrl;
    window.parent.postMessage(message, config.site);
  };

  /*
   * Mute lasts for this room. A block is a wall both ways (zaisma.d.ts: room.block): between two
   * accounts it lasts until it's undone on zaisma.com/friends, and rooms find it themselves as players
   * join; any other block (a guest's, or of a guest) lasts for the session, in every game played in this
   * tab on Zaisma. Either way the room hears of it at once, and tells both players' games ("blocks"),
   * so each hides the other's emotes and phrases. Games never get anyone's list of blocks.
   */
  var blockKey = "zaisma:blocked:" + config.game;
  /** Session blocks this tab made in this game. */
  function blockedSet() {
    try { return new Set(JSON.parse(sessionStorage.getItem(blockKey) || "[]")); } catch (error) { return new Set(); }
  }
  function rememberBlock(playerId, isBlocked) {
    var blocked = blockedSet();
    if (isBlocked) blocked.add(playerId);
    else blocked.delete(playerId);
    try { sessionStorage.setItem(blockKey, JSON.stringify(Array.from(blocked))); } catch (error) { /* fine */ }
  }
  /** Blocks between accounts this tab made, which last: the room hears of them until its next pass and join find them. */
  var lastingBlocked = new Set();
  function hasBlocked(playerId) {
    return lastingBlocked.has(playerId) || blockedSet().has(playerId);
  }
  Room.prototype._mutedChanged = function () {
    var room = this;
    var hidden = new Set(Array.from(this._muted || []).concat(Array.from(blockedSet()), Array.from(lastingBlocked), Array.from(this._blocks || [])));
    var mutedPlayerIds = Array.from(hidden).filter(function (playerId) { return !room.me || playerId !== room.me.id; });
    this.voice._mutedChanged(mutedPlayerIds);
    mutedPlayerIds.forEach(function (playerId) { room._setTypingOf(playerId, false); });
    this._emit("muted", mutedPlayerIds);
    this._tellPage();
  };
  /**
   * Tell the Zaisma page who's in the room, for the Players plate in its bar: the players, and which of
   * them this player muted or blocked. Blocks someone else made of them never leave the SDK.
   */
  Room.prototype._tellPage = function () {
    if (!onZaismaPage() || this._done || !this.roomCode) return;
    var ids = this.players.map(function (each) { return each.id; });
    var muted = this._muted || new Set();
    var session = blockedSet();
    window.parent.postMessage(this._spectating({
      type: "zaisma:players",
      code: this.roomCode,
      // Whether the room takes new players by its code, so the page shows the code or says it's closed.
      isOpen: this.isOpen !== false,
      myPlayerId: this.me ? this.me.id : null,
      players: this.players.map(function (each) { return { id: each.id, name: each.name, kind: each.kind }; }),
      mutedPlayerIds: ids.filter(function (playerId) { return muted.has(playerId); }),
      blockedPlayerIds: ids.filter(function (playerId) { return session.has(playerId); }),
      lastingBlockedPlayerIds: ids.filter(function (playerId) { return lastingBlocked.has(playerId); }),
    }), config.site);
  };
  /**
   * A message to the Zaisma page with how many watch, and whether this player is one of them, when anyone
   * is: the Players plate says so under the players, and a reload brings a spectator back to watching.
   */
  Room.prototype._spectating = function (message) {
    if (this.spectatorCount > 0) message.spectatorCount = this.spectatorCount;
    if (this.isSpectator) message.isSpectator = true;
    return message;
  };
  Room.prototype.isMuted = function (playerId) {
    return Boolean((this._muted && this._muted.has(playerId)) || hasBlocked(playerId) || (this._blocks && this._blocks.has(playerId)));
  };
  Room.prototype.mute = function (playerId) {
    (this._muted = this._muted || new Set()).add(playerId);
    this._mutedChanged();
  };
  Room.prototype.unmute = function (playerId) {
    if (this._muted) this._muted.delete(playerId);
    this._mutedChanged();
  };
  /** Lift this session's block of a player. A block between accounts is undone on zaisma.com/friends, never from a game. */
  Room.prototype.unblock = function (playerId) {
    if (blockedSet().has(playerId)) {
      rememberBlock(playerId, false);
      if (onZaismaPage()) window.parent.postMessage({ type: "zaisma:unblock", playerId: playerId }, config.site);
      joined.forEach(function (room) {
        if (room._said) delete room._said[playerId];
        if (room.players.some(function (each) { return each.id === playerId; })) room._say({ type: "unblock", playerId: playerId });
        room._mutedChanged();
      });
    }
    this._mutedChanged();
  };
  /** Block a player: true once they're blocked, false if the player changed their mind (zaisma.d.ts: room.block). */
  Room.prototype.block = function (playerId) {
    var room = this;
    var other = this.players.filter(function (each) { return each.id === playerId; })[0];
    if (!other || (this.me && playerId === this.me.id)) return Promise.reject(codedError("bad_player_id", "room.block takes the ID of another player in this room, from room.players."));
    return askToBlock(this, other).then(function (answer) {
      if (!answer) return false;
      if (answer.isLasting) {
        lastingBlocked.add(playerId);
        // The next pass carries the block, for the game's own servers.
        try { sessionStorage.removeItem(passKey); } catch (error) { /* fine */ }
      } else rememberBlock(playerId, true);
      joined.forEach(function (each) { each._sayBlocks(); each._mutedChanged(); });
      return true;
    });
  };
  /** Tell the room of this tab's blocks of players in it, each once a connection; on Zaisma, ask the page which others this session blocked. */
  Room.prototype._sayBlocks = function () {
    var room = this;
    var me = this.me ? this.me.id : null;
    room._said = room._said || {};
    room._asked = room._asked || {};
    var unasked = [];
    this.players.forEach(function (each) {
      if (each.id === me) return;
      // Spectators send nothing, blocks included: nothing of theirs reaches a player.
      if (hasBlocked(each.id) && !room._said[each.id] && !room.isSpectator) {
        room._said[each.id] = true;
        room._say({ type: "block", playerId: each.id });
      }
      if (!room._asked[each.id]) {
        room._asked[each.id] = true;
        unasked.push(each.id);
      }
    });
    if (unasked.length && onZaismaPage()) window.parent.postMessage({ type: "zaisma:blocks-among", playerIds: unasked }, config.site);
  };

  function onZaismaPage() {
    return Boolean(config.site && window.parent !== window);
  }

  // The Zaisma page answers which of the players asked about this tab blocked earlier in the session, in other games too.
  window.addEventListener("message", function (event) {
    if (!config.site || event.origin !== config.site || event.source !== window.parent || !event.data || event.data.type !== "zaisma:blocks-among" || !Array.isArray(event.data.playerIds)) return;
    event.data.playerIds.forEach(function (playerId) { if (typeof playerId === "string") rememberBlock(playerId, true); });
    joined.forEach(function (room) { room._sayBlocks(); room._mutedChanged(); });
  });

  // The Players plate in the Zaisma page's bar mutes, unmutes and blocks through the game's own rooms.
  window.addEventListener("message", function (event) {
    var asked = event.data;
    if (!config.site || event.origin !== config.site || event.source !== window.parent || !asked || asked.type !== "zaisma:player-action" || typeof asked.playerId !== "string") return;
    var roomsWithPlayer = joined.filter(function (room) { return !room._done && room.players.some(function (each) { return each.id === asked.playerId; }); });
    if (asked.action === "mute") roomsWithPlayer.forEach(function (room) { room.mute(asked.playerId); });
    // The plate's Unmute lifts a mute and a session block alike.
    else if (asked.action === "unmute") roomsWithPlayer.forEach(function (room) { room.unmute(asked.playerId); room.unblock(asked.playerId); });
    else if (asked.action === "block" && roomsWithPlayer.length) roomsWithPlayer[0].block(asked.playerId).catch(function () { /* fine */ });
  });

  var blockAsk = null;
  /**
   * Ask the Zaisma page to block a player: between two accounts it confirms with the player first and
   * keeps the block with the account ({ isLasting: true }); otherwise it keeps it for the session. The
   * answer is null when the player changed their mind. Outside Zaisma, the block lasts for this tab.
   */
  function askToBlock(room, other) {
    if (!onZaismaPage()) return Promise.resolve({ isLasting: false });
    // One question at a time: another block while the page is asking is a no.
    if (blockAsk) return Promise.resolve(null);
    blockAsk = new Promise(function (resolve) {
      var isAsking = false;
      var timer = setTimeout(function () { if (!isAsking) settle({ isLasting: false }); }, 1500);
      function settle(answer) {
        removeEventListener("message", onMessage);
        clearTimeout(timer);
        blockAsk = null;
        resolve(answer);
      }
      function onMessage(event) {
        if (event.origin !== config.site || event.source !== window.parent || !event.data || event.data.type !== "zaisma:block" || event.data.playerId !== other.id) return;
        if (event.data.status === "asking") isAsking = true;
        else if (event.data.status === "blocked") settle({ isLasting: event.data.isLasting === true });
        else if (event.data.status === "cancelled") settle(null);
      }
      addEventListener("message", onMessage);
      window.parent.postMessage({ type: "zaisma:block", code: room.roomCode, playerKind: room.me ? room.me.kind : "guest", player: { id: other.id, name: other.name, kind: other.kind } }, config.site);
    });
    return blockAsk;
  }
  /**
   * Report a player to Zaisma. reason: real_life_threat, personal_details, following_after_block, sexual, wrong_age or under_13 (Zaisma looks), or harassment, cheating or other (passed to the game's developer).
   * On a Zaisma page it opens Zaisma's report sheet beside the game, filled in, and the player sends it there: only a report the
   * player sends from Zaisma counts toward muting someone. Anywhere else the last chat lines they sent you, or you sent them,
   * go with it (up to 20); nothing else about you is sent.
   */
  Room.prototype.report = function (playerId, reason, details) {
    var reported = this.players.filter(function (each) { return each.id === playerId; })[0];
    var room = this;
    var sendDirectly = function () { return room._sendReport(playerId, reason, details); };
    if (onZaismaPage() && this.roomCode) return askPageToReport(this.roomCode, { id: playerId, name: reported ? reported.name : "" }, reason, details || "", sendDirectly);
    return sendDirectly();
  };
  /** A report straight to Zaisma's rooms, with the last chat lines: off Zaisma, or when the page has no report sheet. */
  Room.prototype._sendReport = function (playerId, reason, details) {
    var reported = this.players.filter(function (each) { return each.id === playerId; })[0];
    var me = this.me ? this.me.id : null;
    var chatMessages = this._chatLines.filter(function (line) {
      return line.fromPlayerId === playerId || (line.fromPlayerId === me && (!line.toPlayerIds || line.toPlayerIds.indexOf(playerId) !== -1));
    }).slice(-REPORTED_CHAT_LINE_COUNT).map(function (line) { return { fromPlayerId: line.fromPlayerId, text: line.text, sentAt: line.sentAt }; });
    var report = { gameSlug: config.game, roomCode: this.roomCode, playerId: playerId, playerName: reported ? reported.name : "", reason: reason, details: details || "", chatMessages: chatMessages };
    var clip = this.voice._reportClip();
    if (!clip) return post("/v1/report", report);
    // The last 30 seconds of voice this player heard go with it.
    return blobBase64(clip).then(function (voiceClipBase64) { report.voiceClipBase64 = voiceClipBase64; return post("/v1/report", report); });
  };

  /**
   * Send a chat message (zaisma.d.ts: room.chat): through the room, to the players who may chat with this
   * one, after the game server's onChat and Zaisma's chat filter. Resolves { sentAt } once it went, even to
   * nobody; rejects with a coded error when it didn't.
   */
  Room.prototype.chat = function (text, chatOptions) {
    var toPlayerIds = chatOptions && chatOptions.toPlayerIds;
    if (!this.canChat) return Promise.reject(codedError("chat_not_allowed", "You can't chat here."));
    if (typeof text !== "string" || !text.trim()) return Promise.reject(codedError("chat_empty", "Type a message first."));
    if (text.length > MAXIMUM_CHAT_CHARACTER_COUNT) return Promise.reject(codedError("chat_too_long", "That message is too long to send."));
    if (toPlayerIds !== undefined && !(Array.isArray(toPlayerIds) && toPlayerIds.every(function (id) { return typeof id === "string"; }))) {
      return Promise.reject(codedError("bad_player_id", "chatOptions.toPlayerIds takes a list of player IDs from room.players."));
    }
    if (this._done) return Promise.reject(codedError("connection_closed", "This room is closed."));
    var room = this;
    // The message ends the typing for whoever reads it, so the next key says it again.
    this._isTypingSaid = false;
    var chatNumber = ++this._chatNumber;
    var payload = { type: "chat", chatNumber: chatNumber, text: text };
    if (toPlayerIds) payload.toPlayerIds = toPlayerIds.slice();
    return new Promise(function (resolve, reject) {
      room._chats.set(chatNumber, { text: text, toPlayerIds: payload.toPlayerIds || null, resolve: resolve, reject: reject });
      // Waits in order with the other sends while the connection is back.
      room._sendReliable(JSON.stringify(payload));
    });
  };
  /** A chat line, kept in memory for reports: the last KEPT_CHAT_LINE_COUNT. */
  Room.prototype._keepChatLine = function (line) {
    this._chatLines.push(line);
    if (this._chatLines.length > KEPT_CHAT_LINE_COUNT) this._chatLines.shift();
  };
  /** What the room said about chat: someone's message, or its answer on one of this player's. */
  Room.prototype._chatAnswer = function (message) {
    if (message.type === "chat") {
      if (typeof message.fromPlayerId !== "string" || typeof message.text !== "string") return;
      // Muted and blocked players' chat never reaches the game.
      if (this.isMuted(message.fromPlayerId)) return;
      var chat = { fromPlayerId: message.fromPlayerId, text: message.text, hasSwearing: message.hasSwearing === true, hasSlur: message.hasSlur === true, sentAt: typeof message.sentAt === "string" ? message.sentAt : new Date().toISOString() };
      this._keepChatLine({ fromPlayerId: chat.fromPlayerId, text: chat.text, sentAt: chat.sentAt, toPlayerIds: null });
      this._setTypingOf(chat.fromPlayerId, false);
      this._emit("chat", chat);
      return;
    }
    var waiting = this._chats.get(message.chatNumber);
    if (!waiting) return;
    this._chats.delete(message.chatNumber);
    if (message.type === "chat_sent") {
      this._keepChatLine({ fromPlayerId: this.me ? this.me.id : null, text: waiting.text, sentAt: message.sentAt, toPlayerIds: waiting.toPlayerIds });
      waiting.resolve({ sentAt: message.sentAt });
    } else if (message.type === "chat_stopped") {
      var stopped = codedError("chat_stopped", typeof message.message === "string" && message.message ? message.message : "Your message wasn't sent.");
      stopped.reason = typeof message.reason === "string" ? message.reason : null;
      waiting.reject(stopped);
    } else {
      waiting.reject(codedError(message.code, message.message));
    }
  };
  /**
   * Say whether this player is typing a chat message (zaisma.d.ts: room.setTyping): the room tells the players their
   * chat could reach, with no text. Call it on every key; it's sent once, then again every few seconds while it stays true.
   */
  Room.prototype.setTyping = function (isTyping, typingOptions) {
    var refused = unknownOption(typingOptions, ["toPlayerIds"], "room.setTyping");
    if (refused) throw refused;
    var toPlayerIds = typingOptions && typingOptions.toPlayerIds;
    if (typeof isTyping !== "boolean") throw codedError("bad_typing", "room.setTyping takes true or false.");
    if (toPlayerIds !== undefined && !(Array.isArray(toPlayerIds) && toPlayerIds.every(function (id) { return typeof id === "string"; }))) throw codedError("bad_player_id", "typingOptions.toPlayerIds takes a list of player IDs from room.players.");
    // A player who can't chat types nothing anyone would read.
    if (!this.canChat || this._done) return;
    var nowMs = Date.now();
    if (isTyping ? this._isTypingSaid && nowMs - this._typingSaidAtMs < TYPING_SEND_INTERVAL_MS : !this._isTypingSaid) return;
    this._isTypingSaid = isTyping;
    this._typingSaidAtMs = nowMs;
    var payload = { type: "typing", isTyping: isTyping };
    if (toPlayerIds) payload.toPlayerIds = toPlayerIds.slice();
    this._say(payload);
  };
  /** A player started or stopped typing: the "typing" event when it changed, and an end by itself when no more word of it comes. */
  Room.prototype._setTypingOf = function (playerId, isTyping) {
    var room = this;
    var timer = this._typingTimers.get(playerId);
    if (timer) clearTimeout(timer);
    if (isTyping) this._typingTimers.set(playerId, setTimeout(function () { room._setTypingOf(playerId, false); }, TYPING_HOLD_DURATION_MS));
    else this._typingTimers.delete(playerId);
    if ((this.typingPlayerIds.indexOf(playerId) !== -1) === isTyping) return;
    this.typingPlayerIds = Array.from(this._typingTimers.keys());
    this._emit("typing", { playerId: playerId, isTyping: isTyping });
  };
  /** Nobody types in a room this player left. */
  Room.prototype._clearTyping = function () {
    this._typingTimers.forEach(function (timer) { clearTimeout(timer); });
    this._typingTimers.clear();
    this.typingPlayerIds = [];
    this._isTypingSaid = false;
  };
  /** Chat messages still waiting when the room closes don't go. */
  Room.prototype._failChats = function () {
    var waiting = Array.from(this._chats.values());
    this._chats.clear();
    waiting.forEach(function (chat) { chat.reject(codedError("connection_closed", "The room closed before the message went.")); });
  };

  /**
   * Voice in a room (zaisma.d.ts: room.voice; PL39). The game holds the microphone; Zaisma's room decides whose voices
   * reach this player through Cloudflare's media server, by the same rules as chat, and the SDK plays them, each through
   * its own volume and left-right, which the game can replace with its own effects (audioNodeOf). Nothing of voice is
   * kept, except the last 30 seconds this player heard, in memory only, which go with a report they send.
   */
  function RoomVoice(room) {
    this._room = room;
    this.isJoined = false;
    this.speakerPlayerIds = [];
    this.microphoneMutedPlayerIds = [];
    this.audioContext = null;
    this.outputNode = null;
    this._outputElement = null;
    this._pc = null;
    this._microphone = null;
    this._isMicrophoneMuted = false;
    this._wantsJoin = false;
    this._joinWaiter = null;
    this._joinAttemptNumber = 0;
    this._playerIdByMid = new Map();
    this._speakers = new Map();
    this._volumePct = new Map();
    this._panPct = new Map();
    this._levelTimer = null;
    this._ownLevel = { isSpeaking: false, levelPct: 0, sentAtMs: 0 };
    this._clip = null;
  }
  Object.defineProperty(RoomVoice.prototype, "isMicrophoneMuted", { get: function () { return this._isMicrophoneMuted; } });
  Object.defineProperty(RoomVoice.prototype, "hasMicrophone", { get: function () { return this.isJoined && this._microphone !== null; } });
  Object.defineProperty(RoomVoice.prototype, "canTalk", { get: function () { return this._channel ? this._channelCanTalk === true : this._room.canTalk === true; } });
  /** Joined without a microphone: a guest, a player who can't talk, one who chose to listen, or one who said no to the microphone. */
  Object.defineProperty(RoomVoice.prototype, "isListeningOnly", { get: function () { return this.isJoined && !this._microphone; } });

  /**
   * Zaisma's page hears whose voices the game's voice plays now, across its rooms: party voice (Zaisma's own, over the game) then
   * doesn't play a friend a second time. Only player IDs, and only to Zaisma's page.
   */
  var toldGameVoices = "";
  function tellPageGameVoices() {
    if (!config.site || window.parent === window) return;
    var playerIds = [];
    joined.forEach(function (room) { room.voice.speakerPlayerIds.forEach(function (playerId) { if (playerIds.indexOf(playerId) === -1) playerIds.push(playerId); }); });
    playerIds = playerIds.sort().slice(0, 16);
    if (playerIds.join(",") === toldGameVoices) return;
    toldGameVoices = playerIds.join(",");
    window.parent.postMessage({ type: "zaisma:game-voice-heard", playerIds: playerIds }, config.site);
  }

  /** The channel a voice ticket names (its server signed it; Zaisma checks it), or null. */
  function voiceTicketChannel(ticket) {
    try {
      var claims = JSON.parse(atob(String(ticket).split(".")[0].replace(/-/g, "+").replace(/_/g, "/")));
      return typeof claims.channel_name === "string" && /^[a-z0-9_:-]{1,40}$/.test(claims.channel_name) ? claims.channel_name : null;
    } catch (error) {
      return null;
    }
  }
  /** A voice channel on Zaisma for a room on the game's own server: the player's pass and the ticket go first. */
  RoomVoice.prototype._openChannel = function () {
    var voice = this;
    var room = this._room;
    if (!config.rooms) return Promise.reject(codedError("voice_unavailable", "Voice goes through Zaisma, so it works only in games played on Zaisma."));
    return getPass().then(function (given) {
      return new Promise(function (resolve, reject) {
        var socket = new WebSocket(config.rooms.replace(/^http/, "ws") + "/v1/voice/" + config.game + "/" + voiceTicketChannel(voice._ticket));
        voice._channel = socket;
        var isWelcomed = false;
        socket.onopen = function () { socket.send(JSON.stringify({ type: "hello", pass: given.pass, ticket: voice._ticket })); };
        socket.onmessage = function (event) {
          var message;
          try { message = JSON.parse(event.data); } catch (error) { return; }
          if (message.type === "welcome") {
            isWelcomed = true;
            voice._channelCanTalk = message.canTalk === true;
            // A pass lasts an hour: a fresh one goes on the channel well before, so a long match keeps its voice.
            voice._passTimer = setInterval(function () {
              getPass().then(function (fresh) { if (voice._channel === socket) socket.send(JSON.stringify({ type: "voice", action: "pass", pass: fresh.pass })); }, function () {});
            }, VOICE_PASS_REFRESH_INTERVAL_MS);
            return resolve();
          }
          if (message.type === "voice") {
            if (!isWelcomed && message.action === "error") return reject(codedError(message.code, VOICE_ERROR_TEXT[message.code] || "Voice isn't available right now."));
            voice._answer(message);
          }
        };
        socket.onclose = function () {
          if (voice._channel !== socket) return;
          voice._channel = null;
          if (!isWelcomed) return reject(codedError("voice_unavailable", VOICE_ERROR_TEXT.voice_unavailable));
          // Lost: start again on a new connection, with the ticket kept (the server sends a fresh one when it's old).
          if (voice._wantsJoin && !room._done) voice._rejoin();
        };
      });
    });
  };
  /** New rules from the game's own server (a team switch, a range): a new ticket on the open channel. */
  RoomVoice.prototype.updateTicket = function (ticket) {
    if (typeof ticket !== "string" || voiceTicketChannel(ticket) !== voiceTicketChannel(this._ticket)) throw codedError("voice_ticket_refused", "room.voice.updateTicket takes a ticket for the channel this player joined.");
    this._ticket = ticket;
    // With a fresh pass, so what the player's account says now applies too.
    var voice = this;
    getPass().then(function (given) { voice._sendVoice({ action: "ticket", ticket: ticket, pass: given.pass }); }, function () { voice._sendVoice({ action: "ticket", ticket: ticket }); });
  };

  RoomVoice.prototype.join = function (voiceOptions) {
    var refused = unknownOption(voiceOptions, VOICE_JOIN_OPTIONS, "room.voice.join");
    if (refused) return Promise.reject(refused);
    var voice = this;
    var room = this._room;
    // Guests join too, to listen: they hear players who chose Everyone, and never talk (canTalk is false for them).
    if (room._done || room.isSpectator || !room.me) return Promise.reject(codedError("voice_not_allowed", "Voice is for players in the room, not spectators."));
    if (typeof RTCPeerConnection !== "function" || typeof AudioContext !== "function") return Promise.reject(codedError("voice_unavailable", "This browser can't do voice."));
    var isListeningOnlyAsked = Boolean(voiceOptions && voiceOptions.isListeningOnly);
    if (this._joinWaiter) return this._joinWaiter.promise;
    // Listening and now asked to talk (a tap on a Talk button): a fresh session with the microphone.
    if (this.isJoined && this.isListeningOnly && !isListeningOnlyAsked && this.canTalk && !this._isRejoining) {
      this._isListeningOnlyAsked = false;
      this._isMicrophoneRefused = false;
      return this._restart();
    }
    if (this.isJoined) return Promise.resolve();
    // A room on the game's own server talks through a voice channel on Zaisma, joined with a ticket that server signed.
    var ticket = voiceOptions && voiceOptions.ticket;
    if (room._serverUrl && !ticket) return Promise.reject(codedError("voice_ticket_required", VOICE_ERROR_TEXT.voice_ticket_required));
    if (ticket !== undefined && (typeof ticket !== "string" || !voiceTicketChannel(ticket))) return Promise.reject(codedError("voice_ticket_refused", VOICE_ERROR_TEXT.voice_ticket_refused));
    this._ticket = ticket || null;
    this._isMicrophoneMuted = Boolean(voiceOptions && voiceOptions.isMuted);
    // A rejoin keeps what the player chose; a join the game calls (from a tap) asks for the microphone again.
    if (!this._isRejoining) this._isMicrophoneRefused = false;
    this._isListeningOnlyAsked = isListeningOnlyAsked;
    this._wantsJoin = true;
    // Made and woken here, inside the player's tap: made later, after the microphone's prompt, browsers keep it silent.
    // Voices are marked as such, so Zaisma's own sound (_zaisma/sound.js) plays them at the player's voice volume, apart from the game's.
    if (!this.audioContext) { this.audioContext = new AudioContext(); this.audioContext.__zaismaVoice = true; }
    if (!this.outputNode) {
      // Voices reach the speakers through a media element, not the context's own output: echo cancellation hears what
      // media elements play (on phones, only that), so the microphone doesn't send the voices back. The game's own sound
      // can come this way too (outputNode).
      var output = this.audioContext.createMediaStreamDestination();
      this._outputElement = new Audio();
      this._outputElement.__zaismaVoice = true;
      this._outputElement.srcObject = output.stream;
      this.outputNode = output;
      this._unlockSoundOnTap();
    }
    this._wakeSound();
    var attemptNumber = ++this._joinAttemptNumber;
    var isCurrent = function () { return voice._joinAttemptNumber === attemptNumber && voice._wantsJoin; };
    var waiter = {};
    waiter.promise = new Promise(function (resolve, reject) { waiter.resolve = resolve; waiter.reject = reject; });
    this._joinWaiter = waiter;
    (this._ticket ? this._openChannel() : Promise.resolve())
      .then(function () { return voice.canTalk && !voice._isListeningOnlyAsked && !voice._isMicrophoneRefused ? askMicrophone().catch(function (error) {
        // Only a no from the player or the browser is a refusal; no microphone, or one another app holds, says so.
        if (error && error.name === "NotFoundError") throw codedError("voice_unavailable", "No microphone was found. Plug one in, or join to listen.");
        if (error && error.name === "NotReadableError") throw codedError("voice_unavailable", "The microphone is busy in another app. Close it there and try again.");
        // A no still hears: it joins to listen, and the game hears why it can't talk.
        if (!isCurrent()) return null;
        voice._isMicrophoneRefused = true;
        var refused = codedError("microphone_refused", "The browser didn't let the game use the microphone, so this player only listens. Allow it for this site, then join again to talk.");
        voice._room._emit("error", { code: refused.code, message: refused.message, helpUrl: errorHelpUrl(refused.code) });
        return null;
      }) : null; })
      .then(function (microphone) {
        // Left while the browser asked: the microphone is let go at once, never kept.
        if (!isCurrent()) {
          if (microphone) microphone.getTracks().forEach(function (track) { track.stop(); });
          return;
        }
        return voice._connect(microphone);
      })
      .catch(function (error) { if (isCurrent()) voice._failJoin(error && error.code ? error : codedError("voice_unavailable", "Voice couldn't start. Try again.")); });
    return waiter.promise;
  };

  RoomVoice.prototype._connect = function (microphone) {
    var voice = this;
    this._microphone = microphone;
    var pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }], bundlePolicy: "max-bundle" });
    this._pc = pc;
    pc.ontrack = function () { voice._wire(); };
    // A connection that fails (a network change, a media server hiccup) starts a fresh session, up to 3 times in a row;
    // after that the player hears why, rather than sitting in a silent voice.
    pc.onconnectionstatechange = function () {
      if (voice._pc !== pc) return;
      if (pc.connectionState === "connected") voice._failedConnectionCount = 0;
      if (pc.connectionState !== "failed") return;
      voice._failedConnectionCount = (voice._failedConnectionCount || 0) + 1;
      if (voice._failedConnectionCount > VOICE_MAXIMUM_RECONNECT_COUNT) {
        voice._failedConnectionCount = 0;
        voice._wantsJoin = false;
        // The room drops the dead session, so nobody keeps pulling it.
        voice._sendVoice({ action: "leave" });
        return voice._failJoin(codedError("voice_unavailable", "Voice couldn't connect. Check the connection and join again."));
      }
      voice._rejoin();
    };
    if (!microphone) return voice._sendVoice({ action: "join" });
    var track = microphone.getAudioTracks()[0];
    track.enabled = !this._isMicrophoneMuted;
    var transceiver = pc.addTransceiver(track, { direction: "sendonly" });
    this._watchOwnLevel(microphone);
    return pc.createOffer().then(function (offer) {
      // Opus mono at 24 kbps in 40 ms packets, silent when the player is: about 33 kbps talking and 1 kbps silent, on the wire.
      var sdp = offer.sdp.replace(/a=fmtp:111 ([^\r\n]*)/, "a=fmtp:111 $1;usedtx=1;useinbandfec=1;stereo=0;maxaveragebitrate=" + VOICE_BITRATE_BITS_PER_SEC).replace(/(m=audio[^\r\n]*\r\n)/, "$1a=ptime:" + VOICE_PACKET_DURATION_MS + "\r\n");
      return pc.setLocalDescription({ type: "offer", sdp: sdp }).then(function () { voice._sendVoice({ action: "join", offerSdp: sdp, mid: transceiver.mid }); });
    });
  };

  RoomVoice.prototype._failJoin = function (error) {
    var waiter = this._joinWaiter;
    this._joinWaiter = null;
    this._close();
    if (waiter) waiter.reject(error);
    else this._room._emit("error", { code: error.code, message: error.message, helpUrl: errorHelpUrl(error.code) });
  };

  /** What the room said about voice. */
  RoomVoice.prototype._answer = function (message) {
    var voice = this;
    var pc = this._pc;
    if (message.action === "error") return this._failJoin(codedError(typeof message.code === "string" ? message.code : "voice_unavailable", VOICE_ERROR_TEXT[message.code] || "Voice isn't available right now."));
    if (!pc) return;
    if (message.action === "joined") {
      var done = function () {
        voice.isJoined = true;
        // Joined muted: the others' games show it from the start.
        if (voice._microphone && voice._isMicrophoneMuted) voice._sendVoice({ action: "microphone", isMuted: true });
        var waiter = voice._joinWaiter;
        voice._joinWaiter = null;
        if (waiter) waiter.resolve();
      };
      if (typeof message.answerSdp === "string") pc.setRemoteDescription({ type: "answer", sdp: message.answerSdp }).then(done, function () { voice._failJoin(codedError("voice_unavailable", "Voice couldn't connect.")); });
      else done();
    } else if (message.action === "offer" && typeof message.offerSdp === "string") {
      pc.setRemoteDescription({ type: "offer", sdp: message.offerSdp })
        .then(function () { return pc.createAnswer(); })
        .then(function (answer) { return pc.setLocalDescription(answer).then(function () { voice._sendVoice({ action: "answer", answerSdp: answer.sdp }); }); })
        .catch(function () { voice._rejoin(); });
    } else if (message.action === "tracks" && Array.isArray(message.tracks)) {
      var tracks = message.tracks.filter(function (track) { return track && typeof track.mid === "string" && typeof track.playerId === "string"; });
      this._playerIdByMid = new Map(tracks.map(function (track) { return [track.mid, track.playerId]; }));
      this._microphoneMuted = new Set(tracks.filter(function (track) { return track.isMicrophoneMuted === true; }).map(function (track) { return track.playerId; }));
      this._wire();
      // A long session's description grows with every voice pulled: past this many, start a fresh one.
      if (pc.getTransceivers().length > VOICE_MAXIMUM_TRANSCEIVER_COUNT) this._rejoin();
    }
  };

  /** Each voice pulled now, through its own volume and left-right to the speakers, and into the report clip's mix. */
  RoomVoice.prototype._wire = function () {
    var voice = this;
    var audioContext = this.audioContext;
    if (!this._pc || !audioContext) return;
    var heard = new Set();
    this._pc.getTransceivers().forEach(function (transceiver) {
      var playerId = transceiver.mid !== null ? voice._playerIdByMid.get(transceiver.mid) : undefined;
      if (!playerId || transceiver.direction === "sendonly" || !transceiver.receiver.track) return;
      heard.add(playerId);
      var speaker = voice._speakers.get(playerId);
      if (speaker && speaker.track === transceiver.receiver.track) return;
      if (speaker) voice._unwire(playerId);
      // At least this much of each voice stays buffered, so a Wi-Fi stall plays a little late instead of being cut and filled in.
      if ("jitterBufferTarget" in transceiver.receiver) { try { transceiver.receiver.jitterBufferTarget = VOICE_JITTER_BUFFER_TARGET_MS; } catch (error) {} }
      var stream = new MediaStream([transceiver.receiver.track]);
      // Chrome plays a remote voice into Web Audio only while a media element holds it too; the element itself stays silent.
      var element = new Audio();
      element.__zaismaVoice = true;
      element.muted = true;
      element.srcObject = stream;
      element.play().catch(function () {});
      var source = audioContext.createMediaStreamSource(stream);
      var analyser = audioContext.createAnalyser();
      analyser.fftSize = 512;
      var gain = audioContext.createGain();
      var panner = audioContext.createStereoPanner();
      gain.gain.value = (voice._volumePct.has(playerId) ? voice._volumePct.get(playerId) : 100) / 100;
      panner.pan.value = (voice._panPct.get(playerId) || 0) / 100;
      source.connect(analyser);
      source.connect(gain);
      gain.connect(panner);
      panner.connect(voice.outputNode);
      voice._speakers.set(playerId, { track: transceiver.receiver.track, element: element, source: source, analyser: analyser, gain: gain, panner: panner, isSpeaking: false, quietSinceMs: 0, levelPct: 0 });
      voice._recordInto(gain);
    });
    Array.from(this._speakers.keys()).forEach(function (playerId) { if (!heard.has(playerId)) voice._unwire(playerId); });
    var speakerPlayerIds = Array.from(heard).sort();
    var microphoneMuted = this._microphoneMuted || new Set();
    var microphoneMutedPlayerIds = speakerPlayerIds.filter(function (playerId) { return microphoneMuted.has(playerId); });
    if (speakerPlayerIds.join(",") !== this.speakerPlayerIds.join(",") || microphoneMutedPlayerIds.join(",") !== this.microphoneMutedPlayerIds.join(",")) {
      this.speakerPlayerIds = speakerPlayerIds;
      this.microphoneMutedPlayerIds = microphoneMutedPlayerIds;
      this._room._emit("voiceSpeakers", { playerIds: speakerPlayerIds.slice(), microphoneMutedPlayerIds: microphoneMutedPlayerIds.slice() });
      tellPageGameVoices();
    }
    this._watchLevels();
  };

  RoomVoice.prototype._unwire = function (playerId) {
    var speaker = this._speakers.get(playerId);
    if (!speaker) return;
    this._speakers.delete(playerId);
    try { speaker.source.disconnect(); speaker.gain.disconnect(); speaker.panner.disconnect(); } catch (error) { /* already gone */ }
    speaker.element.srcObject = null;
    if (speaker.isSpeaking) this._room._emit("speaking", { playerId: playerId, isSpeaking: false });
  };

  /** Who's speaking, from each voice's level here, ten times a second: "speaking" events, the player's own included. */
  RoomVoice.prototype._watchLevels = function () {
    var voice = this;
    if (this._levelTimer) return;
    var samples = new Float32Array(512);
    var levelOf = function (analyser) {
      analyser.getFloatTimeDomainData(samples);
      var squaredSampleSumNumber = 0;
      for (var index = 0; index < samples.length; index++) squaredSampleSumNumber += samples[index] * samples[index];
      // Loudness 0 to 100 from the RMS level, about -60 dB to 0 dB.
      var decibelLevel = 20 * Math.log10(Math.sqrt(squaredSampleSumNumber / samples.length) || 1e-6);
      return Math.max(0, Math.min(100, Math.round(((decibelLevel + 60) / 60) * 100)));
    };
    var step = function (playerId, speaker, levelPct, nowMs) {
      speaker.levelPct = levelPct;
      var isLoud = levelPct >= VOICE_SPEAKING_LEVEL_PCT;
      if (isLoud) speaker.quietSinceMs = 0;
      else if (!speaker.quietSinceMs) speaker.quietSinceMs = nowMs;
      var isSpeaking = isLoud || (speaker.isSpeaking && nowMs - speaker.quietSinceMs < VOICE_SPEAKING_HOLD_MS);
      if (isSpeaking === speaker.isSpeaking) return false;
      speaker.isSpeaking = isSpeaking;
      voice._room._emit("speaking", { playerId: playerId, isSpeaking: isSpeaking });
      return true;
    };
    this._levelTimer = setInterval(function () {
      var nowMs = Date.now();
      voice._speakers.forEach(function (speaker, playerId) { step(playerId, speaker, levelOf(speaker.analyser), nowMs); });
      var own = voice._ownSpeaker;
      if (own && voice._room.me) {
        var levelPct = voice._isMicrophoneMuted ? 0 : levelOf(own.analyser);
        var isChanged = step(voice._room.me.id, own, levelPct, nowMs);
        // The room hears this player's level when they start and stop, and every second while speaking: only which voices fill a full listener's slots.
        if (isChanged || (own.isSpeaking && nowMs - voice._ownLevel.sentAtMs >= VOICE_LEVEL_REPORT_INTERVAL_MS)) {
          voice._ownLevel = { isSpeaking: own.isSpeaking, levelPct: levelPct, sentAtMs: nowMs };
          voice._sendVoice({ action: "level", isSpeaking: own.isSpeaking, levelPct: levelPct });
        }
      }
    }, 100);
  };

  RoomVoice.prototype._watchOwnLevel = function (microphone) {
    var analyser = this.audioContext.createAnalyser();
    analyser.fftSize = 512;
    this.audioContext.createMediaStreamSource(microphone).connect(analyser);
    this._ownSpeaker = { analyser: analyser, isSpeaking: false, quietSinceMs: 0, levelPct: 0 };
    this._watchLevels();
  };

  /** The last 30 seconds this player heard, in memory only: a recorder over every voice's mix, its pieces overwritten as it goes. */
  RoomVoice.prototype._recordInto = function (node) {
    if (typeof MediaRecorder !== "function") return;
    if (!this._clip) {
      var mix = this.audioContext.createMediaStreamDestination();
      var clip = { mix: mix, header: null, pieces: [], recorder: null };
      try {
        clip.recorder = new MediaRecorder(mix.stream, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: VOICE_BITRATE_BITS_PER_SEC });
      } catch (error) {
        return;
      }
      clip.recorder.ondataavailable = function (event) {
        if (!event.data || !event.data.size) return;
        // The first piece carries the file's header: kept, so the clip plays from any later piece.
        if (!clip.header) clip.header = event.data;
        else {
          clip.pieces.push(event.data);
          if (clip.pieces.length > VOICE_REPORT_AUDIO_DURATION_SEC) clip.pieces.shift();
        }
      };
      clip.recorder.start(1000);
      this._clip = clip;
    }
    node.connect(this._clip.mix);
  };

  /** The clip for a report, or null when voice was never heard. */
  RoomVoice.prototype._reportClip = function () {
    if (!this._clip || !this._clip.header) return null;
    var clip = new Blob([this._clip.header].concat(this._clip.pieces), { type: "audio/webm" });
    return clip.size <= VOICE_MAXIMUM_REPORT_AUDIO_SIZE_BYTES ? clip : null;
  };

  RoomVoice.prototype.setMicrophoneMuted = function (isMuted) {
    var wasMuted = this._isMicrophoneMuted;
    this._isMicrophoneMuted = Boolean(isMuted);
    if (this._microphone) this._microphone.getAudioTracks().forEach(function (track) { track.enabled = !isMuted; });
    // The players who hear this one are told, so their games can show a muted microphone.
    if (this.isJoined && this._microphone && wasMuted !== this._isMicrophoneMuted) this._sendVoice({ action: "microphone", isMuted: this._isMicrophoneMuted });
  };
  /** How loud a voice is here right now, 0 to 100, this player's own included (zaisma.d.ts: room.voice.levelPctOf). */
  RoomVoice.prototype.levelPctOf = function (playerId) {
    var speaker = this._room.me && playerId === this._room.me.id ? this._ownSpeaker : this._speakers.get(playerId);
    return speaker ? speaker.levelPct : 0;
  };
  RoomVoice.prototype.setSpeakerVolume = function (playerId, volumePct) {
    if (typeof playerId !== "string" || typeof volumePct !== "number" || !(volumePct >= 0 && volumePct <= 100)) throw codedError("bad_voice_call", "room.voice.setSpeakerVolume takes a player ID and a volume from 0 to 100.");
    var wasSilent = this._volumePct.get(playerId) === 0;
    this._volumePct.set(playerId, volumePct);
    var speaker = this._speakers.get(playerId);
    if (speaker) speaker.gain.gain.value = volumePct / 100;
    // A voice turned all the way down isn't sent at all: nobody pays for what nobody hears.
    if ((volumePct === 0) !== wasSilent) this._sendVoice({ action: "mute", playerId: playerId, isMuted: volumePct === 0 || this._room.isMuted(playerId) });
  };
  RoomVoice.prototype.setSpeakerPan = function (playerId, panPct) {
    if (typeof playerId !== "string" || typeof panPct !== "number" || !(panPct >= -100 && panPct <= 100)) throw codedError("bad_voice_call", "room.voice.setSpeakerPan takes a player ID and a position from -100 (left) to 100 (right).");
    this._panPct.set(playerId, panPct);
    var speaker = this._speakers.get(playerId);
    if (speaker) speaker.panner.pan.value = panPct / 100;
  };
  /** Sound blocked until the player taps (a browser that blocks autoplay): woken on join, and again on any later tap or key. */
  RoomVoice.prototype._wakeSound = function () {
    if (this.audioContext && this.audioContext.state === "suspended") this.audioContext.resume().catch(function () {});
    if (this._outputElement && this._outputElement.paused) this._outputElement.play().catch(function () {});
  };
  RoomVoice.prototype._unlockSoundOnTap = function () {
    var voice = this;
    var wake = function () { if (voice.isJoined || voice._joinWaiter) voice._wakeSound(); };
    ["pointerdown", "keydown", "touchend"].forEach(function (name) { document.addEventListener(name, wake, true); });
    this._wakeOnTap = wake;
  };
  /** The room is left: its taps unheard and its sound let go, so a game that makes a room per match doesn't pile them up. */
  RoomVoice.prototype._dispose = function () {
    var wake = this._wakeOnTap;
    if (wake) ["pointerdown", "keydown", "touchend"].forEach(function (name) { document.removeEventListener(name, wake, true); });
    this._wakeOnTap = null;
    if (this._outputElement) this._outputElement.srcObject = null;
    this._outputElement = null;
    this.outputNode = null;
    if (this._clip && this._clip.recorder && this._clip.recorder.state !== "inactive") this._clip.recorder.stop();
    if (this.audioContext) this.audioContext.close().catch(function () {});
    this.audioContext = null;
  };
  /** A voice's sound after its volume, for the game's own effects: disconnect it and route it through your own nodes to outputNode. Null when not heard. */
  RoomVoice.prototype.audioNodeOf = function (playerId) {
    var speaker = this._speakers.get(playerId);
    return speaker ? speaker.gain : null;
  };
  /** Players this one muted or blocked, or whose game said so: their voices aren't sent (room "muted"). */
  RoomVoice.prototype._mutedChanged = function (mutedPlayerIds) {
    var voice = this;
    if (!this._pc) return;
    var muted = new Set(mutedPlayerIds);
    var told = this._toldMuted || new Set();
    muted.forEach(function (playerId) { if (!told.has(playerId)) voice._sendVoice({ action: "mute", playerId: playerId, isMuted: true }); });
    told.forEach(function (playerId) { if (!muted.has(playerId) && voice._volumePct.get(playerId) !== 0) voice._sendVoice({ action: "mute", playerId: playerId, isMuted: false }); });
    this._toldMuted = muted;
  };

  RoomVoice.prototype.leave = function () {
    this._wantsJoin = false;
    this._joinAttemptNumber++;
    if (this._pc || this._channel) this._sendVoice({ action: "leave" });
    var waiter = this._joinWaiter;
    this._joinWaiter = null;
    this._close();
    if (waiter) waiter.reject(codedError("voice_unavailable", "Left voice before it started."));
  };
  /** A fresh session: after a reconnect, or when a long one grew too big. */
  RoomVoice.prototype._rejoin = function () {
    if (!this._wantsJoin) return;
    var waiter = this._joinWaiter;
    this._joinWaiter = null;
    var voice = this;
    this._restart().then(function () { if (waiter) waiter.resolve(); }, function (error) {
      if (waiter) waiter.reject(error);
      else if (voice._wantsJoin) voice._room._emit("error", { code: error.code, message: error.message, helpUrl: errorHelpUrl(error.code) });
    });
  };
  /** Close this session and join again as the player chose (muted, listening only, the ticket). */
  RoomVoice.prototype._restart = function () {
    var voiceOptions = { isMuted: this._isMicrophoneMuted };
    if (this._isListeningOnlyAsked) voiceOptions.isListeningOnly = true;
    if (this._ticket) voiceOptions.ticket = this._ticket;
    this._close();
    this._wantsJoin = true;
    this._isRejoining = true;
    try {
      return this.join(voiceOptions);
    } finally {
      this._isRejoining = false;
    }
  };
  RoomVoice.prototype._close = function () {
    var voice = this;
    // A microphone the browser grants after this is let go at once (join's isCurrent).
    this._joinAttemptNumber++;
    Array.from(this._speakers.keys()).forEach(function (playerId) { voice._unwire(playerId); });
    if (this._ownSpeaker && this._ownSpeaker.isSpeaking && this._room.me) this._room._emit("speaking", { playerId: this._room.me.id, isSpeaking: false });
    this._ownSpeaker = null;
    if (this._levelTimer) clearInterval(this._levelTimer);
    this._levelTimer = null;
    if (this._pc) this._pc.close();
    this._pc = null;
    if (this._microphone) this._microphone.getTracks().forEach(function (track) { track.stop(); });
    this._microphone = null;
    this._toldMuted = null;
    if (this._passTimer) clearInterval(this._passTimer);
    this._passTimer = null;
    if (this._channel) {
      var channel = this._channel;
      this._channel = null;
      try { channel.close(1000, "Left"); } catch (error) { /* already closed */ }
    }
    this.isJoined = false;
    this._microphoneMuted = null;
    if (this.speakerPlayerIds.length) {
      this.speakerPlayerIds = [];
      this.microphoneMutedPlayerIds = [];
      this._room._emit("voiceSpeakers", { playerIds: [], microphoneMutedPlayerIds: [] });
      tellPageGameVoices();
    }
  };
  RoomVoice.prototype._sendVoice = function (fields) {
    var socket = this._channel || this._room._ws;
    if (socket && socket.readyState === 1) socket.send(JSON.stringify(Object.assign({ type: "voice" }, fields)));
  };

  Room.prototype.leave = function () {
    notePageRoom(this.roomCode, false);
    this.voice.leave();
    this.voice._dispose();
    if (!this._done) left(this);
    this._done = true;
    this._queue = [];
    this._outbox = [];
    this._clearOutboxTimer();
    this._failChats();
    this._clearTyping();
    clearTimeout(this._retryTimer);
    this._retryTimer = null;
    if (this._attempt && this._attempt.cancel) this._attempt.cancel();
    this._closeLane();
    if (this._ws) this._ws.close(1000, "Left");
  };

  /** Join a room: the code in joinOptions, else the page's ?room=, else a new one (zaisma.d.ts: Zaisma.joinRoom). */
  function joinRoom(joinOptions) {
    var refused = unknownOption(joinOptions, JOIN_OPTIONS, "Zaisma.joinRoom");
    if (refused) return Promise.reject(refused);
    joinOptions = joinOptions || {};
    var linked = linkedRoomFor(joinOptions.serverUrl);
    var asked = joinOptions.roomCode ? String(joinOptions.roomCode).toUpperCase() : null;
    // A code the game names itself is its own; the link's room came the way the link says; with neither, a new room.
    var isLinked = Boolean(linked && (!asked || asked === linked));
    // A code from one of Zaisma's lists (Zaisma.rooms.list, Zaisma.friends.list) came that way, whoever draws the list.
    var joinSource = isLinked ? joinSourceFromPage() : asked ? givenRoomCodes[asked] || "own_code" : "new_room";
    var joining = Object.assign({}, joinOptions, { joinSource: joinSource, isStrictJoin: isLinked || Boolean(asked && givenRoomCodes[asked]), isPageJoin: isLinked });
    if (isLinked) isLinkedRoomTried = true;
    else if (linked && joinSource === "own_code" && !isLinkedRoomTried && !isUnusedLinkSaid) joining.unusedLinkJoinSource = joinSourceFromPage();
    // A Watch link (?watch=1) is for watching: the join is a spectator's unless the game says which itself.
    if (isLinked && joinOptions.isSpectator === undefined && watchFromPage()) joining.isSpectator = true;
    return timedJoin(joinSource, function (clock) { return connect(asked || linked, Object.assign(joining, { joinClock: clock })); });
  }

  function connect(roomCode, joinOptions, isRetry) {
    // From the game's call, a new pass and room code included: what the player waits through.
    var joinStartedAtMs = joinOptions.joinStartedAtMs || Date.now();
    var serverUrl = joinOptions.serverUrl ? String(joinOptions.serverUrl).replace(/\/+$/, "") : null;
    var offRefusal = offZaismaRefusal(serverUrl, "Zaisma.joinRoom");
    if (offRefusal) return Promise.reject(offRefusal);
    var isOffZaisma = !config.rooms;
    var idleTimeoutSec = joinOptions.idleTimeoutSec;
    if (idleTimeoutSec !== undefined && !(typeof idleTimeoutSec === "number" && idleTimeoutSec >= MINIMUM_IDLE_TIMEOUT_SEC && idleTimeoutSec <= MAXIMUM_IDLE_TIMEOUT_SEC)) return Promise.reject(codedError("bad_idle_timeout", "idleTimeoutSec runs from " + MINIMUM_IDLE_TIMEOUT_SEC + " to " + MAXIMUM_IDLE_TIMEOUT_SEC + "."));
    var badSwitch = ["sendCombiningEnabled", "unchangedSkippingEnabled"].filter(function (name) { return joinOptions[name] !== undefined && typeof joinOptions[name] !== "boolean"; })[0];
    if (badSwitch) return Promise.reject(codedError("unknown_option", badSwitch + " is " + JSON.stringify(joinOptions[badSwitch]) + ". Give true (the default) or false."));
    if (serverUrl && !SERVER_URL.test(serverUrl)) return Promise.reject(codedError("bad_server_url", "serverUrl takes a full address starting with wss://, ws://, https:// or http://, like \"wss://play.example.com\"."));
    if (joinOptions.transport !== undefined && TRANSPORTS.indexOf(joinOptions.transport) === -1) return Promise.reject(codedError("bad_transport", "transport is " + JSON.stringify(joinOptions.transport) + '. Give "websocket" (the default) or "webtransport" (the fast lane to your own server).'));
    if (roomCode && !ROOM_CODE.test(roomCode)) return Promise.reject(codedError("bad_room_code", JSON.stringify(roomCode) + " isn't a room code: room codes are six characters like \"K7Q2MX\", from 2 to 9 and A to Z without I or O."));

    var roomCodeReady = roomCode
      ? Promise.resolve(roomCode)
      : serverUrl
        ? Promise.resolve(randomRoomCode())
        : postOnceMore("/v1/rooms", { gameSlug: config.game }).then(function (answer) { return answer.roomCode; });
    var joinClock = joinOptions.joinClock || null;
    var passReady = isOffZaisma ? null : getPass();
    if (joinClock) {
      joinClock.enter(isOffZaisma ? "room_search" : isKeyHere ? "player_pass" : "browser_check");
      // The pass is in: anything still waited for is the room's code.
      if (passReady) passReady.then(function () { if (joinClock._stepName === "browser_check" || joinClock._stepName === "player_pass") joinClock.enter("room_search"); }, function () { /* the join says why */ });
    }
    // Only the hello carries the pass, so the room's connection opens while the pass is on its way: the browser's check and the start of
    // the room's game server pass together, not one after the other. Off Zaisma there's no pass: the hello carries the playerToken instead.
    var room = null;
    var isGivenUp = false;
    var roomReady = roomCodeReady.then(function (readyRoomCode) {
      var base = (serverUrl || config.rooms).replace(/^http/, "ws");
      var path = "/v1/rooms/" + (isOffZaisma ? offZaisma.gameSlug : config.game) + "/" + readyRoomCode;
      room = new Room({
        roomCode: readyRoomCode,
        isOffZaisma: isOffZaisma,
        url: base + path,
        // The fast lane reaches only the game's own secure servers: Zaisma's rooms take the WebSocket, whatever transport says.
        fastLaneUrl: joinOptions.transport === "webtransport" && serverUrl && OWN_SERVER_URL.test(serverUrl) ? serverUrl.replace(/^wss:/, "https:") + path : null,
        isListed: joinOptions.isListed,
        friendJoinsEnabled: joinOptions.friendJoinsEnabled,
        name: joinOptions.name,
        labels: joinOptions.labels,
        joinData: joinOptions.joinData,
        clientIdle: clientIdle(joinOptions),
        sendCombiningEnabled: joinOptions.sendCombiningEnabled,
        unchangedSkippingEnabled: joinOptions.unchangedSkippingEnabled,
        serverUrl: serverUrl,
        isSpectator: joinOptions.isSpectator === true,
        joinSource: joinOptions.joinSource,
        unusedLinkJoinSource: joinOptions.unusedLinkJoinSource,
        // Only a code that was there before this call: a room this join opens itself is never strict.
        isStrictJoin: joinOptions.isStrictJoin === true && Boolean(roomCode),
        isPageJoin: joinOptions.isPageJoin === true && Boolean(roomCode),
        joinStartedAtMs: joinStartedAtMs,
        priorTryCount: joinOptions.priorTryCount,
      });
      room._joinClock = joinClock;
      room._avoidsBlockedPlayers = joinOptions.avoidBlockedPlayers === true;
      room._isQuickJoin = joinOptions.isQuickJoin === true;
      room._seatHoldId = joinOptions.seatHoldId || null;
      if (!isGivenUp) room._connectAhead();
    });
    return Promise.all([roomReady, passReady]).then(function (ready) {
      room._pass = isOffZaisma ? null : ready[1].pass;
      joined.push(room);
      // Tell the Zaisma page the room code, so its Invite button and address bar point here.
      room._sayRoomToPage();
      return new Promise(function (resolve, reject) {
        room._ready = { resolve: resolve, reject: reject };
        room._connect();
      }).catch(function (error) {
        // A pass this tab kept from before Zaisma changed its keys: get a new one and try once more. Off Zaisma, only the game can get a new token.
        if (error.code !== "bad_pass" || isRetry || isOffZaisma) throw error;
        try { sessionStorage.removeItem(passKey); } catch (storageError) { /* fine */ }
        return connect(room.roomCode, Object.assign({}, joinOptions, { joinStartedAtMs: joinStartedAtMs, priorTryCount: room._helloCount }), true);
      });
    }, function (error) {
      isGivenUp = true;
      if (room) room._letGoAhead();
      throw error;
    });
  }

  /** The game's listed rooms on Zaisma, for a game's own lobby (zaisma.d.ts: RoomList). */
  function listRooms(listOptions) {
    var refused = unknownOption(listOptions, LIST_OPTIONS, "Zaisma.rooms.list");
    if (refused) return Promise.reject(refused);
    if (!config.rooms) return Promise.reject(notOnZaisma("Room lists show Zaisma rooms, so they work only in games played on Zaisma."));
    listOptions = listOptions || {};
    if (listOptions.region !== undefined && listOptions.region !== null && REGIONS.indexOf(listOptions.region) === -1) return Promise.reject(badRegion());
    var query = [];
    if (listOptions.region) query.push("region=" + encodeURIComponent(listOptions.region));
    if (listOptions.labels) query.push("labels=" + encodeURIComponent(JSON.stringify(listOptions.labels)));
    // The room this tab just left, so the player doesn't see themselves in it while lists catch up.
    var leftAgoMs = recent ? Date.now() - recent.leftAtMs : -1;
    var isBack = recent && joined.some(function (room) { return room.roomCode === recent.roomCode && !room._done && !room._away; });
    if (leftAgoMs >= 0 && leftAgoMs < 30000 && !isBack) query.push("left=" + recent.roomCode + "." + leftAgoMs + "." + (Date.now() - recent.joinedAtMs));
    if (config.tester) query.push("tester=" + config.tester);
    return fetch(config.rooms + "/v1/rooms/" + config.game + (query.length ? "?" + query.join("&") : "")).then(answered, requestFailed).then(function (answer) {
      var list = readRoomList(answer);
      return withExpectedPings(list, (Array.isArray(answer.rooms) ? answer.rooms : []).map(function (room) { return room.locationHint; }));
    });
  }

  // How long a ping takes from this player to each part of Zaisma's network that rooms run in. A room says which part it runs
  // nearest to (its location hint), and each part has an echo that answers nothing: three pings to it one after another (the
  // first finds the way there, so it's slower), the fastest kept for the session. Only the parts the listed rooms run in are
  // measured, once each, all at the same time.
  var LOCATION_HINTS = ["wnam", "enam", "sam", "weur", "eeur", "apac-ne", "apac-se", "oc", "afr", "me"];
  var PING_COUNT = 3;
  // A room list waits this long at most for its pings: a part still being measured by then is a slow one, its rooms say null
  // (the next list has them) and quick join takes them last.
  var MAXIMUM_PING_WAIT_MS = 800;
  // A part that didn't answer is asked again after this long.
  var PING_RETRY_DELAY_MS = 60000;
  var pingDurationsMs = {};
  var pingMeasures = {};
  var pingFailedAtMs = {};
  function measurePing(locationHint) {
    if (pingMeasures[locationHint]) return pingMeasures[locationHint];
    if (pingFailedAtMs[locationHint] && Date.now() - pingFailedAtMs[locationHint] < PING_RETRY_DELAY_MS) return Promise.resolve();
    function ping() {
      var startedAtMs = performance.now();
      return fetch(config.rooms + "/v1/pings/" + config.game + "/" + locationHint, { cache: "no-store" }).then(function (response) {
        if (!response.ok) requestFailed();
        return performance.now() - startedAtMs;
      });
    }
    function pinged(fastestDurationMs, leftCount) {
      if (!leftCount) return fastestDurationMs;
      return ping().then(function (durationMs) { return pinged(Math.min(fastestDurationMs, durationMs), leftCount - 1); });
    }
    pingMeasures[locationHint] = pinged(Infinity, PING_COUNT).then(function (fastestDurationMs) {
      pingDurationsMs[locationHint] = Math.round(fastestDurationMs);
    }, function () {
      pingFailedAtMs[locationHint] = Date.now();
      delete pingMeasures[locationHint];
    });
    return pingMeasures[locationHint];
  }
  // Where each room of the last list runs, by its code: quick join's order reads it.
  var listedLocationHints = {};
  /** The list with each room's expectedPingDurationMs, measuring the parts of the network not measured yet. */
  function withExpectedPings(list, locationHints) {
    locationHints = locationHints.map(function (locationHint) { return LOCATION_HINTS.indexOf(locationHint) === -1 ? null : locationHint; });
    listedLocationHints = {};
    list.rooms.forEach(function (room, index) { listedLocationHints[room.roomCode] = locationHints[index]; });
    function filled() {
      list.rooms.forEach(function (room, index) {
        var durationMs = locationHints[index] === null ? undefined : pingDurationsMs[locationHints[index]];
        room.expectedPingDurationMs = typeof durationMs === "number" ? durationMs : null;
      });
      return list;
    }
    var unmeasured = locationHints.filter(function (locationHint, index) { return locationHint !== null && pingDurationsMs[locationHint] === undefined && locationHints.indexOf(locationHint) === index; });
    if (!unmeasured.length) return filled();
    return Promise.race([Promise.all(unmeasured.map(measurePing)), new Promise(function (resolve) { setTimeout(resolve, MAXIMUM_PING_WAIT_MS); })]).then(filled);
  }
  // Rooms about this close to the fastest count as just as fast: Zaisma's own order decides between them.
  var SAME_PING_DURATION_MS = 20;
  /**
   * Rooms for quick join, fastest first by the ping measured to each. Rooms about as fast as the fastest keep Zaisma's order
   * (the player's country, then the busiest), and so does a nearby room that doesn't say where it runs; the rest follow,
   * fastest first, and last the ones whose part of the network was still being measured: it's a slow one.
   */
  function fastestFirst(rooms) {
    var measured = rooms.filter(function (room) { return room.expectedPingDurationMs !== null; });
    if (!measured.length) return rooms;
    var fastestMs = Math.min.apply(null, measured.map(function (room) { return room.expectedPingDurationMs; }));
    function lateness(room) {
      if (room.expectedPingDurationMs === null) return room.isNear && !pingMeasures[listedLocationHints[room.roomCode]] ? 0 : Infinity;
      return room.expectedPingDurationMs <= fastestMs + SAME_PING_DURATION_MS ? 0 : room.expectedPingDurationMs;
    }
    return rooms
      .map(function (room, index) { return { room: room, index: index, lateness: lateness(room) }; })
      .sort(function (first, second) { return first.lateness === second.lateness ? first.index - second.index : first.lateness - second.lateness; })
      .map(function (entry) { return entry.room; });
  }

  function badRegion() {
    return codedError("bad_region", "region is a continent code: " + REGIONS.slice(0, -1).join(", ") + " or " + REGIONS[REGIONS.length - 1] + ".");
  }
  function regionOf(given) {
    return REGIONS.indexOf(given) === -1 ? null : given;
  }
  function countOf(given) {
    return typeof given === "number" ? given : 0;
  }

  /** The Worker's room list in the SDK's names (zaisma.d.ts: RoomList), field by field, so nothing unknown reaches the game. */
  function readRoomList(answer) {
    var playing = (answer && answer.playing) || {};
    return {
      rooms: (Array.isArray(answer.rooms) ? answer.rooms : []).map(function (room) {
        var location = room.location;
        noteGivenRoomCode(room.roomCode, "room_list");
        return {
          roomCode: room.roomCode,
          playerCount: countOf(room.playerCount),
          heldSeatCount: countOf(room.heldSeatCount),
          maximumPlayerCount: countOf(room.maximumPlayerCount),
          spectatorCount: countOf(room.spectatorCount),
          maximumSpectatorCount: countOf(room.maximumSpectatorCount),
          isOpen: room.isOpen !== false,
          location: location ? { countryCode: location.countryCode, countryName: location.countryName, region: regionOf(location.region) } : null,
          isNear: room.isNear === true,
          expectedPingDurationMs: null,
          name: typeof room.name === "string" ? room.name : null,
          labels: room.labels && typeof room.labels === "object" ? room.labels : {},
          isKept: room.isKept === true,
          inviteUrl: room.inviteUrl,
        };
      }),
      playingPlayerCount: countOf(playing.playerCount),
      playingRoomCount: countOf(playing.roomCount),
      listedClosedRoomCount: countOf(playing.closedRoomCount),
      listedJoinableRoomCount: countOf(answer.joinableRoomCount),
      matchingOpenRoomCount: countOf(answer.openRoomCount),
      moreOpenRoomCount: countOf(answer.moreOpenRoomCount),
      regions: (Array.isArray(answer.regions) ? answer.regions : []).filter(function (entry) { return regionOf(entry.region); }).map(function (entry) {
        return { region: entry.region, regionName: entry.name, roomCount: countOf(entry.roomCount), playerCount: countOf(entry.playerCount) };
      }),
      region: regionOf(answer.region),
      filters: Array.isArray(answer.filters) ? answer.filters : [],
    };
  }

  // A room that can't take this player, so another may: hosting_paused is an empty room that can't open again while its game's hosting is paused.
  var TRY_ANOTHER = ["room_full", "room_closed", "ended", "hosting_paused", "room_not_running"];
  var MATCHMAKER_FATAL = ["hosting_paused", "game_unavailable", "zaisma_rooms_not_used", "bad_origin", "bad_region", "slow_down"];
  var MAXIMUM_MATCHMAKER_TRY_COUNT = 6;

  function measuredLocationHintPings() {
    var pings = [];
    Object.keys(pingDurationsMs).forEach(function (locationHint) {
      if (LOCATION_HINTS.indexOf(locationHint) !== -1 && typeof pingDurationsMs[locationHint] === "number") {
        pings.push({ locationHint: locationHint, pingDurationMs: pingDurationsMs[locationHint] });
      }
    });
    return pings;
  }

  /** The linked room if it has space, else a room assigned by the matchmaker (filling rooms together with held seats), else a new room. */
  function quickJoin(quickJoinOptions) {
    var refused = unknownOption(quickJoinOptions, QUICK_JOIN_OPTIONS, "Zaisma.rooms.quickJoin");
    if (refused) return Promise.reject(refused);
    quickJoinOptions = quickJoinOptions || {};
    var serverUrl = quickJoinOptions.serverUrl ? String(quickJoinOptions.serverUrl).replace(/\/+$/, "") : null;
    var offRefusal = offZaismaRefusal(serverUrl, "Zaisma.rooms.quickJoin");
    if (offRefusal) return Promise.reject(offRefusal);
    if (serverUrl && !SERVER_URL.test(serverUrl)) return Promise.reject(codedError("bad_server_url", "serverUrl takes a full address starting with wss://, ws://, https:// or http://, like \"wss://play.example.com\"."));
    if (quickJoinOptions.transport !== undefined && TRANSPORTS.indexOf(quickJoinOptions.transport) === -1) return Promise.reject(codedError("bad_transport", "transport is " + JSON.stringify(quickJoinOptions.transport) + '. Give "websocket" (the default) or "webtransport" (the fast lane to your own server).'));
    if (quickJoinOptions.region !== undefined && quickJoinOptions.region !== null && REGIONS.indexOf(quickJoinOptions.region) === -1) return Promise.reject(badRegion());
    if (quickJoinOptions.idleTimeoutSec !== undefined && !(typeof quickJoinOptions.idleTimeoutSec === "number" && quickJoinOptions.idleTimeoutSec >= MINIMUM_IDLE_TIMEOUT_SEC && quickJoinOptions.idleTimeoutSec <= MAXIMUM_IDLE_TIMEOUT_SEC)) {
      return Promise.reject(codedError("bad_idle_timeout", "idleTimeoutSec runs from " + MINIMUM_IDLE_TIMEOUT_SEC + " to " + MAXIMUM_IDLE_TIMEOUT_SEC + "."));
    }
    var joinOptions = {};
    JOIN_OPTIONS.forEach(function (name) { if (quickJoinOptions[name] !== undefined) joinOptions[name] = quickJoinOptions[name]; });
    // Rooms quickJoin makes are for others to find too, unless the game says otherwise.
    if (joinOptions.isListed === undefined) joinOptions.isListed = true;
    joinOptions.isQuickJoin = true;
    joinOptions.joinSource = "quick_join";
    var isOffZaisma = !config.rooms;
    if (!isOffZaisma) getPassEarly();
    var linked = linkedRoomFor(serverUrl);
    function fresh() { return connect(null, joinOptions); }
    // Send the player's pass to the matchmaker when they're in a party (so the whole party's seats are held together)
    // or when an account pass is already in memory (zero extra wait for solo players and guests).
    function quickJoinPass() {
      if (isOffZaisma) return Promise.resolve(null);
      if (earlyPass && Date.now() - earlyPass.gotAtMs < EARLY_PASS_DURATION_MS && earlyPass.mine) {
        return Promise.resolve(earlyPass.mine.kind === "account" ? earlyPass.mine.pass : null);
      }
      if (isInParty) {
        return getPass().then(function (mine) {
          earlyPass = { mine: mine, gotAtMs: Date.now() };
          return mine && mine.kind === "account" ? mine.pass : null;
        }, function () { return null; });
      }
      var kept = keptPass();
      if (kept && kept.kind === "account") return Promise.resolve(kept.pass);
      return Promise.resolve(null);
    }
    function askMatchmaker(excludedRoomCodes, releaseSeatHoldId, isExistingRoomOnly) {
      return quickJoinPass().then(function (playerPass) {
        var base = (serverUrl || config.rooms).replace(/^ws/, "http");
        var slug = isOffZaisma ? offZaisma.gameSlug : config.game;
        var url = base + "/v1/quick-join/" + slug + (!serverUrl && config.tester ? "?tester=" + config.tester : "");
        var body = { isListed: joinOptions.isListed, excludedRoomCodes: excludedRoomCodes };
        if (playerPass) body.pass = playerPass;
        if (quickJoinOptions.region) body.region = quickJoinOptions.region;
        if (quickJoinOptions.labels) body.labels = quickJoinOptions.labels;
        if (config.version && !serverUrl) body.versionId = config.version;
        if (releaseSeatHoldId) body.releaseSeatHoldId = releaseSeatHoldId;
        if (isExistingRoomOnly) body.isExistingRoomOnly = true;
        var pings = !serverUrl ? measuredLocationHintPings() : [];
        if (pings.length) body.locationHintPings = pings;
        return fetch(url, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(body) }).then(answered, requestFailed);
      });
    }
    function matchmake() {
      var excludedRoomCodes = linked ? [linked] : [];
      var blockedRoomCodes = [];
      var releaseSeatHoldId = null;
      var remainingTryCount = MAXIMUM_MATCHMAKER_TRY_COUNT;
      function tryBlocked() {
        var blockedRoomCode = blockedRoomCodes.shift();
        if (!blockedRoomCode) return next();
        return connect(blockedRoomCode, Object.assign({}, joinOptions, { isStrictJoin: true })).catch(function (error) {
          if (TRY_ANOTHER.indexOf(error.code) !== -1) return tryBlocked();
          throw error;
        });
      }
      function next() {
        if (remainingTryCount-- <= 0) return fresh();
        joinOptions.joinClock.enter("room_search");
        return askMatchmaker(excludedRoomCodes, releaseSeatHoldId, blockedRoomCodes.length > 0).then(function (answer) {
          releaseSeatHoldId = null;
          if (!answer || typeof answer !== "object" || answer.roomCode === null || answer.roomCode === undefined) {
            if (blockedRoomCodes.length) return tryBlocked();
            return fresh();
          }
          var roomCode = answer.roomCode;
          var isNewRoom = answer.isNewRoom === true;
          var isOpeningRoom = answer.isOpeningRoom === true;
          var seatHoldId = typeof answer.seatHoldId === "string" && answer.seatHoldId ? answer.seatHoldId : null;
          releaseSeatHoldId = seatHoldId;
          return connect(roomCode, Object.assign({}, joinOptions, {
            avoidBlockedPlayers: !isNewRoom,
            isStrictJoin: !isNewRoom && !isOpeningRoom,
            seatHoldId: seatHoldId,
          })).catch(function (error) {
            if (error.code === "blocked_player_here") {
              if (excludedRoomCodes.indexOf(roomCode) === -1) excludedRoomCodes.push(roomCode);
              blockedRoomCodes.push(roomCode);
              return next();
            }
            if (TRY_ANOTHER.indexOf(error.code) !== -1) {
              if (excludedRoomCodes.indexOf(roomCode) === -1) excludedRoomCodes.push(roomCode);
              return next();
            }
            throw error;
          });
        }, function (error) {
          if (error && MATCHMAKER_FATAL.indexOf(error.code) !== -1) throw error;
          if (blockedRoomCodes.length) return tryBlocked();
          return fresh();
        });
      }
      return next();
    }
    return timedJoin(linked ? joinSourceFromPage() : "quick_join", function (clock) {
      joinOptions.joinClock = clock;
      if (!linked) return matchmake();
      // The linked room first. When it can't take the player, the page says why (isPageJoin) while quick join finds them another room.
      isLinkedRoomTried = true;
      return connect(linked, Object.assign({}, joinOptions, { joinSource: joinSourceFromPage(), isStrictJoin: true, isPageJoin: true })).catch(function (error) { if (TRY_ANOTHER.indexOf(error.code) !== -1) return matchmake(); throw error; });
    });
  }

  /*
   * Friends in games (zaisma.d.ts: Zaisma.friends): the player's friends playing this game, and the
   * room on the game's own servers the player is in, so friends' Join works there too. The player's
   * pass says who's asking; games never see friends who aren't playing them.
   */
  var FRIENDS_KEPT_MS = 10000;
  var OWN_ROOM_CHECK_IN_MS = 2 * 60 * 1000;
  var OWN_ROOM_OPTIONS = ["serverUrl", "roomCode", "friendJoinsEnabled"];
  // The last answer and when it was asked, for 10 seconds.
  var friendsAsked = null;
  // The room on the game's own servers the player is in ({ serverUrl, roomCode }), said again every 2 minutes.
  var ownRoom = null;
  var ownRoomTimer = null;

  /** A call about friends with the player's pass, with a new pass once if Zaisma's keys changed; guests have no friends. */
  function friendsCall(path, body, isRetry) {
    return getPass().then(function (mine) {
      if (mine.kind !== "account") throw codedError("account_needed", "Friends are for players signed in to Zaisma: ask the player to sign in first (Zaisma.player.signIn).");
      return post(path, Object.assign({ gameSlug: config.game, pass: mine.pass }, body));
    }).catch(function (error) {
      if (error.code !== "bad_pass" || isRetry) throw error;
      try { sessionStorage.removeItem(passKey); } catch (storageError) { /* fine */ }
      return friendsCall(path, body, true);
    });
  }

  /** The player's friends playing this game, kept for 10 seconds (zaisma.d.ts: Friends.list). */
  function listFriends() {
    if (!config.rooms) return Promise.reject(notOnZaisma("Friends come from Zaisma, so they work only in games played on Zaisma."));
    if (friendsAsked && Date.now() - friendsAsked.atMs < FRIENDS_KEPT_MS) return friendsAsked.answer;
    var asked = {
      atMs: Date.now(),
      answer: friendsCall("/v1/friends", {}, false).then(function (found) {
        return {
          friends: found.friends.map(function (friend) {
            noteGivenRoomCode(friend.room_code, "friend_status");
            return { id: friend.player_id, name: friend.username, username: friend.username, roomCode: friend.room_code, serverUrl: friend.server_url, joinRefusal: friend.join_refusal };
          }),
        };
      }),
    };
    friendsAsked = asked;
    asked.answer.catch(function () { if (friendsAsked === asked) friendsAsked = null; });
    return asked.answer;
  }

  /** Which room on the game's own servers the player is in, or null (zaisma.d.ts: Friends.setRoom). */
  function setOwnRoom(room) {
    if (!config.rooms) return Promise.reject(notOnZaisma("Friends' Join comes from Zaisma, so it works only in games played on Zaisma."));
    if (room !== null) {
      if (!room || typeof room !== "object") return Promise.reject(codedError("unknown_option", "Zaisma.friends.setRoom takes { serverUrl, roomCode, friendJoinsEnabled? }, or null once the player left the room."));
      var refused = unknownOption(room, OWN_ROOM_OPTIONS, "Zaisma.friends.setRoom");
      if (refused) return Promise.reject(refused);
      var serverUrl = String(room.serverUrl || "").replace(/\/+$/, "");
      if (!OWN_SERVER_URL.test(serverUrl)) return Promise.reject(codedError("bad_server_url", "serverUrl takes your own server's address starting with wss:// or https://, like \"wss://play.example.com\"."));
      var roomCode = String(room.roomCode || "").toUpperCase();
      if (!ROOM_CODE.test(roomCode)) return Promise.reject(codedError("bad_room_code", JSON.stringify(room.roomCode) + " isn't a room code: room codes are six characters like \"K7Q2MX\", from 2 to 9 and A to Z without I or O."));
      room = { serverUrl: serverUrl, roomCode: roomCode, friendJoinsEnabled: room.friendJoinsEnabled !== false };
    }
    ownRoom = room;
    clearInterval(ownRoomTimer);
    ownRoomTimer = room ? setInterval(function () { sayOwnRoom().catch(function () { /* said again next time */ }); }, OWN_ROOM_CHECK_IN_MS) : null;
    return sayOwnRoom();
  }

  function sayOwnRoom() {
    var said = ownRoom ? { serverUrl: ownRoom.serverUrl, roomCode: ownRoom.roomCode, friendJoinsEnabled: ownRoom.friendJoinsEnabled } : { serverUrl: null, roomCode: null };
    return friendsCall("/v1/friends/room", said, false).then(function () { /* said */ }, function (error) {
      // A guest has no friends to tell.
      if (error.code !== "account_needed") throw error;
    });
  }

  // Closing the page leaves the room for friends at once; one that comes back from the back button says it again.
  addEventListener("pagehide", function () {
    var kept = ownRoom && config.rooms ? keptPass() : null;
    if (!kept || kept.kind !== "account") return;
    try {
      fetch(config.rooms + "/v1/friends/room", { method: "POST", keepalive: true, headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ gameSlug: config.game, pass: kept.pass, serverUrl: null, roomCode: null }) }).catch(function () { /* drops off by itself */ });
    } catch (error) {
      /* drops off by itself */
    }
  });
  addEventListener("pageshow", function (event) {
    if (event.persisted && ownRoom) sayOwnRoom().catch(function () { /* said again next time */ });
  });

  var REQUEST_OPTIONS = ["serverUrl"];
  var MAXIMUM_REQUEST_SIZE_BYTES = 16 * 1024;

  /**
   * A request to the game's own game server, its onRequest, outside any room: what it answered
   * (zaisma.d.ts: Zaisma.server.request). The player's pass goes with it, so the server knows who's asking;
   * off Zaisma, the playerToken Zaisma.setUpOffZaisma holds.
   */
  function serverRequest(request, requestOptions, isRetry) {
    var refused = unknownOption(requestOptions, REQUEST_OPTIONS, "Zaisma.server.request");
    if (refused) return Promise.reject(refused);
    var serverUrl = requestOptions && requestOptions.serverUrl ? String(requestOptions.serverUrl).replace(/\/+$/, "") : null;
    var offRefusal = offZaismaRefusal(serverUrl, "Zaisma.server.request");
    if (offRefusal) return Promise.reject(offRefusal);
    if (serverUrl && !SERVER_URL.test(serverUrl)) return Promise.reject(codedError("bad_server_url", "serverUrl takes a full address starting with https://, http://, wss:// or ws://, like \"https://play.example.com\"."));
    var requestText;
    try {
      requestText = JSON.stringify(request === undefined ? null : request);
    } catch (error) {
      requestText = undefined;
    }
    if (requestText === undefined) return Promise.reject(codedError("bad_request", "A request is plain JSON: numbers, text, true or false, null, lists and plain objects, like { type: \"buy\", itemId: \"sword\" }."));
    if (new TextEncoder().encode(requestText).length > MAXIMUM_REQUEST_SIZE_BYTES) return Promise.reject(codedError("too_big", "Requests are up to 16 KB as JSON."));
    var base = (serverUrl || config.rooms).replace(/^ws/, "http");
    var isOffZaisma = !config.rooms;
    // Off Zaisma there's no pass: the playerToken goes in its place.
    var sender = isOffZaisma ? Promise.resolve({ playerToken: offZaisma.playerToken }) : getPass().then(function (mine) {
      if (serverUrl) return { pass: mine.pass };
      var told = playShareFacts();
      return { pass: mine.pass, playShare: told.playShare, hasGraphicsChip: told.hasGraphicsChip, isInputSeen: told.isInputSeen };
    });
    return sender.then(function (who) {
      who.request = JSON.parse(requestText);
      return fetch(base + "/v1/requests/" + (isOffZaisma ? offZaisma.gameSlug : config.game), { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(who) }).then(answered, requestFailed);
    }).then(function (answer) {
      return answer.answer;
    }, function (error) {
      // A pass this tab kept from before Zaisma changed its keys: get a new one and try once more. Off Zaisma, only the game can get a new token.
      if (error.code !== "bad_pass" || isRetry || isOffZaisma) throw error;
      try { sessionStorage.removeItem(passKey); } catch (storageError) { /* fine */ }
      return serverRequest(request, requestOptions, true);
    });
  }

  var server = {
    request: function (request, requestOptions) { return serverRequest(request, requestOptions, false); },
  };

  /** Zaisma's chat check: { isAllowed, reason, message, hasSwearing, text } (zaisma.d.ts: Zaisma.checkChat). */
  function checkChat(text) {
    return post("/v1/filter", { gameSlug: config.game, text: String(text == null ? "" : text) });
  }

  var shareRequestCount = 0;
  var shareWaiters = {};

  window.addEventListener("message", function (event) {
    if (!config.site || event.origin !== config.site || event.source !== window.parent || !event.data || event.data.type !== "zaisma:share-answer") return;
    var waiter = shareWaiters[event.data.requestNumber];
    if (!waiter) return;
    delete shareWaiters[event.data.requestNumber];
    clearTimeout(waiter.timer);
    waiter.resolve(event.data.isOpened === true ? "opened" : "failed");
  });

  /**
   * On Zaisma, the page's Share (its QR code, the link and the room's code): "opened", or "failed" when the
   * page couldn't open it. Elsewhere the share sheet on phones, else copy the link: "shared", "copied",
   * "cancelled" or "failed". Either way only right after the player's tap.
   */
  function invite(room) {
    // Only right after the player tapped or pressed a key in the game, on Zaisma or off it.
    if (navigator.userActivation && !navigator.userActivation.isActive) return Promise.reject(codedError("needs_player_tap", "Invite opens only right after the player taps or presses a key in the game: call Zaisma.invite from that tap's handler."));
    if (onZaismaPage()) {
      return new Promise(function (resolve, reject) {
        var requestNumber = ++shareRequestCount;
        var waiter = { resolve: resolve };
        // No answer means no Zaisma page is around the game.
        waiter.timer = setTimeout(function () {
          delete shareWaiters[requestNumber];
          reject(notOnZaisma("No Zaisma page answered: Zaisma's Share opens when the game is played on its zaisma.com page."));
        }, 3000);
        shareWaiters[requestNumber] = waiter;
        window.parent.postMessage({ type: "zaisma:share", requestNumber: requestNumber }, config.site);
      });
    }
    var link = room && room.inviteUrl ? room.inviteUrl : config.site && config.game ? config.site + gamePage() : location.href;
    function copy() {
      if (!navigator.clipboard) return Promise.resolve("failed");
      return navigator.clipboard.writeText(link).then(function () { return "copied"; }, function () { return "failed"; });
    }
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      return navigator.share({ title: document.title, url: link }).then(function () { return "shared"; }, function (error) {
        return error && error.name === "AbortError" ? "cancelled" : copy();
      });
    }
    return copy();
  }

  /*
   * Registered links (zaisma.d.ts: Zaisma.links.open). On Zaisma, the page around the game looks the
   * link up, shows its "You're leaving Zaisma" card and opens it; on the developer's own site there's no
   * Zaisma page, so the SDK opens ownSiteUrl itself. Either way only right after the player's tap.
   */
  var LINK_OPTIONS = ["path", "queryParameters", "ownSiteUrl"];
  var LINK_NAME = /^[a-z][a-z0-9_]{0,31}$/;
  var LINK_PATH = /^(\/[^/?#\\]+)+\/?$/;
  // What the page answers when a link can't be looked up; anything else is request_failed.
  var LINK_ERROR_CODES = ["needs_player_tap", "unknown_link", "bad_link_path", "bad_link_query", "slow_down", "request_failed"];
  var linkRequestCount = 0;
  var linkWaiters = {};

  window.addEventListener("message", function (event) {
    if (!config.site || event.origin !== config.site || event.source !== window.parent || !event.data || event.data.type !== "zaisma:link") return;
    var waiter = linkWaiters[event.data.requestNumber];
    if (!waiter) return;
    if (event.data.status === "asking") { waiter.isAsked = true; return; }
    delete linkWaiters[event.data.requestNumber];
    clearTimeout(waiter.timer);
    if (event.data.status === "opened" || event.data.status === "stayed") return waiter.resolve(event.data.status);
    var code = LINK_ERROR_CODES.indexOf(event.data.code) === -1 ? "request_failed" : event.data.code;
    waiter.reject(codedError(code, typeof event.data.message === "string" ? event.data.message : "Zaisma didn't answer, so check the connection and try again."));
  });

  /** What's wrong with the path and query a game adds under a link's address, or null. */
  function linkPartsProblem(linkOptions) {
    var path = linkOptions.path;
    var query = linkOptions.queryParameters;
    var isBadPath = path !== undefined && path !== null && (typeof path !== "string" || path.length > 500 || !LINK_PATH.test(path) || path.split("/").some(function (segment) {
      var dots = segment.replace(/%2e/gi, ".");
      return dots === "." || dots === "..";
    }));
    if (isBadPath) return codedError("bad_link_path", "path " + JSON.stringify(path) + " isn't a path to add under the link's address: it starts with /, like \"/buy\", with no ?, #, . or .. parts. Give query parameters as queryParameters.");
    if (query === undefined || query === null) return null;
    var names = typeof query === "object" && !Array.isArray(query) ? Object.keys(query) : null;
    var isBadQuery = !names || names.length > 20 || names.some(function (name) { return !name || name.length > 100 || typeof query[name] !== "string" || query[name].length > 500; });
    return isBadQuery ? codedError("bad_link_query", "queryParameters takes up to 20 names, each with text of up to 500 characters, like { item: \"sword\", count: String(3) }.") : null;
  }

  /** Open one of the game's registered links: "opened" or "stayed" (zaisma.d.ts: Zaisma.links.open). */
  function openLink(linkName, linkOptions) {
    var refused = unknownOption(linkOptions, LINK_OPTIONS, "Zaisma.links.open");
    if (refused) return Promise.reject(refused);
    linkOptions = linkOptions || {};
    if (typeof linkName !== "string" || !LINK_NAME.test(linkName)) return Promise.reject(codedError("unknown_link", JSON.stringify(linkName) + " isn't a link name: open a link by the link_name registered on the game, like \"store\"."));
    var problem = linkPartsProblem(linkOptions);
    if (problem) return Promise.reject(problem);
    var ownSiteUrl = linkOptions.ownSiteUrl;
    if (ownSiteUrl !== undefined && ownSiteUrl !== null && (typeof ownSiteUrl !== "string" || !/^https:\/\/[^/]/.test(ownSiteUrl))) return Promise.reject(codedError("bad_own_site_url", "ownSiteUrl takes the link's whole address on your own site, starting with https://, like \"https://kit.itch.io/sky-hopper\"."));
    // Only right after the player tapped or pressed a key in the game, so nothing ever opens by itself.
    if (navigator.userActivation && !navigator.userActivation.isActive) return Promise.reject(codedError("needs_player_tap", "Links open only right after the player taps or presses a key in the game: call Zaisma.links.open from that tap's handler."));
    if (!config.site || window.parent === window) return openOnOwnSite(linkOptions);
    return new Promise(function (resolve, reject) {
      var requestNumber = ++linkRequestCount;
      var waiter = { resolve: resolve, reject: reject, isAsked: false };
      // The page answers at once that it's asking; no answer means no Zaisma page is around the game.
      waiter.timer = setTimeout(function () {
        if (waiter.isAsked) return;
        delete linkWaiters[requestNumber];
        reject(notOnZaisma("No Zaisma page answered: links open when the game is played on its zaisma.com page, or give ownSiteUrl for your own site."));
      }, 3000);
      linkWaiters[requestNumber] = waiter;
      window.parent.postMessage({ type: "zaisma:link", requestNumber: requestNumber, linkName: linkName, path: linkOptions.path === undefined ? null : linkOptions.path, queryParameters: linkOptions.queryParameters === undefined ? null : linkOptions.queryParameters }, config.site);
    });
  }

  /** On the developer's own site: the address the game gave, with the path and query added under it. */
  function openOnOwnSite(linkOptions) {
    if (!linkOptions.ownSiteUrl) return Promise.reject(notOnZaisma("Outside Zaisma there's no page to look the link up, so give its address too, like Zaisma.links.open(\"store\", { ownSiteUrl: \"https://kit.itch.io/sky-hopper\" })."));
    var url = new URL(linkOptions.ownSiteUrl);
    var basePath = url.pathname.replace(/\/+$/, "");
    if (linkOptions.path) url.pathname = basePath + linkOptions.path;
    var query = linkOptions.queryParameters || {};
    Object.keys(query).forEach(function (name) { url.searchParams.append(name, query[name]); });
    var opened = window.open(url.href, "_blank");
    if (opened) opened.opener = null;
    return Promise.resolve(opened ? "opened" : "stayed");
  }

  var links = { open: openLink };

  /*
   * Demos (zaisma.d.ts: Zaisma.demo.end). A demo of a game sold elsewhere tells Zaisma its demo is over, and the page around it shows
   * Zaisma's own end-of-demo card: the full game's button, Play again (which restarts the game) and Favorite. Off Zaisma there's no
   * card, so the game draws its own end screen, with Zaisma.links.open for the full game.
   */
  var DEMO_ERROR_CODES = ["not_a_demo", "request_failed"];
  var demoRequestCount = 0;
  var demoWaiters = {};

  window.addEventListener("message", function (event) {
    if (!config.site || event.origin !== config.site || event.source !== window.parent || !event.data || event.data.type !== "zaisma:demo-end") return;
    var waiter = demoWaiters[event.data.requestNumber];
    if (!waiter) return;
    if (event.data.status === "showing") { waiter.isShown = true; return; }
    delete demoWaiters[event.data.requestNumber];
    clearTimeout(waiter.timer);
    if (event.data.status === "closed") return waiter.resolve("closed");
    var code = DEMO_ERROR_CODES.indexOf(event.data.code) === -1 ? "request_failed" : event.data.code;
    waiter.reject(codedError(code, typeof event.data.message === "string" ? event.data.message : "Zaisma didn't answer, so check the connection and try again."));
  });

  /** The demo is over: Zaisma's end-of-demo card, resolving "closed" when the player closes it (zaisma.d.ts: Zaisma.demo.end). */
  function endDemo() {
    if (!config.site || window.parent === window) return Promise.reject(notOnZaisma("Zaisma's end-of-demo card shows when the game is played on its zaisma.com page; on your own site, draw your own end screen and open the full game with Zaisma.links.open."));
    return new Promise(function (resolve, reject) {
      var requestNumber = ++demoRequestCount;
      var waiter = { resolve: resolve, reject: reject, isShown: false };
      waiter.timer = setTimeout(function () {
        if (waiter.isShown) return;
        delete demoWaiters[requestNumber];
        reject(notOnZaisma("No Zaisma page answered: the end-of-demo card shows when the game is played on its zaisma.com page."));
      }, 3000);
      demoWaiters[requestNumber] = waiter;
      window.parent.postMessage({ type: "zaisma:demo-end", requestNumber: requestNumber }, config.site);
    });
  }

  var demo = { end: endDemo };

  /*
   * Milestones (zaisma.d.ts: Zaisma.milestones): how far a play got, told to Zaisma's page, which counts each once a play as totals. Off
   * Zaisma nobody counts, and the call does nothing, so a game needs no check of its own.
   */
  var MILESTONE_NAME = /^[a-z][a-z0-9_]{0,39}$/;
  function reachMilestone(milestoneName) {
    if (typeof milestoneName !== "string" || !MILESTONE_NAME.test(milestoneName)) throw codedError("bad_milestone_name", JSON.stringify(milestoneName) + " isn't a milestone's name: lowercase letters, digits and underscores, starting with a letter, up to 40 characters, like \"first_heist\".");
    if (config.site && window.parent !== window) window.parent.postMessage({ type: "zaisma:milestone", milestoneName: milestoneName }, config.site);
  }
  var milestones = { reach: reachMilestone };

  /*
   * Items (zaisma.d.ts: Zaisma.items): what the player owns comes from their pass (owned_item_names), so it
   * needs no call of its own and matches what the game's server sees; what's for sale comes from Zaisma rooms,
   * priced in the player's currency by their country.
   */
  function passClaimsOf(pass) {
    try {
      var body = pass.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      var bytes = Uint8Array.from(atob(body), function (character) { return character.charCodeAt(0); });
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch (error) {
      return {};
    }
  }
  function ownedItems() {
    return getPass().then(function (mine) {
      var names = passClaimsOf(mine.pass).owned_item_names;
      return Array.isArray(names) ? names.slice() : [];
    });
  }
  function ownsItem(itemName) {
    if (typeof itemName !== "string" || !itemName) return Promise.reject(codedError("bad_item_name", "itemName isn't an item's name, like \"revive\": list_items names the game's items."));
    return ownedItems().then(function (names) { return names.indexOf(itemName) !== -1; });
  }
  function listItems() {
    if (!config.rooms) return Promise.reject(notOnZaisma("Items for sale come from Zaisma, so they list only in games played on Zaisma."));
    var listed = fetch(config.rooms + "/v1/items/" + config.game + (config.tester ? "?tester=" + config.tester : "")).then(answered, requestFailed);
    // Whether the player owns each comes from their pass; without one (not checked yet), none are owned.
    var owned = ownedItems().catch(function () { return []; });
    return Promise.all([listed, owned]).then(function (both) {
      return both[0].items.map(function (forSale) {
        return { itemName: forSale.itemName, title: forSale.title, description: forSale.description, itemKind: forSale.itemKind, itemCategory: forSale.itemCategory, priceMinorUnits: forSale.priceMinorUnits, currencyCode: forSale.currencyCode, priceText: forSale.priceText, isOwned: both[1].indexOf(forSale.itemName) !== -1 };
      });
    });
  }

  /*
   * Buying through Zaisma's buy sheet: on the game's zaisma.com page the sheet slides up over the game, which keeps
   * running; on the developer's own site a zaisma.com window opens. Every player outcome resolves (bought,
   * cancelled, failed); only a developer's mistake rejects. After a buy, the next pass owns the item at once.
   */
  // What a buy rejects with: the developer's mistakes and a page that couldn't be reached.
  var BUY_ERROR_CODES = ["needs_player_tap", "bad_item_name", "no_item", "no_game", "not_for_sale", "stripe_not_connected", "stripe_cannot_take_payments", "bad_item_count", "bad_game_account_id", "request_failed"];
  var BUY_WINDOW_WIDTH_PX = 480;
  var BUY_WINDOW_HEIGHT_PX = 720;
  var buyRequestCount = 0;
  var buyWaiters = {};
  var itemsEvents = new Emitter(ITEMS_EVENTS, "Zaisma.items has");

  window.addEventListener("message", function (event) {
    if (!event.data || event.data.type !== "zaisma:buy") return;
    var waiter = buyWaiters[event.data.requestNumber];
    // From the page around the game, or the buy window this tab opened: never anyone else.
    if (!waiter || event.origin !== waiter.origin || event.source !== waiter.source) return;
    if (event.data.status === "open") {
      waiter.isOpen = true;
      clearTimeout(waiter.timer);
      itemsEvents._emit("sheetOpen", { itemName: waiter.itemName });
      return;
    }
    delete buyWaiters[event.data.requestNumber];
    clearTimeout(waiter.timer);
    clearInterval(waiter.closedCheck);
    if (waiter.isOpen) itemsEvents._emit("sheetClose", { itemName: waiter.itemName });
    if (event.data.status === "error") {
      var code = BUY_ERROR_CODES.indexOf(event.data.code) === -1 ? "request_failed" : event.data.code;
      var errorText = typeof event.data.message === "string" ? event.data.message : "Zaisma didn't answer, so check the connection and try again.";
      return waiter.reject(codedError(code, typeof event.data.fix === "string" && event.data.fix ? errorText + " " + event.data.fix : errorText));
    }
    var status = event.data.status === "bought" || event.data.status === "failed" ? event.data.status : "cancelled";
    var purchase = status !== "cancelled" && event.data.purchase && typeof event.data.purchase === "object" ? purchaseFromSheet(event.data.purchase) : null;
    if (status !== "bought") return waiter.resolve({ status: status, purchase: purchase });
    // A fresh pass, so items.owns and the pass the game's servers get say it's owned now.
    try { sessionStorage.removeItem(passKey); } catch (storageError) { /* fine */ }
    passPromise = null;
    if (purchase) purchaseMade(purchase);
    waiter.resolve({ status: "bought", purchase: purchase });
  });

  /** The sheet's purchase (the developer API's snake_case) as the camelCase Purchase the purchase event hands over; receipt "" while there's none (a payment that never completed). */
  function purchaseFromSheet(purchase) {
    return {
      id: purchase.id,
      itemName: purchase.item_name,
      itemKind: purchase.item_kind,
      itemCount: purchase.item_count,
      purchaseSource: purchase.purchase_source,
      purchaseStatus: purchase.purchase_status,
      gameAccountId: purchase.game_account_id === undefined ? null : purchase.game_account_id,
      paidMinorUnits: purchase.paid_minor_units === undefined ? null : purchase.paid_minor_units,
      currencyCode: purchase.currency_code === undefined ? null : purchase.currency_code,
      purchasedAt: purchase.purchased_at === undefined ? null : purchase.purchased_at,
      refundedAt: purchase.refunded_at === undefined ? null : purchase.refunded_at,
      receipt: typeof purchase.receipt === "string" ? purchase.receipt : ""
    };
  }

  /** Buy an item through Zaisma's buy sheet (zaisma.d.ts: Zaisma.items.buy). */
  function buyItem(itemName, buyOptions) {
    var refused = unknownOption(buyOptions, BUY_OPTIONS, "Zaisma.items.buy");
    if (refused) return Promise.reject(refused);
    buyOptions = buyOptions || {};
    if (typeof itemName !== "string" || !itemName) return Promise.reject(codedError("bad_item_name", "itemName isn't an item's name, like \"revive\": list_items names the game's items."));
    var itemCount = buyOptions.itemCount === undefined ? 1 : buyOptions.itemCount;
    if (typeof itemCount !== "number" || itemCount % 1 !== 0 || itemCount < 1) return Promise.reject(codedError("bad_item_count", "itemCount is a whole number from 1, and 1 for a permanent item."));
    var gameAccountId = buyOptions.gameAccountId === undefined ? null : buyOptions.gameAccountId;
    if (gameAccountId !== null && (typeof gameAccountId !== "string" || gameAccountId.length > 200)) return Promise.reject(codedError("bad_game_account_id", "gameAccountId is your game's own account ID for the player, text of up to 200 characters, or null."));
    var ownedCount = buyOptions.ownedCount === undefined ? null : buyOptions.ownedCount;
    if (ownedCount !== null && (typeof ownedCount !== "number" || ownedCount % 1 !== 0 || ownedCount < 0)) return Promise.reject(codedError("bad_owned_count", "ownedCount is how many of this item the player already has in your game, a whole number from 0, or null."));
    // Only right after the player tapped or pressed a key in the game, so a sheet never opens by itself.
    if (navigator.userActivation && !navigator.userActivation.isActive) return Promise.reject(codedError("needs_player_tap", "The buy sheet opens only right after the player taps or presses a key in the game: call Zaisma.items.buy from that tap's handler."));
    if (!config.game) return Promise.reject(notOnZaisma("Buying goes through Zaisma's buy sheet, so the game needs its Zaisma link name."));
    var requestNumber = ++buyRequestCount;
    var message = { type: "zaisma:buy", requestNumber: requestNumber, itemName: itemName, itemCount: itemCount, gameAccountId: gameAccountId, ownedCount: ownedCount };
    return new Promise(function (resolve, reject) {
      var waiter = { resolve: resolve, reject: reject, isOpen: false, itemName: itemName };
      if (config.site && window.parent !== window) {
        waiter.origin = config.site;
        waiter.source = window.parent;
        // The page answers "open" at once; no answer means no Zaisma page is around the game.
        waiter.timer = setTimeout(function () {
          if (waiter.isOpen) return;
          delete buyWaiters[requestNumber];
          reject(notOnZaisma("No Zaisma page answered: the buy sheet opens when the game is played on its zaisma.com page."));
        }, 3000);
        buyWaiters[requestNumber] = waiter;
        window.parent.postMessage(message, config.site);
        return;
      }
      // On the developer's own site: a zaisma.com window, which answers this page if its address is one the developer registered.
      var site = config.site || "https://zaisma.com";
      var query = "?item_count=" + itemCount + "&request_number=" + requestNumber + (gameAccountId === null ? "" : "&game_account_id=" + encodeURIComponent(gameAccountId)) + (ownedCount === null ? "" : "&owned_count=" + ownedCount);
      var opened = window.open(site + "/buy/" + encodeURIComponent(config.game) + "/" + encodeURIComponent(itemName) + query, "zaisma-buy", "popup,width=" + BUY_WINDOW_WIDTH_PX + ",height=" + BUY_WINDOW_HEIGHT_PX);
      if (!opened) return reject(codedError("needs_player_tap", "The browser didn't open the buy window: call Zaisma.items.buy from the tap's handler itself."));
      waiter.origin = new URL(site).origin;
      waiter.source = opened;
      // A window the player closed is a cancel; the purchase, if it went through, still shows in the next pass.
      waiter.closedCheck = setInterval(function () {
        if (!opened.closed) return;
        clearInterval(waiter.closedCheck);
        if (!buyWaiters[requestNumber]) return;
        delete buyWaiters[requestNumber];
        if (waiter.isOpen) itemsEvents._emit("sheetClose", { itemName: itemName });
        resolve({ status: "cancelled", purchase: null });
      }, 500);
      buyWaiters[requestNumber] = waiter;
    });
  }

  /*
   * Purchases on their way to the game (purchase_delivery in the game's purchase settings, given in config):
   * with "game", the game hears "purchase" and "refund" here and marks each handled, so it comes once; with
   * "game_server", the rooms the game is in get it (zaisma:purchase) and their game server's onPurchase takes
   * it; with "own_server", the game sends the receipt to its own server its own way.
   */
  var heardPurchaseIds = {}; // "<purchase id> purchase|refund" -> true, so this page hands each over once
  var isLookingForPurchases = false;

  /** The player's purchases the game hasn't marked handled yet, oldest first, at most 50 at a time. */
  function unhandledPurchases() {
    if (!config.rooms) return Promise.reject(notOnZaisma("Purchases come from Zaisma, so they work only in games played on Zaisma."));
    return getPass().then(function (mine) {
      return post("/v1/items/unhandled", { gameSlug: config.game, pass: mine.pass });
    }).then(function (answer) { return answer.purchases; });
  }
  function markPurchaseHandled(purchaseId) {
    if (typeof purchaseId !== "string" || purchaseId.indexOf("purchase_") !== 0 || purchaseId.length > 80) return Promise.reject(codedError("bad_purchase_id", "purchaseId isn't a purchase's ID, like \"purchase_8f2k1x\": it's the id of the purchase \"purchase\" or \"refund\" gave the game."));
    if (!config.rooms) return Promise.reject(notOnZaisma("Purchases come from Zaisma, so they work only in games played on Zaisma."));
    return getPass().then(function (mine) {
      return post("/v1/items/handled", { gameSlug: config.game, pass: mine.pass, purchaseId: purchaseId });
    }).then(function () { return undefined; });
  }
  /** Hand the game what's waiting for it, each purchase to "purchase" and each one taken back to "refund", once a page. */
  function tellGame(purchases) {
    purchases.forEach(function (purchase) {
      var event = purchase.purchaseStatus === "completed" ? "purchase" : "refund";
      var key = purchase.id + " " + event;
      if (heardPurchaseIds[key] || !(itemsEvents._on[event] || []).length) return;
      heardPurchaseIds[key] = true;
      itemsEvents._emit(event, purchase);
    });
  }
  /** With "game" delivery, look for waiting purchases once the game listens, and again after each purchase. */
  function lookForPurchases() {
    if (config.purchaseDelivery !== "game" || !config.rooms || isLookingForPurchases) return;
    isLookingForPurchases = true;
    // After this turn, so a game that listens to both events in a row gets both.
    Promise.resolve().then(unhandledPurchases).then(tellGame, function (error) {
      console.error(error);
    }).then(function () { isLookingForPurchases = false; });
  }
  /**
   * A purchase the buy sheet just completed (Zaisma.items.buy answered "bought"): to the game's own events,
   * or to the game server in each room the game is in, which marks it handled itself.
   */
  function purchaseMade(purchase) {
    if (config.purchaseDelivery === "game") return lookForPurchases();
    if (config.purchaseDelivery !== "game_server") return;
    joined.forEach(function (room) {
      if (!room._done) room._say({ type: "zaisma:purchase", purchaseId: purchase.id, receipt: purchase.receipt });
    });
  }

  var items = {
    owns: ownsItem,
    owned: ownedItems,
    list: listItems,
    buy: buyItem,
    unhandled: unhandledPurchases,
    markHandled: markPurchaseHandled,
    on: function (event, listener) {
      itemsEvents.on(event, listener);
      lookForPurchases();
      return items;
    },
    off: function (event, listener) {
      itemsEvents.off(event, listener);
      return items;
    },
  };

  /*
   * Avatar items (zaisma.d.ts: Zaisma.avatarItems): what a player earns in this game and wears on their avatar in every
   * game on Zaisma, this game credited beside it. Only accounts own them: nothing of a guest is kept. The page is the
   * player's own browser, so it grants only an item whose developer switched page grants on for it; a game server or
   * the developer's own server grants the rest.
   */
  var AVATAR_ITEM_NAME = /^[a-z0-9][a-z0-9_-]{0,39}$/;
  function avatarItemOf(given) {
    return { id: given.id, itemName: given.itemName, label: given.label, slotName: given.slotName, partItemName: given.partItemName, mainColor: given.mainColor, accentColor: given.accentColor };
  }
  function ownedAvatarItems() {
    if (!config.rooms) return Promise.reject(notOnZaisma("Avatar items are kept by Zaisma, so they work only in games played on Zaisma."));
    return getPass().then(function (mine) {
      if (mine.kind !== "account") return [];
      return post("/v1/avatar-items/owned", { gameSlug: config.game, pass: mine.pass }).then(function (answer) { return answer.avatarItems.map(avatarItemOf); });
    });
  }
  function grantAvatarItem(itemName) {
    if (typeof itemName !== "string" || !AVATAR_ITEM_NAME.test(itemName)) return Promise.reject(codedError("bad_avatar_item_name", "itemName isn't an avatar item's name, like \"dragon_slayer_cape\": list_avatar_items names the game's avatar items."));
    if (!config.rooms) return Promise.reject(notOnZaisma("Avatar items are kept by Zaisma, so they work only in games played on Zaisma."));
    return getPass().then(function (mine) {
      if (mine.kind !== "account") throw codedError("account_needed", "Avatar items are kept by players signed in to Zaisma: show what they earned with Zaisma.avatarItems.showEarned, which offers signing in, then grant it again.");
      return post("/v1/avatar-items/grant", { gameSlug: config.game, pass: mine.pass, itemName: itemName });
    }).then(function (answer) {
      return { avatarItem: avatarItemOf(answer.avatarItem), isAlreadyOwned: answer.isAlreadyOwned === true };
    });
  }

  /** The "You earned" card, in the Steel look, over the top of the game: one at a time. Games can restyle #zaisma-avatar-item-earned. */
  var EARNED_SHOWN_MS = 6000;
  var earnedCard = null;
  function showEarned(avatarItem) {
    if (!avatarItem || typeof avatarItem.label !== "string" || !avatarItem.label) return Promise.reject(codedError("bad_avatar_item", "showEarned needs the avatar item, as Zaisma.avatarItems.grant answers it, or at least { label }."));
    var kind = config.rooms ? getPass().then(function (mine) { return mine.kind; }, function () { return null; }) : Promise.resolve(null);
    return kind.then(function (playerKind) {
      return new Promise(function (resolve) {
        if (earnedCard) earnedCard.close(false);
        var isGuest = playerKind === "guest" && Boolean(config.site) && window.parent !== window;
        var card = document.createElement("div");
        card.id = "zaisma-avatar-item-earned";
        card.setAttribute("role", "status");
        card.style.cssText = "position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;display:flex;gap:14px;align-items:center;max-width:calc(100vw - 32px);box-sizing:border-box;padding:12px 14px;font:15px/1.4 system-ui,-apple-system,sans-serif;color:#eceef0;background:linear-gradient(180deg,#262a31,#1b1e23);box-shadow:inset 1px 1px 0 rgba(255,255,255,.09),inset -1px -1px 0 rgba(0,0,0,.7),0 14px 32px rgba(0,0,0,.42);clip-path:polygon(0 0,calc(100% - 14px) 0,100% 14px,100% 100%,0 100%)";
        var text = document.createElement("div");
        var title = document.createElement("strong");
        title.textContent = (isGuest ? "Earned: " : "You earned ") + avatarItem.label;
        var note = document.createElement("div");
        note.textContent = isGuest ? "Sign in to keep it and wear it on your avatar in every game." : "Wear it on your avatar in every game on Zaisma.";
        note.style.cssText = "color:#969ba4;font-size:13px";
        text.append(title, note);
        card.append(text);
        var timer = null;
        var shown = {
          close: function (isSignedIn) {
            if (earnedCard !== shown) return;
            earnedCard = null;
            clearTimeout(timer);
            card.remove();
            resolve({ isSignedIn: isSignedIn });
          },
        };
        if (isGuest) {
          var signInButton = document.createElement("button");
          signInButton.type = "button";
          signInButton.textContent = "Sign in";
          signInButton.style.cssText = "font:inherit;font-size:13px;font-weight:600;min-height:36px;padding:0 14px;border:0;background:linear-gradient(180deg,#eef0f2 0%,#b9bcc1 46%,#7d8086 100%);box-shadow:inset 1px 1px 0 #fff,inset -1px -1px 0 #000;clip-path:polygon(0 0,calc(100% - 7px) 0,100% 7px,100% 100%,0 100%);color:#0b0b0c;cursor:pointer;flex:none";
          signInButton.onclick = function () {
            clearTimeout(timer);
            signIn().then(function () { shown.close(true); }, function () { shown.close(false); });
          };
          card.append(signInButton);
        }
        earnedCard = shown;
        document.body.appendChild(card);
        timer = setTimeout(function () { shown.close(false); }, isGuest ? EARNED_SHOWN_MS * 2 : EARNED_SHOWN_MS);
      });
    });
  }

  var avatarItems = { owned: ownedAvatarItems, grant: grantAvatarItem, showEarned: showEarned };

  /*
   * Achievements (zaisma.d.ts: Zaisma.achievements): what can be achieved in this game, kept on the player's Zaisma profile.
   * Zaisma shows its own card as one is awarded, whoever awards it, so nothing is drawn here. The page is the player's own
   * browser, so it awards only one whose developer switched page awards on for it.
   */
  var ACHIEVEMENT_NAME = /^[a-z0-9][a-z0-9_-]{0,39}$/, ACHIEVEMENTS_NOT_HERE = "Achievements are kept by Zaisma, so they work only in games played on Zaisma.";
  function achievementOf(given) {
    return { id: given.id, achievementName: given.achievementName, title: given.title, description: given.description, earnedPct: given.earnedPct, isRare: given.isRare };
  }
  var achievements = {
    list: function () {
      if (!config.rooms) return Promise.reject(notOnZaisma(ACHIEVEMENTS_NOT_HERE));
      return getPass().then(function (mine) { return post("/v1/achievements/list", { gameSlug: config.game, pass: mine.pass }); }).then(function (answer) {
        return answer.achievements.map(function (given) {
          var listed = achievementOf(given);
          listed.imageUrl = given.imageUrl; listed.isSecret = given.isSecret; listed.isEarned = given.isEarned; listed.earnedAt = given.earnedAt;
          return listed;
        });
      });
    },
    award: function (achievementName) {
      if (typeof achievementName !== "string" || !ACHIEVEMENT_NAME.test(achievementName)) return Promise.reject(codedError("bad_achievement_name", "achievementName isn't an achievement's name, like \"dragon_slayer\": list_achievements names the game's achievements."));
      if (!config.rooms) return Promise.reject(notOnZaisma(ACHIEVEMENTS_NOT_HERE));
      return getPass().then(function (mine) {
        if (mine.kind !== "account") throw codedError("account_needed", "Achievements are kept by players signed in to Zaisma: offer signing in with Zaisma.player.signIn, then award it again.");
        return post("/v1/achievements/award", { gameSlug: config.game, pass: mine.pass, achievementName: achievementName });
      }).then(function (answer) { return { achievement: achievementOf(answer.achievement), isAlreadyEarned: answer.isAlreadyEarned === true }; });
    },
  };

  /*
   * A version the developer published "now", for a game that isn't in a match (single-player, or a menu):
   * the page beside it notices, and a game listening switches when it says (update.apply()); otherwise the
   * page offers Update beside the game. Never forced. Matches hear it from their room ("versionUpdate").
   */
  var versionsEvents = new Emitter(VERSIONS_EVENTS, "Zaisma.versions has");
  var versions = {
    on: function (event, listener) {
      versionsEvents.on(event, listener);
      return versions;
    },
    off: function (event, listener) {
      versionsEvents.off(event, listener);
      return versions;
    },
  };
  if (config.site && window.parent !== window) {
    // Which version this tab runs, so the page knows when a newer one is out.
    if (config.version) window.parent.postMessage({ type: "zaisma:version", versionId: config.version }, config.site);
    window.addEventListener("message", function (event) {
      if (event.origin !== config.site || event.source !== window.parent || !event.data || event.data.type !== "zaisma:version-ready") return;
      var isHandled = (versionsEvents._on.update || []).length > 0;
      if (isHandled) {
        versionsEvents._emit("update", {
          versionId: event.data.versionId,
          apply: function () { window.parent.postMessage({ type: "zaisma:reload", code: null }, config.site); },
        });
      }
      window.parent.postMessage({ type: "zaisma:version-ready", versionId: event.data.versionId, isHandled: isHandled }, config.site);
    });
  }

  /*
   * Whether Zaisma's page covers the game: "sheet" while one of its sheets is open over it (buying, Players, Report), "card" while one of
   * its cards is over the game's corner, null otherwise, and always null outside Zaisma's page. The page says so whenever it changes
   * (zaisma:covered), and only the page is heard. A game can pause while a sheet covers it.
   */
  var pageEvents = new Emitter(PAGE_EVENTS, "Zaisma.page has");
  var coveredBy = null;
  /*
   * The game's two calls on Zaisma's page (zaisma.d.ts: Zaisma.page.openPlayerCard, Zaisma.page.leave). A game owns everything inside itself, so its own
   * scoreboard's Card button and its own menu's Leave are its; Zaisma only draws the card (with Block and Report always in it) and takes the player out.
   * Off Zaisma (the developer's own site, a local test without a page) there's no page to answer: each says so, and the game does what it does there.
   */
  var MAXIMUM_PLAYER_ID_CHARACTER_COUNT = 60;
  function openPlayerCard(playerId) {
    if (typeof playerId !== "string" || !playerId || playerId.length > MAXIMUM_PLAYER_ID_CHARACTER_COUNT) return Promise.reject(codedError("bad_player_id", "openPlayerCard takes the player's id, as room.players lists it."));
    if (!config.site || window.parent === window) return Promise.reject(notOnZaisma("Zaisma's player card opens when the game is played on its zaisma.com page."));
    window.parent.postMessage({ type: "zaisma:open-player-card", playerId: playerId }, config.site);
    return Promise.resolve();
  }
  function leave() {
    if (!config.site || window.parent === window) return Promise.reject(notOnZaisma("Leaving through Zaisma works when the game is played on its zaisma.com page."));
    window.parent.postMessage({ type: "zaisma:leave" }, config.site);
    return Promise.resolve();
  }
  /*
   * The game view (zaisma.d.ts: Zaisma.page.setGameView): what Zaisma does so play feels like an app, each on until the game turns it off. The frame's
   * own (zoom, text selection, the browser's menu, page scrolling, shortcuts, dragging) are Zaisma's game-view.js in this same frame, told by the zaisma:game-view event; the page's (full
   * screen, the keyboard held for the game, the screen kept awake, the leave check) by the page. Off Zaisma there's nothing to turn off, so it resolves and does nothing.
   */
  var GAME_VIEW_NAMES = ["fullScreenEnabled", "screenAwakeEnabled", "leaveCheckEnabled", "zoomEnabled", "textSelectionEnabled", "browserMenuEnabled", "pageScrollEnabled", "browserShortcutsEnabled", "dragEnabled", "keyboardFocusEnabled", "markMomentEnabled"];
  function setGameView(changes) {
    var unknown = changes === undefined || changes === null ? codedError("unknown_option", "setGameView takes an object, like { zoomEnabled: true }. It takes: " + GAME_VIEW_NAMES.join(", ") + ".") : unknownOption(changes, GAME_VIEW_NAMES, "setGameView");
    if (unknown) return Promise.reject(unknown);
    var view = {};
    var names = Object.keys(changes);
    for (var i = 0; i < names.length; i++) {
      if (typeof changes[names[i]] !== "boolean") return Promise.reject(codedError("bad_game_view", names[i] + " is " + JSON.stringify(changes[names[i]]) + ". Give true or false."));
      view[names[i]] = changes[names[i]];
    }
    if (!config.site || window.parent === window) return Promise.resolve();
    window.dispatchEvent(new CustomEvent("zaisma:game-view", { detail: view }));
    window.parent.postMessage({ type: "zaisma:game-view", gameView: view }, config.site);
    return Promise.resolve();
  }
  /*
   * Feedback from inside the game (zaisma.d.ts: Zaisma.page.openFeedback, Zaisma.page.setFeedbackContext). A game's own menu opens Zaisma's feedback
   * sheet beside the game, right after the player's own press, and says where the player is: up to 8 short facts, kept until changed. The game never
   * reads what the player sent or who they are; it hears only whether they sent it.
   */
  var FEEDBACK_CONTEXT_LIMITS = { maximumFactCount: 8, maximumNameCharacterCount: 40, maximumValueCharacterCount: 100 };
  var feedbackWaiting = null;
  function feedbackContextProblem(gameContext, callName) {
    if (gameContext === undefined) return null;
    if (gameContext === null || typeof gameContext !== "object" || Array.isArray(gameContext)) return codedError("bad_game_context", callName + " takes gameContext as an object of short facts, like { level: \"3\", area: \"Docks\" }.");
    var names = Object.keys(gameContext);
    if (names.length > FEEDBACK_CONTEXT_LIMITS.maximumFactCount) return codedError("bad_game_context", "gameContext has " + names.length + " facts; it takes up to " + FEEDBACK_CONTEXT_LIMITS.maximumFactCount + ".");
    for (var i = 0; i < names.length; i++) {
      var factValue = gameContext[names[i]];
      if (!names[i] || names[i].length > FEEDBACK_CONTEXT_LIMITS.maximumNameCharacterCount) return codedError("bad_game_context", "A gameContext name is 1 to " + FEEDBACK_CONTEXT_LIMITS.maximumNameCharacterCount + " characters.");
      if (typeof factValue !== "string" && typeof factValue !== "number" && typeof factValue !== "boolean") return codedError("bad_game_context", "gameContext." + names[i] + " is " + JSON.stringify(factValue) + ". Give a string, number or true or false.");
      if (String(factValue).length > FEEDBACK_CONTEXT_LIMITS.maximumValueCharacterCount) return codedError("bad_game_context", "gameContext." + names[i] + " is longer than " + FEEDBACK_CONTEXT_LIMITS.maximumValueCharacterCount + " characters.");
    }
    return null;
  }
  function setFeedbackContext(gameContext) {
    var problem = gameContext === undefined ? codedError("bad_game_context", "setFeedbackContext takes an object of short facts, like { level: \"3\" }; {} clears them.") : feedbackContextProblem(gameContext, "setFeedbackContext");
    if (problem) return Promise.reject(problem);
    if (!config.site || window.parent === window) return Promise.resolve();
    window.parent.postMessage({ type: "zaisma:feedback-context", gameContext: gameContext }, config.site);
    return Promise.resolve();
  }
  function openFeedback(options) {
    var unknown = options === undefined ? null : options === null || typeof options !== "object" ? codedError("unknown_option", "openFeedback takes an object, like { gameContext: { level: \"3\" } }, or nothing.") : unknownOption(options, ["gameContext"], "openFeedback");
    if (unknown) return Promise.reject(unknown);
    var problem = feedbackContextProblem(options && options.gameContext, "openFeedback");
    if (problem) return Promise.reject(problem);
    if (!config.site || window.parent === window) return Promise.reject(notOnZaisma("Zaisma's feedback sheet opens when the game is played on its zaisma.com page."));
    if (feedbackWaiting) feedbackWaiting.reject(codedError("feedback_not_sent", "Another openFeedback took its place."));
    return new Promise(function (resolve, reject) {
      var waiting = { resolve: resolve, reject: reject, isOpened: false };
      feedbackWaiting = waiting;
      // The page opens it only right after the player's own press: without one it says nothing, and this gives up.
      setTimeout(function () {
        if (feedbackWaiting === waiting && !waiting.isOpened) { feedbackWaiting = null; reject(codedError("feedback_not_opened", "Zaisma opens the feedback sheet only right after the player's own press: call openFeedback from your menu's click or key handler.")); }
      }, 1500);
      window.parent.postMessage({ type: "zaisma:open-feedback", gameContext: options && options.gameContext }, config.site);
    });
  }
  if (config.site && window.parent !== window) {
    window.addEventListener("message", function (event) {
      if (event.origin !== config.site || event.source !== window.parent || !event.data || !feedbackWaiting) return;
      if (event.data.type === "zaisma:feedback-opened") feedbackWaiting.isOpened = true;
      if (event.data.type !== "zaisma:feedback-done") return;
      var waiting = feedbackWaiting;
      feedbackWaiting = null;
      if (event.data.isSent === true) waiting.resolve();
      else waiting.reject(codedError("feedback_not_sent", "The player closed the feedback sheet without sending it."));
    });
  }
  // ---- Why the page loaded: a version update's reload, the player's own, or neither; and the rooms it was in ----
  var PAGE_ROOMS_KEY = "zaisma:page-rooms";
  var PAGE_RELOAD_KEY = "zaisma:page-reload";
  /** How old the word that a version update reloads the page may be when it loads, and still be why. */
  var RELOAD_WORD_MS = 60000;
  var pageLoad = (function () {
    var loaded = { reloadReason: null, previousRooms: [], heldKeys: [] };
    try {
      var told = JSON.parse(sessionStorage.getItem(PAGE_RELOAD_KEY) || "null");
      var kept = JSON.parse(sessionStorage.getItem(PAGE_ROOMS_KEY) || "[]");
      sessionStorage.removeItem(PAGE_RELOAD_KEY);
      sessionStorage.setItem(PAGE_ROOMS_KEY, "[]");
      var navigation = typeof performance === "object" && performance.getEntriesByType ? performance.getEntriesByType("navigation")[0] : null;
      // Each room as it was kept: { roomCode, labels } (or a bare code, as an older load kept it).
      var roomsOf = function (given) {
        if (!Array.isArray(given)) return [];
        return given
          .map(function (each) { return typeof each === "string" ? { roomCode: each, labels: {} } : each && typeof each === "object" ? { roomCode: each.roomCode, labels: each.labels && typeof each.labels === "object" && !Array.isArray(each.labels) ? each.labels : {} } : null; })
          .filter(function (each) { return each && typeof each.roomCode === "string" && ROOM_CODE.test(each.roomCode); })
          .slice(0, 8);
      };
      if (told && told.reason === "version_update" && typeof told.atMs === "number" && Date.now() - told.atMs < RELOAD_WORD_MS) loaded = { reloadReason: "version_update", previousRooms: roomsOf(told.rooms || told.roomCodes), heldKeys: Array.isArray(told.heldKeys) ? told.heldKeys : [] };
      else if (navigation && navigation.type === "reload") loaded = { reloadReason: "player", previousRooms: roomsOf(kept), heldKeys: [] };
    } catch (error) {
      // No storage (a blocked third-party frame): nothing is known of before.
    }
    return loaded;
  })();
  /** The rooms this page is in now, in the order joined, each with its labels as the room has them, kept for the next load to read. */
  var pageRooms = [];
  function notePageRoom(code, isIn, labels) {
    if (!code) return;
    var roomIndex = -1;
    pageRooms.forEach(function (each, eachIndex) { if (each.roomCode === code) roomIndex = eachIndex; });
    var kept = { roomCode: code, labels: labels && typeof labels === "object" ? JSON.parse(JSON.stringify(labels)) : {} };
    if (isIn && roomIndex === -1) pageRooms.push(kept);
    else if (isIn) pageRooms[roomIndex] = kept;
    else if (roomIndex !== -1) pageRooms.splice(roomIndex, 1);
    try { sessionStorage.setItem(PAGE_ROOMS_KEY, JSON.stringify(pageRooms)); } catch (error) { /* no storage */ }
  }
  /*
   * The keys the player holds, so one held through a version update's reload still counts in the reloaded game: while
   * it's held, the game hears it as the browser says a held key, again and again (repeat), until the game's own page
   * hears the key itself. Let go meanwhile, it's forgotten: here, and by the page that loads next.
   */
  var heldKeys = [];
  var RESUMED_KEYS_MS = 4000;
  var RESUMED_KEY_INTERVAL_MS = 100;
  function forgetKey(code) {
    heldKeys = heldKeys.filter(function (key) { return key.code !== code; });
  }
  (function () {
    if (typeof window.addEventListener !== "function" || typeof KeyboardEvent !== "function") return;
    var resumed = pageLoad.heldKeys.filter(function (key) { return key && typeof key.code === "string" && typeof key.key === "string"; }).slice(0, 8);
    var dropResumed = function (code) { resumed = resumed.filter(function (key) { return key.code !== code; }); };
    var isReloadingNow = function () { try { return sessionStorage.getItem(PAGE_RELOAD_KEY) !== null; } catch (error) { return false; } };
    window.addEventListener("keydown", function (event) {
      if (!event.isTrusted || !event.code) return;
      dropResumed(event.code);
      forgetKey(event.code);
      heldKeys.push({ code: event.code, key: event.key, keyCode: event.keyCode, location: event.location });
    }, true);
    window.addEventListener("keyup", function (event) {
      if (!event.isTrusted) return;
      dropResumed(event.code);
      forgetKey(event.code);
      // A Mac says nothing of a key let go while Cmd is held: letting go of Cmd lets go of them all.
      if (event.key === "Meta") { heldKeys = []; resumed = []; }
      if (isReloadingNow()) notePageReloadingForVersion();
    }, true);
    window.addEventListener("blur", function () { heldKeys = []; resumed = []; });
    if (!resumed.length) return;
    var endsAtMs = Date.now() + RESUMED_KEYS_MS;
    heldKeys = resumed.slice();
    var resuming = setInterval(function () {
      if (!resumed.length || Date.now() > endsAtMs) return clearInterval(resuming);
      var target = document.activeElement || document.body;
      if (!target || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable) return;
      resumed.forEach(function (key) {
        var event = new KeyboardEvent("keydown", { code: key.code, key: key.key, keyCode: key.keyCode, which: key.keyCode, location: key.location, repeat: true, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
      });
    }, RESUMED_KEY_INTERVAL_MS);
  })();
  /** A version update is about to reload the page: the next load says so, with every room it was in. */
  function notePageReloadingForVersion() {
    try { sessionStorage.setItem(PAGE_RELOAD_KEY, JSON.stringify({ reason: "version_update", atMs: Date.now(), rooms: pageRooms.slice(), heldKeys: heldKeys.slice(0, 8) })); } catch (error) { /* no storage */ }
  }

  /*
   * The safe area, for a game that draws its own interface on a canvas: how far the notch, the clock and the home bar reach into the game. On Zaisma the
   * page says it (game-view.js puts it in --zaisma-safe-area-*); anywhere else it's the browser's own env(safe-area-inset-*).
   */
  var safeArea = null, safeAreaRuler = null;
  function measureSafeArea() {
    if (!document.documentElement || !document.createElement) return { topPx: 0, rightPx: 0, bottomPx: 0, leftPx: 0 };
    if (!safeAreaRuler) {
      safeAreaRuler = document.createElement("div");
      safeAreaRuler.style.cssText = "position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;padding:" + ["top", "right", "bottom", "left"].map(function (side) { return "var(--zaisma-safe-area-" + side + ", env(safe-area-inset-" + side + ", 0px))"; }).join(" ");
    }
    if (!safeAreaRuler.isConnected) document.documentElement.appendChild(safeAreaRuler);
    var ruler = window.getComputedStyle(safeAreaRuler);
    var sidePx = function (padding) { return Math.round(parseFloat(padding)) || 0; };
    return { topPx: sidePx(ruler.paddingTop), rightPx: sidePx(ruler.paddingRight), bottomPx: sidePx(ruler.paddingBottom), leftPx: sidePx(ruler.paddingLeft) };
  }
  function readSafeArea() {
    if (!safeArea) {
      safeArea = measureSafeArea();
      window.addEventListener("zaisma:safe-area", hearSafeArea);
      window.addEventListener("resize", hearSafeArea);
      window.addEventListener("orientationchange", function () { setTimeout(hearSafeArea, 400); });
    }
    return safeArea;
  }
  function hearSafeArea() {
    var now = measureSafeArea();
    if (now.topPx === safeArea.topPx && now.rightPx === safeArea.rightPx && now.bottomPx === safeArea.bottomPx && now.leftPx === safeArea.leftPx) return;
    safeArea = now;
    pageEvents._emit("safeArea", Object.assign({}, now));
  }

  var zaismaPage = {
    openPlayerCard: openPlayerCard,
    leave: leave,
    setGameView: setGameView,
    openFeedback: openFeedback,
    setFeedbackContext: setFeedbackContext,
    on: function (event, listener) {
      pageEvents.on(event, listener);
      if (event === "safeArea") readSafeArea();
      return zaismaPage;
    },
    off: function (event, listener) {
      pageEvents.off(event, listener);
      return zaismaPage;
    },
  };
  Object.defineProperty(zaismaPage, "coveredBy", { enumerable: true, get: function () { return coveredBy; } });
  Object.defineProperty(zaismaPage, "safeArea", { enumerable: true, get: function () { return Object.assign({}, readSafeArea()); } });
  Object.defineProperty(zaismaPage, "reloadReason", { enumerable: true, value: pageLoad.reloadReason });
  Object.defineProperty(zaismaPage, "previousRoomCodes", { enumerable: true, get: function () { return pageLoad.previousRooms.map(function (each) { return each.roomCode; }); } });
  Object.defineProperty(zaismaPage, "previousRooms", { enumerable: true, get: function () { return pageLoad.previousRooms.map(function (each) { return { roomCode: each.roomCode, labels: JSON.parse(JSON.stringify(each.labels)) }; }); } });
  if (config.site && window.parent !== window) {
    window.addEventListener("message", function (event) {
      if (event.origin !== config.site || event.source !== window.parent || !event.data || event.data.type !== "zaisma:covered") return;
      var now = event.data.coveredBy === "sheet" || event.data.coveredBy === "card" ? event.data.coveredBy : null;
      if (now === coveredBy) return;
      coveredBy = now;
      pageEvents._emit("coveredBy", now);
    });
  }

  /*
   * The player's cloud saves, for games that draw their own save screens. The game page on Zaisma holds
   * the player's session and answers (apps/site/src/saves-client.ts); the game never talks to a server.
   */
  var SAVE_COPY_ID = /^save_copy_[a-z0-9-]{1,40}$/;
  var SAVES_ERROR_CODES = ["account_needed", "bad_save_copy_id", "no_save_copy", "cloud_saves_off", "cloud_saves_not_here", "slow_down", "request_failed"];
  var savesRequestCount = 0;
  var savesWaiters = {};
  var savesEvents = new Emitter(SAVES_EVENTS, "Zaisma.saves has");

  /** An earlier version as the game gets it (SaveCopy). */
  function saveCopyOf(given) {
    return { id: given.id, savedAt: given.savedAt, copyReason: given.copyReason, sizeBytes: given.sizeBytes, isCurrentSave: given.isCurrentSave, versionId: typeof given.versionId === "string" ? given.versionId : null };
  }

  window.addEventListener("message", function (event) {
    if (!config.site || event.origin !== config.site || event.source !== window.parent || !event.data) return;
    var message = event.data;
    if (message.type === "zaisma:saves-event") {
      var given = message.event || {};
      if (message.eventName === "conflict" && given.keptSaveCopy) savesEvents._emit("conflict", { winnerKind: given.winnerKind, keptSaveCopy: saveCopyOf(given.keptSaveCopy) });
      if (message.eventName === "developerChange") savesEvents._emit("developerChange", { savedAt: given.savedAt, keptSaveCopy: given.keptSaveCopy ? saveCopyOf(given.keptSaveCopy) : null });
      return;
    }
    if (message.type !== "zaisma:saves-answer") return;
    var waiter = savesWaiters[message.requestNumber];
    if (!waiter) return;
    if (message.status === "asking") { waiter.isAsked = true; return; }
    delete savesWaiters[message.requestNumber];
    clearTimeout(waiter.timer);
    if (!message.error) return waiter.resolve(message.answer);
    var code = SAVES_ERROR_CODES.indexOf(message.error.code) === -1 ? "request_failed" : message.error.code;
    waiter.reject(codedError(code, typeof message.error.message === "string" ? message.error.message : "Zaisma didn't answer, so check the connection and try again."));
  });

  /** Ask the game page about the player's saves: its answer, or an error with a code. */
  function askSaves(request, saveCopyId) {
    if (!config.site || window.parent === window) return Promise.reject(notOnZaisma("Cloud saves work when the game is played on its zaisma.com page."));
    return new Promise(function (resolve, reject) {
      var requestNumber = ++savesRequestCount;
      var waiter = { resolve: resolve, reject: reject, isAsked: false };
      // The page answers at once that it's asking; no answer means no Zaisma page is around the game.
      waiter.timer = setTimeout(function () {
        if (waiter.isAsked) return;
        delete savesWaiters[requestNumber];
        reject(notOnZaisma("No Zaisma page answered: cloud saves work when the game is played on its zaisma.com page."));
      }, 3000);
      savesWaiters[requestNumber] = waiter;
      window.parent.postMessage({ type: "zaisma:saves-request", requestNumber: requestNumber, request: request, saveCopyId: saveCopyId }, config.site);
    });
  }
  function checkedSaveCopyId(saveCopyId) {
    return typeof saveCopyId === "string" && SAVE_COPY_ID.test(saveCopyId) ? null : codedError("bad_save_copy_id", JSON.stringify(saveCopyId) + " isn't a save copy ID: give an id from Zaisma.saves.listCopies(), like \"save_copy_k2v9q4x7m1p3w8r5t6y0\".");
  }

  var savesListened = {};
  var saves = {
    // Listening for an event tells the page, the first time for each, so it sends that event.
    on: function (event, listener) {
      savesEvents.on(event, listener);
      if (!savesListened[event] && config.site && window.parent !== window) {
        savesListened[event] = true;
        window.parent.postMessage({ type: "zaisma:saves-request", requestNumber: ++savesRequestCount, request: "listen", eventNames: [event] }, config.site);
      }
      return saves;
    },
    off: function (event, listener) {
      savesEvents.off(event, listener);
      return saves;
    },
  };
  saves.listCopies = function () {
    return askSaves("list_copies").then(function (copies) { return { saveCopies: copies.map(saveCopyOf) }; });
  };
  saves.getCopy = function (saveCopyId) {
    var problem = checkedSaveCopyId(saveCopyId);
    if (problem) return Promise.reject(problem);
    return askSaves("get_copy", saveCopyId).then(function (copy) {
      var contents = saveCopyOf(copy);
      contents.localStorageItems = copy.localStorageItems;
      contents.indexeddbDatabases = copy.indexeddbDatabases;
      return contents;
    });
  };
  saves.restoreCopy = function (saveCopyId) {
    var problem = checkedSaveCopyId(saveCopyId);
    if (problem) return Promise.reject(problem);
    return askSaves("restore_copy", saveCopyId).then(function () { return undefined; });
  };

  var joined = [];

  /*
   * Another room of this game the player picked on Zaisma's page while playing (a friend's Join, an invite): the page asks here first, so
   * the game switches rooms without reloading. The game takes it when its one live room handles moves ("move" or "moved" listeners), on
   * the same server and as the same kind of player; otherwise the page reloads the game into that room, as before.
   */
  function takePageJoin(asked) {
    if (!ROOM_CODE.test(asked.roomCode || "")) return false;
    var live = joined.filter(function (room) { return !room._done; });
    if (live.length !== 1) return false;
    var room = live[0];
    var serverUrl = typeof asked.serverUrl === "string" ? asked.serverUrl.replace(/\/+$/, "") : null;
    if ((room._serverUrl || null) !== serverUrl || room.isSpectator !== (asked.isSpectator === true)) return false;
    if (asked.roomCode === room.roomCode) return true;
    if ((room._on.move || []).length) room._emit("move", room._move({ roomCode: asked.roomCode }, true));
    else if ((room._on.moved || []).length) room._follow(asked.roomCode, true);
    else return false;
    return true;
  }
  if (config.site && window.parent !== window) {
    window.addEventListener("message", function (event) {
      var asked = event.data;
      if (event.origin !== config.site || event.source !== window.parent || !asked || asked.type !== "zaisma:join-room" || typeof asked.requestNumber !== "number") return;
      window.parent.postMessage({ type: "zaisma:join-room", requestNumber: asked.requestNumber, isTaken: takePageJoin(asked) }, config.site);
    });
  }

  // The room this tab last left and when it joined it, for its own room lists, and for the Zaisma page's (zaisma:left).
  var recent = null;
  function left(room) {
    room._closeLane();
    if (ownRoom && room._serverUrl === ownRoom.serverUrl && room.roomCode === ownRoom.roomCode) setOwnRoom(null).catch(function () { /* fine: it drops off by itself */ });
    if (room._joinedAtMs) recent = { roomCode: room.roomCode, leftAtMs: Date.now(), joinedAtMs: room._joinedAtMs };
    room._joinedAtMs = 0;
    room._quality.over(false);
    room._quality.tell();
    if (config.site && window.parent !== window) window.parent.postMessage({ type: "zaisma:left", code: room.roomCode }, config.site);
  }

  /*
   * Players who walk away. Honest clients do the fast part: ping so a dead connection
   * comes back by itself, say "Still there?" after a while without input and tell the room the answer,
   * say when the game is hidden, and say goodbye as the page goes. The room keeps its own slower checks.
   */
  var PING_MS = 25000;
  var PONG_MS = 15000;
  // A ticking room probes every probeIntervalSec, so this long without a word from it means the connection is gone.
  var SILENCE_MS = 8000;
  var ASK_MS = IDLE_ANSWER_TIMEOUT_SEC * 1000;
  var lastInputAtMs = Date.now();
  var asking = null; // { untilMs, rooms } while "Still there?" is up
  var watching = null;

  var quietCheckedAtMs = Date.now();
  /**
   * Every QUIET_CHECK_MS: a room whose beats stopped, or that didn't answer a quick check, gets a connection opened beside its own.
   * A check that comes late (a busy frame) only looks: what the room sent meanwhile may still be waiting to be heard. One that
   * comes very late was held by a sleeping device or a frozen page, which often means the network changed under it.
   */
  function checkQuiet() {
    var nowMs = Date.now();
    var gapMs = nowMs - quietCheckedAtMs;
    quietCheckedAtMs = nowMs;
    if (gapMs > ASLEEP_AFTER_MS) wokeAtMs = nowMs;
    else if (gapMs > QUIET_CHECK_MS + 50 && !document.hidden) {
      if (gapMs > QUIET_CHECK_MS + 100) { heldAtMs = nowMs; heldDurationMs = gapMs - QUIET_CHECK_MS; }
      recentHolds.push({ atMs: nowMs, durationMs: gapMs - QUIET_CHECK_MS / 2 });
      if (recentHolds.length > 40) recentHolds.shift();
    }
    joined.forEach(function (room) { room._quality.pass(Math.min(gapMs, WAKE_GAP_MS)); });
    if (gapMs > WAKE_GAP_MS && !document.hidden) return awake();
    if (gapMs > QUIET_CHECK_MS * 2) return;
    joined.forEach(function (room) {
      var ws = room._ws;
      if (room._done || !ws || ws.readyState !== 1) return;
      if (room._quickCheckAtMs) {
        if (room._pongAtMs >= room._quickCheckAtMs) room._quickCheckAtMs = 0;
        else if (nowMs - room._quickCheckAtMs > QUICK_ANSWER_MS) { room._quickCheckAtMs = 0; return room._connectBeside(); }
      }
      var quietMs = room._quietMs();
      if (quietMs !== null && nowMs - room._heardAtMs > quietMs) room._connectBeside();
    });
  }
  /** The device woke, the game is shown again, the network came back or changed: every room checks its connection now, and a player who was counted away returns to their seat. */
  function awake(isNetworkChanged) {
    var nowMs = Date.now();
    joined.forEach(function (room) {
      // What the room said while nobody could hear starts from now.
      room._heardAtMs = nowMs;
      room._checkNow(isNetworkChanged === true);
      if (!document.hidden) room._return();
    });
  }
  /** The browser's own word that the network changed: back online, or another kind of network. */
  function networkChanged() {
    networkChangedAtMs = Date.now();
    awake(true);
  }

  function watch() {
    if (watching) return;
    watching = setInterval(check, 1000);
    setInterval(checkQuiet, QUIET_CHECK_MS);
    addEventListener("online", networkChanged);
    addEventListener("offline", function () { networkLostAtMs = Date.now(); });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) wokeAtMs = Date.now(); });
    // A page the browser froze (a tab in the background, a phone locked) runs again.
    document.addEventListener("resume", awake);
    if (navigator.connection && typeof navigator.connection.addEventListener === "function") navigator.connection.addEventListener("change", networkChanged);
    ["keydown", "pointerdown", "pointermove", "wheel", "touchstart"].forEach(function (type) {
      addEventListener(type, input, { capture: true, passive: true });
    });
    addEventListener("gamepadconnected", pollPads);
    pollPads();
  }

  function input() {
    lastInputAtMs = Date.now();
    if (asking) stopAsking("answered");
    joined.forEach(function (room) { room._return(); });
  }

  // Gamepads don't send events for their buttons, so they're checked every second while one is connected.
  var pads = "";
  var padTimer = null;
  function pollPads() {
    if (padTimer || !navigator.getGamepads) return;
    padTimer = setInterval(function () {
      var connected = Array.prototype.filter.call(navigator.getGamepads() || [], Boolean);
      if (!connected.length) { clearInterval(padTimer); padTimer = null; return; }
      var seen = connected.map(function (pad) {
        return pad.buttons.map(function (button) { return button.pressed ? 1 : 0; }).join("") + pad.axes.map(function (axis) { return Math.round(axis * 4); }).join(",");
      }).join("|");
      if (pads && seen !== pads) input();
      pads = seen;
    }, 1000);
  }

  function check() {
    var nowMs = Date.now();
    var due = [];
    joined.forEach(function (room) {
      var ws = room._ws;
      if (room._done || !ws || ws.readyState !== 1) return;
      // A ping that went unanswered: the connection is gone, even if the browser hasn't noticed.
      if (room._pingAtMs > room._pongAtMs && nowMs - room._pingAtMs > PONG_MS) return room._lost();
      // In a ticking room, silence. Not while the player is away or the game is hidden: the room stops probing players who walked away.
      if (room._probeIntervalSec && !room._away && !room._idleSent && !document.hidden && nowMs - room._heardAtMs > SILENCE_MS) return room._lost();
      if (nowMs - room._pingAtMs >= PING_MS) {
        room._pingAtMs = nowMs;
        room._ping();
      }
      if (room._away || room._idleSent) return;
      var idleTimeoutSec = room._idleTimeoutSec();
      if (idleTimeoutSec !== null && nowMs - lastInputAtMs >= idleTimeoutSec * 1000) due.push(room);
      // The room's own check hears from players who give input but whose game sends nothing for a while.
      var roomIdleTimeoutSec = room._checks.idleTimeoutSec;
      if (roomIdleTimeoutSec !== null && lastInputAtMs > room._sentAtMs && nowMs - room._sentAtMs > Math.min(240000, roomIdleTimeoutSec * 500)) room._say({ type: "here" });
    });
    if (asking && nowMs >= asking.untilMs) {
      var asked = asking.rooms;
      stopAsking("timed_out");
      asked.forEach(function (room) {
        if (room._done || room._away || nowMs - lastInputAtMs < ASK_MS) return;
        room._idleSent = true;
        room._say({ type: "idle" });
      });
    } else if (!asking && due.length) startAsking(due);
  }

  function startAsking(rooms) {
    asking = { untilMs: Date.now() + ASK_MS, rooms: rooms, isPageAsked: false, isShownByPage: false, pageTimer: null };
    var isOwn = false;
    rooms.forEach(function (room) {
      if ((room._on.idle || []).length) isOwn = true;
      room._emit("idle", { idleStatus: "asking", answerTimeoutSec: IDLE_ANSWER_TIMEOUT_SEC });
    });
    if (!isOwn) showStillThere();
  }

  /** The "Still there?" question is over: answered by input (idleStatus "answered"), or "timed_out" as the room hears the player went idle. */
  function stopAsking(idleStatus) {
    var asked = asking;
    asking = null;
    if (asked) {
      clearTimeout(asked.pageTimer);
      // The Zaisma page hides its card too.
      if (asked.isPageAsked) window.parent.postMessage({ type: "zaisma:still-there", untilMs: null }, config.site);
    }
    var rooms = asked ? asked.rooms : [];
    hideStillThere();
    rooms.forEach(function (room) { room._emit("idle", { idleStatus: idleStatus, answerTimeoutSec: IDLE_ANSWER_TIMEOUT_SEC }); });
  }

  /*
   * "Still there?" on a Zaisma page: the page shows it beside the game, in its own look, until the SDK says
   * the asking is over (untilMs: null), and answers "showing" at once and "here" when the player presses
   * I'm here, which counts as input. No answer within a second (a game on the developer's own site, or
   * the page's game in full screen): the game draws its own plate.
   */
  var STILL_THERE_PAGE_MS = 1000;
  function showStillThere() {
    var asked = asking;
    if (!asked || !config.site || window.parent === window) return drawStillThere();
    asked.isPageAsked = true;
    window.parent.postMessage({ type: "zaisma:still-there", untilMs: asked.untilMs }, config.site);
    asked.pageTimer = setTimeout(function () {
      if (asking === asked && !asked.isShownByPage) drawStillThere();
    }, STILL_THERE_PAGE_MS);
  }

  addEventListener("message", function (event) {
    if (!asking || !asking.isPageAsked || !config.site || event.origin !== config.site || event.source !== window.parent || !event.data || event.data.type !== "zaisma:still-there") return;
    if (event.data.status === "showing") {
      asking.isShownByPage = true;
      hideStillThere();
    } else if (event.data.status === "here") input();
  });

  /** Zaisma's small "Still there?" plate, in the Steel look, off Zaisma. It never covers the game; games can restyle #zaisma-still-there. */
  var stillTherePlate = null;
  function drawStillThere() {
    hideStillThere();
    var plate = document.createElement("div");
    stillTherePlate = plate;
    plate.id = "zaisma-still-there";
    plate.setAttribute("role", "status");
    plate.style.cssText = "position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;display:flex;gap:14px;align-items:center;max-width:calc(100vw - 32px);box-sizing:border-box;padding:12px 14px 14px;font:15px/1.4 system-ui,-apple-system,sans-serif;color:#eceef0;background:linear-gradient(180deg,#262a31,#1b1e23);box-shadow:inset 1px 1px 0 rgba(255,255,255,.09),inset -1px -1px 0 rgba(0,0,0,.7),0 14px 32px rgba(0,0,0,.42);clip-path:polygon(0 0,calc(100% - 14px) 0,100% 14px,100% 100%,0 100%)";
    var text = document.createElement("div");
    var title = document.createElement("strong");
    title.textContent = "Still there?";
    var note = document.createElement("div");
    note.textContent = "Tap or press any key to keep playing.";
    note.style.cssText = "color:#969ba4;font-size:13px";
    text.append(title, note);
    var here = document.createElement("button");
    here.type = "button";
    here.textContent = "I'm here";
    here.style.cssText = "font:inherit;font-size:13px;font-weight:600;min-height:36px;padding:0 14px;border:0;background:linear-gradient(180deg,#eef0f2 0%,#b9bcc1 46%,#7d8086 100%);box-shadow:inset 1px 1px 0 #fff,inset -1px -1px 0 #000;clip-path:polygon(0 0,calc(100% - 7px) 0,100% 7px,100% 100%,0 100%);color:#0b0b0c;cursor:pointer;flex:none";
    here.onclick = input;
    // How long is left, as a bar that runs down along the bottom.
    var bar = document.createElement("i");
    bar.style.cssText = "position:absolute;left:0;bottom:0;height:3px;width:100%;background:#b9bcc1;transform-origin:left;transition:transform " + ASK_MS + "ms linear";
    plate.append(text, here, bar);
    document.body.appendChild(plate);
    requestAnimationFrame(function () { requestAnimationFrame(function () { bar.style.transform = "scaleX(0)"; }); });
  }

  function hideStillThere() {
    if (stillTherePlate) stillTherePlate.remove();
    stillTherePlate = null;
  }

  // Hidden and shown again: the room counts a real-time game hidden for 2 minutes as away; coming back counts as input.
  document.addEventListener("visibilitychange", function () {
    joined.forEach(function (room) {
      if (!room._done && room._checks.hiddenTimeoutSec) room._say({ type: document.hidden ? "hidden" : "shown" });
    });
    if (!document.hidden) {
      input();
      awake();
    }
  });

  // Goodbye as the page goes, so the room lets the player go at once instead of waiting for pings to stop. A page the browser
  // keeps (its back-forward cache) may be shown again: its connection counts as lost, so the room holds the player's place.
  addEventListener("pagehide", function (event) {
    joined.forEach(function (room) {
      var ws = room._ws;
      if (room._done || !ws) return;
      if (room._attempt && room._attempt.cancel) room._attempt.cancel();
      clearTimeout(room._retryTimer);
      room._retryTimer = null;
      ws.onclose = null;
      ws.onmessage = null;
      try {
        if (event.persisted) ws.close(PAGE_KEPT_CLOSE_CODE, "Page kept");
        else ws.close(1000, "Left");
      } catch (error) { /* fine */ }
      room._ws = null;
      room._paused = true;
      if (event.persisted && !room._away) room._noteDrop("page_restored");
    });
  });
  // Back from the browser's back-forward cache: join again, or wait for the player if they'd walked away.
  addEventListener("pageshow", function (event) {
    if (!event.persisted) return;
    joined.forEach(function (room) {
      if (room._done) return;
      if (!room._paused) return room._checkNow();
      room._paused = false;
      if (room._away) { room._gone = true; return; }
      room._tries = 0;
      room._setConnectionStatus("reconnecting");
      room._connect();
    });
  });

  /**
   * Zaisma's report sheet, opened beside the game for room.report: resolves { isReported: true } once the player sends it, and rejects
   * (report_not_sent) when they close it. A page that doesn't say it opened the sheet within REPORT_SHEET_WAIT_MS gets the report the
   * way it goes off Zaisma instead (fallback), so room.report never hangs.
   */
  var REPORT_SHEET_WAIT_MS = 3000;
  var reportAsks = {};
  function askPageToReport(roomCode, player, reason, details, fallback) {
    if (reportAsks[player.id]) return reportAsks[player.id];
    reportAsks[player.id] = new Promise(function (resolve, reject) {
      var isOpened = false;
      var timer = setTimeout(function () { if (!isOpened) settle(function () { fallback().then(resolve, reject); }); }, REPORT_SHEET_WAIT_MS);
      function settle(then) {
        removeEventListener("message", onMessage);
        clearTimeout(timer);
        delete reportAsks[player.id];
        then();
      }
      function onMessage(event) {
        if (event.origin !== config.site || event.source !== window.parent || !event.data || event.data.playerId !== player.id) return;
        if (event.data.type === "zaisma:report-opened") { isOpened = true; return; }
        if (event.data.type !== "zaisma:report-done") return;
        settle(function () {
          if (event.data.isReported === true) resolve({ isReported: true });
          else reject(codedError("report_not_sent", "The player closed Zaisma's report sheet without sending it."));
        });
      }
      addEventListener("message", onMessage);
      window.parent.postMessage({ type: "zaisma:report-player", code: roomCode, player: player, reason: typeof reason === "string" ? reason : "", details: String(details).slice(0, 2000) }, config.site);
    });
    return reportAsks[player.id];
  }

  // Zaisma's report sheet asks for a player's last chat lines on this screen, for the player to tick the ones to send.
  window.addEventListener("message", function (event) {
    if (config.site && event.origin === config.site && event.source === window.parent && event.data && event.data.type === "zaisma:voice-clip-request") {
      // Zaisma's report sheet asks for the last 30 seconds of voice this player heard in the room, to send with the report.
      var heardIn = joined.filter(function (room) { return room.roomCode === event.data.code; })[0];
      window.parent.postMessage({ type: "zaisma:voice-clip", id: event.data.id, clip: heardIn ? heardIn.voice._reportClip() : null }, config.site);
      return;
    }
    if (!config.site || event.origin !== config.site || event.source !== window.parent || !event.data || event.data.type !== "zaisma:chat-lines-request") return;
    var playerId = event.data.playerId, lines = [];
    joined.forEach(function (room) {
      room._chatLines.forEach(function (line) { if (line.fromPlayerId === playerId) lines.push({ fromPlayerId: line.fromPlayerId, text: line.text, sentAt: line.sentAt }); });
    });
    window.parent.postMessage({ type: "zaisma:chat-lines", id: event.data.id, playerId: playerId, lines: lines.slice(-REPORTED_CHAT_LINE_COUNT) }, config.site);
  });

  // The Zaisma page says when a player report was sent from its plate: mute them, as the panel's own form does.
  window.addEventListener("message", function (event) {
    if (!config.site || event.origin !== config.site || event.source !== window.parent || !event.data || event.data.type !== "zaisma:reported") return;
    var playerId = event.data.player;
    joined.forEach(function (room) {
      if (room.players.some(function (each) { return each.id === playerId; })) room.mute(playerId);
    });
  });

  // The first four go to Zaisma; the rest to the game's developer.
  var REASONS = [["real_life_threat", "Threatening them in real life"], ["personal_details", "Sharing someone's personal details"], ["following_after_block", "Following me after I blocked them"], ["sexual", "Sexual behavior"], ["harassment", "Harassing or bullying"], ["cheating", "Cheating"], ["other", "Something else"]];

  var rooms = { list: listRooms, quickJoin: quickJoin, linkedRoomCode: roomCodeFromPage(), linkedServerUrl: roomCodeFromPage() ? serverUrlFromPage() : null, isLinkedAsSpectator: watchFromPage() };
  // A link to a Zaisma room means a join is coming: its pass is asked for now, while the game loads.
  if (rooms.linkedRoomCode && !rooms.linkedServerUrl) getPassEarly();
  /*
   * Friend requests (zaisma.d.ts: Friends.sendRequest): the Zaisma page asks the player before anything is
   * sent, with the name Zaisma knows the other player by, so no game sends one on a player's behalf. Once one
   * is sent, from here or the page's Players, the rooms the other player is in tell their game to have their
   * page look now; Zaisma's record is the request itself.
   */
  var friendRequestAsk = null;
  var FRIEND_REQUEST_STATUSES = ["sent", "cancelled", "already_friends", "not_taking_requests"];
  function sendFriendRequest(playerId) {
    if (!onZaismaPage() || !config.rooms) return Promise.reject(notOnZaisma("Friend requests come from Zaisma, so they work only in games played on Zaisma."));
    if (typeof playerId !== "string" || !/^player_[a-z0-9]{1,40}$/.test(playerId)) return Promise.reject(codedError("bad_player_id", "Zaisma.friends.sendRequest takes a player's id from room.players or Zaisma.friends.list."));
    return getPass().then(function (mine) {
      if (mine.kind !== "account") throw codedError("account_needed", "Friend requests are for players signed in to Zaisma: ask the player to sign in first (Zaisma.player.signIn).");
      // One question at a time: another request while the page is asking is a no.
      if (friendRequestAsk) return { status: "cancelled" };
      friendRequestAsk = new Promise(function (resolve) {
        var isAsking = false;
        var timer = setTimeout(function () { if (!isAsking) settle("cancelled"); }, 3000);
        function settle(status) {
          removeEventListener("message", onMessage);
          clearTimeout(timer);
          friendRequestAsk = null;
          resolve({ status: status });
        }
        function onMessage(event) {
          var told = event.data;
          if (event.origin !== config.site || event.source !== window.parent || !told || told.type !== "zaisma:friend-request" || told.playerId !== playerId) return;
          if (told.status === "asking") isAsking = true;
          else if (FRIEND_REQUEST_STATUSES.indexOf(told.status) !== -1) settle(told.status);
        }
        addEventListener("message", onMessage);
        window.parent.postMessage({ type: "zaisma:friend-request", playerId: playerId }, config.site);
      });
      return friendRequestAsk;
    });
  }
  // A request sent (by the game's own button or the page's Players), or one accepted: the rooms the other player is in nudge their game.
  window.addEventListener("message", function (event) {
    var told = event.data;
    if (!config.site || event.origin !== config.site || event.source !== window.parent || !told || told.type !== "zaisma:friend-request" || (told.status !== "sent" && told.status !== "accepted") || typeof told.playerId !== "string") return;
    joined.forEach(function (room) {
      if (!room._done && !room.isSpectator && room.players.some(function (each) { return each.id === told.playerId; })) room._say({ type: "friend_request", playerId: told.playerId });
    });
  });

  /*
   * The player's own settings (zaisma.d.ts: Zaisma.playerSettings): sound, voice, camera, controls, graphics and what shows
   * on screen, which follow the player across every game that uses them. Zaisma's page keeps them (on the account, or in
   * that browser for a guest) and answers here; nothing in them says who the player is. A game reads them; a change goes
   * through only right after the player's own press in the game, so no game changes them in the player's name.
   */
  var PLAYER_SETTINGS_EVENTS = ["change"];
  var PLAYER_SETTING_RULES = {
    gameVolumePct: [0, 100], musicVolumePct: [0, 100], effectsVolumePct: [0, 100], voiceVolumePct: [0, 100],
    talkMode: ["open_microphone", "push_to_talk", "muted"], otherVoicesEnabled: "boolean",
    cameraSensitivityPct: [10, 300], invertLookYEnabled: "boolean", shiftLockEnabled: "boolean", cameraMotionPct: [0, 100], firstPersonFieldOfViewPct: [70, 140],
    keyBindings: "key_bindings", toggledActionNames: "action_names", controlSchemeNames: "scheme_names", gamepadSticksSwappedEnabled: "boolean", rumbleEnabled: "boolean",
    touchButtonSizePct: [50, 200], touchSidesSwappedEnabled: "boolean",
    graphicsMode: ["automatic", "low", "medium", "high", "ultra"], resolutionMode: ["automatic", "fixed"], resolutionPct: [50, 100],
    frameRateMode: ["automatic", "fixed"], maximumFramesPerSec: [30, 240], shadowsMode: ["automatic", "low", "medium", "high", "ultra"], effectsMode: ["automatic", "low", "medium", "high", "ultra"], reflectionsMode: ["automatic", "low", "medium", "high", "ultra"], motionBlurMode: ["automatic", "off", "on"],
    hiddenParts: ["chat", "player_list", "name_tags", "bubbles"],
    languageCode: "language", voiceLanguageCode: "language",
  };
  var PLAYER_SETTING_NAMES = Object.keys(PLAYER_SETTING_RULES);
  var PLAYER_SETTINGS_ERROR_CODES = ["needs_player_tap", "unknown_option", "bad_player_settings", "request_failed"];
  var MAXIMUM_KEY_BINDING_COUNT = 64;
  var playerSettingsEvents = new Emitter(PLAYER_SETTINGS_EVENTS, "Zaisma.playerSettings has");
  var playerSettingsRequestCount = 0;
  var playerSettingsWaiters = {};
  /** Why a player setting's value isn't taken, or null when it is. */
  function playerSettingRefusal(name, settingValue) {
    var rule = PLAYER_SETTING_RULES[name];
    if (rule === "boolean") return typeof settingValue === "boolean" ? null : name + " takes true or false.";
    if (rule === "key_bindings") {
      var actionNames = settingValue && typeof settingValue === "object" && !Array.isArray(settingValue) ? Object.keys(settingValue) : null;
      var isTaken = actionNames !== null && actionNames.length <= MAXIMUM_KEY_BINDING_COUNT && actionNames.every(function (actionName) {
        return /^[a-z][a-zA-Z0-9]{0,39}$/.test(actionName) && typeof settingValue[actionName] === "string" && /^[A-Za-z0-9]{1,24}$/.test(settingValue[actionName]);
      });
      return isTaken ? null : "keyBindings takes up to " + MAXIMUM_KEY_BINDING_COUNT + " actions in camelCase, each with the key it's on as KeyboardEvent.code names it, like { jump: \"Space\" }.";
    }
    if (rule === "action_names") {
      var isNames = Array.isArray(settingValue) && settingValue.length <= MAXIMUM_KEY_BINDING_COUNT && settingValue.every(function (actionName, index) { return typeof actionName === "string" && /^[a-z][a-zA-Z0-9]{0,39}$/.test(actionName) && settingValue.indexOf(actionName) === index; });
      return isNames ? null : "toggledActionNames takes a list of up to " + MAXIMUM_KEY_BINDING_COUNT + " action names in camelCase, each once: the actions the player toggles instead of holding.";
    }
    if (rule === "scheme_names") {
      var isSchemes = Array.isArray(settingValue) && settingValue.length <= 16 && settingValue.every(function (schemeName, index) { return typeof schemeName === "string" && /^[a-z][a-zA-Z0-9]{0,39}$/.test(schemeName) && settingValue.indexOf(schemeName) === index; });
      return isSchemes ? null : "controlSchemeNames takes a list of up to 16 control scheme names in camelCase, each once, the latest the player picked first.";
    }
    // Only a language, its letters and its place: never a private part, which could hold anything.
    if (rule === "language") return typeof settingValue === "string" && /^(automatic|[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?)$/.test(settingValue) ? null : name + " takes \"automatic\" or a language's code as browsers name it, like \"lt\", \"pt-BR\" or \"zh-Hans\".";
    if (name === "hiddenParts") {
      var isList = Array.isArray(settingValue) && settingValue.every(function (part, index) { return rule.indexOf(part) !== -1 && settingValue.indexOf(part) === index; });
      return isList ? null : "hiddenParts takes a list of the parts the player hid, each once: " + rule.join(", ") + ".";
    }
    if (typeof rule[0] === "number") return typeof settingValue === "number" && Math.floor(settingValue) === settingValue && settingValue >= rule[0] && settingValue <= rule[1] ? null : name + " takes a whole number from " + rule[0] + " to " + rule[1] + ".";
    return rule.indexOf(settingValue) !== -1 ? null : name + " takes one of " + rule.join(", ") + ".";
  }
  /** A record as Zaisma's page sent it, with every setting there (copied, so a game holds its own). */
  function playerSettingsOf(given) {
    var made = { gameVolumePct: 100, musicVolumePct: 100, effectsVolumePct: 100, voiceVolumePct: 100, talkMode: "open_microphone", otherVoicesEnabled: true, cameraSensitivityPct: 100, invertLookYEnabled: false, shiftLockEnabled: false, cameraMotionPct: 100, firstPersonFieldOfViewPct: 100, keyBindings: {}, toggledActionNames: [], controlSchemeNames: [], gamepadSticksSwappedEnabled: false, rumbleEnabled: true, touchButtonSizePct: 100, touchSidesSwappedEnabled: false, graphicsMode: "automatic", resolutionMode: "automatic", resolutionPct: 100, frameRateMode: "automatic", maximumFramesPerSec: 60, shadowsMode: "automatic", effectsMode: "automatic", reflectionsMode: "automatic", motionBlurMode: "automatic", hiddenParts: [], languageCode: "automatic", voiceLanguageCode: "automatic" };
    PLAYER_SETTING_NAMES.forEach(function (name) {
      if (given && typeof given === "object" && Object.prototype.hasOwnProperty.call(given, name) && playerSettingRefusal(name, given[name]) === null) made[name] = JSON.parse(JSON.stringify(given[name]));
    });
    return made;
  }
  function askPlayerSettings(message) {
    if (!config.site || window.parent === window) return Promise.reject(notOnZaisma("The player's settings are kept by Zaisma's page, so they're there when the game is played on its zaisma.com page."));
    return new Promise(function (resolve, reject) {
      var requestNumber = ++playerSettingsRequestCount;
      var timer = setTimeout(function () {
        delete playerSettingsWaiters[requestNumber];
        reject(codedError("request_failed", "Zaisma's page didn't answer: try again in a moment."));
      }, 10000);
      playerSettingsWaiters[requestNumber] = { resolve: resolve, reject: reject, timer: timer };
      message.requestNumber = requestNumber;
      window.parent.postMessage(message, config.site);
    });
  }
  window.addEventListener("message", function (event) {
    var told = event.data;
    if (!config.site || event.origin !== config.site || event.source !== window.parent || !told || told.type !== "zaisma:player-settings") return;
    var waiter = typeof told.requestNumber === "number" ? playerSettingsWaiters[told.requestNumber] : null;
    if (waiter) {
      delete playerSettingsWaiters[told.requestNumber];
      clearTimeout(waiter.timer);
      if (!told.error) return waiter.resolve(playerSettingsOf(told.playerSettings));
      var code = PLAYER_SETTINGS_ERROR_CODES.indexOf(told.error.code) === -1 ? "request_failed" : told.error.code;
      return waiter.reject(codedError(code, String(told.error.message || "Zaisma's page didn't take that.")));
    }
    // Changed elsewhere: this game's own settings screen, another tab, or Zaisma's own Sound.
    if (told.requestNumber === null && told.playerSettings) playerSettingsEvents._emit("change", playerSettingsOf(told.playerSettings));
  });
  var playerSettings = {
    get: function () { return askPlayerSettings({ type: "zaisma:player-settings-request" }); },
    set: function (changes) {
      if (!changes || typeof changes !== "object" || Array.isArray(changes)) return Promise.reject(codedError("unknown_option", "Zaisma.playerSettings.set takes an object of the settings the player changed, like { musicVolumePct: 40 }. It takes: " + PLAYER_SETTING_NAMES.join(", ") + "."));
      var unknown = unknownOption(changes, PLAYER_SETTING_NAMES, "Zaisma.playerSettings.set");
      if (unknown) return Promise.reject(unknown);
      var names = Object.keys(changes);
      for (var i = 0; i < names.length; i++) {
        var refusal = playerSettingRefusal(names[i], changes[names[i]]);
        if (refusal) {
          var error = codedError("bad_player_settings", refusal);
          error.field = names[i];
          return Promise.reject(error);
        }
      }
      if (navigator.userActivation && !navigator.userActivation.isActive) return Promise.reject(codedError("needs_player_tap", "The player's settings change only right after their own press in the game: call Zaisma.playerSettings.set from the handler of the control they changed."));
      return askPlayerSettings({ type: "zaisma:player-settings-set", changes: JSON.parse(JSON.stringify(changes)) });
    },
    on: function (event, listener) {
      playerSettingsEvents.on(event, listener);
      return playerSettings;
    },
    off: function (event, listener) {
      playerSettingsEvents.off(event, listener);
      return playerSettings;
    },
  };

  var friends = { list: listFriends, setRoom: setOwnRoom, sendRequest: sendFriendRequest };
  var zaisma = { sdkVersionNumber: 1, gameSlug: config.game || null, player: player, setUpOffZaisma: setUpOffZaisma, joinRoom: joinRoom, rooms: rooms, server: server, invite: invite, checkChat: checkChat, links: links, demo: demo, milestones: milestones, items: items, avatarItems: avatarItems, achievements: achievements, friends: friends, saves: saves, versions: versions, page: zaismaPage, playerSettings: playerSettings };

  /**
   * Locked once loaded: window.Zaisma, every namespace and every call under it can't be replaced, redefined,
   * deleted or added to, so a call by Zaisma's name is always Zaisma's own. Each object and function is frozen,
   * through its getters and setters too, without calling them.
   */
  function lockDeep(part, lockedParts) {
    if ((typeof part !== "object" && typeof part !== "function") || part === null || lockedParts.has(part)) return;
    lockedParts.add(part);
    Reflect.ownKeys(part).forEach(function (key) {
      var described = Object.getOwnPropertyDescriptor(part, key);
      if ("value" in described) lockDeep(described.value, lockedParts);
      lockDeep(described.get, lockedParts);
      lockDeep(described.set, lockedParts);
    });
    Object.freeze(part);
  }
  lockDeep(zaisma, new WeakSet());
  // Something already holding the name for good (a second copy of the SDK, or the game's own) keeps it, and the console says so.
  try {
    Object.defineProperty(window, "Zaisma", { value: zaisma, writable: false, enumerable: true, configurable: false });
  } catch (refused) {
    console.warn("Zaisma: window.Zaisma is already locked on this page, so this copy of the SDK isn't set up. Include _zaisma/v1.js once, before any script that uses Zaisma.");
  }
})();
