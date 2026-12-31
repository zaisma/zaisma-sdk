// @zaisma/piece: how a JavaScript piece opens its settings and hooks, the same way in every piece
// (docs/PIECES.md, "Settings and hooks"). A piece states its settings and hooks once, in its piece.json; this
// reads that statement and gives the game what it changes a piece through: settings that are checked and can be
// turned up while playing, and hooks the piece calls. Plain JavaScript with no dependencies, the same in a
// browser and on a game server.

/** An error of a piece: code is stable, field names the setting, hook or argument at fault (or is null), fix says what to do. */
export class PieceError extends Error {
  constructor(pieceName, code, { message, field = null, fix }) {
    super(message);
    this.name = "PieceError";
    this.pieceName = pieceName;
    this.code = code;
    this.field = field;
    this.fix = fix;
  }
}

/** A stated name in JavaScript's style: jump_height_m is jumpHeightM. */
export function camelName(statedName) {
  return statedName.replace(/_([a-z0-9])/g, (whole, letter) => letter.toUpperCase());
}

function checkedStatement(statement) {
  if (statement === null || typeof statement !== "object" || typeof statement.name !== "string" || !Array.isArray(statement.settings) || !Array.isArray(statement.hooks)) {
    throw new TypeError("This takes the piece's own statement: what its piece.json.js gives as its default.");
  }
  return statement;
}

const isPlainObject = (given) => given !== null && typeof given === "object" && !Array.isArray(given);
const quoted = (names) => names.map((name) => `"${name}"`).join(", ");

/** What a setting takes, in words, for an error's message. */
function takes(stated) {
  if (stated.value_kind === "number") return `a number from ${stated.minimum_number} to ${stated.maximum_number}`;
  if (stated.value_kind === "integer") return `a whole number from ${stated.minimum_number} to ${stated.maximum_number}`;
  if (stated.value_kind === "boolean") return "true or false";
  if (stated.value_kind === "choice") return `one of ${quoted(stated.choices)}`;
  if (stated.value_kind === "text") return `text of up to ${stated.maximum_character_count} characters`;
  return 'a colour as six hex digits, like "#3fa9f5"';
}

/** Whether a setting takes what was given. */
function isTaken(stated, given) {
  if (stated.value_kind === "number" || stated.value_kind === "integer") {
    return typeof given === "number" && Number.isFinite(given) && given >= stated.minimum_number && given <= stated.maximum_number && (stated.value_kind === "number" || Number.isInteger(given));
  }
  if (stated.value_kind === "boolean") return typeof given === "boolean";
  if (stated.value_kind === "choice") return stated.choices.includes(given);
  if (stated.value_kind === "text") return typeof given === "string" && given.length <= stated.maximum_character_count;
  return typeof given === "string" && /^#[0-9a-fA-F]{6}$/.test(given);
}

/** One handler's throw never stops a piece or the handlers after it: it's logged, and the piece carries on. */
function callSafely(pieceName, what, handler, given) {
  try {
    return handler(...given);
  } catch (error) {
    console.error(`${pieceName}: ${what} threw, so it was skipped.`, error);
    return undefined;
  }
}

/**
 * Opens a piece's settings from its statement, starting from their defaults with the game's own on top.
 * Throws PieceError "unknown_setting" or "bad_setting" for what the game gave.
 */
export function openSettings(statement, givenSettings = {}) {
  const pieceName = checkedStatement(statement).name;
  const statedByName = new Map(statement.settings.map((stated) => [camelName(stated.name), stated]));
  const current = new Map([...statedByName].map(([name, stated]) => [name, stated.default_value]));
  const listeners = new Set();
  const statedOf = (name) => {
    const stated = statedByName.get(name);
    if (!stated) {
      throw new PieceError(pieceName, "unknown_setting", {
        message: `${pieceName} has no setting "${name}".`,
        field: String(name),
        fix: statedByName.size ? `Its settings are: ${quoted([...statedByName.keys()])}. If the one you want is missing, tell the piece's maker: a piece is changed through its settings and hooks, never its files.` : "It has no settings.",
      });
    }
    return stated;
  };
  /** Checks every change before any applies, so a set that's refused changes nothing. */
  const checked = (changes) => {
    if (!isPlainObject(changes)) throw new PieceError(pieceName, "bad_setting", { message: `${pieceName}'s settings are given as an object of names and what to set them to.`, field: null, fix: 'Give an object, like { jumpHeightM: 3 }.' });
    const entries = [];
    for (const [name, given] of Object.entries(changes)) {
      const stated = statedOf(name);
      if (!isTaken(stated, given)) throw new PieceError(pieceName, "bad_setting", { message: `${pieceName}'s ${name} takes ${takes(stated)}, and got ${JSON.stringify(given) ?? String(given)}.`, field: name, fix: `Give ${takes(stated)}.` });
      entries.push([name, stated.value_kind === "color" ? given.toLowerCase() : given]);
    }
    return entries;
  };
  const apply = (entries) => {
    const changes = [];
    for (const [name, newValue] of entries) {
      const earlierValue = current.get(name);
      if (earlierValue === newValue) continue;
      current.set(name, newValue);
      changes.push({ name, newValue, earlierValue });
    }
    for (const change of changes) for (const listener of [...listeners]) callSafely(pieceName, `a listener of the setting ${change.name}`, listener, [change]);
  };
  apply(checked(givenSettings));
  return {
    get(name) {
      statedOf(name);
      return current.get(name);
    },
    set(changes) {
      apply(checked(changes));
    },
    reset(names = [...statedByName.keys()]) {
      apply(names.map((name) => [name, statedOf(name).default_value]));
    },
    get values() {
      return Object.fromEntries(current);
    },
    list() {
      return [...statedByName].map(([name, stated]) => ({
        name,
        statedName: stated.name,
        valueKind: stated.value_kind,
        currentValue: current.get(name),
        defaultValue: stated.default_value,
        minimumNumber: stated.minimum_number,
        maximumNumber: stated.maximum_number,
        maximumCharacterCount: stated.maximum_character_count,
        choices: stated.choices ? [...stated.choices] : null,
        summary: stated.summary,
      }));
    },
    onChange(listener) {
      if (typeof listener !== "function") throw new PieceError(pieceName, "bad_setting", { message: "onChange takes a function.", field: null, fix: "Give a function: it's called with { name, newValue, earlierValue } after each change." });
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * Opens a piece's hooks from its statement, with the handlers the game gave when it made the piece. Answers
 * { hooks, tell, ask }: hooks is the game's side (on, off, list); tell and ask are the piece's own, for calling
 * them. Throws PieceError "unknown_hook" or "bad_hook" for what the game gave.
 */
export function openHooks(statement, givenHooks = {}) {
  const pieceName = checkedStatement(statement).name;
  const statedByName = new Map(statement.hooks.map((stated) => [camelName(stated.name), stated]));
  const handlersByName = new Map([...statedByName.keys()].map((name) => [name, []]));
  const statedOf = (name) => {
    const stated = statedByName.get(name);
    if (!stated) {
      throw new PieceError(pieceName, "unknown_hook", {
        message: `${pieceName} has no hook "${name}".`,
        field: String(name),
        fix: statedByName.size ? `Its hooks are: ${quoted([...statedByName.keys()])}. If the one you want is missing, tell the piece's maker: a piece is changed through its settings and hooks, never its files.` : "It has no hooks.",
      });
    }
    return stated;
  };
  const hooks = {
    on(name, handler) {
      statedOf(name);
      if (typeof handler !== "function") throw new PieceError(pieceName, "bad_hook", { message: `${pieceName}'s hook ${name} takes a function.`, field: name, fix: "Give a function: the piece's reference says what it's called with." });
      handlersByName.get(name).push(handler);
      return () => hooks.off(name, handler);
    },
    off(name, handler) {
      statedOf(name);
      const handlers = handlersByName.get(name);
      const index = handlers.indexOf(handler);
      if (index !== -1) handlers.splice(index, 1);
    },
    list() {
      return [...statedByName].map(([name, stated]) => ({ name, statedName: stated.name, hookKind: stated.hook_kind, summary: stated.summary }));
    },
  };
  if (!isPlainObject(givenHooks)) throw new PieceError(pieceName, "bad_hook", { message: `${pieceName}'s hooks are given as an object of names and functions.`, field: null, fix: "Give an object, like { landed: (landing) => playSound() }." });
  for (const [name, handler] of Object.entries(givenHooks)) hooks.on(name, handler);
  const ownHook = (name, hookKind, call) => {
    const stated = statedByName.get(name);
    if (stated?.hook_kind === hookKind) return [...handlersByName.get(name)];
    // The piece's own mistake, not the game's: its code and its statement disagree.
    throw new PieceError(pieceName, "wrong_hook_kind", { message: `${pieceName} called ${call}("${name}"), and its statement has ${stated ? `"${name}" as ${stated.hook_kind === "event" ? "an event" : "a decision"}` : `no hook "${name}"`}.`, field: name, fix: `Tell the piece's maker: tell is for a hook stated as an event, ask for one stated as a decision.` });
  };
  return {
    hooks,
    /** Whether the game handles a hook: for a piece that does something of its own when nobody listens. */
    hasHandlers: (name) => handlersByName.get(name)?.length > 0,
    tell(name, ...details) {
      for (const handler of ownHook(name, "event", "tell")) callSafely(pieceName, `a handler of the hook ${name}`, handler, details);
    },
    ask(name, proposal, ...details) {
      let answer = proposal;
      for (const handler of ownHook(name, "decision", "ask")) {
        const given = callSafely(pieceName, `a handler of the hook ${name}`, handler, [answer, ...details]);
        if (given !== undefined) answer = given;
      }
      return answer;
    },
  };
}

/**
 * Opens both at once, from what the game gave the piece's create call: { settings, hooks } beside the piece's
 * own arguments. Answers { settings, hooks, tell, ask, refuse }; refuse(code, { message, field, fix }) throws the
 * piece's own PieceError.
 */
export function openPiece(statement, given = {}) {
  const pieceName = checkedStatement(statement).name;
  if (!isPlainObject(given)) throw new PieceError(pieceName, "bad_setting", { message: `${pieceName} is made with an object.`, field: null, fix: "Give an object, like { settings: {}, hooks: {} }." });
  const settings = openSettings(statement, given.settings ?? {});
  const { hooks, hasHandlers, tell, ask } = openHooks(statement, given.hooks ?? {});
  return {
    settings,
    hooks,
    hasHandlers,
    tell,
    ask,
    refuse(code, { message, field = null, fix }) {
      throw new PieceError(pieceName, code, { message, field, fix });
    },
  };
}

const KEPT_OPTIONS = ["keptFormatVersionNumber", "settingNames", "readState", "restoreState"];

/**
 * Opens what a piece keeps of its own between plays, for any save to keep: some of its settings (the player's own
 * choices, like how fast the mouse turns the view) and state of its own (the controls the player chose), as plain
 * data. Answers { kept, changed }: put kept on the piece as piece.kept, where a save finds it; call changed() after
 * the piece's own state changes, so the save writes it. A setting is kept once it differs from what it was when the
 * piece was made, so a game that changes its own default later still reaches players who never changed it.
 */
export function openKept(statement, settings, options = {}) {
  const pieceName = checkedStatement(statement).name;
  const refuse = (code, message, field, fix) => {
    throw new PieceError(pieceName, code, { message, field, fix });
  };
  if (!isPlainObject(options)) refuse("bad_kept", "openKept takes an object of options.", null, `Give { ${KEPT_OPTIONS.join(", ")} }.`);
  for (const name of Object.keys(options)) if (!KEPT_OPTIONS.includes(name)) refuse("bad_kept", `openKept has no option "${name}".`, name, `Its options are: ${quoted(KEPT_OPTIONS)}.`);
  const { keptFormatVersionNumber = 1, settingNames = [], readState = null, restoreState = null } = options;
  if (!Number.isInteger(keptFormatVersionNumber) || keptFormatVersionNumber < 1) refuse("bad_kept", "keptFormatVersionNumber is a whole number from 1.", "keptFormatVersionNumber", "Start at 1, and add 1 each time the shape of what the piece keeps changes; restoreState gets the number it was kept with.");
  if (!Array.isArray(settingNames)) refuse("bad_kept", "settingNames is a list of the piece's setting names.", "settingNames", 'Give a list, like ["mouseLookRadPerPx"].');
  const statedNames = new Map(statement.settings.map((stated) => [camelName(stated.name), stated.name]));
  for (const name of settingNames) if (!statedNames.has(name)) refuse("unknown_setting", `${pieceName} keeps the setting "${name}", which its statement doesn't have.`, name, "Name only settings its piece.json states, in JavaScript's style.");
  if ((readState === null) !== (restoreState === null)) refuse("bad_kept", "readState and restoreState come together.", readState === null ? "readState" : "restoreState", "Give both: readState answers the piece's own state as plain data, restoreState(keptState, keptFormatVersionNumber) brings it back, and restoreState(null) puts back what it had when made.");
  for (const [name, given] of [["readState", readState], ["restoreState", restoreState]]) if (given !== null && typeof given !== "function") refuse("bad_kept", `${name} takes a function.`, name, `Give a function, or leave out both readState and restoreState.`);

  const baseline = new Map(settingNames.map((name) => [name, settings.get(name)]));
  const listeners = new Set();
  let isRestoring = false;
  const changed = () => {
    if (isRestoring) return;
    for (const listener of [...listeners]) callSafely(pieceName, "a listener of what it keeps", listener, []);
  };
  settings.onChange((change) => {
    if (baseline.has(change.name)) changed();
  });

  const kept = {
    pieceName,
    keptFormatVersionNumber,
    /** What the piece keeps now, as plain data: the kept settings that differ from what they were when it was made, and its own state. */
    read() {
      const settingValues = {};
      for (const [name, baselineValue] of baseline) {
        const currentValue = settings.get(name);
        if (currentValue !== baselineValue) settingValues[statedNames.get(name)] = currentValue;
      }
      return { kept_format_version_number: keptFormatVersionNumber, setting_values: settingValues, piece_state: readState ? JSON.parse(JSON.stringify(readState() ?? null)) : null };
    },
    /**
     * Brings back what read answered, in an earlier play: answers whether it took it. A record kept by a newer
     * version of the piece is left alone (false), so the save keeps it as it is. null puts back what the piece had
     * when made. A kept setting the piece no longer takes is skipped, and so is state its restore refuses.
     */
    restore(record) {
      if (record !== null && (!isPlainObject(record) || !Number.isInteger(record.kept_format_version_number))) return false;
      if (record !== null && record.kept_format_version_number > keptFormatVersionNumber) return false;
      isRestoring = true;
      try {
        const settingValues = record === null || !isPlainObject(record.setting_values) ? {} : record.setting_values;
        for (const [name, baselineValue] of baseline) {
          const statedName = statedNames.get(name);
          const keptValue = Object.hasOwn(settingValues, statedName) ? settingValues[statedName] : baselineValue;
          try {
            settings.set({ [name]: keptValue });
          } catch {
            settings.set({ [name]: baselineValue }); // A newer piece takes another range: its own value stands.
          }
        }
        if (restoreState) {
          const pieceState = record === null ? null : (record.piece_state ?? null);
          callSafely(pieceName, "restoreState", restoreState, [pieceState, record === null ? keptFormatVersionNumber : record.kept_format_version_number]);
        }
      } finally {
        isRestoring = false;
      }
      return true;
    },
    /** Calls listener whenever what the piece keeps changes. Answers a function that stops it. */
    onChange(listener) {
      if (typeof listener !== "function") refuse("bad_kept", "kept.onChange takes a function.", null, "Give a function: it's called with nothing whenever what the piece keeps changes.");
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return { kept, changed };
}

// The frame ledger: what each piece's own work costs a frame, counted in one place for the page so whatever
// draws the game (Zaisma's engine) can say what every piece cost and what was the game's own. A piece wraps the
// calls a game makes every frame (countWork); time inside a call of another piece counts to that other piece, so
// each millisecond is counted once. One ledger for the page, whatever copies of this file the page holds.

const WORK_LEDGER_KEY = Symbol.for("zaisma.frame_ledger");
const nowMs = () => globalThis.performance.now();

function workLedger() {
  return (globalThis[WORK_LEDGER_KEY] ??= { workingPieceNames: [], workDurationsMs: new Map(), markedMs: 0, startedMs: null });
}

function countUntil(ledger, untilMs) {
  const pieceName = ledger.workingPieceNames[ledger.workingPieceNames.length - 1];
  ledger.workDurationsMs.set(pieceName, (ledger.workDurationsMs.get(pieceName) ?? 0) + (untilMs - ledger.markedMs));
}

/** A piece's work begins: every beginWork is ended by one endWork, in a finally where the work between can throw. */
export function beginWork(pieceName) {
  const ledger = workLedger();
  const startedMs = nowMs();
  if (ledger.workingPieceNames.length > 0) countUntil(ledger, startedMs);
  else ledger.startedMs ??= startedMs;
  ledger.workingPieceNames.push(pieceName);
  ledger.markedMs = startedMs;
}

/** The piece whose work is under way now (the one begun last), or null outside any piece's work. */
export function workingPieceName() {
  const names = workLedger().workingPieceNames;
  return names.length > 0 ? names[names.length - 1] : null;
}

/** The work begun last is over. */
export function endWork() {
  const ledger = workLedger();
  if (ledger.workingPieceNames.length === 0) return;
  const endedMs = nowMs();
  countUntil(ledger, endedMs);
  ledger.workingPieceNames.pop();
  ledger.markedMs = endedMs;
}

/**
 * Counts a piece's calls into the frame ledger: the named methods of `piece` (what the piece answers a game) are
 * timed from now on. Name the calls a game makes every frame. Answers `piece`.
 */
export function countWork(pieceName, piece, methodNames) {
  for (const methodName of methodNames) {
    const method = piece[methodName];
    if (typeof method !== "function") throw new TypeError(`${pieceName} has no method "${methodName}" to count the work of.`);
    piece[methodName] = function countedWork(...given) {
      beginWork(pieceName);
      try {
        return method.apply(this, given);
      } finally {
        endWork();
      }
    };
  }
  return piece;
}

// The answer of takeWork and its entries are made once and written over at each take: it runs every frame.
const takenWork = { started_ms: null, pieces: [] };
const spareTakenPieces = [];
function takePieceWork(workDurationMs, pieceName) {
  const takenIndex = takenWork.pieces.length;
  const taken = (spareTakenPieces[takenIndex] ??= { piece_name: "", work_duration_ms: 0 });
  taken.piece_name = pieceName;
  taken.work_duration_ms = workDurationMs;
  takenWork.pieces.push(taken);
}

/**
 * Takes what was counted since the last take, for whoever keeps the page's frames (Zaisma's engine, once a frame):
 * { started_ms, pieces: [{ piece_name, work_duration_ms }] }. started_ms is when the first of that work began, on
 * performance.now()'s clock, or null with no work counted. The answer is the same object at every take, written
 * over by the next: read it before taking again.
 */
export function takeWork() {
  const ledger = workLedger();
  takenWork.started_ms = ledger.startedMs;
  takenWork.pieces.length = 0;
  ledger.workDurationsMs.forEach(takePieceWork);
  ledger.workDurationsMs.clear();
  ledger.startedMs = null;
  return takenWork;
}

// ---- Graphics work ledger ----
//
// A piece that gives the graphics card work of its own (compute passes on the engine's device) is the only one that can
// time it: the engine times what it draws. What the piece says here is counted beside the engine's own in every frame,
// so the frame ledger shows it and whatever sizes the picture to the device leaves room for it.

const GRAPHICS_LEDGER_KEY = Symbol.for("zaisma.graphics_ledger");
/** What a piece said counts for this long: one that stopped working says nothing more. */
const GRAPHICS_WORK_KEPT_DURATION_MS = 1000;

function graphicsLedger() {
  return (globalThis[GRAPHICS_LEDGER_KEY] ??= new Map());
}

/** Says what a piece's own work takes the graphics card a frame, in milliseconds. It counts in every frame until the piece says otherwise, for a second at most. */
export function noteGraphicsWork(pieceName, frameDurationMs) {
  const ledger = graphicsLedger();
  const noted = ledger.get(pieceName);
  if (noted === undefined) {
    ledger.set(pieceName, { frameDurationMs, notedMs: nowMs() });
    return;
  }
  noted.frameDurationMs = frameDurationMs;
  noted.notedMs = nowMs();
}

/** Calls each(pieceName, frameDurationMs) for every piece that said what its work takes the graphics card, for whoever keeps the page's frames. */
export function readGraphicsWork(each) {
  const sinceMs = nowMs() - GRAPHICS_WORK_KEPT_DURATION_MS;
  graphicsLedger().forEach((noted, pieceName) => each(pieceName, noted.notedMs < sinceMs ? 0 : noted.frameDurationMs));
}

// ---- Network message ledger ----
//
// Room message handling runs outside requestAnimationFrame (on WebSocket arrival), so the frame ledger counts how
// much time reading room messages took since the last frame and how old the newest room update is. One ledger for
// the page, shared across copies of this file.

const NETWORK_LEDGER_KEY = Symbol.for("zaisma.network_ledger");
const takenNetworkWork = { message_duration_ms: 0, message_count: 0, last_room_update_at_ms: null };

function networkLedger() {
  return (globalThis[NETWORK_LEDGER_KEY] ??= { messageDurationMs: 0, messageCount: 0, lastRoomUpdateAtMs: null });
}

/** Records a room message handled on this page: how long reading it took and when it arrived (performance.now()). */
export function noteRoomMessage(durationMs, arrivedAtMs = nowMs()) {
  const ledger = networkLedger();
  if (durationMs > 0) ledger.messageDurationMs += durationMs;
  ledger.messageCount += 1;
  ledger.lastRoomUpdateAtMs = arrivedAtMs;
}

/**
 * Takes what room message reading cost since the last take, for the frame ledger:
 * { message_duration_ms, message_count, last_room_update_at_ms }. Same object overwritten at each take.
 */
export function takeNetworkWork() {
  const ledger = networkLedger();
  takenNetworkWork.message_duration_ms = ledger.messageDurationMs;
  takenNetworkWork.message_count = ledger.messageCount;
  takenNetworkWork.last_room_update_at_ms = ledger.lastRoomUpdateAtMs;
  ledger.messageDurationMs = 0;
  ledger.messageCount = 0;
  return takenNetworkWork;
}

// ---- What the cameras see ----
//
// Work that only shows (a body's pose, a place's moving parts) can ease off where no camera looks. Whatever draws
// the game says what each of its cameras sees, once a draw; a piece asks whether a spot is in any of them. One
// list for the page, like the frame ledger's: pieces loaded from different folders share it.

const VIEWS_KEY = Symbol.for("zaisma.views");
/** A view not drawn for this long is forgotten: its camera stopped, or its canvas went. */
const VIEW_KEPT_DURATION_MS = 500;

function views() {
  return (globalThis[VIEWS_KEY] ??= new Map());
}

/**
 * Says what a camera sees, at each draw. viewKey is anything of the drawer's own (its canvas); planes is the view's
 * sides as numbers four at a time (x, y, z, d), each facing in: a point is inside a side when x*px + y*py + z*pz + d
 * is zero or more, with (x, y, z) of length 1. eyeM is where the camera is, { x, y, z }.
 */
export function showView(viewKey, planes, eyeM) {
  const known = views();
  const view = known.get(viewKey);
  // A view shown before keeps its record: this runs at every draw.
  if (view === undefined) {
    known.set(viewKey, { planes, eyeM: { x: eyeM.x, y: eyeM.y, z: eyeM.z }, drawnMs: nowMs() });
    return;
  }
  view.planes = planes;
  view.eyeM.x = eyeM.x;
  view.eyeM.y = eyeM.y;
  view.eyeM.z = eyeM.z;
  view.drawnMs = nowMs();
}

/**
 * How far a ball round a spot of the scene (metres) is from the nearest camera that has it in view, as last drawn:
 * Infinity when it's in no camera's view, 0 when nothing has said what it sees (a piece never eases off on a
 * guess). In view isn't seen: a wall may stand between, so what's far in view can ease off too. askedMs: what the clock
 * (performance.now()) says, for whoever asks of hundreds of spots at once and reads it once.
 */
export function seenDistanceM(centerM, radiusM, askedMs = nowMs()) {
  const known = views();
  const sinceMs = askedMs - VIEW_KEPT_DURATION_MS;
  let hasView = false;
  let nearestM = Infinity;
  for (const [viewKey, view] of known) {
    if (view.drawnMs < sinceMs) {
      known.delete(viewKey);
      continue;
    }
    hasView = true;
    const { planes, eyeM } = view;
    let isInside = true;
    for (let firstIndex = 0; firstIndex < planes.length && isInside; firstIndex += 4) isInside = planes[firstIndex] * centerM.x + planes[firstIndex + 1] * centerM.y + planes[firstIndex + 2] * centerM.z + planes[firstIndex + 3] >= -radiusM;
    if (isInside) nearestM = Math.min(nearestM, Math.hypot(centerM.x - eyeM.x, centerM.y - eyeM.y, centerM.z - eyeM.z));
  }
  return hasView ? nearestM : 0;
}

/**
 * Where the camera nearest a spot is, as last drawn, into into ({ x, y, z }), which it answers: for what happens to the eye
 * itself, going under water or into smoke. Null when nothing has said what it sees.
 */
export function nearestEyeM(toM, into = { x: 0, y: 0, z: 0 }) {
  const sinceMs = nowMs() - VIEW_KEPT_DURATION_MS;
  let nearestM = Infinity;
  for (const { eyeM, drawnMs } of views().values()) {
    const awayM = Math.hypot(toM.x - eyeM.x, toM.y - eyeM.y, toM.z - eyeM.z);
    if (drawnMs < sinceMs || awayM >= nearestM) continue;
    nearestM = awayM;
    into.x = eyeM.x;
    into.y = eyeM.y;
    into.z = eyeM.z;
  }
  return nearestM === Infinity ? null : into;
}

// ---- The page's language ----
//
// One language for the page, read by every piece that shows words. A game with the language piece (@zaisma/language)
// says which it's in and says its lines; every other piece says its own words in the same one, from a file for each
// language it has, loaded only once that language is in use. Without the language piece everything stays in English,
// so a screen never mixes two. One for the page, whatever copies of this file the page holds.

const PAGE_LANGUAGE_KEY = Symbol.for("zaisma.page_language");

/** A line as it's written in English, with its values in it: what's said with no language piece on the page. */
function plainWords(text, values) {
  let said = text;
  if (isPlainObject(text)) said = (typeof values?.count === "number" ? text[new Intl.PluralRules("en").select(values.count)] : undefined) ?? text.other ?? "";
  said = String(said ?? "");
  const noteIndex = said.indexOf(" || ");
  if (noteIndex !== -1) said = said.slice(0, noteIndex);
  if (!values || !said.includes("{")) return said;
  return said.replace(/\{([a-z][A-Za-z0-9]*)\}/g, (whole, valueName) => {
    const given = values[valueName];
    if (given === undefined || given === null) return whole;
    return isPlainObject(given) && given.text !== undefined ? plainWords(given.text, given.values) : String(given);
  });
}

function createPageLanguage() {
  /** Whoever says lines in the language in use: the language piece's, or null for English. */
  let speaker = null;
  const listeners = new Set();
  const openedWords = new Set();
  const page = {
    get languageCode() {
      return speaker?.languageCode ?? "en";
    },
    get directionName() {
      return speaker?.directionName ?? "ltr";
    },
    /** The languages a player can choose between, and how: for a menu. Null with no language piece on the page. */
    get choices() {
      return speaker?.choices ?? null;
    },
    /** Says one of the game's own lines (a prompt's text, a page's title) in the language in use. */
    say(text, values = null) {
      if (isPlainObject(text) && text.text !== undefined) return speaker ? speaker.say(text) : plainWords(text.text, text.values);
      return speaker ? speaker.say(text, values) : plainWords(text, values);
    },
    onChanged(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    openWords(pieceName, wordLoaders, onChanged = null) {
      const loadedByCode = new Map();
      const opened = {
        words: null,
        /** Loads the piece's words nearest a language, where it has any. Never fails: a file that didn't load leaves English. */
        async load(languageCode, bestLanguageOf) {
          const nearestCode = bestLanguageOf([languageCode], Object.keys(wordLoaders));
          if (nearestCode === null || loadedByCode.has(nearestCode)) return;
          try {
            const loaded = await wordLoaders[nearestCode]();
            loadedByCode.set(nearestCode, loaded.default ?? loaded);
          } catch (error) {
            console.warn(`${pieceName}: its words for "${nearestCode}" didn't load, so it stays in English.`, error);
          }
        },
        settle() {
          const nearestCode = speaker ? speaker.bestLanguageOf([speaker.languageCode], Object.keys(wordLoaders)) : null;
          opened.words = nearestCode === null ? null : (loadedByCode.get(nearestCode) ?? null);
          return nearestCode === null || opened.words !== null;
        },
        tell() {
          if (onChanged) callSafely(pieceName, "drawing in another language", onChanged, []);
        },
      };
      openedWords.add(opened);
      /** Settles the words it needs now, and tells the piece once they're there. */
      opened.follow = () => {
        if (opened.settle()) return false;
        const followedSpeaker = speaker;
        void opened.load(speaker.languageCode, speaker.bestLanguageOf).then(() => {
          if (speaker !== followedSpeaker || !openedWords.has(opened)) return;
          opened.settle();
          if (opened.words !== null) opened.tell();
        });
        return true;
      };
      opened.follow();
      return {
        /** Says one of the piece's own lines. */
        say: (text, values = null) => (speaker ? speaker.sayFrom(opened.words, pieceName, text, values) : plainWords(text, values)),
        /** Says a line the game gave the piece. */
        sayGiven: (text, values = null) => page.say(text, values),
        /** Says a line that's the game's or the piece's own (an action's "Jump"): in the game's words where it has it, else in the piece's. */
        sayEither: (text, values = null) => (speaker && opened.words !== null && typeof text === "string" && Object.hasOwn(opened.words, text) && !speaker.hasLine(text) ? speaker.sayFrom(opened.words, pieceName, text, values) : page.say(text, values)),
        get languageCode() {
          return page.languageCode;
        },
        get directionName() {
          return page.directionName;
        },
        get choices() {
          return page.choices;
        },
        letGo() {
          openedWords.delete(opened);
        },
      };
    },
    /** For the language piece: every open piece's words for a language, before it's spoken, so a screen changes all at once. */
    async loadWords(languageCode, bestLanguageOf) {
      await Promise.all([...openedWords].map((opened) => opened.load(languageCode, bestLanguageOf)));
    },
    /** For the language piece: the language in use from now on, or null for English. */
    speak(nextSpeaker) {
      speaker = nextSpeaker;
      for (const opened of [...openedWords]) {
        opened.follow();
        opened.tell();
      }
      for (const listener of [...listeners]) callSafely("@zaisma/piece", "a listener of the page's language", listener, []);
    },
  };
  return page;
}

/** The page's one language: which it is, the game's own lines said in it, and word of a change. */
export function pageLanguage() {
  return (globalThis[PAGE_LANGUAGE_KEY] ??= createPageLanguage());
}

/**
 * Opens a piece's own words: its English lines are in its code, and wordLoaders has a function for each other language that
 * loads its file ({ lt: () => import("./words/lt.js") }, each exporting { "Resume": "Tęsti" } as its default). Answers
 * { say, sayGiven, sayEither, languageCode, directionName, choices, letGo }; onChanged is called whenever the words are other ones.
 */
export function openWords(pieceName, wordLoaders, onChanged = null) {
  return pageLanguage().openWords(pieceName, wordLoaders, onChanged);
}

// ---- The game clock ----
//
// One clock for the page, read by every piece: slow motion, a hit-stop, a freeze or a pause is set once here and
// physics, characters, animation, effects, sound and the camera all follow. It keeps two lines of time. What's seen
// and heard always follows the time scale. The fixed steps follow it while the game plays alone; in a room they keep
// the room's pace, so only what this player sees and hears slows, unless the game shares its time scale (then
// whoever is in charge slows the room's steps and every player's game follows the same pace).
//
// A piece never counts time of its own: it passes the time it's given through seenTimeMs or stepTimeMs, and a
// length of time through seenDurationSec. While nothing has asked the clock for anything, those answer exactly
// what they were given.

const GAME_CLOCK_KEY = Symbol.for("zaisma.game_clock");
const CLOCK_PIECE_NAME = "@zaisma/piece";
/** The fastest the game clock runs, in percent. */
export const MAXIMUM_TIME_SCALE_PCT = 400;
/** How far behind the room what's seen may fall while this player's time runs slower than the room's. */
export const MAXIMUM_SEEN_LAG_SEC = 3;
/** A given frame's time further than this from the device's clock is on another clock: the device's is used instead. */
const CLOCK_FRAME_NEAR_MS = 1000;
/** The longest stretch a changing time scale is summed over in one go. */
const CLOCK_SUM_STRETCH_MS = 4;
const CLOCK_MAXIMUM_STRETCH_COUNT = 256;
/** Catching up with the room: how much faster than the room what's seen runs at most, how fast that eases in, and the lag it eases out over. */
const CATCH_UP_MAXIMUM_RATE_NUMBER = 1;
const CATCH_UP_RATE_CHANGE_PER_SEC = 4;
const CATCH_UP_EASE_OUT_MS = 250;
/** The slowest the last of a lag is caught up at, so it ends instead of creeping towards the room for seconds. */
const CATCH_UP_LEAST_RATE_NUMBER = 0.05;
const ROOM_PACE_MODES = ["alone", "in_charge", "own_view", "room"];
const LONGEST_CLOCK_DURATION_SEC = 600;

const refuseClock = (message, field, fix) => {
  throw new PieceError(CLOCK_PIECE_NAME, "bad_argument", { message, field, fix });
};
const smoothShare = (shareNumber) => (shareNumber <= 0 ? 0 : shareNumber >= 1 ? 1 : shareNumber * shareNumber * (3 - 2 * shareNumber));

function checkedClockOptions(given, known, what) {
  if (!isPlainObject(given)) refuseClock(`${what} takes an object.`, null, `Give { ${known.join(", ")} }.`);
  for (const name of Object.keys(given)) if (!known.includes(name)) refuseClock(`${what} has no "${name}".`, name, `It takes: ${known.join(", ")}.`);
  return given;
}
function checkedTimeScalePct(timeScalePct, what) {
  if (typeof timeScalePct !== "number" || !(timeScalePct >= 0 && timeScalePct <= MAXIMUM_TIME_SCALE_PCT)) refuseClock(`${what}'s timeScalePct is ${JSON.stringify(timeScalePct) ?? String(timeScalePct)}.`, "timeScalePct", `Give a number from 0 to ${MAXIMUM_TIME_SCALE_PCT}: 100 is the game's own pace, 25 a quarter of it, 0 stands still.`);
  return timeScalePct;
}
function checkedDurationSec(durationSec, field, what, minimumSec = 0) {
  if (typeof durationSec !== "number" || !(durationSec >= minimumSec && durationSec <= LONGEST_CLOCK_DURATION_SEC)) refuseClock(`${what}'s ${field} is ${JSON.stringify(durationSec) ?? String(durationSec)}.`, field, `Give seconds from ${minimumSec} to ${LONGEST_CLOCK_DURATION_SEC}.`);
  return durationSec;
}

/**
 * Makes a game clock of its own: for a test, or a game that runs two worlds. A game reads the page's with
 * gameClock(). readRealMs answers the device's clock in milliseconds (performance.now() left out); a test gives
 * its own and moves the clock with advance(realMs).
 */
export function createGameClock(given = {}) {
  checkedClockOptions(given, ["readRealMs", "isFrameHeld"], "createGameClock");
  const readRealMs = given.readRealMs ?? (() => globalThis.performance.now());
  if (typeof readRealMs !== "function") refuseClock("readRealMs isn't a function.", "readRealMs", "Give a function answering the device's clock in milliseconds, or leave it out.");
  /** The page's clock moves once a frame, whichever piece asks first: a frame stays open until the page's code has run. */
  const isFrameHeld = given.isFrameHeld === true;

  let lastRealMs = null;
  let isFrameOpen = false;
  let openedAtDeviceMs = 0;
  /** Time the game was played, in milliseconds: the device's, less every pause. What a hit-stop and slow motion last by. */
  let playMs = 0;
  let seenOffsetMs = 0;
  let stepOffsetMs = 0;
  let frameSeenRateNumber = 1;
  let frameStepRateNumber = 1;
  let seenLagMs = 0;
  let catchUpRateNumber = 0;
  let wasStandingStill = false;

  // What the game asked for.
  const base = { fromPct: 100, toPct: 100, startedPlayMs: 0, easeDurationMs: 0 };
  let slow = null;
  let hitStopUntilPlayMs = -Infinity;
  let isFrozen = false;
  /** Who holds the clock paused, each with whether its hold only counts while the game plays alone. */
  const pauseHolders = new Map();
  let roomPace = null;
  const listeners = new Set();
  let toldTimeScalePct = 100;
  let toldIsPaused = false;

  const paceMode = () => {
    if (roomPace === null) return "alone";
    const mode = roomPace.paceMode();
    return ROOM_PACE_MODES.includes(mode) ? mode : "own_view";
  };
  const isAloneNow = () => paceMode() === "alone";
  const isPausedNow = () => {
    if (pauseHolders.size === 0) return false;
    const isAlone = isAloneNow();
    for (const isAloneOnly of pauseHolders.values()) if (!isAloneOnly || isAlone) return true;
    return false;
  };
  /** Whether nothing asks the clock for anything: time passes as given, to the last bit. */
  const isPlain = () => base.toPct === 100 && base.fromPct === 100 && slow === null && !isFrozen && hitStopUntilPlayMs <= playMs && pauseHolders.size === 0;

  const basePctAt = (atPlayMs) => {
    if (base.easeDurationMs <= 0 || atPlayMs >= base.startedPlayMs + base.easeDurationMs) return base.toPct;
    return base.fromPct + (base.toPct - base.fromPct) * smoothShare((atPlayMs - base.startedPlayMs) / base.easeDurationMs);
  };
  /** The time scale the game's requests come to at a moment, hit-stops and a freeze left out: what sound follows. */
  const heardPctAt = (atPlayMs) => {
    const basePct = basePctAt(atPlayMs);
    if (slow === null || atPlayMs >= slow.startedPlayMs + slow.durationMs) return basePct;
    const sinceMs = atPlayMs - slow.startedPlayMs;
    if (slow.easeDurationMs <= 0) return slow.timeScalePct;
    if (sinceMs < slow.easeDurationMs) return slow.fromPct + (slow.timeScalePct - slow.fromPct) * smoothShare(sinceMs / slow.easeDurationMs);
    const leftMs = slow.durationMs - sinceMs;
    return leftMs >= slow.easeDurationMs ? slow.timeScalePct : basePct + (slow.timeScalePct - basePct) * smoothShare(leftMs / slow.easeDurationMs);
  };
  const ownPctAt = (atPlayMs) => (isFrozen || atPlayMs < hitStopUntilPlayMs ? 0 : heardPctAt(atPlayMs));
  /** Requests that are over are dropped, so a clock nothing asks anything of is plain again. */
  const settle = () => {
    if (slow !== null && playMs >= slow.startedPlayMs + slow.durationMs) slow = null;
    if (base.easeDurationMs > 0 && playMs >= base.startedPlayMs + base.easeDurationMs) {
      base.fromPct = base.toPct;
      base.easeDurationMs = 0;
    }
    if (base.easeDurationMs <= 0) base.fromPct = base.toPct;
  };

  /** How much of the game's own time passes in the next durationMs of play, in milliseconds: the time scale summed over it. */
  function ownScaledMs(durationMs) {
    const stretchCount = Math.min(Math.max(Math.ceil(durationMs / CLOCK_SUM_STRETCH_MS), 1), CLOCK_MAXIMUM_STRETCH_COUNT);
    const stretchMs = durationMs / stretchCount;
    let scaledMs = 0;
    for (let stretchIndex = 0; stretchIndex < stretchCount; stretchIndex += 1) {
      const fromPlayMs = playMs + stretchIndex * stretchMs;
      // A hit-stop that ends inside a stretch stops only its own part of it.
      const stoppedMs = isFrozen ? stretchMs : Math.min(Math.max(hitStopUntilPlayMs - fromPlayMs, 0), stretchMs);
      if (stoppedMs < stretchMs) scaledMs += (heardPctAt(fromPlayMs + (stoppedMs + stretchMs) / 2) / 100) * (stretchMs - stoppedMs);
    }
    return scaledMs;
  }

  function tellChange() {
    const timeScalePct = clock.timeScalePct;
    const isPaused = isPausedNow();
    if (timeScalePct === toldTimeScalePct && isPaused === toldIsPaused) return;
    const change = { timeScalePct, earlierTimeScalePct: toldTimeScalePct, isPaused };
    toldTimeScalePct = timeScalePct;
    toldIsPaused = isPaused;
    for (const listener of [...listeners]) callSafely(CLOCK_PIECE_NAME, "a listener of the game clock", listener, [change]);
  }

  /** Moves both lines of time on by durationMs of the device's clock. */
  function pass(durationMs) {
    const mode = paceMode();
    const isDriving = mode === "alone" || mode === "in_charge";
    const isPaused = isPausedNow();
    if (isPlain() && isDriving && seenLagMs === 0) {
      playMs += durationMs;
      frameSeenRateNumber = 1;
      frameStepRateNumber = 1;
      wasStandingStill = false;
      return;
    }
    // The game's own requests, as a share of this stretch: nothing while paused, and none of them where the room's pace is whoever is in charge's.
    const ownRateNumber = isPaused ? 0 : mode === "room" ? 1 : isPlain() ? 1 : ownScaledMs(durationMs) / durationMs;
    if (!isPaused) playMs += durationMs;
    settle();
    const roomRateNumber = isDriving ? ownRateNumber : Math.min(Math.max(roomPace.roomTimeScalePct() / 100, 0), MAXIMUM_TIME_SCALE_PCT / 100);
    const stepMs = durationMs * roomRateNumber;
    let seenMs;
    if (isDriving) {
      // The steps are this clock's own: what's seen runs with them, and catches up whatever it fell behind a room before.
      seenMs = stepMs;
      if (seenLagMs > 0) {
        const caughtUpMs = Math.min(seenLagMs, durationMs * 2);
        seenMs += caughtUpMs;
        seenLagMs -= caughtUpMs;
      }
    } else if (ownRateNumber < 1) {
      // Slower than the room: what's seen falls behind it, as far as MAXIMUM_SEEN_LAG_SEC; standing still, it holds.
      if (ownRateNumber > 0 && wasStandingStill) seenLagMs = Math.min(seenLagMs, MAXIMUM_SEEN_LAG_SEC * 1000);
      seenMs = ownRateNumber > 0 && seenLagMs >= MAXIMUM_SEEN_LAG_SEC * 1000 ? stepMs : stepMs * ownRateNumber;
      seenLagMs += stepMs - seenMs;
      catchUpRateNumber = 0;
    } else {
      // Back at the room's pace: what's seen catches the room up, a little faster than it and never with a jump.
      if (wasStandingStill) seenLagMs = Math.min(seenLagMs, MAXIMUM_SEEN_LAG_SEC * 1000);
      seenMs = stepMs;
      if (seenLagMs > 0 && stepMs > 0) {
        const wantedRateNumber = Math.min(CATCH_UP_MAXIMUM_RATE_NUMBER, Math.max(seenLagMs / CATCH_UP_EASE_OUT_MS, CATCH_UP_LEAST_RATE_NUMBER));
        const mostChangeNumber = (CATCH_UP_RATE_CHANGE_PER_SEC * durationMs) / 1000;
        catchUpRateNumber += Math.min(Math.max(wantedRateNumber - catchUpRateNumber, -mostChangeNumber), mostChangeNumber);
        // The last hundredth of a millisecond is taken whole: nothing is left to creep up on.
        const caughtUpMs = seenLagMs < 0.01 ? seenLagMs : Math.min(seenLagMs, stepMs * catchUpRateNumber);
        seenMs += caughtUpMs;
        seenLagMs -= caughtUpMs;
      } else if (seenLagMs <= 0) catchUpRateNumber = 0;
    }
    wasStandingStill = !isDriving && ownRateNumber <= 0;
    seenOffsetMs += seenMs - durationMs;
    stepOffsetMs += stepMs - durationMs;
    frameSeenRateNumber = seenMs / durationMs;
    frameStepRateNumber = stepMs / durationMs;
  }

  const closeFrame = () => {
    isFrameOpen = false;
  };

  const clock = {
    /**
     * Moves the clock to the frame's time on the device's clock (requestAnimationFrame's timestamp; left out, the
     * time now). Every piece calls it as it updates and only the first call of a frame moves it, so a game needn't.
     */
    advance(realMs) {
      // Asked again and again in a frame: answered before a clock is read.
      if (isFrameHeld && isFrameOpen && !(typeof realMs === "number" && realMs > openedAtDeviceMs)) return;
      const deviceMs = readRealMs();
      const isGivenNear = typeof realMs === "number" && Math.abs(realMs - deviceMs) < CLOCK_FRAME_NEAR_MS;
      if (isFrameHeld) {
        // The same frame until the page's code has run, or a later frame's own time is given.
        if (isFrameOpen && !(isGivenNear && realMs > openedAtDeviceMs)) return;
        isFrameOpen = true;
        openedAtDeviceMs = deviceMs;
        const timer = globalThis.setTimeout?.(closeFrame, 0);
        if (timer === undefined) isFrameOpen = false;
        else timer.unref?.();
      }
      const nowRealMs = isGivenNear ? realMs : deviceMs;
      if (lastRealMs === null) lastRealMs = nowRealMs;
      else if (nowRealMs > lastRealMs) {
        const durationMs = nowRealMs - lastRealMs;
        lastRealMs = nowRealMs;
        pass(durationMs);
      }
      tellChange();
    },

    /** The time scale in force now for what's seen, in percent: 100 the game's own pace, 0 while paused, frozen or in a hit-stop. */
    get timeScalePct() {
      if (isPausedNow()) return 0;
      const mode = paceMode();
      const ownPct = mode === "room" ? 100 : ownPctAt(playMs);
      return mode === "alone" || mode === "in_charge" ? ownPct : (ownPct * Math.min(Math.max(roomPace.roomTimeScalePct(), 0), MAXIMUM_TIME_SCALE_PCT)) / 100;
    },
    /** The time scale what's heard follows, in percent: the same with hit-stops left out (a hit's own sound plays through its stop). */
    get heardTimeScalePct() {
      if (isPausedNow() || isFrozen) return 0;
      const mode = paceMode();
      const ownPct = mode === "room" ? 100 : heardPctAt(playMs);
      return mode === "alone" || mode === "in_charge" ? ownPct : (ownPct * Math.min(Math.max(roomPace.roomTimeScalePct(), 0), MAXIMUM_TIME_SCALE_PCT)) / 100;
    },
    /** How fast the fixed steps ran over the newest frame, in percent of the device's clock. */
    get stepRatePct() {
      return frameStepRateNumber * 100;
    },
    /** How fast what's seen ran over the newest frame, in percent of the device's clock: past the time scale while it catches a room up. */
    get seenRatePct() {
      return frameSeenRateNumber * 100;
    },
    /** How far behind the room what's seen is, in seconds: above 0 only in a room, while this player's time ran slower than the room's and until it has caught up. */
    get seenLagSec() {
      return seenLagMs / 1000;
    },
    /** Whether what's seen stands still in a room that runs on: the picture holds where it is. */
    get isSeenHeld() {
      return seenLagMs > 0 && frameSeenRateNumber === 0;
    },
    get isPaused() {
      return isPausedNow();
    },
    /** Whether the game plays alone: in no room, or in one nobody else is in that this game is in charge of. */
    get isAlone() {
      return isAloneNow();
    },
    /** Whether something that joined a room has said how its pace and this clock go together (followRoom): the online core does. */
    get isInRoom() {
      return roomPace !== null;
    },

    /** Sets the game's time scale, from now on: { timeScalePct, easeDurationSec }. easeDurationSec (0 left out) eases to it. */
    setTimeScale(change) {
      const { timeScalePct, easeDurationSec = 0 } = checkedClockOptions(change, ["timeScalePct", "easeDurationSec"], "setTimeScale");
      checkedTimeScalePct(timeScalePct, "setTimeScale");
      checkedDurationSec(easeDurationSec, "easeDurationSec", "setTimeScale");
      base.fromPct = basePctAt(playMs);
      base.toPct = timeScalePct;
      base.startedPlayMs = playMs;
      base.easeDurationMs = easeDurationSec * 1000;
      settle();
      tellChange();
    },
    /**
     * Pauses the game: time stands still until every holder has resumed. { holderName, isAloneOnly }: holderName
     * ("game" left out) says who holds it, so a menu's pause and the game's own never undo each other; isAloneOnly
     * holds it only while the game plays alone, as a menu does.
     */
    pause(hold = {}) {
      const { holderName = "game", isAloneOnly = false } = checkedClockOptions(hold, ["holderName", "isAloneOnly"], "pause");
      if (typeof holderName !== "string" || holderName.length === 0 || holderName.length > 64) refuseClock("pause's holderName isn't a name.", "holderName", 'Give a short name of who pauses, like "cutscene", or leave it out.');
      if (typeof isAloneOnly !== "boolean") refuseClock("pause's isAloneOnly isn't true or false.", "isAloneOnly", "Give true for a pause that only counts while the game plays alone, or leave it out.");
      pauseHolders.set(holderName, isAloneOnly);
      tellChange();
    },
    /** Lets a holder's pause go: { holderName } ("game" left out). */
    resume(hold = {}) {
      const { holderName = "game" } = checkedClockOptions(hold, ["holderName"], "resume");
      pauseHolders.delete(holderName);
      tellChange();
    },
    /** A hit-stop: time stands still for durationSec of the device's clock, then goes on as it was (in slow motion, if it was). */
    hitStop(stop) {
      const { durationSec } = checkedClockOptions(stop, ["durationSec"], "hitStop");
      checkedDurationSec(durationSec, "durationSec", "hitStop");
      hitStopUntilPlayMs = Math.max(hitStopUntilPlayMs, playMs + durationSec * 1000);
      tellChange();
    },
    /**
     * Slow motion for a while: { timeScalePct, durationSec, easeDurationSec }. Time eases to timeScalePct, stays, and
     * eases back to the game's time scale, durationSec of the device's clock in all. A new one takes over from where
     * the last one is.
     */
    slowMotion(motion) {
      const { timeScalePct, durationSec, easeDurationSec = 0.2 } = checkedClockOptions(motion, ["timeScalePct", "durationSec", "easeDurationSec"], "slowMotion");
      checkedTimeScalePct(timeScalePct, "slowMotion");
      checkedDurationSec(durationSec, "durationSec", "slowMotion", 0.001);
      checkedDurationSec(easeDurationSec, "easeDurationSec", "slowMotion");
      slow = { timeScalePct, fromPct: heardPctAt(playMs), startedPlayMs: playMs, durationMs: durationSec * 1000, easeDurationMs: Math.min(easeDurationSec, durationSec / 2) * 1000 };
      tellChange();
    },
    /** Freezes time until unfreeze(): a game's own stop (a time-stop power), apart from a pause. */
    freeze() {
      isFrozen = true;
      tellChange();
    },
    unfreeze() {
      isFrozen = false;
      tellChange();
    },
    /** Drops everything asked of the clock: no pause, freeze, hit-stop or slow motion, and the time scale back at 100. Time itself never jumps. */
    reset() {
      slow = null;
      isFrozen = false;
      hitStopUntilPlayMs = -Infinity;
      pauseHolders.clear();
      Object.assign(base, { fromPct: 100, toPct: 100, startedPlayMs: playMs, easeDurationMs: 0 });
      tellChange();
    },
    /** Calls listener({ timeScalePct, earlierTimeScalePct, isPaused }) whenever the time scale in force changes. Answers a function that stops it. */
    onTimeScaleChanged(listener) {
      if (typeof listener !== "function") refuseClock("onTimeScaleChanged takes a function.", "listener", "Give a function: it's called with { timeScalePct, earlierTimeScalePct, isPaused }.");
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /**
     * A time on the device's clock (or any clock that runs with it), as what's seen has it: for animation, effects and
     * anything drawn. Left out, the frame's own. The first call of a frame moves the clock.
     */
    seenTimeMs(realMs) {
      clock.advance(realMs);
      return (typeof realMs === "number" ? realMs : lastRealMs) + seenOffsetMs;
    },
    /** A length of the device's time over the newest frame, as what's seen has it: a frame's deltaSec, scaled. */
    seenDurationSec(durationSec) {
      clock.advance();
      return durationSec * frameSeenRateNumber;
    },
    /** A time on the device's clock, as the fixed steps have it: what a piece that counts its own steps counts them by. */
    stepTimeMs(realMs) {
      clock.advance(realMs);
      return (typeof realMs === "number" ? realMs : lastRealMs) + stepOffsetMs;
    },
    /** A length of the device's time over the newest frame, as the fixed steps have it. */
    stepDurationSec(durationSec) {
      clock.advance();
      return durationSec * frameStepRateNumber;
    },

    /**
     * For whatever joins a room (the online core does): says how the room's pace and this clock go together.
     * pace is { paceMode(), roomTimeScalePct() }. paceMode answers "alone" (nobody else is in the room and this game
     * is in charge: the clock is the room's), "in_charge" (the game shares its time scale and this game is in charge),
     * "own_view" (the room keeps its pace and this clock slows only what this player sees and hears) or "room" (the
     * room's pace is whoever is in charge's, and this game's own requests wait). roomTimeScalePct answers the room's
     * pace where this clock doesn't set it. Answers a function that leaves the room.
     */
    followRoom(pace) {
      if (!isPlainObject(pace) || typeof pace.paceMode !== "function" || typeof pace.roomTimeScalePct !== "function") refuseClock("followRoom takes { paceMode, roomTimeScalePct }, both functions.", "pace", "Give paceMode() answering one of " + quoted(ROOM_PACE_MODES) + " and roomTimeScalePct() answering the room's pace in percent.");
      roomPace = pace;
      tellChange();
      return () => {
        if (roomPace !== pace) return;
        roomPace = null;
        tellChange();
      };
    },
  };
  return clock;
}

/** The page's game clock: one for the page, whatever copies of this file the page holds. */
export function gameClock() {
  return (globalThis[GAME_CLOCK_KEY] ??= createGameClock({ isFrameHeld: true }));
}

/** A time on the device's clock as what's seen has it, by the page's game clock: gameClock().seenTimeMs. */
export const seenTimeMs = (realMs) => gameClock().seenTimeMs(realMs);
/** A frame's length as what's seen has it, by the page's game clock: gameClock().seenDurationSec. */
export const seenDurationSec = (durationSec) => gameClock().seenDurationSec(durationSec);
/** A time on the device's clock as the fixed steps have it, by the page's game clock: gameClock().stepTimeMs. */
export const stepTimeMs = (realMs) => gameClock().stepTimeMs(realMs);
/** A frame's length as the fixed steps have it, by the page's game clock: gameClock().stepDurationSec. */
export const stepDurationSec = (durationSec) => gameClock().stepDurationSec(durationSec);
