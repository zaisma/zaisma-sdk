/**
 * The game server API and the room logic shared by Zaisma rooms (Durable Objects)
 * and the Node runner, so a game behaves the same in both places.
 *
 * Words: the *client* is the game in the player's browser. The *game server* is the
 * developer's code that holds the official game state. A *room* is one live match,
 * running one copy of the game server. Names follow docs/NAMING.md.
 */

import { NO_ACHIEVEMENT_AWARDS, type AchievementAwardResult } from "./achievements.ts";
import { NO_AVATAR_ITEM_GRANTS, type AvatarItemGrantResult } from "./avatar-items.ts";
import { CHAT_CHECK_LIMITS, CHAT_ROOM_LIMITS, VOICE_ROOM_LIMITS } from "./chat.ts";
import { DatabaseError, type GameDatabase } from "./database.ts";
import { answersJson, checkDoor, fieldsOf, gameData, integer, listOf, orNothing, realNumber, schemaProblems, text as textUpTo, yesOrNo, type DoorBody, type DoorCaller, type DoorContract, type DoorShape } from "./doors.ts";
import { isRoomCode, roomCode } from "./names.ts";
import { chatReachOf, isWithinChatReach, type ChatReach, type PassClaims, type PlayerKind, type PlayerParty, type ReceiptClaims } from "./pass.ts";
import type { AwayReason, KickOptions, LiveRoom, RoomPlayer, RoomSelection, Server } from "./server.ts";
import { readSchedules, type Schedule, type ScheduledRun } from "./schedules.ts";
import { roomCallChecks, type CheckedDelivery } from "./room-calls.ts";
import { JOIN_REPORT_SHAPE, UNUSED_LINK_JOIN_SOURCE_SHAPE } from "./room-reliability.ts";
import { newStateTracker, type StateChange, type StateFrame, type StateTracker } from "./state-sync.ts";
import { HANDLER_WAIT_NOTE_DURATION_MS, TASK_LIMITS, answerTask, handlerWaitNotes, taskLane, type FinishedTask, type Task, type TaskOptions } from "./tasks.ts";
import type { WebhookEvent } from "./webhooks.ts";

export interface Player {
  /** An account's player ID is the same in every game; a guest's lasts only for their pass. */
  id: string;
  /** The account's name, or a guest's generated one like "Swift Fox 42". */
  name: string;
  /** A signed-in Zaisma account, a guest, or a player your own server let in from outside Zaisma (outside_zaisma). */
  kind: PlayerKind;
  /**
   * The permanent items the player owns in this game, by item_name, from the pass they joined with (its
   * owned_item_names): an account's, or a guest's who bought on Zaisma, who keeps one player ID in that
   * browser. Check one with player.ownedItemNames?.includes("skin_red-dragon"). Absent for other guests and
   * when the player owns nothing here. Only the game server sees it; other players' games never do.
   */
  ownedItemNames?: string[];
}

/**
 * A purchase or grant as onPurchase and onRefund get it: the developer API's purchase, in camelCase.
 * purchaseStatus is "completed" in onPurchase, and "refunded" or "charged_back" in onRefund.
 * receipt is its signed receipt (room.verifyReceipt checks one), for your own records.
 */
export interface Purchase {
  id: string;
  itemName: string;
  itemKind: "permanent" | "consumable";
  /** How many: 1 for a permanent item. */
  itemCount: number;
  purchaseSource: "sale" | "grant";
  purchaseStatus: "completed" | "refunded" | "charged_back";
  /** Your game's own account ID for the player, when the game gave one to buy or grant_item; else null. */
  gameAccountId: string | null;
  /** What it paid, in the currency's minor units (cents); null for a grant. */
  paidMinorUnits: number | null;
  currencyCode: string | null;
  /** When it was bought or granted, an ISO time. */
  purchasedAt: string | null;
  /** When the item was taken back (a full refund or a chargeback), an ISO time; null in onPurchase, and for a partial refund, which leaves the item owned. */
  refundedAt: string | null;
  receipt: string;
}

/**
 * How a room hands purchases over (onPurchase, onRefund), from Zaisma's record of them: Zaisma rooms read
 * it themselves, and the Node runner through the developer API with ZAISMA_KEY. Exactly once: a room hands
 * a purchase over only after winning it (startHandling), and marks it handled after the hook, or lets go
 * of it when the hook threw, so the player's next join tries again.
 */
export interface PurchaseHandling {
  /** The player's purchases and refunds still to hand over, oldest first. */
  unhandledFor(playerId: string): Promise<Purchase[]>;
  /** Wins the purchase (or its refund) for this room; false when another room has it, or it was handled. */
  startHandling(playerId: string, purchase: Purchase): Promise<boolean>;
  finishHandling(playerId: string, purchase: Purchase): Promise<void>;
  releaseHandling(playerId: string, purchase: Purchase): Promise<void>;
  /** Whether a zaisma:purchase message must carry the purchase's receipt, checked before anything is asked (your own server). */
  isReceiptNeeded?: boolean;
}

export interface Room {
  /**
   * This room's code, like K7Q2MX: the code players join it by. Use it to treat rooms differently, like
   * keeping only your one shared world (setKept in "WRLD22", canJoin refusing elsewhere).
   */
  readonly roomCode: string;
  /** Players in the room right now, in join order. */
  readonly players: readonly Player[];
  /**
   * Spectators watching the room (maximumSpectatorCount), in join order: they get what the room sends
   * everyone, send nothing and don't count as playing. Never in players.
   */
  readonly spectators: readonly Player[];
  /**
   * Send a message to every player and spectator (audience), or everyone but one (exceptPlayerId).
   * delivery "latest_only" lets a player whose connection is backed up skip it for a newer one (SendOptions).
   */
  broadcast(message: unknown, broadcastOptions?: BroadcastOptions): void;
  /** Send a message to one player or spectator. */
  send(playerId: string, message: unknown, sendOptions?: SendOptions): void;
  /**
   * Send bytes to every player, or everyone but one (exceptPlayerId), like a compact snapshot of the
   * world. Each player's game gets them as the "bytes" event, with fromPlayerId or null.
   */
  broadcastBytes(bytes: Uint8Array, broadcastOptions?: BroadcastOptions): void;
  /** Send bytes to one player or spectator. */
  sendBytes(playerId: string, bytes: Uint8Array, sendOptions?: SendOptions): void;
  /** End the match: everyone is told why (message, with endReason "game") and disconnected, and the room closes. */
  end(message?: string): void;
  /**
   * When Zaisma will end this match, an ISO time, or null. Set once the game's hosting on Zaisma rooms
   * pauses for the month (its free allowance, or its developer's budget or credit, is used), an hour after
   * the pause, so your game can save and tell its players (onEnding runs then); back to null when Zaisma calls the
   * end off because the game's hosting started again (onEndingCancelled runs then). Never set on your own server.
   */
  readonly endsAt: string | null;
  /** Shown in room lists (the game page and Zaisma.rooms.list). A hidden room still works by code and link. */
  readonly isListed: boolean;
  setListed(isListed: boolean): void;
  /** Taking new players. A closed room lets back only players who were already in it. */
  readonly isOpen: boolean;
  setOpen(isOpen: boolean): void;
  /**
   * Whether Zaisma's Join offers this room: a player's friends on zaisma.com, and Zaisma.friends. Off
   * shows their Join grayed as "Private room". It isn't a lock: a code or link still reaches the room,
   * so close it (setOpen) or answer false from canJoin to keep players out.
   */
  readonly friendJoinsEnabled: boolean;
  setFriendJoinsEnabled(isEnabled: boolean): void;
  /**
   * A kept room doesn't end when everyone leaves: it sleeps with its state saved and wakes when someone
   * joins, for worlds that last. Its saved state counts against the game's storage. room.end() ends it
   * for good. setKept(false) makes it an ordinary room again, whose state goes a day after it empties.
   */
  readonly isKept: boolean;
  setKept(isKept: boolean): void;
  /** The room's name, like "Ana's castle", or null. Up to 40 characters. */
  readonly name: string | null;
  /** Up to 4 labels players can filter by, like { Mode: "Classic", Map: "Docks" }. */
  readonly labels: Readonly<Record<string, string>>;
  /**
   * Name and label the room, from the game or from what a player typed. Names and labels a player
   * typed show on zaisma.com only if they pass Zaisma's text filter; your game is responsible for
   * them inside the game. Leave a field out to keep it; null clears it.
   */
  setInfo(nameAndLabels: RoomInfo): void;
  /**
   * Make a new room for some of this room's players, like a lobby starting a match, and move them
   * there. The new room runs this same game server: its setup(setupData) gets your setupData, only
   * the players named can join it (a closed room, until it opens), and it's hidden from room lists
   * unless you list it. Each player gets a "move" event in the game and joins when the game says so.
   * Returns the new room's code. setupData is plain JSON, up to 4 KB; players can read it but not change it.
   */
  reserve(reserveOptions: ReserveOptions): string;
  /**
   * Remove a player from the room, telling them why (message, up to 200 characters; your game's
   * words, so keep them within the content rules). keepOut keeps them out of this room for the rest
   * of the match, and out of any room it reserves after. onLeave runs once the current handler is done.
   */
  kick(playerId: string, kickOptions?: KickOptions): void;
  /**
   * Put a player in a voice group, like a team or a squad's radio, or null for none: a player in a group hears and is
   * heard only within it, and one in none hears and is heard by everyone voice allows. Names are 1 to 40 characters.
   * It's the server's word on fairness: a changed game can't hear the other team. (Voice: room.voice in the game.)
   */
  setVoiceGroup(playerId: string, groupName: string | null): void;
  /**
   * Whom a player hears, for proximity voice or radios: only these speakers among those voice allows, or null for
   * all of them. Smooth fading by distance is the game's own (room.voice.setSpeakerVolume); this is the server's
   * backstop, so a changed game can't hear what's too far away.
   */
  setHeardSpeakers(listenerPlayerId: string, speakerPlayerIds: readonly string[] | null): void;
  /** How many voices each player hears at once, 1 to 32 (16 unless you set it); past it, the loudest. */
  setHeardSpeakerCount(heardSpeakerCount: number): void;
  /**
   * Send some of this room's players to another room of this game that already exists, like back to
   * their party's match or into the next area of an open world. The other room's canJoin decides with
   * your joinData (plain JSON, up to 4 KB) and holds a seat for each player it takes for a minute,
   * even if it's closed to new players; its onJoin gets the same joinData. Each player taken gets a
   * "move" event in the game, which follows by default. onMoved then says who was taken and who was
   * turned away; they stay here.
   */
  moveTo(roomCode: string, moveOptions: MoveOptions): void;
  /**
   * Send a message to another live room of this game by its code, like telling a world that a party is on its way.
   * Its game server's onRoomMessage takes it, or, without one, each of its players' games hears it as the room's
   * "roomMessage" event. message is plain JSON, up to 16 KB. isDelivered is false when no such room is running.
   * A room sends up to 20 room messages a second (ROOM_MESSAGE_LIMITS). On your own server it reaches the Node runner's own rooms.
   */
  sendToRoom(roomCode: string, message: unknown): Promise<{ isDelivered: boolean }>;
  /**
   * Send a message to every other live room of this game with someone in it, or only those holding every label in
   * roomSelection.labels, like starting a live event everywhere. Each takes it as with sendToRoom; never this room.
   * roomCount is how many took it. Up to 10 a minute for the whole game.
   */
  sendToEveryRoom(message: unknown, roomSelection?: RoomSelection): Promise<{ roomCount: number }>;
  /** The game's live rooms, or only those holding every label in roomSelection.labels, newest first, up to 500 (ROOM_MESSAGE_LIMITS.maximumListedRoomCount). */
  listRooms(roomSelection?: RoomSelection): Promise<{ rooms: LiveRoom[] }>;
  /**
   * Start work the room doesn't wait for, like reading a joining player's save: onTask(task, server) runs it beside the
   * room, awaiting the database or another server as long as it takes, while messages and ticks go on, and onTaskDone hears
   * what it answered. A real-time room should wait this way: a handler that awaits holds everyone up. taskName is yours, like
   * "load_player"; taskData is plain JSON up to 64 KB. Tasks with the same taskOptions.playerId (or, without one, the same
   * name) run in the order they were started, one at a time, and others side by side. Up to 500 at once (TASK_LIMITS).
   */
  startTask(taskName: string, taskData?: unknown, taskOptions?: TaskOptions): void;
  /**
   * The game's own SQLite database, shared by all its rooms and kept between matches: for what the
   * game server owns or must trust, like inventories, leaderboards and bans. Plain SQL, awaited in
   * any handler (which then runs as async); in a real-time room, await it in onTask (room.startTask), so
   * the match never stands still for it. In Zaisma rooms it's part of the game's hosting; on your
   * own server the Node runner keeps it in a local file (--database), so the same code runs in both.
   */
  readonly database: GameDatabase;
  /**
   * The game's secrets, by name, like room.secrets.STRIPE_SECRET_KEY: set per game on Zaisma
   * (set_secret) and never shown again, or the environment variables on your own server. Calls to
   * other servers are plain fetch(); on Zaisma they reach the hosts the game lists in
   * game_server_allowed_hosts, and anything else throws an OutsideCallError.
   */
  readonly secrets: Readonly<Record<string, string>>;
  /**
   * A data file the game server ships beside its code, by its path from the zaisma-server/ folder, like
   * room.readDataFile("maps/docks.bin"): every file there that isn't .js, .json or .wasm, at any size the game
   * server's limit allows (GAME_SERVER_LIMITS). The same ArrayBuffer every time, shared by every room of the
   * version that runs in the same place, so read it, never change it. Reading costs nothing: the file comes with
   * the code. A real-time room's first tick has a start's CPU (GAME_SERVER_LIMITS.maximumStartCpuDurationMs) to
   * build from it once. On your own server it's read from dataFolder (startServer). A path with no data file
   * throws a bad_room_call.
   */
  readDataFile(path: string): ArrayBuffer;
  /**
   * Check a purchase's receipt, as the game sent it, before delivering: its claims, or an error named
   * ReceiptError with a code (wrong_game, bad_signature, ...); check error.name, not instanceof, since in
   * Zaisma rooms it isn't your copy's class. The runtime fills in Zaisma's published keys and this game, in
   * Zaisma rooms and on your own server alike. Any other error means the check couldn't run just now (keys
   * that didn't load, a time-out): try again later, never treat the receipt as refused. Deliver once per purchase_id, and only when purchase_status
   * is completed.
   */
  verifyReceipt(receipt: string): Promise<ReceiptClaims>;
  /**
   * Give a player one of this game's avatar items, by its name (set_avatar_item), for something they did: they own it
   * from then on and can wear it on their avatar in every game on Zaisma, your game credited beside it. Granting one
   * they own already changes nothing and answers isAlreadyOwned true, so it's safe to call again. Only accounts own:
   * for a guest (player.kind isn't "account") it rejects with an error named AvatarItemError, code "account_needed";
   * tell the player to sign in to keep it. Other codes: no_avatar_item, bad_player_id, slow_down, unavailable. Check
   * error.name and error.code, not instanceof. On your own server it needs zaismaKey (ZAISMA_KEY).
   */
  grantAvatarItem(playerId: string, itemName: string): Promise<AvatarItemGrantResult>;
  /**
   * Award a player one of this game's achievements, by its name (set_achievement). Zaisma's card shows over their game
   * with its sound by itself, and it's on their profile from then on. Awarding one they have changes nothing, shows
   * nothing and answers isAlreadyEarned true, so it's safe to call again. Only accounts keep them: for a guest
   * (player.kind isn't "account") it rejects with an error named AchievementError, code "account_needed". Other codes:
   * no_achievement, bad_player_id, slow_down, unavailable. Check error.name and error.code, not instanceof. On your own
   * server it needs zaismaKey (ZAISMA_KEY).
   */
  awardAchievement(playerId: string, achievementName: string): Promise<AchievementAwardResult>;
  /**
   * Whether two players in the room have a block between them, either way (never which one made it):
   * from their Zaisma accounts, or a block a player just made in the game. A block is a wall both ways,
   * so don't deliver chat, voice or emotes from one to the other, and keep them apart in your own
   * matchmaking when you can, but never keep either one out: who plays is your call. Each player's game
   * hides the other's emotes and phrases by itself (room.isMuted).
   */
  hasBlockBetween(firstPlayerId: string, secondPlayerId: string): boolean;
  /**
   * Whether two players in the room are Zaisma friends: both accounts, as their friendship was when the
   * later of them joined. Use it for friends-only chat, teams or a "friend" mark; guests are never
   * anyone's friend. It never says who else a player's friends are.
   */
  areFriends(firstPlayerId: string, secondPlayerId: string): boolean;
  /**
   * The Zaisma party a player in the room came in, or null: its tag (the same for everyone in that party, different in every game) and
   * whether they lead it. Seat a party together, put it on one team, or start when its leader does. It never says who else is in it
   * beyond the players here.
   */
  partyOf(playerId: string): PlayerParty | null;
  /**
   * A player's round trip to the room in milliseconds, smoothed, or null for a player who isn't in the
   * room or hasn't been measured yet (the room probes each player right after they join). The player's
   * game reads the same number as room.pingDurationMs. The room measures it itself, so a player can only
   * make theirs look worse by answering late, never better: cap any lag compensation that uses it.
   */
  pingDurationMs(playerId: string): number | null;
  /**
   * The room's clock now, in epoch milliseconds, like Date.now(). Players' games estimate the same
   * clock with room.serverTimeMs(), so a time the game server sends, like when a race starts, means
   * the same moment for everyone.
   */
  serverTimeMs(): number;
  /**
   * Why a player in the room isn't playing, or null while they play: "idle" or "hidden" (your onAway
   * kept them), or "lost" (their connection dropped and they have reconnectTimeoutSec to come back).
   * Every player's game sees the same in its player list (awayReason).
   */
  awayReason(playerId: string): AwayReason | null;
  /**
   * Switch to the new version now, with onVersionUpdate: at a good moment, like the end of a round. The
   * new version's onRestored carries on from the state: with every player still connected when only the game
   * server changed, or after each player's game reloaded at the new version when its files changed. After onVersionAvailable, it switches to the
   * version available the same way. Does nothing when no update is coming or available, and on your own server.
   */
  applyVersionUpdate(): void;
}

/** Who a broadcast reaches: players and spectators (everyone), only the players, or only the spectators. */
export type Audience = "everyone" | "players" | "spectators";

/**
 * How a message goes: "reliable" (the default) reaches every player in order. "latest_only" may be
 * dropped: a player whose connection is backed up skips older ones and gets the newest once they catch
 * up, like positions sent every tick. In Zaisma rooms it rides the WebSocket today, and moves to real
 * datagrams the day Cloudflare carries them, with no change to your game.
 */
export type Delivery = "reliable" | "latest_only";

export interface SendOptions {
  delivery?: Delivery;
  /**
   * For "latest_only", and needed there: which messages replace each other while a player is backed
   * up, up to 40 characters, like "positions".
   */
  latestKey?: string;
  /**
   * The player this message or these bytes are from, when you pass one player's on; each player's game
   * hears it with the message (or bytes), and null when it's left out: from the game server. The game
   * server vouches for it.
   */
  fromPlayerId?: string;
}

export interface BroadcastOptions extends SendOptions {
  /** A player who doesn't get it, like the one whose move this is. */
  exceptPlayerId?: string;
  /** Who gets it: "everyone" (the default: players and spectators), "players" or "spectators". */
  audience?: Audience;
}

export interface MoveOptions {
  playerIds: string[];
  joinData?: unknown;
}

/** A player another room turned away (room.moveTo), with why: an error code and its message. */
export interface Refusal {
  player: Player;
  code: RoomErrorCode;
  message: string;
}

/** Who another room took (room.moveTo) and who it turned away. */
export interface MoveResult {
  roomCode: string;
  movedPlayers: Player[];
  refusals: Refusal[];
}

/**
 * How a player came in: fromRoomCode, the code of the room that sent them (room.moveTo), or null.
 * isReturning: they're coming back to the seat the room held for them, after walking away or losing their connection.
 * isSpectator: they come to watch (joinRoom({ isSpectator: true })), not to play.
 */
export interface JoinInfo {
  fromRoomCode: string | null;
  isReturning: boolean;
  isSpectator: boolean;
}

/** A player as players' games see them: who they are, never what they own (that's the game server's, from the pass). */
export type ShownPlayer = Omit<Player, "ownedItemNames">;

function shownPlayer(player: Player): ShownPlayer {
  return { id: player.id, name: player.name, kind: player.kind };
}

/** A player as the room lists them to every player's game: awayReason says why they aren't playing, or null while they play. */
export interface ListedPlayer extends ShownPlayer {
  awayReason: AwayReason | null;
}

/**
 * Why a player left: left (closed the game or left the room), lost (their connection dropped and they
 * weren't back within reconnectTimeoutSec, and the room holds their seat), idle or hidden (they walked
 * away, and the room holds their seat), kicked.
 */
export type LeaveReason = "left" | AwayReason | "kicked";

export interface LeaveInfo {
  reason: LeaveReason;
}

/** What onAway hears: why the player isn't playing. */
export interface AwayInfo {
  reason: AwayReason;
}

/** What one room asks another when moving players there; fromRoomCode is the asking room's, added by the transport. */
export interface MoveAsk {
  fromRoomCode: string;
  players: Player[];
  joinData: unknown;
}

/** The other room's answer to a MoveAsk: who it took, and who it turned away and why. */
export interface MoveAnswer {
  movedPlayerIds: string[];
  refusals: { playerId: string; code: RoomErrorCode; message: string }[];
}

/** A room made for some players: who, the data its game server starts with, and how it shows. */
export interface ReserveOptions extends RoomInfo {
  playerIds: string[];
  setupData?: unknown;
  isListed?: boolean;
  /** false: friends can't Join the new room from Zaisma ("Private room"). */
  friendJoinsEnabled?: boolean;
  /** true: the new room is kept (room.setKept). */
  isKept?: boolean;
}

/** How a reserved room starts, as the room that made it sends it on. */
export interface RoomStart extends Pick<RoomSettings, "isListed" | "name" | "labels">, Partial<Pick<RoomSettings, "friendJoinsEnabled">> {
  playerIds: string[];
  setupData: unknown;
  /** Players kept out of the room that made this one, and why: they stay out of this one too. */
  keptOut?: Record<string, string>;
  /** The code of the room that made this one, where awayMode "lobby" sends players. Added by the transport. */
  lobbyRoomCode?: string;
  /** Kept (room.setKept) from the start. */
  isKept?: boolean;
}

/** A room's name and labels, as a game sets them. */
export interface RoomInfo {
  name?: string | null;
  labels?: Record<string, string | number> | null;
}

/** Who checks for players who give no input: the room (server), each player's game (client), or nobody (off). */
export type IdleCheck = "server" | "client" | "off";

/** What happens to a player who walks away: their seat is held (hold), or they're sent to the room that made this one (lobby). */
export type AwayMode = "hold" | "lobby";

/**
 * A handler answers the new state (a plain object or an array), or nothing to keep it; an async handler
 * (one that awaits room.database) answers it later. Any other answer, like a number or null, is a mistake:
 * the state stays and the game's logs say bad_handler_answer.
 */
export type HandlerResult<S> = void | S | Promise<void | S>;

export interface GameServer<S = any> {
  /** Up to 100. Defaults to 8. */
  maximumPlayerCount?: number;
  /**
   * Spectators a room takes, up to 100: they watch a match without playing (joinRoom({ isSpectator: true })),
   * get what the room sends everyone, send nothing, don't count as playing or toward maximumPlayerCount,
   * and are free (off the player-hour meter). Leave it out, or 0, and nobody can watch.
   */
  maximumSpectatorCount?: number;
  /** Ticks a second, up to 60. Leave out for turn-based games so the room can sleep between moves. */
  ticksPerSec?: number;
  /**
   * The room's first player is its host: they may hide, show, open, close and name the room, and
   * kick players, from the game. When the host leaves, the next player takes over. The relay has this on.
   */
  hostControlsEnabled?: boolean;
  /**
   * Who checks for players who give no input. "server" (the default): after idleTimeoutSec, the
   * player's game asks "Still there?", and 30 seconds later they walk away. "client": each player's
   * game decides (joinRoom({ idleTimeoutSec, idleCheckEnabled })), as the relay does. "off": nobody.
   */
  idleCheck?: IdleCheck;
  /** Seconds without input before "Still there?", 30 to 86400. Defaults to 600 (10 minutes). */
  idleTimeoutSec?: number;
  /**
   * What happens when a player walks away (idle, or the game hidden for 2 minutes in a real-time
   * room). "hold" (the default) takes them out of the match (onLeave) and holds their seat for
   * seatHoldDurationSec, so they come straight back to it. "lobby" sends them to the room that made
   * this one (room.reserve), holding their seat if there isn't one or it won't take them. Give onAway
   * to handle it yourself instead.
   */
  awayMode?: AwayMode;
  /**
   * How long the room holds a seat for a player who walked away or lost their connection, in
   * seconds: up to 1800, 0 for none. Defaults to 300. Held seats count toward maximumPlayerCount.
   */
  seatHoldDurationSec?: number;
  /**
   * How long a player whose connection dropped stays in the match as away (reason "lost") before they
   * leave it, in seconds: 0 to 300, 0 to take them out at once. Defaults to 30. Your onAway and onBack
   * run, so you can freeze their character; held seats come after (seatHoldDurationSec).
   */
  reconnectTimeoutSec?: number;
  /**
   * How many of your game's rooms one player may sit in at once: 1 to 10, 1 by default, as on Steam. When
   * a player joins another room of the game, their seat in the oldest is closed ("Joined from somewhere
   * else") and the room's onLeave runs with reason "left". Raise it for a hangout hub beside matches.
   * Moving a player (room.moveTo, room.reserve) and watching (isSpectator) never close a seat.
   */
  maximumRoomCountPerPlayer?: number;
  /**
   * How many of your game's rooms share one copy of your game server on Zaisma: 1 to 4, 4 by default. A copy
   * has GAME_SERVER_LIMITS.maximumMemorySizeBytes for everything its rooms hold, so a game whose room needs
   * more than a quarter of that takes fewer rooms to a copy. Each copy loaded on a day counts on the hosting
   * meter. On your own server every room runs in the one process, and this changes nothing.
   */
  maximumRoomCountPerCopy?: number;
  /**
   * Send each player the state, then only what changes: a full copy when they join (and after their
   * connection was backed up), then the changes after each tick, or after each handler in a turn-based
   * game. Their game reads it as room.state, or room.smoothedState() to move evenly between updates.
   * Off by default. The state goes as JSON, so keep it plain; cut what each player sees with stateView.
   */
  stateSyncEnabled?: boolean;
  /**
   * Check chat between adults (room.chat) with Zaisma's filter too: contact details, moving apps or
   * meeting up are stopped, as they always are where an under-18 sends or reads. Off by default, when chat
   * between adults is only flagged (hasSwearing, hasSlur) and your game decides. Free.
   */
  adultChatFilterEnabled?: boolean;
  /**
   * How often a real-time room saves its state, in seconds: 1 to 60. Left out, it's every second, or as often as saving
   * it stays cheap, never less than every 5. A restarted room comes back with the last saved state (onRestored).
   * Turn-based rooms save after every change and ignore it.
   */
  stateSaveIntervalSec?: number;
  /**
   * The starting state. It must be plain JSON so a sleeping room can be saved and woken. setupData
   * is what room.reserve() passed when another room made this one, and null otherwise. Rooms need it;
   * a game server that only answers requests (onRequest) or runs on schedules can leave it out.
   */
  setup?(setupData: unknown): S;
  /**
   * Build what every room shares outside its state, once in each copy of the game server and before any room runs in
   * it: maps and navigation from data files, a WebAssembly engine. Keep it in the game server's own variables. When
   * Cloudflare moves a room to a fresh copy, this runs there while the room still plays in the old one. The two often
   * share a thread, so write it as a generator (*prepareCopy) that yields between pieces of about 10 ms: the match
   * goes on at each yield, where one long piece holds it up for all of it. It can't be async, and has a start's CPU:
   * stay under about 1 second in all. Requests and schedules don't wait for it, so onRequest must not rely on it. On
   * your own server it runs once, all of it before the first room. A piece that wraps a game server's own prepareCopy
   * finds server.canRunInPieces true where a generator's pieces are run.
   */
  prepareCopy?(server: Pick<Server, "readDataFile">): void;
  /**
   * A request from the player's game outside any room (Zaisma.server.request(request)), like a
   * leaderboard, a shop or a daily reward in a single-player game. Answer what the game gets back:
   * plain JSON, up to 1 MB, within 10 seconds. request is plain JSON from the player's browser, up
   * to 16 KB, so check it like any message; player is who sent it, from their player pass. There's no
   * room and no state: keep what lasts in server.database; server.secrets has the game's secrets. If it throws, the game gets
   * error.code "game_server_error" and you see the error with the game server's others.
   */
  onRequest?(player: Player, request: unknown, server: Server): unknown;
  /**
   * When the game server runs by itself, outside rooms and requests: daily resets, a weekly
   * leaderboard, a persistent world's turns. Up to 10, each a name and a cron in UTC (minute hour
   * day-of-month month day-of-week), so at most once a minute: [{ name: "daily-reset", cron: "0 0 * * *" }].
   */
  schedules?: Schedule[];
  /**
   * A schedule is due: run.name says which, run.scheduledAt the minute it was due (an ISO time, UTC).
   * There's no room, no player and no state: keep what lasts in server.database; server.secrets has the game's secrets. It has 30 seconds.
   * A run can rarely come twice or a little late (after a restart), so make it safe to repeat, like
   * a reset that checks run.scheduledAt against the last one it did. If it throws, you see the
   * error with the game server's others.
   */
  onSchedule?(run: ScheduledRun, server: Server): unknown;
  /**
   * An event from one of the developer's webhooks: a webhook whose destination is this game's game
   * server (create_webhook with destination_kind "game_server"), or, on your own server, one whose
   * endpoint_url is this server's /v1/webhooks. event is what any webhook is sent: event.kind, and
   * event.game, event.version and event.bug_report as the developer API answers them
   * (event.account_deletion for account_deleted: Zaisma erases the player's rows itself unless the game
   * turned that off). Turn it into a
   * Discord post or a GitHub issue with fetch() and the tokens in server.secrets. There's no room, no
   * player and no state. Finishing without an error counts as delivered; throwing (or taking over 10
   * seconds) tries it again later, up to 6 times, so make it safe to repeat: event.id is the same on
   * every try. Each event counts as one of the game's requests.
   */
  onWebhook?(event: WebhookEvent, server: Server): unknown;
  /**
   * joinData is what the player's game passed to joinRoom({ joinData }), like the character they
   * picked, or null. It comes from the player's browser, so check it like any message. For a player
   * another room sent (room.moveTo), joinData is what that room's game server passed, and
   * joinInfo.fromRoomCode is its code.
   */
  onJoin?(state: S, player: Player, room: Room, joinData: unknown, joinInfo: JoinInfo): HandlerResult<S>;
  /**
   * Say who may come in, before they join: answer true to let them in, false to turn them
   * away, or { refusalMessage } to turn them away with a message they see (up to 200 characters), like
   * a wrong room password in joinData or a full team. Answering nothing, or anything else, is a mistake
   * and turns them away too, logged as a game server error (bad_handler_answer). Players coming back after a dropped connection don't ask
   * again. Only decide here; change the state in onJoin. If it throws, the player is turned away.
   * Players another room sends are asked when it sends them, with its joinData and
   * joinInfo.fromRoomCode, and not again when they arrive.
   */
  canJoin?(state: S, player: Player, room: Room, joinData: unknown, joinInfo: JoinInfo): JoinAnswer | Promise<JoinAnswer>;
  /**
   * A player sent a chat message (room.chat in their game), before Zaisma's filter checks it: answer true
   * to send it, false to stop it (the sender's room.chat fails with chat_stopped, reason stopped_by_game),
   * or { toPlayerIds } to send it to only some of chatInfo.toPlayerIds, like a team chat or a player your
   * moderators muted. chatInfo.toPlayerIds are the players the sender's game sent it to; whatever you
   * answer, it reaches only those of them who may chat with the sender, never anyone else. Only decide
   * here, as in canJoin: room can be read, not changed. Without onChat every message goes on to the
   * filter. If it throws or answers anything else, the message is stopped and the mistake is logged.
   */
  onChat?(state: S, player: Player, room: Room, chatInfo: ChatInfo): ChatAnswer | Promise<ChatAnswer>;
  /** After room.moveTo: who the other room took, and who it turned away and why. */
  onMoved?(state: S, moveResult: MoveResult, room: Room): HandlerResult<S>;
  /**
   * leaveInfo.reason says why they left; a player who lost their connection or walked away gets their
   * seat held. A dropped connection ("lost") first comes to onAway, and only here if they aren't back
   * within reconnectTimeoutSec.
   */
  onLeave?(state: S, player: Player, room: Room, leaveInfo: LeaveInfo): HandlerResult<S>;
  /** A spectator came to watch: send them what they need to follow the match, like the whole state once. */
  onSpectatorJoin?(state: S, spectator: Player, room: Room): HandlerResult<S>;
  /** A spectator stopped watching (left, lost their connection or was kicked). No seat is held. */
  onSpectatorLeave?(state: S, spectator: Player, room: Room): HandlerResult<S>;
  /**
   * A player walked away (idle, hidden) or their connection dropped (lost). For idle and hidden, with
   * onAway they stay in the room and your game decides what happens: kick them, move them
   * (room.moveTo) or keep them. For lost, every game hears it, and the room decides when time's up:
   * they stay for reconnectTimeoutSec, then leave (onLeave, reason "lost"); freeze their character
   * meanwhile. They don't count as playing while away, and a room where everyone is away stops
   * ticking. onBack runs when they return: send them what they missed.
   */
  onAway?(state: S, player: Player, room: Room, awayInfo: AwayInfo): HandlerResult<S>;
  onBack?(state: S, player: Player, room: Room): HandlerResult<S>;
  onMessage?(state: S, player: Player, room: Room, message: unknown): HandlerResult<S>;
  /**
   * A player bought or was granted an item: add it to their state, like a revive or 500 coins. It comes
   * exactly once, within a second when the player is in a room (their game tells it, after Zaisma.items.buy),
   * or the next time they join. Only with purchase_delivery "game_server" (set_purchase_settings). If it
   * throws, it isn't handled: it comes again on the player's next join, and you see the error with the
   * game server's others. Without onPurchase, a room never takes a purchase. On your own server, the Node
   * runner needs ZAISMA_KEY for it.
   */
  onPurchase?(state: S, player: Player, room: Room, purchase: Purchase): HandlerResult<S>;
  /**
   * A purchase onPurchase got was refunded or charged back (purchase.purchaseStatus says which): take back
   * what your refund policy says, like a revive not used yet. Permanent items leave player.ownedItemNames by
   * themselves. Comes once, on the player's next join (and to webhooks at once, as purchase_refunded).
   */
  onRefund?(state: S, player: Player, room: Room, purchase: Purchase): HandlerResult<S>;
  /**
   * Bytes a player's game sent (room.sendBytes), like a compact input, under the same limits as
   * messages: up to 16 KB each, 30 a second. Read them with a DataView; they're a copy, yours to keep.
   */
  onBytes?(state: S, player: Player, room: Room, bytes: Uint8Array): HandlerResult<S>;
  /** tickDurationSec: seconds since the last tick, about 1 / ticksPerSec (more when a tick was skipped). */
  onTick?(state: S, tickDurationSec: number, room: Room): HandlerResult<S>;
  /**
   * Zaisma will end this match at room.endsAt, because the game's hosting paused for the month: save
   * what should outlive it and tell your players. Runs once; each player's game also gets
   * the "ending" event. Never runs on your own server.
   */
  onEnding?(state: S, room: Room): HandlerResult<S>;
  /**
   * Zaisma called off the end onEnding announced, because the game's hosting started again (credit came in, its
   * budget was raised or the month reset): room.endsAt is null again, the match goes on and takes new players.
   * Runs once; each player's game also gets the "endingCancelled" event. Never runs on your own server.
   */
  onEndingCancelled?(state: S, room: Room): HandlerResult<S>;
  /**
   * The room restarted (Zaisma restarts its rooms on every update, and your own server may restart) and
   * came back with the state it last saved: restoreInfo.savedAt says when, restoreInfo.lostDurationSec
   * how many seconds of play since then are lost, and restoreInfo.restartReason why, so you can resync
   * clocks, load less or tell your players. Runs once, instead of setup. After a restart for memory or CPU
   * (restartReason "out_of_memory" or "out_of_cpu") the room itself never stopped: it runs on the current state, with
   * everything outside the state (module variables, caches, loaded maps) gone. The players who were in the match come back as away (reason "lost"): onAway
   * runs for each after this, and onBack as each reconnects, or onLeave if they aren't back within
   * reconnectTimeoutSec.
   */
  onRestored?(state: S, restoreInfo: RestoreInfo, room: Room): HandlerResult<S>;
  /**
   * With stateSyncEnabled: what this player sees of the state, like only what's near them in a big
   * world, or without the other team's hidden cards. Leave it out and everyone sees all of it. Answer
   * plain JSON, a new object or parts of the state; don't change the state here. Keep it cheap: it runs
   * for every player on every tick. viewer is the player it's for.
   */
  stateView?(state: S, viewer: Player, room: Room): unknown;
  /**
   * The developer published a version with match_update_mode "now" or "at_once", and this match moves to it. With
   * this handler the room waits for you: call room.applyVersionUpdate() at a good moment, like the end of
   * a round, or it switches at versionUpdate.appliesAt, 5 minutes on. Without it, it switches 10 seconds
   * after the notice. Published "at_once", it hears it and the match switches right after, whatever it
   * would wait for. Each player's game hears it too (the room's "versionUpdate" event), to show a
   * countdown or save. Never runs on your own server.
   */
  onVersionUpdate?(state: S, versionUpdate: VersionUpdate, room: Room): HandlerResult<S>;
  /**
   * The developer published a version with match_update_mode "next_match" (the default), and this match is still
   * on the version before it. Rooms that end move with their next match; a room that never ends (a kept world, a
   * lobby, an endless server) can move here: call room.applyVersionUpdate() at a good moment, like the end of a
   * round or when nobody's in a fight, and it switches as an update "now" does. Without a call, nothing changes.
   * Zaisma notices within about a minute of the publish. Never runs on your own server.
   */
  onVersionAvailable?(state: S, versionAvailable: VersionAvailable, room: Room): HandlerResult<S>;
  /**
   * A message for this room from another room of the game (room.sendToRoom, room.sendToEveryRoom), the game server
   * outside rooms (server.sendToRoom in onRequest, onSchedule, onWebhook) or the developer (the API and MCP), like a
   * live event starting or a moderator freezing a player. Your game decides what players see. Without this handler,
   * each player's game hears it as the room's "roomMessage" event. Runs in a kept room with nobody in it too, when a
   * message was sent to it by its code.
   */
  onRoomMessage?(state: S, roomMessage: RoomMessage, room: Room): HandlerResult<S>;
  /**
   * Work a handler started with room.startTask: task.name says which, with the task.playerId and task.taskData it was given.
   * It runs beside the room, so awaiting server.database or fetch() here holds nobody up. There's no room and no state: answer
   * what the room needs, as plain JSON up to 256 KB, within 30 seconds, and onTaskDone puts it in the state. A task still running when
   * the room restarts runs again, with the same task.id, so make it safe to repeat.
   */
  onTask?(task: Task, server: Server): unknown;
  /**
   * A task finished: finishedTask is the task with what onTask answered, or with finishedTask.error saying why it failed
   * (answer is null then), so the game can go on without it. The player it was for may have left meanwhile. Not run once the
   * room has ended, though the tasks started by then still finish.
   */
  onTaskDone?(state: S, finishedTask: FinishedTask, room: Room): HandlerResult<S>;
}

/**
 * What onVersionUpdate hears, as players' games do: the version the match moves to, when it switches at
 * the latest (an ISO time), and whether the game's files changed, so players' games reload.
 */
export interface VersionUpdate {
  versionId: string;
  appliesAt: string;
  isReloading: boolean;
}

/** What onVersionAvailable hears: the version now live, and whether its game files changed, so players' games would reload. */
export interface VersionAvailable {
  versionId: string;
  isReloading: boolean;
}

/** Who sent a room message: another room's game server, the game server outside rooms (requests, schedules, webhooks), or the developer (the API and MCP, scheduled sends included). */
export type RoomMessageSenderKind = "room" | "server" | "developer";

/** Every RoomMessageSenderKind, in the order the docs give them. */
export const ROOM_MESSAGE_SENDER_KINDS = ["room", "server", "developer"] as const satisfies readonly RoomMessageSenderKind[];

/**
 * What onRoomMessage hears, and each player's game as the room's "roomMessage" event without it: the message as
 * sent, who sent it, the code of the room that sent it (null unless senderKind is "room") and when (an ISO time).
 */
export interface RoomMessage {
  message: unknown;
  senderKind: RoomMessageSenderKind;
  fromRoomCode: string | null;
  sentAt: string;
}

/** How rooms reach each other: what a room message may hold, and how many go where. */
export const ROOM_MESSAGE_LIMITS = {
  /** A room message, as JSON, the same as a player's game message. */
  maximumRoomMessageSizeBytes: 16 * 1024,
  /** Room messages one room's game server sends a second (room.sendToRoom, room.sendToEveryRoom). */
  maximumRoomSendsPerSec: 20,
  /** Room messages one room takes a second; past it the sender hears it's busy (room_busy). */
  maximumReceivedRoomMessagesPerSec: 100,
  /** Sends to every room a minute, for the whole game, from its game server, the API and the MCP together. */
  maximumEveryRoomSendsPerMin: 10,
  /** Scheduled sends to every room waiting at once, a game. */
  maximumScheduledRoomMessageCount: 100,
  /** How far ahead a send to every room can be scheduled. */
  maximumScheduleAheadDurationDays: 90,
  /** Rooms one listRooms answers, newest first. */
  maximumListedRoomCount: 500,
} as const;

/**
 * How a room or the game server reaches the game's other live rooms, its calls already checked: Zaisma's rooms
 * through the rooms Worker, the Node runner among its own rooms. Without it, the calls throw room_call_unavailable.
 */
export interface RoomReach {
  sendToRoom(toRoomCode: string, message: unknown): Promise<{ isDelivered: boolean }>;
  sendToEveryRoom(message: unknown, labels: Record<string, string> | null): Promise<{ roomCount: number }>;
  listRooms(labels: Record<string, string> | null): Promise<{ rooms: LiveRoom[] }>;
}

/** What the game server reaches outside rooms besides RoomReach (server.getRoom, kickFromRoom, endRoom), its calls already checked. */
export type { KeptRoomRestore, KeptRoomRestoreAnswer, KeptRoomRestoreList } from "./room-calls.ts";
import type { KeptRoomRestoreAnswer, KeptRoomRestoreList } from "./room-calls.ts";

export interface ServerRoomReach extends RoomReach {
  getRoom(roomCode: string): Promise<{ room: LiveRoom; players: RoomPlayer[] } | null>;
  kickFromRoom(roomCode: string, playerId: string, message: string, isKeptOut: boolean): Promise<{ isDone: boolean }>;
  endRoom(roomCode: string, message: string | undefined): Promise<{ isDone: boolean }>;
  restoreKeptRoom(roomCode: string, restoreToAtMs: number): Promise<KeptRoomRestoreAnswer>;
  undoKeptRoomRestore(roomCode: string, keptRoomRestoreId: string): Promise<KeptRoomRestoreAnswer>;
  listKeptRoomRestores(roomCode: string): Promise<KeptRoomRestoreList | null>;
}



/**
 * What onRestored hears: when the state it came back with was saved (an ISO time), how many seconds of
 * play since then are lost, and the version of the game that saved it (null on your own server), which
 * differs from the one running after an update, so the game can bring an older state up to date.
 */
export interface RestoreInfo {
  savedAt: string;
  lostDurationSec: number;
  savedVersionId: string | null;
  /** Why the game server started again: see RestartReason. */
  restartReason: RestartReason;
  /** The developer's restore that put this kept room's world back at an earlier moment, or null for any other restart. Tell your players your own way. */
  keptRoomRestore: KeptRoomRestoreInfo | null;
}

/**
 * What a kept room's onRestored hears when its world went back to an earlier moment (server.restoreKeptRoom, the API): the
 * restore's ID, the moment, when it happened and the restore it undid, if any, with ISO times. erasedPlayerIds are players
 * erased since the moment: the world's state came back with them in it, so drop them from it here.
 */
export interface KeptRoomRestoreInfo {
  /** The restore's ID, for server.undoKeptRoomRestore; null for a deleted world brought back from its last copy, which has no undo. */
  id: string | null;
  restoreToAt: string;
  restoredAt: string;
  undoesKeptRoomRestoreId: string | null;
  erasedPlayerIds: string[];
}



/**
 * Why a room's game server started again, as onRestored hears it: "out_of_memory", it went over its memory
 * (GAME_SERVER_LIMITS.maximumMemorySizeBytes) and a fresh copy carries on from the state; "out_of_cpu", a call ran
 * on until Cloudflare stopped it (about 2 seconds of CPU) and a fresh copy carries on from the state; "version_switch", the room
 * moved to a newer version of the game (match_update_mode "now"); "kept_room_restore", the developer put a kept
 * room's world back at an earlier moment (keptRoomRestore says which); "rooms_restarted", Zaisma restarted its rooms
 * (an update of its own), or your own server restarted.
 */
export type RestartReason = "out_of_memory" | "out_of_cpu" | "version_switch" | "kept_room_restore" | "rooms_restarted";

/** Saving takes this share of a server's time at most, unless the game server says how often. */
const STATE_SAVE_TIME_PCT = 3;

/**
 * How long until a real-time room saves its state again, after a save that took saveDurationMs or wrote rowCount rows: as often as the
 * game server asks, or every second while that's cheap. Whatever stops a room without warning, its match goes back this far at most.
 */
export function stateSaveIntervalMsOf(stateSaveIntervalSec: number | undefined, { saveDurationMs = 0, rowCount = 1 } = {}): number {
  if (stateSaveIntervalSec !== undefined) return stateSaveIntervalSec * 1000;
  const cheapIntervalMs = Math.max(ROOM_LIMITS.minimumStateSaveIntervalSec * 1000 * rowCount, (saveDurationMs * 100) / STATE_SAVE_TIME_PCT);
  return Math.min(cheapIntervalMs, ROOM_LIMITS.defaultStateSaveIntervalSec * 1000);
}

/**
 * A restored room's restoreInfo, from when its state was saved and the version that saved it. A state
 * saved as the room emptied (isSavedEmpty) lost nothing, however long ago: a kept world waking after a week
 * reads savedAt for the time that passed.
 */
export function restoreInfoOf(
  savedAtMs: number,
  nowMs = Date.now(),
  savedVersionId: string | null = null,
  isSavedEmpty = false,
  toldRestore: { id: string | null; restoreToAtMs: number; restoredAtMs: number; undoesKeptRoomRestoreId: string | null; erasedPlayerIds: string[] } | null = null,
  restartReason: Exclude<RestartReason, "kept_room_restore"> = "rooms_restarted",
): RestoreInfo {
  return {
    savedAt: new Date(savedAtMs).toISOString(),
    lostDurationSec: isSavedEmpty ? 0 : Math.max(0, Math.round((nowMs - savedAtMs) / 1000)),
    savedVersionId,
    restartReason: toldRestore ? "kept_room_restore" : restartReason,
    keptRoomRestore: toldRestore && {
      id: toldRestore.id,
      restoreToAt: new Date(toldRestore.restoreToAtMs).toISOString(),
      restoredAt: new Date(toldRestore.restoredAtMs).toISOString(),
      undoesKeptRoomRestoreId: toldRestore.undoesKeptRoomRestoreId,
      erasedPlayerIds: toldRestore.erasedPlayerIds,
    },
  };
}

/**
 * What canJoin answers: true lets the player in; false turns them away; { refusalMessage } turns them
 * away with that message. Answering nothing turns them away too, and is logged as a mistake.
 */
export type JoinAnswer = boolean | { refusalMessage: string };

/** A chat message as onChat sees it: what the player typed, and the players their game sent it to. */
export interface ChatInfo {
  text: string;
  toPlayerIds: string[];
}

/**
 * What onChat answers: true sends the message on to Zaisma's filter; false stops it; { toPlayerIds }
 * sends it to only those of chatInfo.toPlayerIds (it can narrow who reads it, never widen it).
 */
export type ChatAnswer = boolean | { toPlayerIds: string[] };

/** What the sender hears when the game server's onChat stopped their message. */
export const STOPPED_BY_GAME_MESSAGE = "Your message wasn't sent.";

/** onChat's answer as the room acts on it: send (to toPlayerIds, or all it was sent to when null), or stop. Anything else is a mistake, and stops it. */
export function readChatAnswer(answer: unknown): { isAllowed: true; toPlayerIds: string[] | null } | { isAllowed: false } | { mistake: GameServerError } {
  if (answer === true) return { isAllowed: true, toPlayerIds: null };
  if (answer === false) return { isAllowed: false };
  const toPlayerIds = typeof answer === "object" && answer !== null && !Array.isArray(answer) ? (answer as { toPlayerIds?: unknown }).toPlayerIds : undefined;
  if (Array.isArray(toPlayerIds) && toPlayerIds.every((id) => typeof id === "string") && Object.keys(answer as object).length === 1) return { isAllowed: true, toPlayerIds };
  const given = answer === undefined || answer === null ? "nothing" : typeof answer === "string" ? `the text ${JSON.stringify(answer.slice(0, 60))}` : typeof answer === "object" ? describeObject(answer) : String(answer);
  return { mistake: new GameServerError("bad_handler_answer", "onChat", `onChat answered ${given}, so the message was stopped.`, 'Answer true to send it, false to stop it, or { toPlayerIds: ["player_..."] } to send it to only those players.') };
}

function describeObject(given: object): string {
  try {
    return (JSON.stringify(given) ?? "an object").slice(0, 80);
  } catch {
    return "an object";
  }
}

/**
 * canJoin's answer as the room acts on it: let in, or turn away with a refusalMessage (null for the
 * usual one). Answering nothing or anything else is a mistake (bad_handler_answer), described for the game server's errors.
 */
export function readJoinAnswer(answer: unknown): { isAllowed: true } | { isAllowed: false; refusalMessage: string | null } | { mistake: GameServerError } {
  if (answer === true) return { isAllowed: true };
  if (answer === false) return { isAllowed: false, refusalMessage: null };
  const refusalMessage = typeof answer === "object" && answer !== null && !Array.isArray(answer) ? (answer as { refusalMessage?: unknown }).refusalMessage : undefined;
  if (typeof refusalMessage === "string" && Object.keys(answer as object).length === 1) return { isAllowed: false, refusalMessage };
  if (answer === undefined || answer === null) {
    return { mistake: new GameServerError("bad_handler_answer", "canJoin", "canJoin answered nothing, so the player was turned away.", "Answer true to let them in, or { refusalMessage } to say why not.") };
  }
  const given = typeof answer === "string" ? `the text ${JSON.stringify(answer.slice(0, 60))}` : typeof answer === "object" ? describeObject(answer) : String(answer);
  return { mistake: new GameServerError("bad_handler_answer", "canJoin", `canJoin answered ${given}, so the player was turned away.`, 'Answer true to let them in, false to turn them away, or { refusalMessage: "Wrong room password." } to turn them away with a message.') };
}

/** Everything a game server object may have, in the order the docs give them. Anything else is refused. */
export const GAME_SERVER_OPTIONS = [
  "maximumPlayerCount",
  "maximumSpectatorCount",
  "ticksPerSec",
  "hostControlsEnabled",
  "idleCheck",
  "idleTimeoutSec",
  "awayMode",
  "seatHoldDurationSec",
  "stateSyncEnabled",
  "adultChatFilterEnabled",
  "reconnectTimeoutSec",
  "maximumRoomCountPerPlayer",
  "maximumRoomCountPerCopy",
  "stateSaveIntervalSec",
  "setup",
  "prepareCopy",
  "onJoin",
  "canJoin",
  "onChat",
  "onMoved",
  "onLeave",
  "onSpectatorJoin",
  "onSpectatorLeave",
  "onAway",
  "onBack",
  "onMessage",
  "onBytes",
  "onPurchase",
  "onRefund",
  "onTick",
  "onEnding",
  "onEndingCancelled",
  "onRestored",
  "stateView",
  "onVersionUpdate",
  "onVersionAvailable",
  "onRoomMessage",
  "onTask",
  "onTaskDone",
  "onRequest",
  "schedules",
  "onSchedule",
  "onWebhook",
] as const satisfies readonly (keyof GameServer)[];

/**
 * What a game server on Zaisma's rooms can be and use. Each is Cloudflare's own limit or what keeps a room responsive,
 * never a judgement of the game: a call's CPU is the work between two ticks, a start's is the one-time work before a match.
 */
export const GAME_SERVER_LIMITS = {
  /**
   * Every file of the game server together, code and data files. The data files stream from storage straight into the
   * game server's own memory (maximumMemorySizeBytes), so this leaves half of it for the runtime and the rooms' state.
   */
  maximumSizeBytes: 64 * 1024 * 1024,
  /**
   * The code alone (.js, .json and .wasm): a room holds it in its memory (128 MB, shared with other rooms) while it hands
   * it to the sandbox, so this is what a room carries safely.
   */
  maximumCodeSizeBytes: 32 * 1024 * 1024,
  /** Files in the zaisma-server/ folder: each is read once whenever a copy of the game server loads. */
  maximumFileCount: 500,
  /**
   * CPU for one call: a join, a request, a schedule's run. A call that carries a real-time room's ticks (up to 30, each with
   * the messages since the last one) has this much for each tick it carries, as one budget: 30 ticks share 1,500 ms, so one
   * slow tick among fast ones is within it. It's never a limit on a single tick.
   */
  maximumCallCpuDurationMs: 50,
  /** CPU for one start: loading the game server, setup, onRestored, and the first join and a real-time room's first tick after any of them, or after its state is put back in a fresh copy of the game server, onRestored or not. */
  maximumStartCpuDurationMs: 5000,
  /** CPU for the game server's top-level code (outside its handlers) as it loads: Cloudflare's own limit. Heavy work goes in the first tick. */
  maximumLoadCpuDurationMs: 1000,
  /** Memory of one copy of the game server, which every room of the version running in the same place shares: Cloudflare's own limit. */
  maximumMemorySizeBytes: 128 * 1024 * 1024,
} as const;

export const ROOM_LIMITS = {
  /** Players in one room: what one room carries at 60 ticks a second in the local test (test/load/room-load.test.ts); in the first runs on Cloudflare, a room held 60 up to about 50 players and made about 40 past 70. */
  maximumPlayerCount: 100,
  defaultMaximumPlayerCount: 8,
  /** Spectators in one room: each send costs the room time, so its audience is bounded like its players. Bigger audiences are a stream. */
  maximumSpectatorCount: 100,
  maximumTicksPerSec: 60,
  /** A room's name, its labels, and each label's name and value. */
  maximumNameCharacterCount: 40,
  maximumLabelCount: 4,
  maximumLabelNameCharacterCount: 16,
  maximumLabelValueCharacterCount: 24,
  /** Join data a player brings to a room, and setup data a reserved room starts with, as JSON. */
  maximumJoinDataSizeBytes: 4 * 1024,
  maximumSetupDataSizeBytes: 4 * 1024,
  /** Rooms one room may reserve or move players to a minute: enough for a full lobby, not for a bug that does it every tick. */
  maximumReservesPerMin: 20,
  /** A kick's message, and a refusal's (canJoin's refusalMessage). */
  maximumKickMessageCharacterCount: 200,
  maximumRefusalMessageCharacterCount: 200,
  /** Largest game message (or bytes) a client may send. */
  maximumGameMessageSizeBytes: 16 * 1024,
  /**
   * Sustained game messages (and bytes) per second per player, with a short burst allowance. A game at
   * 60 ticks sends two inputs in one message: incoming messages are what a room is billed for.
   */
  maximumGameMessagesPerSec: 30,
  maximumGameMessageBurstCount: 60,
  /** Game messages one combined frame ({ type: "messages" }) carries at most: the frame takes one of the 30 a second. */
  maximumCombinedMessageCount: 8,
  /** The messages inside combined frames, per second per player, with a burst: what bounds a player's onMessage calls. */
  maximumCombinedGameMessagesPerSec: 120,
  maximumCombinedGameMessageBurstCount: 240,
  /** The idle check's default and range (idleTimeoutSec, joinRoom({ idleTimeoutSec })). */
  defaultIdleTimeoutSec: 600,
  minimumIdleTimeoutSec: 30,
  maximumIdleTimeoutSec: 24 * 3600,
  /** How long a game hidden in a real-time room counts before its player is away. */
  hiddenTimeoutSec: 120,
  /** How long a seat is held by default, and at most (seatHoldDurationSec). */
  defaultSeatHoldDurationSec: 300,
  maximumSeatHoldDurationSec: 1800,
  /** How long a player whose connection dropped stays in the match by default, and at most (reconnectTimeoutSec). */
  defaultReconnectTimeoutSec: 30,
  maximumReconnectTimeoutSec: 300,
  /** Rooms of one game a player sits in at once by default, and at most (maximumRoomCountPerPlayer); a newer seat past it closes the oldest. */
  defaultMaximumRoomCountPerPlayer: 1,
  maximumRoomCountPerPlayer: 10,
  /** Rooms that share one copy of the game server on Zaisma by default, and at most (maximumRoomCountPerCopy). */
  defaultMaximumRoomCountPerCopy: 4,
  maximumRoomCountPerCopy: 4,
  /** How long a real-time room goes without saving its state at most by default (it saves as often as the least of the range while that's cheap, stateSaveIntervalMsOf), and the range (stateSaveIntervalSec). */
  defaultStateSaveIntervalSec: 5,
  minimumStateSaveIntervalSec: 1,
  maximumStateSaveIntervalSec: 60,
  /** A match moving to a version published "now": its notice without onVersionUpdate, and the longest onVersionUpdate can hold it. */
  defaultVersionUpdateDelaySec: 10,
  maximumVersionUpdateDelaySec: 300,
  /** A real-time room's state bigger than this as JSON isn't saved, and a restart starts it fresh. */
  maximumSavedStateSizeBytes: 32 * 1024 * 1024,
  /** A player's view of the state as JSON (stateSyncEnabled): bigger views aren't sent, and the game's errors say so once. */
  maximumStateViewSizeBytes: 1024 * 1024,
  /** A latest-only message's latestKey. */
  maximumLatestKeyCharacterCount: 40,
  /** Latest-only messages waiting for a backed-up player, one per latestKey; past it, the oldest is dropped. */
  maximumLatestOnlySlotCount: 64,
} as const;

/**
 * How rooms watch connections: when they probe, and when a player counts as backed up or dropped. Tuning,
 * not contract: unlike ROOM_LIMITS, these may change in any version.
 */
export const ROOM_TUNING = {
  /** How often a ticking room probes each player, for their ping and the room's clock. */
  probeIntervalSec: 2,
  /** A probe left unanswered this long drops the player: their connection stopped or fell too far behind. */
  probeAnswerTimeoutSec: 8,
  /**
   * In a room that doesn't tick, how many more times a player who just joined is probed, a probe interval apart, while their
   * ping still moves: their first measurements are taken while their game starts, and these settle the number their game reads.
   */
  settlingPingProbeCount: 3,
  /** A player is also probed each time this much has gone out to them since their last probe. */
  probeSentSizeBytes: 256 * 1024,
  /** Bytes sent to a player since the last probe they answered; past it, they're dropped. */
  maximumUnansweredSentSizeBytes: 2 * 1024 * 1024,
  /** Unanswered probes the room remembers per player; the oldest is forgotten past it. */
  maximumUnansweredProbeCount: 16,
  /**
   * A player is backed up with this much sent and not yet through: on your own server, the socket's
   * bufferedAmount; in Zaisma rooms, sent since the last probe they answered, while a probe of theirs is
   * backedUpDelayMs later than their ping. State sync skips them, and latest-only messages wait for them in slots.
   */
  backedUpSizeBytes: 64 * 1024,
  backedUpDelayMs: 250,
  /**
   * A dropped connection is the room's own business this long: the game server and the other players hear of it
   * (onAway, reason "lost") only when the player isn't back by then.
   */
  dropGraceMs: 3000,
  /**
   * A ticking room sends a player a beat (BEAT_TEXT) once it has sent them nothing for this long, so their game
   * notices a connection that died in well under a second.
   */
  beatIntervalMs: 250,
  /**
   * The game's messages and bytes a room keeps for each player, to send again when their connection comes back: this
   * many, this big together, and none older than this while the connection is there.
   */
  maximumResumeFrameCount: 256,
  maximumResumeSizeBytes: 256 * 1024,
  maximumResumeFrameAgeMs: 30_000,
  /** A room that restarts on purpose keeps each player's sent frames from this long back: older ones reached a player who was still connected. */
  plannedRestartFrameAgeMs: 5000,
} as const;

/** What a ticking room sends a player it has sent nothing else for ROOM_TUNING.beatIntervalMs: the text, never JSON, like "pong". */
export const BEAT_TEXT = "beat";
/** What a ticking room sends when it stops beating because nobody is playing (everyone walked away); its next beat says it runs again. */
export const REST_TEXT = "rest";

/** The room protocol's version: hello and welcome say it, so either side can tell what the other speaks. */
export const PROTOCOL_VERSION_NUMBER = 1;

/** "Still there?" waits this long for an answer, and the room this much more before it decides for itself. */
const IDLE_ASK_MS = 30_000;
const IDLE_GRACE_MS = 60_000;

/**
 * What a GameServerError's code says: unknown_option and bad_option (a game server object that breaks
 * the rules), bad_room_call (a room call's arguments are wrong), room_call_limit (too many reserves a
 * minute, or room calls in one go), room_call_unavailable (that call can't run here or now),
 * bad_handler_answer (a handler answered something that isn't a state, or canJoin answered nothing)
 * and needs_newer_node (your own server runs on a Node older than 24.7).
 */
export type GameServerErrorCode = "unknown_option" | "bad_option" | "bad_room_call" | "room_call_limit" | "room_call_unavailable" | "bad_handler_answer" | "needs_newer_node";

const GAME_SERVER_ERROR_CODES: readonly string[] = ["unknown_option", "bad_option", "bad_room_call", "room_call_limit", "room_call_unavailable", "bad_handler_answer", "needs_newer_node"];

/**
 * A game server object that breaks the rules, with a code, the option at fault and what to do
 * (like the developer API's errors, docs/NAMING.md).
 */
export class GameServerError extends Error {
  readonly code: GameServerErrorCode;
  readonly field: string;
  readonly fix: string;
  constructor(code: GameServerErrorCode, field: string, message: string, fix: string) {
    super(`${message} ${fix} (${code})`);
    this.name = "GameServerError";
    this.code = code;
    this.field = field;
    this.fix = fix;
  }
  /** True for any error named GameServerError with a known code, so instanceof works for the copy a game's sandbox has too. */
  static [Symbol.hasInstance](candidate: unknown): boolean {
    return candidate instanceof Error && candidate.name === "GameServerError" && GAME_SERVER_ERROR_CODES.includes((candidate as { code?: GameServerErrorCode }).code as GameServerErrorCode);
  }
}

/** The checks every room call goes through, here and in a game's sandbox (room-calls.ts). */
const checks = roomCallChecks(GameServerError, { ...ROOM_LIMITS, ...ROOM_MESSAGE_LIMITS, ...VOICE_ROOM_LIMITS, ...TASK_LIMITS });

/** The error for an option a game server doesn't take, naming the ones it does. */
export function unknownOptionError(field: string): GameServerError {
  return new GameServerError("unknown_option", field, `${field} isn't a game server option.`, `A game server takes: ${GAME_SERVER_OPTIONS.join(", ")}.`);
}

/** The error for a room whose game server has no setup(): it only answers requests, runs on schedules or takes webhooks. */
export function noSetupError(): GameServerError {
  return new GameServerError("bad_option", "setup", "This game server has no setup(), so it can't run rooms; it only answers requests, runs on schedules or takes webhooks.", "Add setup: (setupData) => ({ ...your starting state }) to run rooms too.");
}

/** A game server's schedules, checked (readSchedules), or GameServerError for the field schedules. */
export function checkSchedules(schedules: unknown, hasOnSchedule: boolean): Schedule[] {
  const read = readSchedules(schedules, hasOnSchedule);
  if ("message" in read) throw new GameServerError("bad_option", "schedules", read.message, read.fix);
  return read.schedules;
}

/** Check a game server's options once, when it's defined: unknown options and values out of range throw. */
export function defineGameServer<S>(server: GameServer<S>): GameServer<S> {
  for (const field of Object.keys(server ?? {})) if (!(GAME_SERVER_OPTIONS as readonly string[]).includes(field)) throw unknownOptionError(field);
  const bad = (field: string, message: string, fix: string) => new GameServerError("bad_option", field, message, fix);
  if (typeof server?.setup !== "function" && typeof server?.onRequest !== "function" && typeof server?.onSchedule !== "function" && typeof server?.onWebhook !== "function") {
    throw bad(
      "setup",
      "A game server needs setup() to run rooms, onRequest() to answer requests, onSchedule() to run on schedules or onWebhook() to take webhooks, or more than one.",
      "Add setup: (setupData) => ({ ...your starting state }) for rooms, onRequest(player, request, server) for requests, schedules with onSchedule(run, server), or onWebhook(event, server) for webhooks.",
    );
  }
  for (const field of GAME_SERVER_OPTIONS) {
    if (field.startsWith("on") || field === "canJoin" || field === "setup" || field === "stateView") {
      if (server[field] !== undefined && typeof server[field] !== "function") throw bad(field, `${field} isn't a function.`, `Give ${field} as a function, or leave it out.`);
    }
  }
  checkSchedules(server.schedules, typeof server.onSchedule === "function");
  const { maximumPlayerCount, maximumSpectatorCount, ticksPerSec, hostControlsEnabled, idleCheck, idleTimeoutSec, awayMode, seatHoldDurationSec, reconnectTimeoutSec, maximumRoomCountPerPlayer, maximumRoomCountPerCopy, stateSaveIntervalSec } = server;
  if (maximumPlayerCount !== undefined && !(Number.isInteger(maximumPlayerCount) && maximumPlayerCount >= 1 && maximumPlayerCount <= ROOM_LIMITS.maximumPlayerCount)) {
    throw bad("maximumPlayerCount", `maximumPlayerCount is ${JSON.stringify(maximumPlayerCount)}.`, `Give a whole number from 1 to ${ROOM_LIMITS.maximumPlayerCount}, like 8.`);
  }
  if (maximumSpectatorCount !== undefined && !(Number.isInteger(maximumSpectatorCount) && maximumSpectatorCount >= 0 && maximumSpectatorCount <= ROOM_LIMITS.maximumSpectatorCount)) {
    throw bad("maximumSpectatorCount", `maximumSpectatorCount is ${JSON.stringify(maximumSpectatorCount)}.`, `Give a whole number from 0 to ${ROOM_LIMITS.maximumSpectatorCount}, like 20, or leave it out so nobody watches.`);
  }
  if (ticksPerSec !== undefined && !(typeof ticksPerSec === "number" && ticksPerSec > 0 && ticksPerSec <= ROOM_LIMITS.maximumTicksPerSec)) {
    throw bad("ticksPerSec", `ticksPerSec is ${JSON.stringify(ticksPerSec)}.`, `Give a number above 0 and up to ${ROOM_LIMITS.maximumTicksPerSec}, like 30, or leave it out for a turn-based game.`);
  }
  if (hostControlsEnabled !== undefined && typeof hostControlsEnabled !== "boolean") throw bad("hostControlsEnabled", "hostControlsEnabled isn't true or false.", "Give true or false.");
  if (server.stateSyncEnabled !== undefined && typeof server.stateSyncEnabled !== "boolean") throw bad("stateSyncEnabled", "stateSyncEnabled isn't true or false.", "Give true to send each player the state and then only what changes, or leave it out.");
  if (server.adultChatFilterEnabled !== undefined && typeof server.adultChatFilterEnabled !== "boolean") throw bad("adultChatFilterEnabled", "adultChatFilterEnabled isn't true or false.", "Give true to check chat between adults with Zaisma's filter too, or leave it out.");
  if (server.stateView !== undefined && !server.stateSyncEnabled) throw bad("stateView", "stateView only works with stateSyncEnabled.", "Add stateSyncEnabled: true, or leave stateView out.");
  if (idleCheck !== undefined && idleCheck !== "server" && idleCheck !== "client" && idleCheck !== "off") {
    throw bad("idleCheck", `idleCheck is ${JSON.stringify(idleCheck)}.`, 'Give "server" (the room checks, after idleTimeoutSec), "client" (each player\'s game decides) or "off".');
  }
  if (idleTimeoutSec !== undefined && !(typeof idleTimeoutSec === "number" && idleTimeoutSec >= ROOM_LIMITS.minimumIdleTimeoutSec && idleTimeoutSec <= ROOM_LIMITS.maximumIdleTimeoutSec)) {
    throw bad("idleTimeoutSec", `idleTimeoutSec is ${JSON.stringify(idleTimeoutSec)}.`, `Give seconds from ${ROOM_LIMITS.minimumIdleTimeoutSec} to ${ROOM_LIMITS.maximumIdleTimeoutSec}, like 600; to turn the idle check off, give idleCheck: "off".`);
  }
  if (awayMode !== undefined && awayMode !== "hold" && awayMode !== "lobby") throw bad("awayMode", `awayMode is ${JSON.stringify(awayMode)}.`, 'Give "hold" (hold their seat) or "lobby" (send them to the room that made this one).');
  if (seatHoldDurationSec !== undefined && !(typeof seatHoldDurationSec === "number" && seatHoldDurationSec >= 0 && seatHoldDurationSec <= ROOM_LIMITS.maximumSeatHoldDurationSec)) {
    throw bad("seatHoldDurationSec", `seatHoldDurationSec is ${JSON.stringify(seatHoldDurationSec)}.`, `Give seconds from 0 (no held seats) to ${ROOM_LIMITS.maximumSeatHoldDurationSec}, like 300.`);
  }
  if (reconnectTimeoutSec !== undefined && !(typeof reconnectTimeoutSec === "number" && reconnectTimeoutSec >= 0 && reconnectTimeoutSec <= ROOM_LIMITS.maximumReconnectTimeoutSec)) {
    throw bad("reconnectTimeoutSec", `reconnectTimeoutSec is ${JSON.stringify(reconnectTimeoutSec)}.`, `Give seconds from 0 (leave at once) to ${ROOM_LIMITS.maximumReconnectTimeoutSec}, like 30.`);
  }
  if (maximumRoomCountPerPlayer !== undefined && !(Number.isInteger(maximumRoomCountPerPlayer) && (maximumRoomCountPerPlayer as number) >= 1 && (maximumRoomCountPerPlayer as number) <= ROOM_LIMITS.maximumRoomCountPerPlayer)) {
    throw bad("maximumRoomCountPerPlayer", `maximumRoomCountPerPlayer is ${JSON.stringify(maximumRoomCountPerPlayer)}.`, `Give an integer from 1 to ${ROOM_LIMITS.maximumRoomCountPerPlayer}; leave it out for ${ROOM_LIMITS.defaultMaximumRoomCountPerPlayer}.`);
  }
  if (maximumRoomCountPerCopy !== undefined && !(Number.isInteger(maximumRoomCountPerCopy) && (maximumRoomCountPerCopy as number) >= 1 && (maximumRoomCountPerCopy as number) <= ROOM_LIMITS.maximumRoomCountPerCopy)) {
    throw bad("maximumRoomCountPerCopy", `maximumRoomCountPerCopy is ${JSON.stringify(maximumRoomCountPerCopy)}.`, `Give an integer from 1 to ${ROOM_LIMITS.maximumRoomCountPerCopy}; leave it out for ${ROOM_LIMITS.defaultMaximumRoomCountPerCopy}.`);
  }
  if (stateSaveIntervalSec !== undefined && !(typeof stateSaveIntervalSec === "number" && stateSaveIntervalSec >= ROOM_LIMITS.minimumStateSaveIntervalSec && stateSaveIntervalSec <= ROOM_LIMITS.maximumStateSaveIntervalSec)) {
    throw bad("stateSaveIntervalSec", `stateSaveIntervalSec is ${JSON.stringify(stateSaveIntervalSec)}.`, `Give a number of seconds from ${ROOM_LIMITS.minimumStateSaveIntervalSec} to ${ROOM_LIMITS.maximumStateSaveIntervalSec}, like ${ROOM_LIMITS.defaultStateSaveIntervalSec}, or leave it out: every ${ROOM_LIMITS.minimumStateSaveIntervalSec} to ${ROOM_LIMITS.defaultStateSaveIntervalSec} seconds then, as often as is cheap.`);
  }
  return server;
}

/** Whether a room shows in room lists, takes new players and is offered by Zaisma's Join, and its name and labels. */
export interface RoomSettings {
  isListed: boolean;
  isOpen: boolean;
  friendJoinsEnabled: boolean;
  name: string | null;
  labels: Record<string, string>;
}

/**
 * Messages from the room to a client. Every message says its type; a game's own messages carry
 * theirs in data (docs/NAMING.md).
 *
 * Clients send {type: "hello", protocolVersionNumber, pass, joinData?, room?: {isListed?, friendJoinsEnabled?, name?, labels?}, idleTimeoutSec?,
 * idleCheckEnabled?} first (ClientMessage; joinData is for canJoin and onJoin; the room's settings only count from
 * the player who makes it, and a room is listed only when its first player's hello says isListed: true;
 * the idle fields only where the game server's idleCheck is "client"), then {type: "message", data}, or, where
 * welcome says canCombineMessages, {type: "messages", data: [2 to 8 messages]}: what the game sent at once, each
 * reaching onMessage in order, the frame counting once toward the 30 a second and each message toward 120 a second.
 * With hostControlsEnabled, the host may also send {type: "room", room: {isListed?, isOpen?,
 * friendJoinsEnabled?, name?, labels?}} and {type: "kick", playerId, keepOut?}. hostPlayerId is null without host controls.
 *
 * Versions: welcome says the room's protocolVersionNumber (PROTOCOL_VERSION_NUMBER). A message with a type
 * the room doesn't know is counted and ignored, never refused, so a newer SDK still talks to an older room.
 * A game's messages reach players as {type: "message", data, fromPlayerId}: the player the game server
 * says it's from (SendOptions.fromPlayerId), or null.
 *
 * Blocks: a player's game sends {type: "block", playerId} for a
 * player in the room it blocked (a guest's, or one just made) and {type: "unblock", playerId} when it
 * takes one back; blocks between accounts the room finds itself. Each player gets {type: "blocks",
 * playerIds}, the players in the room they have a block with, either way, whenever that changes. A
 * hello from Zaisma.rooms.quickJoin may say avoidBlockedPlayers: true, and a Zaisma room then turns the
 * player away with blocked_player_here when someone they blocked is in it, so quickJoin tries another.
 * Every hello from quickJoin says isQuickJoin: true, so Zaisma knows the game joins players by itself.
 *
 * Players who walk away: clients send the text "ping" every 30 seconds or so (the
 * room answers "pong"; a connection with no ping or message for about a minute is dropped), and
 * {type: "here"} now and then while the player gives input but the game sends nothing. They send
 * {type: "idle"} when the player didn't answer "Still there?", {type: "hidden"} and {type: "shown"} as
 * the game is hidden and shown (where welcome's awayChecks.hiddenTimeoutSec says it counts), and
 * {type: "back", joinData?, idleTimeoutSec?, idleCheckEnabled?} when the player returns. A player out
 * of the match with their seat held gets {type: "away"}, and once the seat is no longer held, their
 * connection closes with SEAT_GONE_CLOSE_CODE.
 *
 * Purchases: after Zaisma.items.buy, a game whose purchases go to its game server sends {type:
 * "zaisma:purchase", purchaseId, receipt?} on each room it's in. It only says "look now": the room reads
 * Zaisma's record itself and hands the player's unhandled purchases to onPurchase, as it does on every
 * join. Each purchase ID counts once per player per room; on your own server, receipt is checked first.
 *
 * Ping and the room's clock: the room sends {type: "probe",
 * probeNumber, serverTimeMs, pingDurationMs} right after welcome and again once it's answered (so the
 * client hears its first ping), every welcome.probeIntervalSec while
 * the room ticks (null when it doesn't), and each time ROOM_TUNING.probeSentSizeBytes has gone out to
 * the player. The client answers at once with {type: "probe_answer", probeNumber}. Answers aren't game
 * messages: they don't count toward the 30 a second or the idle check. A probe left unanswered for
 * ROOM_TUNING.probeAnswerTimeoutSec, or ROOM_TUNING.maximumUnansweredSentSizeBytes sent since the last
 * answered one, closes the connection with NO_ANSWER_CLOSE_CODE.
 *
 * Coming back with nothing lost: a hello may say resume: {resumeNumber, receivedFrameCount}, null and 0 the first
 * time. The welcome then says resume: {resumeNumber, isResumed, receivedFrameCount} and beatIntervalMs. Both sides count
 * the game's frames on the stay the number names (each {type: "message"} or {type: "messages"} frame and each binary
 * frame, either way; nothing is added to a frame), and keep the last ones they sent. A hello that names the stay's
 * number and how many of the room's frames arrived is resumed: the room sends the reliable ones after that again, in
 * order, and its welcome's receivedFrameCount says how many of the player's it had, so the client sends the rest again.
 * Past what the room kept (ROOM_TUNING.maximumResumeFrameCount), or after the player left the match, isResumed is
 * false, a new stay starts, and what was sent meanwhile is gone, as before. A player back within
 * ROOM_TUNING.dropGraceMs was never away to the game server or the other players. While a ticking room runs, a player it
 * has sent nothing for beatIntervalMs gets the text BEAT_TEXT; REST_TEXT says the beats stop until the next one
 * (nobody is playing). {type: "back"} may carry resume too, for the stay a held seat's player starts.
 *
 * Bytes: after hello, a client may also send binary frames (room.sendBytes), each up to
 * ROOM_LIMITS.maximumGameMessageSizeBytes and counted with its messages, for the game server's onBytes.
 * Every binary frame the room sends starts with one byte, the length in UTF-8 bytes of the player ID
 * they came from (0 for the game server), then that ID, then the bytes (bytesFrame).
 *
 * State sync (stateSyncEnabled): {type: "state", serverTimeMs, full} with the player's whole view, the
 * first time and after their connection was backed up, then {type: "state", serverTimeMs, changes} with
 * what changed since (StateChange, state-sync.ts). serverTimeMs is the room's clock as it was sent.
 *
 * Spectators (maximumSpectatorCount): a hello with isSpectator: true watches. A spectator's welcome says
 * isSpectator: true, and they get the players, the state and every message sent to everyone, but they send
 * nothing: only probe answers, and anything else gets spectator_cannot_send. welcome and every "room"
 * message carry spectatorCount, and a "room" message goes out whenever it changes.
 *
 * Chat (room.chat): a client sends {type: "chat", chatNumber, text, toPlayerIds?}, which the room's host
 * handles before the game's messages (readChatMessage, then startChat, Zaisma's filter, and deliverChat
 * or stopChat). Each player it reaches gets {type: "chat", fromPlayerId, text, hasSwearing, hasSlur,
 * sentAt}; the sender gets {type: "chat_sent", chatNumber, sentAt}, {type: "chat_stopped", chatNumber,
 * reason, message}, or an error with its chatNumber (chat_not_allowed, chat_empty, chat_too_long,
 * chat_too_fast). chat_sent never says who read it. welcome says canChat: whether this player can chat at all.
 * Typing (room.setTyping): a client sends {type: "typing", isTyping, toPlayerIds?}, and each player their chat
 * could reach gets {type: "typing", fromPlayerId, isTyping}. No text rides on it, and a guest's is chat_not_allowed.
 *
 * The fast lane (WebTransport, own servers only: joinRoom({ transport: "webtransport" })): the client opens
 * a session at https://<server>/v1/rooms/<game>/<code>, the server checks its Origin as for the WebSocket,
 * and the client opens one bidirectional stream first. That stream carries every frame the WebSocket
 * carries, in order, each as [4-byte big-endian payload length][1-byte kind: 0 text, 1 bytes][payload]:
 * text is the same UTF-8 JSON (hello, probe, probe_answer, ...) or "ping"/"pong", bytes the same binary
 * frame (bytesFrame from the room, raw bytes from the client). A datagram is [1-byte kind][payload] with
 * the same payloads, and carries only "latest_only" sends, both ways, when it fits the session's
 * maxDatagramSize; a bigger one goes on the stream. A server takes datagrams only from a player it let in.
 * Close codes and reasons go in the session's close info (closeCode, reason), the same numbers as the
 * WebSocket's. Zaisma's own rooms don't take WebTransport: the SDK uses the WebSocket for them.
 */
export type ServerMessage =
  | {
      type: "welcome";
      me: ShownPlayer;
      isSpectator: boolean;
      players: ListedPlayer[];
      room: RoomSettings;
      spectatorCount: number;
      hostPlayerId: string | null;
      awayChecks: AwayChecks;
      endsAt: string | null;
      probeIntervalSec: number | null;
      protocolVersionNumber: number;
      canChat: boolean;
      /** Whether this player can talk in voice (room.voice): an account whose voice reaches someone. Absent from an older runner: as canChat. */
      canTalk?: boolean;
      /** The room takes { type: "messages", data: [...] }: the SDK combines what a game sends at once only where this says so. */
      canCombineMessages: boolean;
      /** For a hello that said resume: this stay's number, whether it carries on from the last connection, and how many of the player's frames the room has had on it. Else null. */
      resume?: WelcomeResume | null;
      /** How long a running room lets a player hear nothing before it sends a beat, or null: a room that doesn't tick, or a hello that didn't say resume. */
      beatIntervalMs?: number | null;
    }
  | { type: "probe"; probeNumber: number; serverTimeMs: number; pingDurationMs: number | null }
  | { type: "ending"; endsAt: string }
  | { type: "ending_cancelled" }
  // A version published "now": coming at appliesAt (an ISO time), then now, just before the room closes its connections (VERSION_UPDATE_CLOSE_CODE). isReloading: the game's files changed, so it reloads.
  | { type: "version_update"; step: "coming" | "now"; versionId: string; appliesAt: string; isReloading: boolean }
  // The match runs that version now, and this player's connection stayed open through the switch: nothing to reload or rejoin.
  | { type: "version_updated"; versionId: string }
  | { type: "players"; players: ListedPlayer[]; hostPlayerId: string | null }
  | { type: "away"; awayReason: Exclude<AwayReason, "lost">; seatHoldDurationSec: number }
  | { type: "kicked"; message: string; isKeptOut: boolean }
  | { type: "room"; room: RoomSettings; spectatorCount: number }
  | { type: "move"; roomCode: string }
  | { type: "message"; data: unknown; fromPlayerId: string | null }
  // A room message for a room whose game server has no onRoomMessage: the players' games hear it as the "roomMessage" event.
  | { type: "room_message"; roomMessage: RoomMessage }
  | { type: "state"; serverTimeMs: number; full: unknown }
  | { type: "state"; serverTimeMs: number; changes: StateChange[] }
  | { type: "blocks"; playerIds: string[] }
  // Zaisma has news of a friend request for this player (one waiting, or theirs accepted): their game page looks (never who).
  | { type: "friend_request" }
  | { type: "chat"; fromPlayerId: string; text: string; hasSwearing: boolean; hasSlur: boolean; sentAt: string }
  | { type: "chat_sent"; chatNumber: number; sentAt: string }
  | { type: "chat_stopped"; chatNumber: number; reason: string; message: string }
  // A player started or stopped typing a chat message: sent only to the players their chat could reach, and never any text.
  | { type: "typing"; fromPlayerId: string; isTyping: boolean }
  // versionId: with other_version, the version the room runs, which the game reloads at. chatNumber: the chat message it refuses.
  | { type: "error"; code: RoomErrorCode; message: string; versionId?: string; chatNumber?: number }
  | { type: "ended"; message: string; endReason: EndReason };

/**
 * Messages from a client to the room. A room ignores a type it doesn't know (it counts it, like any
 * message), so a client may send newer ones.
 */
export type ClientMessage =
  | {
      type: "hello";
      protocolVersionNumber: number;
      pass: string;
      joinData?: unknown;
      room?: Partial<Pick<RoomSettings, "isListed" | "friendJoinsEnabled">> & RoomInfo;
      idleTimeoutSec?: number;
      idleCheckEnabled?: boolean;
      isSpectator?: boolean;
      isQuickJoin?: boolean;
      avoidBlockedPlayers?: boolean;
      canStayConnectedOnVersionSwitch?: boolean;
      resume?: ResumeAsk | null;
    }
  | { type: "message"; data: unknown }
  | { type: "chat"; chatNumber: number; text: string; toPlayerIds?: string[] }
  | { type: "typing"; isTyping: boolean; toPlayerIds?: string[] }
  | { type: "zaisma:purchase"; purchaseId: string; receipt?: string }
  | { type: "room"; room: Partial<RoomSettings> }
  | { type: "kick"; playerId: string; keepOut?: boolean }
  | { type: "block"; playerId: string }
  | { type: "unblock"; playerId: string }
  | { type: "friend_request"; playerId: string }
  | { type: "probe_answer"; probeNumber: number }
  | { type: "here" }
  | { type: "idle" }
  | { type: "hidden" }
  | { type: "shown" }
  | { type: "back"; joinData?: unknown; idleTimeoutSec?: number; idleCheckEnabled?: boolean; resume?: ResumeAsk | null };

/** What a hello says to carry on a stay: the stay's number from its welcome (null for none yet) and how many of the room's game frames arrived on it. */
export interface ResumeAsk {
  resumeNumber: number | null;
  receivedFrameCount: number;
}

/** What a welcome answers a hello that said resume. */
export interface WelcomeResume {
  resumeNumber: number;
  isResumed: boolean;
  receivedFrameCount: number;
}

/** A hello's resume as the room reads it, or null when the client didn't say one (an older SDK) or said it wrongly. */
export function readResumeAsk(sent: unknown): ResumeAsk | null {
  if (!sent || typeof sent !== "object") return null;
  const { resumeNumber, receivedFrameCount } = sent as Record<string, unknown>;
  if (!Number.isSafeInteger(receivedFrameCount) || (receivedFrameCount as number) < 0) return null;
  return { resumeNumber: Number.isSafeInteger(resumeNumber) ? (resumeNumber as number) : null, receivedFrameCount: receivedFrameCount as number };
}

/**
 * Why a match ended: the game ended it (room.end), its hosting paused, its game server stopped working,
 * the game became unavailable, its kept room was deleted, or no players were left for its spectators.
 */
export type EndReason = "game" | "hosting_paused" | "game_server_stopped" | "game_unavailable" | "kept_room_deleted" | "no_players";

export type RoomErrorCode =
  | "room_full"
  | "room_closed"
  | "ended"
  | "too_big"
  | "too_fast"
  | "bad_message"
  | "bad_pass"
  | "bad_player_token"
  | "no_hello"
  | "not_allowed"
  | "game_unavailable"
  | "busy"
  | "kept_out"
  | "refused"
  | "room_not_running"
  | "hosting_paused"
  | "rented_share_used"
  | "account_needed"
  | "game_not_open_to_player"
  | "blocked_player_here"
  | "other_version"
  | "spectators_full"
  | "spectator_cannot_send"
  | "already_playing"
  | "bad_origin"
  | "send_queue_full"
  | "chat_not_here"
  | "voice_not_here"
  | "chat_not_allowed"
  | "chat_empty"
  | "chat_too_long"
  | "chat_too_fast";

export const ERROR_TEXT: Record<RoomErrorCode, string> = {
  room_full: "This room is full.",
  room_closed: "This room isn't taking new players.",
  ended: "This match has ended.",
  too_big: "Message too big.",
  too_fast: "Too many messages. Slow down.",
  bad_message: "The room couldn't read or use that message.",
  bad_pass: "Your player pass isn't valid for this game.",
  bad_player_token: "This server doesn't know this player. Sign in again.",
  no_hello: "Send your player pass first.",
  not_allowed: "Only the game server or the room's host can do that.",
  game_unavailable: "This game isn't available right now.",
  busy: "Rooms are busy. Try again soon.",
  kept_out: "You were removed from this room.",
  refused: "The game didn't let you into this room.",
  room_not_running: "That room isn't running: it ended, or it was never opened.",
  hosting_paused: "This game's hosting is paused. It starts again when the month resets or its developer adds credit.",
  rented_share_used: "This network looks like a server. Turn off your VPN or sign in with an account that has played before.",
  account_needed: "Playing online needs a Zaisma account. Sign in on the game's page to play.",
  game_not_open_to_player: "This game isn't open to this account.",
  blocked_player_here: "Someone you blocked is in this room.",
  other_version: "This room runs another version of the game, so the game reloads at it first.",
  spectators_full: "Nobody else can watch this room right now.",
  spectator_cannot_send: "Spectators watch; they can't send to the room.",
  already_playing: "You're playing in this room, so you can't watch it too.",
  bad_origin: "Rooms take players from the game's own page.",
  // The SDK's own: sends waiting while it reconnects ran past its queue.
  send_queue_full: "Up to 60 sends wait while reconnecting; older ones were dropped.",
  chat_not_here: "This room's server doesn't take chat.",
  voice_not_here: "This room's server doesn't take voice.",
  chat_not_allowed: "You can't chat here.",
  chat_empty: "Type a message first.",
  chat_too_long: "That message is too long to send.",
  chat_too_fast: "Too many messages at once. Wait a moment.",
};

/** What players are told when Zaisma ends a match at room.endsAt. */
export const HOSTING_PAUSED_END_MESSAGE = "This game's hosting is paused, so this match has ended. New rooms open again when the month resets or its developer adds credit.";

/**
 * isListed, isOpen, the players who have been in the room, the players kept out of it and a reserved
 * room's setup data, saved with a sleeping room's state.
 */
export interface SavedRoom extends RoomSettings {
  knownPlayerIds: string[];
  setupData?: unknown;
  keptOut?: Record<string, string>;
  expected?: Record<string, Expected>;
  held?: Record<string, Held>;
  kept?: Record<string, AwayReason>;
  /** Seats held for other members of a Zaisma party on their way into this room. */
  partyHolds?: PartySeatHold[];
  /** Each remembered player's party tag, so a room that sleeps remembers who belongs to an active party hold. */
  parties?: Record<string, PlayerParty>;
  /** Players a reserved room was made for who haven't arrived yet: the room keeps remembering them. */
  reservedPlayerIds?: string[];
  /** Players whose connection dropped, with when their time to come back runs out (reconnectTimeoutSec). */
  reconnecting?: Record<string, Reconnecting>;
  lobbyRoomCode?: string;
  /** Blocks between the room's players from their accounts, as pairs of player IDs. */
  accountBlocks?: [string, string][];
  /** Blocks players' games said they made, each the blocker's player ID and then the blocked one's. */
  sessionBlocks?: [string, string][];
  /** Friendships between the room's players, as pairs of player IDs. */
  friendships?: [string, string][];
  /** Who each account player the room remembers may chat with, by player ID. */
  chatSettings?: Record<string, PlayerChatSettings>;
  /** The game server's voice rules (room.setVoiceGroup, setHeardSpeakers, setHeardSpeakerCount), by player ID. */
  voiceGroups?: Record<string, string>;
  heardSpeakers?: Record<string, string[]>;
  heardSpeakerCount?: number;
  /** When Zaisma will end the match (room.endsAt), once it's set. */
  endsAt?: string;
  /** Kept (room.setKept): it sleeps with its state when everyone leaves, instead of going a day later. */
  isKept?: boolean;
  /** Tasks (room.startTask) whose onTaskDone the saved state hasn't had, in the order they were started: they run again when the room comes back. */
  tasks?: Task[];
}

/** How long a room holds remaining seats for other members of a party after the first member arrives. */
export const PARTY_SEAT_HOLD_DURATION_MS = 45_000;
const PARTY_MAXIMUM_MEMBER_COUNT = 16;

/** Seats reserved inside one room for other members of a Zaisma party on their way in. */
export interface PartySeatHold {
  partyTagId: string;
  seatCount: number;
  /** Specific player IDs in the party when known (Zaisma rooms); null on a developer's own server. */
  expectedPlayerIds: string[] | null;
  untilMs: number;
}

/** A seat held for a player out of the match: who, why they're out, and until when. */
export interface Held {
  player: Player;
  reason: AwayReason;
  untilMs: number;
}

/**
 * A player whose connection dropped, still in the match: who, and when their time to come back runs out.
 * Saved with the room, so a room that sleeps and wakes, which finds its players by their connections, keeps them.
 */
export interface Reconnecting {
  player: Player;
  untilMs: number;
}

/** When a room counts its players as away, or null when it doesn't: no input (idle), and the game hidden. */
export interface AwayChecks {
  idleTimeoutSec: number | null;
  hiddenTimeoutSec: number | null;
}

/** A player another room is sending here: the join data it sent, where from, and until when their seat is held. */
export interface Expected {
  joinData: unknown;
  fromRoomCode: string;
  untilMs: number;
}

/** The idle check a player's game asked for, for idleCheck "client": its timeout, or none at all. */
export interface ClientIdle {
  idleTimeoutSec?: number;
  idleCheckEnabled?: boolean;
}

/** A zaisma:purchase message's purchaseId, at most: longer is no purchase's. */
const MAXIMUM_PURCHASE_ID_CHARACTER_COUNT = 80;
/** The purchase IDs one player's zaisma:purchase messages count in one room; past that they're ignored, and joins still bring purchases. */
const MAXIMUM_TOLD_PURCHASE_COUNT = 200;

/** How long a room holds a seat for a player another room is sending. */
const SEAT_MS = 60_000;

/** How long a finished task is kept in case the match goes back to a copy of its state from before it, and how much of them. */
const DONE_TASK_KEEP_MS = 30_000;
const MAXIMUM_DONE_TASK_SIZE_BYTES = 2 * 1024 * 1024;

/** How the room reaches players: a Durable Object's sockets, or a Node server's. */
export interface Transport {
  /**
   * A text. delivery says how the game sent it: "latest_only" may go as a datagram on the fast lane to
   * your own server (WebTransport); everything else, and every send on a WebSocket, goes in order.
   * An answer of true says it went as a datagram: that one can be lost, so it isn't counted on the player's
   * stay. Anything else answered is ignored.
   */
  send(playerId: string, text: string, delivery?: Delivery): unknown;
  /** A binary frame (bytesFrame), with its delivery and answer as for send. Without it, rooms can't send bytes. */
  sendBytes?(playerId: string, frame: Uint8Array, delivery?: Delivery): unknown;
  close(playerId: string, closeCode: number, reason: string): void;
  /** Set up a reserved room, then send each of its players a "move" message (or, for one with no connection just then, call the room's moveMissed). Without it, rooms can't reserve. */
  reserve?(roomCode: string, start: RoomStart): void;
  /**
   * Ask another room of the game to take some players (its expect()), send each player it takes a
   * "move" message, then hand the answer to this room's moved(). Without it, rooms can't move players.
   */
  moveTo?(roomCode: string, ask: Omit<MoveAsk, "fromRoomCode">): void;
  /** This room's code, as room.roomCode. */
  roomCode: string;
  /** The game's database, as room.database. Without it, its calls fail with database_unavailable. */
  database?: GameDatabase;
  /** The game's secrets, as room.secrets. Without them, there are none. */
  secrets?: Readonly<Record<string, string>>;
  /** A data file by its path from the game server's folder, as room.readDataFile answers it, or null. Without it, there are none. */
  findDataFile?(dataFilePath: string): ArrayBuffer | null;
  /** room.verifyReceipt, with Zaisma's keys and this game filled in. Without it, it throws, saying so. */
  verifyReceipt?(receipt: string): Promise<ReceiptClaims>;
  /** room.grantAvatarItem, for this game. Without it, it rejects with AvatarItemError "unavailable". */
  grantAvatarItem?(playerId: string, itemName: string): Promise<AvatarItemGrantResult>;
  /** room.awardAchievement, for this game. Without it, it rejects with AchievementError "unavailable". */
  awardAchievement?(playerId: string, achievementName: string): Promise<AchievementAwardResult>;
  /** room.applyVersionUpdate(): switch to the version coming now. Without it (your own server), it does nothing. */
  applyVersionUpdate?(): void;
  /** A player went away, idle (they didn't answer "Still there?") or hidden: the runner's log says so. Without it, nothing is said. */
  noteWalkAway?(player: Player, reason: Exclude<AwayReason, "lost">): void;
  /** room.applyVersionUpdate() after onVersionAvailable: switch to that version now. Without it (your own server), it does nothing. */
  applyAvailableVersion?(versionAvailable: VersionAvailable): void;
  /** Who may hear whom may have changed (room.setVoiceGroup and the like, a block, a player's chat settings): Zaisma's rooms recompute it. Without it, nothing listens. */
  voiceRulesChanged?(): void;
  /** Whether a player's connection holds ROOM_TUNING.backedUpSizeBytes or more not yet sent. Without it, the room judges by its probes. */
  isBackedUp?(playerId: string): boolean;
  /** Where the room hands purchases over (onPurchase, onRefund). Without it, purchases never reach the room. */
  purchaseHandling?: PurchaseHandling;
  /** room.sendToRoom, sendToEveryRoom and listRooms, from this room, and what onTask's server reaches. Without it, they throw room_call_unavailable. */
  roomReach?: RoomReach & Partial<ServerRoomReach>;
  /** A task finished and its onTaskDone is under way (settled waits for it), or none was left to wait for: the host saves and paces the room as after a message. */
  taskFinished?(): void;
}

/**
 * The game server's server (onRequest, onSchedule, onWebhook) from what the runtime gives it: its calls to the game's
 * rooms checked as a room's are, then made through roomReach, or throwing room_call_unavailable without one.
 */
export function newServer(serverParts: Pick<Server, "database" | "secrets" | "verifyReceipt"> & Pick<Transport, "findDataFile" | "grantAvatarItem" | "awardAchievement">, roomReach?: ServerRoomReach): Server {
  const reachFor = (call: string): ServerRoomReach => {
    if (!roomReach) throw new GameServerError("room_call_unavailable", call, `${call} isn't available here.`, "Reaching rooms needs Zaisma's rooms or the Node runner.");
    return roomReach;
  };
  const roomCodeOf = (roomCode: unknown, call: string): string => {
    if (typeof roomCode !== "string" || !isRoomCode(roomCode)) throw new GameServerError("bad_room_call", call, `${call} needs a room code.`, "Give the code of a live room of this game, like one server.listRooms answered.");
    return roomCode;
  };
  return {
    database: serverParts.database,
    secrets: serverParts.secrets,
    readDataFile: (path) => checks.readDataFile(path, serverParts.findDataFile ?? NO_DATA_FILES, "server.readDataFile"),
    verifyReceipt: serverParts.verifyReceipt,
    grantAvatarItem: serverParts.grantAvatarItem ?? NO_AVATAR_ITEM_GRANTS,
    awardAchievement: serverParts.awardAchievement ?? NO_ACHIEVEMENT_AWARDS,
    sendToRoom: (roomCode, message) => {
      const reach = reachFor("server.sendToRoom");
      const checked = checks.checkSendToRoom(roomCode, message, null, "server.sendToRoom");
      return reach.sendToRoom(checked.toRoomCode, checked.message);
    },
    sendToEveryRoom: (message, roomSelection) => {
      const reach = reachFor("server.sendToEveryRoom");
      const checked = checks.checkSendToEveryRoom(message, roomSelection, "server.sendToEveryRoom");
      return reach.sendToEveryRoom(checked.message, checked.labels);
    },
    listRooms: (roomSelection) => reachFor("server.listRooms").listRooms(checks.checkRoomSelection(roomSelection, "server.listRooms").labels),
    getRoom: (roomCode) => reachFor("server.getRoom").getRoom(roomCodeOf(roomCode, "server.getRoom")),
    kickFromRoom: (roomCode, playerId, kickOptions) => {
      const reach = reachFor("server.kickFromRoom");
      const code = roomCodeOf(roomCode, "server.kickFromRoom");
      const checked = checks.checkKick(playerId, kickOptions);
      return reach.kickFromRoom(code, checked.playerId, checked.message, checked.isKeptOut);
    },
    endRoom: (roomCode, message) => {
      const reach = reachFor("server.endRoom");
      return reach.endRoom(roomCodeOf(roomCode, "server.endRoom"), checks.checkEnd(message));
    },
    restoreKeptRoom: async (roomCode, restoreOptions) => {
      const call = "server.restoreKeptRoom";
      const reach = reachFor(call);
      return checks.keptRoomRestoreOf(await reach.restoreKeptRoom(roomCodeOf(roomCode, call), checks.checkRestoreToAt(restoreOptions, call)), call);
    },
    undoKeptRoomRestore: async (roomCode, keptRoomRestoreId) => {
      const call = "server.undoKeptRoomRestore";
      const reach = reachFor(call);
      return checks.keptRoomRestoreOf(await reach.undoKeptRoomRestore(roomCodeOf(roomCode, call), checks.checkKeptRoomRestoreId(keptRoomRestoreId, call)), call);
    },
    listKeptRoomRestores: async (roomCode) => {
      const call = "server.listKeptRoomRestores";
      const listed = await reachFor(call).listKeptRoomRestores(roomCodeOf(roomCode, call));
      return checks.keptRoomRestoreListOf(listed, call);
    },
  };
}

/** Runs a prepareCopy written as a generator to its end; any other answer is nothing to run. */
export function runPieces(prepared: unknown): void {
  const pieces = prepared as Partial<Iterator<unknown>> | null | undefined;
  if (typeof pieces !== "object" || pieces === null || typeof pieces.next !== "function") return;
  while (!pieces.next().done);
}

/** Game servers whose prepareCopy has run in this process. */
const preparedGameServers = new WeakSet<object>();
/** prepareCopy, before a game server's first room here; one that throws is tried again by the next room. */
function prepareCopyOnce(gameServer: Pick<GameServer, "prepareCopy">, findDataFile: (dataFilePath: string) => ArrayBuffer | null): void {
  if (typeof gameServer.prepareCopy !== "function" || preparedGameServers.has(gameServer)) return;
  const server = { canRunInPieces: true, readDataFile: (path: string) => checks.readDataFile(path, findDataFile, "server.readDataFile") };
  const prepared: unknown = gameServer.prepareCopy(server);
  if (isPromise(prepared) || typeof (prepared as { [Symbol.asyncIterator]?: unknown } | undefined)?.[Symbol.asyncIterator] === "function") throw new GameServerError("bad_handler_answer", "prepareCopy", "prepareCopy is async, so rooms would start before it's done.", "Do its work without waiting: read data files with server.readDataFile and start WebAssembly with new WebAssembly.Instance.");
  runPieces(prepared);
  preparedGameServers.add(gameServer);
}

/** room.secrets and server.secrets where a game has none. */
export const NO_SECRETS: Readonly<Record<string, string>> = Object.freeze({});
/** No data files: room.readDataFile and server.readDataFile find none. */
export const NO_DATA_FILES = (): ArrayBuffer | null => null;

/** room.verifyReceipt and server.verifyReceipt where the runtime has no receipt keys. */
export const NO_RECEIPT_CHECK = (): Promise<ReceiptClaims> => Promise.reject(new Error("Receipts can't be checked here: run the game server in Zaisma rooms or with the Node runner (npx @zaisma/game-server), or call verifyReceipt with the keys from https://rooms.zaisma.com/.well-known/receipt-jwks.json and issuer https://rooms.zaisma.com/receipts."));

/** room.database where the room has no database: every call fails, saying so. */
const NO_DATABASE: GameDatabase = {
  query: () => Promise.reject(new DatabaseError("database_unavailable", "This room has no game database.", "On your own server, start the Node runner with --database-file <file>, or pass database to startServer.")),
  batch: () => Promise.reject(new DatabaseError("database_unavailable", "This room has no game database.", "On your own server, start the Node runner with --database-file <file>, or pass database to startServer.")),
  erasePlayer: () => Promise.reject(new DatabaseError("database_unavailable", "This room has no game database.", "On your own server, start the Node runner with --database-file <file>, or pass database to startServer.")),
};

/**
 * Plain JSON within maximumSizeBytes (ROOM_LIMITS.maximumJoinDataSizeBytes or maximumSetupDataSizeBytes), copied, or isValid false if it isn't.
 * Nothing (undefined or null) is null. Players' data that fails this is refused.
 */
export function checkRoomData(given: unknown, maximumSizeBytes: number): { isValid: true; checkedData: unknown } | { isValid: false } {
  return checks.checkRoomData(given, maximumSizeBytes);
}

/**
 * An error for a client. message replaces the usual text, like the game's reason for turning a player away;
 * details add what the code needs, like the room's versionId with other_version.
 */
export function errorMessage(code: RoomErrorCode, message?: string, details?: { versionId: string } | { chatNumber: number }): string {
  return JSON.stringify({ type: "error", code, message: message || ERROR_TEXT[code], ...details } satisfies ServerMessage);
}

/**
 * How far an account player's chat reaches, from their pass (chatReachOf): who reads what they type (sending),
 * whose chat they read (reading), their chat group, and their sealed network for Zaisma's witness rule. Kept by
 * the room's host, never shown to the game. A guest has no chat group: they send to nobody, and read and hear only
 * players who chose Everyone (GUEST_CHAT_SETTINGS).
 */
export interface PlayerChatSettings {
  sending: ChatReach;
  reading: ChatReach;
  chatGroupId: string | null;
  networkSeal: string | null;
  /** Who hears the player talk, and whose voices they hear (who_hears_my_voice, voice_hearing_enabled); a pass from before voice: as far as chat. */
  voiceSending?: ChatReach;
  voiceHearing?: ChatReach;
}

/**
 * The chat settings of a player your own server let in from outside Zaisma (outside_zaisma): they send to and read
 * everyone, in a chat group of their own, and Zaisma's chat check stops any message between them and an under-18
 * account. Zaisma's chat groups are chat_group_… IDs, so none is ever this one.
 */
export const OUTSIDE_ZAISMA_CHAT_SETTINGS: PlayerChatSettings = { sending: "everyone", reading: "everyone", chatGroupId: "outside_zaisma", networkSeal: null };

/** A guest's chat settings: they never type or talk, and read and hear only what senders chose Everyone for. */
export const GUEST_CHAT_SETTINGS: PlayerChatSettings = { sending: "nobody", reading: "everyone", chatGroupId: null, networkSeal: null, voiceSending: "nobody", voiceHearing: "everyone" };

/** A checked pass's chat settings, for RoomCore.setChatSettings: GUEST_CHAT_SETTINGS for a guest (or a kind this version doesn't know). A choice this version doesn't know reaches nobody. */
export function chatSettingsOf(claims: PassClaims): PlayerChatSettings {
  if (claims.kind !== "account") return GUEST_CHAT_SETTINGS;
  const voice = chatReachOf({ ...claims, who_reads_my_chat: claims.who_hears_my_voice ?? claims.who_reads_my_chat, chat_reading_enabled: claims.voice_hearing_enabled ?? claims.chat_reading_enabled });
  return { ...chatReachOf(claims), chatGroupId: typeof claims.chat_group_id === "string" ? claims.chat_group_id : null, networkSeal: typeof claims.network_seal === "string" ? claims.network_seal : null, voiceSending: voice.sending, voiceHearing: voice.reading };
}

/** Chat settings a room saved, in today's shape: one saved before who_reads_my_chat reads as v1's two-way setting did. */
function savedChatSettings(saved: Partial<PlayerChatSettings> & { whoCanChat?: unknown }): PlayerChatSettings {
  const chatGroupId = typeof saved.chatGroupId === "string" ? saved.chatGroupId : null;
  const networkSeal = typeof saved.networkSeal === "string" ? saved.networkSeal : null;
  if (saved.sending !== undefined && saved.reading !== undefined) return { sending: saved.sending, reading: saved.reading, chatGroupId, networkSeal, ...(saved.voiceSending && saved.voiceHearing ? { voiceSending: saved.voiceSending, voiceHearing: saved.voiceHearing } : {}) };
  const reach: ChatReach = chatGroupId === OUTSIDE_ZAISMA_CHAT_SETTINGS.chatGroupId ? "everyone" : saved.whoCanChat === "friends" ? "friends" : saved.whoCanChat === "anyone" ? "my_age_band" : "nobody";
  return { sending: reach, reading: reach, chatGroupId, networkSeal };
}

/** A chat message from a client as readChatMessage found it, for startChat to check. */
export interface ChatClientMessage {
  chatNumber: number;
  text: unknown;
  toPlayerIds: unknown;
  sizeBytes: number;
}

/** Room traffic of chat, in the room's message types. */
export const CHAT_MESSAGE_TYPE = "(chat)";

/**
 * A client's chat message ({type: "chat"}), or null for any other text, which goes to receive. The
 * room's host handles chat before receive, since Zaisma's filter runs between the room and the players.
 */
export function readChatMessage(text: string): ChatClientMessage | null {
  // Most messages aren't chat: only text that could be is parsed here, and one too big is receive's to refuse.
  if (!text.includes('"chat"') || text.length > ROOM_LIMITS.maximumGameMessageSizeBytes) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || (parsed as { type?: unknown }).type !== "chat") return null;
  // One of the wrong shape isn't chat: receive refuses it.
  if (roomMessageProblem("chat", parsed as Record<string, unknown>)) return null;
  const chat = parsed as { chatNumber?: unknown; text?: unknown; toPlayerIds?: unknown };
  return { chatNumber: Number.isSafeInteger(chat.chatNumber) ? (chat.chatNumber as number) : 0, text: chat.text, toPlayerIds: chat.toPlayerIds, sizeBytes: utf8ByteCount(text) };
}

/** Whether a player may come in, and if not, why. */
export type Admission = { isAllowed: true } | { isAllowed: false; code: RoomErrorCode; message?: string };

/** WebSocket close code for a match that ended normally. */
export const ENDED_CLOSE_CODE = 4000;
/** Close code for a player refused or removed by the room: the SDK doesn't reconnect. */
export const REMOVED_CLOSE_CODE = 4001;
/** Close code for a player who walked away, once the room stops holding their seat. They may try to come back. */
export const SEAT_GONE_CLOSE_CODE = 4002;
/** Close code for a connection that stopped answering or fell too far behind; the SDK reconnects. */
export const NO_ANSWER_CLOSE_CODE = 4003;
/** Close code for a match switching to a version published "now"; the SDK reconnects, or the page reloads the game first. */
export const VERSION_UPDATE_CLOSE_CODE = 4004;
/** Close code (the WebSocket standard's "try again later") for rooms too busy to take the connection; the SDK tries again. */
export const BUSY_CLOSE_CODE = 1013;

/**
 * A binary frame as the room sends it: one byte, the length of fromPlayerId in UTF-8 bytes (0 for the
 * game server), then fromPlayerId, then the bytes.
 */
export function bytesFrame(bytes: Uint8Array, fromPlayerId: string | null): Uint8Array {
  const from = new TextEncoder().encode(fromPlayerId ?? "");
  if (from.length > 255) throw new Error("A player ID is too long to send bytes from");
  const frame = new Uint8Array(1 + from.length + bytes.length);
  frame[0] = from.length;
  frame.set(from, 1);
  frame.set(bytes, 1 + from.length);
  return frame;
}

/**
 * Marks a game server whose onMessage and onBytes only queue the input for its next call, like Zaisma's
 * sandboxed real-time ones: the room hands each input over as it comes, outside the handlers waiting
 * their turn, so ticks never wait behind input.
 */
export const QUEUES_INPUT = Symbol("queuesInput");

/**
 * On a room's API object, for Zaisma's sandbox: a count that goes up each time a block or friendship
 * between the room's players may have changed, so the sandbox is sent the pairs again only then.
 */
export const PAIR_CHANGE_COUNT = Symbol("pairChangeCount");

/** A room's method for a game server in a sandbox to reserve a room with the room code it already told the game. Zaisma's own: not on Room's type. */
export const RESERVE_WITH_ROOM_CODE = Symbol("reserveWithRoomCode");

/**
 * Marks a game server that runs state sync itself, like Zaisma's sandboxed ones, whose state lives in the
 * sandbox: its calls send their frames through the room's STATE_SYNC, and the room calls this, with the
 * state and its API, when a round is due outside them (a player reconnecting, or catching up, in a turn-based room).
 */
export const SYNCS_STATE = Symbol("syncsState");

/**
 * On a room's API object, for a game server that runs state sync itself (SYNCS_STATE): viewers() says
 * which players are backed up and which need a full copy (taken: each is said once), and send() sends a
 * frame to some of them.
 */
export const STATE_SYNC = Symbol("stateSync");

/** What STATE_SYNC hands a game server that runs state sync itself. */
export interface StateSyncHooks {
  viewers(): { backedUpPlayerIds: string[]; fullCopyPlayerIds: string[] };
  send(playerIds: unknown, frame: unknown): void;
}

/** Messages a room's traffic counts by type: their data.type, like "move", or one of these. */
export const NO_MESSAGE_TYPE = "(none)";
export const BYTES_MESSAGE_TYPE = "(bytes)";
export const ZAISMA_MESSAGE_TYPE = "(zaisma)";

/** A pass or a player token, at most, and a whole hello with the fullest of them. */
const HELLO_PROOF_MAXIMUM_CHARACTER_COUNT = 96 * 1024;
const HELLO_MAXIMUM_SIZE_BYTES = HELLO_PROOF_MAXIMUM_CHARACTER_COUNT + 2 * ROOM_LIMITS.maximumJoinDataSizeBytes + 8 * 1024;

/** What a player is sent, by its type, with each type's fields closed: a game's own data and a room's settings pass as they are. Checked in tests only, since this is the busiest path there is. */
const looseObject = { type: "object" } as const;
const frameOf = (messageType: string, fields: Record<string, unknown> = {}, optional: Record<string, unknown> = {}) => ({
  type: "object",
  properties: { type: { type: "string", enum: [messageType] }, ...fields, ...optional },
  required: ["type", ...Object.keys(fields)],
  additionalProperties: false,
});
const wireText = { type: "string" } as const;
const wireNumber = { type: "number" } as const;
const wireYesOrNo = { type: "boolean" } as const;
const wireNullable = (type: string) => ({ type: [type, "null"] });
const wirePlayers = { type: "array", items: looseObject } as const;
const WIRE_DATA = {} as const;
export const ROOM_FRAME: Readonly<Record<string, unknown>> = {
  anyOf: [
    frameOf("welcome", { me: looseObject, isSpectator: wireYesOrNo, players: wirePlayers, room: looseObject, spectatorCount: wireNumber, hostPlayerId: wireNullable("string"), awayChecks: looseObject, endsAt: wireNullable("string"), probeIntervalSec: wireNullable("number"), protocolVersionNumber: wireNumber, canChat: wireYesOrNo, canCombineMessages: wireYesOrNo }, { canTalk: wireYesOrNo, resume: wireNullable("object"), beatIntervalMs: wireNullable("number") }),
    frameOf("probe", { probeNumber: wireNumber, serverTimeMs: wireNumber, pingDurationMs: wireNullable("number") }),
    frameOf("ending", { endsAt: wireText }),
    frameOf("ending_cancelled"),
    frameOf("version_update", { step: wireText, versionId: wireText, appliesAt: wireText, isReloading: wireYesOrNo }),
    frameOf("version_updated", { versionId: wireText }),
    frameOf("players", { players: wirePlayers, hostPlayerId: wireNullable("string") }),
    frameOf("away", { awayReason: wireText, seatHoldDurationSec: wireNumber }),
    frameOf("kicked", { message: wireText, isKeptOut: wireYesOrNo }),
    frameOf("room", { room: looseObject, spectatorCount: wireNumber }),
    frameOf("move", { roomCode: wireText }),
    frameOf("message", { data: WIRE_DATA, fromPlayerId: wireNullable("string") }),
    frameOf("room_message", { roomMessage: looseObject }),
    frameOf("state", { serverTimeMs: wireNumber }, { full: WIRE_DATA, changes: { type: "array" } }),
    frameOf("blocks", { playerIds: { type: "array", items: wireText } }),
    frameOf("friend_request"),
    frameOf("chat", { fromPlayerId: wireText, text: wireText, hasSwearing: wireYesOrNo, hasSlur: wireYesOrNo, sentAt: wireText }),
    frameOf("chat_sent", { chatNumber: wireNumber, sentAt: wireText }),
    frameOf("typing", { fromPlayerId: wireText, isTyping: wireYesOrNo }),
    // Voice, from Zaisma's rooms (apps/rooms/src/voice.ts): joined, offer, tracks or error.
    frameOf("voice", { action: wireText }, { answerSdp: wireNullable("string"), offerSdp: wireText, tracks: { type: "array", items: looseObject }, code: wireText }),
    frameOf("chat_stopped", { chatNumber: wireNumber, reason: wireText, message: wireText }),
    frameOf("error", { code: wireText, message: wireText }, { versionId: wireText, chatNumber: wireNumber }),
    frameOf("ended", { message: wireText, endReason: wireText }),
  ],
};

/** The room's settings as a client may ask for them: tidyRoomInfo cuts a name and labels to their limits, and these are only the outer wall. */
const ASKED_ROOM = fieldsOf({
  isListed: yesOrNo,
  isOpen: yesOrNo,
  friendJoinsEnabled: yesOrNo,
  // null clears them (room.setInfo).
  name: orNothing(textUpTo(1000)),
  labels: gameData(4 * 1024),
});
const PLAYER_ID_SHAPE = textUpTo(80);
/** A voice message's most: an offer or answer for a session pulling many voices. */
const VOICE_MESSAGE_MAXIMUM_SIZE_BYTES = 200_000;
const IDLE_FIELDS = { idleTimeoutSec: realNumber(0, Number.MAX_SAFE_INTEGER), idleCheckEnabled: yesOrNo };
/** A hello's (and a back's) resume: the stay to carry on and how many of the room's game frames arrived on it (ResumeAsk). */
const RESUME_SHAPE = orNothing(fieldsOf({ resumeNumber: orNothing(integer()), receivedFrameCount: integer() }, ["resumeNumber", "receivedFrameCount"]));
/** A connection's limit is a room's message bucket, which takes a token per player before any of these runs. */
const roomMessage = (whoMayCall: "room_member" | "room_player" | "room_host", fields: Record<string, DoorShape> = {}, required: readonly string[] = []): DoorContract => ({
  whoMayCall,
  reaches: "room",
  trusts: ["player_pass"],
  takes: { query: {}, body: { kind: "json", fields: { type: textUpTo(40), ...fields }, required: ["type", ...required], maximumSizeBytes: ROOM_LIMITS.maximumGameMessageSizeBytes } },
  answers: answersJson(ROOM_FRAME),
  limit: { whyNoLimit: "room_token_bucket" },
});

/**
 * Every message a room takes (docs/DOORS.md). receive's switch is over these names, so a new one without a row
 * doesn't build. A spectator may send only what's for room members. hello comes first and proves the pass; chat is the host's to take before receive (readChatMessage);
 * bytes is every binary message (receiveBytes). A type with no row, maybe from a newer SDK, is counted and ignored.
 */
export const ROOM_MESSAGE_DOORS = {
  hello: {
    whoMayCall: "pass_holder",
    reaches: "room",
    trusts: ["player_pass"],
    provenBy: { source_path: "packages/game-server/src/pass.ts", symbol_name: "verifyPass" },
    takes: {
      query: {},
      body: {
        kind: "json",
        fields: {
          type: textUpTo(40),
          protocolVersionNumber: realNumber(0, Number.MAX_SAFE_INTEGER),
          pass: textUpTo(HELLO_PROOF_MAXIMUM_CHARACTER_COUNT),
          playerToken: orNothing(textUpTo(HELLO_PROOF_MAXIMUM_CHARACTER_COUNT)),
          joinData: gameData(ROOM_LIMITS.maximumJoinDataSizeBytes * 2),
          room: ASKED_ROOM,
          isSpectator: yesOrNo,
          // A join to a code Zaisma gave the player (a link, a friend's Join, an invite, a list): it never opens a room (room_not_running).
          isStrictJoin: yesOrNo,
          isQuickJoin: yesOrNo,
          avoidBlockedPlayers: yesOrNo,
          seatHoldId: orNothing(textUpTo(100)),
          // The player's game understands version_updated: a match may move to a version with its connection open.
          canStayConnectedOnVersionSwitch: yesOrNo,
          versionId: textUpTo(80),
          playShare: textUpTo(400),
          hasGraphicsChip: yesOrNo,
          isInputSeen: yesOrNo,
          joinReport: JOIN_REPORT_SHAPE,
          // The page's link named a room the game never tried before this join to a code of its own: how that link came (room-reliability.ts).
          unusedLinkJoinSource: UNUSED_LINK_JOIN_SOURCE_SHAPE,
          resume: RESUME_SHAPE,
          ...IDLE_FIELDS,
        },
        required: ["type"],
        maximumSizeBytes: HELLO_MAXIMUM_SIZE_BYTES,
      },
    },
    answers: answersJson(ROOM_FRAME),
    limit: { level: "steady", counts: "player" },
  },
  probe_answer: roomMessage("room_member", { probeNumber: realNumber(0, Number.MAX_SAFE_INTEGER) }),
  room: roomMessage("room_host", { room: ASKED_ROOM }, ["room"]),
  kick: roomMessage("room_host", { playerId: PLAYER_ID_SHAPE, keepOut: yesOrNo }, ["playerId"]),
  here: roomMessage("room_player"),
  idle: roomMessage("room_player"),
  hidden: roomMessage("room_player"),
  shown: roomMessage("room_player"),
  back: roomMessage("room_player", { joinData: gameData(ROOM_LIMITS.maximumJoinDataSizeBytes * 2), resume: RESUME_SHAPE, ...IDLE_FIELDS }),
  message: roomMessage("room_player", { data: gameData(ROOM_LIMITS.maximumGameMessageSizeBytes) }),
  messages: roomMessage("room_player", { data: listOf(gameData(ROOM_LIMITS.maximumGameMessageSizeBytes), ROOM_LIMITS.maximumCombinedMessageCount, 2) }, ["data"]),
  bytes: {
    whoMayCall: "room_player",
    reaches: "room",
    trusts: ["player_pass"],
    takes: { query: {}, body: { kind: "bytes", maximumSizeBytes: ROOM_LIMITS.maximumGameMessageSizeBytes } },
    answers: answersJson(ROOM_FRAME),
    limit: { whyNoLimit: "room_token_bucket" },
  },
  chat: roomMessage("room_player", { chatNumber: realNumber(0, Number.MAX_SAFE_INTEGER), text: textUpTo(ROOM_LIMITS.maximumGameMessageSizeBytes), toPlayerIds: listOf(PLAYER_ID_SHAPE, 200) }, ["text"]),
  // Typing (room.setTyping): whether the player is typing a chat message, told to the players their chat could reach; no text rides on it.
  typing: roomMessage("room_player", { isTyping: yesOrNo, toPlayerIds: listOf(PLAYER_ID_SHAPE, 200) }, ["isTyping"]),
  block: roomMessage("room_player", { playerId: PLAYER_ID_SHAPE }, ["playerId"]),
  // Voice (room.voice): the host's to take before receive, like chat, in Zaisma's rooms (apps/rooms/src/voice.ts). A session's
  // descriptions grow with each voice pulled, so its door takes more than a game's message.
  voice: {
    ...roomMessage("room_player", { action: textUpTo(20), offerSdp: textUpTo(VOICE_MESSAGE_MAXIMUM_SIZE_BYTES), mid: textUpTo(8), isSpeaking: yesOrNo, levelPct: realNumber(0, 100), playerId: PLAYER_ID_SHAPE, isMuted: yesOrNo, answerSdp: textUpTo(VOICE_MESSAGE_MAXIMUM_SIZE_BYTES) }, ["action"]),
    takes: { query: {}, body: { kind: "json", fields: { type: textUpTo(40), action: textUpTo(20), offerSdp: textUpTo(VOICE_MESSAGE_MAXIMUM_SIZE_BYTES), mid: textUpTo(8), isSpeaking: yesOrNo, levelPct: realNumber(0, 100), playerId: PLAYER_ID_SHAPE, isMuted: yesOrNo, answerSdp: textUpTo(VOICE_MESSAGE_MAXIMUM_SIZE_BYTES) }, required: ["type", "action"], maximumSizeBytes: VOICE_MESSAGE_MAXIMUM_SIZE_BYTES } },
  },
  unblock: roomMessage("room_player", { playerId: PLAYER_ID_SHAPE }, ["playerId"]),
  friend_request: roomMessage("room_player", { playerId: PLAYER_ID_SHAPE }, ["playerId"]),
  "zaisma:purchase": {
    ...roomMessage("room_player", { purchaseId: gameData(4096), receipt: gameData(HELLO_PROOF_MAXIMUM_CHARACTER_COUNT) }),
    reaches: "purchase",
    trusts: ["player_pass", "purchase_receipt"],
  },
} as const satisfies Record<string, DoorContract>;

/**
 * Whether a message breaks its door's shape: a field of the wrong type or past its bound, or one it needs missing. A
 * name the door doesn't know is left alone and never read, unlike at other doors: a game's SDK comes from Zaisma and
 * its server may be the developer's own, older one, so a newer SDK's field has to keep working there.
 */
export function roomMessageProblem(type: Exclude<RoomMessageType, "bytes">, message: Record<string, unknown>): string | null {
  const body = ROOM_MESSAGE_DOORS[type].takes.body as Extract<DoorBody, { kind: "json" }>;
  for (const name of body.required ?? []) if (!(name in message)) return `${name} is missing`;
  for (const [name, shape] of Object.entries(body.fields)) {
    if (!(name in message)) continue;
    const [problem] = schemaProblems(shape, message[name], name);
    if (problem) return problem;
  }
  return null;
}

export type RoomMessageType = keyof typeof ROOM_MESSAGE_DOORS;

const isRoomMessageType = (type: unknown): type is RoomMessageType => typeof type === "string" && Object.hasOwn(ROOM_MESSAGE_DOORS, type);
const PLAYER_PROVEN: readonly DoorCaller[] = ["room_member", "room_player"];
const HOST_PROVEN: readonly DoorCaller[] = ["room_member", "room_player", "room_host"];
export const OTHER_MESSAGE_TYPE = "(other)";
/** State sync's updates (stateSyncEnabled). */
export const STATE_MESSAGE_TYPE = "(state)";
/** Message types a room counts apart in each direction; any more count as OTHER_MESSAGE_TYPE. */
const MAXIMUM_MESSAGE_TYPE_COUNT = 20;
/** A game's message type: up to 40 letters, digits and _ - . : */
const MESSAGE_TYPE_PATTERN = /^[A-Za-z0-9_\-.:]{1,40}$/;

export type TrafficDirection = "inbound" | "outbound";

/**
 * One message type's traffic in one direction: how many, their bytes and the largest, and how many of
 * those sent reliably went to a player whose connection was backed up (for the latest_only hint).
 */
export interface MessageTypeTraffic {
  messageType: string;
  direction: TrafficDirection;
  messageCount: number;
  sizeBytes: number;
  largestSizeBytes: number;
  backedUpMessageCount: number;
}

/**
 * A room's traffic since it was last taken (takeTraffic): bytes in, messages and bytes out (each
 * frame once per player it went to), and per message type. Messages in are RoomCore.messageCount.
 */
export interface RoomTraffic {
  inboundSizeBytes: number;
  outboundMessageCount: number;
  outboundSizeBytes: number;
  messageTypes: MessageTypeTraffic[];
}

/** No traffic yet. */
export function noTraffic(): RoomTraffic {
  return { inboundSizeBytes: 0, outboundMessageCount: 0, outboundSizeBytes: 0, messageTypes: [] };
}

/** Two rooms' (or two hours') traffic added up, message types matched by type and direction. */
export function addTraffic(first: RoomTraffic, second: RoomTraffic): RoomTraffic {
  const types = new Map(first.messageTypes.map((type) => [`${type.direction} ${type.messageType}`, { ...type }]));
  for (const type of second.messageTypes) {
    const key = `${type.direction} ${type.messageType}`;
    const kept = types.get(key);
    if (!kept) types.set(key, { ...type, backedUpMessageCount: type.backedUpMessageCount ?? 0 });
    else {
      kept.messageCount += type.messageCount;
      kept.sizeBytes += type.sizeBytes;
      kept.largestSizeBytes = Math.max(kept.largestSizeBytes, type.largestSizeBytes);
      // Traffic a room kept from before backed-up sends were counted has none.
      kept.backedUpMessageCount = (kept.backedUpMessageCount ?? 0) + (type.backedUpMessageCount ?? 0);
    }
  }
  return {
    inboundSizeBytes: first.inboundSizeBytes + second.inboundSizeBytes,
    outboundMessageCount: first.outboundMessageCount + second.outboundMessageCount,
    outboundSizeBytes: first.outboundSizeBytes + second.outboundSizeBytes,
    messageTypes: [...types.values()],
  };
}

/** A game message's type for the traffic counts: its data.type when that's a short name, else NO_MESSAGE_TYPE. */
function messageTypeOf(messageData: unknown): string {
  const type = messageData && typeof messageData === "object" ? (messageData as { type?: unknown }).type : undefined;
  return typeof type === "string" && MESSAGE_TYPE_PATTERN.test(type) ? type : NO_MESSAGE_TYPE;
}

/** How many past players a room remembers, so they can come back to a closed room, and how many it keeps out: at least everyone a full room can hold, so blocks and friends are found among all of them. */
const REMEMBERED_PLAYER_COUNT = ROOM_LIMITS.maximumPlayerCount;

/** How many players a room keeps out (keepOut) for the match: well past what a full room can hold, since a kicked player must stay out for the rest of it. */
const KEPT_OUT_PLAYER_COUNT = ROOM_LIMITS.maximumPlayerCount * 10;

const NOBODY_JOINED: JoinInfo = { fromRoomCode: null, isReturning: false, isSpectator: false };
const WATCHING: JoinInfo = { fromRoomCode: null, isReturning: false, isSpectator: true };

/** Two players with a block between them, in either order (player IDs have no spaces). */
const pairKey = (firstPlayerId: string, secondPlayerId: string) => (firstPlayerId < secondPlayerId ? `${firstPlayerId} ${secondPlayerId}` : `${secondPlayerId} ${firstPlayerId}`);
/** One player's block of another: the blocker first. */
const blockKey = (blockerPlayerId: string, blockedPlayerId: string) => `${blockerPlayerId} ${blockedPlayerId}`;

export class RoomCore<S = any> {
  state: S;
  readonly players = new Map<string, Player>();
  /** Spectators watching (maximumSpectatorCount): never in players, never counted as playing. */
  readonly spectators = new Map<string, Player>();
  ended = false;
  /** When Zaisma will end this match (room.endsAt), or null. */
  endsAt: string | null = null;
  /** Messages received from clients, for usage counts. */
  messageCount = 0;
  /** The rest of the room's traffic since takeTraffic, by "<direction> <type>". */
  private traffic = { inboundSizeBytes: 0, outboundMessageCount: 0, outboundSizeBytes: 0, messageTypes: new Map<string, MessageTypeTraffic>(), inboundTypeCount: 0, outboundTypeCount: 0 };
  /** Goes up whenever a block or friendship between players may have changed (PAIR_CHANGE_COUNT). */
  private pairChangeCount = 0;
  /** Set when the state changed and a sleeping room should save it. */
  dirty = false;
  /** A version published "now" this match is moving to, once the transport started it (startVersionUpdate). */
  versionUpdate: { versionId: string; appliesAt: string; isReloading: boolean } | null = null;
  /** The newer version live under "next_match" that the game server heard of (onVersionAvailable), or null. */
  versionAvailable: VersionAvailable | null = null;
  /** When a real-time room's state was last saved, set by the transport after each save; null until it has been. */
  savedAtMs: number | null = null;
  /** Hidden from room lists until its first player's hello asks for it (joinRoom's isListed, quickJoin), or a reserve does. */
  isListed = false;
  isOpen = true;
  friendJoinsEnabled = true;
  name: string | null = null;
  labels: Record<string, string> = {};
  /** Kept (room.setKept): the transport keeps its state when it empties. */
  isKept = false;
  /**
   * Set when the player count, isListed, isOpen or isKept changed, so the room list can be brought up to date,
   * and when the room's blocks changed, since a sleeping room's saved room is written with its listing.
   */
  listingChanged = false;
  /** Players who have been in this room, newest last: they may come back after it closes. */
  readonly known = new Set<string>();
  /** Players a reserved room was made for who haven't arrived: never forgotten until they do. */
  private readonly reservedPlayerIds = new Set<string>();
  /** Players kicked and kept out for the rest of the match, with the message they were given. */
  readonly keptOut = new Map<string, string>();
  /** Players other rooms are sending here (room.moveTo), with a seat each until they arrive. */
  readonly expected = new Map<string, Expected>();
  /** Seats held for players out of the match (walked away, or lost their connection) until they come back or it runs out. */
  readonly held = new Map<string, Held>();
  /** Seats held for other members of a Zaisma party on their way into this room, keyed by partyTagId. */
  readonly partyHolds = new Map<string, PartySeatHold>();
  /** Players who walked away that onAway kept in the room, and players whose connection dropped (lost), and why. */
  readonly kept = new Map<string, AwayReason>();
  /** Players whose connection dropped (kept as "lost"): when their time to reconnect runs out. */
  readonly reconnectUntilMs = new Map<string, number>();
  /** Players whose connection went less than ROOM_TUNING.dropGraceMs ago, and when: still playing to the game server and everyone else. */
  private readonly dropped = new Map<string, number>();
  /** Moves told to players whose connection was gone just then: where to, and when, so they hear it once they're back. */
  private readonly missedMoves = new Map<string, { roomCode: string; missedAtMs: number }>();
  /** Each player's stay as their game can carry it on (a hello that said resume): its number, the counts and the frames kept to send again. */
  private readonly resumes = new Map<string, Resume>();
  /** Stays this room has numbered, so two that start in the same millisecond differ. */
  private resumeCount = 0;
  /** Whether the room told its players it stopped beating, because nobody is playing. */
  private isResting = false;
  /** The room that made this one, where awayMode "lobby" sends players who walk away. */
  lobbyRoomCode: string | null = null;
  /** Blocks between players from their accounts (Zaisma's own record, or passes on your own server), either way: pairKey(first, second). */
  private readonly accountBlocks = new Set<string>();
  /** Blocks players' games said they made, a guest's or one just made: blockKey(blocker, blocked). */
  private readonly sessionBlocks = new Set<string>();
  /** Friendships between players from their accounts (Zaisma's own record, or passes on your own server): pairKey(first, second). */
  private readonly friendships = new Set<string>();
  private readonly parties = new Map<string, PlayerParty>();
  /** Who each account player may chat with, from their pass: never in Player, so games never see it. */
  private readonly chatSettings = new Map<string, PlayerChatSettings>();
  /** The game server's voice rules (room.setVoiceGroup, setHeardSpeakers, setHeardSpeakerCount). */
  private readonly voiceGroups = new Map<string, string>();
  private readonly heardSpeakers = new Map<string, readonly string[]>();
  private heardSpeakerCount: number = VOICE_ROOM_LIMITS.defaultHeardSpeakerCount;
  /** When each player sent their chat messages in the last CHAT_ROOM_LIMITS.chatWindowDurationMs. */
  private readonly chatSentAtMs = new Map<string, number[]>();
  /** Each player's last chat messages, for Zaisma's filter to read pieces together: in memory only. */
  private readonly recentChats = new Map<string, { text: string; sentAtMs: number }[]>();
  /** The blocks each player was last told of, so they're told again only when theirs change. */
  private readonly toldBlocks = new Map<string, string>();
  /** When each player in the match was last heard from, when their game was hidden, and the idle check their game asked for. */
  private presence = new Map<string, Presence>();
  /** Players this room is sending to its lobby for walking away, so onMoved doesn't hear of it. */
  private sentAway = new Set<string>();
  /** What a reserved room started with, kept so a room that starts over starts the same way. */
  private setupData: unknown = null;
  /** When this room last reserved rooms, for the limit. */
  private reservedAtMs: number[] = [];
  /** When this room sent room messages, within the last second (ROOM_MESSAGE_LIMITS.maximumRoomSendsPerSec). */
  private roomSentAtMs: number[] = [];
  /** When this room took room messages, within the last second (ROOM_MESSAGE_LIMITS.maximumReceivedRoomMessagesPerSec). */
  private roomReceivedAtMs: number[] = [];
  private buckets = new Map<string, { tokenCount: number; filledAtMs: number }>();
  private combinedBuckets = new Map<string, { tokenCount: number; filledAtMs: number }>();
  /** Probes this room has sent, to every player: each probe's number. */
  private probeCount = 0;
  /** What each player was last sent of the state (stateSyncEnabled), unless the game server runs state sync itself (SYNCS_STATE). */
  private stateTracker: StateTracker | null;
  /** For a game server that runs state sync itself: players with a new connection, who need a full copy. */
  private readonly fullCopyPlayerIds = new Set<string>();
  /** A turn-based room's players state sync skipped as backed up, who get a full copy once they catch up. */
  private readonly stateSkippedPlayerIds = new Set<string>();
  /** Latest-only messages waiting for each backed-up player, by "<kind>:<latestKey>", least recently replaced first. */
  private readonly latestSlots = new Map<string, Map<string, Outgoing>>();
  /** Highest seen client-to-server latest-only sequence per player and slot ID, so a late TCP retransmit on one lane never overwrites a newer input from the other. */
  private readonly clientLaneSeqs = new Map<string, Map<number, number>>();
  private readonly now: () => number;
  private readonly onGameServerError: ((error: unknown) => void) | null;
  /** The game server's own code threw, or answered what a handler can't: to whoever asked to hear of it, or else the logs, where its developer reads it. */
  private gameServerFailed(error: unknown): void {
    if (this.onGameServerError) this.onGameServerError(error);
    else if (typeof error === "string") console.error(`Game server error: ${error}`);
    else console.error("Game server error:", error);
  }
  maximumPlayerCount: number;
  maximumSpectatorCount: number;
  private readonly api: Room;
  /** The room as canJoin and stateView see it: reading works, and any call that changes or sends throws room_call_unavailable. */
  private readonly canJoinRoom: Room;
  /** The room as onChat sees it: reading only, like canJoin. */
  private readonly chatRoom: Room;
  private readonly stateViewRoom: Room;
  /** The game server the match runs on: another version's takes its place in switchServer. */
  server: GameServer<S>;
  private readonly transport: Transport;
  /**
   * Set once a handler returns a promise (a game server in a sandbox): from then on handlers run
   * one after another, each with the state the last one left.
   */
  private queue: Promise<void> | null = null;
  /** Handlers queued so far, to tell the work a handler scheduled itself from the ticks and messages queued later (settled). */
  private linkCount = 0;
  /** The queued handler running now, so what it schedules as it ends knows whose it is. */
  private runningLinkIndex = 0;
  private isFlushing = false;
  /** Handlers the room has started, so a runtime can tell whether a message started one. */
  private startedCount = 0;
  /** Handlers a handler scheduled itself (a kicked player's onLeave), until they finish: settled waits for those of the handlers it waits for. */
  private readonly followUps = new Set<{ link: Promise<void>; linkIndex: number; parentLinkIndex: number }>();
  /** Handlers waiting in the queue, so ticks don't pile up behind a slow game server. */
  private waitingCount = 0;
  /** Handlers running right now, and what waits for them to finish (a kicked player's onLeave). */
  private depth = 0;
  private afterHandler: (() => void)[] = [];
  /** Players whose purchases are being handed over now, and those to look at again once that's done. */
  private readonly purchasePlayerIds = new Set<string>();
  private readonly purchaseAgainPlayerIds = new Set<string>();
  /** The purchase IDs each player's zaisma:purchase messages named, so a client can't spin the room on one. */
  private readonly toldPurchaseIds = new Map<string, Set<string>>();
  /** Hand-overs running now, for settled(). */
  private purchaseDeliveries = new Set<Promise<void>>();
  /** Tasks (room.startTask) running or waiting their turn, by ID, in the order they were started. */
  private readonly tasks = new Map<string, { task: Task; sizeBytes: number; running: Promise<void> | null }>();
  /** Tasks whose onTaskDone ran in the last moments of a match whose state is kept elsewhere: it may come back from a copy of before them (redoTasksSince). */
  private doneTasks: { finishedTask: FinishedTask; sizeBytes: number; doneAtMs: number }[] = [];
  private lastTaskNumber = 0;
  /** What onTask gets as server. */
  private readonly taskServer: Server;
  private readonly noteHandlerWait = handlerWaitNotes((text) => console.warn(text));

  /**
   * startOptions.start makes a reserved room: closed, open only to the players it was made for, and
   * set up with its setup data. A saved room (startOptions.room) wakes as it was, with
   * startOptions.presence saying when each of its players was last heard from and the idle check
   * their game asked for. A restarted real-time room (startOptions.restoreInfo, with its saved state)
   * skips setup: startOptions.lostPlayers, the players in its match at the save who aren't connected,
   * come back as away (reason "lost"), and onRestored runs once. startOptions.spectators are spectators
   * still connected to a room waking from sleep.
   */
  constructor(
    server: GameServer<S>,
    transport: Transport,
    startOptions: {
      state?: S;
      players?: Player[];
      spectators?: Player[];
      room?: SavedRoom;
      start?: RoomStart;
      presence?: Record<string, { seenAtMs?: number; clientIdle?: ClientIdle }>;
      restoreInfo?: RestoreInfo;
      lostPlayers?: Player[];
      /** With restoreInfo, after a restart the room was told of (plannedRestart()): the players connected as it stopped come back as from a drop within the grace, each on the stay they had. */
      plannedRestart?: PlannedRestart;
      now?: () => number;
      /** Hears what the game server's own code threw or answered wrongly, in place of the console's "Game server error" line (the test room throws it from the test). */
      onGameServerError?: (error: unknown) => void;
    } = {},
  ) {
    this.server = server;
    this.transport = transport;
    this.now = startOptions.now ?? Date.now;
    this.onGameServerError = startOptions.onGameServerError ?? null;
    this.maximumPlayerCount = server.maximumPlayerCount ?? ROOM_LIMITS.defaultMaximumPlayerCount;
    this.maximumSpectatorCount = server.maximumSpectatorCount ?? 0;
    this.stateTracker = server.stateSyncEnabled && !(server as { [SYNCS_STATE]?: unknown })[SYNCS_STATE] ? newStateTracker(ROOM_LIMITS.maximumStateViewSizeBytes) : null;
    for (const spectator of startOptions.spectators ?? []) {
      this.spectators.set(spectator.id, spectator);
      this.presence.set(spectator.id, newPresence(this.now(), {}));
    }
    for (const player of startOptions.players ?? []) {
      this.players.set(player.id, player);
      const was = startOptions.presence?.[player.id];
      this.presence.set(player.id, newPresence(was?.seenAtMs ?? this.now(), clientIdle(was?.clientIdle)));
    }
    const saved = startOptions.room;
    if (saved) {
      this.isListed = saved.isListed !== false;
      this.isOpen = saved.isOpen !== false;
      this.friendJoinsEnabled = saved.friendJoinsEnabled !== false;
      this.name = saved.name ?? null;
      this.labels = saved.labels ?? {};
      for (const id of saved.knownPlayerIds ?? []) this.known.add(id);
      for (const id of saved.reservedPlayerIds ?? []) this.reservedPlayerIds.add(id);
      this.setupData = saved.setupData ?? null;
      this.keepOut(saved.keptOut);
      for (const [id, expected] of Object.entries(saved.expected ?? {})) this.expected.set(id, expected);
      for (const [id, held] of Object.entries(saved.held ?? {})) if (!this.players.has(id)) this.held.set(id, held);
      for (const [id, party] of Object.entries(saved.parties ?? {})) if (party && typeof party.partyTagId === "string") this.parties.set(id, { partyTagId: party.partyTagId, isLeader: party.isLeader === true });
      for (const partyHold of saved.partyHolds ?? []) {
        if (partyHold && typeof partyHold.partyTagId === "string" && Number.isInteger(partyHold.seatCount) && partyHold.seatCount >= 2 && typeof partyHold.untilMs === "number") {
          this.partyHolds.set(partyHold.partyTagId, {
            partyTagId: partyHold.partyTagId,
            seatCount: Math.min(PARTY_MAXIMUM_MEMBER_COUNT, partyHold.seatCount),
            expectedPlayerIds: Array.isArray(partyHold.expectedPlayerIds) ? partyHold.expectedPlayerIds.filter((id): id is string => typeof id === "string") : null,
            untilMs: partyHold.untilMs,
          });
        }
      }
      // A room waking with its state keeps players whose connection dropped: they have no connection to be found by.
      if (startOptions.state !== undefined) {
        for (const [id, reconnecting] of Object.entries(saved.reconnecting ?? {})) {
          if (this.players.has(id)) continue;
          this.players.set(id, reconnecting.player);
          this.presence.set(id, newPresence(this.now(), {}));
          this.kept.set(id, "lost");
          this.reconnectUntilMs.set(id, reconnecting.untilMs);
        }
      }
      for (const [id, reason] of Object.entries(saved.kept ?? {})) if (this.players.has(id) && !this.kept.has(id) && reason !== "lost") this.kept.set(id, reason);
      this.lobbyRoomCode = saved.lobbyRoomCode ?? null;
      this.endsAt = saved.endsAt ?? null;
      this.isKept = saved.isKept === true;
      for (const [first, second] of saved.accountBlocks ?? []) this.accountBlocks.add(pairKey(first, second));
      for (const [blocker, blocked] of saved.sessionBlocks ?? []) this.sessionBlocks.add(blockKey(blocker, blocked));
      for (const [first, second] of saved.friendships ?? []) this.friendships.add(pairKey(first, second));
      for (const [id, settings] of Object.entries(saved.chatSettings ?? {})) this.chatSettings.set(id, savedChatSettings(settings));
      for (const [id, groupName] of Object.entries(saved.voiceGroups ?? {})) if (typeof groupName === "string") this.voiceGroups.set(id, groupName);
      for (const [id, speakerIds] of Object.entries(saved.heardSpeakers ?? {})) if (Array.isArray(speakerIds)) this.heardSpeakers.set(id, speakerIds.filter((speakerId) => typeof speakerId === "string"));
      if (typeof saved.heardSpeakerCount === "number") this.heardSpeakerCount = saved.heardSpeakerCount;
    } else if (startOptions.start) {
      const start = startOptions.start;
      this.isOpen = false;
      this.isListed = start.isListed;
      this.friendJoinsEnabled = start.friendJoinsEnabled !== false;
      this.name = start.name;
      this.labels = start.labels;
      for (const id of start.playerIds) {
        this.known.add(id);
        this.reservedPlayerIds.add(id);
      }
      this.setupData = start.setupData ?? null;
      this.keepOut(start.keptOut);
      this.lobbyRoomCode = start.lobbyRoomCode ?? null;
      this.isKept = start.isKept === true;
    }
    // A restarted room's players who aren't connected: in the match until leave() below makes them away, as a dropped connection does.
    const restoreInfo = startOptions.state !== undefined ? startOptions.restoreInfo : undefined;
    const lostPlayers = restoreInfo ? (startOptions.lostPlayers ?? []).filter((player) => !startOptions.players?.some((connected) => connected.id === player.id) && !this.held.has(player.id)) : [];
    for (const player of lostPlayers) {
      this.players.set(player.id, player);
      this.presence.set(player.id, newPresence(this.now(), {}));
      this.kept.delete(player.id);
      this.reconnectUntilMs.delete(player.id);
    }
    for (const player of this.players.values()) this.remember(player.id);
    // A room waking up: its players were told their blocks before it slept.
    for (const id of this.players.keys()) this.toldBlocks.set(id, JSON.stringify(this.blockedWith(id)));
    prepareCopyOnce(server, transport.findDataFile ?? NO_DATA_FILES);
    if (startOptions.state !== undefined) this.state = startOptions.state;
    else {
      if (typeof server.setup !== "function") throw noSetupError();
      const first = server.setup(this.setupData) as S | Promise<S>;
      if (isPromise(first)) {
        this.state = undefined as S;
        this.run(() => first, "setup");
      } else this.state = first;
    }
    const core = this;
    this.api = {
      roomCode: transport.roomCode,
      get players() {
        return [...core.players.values()];
      },
      get spectators() {
        return [...core.spectators.values()];
      },
      broadcast: (message, broadcastOptions) => {
        const checked = checks.checkBroadcast(message, broadcastOptions);
        this.deliver(
          this.audienceOf(checked.audience).filter((id) => id !== checked.exceptPlayerId),
          { text: JSON.stringify({ type: "message", data: message, fromPlayerId: checked.fromPlayerId } satisfies ServerMessage), messageType: messageTypeOf(message) },
          checked.delivery,
        );
      },
      send: (playerId, message, sendOptions) => {
        const checked = checks.checkSend(playerId, message, sendOptions);
        const text = JSON.stringify({ type: "message", data: message, fromPlayerId: checked.fromPlayerId } satisfies ServerMessage);
        if (this.isViewer(checked.playerId)) this.deliver([checked.playerId], { text, messageType: messageTypeOf(message) }, checked.delivery);
      },
      broadcastBytes: (bytes, broadcastOptions) => {
        const checked = checks.checkBroadcastBytes(bytes, broadcastOptions);
        this.deliver(this.audienceOf(checked.audience).filter((id) => id !== checked.exceptPlayerId), { frame: bytesFrame(checked.bytes, checked.fromPlayerId), messageType: BYTES_MESSAGE_TYPE }, checked.delivery);
      },
      sendBytes: (playerId, bytes, sendOptions) => {
        const checked = checks.checkSendBytes(playerId, bytes, sendOptions);
        if (this.isViewer(checked.playerId)) this.deliver([checked.playerId], { frame: bytesFrame(checked.bytes, checked.fromPlayerId), messageType: BYTES_MESSAGE_TYPE }, checked.delivery);
      },
      end: (message) => this.end(checks.checkEnd(message) ?? "The match is over.", "game"),
      get endsAt() {
        return core.endsAt;
      },
      get isListed() {
        return core.isListed;
      },
      setListed: (isListed) => this.settle({ isListed: Boolean(isListed) }),
      get isOpen() {
        return core.isOpen;
      },
      setOpen: (isOpen) => this.settle({ isOpen: Boolean(isOpen) }),
      get friendJoinsEnabled() {
        return core.friendJoinsEnabled;
      },
      setFriendJoinsEnabled: (isEnabled) => this.settle({ friendJoinsEnabled: Boolean(isEnabled) }),
      get isKept() {
        return core.isKept;
      },
      setKept: (isKept) => this.setKept(Boolean(isKept)),
      get name() {
        return core.name;
      },
      get labels() {
        return { ...core.labels };
      },
      setInfo: (nameAndLabels) => this.settle(checks.checkSetInfo(nameAndLabels)),
      reserve: (reserveOptions) => this.reserve(reserveOptions, null),
      kick: (playerId, kickOptions) => {
        const checked = checks.checkKick(playerId, kickOptions);
        this.kick(checked.playerId, { message: checked.message, keepOut: checked.isKeptOut });
      },
      setVoiceGroup: (playerId, groupName) => this.setVoiceGroup(checks.checkPlayerId(playerId, "room.setVoiceGroup"), checks.checkVoiceGroupName(groupName, "room.setVoiceGroup")),
      setHeardSpeakers: (listenerPlayerId, speakerPlayerIds) => this.setHeardSpeakers(checks.checkPlayerId(listenerPlayerId, "room.setHeardSpeakers"), checks.checkPlayerIds(speakerPlayerIds, "room.setHeardSpeakers")),
      setHeardSpeakerCount: (heardSpeakerCount) => this.setHeardSpeakerCount(checks.checkHeardSpeakerCount(heardSpeakerCount, "room.setHeardSpeakerCount")),
      moveTo: (toRoomCode, moveOptions) => this.moveTo(toRoomCode, moveOptions),
      sendToRoom: (toRoomCode, message) => {
        const reach = this.roomReachFor("room.sendToRoom");
        const checked = checks.checkSendToRoom(toRoomCode, message, transport.roomCode, "room.sendToRoom");
        this.limitRoomSends("room.sendToRoom");
        return reach.sendToRoom(checked.toRoomCode, checked.message);
      },
      sendToEveryRoom: (message, roomSelection) => {
        const reach = this.roomReachFor("room.sendToEveryRoom");
        const checked = checks.checkSendToEveryRoom(message, roomSelection, "room.sendToEveryRoom");
        this.limitRoomSends("room.sendToEveryRoom");
        return reach.sendToEveryRoom(checked.message, checked.labels);
      },
      listRooms: (roomSelection) => this.roomReachFor("room.listRooms").listRooms(checks.checkRoomSelection(roomSelection, "room.listRooms").labels),
      startTask: (taskName, taskData, taskOptions) => this.startTask(taskName, taskData, taskOptions),
      database: transport.database ?? NO_DATABASE,
      secrets: transport.secrets ?? NO_SECRETS,
      readDataFile: (path) => checks.readDataFile(path, transport.findDataFile ?? NO_DATA_FILES, "room.readDataFile"),
      verifyReceipt: transport.verifyReceipt ?? NO_RECEIPT_CHECK,
      grantAvatarItem: transport.grantAvatarItem ?? NO_AVATAR_ITEM_GRANTS,
      awardAchievement: transport.awardAchievement ?? NO_ACHIEVEMENT_AWARDS,
      hasBlockBetween: (firstPlayerId, secondPlayerId) => this.hasBlockBetween(firstPlayerId, secondPlayerId),
      areFriends: (firstPlayerId, secondPlayerId) => this.areFriends(firstPlayerId, secondPlayerId),
      partyOf: (playerId) => this.partyOf(playerId),
      pingDurationMs: (playerId) => this.presence.get(playerId)?.pingDurationMs ?? null,
      serverTimeMs: () => this.now(),
      awayReason: (playerId) => (this.players.has(playerId) ? (this.kept.get(playerId) ?? null) : null),
      applyVersionUpdate: () => {
        const versionAvailable = this.versionAvailable;
        if (this.versionUpdate) this.soon(() => this.transport.applyVersionUpdate?.());
        else if (versionAvailable) this.soon(() => this.transport.applyAvailableVersion?.({ ...versionAvailable }));
      },
    };
    // A game server in a sandbox picks the room code itself, since it tells the game at once.
    Object.defineProperty(this.api, RESERVE_WITH_ROOM_CODE, { value: (reserveOptions: ReserveOptions, newRoomCode: string) => this.reserve(reserveOptions, newRoomCode) });
    Object.defineProperty(this.api, PAIR_CHANGE_COUNT, { get: () => this.pairChangeCount });
    Object.defineProperty(this.api, STATE_SYNC, { value: { viewers: () => this.stateViewers(), send: (playerIds, frame) => this.sendStateFrom(playerIds, frame) } satisfies StateSyncHooks });
    this.taskServer = newServer(
      {
        database: this.api.database,
        secrets: this.api.secrets,
        verifyReceipt: this.api.verifyReceipt,
        findDataFile: transport.findDataFile,
        grantAvatarItem: transport.grantAvatarItem,
        awardAchievement: transport.awardAchievement,
      },
      transport.roomReach as ServerRoomReach | undefined,
    );
    this.canJoinRoom = readOnlyRoom(this.api, "canJoin");
    this.chatRoom = readOnlyRoom(this.api, "onChat");
    this.stateViewRoom = readOnlyRoom(this.api, "stateView");
    if (restoreInfo) this.restored(restoreInfo, lostPlayers, startOptions.plannedRestart ?? null, startOptions.room?.reconnecting ?? {});
    // Tasks the room was waiting on when it went: they run again, their onTaskDone after onRestored.
    for (const task of server.onTask ? (saved?.tasks ?? []) : []) this.keepTask(task);
    this.runTasks();
  }

  /**
   * The game server's copy started again under a room that never stopped (it went over its memory): every player is
   * still here, so only onRestored runs, with the state the room carried on from.
   */
  restartedCopy(restoreInfo: RestoreInfo): void {
    if (this.ended) return;
    this.run(() => this.server.onRestored?.(this.state, restoreInfo, this.api), "onRestored");
  }

  /**
   * A restarted room's players who aren't connected are away as lost, with the whole reconnectTimeoutSec
   * from now; then onRestored runs, and onAway for each. One whose connection had already dropped when the
   * room slept keeps the time it had left (savedReconnecting), so a room that sleeps and wakes while it waits
   * never gives them the whole time again and never waits forever; with none left, they leave as lost.
   */
  private restored(restoreInfo: RestoreInfo, lostPlayers: Player[], plannedRestart: PlannedRestart | null, savedReconnecting: Record<string, Reconnecting>): void {
    const reconnectTimeoutSec = this.server.reconnectTimeoutSec ?? ROOM_LIMITS.defaultReconnectTimeoutSec;
    // After a restart the room was told of, the players connected as it stopped are on their way back: a drop within the grace,
    // on the stay they had, so nobody hears they were gone and nothing either side sent is lost or sent twice.
    const nowMs = this.now();
    const droppedPlayers = lostPlayers.filter((player) => plannedRestart?.playerIds.includes(player.id));
    for (const player of droppedPlayers) {
      this.dropped.set(player.id, nowMs);
      const stay = plannedRestart!.stays[player.id];
      if (stay) this.resumes.set(player.id, { ...stay, frames: stay.frames.map((frame) => ({ ...frame, sentAtMs: nowMs })), sizeBytes: stay.frames.reduce((sizeBytes, frame) => sizeBytes + frame.sizeBytes, 0) });
    }
    const awayPlayers = lostPlayers.filter((player) => !droppedPlayers.includes(player));
    const untilMsOf = (playerId: string) => Math.min(nowMs + reconnectTimeoutSec * 1000, savedReconnecting[playerId]?.untilMs ?? Number.POSITIVE_INFINITY);
    for (const player of awayPlayers) {
      if (untilMsOf(player.id) <= nowMs) continue;
      this.kept.set(player.id, "lost");
      this.reconnectUntilMs.set(player.id, untilMsOf(player.id));
    }
    this.run(() => this.server.onRestored?.(this.state, restoreInfo, this.api), "onRestored");
    for (const player of awayPlayers) {
      // With reconnectTimeoutSec 0, they leave at once, as a dropped connection does.
      if (reconnectTimeoutSec === 0) this.leave(player.id, "lost");
      // Their time ran out while the room slept: out of the match with their seat held, as when it runs out awake.
      else if (untilMsOf(player.id) <= nowMs) this.loseNow(player);
      else if (this.server.onAway) this.run(() => this.server.onAway!(this.state, player, this.api, { reason: "lost" }), "onAway");
    }
    this.listingChanged = true;
    this.dirty = true;
    this.broadcastPlayers();
  }

  /**
   * What a room about to restart on purpose keeps beside its saved state: the players connected now, and each one's stay (its
   * counts, and the frames a comeback could still ask for), for the room that starts again (startOptions.plannedRestart). Read
   * once nothing more is sent or heard, so the counts are the instant the state was saved at.
   */
  plannedRestart(): PlannedRestart {
    const oldestKeptAtMs = this.now() - ROOM_TUNING.plannedRestartFrameAgeMs;
    const playerIds = [...this.players.keys()].filter((id) => !this.isLost(id));
    const stays: Record<string, SavedStay> = {};
    for (const id of playerIds) {
      const resume = this.resumes.get(id);
      if (!resume) continue;
      const frames = resume.frames.filter((frame) => frame.sentAtMs >= oldestKeptAtMs);
      const lastForgotten = resume.frames[resume.frames.length - frames.length - 1];
      stays[id] = {
        resumeNumber: resume.resumeNumber,
        sentFrameCount: resume.sentFrameCount,
        receivedFrameCount: resume.receivedFrameCount,
        forgottenFrameNumber: lastForgotten ? lastForgotten.frameNumber : resume.forgottenFrameNumber,
        frames: frames.map(({ frameNumber, sizeBytes, outgoing }) => ({ frameNumber, sizeBytes, outgoing })),
      };
    }
    return { playerIds, stays };
  }

  get saved(): SavedRoom {
    this.countHeldSeats();
    return {
      ...this.settings(),
      knownPlayerIds: [...this.known],
      ...(this.reservedPlayerIds.size ? { reservedPlayerIds: [...this.reservedPlayerIds] } : {}),
      ...(this.setupData !== null ? { setupData: this.setupData } : {}),
      ...(this.keptOut.size ? { keptOut: Object.fromEntries(this.keptOut) } : {}),
      ...(this.expected.size ? { expected: Object.fromEntries(this.expected) } : {}),
      ...(this.held.size ? { held: Object.fromEntries(this.held) } : {}),
      ...(this.kept.size ? { kept: Object.fromEntries(this.kept) } : {}),
      ...(this.partyHolds.size ? { partyHolds: [...this.partyHolds.values()] } : {}),
      ...(this.parties.size ? { parties: Object.fromEntries([...this.parties].filter(([id]) => this.known.has(id))) } : {}),
      ...(this.reconnectUntilMs.size || this.dropped.size ? { reconnecting: Object.fromEntries([...this.reconnectUntilMs, ...this.droppedUntilMs()].map(([id, untilMs]) => [id, { player: this.players.get(id)!, untilMs }])) } : {}),
      ...(this.lobbyRoomCode ? { lobbyRoomCode: this.lobbyRoomCode } : {}),
      ...(this.endsAt ? { endsAt: this.endsAt } : {}),
      ...(this.isKept ? { isKept: true } : {}),
      ...this.savedBlocks(),
      ...(this.chatSettings.size ? { chatSettings: Object.fromEntries([...this.chatSettings].filter(([id]) => this.known.has(id))) } : {}),
      ...(this.voiceGroups.size ? { voiceGroups: Object.fromEntries([...this.voiceGroups].filter(([id]) => this.known.has(id))) } : {}),
      ...(this.heardSpeakers.size ? { heardSpeakers: Object.fromEntries([...this.heardSpeakers].filter(([id]) => this.known.has(id)).map(([id, speakerIds]) => [id, [...speakerIds]])) } : {}),
      ...(this.heardSpeakerCount !== VOICE_ROOM_LIMITS.defaultHeardSpeakerCount ? { heardSpeakerCount: this.heardSpeakerCount } : {}),
      ...(this.tasks.size ? { tasks: [...this.tasks.values()].map(({ task }) => task) } : {}),
    };
  }

  /**
   * The room to save beside a state taken at stateTakenAtMs, somewhere else than here (a sandboxed real-time game server's): tasks
   * whose onTaskDone that state may have missed are saved as if they still ran.
   */
  savedWithStateOf(stateTakenAtMs: number): SavedRoom {
    const missedTasks = this.doneTasks.filter((done) => done.doneAtMs >= stateTakenAtMs).map(({ finishedTask: { id, name, playerId, taskData } }) => ({ id, name, playerId, taskData }));
    const { saved } = this;
    return missedTasks.length ? { ...saved, tasks: [...missedTasks, ...(saved.tasks ?? [])] } : saved;
  }

  /** The blocks worth keeping while the room sleeps: those between players it still remembers. */
  private savedBlocks(): Pick<SavedRoom, "accountBlocks" | "sessionBlocks" | "friendships"> {
    const remembered = (key: string) => key.split(" ").every((id) => this.known.has(id));
    const accountBlocks = [...this.accountBlocks].filter(remembered).map((key) => key.split(" ") as [string, string]);
    const sessionBlocks = [...this.sessionBlocks].filter(remembered).map((key) => key.split(" ") as [string, string]);
    const friendships = [...this.friendships].filter(remembered).map((key) => key.split(" ") as [string, string]);
    return { ...(accountBlocks.length ? { accountBlocks } : {}), ...(sessionBlocks.length ? { sessionBlocks } : {}), ...(friendships.length ? { friendships } : {}) };
  }

  /** A player's party, as their account was when they joined; never kept past the room's players. */
  partyOf(playerId: string): PlayerParty | null {
    return this.known.has(playerId) ? (this.parties.get(playerId) ?? null) : null;
  }

  /** The party a player came in (Zaisma's own record, or their pass on your own server), or null. Call before join. */
  setParty(playerId: string, party: PlayerParty | null): void {
    if (party) this.parties.set(playerId, { partyTagId: party.partyTagId, isLeader: party.isLeader });
    else this.parties.delete(playerId);
  }

  /** Whether two players are friends, from their accounts as the later of them joined. */
  areFriends(firstPlayerId: string, secondPlayerId: string): boolean {
    return firstPlayerId !== secondPlayerId && this.friendships.has(pairKey(firstPlayerId, secondPlayerId));
  }

  /**
   * A player's friends among the others this room remembers, from their accounts, as the room found them
   * as the player joined (Zaisma's own record, or the passes on your own server): they replace what the
   * room knew of that player's, so a friend removed since is gone. Call before join.
   */
  setFriends(playerId: string, friendPlayerIds: readonly string[]): void {
    let isChanged = false;
    for (const key of [...this.friendships]) {
      if (!key.split(" ").includes(playerId)) continue;
      this.friendships.delete(key);
      isChanged = true;
    }
    for (const otherPlayerId of friendPlayerIds) {
      if (otherPlayerId === playerId) continue;
      this.friendships.add(pairKey(playerId, otherPlayerId));
      isChanged = true;
    }
    if (!isChanged) return;
    this.dirty = true;
    this.pairChangeCount++;
  }

  /** A player's chat settings from their pass, before join (chatSettingsOf): null for a spectator, who reads and hears nobody. */
  setChatSettings(playerId: string, settings: PlayerChatSettings | null): void {
    if (settings) this.chatSettings.set(playerId, { sending: settings.sending, reading: settings.reading, chatGroupId: settings.chatGroupId, networkSeal: settings.networkSeal, ...(settings.voiceSending && settings.voiceHearing ? { voiceSending: settings.voiceSending, voiceHearing: settings.voiceHearing } : {}) });
    else if (!this.chatSettings.delete(playerId)) return;
    this.dirty = true;
    this.transport.voiceRulesChanged?.();
  }

  /** Whether a player can send chat at all: an account whose chat isn't stopped, with a chat group. */
  canChat(playerId: string): boolean {
    const settings = this.chatSettings.get(playerId);
    return settings !== undefined && settings.sending !== "nobody" && settings.chatGroupId !== null;
  }

  /** A player's sealed network from their pass, for Zaisma's witness rule: null for a guest, a player from outside Zaisma or an older pass. */
  networkSealOf(playerId: string): string | null {
    return this.chatSettings.get(playerId)?.networkSeal ?? null;
  }

  /**
   * Whether one player's chat may reach another, canChat's rule on passes (pass.ts), sender to reader: no block
   * either way, the reader reads chat, and the sender's choice takes the reader in (everyone; the same chat group;
   * a friend in it). Zaisma's chat check stops what would reach an under-18 account without witnesses.
   */
  private mayChat(senderPlayerId: string, receiverPlayerId: string): boolean {
    if (senderPlayerId === receiverPlayerId || !this.canChat(senderPlayerId) || this.hasBlockBetween(senderPlayerId, receiverPlayerId)) return false;
    return this.isWithinReach(senderPlayerId, receiverPlayerId, "chat");
  }

  /**
   * Whether the sender's choice takes the receiver in, and the receiver reads (or hears) them: the sender needs a chat
   * group; a receiver without one (a guest) is in no group and nobody's friend, so only Everyone reaches them.
   */
  private isWithinReach(senderPlayerId: string, receiverPlayerId: string, medium: "chat" | "voice"): boolean {
    const sender = this.chatSettings.get(senderPlayerId);
    const receiver = this.chatSettings.get(receiverPlayerId);
    if (!sender || !receiver || sender.chatGroupId === null) return false;
    const other = { isSameChatGroup: receiver.chatGroupId !== null && sender.chatGroupId === receiver.chatGroupId, isFriend: receiver.chatGroupId !== null && this.areFriends(senderPlayerId, receiverPlayerId) };
    const sending = medium === "voice" ? (sender.voiceSending ?? sender.sending) : sender.sending;
    const reading = medium === "voice" ? (receiver.voiceHearing ?? receiver.reading) : receiver.reading;
    return isWithinChatReach(sending, other) && isWithinChatReach(reading, other);
  }

  /**
   * Whether one player's voice may reach another, mayChat's rule over the voice choices, speaker to listener: both in
   * the match, no block either way, the listener hears voice, and the speaker's choice takes the listener in. The voice
   * rules (groups, heard speakers) and Zaisma's witness rule apply on top (voicePulls).
   */
  mayVoice(speakerPlayerId: string, listenerPlayerId: string): boolean {
    if (speakerPlayerId === listenerPlayerId || !this.players.has(speakerPlayerId) || !this.players.has(listenerPlayerId) || this.hasBlockBetween(speakerPlayerId, listenerPlayerId)) return false;
    return this.isWithinReach(speakerPlayerId, listenerPlayerId, "voice");
  }

  /** Whether a player can talk at all: an account whose voice reaches someone. */
  canTalk(playerId: string): boolean {
    const settings = this.chatSettings.get(playerId);
    return settings !== undefined && (settings.voiceSending ?? settings.sending) !== "nobody" && settings.chatGroupId !== null;
  }

  /** The game server's voice rules: groups, heard speakers and how many voices each player hears at once. */
  voiceRules(): { voiceGroupOf: Map<string, string | null>; heardSpeakerIdsOf: Map<string, readonly string[] | null>; heardSpeakerCount: number } {
    return { voiceGroupOf: new Map(this.voiceGroups), heardSpeakerIdsOf: new Map(this.heardSpeakers), heardSpeakerCount: this.heardSpeakerCount };
  }

  private setVoiceGroup(playerId: string, groupName: string | null): void {
    if (groupName === null ? !this.voiceGroups.delete(playerId) : this.voiceGroups.get(playerId) === groupName) return;
    if (groupName !== null) this.voiceGroups.set(playerId, groupName);
    this.dirty = true;
    this.transport.voiceRulesChanged?.();
  }

  private setHeardSpeakers(listenerPlayerId: string, speakerPlayerIds: readonly string[] | null): void {
    if (speakerPlayerIds === null) {
      if (!this.heardSpeakers.delete(listenerPlayerId)) return;
    } else this.heardSpeakers.set(listenerPlayerId, [...new Set(speakerPlayerIds)]);
    this.dirty = true;
    this.transport.voiceRulesChanged?.();
  }

  private setHeardSpeakerCount(heardSpeakerCount: number): void {
    if (this.heardSpeakerCount === heardSpeakerCount) return;
    this.heardSpeakerCount = heardSpeakerCount;
    this.dirty = true;
    this.transport.voiceRulesChanged?.();
  }

  /** Who a player's chat may reach: the players in the match (or those of toPlayerIds in it), never spectators, kept only where they may chat. */
  chatReceivers(senderPlayerId: string, toPlayerIds?: readonly string[]): string[] {
    const asked = toPlayerIds ? [...new Set(toPlayerIds)].filter((id) => this.players.has(id)) : [...this.players.keys()];
    return asked.filter((id) => this.mayChat(senderPlayerId, id));
  }

  /**
   * A chat message from a player (readChatMessage), checked by the room: the sender, the text, their pace,
   * then the game server's onChat with the players their game sent it to. When it goes no further the room
   * answers the sender itself (an error, or chat_stopped with stopped_by_game) and this is null. Otherwise
   * it's the text, who may read it (chatReceivers, which may be nobody) and the sender's last messages, for
   * the host to run Zaisma's filter and then deliverChat or stopChat.
   */
  async startChat(playerId: string, chat: ChatClientMessage): Promise<{ text: string; receiverPlayerIds: string[]; recentTexts: string[] } | null> {
    const refuse = (code: RoomErrorCode) => {
      this.sendText(playerId, errorMessage(code, undefined, { chatNumber: chat.chatNumber }));
      return null;
    };
    // Spectators send nothing, chat included; limited like anyone's messages, so refusing them costs little.
    if (this.spectators.has(playerId)) return refuse(this.ended ? "ended" : this.take(playerId) ? "spectator_cannot_send" : "too_fast");
    const player = this.players.get(playerId);
    if (!player || this.ended) return refuse("ended");
    this.messageCount++;
    this.countTraffic("inbound", CHAT_MESSAGE_TYPE, 1, chat.sizeBytes);
    // Counted against the room's 30 a second like any message, then chat's own pace below.
    if (!this.take(playerId)) return refuse("too_fast");
    const isPlayerIdList = chat.toPlayerIds === undefined || (Array.isArray(chat.toPlayerIds) && chat.toPlayerIds.length <= this.maximumPlayerCount && chat.toPlayerIds.every((id) => typeof id === "string"));
    if (typeof chat.text !== "string" || !isPlayerIdList) return refuse("bad_message");
    if (!this.canChat(playerId)) return refuse("chat_not_allowed");
    if (!chat.text.trim()) return refuse("chat_empty");
    if (chat.text.length > CHAT_CHECK_LIMITS.maximumMessageCharacterCount) return refuse("chat_too_long");
    if (!this.takeChat(playerId)) return refuse("chat_too_fast");
    const presence = this.presence.get(playerId);
    if (presence) presence.seenAtMs = this.now();
    const toPlayerIds = (chat.toPlayerIds === undefined ? [...this.players.keys()] : [...new Set(chat.toPlayerIds as string[])]).filter((id) => id !== playerId && this.players.has(id));
    let askedPlayerIds = toPlayerIds;
    if (this.server.onChat) {
      await this.settled();
      let answer: unknown;
      try {
        answer = await this.server.onChat(this.state, player, this.chatRoom, { text: chat.text, toPlayerIds: [...toPlayerIds] });
      } catch (error) {
        this.gameServerFailed(error);
        answer = false;
      }
      const read = readChatAnswer(answer);
      if ("mistake" in read) this.gameServerFailed(read.mistake);
      if ("mistake" in read || !read.isAllowed) {
        this.stopChat(playerId, chat.chatNumber, "stopped_by_game", STOPPED_BY_GAME_MESSAGE);
        return null;
      }
      if (read.toPlayerIds) askedPlayerIds = toPlayerIds.filter((id) => read.toPlayerIds!.includes(id));
    }
    const recentTexts = this.recentChatTexts(playerId);
    this.rememberChat(playerId, chat.text);
    return { text: chat.text, receiverPlayerIds: this.chatReceivers(playerId, askedPlayerIds), recentTexts };
  }

  /**
   * Send a chat message Zaisma's filter let through to its receivers, and tell the sender it went
   * (chat_sent), even when it reached nobody: the sender never learns who can't read them. With isEveryReaderNeeded
   * (Zaisma counted witnesses among them) it sends nothing and answers false when any of them can't read it now, except
   * guestReaderPlayerIds: guests are never witnesses, so one who left meanwhile doesn't stop it.
   */
  deliverChat(senderPlayerId: string, chatNumber: number, receiverPlayerIds: readonly string[], chat: { text: string; hasSwearing: boolean; hasSlur: boolean }, options: { isEveryReaderNeeded?: boolean; guestReaderPlayerIds?: readonly string[] } = {}): boolean {
    const sentAt = new Date(this.now()).toISOString();
    // Players who left, or blocked the sender, while the filter looked get nothing.
    const receivers = receiverPlayerIds.filter((id) => this.players.has(id) && this.mayChat(senderPlayerId, id));
    // A message Zaisma let through only for the witnesses it counted doesn't go to fewer: the host stops it instead.
    if (options.isEveryReaderNeeded && receiverPlayerIds.some((id) => !receivers.includes(id) && !options.guestReaderPlayerIds?.includes(id))) return false;
    if (receivers.length) this.sendEach(receivers, JSON.stringify({ type: "chat", fromPlayerId: senderPlayerId, text: chat.text, hasSwearing: chat.hasSwearing, hasSlur: chat.hasSlur, sentAt } satisfies ServerMessage), CHAT_MESSAGE_TYPE);
    this.sendText(senderPlayerId, JSON.stringify({ type: "chat_sent", chatNumber, sentAt } satisfies ServerMessage));
    return true;
  }

  /**
   * A player started or stopped typing a chat message (room.setTyping): the players their chat could reach right now
   * hear so (chatReceivers: choices, groups and blocks, or those of toPlayerIds among them), and nobody else. It carries
   * no text, so the filter has nothing to read, and the game server isn't asked: a room that narrows chat in onChat
   * narrows typing with toPlayerIds in its game. Counted against the room's message limit like any message.
   */
  private typingTold(playerId: string, message: Record<string, unknown>): RoomErrorCode | null {
    if (typeof message.isTyping !== "boolean") return "bad_message";
    if (!this.canChat(playerId)) return "chat_not_allowed";
    const toPlayerIds = Array.isArray(message.toPlayerIds) ? (message.toPlayerIds as string[]) : undefined;
    const receivers = this.chatReceivers(playerId, toPlayerIds).filter((id) => id !== playerId);
    if (receivers.length) this.sendEach(receivers, JSON.stringify({ type: "typing", fromPlayerId: playerId, isTyping: message.isTyping } satisfies ServerMessage), CHAT_MESSAGE_TYPE);
    return null;
  }

  /** Tell the sender their chat message was stopped: reason is the filter's, or stopped_by_game; message is what they see. */
  stopChat(senderPlayerId: string, chatNumber: number, reason: string, message: string): void {
    this.sendText(senderPlayerId, JSON.stringify({ type: "chat_stopped", chatNumber, reason, message } satisfies ServerMessage));
  }

  /** A player's chat messages from the last CHAT_CHECK_LIMITS.recentTextDurationMs, oldest first, up to recentTextCount. */
  recentChatTexts(playerId: string): string[] {
    const nowMs = this.now();
    return (this.recentChats.get(playerId) ?? []).filter((sent) => nowMs - sent.sentAtMs < CHAT_CHECK_LIMITS.recentTextDurationMs).map((sent) => sent.text);
  }

  private rememberChat(playerId: string, text: string): void {
    const nowMs = this.now();
    const recent = (this.recentChats.get(playerId) ?? []).filter((sent) => nowMs - sent.sentAtMs < CHAT_CHECK_LIMITS.recentTextDurationMs);
    recent.push({ text, sentAtMs: nowMs });
    this.recentChats.set(playerId, recent.slice(-CHAT_CHECK_LIMITS.recentTextCount));
  }

  /** Whether a player may send another chat message: CHAT_ROOM_LIMITS.maximumChatMessageCount in any chatWindowDurationMs. */
  private takeChat(playerId: string): boolean {
    const nowMs = this.now();
    const sentAtMs = (this.chatSentAtMs.get(playerId) ?? []).filter((atMs) => nowMs - atMs < CHAT_ROOM_LIMITS.chatWindowDurationMs);
    const isTaken = sentAtMs.length < CHAT_ROOM_LIMITS.maximumChatMessageCount;
    if (isTaken) sentAtMs.push(nowMs);
    this.chatSentAtMs.set(playerId, sentAtMs);
    return isTaken;
  }

  /** Whether two players have a block between them, either way: from their accounts, or one a player's game said it made. */
  hasBlockBetween(firstPlayerId: string, secondPlayerId: string): boolean {
    if (firstPlayerId === secondPlayerId) return false;
    return this.accountBlocks.has(pairKey(firstPlayerId, secondPlayerId)) || this.sessionBlocks.has(blockKey(firstPlayerId, secondPlayerId)) || this.sessionBlocks.has(blockKey(secondPlayerId, firstPlayerId));
  }

  /**
   * The blocks between a player and the others this room remembers, from their accounts, as the room
   * found them as the player joined (Zaisma's own record, or the passes on your own server): they replace
   * what the room knew of that player's, so a block taken back since is gone. Call before join.
   */
  setAccountBlocks(playerId: string, blockPlayerIds: readonly string[]): void {
    let isChanged = false;
    for (const key of [...this.accountBlocks]) {
      if (!key.split(" ").includes(playerId)) continue;
      this.accountBlocks.delete(key);
      isChanged = true;
    }
    for (const otherPlayerId of blockPlayerIds) {
      if (otherPlayerId === playerId) continue;
      this.accountBlocks.add(pairKey(playerId, otherPlayerId));
      isChanged = true;
    }
    if (!isChanged) return;
    this.dirty = true;
    this.listingChanged = true;
    this.pairChangeCount++;
    this.transport.voiceRulesChanged?.();
  }

  /** The players in the room this one has a block with, either way. */
  private blockedWith(playerId: string): string[] {
    return [...this.players.keys()].filter((otherPlayerId) => this.hasBlockBetween(playerId, otherPlayerId));
  }

  /** Tell each player the players in the room they have a block with, when that changed. */
  private tellBlocks(): void {
    for (const id of this.players.keys()) {
      const playerIds = this.blockedWith(id);
      const told = JSON.stringify(playerIds);
      if ((this.toldBlocks.get(id) ?? "[]") === told) continue;
      this.toldBlocks.set(id, told);
      this.sendText(id, JSON.stringify({ type: "blocks", playerIds } satisfies ServerMessage));
    }
  }

  /** A player's game blocked a player in the room (a guest's block, or one just made), or took one back. */
  private sessionBlock(playerId: string, message: Record<string, unknown>, isBlocking: boolean): RoomErrorCode | null {
    const otherPlayerId = message.playerId;
    if (typeof otherPlayerId !== "string" || otherPlayerId === playerId || !this.known.has(otherPlayerId)) return "bad_message";
    const key = blockKey(playerId, otherPlayerId);
    if (isBlocking === this.sessionBlocks.has(key)) return null;
    if (isBlocking) this.sessionBlocks.add(key);
    else this.sessionBlocks.delete(key);
    this.pairChangeCount++;
    this.dirty = true;
    this.listingChanged = true;
    this.tellBlocks();
    this.transport.voiceRulesChanged?.();
    return null;
  }

  /**
   * A player's game page just sent another player here a friend request, or accepted theirs: the room tells that player's game to have their page look now, rather than at its next check-in.
   * Zaisma's record is the request; this says only "look", never who it's from, so a lying client gains nothing.
   */
  private friendRequestTold(playerId: string, message: Record<string, unknown>): RoomErrorCode | null {
    const otherPlayerId = message.playerId;
    if (typeof otherPlayerId !== "string" || otherPlayerId === playerId || !this.players.has(otherPlayerId)) return "bad_message";
    if (this.hasBlockBetween(playerId, otherPlayerId)) return null;
    this.sendText(otherPlayerId, JSON.stringify({ type: "friend_request" } satisfies ServerMessage));
    return null;
  }

  /** Players in the match who haven't walked away: what room lists and "playing now" count. */
  get playingCount(): number {
    return this.players.size - this.kept.size;
  }

  /**
   * Seats the room holds for players on their way (room.moveTo) and for players out of the match for now,
   * and the seats of players it keeps (dropped, or kept by onAway), who are in players but not in
   * playingCount: playingCount + heldSeatCount is exactly what door() counts, so a room list never offers a seat the door refuses.
   */
  get heldSeatCount(): number {
    return this.countHeldSeats() + this.kept.size;
  }

  /** How many game server handlers this room has started. */
  get handlerStartCount(): number {
    return this.startedCount;
  }

  /** Whether every handler this room started has finished: false while one waits on its database, say. settled() resolves once it's so. */
  get isSettled(): boolean {
    return this.waitingCount === 0 && this.purchaseDeliveries.size === 0;
  }

  /** Whether the game server only queues players' input for its next call (a real-time game in a sandbox), so input starts no handler. */
  get queuesInput(): boolean {
    return (this.server as { [QUEUES_INPUT]?: boolean })[QUEUES_INPUT] === true;
  }

  /** How many of the game's rooms a player may sit in at once (the option, or one). */
  get maximumRoomCountPerPlayer(): number {
    return this.server.maximumRoomCountPerPlayer ?? ROOM_LIMITS.defaultMaximumRoomCountPerPlayer;
  }

  /** How many of the game's rooms share one copy of its game server on Zaisma (the option, or four). */
  get maximumRoomCountPerCopy(): number {
    return this.server.maximumRoomCountPerCopy ?? ROOM_LIMITS.defaultMaximumRoomCountPerCopy;
  }

  /** Whether a player comes here because the game sent them (room.moveTo) or reserved this room for them: their seat elsewhere stays. */
  isArrivingByMove(playerId: string): boolean {
    return this.seat(playerId) !== null || this.reservedPlayerIds.has(playerId);
  }

  /**
   * Resolves once every handler started so far has finished, and the work they scheduled themselves
   * (a kicked player's onLeave, purchase hand-overs), not the ticks and messages queued after the call:
   * a ticking room whose game server takes longer than a tick never goes idle. At once for game servers that answer at once.
   */
  async settled(): Promise<void> {
    let horizonLinkIndex = this.linkCount;
    const waited = new Set<Promise<void>>();
    const tail = this.queue;
    for (;;) {
      if (this.purchaseDeliveries.size) await Promise.all([...this.purchaseDeliveries]);
      const links: Promise<void>[] = [];
      if (tail && !waited.has(tail)) links.push(tail);
      for (const followUp of this.followUps) {
        if (followUp.parentLinkIndex > horizonLinkIndex || waited.has(followUp.link)) continue;
        links.push(followUp.link);
        horizonLinkIndex = Math.max(horizonLinkIndex, followUp.linkIndex);
      }
      if (!links.length) {
        if (!this.purchaseDeliveries.size) return;
        continue;
      }
      for (const link of links) waited.add(link);
      await Promise.all(links);
    }
  }

  get ticking(): boolean {
    return this.server.ticksPerSec !== undefined;
  }

  /** How many are watching. */
  get spectatorCount(): number {
    return this.spectators.size;
  }

  /**
   * Whether a player may come in: the room's own rules (over, kept out, closed, full), then the game
   * server's canJoin with the join data the player brought. Call before join; join checks the room's rules again.
   * admitOptions.isSpectator: they come to watch, which a closed or full room still takes (spectatorDoor).
   */
  async admit(player: Player, joinData: unknown = null, admitOptions: { isSpectator?: boolean } = {}): Promise<Admission> {
    if (admitOptions.isSpectator) {
      const spectatorDoor = this.spectatorDoor(player.id);
      if (spectatorDoor) return spectatorDoor;
      // A spectator reconnecting doesn't ask again.
      return this.spectators.has(player.id) ? { isAllowed: true } : this.ask(player, joinData, WATCHING);
    }
    const door = this.door(player.id);
    if (door) return door;
    // Players already in, players another room sent (asked when it sent them) and players coming back to a held seat don't ask again.
    if (this.players.has(player.id) || this.seat(player.id) || this.holding(player.id)) return { isAllowed: true };
    return this.ask(player, joinData, NOBODY_JOINED);
  }

  /** The game server's canJoin, then the room's rules again, since things may change while it decides. */
  private async ask(player: Player, joinData: unknown, joinInfo: JoinInfo): Promise<Admission> {
    const isMoving = joinInfo.fromRoomCode !== null;
    const door = () => (joinInfo.isSpectator ? this.spectatorDoor(player.id) : this.door(player.id, isMoving));
    if (!this.server.canJoin) return door() ?? { isAllowed: true };
    await this.settled();
    let answer: unknown;
    try {
      answer = await this.server.canJoin(this.state, player, this.canJoinRoom, joinData, joinInfo);
    } catch (error) {
      this.gameServerFailed(error);
      return { isAllowed: false, code: "refused" };
    }
    const read = readJoinAnswer(answer);
    if ("mistake" in read) {
      this.gameServerFailed(read.mistake);
      return { isAllowed: false, code: "refused" };
    }
    if (!read.isAllowed) {
      const message = checks.tidy(read.refusalMessage, ROOM_LIMITS.maximumRefusalMessageCharacterCount);
      return { isAllowed: false, code: "refused", ...(message ? { message } : {}) };
    }
    return door() ?? { isAllowed: true };
  }

  /**
   * The room's own rules for a player coming in, or null if they may. A player already in may always
   * come back, and a player another room sent, or whose seat is held, has a seat. isMoving: the game is
   * sending this player from another room, which a closed room still takes (closed keeps out
   * strangers, not the game).
   */
  private door(id: string, isMoving = false): Admission | null {
    if (this.ended) return { isAllowed: false, code: "ended" };
    const keptOutMessage = this.keptOut.get(id);
    if (keptOutMessage !== undefined) return { isAllowed: false, code: "kept_out", message: keptOutMessage };
    if (this.players.has(id) || this.seat(id) || this.holding(id)) return null;
    if (!isMoving && !this.isOpen && !this.known.has(id)) return { isAllowed: false, code: "room_closed" };
    if (!this.hasPartySeatForPlayer(id) && this.players.size + this.countHeldSeats() >= this.maximumPlayerCount) return { isAllowed: false, code: "room_full" };
    return null;
  }

  /**
   * The room's own rules for a spectator coming in, or null if they may: a match that's over, and a player
   * kept out, keep them out, and so does a full audience; a closed or full room doesn't, since watching a
   * match under way is the point. A player in the match can't watch it too.
   */
  private spectatorDoor(id: string): Admission | null {
    if (this.ended) return { isAllowed: false, code: "ended" };
    const keptOutMessage = this.keptOut.get(id);
    if (keptOutMessage !== undefined) return { isAllowed: false, code: "kept_out", message: keptOutMessage };
    if (this.players.has(id)) return { isAllowed: false, code: "already_playing" };
    if (this.spectators.has(id)) return null;
    if (this.spectators.size >= this.maximumSpectatorCount) return { isAllowed: false, code: "spectators_full" };
    return null;
  }

  /** Whether a player has a place in the match right now: they're in it (connected or not), or their seat is held. A room takes their pass even past its date (verifyPassAtRoom). */
  hasPlaceFor(id: string): boolean {
    return this.players.has(id) || this.holding(id) !== null;
  }

  /** Whether this room is holding a place for a player: they've been in it, another room is sending them, or their seat is held. */
  expects(id: string): boolean {
    return this.known.has(id) || this.seat(id) !== null || this.holding(id) !== null;
  }

  /** The seat held for a player out of the match, if it hasn't run out. */
  private holding(id: string): Held | null {
    const held = this.held.get(id);
    if (held && held.untilMs > this.now()) return held;
    if (held) {
      this.held.delete(id);
      this.listingChanged = true;
      this.dirty = true;
    }
    return null;
  }

  /** The seat held for a player another room is sending, if it hasn't run out. */
  private seat(id: string): Expected | null {
    const expected = this.expected.get(id);
    if (expected && expected.untilMs > this.now()) return expected;
    if (expected) {
      this.expected.delete(id);
      this.listingChanged = true;
      this.dirty = true;
    }
    return null;
  }

  /** Whether this room is holding a party seat for this player right now. */
  hasPartySeatForPlayer(playerId: string): boolean {
    const partyTagId = this.parties.get(playerId)?.partyTagId ?? null;
    if (partyTagId) {
      const hold = this.activePartyHold(partyTagId);
      if (hold && this.remainingPartyHoldSeatCount(hold) > 0) return true;
    }
    for (const hold of [...this.partyHolds.values()]) {
      const active = this.activePartyHold(hold.partyTagId);
      if (active && active.expectedPlayerIds?.includes(playerId) && this.remainingPartyHoldSeatCount(active) > 0) return true;
    }
    return false;
  }

  /**
   * Whether this room has enough capacity right now to seat a party of seatCount together without
   * splitting it. Used by quickJoin before seating the first arriving member.
   */
  canFitPartyJoin(playerId: string, partyTagId: string, seatCount: number): boolean {
    if (this.ended) return false;
    if (this.players.has(playerId)) return true;
    const effectiveSeatCount = Math.max(1, Math.min(PARTY_MAXIMUM_MEMBER_COUNT, Math.floor(seatCount), this.maximumPlayerCount));
    const alreadySeatedPartyCount = this.seatedCountForParty(partyTagId);
    const existingHold = this.activePartyHold(partyTagId);
    const currentlyHeldPartySeatCount = existingHold ? this.remainingPartyHoldSeatCount(existingHold) : 0;
    const targetPartySeatCount = Math.max(alreadySeatedPartyCount + 1, effectiveSeatCount, existingHold?.seatCount ?? 0);
    const alreadyOccupiedPartySeatCount = alreadySeatedPartyCount + currentlyHeldPartySeatCount;
    const hasPersonalHold = this.seat(playerId) !== null || this.holding(playerId) !== null;
    const extraNeededSeatCount = Math.max(0, targetPartySeatCount - alreadyOccupiedPartySeatCount - (hasPersonalHold ? 1 : 0));
    return this.players.size + this.countHeldSeats() + extraNeededSeatCount <= this.maximumPlayerCount;
  }

  /**
   * Reserves remaining seats for a party's other members for PARTY_SEAT_HOLD_DURATION_MS so strangers
   * cannot take them while friends join. Clamped to free capacity and dropped automatically once all
   * members are seated, all seated members leave, or the hold expires.
   */
  reservePartySeats(options: { partyTagId: string; seatCount: number; expectedPlayerIds?: readonly string[] | null; durationMs?: number }): void {
    const { partyTagId } = options;
    if (!partyTagId || this.ended) return;
    const requestedSeatCount = Math.max(1, Math.min(PARTY_MAXIMUM_MEMBER_COUNT, Math.floor(options.seatCount)));
    const alreadySeatedPartyCount = this.seatedCountForParty(partyTagId);
    if (requestedSeatCount <= alreadySeatedPartyCount) {
      if (this.partyHolds.delete(partyTagId)) {
        this.listingChanged = true;
        this.dirty = true;
      }
      return;
    }
    const existing = this.activePartyHold(partyTagId);
    const currentlyHeldPartySeatCount = existing ? this.remainingPartyHoldSeatCount(existing) : 0;
    const availableNonPartySeatCount = Math.max(0, this.maximumPlayerCount - (this.players.size + this.countHeldSeats() - currentlyHeldPartySeatCount));
    const maximumReachableSeatCount = Math.min(this.maximumPlayerCount, alreadySeatedPartyCount + availableNonPartySeatCount);
    const clampedSeatCount = Math.min(requestedSeatCount, maximumReachableSeatCount);
    if (clampedSeatCount <= alreadySeatedPartyCount) return;
    const durationMs = Math.max(1000, Math.min(60_000, Math.floor(options.durationMs ?? PARTY_SEAT_HOLD_DURATION_MS)));
    const untilMs = Math.max(existing?.untilMs ?? 0, this.now() + durationMs);
    const expectedPlayerIds = options.expectedPlayerIds ? [...new Set(options.expectedPlayerIds)].slice(0, PARTY_MAXIMUM_MEMBER_COUNT) : (existing?.expectedPlayerIds ?? null);
    this.partyHolds.set(partyTagId, {
      partyTagId,
      seatCount: Math.max(existing?.seatCount ?? 0, clampedSeatCount),
      expectedPlayerIds,
      untilMs,
    });
    this.listingChanged = true;
    this.dirty = true;
  }

  /** Number of currently seated players in the room who belong to this party. */
  private seatedCountForParty(partyTagId: string): number {
    let seatedCount = 0;
    for (const playerId of this.players.keys()) {
      if (this.parties.get(playerId)?.partyTagId === partyTagId) seatedCount++;
    }
    return seatedCount;
  }

  /** Remaining unseated seats held by one party hold (never double-counting players already expected/held). */
  private remainingPartyHoldSeatCount(hold: PartySeatHold): number {
    let accountedCount = this.seatedCountForParty(hold.partyTagId);
    if (hold.expectedPlayerIds) {
      for (const expectedId of hold.expectedPlayerIds) {
        if (!this.players.has(expectedId) && (this.expected.has(expectedId) || this.held.has(expectedId))) accountedCount++;
      }
    }
    return Math.max(0, hold.seatCount - accountedCount);
  }

  /** Returns an active party hold if not expired and still needing seats; drops it otherwise. */
  private activePartyHold(partyTagId: string): PartySeatHold | null {
    const hold = this.partyHolds.get(partyTagId);
    if (!hold) return null;
    if (hold.untilMs <= this.now() || this.remainingPartyHoldSeatCount(hold) <= 0) {
      this.partyHolds.delete(partyTagId);
      this.listingChanged = true;
      this.dirty = true;
      return null;
    }
    return hold;
  }

  /** Seats held for players other rooms are sending, players out of the match, and party members on their way, dropping those that ran out. */
  private countHeldSeats(): number {
    let heldSeatCount = 0;
    for (const id of [...this.expected.keys()]) if (!this.players.has(id) && this.seat(id)) heldSeatCount++;
    for (const id of [...this.held.keys()]) if (this.holding(id)) heldSeatCount++;
    for (const partyTagId of [...this.partyHolds.keys()]) {
      const hold = this.activePartyHold(partyTagId);
      if (hold) heldSeatCount += this.remainingPartyHoldSeatCount(hold);
    }
    return heldSeatCount;
  }

  /**
   * Another room of the game wants to send players here (its room.moveTo). Each is checked like a
   * newcomer, with the room's rules and canJoin given the sending room's join data; those taken get a
   * seat for a minute. Says who was taken and who wasn't, and why.
   */
  async expect(ask: MoveAsk): Promise<MoveAnswer> {
    const answer: MoveAnswer = { movedPlayerIds: [], refusals: [] };
    const checked = checkRoomData(ask.joinData, ROOM_LIMITS.maximumJoinDataSizeBytes);
    const joinData = checked.isValid ? checked.checkedData : null;
    for (const player of ask.players) {
      const verdict: Admission = this.players.has(player.id)
        ? { isAllowed: false, code: "bad_message", message: "Already in that room." }
        : await this.ask(player, joinData, { fromRoomCode: ask.fromRoomCode, isReturning: false, isSpectator: false });
      if (verdict.isAllowed) {
        this.expected.set(player.id, { joinData, fromRoomCode: ask.fromRoomCode, untilMs: this.now() + SEAT_MS });
        answer.movedPlayerIds.push(player.id);
      } else answer.refusals.push({ playerId: player.id, code: verdict.code, message: verdict.message || ERROR_TEXT[verdict.code] });
    }
    if (answer.movedPlayerIds.length) {
      this.dirty = true;
      this.listingChanged = true;
    }
    return answer;
  }

  /**
   * A player arrives. Joining again with the same ID (a reconnect) keeps their place. The player who
   * makes the room can hide it from the start (a private match), turn friends' Join off, and name and label it. joinData is
   * what the player's game sent along, for onJoin; clientIdle is the idle check it asked for (idleCheck "client").
   * isSpectator: they come to watch (watch).
   */
  join(
    player: Player,
    joinOptions: { isListed?: boolean; friendJoinsEnabled?: boolean; joinData?: unknown; clientIdle?: ClientIdle; isSpectator?: boolean; resume?: unknown } & RoomInfo = {},
  ): { isAllowed: true; isRejoin: boolean } | { isAllowed: false; code: RoomErrorCode; message?: string } {
    const resumeAsk = readResumeAsk(joinOptions.resume);
    if (joinOptions.isSpectator) return this.watch(player, resumeAsk !== null);
    // A player whose time to reconnect ran out while the room slept comes back to their held seat instead.
    this.expireReconnects();
    const isRejoin = this.players.has(player.id);
    const door = this.door(player.id);
    if (door && !door.isAllowed) return door;
    // A spectator who joins the match stops watching first.
    this.stopWatching(player.id);
    // A player another room sent brings what that room's game server passed, not what their browser sent.
    const seat = isRejoin ? null : this.seat(player.id);
    const back = isRejoin || seat ? null : this.holding(player.id);
    this.expected.delete(player.id);
    if (back) this.held.delete(player.id);
    const joinData = seat ? seat.joinData : (joinOptions.joinData ?? null);
    const joinInfo: JoinInfo = seat ? { fromRoomCode: seat.fromRoomCode, isReturning: false, isSpectator: false } : back ? { fromRoomCode: null, isReturning: true, isSpectator: false } : NOBODY_JOINED;
    if (this.known.size === 0) {
      if (joinOptions.isListed === true) this.isListed = true;
      if (joinOptions.friendJoinsEnabled === false) this.friendJoinsEnabled = false;
      Object.assign(this, tidyRoomInfo({ name: joinOptions.name, labels: joinOptions.labels }));
    }
    // Back from a dropped connection: in the match again before the welcome, so it reaches them and lists them as playing.
    const isReconnect = isRejoin && this.kept.get(player.id) === "lost";
    if (isReconnect) {
      this.kept.delete(player.id);
      this.reconnectUntilMs.delete(player.id);
    }
    // Back within the grace: nobody heard they were gone, so nobody hears they're back.
    this.dropped.delete(player.id);
    this.clientLaneSeqs.delete(player.id);
    this.players.set(player.id, player);
    this.remember(player.id);
    this.presence.set(player.id, newPresence(this.now(), joinOptions.clientIdle === undefined ? (this.presence.get(player.id)?.clientIdle ?? {}) : clientIdle(joinOptions.clientIdle), resumeAsk !== null));
    const probeIntervalSec = this.ticking ? ROOM_TUNING.probeIntervalSec : null;
    const carried = this.carryOn(player.id, isRejoin, resumeAsk);
    this.sendText(
      player.id,
      JSON.stringify({ type: "welcome", me: shownPlayer(player), isSpectator: false, players: this.list(), room: this.settings(), spectatorCount: this.spectators.size, hostPlayerId: this.hostPlayerId, awayChecks: this.checks(player.id), endsAt: this.endsAt, probeIntervalSec, protocolVersionNumber: PROTOCOL_VERSION_NUMBER, canChat: this.canChat(player.id), canTalk: this.canTalk(player.id), canCombineMessages: true, ...(resumeAsk !== null ? { resume: carried.resume, beatIntervalMs: this.beatIntervalMsFor(true) } : {}) } satisfies ServerMessage),
    );
    // What the room sent while the connection was gone, in order, before anything new.
    for (const outgoing of carried.sendAgain) this.sendOut([player.id], outgoing, 0, "reliable");
    // And a move they didn't hear, while the other room still expects them.
    const missedMove = this.missedMoves.get(player.id);
    this.missedMoves.delete(player.id);
    if (missedMove && this.now() - missedMove.missedAtMs < SEAT_MS) this.sendText(player.id, JSON.stringify({ type: "move", roomCode: missedMove.roomCode } satisfies ServerMessage));
    if (resumeAsk !== null && this.isResting) this.transport.send(player.id, REST_TEXT);
    // Every room gets a first ping and clock sample right away, ticking or not.
    this.probe(player.id);
    // A new connection starts with nothing of the state: a full copy comes with the next round.
    if (this.server.stateSyncEnabled) {
      this.stateTracker?.forget(player.id);
      this.fullCopyPlayerIds.add(player.id);
    }
    // A new connection hears its blocks afresh, and everyone else before the game or the player list says they're here.
    this.toldBlocks.delete(player.id);
    this.tellBlocks();
    if (!isRejoin) {
      const partyTagId = this.parties.get(player.id)?.partyTagId;
      if (partyTagId) this.activePartyHold(partyTagId);
      this.listingChanged = true;
      this.run(() => this.server.onJoin?.(this.state, player, this.api, joinData, joinInfo), "onJoin");
      this.broadcastPlayers();
    } else if (isReconnect) this.cameBack(player);
    else if (this.kept.has(player.id)) this.back(player.id);
    // A turn-based room has no tick to bring a returning connection its copy of the state.
    if (isRejoin && !this.ticking) this.syncSoon();
    // Every join looks for purchases the player hasn't had yet: ones bought while away, or whose hand-over failed.
    this.deliverPurchases(player.id);
    return { isAllowed: true, isRejoin };
  }

  /**
   * A spectator comes to watch: welcomed with the players and the room, probed for their ping and the
   * room's clock like a player, and the game hears it (onSpectatorJoin). Nothing they do counts as playing.
   */
  private watch(spectator: Player, hasBeats = false): { isAllowed: true; isRejoin: boolean } | { isAllowed: false; code: RoomErrorCode; message?: string } {
    const door = this.spectatorDoor(spectator.id);
    if (door && !door.isAllowed) return door;
    const isRejoin = this.spectators.has(spectator.id);
    this.spectators.set(spectator.id, spectator);
    this.presence.set(spectator.id, newPresence(this.now(), {}, hasBeats));
    const probeIntervalSec = this.ticking ? ROOM_TUNING.probeIntervalSec : null;
    this.sendText(
      spectator.id,
      JSON.stringify({ type: "welcome", me: shownPlayer(spectator), isSpectator: true, players: this.list(), room: this.settings(), spectatorCount: this.spectators.size, hostPlayerId: this.hostPlayerId, awayChecks: { idleTimeoutSec: null, hiddenTimeoutSec: null }, endsAt: this.endsAt, probeIntervalSec, protocolVersionNumber: PROTOCOL_VERSION_NUMBER, canChat: false, canTalk: false, canCombineMessages: true, ...(hasBeats ? { resume: null, beatIntervalMs: this.beatIntervalMsFor(true) } : {}) } satisfies ServerMessage),
    );
    if (hasBeats && this.isResting) this.transport.send(spectator.id, REST_TEXT);
    this.probe(spectator.id);
    // A new connection starts with nothing of the state: a full copy comes with the next round.
    if (this.server.stateSyncEnabled) {
      this.stateTracker?.forget(spectator.id);
      this.fullCopyPlayerIds.add(spectator.id);
    }
    if (!isRejoin) {
      this.listingChanged = true;
      this.run(() => this.server.onSpectatorJoin?.(this.state, spectator, this.api), "onSpectatorJoin");
      this.tellRoom();
    }
    // A turn-based room has no tick to bring them their copy of the state, nor a handler that did.
    if (!this.ticking && (isRejoin || !this.server.onSpectatorJoin)) this.syncSoon();
    return { isAllowed: true, isRejoin };
  }

  /** A spectator stops watching: gone at once, and the game hears it (onSpectatorLeave) once the handler running now is done. */
  private stopWatching(spectatorId: string): void {
    const spectator = this.spectators.get(spectatorId);
    if (!spectator) return;
    this.spectators.delete(spectatorId);
    this.presence.delete(spectatorId);
    this.buckets.delete(spectatorId);
    this.latestSlots.delete(spectatorId);
    this.stateSkippedPlayerIds.delete(spectatorId);
    this.fullCopyPlayerIds.delete(spectatorId);
    this.listingChanged = true;
    this.soon(() => {
      if (this.ended) return;
      this.run(() => this.server.onSpectatorLeave?.(this.state, spectator, this.api), "onSpectatorLeave");
      this.tellRoom();
    });
  }

  /**
   * A player's connection closed: they left (closed the game, or followed a move), or it was lost. A
   * lost connection is the room's own business for ROOM_TUNING.dropGraceMs: back within it, the game server
   * and the other players never hear of it. Past it, the player stays in the match as away for the rest of
   * reconnectTimeoutSec (onAway, reason "lost"), then leaves it with their seat held for a while, so they
   * can still come straight back. isLasting says the drop has lasted already (the room stopped hearing from
   * them long ago, or a test plays a drop that lasts): the game server hears now. A spectator just goes.
   */
  leave(playerId: string, reason: "left" | "lost" = "left", isLasting = false): void {
    if (this.spectators.has(playerId)) return this.stopWatching(playerId);
    if (this.held.has(playerId)) {
      // A player out of the match went for good: their seat is free. A lost connection keeps it held.
      if (reason === "left") {
        this.held.delete(playerId);
        this.listingChanged = true;
        this.dirty = true;
      }
      return;
    }
    const player = this.players.get(playerId);
    if (!player) return;
    if (reason === "lost" && !this.ended) {
      // A second close, or the runtime's close after the room already dropped them, changes nothing.
      if (this.isLost(playerId)) return;
      this.presence.get(playerId)?.unansweredProbes.clear();
      this.dirty = true;
      // The room's own business for ROOM_TUNING.dropGraceMs: back within it, nobody ever heard they were gone (expireDrops).
      if (isLasting) this.lose(playerId, this.now());
      else this.dropped.set(playerId, this.now());
      return;
    }
    this.out(playerId);
    // If every seated member of a party left intentionally before their friends arrived, release the party's held seats immediately.
    if (reason === "left") {
      const leftPartyTagId = this.parties.get(playerId)?.partyTagId;
      if (leftPartyTagId && this.partyHolds.has(leftPartyTagId) && this.seatedCountForParty(leftPartyTagId) === 0) {
        this.partyHolds.delete(leftPartyTagId);
        this.listingChanged = true;
        this.dirty = true;
      }
    }
    if (this.ended) return;
    this.run(() => this.server.onLeave?.(this.state, player, this.api, { reason }), "onLeave");
    this.broadcastPlayers();
  }

  /**
   * A player whose connection went droppedAtMs ago isn't back: away as "lost" for what's left of reconnectTimeoutSec
   * (onAway), or, with none left, out of the match with their seat held (onLeave, reason "lost").
   */
  private lose(playerId: string, droppedAtMs: number): void {
    const player = this.players.get(playerId);
    if (!player || this.ended) return;
    const reconnectTimeoutSec = this.server.reconnectTimeoutSec ?? ROOM_LIMITS.defaultReconnectTimeoutSec;
    const untilMs = droppedAtMs + reconnectTimeoutSec * 1000;
    if (untilMs > this.now()) {
      this.kept.set(playerId, "lost");
      this.reconnectUntilMs.set(playerId, untilMs);
      this.listingChanged = true;
      this.dirty = true;
      if (this.server.onAway) this.run(() => this.server.onAway!(this.state, player, this.api, { reason: "lost" }), "onAway");
      this.broadcastPlayers();
      return;
    }
    this.loseNow(player);
  }

  /** A lost player with no time left to come back: out of the match with their seat held (onLeave, reason "lost"). */
  private loseNow(player: Player): void {
    this.out(player.id);
    this.hold(player, "lost");
    this.run(() => this.server.onLeave?.(this.state, player, this.api, { reason: "lost" }), "onLeave");
    this.broadcastPlayers();
  }

  /** Players whose connection went ROOM_TUNING.dropGraceMs ago and who aren't back: now the game server and everyone else hear it. */
  private expireDrops(): void {
    if (this.ended) return;
    const nowMs = this.now();
    for (const [id, droppedAtMs] of [...this.dropped]) {
      if (nowMs - droppedAtMs < ROOM_TUNING.dropGraceMs) continue;
      this.dropped.delete(id);
      this.lose(id, droppedAtMs);
    }
  }

  /** Take a player out of the match, forgetting what the room knew about them while they were in. */
  private out(playerId: string): void {
    this.players.delete(playerId);
    this.chatSentAtMs.delete(playerId);
    this.recentChats.delete(playerId);
    this.latestSlots.delete(playerId);
    this.clientLaneSeqs.delete(playerId);
    this.stateSkippedPlayerIds.delete(playerId);
    this.fullCopyPlayerIds.delete(playerId);
    this.kept.delete(playerId);
    this.reconnectUntilMs.delete(playerId);
    this.dropped.delete(playerId);
    this.missedMoves.delete(playerId);
    this.resumes.delete(playerId);
    this.presence.delete(playerId);
    this.buckets.delete(playerId);
    this.combinedBuckets.delete(playerId);
    this.listingChanged = true;
    this.dirty = true;
  }

  /** Hold a seat for a player out of the match, for the game's seatHoldDurationSec. */
  private hold(player: Player, reason: Held["reason"]): number {
    const seatHoldDurationSec = this.server.seatHoldDurationSec ?? ROOM_LIMITS.defaultSeatHoldDurationSec;
    if (seatHoldDurationSec > 0) this.held.set(player.id, { player, reason, untilMs: this.now() + seatHoldDurationSec * 1000 });
    this.listingChanged = true;
    this.dirty = true;
    return seatHoldDurationSec;
  }

  /** When this room counts a player as away (welcome's awayChecks), by the game's settings and what their game asked for. */
  private checks(playerId: string): AwayChecks {
    return { idleTimeoutSec: this.idleTimeoutSecFor(playerId), hiddenTimeoutSec: this.ticking ? ROOM_LIMITS.hiddenTimeoutSec : null };
  }

  /** Seconds without input before a player counts as idle, or null if nobody checks for them. */
  private idleTimeoutSecFor(playerId: string): number | null {
    const idleCheck = this.server.idleCheck ?? "server";
    const serverTimeoutSec = this.server.idleTimeoutSec ?? ROOM_LIMITS.defaultIdleTimeoutSec;
    if (idleCheck === "off") return null;
    if (idleCheck === "server") return serverTimeoutSec;
    const asked = this.presence.get(playerId)?.clientIdle ?? {};
    if (asked.idleCheckEnabled === false) return null;
    return asked.idleTimeoutSec ?? serverTimeoutSec;
  }

  /**
   * A player walked away: idle (they didn't answer "Still there?", or the room heard nothing for
   * longer), or their game hidden too long in a real-time room. The game's onAway decides; otherwise
   * they leave the match with their seat held, and with awayMode "lobby" are sent to the lobby.
   */
  private walkAway(playerId: string, reason: Exclude<AwayReason, "lost">): void {
    const player = this.players.get(playerId);
    if (!player || this.ended || this.kept.has(playerId)) return;
    this.transport.noteWalkAway?.(player, reason);
    if (this.server.onAway) {
      const presence = this.presence.get(playerId);
      if (presence) presence.hiddenAtMs = undefined;
      this.kept.set(playerId, reason);
      this.listingChanged = true;
      this.dirty = true;
      this.run(() => this.server.onAway!(this.state, player, this.api, { reason }), "onAway");
      this.broadcastPlayers();
      return;
    }
    this.out(playerId);
    const seatHoldDurationSec = this.hold(player, reason);
    this.sendText(playerId, JSON.stringify({ type: "away", awayReason: reason, seatHoldDurationSec } satisfies ServerMessage));
    this.run(() => this.server.onLeave?.(this.state, player, this.api, { reason }), "onLeave");
    this.broadcastPlayers();
    if (this.server.awayMode === "lobby" && this.lobbyRoomCode && this.transport.moveTo) {
      this.sentAway.add(playerId);
      this.transport.moveTo(this.lobbyRoomCode, { players: [player], joinData: null });
    } else if (!seatHoldDurationSec) this.transport.close(playerId, SEAT_GONE_CLOSE_CODE, "Seat no longer held");
  }

  /** A player who walked away is back: kept in the room by onAway, or coming back to their held seat. */
  private back(playerId: string, joinData?: unknown, asked?: ClientIdle, resume?: unknown): RoomErrorCode | null {
    const player = this.players.get(playerId);
    if (player) {
      if (!this.kept.delete(playerId)) return null;
      this.reconnectUntilMs.delete(playerId);
      this.cameBack(player);
      return null;
    }
    const held = this.holding(playerId);
    if (!held) return null;
    const checked = checkRoomData(joinData, ROOM_LIMITS.maximumJoinDataSizeBytes);
    const joined = this.join(held.player, { joinData: checked.isValid ? checked.checkedData : null, clientIdle: asked, resume });
    return joined.isAllowed ? null : joined.code;
  }

  /** A player kept away is playing again: the game hears it (onBack), and every player's list shows them playing. */
  private cameBack(player: Player): void {
    this.listingChanged = true;
    this.dirty = true;
    this.run(() => this.server.onBack?.(this.state, player, this.api), "onBack");
    this.broadcastPlayers();
  }

  /** Players whose time to reconnect ran out leave the match, with their seat held (onLeave, reason "lost"). */
  private expireReconnects(): void {
    if (this.ended) return;
    this.expireDrops();
    const nowMs = this.now();
    for (const [id, untilMs] of [...this.reconnectUntilMs]) {
      if (untilMs > nowMs) continue;
      const player = this.players.get(id);
      this.reconnectUntilMs.delete(id);
      if (!player) continue;
      this.out(id);
      this.hold(player, "lost");
      this.run(() => this.server.onLeave?.(this.state, player, this.api, { reason: "lost" }), "onLeave");
      this.broadcastPlayers();
    }
  }

  /** When the first player whose connection dropped runs out of time to reconnect, or null if nobody is reconnecting. */
  nextReconnectDeadlineMs(): number | null {
    let deadlineMs: number | null = null;
    for (const untilMs of this.reconnectUntilMs.values()) if (deadlineMs === null || untilMs < deadlineMs) deadlineMs = untilMs;
    // A connection that just went: the moment the room stops keeping it to itself.
    for (const droppedAtMs of this.dropped.values()) if (deadlineMs === null || droppedAtMs + ROOM_TUNING.dropGraceMs < deadlineMs) deadlineMs = droppedAtMs + ROOM_TUNING.dropGraceMs;
    return deadlineMs;
  }

  /** Whether a player is in the match without a connection: dropped a moment ago (still playing to everyone), or away as "lost" within reconnectTimeoutSec. */
  private isLost(playerId: string): boolean {
    return this.kept.get(playerId) === "lost" || this.dropped.has(playerId);
  }

  /**
   * Check on the room's players, every half a minute or so: players the room hasn't heard from in
   * longer than the idle check allows (a game that doesn't ask "Still there?"), and players whose
   * game has been hidden too long in a real-time room, walk away; held seats that ran out are freed,
   * and those players' connections close.
   */
  /**
   * When sweep next has something to do, in epoch milliseconds, or null: the earliest idle walk-away, held or
   * expected seat running out, probe answer timing out or reconnect running out. A host that sleeps between
   * sweeps (Zaisma's rooms) wakes for this instead of on a fixed timer. A stale ping waits for the next wake.
   * With isProbeTimeoutCounted false, probes still out aren't counted: for a host that watches them itself
   * (nextProbeTimeoutAtMs, checkProbes), so a probe answered in time never wakes it.
   */
  nextSweepAtMs(isProbeTimeoutCounted = true): number | null {
    if (this.ended) return null;
    const dueAtMs: number[] = [];
    const reconnectAtMs = this.nextReconnectDeadlineMs();
    if (reconnectAtMs !== null) dueAtMs.push(reconnectAtMs);
    for (const [id, presence] of this.presence) {
      const oldestProbe = isProbeTimeoutCounted ? presence.unansweredProbes.values().next().value : undefined;
      if (oldestProbe) dueAtMs.push(oldestProbe.sentAtMs + ROOM_TUNING.probeAnswerTimeoutSec * 1000);
      if (this.kept.has(id) || this.spectators.has(id)) continue;
      const idleTimeoutSec = this.idleTimeoutSecFor(id);
      if (idleTimeoutSec !== null) dueAtMs.push(presence.seenAtMs + idleTimeoutSec * 1000 + IDLE_ASK_MS + IDLE_GRACE_MS);
      if (this.ticking && presence.hiddenAtMs !== undefined) dueAtMs.push(presence.hiddenAtMs + ROOM_LIMITS.hiddenTimeoutSec * 1000);
    }
    for (const expected of this.expected.values()) dueAtMs.push(expected.untilMs);
    for (const held of this.held.values()) dueAtMs.push(held.untilMs);
    for (const partyHold of this.partyHolds.values()) dueAtMs.push(partyHold.untilMs);
    return dueAtMs.length ? Math.min(...dueAtMs) : null;
  }

  sweep(): void {
    if (this.ended) return;
    this.expireReconnects();
    const nowMs = this.now();
    for (const [id, presence] of [...this.presence]) {
      // Spectators give no input, so they're never idle or away; a dead connection still drops them.
      if (this.kept.has(id) || this.dropped.has(id) || this.spectators.has(id)) continue;
      const idleTimeoutSec = this.idleTimeoutSecFor(id);
      if (idleTimeoutSec !== null && nowMs - presence.seenAtMs >= idleTimeoutSec * 1000 + IDLE_ASK_MS + IDLE_GRACE_MS) this.walkAway(id, "idle");
      else if (this.ticking && presence.hiddenAtMs !== undefined && nowMs - presence.hiddenAtMs >= ROOM_LIMITS.hiddenTimeoutSec * 1000) this.walkAway(id, "hidden");
    }
    // Rooms that don't tick check their probes here, and tell players a ping they haven't heard yet.
    for (const [id, presence] of [...this.presence]) {
      this.checkAnswers(id);
      if (presence.isPingStale && !this.kept.has(id)) {
        presence.pingProbeAtMs = nowMs;
        this.probe(id);
      }
    }
    // Seats held for players on their way that ran out leave the room's row.
    for (const id of [...this.expected.keys()]) this.seat(id);
    for (const partyTagId of [...this.partyHolds.keys()]) this.activePartyHold(partyTagId);
    for (const [id, held] of [...this.held]) {
      if (held.untilMs > nowMs) continue;
      this.held.delete(id);
      this.listingChanged = true;
      this.dirty = true;
      this.transport.close(id, SEAT_GONE_CLOSE_CODE, "Seat no longer held");
    }
  }

  /** A raw text message from a client. Returns an error code if it was refused. */
  receive(playerId: string, text: string, wasDatagram = false): RoomErrorCode | null {
    if (this.spectators.has(playerId)) return this.receiveFromSpectator(playerId, text);
    const player = this.players.get(playerId);
    const isHeld = !player && this.held.has(playerId);
    if ((!player && !isHeld) || this.ended) return "ended";
    const sizeBytes = text.length > ROOM_LIMITS.maximumGameMessageSizeBytes ? text.length : utf8ByteCount(text);
    const isTooBig = sizeBytes > ROOM_LIMITS.maximumGameMessageSizeBytes;
    let parsed: unknown;
    let isParsed = false;
    if (!isTooBig) {
      try {
        parsed = JSON.parse(text);
        isParsed = true;
      } catch {
        // Refused below, once it's counted.
      }
    }
    const message = (parsed && typeof parsed === "object" ? parsed : {}) as Record<string, unknown>;
    // A probe answer is automatic, not the player's input: it isn't counted, takes no token and doesn't count as seen.
    if (message.type === "probe_answer" && this.answer(playerId, message.probeNumber)) return null;
    // A game frame arrived: counted for the player's stay whatever becomes of it, as their game counted it going out
    // (one too big to read is a game's too). A datagram isn't: one can be lost, so neither side counts it.
    if (!wasDatagram && (isTooBig || message.type === "message" || message.type === "messages")) this.noteReceivedFrame(playerId);
    this.messageCount++;
    const combined = message.type === "messages" && Array.isArray(message.data) && message.data.length <= ROOM_LIMITS.maximumCombinedMessageCount ? (message.data as unknown[]) : null;
    // A combined frame is billed once, and each message in it counts by its own type, sharing the frame's size.
    if (combined && combined.length) for (const messageData of combined) this.countTraffic("inbound", messageTypeOf(messageData), 1, Math.round(sizeBytes / combined.length));
    else this.countTraffic("inbound", message.type === "message" ? messageTypeOf(message.data) : typeof message.type === "string" ? ZAISMA_MESSAGE_TYPE : NO_MESSAGE_TYPE, 1, sizeBytes);
    if (isTooBig) return "too_big";
    if (!this.take(playerId)) return "too_fast";
    if (!isParsed) return "bad_message";
    // Out of the match with their seat held, a player can only come back; anything else waits.
    if (isHeld) return message.type === "back" ? this.back(playerId, message.joinData, message as ClientIdle, message.resume) : null;
    const presence = this.presence.get(playerId);
    if (presence) presence.seenAtMs = this.now();
    const type = isRoomMessageType(message.type) ? message.type : null;
    if (type && !checkDoor(ROOM_MESSAGE_DOORS[type], this.hostPlayerId === playerId ? HOST_PROVEN : PLAYER_PROVEN)) return "not_allowed";
    if (type && type !== "bytes" && roomMessageProblem(type, message)) return "bad_message";
    switch (type) {
      case "room":
        return this.hostChange(playerId, message);
      case "kick":
        return this.hostKick(playerId, message);
      case "here":
        return null;
      case "probe_answer":
        // It answers no probe: counted and limited like any message, so answers can't dodge the limit.
        return null;
      case "idle":
        this.walkAway(playerId, "idle");
        return null;
      case "hidden":
        if (presence && this.ticking) presence.hiddenAtMs ??= this.now();
        return null;
      case "shown":
        if (presence) presence.hiddenAtMs = undefined;
        return this.kept.get(playerId) === "hidden" ? this.back(playerId) : null;
      case "back":
        return this.back(playerId);
      case "message": {
        if (typeof message.lk === "number" && typeof message.ls === "number" && !this.acceptClientLaneSeq(playerId, message.lk, message.ls)) return null;
        this.input(() => this.server.onMessage?.(this.state, player!, this.api, message.data), "onMessage");
        return null;
      }
      case "messages":
        if (!this.takeCombined(playerId, (message.data as unknown[]).length)) return "too_fast";
        // Several messages the player's game sent at once, in one frame: each reaches onMessage in order, as if sent alone.
        for (const messageData of message.data as unknown[]) {
          // A message before it may have ended the match, or kicked the player or walked them away: the rest go no further, as they wouldn't alone.
          if (this.ended || !this.players.has(playerId) || this.kept.has(playerId)) break;
          this.input(() => this.server.onMessage?.(this.state, player!, this.api, messageData), "onMessage");
        }
        return null;
      case "chat":
        // The room's host takes chat before it gets here (readChatMessage); a host that doesn't, doesn't take chat.
        return "chat_not_here";
      case "typing":
        return this.typingTold(playerId, message);
      case "voice":
        // Zaisma's rooms take voice before it gets here (readVoiceMessage); elsewhere there's no voice in the room itself.
        return "voice_not_here";
      case "zaisma:purchase":
        this.purchaseTold(playerId, message);
        return null;
      case "block":
        return this.sessionBlock(playerId, message, true);
      case "unblock":
        return this.sessionBlock(playerId, message, false);
      case "friend_request":
        return this.friendRequestTold(playerId, message);
      default:
        // A type this room doesn't know, maybe from a newer SDK: counted and limited above, then ignored.
        return typeof message.type === "string" ? null : "bad_message";
    }
  }

  /** Bytes from a client (a binary frame). Returns an error code if they were refused. */
  receiveBytes(playerId: string, bytes: Uint8Array, wasDatagram = false): RoomErrorCode | null {
    // Spectators send nothing; limited like anyone's messages, so refusing them costs little.
    if (this.spectators.has(playerId)) return this.ended ? "ended" : this.take(playerId) ? "spectator_cannot_send" : "too_fast";
    const player = this.players.get(playerId);
    const isHeld = !player && this.held.has(playerId);
    if ((!player && !isHeld) || this.ended) return "ended";
    if (!wasDatagram) this.noteReceivedFrame(playerId);
    this.messageCount++;
    this.countTraffic("inbound", BYTES_MESSAGE_TYPE, 1, bytes.length);
    if (bytes.length > ROOM_LIMITS.maximumGameMessageSizeBytes) return "too_big";
    if (!this.take(playerId)) return "too_fast";
    // Out of the match with their seat held, a player's bytes wait like their messages.
    if (isHeld) return null;
    if (!this.server.onBytes) return "bad_message";
    const presence = this.presence.get(playerId);
    if (presence) presence.seenAtMs = this.now();
    let payload = bytes;
    if (bytes.length >= 5 && bytes[0] === 0xff && bytes[1] === 0x5a && bytes[2] === 0x4c && bytes[3] === 0x02) {
      if (bytes[4] === 0) {
        payload = bytes.subarray(5);
      } else if (bytes[4] === 1 && bytes.length >= 10) {
        const slotId = 256 + bytes[5]!;
        const seq = ((bytes[6]! << 24) | (bytes[7]! << 16) | (bytes[8]! << 8) | bytes[9]!) >>> 0;
        if (!this.acceptClientLaneSeq(playerId, slotId, seq)) return null;
        payload = bytes.subarray(10);
      }
    }
    this.input(() => this.server.onBytes!(this.state, player!, this.api, payload), "onBytes");
    return null;
  }

  /**
   * A spectator's text: answers to the room's probes, and nothing else (spectator_cannot_send). Kept out of
   * the room's message count and traffic, so watching stays off the meter, and limited like anyone's messages.
   */
  private receiveFromSpectator(spectatorId: string, text: string): RoomErrorCode | null {
    if (this.ended) return "ended";
    if (text.length <= ROOM_LIMITS.maximumGameMessageSizeBytes) {
      try {
        const message = JSON.parse(text) as { type?: unknown; probeNumber?: unknown } | null;
        if (isRoomMessageType(message?.type) && ROOM_MESSAGE_DOORS[message.type].whoMayCall === "room_member" && this.answer(spectatorId, message.probeNumber)) return null;
      } catch {
        // Refused below.
      }
    }
    return this.take(spectatorId) ? "spectator_cannot_send" : "too_fast";
  }

  /**
   * A player's message or bytes for the game server: through the queue of handlers, or at once for a
   * game server that only queues them for its next call (QUEUES_INPUT).
   */
  private input(handler: () => HandlerResult<S>, handlerName: string): void {
    if (!(this.server as { [QUEUES_INPUT]?: boolean })[QUEUES_INPUT]) return this.run(handler, handlerName);
    try {
      handler();
    } catch (error) {
      this.gameServerFailed(error);
    }
  }

  /** Count messages in or out for the room's traffic: how many, their bytes and the largest of them, and how many went to a backed-up player. */
  private countTraffic(direction: TrafficDirection, messageType: string, messageCount: number, sizeBytes: number, backedUpMessageCount = 0): void {
    if (messageCount === 0) return;
    const traffic = this.traffic;
    if (direction === "inbound") traffic.inboundSizeBytes += sizeBytes;
    else {
      traffic.outboundMessageCount += messageCount;
      traffic.outboundSizeBytes += sizeBytes * messageCount;
    }
    let kept = traffic.messageTypes.get(`${direction} ${messageType}`);
    if (!kept) {
      const typeCountKey = direction === "inbound" ? "inboundTypeCount" : "outboundTypeCount";
      if (traffic[typeCountKey] >= MAXIMUM_MESSAGE_TYPE_COUNT && messageType !== OTHER_MESSAGE_TYPE) return this.countTraffic(direction, OTHER_MESSAGE_TYPE, messageCount, sizeBytes, backedUpMessageCount);
      if (messageType !== OTHER_MESSAGE_TYPE) traffic[typeCountKey]++;
      kept = { messageType, direction, messageCount: 0, sizeBytes: 0, largestSizeBytes: 0, backedUpMessageCount: 0 };
      traffic.messageTypes.set(`${direction} ${messageType}`, kept);
    }
    kept.messageCount += messageCount;
    kept.sizeBytes += sizeBytes * messageCount;
    kept.largestSizeBytes = Math.max(kept.largestSizeBytes, sizeBytes);
    kept.backedUpMessageCount += backedUpMessageCount;
  }

  /** The room's traffic since the last time it was taken, and start counting afresh. */
  takeTraffic(): RoomTraffic {
    const traffic = this.traffic;
    this.traffic = { inboundSizeBytes: 0, outboundMessageCount: 0, outboundSizeBytes: 0, messageTypes: new Map(), inboundTypeCount: 0, outboundTypeCount: 0 };
    return { inboundSizeBytes: traffic.inboundSizeBytes, outboundMessageCount: traffic.outboundMessageCount, outboundSizeBytes: traffic.outboundSizeBytes, messageTypes: [...traffic.messageTypes.values()] };
  }

  /**
   * The host: the room's first player, when the game server has host controls on. A host whose
   * connection dropped hands over to the next player meanwhile, so host controls never wait on them.
   */
  get hostPlayerId(): string | null {
    if (!this.server.hostControlsEnabled) return null;
    for (const id of this.players.keys()) if (!this.isLost(id)) return id;
    return null;
  }

  /**
   * The host kicks a player, when the game server allows it. Players can't type the message (no free
   * text between strangers), so the kicked player is told the host removed them.
   */
  private hostKick(playerId: string, message: Record<string, unknown>): RoomErrorCode | null {
    const kickedId = message.playerId;
    if (typeof kickedId !== "string" || kickedId === playerId || !this.players.has(kickedId)) return "bad_message";
    this.kick(kickedId, { message: "The host removed you from this room.", keepOut: message.keepOut === true });
    return null;
  }

  /** The host hides, shows, opens, closes, turns friends' Join on or off, names or labels the room, when the game server allows it. */
  private hostChange(playerId: string, message: Record<string, unknown>): RoomErrorCode | null {
    const asked = message.room;
    if (!asked || typeof asked !== "object" || Array.isArray(asked)) return "bad_message";
    const room = asked as Record<string, unknown>;
    const change: Partial<RoomSettings> = tidyRoomInfo(room as RoomInfo);
    if (typeof room.isListed === "boolean") change.isListed = room.isListed;
    if (typeof room.isOpen === "boolean") change.isOpen = room.isOpen;
    if (typeof room.friendJoinsEnabled === "boolean") change.friendJoinsEnabled = room.friendJoinsEnabled;
    this.settle(change);
    this.dirty = true;
    return null;
  }

  private settings(): RoomSettings {
    return { isListed: this.isListed, isOpen: this.isOpen, friendJoinsEnabled: this.friendJoinsEnabled, name: this.name, labels: { ...this.labels } };
  }

  /** Change isListed, isOpen, friendJoinsEnabled, the name or labels, and tell everyone in the room. */
  private settle(change: Partial<RoomSettings>): void {
    const next = { ...this.settings(), ...change };
    if (JSON.stringify(next) === JSON.stringify(this.settings())) return;
    this.isListed = next.isListed;
    this.isOpen = next.isOpen;
    this.friendJoinsEnabled = next.friendJoinsEnabled;
    this.name = next.name;
    this.labels = next.labels;
    this.listingChanged = true;
    this.tellRoom();
  }

  /** Tell every player and spectator the room's settings and how many are watching. */
  private tellRoom(): void {
    this.sendEach(this.everyone(), JSON.stringify({ type: "room", room: this.settings(), spectatorCount: this.spectators.size } satisfies ServerMessage));
  }

  /** The players and the spectators: everyone the room tells what happens in it. */
  private everyone(): string[] {
    return [...this.players.keys(), ...this.spectators.keys()];
  }

  /** Whether the room sends to this player: they're in the match, or watching. */
  private isViewer(playerId: string): boolean {
    return this.players.has(playerId) || this.spectators.has(playerId);
  }

  /** Who a broadcast reaches (BroadcastOptions.audience, already checked). */
  private audienceOf(audience: Audience): string[] {
    if (audience === "players") return [...this.players.keys()];
    if (audience === "spectators") return [...this.spectators.keys()];
    return this.everyone();
  }

  /**
   * Keep the room, or stop keeping it (room.setKept). The transport may turn a keep back (a game past its
   * free storage), so it hears through listingChanged; players are told nothing.
   */
  setKept(isKept: boolean): void {
    if (this.isKept === isKept || this.ended) return;
    this.isKept = isKept;
    this.listingChanged = true;
    this.dirty = true;
  }

  /** A room made for some of this room's players (room.reserve). Mistakes in the game's call throw. newRoomCode is the one a game server in a sandbox chose. */
  private reserve(reserveOptions: ReserveOptions, chosenRoomCode: string | null): string {
    this.requireCall("room.reserve", this.transport.reserve !== undefined);
    const checked = checks.checkReserve(reserveOptions, [...this.players.keys()]);
    this.limit("room.reserve");
    const newRoomCode = chosenRoomCode !== null && isRoomCode(chosenRoomCode) ? chosenRoomCode : roomCode();
    this.transport.reserve!(newRoomCode, {
      playerIds: checked.playerIds,
      setupData: checked.setupData,
      isListed: checked.isListed,
      ...(checked.friendJoinsEnabled ? {} : { friendJoinsEnabled: false }),
      ...(checked.isKept ? { isKept: true } : {}),
      name: checked.name,
      labels: checked.labels,
      ...(this.keptOut.size ? { keptOut: Object.fromEntries(this.keptOut) } : {}),
    });
    return newRoomCode;
  }

  /** Send players to another room of the game (room.moveTo). Mistakes in the game's call throw. */
  private moveTo(toRoomCode: string, moveOptions: MoveOptions): void {
    this.requireCall("room.moveTo", this.transport.moveTo !== undefined);
    const checked = checks.checkMoveTo(toRoomCode, moveOptions, [...this.players.keys()]);
    this.limit("room.moveTo");
    const players = checked.playerIds.map((id) => this.players.get(id)!);
    this.transport.moveTo!(checked.toRoomCode, { players, joinData: checked.joinData });
  }

  /** A call that needs the transport to offer it and the room to be going: otherwise it throws room_call_unavailable. */
  private requireCall(call: string, isOffered: boolean): void {
    if (!isOffered) throw new GameServerError("room_call_unavailable", call, `${call} isn't available here.`, "Reserving rooms and moving players need Zaisma's rooms or the Node runner.");
    if (this.ended) throw new GameServerError("room_call_unavailable", call, `${call} was called after this room ended.`, "Check room.endsAt, and stop making room calls once you've called room.end().");
  }

  /**
   * The transport had nobody to tell: a player's connection was gone when their "move" message was due (a room
   * reserved for them, or one that took them). They hear it when they're back, while the other room still expects them.
   */
  moveMissed(playerId: string, toRoomCode: string): void {
    if (this.players.has(playerId)) this.missedMoves.set(playerId, { roomCode: toRoomCode, missedAtMs: this.now() });
  }

  /**
   * The other room's answer to room.moveTo, for onMoved. Players it took who already left, or who
   * aren't here, are left out.
   */
  moved(toRoomCode: string, answer: MoveAnswer, sent: Player[]): void {
    // The room sending a player who walked away to its lobby: if the lobby turned them away, their seat
    // here stays held, and with no seat held (seatHoldDurationSec: 0) there's nothing to stay connected for.
    if (sent.length === 1 && this.sentAway.delete(sent[0]!.id)) {
      const id = sent[0]!.id;
      if (!answer.movedPlayerIds.includes(id) && !this.players.has(id) && !this.holding(id)) this.transport.close(id, SEAT_GONE_CLOSE_CODE, "Seat no longer held");
      return;
    }
    if (this.ended || !this.server.onMoved) return;
    const who = new Map(sent.map((player) => [player.id, player]));
    const moveResult: MoveResult = {
      roomCode: toRoomCode,
      movedPlayers: answer.movedPlayerIds.map((id) => who.get(id)).filter((player): player is Player => Boolean(player)),
      refusals: answer.refusals.filter((refusal) => who.has(refusal.playerId)).map((refusal) => ({ player: who.get(refusal.playerId)!, code: refusal.code, message: refusal.message })),
    };
    this.run(() => this.server.onMoved!(this.state, moveResult, this.api), "onMoved");
  }

  /** Reserving rooms and moving players share one limit a minute. */
  private limit(call: string): void {
    const nowMs = this.now();
    this.reservedAtMs = this.reservedAtMs.filter((reservedAtMs) => nowMs - reservedAtMs < 60_000);
    if (this.reservedAtMs.length >= ROOM_LIMITS.maximumReservesPerMin) throw new GameServerError("room_call_limit", call, `A room can reserve rooms or move players up to ${ROOM_LIMITS.maximumReservesPerMin} times a minute.`, "Reserve one room for a whole group, or wait a minute.");
    this.reservedAtMs.push(nowMs);
  }

  /** The transport's way to the game's other rooms, for a call that needs it: throws room_call_unavailable without it, or once the room ended. */
  private roomReachFor(call: string): RoomReach {
    if (!this.transport.roomReach) throw new GameServerError("room_call_unavailable", call, `${call} isn't available here.`, "Reaching other rooms needs Zaisma's rooms or the Node runner.");
    if (this.ended) throw new GameServerError("room_call_unavailable", call, `${call} was called after this room ended.`, "Check room.endsAt, and stop making room calls once you've called room.end().");
    return this.transport.roomReach;
  }

  /** Room messages this room sends share one limit a second. */
  private limitRoomSends(call: string): void {
    const nowMs = this.now();
    this.roomSentAtMs = this.roomSentAtMs.filter((sentAtMs) => nowMs - sentAtMs < 1000);
    if (this.roomSentAtMs.length >= ROOM_MESSAGE_LIMITS.maximumRoomSendsPerSec) throw new GameServerError("room_call_limit", call, `A room can send up to ${ROOM_MESSAGE_LIMITS.maximumRoomSendsPerSec} room messages a second.`, "Gather what you send into fewer messages, or send to every room at once with room.sendToEveryRoom.");
    this.roomSentAtMs.push(nowMs);
  }

  /** room.startTask. It works in the handler that ends the room too: what a match leaves behind is still written. */
  private startTask(taskName: unknown, taskData: unknown, taskOptions: unknown): void {
    const checked = checks.checkStartTask(taskName, taskData, taskOptions, typeof this.server.onTask === "function");
    if (this.tasks.size >= TASK_LIMITS.maximumTaskCount) {
      throw new GameServerError("room_call_limit", "room.startTask", `This room has ${TASK_LIMITS.maximumTaskCount} tasks running and waiting.`, "Start fewer: put what one task can do together in one, and don't start one every tick.");
    }
    const totalSizeBytes = [...this.tasks.values()].reduce((sizeBytes, started) => sizeBytes + started.sizeBytes, checked.sizeBytes);
    if (totalSizeBytes > TASK_LIMITS.maximumTotalTaskDataSizeBytes) {
      throw new GameServerError("room_call_limit", "room.startTask", `This room's running and waiting tasks hold over ${TASK_LIMITS.maximumTotalTaskDataSizeBytes / 1024 / 1024} MB of taskData.`, "Give each task only what onTask needs.");
    }
    this.keepTask({ id: `task_${this.now().toString(36)}_${(++this.lastTaskNumber).toString(36)}`, name: checked.taskName, playerId: checked.playerId, taskData: checked.taskData }, checked.sizeBytes);
    this.runTasks();
  }

  private keepTask(task: Task, sizeBytes = JSON.stringify(task.taskData ?? null).length): void {
    this.tasks.set(task.id, { task, sizeBytes, running: null });
    this.dirty = true;
  }

  /** Starts the tasks whose turn it is: the first of each lane (one player's, or one name's), TASK_LIMITS.maximumRunningTaskCount at once. */
  private runTasks(): void {
    const busyLanes = new Set<string>();
    let runningCount = [...this.tasks.values()].filter((started) => started.running).length;
    for (const started of this.tasks.values()) {
      const lane = taskLane(started.task);
      if (busyLanes.has(lane)) continue;
      busyLanes.add(lane);
      if (started.running || runningCount >= TASK_LIMITS.maximumRunningTaskCount) continue;
      runningCount++;
      started.running = this.runTask(started.task, started.sizeBytes);
    }
  }

  private async runTask(task: Task, sizeBytes: number): Promise<void> {
    const answered = await answerTask(this.server, task, this.taskServer);
    this.tasks.delete(task.id);
    this.dirty = true;
    if (answered.failure) this.gameServerFailed(answered.failure);
    this.finishTask({ ...task, answer: answered.answer, error: answered.failure?.message ?? null }, sizeBytes + answered.sizeBytes);
    this.runTasks();
    this.transport.taskFinished?.();
  }

  private finishTask(finishedTask: FinishedTask, sizeBytes: number, isRedone = false): void {
    if (this.ended || !this.server.onTaskDone) return;
    this.run(() => {
      // Counted as done from when it runs: a copy of the state taken before that moment hasn't had it. Heard again once at most, so one that breaks the game server can't go round.
      if (!isRedone && (this.server as { [QUEUES_INPUT]?: boolean })[QUEUES_INPUT]) this.keepDoneTask(finishedTask, sizeBytes);
      return this.server.onTaskDone!(this.state, finishedTask, this.api);
    }, "onTaskDone");
  }

  private keepDoneTask(finishedTask: FinishedTask, sizeBytes: number): void {
    const nowMs = this.now();
    this.doneTasks.push({ finishedTask, sizeBytes, doneAtMs: nowMs });
    let keptSizeBytes = 0;
    // The newest first, as far back and as much as a copy of the state can miss.
    this.doneTasks = this.doneTasks.reverse().filter((done) => nowMs - done.doneAtMs < DONE_TASK_KEEP_MS && (keptSizeBytes += done.sizeBytes) <= MAXIMUM_DONE_TASK_SIZE_BYTES).reverse();
  }

  /** The match went back to its state of stateTakenAtMs (its copy of the game server was lost): onTaskDone hears again what that state hasn't had, answers and all. */
  redoTasksSince(stateTakenAtMs: number): void {
    const missed = this.doneTasks.filter((done) => done.doneAtMs >= stateTakenAtMs);
    this.doneTasks = this.doneTasks.filter((done) => done.doneAtMs < stateTakenAtMs);
    for (const { finishedTask, sizeBytes } of missed) this.finishTask(finishedTask, sizeBytes, true);
  }

  /** Whether tasks still run or wait. */
  get hasTasks(): boolean {
    return this.tasks.size > 0;
  }

  /** Resolves once no task runs or waits, those started meanwhile included, and their onTaskDone ran; or after waitMs, for a room about to go: what's left is saved with it. */
  async tasksFinished(waitMs: number): Promise<void> {
    const waitUntilMs = this.now() + waitMs;
    while (this.tasks.size && this.now() < waitUntilMs) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const runnings = [...this.tasks.values()].flatMap((started) => (started.running ? [started.running] : []));
      await Promise.race([...runnings, new Promise((resolve) => (timer = setTimeout(resolve, waitUntilMs - this.now())))]);
      clearTimeout(timer);
    }
    await this.settled();
  }

  /**
   * A room message for this room (room.sendToRoom, sendToEveryRoom, server.sendToRoom, the API): the game server's
   * onRoomMessage takes it, or, without one, every player and spectator hears it. False when the room ended, or took
   * ROOM_MESSAGE_LIMITS.maximumReceivedRoomMessagesPerSec in the last second already (the sender hears room_busy).
   */
  receiveRoomMessage(roomMessage: RoomMessage): boolean {
    if (this.ended) return false;
    const nowMs = this.now();
    this.roomReceivedAtMs = this.roomReceivedAtMs.filter((receivedAtMs) => nowMs - receivedAtMs < 1000);
    if (this.roomReceivedAtMs.length >= ROOM_MESSAGE_LIMITS.maximumReceivedRoomMessagesPerSec) return false;
    this.roomReceivedAtMs.push(nowMs);
    if (this.server.onRoomMessage) this.run(() => this.server.onRoomMessage!(this.state, { ...roomMessage }, this.api), "onRoomMessage");
    else this.sendEach(this.everyone(), JSON.stringify({ type: "room_message", roomMessage } satisfies ServerMessage));
    return true;
  }

  /** Who's in the room, players then spectators, as server.getRoom answers: joinedAtMsOf says when each joined (the transport keeps it). */
  roomPlayers(joinedAtMsOf: (playerId: string) => number): RoomPlayer[] {
    const roomPlayer = (player: Player, isSpectator: boolean): RoomPlayer => {
      const awayReason = isSpectator ? null : (this.kept.get(player.id) ?? null);
      return { playerId: player.id, name: player.name, kind: player.kind, isAway: awayReason !== null, awayReason, joinedAt: new Date(joinedAtMsOf(player.id)).toISOString(), isSpectator };
    };
    return [...[...this.players.values()].map((player) => roomPlayer(player, false)), ...[...this.spectators.values()].map((spectator) => roomPlayer(spectator, true))];
  }

  /** Remove a player (room.kick). Their onLeave runs once the handler that kicked them is done. */
  kick(playerId: string, kickOptions?: KickOptions): void {
    const player = this.players.get(playerId);
    const held = this.held.get(playerId);
    const isSpectator = this.spectators.has(playerId);
    if ((!player && !held && !isSpectator) || this.ended) return;
    const message = kickOptions?.message || ERROR_TEXT.kept_out;
    const isKeptOut = kickOptions?.keepOut === true;
    if (isSpectator) {
      if (isKeptOut) this.keepOut({ [playerId]: message });
      this.sendText(playerId, JSON.stringify({ type: "kicked", message, isKeptOut } satisfies ServerMessage));
      this.transport.close(playerId, REMOVED_CLOSE_CODE, "Removed from the room");
      this.stopWatching(playerId);
      return;
    }
    this.known.delete(playerId);
    if (isKeptOut) this.keepOut({ [playerId]: message });
    // A player whose connection dropped has none to tell or close.
    if (!this.isLost(playerId)) {
      this.sendText(playerId, JSON.stringify({ type: "kicked", message, isKeptOut } satisfies ServerMessage));
      this.transport.close(playerId, REMOVED_CLOSE_CODE, "Removed from the room");
    }
    this.held.delete(playerId);
    this.out(playerId);
    // A player out of the match with their seat held already left it: there's no onLeave to run.
    if (!player) return;
    this.soon(() => {
      if (this.ended) return;
      this.run(() => this.server.onLeave?.(this.state, player, this.api, { reason: "kicked" }), "onLeave");
      this.broadcastPlayers();
    });
  }

  /** Keep players out, newest last, up to KEPT_OUT_PLAYER_COUNT: well past a full room, so nobody kicked for the match is let back by the cap. */
  private keepOut(players: Record<string, string> | undefined): void {
    for (const [id, message] of Object.entries(players ?? {})) {
      if (typeof message !== "string") continue;
      this.keptOut.delete(id);
      this.keptOut.set(id, message.slice(0, ROOM_LIMITS.maximumKickMessageCharacterCount));
      if (this.keptOut.size > KEPT_OUT_PLAYER_COUNT) this.keptOut.delete(this.keptOut.keys().next().value!);
    }
  }

  /** Run now, or once the handler running now is done, so a handler never runs inside another. */
  private soon(work: () => void): void {
    if (this.depth) this.afterHandler.push(work);
    else work();
  }

  private flush(): void {
    const wasFlushing = this.isFlushing;
    this.isFlushing = true;
    try {
      while (!this.depth && this.afterHandler.length) this.afterHandler.shift()!();
    } finally {
      this.isFlushing = wasFlushing;
    }
  }

  private remember(id: string): void {
    this.known.delete(id);
    this.known.add(id);
    this.reservedPlayerIds.delete(id);
    if (this.known.size <= REMEMBERED_PLAYER_COUNT) return;
    // Only players who left are forgotten, the oldest first, past REMEMBERED_PLAYER_COUNT of them: nobody in the match, holding a seat, expected or reserved for drops out of what the room knows of them.
    const gone = [...this.known].filter((other) => other !== id && !this.players.has(other) && !this.reservedPlayerIds.has(other) && this.holding(other) === null && this.seat(other) === null);
    for (const other of gone.slice(0, Math.max(0, gone.length - REMEMBERED_PLAYER_COUNT))) this.known.delete(other);
  }

  tick(tickDurationSec: number): void {
    if (this.ended) return;
    this.expireReconnects();
    this.probeDue();
    this.catchUp();
    this.beat();
    // A room where everyone walked away stops running until someone's back.
    if (this.playingCount === 0) return;
    // State sync's round comes after onTick; without one, every tick.
    if (!this.server.onTick) return this.syncState();
    // A game server that hasn't caught up skips this tick; tickDurationSec carries the time over to the next one.
    if (this.waitingCount > 1) return;
    this.run(() => this.server.onTick!(this.state, tickDurationSec, this.api), "onTick", true);
  }

  /**
   * Players who caught up: their latest-only messages go now, and in a turn-based room, players state sync
   * skipped get a full copy. Ticking rooms check each tick and at each probe answer; your own server's
   * runner also every 50 ms while isCatchingUp.
   */
  catchUp(): void {
    if (this.ended) return;
    for (const id of [...this.latestSlots.keys()]) {
      if (!this.isViewer(id) || this.isLost(id)) this.latestSlots.delete(id);
      else if (!this.isBackedUp(id)) this.sendLatest(id);
    }
    let hasCaughtUp = false;
    for (const id of [...this.stateSkippedPlayerIds]) {
      if (this.isViewer(id) && !this.isLost(id) && this.isBackedUp(id)) continue;
      this.stateSkippedPlayerIds.delete(id);
      hasCaughtUp ||= this.isViewer(id);
    }
    if (hasCaughtUp) this.syncSoon();
  }

  /** Whether anything waits for a player to catch up: latest-only messages, or a turn-based room's state. */
  get isCatchingUp(): boolean {
    return this.latestSlots.size > 0 || this.stateSkippedPlayerIds.size > 0;
  }

  /**
   * Whether a player's connection is backed up: the transport says (the socket's bufferedAmount on your
   * own server), or, in Zaisma rooms, a probe of theirs is ROOM_TUNING.backedUpDelayMs later than their
   * ping with ROOM_TUNING.backedUpSizeBytes or more sent since the last probe they answered.
   */
  isBackedUp(playerId: string): boolean {
    if (!this.isViewer(playerId) || this.isLost(playerId)) return false;
    if (this.transport.isBackedUp) return this.transport.isBackedUp(playerId);
    const presence = this.presence.get(playerId);
    const oldest = presence?.unansweredProbes.values().next().value;
    if (!presence || !oldest) return false;
    return this.now() - oldest.sentAtMs > (presence.pingDurationMs ?? 0) + ROOM_TUNING.backedUpDelayMs && presence.sentByteCount - presence.answeredSentByteCount >= ROOM_TUNING.backedUpSizeBytes;
  }

  /** The players who see the state: everyone in the match with a connection, and the spectators. */
  private stateViewerIds(): string[] {
    return this.everyone().filter((id) => !this.isLost(id));
  }

  /** Which viewers are backed up this round; a turn-based room remembers them, to send a full copy once they catch up. */
  private backedUpViewers(viewerIds: string[]): Set<string> {
    const backedUpPlayerIds = new Set(viewerIds.filter((id) => this.isBackedUp(id)));
    if (!this.ticking) for (const id of backedUpPlayerIds) this.stateSkippedPlayerIds.add(id);
    return backedUpPlayerIds;
  }

  /** A round of state sync (stateSyncEnabled): each player's view, in full or what changed since their last. */
  private syncState(): void {
    const tracker = this.stateTracker;
    if (!tracker || this.ended) return;
    const viewerIds = this.stateViewerIds();
    const stateView = this.server.stateView;
    const state = this.state;
    const round = tracker.round(state, viewerIds, stateView ? (viewerId) => stateView(state, { ...(this.players.get(viewerId) ?? this.spectators.get(viewerId))! }, this.stateViewRoom) : null, this.backedUpViewers(viewerIds));
    for (const problem of round.problems) this.gameServerFailed(problem);
    for (const { playerIds, frame } of round.frames) this.sendState(playerIds, frame);
  }

  /** A round of state sync once the handler running now is done, for a room with no handler about to run. */
  private syncSoon(): void {
    if (!this.server.stateSyncEnabled || this.ended) return;
    const syncs = (this.server as { [SYNCS_STATE]?: (state: S, room: Room) => HandlerResult<S> })[SYNCS_STATE];
    if (syncs) return this.run(() => syncs(this.state, this.api), "stateSync");
    if (this.queue) this.chain(() => this.syncState());
    else this.soon(() => this.syncState());
  }

  /** For a game server that runs state sync itself: who's backed up this round, and who needs a full copy (said once). */
  private stateViewers(): { backedUpPlayerIds: string[]; fullCopyPlayerIds: string[] } {
    const fullCopyPlayerIds = [...this.fullCopyPlayerIds].filter((id) => this.isViewer(id));
    this.fullCopyPlayerIds.clear();
    return { backedUpPlayerIds: [...this.backedUpViewers(this.stateViewerIds())], fullCopyPlayerIds };
  }

  /** A frame from a game server that runs state sync itself, checked like anything a game hands the room. */
  private sendStateFrom(playerIds: unknown, frame: unknown): void {
    if (!Array.isArray(playerIds) || !frame || typeof frame !== "object") return;
    const keys = Object.keys(frame);
    if (keys.length !== 1 || (keys[0] !== "full" && !(keys[0] === "changes" && Array.isArray((frame as { changes?: unknown }).changes)))) return;
    this.sendState(
      playerIds.filter((id): id is string => typeof id === "string" && this.isViewer(id)),
      frame as StateFrame,
    );
  }

  /** Send a state frame to players in the match, with the room's clock, counted as state sync's traffic. */
  private sendState(playerIds: string[], frame: StateFrame): void {
    if (!playerIds.length) return;
    this.sendEach(playerIds, JSON.stringify({ type: "state", serverTimeMs: this.now(), ...frame } as ServerMessage), STATE_MESSAGE_TYPE);
  }

  /**
   * A game's message or bytes for some players. Reliable ones go to all of them, counting those that went to
   * a backed-up player; latest-only ones wait in a slot for each backed-up player, replacing an older one there.
   */
  private deliver(playerIds: string[], outgoing: Outgoing, delivery: CheckedDelivery): void {
    // A reliable one for a player whose connection is gone is kept for them: it goes, in its place, when they're back.
    if (!delivery.isLatestOnly) for (const id of playerIds) if (this.isLost(id)) this.noteSentFrame(id, outgoing);
    const ids = playerIds.filter((id) => !this.isLost(id));
    if (!delivery.isLatestOnly) return this.sendOut(ids, outgoing, ids.filter((id) => this.isBackedUp(id)).length, "reliable");
    const ready: string[] = [];
    for (const id of ids) {
      if (!this.isBackedUp(id)) {
        // Anything still waiting for them goes first, so the newest arrives last.
        if (this.latestSlots.has(id)) this.sendLatest(id);
        ready.push(id);
        continue;
      }
      let slots = this.latestSlots.get(id);
      if (!slots) this.latestSlots.set(id, (slots = new Map()));
      const slotKey = `${"frame" in outgoing ? "bytes" : "message"}:${delivery.latestKey}`;
      slots.delete(slotKey);
      slots.set(slotKey, outgoing);
      if (slots.size > ROOM_LIMITS.maximumLatestOnlySlotCount) slots.delete(slots.keys().next().value!);
    }
    this.sendOut(ready, outgoing, 0, "latest_only");
  }

  /** A player's waiting latest-only messages, least recently replaced first. */
  private sendLatest(playerId: string): void {
    const slots = this.latestSlots.get(playerId);
    this.latestSlots.delete(playerId);
    for (const outgoing of slots?.values() ?? []) this.sendOut([playerId], outgoing, 0, "latest_only");
  }

  private sendOut(playerIds: string[], outgoing: Outgoing, backedUpMessageCount: number, delivery: Delivery): void {
    // A game frame, counted on each player's stay: a reliable one is kept to send again, a latest-only one only counted.
    const counted = delivery === "reliable" ? outgoing : null;
    if ("frame" in outgoing) this.sendFrame(playerIds, outgoing.frame, backedUpMessageCount, delivery, counted);
    else this.sendEach(playerIds, outgoing.text, outgoing.messageType, backedUpMessageCount, delivery, counted);
  }

  /**
   * The match moves to a version published "now": every player hears it's coming at appliesAt, and when
   * isHeld (a game server with onVersionUpdate) the game server hears it too and may switch sooner.
   */
  startVersionUpdate(versionUpdate: { versionId: string; appliesAt: string; isReloading: boolean }, isHeld: boolean): void {
    if (this.ended || this.versionUpdate?.versionId === versionUpdate.versionId) return;
    this.versionUpdate = versionUpdate;
    this.sendEach(this.everyone(), JSON.stringify({ type: "version_update", step: "coming", ...versionUpdate } satisfies ServerMessage));
    if (isHeld && this.server.onVersionUpdate) this.run(() => this.server.onVersionUpdate!(this.state, { ...versionUpdate }, this.api), "onVersionUpdate");
  }

  /**
   * A version went live under match_update_mode "next_match" while this match runs an older one: the game server
   * hears it once (onVersionAvailable) and may switch with room.applyVersionUpdate().
   */
  tellVersionAvailable(versionAvailable: VersionAvailable): void {
    if (this.ended || this.versionUpdate || this.versionAvailable?.versionId === versionAvailable.versionId) return;
    this.versionAvailable = { ...versionAvailable };
    if (this.server.onVersionAvailable) this.run(() => this.server.onVersionAvailable!(this.state, { ...versionAvailable }, this.api), "onVersionAvailable");
  }

  /** The switch is happening: every player hears it just before the room closes their connections. */
  tellVersionUpdateNow(): void {
    if (!this.versionUpdate) return;
    this.sendEach(this.everyone(), JSON.stringify({ type: "version_update", step: "now", ...this.versionUpdate } satisfies ServerMessage));
  }

  /**
   * The match moves to another version's game server with every player still connected: a version that changes no
   * file a player loads. open runs after the handlers already queued and hands over the new game server, started
   * from the match's state; a real-time room's input that waited in the old one goes on to the new one
   * (carryInput), so nothing a player sent is lost. Then onRestored runs (restoreInfo.restartReason
   * "version_switch", nothing lost), and every player hears the match is on the new version. Answers false, with
   * nothing changed, when open handed over none.
   */
  switchServer(versionId: string, open: () => Promise<{ server: GameServer<S>; state: S; carryInput?: () => void } | null>, restoreInfo: () => RestoreInfo): Promise<boolean> {
    if (this.ended) return Promise.resolve(false);
    this.queue ??= Promise.resolve();
    return new Promise((answer) => {
      this.chain(async () => {
        let opened: Awaited<ReturnType<typeof open>> = null;
        try {
          opened = this.ended ? null : await open();
        } catch (error) {
          console.error("Couldn't move the match to the new version's game server:", error);
        }
        if (!opened || this.ended) return answer(false);
        const { server, state, carryInput } = opened;
        this.server = server;
        this.state = state;
        this.maximumPlayerCount = server.maximumPlayerCount ?? ROOM_LIMITS.defaultMaximumPlayerCount;
        this.maximumSpectatorCount = server.maximumSpectatorCount ?? 0;
        this.stateTracker = server.stateSyncEnabled && !(server as { [SYNCS_STATE]?: unknown })[SYNCS_STATE] ? newStateTracker(ROOM_LIMITS.maximumStateViewSizeBytes) : null;
        prepareCopyOnce(server, this.transport.findDataFile ?? NO_DATA_FILES);
        // The new game server has sent nobody anything yet: its state sync starts everyone from a full copy.
        for (const id of this.everyone()) this.fullCopyPlayerIds.add(id);
        this.versionUpdate = null;
        this.versionAvailable = null;
        // onRestored first, on the state as the older version left it; what players sent meanwhile follows it.
        this.run(() => {
          const restored = server.onRestored?.(this.state, restoreInfo(), this.api);
          carryInput?.();
          return restored;
        }, "onRestored");
        this.sendEach(this.everyone(), JSON.stringify({ type: "version_updated", versionId } satisfies ServerMessage));
        answer(true);
      });
    });
  }

  /**
   * Zaisma will end this match at endsAt (an ISO time): every player hears it and onEnding runs, once.
   * Only Zaisma rooms call it, when the game's hosting pauses.
   */
  startEnding(endsAt: string): void {
    if (this.ended || this.endsAt !== null) return;
    this.endsAt = endsAt;
    this.dirty = true;
    this.sendEach(this.everyone(), JSON.stringify({ type: "ending", endsAt } satisfies ServerMessage));
    if (this.server.onEnding) this.run(() => this.server.onEnding!(this.state, this.api), "onEnding");
  }

  /**
   * Zaisma calls off the end startEnding announced, since the game's hosting started again: endsAt is null, every
   * player hears it and onEndingCancelled runs, once. Only Zaisma rooms call it.
   */
  cancelEnding(): void {
    if (this.ended || this.endsAt === null) return;
    this.endsAt = null;
    this.dirty = true;
    this.sendEach(this.everyone(), JSON.stringify({ type: "ending_cancelled" } satisfies ServerMessage));
    if (this.server.onEndingCancelled) this.run(() => this.server.onEndingCancelled!(this.state, this.api), "onEndingCancelled");
  }

  /** End the match: everyone hears message and why (endReason), and their connections close. */
  end(message: string, endReason: EndReason): void {
    if (this.ended) return;
    this.ended = true;
    this.listingChanged = true;
    const text = JSON.stringify({ type: "ended", message, endReason } satisfies ServerMessage);
    for (const id of [...this.players.keys(), ...this.held.keys(), ...this.spectators.keys()]) {
      if (this.isLost(id)) continue;
      this.sendText(id, text);
      this.transport.close(id, ENDED_CLOSE_CODE, "Match ended");
    }
    this.players.clear();
    this.spectators.clear();
    this.held.clear();
    this.kept.clear();
    this.reconnectUntilMs.clear();
    this.dropped.clear();
    this.resumes.clear();
    this.presence.clear();
    this.latestSlots.clear();
    this.clientLaneSeqs.clear();
    this.stateSkippedPlayerIds.clear();
  }

  /** Accepts a sequenced client-to-server latest-only frame only if it is newer than any already received for that slot. */
  private acceptClientLaneSeq(playerId: string, slotId: number, seq: number): boolean {
    if (!Number.isInteger(slotId) || !Number.isInteger(seq) || seq <= 0) return true;
    let seqs = this.clientLaneSeqs.get(playerId);
    if (!seqs) this.clientLaneSeqs.set(playerId, (seqs = new Map()));
    const last = seqs.get(slotId) ?? 0;
    if (seq <= last) return false;
    if (seqs.size >= 128 && !seqs.has(slotId)) seqs.delete(seqs.keys().next().value!);
    seqs.set(slotId, seq);
    return true;
  }

  /** The players as every player's game lists them, with why each isn't playing. */
  private list(): ListedPlayer[] {
    return [...this.players.values()].map((player) => ({ ...shownPlayer(player), awayReason: this.kept.get(player.id) ?? null }));
  }

  /** Send a binary frame to some players, counting it like text: toward each one's backlog, and the room's traffic. */
  private sendFrame(given: string[], frame: Uint8Array, backedUpMessageCount = 0, delivery: Delivery = "reliable", counted?: Outgoing | null): void {
    if (!this.transport.sendBytes) throw new Error("Sending bytes isn't available here");
    const playerIds = given.filter((id) => !this.isLost(id));
    this.countTraffic("outbound", BYTES_MESSAGE_TYPE, playerIds.length, frame.length, backedUpMessageCount);
    this.depth++;
    try {
      for (const id of playerIds) {
        const wasDatagram = this.transport.sendBytes(id, frame, delivery) === true;
        if (counted !== undefined && !wasDatagram) this.noteSentFrame(id, counted);
        this.sent(id, frame.length);
      }
    } finally {
      this.depth--;
      this.flush();
    }
  }

  private broadcastPlayers(): void {
    this.sendEach(this.everyone(), JSON.stringify({ type: "players", players: this.list(), hostPlayerId: this.hostPlayerId } satisfies ServerMessage));
    this.tellRest();
  }

  /** How long this room lets a player who hears beats go without one (welcome's beatIntervalMs): its tick when that's slower, and null for a room that doesn't tick or ticks too slowly to promise it. */
  private beatIntervalMsFor(hasBeats: boolean): number | null {
    if (!hasBeats || !this.ticking) return null;
    const tickIntervalMs = Math.ceil(1000 / this.server.ticksPerSec!);
    return tickIntervalMs > MAXIMUM_BEAT_INTERVAL_MS ? null : Math.max(ROOM_TUNING.beatIntervalMs, tickIntervalMs);
  }

  /** A beat for every connected player the running room has sent nothing for a beat's interval: their game knows the connection lives. Not to players away or hidden: their games don't listen for it. */
  private beat(): void {
    if (this.isResting || this.playingCount === 0) return;
    const nowMs = this.now();
    for (const [id, presence] of this.presence) {
      if (!presence.hasBeats || presence.hiddenAtMs !== undefined || this.kept.has(id) || this.dropped.has(id)) continue;
      if (nowMs - presence.sentAtMs < ROOM_TUNING.beatIntervalMs) continue;
      presence.sentAtMs = nowMs;
      this.transport.send(id, BEAT_TEXT);
    }
  }

  /**
   * The room stops running when nobody is playing (everyone walked away) and runs again when someone is: players who
   * hear beats are told it rests, so the silence isn't taken for a dead connection, and get a beat at once when it runs again.
   */
  private tellRest(): void {
    if (!this.ticking || this.ended) return;
    const isResting = this.playingCount === 0;
    if (isResting === this.isResting) return;
    this.isResting = isResting;
    const nowMs = this.now();
    for (const [id, presence] of this.presence) {
      if (!presence.hasBeats || this.isLost(id)) continue;
      presence.sentAtMs = nowMs;
      this.transport.send(id, isResting ? REST_TEXT : BEAT_TEXT);
    }
  }

  /** A stay's number: the room's clock and a count, so one never repeats, across a restart of the room too. */
  private newResumeNumber(): number {
    this.resumeCount = (this.resumeCount + 1) % 1000;
    return Math.floor(this.now()) * 1000 + this.resumeCount;
  }

  /**
   * A player's stay as a hello's resume finds it: carried on when the hello names it and the room still has every
   * reliable frame the player is missing (they go again, in order, as sendAgain), else a new one. A hello that said
   * no resume has no stay, and its welcome says null.
   */
  private carryOn(playerId: string, isRejoin: boolean, ask: ResumeAsk | null): { resume: WelcomeResume | null; sendAgain: Outgoing[] } {
    const kept = isRejoin ? this.resumes.get(playerId) : undefined;
    if (!ask) {
      this.resumes.delete(playerId);
      return { resume: null, sendAgain: [] };
    }
    if (kept && ask.resumeNumber === kept.resumeNumber && ask.receivedFrameCount <= kept.sentFrameCount && ask.receivedFrameCount >= kept.forgottenFrameNumber) {
      const sendAgain = kept.frames.filter((frame) => frame.frameNumber > ask.receivedFrameCount).map((frame) => frame.outgoing);
      // The count carries on from what arrived: frames that weren't kept (latest-only ones) are skipped, and those going again are counted as they go.
      kept.frames = [];
      kept.sizeBytes = 0;
      kept.sentFrameCount = ask.receivedFrameCount;
      kept.forgottenFrameNumber = ask.receivedFrameCount;
      return { resume: { resumeNumber: kept.resumeNumber, isResumed: true, receivedFrameCount: kept.receivedFrameCount }, sendAgain };
    }
    const started: Resume = { resumeNumber: this.newResumeNumber(), sentFrameCount: 0, receivedFrameCount: 0, forgottenFrameNumber: 0, frames: [], sizeBytes: 0 };
    this.resumes.set(playerId, started);
    return { resume: { resumeNumber: started.resumeNumber, isResumed: false, receivedFrameCount: 0 }, sendAgain: [] };
  }

  /** A game frame for a player, counted on their stay: a reliable one is kept to send again (outgoing), a latest-only one only counted (null). */
  private noteSentFrame(playerId: string, outgoing: Outgoing | null): void {
    const resume = this.resumes.get(playerId);
    if (!resume) return;
    const frameNumber = ++resume.sentFrameCount;
    if (outgoing === null) return;
    const nowMs = this.now();
    const sizeBytes = "frame" in outgoing ? outgoing.frame.length : outgoing.text.length;
    resume.frames.push({ frameNumber, sentAtMs: nowMs, sizeBytes, outgoing });
    resume.sizeBytes += sizeBytes;
    // While the connection is there, what's older than a comeback could need goes; once it's gone, everything waits for the player (up to the count and size).
    const oldestKeptAtMs = this.isLost(playerId) ? Number.NEGATIVE_INFINITY : nowMs - ROOM_TUNING.maximumResumeFrameAgeMs;
    while (resume.frames.length > ROOM_TUNING.maximumResumeFrameCount || resume.sizeBytes > ROOM_TUNING.maximumResumeSizeBytes || (resume.frames.length && resume.frames[0]!.sentAtMs < oldestKeptAtMs)) {
      const forgotten = resume.frames.shift()!;
      resume.sizeBytes -= forgotten.sizeBytes;
      resume.forgottenFrameNumber = forgotten.frameNumber;
    }
  }

  /** A game frame from a player arrived, counted on their stay. */
  private noteReceivedFrame(playerId: string): void {
    const resume = this.resumes.get(playerId);
    if (resume) resume.receivedFrameCount++;
  }

  /** Players in their drop's grace, each with when their time to come back would run out: saved as reconnecting, so a room that sleeps meanwhile keeps them. */
  private droppedUntilMs(): [string, number][] {
    const reconnectTimeoutSec = this.server.reconnectTimeoutSec ?? ROOM_LIMITS.defaultReconnectTimeoutSec;
    return [...this.dropped].map(([id, droppedAtMs]) => [id, droppedAtMs + Math.max(ROOM_TUNING.dropGraceMs, reconnectTimeoutSec * 1000)]);
  }

  /**
   * Send one text to several players, counting its bytes once. A player it drops for falling behind
   * leaves once everyone has it, so nobody hears of the leave before the rest of this text.
   */
  private sendEach(playerIds: Iterable<string>, text: string, messageType = ZAISMA_MESSAGE_TYPE, backedUpMessageCount = 0, delivery: Delivery = "reliable", counted?: Outgoing | null): void {
    const byteCount = utf8ByteCount(text);
    const ids = [...playerIds].filter((id) => !this.isLost(id));
    this.countTraffic("outbound", messageType, ids.length, byteCount, backedUpMessageCount);
    this.depth++;
    try {
      for (const id of ids) {
        const wasDatagram = this.sendText(id, text, byteCount, null, delivery);
        // A game frame (counted is given) counts on the player's stay, but for one that went as a datagram.
        if (counted !== undefined && !wasDatagram) this.noteSentFrame(id, counted);
      }
    } finally {
      this.depth--;
      this.flush();
    }
  }

  /**
   * Send a player a text, counting the bytes that went out to them: past
   * ROOM_TUNING.maximumUnansweredSentSizeBytes since the last probe they answered, they're dropped;
   * every ROOM_TUNING.probeSentSizeBytes, they're probed, so a backed-up connection shows as a late answer.
   * A player whose connection dropped gets nothing: nothing is sent, counted or probed until they're back.
   * Answers whether it went as a datagram, which can be lost.
   */
  private sendText(playerId: string, text: string, byteCount = utf8ByteCount(text), messageType: string | null = ZAISMA_MESSAGE_TYPE, delivery: Delivery = "reliable"): boolean {
    if (this.isLost(playerId)) return false;
    const wasDatagram = this.transport.send(playerId, text, delivery) === true;
    // sendEach counts its text once for everyone (messageType null).
    if (messageType !== null) this.countTraffic("outbound", messageType, 1, byteCount);
    this.sent(playerId, byteCount);
    return wasDatagram;
  }

  /** Bytes that went out to a player, for the probes and the backlog. */
  private sent(playerId: string, byteCount: number): void {
    const presence = this.presence.get(playerId);
    if (!presence) return;
    presence.sentAtMs = this.now();
    presence.sentByteCount += byteCount;
    if (presence.sentByteCount - presence.answeredSentByteCount > ROOM_TUNING.maximumUnansweredSentSizeBytes) this.dropBehind(playerId);
    else if (presence.sentByteCount - presence.lastProbeSentByteCount >= ROOM_TUNING.probeSentSizeBytes) this.probe(playerId);
  }

  /** Probe a player for their ping and a clock sample. Probes aren't counted as bytes sent, so a probe never sets off another. */
  private probe(playerId: string): void {
    const presence = this.presence.get(playerId);
    if (!presence || this.isLost(playerId)) return;
    const probeNumber = ++this.probeCount;
    const nowMs = this.now();
    presence.sentAtMs = nowMs;
    presence.unansweredProbes.set(probeNumber, { sentAtMs: nowMs, sentByteCount: presence.sentByteCount });
    if (presence.unansweredProbes.size > ROOM_TUNING.maximumUnansweredProbeCount) presence.unansweredProbes.delete(presence.unansweredProbes.keys().next().value!);
    presence.lastProbeAtMs = nowMs;
    presence.lastProbeSentByteCount = presence.sentByteCount;
    presence.isPingStale = false;
    const text = JSON.stringify({ type: "probe", probeNumber, serverTimeMs: nowMs, pingDurationMs: presence.pingDurationMs } satisfies ServerMessage);
    this.transport.send(playerId, text);
    this.countTraffic("outbound", ZAISMA_MESSAGE_TYPE, 1, text.length);
  }

  /**
   * A ticking room probes each player in the match, and each spectator, every ROOM_TUNING.probeIntervalSec, and drops those who stopped answering.
   * The runtime calls this on its own 2-second timer when the room ticks slower than that, so its players never hear 8 seconds of silence.
   */
  probeDue(): void {
    const nowMs = this.now();
    for (const id of this.everyone()) {
      const presence = this.presence.get(id);
      if (presence && !this.kept.has(id) && nowMs - presence.lastProbeAtMs >= ROOM_TUNING.probeIntervalSec * 1000) this.probe(id);
    }
    for (const id of [...this.presence.keys()]) this.checkAnswers(id);
  }

  /** When the oldest probe still out runs out of time for its answer, in epoch milliseconds, or null when every probe is answered. */
  nextProbeTimeoutAtMs(): number | null {
    if (this.ended) return null;
    let oldestSentAtMs: number | null = null;
    for (const [id, presence] of this.presence) {
      const oldestProbe = this.isLost(id) ? undefined : presence.unansweredProbes.values().next().value;
      if (oldestProbe && (oldestSentAtMs === null || oldestProbe.sentAtMs < oldestSentAtMs)) oldestSentAtMs = oldestProbe.sentAtMs;
    }
    return oldestSentAtMs === null ? null : oldestSentAtMs + ROOM_TUNING.probeAnswerTimeoutSec * 1000;
  }

  /** Drops every player whose oldest probe ran out of time for its answer, and nothing else: what a host that watches probes itself runs when nextProbeTimeoutAtMs comes. */
  checkProbes(): void {
    if (this.ended) return;
    for (const id of [...this.presence.keys()]) this.checkAnswers(id);
  }

  /**
   * When a player whose ping is still settling is next due a probe (tellSettlingPings), in epoch milliseconds, or null: for a
   * host that sleeps between sweeps (Zaisma's rooms). A player who just joined a room that doesn't tick is probed up to
   * ROOM_TUNING.settlingPingProbeCount more times, a probe interval apart, while each answer still moves their ping; after
   * that a changed ping waits for the next sweep, so a quiet room sleeps.
   */
  nextSettlingPingProbeAtMs(): number | null {
    if (this.ended || this.ticking) return null;
    let dueAtMs: number | null = null;
    for (const [id, presence] of this.presence) {
      if (!this.isPingSettling(id, presence)) continue;
      const atMs = presence.pingProbeAtMs + ROOM_TUNING.probeIntervalSec * 1000;
      if (dueAtMs === null || atMs < dueAtMs) dueAtMs = atMs;
    }
    return dueAtMs;
  }

  /** Probes each player whose ping is still settling and who is due one (nextSettlingPingProbeAtMs), so their game hears the changed ping and the room measures again. */
  tellSettlingPings(): void {
    if (this.ended || this.ticking) return;
    const nowMs = this.now();
    for (const [id, presence] of [...this.presence]) {
      if (!this.isPingSettling(id, presence) || nowMs - presence.pingProbeAtMs < ROOM_TUNING.probeIntervalSec * 1000) continue;
      presence.settlingPingProbeCount++;
      presence.pingProbeAtMs = nowMs;
      this.probe(id);
    }
  }

  private isPingSettling(playerId: string, presence: Presence): boolean {
    return presence.isPingStale && presence.settlingPingProbeCount < ROOM_TUNING.settlingPingProbeCount && !this.kept.has(playerId) && !this.isLost(playerId);
  }

  /** A player whose oldest unanswered probe is ROOM_TUNING.probeAnswerTimeoutSec old is dropped. */
  private checkAnswers(playerId: string): void {
    if (this.isLost(playerId)) return;
    const oldest = this.presence.get(playerId)?.unansweredProbes.values().next().value;
    if (oldest && this.now() - oldest.sentAtMs >= ROOM_TUNING.probeAnswerTimeoutSec * 1000) this.dropBehind(playerId);
  }

  /** A probe answer: the player's ping moves a quarter of the way to this sample. False if it answers no probe of theirs. */
  private answer(playerId: string, probeNumber: unknown): boolean {
    const presence = this.presence.get(playerId);
    const probe = typeof probeNumber === "number" ? presence?.unansweredProbes.get(probeNumber) : undefined;
    if (!presence || !probe) return false;
    const sampleMs = this.now() - probe.sentAtMs;
    const previousMs = presence.pingDurationMs;
    presence.pingDurationMs = Math.round(previousMs === null ? sampleMs : previousMs * 0.75 + sampleMs * 0.25);
    presence.answeredSentByteCount = probe.sentByteCount;
    for (const number of [...presence.unansweredProbes.keys()]) if (number <= (probeNumber as number)) presence.unansweredProbes.delete(number);
    // The first measurement: probe again at once, so the player's game hears its ping too, even in a room that doesn't tick.
    if (previousMs === null) this.probe(playerId);
    else if (!this.ticking && presence.pingDurationMs !== previousMs) {
      // A room that doesn't tick has no regular probes, so tell their game the new ping: now, at most once every probe interval, and the sweep sends the rest
      // (a host that sleeps between sweeps sends a joining player's first few itself: tellSettlingPings).
      const nowMs = this.now();
      if (nowMs - presence.pingProbeAtMs >= ROOM_TUNING.probeIntervalSec * 1000) {
        presence.pingProbeAtMs = nowMs;
        this.probe(playerId);
      } else presence.isPingStale = true;
    }
    // An answer is when a backed-up connection shows it caught up.
    this.soon(() => this.catchUp());
    return true;
  }

  /**
   * A player whose connection can't keep up: closed at once, so the room holds no growing backlog for
   * them, and out of the match like any lost connection, once the handler running now is done. Their
   * game reconnects by itself. The runtime's close event comes later and finds them gone.
   */
  private dropBehind(playerId: string): void {
    if (!this.presence.delete(playerId)) return;
    this.transport.close(playerId, NO_ANSWER_CLOSE_CODE, "Connection too far behind");
    // No answer for seconds, or far behind: this drop has lasted already, so the game server hears now.
    this.soon(() => this.leave(playerId, "lost", true));
  }

  /** Token bucket per player: a short burst is fine, a flood is dropped. */
  /** The second bucket, for the messages inside combined frames: each takes one, so combining never lifts how often onMessage runs past its own limit. */
  private takeCombined(playerId: string, messageCount: number): boolean {
    const nowMs = this.now();
    const bucket = this.combinedBuckets.get(playerId) ?? { tokenCount: ROOM_LIMITS.maximumCombinedGameMessageBurstCount, filledAtMs: nowMs };
    bucket.tokenCount = Math.min(ROOM_LIMITS.maximumCombinedGameMessageBurstCount, bucket.tokenCount + ((nowMs - bucket.filledAtMs) / 1000) * ROOM_LIMITS.maximumCombinedGameMessagesPerSec);
    bucket.filledAtMs = nowMs;
    this.combinedBuckets.set(playerId, bucket);
    if (bucket.tokenCount < messageCount) return false;
    bucket.tokenCount -= messageCount;
    return true;
  }

  private take(playerId: string): boolean {
    const nowMs = this.now();
    const bucket = this.buckets.get(playerId) ?? { tokenCount: ROOM_LIMITS.maximumGameMessageBurstCount, filledAtMs: nowMs };
    bucket.tokenCount = Math.min(ROOM_LIMITS.maximumGameMessageBurstCount, bucket.tokenCount + ((nowMs - bucket.filledAtMs) / 1000) * ROOM_LIMITS.maximumGameMessagesPerSec);
    bucket.filledAtMs = nowMs;
    this.buckets.set(playerId, bucket);
    if (bucket.tokenCount < 1) return false;
    bucket.tokenCount -= 1;
    return true;
  }

  /** A handler's answer becomes the state if it is one (a plain object or an array); nothing keeps the state, and anything else is a mistake that leaves it. */
  private keepAnswer(handlerName: string, answer: unknown): void {
    // A sandboxed game server hands back its state after every call; one that is not an object or an array and did not change is not an answer.
    if (answer === undefined || answer === this.state) return;
    if (handlerName === "setup" || isStateAnswer(answer)) this.state = answer as S;
    else this.gameServerFailed(badHandlerAnswer(handlerName, answer));
  }

  /**
   * A player's game says it bought something (after Zaisma.items.buy). The message only says "look now":
   * the room reads Zaisma's record itself, and each purchase ID counts once per player per room. On your
   * own server (isReceiptNeeded), the purchase's receipt must check out first, so a lying client can't
   * make the server spend calls to Zaisma.
   */
  private purchaseTold(playerId: string, message: Record<string, unknown>): void {
    const handling = this.transport.purchaseHandling;
    if (!handling || (!this.server.onPurchase && !this.server.onRefund)) return;
    const purchaseId = message.purchaseId;
    if (typeof purchaseId !== "string" || !purchaseId || purchaseId.length > MAXIMUM_PURCHASE_ID_CHARACTER_COUNT) return;
    const told = this.toldPurchaseIds.get(playerId) ?? new Set<string>();
    if (told.has(purchaseId) || told.size >= MAXIMUM_TOLD_PURCHASE_COUNT) return;
    // Counted as told only once it's believed, so a forged receipt can't use up a real purchase's ID.
    const believed = () => {
      told.add(purchaseId);
      this.toldPurchaseIds.set(playerId, told);
      this.deliverPurchases(playerId);
    };
    if (!handling.isReceiptNeeded) return believed();
    const receipt = message.receipt;
    if (typeof receipt !== "string" || !this.transport.verifyReceipt) return;
    this.transport.verifyReceipt(receipt).then(
      (claims) => {
        if (claims.sub === playerId && claims.purchase_id === purchaseId && !told.has(purchaseId)) believed();
      },
      () => undefined,
    );
  }

  /**
   * Hands a player's unhandled purchases to onPurchase and their refunds to onRefund, exactly once: each
   * only after this room wins it, marked handled after the hook, and let go when the hook threw, so their
   * next join tries again. One hand-over per player at a time; a call meanwhile looks again after it.
   */
  private deliverPurchases(playerId: string): void {
    const handling = this.transport.purchaseHandling;
    if (!handling || (!this.server.onPurchase && !this.server.onRefund)) return;
    // Zaisma's players, by player ID: an account's, or a guest's (a guest who bought on Zaisma keeps theirs in that browser; other
    // guests' last only for their pass, so they have none). A player from outside Zaisma has an ID of the developer's own.
    const kind = this.players.get(playerId)?.kind;
    if (kind !== "account" && kind !== "guest") return;
    if (this.purchasePlayerIds.has(playerId)) {
      this.purchaseAgainPlayerIds.add(playerId);
      return;
    }
    this.purchasePlayerIds.add(playerId);
    const delivery = (async () => {
      do {
        this.purchaseAgainPlayerIds.delete(playerId);
        for (const purchase of await handling.unhandledFor(playerId)) {
          const hookName = purchase.purchaseStatus === "completed" ? "onPurchase" : "onRefund";
          const hook = this.server[hookName];
          if (!hook) continue;
          if (!this.players.has(playerId) || this.ended) return;
          if (!(await handling.startHandling(playerId, purchase))) continue;
          const player = this.players.get(playerId);
          const isHandled = player && !this.ended ? await this.runPurchaseHook(() => hook.call(this.server, this.state, player, this.api, purchase), hookName) : false;
          await (isHandled ? handling.finishHandling(playerId, purchase) : handling.releaseHandling(playerId, purchase));
        }
      } while (this.purchaseAgainPlayerIds.has(playerId));
    })()
      .catch((error: unknown) => console.error("Couldn't hand purchases over:", error))
      .finally(() => {
        this.purchasePlayerIds.delete(playerId);
        this.purchaseDeliveries.delete(delivery);
      });
    this.purchaseDeliveries.add(delivery);
  }

  /** Runs onPurchase or onRefund like any handler, answering whether it finished without throwing. */
  private runPurchaseHook(hook: () => HandlerResult<S>, hookName: "onPurchase" | "onRefund"): Promise<boolean> {
    // A hook that answers at once runs at once, so a game server that never returns a promise doesn't start queueing.
    return new Promise((resolve) => {
      this.run(() => {
        let next: HandlerResult<S>;
        try {
          next = hook();
        } catch (error) {
          resolve(false);
          throw error;
        }
        if (!isPromise<void | S>(next)) {
          resolve(true);
          return next;
        }
        return next.then(
          (answered) => {
            resolve(true);
            return answered;
          },
          (error: unknown) => {
            resolve(false);
            throw error;
          },
        );
      }, hookName);
    });
  }

  /**
   * Run a game server handler. A crash in game code is logged and never takes the room down. State sync's
   * round follows a turn-based room's handlers and a real-time room's tick (isTick).
   */
  private run(handler: () => HandlerResult<S> | Promise<HandlerResult<S>>, handlerName: string, isTick = false): void {
    this.startedCount++;
    const isSyncing = this.stateTracker !== null && (isTick || !this.ticking);
    let startedAtMs: number | null = null;
    if (!this.queue) {
      let next: HandlerResult<S> | Promise<HandlerResult<S>>;
      this.depth++;
      try {
        next = handler();
      } catch (error) {
        this.gameServerFailed(error);
        this.depth--;
        this.flush();
        return;
      }
      this.depth--;
      if (!isPromise(next)) {
        this.keepAnswer(handlerName, next);
        this.dirty = true;
        if (isSyncing) this.syncState();
        this.flush();
        return;
      }
      this.queue = Promise.resolve();
      const started = next;
      handler = () => started;
      startedAtMs = this.now();
    }
    this.waitingCount++;
    this.chain(async () => {
      this.depth++;
      try {
        const returned = handler();
        const isWaiting = startedAtMs !== null || isPromise(returned);
        // Measured after the handler returns its promise, so synchronous CPU work isn't mistaken for waiting on the database.
        const waitStartedAtMs = startedAtMs ?? this.now();
        const next = isWaiting ? await returned : returned;
        if (isWaiting) this.noteWait(handlerName, this.now() - waitStartedAtMs);
        this.keepAnswer(handlerName, next);
        this.dirty = true;
        if (isSyncing) this.syncState();
      } catch (error) {
        this.gameServerFailed(error);
      } finally {
        this.waitingCount--;
        this.depth--;
        this.flush();
      }
    });
  }

  /** Names a handler that held a real-time room up while it waited, on your own server; in Zaisma's rooms the sandbox measures the wait itself. */
  private noteWait(handlerName: string, waitDurationMs: number): void {
    if (!this.ticking || handlerName === "setup" || (this.server as { [QUEUES_INPUT]?: boolean })[QUEUES_INPUT]) return;
    if (waitDurationMs >= Math.max(HANDLER_WAIT_NOTE_DURATION_MS, 1000 / this.server.ticksPerSec!)) this.noteHandlerWait(handlerName, waitDurationMs, this.now());
  }

  /** Queue work after the handlers already queued. Work queued as a handler ends is that handler's own (settled waits for it). */
  private chain(work: () => Promise<void> | void): void {
    const linkIndex = ++this.linkCount;
    const link = this.queue!.then(() => {
      this.runningLinkIndex = linkIndex;
      return work();
    });
    if (this.isFlushing) {
      const followUp = { link, linkIndex, parentLinkIndex: this.runningLinkIndex };
      this.followUps.add(followUp);
      void link.then(() => this.followUps.delete(followUp));
    }
    this.queue = link;
  }
}

/** The calls that change the room, send from it or grant from it: not for canJoin or stateView, which only decide and answer. */
const CHANGING_CALLS = ["broadcast", "send", "broadcastBytes", "sendBytes", "end", "setListed", "setOpen", "setFriendJoinsEnabled", "setKept", "setInfo", "reserve", "kick", "moveTo", "sendToRoom", "sendToEveryRoom", "startTask", "applyVersionUpdate", "grantAvatarItem", "awardAchievement"] as const;

/** A room that reads like the room but throws room_call_unavailable for every call that changes it, for the handler named. */
function readOnlyRoom(room: Room, handlerName: string): Room {
  const view = Object.create(room) as Room;
  for (const call of CHANGING_CALLS) {
    Object.defineProperty(view, call, {
      value: () => {
        throw new GameServerError("room_call_unavailable", `room.${call}`, `${handlerName} can't change the room.`, `Only read from room in ${handlerName}; change the room in the handlers that run after it, like onJoin or onMessage.`);
      },
    });
  }
  return view;
}

/** Whether a handler's answer can be the state: a plain object (prototype Object.prototype or null) or an array. */
export function isStateAnswer(given: unknown): boolean {
  if (Array.isArray(given)) return true;
  if (typeof given !== "object" || given === null) return false;
  const prototype = Object.getPrototypeOf(given);
  return prototype === Object.prototype || prototype === null;
}

/** The mistake of a handler answering something that isn't a state; the state stays as it was. */
export function badHandlerAnswer(handlerName: string, answer: unknown): GameServerError {
  const given = typeof answer === "string" ? `the text ${JSON.stringify(answer.slice(0, 60))}` : answer === null ? "null" : typeof answer === "object" ? `a ${(answer as { constructor?: { name?: string } }).constructor?.name ?? "non-plain"} object` : String(answer).slice(0, 60);
  return new GameServerError("bad_handler_answer", handlerName, `${handlerName} answered ${given}, so the state stayed as it was.`, "Answer the new state as a plain object or an array, or answer nothing to keep the state.");
}

function isPromise<T>(given: unknown): given is Promise<T> {
  return typeof (given as { then?: unknown } | null)?.then === "function";
}

/** What the room knows about a player in the match, for the away checks. */
interface Presence {
  /** When the room last heard from them (any message but a ping or a probe answer). */
  seenAtMs: number;
  /** Since when their game has been hidden, as their game said. */
  hiddenAtMs?: number;
  /** The idle check their game asked for, for idleCheck "client". */
  clientIdle: ClientIdle;
  /** UTF-8 bytes the room has sent them since they joined, probes aside. */
  sentByteCount: number;
  /** What sentByteCount was when the last probe they answered went out. */
  answeredSentByteCount: number;
  /** What sentByteCount was when their last probe went out. */
  lastProbeSentByteCount: number;
  lastProbeAtMs: number;
  /** Probes they haven't answered yet, by probe number, oldest first. */
  unansweredProbes: Map<number, { sentAtMs: number; sentByteCount: number }>;
  /** Their smoothed round trip in milliseconds (room.pingDurationMs), or null until they answer a probe. */
  pingDurationMs: number | null;
  /** When a probe last went out only to tell their game a changed ping (a room that doesn't tick). */
  pingProbeAtMs: number;
  /** Their ping changed and their game hasn't heard it yet: the sweep probes them, and tellSettlingPings while their ping settles. */
  isPingStale: boolean;
  /** How many probes went out to settle their ping since they joined (ROOM_TUNING.settlingPingProbeCount at most). */
  settlingPingProbeCount: number;
  /** Their hello said resume: their game listens for beats in a running room. */
  hasBeats: boolean;
  /** When the room last sent them anything: a beat goes once that's ROOM_TUNING.beatIntervalMs ago. */
  sentAtMs: number;
}

/** A ticking room slower than this doesn't promise beats: its players' games notice a dead connection by its probes. */
const MAXIMUM_BEAT_INTERVAL_MS = 1000;

/**
 * A player's stay, as their game can carry it on after a dropped connection: its number (said in the welcome), how
 * many game frames the room sent and had on it, the reliable ones it keeps to send again, oldest first, with their
 * size together, and the number of the newest one it no longer has (a comeback missing that one or an older starts anew).
 */
/** A player's stay as a room that restarts on purpose keeps it: what a comeback is counted against, and the frames it could still ask for. */
export interface SavedStay {
  resumeNumber: number;
  sentFrameCount: number;
  receivedFrameCount: number;
  forgottenFrameNumber: number;
  frames: { frameNumber: number; sizeBytes: number; outgoing: SavedOutgoing }[];
}

/** A game's message or bytes as kept for a comeback: see Outgoing. */
export type SavedOutgoing = { text: string; messageType: string } | { frame: Uint8Array; messageType: string };

/** What a room that restarts on purpose keeps beside its state (RoomCore.plannedRestart): the players connected as it stopped, and each one's stay. */
export interface PlannedRestart {
  playerIds: string[];
  stays: Record<string, SavedStay>;
}

interface Resume {
  resumeNumber: number;
  sentFrameCount: number;
  receivedFrameCount: number;
  forgottenFrameNumber: number;
  frames: { frameNumber: number; sentAtMs: number; sizeBytes: number; outgoing: Outgoing }[];
  sizeBytes: number;
}

/** A player's presence as they come in: nothing sent and nothing measured yet. A room waking from sleep starts its probes afresh. */
function newPresence(seenAtMs: number, clientIdle: ClientIdle, hasBeats = false): Presence {
  return { seenAtMs, clientIdle, hasBeats, sentAtMs: seenAtMs, sentByteCount: 0, answeredSentByteCount: 0, lastProbeSentByteCount: 0, lastProbeAtMs: 0, unansweredProbes: new Map(), pingDurationMs: null, pingProbeAtMs: Number.NEGATIVE_INFINITY, isPingStale: false, settlingPingProbeCount: 0 };
}

/** A game's message or bytes on their way out: the text or binary frame, and its type for the traffic counts. */
type Outgoing = SavedOutgoing;

/** How many bytes a text takes on the wire. */
function utf8ByteCount(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** The idle check a player's game asked for, from its hello or back message: a timeout within the limits, and whether to check at all. */
export function clientIdle(given: unknown): ClientIdle {
  const asked = (given && typeof given === "object" ? given : {}) as Record<string, unknown>;
  const out: ClientIdle = {};
  if (typeof asked.idleTimeoutSec === "number" && Number.isFinite(asked.idleTimeoutSec)) {
    out.idleTimeoutSec = Math.min(ROOM_LIMITS.maximumIdleTimeoutSec, Math.max(ROOM_LIMITS.minimumIdleTimeoutSec, Math.round(asked.idleTimeoutSec)));
  }
  if (typeof asked.idleCheckEnabled === "boolean") out.idleCheckEnabled = asked.idleCheckEnabled;
  return out;
}

/** A name and labels within the limits, with hidden characters dropped. Fields left out stay out. */
export function tidyRoomInfo(nameAndLabels: RoomInfo): Partial<Pick<RoomSettings, "name" | "labels">> {
  return checks.tidyRoomInfo(nameAndLabels);
}
