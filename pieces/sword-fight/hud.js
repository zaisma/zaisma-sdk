// What's written over the fight: the crest (each side's health and name, the round and who won which), a banner for
// rounds, a short call for parries and a hint line. It reads the fight's state (play.js) and draws nothing of its own
// in the world.

const hud = document.getElementById("hud");
const bannerElement = document.getElementById("banner");
const callElement = document.getElementById("call");
const hintElement = document.getElementById("hint");
let bannerTimer = null;
let callTimer = null;

/** More health than this is a partner that can't lose (the warm-up's): its health isn't drawn. */
const MAXIMUM_DRAWN_HEALTH_PCT = 100;

/** Shows the crest: both sides' health and names, the round and who won which; names is the two sides' names, near first. */
export function showSides(state, names) {
  hud.hidden = false;
  state.fighters.forEach((fighter, fighterIndex) => {
    const side = hud.querySelector(`[data-fighter-index="${fighterIndex}"]`);
    side.querySelector(".name").textContent = names[fighterIndex];
    // The bar: what's left, and behind it, draining after a moment, what the last hit took.
    const health = side.querySelector(".health");
    const startPct = state.healthPcts[fighterIndex];
    health.classList.toggle("endless", startPct > MAXIMUM_DRAWN_HEALTH_PCT);
    const leftPct = `${Math.max(0, Math.min(100, (fighter.healthPct / startPct) * 100))}%`;
    health.querySelector(".left").style.width = leftPct;
    health.querySelector(".lost").style.width = leftPct;
  });
  hud.querySelector(".round b").textContent = String(state.roundNumber ?? 1);
  const rounds = hud.querySelector(".rounds");
  const pips = [
    ...Array.from({ length: state.roundsToWinCount }, (_, roundIndex) => ["near", roundIndex < state.fighters[0].roundWinCount]),
    null,
    ...Array.from({ length: state.roundsToWinCount }, (_, roundIndex) => ["far", roundIndex < state.fighters[1].roundWinCount]),
  ];
  rounds.replaceChildren(...pips.map((pip) => {
    if (!pip) return document.createElement("em");
    const element = document.createElement("i");
    element.className = `${pip[0]}${pip[1] ? " won" : ""}`;
    return element;
  }));
}

export function hideSides() {
  hud.hidden = true;
}

/** A big line in the middle for a moment: a round starting, a round won. */
export function showBanner(text, durationMs = 1600) {
  bannerElement.textContent = text;
  bannerElement.classList.add("shown");
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => bannerElement.classList.remove("shown"), durationMs);
}

/** A short call under it: a parry, a stagger. */
export function showCall(text, color, durationMs = 900) {
  callElement.textContent = text;
  callElement.style.color = color;
  callElement.classList.add("shown");
  clearTimeout(callTimer);
  callTimer = setTimeout(() => callElement.classList.remove("shown"), durationMs);
}

/** The line at the bottom: how to hold the sword, or nothing. */
export function showHint(text) {
  hintElement.textContent = text;
  hintElement.style.opacity = text ? "1" : "0";
}
