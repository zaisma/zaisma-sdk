// The sword without a phone: the mouse, or a finger on a touch screen, moves the blade. Where the pointer is on the
// screen is where the blade points, so a quick sweep across the rival is a cut and holding still across their swing
// is a parry. It answers a stance (stance.js), the same kind a rival stands in.

/** How much of the way to the pointer the blade goes each frame at 60 frames a second: a little give, no lag. */
const FOLLOW_SHARE_NUMBER = 0.55;

/** Where the blade rests with nothing moving it: a little right of the middle, a little up. */
const REST_X = 0.35;
const REST_Y = 0.1;

/** The stance for a blade pointing at x, y: -1 at the left and bottom, 1 at the right and top. */
function stanceAt(x, y) {
  const acrossNumber = Math.abs(x);
  return {
    handM: [x * 0.3, -0.14 + y * 0.3, -0.3 - (1 - acrossNumber) * 0.06],
    bladeWay: [x * 0.85, 0.22 + y * 0.9, -0.85],
    leanM: [x * 0.04, 0, -0.03],
    isTwoHanded: true,
  };
}

/**
 * Follows the pointer over element. In split screen, setArea({ leftPx, topPx, widthPx, heightPx }) is this player's
 * part of it, from the element's top left, and null all of it. Answers { stance(deltaSec), hasMoved, setArea, stop() }.
 */
export function createPointerSword(element) {
  let area = null;
  let targetX = REST_X;
  let targetY = REST_Y;
  let x = targetX;
  let y = targetY;
  let hasMoved = false;
  /** On a touch screen the sword is the finger that landed on the right of the screen: the left is the stick's. */
  let swordPointerId = null;
  const moved = (event) => {
    // A phone's cursor steers the menus, never the sword: a phone that plays is the sword itself.
    if (event.zaismaPhoneSeatIndex !== undefined) return;
    const whole = element.getBoundingClientRect();
    const box = area ? { left: whole.left + area.leftPx, top: whole.top + area.topPx, width: area.widthPx, height: area.heightPx } : whole;
    if (box.width === 0 || box.height === 0) return;
    if (event.pointerType === "touch") {
      if (event.type === "pointerdown" && event.clientX - box.left > box.width * 0.4) swordPointerId = event.pointerId;
      if (event.pointerId !== swordPointerId) return;
    }
    // -1 at the left and bottom, 1 at the right and top, the screen's middle a little below the rival's chest.
    targetX = Math.max(-1, Math.min(1, ((event.clientX - box.left) / box.width) * 2 - 1));
    targetY = Math.max(-1, Math.min(1, 1 - ((event.clientY - box.top) / box.height) * 2 + 0.15));
    hasMoved = true;
  };
  element.addEventListener("pointermove", moved);
  element.addEventListener("pointerdown", moved);
  return {
    get hasMoved() {
      return hasMoved;
    },
    stance(deltaSec) {
      const shareNumber = 1 - (1 - FOLLOW_SHARE_NUMBER) ** (deltaSec * 60);
      x += (targetX - x) * shareNumber;
      y += (targetY - y) * shareNumber;
      return stanceAt(x, y);
    },
    setArea(nextArea) {
      area = nextArea;
    },
    stop() {
      element.removeEventListener("pointermove", moved);
      element.removeEventListener("pointerdown", moved);
    },
  };
}

/**
 * The sword on a controller (or a phone held as one): the look stick points the blade, as far as it's pushed, and it
 * rests when the stick is let go; a quick flick across is a cut, holding across a swing a parry. input is the input
 * piece's, for one player. Answers { stance(deltaSec) }.
 */
export function createStickSword(input) {
  let x = REST_X;
  let y = REST_Y;
  return {
    stance(deltaSec) {
      // The input piece turns a view by the stick's push: what it turned this frame, over the most it turns, is the push.
      const mostRad = input.settings.get("gamepadLookRadPerSec") * Math.max(deltaSec, 1 / 240);
      const pushX = Math.max(-1, Math.min(1, input.lookRad.x / mostRad));
      const pushY = Math.max(-1, Math.min(1, input.lookRad.y / mostRad));
      const targetX = REST_X * (1 - Math.abs(pushX)) + pushX;
      const targetY = REST_Y * (1 - Math.abs(pushY)) + pushY;
      const shareNumber = 1 - (1 - FOLLOW_SHARE_NUMBER) ** (deltaSec * 60);
      x += (targetX - x) * shareNumber;
      y += (targetY - y) * shareNumber;
      return stanceAt(x, y);
    },
  };
}
