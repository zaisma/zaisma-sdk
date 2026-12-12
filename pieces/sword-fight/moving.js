// The movement a fight shares between two rooms: each fighter's fit, sent, played back, checked and recorded by the
// motion piece (@zaisma/motion-online). One file for the game and its game server, so both check the same body.
import { defineMotion } from "./pieces/@zaisma/motion-online/define.js";

/** The fighters are default bodies, and a sword sits in the fit's own grip: the piece's defaults. */
export const fightMotion = defineMotion();
