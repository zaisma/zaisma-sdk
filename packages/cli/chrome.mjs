// Headless Chrome, for `zaisma check` on a shader's folder and Zaisma's own scripts that look at pages in a real browser
// (scripts/chrome.mjs), driven over its DevTools protocol with Node's own WebSocket (Node 22 or newer), so it needs no dependency and
// never downloads a browser. Chrome is the one in CHROME_PATH, the system's, or one Playwright or @puppeteer/browsers downloaded.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

/** Where Chrome is on each system, when it's installed. */
const SYSTEM_CHROMES = [
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ...[process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean).map((folder) => join(folder, "Google/Chrome/Application/chrome.exe")),
];

/** A Chrome on this machine, or null: CHROME_PATH, the system's, then one downloaded into downloadFolders (as @puppeteer/browsers lays them out), puppeteer's own cache, or Playwright's. */
export function findChrome(downloadFolders = []) {
  const downloaded = [...downloadFolders, join(homedir(), ".cache/puppeteer")].flatMap((folder) => downloadedChromes(folder));
  return [process.env.CHROME_PATH, ...SYSTEM_CHROMES, ...downloaded, ...playwrightChromes()].find((candidate) => candidate && existsSync(candidate)) ?? null;
}

const newestFirst = (names) => names.sort((first, second) => second.localeCompare(first, "en", { numeric: true }));
const listed = (folder) => (existsSync(folder) ? readdirSync(folder) : []);

/** Chrome for Testing that @puppeteer/browsers installed in a folder (<folder>/chrome/<platform>-<build>/chrome-<platform>/…), newest first. */
function downloadedChromes(folder) {
  return newestFirst(listed(join(folder, "chrome"))).flatMap((build) =>
    listed(join(folder, "chrome", build))
      .filter((name) => name.startsWith("chrome-"))
      .flatMap((name) => {
        const inside = join(folder, "chrome", build, name);
        return [join(inside, "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"), join(inside, "chrome"), join(inside, "chrome.exe")];
      }),
  );
}

/** Chromium that Playwright downloaded, newest first. */
function playwrightChromes() {
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), process.platform === "darwin" ? "Library/Caches/ms-playwright" : process.platform === "win32" ? "AppData/Local/ms-playwright" : ".cache/ms-playwright");
  return newestFirst(listed(cache).filter((name) => name.startsWith("chromium-"))).flatMap((name) =>
    ["chrome-mac-arm64", "chrome-mac", "chrome-mac-x64"]
      .map((folder) => join(cache, name, folder, "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"))
      .concat(join(cache, name, "chrome-mac/Chromium.app/Contents/MacOS/Chromium"), join(cache, name, "chrome-linux64/chrome"), join(cache, name, "chrome-linux/chrome"), join(cache, name, "chrome-win/chrome.exe"), join(cache, name, "chrome-win64/chrome.exe")),
  );
}

/**
 * What Chrome starts with besides its profile. It never touches the machine's GPU: WebGL in software (SwiftShader, as on Zaisma's check and
 * on machines without a GPU), or with isDrawingOnCpu --disable-gpu, for the layout check, which measures boxes, not pixels (no WebGL on a Mac, SwiftShader on Linux).
 * test/node/chrome-no-gpu.test.ts holds this, and that nothing else starts a Chrome. With fakeCameraVideoPath, its only camera is that file.
 */
export function chromeFlags({ isDrawingOnCpu = false, fakeCameraVideoPath = "" } = {}) {
  // Always muted: a scripted Chrome never plays sound on the Mac it runs on.
  const drawing = isDrawingOnCpu ? ["--disable-gpu"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
  // A test's camera: Chrome plays the file (Motion JPEG) as the only camera there is, over and over, and answers its own camera question
  // with yes, so no real camera is ever opened and no person is asked.
  const fakeCamera = fakeCameraVideoPath ? ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-video-capture=${fakeCameraVideoPath}`] : [];
  return ["--headless=new", "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check", ...drawing, "--autoplay-policy=no-user-gesture-required", "--mute-audio", "--hide-scrollbars", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", ...fakeCamera];
}

/**
 * Headless Chrome at path, without the machine's GPU (chromeFlags), and a DevTools connection to it: send(method, parameters, sessionId),
 * listen(sessionId, onEvent) and close(). Its pointer lock is a pretend one (pretendPointerLock). A Chrome that doesn't answer is started again (startWithinTries), and then fails by name.
 */
export async function openChrome(path, profilePrefix, { isDrawingOnCpu = false, startLimitMs = CHROME_START_LIMIT_MS, fakeCameraVideoPath = "", ...others } = {}) {
  const unknownOptions = Object.keys(others);
  if (unknownOptions.length) throw new Error(`openChrome has no option ${unknownOptions.join(", ")}: its options are isDrawingOnCpu, startLimitMs and fakeCameraVideoPath, and every Chrome runs without the machine's GPU.`);
  await sweepOrphans();
  return startWithinTries(() => startChrome(path, profilePrefix, { isDrawingOnCpu, fakeCameraVideoPath }, startLimitMs));
}

/** How long a Chrome may take to answer on its DevTools connection. It takes seconds; on GitHub's runners one in ten takes 40 or more, and one now and then never answers. */
export const CHROME_START_LIMIT_MS = 60_000;
const CHROME_START_TRY_COUNT = 3;

/** A Chrome that never answered, which says nothing about what it was started to look at. */
export class ChromeStartStalled extends Error {}

/** What startOnce answers, starting it again when it stalled, and saying so: the last try's stall, or any other failure, is thrown. */
export async function startWithinTries(startOnce, say = (line) => process.stderr.write(`${line}\n`)) {
  for (let tryNumber = 1; ; tryNumber++) {
    try {
      return await startOnce();
    } catch (error) {
      if (!(error instanceof ChromeStartStalled) || tryNumber === CHROME_START_TRY_COUNT) throw error;
      say(`${process.env.GITHUB_ACTIONS ? "::warning::" : ""}${error.message} It's started again.`);
    }
  }
}

/** A DevTools connection to a Chrome's browser address: send(method, parameters, sessionId), and listeners, each called with every event. */
async function connectDevTools(address) {
  const socket = new WebSocket(address);
  await new Promise((resolve, reject) => ((socket.onopen = resolve), (socket.onerror = reject)));
  let nextMessageNumber = 1;
  const waiting = new Map();
  const listeners = new Set();
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && waiting.has(message.id)) {
      const { resolve, reject } = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    } else if (message.method) for (const listener of listeners) listener(message);
  };
  const send = (method, parameters = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = nextMessageNumber++;
      waiting.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params: parameters, ...(sessionId ? { sessionId } : {}) }));
    });
  return { socket, listeners, send };
}

/**
 * Runs in every page and frame before its own scripts: the pointer lock, pretended. Asking remembers the element, answers it as
 * pointerLockElement and fires pointerlockchange, and letting go does the same; the browser's own is replaced and never kept, so
 * nothing on the page can call it.
 */
function replacePointerLock() {
  const marker = Symbol.for("zaisma.pretend_pointer_lock");
  if (globalThis[marker]) return;
  Object.defineProperty(globalThis, marker, { value: true });
  let lockedElement = null;
  const sayChanged = (page) => setTimeout(() => page.dispatchEvent(new Event("pointerlockchange", { bubbles: true })));
  const replace = (target, name, pretendCall) => name in target && Object.defineProperty(target, name, { configurable: true, writable: true, value: pretendCall });
  async function requestPointerLock() {
    if (!this.isConnected) throw new DOMException("The element isn't in the page.", "WrongDocumentError");
    lockedElement = this;
    sayChanged(this.ownerDocument);
  }
  function exitPointerLock() {
    if (!lockedElement) return;
    lockedElement = null;
    sayChanged(this);
  }
  for (const name of ["requestPointerLock", "webkitRequestPointerLock"]) replace(Element.prototype, name, requestPointerLock);
  for (const name of ["exitPointerLock", "webkitExitPointerLock"]) replace(Document.prototype, name, exitPointerLock);
  // As the browser answers it: the element itself to the document or shadow root it's in, and its host to the ones around that.
  const pointerLockElement = {
    configurable: true,
    get() {
      let element = lockedElement?.isConnected ? lockedElement : null;
      while (element && element.getRootNode() !== this) element = element.getRootNode().host ?? null;
      return element;
    },
  };
  for (const root of [Document.prototype, ShadowRoot.prototype]) {
    for (const name of ["pointerLockElement", "webkitPointerLockElement"]) if (name in root) Object.defineProperty(root, name, pointerLockElement);
  }
}

/** The pretend pointer lock as a script for a page, for a browser another tool drives (Playwright's addInitScript). */
export const PRETEND_POINTER_LOCK_SOURCE = `(${replacePointerLock})()`;

/**
 * Puts the pretend pointer lock into every page, tab and frame of the Chrome at address, for as long as it runs. The browser's own takes
 * the computer's real cursor, even headless, from whoever is using it. It has a DevTools connection of its own, on which each page and
 * frame waits before its first script until the lock is in, so whoever drives Chrome does nothing for it and can't miss a frame. If
 * it can't be put into one, Chrome closes. Under it, the browser's own permission to lock the pointer is denied too, where Chrome has one.
 * Answers waitForTab(targetId), for whoever opens a tab and sends it on at once, and denyRealLock(browserContextId), for a new context.
 */
export async function pretendPointerLock(address) {
  const { listeners, send } = await connectDevTools(address);
  // An older Chrome has no such permission, and says so.
  const denyRealLock = (browserContextId) => send("Browser.setPermission", { permission: { name: "pointer-lock" }, setting: "denied", ...(browserContextId ? { browserContextId } : {}) }).catch(() => {});
  await denyRealLock();
  const attaching = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true };
  // Each page's and frame's lock going in, by target id; a tab may be asked about before Chrome has said it's there.
  const preparedTargets = new Map();
  const toldTargets = new Map();
  // Sent in order without waiting in between: a tab opened with noopener answers only once it runs.
  const prepare = (sessionId) =>
    Promise.all([
      send("Page.enable", {}, sessionId),
      send("Page.addScriptToEvaluateOnNewDocument", { source: PRETEND_POINTER_LOCK_SOURCE, runImmediately: true }, sessionId),
      send("Target.setAutoAttach", attaching, sessionId),
      send("Runtime.runIfWaitingForDebugger", {}, sessionId),
    ]);
  listeners.add(({ method, params: attached }) => {
    if (method !== "Target.attachedToTarget") return;
    // Everything a page starts waits, its workers too, which have no pointer to lock: they only need letting go.
    if (!["page", "iframe"].includes(attached.targetInfo.type)) return void send("Runtime.runIfWaitingForDebugger", {}, attached.sessionId).catch(() => {});
    const prepared = prepare(attached.sessionId);
    preparedTargets.set(attached.targetInfo.targetId, prepared);
    toldTargets.get(attached.targetInfo.targetId)?.(prepared);
    // A page or frame that closed meanwhile needs none. Any other would play with the real one, so Chrome closes.
    prepared.catch((error) => {
      if (/not found|closed|detached/i.test(error.message)) return;
      process.stderr.write(`The test Chrome is closed: the pretend pointer lock couldn't be put into a page (${error.message}).\n`);
      send("Browser.close").catch(() => {});
    });
  });
  await send("Target.setAutoAttach", { ...attaching, filter: [{ type: "page" }, { type: "iframe" }] });
  await Promise.all(preparedTargets.values());
  return {
    denyRealLock,
    /** Settles once the lock is in a tab just opened. */
    waitForTab: (targetId) => preparedTargets.get(targetId) ?? new Promise((resolve) => toldTargets.set(targetId, resolve)),
  };
}

async function startChrome(path, profilePrefix, flagOptions, startLimitMs) {
  // A folder for each Chrome: OWNER_FILE, which says whose it is, and Chrome's profile inside, removed before the folder so a profile
  // that can't be removed yet keeps its owner for the next sweep.
  const folder = mkdtempSync(join(tmpdir(), profilePrefix));
  const profile = join(folder, "profile");
  mkdirSync(profile);
  let child;
  try {
    child = spawn(path, [...chromeFlags(flagOptions), `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  } catch (error) {
    rmSync(folder, { recursive: true, force: true });
    throw error;
  }
  const running = { child, folder, profile };
  if (child.pid) {
    writeFileSync(join(folder, OWNER_FILE), JSON.stringify({ owner_process_id: process.pid, chrome_process_id: child.pid }));
    keepUntilExit(running);
  }
  const giveUp = (error) => {
    child.kill("SIGKILL");
    removeFolder(running);
    letGo(running);
    throw error;
  };
  let output = "";
  let limitTimer;
  const stalled = new Promise((_, reject) => {
    limitTimer = setTimeout(() => reject(new ChromeStartStalled(`Chrome didn't answer within ${startLimitMs / 1000} s. It said: ${output.slice(-500) || "nothing"}.`)), startLimitMs);
  });
  const address = await Promise.race([stalled, new Promise((resolve, reject) => {
    child.stderr.on("data", (chunk) => {
      output += chunk;
      const match = output.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) resolve(match[1]);
    });
    child.on("error", (error) => reject(error));
    child.on("exit", (code) => reject(new Error(`Chrome stopped (${code}): ${output.slice(-500)}`)));
  })]).catch(giveUp);
  const { socket, listeners, send } = await Promise.race([stalled, connectDevTools(address)]).catch(giveUp);
  // Its first answer: only then is it up.
  const { waitForTab, denyRealLock } = await Promise.race([stalled, send("Browser.getVersion").then(() => pretendPointerLock(address))]).catch((error) => {
    socket.close();
    giveUp(error);
  });
  clearTimeout(limitTimer);
  return {
    // A tab opened straight at an address loads it without waiting for the pretend pointer lock; a blank one sent there waits.
    send: async (method, parameters, sessionId) => {
      if (method === "Target.createTarget" && parameters?.url !== "about:blank") throw new Error("Open the tab at about:blank, then send it to its address with Page.navigate: only then is the pretend pointer lock in before the page's first script.");
      const answer = await send(method, parameters, sessionId);
      if (method === "Target.createTarget") await waitForTab(answer.targetId);
      if (method === "Target.createBrowserContext") await denyRealLock(answer.browserContextId);
      return answer;
    },
    listen: (sessionId, onEvent) => {
      const listener = (message) => message.sessionId === sessionId && onEvent(message.method, message.params);
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    // Chrome writes to its profile until it has exited, so it goes after.
    close: async () => {
      socket.close();
      const exited = new Promise((resolve) => (child.exitCode !== null || child.signalCode !== null ? resolve() : child.once("exit", resolve)));
      child.kill();
      await exited;
      await endAndRemove([running]);
      letGo(running);
    },
  };
}

/** The file in each Chrome's folder that says whose it is: { owner_process_id, chrome_process_id }. */
const OWNER_FILE = "zaisma-chrome-owner.json";
const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"];
/** The Chromes this process started and hasn't closed. */
const runningChromes = new Set();

// Chrome outlives the node process that started it unless something stops it: a script that exits without close(), or is stopped by a
// signal that skips its finally, would leave Chrome and its helpers running. So each one is killed when this process exits, and on
// SIGINT, SIGTERM and SIGHUP, which then end the process as they would have (a script with a handler of its own keeps its say).
function stopAll() {
  const runnings = [...runningChromes];
  runningChromes.clear();
  // Nothing can be awaited on exit, so this waits in place, only as long as Chrome's processes take to end.
  const deadlineMs = Date.now() + EXIT_TIME_LIMIT_MS;
  const pause = new Int32Array(new SharedArrayBuffer(4));
  while (killAll(runnings) && Date.now() < deadlineMs) Atomics.wait(pause, 0, 0, 50);
  for (const running of runnings) removeFolder(running);
}
async function onSignal(signal) {
  if (process.listenerCount(signal) > 1) return;
  removeHandlers();
  const runnings = [...runningChromes];
  runningChromes.clear();
  await endAndRemove(runnings);
  process.kill(process.pid, signal);
}
function addHandlers() {
  process.on("exit", stopAll);
  for (const signal of STOP_SIGNALS) process.on(signal, onSignal);
}
function removeHandlers() {
  process.off("exit", stopAll);
  for (const signal of STOP_SIGNALS) process.off(signal, onSignal);
}
function keepUntilExit(running) {
  if (!runningChromes.size) addHandlers();
  runningChromes.add(running);
}
function letGo(running) {
  if (runningChromes.delete(running) && !runningChromes.size) removeHandlers();
}

/** How long Chrome's processes get to end after SIGKILL before their folders are removed anyway: on exit, which holds the process up, and otherwise. */
const EXIT_TIME_LIMIT_MS = 2_000;
const END_TIME_LIMIT_MS = 5_000;

/**
 * Sends SIGKILL to every process of these Chromes still running (the one started here, and each whose command line names its profile:
 * the helpers, or a dead owner's Chrome), and says whether there were any. Chrome's helpers write to the profile until they've exited,
 * so a folder is removed only once this finds none.
 */
function killAll(runnings) {
  const children = runnings.flatMap(({ child }) => (child && child.exitCode === null && child.signalCode === null ? [child] : []));
  const processNumbers = profileProcessNumbers(runnings.map(({ profile }) => profile));
  for (const child of children) child.kill("SIGKILL");
  for (const processNumber of processNumbers) {
    try {
      process.kill(processNumber, "SIGKILL");
    } catch {}
  }
  return children.length > 0 || processNumbers.length > 0;
}

/** Kills these Chromes and removes their folders once their processes have ended. */
async function endAndRemove(runnings) {
  const deadlineMs = Date.now() + END_TIME_LIMIT_MS;
  while (killAll(runnings) && Date.now() < deadlineMs) await new Promise((resolve) => setTimeout(resolve, 50));
  for (const running of runnings) removeFolder(running);
}

/** The processes whose command line names one of these profiles; Windows has no ps, so none there. */
function profileProcessNumbers(profiles) {
  if (process.platform === "win32" || !profiles.length) return [];
  const listed = spawnSync("ps", ["-A", "-o", "pid=,command="], { encoding: "utf8" }).stdout ?? "";
  return listed.split("\n").flatMap((line) => {
    const [, processNumber, command] = line.match(/^\s*(\d+)\s+(.*)$/) ?? [];
    return processNumber && profiles.some((profile) => command.includes(`--user-data-dir=${profile}`)) ? [Number(processNumber)] : [];
  });
}

/** Removes a Chrome's profile, then its folder; one that can't be removed yet stays, with its owner, for the next sweep. */
function removeFolder({ folder, profile }) {
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    rmSync(folder, { recursive: true, force: true });
  } catch {}
}

const isAlive = (processNumber) => {
  try {
    process.kill(processNumber, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
};

/**
 * Kills the Chromes, and removes the folders, of owners that died without closing them (SIGKILL, a crash), so the next openChrome
 * cleans up after them; another run's Chrome, whose owner is alive, is left alone. A process is only killed when its command line names
 * the dead owner's profile, so a reused process id is never hit; on Windows only the folder is removed.
 */
async function sweepOrphans() {
  let names;
  try {
    names = readdirSync(tmpdir());
  } catch {
    return;
  }
  const orphans = names.flatMap((name) => {
    const folder = join(tmpdir(), name);
    try {
      const owner = JSON.parse(readFileSync(join(folder, OWNER_FILE), "utf8"));
      return isAlive(owner.owner_process_id) ? [] : [{ child: null, folder, profile: join(folder, "profile") }];
    } catch {
      return [];
    }
  });
  if (orphans.length) await endAndRemove(orphans);
}
