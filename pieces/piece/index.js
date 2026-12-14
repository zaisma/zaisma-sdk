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
  if (!isPlainObject(given)) throw new PieceError(pieceName, "bad_setting", { message: `${pieceName} is made with an object.`, field: null, fix: "Give an object, like { settings: { … }, hooks: { … } }." });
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
 * guess). In view isn't seen: a wall may stand between, so what's far in view can ease off too.
 */
export function seenDistanceM(centerM, radiusM) {
  const known = views();
  const sinceMs = nowMs() - VIEW_KEPT_DURATION_MS;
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
