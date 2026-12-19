// A player as themselves: the look they keep across Zaisma (Zaisma.player.getAvatar), as a player on this court wears
// it. A guest has the look Zaisma gives them; away from Zaisma, with nobody to ask, a player is in the game's own look
// (players.js). The same file is in the pickleball and tennis starters.

/** Asking for a look gives up after this long, milliseconds: a match never waits on it. */
const ASK_TIMEOUT_MS = 2500;
/** Nothing worn in a hand: the hands hold what's played with. */
const HELD_ITEM_NAMES = ["knight_sword", "knight_shield"];

/** Where a worn item's part is: the fighter's clothes come with the body, the rest with the wardrobe; null with none of its own. */
function partUrlOf(itemName) {
  if (!/^[a-z][a-z_]*$/.test(itemName) || itemName.startsWith("stand_in_") || HELD_ITEM_NAMES.includes(itemName)) return null;
  return new URL(`../pieces/@zaisma/${itemName.startsWith("fighter_") ? "body" : "wardrobe"}/parts/${itemName.replaceAll("_", "-")}/part.json`, import.meta.url).href;
}

/** ownLook (players.js) with a player's avatar in place of its body and clothes; its colours and what it holds stay. */
function lookOf(avatar, ownLook) {
  return {
    ...ownLook,
    /** What they wear if this one can't be dressed. */
    ownLook,
    eyesName: avatar.eyesName,
    settings: { skinColor: avatar.skinColor, hairColor: avatar.hairColor, eyeColor: avatar.eyeColor, mouthName: avatar.mouthName, shapeGirlPct: avatar.bodyBaseName === "girl" ? 100 : 0 },
    hairName: avatar.hairName,
    worn: avatar.wornItemNames.map((itemName, itemIndex) => ({ partName: itemName, partUrl: partUrlOf(itemName), colors: avatar.wornItemColors?.[itemIndex] ?? null })).filter((each) => each.partUrl),
  };
}

/**
 * The look of playerId, or of whoever plays here when it's null, on ownLook's seat. Never throws: ownLook itself when
 * there's nobody to ask, or no answer in time.
 */
export async function avatarLook(ownLook, playerId = null) {
  const player = window.Zaisma?.player;
  if (!player?.getAvatar) return ownLook;
  try {
    const avatar = await Promise.race([playerId === null ? player.getAvatar() : player.getAvatar(playerId), new Promise((resolve) => setTimeout(resolve, ASK_TIMEOUT_MS, null))]);
    return avatar ? lookOf(avatar, ownLook) : ownLook;
  } catch {
    return ownLook;
  }
}
