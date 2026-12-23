import type { AchievementAwardResult } from "./achievements.ts";
import type { AvatarItemGrantResult } from "./avatar-items.ts";
import type { GameDatabase } from "./database.ts";
import type { PlayerKind, ReceiptClaims } from "./pass.ts";
import type { KeptRoomRestore, KeptRoomRestoreList } from "./room-calls.ts";

/**
 * What onRequest, onSchedule and onWebhook reach besides what they're given: the game's own database, the
 * same one its rooms use, its secrets, receipt checks, and the game's live rooms. Room messages sent from here
 * reach rooms with senderKind "server"; on your own server they reach the Node runner's own rooms.
 */
export interface Server {
  database: GameDatabase;
  /**
   * The game's secrets, by name, like server.secrets.DISCORD_WEBHOOK_URL: set per game on Zaisma
   * (set_secret) and never shown again, or the environment variables on your own server.
   */
  secrets: Readonly<Record<string, string>>;
  /** A data file the game server ships beside its code, by its path from the zaisma-server/ folder, as room.readDataFile reads it. */
  readDataFile(path: string): ArrayBuffer;
  /** Check a purchase's receipt, as room.verifyReceipt does: the runtime fills in Zaisma's keys and this game. */
  verifyReceipt(receipt: string): Promise<ReceiptClaims>;
  /** Give a player one of this game's avatar items, as room.grantAvatarItem does: outside a room, for something a request, a schedule or a webhook found they earned. */
  grantAvatarItem(playerId: string, itemName: string): Promise<AvatarItemGrantResult>;
  /** Award a player one of this game's achievements, as room.awardAchievement does: outside a room, for something a request, a schedule or a webhook found they earned. */
  awardAchievement(playerId: string, achievementName: string): Promise<AchievementAwardResult>;
  /** Send a message to one of the game's live rooms by its code, as room.sendToRoom does. isDelivered is false when no such room is running or it's busy. */
  sendToRoom(roomCode: string, message: unknown): Promise<{ isDelivered: boolean }>;
  /** Send a message to every live room of the game with someone in it, or those holding every label given, as room.sendToEveryRoom does. */
  sendToEveryRoom(message: unknown, roomSelection?: RoomSelection): Promise<{ roomCount: number }>;
  /** The game's live rooms, or those holding every label given, newest first, up to 500. */
  listRooms(roomSelection?: RoomSelection): Promise<{ rooms: LiveRoom[] }>;
  /** One live room and who's in it, players then spectators, or null when no such room is running. */
  getRoom(roomCode: string): Promise<{ room: LiveRoom; players: RoomPlayer[] } | null>;
  /** Remove a player from a live room, as room.kick does there: its onLeave hears reason "kicked". isDone is false when the room or the player isn't there. */
  kickFromRoom(roomCode: string, playerId: string, kickOptions?: KickOptions): Promise<{ isDone: boolean }>;
  /** End a live room's match, as room.end does there: its players hear message. isDone is false when no such room is running. */
  endRoom(roomCode: string, message?: string): Promise<{ isDone: boolean }>;
  /**
   * Put a kept room's world back as it was at a moment in the last 30 days (an ISO time). Who may do this is your game's own rule, so
   * check it first. Players in the room drop for a second or two and reconnect, and its onRestored runs with restoreInfo.keptRoomRestore;
   * tell them your own way. Called from inside that room, the room starts over, so nothing after the call runs on it.
   */
  restoreKeptRoom(roomCode: string, restoreOptions: { restoreToAt: string }): Promise<KeptRoomRestore>;
  /** Put a kept room's world back as it was just before an earlier restore, for 30 days after it. */
  undoKeptRoomRestore(roomCode: string, keptRoomRestoreId: string): Promise<KeptRoomRestore>;
  /** What a restore screen draws from: the earliest moment the world can go back to, and its restores, newest first. */
  listKeptRoomRestores(roomCode: string): Promise<KeptRoomRestoreList>;
}

/**
 * Why a player isn't playing: no input (idle), the game hidden in a real-time room, or lost: their
 * connection dropped, and the room keeps them for reconnectTimeoutSec.
 */
export type AwayReason = "idle" | "hidden" | "lost";

export interface KickOptions {
  message?: string;
  keepOut?: boolean;
}

/** Which rooms a call means: those holding every label given, like { Map: "Docks" }; leave labels out for every room. */
export interface RoomSelection {
  labels?: Record<string, string>;
}

/** One of the game's live rooms, as listRooms answers it. createdAt is an ISO time; continent is where it runs, like EU, or null. */
export interface LiveRoom {
  roomCode: string;
  name: string | null;
  labels: Record<string, string>;
  playerCount: number;
  maximumPlayerCount: number;
  spectatorCount: number;
  isListed: boolean;
  isOpen: boolean;
  isKept: boolean;
  versionId: string | null;
  continent: string | null;
  createdAt: string;
}

/** Someone in a live room, as server.getRoom answers: a player, or a spectator (isSpectator), with why they're away (awayReason) and when they joined (an ISO time). */
export interface RoomPlayer {
  playerId: string;
  name: string;
  kind: PlayerKind;
  isAway: boolean;
  awayReason: AwayReason | null;
  joinedAt: string;
  isSpectator: boolean;
}
