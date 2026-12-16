/**
 * Avatar items: what a player earns in a game and then wears on their avatar in every game on Zaisma, the game
 * credited beside it. A game declares its own (the developer API's set_avatar_item) and its game server grants one
 * when a player earns it: room.grantAvatarItem(playerId, itemName), or server.grantAvatarItem outside a room.
 */

/** One of this game's avatar items, as a grant answers it: enough to tell the player what they earned, and to draw it. */
export interface AvatarItem {
  /** The item's ID, the same in every game: "avatar_item_…". */
  id: string;
  /** Its name in this game, like "dragon_slayer_cape". */
  itemName: string;
  /** What players see it called. */
  label: string;
  /** The wear slot it's worn in: head, face, neck, shoulders, back, waist, top, bottom, feet, right_hand or left_hand. */
  slotName: string;
  /** The starter wardrobe's part that draws it (@zaisma/character's AVATAR_ITEMS), like "adventurer_cloak". */
  partItemName: string;
  /** "#rrggbb", the part's main colour on this item; null for a part with none to set. */
  mainColor: string | null;
  /** "#rrggbb", the part's accent on this item; null for a part with none. */
  accentColor: string | null;
}

/** What a grant answers: the item, and whether the player owned it already (then nothing new was made). */
export interface AvatarItemGrantResult {
  avatarItem: AvatarItem;
  isAlreadyOwned: boolean;
}

/**
 * Why a grant didn't happen. account_needed: the player is a guest, who keeps nothing: ask them to sign in
 * (the game's page calls Zaisma.player.signIn()), then grant again. no_avatar_item: the game has no avatar item by that
 * name (a game grants only its own). bad_player_id: not a player ID. slow_down: too many grants to one player in a
 * minute. unavailable: grants can't be made here or just now; try again later.
 */
export type AvatarItemErrorCode = "account_needed" | "no_avatar_item" | "bad_player_id" | "slow_down" | "unavailable";

export const AVATAR_ITEM_ERROR_CODES: readonly AvatarItemErrorCode[] = ["account_needed", "no_avatar_item", "bad_player_id", "slow_down", "unavailable"];

/** A grant that didn't happen, with its code and what to do. Check error.name and error.code, not instanceof: in Zaisma rooms it isn't your copy's class. */
export class AvatarItemError extends Error {
  readonly code: AvatarItemErrorCode;
  readonly fix: string;
  constructor(code: AvatarItemErrorCode, message: string, fix: string) {
    super(`${message} ${fix} (${code})`);
    this.name = "AvatarItemError";
    this.code = code;
    this.fix = fix;
  }
}

/** room.grantAvatarItem and server.grantAvatarItem where the runtime can't reach Zaisma's record of who owns what. */
export const NO_AVATAR_ITEM_GRANTS = (): Promise<AvatarItemGrantResult> =>
  Promise.reject(new AvatarItemError("unavailable", "Avatar items can't be granted here.", "Run the game server in Zaisma rooms, or with the Node runner and an API key with purchase_access write for this game as zaismaKey (ZAISMA_KEY)."));

/** What Zaisma answers a grant with, before it's a result or an AvatarItemError: the same from the rooms Worker and the developer API. */
export type AvatarItemGrantAnswer = AvatarItemGrantResult | { errorCode: AvatarItemErrorCode; message: string; fix: string };

/** A grant's answer as room.grantAvatarItem gives it: the result, or the error thrown. */
export function avatarItemGrantOf(answer: AvatarItemGrantAnswer): AvatarItemGrantResult {
  if ("errorCode" in answer) throw new AvatarItemError(AVATAR_ITEM_ERROR_CODES.includes(answer.errorCode) ? answer.errorCode : "unavailable", answer.message, answer.fix);
  return { avatarItem: answer.avatarItem, isAlreadyOwned: answer.isAlreadyOwned };
}
