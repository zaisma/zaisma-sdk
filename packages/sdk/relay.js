/*
 * Zaisma's relay. Zaisma adds this first to every game page. A connection between two players'
 * browsers (WebRTC, what PeerJS and Godot use) would show each the other's internet address, so
 * every one goes through Cloudflare's relay (TURN) instead: players only ever see Cloudflare's
 * address, and connections also get through school and office networks where direct ones fail.
 * Two devices on the same Wi-Fi connect straight to each other, by the made-up names a browser
 * gives itself on its own network (mDNS names, which only devices on that network can look up):
 * a couch's phones and a laptop beside them play with no trip out and back.
 *
 * The game's own WebRTC code works unchanged: this wraps RTCPeerConnection so each connection
 * uses Zaisma's relay servers, whatever servers the game asks for (the game's own relay stays when
 * it's one of the game's listed servers), and so that the only places a connection says it can be
 * reached, and the only ones it tries, are those two: a hidden name on the same network, or the
 * relay (with where the device reached it from left out). Its public address, and any address a
 * game passes it, never cross. A connection's own tries at another's relay from its own address
 * are dropped by that relay, which lets in only the addresses it was told: relays' own.
 * Plain JavaScript, no dependencies, MIT licensed.
 */
(function (window) {
  "use strict";
  var config = typeof __ZAISMA_RELAY__ === "object" && __ZAISMA_RELAY__ ? __ZAISMA_RELAY__ : {};
  var NAMES = ["RTCPeerConnection", "webkitRTCPeerConnection"];
  var ownRelayHosts = (config.ownRelayHosts || []).map(function (host) { return String(host).toLowerCase(); });
  /** Ask again this long after the relay couldn't be had, not on every connection. */
  var RETRY_AFTER_MS = 60 * 1000;
  /** Credentials with less left than this are fetched anew. */
  var RENEW_BEFORE_MS = 10 * 60 * 1000;
  var storageKey = "zaisma:relay:" + config.game;

  /** What this window wrapped: our getters (so nothing is wrapped twice), and each original's wrapper. */
  var getters = new WeakSet();
  var wrappers = new WeakMap();
  /** The configuration the game asked each connection for, and the relay servers it was given. */
  var askedConfigurations = new WeakMap();
  var givenServers = new WeakMap();

  // ---- Zaisma's relay servers for this tab ----

  var kept = null; // { iceServers, expiresAtMs }
  var fetching = null;
  var failedAtMs = 0;
  var hasWarned = false;

  function warn(message) {
    if (hasWarned) return;
    hasWarned = true;
    window.console.warn("Zaisma: connections between players go only through Zaisma's relay, so they don't connect right now. " + message);
  }

  function isFresh(credentials) {
    return Boolean(credentials && credentials.iceServers && credentials.expiresAtMs - Date.now() > RENEW_BEFORE_MS);
  }

  function storedCredentials() {
    try {
      var stored = JSON.parse(window.sessionStorage.getItem(storageKey) || "null");
      return isFresh(stored) ? stored : null;
    } catch (error) {
      return null; // storage off: fetch new ones
    }
  }

  /** The game page's key to player passes, which also gives relay credentials (the SDK asks for it the same way). */
  function roomKey() {
    return new Promise(function (resolve, reject) {
      if (!config.site || !config.rooms || window.parent === window) return reject(new Error("Connections between players work when the game is played on Zaisma."));
      var timerNumber = window.setTimeout(function () {
        window.removeEventListener("message", onMessage);
        reject(new Error("Zaisma couldn't check this browser. Reload the game to try again."));
      }, 30000);
      function onMessage(event) {
        if (event.origin !== config.site || event.source !== window.parent || !event.data || event.data.type !== "zaisma:room-key") return;
        window.removeEventListener("message", onMessage);
        window.clearTimeout(timerNumber);
        if (typeof event.data.key === "string") resolve(event.data.key);
        else if (event.data.is_check_blocked === true) reject(new Error("Something on this device or network blocks challenges.cloudflare.com, which online play needs. Allow that address, then reload the game."));
        else reject(new Error("Zaisma couldn't check this browser, or this game doesn't use online play. Reload the game to try again."));
      }
      window.addEventListener("message", onMessage);
      window.parent.postMessage({ type: "zaisma:room-key" }, config.site);
    });
  }

  /** A frame of the game's own (a srcdoc frame runs its own copy of this script) asks the game page's copy, which Zaisma's page answers. */
  var RELAY_KEY = typeof Symbol === "function" ? Symbol.for("zaisma.relayServers") : "__zaismaRelayServers";
  function parentRelayServers() {
    try {
      return window.parent !== window && typeof window.parent[RELAY_KEY] === "function" ? window.parent[RELAY_KEY] : null;
    } catch (error) {
      return null; // another site's frame
    }
  }

  /** Zaisma's relay servers, as iceServers: [] when there are none to be had (connections then don't connect, rather than go direct). */
  function relayServers() {
    var fromParent = parentRelayServers();
    if (fromParent) return fromParent();
    if (isFresh(kept)) return Promise.resolve(kept.iceServers);
    var stored = storedCredentials();
    if (stored) {
      kept = stored;
      return Promise.resolve(kept.iceServers);
    }
    if (Date.now() - failedAtMs < RETRY_AFTER_MS) return Promise.resolve([]);
    if (!fetching) {
      fetching = roomKey()
        .then(function (key) {
          // text/plain keeps this a simple request, so the browser needs no preflight.
          return window.fetch(config.rooms + "/v1/relay", { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ gameSlug: config.game, roomKey: key }) });
        })
        .then(function (response) {
          return response.json().then(function (answer) {
            if (!response.ok || !answer || !Array.isArray(answer.iceServers)) throw new Error((answer && answer.error && answer.error.message) || "Zaisma's relay didn't answer.");
            return answer;
          });
        })
        .then(
          function (answer) {
            fetching = null;
            kept = { iceServers: answer.iceServers, expiresAtMs: Date.parse(answer.expiresAt) };
            try { window.sessionStorage.setItem(storageKey, JSON.stringify(kept)); } catch (error) { /* fine */ }
            return kept.iceServers;
          },
          function (error) {
            fetching = null;
            failedAtMs = Date.now();
            warn(error && error.message ? error.message : "");
            return [];
          },
        );
    }
    return fetching;
  }

  // ---- What each connection is given ----

  /** The game's own relay servers among its listed servers: turn: and turns: addresses on those hosts, nothing else. */
  function ownRelays(iceServers) {
    var out = [];
    (Array.isArray(iceServers) ? iceServers : []).forEach(function (server) {
      if (!server || typeof server !== "object") return;
      var urls = [].concat(server.urls !== undefined ? server.urls : server.url !== undefined ? server.url : []).filter(function (address) {
        var host = /^turns?:(\[[^\]]+\]|[^:?\/]+)/i.exec(String(address));
        return host !== null && ownRelayHosts.indexOf(host[1].toLowerCase()) !== -1;
      });
      if (urls.length) out.push({ urls: urls, username: server.username, credential: server.credential });
    });
    return out;
  }

  /**
   * A configuration from base that reaches the other device by the relay, through Zaisma's servers and
   * the game's own relay, or on the same network: every kind of candidate is gathered, and only the
   * ones that show no address cross (candidateShown, below).
   */
  function relayedConfiguration(base, asked, servers) {
    var out = {};
    for (var name in base) if (Object.prototype.hasOwnProperty.call(base, name)) out[name] = base[name];
    out.iceTransportPolicy = "all";
    out.iceServers = servers.concat(ownRelays(asked.iceServers));
    // Gathering ahead of time waits until there are servers to gather from.
    if (!servers.length) out.iceCandidatePoolSize = 0;
    else if (asked.iceCandidatePoolSize !== undefined) out.iceCandidatePoolSize = asked.iceCandidatePoolSize;
    return out;
  }

  /**
   * Whether a connection's servers are only relays (turn: and turns:): a STUN server, the game's own or anyone's, would
   * learn the device's address from it.
   */
  function hasOnlyRelays(configuration) {
    return (configuration.iceServers || []).every(function (server) {
      return [].concat(server && server.urls !== undefined ? server.urls : server && server.url !== undefined ? server.url : []).every(function (address) {
        return /^turns?:/i.test(String(address));
      });
    });
  }

  // ---- Where a connection says it can be reached ----

  /** A made-up name for the same network: what a browser shows in place of the device's address. */
  var HIDDEN_HOST_NAME = /^[a-z0-9-]{1,63}\.local$/i;

  /**
   * A candidate as it may cross between players, or null when it may not: one on the same network by a hidden
   * name, or the relay's, with where the device reached the relay from left out. Its public address (srflx,
   * prflx) and a host candidate that names an address never cross.
   */
  function candidateShown(text) {
    if (typeof text !== "string") return null;
    var parts = text.trim().replace(/^a=/, "").split(/\s+/);
    if (parts[0].indexOf("candidate:") !== 0 || parts.length < 8 || parts[6] !== "typ") return null;
    if (parts[7] === "host") return HIDDEN_HOST_NAME.test(parts[4]) ? text : null;
    if (parts[7] !== "relay") return null;
    var fromIndex = parts.indexOf("raddr");
    if (fromIndex !== -1 && parts[fromIndex + 1]) parts[fromIndex + 1] = "0.0.0.0";
    var portIndex = parts.indexOf("rport");
    if (portIndex !== -1 && parts[portIndex + 1]) parts[portIndex + 1] = "0";
    return (text.trim().indexOf("a=") === 0 ? "a=" : "") + parts.join(" ");
  }

  /** A session description with only the candidates that may cross, and no address in its lines. */
  function descriptionShown(sdp) {
    if (typeof sdp !== "string") return sdp;
    var lines = sdp.split(/\r\n|\n/);
    var out = [];
    for (var index = 0; index < lines.length; index++) {
      var line = lines[index];
      if (line.indexOf("a=candidate:") === 0) {
        var shown = candidateShown(line);
        if (shown) out.push(shown);
        continue;
      }
      // A description's default address (c=, a=rtcp:) names one of its candidates: written as the address that says nothing.
      out.push(line.replace(/(\bIN IP4 )(?!0\.0\.0\.0\b|127\.0\.0\.1\b)\S+/, "$10.0.0.0").replace(/(\bIN IP6 )(?!::\s*$|::1\s*$)\S+/, "$1::"));
    }
    return out.join("\r\n");
  }

  function described(description) {
    if (!description || typeof description.sdp !== "string") return description;
    return new window.RTCSessionDescription({ type: description.type, sdp: descriptionShown(description.sdp) });
  }

  /** An icecandidate event as the game hears it: the same, with the candidate as it may cross; null when it may not. */
  function eventShown(event) {
    if (!event || !event.candidate || !event.candidate.candidate) return event; // the end of gathering
    var shown = candidateShown(event.candidate.candidate);
    if (shown === null) return null;
    if (shown === event.candidate.candidate) return event;
    var candidate = new window.RTCIceCandidate({ candidate: shown, sdpMid: event.candidate.sdpMid, sdpMLineIndex: event.candidate.sdpMLineIndex, usernameFragment: event.candidate.usernameFragment });
    return new window.RTCPeerConnectionIceEvent("icecandidate", { candidate: candidate, url: event.url });
  }

  function define(target, name, method) {
    Object.defineProperty(target, name, { value: method, writable: true, configurable: true, enumerable: false });
  }

  /** The wrapper for one window's RTCPeerConnection, and its prototype's calls made to relay first. */
  function wrap(Native) {
    var proto = Native.prototype;
    var nativeSetConfiguration = proto.setConfiguration;
    var nativeGetConfiguration = proto.getConfiguration;

    function RTCPeerConnection(configuration) {
      if (!new.target) throw new TypeError("Failed to construct 'RTCPeerConnection': Please use the 'new' operator.");
      var asked = configuration && typeof configuration === "object" ? configuration : {};
      var servers = isFresh(kept) ? kept.iceServers : [];
      var parts = Array.prototype.slice.call(arguments);
      parts[0] = relayedConfiguration(asked, asked, servers);
      var connection = Reflect.construct(Native, parts, new.target);
      askedConfigurations.set(connection, asked);
      if (servers.length) givenServers.set(connection, servers);
      // Fetched now, so they're there by the game's first offer or answer.
      if (!servers.length) relayServers();
      return connection;
    }
    RTCPeerConnection.prototype = proto;
    Object.setPrototypeOf(RTCPeerConnection, Native);
    define(proto, "constructor", RTCPeerConnection);

    /**
     * Before a connection gathers addresses (its first offer or answer): Zaisma's relay servers, and
     * a check that it only relays. Covers every connection in this window, however it was made.
     */
    function relayFirst(connection) {
      return relayServers().then(function (servers) {
        if (connection.signalingState === "closed") return; // the call itself says so
        var current = nativeGetConfiguration.call(connection);
        // Servers it already has stay when new ones couldn't be had.
        var use = servers.length ? servers : givenServers.get(connection) || [];
        if (givenServers.get(connection) !== use || !hasOnlyRelays(current)) {
          try {
            nativeSetConfiguration.call(connection, relayedConfiguration(current, askedConfigurations.get(connection) || current, use));
            givenServers.set(connection, use);
          } catch (error) {
            /* checked just below */
          }
        }
        if (!hasOnlyRelays(nativeGetConfiguration.call(connection))) {
          throw new DOMException("On Zaisma, connections between players go only through Zaisma's relay or the same network, and this one couldn't be set to.", "InvalidStateError");
        }
      });
    }
    ["createOffer", "createAnswer", "setLocalDescription"].forEach(function (name) {
      var native = proto[name];
      if (typeof native !== "function") return;
      define(proto, name, function () {
        var connection = this;
        var parts = arguments;
        return relayFirst(connection).then(function () { return native.apply(connection, parts); });
      });
    });
    if (typeof nativeSetConfiguration === "function") {
      // A game changing its servers keeps Zaisma's relay.
      define(proto, "setConfiguration", function (configuration) {
        var asked = configuration && typeof configuration === "object" ? configuration : {};
        askedConfigurations.set(this, asked);
        var servers = givenServers.get(this) || [];
        return nativeSetConfiguration.call(this, relayedConfiguration(asked, asked, servers));
      });
    }
    wrapCandidates(proto);
    wrappers.set(Native, RTCPeerConnection);
    return RTCPeerConnection;
  }

  /**
   * What a connection tells the game of where it can be reached (its icecandidate events and its own
   * descriptions) holds only what may cross, and what the game passes it of the other device's places is
   * taken only when it may: so it never tries an address outright, and never hands its own on.
   */
  function wrapCandidates(proto) {
    var listeners = new WeakMap();
    var nativeAdd = proto.addEventListener;
    var nativeRemove = proto.removeEventListener;
    function filtered(listener) {
      if (listener === null || (typeof listener !== "function" && typeof listener !== "object")) return listener;
      var known = listeners.get(listener);
      if (known) return known;
      var wrapped = function (event) {
        var shown = eventShown(event);
        if (shown === null) return;
        return typeof listener === "function" ? listener.call(this, shown) : listener.handleEvent(shown);
      };
      listeners.set(listener, wrapped);
      return wrapped;
    }
    if (typeof nativeAdd === "function") {
      define(proto, "addEventListener", function (type, listener, options) {
        return nativeAdd.call(this, type, type === "icecandidate" ? filtered(listener) : listener, options);
      });
    }
    if (typeof nativeRemove === "function") {
      define(proto, "removeEventListener", function (type, listener, options) {
        return nativeRemove.call(this, type, type === "icecandidate" && listener ? listeners.get(listener) || listener : listener, options);
      });
    }
    var handlerDescriptor = Object.getOwnPropertyDescriptor(proto, "onicecandidate");
    if (handlerDescriptor && handlerDescriptor.set) {
      var handlers = new WeakMap();
      Object.defineProperty(proto, "onicecandidate", {
        configurable: true,
        enumerable: handlerDescriptor.enumerable,
        get: function () { return handlers.has(this) ? handlers.get(this) : null; },
        set: function (handler) {
          handlers.set(this, typeof handler === "function" ? handler : null);
          handlerDescriptor.set.call(this, typeof handler === "function" ? filtered(handler) : null);
        },
      });
    }
    ["localDescription", "currentLocalDescription", "pendingLocalDescription"].forEach(function (name) {
      var descriptor = Object.getOwnPropertyDescriptor(proto, name);
      if (!descriptor || !descriptor.get) return;
      Object.defineProperty(proto, name, { configurable: true, enumerable: descriptor.enumerable, get: function () { return described(descriptor.get.call(this)); } });
    });
    ["createOffer", "createAnswer"].forEach(function (name) {
      var native = proto[name];
      if (typeof native !== "function") return;
      define(proto, name, function () {
        return native.apply(this, arguments).then(function (description) {
          return description && typeof description.sdp === "string" ? { type: description.type, sdp: descriptionShown(description.sdp) } : description;
        });
      });
    });
    var nativeAddCandidate = proto.addIceCandidate;
    if (typeof nativeAddCandidate === "function") {
      define(proto, "addIceCandidate", function (candidate) {
        var text = candidate && typeof candidate === "object" ? candidate.candidate : candidate;
        // The end of the other's candidates, or one that may cross; any other is left out, as if never sent.
        if (text && candidateShown(text) === null) return Promise.resolve();
        return nativeAddCandidate.apply(this, arguments);
      });
    }
    var nativeSetRemote = proto.setRemoteDescription;
    if (typeof nativeSetRemote === "function") {
      define(proto, "setRemoteDescription", function (description) {
        var parts = Array.prototype.slice.call(arguments);
        if (description && typeof description.sdp === "string") parts[0] = { type: description.type, sdp: descriptionShown(description.sdp) };
        return nativeSetRemote.apply(this, parts);
      });
    }
  }

  // ---- Every window the game can reach ----

  function install(target) {
    try {
      if (!target) return;
      NAMES.forEach(function (name) {
        var descriptor = Object.getOwnPropertyDescriptor(target, name);
        if (!descriptor || (descriptor.get && getters.has(descriptor.get))) return;
        var Native = target[name];
        if (typeof Native !== "function") return;
        var Relayed = wrappers.get(Native) || wrap(Native);
        var current = Relayed;
        var get = function () { return current; };
        getters.add(get);
        // Libraries like webrtc-adapter put their own wrapper around this one; nothing puts the original back.
        Object.defineProperty(target, name, { configurable: true, enumerable: false, get: get, set: function (assigned) { current = assigned === Native ? Relayed : assigned; } });
      });
      watchFrames(target);
    } catch (error) {
      /* another site's window: nothing of it is reachable from here */
    }
  }

  /** A frame the game makes has its own RTCPeerConnection: it's wrapped the moment the game reaches into the frame. */
  function watchFrames(target) {
    ["HTMLIFrameElement", "HTMLFrameElement", "HTMLObjectElement"].forEach(function (name) {
      var Element = target[name];
      if (typeof Element !== "function") return;
      ["contentWindow", "contentDocument"].forEach(function (property) {
        var descriptor = Object.getOwnPropertyDescriptor(Element.prototype, property);
        if (!descriptor || !descriptor.get || getters.has(descriptor.get)) return;
        var nativeGet = descriptor.get;
        var get = function () {
          var reached = nativeGet.call(this);
          if (reached) install(property === "contentDocument" ? reached.defaultView : reached);
          return reached;
        };
        getters.add(get);
        Object.defineProperty(Element.prototype, property, { configurable: true, enumerable: descriptor.enumerable, get: get });
      });
    });
    watchInsertedFrames(target);
    var nativeOpen = target.open;
    if (typeof nativeOpen === "function" && !getters.has(nativeOpen)) {
      var open = function () {
        var opened = nativeOpen.apply(this, arguments);
        install(opened);
        return opened;
      };
      getters.add(open);
      target.open = open;
    }
  }

  /**
   * A frame is a window of its own the moment it's in the page, and a game can reach it by index (window[0]) without
   * going through contentWindow: every frame in the page is wrapped right after anything is put into the page, and a
   * frame made from text (srcdoc) runs this script first, from the address it came from. Only the page's own frames
   * are looked at, so a page with none pays one length check per change.
   */
  var relayUrl = window.document && window.document.currentScript && window.document.currentScript.src ? window.document.currentScript.src : "";

  function installFrames(target) {
    try {
      var targetDocument = target.document;
      ["iframe", "frame", "object"].forEach(function (tag) {
        var frames = targetDocument.getElementsByTagName(tag);
        for (var index = 0; index < frames.length; index++) install(frames[index].contentWindow);
      });
    } catch (error) {
      /* a frame of another site: nothing of it is reachable from here */
    }
  }

  function watchInsertedFrames(target) {
    var Node = target.Node;
    var Element = target.Element;
    if (typeof Node !== "function" || typeof Element !== "function") return;
    var after = function (proto, name) {
      var native = proto[name];
      if (typeof native !== "function" || getters.has(native)) return;
      var wrapped = function () {
        var answer = native.apply(this, arguments);
        installFrames(target);
        return answer;
      };
      getters.add(wrapped);
      Object.defineProperty(proto, name, { configurable: true, writable: true, enumerable: false, value: wrapped });
    };
    ["appendChild", "insertBefore", "replaceChild"].forEach(function (name) { after(Node.prototype, name); });
    ["append", "prepend", "before", "after", "replaceWith", "replaceChildren", "insertAdjacentElement", "insertAdjacentHTML"].forEach(function (name) { after(Element.prototype, name); });
    // A frame's own page replaces its first one when it loads (a srcdoc in the page's markup, say): wrapped before the game's load handler runs.
    if (target.document && typeof target.document.addEventListener === "function") target.document.addEventListener("load", function () { installFrames(target); }, true);
    ["innerHTML", "outerHTML"].forEach(function (property) {
      var descriptor = Object.getOwnPropertyDescriptor(Element.prototype, property);
      if (!descriptor || !descriptor.set || getters.has(descriptor.set)) return;
      var nativeSet = descriptor.set;
      var set = function (text) {
        nativeSet.call(this, text);
        installFrames(target);
      };
      getters.add(set);
      Object.defineProperty(Element.prototype, property, { configurable: true, enumerable: descriptor.enumerable, get: descriptor.get, set: set });
    });
    // A frame made from text runs this script before its own.
    var Frame = target.HTMLIFrameElement;
    if (!relayUrl || typeof Frame !== "function") return;
    var withRelay = function (text) { return '<script src="' + relayUrl.replace(/"/g, "&quot;") + '"></script>' + String(text); };
    var srcdoc = Object.getOwnPropertyDescriptor(Frame.prototype, "srcdoc");
    if (srcdoc && srcdoc.set && !getters.has(srcdoc.set)) {
      var nativeSrcdoc = srcdoc.set;
      var setSrcdoc = function (text) { nativeSrcdoc.call(this, withRelay(text)); };
      getters.add(setSrcdoc);
      Object.defineProperty(Frame.prototype, "srcdoc", { configurable: true, enumerable: srcdoc.enumerable, get: srcdoc.get, set: setSrcdoc });
    }
    // Whatever else puts a frame or a srcdoc in the page (the page's own markup, document.write, setHTMLUnsafe, an attribute
    // set some other way) is seen here, before the frame's page loads: its srcdoc gets this script first, and its window is wrapped.
    var Observer = target.MutationObserver;
    if (typeof Observer === "function" && target.document && target.document.documentElement && typeof nativeSrcdoc === "function") {
      var prefix = withRelay("");
      new Observer(function () {
        var frames = target.document.getElementsByTagName("iframe");
        for (var index = 0; index < frames.length; index++) {
          var frame = frames[index];
          var text = frame.getAttribute("srcdoc");
          if (text !== null && text.indexOf(prefix) !== 0) nativeSrcdoc.call(frame, withRelay(text));
        }
        installFrames(target);
      }).observe(target.document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["srcdoc"] });
    }
    var nativeSetAttribute = Element.prototype.setAttribute;
    if (typeof nativeSetAttribute === "function" && !getters.has(nativeSetAttribute)) {
      var setAttribute = function (name, text) {
        var isSrcdoc = this instanceof Frame && String(name).toLowerCase() === "srcdoc";
        return nativeSetAttribute.call(this, name, isSrcdoc ? withRelay(text) : text);
      };
      getters.add(setAttribute);
      Object.defineProperty(Element.prototype, "setAttribute", { configurable: true, writable: true, enumerable: false, value: setAttribute });
    }
  }

  try {
    Object.defineProperty(window, RELAY_KEY, { configurable: false, enumerable: false, writable: false, value: relayServers });
  } catch (error) {
    /* already there: this script ran twice */
  }
  install(window);
  // A game that plays online gets its relay servers while it loads, so its first connection doesn't wait.
  if (config.fetchEarly && NAMES.some(function (name) { return typeof window[name] === "function"; })) relayServers();
})(window);
