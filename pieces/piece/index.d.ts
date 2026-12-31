/**
 * @zaisma/piece: how a JavaScript piece opens its settings and hooks, the same way in every piece.
 *
 * A piece states its settings and hooks once, in its piece.json. Its code reads that statement (as
 * ./piece.json.js) and opens them with openPiece; a game then changes the piece only through them, never
 * through its files.
 *
 * In a piece:
 *
 *   import statement from "./piece.json.js";
 *   import { openPiece } from "../piece/index.js";          // from a piece of another scope: "../../@zaisma/piece/index.js"
 *
 *   export function createJumper(given = {}) {
 *     const { settings, hooks, tell, ask, refuse } = openPiece(statement, given);
 *     function jump() {
 *       const heightM = ask("beforeJump", settings.get("jumpHeightM"));   // a decision: the game may change it
 *       // ... jump heightM high ...
 *       tell("landed", { heightM });                                       // an event: the game hears of it
 *     }
 *     return { settings, hooks, jump };
 *   }
 *
 * In a game:
 *
 *   const jumper = createJumper({ settings: { jumpHeightM: 2 }, hooks: { landed: () => playThud() } });
 *   jumper.settings.set({ jumpHeightM: 12 });               // a super jump, turned up while playing
 *   jumper.hooks.on("beforeJump", (heightM) => (isOnMoon ? heightM * 6 : heightM));
 *
 * Names are the statement's, in JavaScript's style: the setting "jump_height_m" is jumpHeightM, the hook
 * "before_jump" is beforeJump. Works the same in a browser and on a game server. No dependencies.
 */

/** What a setting can hold: a number or integer, true or false, one of its choices, text, or a colour like "#3fa9f5". */
export type SettingValue = number | boolean | string;

/** A piece's statement: its piece.json, as ./piece.json.js gives it. Its settings are each a StatedSetting, its hooks each a StatedHook. */
export interface PieceStatement {
  readonly name: string;
  readonly settings: readonly object[];
  readonly hooks: readonly object[];
}

/** A setting as a piece.json states it. */
export interface StatedSetting {
  /** In lowercase with underscores, saying what it holds and its unit: "jump_height_m". */
  name: string;
  value_kind: "number" | "integer" | "boolean" | "choice" | "text" | "color";
  default_value: SettingValue;
  /** The range of a number or an integer; null for every other kind. */
  minimum_number: number | null;
  maximum_number: number | null;
  /** How long a text may be; null for every other kind. */
  maximum_character_count: number | null;
  /** What a choice can be; null for every other kind. */
  choices: readonly string[] | null;
  summary: string;
}

/** A hook as a piece.json states it. */
export interface StatedHook {
  /** In lowercase with underscores: "before_jump", "landed". */
  name: string;
  /** "event": the piece tells the game something happened. "decision": the piece asks the game before something does, and what the game answers is what happens. */
  hook_kind: "event" | "decision";
  summary: string;
}

/** One change to a setting, as onChange's listeners get it. */
export interface SettingChange<Values, Name extends keyof Values = keyof Values> {
  name: Name;
  newValue: Values[Name];
  earlierValue: Values[Name];
}

/** One setting as settings.list() gives it: enough to build a settings screen or a tuning panel from. */
export interface ListedSetting {
  /** Its name here, in JavaScript's style: "jumpHeightM". */
  name: string;
  /** Its name in the piece.json: "jump_height_m". */
  statedName: string;
  valueKind: StatedSetting["value_kind"];
  currentValue: SettingValue;
  defaultValue: SettingValue;
  minimumNumber: number | null;
  maximumNumber: number | null;
  maximumCharacterCount: number | null;
  choices: string[] | null;
  summary: string;
}

/**
 * A piece's settings, for the game and the piece alike. Values is the piece's own type of them, like
 * { jumpHeightM: number; shadowsEnabled: boolean }. Every setting can be changed while playing.
 */
export interface Settings<Values extends Record<string, SettingValue> = Record<string, SettingValue>> {
  /** What a setting is now. Throws PieceError "unknown_setting". */
  get<Name extends keyof Values & string>(name: Name): Values[Name];
  /**
   * Changes settings, while playing too: only the ones given change. Every one is checked before any applies,
   * so a refused set changes nothing. Throws PieceError "unknown_setting" (field: the name) or "bad_setting"
   * (field: the name; the message says what it takes).
   */
  set(changes: Partial<Values>): void;
  /** Puts settings back to their defaults: the ones named, or all of them. Throws PieceError "unknown_setting". */
  reset(names?: readonly (keyof Values & string)[]): void;
  /** Every setting as it is now: a copy. */
  readonly values: Values;
  /** Every setting with what it takes, its default and what it is now. */
  list(): ListedSetting[];
  /** Calls listener after each setting that changed. Answers a function that stops it. */
  onChange(listener: (change: SettingChange<Values>) => void): () => void;
}

/** One hook as hooks.list() gives it. */
export interface ListedHook {
  /** Its name here, in JavaScript's style: "beforeJump". */
  name: string;
  /** Its name in the piece.json: "before_jump". */
  statedName: string;
  hookKind: StatedHook["hook_kind"];
  summary: string;
}

/**
 * A piece's hooks, as the game sees them. Handlers is the piece's own type of them, like
 * { landed: (landing: Landing) => void; beforeJump: (heightM: number) => number | void }.
 *
 * A handler of an event is told and answers nothing. A handler of a decision gets what the piece proposes and
 * answers what should happen instead, or nothing to leave it; with several handlers, each gets the one before's
 * answer. A handler that throws is logged and skipped: it never stops the piece.
 */
export interface Hooks<Handlers extends Record<string, (...given: any[]) => unknown> = Record<string, (...given: any[]) => unknown>> {
  /** Adds a handler. Answers a function that removes it. Throws PieceError "unknown_hook" or "bad_hook". */
  on<Name extends keyof Handlers & string>(name: Name, handler: Handlers[Name]): () => void;
  /** Removes a handler. Throws PieceError "unknown_hook". */
  off<Name extends keyof Handlers & string>(name: Name, handler: Handlers[Name]): void;
  /** Every hook with its kind and what it's for. */
  list(): ListedHook[];
}

/** What a game gives a piece's create call, beside the piece's own arguments. */
export interface GivenToPiece<Values extends Record<string, SettingValue> = Record<string, SettingValue>, Handlers extends Record<string, (...given: any[]) => unknown> = Record<string, (...given: any[]) => unknown>> {
  /** Settings to start with; the rest start at their defaults. */
  settings?: Partial<Values>;
  /** A handler for any hook, by name. */
  hooks?: Partial<Handlers>;
}

/** What a piece's own code gets from openHooks: the game's side, and the two calls that run the hooks. */
export interface OpenedHooks<Handlers extends Record<string, (...given: any[]) => unknown> = Record<string, (...given: any[]) => unknown>> {
  hooks: Hooks<Handlers>;
  /** Whether the game handles a hook now: for a piece that does something of its own when nobody listens (prints a warning, say). */
  hasHandlers(name: keyof Handlers & string): boolean;
  /** Calls every handler of an event with details. Throws PieceError "wrong_hook_kind" when the statement has no such event. */
  tell(name: keyof Handlers & string, ...details: unknown[]): void;
  /**
   * Asks every handler of a decision in turn, starting from proposal, and answers what they made of it. The
   * answer is the game's: check it before using it. Throws PieceError "wrong_hook_kind" when the statement has
   * no such decision.
   */
  ask<Proposal>(name: keyof Handlers & string, proposal: Proposal, ...details: unknown[]): Proposal;
}

/** What a piece's own code gets from openPiece. */
export interface OpenedPiece<Values extends Record<string, SettingValue> = Record<string, SettingValue>, Handlers extends Record<string, (...given: any[]) => unknown> = Record<string, (...given: any[]) => unknown>> extends OpenedHooks<Handlers> {
  settings: Settings<Values>;
  /** Throws the piece's own PieceError: code stable and lowercase with underscores, field the argument at fault or null, fix what to do. */
  refuse(code: string, details: { message: string; field?: string | null; fix: string }): never;
}

/**
 * Opens a piece's settings from its statement: their defaults, with the game's own on top.
 * Throws PieceError "unknown_setting" or "bad_setting" for what the game gave.
 */
export declare function openSettings<Values extends Record<string, SettingValue> = Record<string, SettingValue>>(statement: PieceStatement, givenSettings?: NoInfer<Partial<Values>>): Settings<Values>;

/**
 * Opens a piece's hooks from its statement, with the handlers the game gave.
 * Throws PieceError "unknown_hook" or "bad_hook" for what the game gave.
 */
export declare function openHooks<Handlers extends Record<string, (...given: any[]) => unknown> = Record<string, (...given: any[]) => unknown>>(statement: PieceStatement, givenHooks?: NoInfer<Partial<Handlers>>): OpenedHooks<Handlers>;

/**
 * Opens both at once from what the game gave the piece's create call. A piece's create call takes
 * { settings, hooks } beside its own arguments and gives back an object with settings and hooks on it, so every
 * piece is changed the same way.
 */
export declare function openPiece<Values extends Record<string, SettingValue> = Record<string, SettingValue>, Handlers extends Record<string, (...given: any[]) => unknown> = Record<string, (...given: any[]) => unknown>>(statement: PieceStatement, given?: NoInfer<GivenToPiece<Values, Handlers>>): OpenedPiece<Values, Handlers>;

/** A stated name in JavaScript's style: camelName("jump_height_m") is "jumpHeightM". */
export declare function camelName(statedName: string): string;

/**
 * An error of a piece. code is stable: "unknown_setting", "bad_setting", "unknown_hook", "bad_hook" and
 * "wrong_hook_kind" are this piece's, and every piece adds its own. field names the setting, hook or argument at
 * fault, or is null. fix says what to do.
 */
export declare class PieceError extends Error {
  constructor(pieceName: string, code: string, details: { message: string; field?: string | null; fix: string });
  /** The piece that threw it, like "@zaisma/body". */
  pieceName: string;
  code: string;
  field: string | null;
  fix: string;
}

/**
 * What a piece keeps of its own between plays, as a save finds it on the piece (piece.kept): some of its settings
 * (the player's own choices) and state of its own (the controls the player chose). Any save can keep any piece
 * that has one: it reads it, keeps the record beside the game's progress, and gives it back when the game opens.
 */
export interface Kept {
  /** The piece's name, like "@zaisma/input": what a save keeps its record under. */
  readonly pieceName: string;
  /** The format of what it keeps: a newer version of the piece that keeps another shape raises it. */
  readonly keptFormatVersionNumber: number;
  /** What it keeps now, as plain data. */
  read(): KeptRecord;
  /**
   * Brings back what read answered in an earlier play, and answers whether it took it: a record from a newer
   * version of the piece is left alone (false), for the save to keep as it is. null puts back what the piece had
   * when it was made. A setting the piece no longer takes is skipped, and so is state its restore refuses.
   */
  restore(record: KeptRecord | null): boolean;
  /** Calls listener whenever what the piece keeps changes, so a save writes it. Answers a function that stops it. */
  onChange(listener: () => void): () => void;
}

/** What a piece keeps, as a save stores it. Names are the statement's, so any engine reads it. */
export interface KeptRecord {
  kept_format_version_number: number;
  /** Each kept setting that differs from what it was when the piece was made, by its stated name: { "invert_look_y_enabled": true }. */
  setting_values: Record<string, SettingValue>;
  /** The piece's own state, plain JSON; null when it keeps none. */
  piece_state: unknown;
}

/** What openKept takes. */
export interface KeptOptions {
  /** The format of what it keeps, from 1 (the default). Raise it when the shape of the piece's own state changes. */
  keptFormatVersionNumber?: number;
  /** The settings that are the player's own choices, in JavaScript's style: ["mouseLookRadPerPx", "invertLookYEnabled"]. Never ones the game tunes. */
  settingNames?: string[];
  /** Answers the piece's own state to keep, plain JSON. Comes with restoreState. */
  readState?: () => unknown;
  /** Brings back what readState answered, kept in the format number given; null means back to what the piece had when made. Comes with readState. */
  restoreState?: (keptState: unknown, keptFormatVersionNumber: number) => void;
}

/**
 * Opens what a piece keeps of its own, for any save to keep. Put kept on the piece as piece.kept; call changed()
 * after the piece's own state changes. A kept setting is kept once it differs from what it was when the piece was
 * made, so a game that changes its own default later still reaches players who never changed it. Throws PieceError
 * "bad_kept" or "unknown_setting": the piece's own mistakes.
 *
 * @example
 * const { kept, changed } = openKept(statement, settings, {
 *   settingNames: ["mouseLookRadPerPx"],
 *   readState: () => ({ bindings }),
 *   restoreState: (keptState) => { bindings = keptState?.bindings ?? defaultBindings; },
 * });
 * return { settings, hooks, kept, rebind() { ...; changed(); } };
 */
export declare function openKept<Values extends Record<string, SettingValue> = Record<string, SettingValue>>(statement: PieceStatement, settings: Settings<Values>, options?: KeptOptions): { kept: Kept; changed(): void };

/**
 * The frame ledger: what each piece's own work costs a frame, counted in one place for the page. Counts a piece's
 * calls into it: the named methods of `piece` (what the piece answers a game) are timed from now on. Name the
 * calls a game makes every frame. Time inside a call of another piece counts to that other piece, so each
 * millisecond is counted once. Answers `piece`.
 */
export declare function countWork<Piece extends object>(pieceName: string, piece: Piece, methodNames: (keyof Piece & string)[]): Piece;

/** A piece's work begins, where it isn't one method: every beginWork is ended by one endWork, in a finally where the work between can throw. */
export declare function beginWork(pieceName: string): void;
/** The piece whose work is under way now (the one begun last), or null outside any piece's work. */
export declare function workingPieceName(): string | null;

/** The work begun last is over. */
export declare function endWork(): void;

/** What was counted since the last take. */
export interface TakenWork {
  /** When the first of this work began, on performance.now()'s clock; null with no work counted. */
  started_ms: number | null;
  pieces: { piece_name: string; work_duration_ms: number }[];
}

/** Takes what was counted since the last take, for whoever keeps the page's frames: Zaisma's engine does, once a frame, and answers it in engine.measure(). The answer is the same object at every take, written over by the next. */
export declare function takeWork(): TakenWork;

/**
 * Says what a piece's own work takes the graphics card a frame, in milliseconds: for a piece that gives it passes of its
 * own on the engine's device, which only the piece can time. It counts in every frame until the piece says otherwise,
 * for a second at most: in engine.measure(), and in what the picture is sized by.
 */
export declare function noteGraphicsWork(pieceName: string, frameDurationMs: number): void;

/** Calls each with every piece that said what its work takes the graphics card, for whoever keeps the page's frames: Zaisma's engine does. */
export declare function readGraphicsWork(each: (pieceName: string, frameDurationMs: number) => void): void;

/** Room message handling counted since the last take. */
export interface TakenNetworkWork {
  message_duration_ms: number;
  message_count: number;
  last_room_update_at_ms: number | null;
}

/** Records a room message handled on this page: how long reading it took and when it arrived (performance.now()). */
export declare function noteRoomMessage(durationMs: number, arrivedAtMs?: number): void;

/** Takes what room message reading cost since the last take, for the frame ledger. Same object overwritten at each take. */
export declare function takeNetworkWork(): TakenNetworkWork;

/**
 * Says what a camera sees, at each draw: Zaisma's engine does. viewKey is anything of the drawer's own (its canvas);
 * planes is the view's sides as numbers four at a time (x, y, z, d), each facing in, (x, y, z) of length 1; eyeM
 * is where the camera is.
 */
export declare function showView(viewKey: unknown, planes: ArrayLike<number>, eyeM: { x: number; y: number; z: number }): void;

/**
 * How far a ball round a spot of the scene is from the nearest camera that has it in view, in metres: Infinity
 * when it's in no camera's view, 0 when nothing has said what it sees.
 */
export declare function seenDistanceM(centerM: { x: number; y: number; z: number }, radiusM: number, askedMs?: number): number;

/** Where the camera nearest a spot is, as last drawn, into into, which it answers; null when nothing has said what it sees. */
export declare function nearestEyeM(toM: { x: number; y: number; z: number }, into?: { x: number; y: number; z: number }): { x: number; y: number; z: number } | null;

/** A line of a game's words: its text as the game is written, and the values that go in its braces. line() of @zaisma/language makes one. */
export interface WordLine {
  text: string | { one?: string; other: string };
  values?: Record<string, unknown> | null;
}

/** The languages a player can choose between, for a menu: what @zaisma/language says of the game. */
export interface LanguageChoices {
  /** The game's languages, each in its own name ("Lietuvių"). */
  readonly languages: { languageCode: string; ownName: string }[];
  readonly languageCode: string;
  /** Whether the player never chose, so the game follows their device. */
  readonly isAutomatic: boolean;
  /** The languages its recorded voices are in: empty for a game with none. */
  readonly voiceLanguages: { languageCode: string; ownName: string }[];
  readonly voiceLanguageCode: string | null;
  readonly isVoiceAutomatic: boolean;
  /** Changes the game's language and keeps it for the player; "automatic" follows their device again. */
  chooseLanguage(languageCode: string): Promise<boolean>;
  chooseVoiceLanguage(languageCode: string): Promise<boolean>;
}

/**
 * The page's one language, shared by every piece on it. A game with @zaisma/language says which it is; without it
 * everything is in English, as written.
 */
export interface PageLanguage {
  readonly languageCode: string;
  /** Which way it's written: "rtl" for Arabic and Hebrew. */
  readonly directionName: "ltr" | "rtl";
  readonly choices: LanguageChoices | null;
  /** Says one of the game's own lines in the language in use. */
  say(text: string | WordLine | { one?: string; other: string }, values?: Record<string, unknown> | null): string;
  /** Calls listener after each change of language; answers what stops it. */
  onChanged(listener: () => void): () => void;
}
export declare function pageLanguage(): PageLanguage;

/** A piece's own words, said in the page's language. */
export interface OwnWords {
  /** Says one of the piece's own lines. */
  say(text: string | { one?: string; other: string }, values?: Record<string, unknown> | null): string;
  /** Says a line the game gave the piece. */
  sayGiven(text: string | WordLine, values?: Record<string, unknown> | null): string;
  /** Says a line that's the game's or the piece's own (an action's "Jump"): in the game's words where it has it, else the piece's. */
  sayEither(text: string | WordLine, values?: Record<string, unknown> | null): string;
  readonly languageCode: string;
  readonly directionName: "ltr" | "rtl";
  readonly choices: LanguageChoices | null;
  letGo(): void;
}

/**
 * Opens a piece's own words. The English lines are in its code; wordLoaders has a function for each other language that
 * loads its file, only once that language is in use. onChanged is called whenever the words are another language's.
 *
 * @example
 * const words = openWords("@studio/shop", { es: () => import("./words/es.js"), lt: () => import("./words/lt.js") }, () => draw());
 * button.textContent = words.say("Buy for {price}", { price: 40 });
 */
export declare function openWords(pieceName: string, wordLoaders: Record<string, () => Promise<unknown> | unknown>, onChanged?: (() => void) | null): OwnWords;


/** The fastest the game clock runs, in percent: 400. */
export declare const MAXIMUM_TIME_SCALE_PCT: number;
/** How far behind the room what's seen may fall while this player's time runs slower than the room's, in seconds: 3. */
export declare const MAXIMUM_SEEN_LAG_SEC: number;

/** What a listener of the game clock is told when the time scale in force changes. */
export interface TimeScaleChange {
  /** The time scale in force now for what's seen, in percent: 0 while paused, frozen or in a hit-stop. */
  timeScalePct: number;
  earlierTimeScalePct: number;
  isPaused: boolean;
}

/**
 * How a room's pace and a game clock go together, said by whatever joins the room (the online core does):
 * "alone" nobody else is in the room and this game is in charge, so the clock is the room's; "in_charge" the game
 * shares its time scale and this game is in charge; "own_view" the room keeps its pace and the clock slows only
 * what this player sees and hears; "room" the room's pace is whoever is in charge's and this game's own requests wait.
 */
export type RoomPaceMode = "alone" | "in_charge" | "own_view" | "room";

/** What followRoom takes. */
export interface RoomPace {
  paceMode(): RoomPaceMode;
  /** The room's pace in percent, where this clock doesn't set it. */
  roomTimeScalePct(): number;
}

/**
 * The game clock: one clock every piece reads, so slow motion, a hit-stop, a freeze or a pause is set once and
 * physics, characters, animation, effects, sound and the camera all follow. It keeps two lines of time. What's
 * seen and heard always follows the time scale. The fixed steps follow it while the game plays alone; in a room
 * they keep the room's pace, so only what this player sees and hears slows and the picture falls up to
 * MAXIMUM_SEEN_LAG_SEC behind the room, then catches up, unless the game shares its time scale (the online
 * core's roomTimeScaleEnabled, or a game server's setRoomTimeScale): then the room's steps slow for everyone.
 *
 * @example
 * const clock = gameClock();
 * clock.hitStop({ durationSec: 0.08 }); // a sword lands
 * clock.slowMotion({ timeScalePct: 25, durationSec: 2 }); // the last hit of the round
 * clock.pause(); // the game's own pause
 * clock.resume();
 */
export interface GameClock {
  /** The time scale in force now for what's seen, in percent: 100 the game's own pace, 0 while paused, frozen or in a hit-stop. */
  readonly timeScalePct: number;
  /** The time scale what's heard follows, in percent: the same with hit-stops left out, so a hit's own sound plays through its stop. */
  readonly heardTimeScalePct: number;
  /** How fast the fixed steps ran over the newest frame, in percent of the device's clock. */
  readonly stepRatePct: number;
  /** How fast what's seen ran over the newest frame, in percent of the device's clock: past the time scale while it catches a room up. */
  readonly seenRatePct: number;
  /** How far behind the room what's seen is, in seconds: above 0 only in a room, while this player's time ran slower than the room's and until it has caught up. */
  readonly seenLagSec: number;
  /** Whether what's seen stands still in a room that runs on: the picture holds where it is. */
  readonly isSeenHeld: boolean;
  readonly isPaused: boolean;
  /** Whether the game plays alone: in no room, or in one nobody else is in that this game is in charge of. */
  readonly isAlone: boolean;
  /** Whether something that joined a room has said how its pace and this clock go together (followRoom): the online core does. */
  readonly isInRoom: boolean;

  /** Sets the game's time scale from now on. timeScalePct is 0 to MAXIMUM_TIME_SCALE_PCT; easeDurationSec (0 left out) eases to it. Throws PieceError "bad_argument". */
  setTimeScale(change: { timeScalePct: number; easeDurationSec?: number }): void;
  /**
   * Pauses the game: time stands still until every holder has resumed, whatever else is asked. holderName ("game"
   * left out) says who holds it, so a menu's pause and the game's own never undo each other. isAloneOnly holds it
   * only while the game plays alone, as a menu's does.
   */
  pause(hold?: { holderName?: string; isAloneOnly?: boolean }): void;
  /** Lets a holder's pause go ("game" left out). */
  resume(hold?: { holderName?: string }): void;
  /** A hit-stop: time stands still for durationSec of the device's clock, then goes on as it was (in slow motion, if it was). */
  hitStop(stop: { durationSec: number }): void;
  /**
   * Slow motion for a while: time eases to timeScalePct over easeDurationSec (0.2 left out), stays, and eases back
   * to the game's time scale, durationSec of the device's clock in all. A new one takes over from where the last is.
   */
  slowMotion(motion: { timeScalePct: number; durationSec: number; easeDurationSec?: number }): void;
  /** Freezes time until unfreeze(): a game's own stop (a time-stop power), apart from a pause. */
  freeze(): void;
  unfreeze(): void;
  /** Drops everything asked of the clock: no pause, freeze, hit-stop or slow motion, and the time scale back at 100. Time itself never jumps. */
  reset(): void;
  /** Calls listener whenever the time scale in force changes. Answers a function that stops it. */
  onTimeScaleChanged(listener: (change: TimeScaleChange) => void): () => void;

  /**
   * Moves the clock to the frame's time on the device's clock (requestAnimationFrame's timestamp; left out, the
   * time now). Every piece calls it as it updates and only the first call of a frame moves it, so a game needn't.
   */
  advance(realMs?: number): void;
  /**
   * A time on the device's clock (or any clock that runs with it), as what's seen has it: for animation, effects
   * and anything drawn. Left out, the frame's own. Exactly what it's given while nothing is asked of the clock.
   */
  seenTimeMs(realMs?: number): number;
  /** A length of the device's time over the newest frame, as what's seen has it: a frame's deltaSec, scaled. */
  seenDurationSec(durationSec: number): number;
  /** A time on the device's clock, as the fixed steps have it: what a piece that counts its own steps counts them by. */
  stepTimeMs(realMs?: number): number;
  /** A length of the device's time over the newest frame, as the fixed steps have it. */
  stepDurationSec(durationSec: number): number;
  /** For whatever joins a room: says how the room's pace and this clock go together. Answers a function that leaves the room. */
  followRoom(pace: RoomPace): () => void;
}

/** The page's game clock: one for the page, whatever copies of this file the page holds. A game server has none to set: a room's pace is its own (the online core's setRoomTimeScale). */
export declare function gameClock(): GameClock;

/**
 * Makes a game clock of its own, for a test or a game that runs a second world. readRealMs answers the device's
 * clock in milliseconds (performance.now() left out): a test gives its own and moves the clock with advance().
 * isFrameHeld (false left out) moves it once for each turn of the page's code, as the page's own clock does.
 */
export declare function createGameClock(options?: { readRealMs?: () => number; isFrameHeld?: boolean }): GameClock;

/** A time on the device's clock as what's seen has it, by the page's game clock: gameClock().seenTimeMs. What a piece passes the frame's time through before it animates anything. */
export declare function seenTimeMs(realMs?: number): number;
/** A frame's length as what's seen has it, by the page's game clock: gameClock().seenDurationSec. */
export declare function seenDurationSec(durationSec: number): number;
/** A time on the device's clock as the fixed steps have it, by the page's game clock: gameClock().stepTimeMs. */
export declare function stepTimeMs(realMs?: number): number;
/** A frame's length as the fixed steps have it, by the page's game clock: gameClock().stepDurationSec. */
export declare function stepDurationSec(durationSec: number): number;
