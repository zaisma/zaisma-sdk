// The coach: a small moving picture of the move to make, with a few words, until you make it. One for each way of
// playing (mouse, finger, phone) and each stroke (the serve, a rally shot). Every picture is a drawing that loops; the
// game hides it when you hit.

/** The words under each picture, by way of playing and stroke. */
const WORDS = {
  mouse: { serve: "Click, then swipe down through it", rally: "Sweep through the ball" },
  finger: { serve: "Hold a finger still, then swipe down through it", rally: "Swipe through the ball" },
  phone: { serve: "Hold the button, then swing over", rally: "Swing through the ball" },
};

const BALL = `<circle class="coach-ball" cx="0" cy="0" r="8.5" fill="#d9f23a" stroke="#10131f" stroke-width="1.8"/>`;
const CURSOR = `<path transform="scale(1.45)" d="M0 0 L0 20 L5 15 L9 24 L12 22.5 L8 14 L15 14 Z" fill="#fff" stroke="#10131f" stroke-width="1.6" stroke-linejoin="round"/>`;
const FINGER = `<circle r="12" fill="rgba(255,255,255,0.9)" stroke="#10131f" stroke-width="1.6"/>`;
const PRESS = `<circle class="coach-press" r="8" fill="none" stroke="#d9f23a" stroke-width="2.5"/>`;
/** A phone held as a racket's grip: its foot at the pivot, its screen with a big button. */
const PHONE = `<g><rect x="-9" y="-46" width="18" height="34" rx="4" fill="#1d2230" stroke="#fff" stroke-width="1.8"/><rect x="-5.5" y="-42" width="11" height="26" rx="2" fill="#2a74dc"/><circle cy="-24" r="3.6" fill="#d9f23a"/></g><path d="M0 -12 V0" stroke="#fff" stroke-width="5" stroke-linecap="round"/>`;
/** The racket the phone becomes, faint above it. */
const GHOST_RACKET = `<ellipse cx="0" cy="-70" rx="13" ry="17" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="2.5"/>`;

/** Each picture: an SVG 140 by 100, its parts moving by the CSS below. */
function pictureFor(kind, stroke) {
  if (kind === "phone" && stroke === "serve") {
    return `<g class="coach-toss" transform="translate(70 0)">${BALL}</g>
      <g transform="translate(70 92)"><g class="coach-phone-over">${GHOST_RACKET}${PHONE}</g></g>`;
  }
  if (kind === "phone") {
    return `<g class="coach-come" transform="translate(70 34)">${BALL}</g>
      <g transform="translate(70 96)"><g class="coach-phone-across">${GHOST_RACKET}${PHONE}</g></g>`;
  }
  const pointer = kind === "finger" ? FINGER : CURSOR;
  if (stroke === "serve") {
    return `<path class="coach-trail-down" d="M70 12 V82" stroke="#d9f23a" stroke-width="5" stroke-linecap="round" fill="none"/>
      <g class="coach-toss" transform="translate(70 0)">${BALL}</g>
      <g class="coach-pointer-serve">${PRESS}${pointer}</g>`;
  }
  return `<path class="coach-trail-across" d="M22 64 Q70 44 118 60" stroke="#d9f23a" stroke-width="5" stroke-linecap="round" fill="none"/>
    <g class="coach-come" transform="translate(70 50)">${BALL}</g>
    <g class="coach-pointer-rally">${pointer}</g>`;
}

const STYLE = `
#coach { position: fixed; left: 50%; bottom: max(16px, env(safe-area-inset-bottom)); transform: translateX(-50%); display: flex; align-items: center; gap: 12px; padding: 8px 18px 8px 10px; border-radius: 18px; background: rgba(10, 14, 30, 0.62); border: 1px solid rgba(255, 255, 255, 0.16); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); color: #fff; pointer-events: none; animation: coach-in 0.35s cubic-bezier(0.2, 1.4, 0.4, 1) both; max-width: calc(100% - 24px); box-sizing: border-box; }
#coach[hidden] { display: none; }
#coach svg { width: 118px; height: 84px; flex: none; overflow: visible; }
#coach b { font: italic 800 16px/1.15 ui-rounded, "SF Pro Rounded", Nunito, system-ui, sans-serif; }
@keyframes coach-in { from { opacity: 0; transform: translate(-50%, 14px); } }
#coach * { animation-duration: 2.4s; animation-iteration-count: infinite; animation-timing-function: ease-in-out; }
.coach-toss { animation-name: coach-toss; }
@keyframes coach-toss { 0%, 12% { transform: translate(70px, 78px); opacity: 0; } 16% { opacity: 1; } 42% { transform: translate(70px, 24px); } 62% { transform: translate(70px, 44px); opacity: 1; } 70%, 100% { transform: translate(70px, 120px); opacity: 0; } }
.coach-pointer-serve { animation-name: coach-pointer-serve; }
@keyframes coach-pointer-serve { 0% { transform: translate(100px, 80px); opacity: 0; } 8%, 16% { transform: translate(100px, 80px); opacity: 1; } 40% { transform: translate(74px, 6px); } 52% { transform: translate(74px, 6px); } 70% { transform: translate(74px, 88px); opacity: 1; } 86%, 100% { transform: translate(74px, 88px); opacity: 0; } }
.coach-pointer-serve .coach-press { animation-name: coach-press; }
@keyframes coach-press { 0%, 9% { opacity: 0; transform: scale(0.4); } 12% { opacity: 1; } 22%, 100% { opacity: 0; transform: scale(1.8); } }
.coach-trail-down { stroke-dasharray: 70; animation-name: coach-trail-down; }
@keyframes coach-trail-down { 0%, 52% { stroke-dashoffset: 70; opacity: 0.9; } 70% { stroke-dashoffset: 0; opacity: 0.9; } 90%, 100% { stroke-dashoffset: 0; opacity: 0; } }
.coach-come { animation-name: coach-come; }
@keyframes coach-come { 0% { transform: translate(70px, 18px) scale(0.5); opacity: 0; } 10% { opacity: 1; } 50% { transform: translate(70px, 54px) scale(1.15); opacity: 1; } 70%, 100% { transform: translate(70px, 4px) scale(0.6); opacity: 0; } }
.coach-pointer-rally { animation-name: coach-pointer-rally; }
@keyframes coach-pointer-rally { 0%, 20% { transform: translate(14px, 64px); opacity: 0; } 28% { opacity: 1; } 50% { transform: translate(66px, 52px); } 66% { transform: translate(122px, 58px); opacity: 1; } 80%, 100% { transform: translate(122px, 58px); opacity: 0; } }
.coach-trail-across { stroke-dasharray: 110; animation-name: coach-trail-across; }
@keyframes coach-trail-across { 0%, 26% { stroke-dashoffset: 110; opacity: 0.9; } 66% { stroke-dashoffset: 0; opacity: 0.9; } 86%, 100% { stroke-dashoffset: 0; opacity: 0; } }
.coach-phone-over { animation-name: coach-phone-over; }
@keyframes coach-phone-over { 0%, 14% { transform: rotate(-150deg); } 44% { transform: rotate(-150deg); } 64% { transform: rotate(10deg); } 80%, 100% { transform: rotate(45deg); } }
.coach-phone-across { animation-name: coach-phone-across; }
@keyframes coach-phone-across { 0%, 22% { transform: rotate(-80deg); } 52% { transform: rotate(0deg); } 70%, 100% { transform: rotate(70deg); } }
@media (prefers-reduced-motion: reduce) { #coach * { animation-duration: 6s; } }
`;

/** The coach in document: { show(kind, stroke), hide() }, kind "mouse", "finger" or "phone", stroke "serve" or "rally". */
export function createCoach(document) {
  const style = document.createElement("style");
  style.textContent = STYLE;
  document.head.append(style);
  const coach = document.createElement("div");
  coach.id = "coach";
  coach.hidden = true;
  document.body.append(coach);
  let shown = "";
  return {
    show(kind, stroke) {
      const key = `${kind} ${stroke}`;
      if (shown === key && !coach.hidden) return;
      shown = key;
      coach.innerHTML = `<svg viewBox="0 0 140 100" aria-hidden="true">${pictureFor(kind, stroke)}</svg><b></b>`;
      coach.querySelector("b").textContent = WORDS[kind][stroke];
      coach.hidden = false;
    },
    hide() {
      coach.hidden = true;
      shown = "";
    },
  };
}
