// The sword without a phone: the mouse, or a finger on a touch screen, moves the blade. Where the pointer is on the
// screen is where the blade points, so a quick sweep across the rival is a cut and holding still across their swing
// is a parry. It answers a stance (stance.js), the same kind a rival stands in.

/** How much of the way to the pointer the blade goes each frame at 60 frames a second: a little give, no lag. */
const FOLLOW_SHARE_NUMBER = 0.55;

/** Follows the pointer over element. Answers { stance(deltaSec), hasMoved, stop() }. */
export function createPointerSword(element) {
  let targetX = 0.35;
  let targetY = 0.1;
  let x = targetX;
  let y = targetY;
  let hasMoved = false;
  /** On a touch screen the sword is the finger that landed on the right of the screen: the left is the stick's. */
  let swordPointerId = null;
  const moved = (event) => {
    // A phone's cursor steers the menus, never the sword: a phone that plays is the sword itself.
    if (event.zaismaPhoneSeatIndex !== undefined) return;
    const box = element.getBoundingClientRect();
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
      const acrossNumber = Math.abs(x);
      return {
        handM: [x * 0.3, -0.14 + y * 0.3, -0.3 - (1 - acrossNumber) * 0.06],
        bladeWay: [x * 0.85, 0.22 + y * 0.9, -0.85],
        leanM: [x * 0.04, 0, -0.03],
        isTwoHanded: true,
      };
    },
    stop() {
      element.removeEventListener("pointermove", moved);
      element.removeEventListener("pointerdown", moved);
    },
  };
}
