// Blind players on the local bench (local-play.js): a player whose game runs whole (its steps, its room, its messages)
// with nothing drawn, so testing with several players costs little more than testing with one. Drawing is most of what
// a second player costs a computer, and a test of rules, physics or messages doesn't look at it.
//
// The bench puts this script first in every page of the game (_zaisma/blind.js); Zaisma's own game servers never serve
// it. The bench's page says whether its player is blind, and may say otherwise at any moment. While it is:
//
//   - Nothing is drawn, whatever the game draws with. A picture made again every frame (the screen, its shadows, its
//     glow) is left out at the browser's own draw calls. One made once (a texture baked at the start, a sprite sheet)
//     is still made, since nobody would make it again when the player is shown; and so is one the game reads back.
//     An engine that knows of window.ZaismaBlind can leave out its own work too (@zaisma/engine does).
//   - The game keeps its pace. A worker's clock runs its frames and timers, since the browser's own stop in a tab
//     behind another and wait on the graphics card everyone draws with; the game is told its page is in view.
//   - Its sound goes to no speaker, in a browser that can do that; the game's audio clock runs on.
//
// Not covered: drawing in the game's own workers goes on as ever, compute work on WebGPU does too (a game may step by
// it), and what the browser only does for a page it paints (CSS transitions, size observers) waits in a tab behind another.

export const BLIND_LIMITS = {
  /** A picture drawn in this many frames one after another is made every frame, and is left out from then on. */
  repeatedFrameCount: 20,
  /** Drawn again within this many frames still counts as one after another: a game that draws at 15 frames a second does. */
  maximumFrameGapCount: 4,
  /** The pace of a blind player's frames. */
  framesPerSec: 60,
  /** How long a player shown again may take to have its picture up before the bench is told it hasn't. */
  pictureWaitTimeoutMs: 20_000,
};

export const blindScriptSource = (benchOrigin) => `(${blindScript.toString()})(${JSON.stringify(benchOrigin)}, ${JSON.stringify(BLIND_LIMITS)});\n`;

/** Runs in the game's page, before every other script. */
function blindScript(benchOrigin, limits) {
  if (window.ZaismaBlind) return;
  let isBlind = false;

  // ---- Is the page in view, as the browser has it and as the game is told ----
  const isHiddenGetter = Object.getOwnPropertyDescriptor(Document.prototype, "hidden").get;
  const visibilityGetter = Object.getOwnPropertyDescriptor(Document.prototype, "visibilityState").get;
  const browserHasFocus = document.hasFocus;
  const isBehind = () => isHiddenGetter.call(document);
  Object.defineProperty(document, "hidden", { configurable: true, get: () => !isBlind && isBehind() });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (isBlind ? "visible" : visibilityGetter.call(document)) });
  document.hasFocus = () => isBlind || browserHasFocus.call(document);
  let isTellingGame = false;
  window.addEventListener(
    "visibilitychange",
    (event) => {
      if (isTellingGame) return;
      if (isBlind) event.stopImmediatePropagation();
    },
    true,
  );
  window.addEventListener("blur", (event) => {
    if (isBlind && event.target === window) event.stopImmediatePropagation();
  });

  // ---- Frames and timers: the browser's own, or a worker's clock while the player is blind ----
  const browserFrame = window.requestAnimationFrame;
  const browserTimers = { setTimeout: window.setTimeout, setInterval: window.setInterval, clearTimeout: window.clearTimeout };
  const call = (callback, callbackArguments) => {
    try {
      callback.apply(window, callbackArguments);
    } catch (error) {
      // The game's own mistake: told of as the browser would, and the callbacks after it still run.
      reportError(error);
    }
  };
  const frameCallbacks = new Map();
  let lastHandleNumber = 0;
  let isFrameAsked = false;
  /** The worker whose clock runs the page while the player is blind, or null. */
  let clock = null;
  /** Frames begun since the page opened: what "every frame" is judged by. */
  let frameNumber = 0;
  let lastFrameAtMs = 0;
  const runFrame = (askedAtMs) => {
    frameNumber += 1;
    // The browser's frame begins a little before it's told of, the clock's as it is: from one to the other, time never steps back.
    const nowMs = Math.max(askedAtMs, lastFrameAtMs);
    lastFrameAtMs = nowMs;
    for (const [handleNumber, callback] of [...frameCallbacks]) if (frameCallbacks.delete(handleNumber)) call(callback, [nowMs]);
    if (frameCallbacks.size > 0) askFrame();
  };
  const askFrame = () => {
    if (isFrameAsked || clock) return;
    isFrameAsked = true;
    browserFrame.call(window, (nowMs) => {
      isFrameAsked = false;
      if (!clock) runFrame(nowMs);
    });
  };
  window.requestAnimationFrame = function requestAnimationFrame(callback) {
    // The browser's own refusal, in its own words.
    if (typeof callback !== "function") return browserFrame.call(window, callback);
    lastHandleNumber += 1;
    frameCallbacks.set(lastHandleNumber, callback);
    askFrame();
    return lastHandleNumber;
  };
  window.cancelAnimationFrame = function cancelAnimationFrame(handleNumber) {
    frameCallbacks.delete(Number(handleNumber));
  };

  /** By the browser's own timer id: { callback, callbackArguments, dueAtMs, intervalMs (null for once) }. */
  const timers = new Map();
  window.setTimeout = function setTimeout(callback, delayMs, ...callbackArguments) {
    if (typeof callback !== "function") return browserTimers.setTimeout.call(window, callback, delayMs);
    const timerId = browserTimers.setTimeout.call(window, () => timers.delete(timerId) && callback.apply(window, callbackArguments), delayMs);
    timers.set(timerId, { callback, callbackArguments, dueAtMs: performance.now() + Math.max(1, Number(delayMs) || 0), intervalMs: null });
    if (clock) askTimers();
    return timerId;
  };
  window.setInterval = function setInterval(callback, delayMs, ...callbackArguments) {
    if (typeof callback !== "function") return browserTimers.setInterval.call(window, callback, delayMs);
    const intervalMs = Math.max(4, Number(delayMs) || 0);
    const timerId = browserTimers.setInterval.call(window, () => {
      const timer = timers.get(timerId);
      if (!timer || clock) return;
      timer.dueAtMs = performance.now() + intervalMs;
      callback.apply(window, callbackArguments);
    }, delayMs);
    timers.set(timerId, { callback, callbackArguments, dueAtMs: performance.now() + intervalMs, intervalMs });
    if (clock) askTimers();
    return timerId;
  };
  window.clearTimeout = window.clearInterval = function clearTimeout(timerId) {
    timers.delete(Number(timerId));
    browserTimers.clearTimeout.call(window, timerId);
  };
  const runTimers = () => {
    const nowMs = performance.now();
    const due = [...timers].filter(([, timer]) => timer.dueAtMs <= nowMs).sort((first, second) => first[1].dueAtMs - second[1].dueAtMs);
    for (const [timerId, timer] of due) {
      // One a callback before it cleared.
      if (timers.get(timerId) !== timer) continue;
      if (timer.intervalMs === null) {
        timers.delete(timerId);
        browserTimers.clearTimeout.call(window, timerId);
      } else timer.dueAtMs = Math.max(timer.dueAtMs + timer.intervalMs, nowMs);
      call(timer.callback, timer.callbackArguments);
    }
  };

  let askedTimerAtMs = Infinity;
  /** Asks the clock to wake the page when its next timer is due. */
  const askTimers = () => {
    let nextAtMs = Infinity;
    for (const timer of timers.values()) nextAtMs = Math.min(nextAtMs, timer.dueAtMs);
    if (nextAtMs >= askedTimerAtMs || nextAtMs === Infinity) return;
    askedTimerAtMs = nextAtMs;
    clock.postMessage({ kind: "timers", delayMs: Math.max(0, nextAtMs - performance.now()) });
  };
  // Each frame is asked for once the page has run the one before, at the next beat of a steady pace, as a screen's are:
  // a page that falls behind misses beats, so on a crowded computer frames never pile up.
  const clockScript = (frameIntervalMs) => {
    const startedAtMs = performance.now();
    let timersTimeoutId = null;
    onmessage = (event) => {
      if (event.data.kind === "timers") {
        clearTimeout(timersTimeoutId);
        timersTimeoutId = setTimeout(() => postMessage("timers"), event.data.delayMs);
        return;
      }
      const elapsedMs = performance.now() - startedAtMs;
      setTimeout(() => postMessage("frame"), (Math.floor(elapsedMs / frameIntervalMs) + 1) * frameIntervalMs - elapsedMs);
    };
  };
  const paceByClock = () => {
    if (isBlind === (clock !== null)) return;
    if (!isBlind) {
      clock.terminate();
      clock = null;
      // What came due and waited for the clock.
      runTimers();
      askFrame();
      return;
    }
    const clockUrl = URL.createObjectURL(new Blob([`(${clockScript.toString()})(${1000 / limits.framesPerSec});`], { type: "text/javascript" }));
    clock = new Worker(clockUrl);
    URL.revokeObjectURL(clockUrl);
    let beatCount = 0;
    clock.onmessage = (event) => {
      if (!clock) return;
      if (event.data === "timers") {
        askedTimerAtMs = Infinity;
        runTimers();
      } else {
        // The bench's page is slowed behind another tab: it's woken once a second, so it still hears the bench.
        if (beatCount++ % limits.framesPerSec === 0) tellBench({ kind: "zaisma-bench-blind-ask" });
        runFrame(performance.now());
        clock?.postMessage({ kind: "frame" });
      }
      if (clock) askTimers();
    };
    askedTimerAtMs = Infinity;
    clock.postMessage({ kind: "frame" });
    askTimers();
  };

  // ---- Pictures: which are made again every frame, and so are left out ----
  /** What's known of one picture: how many frames one after another it was drawn in, and whether the game reads it back. */
  const newPicture = () => ({ lastFrameNumber: -Infinity, repeatedFrameCount: 0, isRead: false, isLeftOut: false });
  /** Whether a draw into a picture is left out. isRepeat false says this frame doesn't make it whole again. */
  const isLeftOut = (picture, isRepeat = () => true) => {
    if (picture.lastFrameNumber !== frameNumber) {
      picture.repeatedFrameCount = isRepeat() ? (frameNumber - picture.lastFrameNumber <= limits.maximumFrameGapCount ? picture.repeatedFrameCount + 1 : 1) : 0;
      picture.lastFrameNumber = frameNumber;
      picture.isLeftOut = isBlind && !picture.isRead && picture.repeatedFrameCount > limits.repeatedFrameCount;
    }
    return picture.isLeftOut;
  };
  /** The picture kept for each canvas, texture, framebuffer or view. */
  const pictures = new WeakMap();
  const pictureOf = (drawnOnto) => {
    let picture = pictures.get(drawnOnto);
    if (!picture) pictures.set(drawnOnto, (picture = newPicture()));
    return picture;
  };
  /** One layer and size of a texture is a picture of its own: an atlas or a cube is made a piece at a time. */
  const texturePieces = new WeakMap();
  const texturePictureOf = (texture, pieceKey) => {
    let pieces = texturePieces.get(texture);
    if (!pieces) texturePieces.set(texture, (pieces = new Map()));
    let picture = pieces.get(pieceKey);
    if (!picture) pieces.set(pieceKey, (picture = newPicture()));
    return picture;
  };
  const markTextureRead = (texture) => {
    if (!texture) return;
    if (pictures.has(texture)) pictures.get(texture).isRead = true;
    for (const picture of texturePieces.get(texture)?.values() ?? []) picture.isRead = true;
  };
  const markCanvasRead = (source) => {
    if (typeof HTMLCanvasElement !== "undefined" && source instanceof HTMLCanvasElement) pictureOf(source).isRead = true;
  };
  /** Puts a way round a browser's method: made(original) answers the function that stands in its place. */
  const wrap = (prototype, methodName, made) => {
    const original = prototype?.[methodName];
    if (typeof original === "function") prototype[methodName] = made(original);
  };
  const wrapDraws = (prototype, methodNames, isDrawLeftOut) => {
    for (const methodName of methodNames)
      wrap(
        prototype,
        methodName,
        (original) =>
          function (...given) {
            if (!isBlind || !isDrawLeftOut(this, methodName, given)) return original.apply(this, given);
          },
      );
  };

  // WebGL: the framebuffer bound says which picture a draw goes to, by the first texture it holds.
  const framebufferTargets = { drawAndRead: 0x8d40, read: 0x8ca8 };
  const webglPrototypes = [window.WebGLRenderingContext?.prototype, window.WebGL2RenderingContext?.prototype].filter(Boolean);
  /** By context: { draw, read } (the framebuffers bound, null for the canvas), and isFeedingBack while a draw fills buffers. */
  const bindings = new WeakMap();
  const bindingsOf = (webglContext) => {
    let bound = bindings.get(webglContext);
    if (!bound) bindings.set(webglContext, (bound = { draw: null, read: null, isFeedingBack: false }));
    return bound;
  };
  const framebufferPictures = new WeakMap();
  const wrappedExtensions = new WeakSet();
  const framebufferPictureOf = (webglContext, framebuffer) => (framebuffer === null ? pictureOf(webglContext.canvas) : (framebufferPictures.get(framebuffer) ?? pictureOf(framebuffer)));
  // Bindings are followed from the first, so a player blinded later is judged by what it bound before.
  for (const prototype of webglPrototypes) {
    wrap(prototype, "bindFramebuffer", (original) => function (target, framebuffer) {
      const bound = bindingsOf(this);
      if (target !== framebufferTargets.read) bound.draw = framebuffer ?? null;
      if (target === framebufferTargets.drawAndRead || target === framebufferTargets.read) bound.read = framebuffer ?? null;
      return original.call(this, target, framebuffer);
    });
    const attached = (webglContext, target, attachment, held, pieceKey) => {
      const framebuffer = bindingsOf(webglContext)[target === framebufferTargets.read ? "read" : "draw"];
      // The first colour, or the depth of one with no colour (a shadow map), stands for the framebuffer.
      const isColor = attachment === 0x8ce0;
      if (framebuffer && held && (isColor || !framebufferPictures.has(framebuffer))) framebufferPictures.set(framebuffer, texturePictureOf(held, pieceKey));
    };
    wrap(prototype, "framebufferTexture2D", (original) => function (target, attachment, side, texture, level) {
      attached(this, target, attachment, texture, `${side} ${level}`);
      return original.call(this, target, attachment, side, texture, level);
    });
    wrap(prototype, "framebufferTextureLayer", (original) => function (target, attachment, texture, level, layer) {
      attached(this, target, attachment, texture, `${layer} ${level}`);
      return original.call(this, target, attachment, texture, level, layer);
    });
    wrap(prototype, "framebufferRenderbuffer", (original) => function (target, attachment, renderbufferTarget, renderbuffer) {
      attached(this, target, attachment, renderbuffer, "whole");
      return original.call(this, target, attachment, renderbufferTarget, renderbuffer);
    });
    // Particles stepped on the graphics card go into buffers, which a game may read: those draws are its own work.
    wrap(prototype, "beginTransformFeedback", (original) => function (...given) {
      bindingsOf(this).isFeedingBack = true;
      return original.apply(this, given);
    });
    wrap(prototype, "endTransformFeedback", (original) => function () {
      bindingsOf(this).isFeedingBack = false;
      return original.call(this);
    });
    wrap(prototype, "getExtension", (original) => function (extensionName) {
      const extension = original.call(this, extensionName);
      if (!extension || wrappedExtensions.has(extension)) return extension;
      wrappedExtensions.add(extension);
      // An extension's draws, on the extension itself: it knows no context, so it's told its own.
      for (const methodName of ["drawArraysInstancedANGLE", "drawElementsInstancedANGLE", "multiDrawArraysWEBGL", "multiDrawElementsWEBGL", "multiDrawArraysInstancedWEBGL", "multiDrawElementsInstancedWEBGL"]) {
        const draw = extension[methodName];
        if (typeof draw !== "function") continue;
        extension[methodName] = (...given) => {
          if (!isBlind || !isWebglDrawLeftOut(this)) draw.apply(extension, given);
        };
      }
      return extension;
    });
    wrap(prototype, "readPixels", (original) => function (...given) {
      framebufferPictureOf(this, bindingsOf(this).read).isRead = true;
      return original.apply(this, given);
    });
  }
  const isWebglDrawLeftOut = (webglContext) => {
    const bound = bindingsOf(webglContext);
    return !bound.isFeedingBack && isLeftOut(framebufferPictureOf(webglContext, bound.draw));
  };

  // WebGPU: a pass draws into a view of a texture; the canvas hands out a new texture each frame, all one picture.
  /** By view or by the canvas's texture: the picture it shows. */
  const viewPictures = new WeakMap();
  const viewPieces = new WeakMap();
  const leftOutPasses = new WeakSet();
  wrap(window.GPUCanvasContext?.prototype, "getCurrentTexture", (original) => function () {
    const texture = original.call(this);
    viewPictures.set(texture, pictureOf(this.canvas));
    return texture;
  });
  wrap(window.GPUTexture?.prototype, "createView", (original) => function (descriptor) {
    const view = original.call(this, descriptor);
    if (viewPictures.has(this)) viewPictures.set(view, viewPictures.get(this));
    else viewPieces.set(view, { texture: this, pieceKey: `${descriptor?.baseArrayLayer ?? 0} ${descriptor?.baseMipLevel ?? 0}` });
    return view;
  });
  const viewPictureOf = (view) => {
    let picture = viewPictures.get(view);
    if (picture) return picture;
    const piece = viewPieces.get(view);
    // A pass may be given the texture itself.
    picture = piece ? texturePictureOf(piece.texture, piece.pieceKey) : texturePictureOf(view, "0 0");
    viewPictures.set(view, picture);
    return picture;
  };
  wrap(window.GPUCommandEncoder?.prototype, "beginRenderPass", (original) => function (descriptor) {
    const pass = original.call(this, descriptor);
    if (isBlind) {
      const target = [...(descriptor.colorAttachments ?? [])].find(Boolean)?.view ?? descriptor.depthStencilAttachment?.view;
      if (target && isLeftOut(viewPictureOf(target))) leftOutPasses.add(pass);
    }
    return pass;
  });
  wrap(window.GPUCommandEncoder?.prototype, "copyTextureToBuffer", (original) => function (source, ...rest) {
    markTextureRead(source?.texture);
    return original.call(this, source, ...rest);
  });

  // A canvas's own 2D drawing: left out only in a frame that starts by wiping the whole canvas, as the frames before it
  // did, so what a game draws once, or adds to bit by bit, is never lost.
  const isWholeWipe = (canvasContext, methodName, given) => {
    if (methodName !== "clearRect" && methodName !== "fillRect" && methodName !== "drawImage") return false;
    // drawImage takes (image, x, y), (image, x, y, width, height) or (image, a part of it, x, y, width, height).
    const box = methodName !== "drawImage" ? given.slice(0, 4) : given.length === 9 ? given.slice(5) : given.length === 5 ? given.slice(1) : [given[1], given[2], given[0]?.width, given[0]?.height];
    const [x, y, width, height] = box.map(Number);
    const transform = canvasContext.getTransform();
    if (transform.b !== 0 || transform.c !== 0) return false;
    const slackPx = 1;
    const leftPx = transform.a * x + transform.e;
    const topPx = transform.d * y + transform.f;
    const { width: canvasWidthPx, height: canvasHeightPx } = canvasContext.canvas;
    return leftPx <= slackPx && topPx <= slackPx && leftPx + transform.a * width >= canvasWidthPx - slackPx && topPx + transform.d * height >= canvasHeightPx - slackPx;
  };
  const isCanvasDrawLeftOut = (canvasContext, methodName, given) => {
    if (methodName === "drawImage") markCanvasRead(given[0]);
    // One not in the page is a picture the game draws from.
    if (!canvasContext.canvas.isConnected) return false;
    return isLeftOut(pictureOf(canvasContext.canvas), () => isWholeWipe(canvasContext, methodName, given));
  };

  // The draw calls themselves are only stepped round from the first time the player is blind: a player who never is
  // draws through the browser's own.
  let isDrawingWrapped = false;
  const wrapDrawing = () => {
    if (isDrawingWrapped) return;
    isDrawingWrapped = true;
    const webglDrawNames = ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced", "drawRangeElements", "clear", "clearBufferfv", "clearBufferiv", "clearBufferuiv", "clearBufferfi", "blitFramebuffer"];
    for (const prototype of webglPrototypes) wrapDraws(prototype, webglDrawNames, isWebglDrawLeftOut);
    wrapDraws(window.GPURenderPassEncoder?.prototype, ["draw", "drawIndexed", "drawIndirect", "drawIndexedIndirect", "executeBundles"], (pass) => leftOutPasses.has(pass));
    wrapDraws(window.CanvasRenderingContext2D?.prototype, ["clearRect", "fillRect", "strokeRect", "fill", "stroke", "fillText", "strokeText", "drawImage", "putImageData"], isCanvasDrawLeftOut);
    // A canvas the game reads back or draws from is made as ever.
    wrap(window.CanvasRenderingContext2D?.prototype, "getImageData", (original) => function (...given) {
      markCanvasRead(this.canvas);
      return original.apply(this, given);
    });
    for (const methodName of ["toDataURL", "toBlob", "captureStream"])
      wrap(window.HTMLCanvasElement.prototype, methodName, (original) => function (...given) {
        markCanvasRead(this);
        return original.apply(this, given);
      });
    wrap(window, "createImageBitmap", (original) => function (source, ...rest) {
      markCanvasRead(source);
      return original.call(window, source, ...rest);
    });
  };

  // The page itself, its interface over the game, is laid out as ever and never painted; presses still reach it.
  const unseenStyle = new CSSStyleSheet();
  unseenStyle.replaceSync("html { opacity: 0 !important; }");
  const hidePage = () => {
    const others = [...document.adoptedStyleSheets].filter((sheet) => sheet !== unseenStyle);
    document.adoptedStyleSheets = isBlind ? [...others, unseenStyle] : others;
  };

  // ---- Sound: to no speaker, its clock running on ----
  const audioContexts = [];
  const quiet = (audioContext) => audioContext.setSinkId?.(isBlind ? { type: "none" } : "").catch(() => {});
  if (window.AudioContext) {
    window.AudioContext = class AudioContext extends window.AudioContext {
      constructor(...given) {
        super(...given);
        audioContexts.push(new WeakRef(this));
        if (isBlind) quiet(this);
      }
    };
  }

  // ---- Blind or shown ----
  const handlers = [];
  let changeNumber = 0;
  const tellBench = (message) => {
    try {
      window.top.postMessage(message, benchOrigin);
    } catch {
      // The page above is no bench's: nobody to tell.
    }
  };
  const setBlind = async (isBlindNow) => {
    if (isBlindNow === isBlind) return;
    isBlind = isBlindNow;
    const ownChangeNumber = ++changeNumber;
    if (isBlind) wrapDrawing();
    hidePage();
    for (const heldContext of audioContexts) {
      const audioContext = heldContext.deref();
      if (audioContext) quiet(audioContext);
    }
    paceByClock();
    // To the game its page came into view, or went out of it.
    if (isBehind()) {
      isTellingGame = true;
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
      isTellingGame = false;
    }
    const heard = handlers.map(async (handler) => handler({ isBlind }));
    if (isBlind) return tellBench({ kind: "zaisma-bench-blind-set", isBlind: true, isPictureUp: false });
    // Shown: told once whoever draws says its picture is up, and the browser has painted twice since.
    const pictureUp = Promise.allSettled(heard).then(() => new Promise((painted) => browserFrame.call(window, () => browserFrame.call(window, painted)))).then(() => true);
    const isPictureUp = await Promise.race([pictureUp, new Promise((settle) => browserTimers.setTimeout.call(window, () => settle(false), limits.pictureWaitTimeoutMs))]);
    if (ownChangeNumber === changeNumber) tellBench({ kind: "zaisma-bench-blind-set", isBlind: false, isPictureUp });
  };
  /**
   * For whoever draws the game: isBlind says whether to, now, and listen(handler) hears each change as { isBlind }. A
   * handler told the player is shown may answer a promise, settled once its picture is up. Answers a way to stop hearing.
   */
  window.ZaismaBlind = {
    get isBlind() {
      return isBlind;
    },
    listen(handler) {
      handlers.push(handler);
      return () => {
        if (handlers.includes(handler)) handlers.splice(handlers.indexOf(handler), 1);
      };
    },
  };
  window.addEventListener("message", (event) => {
    if (event.origin !== benchOrigin || event.source !== window.top || event.data?.kind !== "zaisma-bench-blind") return;
    setBlind(event.data.isBlind === true);
  });
  tellBench({ kind: "zaisma-bench-blind-ask" });
}
