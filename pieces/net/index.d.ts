/**
 * @zaisma/net: the online core, in a player's game. One room carries every kind of sync a game uses: characters,
 * objects, events, turns, and worlds of bodies many players act on at once. Each piece says what it shares, never
 * how: the core decides how it's sent, the same way on Zaisma's relay (no server code), on a game server in Zaisma's
 * rooms, and on that game server run on the developer's own machine. Only one word in the game changes between
 * them: authorityKind.
 *
 * - Characters each move on their own every step from inputs: a player's character, a bot. With a game server, each
 *   player's own moves at once (prediction), the server's word arrives later and anything that was off eases away;
 *   everyone else's are drawn a moment behind, blended, as late as their snapshots need and no later.
 * - A world is things that step together: bodies several players push at once, a physics engine's. One place is the
 *   word on all of it; every player's game runs the whole world ahead from its own inputs at once and everyone
 *   else's last known ones, so what two players do to one body meets in one place on every screen.
 * - Objects are shared things that change now and then, with an owner: a door, a score board, a dropped item.
 * - Events are named messages: an emote, a goal.
 * - Turns say whose turn it is, check each move, pass a turn that runs out or whose player leaves.
 *
 * What the core does for everything that moves: counts fixed steps; keeps each player's game just far enough ahead
 * of whoever is in charge that every input arrives before its step, on any connection; takes one input a step, so
 * nobody moves faster than time; says only what changed, only to who doesn't have it, the most urgent first when it
 * doesn't all fit, and nothing while nothing changes; says it again when the connection lost it; and gives a late
 * joiner, a player back after a drop and a room back after a restart exactly what they lack.
 *
 * @example
 * // A game with no server code (Zaisma's relay): each player's game is the word on its own character, the host's on the rest.
 * import { createNet, charactersKind, eventsKind } from "./pieces/@zaisma/net/index.js";
 * import { walker } from "./walker.js"; // charactersKind({ stateFields, inputFields, step }): shared with the game server when there is one
 *
 * const room = await Zaisma.joinRoom();
 * const net = createNet(room);                                  // with a game server: createNet(room, { authorityKind: "server" })
 * const characters = net.use(walker);
 * const events = net.use(eventsKind({ eventNames: ["emote"] }));
 *
 * function frame() {
 *   characters.setInput({ moveX: keys.right - keys.left, jump: keys.justPressedJump });
 *   net.update();                                               // runs the fixed steps that are due, sends and eases
 *   for (const characterId of characters.ids()) drawCharacter(characterId, characters.drawn(characterId));
 *   requestAnimationFrame(frame);
 * }
 * events.on("emote", (payload, fromPlayerId) => showEmote(fromPlayerId, payload.name));
 *
 * @example
 * // Turned while playing, like every piece's settings.
 * net.settings.set({ minimumInterpolationDelayMs: 30 });
 * net.hooks.on("corrected", ({ entityId, difference }) => console.log(entityId, "was off by", difference));
 */
import type { Hooks, ListedSetting, PieceError, SettingChange, Settings } from "../piece/index.js";
export { PieceError } from "../piece/index.js";

// ---- The core ----

/** What createNet reads of a room: Zaisma.joinRoom()'s answer has all of it. */
export interface NetRoom {
  readonly me: { id: string };
  readonly players: readonly { id: string }[];
  readonly hostPlayerId: string | null;
  readonly isSpectator?: boolean;
  /** The player's round trip as the room measures it, when it has: where the first guess of how far ahead to run comes from. */
  readonly pingDurationMs?: number | null;
  serverTimeMs(): number;
  send(message: unknown, sendOptions?: SendOptions): boolean;
  sendBytes(bytes: ArrayBuffer | ArrayBufferView, sendOptions?: SendOptions): boolean;
  on(eventName: string, listener: (...given: any[]) => void): unknown;
  off(eventName: string, listener: (...given: any[]) => void): unknown;
}

/** As the room's own: "latest_only" may be dropped for a newer send with the same latestKey while a connection is backed up. */
export interface SendOptions {
  delivery?: "reliable" | "latest_only";
  latestKey?: string;
}

/** Who is in charge of the room: its host's game on the relay, the game server when the game has one. */
export type AuthorityKind = "host" | "server";

/** The core's settings (piece.json): every one can be changed while playing, with net.settings.set. */
export interface NetSettingValues {
  /**
   * The least time behind the newest snapshot that what other players move is drawn, 0 to 500 ms; default 50. It grows
   * by itself to how late and unevenly snapshots arrive, so nothing stalls or jumps: lower it for fights that need the
   * freshest view, raise it to smooth a poor connection more.
   */
  minimumInterpolationDelayMs: number;
  /** The most time behind the newest snapshot that what other players move is drawn, however late snapshots come, 0 to 1000 ms; default 0, no limit. */
  maximumInterpolationDelayMs: number;
  /**
   * "adaptive" (the default) draws others as little behind as their snapshots' lateness allows, never counting a stall
   * a lost packet caused; "fixed" always draws them minimumInterpolationDelayMs behind, so a hit is judged at the same
   * delay every time.
   */
  interpolationDelayMode: "adaptive" | "fixed";
  /** How far past the newest snapshot something another player moves keeps going while the next is late, before it eases back and holds, 0 to 250 ms; default 100. */
  maximumExtrapolationMs: number;
  /** How quickly a correction eases away, 0 to 1 second; default 0.045 (most of it gone in about 0.1 s). 0 jumps. */
  correctionSmoothingSec: number;
  /**
   * In a world, the most work a player's game spends going back and running steps again when the word differs from
   * what it ran ahead, as a share of the steps it runs forward, 5 to 100; default 50. Past it a correction waits for
   * the next step with room for it, so a crowded world never starves a game.
   */
  maximumReplayPct: number;
  /** How many times a second whoever is the word on something says where it is, 1 to 60; default 20. Never more than the steps a second, and nothing while nothing changes. */
  snapshotsPerSec: number;
  /** The most one snapshot holds, 200 to 16000 bytes; default 1100. What doesn't fit waits for the next and goes first there. */
  maximumSnapshotSizeBytes: number;
  /**
   * How far back a hit may be judged by what the attacker saw, counted from the step their input was made for, 0 to 1000
   * ms; default 500. A player further behind is judged at this.
   */
  maximumRewindMs: number;
  /** How long a player has for their turn before it passes, 0 to 604800 seconds; default 0, no limit. */
  turnTimeLimitSec: number;
  /** What happens to a leaver's objects: "remove" (the default) or "give_to_authority" (whoever is in charge owns them). */
  objectsOwnerLeftMode: "remove" | "give_to_authority";
}

/** The core's hooks (piece.json): a decision answers what happens; an event is only told. */
export interface NetHookHandlers {
  /** On a game server: before a player's event reaches anyone. Answer false to stop it. */
  beforeEvent: (isAllowed: boolean, attempt: { playerId: string; eventName: string; payload: unknown; toPlayerIds: string[] | null; roomState: any }) => boolean | void;
  /** On a game server: before a player makes, changes or removes an object. Answer false to refuse; their copy is put right. */
  beforeObjectChange: (isAllowed: boolean, attempt: { playerId: string; changeKind: "create" | "change" | "remove"; object: SharedObject | null; changes: Record<string, any> | null; roomState: any }) => boolean | void;
  /**
   * Where a player's inputs are taken (the game server, or the host's game for a world on the relay): before an input
   * moves their character or their thing in a world, checked against inputFields. Answer another input, or null for none.
   */
  beforeInput: (input: Record<string, any>, attempt: { kindName: string; entityId: string; playerId: string; roomState: any }) => Record<string, any> | null | void;
  /** Where the room is decided (the game server, or the host's game on the relay): before a player's move counts. Answer false to refuse it. */
  beforeTurnMove: (isAllowed: boolean, attempt: { playerId: string; turnNumber: number; move: unknown; roomState: any }) => boolean | void;
  /**
   * Where something is said to the players: how urgent a character or a thing in a world is for one viewer, from its
   * usual urgency (1, or 8 for the viewer's own). Answer more for what must stay freshest, less for what's far away,
   * or 0 to hide it from that viewer. viewerPlayerId is null on the relay, where everyone hears the same.
   */
  entityPriority: (priorityNumber: number, viewed: { kindName: string; entityId: string; viewerPlayerId: string | null; roomState: any }) => number | void;
  /** In a player's game: whoever is in charge saw the player's own character or thing somewhere else; difference is how far each number, angle or rotation field was off (this game's minus theirs). */
  corrected: (correction: { kindName: string; entityId: string; difference: Record<string, any>; isSnapped: boolean }) => void;
  /** Told once: the other side shares something else than this one (other kinds, other fields, another ticksPerSec), so nothing it sends can be read. fix says what to do. */
  mismatch: (mismatch: { fromPlayerId: string | null; fix: string }) => void;
  /** Where a step is run for the first time (never on a replay): it said something happened, with emit. */
  emitted: (emitted: Emitted) => void;
  /** On a game server: the room's steps fell behind its clock and it ran the steps it owed at once, or skipped those past eight. */
  ticksCaughtUp: (caughtUp: { caughtUpTickCount: number; skippedTickCount: number }) => void;
  /** In a player's game: whoever is in charge says this player's inputs came after their step had run; the game moves further ahead to make up for it. */
  inputsLate: (late: { lateTickCount: number }) => void;
  /** In a player's game with a game server: its inputs have gone unanswered well past a trip there and back (three pings, at least half a second). A stalled connection, said long before the room gives up on it. */
  stalled: (stall: { quietMs: number }) => void;
  /** In a player's game: the game server is heard again after stalled. */
  resumed: (resumed: { stalledMs: number }) => void;
}

/** What a step said happened (emit): where and when, and for a player's thing what that player saw. */
export interface Emitted {
  kindName: string;
  /** The thing whose step said it, or null for a world's step that named none. */
  entityId: string | null;
  eventName: string;
  /** What the step gave, as it gave it: it never travels, so it may be anything. */
  payload: unknown;
  /** The step it happened in. */
  tickIndex: number;
  /** The player whose inputs move the thing, or null. */
  playerId: string | null;
  /** On a game server, for a player's thing: the step (with its fraction) that player was seeing everyone else at, to judge a hit by. Otherwise null. */
  viewTickNumber: number | null;
  isReplay: false;
}

export interface CreateNetOptions {
  /** "host" (the default) for a game with no server code, on the relay; "server" for one whose game server is made with defineNetServer. */
  authorityKind?: AuthorityKind;
  /** Fixed steps a second, 1 to 60; default 30. With a game server, the same as its ticksPerSec (the hook mismatch says when it isn't). */
  ticksPerSec?: number;
  /** Settings to start with. */
  settings?: Partial<NetSettingValues>;
  /** A handler for any hook. */
  hooks?: Partial<NetHookHandlers>;
}

export interface Net {
  readonly room: NetRoom;
  readonly authorityKind: AuthorityKind;
  readonly ticksPerSec: number;
  readonly tickDurationSec: number;
  /** The core's settings: get, set (while playing too), reset, list, onChange. */
  readonly settings: Settings<NetSettingValues>;
  /** The core's hooks: on, off, list. */
  readonly hooks: Hooks<NetHookHandlers>;
  readonly myPlayerId: string;
  /** The player in charge of the room on the relay (its host), or null with a game server. */
  readonly authorityPlayerId: string | null;
  /** Whether this game is the one in charge: the host's, on the relay. Never with a game server. */
  readonly isAuthority: boolean;
  /** The newest fixed step this game has run, or null before the first. With someone else in charge, it runs a little ahead of theirs. */
  readonly tickIndex: number | null;
  /** Whether the game server hasn't answered this game's inputs for well past a trip there and back (hooks "stalled" and "resumed"). */
  readonly isStalled: boolean;
  /** The step whoever is in charge is at now, with its fraction (the newest that could have arrived, plus the trip here); null before anything arrived. fromPlayerId: on the relay, the player whose characters to ask about. */
  serverTickNumber(fromPlayerId?: string): number | null;
  /** The step, with its fraction, everyone else is drawn at now: what the game drew last this frame. null before anything arrived. */
  othersDrawnTickNumber(fromPlayerId?: string): number | null;
  /** How far behind the room's clock everyone else is drawn, in milliseconds: room.smoothedState({ delayMs: net.othersDelayMs() }) draws state sync at the same moment as the characters. */
  othersDelayMs(fromPlayerId?: string): number | null;
  /**
   * Adds a kind of sync and answers what the game calls on it. Each kind once per room, and every kind right after
   * createNet, before the first net.update(). Throws PieceError "kind_already_used", "not_a_kind", "kind_added_late".
   */
  use<Api>(kind: Kind<Api, any>, useOptions?: { simulation?: OpenedSimulation }): Api;
  /** Runs a function after every fixed step this game runs, with the step's number. Answers a function that stops it. */
  onTick(listener: (tickIndex: number, tickDurationSec: number) => void): () => void;
  /** Call every frame: runs the fixed steps that are due, sends what's due, eases what's drawn, and notices who's in the room. */
  update(): void;
  /** Stops listening to the room. The room itself stays joined. */
  dispose(): void;
}

/** Starts sync on a room the game has joined. Throws PieceError "room_missing", "bad_authority_kind", "bad_ticks_per_sec", "unknown_argument". */
export declare function createNet(room: NetRoom, createOptions?: CreateNetOptions): Net;

// ---- Shapes: what a kind of sync shares, field by field ----

/** A rotation, as a unit quaternion. */
export interface Rotation {
  x: number;
  y: number;
  z: number;
  w: number;
}

/**
 * One field of what's shared. From these the core checks what others send, packs it in a few bits, says only what
 * changed, blends two of them and eases a correction: a piece declares them and never writes how.
 *
 * - "number": a decimal with its range (minimumNumber, maximumNumber); stepSizeNumber, when given, is how fine it's
 *   kept and sent (0.001 for a place to the millimetre: smaller messages, and every side holds the very same value),
 *   else it's sent as a 32-bit float. Blends smoothly.
 * - "integer": a whole number with its range. Changes at once, never blended.
 * - "angle": radians, any value (kept from -PI to PI), in 16 bits, blended the short way round.
 * - "rotation": a rotation as { x, y, z, w }, in 2 + 3 * componentBitCount bits (32 by default, about a fifth of a
 *   degree), blended the short way round.
 * - "boolean": yes or no, a bit. Changes at once.
 * - "choice": one of choices (2 to 255 words), like an animation's name. Changes at once.
 * - "press" (inputs only): true for one step when pressed, like a jump: never lost, even when inputs are late.
 *
 * snapAboveNumber, on a number, an angle or a rotation (in its own unit; radians for the last two): a correction bigger
 * than this jumps instead of easing (a teleport the game didn't mark).
 *
 * toleranceNumber, on the same kinds of field, in a world: how far a player's game may be off the word in this field
 * before it goes back and runs again (0.03 for three centimetres), whatever the world's toleranceStepCount says.
 */
export interface FieldDeclaration {
  /** In JavaScript's style, up to 40 characters, like "x" or "isGrounded". */
  name: string;
  valueKind: "number" | "integer" | "angle" | "rotation" | "boolean" | "choice" | "press";
  minimumNumber?: number;
  maximumNumber?: number;
  stepSizeNumber?: number;
  choices?: string[];
  defaultValue?: number | boolean | string | Rotation;
  snapAboveNumber?: number;
  toleranceNumber?: number;
  /** For a rotation: bits for each of its three sent parts, 6 to 16; default 10. */
  componentBitCount?: number;
  /**
   * For a character's state field: "all" (the default) sends it to everyone; "own" only to the player whose inputs move
   * the character (ammo, cooldowns, timers), while everyone else holds its default. A world's fields are always "all".
   */
  audience?: "all" | "own";
  /**
   * A character's number sent exact to its own player (their replay needs every bit) and on this coarser grain to
   * everyone else, who only draw it: a soldier's place exact for its player, on a 1/64 m grid for the rest. A whole
   * number of stepSizeNumber, or any size for a number sent whole. Not in a world (every game replays every thing there).
   */
  othersStepSizeNumber?: number;
  /** For an input field: while a player's inputs have stopped coming, "default" (the default) gives it its default; "hold" keeps its last value (where they aim, a chosen weapon). */
  idleMode?: "default" | "hold";
}

/**
 * A group of fields: copyCount copies of fields (two weapon slots, four abilities), held on the value as a list of
 * objects, { weapons: [{ ammoCount: 30 }, { ammoCount: 8 }] }. One level only, and no press in it. Each copy's fields
 * count toward a shape's 256.
 */
export interface FieldGroupDeclaration {
  name: string;
  fields: FieldDeclaration[];
  /** 1 to 64 copies. */
  copyCount: number;
}

/** A checked list of fields. Throws PieceError "bad_fields" for a declaration that isn't one. */
export declare function defineShape(fields: (FieldDeclaration | FieldGroupDeclaration)[], shapeOptions: { what: string; isPressAllowed: boolean }): Shape;
export interface Shape {
  /** Every field, a group's once for each copy: key is its name, or "weapons[1].ammoCount" in a group. */
  readonly fields: readonly { name: string; key: string; valueKind: FieldDeclaration["valueKind"]; audience: "all" | "own" }[];
  /** Every field at its default. */
  defaults(): Record<string, any>;
  /** Only the fields this shape has, from a value that may hold more (a simulation's own state): for add and set, which refuse a field they don't know. */
  pick(given: unknown): Record<string, any>;
  /** A value from anyone made one the shape can hold: never throws. */
  settle(given: unknown): Record<string, any>;
  /** A value as it is after its trip: settled and on the shape's steps. */
  onSteps(given: unknown): Record<string, any>;
  /** Two values blended: fractionNumber 0 is earlier, 1 later, above 1 a short guess past later. */
  blend(earlier: Record<string, any>, later: Record<string, any>, fractionNumber: number): Record<string, any>;
}

// ---- What characters and worlds share ----

/** The calls every kind that moves each step has, in a player's game. */
export interface Simulated<State = Record<string, any>, Input = Record<string, any>> {
  /** Every thing's id, in the order they came; with an entity kind's name, only that kind's. */
  ids(entityKindName?: string): string[];
  has(entityId: string): boolean;
  /** Which entity kind a thing is, or null. */
  entityKindName(entityId: string): string | null;
  /** The player whose inputs move a thing, or null when nobody's do. */
  controllerPlayerId(entityId: string): string | null;
  /**
   * Where to draw a thing now: one this game steps, between its last two steps with any correction easing away; anyone
   * else's character, blended a moment behind. null for a thing not here yet.
   */
  drawn(entityId: string): State | null;
  /** The step, with its fraction, a thing is drawn at now: this game's newest for one it steps, a moment behind for anyone else's. */
  drawnTickNumber(entityId: string): number | null;
  /** A thing's newest state: this game's own step's, or the newest that arrived. */
  state(entityId: string): State | null;
  /** Whether this game steps a thing itself: one it's the word on, or one it runs ahead of the word. */
  isSimulated(entityId: string): boolean;
  /** Whether this game is the word on a thing now. */
  isInCharge(entityId: string): boolean;
  /** Removes a thing this game is the word on. Answers false otherwise. */
  remove(entityId: string): boolean;
  /**
   * Sets fields of a thing this game is the word on, at once and for everyone, like a respawn. With isTeleport (the
   * default) others jump to it instead of blending there. Answers false otherwise; with a game server, the server
   * does this. Throws PieceError "unknown_id", "bad_value".
   */
  set(entityId: string, changes: Partial<State>, setOptions?: { isTeleport?: boolean }): boolean;
  /** The step of the newest snapshot this game holds for a thing it follows (how far past it the thing may be drawn while the next is late), or null for one this game is the word on. */
  newestTickIndex(entityId: string): number | null;
  /** Hears "added" or "removed": listener(id). Answers a function that stops listening. */
  on(eventName: "added" | "removed", listener: (entityId: string) => void): () => void;
  /** Hears what a step said happened, once, as this game first runs it (never on a replay). */
  on(eventName: "emitted", listener: (emitted: Emitted) => void): () => void;
}

/** The calls every kind that moves each step has, in a game server's code (kind.onServer(state, room)). */
export interface ServerSimulated<State = Record<string, any>, Input = Record<string, any>> {
  ids(entityKindName?: string): string[];
  has(entityId: string): boolean;
  entityKindName(entityId: string): string | null;
  controllerPlayerId(entityId: string): string | null;
  /** A thing's state now. Throws PieceError "unknown_id". */
  state(entityId: string): State;
  /** Removes a thing. Answers false when there's none. */
  remove(entityId: string): boolean;
  /** Sets fields of any thing at once, like a respawn or a knockback. With isTeleport (the default) everyone jumps to it, its own player included, instead of easing there. */
  set(entityId: string, changes: Partial<State>, setOptions?: { isTeleport?: boolean }): boolean;
  /** The input of a thing the server moves (a bot), from now on: only the fields given change; a press counts once. Answers false for a player's. */
  setInput(entityId: string, input: Partial<Input>): boolean;
  /** The input a thing stepped with in the newest step: a player's as it arrived (after beforeInput), or a bot's. A copy. */
  input(entityId: string): Input | null;
  /**
   * Where a thing was at a step (with a fraction), blended, from the last second or so: to judge a hit by what the
   * attacker saw, ask at viewTickNumber(attackerPlayerId). The oldest or newest held outside it.
   */
  stateAt(entityId: string, tickNumber: number): State;
  /**
   * The step, with its fraction, a player was seeing everyone else's characters at when they made the input the server
   * is taking now; at most the setting maximumRewindMs back. In a world everyone runs ahead together, so it's the
   * newest step.
   */
  viewTickNumber(playerId: string): number;
  /** What steps said happened since this was last asked, oldest first (up to 4,096 kept): ask in the game server's own onTick. */
  takeEmitted(): Emitted[];
  /** The newest step the server has run. */
  readonly tickIndex: number;
}

// ---- Characters ----

export interface CharacterStepContext {
  characterId: string;
  /** One fixed step's length: 1 / ticksPerSec. */
  tickDurationSec: number;
  tickIndex: number;
  /** Whether this place is the word on the character: the game server, or on the relay the player's own game. A predicting game runs it ahead. */
  isInCharge: boolean;
  /**
   * Says something happened in this step (a shot with its spread seed, a hit, a landing), from the kind's eventNames.
   * It's told where the step is run for the first time, once: in the player's own game at once (never again on a
   * replay), and on the game server with what the player saw (takeEmitted, and the hook emitted). It never travels.
   */
  emit(eventName: string, payload?: unknown): void;
  /** True when the step is run again after the server's word differed: move the same, but play no sound or effect twice. */
  isReplay: boolean;
  /** On a game server, the room's own state (one copy of the server runs many rooms); null in a player's game. */
  roomState: any;
  /** The room's own fields (roomFields) as the game server set them, read only; null for a kind without. */
  room: Record<string, any> | null;
}

export interface CharactersDeclaration<State, Input> {
  /** The kind's name, when a room has two kinds of character; default "characters". */
  name?: string;
  stateFields: (FieldDeclaration | FieldGroupDeclaration)[];
  inputFields: FieldDeclaration[];
  /**
   * One fixed step: the state after it, from the state and the input alone. The same function in the game and on
   * its game server; no clock, no random numbers, nothing from outside, so both get the same answer.
   */
  step(state: State, input: Input, stepContext: CharacterStepContext): State | void;
  /** Where a character starts; fields left out start at their defaults. */
  startState?(characterId: string): Partial<State>;
  /** "on_join" (the default) gives every player a character as they join, with their id; "by_game" leaves it to the game. */
  playerCharacterMode?: "on_join" | "by_game";
  /** What steps may emit: lowercase words joined by underscores, up to 200. */
  eventNames?: string[];
  /**
   * What the whole room shares and every character's step reads as stepContext.room (which arena, where its walls
   * stand), set by the game server with setRoom and carried to everyone, a late joiner too. Needs a game server.
   */
  roomFields?: (FieldDeclaration | FieldGroupDeclaration)[];
}

export interface Characters<State = Record<string, any>, Input = Record<string, any>> extends Simulated<State, Input> {
  /** The room's own fields (roomFields) as the game server set them last; null for a kind without. */
  room(): Record<string, any> | null;
  /** This player's own character's id: their player id. */
  readonly ownCharacterId: string;
  /**
   * The input for this player's own character from now on, or with { characterId } a bot's the host moves on the
   * relay. Only the fields given change; a press counts once, at the next step. A value a field can't hold (a stick a
   * hair past its range) is held to what it can be, never thrown; a field that isn't one throws PieceError "bad_value".
   */
  setInput(input: Partial<Input>, setOptions?: { characterId?: string; viewTickNumber?: number }): boolean;
  /**
   * On the relay: adds a character this game is the word on: the own one (playerCharacterMode "by_game"), or with
   * another id a bot, by the host. With a game server, characters are added there (throws PieceError "not_in_charge").
   * Answers false when the id is taken or it isn't this game's to add.
   */
  add(characterId: string, addOptions?: { state?: Partial<State> }): boolean;
}

export interface ServerCharacters<State = Record<string, any>, Input = Record<string, any>> extends ServerSimulated<State, Input> {
  /** The room's own fields (roomFields); null for a kind without. */
  room(): Record<string, any> | null;
  /** Sets the room's own fields for everyone (which arena): every character's step reads them from the next step on. */
  setRoom(changes: Record<string, any>): boolean;
  /** Adds a character: with a player's id, that player's, moved by their inputs; with another id, a bot the server moves with setInput. Answers false when the id is taken. */
  add(characterId: string, addOptions?: { state?: Partial<State> }): boolean;
}

/**
 * Characters: things that each move on their own every step from inputs. A piece (the Character module) declares what
 * they share and how they move; the core does the rest: prediction and replay with eased corrections, a step line
 * that keeps each player's inputs arriving just in time on any connection, one input a step so nobody runs faster
 * than time, a hold through a stall with no press lost, others drawn a moment behind, and a second of history to
 * judge hits fairly. Throws PieceError "bad_fields", "step_missing", "bad_argument", "bad_kind_name".
 */
export declare function charactersKind<State extends Record<string, any> = Record<string, any>, Input extends Record<string, any> = Record<string, any>>(declaration: CharactersDeclaration<State, Input>): Kind<Characters<State, Input>, ServerCharacters<State, Input>>;

// ---- Worlds ----

/** The world as its step sees it, when the core keeps each thing's state. */
export interface SteppedWorld {
  ids(): string[];
  has(entityId: string): boolean;
  /** A thing's state: change it in place. */
  state(entityId: string): Record<string, any> | null;
  entityKindName(entityId: string): string | null;
  controllerPlayerId(entityId: string): string | null;
  /** The input a thing takes this step: its player's, a bot's, or the idle one. */
  input(entityId: string): Record<string, any>;
  /** What a thing is made of, as it was given when it was added or declared, or null. */
  entityData(entityId: string): unknown;
}

export interface WorldStepContext {
  tickIndex: number;
  tickDurationSec: number;
  /** True when the step is run again after the word differed: move the same, but play no sound or effect twice. */
  isReplay: boolean;
  /** Whether this place is the word on the world now (the game server, or the host's game on the relay): what only the word may do, like deciding a pick-up or putting back what fell out of the world, goes behind this. */
  isInCharge: boolean;
  /** Says something happened in this step, from the world's eventNames, as a character's step does (CharacterStepContext.emit); entityId names whose it was. */
  emit(eventName: string, payload?: unknown, emitOptions?: { entityId?: string }): void;
  /** On a game server, the room's own state; null in a player's game. */
  roomState: any;
}

/**
 * A simulation of the game's own, like a physics engine's: what open answers. The core calls it wherever the world
 * is stepped, the place that is the word on it and every player's game that runs it ahead:
 *
 * - add and remove as things come and go;
 * - step once a fixed step, with inputOf(entityId) answering each thing's input for it (null for one with none);
 * - read after every step, for what's true of each thing in its stateFields' names;
 * - write when the word arrives and differs: put the thing exactly there (place, turn, speeds), so the steps since
 *   can be run again from it. writeInfo.isResting says the word has it at rest; isTeleport, that it jumped.
 * - isResting, when the simulation knows a thing has come to rest: it's said once and then not at all until it moves.
 *
 * Other players are drawn where they are, not ahead of it. A player's game runs the whole world ahead of the word by
 * its whole trip there and back, so its own input is there in time; what it hears of someone else is only as old as
 * the trip here. The world is still stepped as one (so what two players do to one body meets in one place), and the
 * core draws another player's thing (and a bot's) from the game's own history of it, at the step the word is at right
 * now: drawn(entityId) answers that. A simulation needs to do nothing for it, only draw from drawn.
 *
 * - drawnWith, when something should be drawn in another thing's time: answer the id of the thing it's drawn with,
 *   or null. A box another player carries, answered with its carrier's id, is drawn in their hands and not ahead of
 *   them; a thing this player holds too, or nobody does, answers null and stays run ahead. It eases across when the
 *   answer changes.
 *
 * Two places stepping the same things from the same states with the same inputs should get the same, or nearly the
 * same, answer: toleranceStepCount says how near is near enough.
 */
export interface OpenedSimulation {
  add(entity: { id: string; entityKindName: string; controllerPlayerId: string | null; entityData: unknown }, state: Record<string, any>): void;
  remove(entityId: string): void;
  read(entityId: string): Record<string, any> | null;
  write(entityId: string, state: Record<string, any>, writeInfo: { isResting: boolean; isTeleport: boolean }): void;
  step(stepContext: WorldStepContext & { inputOf(entityId: string): Record<string, any> | null }): void;
  isResting?(entityId: string): boolean;
  /**
   * true: after every step the core puts each thing it read on its fields' steps and writes that back, so this
   * simulation steps on exactly the numbers the wire carries, as every other place does. Without it a player's game
   * steps on full numbers between words and the game server on the wire's: an engine with contacts drifts apart
   * within a step or two and every word is a correction. A world given through open must step exactly alike
   * everywhere on the wire's numbers: one going back to the word runs everything again.
   */
  isStateOnSteps?: boolean;
  drawnWith?(entityId: string): string | null;
  close?(): void;
  [own: string]: any;
}

export interface WorldDeclaration {
  /** The kind's name: a room with two worlds gives each its own; default "world". */
  name?: string;
  /** Each kind of thing in the world, by name, with what it shares. hasInput: a player's (or a bot's) inputs move it. */
  entityKinds: Record<string, { stateFields: (FieldDeclaration | FieldGroupDeclaration)[]; hasInput?: boolean }>;
  /** What an input holds. Needed when an entity kind has hasInput. */
  inputFields?: FieldDeclaration[];
  /** One fixed step of everything, the core keeping each thing's state as a plain object. Give this or open. */
  step?(world: SteppedWorld, stepContext: WorldStepContext): void;
  /** Opens a simulation of the game's own (a physics engine's): the core reads and writes it. Give this or step. */
  /**
   * Opens a simulation of the game's own (a physics engine's): the core reads and writes it. Give this or step. room is
   * the room it opens in (on a game server, its room, with readDataFile for a level's data), or null alone. Memory
   * outside it (a module's) is shared by every room a version's game server runs: keep a room's own things in what
   * open answers.
   */
  open?(openContext: { tickDurationSec: number; ticksPerSec: number; isServer: boolean; settings: Settings<NetSettingValues>; room: any }): OpenedSimulation;
  /** What steps may emit: lowercase words joined by underscores, up to 200. */
  eventNames?: string[];
  /** The things there from the start, the same in every game and on the game server: nobody is ever sent one that hasn't changed. Up to 2,048. */
  entities?: { id: string; entityKindName: string; state?: Record<string, any>; controllerPlayerId?: string | null; entityData?: unknown }[];
  /** Gives every player a thing of this entity kind as they join, with their id. */
  playerEntityKindName?: string;
  /** Where a thing added while playing starts; fields left out start at their defaults. */
  startState?(entityId: string, entityKindName: string): Record<string, any>;
  /**
   * How many of a field's steps a player's game may be off the word before it goes back and runs again, 0 to 1000.
   * 0 with step (both sides get exactly the same); 2 with open, since two copies of an engine drift a hair apart.
   * A field's own toleranceNumber, in its unit, wins over this. Whole numbers, choices and yes-or-no fields are never
   * near enough: they must be the same.
   */
  toleranceStepCount?: number;
  /** With step: which thing another thing is drawn with (as OpenedSimulation's drawnWith), from the world's states; null for none. */
  drawnWith?(entityId: string, world: Omit<SteppedWorld, "input">): string | null;
  /**
   * For a piece built on a world: what net.use answers, made from the world's own calls. Left out, net.use answers
   * the world's calls themselves.
   */
  calls?(world: World, kindContext: KindClientContext): any;
  /** The same on the game server: what kind.onServer(state, room) answers, made from the world's calls there. */
  serverCalls?(serverWorld: ServerWorld, kindContext: KindServerContext): any;
}

export interface World extends Simulated {
  /** This player's own thing's id: their player id. */
  readonly ownEntityId: string;
  /**
   * The input for this player's own thing from now on, or with an id a thing the host's game moves itself. Only the
   * fields given change; a press counts once. A value a field can't hold (a stick a hair past its range) is held to
   * what it can be, with a word in the console the first time: an input set every frame never stops a game. Only a
   * field that isn't one throws (PieceError "bad_value").
   */
  setInput(input: Record<string, any>, entityId?: string): boolean;
  /**
   * On the relay, by the host: adds a thing. entityData is what it's made of that never changes (its shapes, its mass):
   * plain JSON up to 12 KB, carried with it once to every game, to late joiners and through a restart, and handed to
   * open's add. With a game server, things are added there (throws PieceError "not_in_charge"). Answers false when
   * the id is taken or this game isn't the host's. Throws PieceError "entity_data_too_big".
   */
  add(entityId: string, addOptions?: { entityKindName?: string; state?: Record<string, any>; controllerPlayerId?: string | null; entityData?: unknown }): boolean;
  /** What a thing is made of, as it was given when it was added or declared, or null. */
  entityData(entityId: string): unknown;
  /** What open answered, in this game: to draw from or ask. null with step, and while this game doesn't step the world (a spectator's). */
  readonly simulation: OpenedSimulation | null;
}

export interface ServerWorld extends ServerSimulated {
  /** Adds a thing; with a player's id or controllerPlayerId, that player's inputs move it. entityData is what it's made of that never changes, as in a game's add. Answers false when the id is taken. */
  add(entityId: string, addOptions?: { entityKindName?: string; state?: Record<string, any>; controllerPlayerId?: string | null; entityData?: unknown }): boolean;
  /** What a thing is made of, as it was given when it was added or declared, or null. */
  entityData(entityId: string): unknown;
  /** What open answered, on the game server. null with step. */
  readonly simulation: OpenedSimulation | null;
}

/**
 * A world: things that step together every fixed step, like bodies several players push at once. One place is the
 * word on all of it: the game server, or with no server code the host's game (and the next host's when it leaves,
 * carrying on from where it had the world). Every other player's game steps the whole world ahead, and goes back
 * and runs again only when the word differs from what it ran, so a player's own push answers at once and two
 * players' pushes on one body meet in one place on every screen. Other players are drawn where they are, not ahead
 * of it. A body at rest is said once, then not at all.
 * Throws PieceError "bad_entity_kinds", "bad_fields", "step_missing", "bad_argument", "bad_kind_name".
 */
export declare function worldKind(declaration: WorldDeclaration): Kind<World, ServerWorld>;

// ---- Objects ----

/** A shared object. ownerPlayerId null: it belongs to whoever is in charge of the room. */
export interface SharedObject<Properties = Record<string, any>> {
  id: string;
  ownerPlayerId: string | null;
  properties: Properties;
}

export interface Objects {
  /**
   * Makes an object this player owns, or with ownerPlayerId null one that belongs to whoever is in charge (only the
   * host may, on the relay). The id is 1 to 64 letters, digits, "_", ".", ":" or "-"; properties plain JSON up to 8 KB.
   * Answers false when the id is taken or it isn't this player's to make. Throws PieceError "bad_object_id",
   * "bad_properties", "object_too_big", "too_many_objects" (2000 a room), "unknown_player".
   */
  create(objectId: string, properties?: Record<string, any>, createOptions?: { ownerPlayerId?: string | null }): boolean;
  /**
   * Changes some of an object's properties, for everyone. Only whoever may change it can: answers false otherwise.
   * With { delivery: "latest_only" } a send may be dropped for a newer one: for something that changes every frame.
   */
  set(objectId: string, changes: Record<string, any>, sendOptions?: { delivery?: "reliable" | "latest_only" }): boolean;
  /** Hands an object to another player in the room, or with null to whoever is in charge. Only whoever may change it can. */
  setOwner(objectId: string, ownerPlayerId: string | null): boolean;
  /** Removes an object. Only whoever may change it can: answers false otherwise. */
  remove(objectId: string): boolean;
  /** One object (a copy), or null. */
  get(objectId: string): SharedObject | null;
  /** Every object (copies), in the order they were made. */
  all(): SharedObject[];
  /** Whether this player may change an object now. */
  canChange(objectId: string): boolean;
  /** Hears "created", "changed" or "removed", for this player's own changes too. Answers a function that stops listening. */
  on(eventName: "created" | "changed" | "removed", listener: (object: SharedObject) => void): () => void;
}

export interface ServerObjects {
  /** Makes an object: the server's own, or with ownerPlayerId a player's. Answers false when the id is taken. */
  create(objectId: string, properties?: Record<string, any>, createOptions?: { ownerPlayerId?: string | null }): boolean;
  /** Changes any object's properties. Answers false when there's none. */
  set(objectId: string, changes: Record<string, any>): boolean;
  setOwner(objectId: string, ownerPlayerId: string | null): boolean;
  remove(objectId: string): boolean;
  get(objectId: string): SharedObject | null;
  all(): SharedObject[];
}

/**
 * Shared objects: a door, a score board, a dropped item. Only an object's owner changes it and everyone else's copy
 * follows; a late joiner gets them all, with any change that crossed their copy on its way; a leaver's are removed or
 * handed on (setting objectsOwnerLeftMode). On a game server, the hook beforeObjectChange may refuse a player's
 * change. For something that moves every step, use a character or a world instead.
 */
export declare function objectsKind(): Kind<Objects, ServerObjects>;

// ---- Events ----

export interface Events {
  /**
   * Sends an event to everyone else in the room, or with toPlayerIds only to them: payload plain JSON up to 8 KB, or
   * left out. Throws PieceError "unknown_event", "payload_too_big".
   */
  send(eventName: string, payload?: unknown, sendOptions?: { delivery?: "reliable" | "latest_only"; toPlayerIds?: string[] }): boolean;
  /** Hears an event: fromPlayerId is who sent it, null when the game server itself did. Answers a function that stops listening. */
  on(eventName: string, listener: (payload: any, fromPlayerId: string | null) => void): () => void;
}

export interface ServerEvents {
  /** From the game server to every player, or all but one. */
  broadcast(eventName: string, payload?: unknown, broadcastOptions?: { exceptPlayerId?: string }): void;
  /** From the game server to one player. */
  send(playerId: string, eventName: string, payload?: unknown): void;
}

/**
 * Named messages: an emote, a goal, a door opening. eventNames is the closed list of them, lowercase words joined by
 * underscores, so a typo is said at once. On a game server, the hook beforeEvent may stop a player's event.
 * Throws PieceError "bad_event_names".
 */
export declare function eventsKind(eventsOptions: { eventNames: string[] }): Kind<Events, ServerEvents>;

// ---- Turns ----

/** The turns as the game reads them. */
export interface TurnsNow {
  isStarted: boolean;
  isEnded: boolean;
  /** The players who take turns, in order. */
  order: string[];
  /** Whose turn it is, or null before the start and after the end. */
  turnPlayerId: string | null;
  /** Counts from 1 at the start, up by one each time the turn passes. */
  turnNumber: number;
  /** When this turn runs out, on the room's clock (room.serverTimeMs()), or null with no limit. */
  deadlineMs: number | null;
  isMyTurn: boolean;
  /** Moves made since the start. */
  moveCount: number;
  /** The newest moves, up to 8 KB of them: for showing what just happened. Keep the board in objects or the game server's state. */
  recentMoves: { turnNumber: number; playerId: string; move: unknown }[];
  /** What end() was given, or null. */
  endResult: unknown;
}

/** Why the turns changed. */
export type TurnsReason = "started" | "moved" | "timed_out" | "left" | "skipped" | "order_changed" | "ended";

export interface Turns {
  readonly current: TurnsNow;
  /** Whether this game keeps the turns: the host's on the relay. */
  readonly isInCharge: boolean;
  /** On the relay, by the host: starts turns, in the order given or everyone in join order. Throws PieceError "not_in_charge", "bad_order". */
  start(startOptions?: { playerIds?: string[] }): void;
  /** On the relay, by the host: changes the order. Whose turn it is stays, if they're still in it. */
  setOrder(playerIds: string[]): void;
  /** On the relay, by the host: ends the turns with an end result (plain JSON up to 2 KB), or null. */
  end(endResult?: unknown): void;
  /**
   * A move in this player's turn: plain JSON up to 2 KB. The turn then passes, unless { isTurnPassed: false }. Whoever is
   * in charge checks it (beforeTurnMove) and everyone hears it. Answers false when it isn't this player's turn.
   * Throws PieceError "move_too_big".
   */
  move(move: unknown, moveOptions?: { isTurnPassed?: boolean }): boolean;
  /** Passes this player's turn without a move. Answers false when it isn't their turn. */
  pass(): boolean;
  /** "changed": every change, with why; "moved": each move as it's made. Answers a function that stops listening. */
  on(eventName: "changed", listener: (turns: TurnsNow, reason: TurnsReason) => void): () => void;
  on(eventName: "moved", listener: (move: { turnNumber: number; playerId: string; move: unknown }, turns: TurnsNow) => void): () => void;
}

export interface ServerTurns {
  readonly current: TurnsNow;
  start(startOptions?: { playerIds?: string[] }): void;
  setOrder(playerIds: string[]): void;
  /** Passes the turn on, as if its player passed. Answers false when turns aren't running. */
  skip(): boolean;
  end(endResult?: unknown): void;
}

/**
 * Turns, kept by whoever is in charge (the game server, or the host's game on the relay, and the next host's when it
 * leaves). The setting turnTimeLimitSec passes a turn that runs out (a game server that doesn't tick passes it the
 * next time anyone sends anything: give it ticksPerSec 2 for exact timing); a leaver's turn passes at once.
 */
export declare function turnsKind(): Kind<Turns, ServerTurns>;

// ---- A kind of your own ----

/** What a kind's half in a player's game is given. */
export interface KindClientContext {
  readonly authorityKind: AuthorityKind;
  readonly isSpectator: boolean;
  readonly myPlayerId: string;
  readonly ticksPerSec: number;
  readonly settings: Settings<NetSettingValues>;
  /** Asks a decision hook of the core's. */
  ask<Proposal>(hookName: keyof NetHookHandlers, proposal: Proposal, ...details: unknown[]): Proposal;
  /** Tells an event hook of the core's. */
  tell(hookName: keyof NetHookHandlers, ...details: unknown[]): void;
  isAuthority(): boolean;
  authorityPlayerId(): string | null;
  playerIds(): string[];
  serverTimeMs(): number;
  /** The newest fixed step this game has run, or null before the first. */
  tickIndex(): number | null;
  /** How far into the next step the game is, from 0 up to 1. */
  fractionNumber(): number;
  /** Sends this kind's message: to the game server, or on the relay to everyone else. Spectators send nothing. */
  send(kindMessage: unknown, sendOptions?: SendOptions): boolean;
  sendBytes(bytes: ArrayBuffer | ArrayBufferView, sendOptions?: SendOptions): boolean;
  /** Hears this kind's messages: fromPlayerId is who sent it (on the relay always; with a game server, a player's the server passed on), or null from the server. */
  onMessage(listener: (kindMessage: any, fromPlayerId: string | null) => void): () => void;
  onBytes(listener: (kindBytes: Uint8Array, fromPlayerId: string | null) => void): () => void;
  /** Hears that the players, or who's in charge, changed. */
  onPlayersChanged(listener: (playerIds: string[], authorityPlayerId: string | null) => void): () => void;
  /** Hears that the game server moved this player to another room: what the kind held was the old room's. */
  onReset(listener: () => void): () => void;
  onTick(listener: (tickIndex: number, tickDurationSec: number) => void): () => void;
  /** Every frame, after the steps: how long since the last, and the room's clock. */
  onFrame(listener: (frameDurationSec: number, nowMs: number) => void): () => void;
}

/** What a kind's half on the game server works through. */
export interface KindServerContext {
  /** The game server's room, as its handlers get it. */
  room: any;
  /** The room's whole state, for hooks to read. */
  roomState: any;
  readonly settings: Settings<NetSettingValues>;
  ask<Proposal>(hookName: keyof NetHookHandlers, proposal: Proposal, ...details: unknown[]): Proposal;
  tell(hookName: keyof NetHookHandlers, ...details: unknown[]): void;
  /** The game server's fixed steps a second. */
  ticksPerSec: number;
  serverTimeMs(): number;
  playerIds(): string[];
  send(playerId: string, kindMessage: unknown, sendOptions?: SendOptions & { fromPlayerId?: string }): void;
  broadcast(kindMessage: unknown, broadcastOptions?: SendOptions & { exceptPlayerId?: string; fromPlayerId?: string }): void;
  sendBytes(playerId: string, bytes: Uint8Array, sendOptions?: SendOptions): void;
  broadcastBytes(bytes: Uint8Array, broadcastOptions?: SendOptions & { exceptPlayerId?: string }): void;
}

export interface KindDefinition<Api, ServerApi> {
  /** The kind's own name, the same in every game that uses it: lowercase words joined by underscores, up to 40 characters. */
  name: string;
  /** Runs in each player's game and answers what the game calls. */
  client(kindContext: KindClientContext): Api;
  /** For games with a game server: the kind's handlers there. Its state is plain JSON, kept with the room's in state.net. */
  server?: {
    setup?(): any;
    onJoin?(kindState: any, player: { id: string }, kindContext: KindServerContext): void;
    onLeave?(kindState: any, player: { id: string }, kindContext: KindServerContext): void;
    onBack?(kindState: any, player: { id: string }, kindContext: KindServerContext): void;
    onMessage?(kindState: any, player: { id: string }, kindMessage: any, kindContext: KindServerContext): void;
    onBytes?(kindState: any, player: { id: string }, kindBytes: Uint8Array, kindContext: KindServerContext): void;
    onTick?(kindState: any, tickDurationSec: number, kindContext: KindServerContext): void;
    /** What the game server's own code calls, reached as kind.onServer(state, room). */
    api?(kindState: any, kindContext: KindServerContext): ServerApi;
  };
  /** Whether the server half's onTick must run though the game gave its game server no ticksPerSec (it then ticks 30 a second). */
  isTickNeeded?: boolean;
}

/** A kind of sync, as net.use and defineNetServer take it. */
export interface Kind<Api, ServerApi> {
  readonly name: string;
  readonly isTickNeeded: boolean;
  /** In the game server's own code: this kind's calls there, with the state and room its handler got. Throws PieceError "kind_not_on_server". */
  onServer(state: any, room: any): ServerApi;
  /** What net.use answers: carried only in the type. */
  readonly clientApiType?: Api;
}

/**
 * Makes a kind of sync of a piece's or a game's own that speaks in messages or bytes of its own. (Something that
 * moves every step is a charactersKind or a worldKind, which the core sends for you.) Throws PieceError
 * "bad_kind_name", "kind_client_missing", "unknown_argument".
 */
export declare function defineKind<Api, ServerApi = {}>(definition: KindDefinition<Api, ServerApi>): Kind<Api, ServerApi>;

export type { Hooks, ListedSetting, SettingChange, Settings };

/**
 * Every error of this piece is a PieceError with pieceName "@zaisma/net": code is stable, field names the argument at
 * fault or is null, fix says what to do. Its codes: unknown_argument, bad_argument, room_missing, bad_authority_kind,
 * bad_ticks_per_sec, net_disposed, not_a_kind, kind_already_used, kind_added_late, bad_kind_name, kind_client_missing,
 * kind_not_on_server, kinds_missing, bad_fields, bad_value, step_missing, bad_entity_kinds, bad_simulation,
 * unknown_entity_kind, bad_id, unknown_id, too_many_entities, entity_data_too_big, no_input, not_in_charge, bad_object_id, bad_properties,
 * object_too_big, too_many_objects, unknown_player, bad_event_names, unknown_event, payload_too_big, bad_order,
 * move_too_big; and @zaisma/piece's unknown_setting, bad_setting, unknown_hook, bad_hook.
 */
export type NetErrorCode = PieceError["code"];
