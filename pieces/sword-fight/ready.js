// The warm-up yard's guide, once Zaisma's own setup window has the phone and the camera working (window.zaismaMotion.setUp, in
// main.js): a few swings that land on the practice partner and a step aside, each ticking only when it's really done, with the
// fight behind it (play.js, against PRACTICE_PARTNER in rivals.js) showing the player their own fighter copying them all along.
// "Mouse and keys instead" leaves at any step.

/** Swings that land on the partner (hits and parried cuts), and how far a step aside goes, metres. */
const LANDED_SWING_COUNT = 3;
const SIDESTEP_M = 0.15;

const STEPS = [
  { stepName: "swing", title: "Swing at your partner" },
  { stepName: "step", title: "Step aside" },
];

/** Whether a phone is connected to this screen. */
export function isPhoneConnected() {
  const seats = window.zaismaPhoneLink?.seats() ?? [];
  return seats.some((seat) => seat.is_connected);
}

/** Whether the camera is on for this game. */
export function isCameraOn() {
  return window.zaismaCamera?.status() === "on";
}

/**
 * Opens the guide over the warm-up yard. state() is the fight's state (its near fighter's sideM); onDone() is told when every step is done and the player goes on, onKeys() when they leave for
 * mouse and keys. onStepsDone(isDone) is told as the steps finish: while they're under way the phone is the sword, and once done it
 * points at the way on. Answers { heard(event), stop }: give it the fight's events, so it counts the swings that land.
 */
export function startGuide({ state, onDone, onKeys, onStepsDone = () => {} }) {
  const card = document.getElementById("ready");
  const list = card.querySelector(".steps");
  const goButton = card.querySelector("#ready-go");
  card.hidden = false;
  const done = { swing: false, step: false };
  let landedCount = 0;
  let isStopped = false;

  goButton.onclick = () => {
    if (Object.values(done).every(Boolean)) onDone();
  };
  card.querySelector("#ready-keys").onclick = () => onKeys();

  /** The words under the step the player is on. */
  function detail(stepName) {
    const line = document.createElement("p");
    if (stepName === "swing") line.textContent = `Swing your phone like a sword at your partner. ${landedCount} of ${LANDED_SWING_COUNT}.`;
    if (stepName === "step") line.textContent = "Now take a real step to the side, the way you dodge a cut.";
    return line;
  }

  let drawnKey = "";
  function draw() {
    const currentStep = STEPS.find((step) => !done[step.stepName]) ?? null;
    const key = JSON.stringify([done, currentStep?.stepName, landedCount]);
    if (key === drawnKey) return;
    drawnKey = key;
    list.replaceChildren(...STEPS.map((step) => {
      const row = document.createElement("li");
      row.className = done[step.stepName] ? "is-done" : step === currentStep ? "is-now" : "";
      const title = document.createElement("b");
      title.textContent = step.title;
      row.append(title);
      if (step === currentStep) row.append(detail(step.stepName));
      return row;
    }));
    onStepsDone(currentStep === null);
    goButton.classList.toggle("lead", currentStep === null);
    goButton.textContent = currentStep === null ? "Into the courtyard" : "Finish the steps first";
  }

  function frame() {
    if (isStopped) return;
    requestAnimationFrame(frame);
    if (landedCount >= LANDED_SWING_COUNT) done.swing = true;
    if (done.swing && Math.abs(state().fighters[0]?.sideM ?? 0) >= SIDESTEP_M) done.step = true;
    draw();
  }
  requestAnimationFrame(frame);

  return {
    heard(event) {
      const isMine = (event.eventKind === "hit" && event.byFighterIndex === 0) || (event.eventKind === "clash" && event.parriedFighterIndex === 0);
      if (isMine) landedCount += 1;
    },
    stop() {
      isStopped = true;
      card.hidden = true;
    },
  };
}
